// What the unit suite is, as data, plus the two rules that make the suite pin WHAT ran rather than
// only THAT something ran.
//
// WHY THIS EXISTS, MEASURED. The closing round of 2026-09-20 deleted
// `tests/@guarantees/isolation/`, the two specs that watch the rule `20-execution.md` section 2
// calls more important than the waves, and ran everything a person runs: `npm test` printed
// "PASSED, 31 passed" and `npm run check` exited 0. Nothing anywhere noticed that a whole guarantee
// had left the run. The unit runner's own floor is `total === 0`, so it fires only when the suite
// matches nothing at all, and every gate above it reads the runner's exit code.
//
// The same round flipped `withArchitecture` to `false` in `bin/test.ts` and watched the architecture
// tier vanish with a green run, and planted a failing spec one directory above a `unit/` leaf and
// watched it be evaluated by nobody. All three are the same shape: the globs decide what runs and
// nothing compares what they selected against what is there.

import fastGlob from 'fast-glob'

/** The options `bin/test.ts` runs the unit suite with. Single-sourced so a spec can assert them. */
export const UNIT_SUITE = { withArchitecture: true } as const

/**
 * The guarantees sol's unit suite covers today.
 *
 * A declared list, in the shape `invariant-debt.json` and `anchor-debt.json` already established
 * here: a guarantee leaves it only by an edit a reviewer sees, and adding one that has no spec
 * fails rather than passing quietly. It grows as the kernel arrives.
 */
export const COVERED_GUARANTEES = ['isolation', 'behavior'] as const

/** Guarantees this package promises to cover and for which the tree holds no unit spec. */
export function missingGuarantees(specFiles: string[], required: readonly string[]): string[] {
  const seen = new Set(
    specFiles
      .map((file) => /tests\/@guarantees\/([^/]+)\/unit\//.exec(file.split('\\').join('/'))?.[1])
      .filter((name): name is string => name !== undefined)
  )
  return required.filter((guarantee) => !seen.has(guarantee))
}

/**
 * Spec files that exist and that the suite's globs do not select.
 *
 * A spec nobody runs is worse than a missing one: it is committed, it reads as covered, and it can
 * be failing. The round that wrote this planted one containing `assert.equal(1, 2)` and watched
 * every gate stay green.
 */
export function unselectedSpecs(allSpecs: string[], selected: string[]): string[] {
  const chosen = new Set(selected.map((file) => file.split('\\').join('/')))
  return allSpecs.map((file) => file.split('\\').join('/')).filter((file) => !chosen.has(file))
}

/** Every `*.spec.ts` under `tests/`, whatever the suite's globs say. */
export async function everySpecFile(cwd: string): Promise<string[]> {
  return fastGlob(['tests/**/*.spec.ts'], { cwd, absolute: true, onlyFiles: true })
}

/**
 * The whole audit, as the problems it found. Empty means the suite about to run is the suite this
 * package says it has.
 */
export function auditSuite(input: {
  allSpecs: string[]
  selected: string[]
  required: readonly string[]
}): string[] {
  const problems: string[] = []
  for (const guarantee of missingGuarantees(input.selected, input.required)) {
    problems.push(
      `the @guarantees/${guarantee} tier is declared covered in tests/helpers/suite.ts and the run ` +
        `selected no unit spec from it. A guarantee does not stop being covered by having its ` +
        `directory deleted.`
    )
  }
  for (const orphan of unselectedSpecs(input.allSpecs, input.selected)) {
    problems.push(
      `${orphan} is a spec file this run does not select. A spec nobody runs is committed, reads ` +
        `as covered, and can be failing.`
    )
  }
  return problems
}
