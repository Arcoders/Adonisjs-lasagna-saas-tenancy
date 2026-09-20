import { test } from '@japa/runner'
import {
  auditSuite,
  missingGuarantees,
  unselectedSpecs,
  COVERED_GUARANTEES,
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

  test('the architecture tier is part of the run this package declares', ({ assert }) => {
    // Switching `withArchitecture` off at the call site dropped the only guard over the test tree's
    // own layout and the run stayed green. The options are single-sourced now, so the call site
    // cannot differ from what this asserts.
    assert.isTrue(UNIT_SUITE.withArchitecture)
    assert.include(guaranteeGlobs(UNIT_SUITE).unit, 'tests/@architecture/**/*.spec.ts')
  })
})
