/**
 * "The doctor never harms the patient", made into data.
 *
 * Every issue the doctor can auto-fix is registered here with the do-no-harm effect
 * class its envelope guarantees, and every issue it deliberately leaves for a human is
 * in {@link SURFACE_ONLY} with a one-line reason.
 *
 * ## WHAT STANDS ON IT, corrected on 2026-12-23
 *
 * This paragraph claimed three machine checks and none of them was in this tree: the spec it named
 * was lost in the carry, and no module read the table, so it constrained nothing. Two exist now, and
 * the third does not and says so:
 *
 *  - C1 (descriptor completeness) is enforced where a fix RUNS. Each envelope asks
 *    {@link envelopeRefusal} before it touches a tenant, so a code with no descriptor, or one
 *    declared for a different envelope, is recorded as not fixed and nothing is changed.
 *  - C2 (coverage completeness) is `fix_coverage_completeness.spec.ts`, which reads the codes out of
 *    the modules under `src/health` and holds them against the two tables in both directions: a
 *    code in neither fails, and so does an entry nothing emits any more.
 *  - Do-no-harm behavior, meaning each effect class exercised against a real Postgres, is NOT
 *    WITNESSED here. The resilience and fault-injection specs the old package had for it were not
 *    carried, so an effect class is what the envelope was written to honour and not what a run has
 *    shown.
 *
 * The effect classes form a lattice of increasing invasiveness, and each maps to the
 * envelope that enforces it (see {@link FixEffectClass}).
 */

/**
 * The do-no-harm class a fix's envelope guarantees, ordered by how much it may touch:
 *  - `operational-only`  — resets in-memory/Redis runtime state (a circuit breaker).
 *    Touches NO tenant data, schema, or lifecycle status.
 *  - `status-only`       — a single lifecycle-status column write on the tenant row.
 *    No DDL, no tenant-schema data. Enforced by {@link applyFix}'s status-only mutate.
 *  - `additive-only`     — forward migrations only (provision-if-missing, migrate-up).
 *    NEVER drop/reset/down/rollback. Enforced by the healer doctrine + the benign
 *    duplicate-object net (a collision is surfaced, never a destructive retry).
 *  - `physical-identity` — rewrites metadata (one `adonis_schema.name`) with ZERO DDL
 *    and asserts the affected tables' data fingerprint is byte-identical before and
 *    after, INSIDE the transaction. Enforced by {@link reconcileTenantLedger} gate 12.
 */
export type FixEffectClass =
  | 'operational-only'
  | 'status-only'
  | 'additive-only'
  | 'physical-identity'

/** Which envelope applies a fix — the property harness targets each by name. */
export type FixEnvelope = 'circuit' | 'status' | 'heal' | 'reconcile'

/** The independent health axes a fix can move toward ⊤ (see the health lattice). */
export type HealthAxis =
  | 'lifecycle'
  | 'storage'
  | 'ledger-fidelity'
  | 'runtime-circuit'
  | 'recoverability'

/** A registered auto-fix and the do-no-harm contract it must honour. */
export interface SafeFix {
  /** The `DiagnosisIssue.code` this fix repairs. */
  code: string
  /** The health axis the fix moves toward health. */
  healthAxis: HealthAxis
  /** The do-no-harm class the envelope guarantees. */
  effectClass: FixEffectClass
  /** The envelope that applies (and enforces) the fix. */
  envelope: FixEnvelope
}

/**
 * The full fix registry. A fixable check's issue code MUST appear here, because the envelope that
 * would apply the fix refuses one that does not (see {@link envelopeRefusal}).
 */
export const SAFE_FIXES: readonly SafeFix[] = [
  // Heal (additive-only): provision-if-missing + migrate-up + seed; never destructive.
  {
    code: 'tenant_failed',
    healthAxis: 'recoverability',
    effectClass: 'additive-only',
    envelope: 'heal',
  },
  { code: 'schema_missing', healthAxis: 'storage', effectClass: 'additive-only', envelope: 'heal' },
  {
    code: 'migrations_never_ran',
    healthAxis: 'storage',
    effectClass: 'additive-only',
    envelope: 'heal',
  },
  {
    code: 'migration_behind',
    healthAxis: 'ledger-fidelity',
    effectClass: 'additive-only',
    envelope: 'heal',
  },
  // Reconcile (physical-identity): rewrite one ledger row, zero DDL, data byte-identical.
  {
    code: 'migration_relocated',
    healthAxis: 'ledger-fidelity',
    effectClass: 'physical-identity',
    envelope: 'reconcile',
  },
  // Status-only: a single lifecycle-status column write, no DDL, no data.
  {
    code: 'provisioning_stalled',
    healthAxis: 'lifecycle',
    effectClass: 'status-only',
    envelope: 'status',
  },
  {
    code: 'lifecycle_status_divergence',
    healthAxis: 'lifecycle',
    effectClass: 'status-only',
    envelope: 'status',
  },
  // Operational-only: reset the runtime circuit; touches no tenant data or status.
  {
    code: 'circuit_open',
    healthAxis: 'runtime-circuit',
    effectClass: 'operational-only',
    envelope: 'circuit',
  },
]

export const SAFE_FIX_BY_CODE: ReadonlyMap<string, SafeFix> = new Map(
  SAFE_FIXES.map((f) => [f.code, f])
)

/**
 * Why `envelope` must not act on `code`, or `null` when the registry says it may.
 *
 * This is the read that makes the table a control. It returns the reason rather than throwing,
 * because every envelope already records a refusal on the issue it was handed and one refused fix
 * must not abort the run.
 */
export function envelopeRefusal(code: string, envelope: FixEnvelope): string | null {
  const fix = SAFE_FIX_BY_CODE.get(code)
  if (fix === undefined) {
    return `no safe fix is registered for "${code}", so nothing was changed`
  }
  if (fix.envelope !== envelope) {
    return (
      `"${code}" is registered for the ${fix.envelope} envelope and was sent to the ` +
      `${envelope} one, so nothing was changed`
    )
  }
  return null
}

/**
 * Every issue code the doctor deliberately does NOT auto-fix, with the reason. The
 * reason falls in one of four buckets: `infra` (platform-wide; a fix is an ops action,
 * not a tenant repair), `ambiguous` (the safe action depends on intent a machine cannot
 * infer), `data-loss` (any automatic action risks destroying data), or `probe-failure`
 * (the check could not read its input, so there is nothing to fix). A code here is a
 * DELIBERATE decision, re-triaged whenever `fix_coverage_completeness.spec.ts` flags a new code.
 *
 * Its subject is `src/health`, which is where every check the doctor runs lives. The plugin doctor
 * reports through the same issue type from `src/plugin`, has no `--fix` at all, and is not listed.
 */
export const SURFACE_ONLY: ReadonlyMap<string, string> = new Map([
  // Platform infrastructure — an ops action, never a per-tenant auto-fix.
  ['lucid_unavailable', 'infra: Lucid/DB unreachable — an operator action, not a tenant fix'],
  ['membership_gate_missing', 'infra: no authorizer wired — a config decision for the host'],
  ['pool_near_saturation', 'infra: raise the pool ceiling — an ops capacity decision'],
  ['pool_pending_acquires', 'infra: connection demand exceeds the pool — an ops decision'],
  ['pgbouncer_mode_unknown', 'infra: PgBouncer pooling mode — an ops/config decision'],
  ['pgbouncer_pooling_mode', 'infra: reports the declared PgBouncer pooling mode — informational'],
  ['replica_points_at_primary', 'infra: replica config points at the primary — ops fix'],
  ['replica_not_in_recovery', 'infra: the configured replica is not a replica — ops fix'],
  ['replica_lag_critical', 'infra: replication lag — an ops/replication concern'],
  ['replica_lag_high', 'infra: replication lag — an ops/replication concern'],
  ['replica_unreachable', 'infra: the replica is unreachable — an ops concern'],
  ['app_role_superuser', 'infra: the app DB role is superuser — a security/ops hardening'],
  ['driver_contract', 'infra: the active driver does not support the probe — a config concern'],
  ['unknown_driver', 'infra: unrecognised isolation driver — a config concern'],
  [
    'vector_extension_missing',
    'infra: pgvector needs a privileged CREATE EXTENSION — an ops action',
  ],
  [
    'audit_immutability_triggers_origin_only',
    'infra: re-arming a trigger is DDL run by an operator',
  ],
  [
    'platform_designated_roles_empty',
    'infra: which role may sweep the fleet is an operator decision',
  ],
  [
    'platform_designated_roles_seeded',
    'infra: moving sweeps off the serving role is an ops change',
  ],
  ['runtime_role_acknowledged', 'infra: a posture the host admitted with a flag of its own'],
  ['worm_scope_seam_not_canonical', 'infra: which scope seam the chain writer gets is host wiring'],
  [
    'worm_unscoped_appends_acknowledged',
    'infra: a posture the host admitted with a flag of its own',
  ],
  // Ambiguous — the correct action needs human intent.
  [
    'audit_immutability_triggers_mutable',
    'ambiguous: a disarmed audit trigger may be tamper evidence, so look before re-arming it',
  ],
  [
    'audit_immutability_trigger_bodies_disagree',
    'ambiguous: a repointed audit trigger is tamper evidence, and a rewrite would destroy it',
  ],
  [
    'platform_designated_role_absent',
    'ambiguous: a renamed role and a revoked one leave the same orphan row',
  ],
  ['long_running_query', 'ambiguous: a slow backend may be a migration, and ending it is a choice'],
  [
    'long_running_query_critical',
    'ambiguous: a slow backend may be a migration, and ending it is a choice',
  ],
  [
    'migration_corrupt',
    'ambiguous: a removed/rolled-back/squashed migration — review before acting',
  ],
  ['schema_orphan', 'ambiguous: a schema with no tenant row — could be retained or leaked'],
  [
    'lifecycle_deleted_without_timestamp',
    'ambiguous: status=deleted with no deletedAt — needs review',
  ],
  [
    'schema_retention_expired',
    'ambiguous: past-retention soft-deleted schema — a retention decision',
  ],
  ['queue_failed_jobs', 'ambiguous: failed jobs — retry vs discard is an operator decision'],
  ['queue_delayed_backlog', 'ambiguous: a delayed-job backlog — an operator decision'],
  ['queue_stalled', 'ambiguous: stalled jobs — an operator decision'],
  // Probe failure — the check could not read its input; nothing to fix.
  ['migration_drift_unavailable', 'probe-failure: could not compute the source migration set'],
  ['migration_drift_inspect_failed', 'probe-failure: could not read a tenant migration ledger'],
  ['migration_inspect_failed', 'probe-failure: could not inspect migration state'],
  [
    'audit_immutability_triggers_undetermined',
    'probe-failure: could not resolve the isolation driver',
  ],
  ['audit_immutability_triggers_unknown', 'probe-failure: could not read the audit triggers'],
  [
    'platform_designated_roles_undetermined',
    'probe-failure: could not resolve the isolation driver',
  ],
  ['platform_designated_roles_unreadable', 'probe-failure: could not read the designated set'],
  [
    'runtime_role_posture_unknown',
    'probe-failure: the serving role was never read in this process',
  ],
  ['worm_scope_seam_unknown', 'probe-failure: no chain writer was constructed in this process'],
  ['queue_inspect_failed', 'probe-failure: could not inspect the queue'],
  ['vector_check_unreachable', 'probe-failure: could not reach the tenant to probe pgvector'],
])
