// Evaluation run policy, the third sibling of `real_pg.ts` and `fault_infra.ts`.
// Boot-safe: reads one env var and imports nothing app-dependent.
//
// The evaluation tier scores a real model against a golden set, so it has TWO
// prerequisites rather than one: documents on disk, and credentials for the
// provider that will be asked about them. Both are absent on a normal developer
// machine and both are absent on a fork's CI, so the tier self-skips — otherwise
// nobody without a licensed corpus could run the suite at all.
//
// That kindness has the usual price. A skipped evaluation reports the same green
// as an evaluation where every field matched, and of the three tiers this is the
// one where the difference is least visible: there is no missing database in the
// logs, just a score that was never computed. A job that has declared the
// evaluation mandatory sets `REQUIRE_EVAL_SET=1`.
//
// Same two mechanisms as the chaos tier, and the same division of labour: this
// helper is per-site and lets a spec name WHICH prerequisite was missing (the
// corpus or the key — they are fixed differently), while `requireNoSkips` on
// `runIntegrationSuite` is the tier-wide backstop that no new spec can outgrow.
import { requiredRun } from './required_run.js'

const POLICY = requiredRun('REQUIRE_EVAL_SET', {
  proof: 'model-evaluation run',
  because:
    'A required evaluation must not self-skip: the golden set is the test, and a ' +
    'tier that scored nothing has measured no model.',
})

/** True when a job declared a scored evaluation run mandatory (`REQUIRE_EVAL_SET=1`). */
export function evalSetRequired(): boolean {
  return POLICY.required()
}

/**
 * Throw the shared "refusing to pass by skipping" error when {@link evalSetRequired}
 * is set; a no-op otherwise, so a machine with no corpus still self-skips. `detail`
 * names the concrete reason the evaluation cannot run (golden set directory empty,
 * provider credentials absent, ...).
 */
export function failLoudIfEvalSetRequired(detail: string): void {
  POLICY.failLoudIfRequired(detail)
}
