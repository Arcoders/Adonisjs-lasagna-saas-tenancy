import { test } from '@japa/runner'
// The nada-cableado guard is a repo-root script (it runs in `npm run check`); import its
// pure auditor to exercise the "this library never knows the name of a regulation" rule.
import {
  auditBakedRegulations,
  NOT_THE_ENGINE,
} from '../../../../../scripts/check-ai-no-baked-regulations.mjs'

const SOME_MODULE = 'packages/ai/src/services/whatever.ts'
const ENGINE = 'packages/ai/src/compliance/evaluate.ts'
const PURGE = 'packages/ai/src/compliance/commands/tenant_ai_purge.ts'

// The second argument is the NOT_THE_ENGINE list, empty here: these cases drive one fixture at a
// time, and that list is held in both directions, so the real rows would all report as stale. The
// real-tree case below keeps the default, which is where that check is meant to bite.
const scan = (source: string, path = SOME_MODULE, notEngine: typeof NOT_THE_ENGINE = []) =>
  auditBakedRegulations([{ path, source }], notEngine)

/**
 * THE CONSTITUTION OF THIS WAVE, made mechanical.
 *
 * A compliance team must be able to add a brand-new country and regulation entirely
 * through host-supplied data, and never wait for a library release. That promise is
 * only worth the paper it is written on if regressing to the short path fails a gate,
 * because hardcoding a citation is always the shortest path and always looks like
 * helpfulness in a diff.
 */
test.group('architectural: no regulation is hardwired into the AI package', () => {
  test('a minted framework token is a violation', ({ assert }) => {
    // The exact line this wave deleted, and the exact line somebody re-adds when a
    // customer asks for one more citation.
    const problems = scan("const c = { id: 'x', frameworks: ['gdpr:art30'], detect() {} }")
    assert.isAtLeast(problems.length, 1)
    assert.match(problems[0]!, /mints the framework token/)
  })

  test('it catches a citation for any framework, not a curated few', ({ assert }) => {
    for (const token of [
      "frameworks: ['pipl:art38']",
      'frameworks: ["lgpd:art46"]',
      "frameworks: ['whatever:sec1']",
      "frameworks: ['soc2:CC6.7', 'iso27001:A.8']",
    ]) {
      assert.isAtLeast(scan(`const c = { ${token} }`).length, 1, `"${token}" should be refused`)
    }
  })

  test('an empty frameworks array is how a control attests without citing', ({ assert }) => {
    assert.isEmpty(scan("const c = { id: 'x', frameworks: [], detect() {} }"))
  })

  test('a frameworks array built from host data is the sanctioned shape', ({ assert }) => {
    assert.isEmpty(
      scan('const c = { frameworks: [`${obligation.framework}:${obligation.citation}`] }')
    )
  })

  test('the policy engine may not name a regulation in any string', ({ assert }) => {
    const problems = scan("const label = 'gdpr'", ENGINE)
    assert.isAtLeast(problems.length, 1)
    assert.match(problems[0]!, /the policy engine names a regulation/)
  })

  test('the policy engine may not carry a country code', ({ assert }) => {
    for (const code of ['DE', 'FR', 'CN', 'USA']) {
      const problems = scan(`const jurisdiction = '${code}'`, ENGINE)
      assert.isAtLeast(problems.length, 1, `'${code}' should be refused inside the engine`)
      assert.match(problems.join(' '), /carries a country code/)
    }
  })

  test('a lowercase word that happens to look like a code is not a country code', ({ assert }) => {
    // The guard has to survive contact with ordinary code, or it gets disabled.
    assert.isEmpty(scan("const op = 'chat'", ENGINE))
    assert.isEmpty(scan("const kind = 'enforce'", ENGINE))
    assert.isEmpty(scan("const reason = 'provider_not_permitted'", ENGINE))
  })

  test('prose in a comment is free, everywhere', ({ assert }) => {
    assert.isEmpty(scan('// this is the same shape a GDPR erasure request takes'))
    assert.isEmpty(scan(' * A tenant subject to PIPL selects a different profile.', ENGINE))
  })

  test('elsewhere in src, a regulation name in a string needs a reviewed reason', ({ assert }) => {
    const problems = scan("const description = 'Erase a tenant for GDPR'")
    assert.isAtLeast(problems.length, 1)
    assert.match(problems[0]!, /names a regulation in a string literal/)
    // And the allowlisted file is exempt, because its string is help text a user reads
    // rather than a citation the library acts on.
    // The real NOT_THE_ENGINE rows, because wave 1 moved the purge command INSIDE
    // `src/compliance/`: without them rule 2 claims the file and never reaches rule 3's
    // allowlist, which is the rule that actually exempts operator-facing help text.
    assert.isEmpty(
      scan(
        "const description = 'Erase a tenant for GDPR'",
        PURGE,
        NOT_THE_ENGINE.filter((row) => row.path === PURGE)
      )
    )
  })

  test('an allowlist entry that is no longer needed is itself a violation', ({ assert }) => {
    // Dead permission is how an allowlist turns into a blanket exemption.
    // The PURGE row again, so this case reaches rule 3's staleness check rather than being
    // short-circuited by rule 2 now that the command sits inside `src/compliance/`.
    const problems = scan(
      "const description = 'Erase a tenant AI corpus'",
      PURGE,
      NOT_THE_ENGINE.filter((row) => row.path === PURGE)
    )
    assert.isAtLeast(problems.length, 1)
    assert.match(problems[0]!, /no longer names a regulation/)
  })

  test('the real AI source tree is clean', async ({ assert }) => {
    const { execFileSync } = await import('node:child_process')
    const { readFileSync } = await import('node:fs')
    const { join } = await import('node:path')
    const repoRoot = join(process.cwd(), '..', '..')
    const paths = execFileSync('git', ['ls-files', 'packages/ai/src', 'packages/ai/providers'], {
      cwd: repoRoot,
      encoding: 'utf8',
    })
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.endsWith('.ts'))
    const files = paths.map((rel) => ({
      path: rel,
      source: readFileSync(join(repoRoot, rel), 'utf8'),
    }))
    assert.isAbove(files.length, 50, 'the scan should see the real tree')
    assert.deepEqual(auditBakedRegulations(files), [])
  })
})
