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
]
