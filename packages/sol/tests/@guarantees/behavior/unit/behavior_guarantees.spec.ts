import { test } from '@japa/runner'
import { GUARANTEES, TOP_LEVEL_DIRS, guaranteeGlobs } from '../../../helpers/guarantees.js'

/**
 * The taxonomy and the globs derived from it, which is the single source the whole test layout
 * reads: the guarantee a spec belongs to is encoded in its PATH, and the runners filter on that
 * path, so a typo'd directory falls out of every view without failing anything.
 *
 * CARRIED FROM `packages/satellite-test-kit/tests/@guarantees/behavior/unit/behavior_guarantees.spec.ts`
 * AT `e861abd`, REDUCED WITH THE MODULE IT COVERS. The frozen spec also drives `isGuarantee`,
 * `guaranteeTag`, `resolveSuiteGlobs` and the `integration`, `fault`, `evals` and `guarantee()`
 * glob branches, all of which belong to the stack and evaluation runners wave 2 carries. Its
 * sharpest case is the one asserting that a gating run must not select the chaos and evaluation
 * tiers, because an evaluation costs a provider's money and a chaos run injects real faults; that
 * case is carried by wave 2 with the runner it protects, rather than guarding a list nothing reads.
 */

test.group('behavior: the guarantee taxonomy', () => {
  test('the five guarantees are the closed vocabulary the tree is built from', ({ assert }) => {
    assert.deepEqual(
      [...GUARANTEES],
      ['isolation', 'security', 'behavior', 'resilience', 'performance']
    )
  })

  test('the top level of tests/ is an allow-list, so a stray legacy directory cannot reappear', ({
    assert,
  }) => {
    assert.deepEqual(
      [...TOP_LEVEL_DIRS],
      ['@guarantees', '@architecture', '@integration', 'helpers', 'fixtures']
    )
  })
})

test.group('behavior: guaranteeGlobs', () => {
  test("the unit harness is every guarantee's unit leaf", ({ assert }) => {
    assert.deepEqual(guaranteeGlobs().unit, ['tests/@guarantees/**/unit/**/*.spec.ts'])
  })

  test('the architecture tier is opt-in and is added to the unit run, never substituted', ({
    assert,
  }) => {
    assert.deepEqual(guaranteeGlobs({ withArchitecture: true }).unit, [
      'tests/@guarantees/**/unit/**/*.spec.ts',
      'tests/@architecture/**/*.spec.ts',
    ])
  })

  test('the globs never enumerate a guarantee, so adding one is a directory and nothing else', ({
    assert,
  }) => {
    // The anti-drift property the whole scheme rests on. A glob that named the five guarantees
    // would stop covering the sixth the day somebody adds it, which is the hand-written list defect
    // this taxonomy exists to remove, and it is the same defect `lint-scope-drift.mjs` measured in
    // the frozen tree's eslint config.
    for (const guarantee of GUARANTEES) {
      assert.notInclude(guaranteeGlobs({ withArchitecture: true }).unit.join(' '), guarantee)
    }
  })

  test('the integration half is EMPTY unless a tier is named, which is every caller before the tier', ({
    assert,
  }) => {
    // The opposite rule from the unit half above and it is deliberate: `tests/@integration/evals/`
    // needs provider credentials and `e2e/` needs a booted application, so a tier that joined a
    // gating run by merely existing is how a suite comes to need a secret nobody granted it.
    assert.deepEqual(guaranteeGlobs().integration, [])
    assert.deepEqual(guaranteeGlobs({ withArchitecture: true }).integration, [])
  })

  test('and a named tier is the only thing it selects', ({ assert }) => {
    assert.deepEqual(guaranteeGlobs({ integrationTiers: ['fault_injection'] }).integration, [
      'tests/@integration/fault_injection/**/*.spec.ts',
    ])
    assert.deepEqual(guaranteeGlobs({ integrationTiers: ['drivers', 'evals'] }).integration, [
      'tests/@integration/drivers/**/*.spec.ts',
      'tests/@integration/evals/**/*.spec.ts',
    ])
  })

  test('naming an integration tier does not move the unit globs, and the reverse', ({ assert }) => {
    // The two suites are one QUESTION for the audit and two SELECTIONS for the runners, which is the
    // split `tests/helpers/suite.ts` rests on: a spec no suite selects is a finding and a spec this
    // run does not select is not.
    const both = guaranteeGlobs({ withArchitecture: true, integrationTiers: ['fault_injection'] })
    assert.deepEqual(both.unit, guaranteeGlobs({ withArchitecture: true }).unit)
    assert.deepEqual(
      both.integration,
      guaranteeGlobs({ integrationTiers: ['fault_injection'] }).integration
    )
  })
})
