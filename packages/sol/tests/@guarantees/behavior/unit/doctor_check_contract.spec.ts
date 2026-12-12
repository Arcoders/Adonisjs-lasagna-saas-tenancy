import { test } from '@japa/runner'
import { builtInChecks } from '../../../../src/health/built_in_checks.js'
import DoctorService from '../../../../src/health/doctor_service.js'
import { MockTenantRepository } from '../../../../src/testing/mock_repository.js'
import { isDoctorInconclusive } from '../../../../src/health/types.js'
import type { DoctorContext, DiagnosisIssue } from '../../../../src/health/types.js'
import { setConfig } from '../../../../src/config.js'
import { __resetConfigForTests } from '../../../../src/testing/config_reset.js'
import type { MultitenancyConfig } from '../../../../src/types/config.js'

/**
 * HLT-02's contract read over the REGISTRY, which is the half no spec held.
 *
 * ## WHY THE REGISTRY AND NOT ANOTHER FAKE CHECK
 *
 * `doctor_outcome.spec.ts` holds the normalisation choke, and every check it registers is written
 * by that spec: it proves the choke is correct over inputs the spec itself constructs. What it
 * cannot see is the 17 checks a host actually gets. `boot/diagnostics_wiring.ts` registers every
 * member of {@link builtInChecks} unconditionally, so every one of them reaches every doctor run
 * and every `GET /admin/health/report`, and until this file nothing asserted that any of them obeys
 * the contract it is typed against. A type is not a witness here: `DoctorCheck.run` is declared
 * `Promise<DiagnosisIssue[] | DoctorInconclusive> | DiagnosisIssue[] | DoctorInconclusive`, and a
 * function that falls off the end of its body satisfies that declaration at the call site while
 * returning `undefined`, which is the exact input `isDoctorInconclusive`'s docblock says must land
 * as `could-not-check` rather than be read as a deliberate report.
 *
 * ## THERE IS NO EXCLUSION LIST IN THIS FILE, AND THAT IS A MEASUREMENT RATHER THAN A PREFERENCE
 *
 * Two checks were expected to need a booted app. Measured 2026-12-12 against the tree, neither
 * does. `health_controller.ts` reads `app.container.make` and is not a `DoctorCheck` at all, so it
 * was never in this corpus. `migration_drift_check.ts` reaches `app.makePath()` twice, and both
 * sites sit BELOW its own first statement, `ctx.tenants.filter(...)` followed by
 * `if (candidates.length === 0) return []` at `migration_drift_check.ts:92-94`, so the legal minimum
 * context the contract declares, a run over no tenants, returns before the app is touched. All 17
 * resolve in a bare process once the config singleton is set, which is the documented test seam and
 * not a blocker.
 *
 * So the app question is DERIVED rather than named: a check that cannot look is entitled to say so
 * by throwing, the choke turns that into `could-not-check` with a reason, and the third group below
 * runs the whole real registry with NO config at all and holds exactly that. An allow-list of two
 * file names would have asserted less and would have gone stale the first time a check moved its
 * early return.
 *
 * ## THE CORPUS ASSERTIONS ARE THE REASON THIS FILE IS WORTH ANYTHING
 *
 * Every group here iterates, and an iteration over an empty or degenerate corpus is green while
 * exercising nothing. That failure has been measured in this repository: rule 3 of
 * `check-tick-fanout-derived.mjs` was correct and unreachable because its corpus was a hand-written
 * list of seven files it never opened, and a mutant surviving is what found it. So the last group
 * asserts what the corpus IS: how long it is, that every member resolves rather than rejecting, that
 * at least one member produces a real issue, and that at least one returns an abstention. The day a
 * refactor makes every check throw in a bare process, the shape loop above would pass having
 * validated nothing and this group is what goes red instead.
 */

/**
 * The smallest legal {@link DoctorContext}: five fields of which three are optional, so this is the
 * whole of it. `repo` is `MockTenantRepository`, which implements `TenantRepositoryContract`
 * already, rather than an object literal cast at the seam: a fake written here would be a second
 * implementation of a published contract with nothing holding it level.
 */
function bareContext(): DoctorContext {
  return { tenants: [], repo: new MockTenantRepository(), attemptFix: false }
}

/**
 * The config the checks read. Cast, as `readiness_not_applicable.spec.ts` casts it, because
 * `MultitenancyConfig` carries the whole host surface and spelling all of it out here would make
 * the fixture the subject. The three fields are the ones the 17 checks reach for: the central
 * connection and schema names, and the isolation driver.
 */
function minimalConfig(): MultitenancyConfig {
  return {
    centralConnectionName: 'central_conn',
    centralSchemaName: 'central_schema',
    isolation: { driver: 'schema-pg' },
  } as unknown as MultitenancyConfig
}

/** The severity vocabulary, which is a TYPE-ONLY union in `health/types.ts` with no runtime twin. */
const SEVERITIES = ['info', 'warn', 'error'] as const
const SCOPES = ['platform', 'tenant'] as const

/**
 * Everything wrong with one resolved issue, as sentences rather than as assertions.
 *
 * A predicate returning the complaints lets the caller assert ONE thing per check and name every
 * violation in the failure message, which matters over a 17-member corpus: an `assert` per field
 * inside a nested loop stops at the first bad issue and says nothing about the rest.
 */
function issueComplaints(where: string, issue: DiagnosisIssue): string[] {
  const bad: string[] = []
  if (typeof issue.code !== 'string' || issue.code.length === 0) {
    bad.push(`${where}: an issue with no code cannot be handled programmatically`)
  }
  // A severity outside the three is not caught anywhere at runtime: `doctor_service.ts` does
  // `totals[issue.severity]++`, so an unknown word increments a key nobody reads and the issue is
  // counted NOWHERE. The verdict is derived from those totals, so it cannot see it either.
  if (!(SEVERITIES as readonly string[]).includes(issue.severity)) {
    bad.push(`${where}: severity "${String(issue.severity)}" is outside the vocabulary`)
  }
  if (typeof issue.message !== 'string' || issue.message.length === 0) {
    bad.push(`${where}: an issue with no message tells an operator nothing`)
  }
  if (issue.scope !== undefined && !(SCOPES as readonly string[]).includes(issue.scope)) {
    bad.push(`${where}: scope "${String(issue.scope)}" is outside the vocabulary`)
  }
  if (
    issue.tenantId !== undefined &&
    (typeof issue.tenantId !== 'string' || issue.tenantId === '')
  ) {
    bad.push(`${where}: a present tenantId must name a tenant`)
  }
  return bad
}

test.group('HLT-02: every registered check is reachable by name', (group) => {
  group.each.setup(() => {
    setConfig(minimalConfig())
    return () => __resetConfigForTests()
  })

  test('no check has an empty name, because `--check=` could not then name it', ({ assert }) => {
    for (const check of builtInChecks) {
      assert.isString(check.name)
      assert.isAbove(check.name.length, 0, 'a check with no name is unselectable')
      assert.isString(check.description)
      assert.isAbove(
        check.description.length,
        0,
        `${check.name} has no description, so "--check=list" prints a blank line for it`
      )
    }
  })

  test('the names are UNIQUE, and the cost of a duplicate is a check that vanishes', ({
    assert,
  }) => {
    // Asserted through the consequence rather than as a property of the array, because the
    // consequence is what hurts and it is not obvious from reading the list. `DoctorService.register`
    // is `this.#checks.set(check.name, check)` at `doctor_service.ts:44`, a Map keyed by name, so a
    // second check sharing a name does not collide loudly: it REPLACES the first, the run produces
    // one report instead of two, and the lost check reads exactly like a check that found nothing.
    const names = builtInChecks.map((c) => c.name)
    assert.lengthOf(
      new Set(names),
      names.length,
      `duplicate check name(s): ${names.filter((n, i) => names.indexOf(n) !== i).join(', ')}`
    )
    const svc = new DoctorService()
    for (const check of builtInChecks) svc.register(check)
    assert.lengthOf(
      svc.list(),
      builtInChecks.length,
      'the registry lost a check to a name collision'
    )
  })

  test('each name selects exactly its own check through the `--check=` filter', async ({
    assert,
  }) => {
    // The other half of uniqueness, and the one an operator meets: `run({ checks: [name] })` must
    // answer with that check and no other. It also exercises the allow-list refusal indirectly,
    // since an unknown name throws there rather than selecting nothing.
    const svc = new DoctorService()
    for (const check of builtInChecks) svc.register(check)
    for (const check of builtInChecks) {
      const result = await svc.run({ checks: [check.name] }, new MockTenantRepository())
      assert.lengthOf(result.reports, 1, `--check=${check.name} selected ${result.reports.length}`)
      assert.equal(result.reports[0]?.check, check.name)
    }
  })
})

test.group('HLT-02: what a check resolves is a shape the reporter can read', (group) => {
  group.each.setup(() => {
    setConfig(minimalConfig())
    return () => __resetConfigForTests()
  })

  test('every resolved value is issues or an abstention, never `undefined`', async ({ assert }) => {
    // THE CASE `isDoctorInconclusive`'s DOCBLOCK IS ABOUT. A check that falls off the end of its
    // body resolves `undefined`, which is neither an array nor an abstention. Judged by
    // `Array.isArray` from the other side it would be filed as an abstention carrying no outcome
    // and no reason; judged by the field it is the mistake it is. This holds that no shipped check
    // is in that state today, which is the only way to know the choke's else arm is a net and not
    // the normal path.
    for (const check of builtInChecks) {
      const returned = await check.run(bareContext())
      assert.isDefined(
        returned,
        `${check.name} resolved undefined; it fell off the end of its body`
      )
      assert.isTrue(
        Array.isArray(returned) || isDoctorInconclusive(returned),
        `${check.name} resolved a value that is neither issues nor a DoctorInconclusive`
      )
    }
  })

  test('every issue carries a code, a severity in the vocabulary and a message', async ({
    assert,
  }) => {
    let issuesSeen = 0
    const complaints: string[] = []
    for (const check of builtInChecks) {
      const returned = await check.run(bareContext())
      if (!Array.isArray(returned)) continue
      for (const issue of returned) {
        complaints.push(...issueComplaints(check.name, issue))
        issuesSeen += 1
      }
    }
    assert.deepEqual(complaints, [], complaints.join(' | '))
    // The corpus guard for THIS loop, local to it: the body above runs zero times on a tree where
    // every check happens to be quiet, and would then be a green test over no data.
    assert.isAbove(issuesSeen, 0, 'no check produced an issue, so the shape rules checked nothing')
  })

  test('an abstention carries a non-empty reason, which is the whole point of the type', async ({
    assert,
  }) => {
    let abstentions = 0
    for (const check of builtInChecks) {
      const returned = await check.run(bareContext())
      if (Array.isArray(returned)) continue
      assert.isTrue(isDoctorInconclusive(returned), `${check.name}`)
      if (!isDoctorInconclusive(returned)) continue
      abstentions += 1
      assert.isAbove(
        returned.why.length,
        0,
        `${check.name} abstained with an empty reason, which is the absence HLT-02 removes`
      )
      assert.notEqual(returned.outcome, 'ran', `${check.name} spelled a pass as an abstention`)
    }
    assert.isAbove(abstentions, 0, 'no check abstained, so the abstention rules checked nothing')
  })
})

test.group('HLT-02: a check that CANNOT look is normalised, not swallowed', () => {
  test('the whole real registry over an unconfigured process is never `ok`', async ({ assert }) => {
    // This is the group that replaces an exclusion list, and it runs with NO config on purpose:
    // five of the 17 then throw out of `getConfig()`, which is the state a check that cannot reach
    // its subject is in. The defect HLT-02 closes is exactly this run: a throw set an `error`
    // string nothing aggregated, so a doctor that could not read anything answered `ok` and exited
    // 0. Whatever a check does here, it lands in the vocabulary and the verdict can see it.
    __resetConfigForTests()
    const svc = new DoctorService()
    for (const check of builtInChecks) svc.register(check)
    const result = await svc.run({}, new MockTenantRepository())

    assert.lengthOf(result.reports, builtInChecks.length)
    for (const report of result.reports) {
      assert.oneOf(report.outcome, ['ran', 'not-applicable', 'could-not-check'], report.check)
      if (report.outcome === 'ran') {
        assert.isUndefined(report.why, `${report.check} ran and still gave a reason`)
        continue
      }
      assert.isString(report.why, `${report.check} did not run and gave no reason`)
      assert.isAbove(report.why?.length ?? 0, 0, `${report.check} gave an empty reason`)
    }

    const silent = result.reports.filter((r) => r.outcome !== 'ran')
    assert.isAbove(silent.length, 0, 'no check was silenced, so this case measured nothing')
    assert.notEqual(
      result.status,
      'ok',
      'a run in which checks could not look answered ok, which is the defect HLT-02 closes'
    )
  })
})

test.group('HLT-02: the narrowing tests the FIELD and not the shape', () => {
  // `readiness_not_applicable.spec.ts` asserts the guard says TRUE for the two real producers, and
  // `doctor_outcome.spec.ts` drives two false inputs through the service. Neither reads the guard's
  // own refusals, and those refusals are the judgement: every value below is "not an array", so a
  // shape test would call all of them abstentions and invent an outcome and a reason for each.
  const refused: [string, unknown][] = [
    ['undefined, the check that fell off the end', undefined],
    ['null, which typeof calls an object', null],
    ['a string', 'not-applicable'],
    ['a number', 1],
    [
      'an issue object, which is a real finding and not an abstention',
      { code: 'x', severity: 'error', message: 'm' },
    ],
    ['`ran`, which is a pass wearing an abstention', { outcome: 'ran', why: 'all good' }],
    ['an outcome outside the vocabulary', { outcome: 'maybe', why: 'who knows' }],
    [
      'an abstention with no reason, the absence this type exists to forbid',
      { outcome: 'could-not-check' },
    ],
    ['a reason that is not a sentence', { outcome: 'could-not-check', why: 42 }],
  ]

  for (const [label, value] of refused) {
    test(`the guard refuses ${label}`, ({ assert }) => {
      assert.isFalse(isDoctorInconclusive(value))
    })
  }

  test('and it admits both members of the vocabulary that are not `ran`', ({ assert }) => {
    // The null arm. Without it the refusals above are satisfied by a guard that returns false
    // always, which would route every real abstention through the else arm as a mistake.
    assert.isTrue(isDoctorInconclusive({ outcome: 'not-applicable', why: 'no such thing here' }))
    assert.isTrue(isDoctorInconclusive({ outcome: 'could-not-check', why: 'the port is closed' }))
  })
})

test.group('HLT-02: what the corpus is made of', (group) => {
  group.each.setup(() => {
    setConfig(minimalConfig())
    return () => __resetConfigForTests()
  })

  test('the registry is the 17 checks every host gets, not a handful', ({ assert }) => {
    // A floor rather than an equality, because adding a check is ordinary work and this file should
    // not have to be edited for it. What it refuses is the direction that makes every loop above
    // vacuous: a registry that shrank to a few entries, or to none, because an import went missing.
    assert.isAtLeast(
      builtInChecks.length,
      17,
      'the built-in registry shrank; every iteration in this file weakened with it'
    )
  })

  test('EVERY check resolves in a bare process, which is why there is no allow-list', async ({
    assert,
  }) => {
    // Measured 2026-12-12: all 17 resolve with the config singleton set and nothing else, so the
    // shape rules above run over the whole registry rather than over the part that happens to be
    // reachable. THIS IS A RATCHET AND IT IS MEANT TO BE READ WHEN IT BREAKS: a new check that
    // genuinely needs a booted app turns this red, and the author then has to decide out loud
    // whether the check belongs in a list every host gets, instead of quietly joining an exemption
    // nobody re-reads. The contract still covers it, which is the group above.
    const rejected: string[] = []
    for (const check of builtInChecks) {
      try {
        await check.run(bareContext())
      } catch (error) {
        rejected.push(`${check.name}: ${(error as Error)?.message ?? String(error)}`)
      }
    }
    assert.lengthOf(
      rejected,
      0,
      `check(s) could not be exercised with only the config seam: ${rejected.join(' | ')}`
    )
  })
})
