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
import wormScopeSeamCheck from './unpublished/worm_scope_seam_check.js'
import immutabilityTriggersCheck from './unpublished/immutability_triggers_check.js'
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
 * WAVE 8 ADDS A FOURTH LINE, `audit_immutability_triggers`, and it is the one check in this list that
 * `13-audit-worm.md` DISCUSSES the registration of, in section 8's decision 7, which recommends it be
 * opt-in. That recommendation rests on the premise this docblock's last paragraph refutes, that this
 * list is opt-in, and the decision's own stated cost is that "a host that registers nothing never
 * reads `readImmutabilityTriggers()` at all, so between WRM-05's wave and wave 10 sol publishes a
 * reader whose only guaranteed consumer is its own mutant". In this tree the premise is false and the
 * cost is therefore avoidable at no price: the check joins the list every host already gets, and the
 * weaker posture the decision was choosing between is not on offer here. The decision's own
 * counter-argument is the one that survives and it argues for this placement, that the check reads a
 * control sol's own migrations installed, so a host that took the migration and declines the check is
 * in a state sol created and cannot see.
 *
 * WAVE 8 ALSO ADDS A THIRD POSTURE LINE, `worm_scope_seam`, and it is here rather than opt-in because
 * what it reports is a state sol's own published type created. WRM-07 makes the chain writer's
 * tenancy-scope seam required, which removes the unwired seam and leaves the ECHO expressible: a
 * host can answer `{ kind: 'scoped' }` with the row's own tenant and the writer then compares a
 * value against itself. The invariant says that is made conspicuous rather than impossible, and a
 * line nobody is registered to read would make it neither.
 *
 * AND THIS LIST IS NOT OPT-IN, WHICH CORRECTS THREE DESIGN DOCUMENTS WHERE A READER MEETS IT.
 * `13-audit-worm.md`'s honesty bound and `16-health-doctor.md`'s open decision 2 both describe
 * `builtInChecks` as an opt-in set, and in this tree `boot/diagnostics_wiring.ts` registers every
 * member of it into `DoctorService` inside the container factory, unconditionally, on every host
 * that boots the provider. What a host opts into is RUNNING the doctor at all, and what the two
 * excluded checks above are opting out of is this list. So a check added here is reached by every
 * doctor run, which is a stronger reachability claim than either document makes and is recorded here
 * because the weaker one was cited as a limit.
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
  wormScopeSeamCheck,
  immutabilityTriggersCheck,
]
