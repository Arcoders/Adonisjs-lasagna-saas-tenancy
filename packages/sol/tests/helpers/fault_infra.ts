// Fault-injection run policy, the chaos-tier sibling of `real_pg.ts`. Boot-safe:
// reads one env var and imports nothing app-dependent.
//
// The chaos tier injects real mid-flight faults, so every spec in it begins by
// checking that Postgres and Redis are actually there and self-skips when they are
// not — a dev without infra should not be blocked. The cost of that kindness is
// that the tier's green is indistinguishable from the tier never having run: each
// self-skip is written as `assert.isTrue(true, 'skipped: no Postgres')`, an
// assertion that cannot fail, so a runner with no infra reports the whole tier
// passing while injecting no faults at all.
//
// A job that has declared chaos mandatory sets `REQUIRE_FAULT_INFRA=1`. Same shape
// and reasoning as `REQUIRE_REAL_PG`, because the failure it prevents is identical:
// green is not the same as verified. The shape itself is `required_run.ts`.
//
// TWO MECHANISMS, and the difference matters. This helper is the per-site one, and
// on its own it only covers the sites that call it — which is exactly how a claim
// that "a would-be self-skip is now a HARD failure" would be false for the nine
// files in the tier that gate with japa's `.skip(() => !ready)` instead. The
// tier-wide property comes from the OTHER mechanism: `runIntegrationSuite` takes
// `requireNoSkips`, which the chaos entry point sets from `faultInfraRequired()`,
// and that fails the run if ANY test self-skipped for ANY reason. That one needs no
// per-spec wiring and cannot be outgrown when the tier adds a twelfth file.
//
// So: use this helper when a spec wants to explain WHICH dependency was missing;
// rely on `requireNoSkips` for the guarantee that nothing skipped at all.
import { requiredRun } from './required_run.js'

const POLICY = requiredRun('REQUIRE_FAULT_INFRA', {
  proof: 'fault-injection proof',
  because:
    'A required chaos run must not self-skip: the faults are the test, and a tier ' +
    'that injected none is not a tier that passed.',
})

/** True when a job declared a real fault-injection run mandatory (`REQUIRE_FAULT_INFRA=1`). */
export function faultInfraRequired(): boolean {
  return POLICY.required()
}

/**
 * Throw the shared "refusing to pass by skipping" error when
 * {@link faultInfraRequired} is set; a no-op otherwise, so a local run without
 * infra still self-skips. `detail` names the concrete reason the chaos proof
 * cannot run (Postgres unreachable, Redis unreachable, ...).
 */
export function failLoudIfFaultInfraRequired(detail: string): void {
  POLICY.failLoudIfRequired(detail)
}
