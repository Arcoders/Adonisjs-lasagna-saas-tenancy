// Single source of truth for the guarantee taxonomy and the test-suite globs the
// `@`-prefixed directory convention derives from. Pure: imports nothing from
// `@adonisjs/*`, lucid, the app, or `@japa/*`, so it is safe to import before the
// app boots AND from the no-build unit loop via a relative source path (the unit
// runners must not pull in anything that needs a build).
//
// The broad globs use `**` and so never enumerate the individual guarantees:
// adding a guarantee is a new directory, discovered automatically. The taxonomy
// below exists for VALIDATION (the anti-drift architectural test, the
// `test:guarantee` argument, the `guaranteeFilter`), not for building the globs.

export const GUARANTEES = [
  'isolation',
  'security',
  'behavior',
  'resilience',
  'performance',
] as const

export type Guarantee = (typeof GUARANTEES)[number]

/**
 * The harness leaves that live inside every guarantee. `unit` runs against
 * source with tsx and no database; `integration` boots the shared Ignitor and
 * PostgreSQL. Nothing else is a valid child of a guarantee directory.
 */
export const HARNESS_LEAVES = ['unit', 'integration'] as const

/**
 * The sub-tiers under `tests/@architecture/` (static, unit-harness guards).
 *
 * `mutants` holds no spec and is not run by any suite: it is the corpus
 * `19-verification.md`'s VRF-02 declares, one `.mjs` entry per planted defect,
 * and the globs select `*.spec.ts` so nothing here is executed by `npm test`.
 * It joined the list on 2026-11-01, when the anchor re-point measured that two
 * authorities disagreed: VRF-02 names this directory as the corpus's home and
 * this allow-list, which `guarantee_tree.ts` uses to refuse any other directory
 * under `tests/@architecture/`, did not admit it, so CFG-05's mutant anchor
 * named a place the layout guard would have rejected on arrival.
 */
export const ARCHITECTURE_TIERS = ['boundaries', 'contracts', 'docs', 'mutants'] as const

/** One of the four architectural tiers, so a package that runs a subset names them rather than globbing. */
export type ArchitectureTier = (typeof ARCHITECTURE_TIERS)[number]

/**
 * The sub-tiers under `tests/@integration/`. `drivers` is gated on every
 * integration run; `fault_injection` is the slow chaos tier with its own
 * runner. `e2e` is the demo-app full-scenario tier (only `examples/api`).
 * `evals` scores a real model against a golden corpus and needs both that
 * corpus and provider credentials, so it too has its own runner and is never
 * part of a gating run.
 */
export const INTEGRATION_TIERS = ['drivers', 'fault_injection', 'e2e', 'evals'] as const

/**
 * One of the four integration tiers, so a package that runs a subset NAMES them rather than
 * globbing. The sibling of {@link ArchitectureTier} and added for the same reason on 2026-12-03,
 * when sol gained a runner for the second of the four.
 */
export type IntegrationTier = (typeof INTEGRATION_TIERS)[number]

/**
 * The directories allowed at the top of a package's `tests/`. The `@`-prefixed
 * ones are the guarantee tree; `helpers` and `fixtures` hold shared, non-spec
 * support. This is the allow-list the anti-drift guard pins the layout against,
 * so a stray legacy `unit/` or `e2e/` at the top level can never reappear.
 */
export const TOP_LEVEL_DIRS = [
  '@guarantees',
  '@architecture',
  '@integration',
  'helpers',
  'fixtures',
] as const

export interface GuaranteeGlobsOptions {
  /** Include the unit-harness architectural specs (`tests/@architecture/**`). */
  withArchitecture?: boolean
  /**
   * Which architectural tiers to include, when a package can run some and not others. Absent means
   * every tier, which is what sol itself wants and what every caller before the AI satellite passed.
   *
   * IT EXISTS BECAUSE A TIER CAN HAVE NO SUBJECT HERE, and naming that is better than a glob that
   * quietly matches nothing. The AI satellite's `docs` tier reads `docs/guides/satellites/*.md` and
   * `docs/reference/exceptions.md` at the repository root, and that documentation tree is wave 2's
   * work for sol as well: this repository has one page under `docs/reference/` and nothing under
   * `docs/guides/`, which is why `check-docs-code.mjs` sits in the register as red by design. A
   * package that cannot run a tier says so here, in one place a reader can grep, rather than by a
   * deleted directory nobody notices.
   */
  architectureTiers?: readonly ArchitectureTier[]
  /**
   * Which integration tiers to select, for the same reason `architectureTiers` exists: a tier can
   * have no subject here, and naming that is better than a glob that quietly matches nothing.
   *
   * Absent means NO integration glob at all, which is what every caller before 2026-12-03 wanted
   * and is why this function returned a `unit` member alone until then. Sol names
   * `['fault_injection']`: `drivers` needs more than one driver to compare, `e2e` needs the demo
   * app, and `evals` needs a model and a corpus, so three of the four tiers are declared rather
   * than globbed empty.
   */
  integrationTiers?: readonly IntegrationTier[]
}

export interface GuaranteeGlobs {
  /** Unit harness: every guarantee's `unit/` leaf, plus architecture when asked. */
  unit: string[]
  /**
   * Integration harness: the named tiers under `tests/@integration/`, and EMPTY when none is named.
   *
   * It is a second member rather than a second function because the two suites are now one
   * question: `tests/helpers/suite.ts` audits that every spec file in the tree is selected by one
   * of them, and that audit cannot be written against two readers that do not know about each
   * other. The frozen module returned `integration`, `fault` and `evals` and the carry dropped
   * them, correctly, because nothing consumed them; what changed on 2026-12-03 is that something
   * does.
   */
  integration: string[]
}

/**
 * Build the unit-suite globs for the guarantee-oriented test tree. The harness (unit versus
 * integration) is the leaf inside each guarantee, so each runner selects only its own specs with a
 * recursive `**` glob.
 *
 * REDUCED IN THE CARRY, for the reason `runner_logic.ts` carries in its own header and which the
 * closing round of 2026-09-20 pointed out had not been applied here. The frozen version also
 * returns `integration`, `fault`, `evals` and `guarantee()`, and the frozen module also exports
 * `isGuarantee`, `guaranteeTag` and `resolveSuiteGlobs`. Every one of them is read by an
 * integration or evaluation runner that wave 2 carries, so here they would be values whose only
 * reader is their own spec: the spec then guards a real safety property, that a gating run must not
 * select the chaos and evaluation tiers, over a list nothing consumes. The taxonomy constants above
 * stay whole, because `guarantee_tree.ts` reads all five of them today.
 */
export function guaranteeGlobs(options: GuaranteeGlobsOptions = {}): GuaranteeGlobs {
  const tiers = options.architectureTiers
  const architecture =
    tiers === undefined
      ? ['tests/@architecture/**/*.spec.ts']
      : tiers.map((tier) => `tests/@architecture/${tier}/**/*.spec.ts`)
  return {
    unit: [
      'tests/@guarantees/**/unit/**/*.spec.ts',
      ...(options.withArchitecture ? architecture : []),
    ],
    // NAMED AND NEVER `**`, which is the opposite of the unit half above and is forced by what the
    // four tiers are. `tests/@guarantees/**/unit/` is a shape every guarantee has, so a new
    // guarantee should join the run by existing; `tests/@integration/evals/` needs provider
    // credentials and `tests/@integration/e2e/` needs a booted application, so a tier joining a
    // GATING run by existing is how a suite comes to need a secret nobody granted it.
    integration: (options.integrationTiers ?? []).map(
      (tier) => `tests/@integration/${tier}/**/*.spec.ts`
    ),
  }
}
