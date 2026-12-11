import { test } from '@japa/runner'
import {
  countAtOrAbove,
  hasInstallScripts,
  parseNpmAudit,
} from '../../../../src/health/unpublished/supply_chain_audit.js'

/**
 * The supply-chain audit helpers, read directly, which until 2026-12-11 nothing did.
 *
 * WHY THIS FILE EXISTS AT ALL IS THE FINDING IT CLOSES. That module's own first sentence said it is
 * "kept pure (no fs, no child_process) so they ARE unit-tested directly", and no spec in this package
 * named it: `parseNpmAudit` had exactly one caller anywhere, `commands/health_check.ts`, and nothing
 * had ever executed it. A purity claim whose stated purpose is testability, in a file with no test,
 * is this package's R4 shape written in one sentence, and the defect that survived inside it is the
 * subject of the first group below.
 *
 * WHAT THESE CASES ARE AND ARE NOT. They read a pure function over literal inputs, so they are cheap
 * and complete in a way the command's own spec cannot be: `commands/health_check.spec.ts` has to pay
 * 1453 milliseconds for a real `npm` process per case and can only reach the shapes npm actually
 * produces on this machine. The shapes that matter most are the ones it does NOT produce here, and
 * those are literals below.
 */
const report = (vulnerabilities: Record<string, number>, vulns: Record<string, unknown> = {}) => ({
  auditReportVersion: 2,
  vulnerabilities: vulns,
  metadata: { vulnerabilities },
})

const ZEROES = { info: 0, low: 0, moderate: 0, high: 0, critical: 0, total: 0 }

test.group('parseNpmAudit tells a report from a refusal', () => {
  test("npm's ENOLOCK body answers null, which is the shipped defect this closes", ({ assert }) => {
    // The exact body npm prints for a project with no lockfile, which it REFUSES to audit. It used
    // to parse into a report of zero advisories at every severity, so `lasagna:health-check` printed
    // `npm audit: 0 advisory(ies)` and exited 0 over an audit that never ran, with the honest
    // warning arm sitting unreachable in the same function.
    const enolock = {
      error: {
        code: 'ENOLOCK',
        summary: 'This command requires an existing lockfile.',
        detail: 'Try creating one first with: npm i --package-lock-only',
      },
    }

    assert.isNull(parseNpmAudit(enolock))
  })

  test('a body with no metadata.vulnerabilities record answers null too', ({ assert }) => {
    // The fail-closed half, and it rests on a measurement rather than caution: a real report always
    // carries that record, observed against this repository's own tree on 2026-12-11. An
    // unrecognised shape read as zero advisories would be the same defect one npm version later.
    assert.isNull(parseNpmAudit({ auditReportVersion: 2, vulnerabilities: {} }))
    assert.isNull(parseNpmAudit({ auditReportVersion: 2, metadata: {} }))
    assert.isNull(parseNpmAudit({ auditReportVersion: 2, metadata: { vulnerabilities: 'none' } }))
  })

  test('a non-object answers null rather than a report of zeros', ({ assert }) => {
    for (const raw of [null, undefined, 7, 'audit', [], true]) {
      assert.isNull(parseNpmAudit(raw), `${JSON.stringify(raw ?? null)} is not a report`)
    }
  })

  test('A CLEAN TREE IS STILL A REPORT, which is what makes the null arm meaningful', ({
    assert,
  }) => {
    // The null mutant of the two cases above. If a report of genuine zeros also answered null, the
    // command could never distinguish "audited, nothing found" from "not audited", and the repair
    // would have moved the fold rather than removed it. What is read is the PRESENCE of the record
    // and never the size of its numbers.
    const clean = parseNpmAudit(report(ZEROES))

    assert.isNotNull(clean)
    assert.equal(clean?.total, 0)
    assert.deepEqual(clean?.advisories, [])
  })

  test('it reads the severity counts and prefers metadata.total when it is present', ({
    assert,
  }) => {
    const parsed = parseNpmAudit(
      report({ info: 0, low: 1, moderate: 16, high: 1, critical: 1, total: 19 })
    )

    assert.equal(parsed?.total, 19, 'the reported total wins over the sum of the parts')
    assert.deepEqual(parsed?.bySeverity, { info: 0, low: 1, moderate: 16, high: 1, critical: 1 })
  })

  test('and it falls back to the SUM when metadata.total is absent or zero', ({ assert }) => {
    // Written down because the fallback is an `||` and therefore treats a declared total of 0 the
    // same as a missing one. On a clean tree both answers are 0 so nothing shows; on a body that
    // declares `total: 0` beside non-zero counts the sum wins, which is the fail-loud direction and
    // is the behaviour rather than an accident worth preserving by accident.
    const noTotal = parseNpmAudit(report({ info: 0, low: 2, moderate: 0, high: 1, critical: 0 }))
    assert.equal(noTotal?.total, 3)

    const zeroTotal = parseNpmAudit(
      report({ info: 0, low: 2, moderate: 0, high: 1, critical: 0, total: 0 })
    )
    assert.equal(zeroTotal?.total, 3, 'a declared zero beside real counts does not win')
  })

  test('each advisory carries the first via entry that has a title', ({ assert }) => {
    const parsed = parseNpmAudit(
      report(
        { ...ZEROES, high: 1, total: 1 },
        {
          tar: {
            severity: 'high',
            via: ['some-string', { title: 'Arbitrary File Overwrite' }, { title: 'second' }],
          },
          lodash: { severity: 'moderate' },
        }
      )
    )

    assert.deepEqual(parsed?.advisories, [
      { name: 'tar', severity: 'high', title: 'Arbitrary File Overwrite' },
      { name: 'lodash', severity: 'moderate', title: '' },
    ])
  })

  test('an advisory with no severity reads as the string "unknown" and not as absent', ({
    assert,
  }) => {
    // It is a vocabulary word rather than a missing field, which matters because `countAtOrAbove`
    // compares against the five real severities: an `unknown` never counts as blocking, so a
    // malformed entry cannot fail a CI gate on its own and cannot pass one either.
    const parsed = parseNpmAudit(report({ ...ZEROES, total: 1 }, { weird: {} }))

    assert.deepEqual(parsed?.advisories, [{ name: 'weird', severity: 'unknown', title: '' }])
  })
})

test.group('countAtOrAbove is what the CI gate reads', () => {
  test('it counts the named severity and everything above it', ({ assert }) => {
    const parsed = parseNpmAudit(
      report({ info: 1, low: 2, moderate: 3, high: 4, critical: 5, total: 15 })
    )

    assert.isNotNull(parsed)
    assert.equal(countAtOrAbove(parsed!, 'critical'), 5)
    assert.equal(countAtOrAbove(parsed!, 'high'), 9, 'high plus critical, which is the gate')
    assert.equal(countAtOrAbove(parsed!, 'info'), 15, 'and info is everything')
  })
})

test.group('hasInstallScripts reads what a satellite cannot deny', () => {
  test('the three install lifecycle hooks are detected and nothing else is', ({ assert }) => {
    assert.isTrue(hasInstallScripts({ preinstall: 'x' }))
    assert.isTrue(hasInstallScripts({ install: 'x' }))
    assert.isTrue(hasInstallScripts({ postinstall: 'x' }))
    assert.isFalse(hasInstallScripts({ build: 'x', test: 'y', prepare: 'z' }))
  })

  test('a missing or non-object scripts field is false rather than throwing', ({ assert }) => {
    assert.isFalse(hasInstallScripts(undefined))
    assert.isFalse(hasInstallScripts(null))
    assert.isFalse(hasInstallScripts('postinstall'))
  })
})
