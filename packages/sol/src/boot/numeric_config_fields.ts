/**
 * The single declarative registry of numeric config tunables and their bounds,
 * the exact mirror of {@link ../providers/secret_config_fields.js SECRET_CONFIG_FIELDS}.
 * Range validation used to be a hand-written list of `atLeast(...)` / `inRange(...)`
 * calls in `assertConfigBounds`, so a new numeric tunable could ship with no bound
 * simply by no one adding a line.
 *
 * `assertConfigBounds` now iterates this list and enforces min/max on every
 * `enforce: true` field at boot, so adding a bounded tunable is one row here. The
 * `numeric_fields_bounded` architectural guard asserts that EVERY numeric leaf in
 * the config type is registered (bounded, or explicitly exempt with a reason), so
 * a new numeric field cannot ship without a conscious bounds decision.
 *
 * Coverage is checked by LEAF NAME (last path segment), matching the secrets
 * guard: several fields share a leaf (`port`, `db`), so one entry per leaf covers
 * every path carrying it.
 */
import { MAX_PLATFORM_SESSION_HORIZON_MS, MAX_SCOPE_HORIZON_MS } from '../scope/horizon.js'
import { MAX_OPERATIONAL_CONNECTION_BUDGET } from '../isolation/unpublished/operational_budget.js'
import { MAX_DEPLOYMENT_NODES } from '../isolation/unpublished/derive_connection_ceiling.js'

export interface NumericConfigField {
  /** Dotted path under the multitenancy config (navigated only for enforced fields). */
  path: string
  /** Whether the boot check enforces the bounds. Exempt fields are registered for guard coverage only. */
  enforce: boolean
  /** Minimum (inclusive). Required when `enforce`. */
  min?: number
  /** Maximum (inclusive). Optional; when set the field is range-checked, else lower-bounded. */
  max?: number
  /** Why an exempt (`enforce: false`) field is not bounds-checked. */
  reason?: string
}

export const NUMERIC_CONFIG_FIELDS: readonly NumericConfigField[] = [
  // SCP-01's horizon. The max is the IMPORTED constant and not a number re-typed here, which is
  // what `00-foundation.md`'s discipline rule 3 asks for in those words: the `MAX_*` imported into
  // config validation. The row below it, `operationalConnectionBudget`, mirrored its own cap by
  // hand until this pass and now imports it too.
  { path: 'scope.horizonMs', enforce: true, min: 1, max: MAX_SCOPE_HORIZON_MS },
  // SCP-05's horizon, the same construct over the second object. This bound is the WEAKER of the two
  // this value passes, and that is worth knowing where the row is: the ledger's open function caps
  // the horizon again in SQL, which is the enforcement that counts, because the open function runs
  // for any caller holding the runtime role and a cap living only here would bound sol's own mint and
  // nothing else. **Observed**, `_evidence/review-2026-09-16/engine/RESULT.txt` [N20].
  {
    path: 'platform.sessionHorizonMs',
    enforce: true,
    min: 1,
    max: MAX_PLATFORM_SESSION_HORIZON_MS,
  },
  // --- Enforced: identical bounds to the pre-registry assertConfigBounds. ---
  { path: 'isolation.maxTenantConnections', enforce: true, min: 1 },
  { path: 'isolation.maxTenantConnectionsHardCeiling', enforce: true, min: 1 },
  { path: 'isolation.evictionGracePeriodMs', enforce: true, min: 0 },
  // The derived ceiling's two terms. The max is the imported constant per discipline rule 3, and it
  // is a real bound rather than a round number: above it, the share of any server a host can buy
  // cannot hold even the three connections sol opens outside any pool, so the fit refusal would
  // fire for every configuration anyway and this only makes the diagnostic arrive here instead.
  { path: 'isolation.deploymentNodes', enforce: true, min: 1, max: MAX_DEPLOYMENT_NODES },
  // Lower-bounded only: a headroom larger than the server has is caught by the fit refusal at boot,
  // which can say what the server actually reported, and a bound written here could not.
  { path: 'isolation.reservedConnectionHeadroom', enforce: true, min: 0 },
  // The runtime clamp to the ceiling bounds it further. The cap was the literal 64 with a comment
  // saying it mirrored MAX_OPERATIONAL_CONNECTION_BUDGET, which is two spellings of one fact and
  // exactly what discipline rule 3 forbids; it is the constant now, caught while adding the row
  // above.
  {
    path: 'isolation.operationalConnectionBudget',
    enforce: true,
    min: 1,
    max: MAX_OPERATIONAL_CONNECTION_BUDGET,
  },
  // F2 warm pool: connections pre-opened per declared tenant. The absolute
  // ceiling still caps the total open connections.
  { path: 'isolation.warmPool.count', enforce: true, min: 1, max: 32 },
  { path: 'tenantReadReplicas.maxReplicaConnections', enforce: true, min: 1 },
  { path: 'circuitBreaker.threshold', enforce: true, min: 1, max: 100 },
  { path: 'circuitBreaker.resetTimeout', enforce: true, min: 1 },
  { path: 'circuitBreaker.rollingCountTimeout', enforce: true, min: 1 },
  // 0 is a valid opossum value: it disables the minimum-volume gate.
  { path: 'circuitBreaker.volumeThreshold', enforce: true, min: 0 },
  { path: 'circuitBreaker.maxTrackedCircuits', enforce: true, min: 1 },
  { path: 'queue.attempts', enforce: true, min: 1 },
  { path: 'queue.defaultConcurrency', enforce: true, min: 1 },
  { path: 'queue.maxOpenQueues', enforce: true, min: 1 },
  { path: 'queue.queueIdleGraceMs', enforce: true, min: 0 },
  { path: 'resolver.cache.ttlMs', enforce: true, min: 1 },
  { path: 'resolver.cache.maxEntries', enforce: true, min: 1 },
  { path: 'plugins.limits.maxAuthorizers', enforce: true, min: 1 },
  { path: 'plugins.limits.maxMiddleware', enforce: true, min: 1 },
  { path: 'plugins.limits.maxCapabilities', enforce: true, min: 1 },
  { path: 'plugins.limits.maxSchedules', enforce: true, min: 1 },
  { path: 'plugins.limits.authorizerDeadlineMs', enforce: true, min: 1 },
  // The two `impersonation.*` rows were removed on 2026-11-06 with the config block they bounded;
  // see `secret_config_fields.ts` for why. Finding 13 of the round of 2026-11-05.
  { path: 'maintenance.retryAfterSeconds', enforce: true, min: 1 },

  // --- Exempt: registered for drift coverage, not bounds-checked. Each carries
  // why a floor would add nothing (or would risk breaking a valid config). These
  // are candidates to promote to `enforce: true` later, deliberately. ---
  {
    path: 'schemaCacheTtl',
    enforce: false,
    reason: 'schema-cache TTL; correctness-neutral, unused when the cache is off',
  },
  {
    path: 'maintenanceSchedule.backupHour',
    enforce: false,
    reason:
      'hour-of-day for the scheduled backup; a wrong hour only shifts WHEN maintenance runs, never correctness/isolation',
  },
  {
    path: 'maintenanceSchedule.migrateAllHour',
    enforce: false,
    reason: 'hour-of-day for the scheduled migrate-all; correctness-neutral like backupHour',
  },
  {
    path: 'queue.redis.port',
    enforce: false,
    reason: 'operator-managed Redis endpoint; a bad port fails loudly at connect',
  },
  {
    path: 'queue.redis.db',
    enforce: false,
    reason: 'operator-managed Redis logical DB index',
  },
  {
    path: 'cache.ttl',
    enforce: false,
    reason: 'cache TTL seconds; correctness-neutral (0 disables)',
  },
  {
    path: 'cache.redis.port',
    enforce: false,
    reason: 'operator-managed Redis endpoint; a bad port fails loudly at connect',
  },
  {
    path: 'cache.redis.db',
    enforce: false,
    reason: 'operator-managed Redis logical DB index',
  },
  {
    path: 'onboarding.wizardTtl',
    enforce: false,
    reason: 'onboarding-wizard TTL; feature-scoped and correctness-neutral',
  },
  {
    path: 'softDelete.retentionDays',
    enforce: false,
    reason: 'soft-delete retention days; any non-negative value is valid and purge is opt-in',
  },
  // The three `plans.*` rows were removed on 2026-11-06. They were exempt rows registered for
  // guard coverage of config paths that `044cf63` deleted along with `PlansConfig`, so they named
  // paths no published type declares any more. Harmless, since `assertConfigBounds` skips an exempt
  // row before navigating it, which is what a lens of the round measured and then retracted its
  // finding on; removed because a registry of paths is worth less the moment some of its paths
  // cannot exist.
  {
    path: 'tenantReadReplicas.hosts[].port',
    enforce: false,
    reason: 'operator-managed replica endpoint; a bad port fails loudly at connect',
  },
  {
    path: 'health.tenantPoolSaturationThreshold',
    enforce: false,
    reason: '0..1 saturation ratio; defaults to doctor.poolSaturationWarnRatio',
  },
  {
    path: 'doctor.queueStalledMinutes',
    enforce: false,
    reason: 'doctor diagnostic threshold; affects report severity only, never correctness',
  },
  {
    path: 'doctor.replicaLagWarnSeconds',
    enforce: false,
    reason: 'doctor diagnostic threshold; report severity only',
  },
  {
    path: 'doctor.replicaLagErrorSeconds',
    enforce: false,
    reason: 'doctor diagnostic threshold; report severity only',
  },
  {
    path: 'doctor.longQueryWarnSeconds',
    enforce: false,
    reason: 'doctor diagnostic threshold; report severity only',
  },
  {
    path: 'doctor.longQueryErrorSeconds',
    enforce: false,
    reason: 'doctor diagnostic threshold; report severity only',
  },
  {
    path: 'doctor.poolSaturationWarnRatio',
    enforce: false,
    reason: 'doctor diagnostic 0..1 ratio; report severity only',
  },
  {
    path: 'backup.retention.tiers.intervalHours',
    enforce: false,
    reason:
      'backup satellite config (BackupRetentionConfig), not a core MultitenancyConfig tunable',
  },
  {
    path: 'backup.retention.tiers.keepLast',
    enforce: false,
    reason:
      'backup satellite config (BackupRetentionConfig), not a core MultitenancyConfig tunable',
  },
]

/** The leaf names (last path segment, minus any `[]`) covered by the registry. */
export function registeredNumericLeafNames(): Set<string> {
  return new Set(NUMERIC_CONFIG_FIELDS.map((f) => f.path.split('.').pop()!.replace(/\[\]$/, '')))
}
