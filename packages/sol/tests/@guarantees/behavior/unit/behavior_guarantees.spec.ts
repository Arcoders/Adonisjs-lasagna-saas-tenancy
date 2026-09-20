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
})
