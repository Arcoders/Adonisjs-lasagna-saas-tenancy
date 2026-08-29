import 'reflect-metadata'
import {
  runIntegrationSuite,
  guaranteeGlobs,
  evalSetRequired,
} from '@adonisjs-lasagna/satellite-test-kit'

// The AI satellite's scored evaluation tier (@integration/evals).
//
// It boots through the shared satellite-test-kit like the other stack tiers, but
// it is not a test of this package's code: it asks a REAL model to read real
// documents whose right answer somebody checked by hand, and reports precision and
// recall per family. That makes it the only tier that costs money per run and the
// only one whose inputs are git-ignored, so it is never part of a gating run.
//
// TWO deliberate differences from bin/test.fault.ts, which this is otherwise a
// copy of:
//
//  - `allowEmpty` is left at its default of FALSE. The chaos tier sets it true;
//    here the specs are tracked, so a glob that matches nothing means the glob is
//    wrong, not that there is nothing to do. The corpus being absent is handled
//    inside the specs, where it can say WHICH prerequisite was missing.
//  - `requireNoSkips` comes from REQUIRE_EVAL_SET. Without it a machine with no
//    corpus reports this tier green having scored nothing, and a green that means
//    "skipped" is indistinguishable from a green that means "the model was
//    perfect". This is the tier-wide backstop; the per-spec `failLoudIfEvalSetRequired`
//    is what names the missing prerequisite.
await runIntegrationSuite({
  fixtureRoot: new URL('../../core/tests/fixtures/', import.meta.url),
  suiteGlobs: guaranteeGlobs().evals,
  requireNoSkips: evalSetRequired(),
})
