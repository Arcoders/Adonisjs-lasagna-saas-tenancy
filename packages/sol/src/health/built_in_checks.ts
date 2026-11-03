import schemaDriftCheck from './unpublished/schema_drift_check.js'
import migrationStateCheck from './unpublished/migration_state_check.js'
import migrationDriftCheck from './unpublished/migration_drift_check.js'
import tenantLifecycleCheck from './unpublished/tenant_lifecycle_check.js'
import circuitBreakerCheck from './unpublished/circuit_breaker_check.js'
import queueStuckCheck from './unpublished/queue_stuck_check.js'
import provisioningStalledCheck from './unpublished/provisioning_stalled_check.js'
import failedTenantsCheck from './unpublished/failed_tenants_check.js'
import replicaLagCheck from './unpublished/replica_lag_check.js'
import connectionPoolCheck from './unpublished/connection_pool_check.js'
import longRunningQueriesCheck from './unpublished/long_running_queries_check.js'
import membershipGateCheck from './unpublished/membership_gate_check.js'
import pgBouncerCheck from './unpublished/pgbouncer_check.js'
import designatedRolesCheck from './unpublished/designated_roles_check.js'
import runtimeRolePostureCheck from './unpublished/runtime_role_posture_check.js'
import type { DoctorCheck } from './types.js'

/**
 * The ordered list of default diagnostic checks the multitenancy provider registers into
 * `DoctorService` at boot, covering failed and stalled tenant provisioning, the
 * status/deletedAt lifecycle, schema drift, migration state and migration drift (behind
 * head), the circuit breaker, stuck queues, replica lag, connection pool usage,
 * long-running queries, and the membership gate. The checks a host opts into are
 * deliberately excluded: `pgvectorExtensionCheck` would always error on a host without the
 * vector extension, and the metrics package registers its own freshness check, which would
 * always warn on an empty metrics table.
 *
 * WAVE 4 ADDS TWO, AND BOTH REPORT A POSTURE RATHER THAN A FAULT. `runtime_role_posture` lists the
 * ISO-15 findings a flag admitted at boot, because the boot only WARNS about them and a warning is a
 * line that scrolls past; `platform_designated_roles` says which of ISO-13's two postures the host is
 * in, because from outside the database the seeded set and a deliberate narrowing are
 * indistinguishable and one of them is worth nothing. Neither is excluded the way the opt-in checks
 * are: both are silent on a driver that declares no engine backstop, through that driver's own
 * `protection` rather than through its name, so neither reports a finding on `sqlite-memory`.
 *
 * @see DoctorCheck
 */
export const builtInChecks: DoctorCheck[] = [
  failedTenantsCheck,
  provisioningStalledCheck,
  tenantLifecycleCheck,
  schemaDriftCheck,
  migrationStateCheck,
  migrationDriftCheck,
  circuitBreakerCheck,
  queueStuckCheck,
  replicaLagCheck,
  connectionPoolCheck,
  longRunningQueriesCheck,
  membershipGateCheck,
  pgBouncerCheck,
  runtimeRolePostureCheck,
  designatedRolesCheck,
]
