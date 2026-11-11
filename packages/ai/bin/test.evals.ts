// The AI satellite's scored evaluation tier (`tests/@integration/evals/`). It is the one tier that
// is not a test of this package's code: it asks a real model to read real documents whose right
// answer somebody checked by hand, and reports precision and recall per family. It costs money per
// run, its inputs are git-ignored, and it is never part of a gating run.
//
// THERE IS NO RUNNER FOR IT IN THIS REPOSITORY, for the three reasons `bin/test.integration.ts`
// names. It reads `guaranteeGlobs().evals`, which sol's narrowed `guaranteeGlobs` does not return.
//
// THE PART WORTH SAYING OUT LOUD, because it is this tier's whole point. `evalSetRequired()` and
// `failLoudIfEvalSetRequired()` ARE carried, in `packages/sol/tests/helpers/eval_set.ts`, so the
// specs typecheck and each still names the corpus it could not find. What this file carried and what
// has no home is `requireNoSkips: evalSetRequired()`, and the frozen comment explains exactly why it
// mattered: without it a machine with no corpus reports the tier green having scored nothing, and a
// green that means "skipped" is indistinguishable from a green that means "the model was perfect".
// That is the R6 shape this repository is named after, so this refuses rather than running.
//
// The frozen body is the old half of this file's rewrite pair in `ai-carry-ledger.json`.
console.error(
  'ai: the evaluation tier has no runner here yet, for the three reasons bin/test.integration.ts ' +
    'names. Its specs and their per-site `failLoudIfEvalSetRequired` are carried and typecheck; the ' +
    'tier-wide `requireNoSkips` backstop has no home, and a green here would be indistinguishable ' +
    'from a perfect score. Exit 2, not exit 0.'
)
process.exit(2)
