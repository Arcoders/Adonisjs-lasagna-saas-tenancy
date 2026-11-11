// Real-Postgres run policy shared by the satellite integration helpers (crypto,
// AI). Boot-safe: reads only an env var and imports nothing app-dependent, so it
// can live on the eager main barrel (unlike the lucid-backed helpers on /testing).
//
// This mirrors core's `RLS_DB_USER` / `PLUGIN_RO_DB_USER` fail-loud gate. A
// satellite's real-PG helper self-skips when Postgres is unreachable LOCALLY, so a
// dev without infra is not blocked. But a CI job that has declared real Postgres
// mandatory sets `REQUIRE_REAL_PG=1`; when it is set, the helper must turn a
// would-be self-skip into a HARD failure instead. Otherwise a PG-less,
// non-CREATEDB, or otherwise hardened runner ships the crown-jewel real-PG proofs
// green by silently skipping them (green ≠ verified).
//
// The mechanism is `required_run.ts`, shared with the chaos and evaluation gates;
// what stays here is the wording, because the reason a skip is unacceptable is
// different for each of the three.
import { requiredRun } from './required_run.js'

const POLICY = requiredRun('REQUIRE_REAL_PG', {
  proof: 'real-Postgres proof',
  because:
    'A required real-PG integration/e2e run must not self-skip ' +
    '(see .github/workflows/ci.yml).',
})

/** True when a CI job declared a real Postgres run mandatory (`REQUIRE_REAL_PG=1`). */
export function realPgRequired(): boolean {
  return POLICY.required()
}

/**
 * Throw the shared "refusing to pass by skipping" error when {@link realPgRequired}
 * is set; a no-op otherwise (local self-skip is fine). `detail` names the concrete
 * reason the real-PG proof cannot run (PG unreachable, role lacks CREATEDB, ...).
 */
export function failLoudIfRealPgRequired(detail: string): void {
  POLICY.failLoudIfRequired(detail)
}
