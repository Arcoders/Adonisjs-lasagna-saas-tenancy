import { test } from '@japa/runner'
import {
  auditSuite,
  missingGuarantees,
  unselectedSpecs,
  COVERED_GUARANTEES,
  INTEGRATION_SUITE,
  UNIT_SUITE,
} from '../../../helpers/suite.js'
import { guaranteeGlobs } from '../../../helpers/guarantees.js'

/**
 * The audit `bin/test.ts` runs before the suite, which is what makes the suite pin WHAT ran.
 *
 * The three cases below are the three shapes the closing round of 2026-09-20 planted and watched
 * pass: a whole guarantee's directory deleted, a spec file one level above a `unit/` leaf, and the
 * architecture tier switched off at the call site. All three left every gate green.
 */

test.group('behavior: the suite audit', () => {
  test('a declared guarantee with no selected spec is a problem', ({ assert }) => {
    assert.deepEqual(missingGuarantees([], ['isolation']), ['isolation'])
    assert.deepEqual(
      missingGuarantees(['/x/tests/@guarantees/isolation/unit/a.spec.ts'], ['isolation']),
      []
    )
  })

  test('a spec the globs do not select is a problem', ({ assert }) => {
    // The planted case: a spec one directory above a `unit/` leaf, which no glob reaches and which
    // `assertGuaranteeTree` cannot see because it reads directory names and never files.
    const stray = '/x/tests/@guarantees/isolation/stray.spec.ts'
    const chosen = '/x/tests/@guarantees/isolation/unit/a.spec.ts'
    assert.deepEqual(unselectedSpecs([stray, chosen], [chosen]), [stray])
    assert.deepEqual(unselectedSpecs([chosen], [chosen]), [])
  })

  test('the audit is silent when the run is the run this package declares', ({ assert }) => {
    // The anti-inert half. An audit that always reports something would satisfy both cases above
    // and would make `npm test` impossible to pass.
    const files = COVERED_GUARANTEES.map((g) => `/x/tests/@guarantees/${g}/unit/a.spec.ts`)
    assert.deepEqual(
      auditSuite({ allSpecs: files, selected: files, required: COVERED_GUARANTEES }),
      []
    )
  })

  test('a spec the OTHER declared suite selects is not an orphan of this one', ({ assert }) => {
    // The widening of 2026-12-03, and the case that says why it is not a hole. With one suite,
    // "this run does not select it" and "no suite selects it" were the same set; with two they are
    // not, and the version that could not tell them apart would have refused every spec under
    // `tests/@integration/` on every `npm test`.
    const unit = 'C:/x/tests/@guarantees/behavior/unit/a.spec.ts'
    const integration = 'C:/x/tests/@integration/fault_injection/b.spec.ts'
    assert.deepEqual(
      auditSuite({
        allSpecs: [unit, integration],
        selected: [unit],
        claimed: [unit, integration],
        required: [],
        suites: [{ name: 'integration', selected: [integration], globs: ['g'] }],
      }),
      []
    )
  })

  test('and a spec NEITHER suite selects is still a finding', ({ assert }) => {
    const unit = 'C:/x/tests/@guarantees/behavior/unit/a.spec.ts'
    const integration = 'C:/x/tests/@integration/fault_injection/b.spec.ts'
    const orphan = 'C:/x/tests/@guarantees/behavior/b.spec.ts'
    const problems = auditSuite({
      allSpecs: [unit, integration, orphan],
      selected: [unit],
      claimed: [unit, integration],
      required: [],
      suites: [{ name: 'integration', selected: [integration], globs: ['g'] }],
    })
    assert.lengthOf(problems, 1)
    assert.include(problems[0], orphan)
    assert.include(problems[0], 'NO declared suite selects')
  })

  test('a declared suite that selects NOTHING is its own finding, which is what stops the widening being an escape hatch', ({
    assert,
  }) => {
    // Without this rule a spec nobody runs could be excused by declaring a suite whose globs name
    // its directory and then never running that suite: the orphan defect with a declaration in
    // front of it.
    const problems = auditSuite({
      allSpecs: [],
      selected: [],
      claimed: [],
      required: [],
      suites: [{ name: 'integration', selected: [], globs: ['tests/@integration/x/**/*.spec.ts'] }],
    })
    assert.lengthOf(problems, 1)
    assert.include(problems[0], 'select no spec file')
    assert.include(problems[0], 'tests/@integration/x/**/*.spec.ts')
  })

  test('`claimed` defaults to `selected`, so a single-suite caller gets the old behaviour', ({
    assert,
  }) => {
    const chosen = 'C:/x/tests/@guarantees/behavior/unit/a.spec.ts'
    const stray = 'C:/x/tests/@guarantees/behavior/stray.spec.ts'
    const problems = auditSuite({ allSpecs: [chosen, stray], selected: [chosen], required: [] })
    assert.lengthOf(problems, 1)
    assert.include(problems[0], stray)
  })

  test('the integration suite names ONE tier and the entry runs that one', ({ assert }) => {
    // Single-sourced for the reason `UNIT_SUITE` is: the call site in `bin/test_integration.ts`
    // cannot differ from what this asserts, and the declaration is where a reader finds which of
    // the four tiers this package runs.
    assert.deepEqual([...INTEGRATION_SUITE.integrationTiers], ['fault_injection'])
    assert.deepEqual(guaranteeGlobs(INTEGRATION_SUITE).integration, [
      'tests/@integration/fault_injection/**/*.spec.ts',
    ])
  })

  test('the architecture tier is part of the run this package declares', ({ assert }) => {
    // Switching `withArchitecture` off at the call site dropped the only guard over the test tree's
    // own layout and the run stayed green. The options are single-sourced now, so the call site
    // cannot differ from what this asserts.
    assert.isTrue(UNIT_SUITE.withArchitecture)
    assert.include(guaranteeGlobs(UNIT_SUITE).unit, 'tests/@architecture/**/*.spec.ts')
  })
})
