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
 * The options `bin/test_integration.ts` runs the integration suite with.
 *
 * ONE TIER OF THE FOUR, named rather than globbed, for the reason `guaranteeGlobs` gives where it
 * builds that half: `drivers` needs a second driver to compare, `e2e` needs a booted application,
 * and `evals` needs a model and a corpus, so a tier that joined a gating run by merely existing is
 * how a suite comes to need a secret nobody granted it.
 */
export const INTEGRATION_SUITE = { integrationTiers: ['fault_injection'] } as const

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
 * Spec files that exist and that NO declared suite selects.
 *
 * A spec nobody runs is worse than a missing one: it is committed, it reads as covered, and it can
 * be failing. The round that wrote this planted one containing `assert.equal(1, 2)` and watched
 * every gate stay green.
 *
 * `selected` IS THE UNION OVER EVERY DECLARED SUITE AS OF 2026-12-03, and the change is forced
 * rather than chosen. This function took the selection of the ONE run calling it, which was correct
 * while `guaranteeGlobs` returned a `unit` member alone: there was one suite, so "a spec this run
 * does not select" and "a spec no suite selects" were the same set. The integration tier makes them
 * different, and the version that could not tell them apart would have refused every spec under
 * `tests/@integration/` on every `npm test`, which is a true statement about THAT run and the wrong
 * finding. What stops the widening from being a hole is the other half, in {@link auditSuite}: a
 * declared suite that selects nothing is itself a problem, so a suite cannot be declared in order
 * to excuse a spec and then never be run.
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
 *
 * `selected` is this run's own selection, which is what the guarantee half reads, and `claimed` is
 * the union over every declared suite, which is what the orphan half reads. They were one argument
 * until 2026-12-03 and the reason they are two is written on {@link unselectedSpecs}: with a second
 * suite in existence, "this run does not select it" stopped meaning "nothing selects it", and only
 * the second of those is a finding. `claimed` defaults to `selected`, so a caller with one suite
 * gets the behaviour this function had before there were two.
 */
export function auditSuite(input: {
  allSpecs: string[]
  selected: string[]
  /** Every spec file any declared suite selects. Defaults to `selected` for a single-suite caller. */
  claimed?: string[]
  required: readonly string[]
  /**
   * The declared suites and what each one selected, so a suite that selects NOTHING is a problem.
   *
   * This is what keeps `claimed` from being an escape hatch. Without it, a spec nobody runs could be
   * excused by declaring a suite whose globs name its directory and then never running that suite,
   * which is the orphan defect with a declaration in front of it. Absent means there is one suite
   * and the caller is it.
   */
  suites?: ReadonlyArray<{ name: string; selected: string[]; globs: readonly string[] }>
}): string[] {
  const problems: string[] = []
  for (const guarantee of missingGuarantees(input.selected, input.required)) {
    problems.push(
      `the @guarantees/${guarantee} tier is declared covered in tests/helpers/suite.ts and the run ` +
        `selected no unit spec from it. A guarantee does not stop being covered by having its ` +
        `directory deleted.`
    )
  }
  for (const suite of input.suites ?? []) {
    if (suite.selected.length === 0) {
      problems.push(
        `the ${suite.name} suite is declared in tests/helpers/suite.ts and its globs ` +
          `(${suite.globs.join(', ')}) select no spec file. A declared suite that selects nothing ` +
          `excuses every spec in its directory from the orphan rule while running none of them.`
      )
    }
  }
  for (const orphan of unselectedSpecs(input.allSpecs, input.claimed ?? input.selected)) {
    problems.push(
      `${orphan} is a spec file NO declared suite selects. A spec nobody runs is committed, reads ` +
        `as covered, and can be failing.`
    )
  }
  return problems
}
