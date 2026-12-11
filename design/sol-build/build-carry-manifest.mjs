#!/usr/bin/env node
/**
 * Generates CARRY-MANIFEST.md: every file wave 2 has to decide about, with where it lands, which
 * sol entry publishes it, and whether it is carried, rewritten or dropped.
 *
 * WHY IT EXISTS, AND WHY `CROSSWALK.md` IS NOT IT.
 * `DECISION-2026-09-19-greenfield-execution.md` section E measured the hole and named this table as
 * the answer. `04-crosswalk.md` maps the 157 symbols a production consumer imports; the frozen
 * package holds 368 carriable files, of which 106 declare a symbol that map places and 262 have no
 * guidance of any kind. Those two numbers read 86 and 260 until 2026-09-24, when the count stopped
 * ignoring the files whose symbols the table sends OUT of the package. So decision 2's phrase "following `04-crosswalk.md`'s placement map" named
 * an artefact covering a fifth of the job, and the other four fifths were a set of decisions nobody
 * had written down. `CROSSWALK.md` stays exactly what it is; this table is per FILE and the two
 * answer different questions.
 *
 * THE UNROWED COUNT IS THE POINT OF THE FIRST COMMIT. It lands at 368 with an empty map, which is
 * the honest state: every file is a decision nobody has taken. It only shrinks, the same discipline
 * `invariant-debt.json`, `anchor-debt.json` and `build-abi-partition.mjs`'s `UNOWNED_CEILING`
 * already use here, and the rule wave 2 inherits is that it reaches ZERO before the first file is
 * carried. A carry that starts with rows missing is a carry whose gaps are discovered one compile
 * error at a time, which is how the tree this replaces came to hold 120 files nothing imports.
 *
 * WHAT IS BY HAND AND WHAT IS MEASURED. `PLACEMENT` below is by hand: every row is a decision. The
 * subject it is taken over is measured, and it is `_evidence/carry-surface.json`, a census of the
 * package frozen at `e861abd` that no run of this generator can reach. That split is forced rather
 * than chosen: `check-generators-honour-check.mjs` runs every generator with no arguments in a
 * scratch tree holding `design/` and `scripts/`, so a generator that walked the frozen monorepo
 * would fail that gate in CI and pass on one machine.
 *
 * THE ENTRY SET IS READ FROM THE DOCUMENT THAT OWNS IT rather than retyped here. `03-abi.md`
 * section 3 is where sol's entry points are decided, and the set changed under three committed
 * records that went on saying seventeen and eighteen: `20-execution.md` still says it in three
 * places and `22-manifest.md` in one. A copy here would have been the fifth place to correct.
 *
 * WHAT IT CANNOT TELL. Whether a placement is RIGHT. It checks that a row names a file that exists,
 * an entry that exists, a verdict inside a closed set, a destination inside sol and claimed by no
 * other file, and a destination `anchor-debt.json` does not give to a wave BEFORE the carry. It cannot tell whether
 * `src/services/tenant_service.ts` belongs at the path somebody typed beside it, and no gate here
 * can: that is what the review of the second commit is for.
 *
 * Run:    node design/sol-build/build-carry-manifest.mjs
 * Check:  node design/sol-build/build-carry-manifest.mjs --check
 * Test:   node design/sol-build/build-carry-manifest.mjs --self-test
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs'

/**
 * A committed input, or a refusal that names it and says how it is made.
 *
 * `readFileSync` on an absent census died on a raw `node:fs` stack with exit 1, which this
 * bundle reads as a finding rather than as a missing file, and the census is exactly the file a
 * person without the frozen monorepo does not have. Found by the executor lens of the closing
 * round of 2026-09-21; `build-abi-partition.mjs` carried the same shape and is repaired with it.
 */
function required(path, how) {
  if (existsSync(path)) return readFileSync(path, 'utf8')
  console.error(`${path} is not here, and this generator is a pure function of it. ${how}`)
  process.exit(1)
}

const CENSUS = 'design/sol-build/_evidence/carry-surface.json'
const ABI = 'design/sol-build/03-abi.md'
const ANCHORS = 'design/sol-build/anchor-debt.json'
const CROSSWALK = 'design/sol-build/CROSSWALK.md'
const LAYOUT = 'design/sol-build/24-layout.md'
const WAVE_EDITS = 'design/sol-build/wave-edits.json'
const INVARIANTS = 'design/sol-build/INVARIANTS.md'
const OUT = 'design/sol-build/CARRY-MANIFEST.md'

/**
 * The closed set of verdicts. A row naming anything else is a violation, not a fifth verdict.
 *
 * `departs` IS THE FOURTH AND IT WAS TAKEN BY THE USER ON 2026-09-22, over a set of three that had
 * said "a row naming anything else is a violation, not a fourth verdict". The three folded two
 * different decisions into `dropped`, whose legend reads "Nothing lands. The file's absence is the
 * decision": a file nothing needs any more, and a file that lands in one of the seven packages wave
 * 10 builds. Roughly sixty rows are the second kind and twenty of them are decided outright by
 * `CROSSWALK.md`, which already sends their symbols to `@adonisjs-lasagna/metrics` and its
 * siblings. That is `01-diagnosis.md`'s R6 shape, an absence conflated with a value, committed
 * inside the instrument built to keep it out, and the cost of leaving it was that wave 10 would
 * re-derive `02-boundary.md`'s membership test from nothing: its section names seven packages and
 * says nowhere that their code comes from the frozen tree.
 */
export const VERDICTS = ['carried', 'rewritten', 'dropped', 'departs']

/**
 * The packages a `departs` row may name, which is the set wave 10 builds.
 *
 * `20-execution.md`'s wave 10 reads "`metrics`, `webhooks`, `branding`, `feature-flags`,
 * `impersonation`, `compliance`, plus the `quotas` engine as a seventh package", and
 * `02-boundary.md` section 5 is where each of the seven was decided against the membership test.
 * The list is written here because neither sentence is machine readable, and {@link validate}
 * holds it against `CROSSWALK.md`: every package that table sends a symbol to must appear here, so
 * a satellite added to the design and not to this constant is a red run rather than a quiet one.
 */
export const SATELLITES = [
  '@adonisjs-lasagna/branding',
  '@adonisjs-lasagna/compliance',
  '@adonisjs-lasagna/feature-flags',
  '@adonisjs-lasagna/impersonation',
  '@adonisjs-lasagna/metrics',
  '@adonisjs-lasagna/quotas',
  '@adonisjs-lasagna/webhooks',
]

/** The word a row uses when sol publishes the file from no entry at all. */
export const UNPUBLISHED = 'unpublished'

/** Everything a carried file lands under. A destination outside it is not sol's to write. */
export const DESTINATION_ROOT = 'packages/sol/'

/** The wave that carries. A destination `anchor-debt.json` gives to another wave is a contradiction. */
export const CARRY_WAVE = 2

/**
 * Where each file of the frozen package lands, as `path: [destination, entry, verdict]`, and for a
 * `rewritten` row a fourth member, the reasons it is rewritten, from {@link REASONS}.
 *
 * Every row is a decision, and the 368 were taken on 2026-09-29 by `DECISION-2026-09-29-carry-rows.md`
 * against `24-layout.md`'s rules, after the demand census was re-derived and four decisions the user
 * took that day. `entry` is a sol entry point from `03-abi.md` section 3, or {@link UNPUBLISHED} when
 * sol ships the file without publishing it. `destination` is a path under `packages/sol/`, a package
 * name for a `departs` row, or the empty string for a `dropped` row.
 */
export const PLACEMENT = {
  'configure.ts': ['packages/sol/src/configure.ts', '.', 'rewritten', ['names-departing', 'old-name', 'split', 'string-paths']],
  'index.ts': ['', 'unpublished', 'dropped'],
  'src/commands/activate_tenant.ts': ['packages/sol/src/commands/activate_tenant.ts', 'unpublished', 'carried'],
  'src/commands/audit_cli_action.ts': ['packages/sol/src/commands/audit_cli_action.ts', 'unpublished', 'carried'],
  'src/commands/commands.json': ['packages/sol/src/commands/commands.json', 'unpublished', 'rewritten', ['names-departing']],
  'src/commands/create_tenant.ts': ['packages/sol/src/commands/create_tenant.ts', 'unpublished', 'carried'],
  'src/commands/destroy_tenant.ts': ['packages/sol/src/commands/destroy_tenant.ts', 'unpublished', 'carried'],
  'src/commands/health_check.ts': ['packages/sol/src/commands/health_check.ts', 'unpublished', 'carried'],
  'src/commands/index.ts': ['', 'unpublished', 'dropped'],
  'src/commands/list_tenants.ts': ['packages/sol/src/commands/list_tenants.ts', 'unpublished', 'carried'],
  'src/commands/main.ts': ['packages/sol/src/commands/main.ts', '/commands', 'carried'],
  'src/commands/migration_task_error.ts': ['packages/sol/src/commands/migration_task_error.ts', 'unpublished', 'carried'],
  'src/commands/plugin_doctor.ts': ['packages/sol/src/commands/plugin_doctor.ts', 'unpublished', 'carried'],
  'src/commands/rollback_tenant_migrations.ts': ['packages/sol/src/commands/rollback_tenant_migrations.ts', 'unpublished', 'carried'],
  'src/commands/run_tenant_migrations.ts': ['packages/sol/src/commands/run_tenant_migrations.ts', 'unpublished', 'carried'],
  'src/commands/setup_backoffice.ts': ['packages/sol/src/commands/setup_backoffice.ts', 'unpublished', 'carried'],
  'src/commands/suspend_tenant.ts': ['packages/sol/src/commands/suspend_tenant.ts', 'unpublished', 'carried'],
  'src/commands/tenant_audit_export.ts': ['packages/sol/src/commands/tenant_audit_export.ts', 'unpublished', 'carried'],
  'src/commands/tenant_compliance_report.ts': ['@adonisjs-lasagna/compliance', 'unpublished', 'departs'],
  'src/commands/tenant_doctor.ts': ['packages/sol/src/commands/tenant_doctor.ts', 'unpublished', 'rewritten', ['formatting']],
  'src/commands/tenant_exec.ts': ['packages/sol/src/commands/tenant_exec.ts', 'unpublished', 'carried'],
  'src/commands/tenant_feature_flag_delete.ts': ['@adonisjs-lasagna/feature-flags', 'unpublished', 'departs'],
  'src/commands/tenant_feature_flag_get.ts': ['@adonisjs-lasagna/feature-flags', 'unpublished', 'departs'],
  'src/commands/tenant_feature_flag_list.ts': ['@adonisjs-lasagna/feature-flags', 'unpublished', 'departs'],
  'src/commands/tenant_feature_flag_set.ts': ['@adonisjs-lasagna/feature-flags', 'unpublished', 'departs'],
  'src/commands/tenant_gdpr_anonymize.ts': ['@adonisjs-lasagna/compliance', 'unpublished', 'departs'],
  'src/commands/tenant_heal.ts': ['packages/sol/src/commands/tenant_heal.ts', 'unpublished', 'carried'],
  'src/commands/tenant_impersonate.ts': ['@adonisjs-lasagna/impersonation', 'unpublished', 'departs'],
  'src/commands/tenant_maintenance.ts': ['packages/sol/src/commands/tenant_maintenance.ts', 'unpublished', 'carried'],
  'src/commands/tenant_metrics_flush.ts': ['@adonisjs-lasagna/metrics', 'unpublished', 'departs'],
  'src/commands/tenant_metrics_rollup.ts': ['@adonisjs-lasagna/metrics', 'unpublished', 'departs'],
  'src/commands/tenant_migrate.ts': ['packages/sol/src/commands/tenant_migrate.ts', 'unpublished', 'carried'],
  'src/commands/tenant_migrate_fresh.ts': ['packages/sol/src/commands/tenant_migrate_fresh.ts', 'unpublished', 'carried'],
  'src/commands/tenant_migrate_rollback.ts': ['packages/sol/src/commands/tenant_migrate_rollback.ts', 'unpublished', 'carried'],
  'src/commands/tenant_purge_expired.ts': ['packages/sol/src/commands/tenant_purge_expired.ts', 'unpublished', 'carried'],
  'src/commands/tenant_queue_stats.ts': ['packages/sol/src/commands/tenant_queue_stats.ts', 'unpublished', 'carried'],
  'src/commands/tenant_repl.ts': ['packages/sol/src/commands/tenant_repl.ts', 'unpublished', 'rewritten', ['imports-departing']],
  'src/commands/tenant_reprovision.ts': ['packages/sol/src/commands/tenant_reprovision.ts', 'unpublished', 'carried'],
  'src/commands/tenant_satellite_remove.ts': ['packages/sol/src/commands/tenant_satellite_remove.ts', 'unpublished', 'carried'],
  'src/commands/tenant_secrets_reencrypt.ts': ['packages/sol/src/commands/tenant_secrets_reencrypt.ts', 'unpublished', 'carried'],
  'src/commands/tenant_seed.ts': ['packages/sol/src/commands/tenant_seed.ts', 'unpublished', 'carried'],
  'src/commands/tenant_vector_provision.ts': ['packages/sol/src/commands/tenant_vector_provision.ts', 'unpublished', 'carried'],
  'src/commands/tenant_webhooks_encrypt_secrets.ts': ['@adonisjs-lasagna/webhooks', 'unpublished', 'departs'],
  'src/commands/tenant_webhooks_retry.ts': ['@adonisjs-lasagna/webhooks', 'unpublished', 'departs'],
  'src/concurrency.ts': ['packages/sol/src/sdk/unpublished/bounded_batch.ts', 'unpublished', 'carried'],
  'src/config.ts': ['packages/sol/src/config.ts', '.', 'rewritten', ['old-name']],
  'src/config_defaults.ts': ['packages/sol/src/boot/config_defaults.ts', 'unpublished', 'carried'],
  'src/config_store.ts': ['packages/sol/src/boot/config_store.ts', 'unpublished', 'rewritten', ['old-name']],
  'src/events/dependency_degraded.ts': ['packages/sol/src/events/unpublished/dependency_degraded.ts', 'unpublished', 'carried'],
  'src/events/index.ts': ['', 'unpublished', 'dropped'],
  'src/events/isthmus_guard_tripped.ts': ['packages/sol/src/events/isthmus_guard_tripped.ts', '/events', 'rewritten', ['doc-comment']],
  'src/events/metric_recorded.ts': ['@adonisjs-lasagna/metrics', 'unpublished', 'departs'],
  'src/events/metrics_flushed.ts': ['@adonisjs-lasagna/metrics', 'unpublished', 'departs'],
  'src/events/quota_tracked.ts': ['@adonisjs-lasagna/quotas', 'unpublished', 'departs'],
  'src/events/tenant_activated.ts': ['packages/sol/src/events/tenant_activated.ts', '/events', 'carried'],
  'src/events/tenant_anonymized.ts': ['@adonisjs-lasagna/compliance', 'unpublished', 'departs'],
  'src/events/tenant_backed_up.ts': ['packages/sol/src/events/tenant_backed_up.ts', '/events', 'carried'],
  'src/events/tenant_cloned.ts': ['packages/sol/src/events/tenant_cloned.ts', '/events', 'carried'],
  'src/events/tenant_created.ts': ['packages/sol/src/events/tenant_created.ts', '/events', 'rewritten', ['doc-comment']],
  'src/events/tenant_data_changed.ts': ['packages/sol/src/events/tenant_data_changed.ts', '/events', 'rewritten', ['doc-comment']],
  'src/events/tenant_deleted.ts': ['packages/sol/src/events/tenant_deleted.ts', '/events', 'rewritten', ['doc-comment']],
  'src/events/tenant_entered_maintenance.ts': ['packages/sol/src/events/tenant_entered_maintenance.ts', '/events', 'rewritten', ['doc-comment']],
  'src/events/tenant_exited_maintenance.ts': ['packages/sol/src/events/tenant_exited_maintenance.ts', '/events', 'rewritten', ['doc-comment']],
  'src/events/tenant_migrated.ts': ['packages/sol/src/events/tenant_migrated.ts', '/events', 'rewritten', ['doc-comment']],
  'src/events/tenant_provisioned.ts': ['packages/sol/src/events/tenant_provisioned.ts', '/events', 'rewritten', ['doc-comment']],
  'src/events/tenant_quota_exceeded.ts': ['@adonisjs-lasagna/quotas', 'unpublished', 'departs'],
  'src/events/tenant_restored.ts': ['packages/sol/src/events/tenant_restored.ts', '/events', 'rewritten', ['doc-comment']],
  'src/events/tenant_suspended.ts': ['packages/sol/src/events/tenant_suspended.ts', '/events', 'carried'],
  'src/events/tenant_updated.ts': ['packages/sol/src/events/tenant_updated.ts', '/events', 'rewritten', ['doc-comment']],
  'src/exceptions/capability_collision_exception.ts': ['packages/sol/src/plugin/capability_collision_exception.ts', '/plugin', 'carried'],
  'src/exceptions/capability_trust_exception.ts': ['packages/sol/src/plugin/capability_trust_exception.ts', '/plugin', 'carried'],
  'src/exceptions/central_route_violation_exception.ts': ['packages/sol/src/exceptions/unpublished/central_route_violation_exception.ts', 'unpublished', 'carried'],
  'src/exceptions/circuit_open_exception.ts': ['packages/sol/src/observability/circuit_open_exception.ts', '/observability', 'carried'],
  'src/exceptions/dependency_unavailable_exception.ts': ['packages/sol/src/exceptions/unpublished/dependency_unavailable_exception.ts', 'unpublished', 'carried'],
  'src/exceptions/extension_collision_exception.ts': ['packages/sol/src/plugin/extension_collision_exception.ts', '/plugin', 'carried'],
  'src/exceptions/impersonation_invalid_exception.ts': ['@adonisjs-lasagna/impersonation', 'unpublished', 'departs'],
  'src/exceptions/index.ts': ['', 'unpublished', 'dropped'],
  'src/exceptions/invalid_tenant_identifier_exception.ts': ['packages/sol/src/exceptions/unpublished/invalid_tenant_identifier_exception.ts', 'unpublished', 'carried'],
  'src/exceptions/isolation_config_exception.ts': ['packages/sol/src/exceptions/unpublished/isolation_config_exception.ts', 'unpublished', 'carried'],
  'src/exceptions/isthmus_tenant_mismatch_exception.ts': ['packages/sol/src/exceptions/unpublished/isthmus_tenant_mismatch_exception.ts', 'unpublished', 'carried'],
  'src/exceptions/missing_tenant_header_exception.ts': ['packages/sol/src/exceptions/missing_tenant_header_exception.ts', '/exceptions', 'carried'],
  'src/exceptions/plugin_authorizer_exception.ts': ['packages/sol/src/plugin/plugin_authorizer_exception.ts', '/plugin', 'carried'],
  'src/exceptions/plugin_boot_exception.ts': ['packages/sol/src/plugin/plugin_boot_exception.ts', '/plugin', 'carried'],
  'src/exceptions/plugin_exception.ts': ['packages/sol/src/plugin/plugin_exception.ts', '/plugin', 'carried'],
  'src/exceptions/plugin_middleware_exception.ts': ['packages/sol/src/plugin/plugin_middleware_exception.ts', '/plugin', 'carried'],
  'src/exceptions/quota_exceeded_exception.ts': ['packages/sol/src/metering/quota_exceeded_exception.ts', '/metering', 'rewritten', ['doc-comment']],
  'src/exceptions/rate_limit_unavailable_exception.ts': ['packages/sol/src/exceptions/unpublished/rate_limit_unavailable_exception.ts', 'unpublished', 'carried'],
  'src/exceptions/request_macro_collision_exception.ts': ['packages/sol/src/plugin/request_macro_collision_exception.ts', '/plugin', 'carried'],
  'src/exceptions/scheduler_tick_exception.ts': ['packages/sol/src/plugin/scheduler_tick_exception.ts', '/plugin', 'carried'],
  'src/exceptions/tenant_access_forbidden_exception.ts': ['packages/sol/src/exceptions/tenant_access_forbidden_exception.ts', '/exceptions', 'carried'],
  'src/exceptions/tenant_connection_limit_exception.ts': ['packages/sol/src/exceptions/unpublished/tenant_connection_limit_exception.ts', 'unpublished', 'carried'],
  'src/exceptions/tenant_header_domain_mismatch_exception.ts': ['packages/sol/src/exceptions/unpublished/tenant_header_domain_mismatch_exception.ts', 'unpublished', 'carried'],
  'src/exceptions/tenant_maintenance_exception.ts': ['packages/sol/src/exceptions/unpublished/tenant_maintenance_exception.ts', 'unpublished', 'carried'],
  'src/exceptions/tenant_not_found_exception.ts': ['packages/sol/src/exceptions/tenant_not_found_exception.ts', '/exceptions', 'carried'],
  'src/exceptions/tenant_not_ready_exception.ts': ['packages/sol/src/exceptions/tenant_not_ready_exception.ts', '/exceptions', 'carried'],
  'src/exceptions/tenant_suspended_exception.ts': ['packages/sol/src/exceptions/tenant_suspended_exception.ts', '/exceptions', 'carried'],
  'src/exceptions/too_many_requests_exception.ts': ['packages/sol/src/exceptions/unpublished/too_many_requests_exception.ts', 'unpublished', 'carried'],
  'src/exceptions/unauthorized_core_access_exception.ts': ['packages/sol/src/plugin/unauthorized_core_access_exception.ts', '/plugin', 'carried'],
  'src/extensions/request.ts': ['packages/sol/src/http/request_macros.ts', 'unpublished', 'rewritten', ['split']],
  'src/extensions/router.ts': ['packages/sol/src/http/router_macros.ts', 'unpublished', 'rewritten', ['split']],
  'src/freshness.ts': ['packages/sol/src/sdk/freshness.ts', '/sdk', 'rewritten', ['doc-comment']],
  'src/health/assert_metrics_guarded.ts': ['packages/sol/src/health/unpublished/assert_metrics_guarded.ts', 'unpublished', 'carried'],
  'src/health/default_checks.ts': ['packages/sol/src/health/unpublished/default_checks.ts', 'unpublished', 'carried'],
  'src/health/health_controller.ts': ['packages/sol/src/health/unpublished/health_controller.ts', 'unpublished', 'carried'],
  'src/health/health_service.ts': ['packages/sol/src/health/health_service.ts', '/health', 'carried'],
  'src/health/index.ts': ['', 'unpublished', 'dropped'],
  'src/health/metrics_collector.ts': ['packages/sol/src/health/unpublished/metrics_collector.ts', 'unpublished', 'rewritten', ['imports-departing']],
  'src/health/metrics_exporter.ts': ['packages/sol/src/health/unpublished/metrics_exporter.ts', 'unpublished', 'carried'],
  'src/health/routes.ts': ['packages/sol/src/health/routes.ts', '/health', 'carried'],
  'src/health/satellite_metrics.ts': ['packages/sol/src/health/satellite_metrics.ts', '/health', 'rewritten', ['seam']],
  'src/helpers/index.ts': ['', 'unpublished', 'dropped'],
  'src/helpers/tenant_worker_options.ts': ['', 'unpublished', 'dropped'],
  'src/index.ts': ['', 'unpublished', 'dropped'],
  'src/internal.ts': ['', 'unpublished', 'dropped'],
  'src/isthmus/audit.ts': ['packages/sol/src/isthmus/audit.ts', 'unpublished', 'carried'],
  'src/isthmus/guarded_identifier.ts': ['packages/sol/src/sdk/guarded_identifier.ts', '/sdk', 'carried'],
  'src/isthmus/no_silent_guard_allowlist.ts': ['packages/sol/src/isthmus/no_silent_guard_allowlist.ts', 'unpublished', 'rewritten', ['string-paths']],
  'src/isthmus/registry.ts': ['packages/sol/src/isthmus/registry.ts', 'unpublished', 'rewritten', ['string-paths']],
  'src/jobs/index.ts': ['', 'unpublished', 'dropped'],
  'src/jobs/install_tenant.ts': ['packages/sol/src/jobs/install_tenant.ts', '/jobs', 'rewritten', ['forced-export']],
  'src/jobs/tenant_job.ts': ['packages/sol/src/jobs/unpublished/tenant_job.ts', 'unpublished', 'carried'],
  'src/jobs/tenant_scheduler_tick_job.ts': ['packages/sol/src/jobs/unpublished/tenant_scheduler_tick_job.ts', 'unpublished', 'carried'],
  'src/jobs/uninstall_tenant.ts': ['packages/sol/src/jobs/uninstall_tenant.ts', '/jobs', 'rewritten', ['forced-export']],
  'src/middleware/central_only_middleware.ts': ['packages/sol/src/middleware/unpublished/central_only_middleware.ts', 'unpublished', 'carried'],
  'src/middleware/custom_domain_middleware.ts': ['packages/sol/src/middleware/custom_domain_middleware.ts', '/middleware', 'carried'],
  'src/middleware/enforce_quota_middleware.ts': ['@adonisjs-lasagna/quotas', 'unpublished', 'departs'],
  'src/middleware/enforce_rate_limit_middleware.ts': ['@adonisjs-lasagna/quotas', 'unpublished', 'departs'],
  'src/middleware/impersonation_middleware.ts': ['@adonisjs-lasagna/impersonation', 'unpublished', 'departs'],
  'src/middleware/index.ts': ['', 'unpublished', 'dropped'],
  'src/middleware/rate_limit_middleware.ts': ['packages/sol/src/middleware/rate_limit_middleware.ts', '/middleware', 'rewritten', ['formatting']],
  'src/middleware/tenant_guard_middleware.ts': ['packages/sol/src/middleware/tenant_guard_middleware.ts', '/middleware', 'carried'],
  'src/middleware/tenant_lifecycle_disposition.ts': ['packages/sol/src/middleware/unpublished/tenant_lifecycle_disposition.ts', 'unpublished', 'carried'],
  'src/middleware/track_metrics_middleware.ts': ['@adonisjs-lasagna/metrics', 'unpublished', 'departs'],
  'src/middleware/universal_middleware.ts': ['packages/sol/src/middleware/unpublished/universal_middleware.ts', 'unpublished', 'carried'],
  'src/models/adapters/default_lucid_adapter.ts': ['packages/sol/src/isolation/unpublished/default_lucid_adapter.ts', 'unpublished', 'carried'],
  'src/models/adapters/index.ts': ['', 'unpublished', 'dropped'],
  'src/models/adapters/tenant_adapter.ts': ['packages/sol/src/isolation/unpublished/tenant_adapter.ts', 'unpublished', 'carried'],
  'src/models/base/backoffice_base_model.ts': ['packages/sol/src/models/backoffice_base_model.ts', '/models', 'carried'],
  'src/models/base/central_base_model.ts': ['packages/sol/src/models/central_base_model.ts', '/models', 'rewritten', ['forced-export']],
  'src/models/base/index.ts': ['', 'unpublished', 'dropped'],
  'src/models/base/isolation_kind.ts': ['packages/sol/src/models/unpublished/isolation_kind.ts', 'unpublished', 'rewritten', ['seam-types']],
  'src/models/base/tenant_base_model.ts': ['packages/sol/src/models/tenant_base_model.ts', '/models', 'carried'],
  'src/models/mixins/index.ts': ['', 'unpublished', 'dropped'],
  'src/models/mixins/tracks_data_changes.ts': ['packages/sol/src/models/tracks_data_changes.ts', '/models', 'rewritten', ['forced-export', 'seam']],
  'src/models/satellites/index.ts': ['', 'unpublished', 'dropped'],
  'src/models/satellites/tenant_audit_log.ts': ['packages/sol/src/audit/tenant_audit_log.ts', '/audit', 'carried'],
  'src/models/satellites/tenant_branding.ts': ['@adonisjs-lasagna/branding', 'unpublished', 'departs'],
  'src/models/satellites/tenant_custom_metric.ts': ['@adonisjs-lasagna/metrics', 'unpublished', 'departs'],
  'src/models/satellites/tenant_feature_flag.ts': ['@adonisjs-lasagna/feature-flags', 'unpublished', 'departs'],
  'src/models/satellites/tenant_metric.ts': ['@adonisjs-lasagna/metrics', 'unpublished', 'departs'],
  'src/models/satellites/tenant_metric_monthly.ts': ['@adonisjs-lasagna/metrics', 'unpublished', 'departs'],
  'src/models/satellites/tenant_plan.ts': ['@adonisjs-lasagna/quotas', 'unpublished', 'departs'],
  'src/models/satellites/tenant_webhook.ts': ['@adonisjs-lasagna/webhooks', 'unpublished', 'departs'],
  'src/models/satellites/tenant_webhook_delivery.ts': ['@adonisjs-lasagna/webhooks', 'unpublished', 'departs'],
  'src/models/scope_bypass_audit.ts': ['packages/sol/src/audit/unpublished/scope_bypass_audit.ts', 'unpublished', 'carried'],
  'src/models/scoping.ts': ['packages/sol/src/scoping.ts', '.', 'rewritten', ['forced-export']],
  'src/providers/assert_config_bounds.ts': ['packages/sol/src/boot/assert_config_bounds.ts', 'unpublished', 'carried'],
  'src/providers/assert_host_trust.ts': ['packages/sol/src/boot/assert_host_trust.ts', 'unpublished', 'carried'],
  'src/providers/assert_plugin_limits.ts': ['packages/sol/src/boot/assert_plugin_limits.ts', 'unpublished', 'carried'],
  'src/providers/installers/audit_wiring.ts': ['packages/sol/src/boot/audit_wiring.ts', 'unpublished', 'rewritten', ['imports-departing']],
  'src/providers/installers/diagnostics_wiring.ts': ['packages/sol/src/boot/diagnostics_wiring.ts', 'unpublished', 'rewritten', ['imports-departing']],
  'src/providers/installers/foundation_wiring.ts': ['packages/sol/src/boot/foundation_wiring.ts', 'unpublished', 'rewritten', ['old-name']],
  'src/providers/installers/http_extensions_wiring.ts': ['packages/sol/src/boot/http_extensions_wiring.ts', 'unpublished', 'carried'],
  'src/providers/installers/index.ts': ['packages/sol/src/boot/installers.ts', 'unpublished', 'carried'],
  'src/providers/installers/installer.ts': ['packages/sol/src/boot/installer.ts', 'unpublished', 'carried'],
  'src/providers/installers/isolation_wiring.ts': ['packages/sol/src/boot/isolation_wiring.ts', 'unpublished', 'rewritten', ['barrel-no-successor']],
  'src/providers/installers/plugin_platform_wiring.ts': ['packages/sol/src/boot/plugin_platform_wiring.ts', 'unpublished', 'rewritten', ['imports-departing']],
  'src/providers/installers/queue_wiring.ts': ['packages/sol/src/boot/queue_wiring.ts', 'unpublished', 'rewritten', ['barrel-namespace']],
  'src/providers/installers/resilience_wiring.ts': ['packages/sol/src/boot/resilience_wiring.ts', 'unpublished', 'rewritten', ['imports-departing']],
  'src/providers/installers/resolution_wiring.ts': ['packages/sol/src/boot/resolution_wiring.ts', 'unpublished', 'rewritten', ['imports-departing']],
  'src/providers/installers/scheduler_wiring.ts': ['packages/sol/src/boot/scheduler_wiring.ts', 'unpublished', 'carried'],
  'src/providers/installers/tenancy_context_wiring.ts': ['packages/sol/src/boot/tenancy_context_wiring.ts', 'unpublished', 'carried'],
  'src/providers/multitenancy_provider.ts': ['packages/sol/src/providers/sol_provider.ts', '/providers/sol_provider', 'rewritten', ['old-name', 'wave-1-collision']],
  'src/providers/numeric_config_fields.ts': ['packages/sol/src/boot/numeric_config_fields.ts', 'unpublished', 'carried'],
  'src/providers/resolution_cache_invalidation.ts': ['packages/sol/src/identity/resolution_cache_invalidation.ts', 'unpublished', 'carried'],
  'src/providers/resolution_safety.ts': ['packages/sol/src/identity/resolution_safety.ts', 'unpublished', 'carried'],
  'src/providers/resolver_chain.ts': ['packages/sol/src/identity/resolver_chain.ts', 'unpublished', 'rewritten', ['barrel-no-successor']],
  'src/providers/secret_config_fields.ts': ['packages/sol/src/boot/secret_config_fields.ts', 'unpublished', 'carried'],
  'src/providers/shutdown_caches.ts': ['packages/sol/src/boot/shutdown_caches.ts', 'unpublished', 'rewritten', ['seam']],
  'src/providers/shutdown_handles.ts': ['packages/sol/src/boot/shutdown_handles.ts', 'unpublished', 'carried'],
  'src/rollup.ts': ['@adonisjs-lasagna/metrics', 'unpublished', 'departs'],
  'src/sdk/api_version.ts': ['packages/sol/src/sdk/api_version.ts', '/sdk', 'rewritten', ['old-name']],
  'src/sdk/assert_never.ts': ['packages/sol/src/sdk/assert_never.ts', '/sdk', 'carried'],
  'src/sdk/brands.ts': ['packages/sol/src/sdk/brands.ts', '/sdk', 'rewritten', ['forced-export', 'published-up']],
  'src/sdk/builders.ts': ['packages/sol/src/plugin/builders.ts', '/plugin', 'rewritten', ['seam-types']],
  'src/sdk/capabilities.ts': ['packages/sol/src/plugin/capabilities.ts', '/plugin', 'carried'],
  'src/sdk/configure_kit.ts': ['packages/sol/src/sdk/configure_kit.ts', '/sdk', 'rewritten', ['old-name', 'abi-rigor', 'exports-shape']],
  'src/sdk/contract.ts': ['packages/sol/src/sdk/contract.ts', '/sdk', 'rewritten', ['doc-comment', 'published-up']],
  'src/sdk/contract_version.ts': ['packages/sol/src/sdk/contract_version.ts', '/sdk', 'rewritten', ['doc-comment', 'abi-rigor']],
  'src/sdk/define_plugin.ts': ['packages/sol/src/plugin/define_plugin.ts', '/plugin', 'rewritten', ['facade-type']],
  'src/sdk/dependencies.ts': ['packages/sol/src/sdk/unpublished/dependencies.ts', 'unpublished', 'rewritten', ['abi-rigor']],
  'src/sdk/guard_audit.ts': ['packages/sol/src/sdk/guard_audit.ts', '/sdk', 'carried'],
  'src/sdk/index.ts': ['', 'unpublished', 'dropped'],
  'src/sdk/manifest.ts': ['packages/sol/src/sdk/manifest.ts', '/sdk', 'rewritten', ['abi-rigor']],
  'src/sdk/plugin.ts': ['', 'unpublished', 'dropped'],
  'src/sdk/plugin_api_version.ts': ['packages/sol/src/plugin/plugin_api_version.ts', '/plugin', 'rewritten', ['doc-comment']],
  'src/sdk/plugin_env.ts': ['packages/sol/src/plugin/unpublished/plugin_env.ts', 'unpublished', 'carried'],
  'src/sdk/plugin_keys.ts': ['packages/sol/src/jobs/unpublished/plugin_keys.ts', 'unpublished', 'carried'],
  'src/sdk/plugin_permissions.ts': ['packages/sol/src/plugin/plugin_permissions.ts', '/plugin', 'rewritten', ['doc-comment']],
  'src/sdk/tenant_token.ts': ['packages/sol/src/sdk/tenant_token.ts', '/sdk', 'carried'],
  'src/services/audit_log_destination_registry.ts': ['packages/sol/src/audit/audit_log_destination_registry.ts', '/audit', 'carried'],
  'src/services/audit_log_service.ts': ['packages/sol/src/audit/audit_log_service.ts', '/audit', 'rewritten', ['doc-comment']],
  'src/services/authorizer_registry.ts': ['packages/sol/src/plugin/unpublished/authorizer_registry.ts', 'unpublished', 'rewritten', ['seam-types']],
  'src/services/bootstrapper_registry.ts': ['packages/sol/src/scope/bootstrapper_registry.ts', 'unpublished', 'rewritten', ['seam-types']],
  'src/services/bootstrappers/cache_bootstrapper.ts': ['packages/sol/src/scope/cache_bootstrapper.ts', 'unpublished', 'carried'],
  'src/services/bootstrappers/drive_bootstrapper.ts': ['packages/sol/src/scope/drive_bootstrapper.ts', 'unpublished', 'carried'],
  'src/services/bootstrappers/index.ts': ['', 'unpublished', 'dropped'],
  'src/services/bootstrappers/mail_bootstrapper.ts': ['packages/sol/src/scope/mail_bootstrapper.ts', 'unpublished', 'carried'],
  'src/services/bootstrappers/session_bootstrapper.ts': ['packages/sol/src/scope/session_bootstrapper.ts', 'unpublished', 'carried'],
  'src/services/bootstrappers/transmit_bootstrapper.ts': ['packages/sol/src/scope/transmit_bootstrapper.ts', 'unpublished', 'carried'],
  'src/services/branding_service.ts': ['@adonisjs-lasagna/branding', 'unpublished', 'departs'],
  'src/services/capability_registry.ts': ['packages/sol/src/plugin/unpublished/capability_registry.ts', 'unpublished', 'rewritten', ['seam-types']],
  'src/services/circuit_breaker_service.ts': ['packages/sol/src/observability/unpublished/circuit_breaker_service.ts', 'unpublished', 'carried'],
  'src/services/compliance/compliance_report_service.ts': ['@adonisjs-lasagna/compliance', 'unpublished', 'departs'],
  'src/services/compliance/controls/access_authorization_control.ts': ['@adonisjs-lasagna/compliance', 'unpublished', 'departs'],
  'src/services/compliance/controls/audit_immutability_control.ts': ['@adonisjs-lasagna/compliance', 'unpublished', 'departs'],
  'src/services/compliance/controls/data_retention_control.ts': ['@adonisjs-lasagna/compliance', 'unpublished', 'departs'],
  'src/services/compliance/controls/index.ts': ['@adonisjs-lasagna/compliance', 'unpublished', 'departs'],
  'src/services/compliance/controls/secret_encryption_control.ts': ['@adonisjs-lasagna/compliance', 'unpublished', 'departs'],
  'src/services/compliance/controls/tenant_isolation_control.ts': ['@adonisjs-lasagna/compliance', 'unpublished', 'departs'],
  'src/services/compliance/index.ts': ['@adonisjs-lasagna/compliance', 'unpublished', 'departs'],
  'src/services/compliance/types.ts': ['@adonisjs-lasagna/compliance', 'unpublished', 'departs'],
  'src/services/cross_domain_redirect_service.ts': ['@adonisjs-lasagna/branding', 'unpublished', 'departs'],
  'src/services/doctor/apply_fix.ts': ['packages/sol/src/health/unpublished/apply_fix.ts', 'unpublished', 'carried'],
  'src/services/doctor/checks/circuit_breaker_check.ts': ['packages/sol/src/health/unpublished/circuit_breaker_check.ts', 'unpublished', 'carried'],
  'src/services/doctor/checks/connection_pool_check.ts': ['packages/sol/src/health/unpublished/connection_pool_check.ts', 'unpublished', 'carried'],
  'src/services/doctor/checks/failed_tenants_check.ts': ['packages/sol/src/health/unpublished/failed_tenants_check.ts', 'unpublished', 'carried'],
  'src/services/doctor/checks/index.ts': ['packages/sol/src/health/built_in_checks.ts', '/health', 'rewritten', ['imports-departing', 're-exports']],
  'src/services/doctor/checks/long_running_queries_check.ts': ['packages/sol/src/health/unpublished/long_running_queries_check.ts', 'unpublished', 'carried'],
  'src/services/doctor/checks/membership_gate_check.ts': ['packages/sol/src/health/unpublished/membership_gate_check.ts', 'unpublished', 'carried'],
  'src/services/doctor/checks/metrics_freshness_check.ts': ['@adonisjs-lasagna/metrics', 'unpublished', 'departs'],
  'src/services/doctor/checks/migration_drift_check.ts': ['packages/sol/src/health/unpublished/migration_drift_check.ts', 'unpublished', 'carried'],
  'src/services/doctor/checks/migration_state_check.ts': ['packages/sol/src/health/unpublished/migration_state_check.ts', 'unpublished', 'carried'],
  'src/services/doctor/checks/pgbouncer_check.ts': ['packages/sol/src/health/unpublished/pgbouncer_check.ts', 'unpublished', 'carried'],
  'src/services/doctor/checks/pgvector_extension_check.ts': ['packages/sol/src/health/pgvector_extension_check.ts', '/health', 'carried'],
  'src/services/doctor/checks/provisioning_stalled_check.ts': ['packages/sol/src/health/unpublished/provisioning_stalled_check.ts', 'unpublished', 'carried'],
  'src/services/doctor/checks/queue_stuck_check.ts': ['packages/sol/src/health/unpublished/queue_stuck_check.ts', 'unpublished', 'carried'],
  'src/services/doctor/checks/replica_lag_check.ts': ['packages/sol/src/health/unpublished/replica_lag_check.ts', 'unpublished', 'carried'],
  'src/services/doctor/checks/schema_drift_check.ts': ['packages/sol/src/health/unpublished/schema_drift_check.ts', 'unpublished', 'carried'],
  'src/services/doctor/checks/tenant_lifecycle_check.ts': ['packages/sol/src/health/unpublished/tenant_lifecycle_check.ts', 'unpublished', 'carried'],
  'src/services/doctor/doctor_service.ts': ['packages/sol/src/health/doctor_service.ts', '/health', 'carried'],
  'src/services/doctor/health_lattice.ts': ['packages/sol/src/health/unpublished/health_lattice.ts', 'unpublished', 'carried'],
  'src/services/doctor/index.ts': ['', 'unpublished', 'dropped'],
  'src/services/doctor/safe_fix_registry.ts': ['packages/sol/src/health/unpublished/safe_fix_registry.ts', 'unpublished', 'carried'],
  'src/services/doctor/tenant_ledger_reconcile.ts': ['packages/sol/src/health/unpublished/tenant_ledger_reconcile.ts', 'unpublished', 'carried'],
  'src/services/doctor/tenant_state_matrix.ts': ['packages/sol/src/health/unpublished/tenant_state_matrix.ts', 'unpublished', 'carried'],
  'src/services/doctor/types.ts': ['packages/sol/src/health/types.ts', '/health', 'carried'],
  'src/services/evaluation_strategy_registry.ts': ['@adonisjs-lasagna/feature-flags', 'unpublished', 'departs'],
  'src/services/extension_registry.ts': ['packages/sol/src/sdk/extension_registry.ts', '/sdk', 'rewritten', ['doc-comment']],
  'src/services/extensions/execute_extension.ts': ['packages/sol/src/sdk/execute_extension.ts', '/sdk', 'rewritten', ['doc-comment', 'abi-rigor']],
  'src/services/feature_flag_service.ts': ['@adonisjs-lasagna/feature-flags', 'unpublished', 'departs'],
  'src/services/hook_registry.ts': ['packages/sol/src/sdk/hook_registry.ts', '/sdk', 'rewritten', ['split', 'abi-rigor']],
  'src/services/impersonation_service.ts': ['@adonisjs-lasagna/impersonation', 'unpublished', 'departs'],
  'src/services/index.ts': ['', 'unpublished', 'dropped'],
  'src/services/isolation/active_driver.ts': ['packages/sol/src/isolation/active_driver.ts', '/isolation', 'rewritten', ['seam']],
  'src/services/isolation/built_in_drivers.ts': ['packages/sol/src/isolation/unpublished/built_in_drivers.ts', 'unpublished', 'carried'],
  'src/services/isolation/connection_established.ts': ['packages/sol/src/isolation/unpublished/connection_established.ts', 'unpublished', 'carried'],
  'src/services/isolation/connection_identity_seal.ts': ['packages/sol/src/isolation/unpublished/connection_identity_seal.ts', 'unpublished', 'carried'],
  'src/services/isolation/connection_lru.ts': ['packages/sol/src/isolation/unpublished/connection_lru.ts', 'unpublished', 'carried'],
  'src/services/isolation/database_pg_driver.ts': ['packages/sol/src/isolation/unpublished/database_pg_driver.ts', 'unpublished', 'carried'],
  'src/services/isolation/driver.ts': ['packages/sol/src/isolation/driver.ts', '/isolation', 'rewritten', ['doc-comment']],
  'src/services/isolation/identifier.ts': ['packages/sol/src/sdk/identifier.ts', '/sdk', 'carried'],
  'src/services/isolation/index.ts': ['', 'unpublished', 'dropped'],
  'src/services/isolation/operational_budget.ts': ['packages/sol/src/isolation/unpublished/operational_budget.ts', 'unpublished', 'carried'],
  'src/services/isolation/pgbouncer_probe.ts': ['packages/sol/src/isolation/unpublished/pgbouncer_probe.ts', 'unpublished', 'carried'],
  'src/services/isolation/pgvector.ts': ['packages/sol/src/isolation/pgvector.ts', '/isolation', 'carried'],
  'src/services/isolation/pool_in_use.ts': ['packages/sol/src/isolation/unpublished/pool_in_use.ts', 'unpublished', 'carried'],
  'src/services/isolation/pooled_pg_driver.ts': ['packages/sol/src/isolation/unpublished/pooled_pg_driver.ts', 'unpublished', 'carried'],
  'src/services/isolation/registry.ts': ['packages/sol/src/isolation/registry.ts', '/isolation', 'rewritten', ['doc-comment']],
  'src/services/isolation/rls.ts': ['packages/sol/src/isolation/rls.ts', '/isolation', 'rewritten', ['doc-comment']],
  'src/services/isolation/rls_boot_probe.ts': ['packages/sol/src/isolation/rls_boot_probe.ts', '/isolation', 'carried'],
  'src/services/isolation/rowscope_pg_driver.ts': ['packages/sol/src/isolation/unpublished/rowscope_pg_driver.ts', 'unpublished', 'carried'],
  'src/services/isolation/schema_pg_driver.ts': ['packages/sol/src/isolation/unpublished/schema_pg_driver.ts', 'unpublished', 'carried'],
  'src/services/isolation/sqlite_memory_driver.ts': ['packages/sol/src/isolation/unpublished/sqlite_memory_driver.ts', 'unpublished', 'carried'],
  'src/services/isolation/tenant_migration_runner.ts': ['packages/sol/src/isolation/unpublished/tenant_migration_runner.ts', 'unpublished', 'carried'],
  'src/services/isolation/validate_driver_choice.ts': ['packages/sol/src/isolation/unpublished/validate_driver_choice.ts', 'unpublished', 'carried'],
  'src/services/isolation/vector_provisioning.ts': ['packages/sol/src/isolation/vector_provisioning.ts', '/isolation', 'rewritten', ['doc-comment']],
  'src/services/isolation/warm_pool_service.ts': ['packages/sol/src/isolation/unpublished/warm_pool_service.ts', 'unpublished', 'carried'],
  'src/services/map_tenants.ts': ['packages/sol/src/sdk/map_tenants.ts', '/sdk', 'rewritten', ['doc-comment']],
  'src/services/membership_gate.ts': ['packages/sol/src/boot/assert_membership_gate.ts', 'unpublished', 'rewritten', ['wave-2-anchor']],
  'src/services/metrics/flusher.ts': ['@adonisjs-lasagna/metrics', 'unpublished', 'departs'],
  'src/services/metrics_service.ts': ['@adonisjs-lasagna/metrics', 'unpublished', 'departs'],
  'src/services/metrics_validation.ts': ['@adonisjs-lasagna/metrics', 'unpublished', 'departs'],
  'src/services/observability/names.ts': ['packages/sol/src/observability/unpublished/names.ts', 'unpublished', 'carried'],
  'src/services/observability/plugin_names.ts': ['packages/sol/src/observability/unpublished/plugin_names.ts', 'unpublished', 'carried'],
  'src/services/plugin_core_access.ts': ['packages/sol/src/plugin/unpublished/plugin_core_access.ts', 'unpublished', 'carried'],
  'src/services/plugin_data_change.ts': ['packages/sol/src/plugin/unpublished/plugin_data_change.ts', 'unpublished', 'rewritten', ['imports-departing']],
  'src/services/plugin_doctor_service.ts': ['packages/sol/src/plugin/unpublished/plugin_doctor_service.ts', 'unpublished', 'carried'],
  'src/services/plugin_execution_scope.ts': ['packages/sol/src/plugin/unpublished/plugin_execution_scope.ts', 'unpublished', 'carried'],
  'src/services/plugin_read_only_connection.ts': ['packages/sol/src/isolation/unpublished/plugin_read_only_connection.ts', 'unpublished', 'carried'],
  'src/services/quota/keys.ts': ['@adonisjs-lasagna/quotas', 'unpublished', 'departs'],
  'src/services/quota/plan_storage.ts': ['@adonisjs-lasagna/quotas', 'unpublished', 'departs'],
  'src/services/quota_service.ts': ['@adonisjs-lasagna/quotas', 'unpublished', 'departs'],
  'src/services/rate_limiter.ts': ['packages/sol/src/sdk/rate_limiter.ts', '/sdk', 'rewritten', ['doc-comment', 'abi-rigor']],
  'src/services/read_replica_service.ts': ['packages/sol/src/isolation/read_replica_service.ts', '/isolation', 'carried'],
  'src/services/resilience_service.ts': ['packages/sol/src/observability/resilience.ts', '/observability', 'rewritten', ['formatting']],
  'src/services/resolve_database.ts': ['', 'unpublished', 'dropped'],
  'src/services/resolve_tenant_repository.ts': ['packages/sol/src/sdk/resolve_tenant_repository.ts', '/sdk', 'rewritten', ['abi-rigor']],
  'src/services/resolvers/builtins.ts': ['packages/sol/src/identity/builtins.ts', 'unpublished', 'rewritten', ['seam-types']],
  'src/services/resolvers/index.ts': ['', 'unpublished', 'dropped'],
  'src/services/resolvers/registry.ts': ['packages/sol/src/identity/registry.ts', 'unpublished', 'rewritten', ['seam-types']],
  'src/services/resolvers/resolver.ts': ['packages/sol/src/identity/resolver_contract.ts', 'unpublished', 'rewritten', ['wave-2-anchor']],
  'src/services/resolvers/resolver_trust.ts': ['packages/sol/src/identity/resolver_trust.ts', 'unpublished', 'carried'],
  'src/services/supply_chain_audit.ts': ['packages/sol/src/health/unpublished/supply_chain_audit.ts', 'unpublished', 'carried'],
  'src/services/telemetry_service.ts': ['packages/sol/src/observability/unpublished/telemetry_service.ts', 'unpublished', 'carried'],
  'src/services/tenant_context_resolver.ts': ['packages/sol/src/identity/tenant_context_resolver.ts', 'unpublished', 'carried'],
  'src/services/tenant_healer.ts': ['packages/sol/src/lifecycle/tenant_healer.ts', 'unpublished', 'carried'],
  'src/services/tenant_log_context.ts': ['packages/sol/src/observability/tenant_log_context.ts', '/observability', 'rewritten', ['forced-export']],
  'src/services/tenant_logger.ts': ['packages/sol/src/observability/tenant_logger.ts', '/observability', 'carried'],
  'src/services/tenant_middleware_registry.ts': ['packages/sol/src/plugin/unpublished/tenant_middleware_registry.ts', 'unpublished', 'rewritten', ['seam-types']],
  'src/services/tenant_queue_service.ts': ['packages/sol/src/observability/unpublished/tenant_queue_service.ts', 'unpublished', 'carried'],
  'src/services/tenant_resolution_cache.ts': ['packages/sol/src/identity/tenant_resolution_cache.ts', 'unpublished', 'carried'],
  'src/services/tenant_scheduler_service.ts': ['packages/sol/src/jobs/unpublished/tenant_scheduler_service.ts', 'unpublished', 'rewritten', ['seam-types']],
  'src/services/webhook_service.ts': ['@adonisjs-lasagna/webhooks', 'unpublished', 'departs'],
  'src/services/webhook_transformer_registry.ts': ['@adonisjs-lasagna/webhooks', 'unpublished', 'departs'],
  'src/services/worker_sandbox.ts': ['packages/sol/src/plugin/unpublished/worker_sandbox.ts', 'unpublished', 'carried'],
  'src/services/worm_ledger_writer.ts': ['packages/sol/src/audit/worm_ledger_writer.ts', '/audit', 'rewritten', ['doc-comment']],
  'src/tenancy.ts': ['packages/sol/src/tenancy.ts', '.', 'rewritten', ['forced-export', 'seam']],
  'src/testing/authz_context.ts': ['packages/sol/src/testing/authz_context.ts', '/testing', 'rewritten', ['doc-comment']],
  'src/testing/builders.ts': ['packages/sol/src/testing/builders.ts', '/testing', 'carried'],
  'src/testing/config_reset.ts': ['packages/sol/src/testing/config_reset.ts', '/testing', 'carried'],
  'src/testing/factory.ts': ['packages/sol/src/testing/factory.ts', '/testing', 'carried'],
  'src/testing/index.ts': ['', 'unpublished', 'dropped'],
  'src/testing/mock_repository.ts': ['packages/sol/src/testing/mock_repository.ts', '/testing', 'carried'],
  'src/testing/resolver_baseline.ts': ['packages/sol/src/testing/resolver_baseline.ts', '/testing', 'rewritten', ['forced-export']],
  'src/testing/with_tenant.ts': ['packages/sol/src/testing/with_tenant.ts', '/testing', 'carried'],
  'src/types/backup.ts': ['packages/sol/src/types/backup.ts', '/types', 'carried'],
  'src/types/config.ts': ['packages/sol/src/types/config.ts', '/types', 'rewritten', ['split']],
  'src/types/config/isolation.ts': ['packages/sol/src/types/isolation_config.ts', '/types', 'carried'],
  'src/types/contracts.ts': ['packages/sol/src/types/contracts.ts', '/types', 'rewritten', ['old-name']],
  'src/types/impersonation.ts': ['@adonisjs-lasagna/impersonation', 'unpublished', 'departs'],
  'src/types/index.ts': ['', 'unpublished', 'dropped'],
  'src/types/isthmus.ts': ['packages/sol/src/types/isthmus.ts', '/types', 'carried'],
  'src/utils/audit_export.ts': ['packages/sol/src/audit/unpublished/audit_export.ts', 'unpublished', 'carried'],
  'src/utils/backoffice_table.ts': ['packages/sol/src/isolation/backoffice_table.ts', '/isolation', 'rewritten', ['doc-comment']],
  'src/utils/cache.ts': ['packages/sol/src/observability/cache.ts', '/observability', 'rewritten', ['forced-export']],
  'src/utils/concurrency.ts': ['packages/sol/src/sdk/concurrency.ts', '/sdk', 'rewritten', ['abi-rigor']],
  'src/utils/crypto.ts': ['packages/sol/src/secrets/crypto.ts', '/secrets', 'carried'],
  'src/utils/dependency_outage.ts': ['packages/sol/src/observability/dependency_outage.ts', '/observability', 'carried'],
  'src/utils/env.ts': ['packages/sol/src/sdk/env.ts', '/sdk', 'carried'],
  'src/utils/lazy_logger.ts': ['packages/sol/src/observability/unpublished/lazy_logger.ts', 'unpublished', 'carried'],
  'src/utils/lucid_db.ts': ['packages/sol/src/sdk/lucid_db.ts', '/sdk', 'carried'],
  'src/utils/safe_fetch.ts': ['packages/sol/src/egress/safe_fetch.ts', '/egress', 'carried'],
  'src/utils/secret_at_rest.ts': ['packages/sol/src/secrets/secret_at_rest.ts', '/secrets', 'rewritten', ['doc-comment']],
  'src/utils/secrets_rotation.ts': ['packages/sol/src/secrets/unpublished/secrets_rotation.ts', 'unpublished', 'carried'],
  'src/utils/signals.ts': ['packages/sol/src/egress/signals.ts', '/egress', 'carried'],
  'src/utils/soft_delete.ts': ['packages/sol/src/lifecycle/soft_delete.ts', 'unpublished', 'carried'],
  'src/utils/sql_splitter.ts': ['packages/sol/src/isolation/sql_splitter.ts', '/isolation', 'rewritten', ['doc-comment']],
  'src/utils/url.ts': ['packages/sol/src/egress/url.ts', '/egress', 'rewritten', ['doc-comment']],
  'stubs/config/multitenancy.stub': ['packages/sol/stubs/config/multitenancy.stub', 'unpublished', 'rewritten', ['old-name']],
  'stubs/migrations/add_maintenance_to_tenants_table.stub': ['packages/sol/stubs/migrations/add_maintenance_to_tenants_table.stub', 'unpublished', 'carried'],
  'stubs/migrations/create_tenant_audit_logs_table.stub': ['packages/sol/stubs/migrations/create_tenant_audit_logs_table.stub', 'unpublished', 'carried'],
  'stubs/migrations/create_tenant_brandings_table.stub': ['@adonisjs-lasagna/branding', 'unpublished', 'departs'],
  'stubs/migrations/create_tenant_custom_metrics_table.stub': ['@adonisjs-lasagna/metrics', 'unpublished', 'departs'],
  'stubs/migrations/create_tenant_feature_flags_table.stub': ['@adonisjs-lasagna/feature-flags', 'unpublished', 'departs'],
  'stubs/migrations/create_tenant_metrics_monthly_table.stub': ['@adonisjs-lasagna/metrics', 'unpublished', 'departs'],
  'stubs/migrations/create_tenant_metrics_table.stub': ['@adonisjs-lasagna/metrics', 'unpublished', 'departs'],
  'stubs/migrations/create_tenant_plans_table.stub': ['@adonisjs-lasagna/quotas', 'unpublished', 'departs'],
  'stubs/migrations/create_tenant_webhook_deliveries_table.stub': ['@adonisjs-lasagna/webhooks', 'unpublished', 'departs'],
  'stubs/migrations/create_tenant_webhooks_table.stub': ['@adonisjs-lasagna/webhooks', 'unpublished', 'departs'],
  'stubs/migrations/create_tenants_table.stub': ['packages/sol/stubs/migrations/create_tenants_table.stub', 'unpublished', 'carried'],
  'stubs/migrations/create_worm_ledger_table.stub': ['packages/sol/stubs/migrations/create_worm_ledger_table.stub', 'unpublished', 'carried'],
  'stubs/migrations/enable_rls_backoffice_isolation.stub': ['packages/sol/stubs/migrations/enable_rls_backoffice_isolation.stub', 'unpublished', 'carried'],
  'stubs/migrations/enable_rls_tenant_isolation.stub': ['packages/sol/stubs/migrations/enable_rls_tenant_isolation.stub', 'unpublished', 'carried'],
  'stubs/migrations/widen_tenant_audit_logs_actor_id_to_text.stub': ['', 'unpublished', 'dropped'],
  'stubs/models/tenant.stub': ['packages/sol/stubs/models/tenant.stub', 'unpublished', 'rewritten', ['old-name']],
  'stubs/providers/tenancy_provider.stub': ['packages/sol/stubs/providers/tenancy_provider.stub', 'unpublished', 'rewritten', ['old-name']],
  'stubs/repositories/tenant_repository.stub': ['packages/sol/stubs/repositories/tenant_repository.stub', 'unpublished', 'rewritten', ['old-name']],
}

/**
 * Files with no row in {@link PLACEMENT}.
 *
 * It only shrinks. Lower it in the same commit as the rows that close the gap, and never raise it:
 * a rise means a file reached the census with nobody deciding what happens to it.
 */
export const UNROWED_CEILING = 0

/**
 * The number of entry points `03-abi.md` section 3 must yield, exactly.
 *
 * A parse that stops matching reports an empty set, every row's entry then reads as unknown, and
 * the run is red for a reason that has nothing to do with the manifest. That is loud, which is the
 * right failure, and this count is what makes a QUIET version of it impossible: a table reworded so
 * that fifteen of nineteen rows still match would otherwise pass while four real entries were
 * refused. It moves in the same commit as a decision that adds or removes an entry.
 *
 * IT BINDS IN BOTH DIRECTIONS SINCE 2026-09-29, and it was a floor until then. The closing round over
 * the rule that holds crosswalk destinations against this set added a table of deleted entries to
 * `03-abi.md`, a table the document could plausibly carry, and watched `/internal` come back as an
 * entry: the set grew to twenty-two, a floor of nineteen said nothing, and the defect the rule was
 * written for passed it. The reader below is now scoped to its table as well, and this is the second
 * half, the one that still holds if the table's header is ever repeated. `PINNED_FLOOR` in
 * `check-evidence-corpus.mjs` took the same step on 2026-09-28 for the same reason.
 */
export const ENTRY_FLOOR = 19

/**
 * The number of directory rows `24-layout.md` section 3 must still yield.
 *
 * Same argument as {@link ENTRY_FLOOR} and the same discipline. Without it the rule below goes inert
 * the moment that table is reworded: `layoutDirectories` returns nothing, no directory is compared
 * against anything, and the run is green over a check that checked nothing. It moves in the commit
 * that adds or removes a directory.
 */
export const LAYOUT_DIR_FLOOR = 27

/**
 * The number of per-file rows `24-layout.md` section 7 must still yield.
 *
 * The table is titled "The thirty-one files the directory map cannot decide, or decides against their
 * subject" and it says of itself that it is "thirty-one judgements nobody else has checked", so the
 * floor is 31 and a table that yields fewer either lost a row or was reworded out of this reader's reach.
 * It was 33 until 2026-09-29, when the rule below removed three rows that could never be applied, a
 * file that departs and two that rule 3 drops, and the rows added one that overrides a directory.
 */
export const LAYOUT_FILE_FLOOR = 31

/**
 * Section 3 of `24-layout.md`, as `directory: files after wave 2`, plus the nested `unpublished/`
 * class the table states as one row.
 *
 * WHY THIS IS A RULE AND NOT A NOTE, and it is the same argument `destinationsFor` carries one
 * granularity down. `24-layout.md` and this table are two committed artefacts deciding the same
 * thing, a directory's population and a file's destination, and nothing held them against each
 * other. The cost was measured on 2026-09-25, when the rows below were first landed: the user's
 * decision of 2026-09-24 moved two files from landing to departing, and five places in that document
 * still counted the state before it, among them two cells of this very table. Each one reads
 * correctly on its own, which is why a reviewer does not catch it.
 *
 * The `src/<entry>/unpublished/` row is a CLASS and not a directory, so it is returned apart: its
 * cell reads "85 in 12", a file count and a directory count, and both are checked.
 *
 * AND THE ENTRY COLUMN IS READ TOO, since 2026-09-29, as `owners`: each directory's entry, or `none`.
 * A row's `entry` is a function of its destination, which `24-layout.md` section 5 says in words, and
 * until that day the generator compared a row's entry with anything only when the file declared a
 * placed symbol, so for the rows that declare none the column was free. A lens of the panel of
 * 2026-09-25 moved an entry to `/audit` on a destination inside `health/unpublished/` and watched the
 * run stay green.
 */
export function layoutDirectories(layout) {
  const out = new Map()
  const owners = new Map()
  let nested = null
  for (const m of layout.matchAll(/^\|\s*`(src[^`]*)\/`\s*\|([^|]*)\|[^|]*\|\s*(\d+)(?:\s+in\s+(\d+))?\s*\|/gm)) {
    const dir = m[1]
    if (dir.includes('<entry>')) {
      nested = { files: Number(m[3]), dirs: m[4] === undefined ? null : Number(m[4]) }
      continue
    }
    if (!out.has(dir)) out.set(dir, Number(m[3]))
    if (!owners.has(dir)) owners.set(dir, /`([^`]+)`/.exec(m[2])?.[1] ?? 'none')
  }
  return { directories: out, nested, owners }
}

/** Section 3's entry column alone, as `directory: entry`, for the rules that need it outside the layout block. */
export function layoutOwnersFor(layout) {
  return layoutDirectories(layout).owners
}

/**
 * Section 7 of `24-layout.md`, as `frozen path: subsystem`.
 *
 * Its rows are two cells, a path and a subsystem, which is a shape nothing else in the document has.
 * A file listed here that no longer lands is the drift this reader exists to report: the table is
 * consulted by rule 6, which is reached only after rules 2 and 3 have not matched, so a row for a
 * file that departs or is dropped is a row that can never be applied and reads as a live judgement.
 */
export function layoutSubsystems(layout) {
  const out = new Map()
  for (const m of layout.matchAll(/^\|\s*`(src\/[a-z0-9_/]+\.ts)`\s*\|\s*`([a-z]+)`\s*\|\s*$/gm)) {
    out.set(m[1], m[2])
  }
  return out
}

/**
 * The number of placed symbols `CROSSWALK.md` must yield, exactly.
 *
 * Without it the cross-check against that table is inert the moment the table is emptied or its
 * row shape changes: `destinationsFor` returns nothing for every file, no row can contradict
 * anything, and the run is green over a rule that checked nothing. Same argument as
 * {@link ENTRY_FLOOR} and the same discipline: it moves in the commit that moves the table.
 *
 * AND IT BINDS BOTH WAYS for the reason {@link ENTRY_FLOOR} does. It was 157 and a floor while the
 * table held 165, so eight rows could stop being read with nothing reporting it, and the closing round
 * of 2026-09-29 produced one such row: a placement with an empty entry rendered a `To` cell the reader
 * skips, and the count fell to 164 inside a floor of 157. `build-crosswalk.mjs` refuses to render that
 * row since the same day, and this is what still notices a row the reader cannot parse.
 */
export const CROSSWALK_FLOOR = 166

/**
 * Why a `rewritten` row is rewritten: a closed vocabulary, each word with the authority a wave-2
 * record names for it.
 *
 * WHY THE VERDICT NEEDS A REASON, MEASURED. The panel of 2026-09-25 swapped every `carried` and
 * `rewritten` label in the first draft of the rows and `validate` reported nothing, so the verdict was a
 * free column, read by nobody, which is the shape this bundle calls R4. The user decided the same day
 * what `carried` means, the file's own content landing unchanged with only the specifiers the move forces
 * and the named export MFT-07 forces, and a verdict that can be swapped for its opposite with nothing
 * reporting it holds no such meaning. So a `rewritten` row names why and a `carried` row names nothing,
 * and five of the words are held against committed data in both directions: `split` against the
 * crosswalk, `imports-departing` against the import edges the carry census records, `wave-2-anchor`
 * against the anchor ledger, `wave-1-collision` against the files wave 1 committed, and `abi-rigor`
 * against the surface `eslint.config.js` enables its two strictest rules on. The other fourteen
 * are declared, and the check that holds them is wave 2's diff against the frozen bodies. That count
 * read `eight` from the day the vocabulary had thirteen words until 2026-10-31, through five
 * additions none of which moved it, which is what a hand-written count beside a generated table does.
 */
export const REASONS = {
  split: 'rule 4 of 24-layout.md: the module keeps one entry and the rest moves, or the split its row states',
  'imports-departing': "02-boundary.md's BND-01: an import of a module that leaves the package is removed",
  'barrel-no-successor': "22-manifest.md's MFT-07: an import from a frozen barrel sol does not write is re-sourced module by module",
  'barrel-namespace': "22-manifest.md's MFT-07: a namespace import of a barrel whose contents change, so what it iterated is re-sourced, or a job it registered stops being registered",
  'string-paths': "rules 6 and 8 of 24-layout.md: frozen paths written as strings, or computed from the module's own location, move with their files or leave with them",
  'names-departing': "02-boundary.md's BND-01: a file that names a departing file as data, a command in commands.json or a template in configure.ts's bundle maps, drops the name",
  're-exports': "22-manifest.md's MFT-07: a published module that re-exports what its entry does not publish, what another entry publishes, or a default, drops the re-export, because the barrel is what publishes",
  'old-name': '20-execution.md section 2: the package or provider name sol replaces, in code',
  seam: "the user's decision 4 of 2026-09-25 under MFT-07: a process-wide test mutator moves to a module the entry does not own",
  'seam-types': 'rules 4 and 9 of 24-layout.md: the types a published signature names split out of the module',
  'forced-export': "03-abi.md's ABI-02: a declaration a published signature names gains an export",
  'wave-2-anchor': 'the invariant anchor-debt.json names for wave 2, whose marker wave 2 writes into the file',
  'wave-1-collision': 'the file wave 1 committed at the same path',
  'doc-comment': "20-execution.md's wave 2 item 9: a doc comment api-extractor refuses, repaired where it is written",
  'facade-type': "20-execution.md's wave 2 item 11: definePlugin's return type becomes a declaration /plugin owns",
  formatting: 'the formatter the frozen bytes were written by, pinned at 3.8.4: a line whose specifier the move shortened is reflowed',
  'published-up': "rule 9 of 24-layout.md: a module whose declarations a published signature names moves up out of the unpublished class whole, so the row's destination and its entry change with it",
  'abi-rigor': "the ABI rigor block of eslint.config.js, which 10-platform.md names: an `any` or a non-null assertion on the surface a satellite compiles against is replaced by the type sol requires, under the user's decision of 2026-10-31",
  'exports-shape': "03-abi.md's ABI-01 and finding 15 of WAVE-2-2026-10-31-the-carry.md: a body that resolves another package by a module specifier reaches only what that package's `exports` map answers under the `require` condition, so it gains a route that reads the package directory instead and therefore sees the conditional `types` and `import` form ABI-01 closes sol's own map to",
}

/**
 * The directories of a package the ABI rigor block of `eslint.config.js` covers, which is the only
 * surface the `abi-rigor` reason may be claimed on.
 *
 * A DECLARED LIST HELD AGAINST THE CONFIG, not a second copy of it. The block's two globs take any
 * package and then recurse under `src/sdk/` and `src/exceptions/`, and this generator cannot
 * read a JavaScript config without parsing it, so the list is declared here and the self-test holds
 * it against `eslint.config.js` where that file is present. The rule it drives is narrow on purpose:
 * it refuses the word on a row that lands anywhere else, which is what stops `abi-rigor` becoming the
 * reason a hand reaches for when the real one is harder to write. What it cannot do is the other
 * direction, since whether a frozen body carried an escape is a fact about the frozen tree; what
 * holds that is `npm run lint` over the landed tree, which is red while one escape survives inside
 * the same globs.
 */
export const ABI_RIGOR_SURFACE = ['src/sdk/', 'src/exceptions/']

/**
 * Symbols `CROSSWALK.md` places at a sol entry that sol writes anew rather than carries, each with the
 * invariant that re-declares it.
 *
 * The crosswalk places symbols and knows nothing about files, so it cannot say that the declaration it
 * points at is not the one that publishes. `QuotaReservation` is the case: `14-metering.md`'s MTR-01
 * turns it into a discriminated union, and the user decided on 2026-09-25 that the quota engine departs
 * and the contract half is a wave-2 module with no row. Without this list the file declaring the frozen
 * type could not depart without contradicting the crosswalk, and with a list nobody checked the escape
 * would be free, so each entry must name an invariant `INVARIANTS.md` holds, the symbol must still be
 * placed at a sol entry, and no carried row may publish the frozen declaration from that entry.
 */
export const REDECLARED = { QuotaReservation: 'MTR-01' }

/**
 * The one module each module entry publishes. `24-layout.md` section 2: a module entry has no barrel,
 * so the modules beside it publish nothing and only this one carries the entry.
 */
/**
 * The files wave 1 committed under `packages/sol/`, which a landing row may only land on by saying
 * `wave-1-collision`. `WAVE-1-2026-09-20-root-and-skeleton.md` is where they were written.
 *
 * A DECLARED LIST AND NOT A WALK OF THE TREE, and it was a walk for one day. The closing round of
 * 2026-09-29 found two things wrong with reading `packages/sol/` from disk. The gates that copy
 * `design/` alone into a scratch tree, `check-generators-honour-check.mjs` and the mutation harnesses,
 * met a generator red before any mutant was planted, so the honour gate was inert for this generator
 * and a committed harness's null run went red. And the walk answered the wrong question: it read what
 * the tree holds now, so the first file wave 2 carries onto its own destination would have turned that
 * row red as if it collided with wave 1. The self-test holds this list against the tree where the tree
 * is present.
 */
export const WAVE_ONE_FILES = ['packages/sol/src/boot/single_kernel.ts', 'packages/sol/src/providers/sol_provider.ts']

/**
 * Files whose split the crosswalk cannot see, each with what leaves the module. `split` is held both
 * ways: a file the crosswalk splits must say it, and a row that says it must be split by the crosswalk
 * or named here. `configure.ts` publishes `configure` alone from `.` and its bundle tables and env
 * validations move out of the published module, which no crosswalk row records.
 */
export const DECLARED_SPLITS = {
  'configure.ts': 'the bundle tables and the env validations leave the published module',
  // The `declare module` augmentations of the router and the request reached a host through `.`, which
  // re-exported `installRouterMacros`, `autoLoadScopedRouteFiles` and `resolveTenantId`. Decision 3
  // withdraws those names, so the augmentations move to a module `.` publishes, or `router.tenant()` and
  // `request.tenant()` stop typechecking in every host. Found by the closing round of 2026-09-29.
  'src/extensions/router.ts': 'its declare module augmentation moves to a module the root entry publishes',
  'src/extensions/request.ts': 'its declare module augmentation moves to a module the root entry publishes',
}

/**
 * Files a committed invariant says sol publishes, with the entry and the invariant. The demand census reads
 * production imports, so a symbol an invariant publishes for a consumer that does not exist yet has no
 * measured demand, and decision 3 would withdraw it; the closing round of 2026-09-29 found three rows doing
 * exactly that against ISO-06, ISO-09 and PLT-04. Held: the invariant must be one INVARIANTS.md holds, and
 * the row must publish from the entry named here.
 */
export const PUBLISHED_BY_INVARIANT = {
  'src/services/isolation/rls_boot_probe.ts': ['/isolation', 'ISO-06'],
  'src/services/isolation/rls.ts': ['/isolation', 'ISO-09'],
  'src/sdk/capabilities.ts': ['/plugin', 'PLT-04'],
}

export const MODULE_ENTRY_FILES = {
  '/commands': 'packages/sol/src/commands/main.ts',
  '/providers/sol_provider': 'packages/sol/src/providers/sol_provider.ts',
}

/**
 * Sol's entry points, read from the table in `03-abi.md` section 3, and from nothing else in it.
 *
 * The first cell of every row of that table is the entry in a backtick span, and every entry is
 * either `.` or starts with a slash. The alternative to reading it was a copy of the list, and a copy
 * is what left three committed records saying seventeen after the set reached nineteen.
 *
 * SCOPED TO THE TABLE SINCE 2026-09-29. This matched that row shape anywhere in the document, on the
 * ground that nothing else in it had the shape. That was a fact about the document's current prose and
 * not a property of the reader, and the closing round broke it with one realistic edit: a table of the
 * entries sol deletes, under section 3's paragraph that deletes them, put `/internal` back in the set,
 * and the rule holding crosswalk destinations against this set then let through the exact defect it was
 * written to catch. The rows read are the ones under the header `| Entry | What it carries |`, up to the
 * first line that is not a table row; a document with no such header yields nothing, which the count
 * above turns into a red run rather than an empty set nobody notices.
 */
export function entriesFrom(abi) {
  const out = []
  const lines = abi.split(/\r?\n/)
  const header = lines.findIndex((l) => /^\|\s*Entry\s*\|\s*What it carries\s*\|/.test(l))
  if (header < 0) return out
  for (let i = header + 2; i < lines.length && lines[i].startsWith('|'); i++) {
    const m = /^\|\s*`(\.|\/[a-z0-9_/-]+)`\s*\|/.exec(lines[i])
    if (m && !out.includes(m[1])) out.push(m[1])
  }
  return out
}

/** Every `packages/sol/` path `anchor-debt.json` has already given to a wave, mapped to that wave. */
export function anchorWaves(debt) {
  const out = new Map()
  for (const [key, value] of Object.entries(debt.unbuilt ?? {})) {
    const path = key.split('|').pop()
    const wave = /^wave\s+(\d+)/.exec(String(value))
    // The EARLIEST wave, since 2026-09-29. It was the last row read, so a path with two anchors, which
    // `safe_fetch.ts` and `metering/types.ts` already have, took whichever row the ledger listed last,
    // and moving a line in the ledger moved a verdict. The earliest is the one both readers need: the
    // rule against an anchor before the carry, and the one that makes wave 2's anchors rewrite a file.
    if (path && wave) out.set(path, Math.min(out.get(path) ?? Infinity, Number(wave[1])))
  }
  return out
}

/**
 * What core does with a file today, as one of five words plus its evidence.
 *
 * The five are a closed vocabulary over the two reachability questions `carry-surface.mjs`
 * measures plus the third kind of reach neither of them sees. `internal` and `orphan` are the ones
 * worth separating: both are unpublished, and conflating them is how a carry drops a file that
 * eleven others import.
 *
 * `chained` IS THE FIFTH AND IT WAS FOLDED INTO `orphan` UNTIL 2026-09-22. A file reached only
 * because a module `commands.json` names imports it was reached by nothing as far as this column
 * was concerned, which is the same conflation one level down: five files sat in the word a carry
 * reads as dead code. The census gained `namedReach` and this reads it, so the distinction is a
 * measurement rather than a reviewer's memory.
 */
export function reachOf(file) {
  if (file.publishedBy.length > 0) return { kind: 'published', detail: file.publishedBy.map((e) => `\`${e}\``).join(', ') }
  if (file.namedBy !== null) return { kind: 'named', detail: `by \`${file.namedBy}\`` }
  if (file.imports > 0) return { kind: 'internal', detail: `${file.imports} entr${file.imports === 1 ? 'y' : 'ies'} import it` }
  const chain = file.namedReach ?? []
  if (chain.length > 0) {
    return {
      kind: 'chained',
      detail: `only through ${chain.length} named file${chain.length === 1 ? '' : 's'}, one of them \`${chain[0]}\``,
    }
  }
  return { kind: 'orphan', detail: 'nothing reaches it' }
}

/**
 * Where `CROSSWALK.md` sends each symbol, read from the generated table rather than from the
 * generator that writes it.
 *
 * The table is committed and `build-crosswalk.mjs --check` is in the cadence, so reading it here is
 * reading a guarded artefact. The alternative was parsing the generator's source, because its map
 * sits inside `if (import.meta.main)` and cannot be imported, and a gate that parses another gate's
 * source is a gate that goes quiet the day somebody reformats it.
 */
export function crosswalkDestinations(crosswalk) {
  const out = new Map()
  for (const m of crosswalk.matchAll(/^\| `([^`]+)` \| (?:value|type) \| `[^`]*` \| `([^`]+)` \|/gm)) {
    out.set(m[1], m[2])
  }
  return out
}

/**
 * The destinations `CROSSWALK.md` already gives to the symbols one file declares, split into sol's
 * entry points and the satellite packages that leave.
 *
 * WHY THIS IS A RULE AND NOT A NOTE. `CROSSWALK.md` and this manifest are two committed artefacts
 * deciding the same thing at two granularities, symbol and file, and nothing held them against each
 * other. A row placing `src/types/config.ts` at `/models` would contradict four rows of the
 * crosswalk and both files would read correctly on their own.
 *
 * AND THE SPLIT CASE IS REAL, AGAINST A COMMITTED FINDING. Finding 46 of the closing round of
 * 2026-09-19 reads "The mechanism needs at least one source file whose exports land in two
 * different sol entries, and the finding shows none", and it was reached by reading one barrel.
 * Measured on 2026-09-21 over this census and that table there are three: `src/types/config.ts` to
 * `/types` and `/observability`, `src/services/hook_registry.ts` to `/types` and `/sdk`, and
 * `src/services/quota_service.ts` to `/metering` and to the departing quota engine, which is the
 * harder case because it crosses the package boundary rather than an entry point. A split is not a
 * violation: a file can land once and be re-exported from two barrels. What is a violation is a row
 * naming a destination the crosswalk gives to none of its symbols.
 */
export function destinationsFor(file, placed, renamed = new Map(), redeclared = {}) {
  const entries = new Set()
  const leaving = new Set()
  const renamedTo = new Set()
  for (const symbol of file.declares) {
    // A `default:X` row is demand for a default binding, which MFT-07 names `X`, so it places the file
    // that declares `X`. The driver registry is the first such row the main table carries.
    // Only for a file with a default export: a file declaring `X` as a named type, beside some other
    // file's default `X`, is not the file the demand reached.
    const key = placed.has(symbol) ? symbol : file.declares.includes('default') && placed.has(`default:${symbol}`) ? `default:${symbol}` : null
    if (key === null) continue
    // A symbol sol re-declares is not published by this declaration, and one the crosswalk renames is
    // published under its new name by the wave that writes it. Neither holds the file at the entry.
    if (Object.hasOwn(redeclared, symbol)) continue
    const to = placed.get(key)
    if (to.startsWith('.') || to.startsWith('/')) {
      if (renamed.has(key)) renamedTo.add(to)
      else entries.add(to)
    } else leaving.add(to)
  }
  return { entries, leaving, renamedTo }
}

/**
 * The symbols `CROSSWALK.md` renames, as `symbol: new name`, read off its `Renamed` column.
 *
 * That column was read by nothing until 2026-09-29, which the panel of 2026-09-25 found: three rows
 * published a frozen class name from `/observability` that the committed table renames, because rule 4
 * and this generator both read the destination and nothing else.
 */
export function crosswalkRenames(crosswalk) {
  const out = new Map()
  for (const m of crosswalk.matchAll(/^\| `([^`]+)` \| (?:value|type) \| `[^`]*` \| `[^`]+` \| `([^`]+)` \|/gm)) {
    out.set(m[1], m[2])
  }
  return out
}

/**
 * Files of the census with no row in the map.
 *
 * ONE definition, because `validate` and `summarise` each had their own and they were not the same
 * arithmetic: one counted census files without a row, the other counted the census minus the rows
 * that name a census file. They agree only while every row names a real file, which is the one
 * condition `validate` exists to check, so the gate and the number it prints would have disagreed
 * exactly when something was wrong.
 */
export function unrowedCount(files, placement) {
  return files.filter((f) => !Object.hasOwn(placement, f.path)).length
}

/** Every rule this generator enforces, pure so the self-test plants each one against an input. */
export function validate({ files, entries, placement, anchors = new Map(), placed = new Map(), ceiling = UNROWED_CEILING, entryFloor = ENTRY_FLOOR, crosswalkFloor = CROSSWALK_FLOOR, layout = '', layoutDirFloor = LAYOUT_DIR_FLOOR, layoutFileFloor = LAYOUT_FILE_FLOOR, renamed = new Map(), redeclared = REDECLARED, invariantIds = null, committed = new Set(WAVE_ONE_FILES), declaredSplits = DECLARED_SPLITS, publishedByInvariant = PUBLISHED_BY_INVARIANT, checkEntries = true }) {
  const v = []
  const known = new Map(files.map((f) => [f.path, f]))

  if (files.length === 0) {
    v.push('the carry census holds no file, so every number below is a zero nobody measured')
  }
  if (entries.length !== entryFloor) {
    v.push(
      entries.length < entryFloor
        ? `03-abi.md section 3 yields ${entries.length} entry points, below the declared ${entryFloor}. ` +
            `Either an entry was removed by a decision, in which case move ENTRY_FLOOR in that commit, or ` +
            `the table was reworded out of this generator's reach and every row's entry is now unchecked`
        : `03-abi.md section 3 yields ${entries.length} entry points, above the declared ${entryFloor}. ` +
            `Either an entry was added by a decision, in which case move ENTRY_FLOOR in that commit, or ` +
            `the reader is taking rows that are not entries, and a destination nobody publishes now passes`
    )
  }

  if (placed.size !== crosswalkFloor) {
    v.push(
      placed.size < crosswalkFloor
        ? `CROSSWALK.md yields ${placed.size} placed symbols, below the declared ${crosswalkFloor}. Either ` +
            `the table shrank by a decision, in which case move CROSSWALK_FLOOR in that commit, or rows ` +
            `stopped being readable and are no longer checked against anything`
        : `CROSSWALK.md yields ${placed.size} placed symbols, above the declared ${crosswalkFloor}. Move ` +
            `CROSSWALK_FLOOR in the commit that grew the table, so a row lost later is a count that moves`
    )
  }

  // {@link SATELLITES} is a hand-written list of what two committed sentences decided, and this is
  // what keeps it from going stale in silence: every package `CROSSWALK.md` sends a symbol to has
  // to be on it. A satellite added to the design and not here would otherwise make every row that
  // departs to it read as naming a package wave 10 does not build.
  for (const to of new Set([...placed.values()].filter((d) => !d.startsWith('.') && !d.startsWith('/')))) {
    if (!SATELLITES.includes(to)) {
      v.push(
        `CROSSWALK.md sends symbols to ${to}, which is not in this generator's SATELLITES. Either a ` +
          `satellite was added to the design and not here, in which case add it in that commit, or ` +
          `the table names a package wave 10 does not build`
      )
    }
  }

  // THE OTHER HALF OF THE SAME RULE, and it was missing until 2026-09-29. The loop above holds every
  // destination that is a package against SATELLITES and let every destination beginning with `.` or
  // `/` through unread, on the assumption that such a string is an entry point. It is only a string.
  // The re-derivation of the demand census on 2026-09-28 placed `createResolverStateBaseline` and
  // `validateResolvedHostIsPublic` at `/internal`, an entry `03-abi.md` section 3 deletes in a
  // paragraph of its own, and every gate stayed green: this one read the table and trusted the prefix,
  // and the only symptom was a row two rules downstream disagreeing with a destination nobody had
  // questioned. A symbol placed at an entry sol does not have is a symbol no consumer can reach.
  for (const to of new Set([...placed.values()].filter((d) => d.startsWith('.') || d.startsWith('/')))) {
    if (!entries.includes(to)) {
      v.push(
        `CROSSWALK.md places symbols at ${to}, which is not an entry point of 03-abi.md section 3. ` +
          `A consumer re-pointed there reaches nothing, so either the owner map in build-crosswalk.mjs ` +
          `names the wrong entry or 03-abi.md gained an entry this table has not been told about`
      )
    }
  }

  // THE RE-DECLARED LIST HELD AGAINST WHAT IT CLAIMS. See {@link REDECLARED}: an escape nobody checked
  // would let any file drop a crosswalk placement by naming it here.
  for (const [symbol, id] of Object.entries(redeclared)) {
    const to = placed.get(symbol)
    if (to === undefined || !(to.startsWith('.') || to.startsWith('/'))) {
      v.push(
        `REDECLARED names ${symbol}, which CROSSWALK.md does not place at a sol entry, so the line is a ` +
          `decision about nothing. Delete it in the commit that moved the symbol`
      )
      continue
    }
    if (invariantIds !== null && !invariantIds.has(id)) {
      v.push(`REDECLARED says ${id} re-declares ${symbol}, and INVARIANTS.md holds no ${id}`)
    }
    for (const f of files) {
      const r = placement[f.path]
      if (!r || !(f.declares ?? []).includes(symbol)) continue
      // From ANY entry, since 2026-09-29: the escape frees the declaring file from the crosswalk
      // everywhere, so the guard has to hold everywhere, and it held only at the placed entry.
      if ((r[2] === 'carried' || r[2] === 'rewritten') && r[1] !== UNPUBLISHED) {
        v.push(
          `${f.path} publishes ${symbol} from ${r[1]}, and REDECLARED says ${id} writes it anew at ${to}, so ` +
            `the frozen declaration would publish beside the one sol writes`
        )
      }
    }
  }

  const claimed = new Map()
  for (const [path, row] of Object.entries(placement).sort()) {
    const [to, entry, verdict] = row
    if (!known.has(path)) {
      v.push(`${path} has a row and is not in the census, so it names a file the frozen package does not hold`)
    }
    if (!VERDICTS.includes(verdict)) {
      v.push(`${path} is ${verdict}, which is not one of ${VERDICTS.join(', ')}`)
    }
    if (entry !== UNPUBLISHED && !entries.includes(entry)) {
      v.push(`${path} publishes from ${entry}, which is not an entry point of 03-abi.md section 3 and is not ${UNPUBLISHED}`)
    }

    // The crosswalk, held against this table. See `destinationsFor`.
    const file = known.get(path)
    if (file) {
      const { entries: says, leaving: leaves, renamedTo } = destinationsFor(file, placed, renamed, redeclared)
      // A file whose only placed symbols are renamed lands in its entry's `unpublished/`: the frozen
      // declaration is the implementation behind the accessor a later wave publishes, and publishing
      // it would put a name in the golden that the crosswalk has already decided against. The user's
      // decision of 2026-09-29, for `CircuitBreakerService`, `TenantQueueService` and `TelemetryService`.
      if (says.size === 0 && renamedTo.size > 0 && (verdict === 'carried' || verdict === 'rewritten')) {
        // The entry's own directory, since 2026-09-29: before, any `unpublished/` passed, including one of
        // another entry. Read from section 3's owners where a layout is given.
        const ownDirs = [...layoutOwnersFor(layout)].filter(([, e]) => renamedTo.has(e)).map(([d]) => `${DESTINATION_ROOT}${d}/unpublished/`)
        const inOwn = ownDirs.length === 0 ? to.includes('/unpublished/') : ownDirs.some((d) => to.startsWith(d) && !to.slice(d.length).includes('/'))
        if (entry !== UNPUBLISHED || !inOwn) {
          v.push(
            `${path} declares only symbols CROSSWALK.md renames, published under their new names from ` +
              `${[...renamedTo].sort().join(', ')} by a later wave, and lands at ${to} with entry ${entry}. ` +
              `It belongs in that entry's unpublished/, or the golden carries a name the table renamed`
          )
        }
      }
      // A MIXED FILE, one renamed symbol and one plain: published from the plain symbol's entry, its
      // `export *` carries the frozen name of the renamed one into that golden. It publishes only if
      // it splits. Latent on 2026-09-29, when no real file is mixed, and found by the closing round.
      if (says.size > 0 && renamedTo.size > 0 && entry !== UNPUBLISHED && !(row[3] ?? []).includes('split')) {
        v.push(
          `${path} publishes from ${entry} and also declares a symbol CROSSWALK.md renames, so its frozen ` +
            `name would publish too. Such a file splits, and its row says split`
        )
      }
      if (says.size > 0 && !says.has(entry)) {
        v.push(
          `${path} is given ${entry} here and CROSSWALK.md sends the symbols it declares to ` +
            `${[...says].sort().join(', ')}. Two committed artefacts then place the same code in two ` +
            `places, and each reads correctly on its own`
        )
      }
      // The same rule on the other side of the boundary. A row that departs to one package while
      // the crosswalk sends that file's symbols to a different one is the same two artefacts
      // disagreeing, and it decides which package wave 10 has to hold the code.
      if (verdict === 'departs' && leaves.size > 0 && !leaves.has(to)) {
        v.push(
          `${path} departs to ${to} here and CROSSWALK.md sends the symbols it declares to ` +
            `${[...leaves].sort().join(', ')}. Wave 10 then has two answers about which package holds it`
        )
      }
    }
    if (verdict === 'dropped') {
      if (to !== '') v.push(`${path} is dropped and names the destination ${to}. A dropped file lands nowhere`)
      if (entry !== UNPUBLISHED) v.push(`${path} is dropped and publishes from ${entry}. A dropped file publishes nothing`)
    } else if (verdict === 'departs') {
      // A departing row names a PACKAGE and not a path, because wave 10 has not decided any of
      // those packages' layouts and a path here would be this table inventing one. What it must
      // name is which of the seven receives the file, so that the extraction has a ledger.
      if (!SATELLITES.includes(to)) {
        v.push(
          `${path} departs to ${to || 'nowhere'}, which is not one of the packages wave 10 builds: ` +
            `${SATELLITES.join(', ')}. A file that leaves sol leaves for somewhere, and a row that ` +
            `does not say where is the absence the fourth verdict exists to remove`
        )
      }
      if (entry !== UNPUBLISHED) {
        v.push(`${path} departs and publishes from ${entry}. A file sol does not ship publishes nothing from sol`)
      }
    } else {
      if (to === '') {
        v.push(`${path} is ${verdict} and names no destination, so nothing says where it lands`)
      } else if (!to.startsWith(DESTINATION_ROOT)) {
        v.push(`${path} lands at ${to}, which is outside ${DESTINATION_ROOT}`)
      }
    }
    // A package name is not a path, so a departing row claims nothing and collides with nothing:
    // six files leaving for `@adonisjs-lasagna/metrics` is the expected shape and not a carry that
    // writes two files to one place.
    if (to !== '' && verdict !== 'departs') {
      if (claimed.has(to)) {
        v.push(`${to} is claimed by both ${claimed.get(to)} and ${path}. A carry that writes two files to one path loses one`)
      } else {
        claimed.set(to, path)
      }
      // The two committed artefacts held against each other, and what they mean is not the same
      // thing. `anchor-debt.json` says which wave FILLS an anchor; this table says which wave
      // CREATES the file. Until 2026-09-24 the generator read them as one question and refused any
      // destination the ledger gave to another wave, which made six correct carry rows red and
      // pushed the layout toward provisional filenames that existed only to dodge this rule.
      //
      // A LATER wave is the ordinary shape of a carry: wave 2 lands the file and wave 4 writes the
      // mechanism into it, which `20-execution.md:249` already records for `ConnectionLru`, whose
      // five ledger rows land in wave 3 because wave 2 moved the file carrying them. What makes it
      // safe rather than merely permitted is that `check-anchors.mjs` gained the matching state on
      // the same day: a declared debt row now covers "the file is carried and its marker is
      // pending", so the anchor gate reports the row instead of firing three violations at it.
      //
      // An EARLIER wave is still a contradiction, because nobody fills an anchor in a file that
      // does not exist yet, and it is the one direction no reading of the two fields reconciles.
      const wave = anchors.get(to)
      if (wave !== undefined && wave < CARRY_WAVE) {
        v.push(
          `${path} lands at ${to}, which anchor-debt.json gives to wave ${wave}, before the carry. ` +
            `An anchor cannot be filled in a file no wave has written yet, so either the debt row ` +
            `moves to wave ${CARRY_WAVE} or later, or the carry does not land the file there`
        )
      }
    }
  }

  // THE LAYOUT DOCUMENT, HELD AGAINST THE ROWS. `24-layout.md` is the authority every destination
  // here cites, and until 2026-09-25 the citation ran one way only: the rows were derived from the
  // document and nothing ever asked the document whether the rows it got were the rows it described.
  // Landing all 368 for the first time answered that by measurement. Two cells of section 3's table
  // and one row of section 7's still described the state before the user's decision of 2026-09-24,
  // which moved `src/commands/tenant_gdpr_anonymize.ts` and `src/services/evaluation_strategy_registry.ts`
  // out of sol: the commands cell said 31 where the rows land 30, the nested `unpublished/` cell said
  // 101 where they land 100, and section 7 still gave a subsystem to a file that departs before rule
  // 6 is ever reached. This is the shape the cadence keeps producing, a decision taken mid-pass and
  // applied everywhere except in the places that counted the old state, and the only thing that
  // catches it is a rule that reads both artefacts.
  //
  // The floors are what keep it from going quiet, for the reason ENTRY_FLOOR exists: a table reworded
  // out of the reader's reach yields nothing to compare, and nothing to compare passes.
  const { directories: layoutDirs, nested: layoutNested, owners: layoutOwners } = layoutDirectories(layout)
  const layoutFiles = layoutSubsystems(layout)
  if (layoutDirs.size < layoutDirFloor) {
    v.push(
      `24-layout.md section 3 yields ${layoutDirs.size} directory rows, below the declared floor of ` +
        `${layoutDirFloor}. Either a directory was removed by a decision, in which case move the floor ` +
        `in that commit, or the table was reworded out of this generator's reach and no directory's ` +
        `population is checked against the rows any more`
    )
  }
  if (layoutFiles.size < layoutFileFloor) {
    v.push(
      `24-layout.md section 7 yields ${layoutFiles.size} per-file rows, below the declared floor of ` +
        `${layoutFileFloor}, so the thirty-three judgements that table carries are no longer checked ` +
        `against the rows they decide`
    )
  }
  if (layoutDirs.size > 0) {
    const landed = new Map()
    let nestedFiles = 0
    const nestedDirs = new Set()
    for (const r of Object.values(placement)) {
      const [to, , verdict] = r
      if (verdict === 'dropped' || verdict === 'departs' || !to.startsWith(DESTINATION_ROOT)) continue
      const rel = to.slice(DESTINATION_ROOT.length)
      if (!rel.startsWith('src/')) continue
      const dir = rel.slice(0, rel.lastIndexOf('/'))
      if (dir.endsWith('/unpublished')) {
        nestedFiles++
        nestedDirs.add(dir)
        continue
      }
      landed.set(dir, (landed.get(dir) ?? 0) + 1)
    }
    // THE NESTED CLASS BY ITS PARENT, and until 2026-09-29 only as a total. The closing round moved a
    // row into `src/services/unpublished/`, a directory named for a layer section 3 refuses, bumped the
    // class's directory count as the red run asked, and the run went green; `src/boot/unpublished/`,
    // under a directory no entry owns, and `src/health/checks/unpublished/`, two levels down, passed the
    // same way. An `unpublished/` directory is the unpublished half of a directory a barrel entry owns,
    // which section 5 says, so its parent must be one section 3 lists with such an entry.
    for (const dir of nestedDirs) {
      const parent = dir.slice(0, -'/unpublished'.length)
      const owner = layoutOwners.get(parent)
      if (owner === undefined || owner === 'none' || Object.hasOwn(MODULE_ENTRY_FILES, owner)) {
        v.push(
          `rows land files in ${dir}/, and ${parent}/ is ${owner === undefined ? 'a directory 24-layout.md section 3 does not list' : owner === 'none' ? 'a directory no entry owns, which stays flat' : `a module entry's directory, which has no barrel`}. ` +
            `An unpublished/ directory is the half of a barrel entry's directory that entry does not publish`
        )
      }
    }
    // AND EVERY DESTINATION OUTSIDE src/, which this rule skipped. Only a template lands outside `src/`,
    // and rule 1 keeps its frozen path because `configure.ts` addresses it by name, so a template moved
    // off that path, or any other file landing outside `src/`, is a place the layout never decided.
    for (const [path, [to, , verdict]] of Object.entries(placement)) {
      if (verdict === 'dropped' || verdict === 'departs' || !to.startsWith(DESTINATION_ROOT)) continue
      const rel = to.slice(DESTINATION_ROOT.length)
      if (rel.startsWith('src/')) continue
      if (!path.startsWith('stubs/') || rel !== path) {
        v.push(
          `${path} lands at ${to}, outside src/. Only a template lands outside src/, and it keeps its ` +
            `frozen path, ${DESTINATION_ROOT}${path.startsWith('stubs/') ? path : 'stubs/...'}, because configure.ts addresses it by name`
        )
      }
    }
    for (const [dir, want] of layoutDirs) {
      const got = landed.get(dir) ?? 0
      if (got !== want) {
        v.push(
          `24-layout.md section 3 says ${dir}/ holds ${want} files after wave 2 and these rows land ` +
            `${got} there. One of the two is stale, and the document is the authority the destination ` +
            `column cites, so a row set that disagrees with it cites nothing`
        )
      }
    }
    for (const dir of landed.keys()) {
      if (!layoutDirs.has(dir)) {
        v.push(
          `rows land ${landed.get(dir)} files in ${dir}/, which 24-layout.md section 3 does not list. ` +
            `A directory the layout never decided is a directory this table invented`
        )
      }
    }
    if (layoutNested !== null) {
      if (nestedFiles !== layoutNested.files) {
        v.push(
          `24-layout.md section 3 says the nested unpublished/ class holds ${layoutNested.files} files ` +
            `and these rows land ${nestedFiles}`
        )
      }
      if (layoutNested.dirs !== null && nestedDirs.size !== layoutNested.dirs) {
        v.push(
          `24-layout.md section 3 says the nested unpublished/ class spans ${layoutNested.dirs} ` +
            `directories and these rows use ${nestedDirs.size}`
        )
      }
    }
  }
  for (const [path, subsystem] of layoutFiles) {
    const r = placement[path]
    if (r === undefined) continue
    const [to, , verdict] = r
    if (verdict === 'dropped' || verdict === 'departs') {
      v.push(
        `24-layout.md section 7 gives ${path} the subsystem ${subsystem} and this table ${verdict === 'departs' ? 'sends it out of the package' : 'drops it'}. ` +
          `Rule 6 reads that table only after rules 2 and 3 have not matched, so the row cannot be ` +
          `applied and reads as a live judgement`
      )
      continue
    }
    const want = `${DESTINATION_ROOT}src/${subsystem}/`
    if (!to.startsWith(want)) {
      v.push(
        `24-layout.md section 7 gives ${path} the subsystem ${subsystem} and this table lands it at ` +
          `${to}, which is not under ${want}`
      )
    }
  }

  // A ROW'S ENTRY IS A FUNCTION OF ITS DESTINATION, which `24-layout.md` section 5 states with its three
  // exemptions and which nothing checked until 2026-09-29: before, the entry was compared with the
  // crosswalk only for a file declaring a placed symbol, so for the rows that declare none it was a free
  // field. Skipped when section 3 yields nothing, because the floor above already turns that red.
  if (checkEntries && layoutOwners.size > 0) {
    for (const [path, [to, entry, verdict]] of Object.entries(placement)) {
      if (verdict !== 'carried' && verdict !== 'rewritten') continue
      if (!to.startsWith(DESTINATION_ROOT)) continue
      const rel = to.slice(DESTINATION_ROOT.length)
      let want
      if (!rel.startsWith('src/')) want = UNPUBLISHED
      else {
        const dir = rel.slice(0, rel.lastIndexOf('/'))
        const owner = dir.endsWith('/unpublished') ? 'none' : layoutOwners.get(dir)
        if (owner === undefined) continue
        if (owner === 'none') want = UNPUBLISHED
        else if (Object.hasOwn(MODULE_ENTRY_FILES, owner)) want = MODULE_ENTRY_FILES[owner] === to ? owner : UNPUBLISHED
        else want = owner
      }
      if (entry !== want) {
        v.push(
          `${path} lands at ${to} with entry ${entry}, and a file there has entry ${want} by 24-layout.md ` +
            `section 3 and section 5. The entry column is derived, so a row that disagrees with its own ` +
            `destination is two decisions where the layout makes one`
        )
      }
    }
    for (const [e, file] of Object.entries(MODULE_ENTRY_FILES)) {
      if (!entries.includes(e) || ![...layoutOwners.values()].includes(e)) continue
      const n = Object.values(placement).filter(([to]) => to === file).length
      if (n !== 1) v.push(`${n} rows land at ${file}, the module ${e} publishes, and a module entry is exactly one module`)
    }
  }

  // NO ROW LANDS WHERE WAVE 2 WRITES A BARREL. The collision rule above builds its claims from the rows,
  // and wave 2 writes seventeen barrels that have no row, so a row landing on `src/sdk/index.ts` would
  // pass it and overwrite the barrel MFT-07 requires. Found by the panel of 2026-09-25.
  for (const [path, [to, , verdict]] of Object.entries(placement)) {
    if (verdict !== 'carried' && verdict !== 'rewritten') continue
    const rel = to.slice(DESTINATION_ROOT.length)
    if (!to.startsWith(DESTINATION_ROOT) || !rel.startsWith('src/') || !rel.endsWith('/index.ts')) continue
    const owner = layoutOwners.get(rel.slice(0, rel.lastIndexOf('/')))
    if (owner !== undefined && owner !== 'none' && !Object.hasOwn(MODULE_ENTRY_FILES, owner)) {
      v.push(`${path} lands at ${to}, where wave 2 writes ${owner}'s barrel, so the carry would overwrite it`)
    }
  }

  // THE VERDICT HAS A REASON, and four of the eleven are held against committed data both ways. See
  // {@link REASONS}. The census floor first: without the edges the rule that makes a carried file's
  // imports checkable reads nothing, and a run over nothing passes.
  if (files.length > 0 && !files.some((f) => Array.isArray(f.localImports))) {
    v.push(
      'the carry census records no import edges, so a carried file that imports a module that departs ' +
        'is read by nothing. It is carry-surface.json with the localImports field, born by take-census.mjs'
    )
  }
  const departing = new Set(Object.entries(placement).filter(([, r]) => r[2] === 'departs').map(([p]) => p))
  // A DROPPED MODULE THAT DECLARES SOMETHING has no successor at all: a barrel is re-sourced to the
  // barrel or the module wave 2 writes, and a dropped declaration is gone. So a landing file importing
  // one would not compile, whatever its reasons. None does on 2026-09-29; the round found the rule absent.
  const gone = new Set(Object.entries(placement).filter(([p, r]) => r[2] === 'dropped' && (known.get(p)?.declares ?? []).some((d) => d !== 'default')).map(([p]) => p))
  for (const [path, [, , verdict]] of Object.entries(placement)) {
    if (verdict !== 'carried' && verdict !== 'rewritten') continue
    const hit = (known.get(path)?.localImports ?? []).filter((p) => gone.has(p))
    if (hit.length > 0) v.push(`${path} lands and imports ${hit.join(', ')}, dropped with declarations no module carries, so it would not compile`)
  }
  for (const [path, row] of Object.entries(placement)) {
    const [to, , verdict, reasons] = row
    if (reasons !== undefined && !Array.isArray(reasons)) {
      v.push(`${path} gives its reasons as ${typeof reasons}, and they are a list`)
      continue
    }
    const rs = reasons ?? []
    for (const r of rs) {
      if (!Object.hasOwn(REASONS, r)) v.push(`${path} gives the reason ${r}, which is not one of ${Object.keys(REASONS).join(', ')}`)
    }
    if (verdict === 'rewritten' && rs.length === 0) {
      v.push(`${path} is rewritten and names no reason, so nothing distinguishes it from a carried file`)
    }
    if (verdict !== 'rewritten' && rs.length > 0) {
      v.push(`${path} is ${verdict} and names reasons, which only a rewritten row carries`)
    }
    if (rs.includes('abi-rigor') && !ABI_RIGOR_SURFACE.some((dir) => to.includes(`/${dir}`))) {
      v.push(
        `${path} says abi-rigor and lands at ${to}, which is outside the surface eslint.config.js enables ` +
          `no-explicit-any and no-non-null-assertion on (${ABI_RIGOR_SURFACE.join(', ')}), so no lint rule there asked for the change`
      )
    }
    if (verdict !== 'carried' && verdict !== 'rewritten') continue
    const file = known.get(path)
    if (file && destinationsFor(file, placed, renamed, redeclared).entries.size > 1 && !rs.includes('split')) {
      v.push(`${path} declares symbols CROSSWALK.md sends to two entries, so it splits, and its row does not say split`)
    }
    const crosswalkSplits = file ? destinationsFor(file, placed, renamed, redeclared).entries.size > 1 : false
    if (rs.includes('split') && !crosswalkSplits && !Object.hasOwn(declaredSplits, path) && !(file && destinationsFor(file, placed, renamed, redeclared).renamedTo.size > 0)) {
      v.push(`${path} says split, and neither CROSSWALK.md splits it nor DECLARED_SPLITS names it`)
    }
    if (file && Array.isArray(file.localImports)) {
      const gone = file.localImports.filter((p) => departing.has(p))
      if (gone.length > 0 && !rs.includes('imports-departing')) {
        v.push(
          `${path} imports ${gone.join(', ')}, which ${gone.length === 1 ? 'departs' : 'depart'}, and its row ` +
            `does not say imports-departing, so it would land holding an import with nowhere to point`
        )
      }
      if (gone.length === 0 && rs.includes('imports-departing')) {
        v.push(`${path} says imports-departing and imports nothing that departs`)
      }
    }
    const anchored = anchors.get(to) === CARRY_WAVE
    if (anchored && !rs.includes('wave-2-anchor')) {
      v.push(`${path} lands at ${to}, whose anchor the ledger gives to wave ${CARRY_WAVE}, so wave ${CARRY_WAVE} writes into it and it is not carried unchanged`)
    }
    if (!anchored && rs.includes('wave-2-anchor')) v.push(`${path} says wave-2-anchor and the ledger gives ${to} to no anchor of wave ${CARRY_WAVE}`)
    const exists = committed.has(to)
    if (exists && !rs.includes('wave-1-collision')) v.push(`${path} lands at ${to}, which is already committed, and its row does not say wave-1-collision`)
    if (!exists && rs.includes('wave-1-collision')) v.push(`${path} says wave-1-collision and nothing is committed at ${to}`)
  }

  // PUBLISHED BY AN INVARIANT, held both against the ledger of invariants and against the row.
  for (const [path, [want, id]] of Object.entries(publishedByInvariant)) {
    if (invariantIds !== null && !invariantIds.has(id)) v.push(`PUBLISHED_BY_INVARIANT cites ${id} for ${path}, and INVARIANTS.md holds no ${id}`)
    const r = placement[path]
    if (r !== undefined && r[1] !== want) v.push(`${path} is given ${r[1]} here, and ${id} publishes it from ${want}`)
  }

  // RE-EXPORTS AND NAMES OF DEPARTING FILES, both held both ways against the census. A published module
  // that re-exports a module its entry does not publish, one another entry publishes, or a forwarded
  // default must drop the re-export; a file the census records naming a departing file must drop the name.
  const namesDeparting = new Map()
  for (const f of files) {
    if (f.namedBy && placement[f.path]?.[2] === 'departs') namesDeparting.set(f.namedBy, (namesDeparting.get(f.namedBy) ?? 0) + 1)
  }
  for (const [path, row] of Object.entries(placement)) {
    const [, entry, verdict, reasons] = row
    if (verdict !== 'carried' && verdict !== 'rewritten') continue
    const rs = Array.isArray(reasons) ? reasons : []
    const file = known.get(path)
    let needs = false
    if (file && entry !== UNPUBLISHED) {
      for (const target of file.reExports ?? []) {
        const tr = placement[target]
        if (!tr || tr[2] === 'departs' || tr[2] === 'dropped') continue
        if (tr[1] === UNPUBLISHED || tr[1] !== entry) needs = true
      }
      if ((file.reExportsDefault ?? []).length > 0) needs = true
    }
    if (needs && !rs.includes('re-exports')) {
      v.push(`${path} publishes from ${entry} and re-exports what that entry does not publish, what another entry publishes, or a default, and its row does not say re-exports`)
    }
    if (!needs && rs.includes('re-exports')) v.push(`${path} says re-exports and publishes no re-export that needs dropping`)
    const named = namesDeparting.get(path) ?? 0
    if (named > 0 && !rs.includes('names-departing')) v.push(`${path} names ${named} departing file${named === 1 ? '' : 's'} as data, and its row does not say names-departing`)
    if (named === 0 && rs.includes('names-departing')) v.push(`${path} says names-departing and the census records it naming no departing file`)
  }
  if (files.length > 0 && !files.some((f) => Array.isArray(f.reExports))) {
    v.push('the carry census records no re-export edges, so a published module that republishes withdrawn surface is read by nothing')
  }

  for (const path of Object.keys(declaredSplits)) {
    const r = placement[path]
    if (r !== undefined && !(r[3] ?? []).includes('split')) v.push(`DECLARED_SPLITS names ${path}, whose row does not say split, so the line decides nothing`)
  }

  const unrowed = unrowedCount(files, placement)
  if (unrowed > ceiling) {
    v.push(
      `${unrowed} files have no row in the placement map, above the declared ceiling of ${ceiling}. ` +
        `A rise means a file reached the census with nobody deciding what happens to it`
    )
  }
  if (unrowed < ceiling) {
    v.push(
      `${unrowed} files have no row in the placement map, below the declared ceiling of ${ceiling}. ` +
        `Lower UNROWED_CEILING to ${unrowed} in the same commit, so the list can only shrink`
    )
  }
  return v
}

/** The counts the table states about itself, derived once so the prose and the rows cannot disagree. */
export function summarise(files, placement) {
  const byReach = { published: 0, internal: 0, named: 0, chained: 0, orphan: 0 }
  for (const f of files) byReach[reachOf(f).kind]++
  const rows = Object.entries(placement)
  const byVerdict = Object.fromEntries(VERDICTS.map((k) => [k, 0]))
  // WITHDRAWN COUNTS WHAT SOL SHIPS AND DOES NOT PUBLISH, and until 2026-09-22 it counted every
  // published file whose row said `unpublished`, which swept in the dropped rows and, once the
  // fourth verdict existed, the departing ones. Three different decisions in one number, and the
  // sentence it feeds calls it "a withdrawal of published surface", which is only true of the
  // first. A file that leaves for a satellite withdraws nothing from sol: it was never sol's.
  let withdrawn = 0
  let leftPublished = 0
  for (const [path, [, entry, verdict]] of rows) {
    if (Object.hasOwn(byVerdict, verdict)) byVerdict[verdict]++
    const f = files.find((x) => x.path === path)
    if (!f || f.publishedBy.length === 0) continue
    if (entry === UNPUBLISHED && (verdict === 'carried' || verdict === 'rewritten')) withdrawn++
    if (verdict === 'dropped' || verdict === 'departs') leftPublished++
  }
  return {
    total: files.length,
    placed: rows.length,
    unrowed: unrowedCount(files, placement),
    byReach,
    byVerdict,
    withdrawn,
    leftPublished,
    bytes: files.reduce((a, f) => a + f.bytes, 0),
    lines: files.reduce((a, f) => a + f.newlines, 0),
  }
}

/** The directory each file belongs to for the shape table, one level under `src/` and whole elsewhere. */
export function groupOf(path) {
  if (path.startsWith('src/')) {
    const rest = path.slice(4)
    return rest.includes('/') ? `src/${rest.split('/')[0]}` : 'src'
  }
  if (path.startsWith('stubs/')) return 'stubs'
  return '(root)'
}

export function render(census, entries, placement, placed = new Map(), renamed = new Map(), waveEdits = {}) {
  // Guidance is read as `validate` reads it: a renamed symbol still guides its file toward its entry,
  // into that entry's unpublished/, and a re-declared one guides nothing, since its frozen declaration
  // is not what publishes.
  const dest = (f) => destinationsFor(f, placed, renamed, REDECLARED)
  const files = census.files
  const s = summarise(files, placement)
  const groups = new Map()
  for (const f of files) {
    const g = groupOf(f.path)
    if (!groups.has(g)) groups.set(g, { files: 0, placed: 0 })
    groups.get(g).files++
    if (Object.hasOwn(placement, f.path)) groups.get(g).placed++
  }

  const out = []
  out.push('# CARRY-MANIFEST: the frozen package, file by file')
  out.push('')
  out.push('**Generated by `build-carry-manifest.mjs`. Do not edit by hand.**')
  out.push('')
  out.push(
    `Every file wave 2 has to decide about: ${s.total} files of the package frozen at ` +
      `\`${census.frozenAt}\`, ${s.bytes} bytes and ${s.lines} lines, measured by ` +
      '`_evidence/carry-surface.mjs`. ' +
      `${s.placed} placed, ${s.unrowed} with no row (ceiling ${UNROWED_CEILING}). ` +
      'The unrowed count only shrinks and it reaches zero before the first file is carried.'
  )
  out.push('')
  out.push(
    'The subject is wider than `src/`, under the decision of 2026-09-20: every file under `src/`, ' +
      'every template under `stubs/`, and the two at the package root the published surface reaches. ' +
      '`configure.ts` and the templates are what decide what a host database becomes, and the record ' +
      'that specified this table stops at `src/`.'
  )
  out.push('')
  const namers = [...new Set(files.filter((f) => f.namedBy !== null).map((f) => f.namedBy))].sort()
  out.push(
    `Core publishes ${s.byReach.published} of these files from at least one of its ` +
      `${Object.keys(census.entries).length} entry points. Of the rest, ${s.byReach.internal} are ` +
      `imported by a published file without being published themselves, ${s.byReach.named} are ` +
      `reached by NAME rather than by an import, ${s.byReach.chained} are reached only through the ` +
      `module graph of a file that is itself reached by name, and ${s.byReach.orphan} are reached by ` +
      'nothing at all. Those middle classes are the ones a carry gets wrong, because a file nothing ' +
      'imports looks dead: ' +
      namers
        .map((n) => `${files.filter((f) => f.namedBy === n).length} are loaded by writing their names in \`${n}\``)
        .join(', ') +
      '.'
  )
  out.push('')
  out.push(
    `Of the files core publishes, ${s.withdrawn} land in sol marked \`${UNPUBLISHED}\`, which is a ` +
      `withdrawal of published surface, and ${s.leftPublished} do not land in sol at all. Both are ` +
      'decisions rather than consequences of one, and they are counted apart because a file that ' +
      "leaves for a satellite withdraws nothing: it was never sol's to publish."
  )
  out.push('')
  // GUIDANCE IS NOT THE SAME AS GUIDANCE TOWARD A SOL ENTRY, and counting only the second read
  // nineteen files as undecided that the crosswalk had already decided. A file whose symbols the
  // table sends to `@adonisjs-lasagna/metrics` is carrying the strongest guidance there is, which
  // is that it does not land in sol at all. Measured on 2026-09-22: 86 files toward an entry, 20
  // toward a satellite, one in both, so 105 guided and 263 undecided rather than 282.
  const toEntry = files.filter((f) => dest(f).entries.size + dest(f).renamedTo.size > 0)
  const toSatellite = files.filter((f) => dest(f).leaving.size > 0)
  const guided = files.filter((f) => {
    const d = dest(f)
    return d.entries.size > 0 || d.renamedTo.size > 0 || d.leaving.size > 0
  })
  const split = files.filter((f) => dest(f).entries.size > 1)
  const leaving = files.filter((f) => {
    const d = dest(f)
    return d.leaving.size > 0 && d.entries.size > 0
  })
  out.push(
    `\`CROSSWALK.md\` already places ${placed.size} symbols, and ${guided.length} of these files ` +
      `declare at least one of them: ${toEntry.length} toward a sol entry point and ` +
      `${toSatellite.length} toward a satellite package, which is guidance that the file does not ` +
      `land in sol at all. So ${files.length - guided.length} rows are decisions with no guidance of ` +
      'any kind. A row that contradicts the crosswalk is a violation here, which is the ' +
      'only thing holding the two artefacts together: they decide the same thing at two ' +
      'granularities and each reads correctly on its own.'
  )
  out.push('')
  if (split.length > 0 || leaving.length > 0) {
    out.push(
      `${split.length} of these files ${split.length === 1 ? 'declares' : 'declare'} symbols the ` +
        `crosswalk sends to two different entry ` +
        `points, and ${leaving.length} ${leaving.length === 1 ? 'declares' : 'declare'} symbols that ` +
        'leave the package altogether. Finding 46 ' +
        'of the closing round of `DECISION-2026-09-19-greenfield-execution.md` says there are none of ' +
        'the first kind, reached by reading one barrel. They are decisions rather than violations: a ' +
        'file can land once and be re-exported from two places.'
    )
    out.push('')
    out.push('| File | Goes to |')
    out.push('|---|---|')
    for (const f of [...new Set([...split, ...leaving])].sort((a, b) => a.path.localeCompare(b.path))) {
      const d = dest(f)
      out.push(`| \`${f.path}\` | ${[...d.entries, ...d.leaving].sort().map((x) => `\`${x}\``).join(', ')} |`)
    }
    out.push('')
  }
  out.push('## The shape of the work')
  out.push('')
  out.push('| Directory | Files | Placed | With no row |')
  out.push('|---|---|---|---|')
  for (const [g, c] of [...groups].sort((a, b) => b[1].files - a[1].files || a[0].localeCompare(b[0]))) {
    out.push(`| \`${g}\` | ${c.files} | ${c.placed} | ${c.files - c.placed} |`)
  }
  out.push('')
  out.push('## Verdicts')
  out.push('')
  out.push(
    'Every verdict here is what the CARRY did, and none of them moves again. A wave after the carry that ' +
      'changes a landed body declares it in `wave-edits.json` and the manifest prints it in the `Changed by` ' +
      "column, rather than re-verdicting the row: the words below describe wave 2's reading of a frozen file, " +
      'and a later wave editing the body does not change what wave 2 did. Taken on 2026-11-01, when waves 3 ' +
      'and 4 were measured to need 23 of the 186 `carried` bodies and re-verdicting them would have deleted ' +
      'their ledger rows, which is the one thing holding them against the frozen tree.'
  )
  out.push('')
  out.push('| Verdict | Files | What it means |')
  out.push('|---|---|---|')
  out.push(
    `| carried | ${s.byVerdict.carried} | The file's own content lands unchanged BY THE CARRY. The only differences wave 2's diff may ` +
      'show for it are the relative specifiers the move forces, each resolving to the same declaration and rewritten ' +
      'in a declared mechanical step, and the named export MFT-07 forces beside a default binding. Anything else makes ' +
      'the row rewritten. The user decided this reading on 2026-09-25. Whether a LATER wave has changed the body ' +
      'since is the `Changed by` column and not this word. |'
  )
  out.push(
    `| rewritten | ${s.byVerdict.rewritten} | The file changes beyond that, for the reasons printed in its row, and the ` +
      'wave-2 record names the authority of each reason, which the table below gives. |'
  )
  out.push(
    `| dropped | ${s.byVerdict.dropped} | Nothing lands anywhere. The file's absence is the decision, ` +
      'and no later wave is waiting for it. |'
  )
  out.push(
    `| departs | ${s.byVerdict.departs} | Nothing lands in sol and the file is wave 10's to carry ` +
      'into the package named beside it. Added 2026-09-22, because the row above said both things at once. |'
  )
  out.push(`| (no row) | ${s.unrowed} | Nobody has decided. This column reaches zero before the carry starts. |`)
  out.push('')
  out.push('## Why a row is rewritten')
  out.push('')
  out.push(
    'A closed vocabulary. Five of the reasons are held by `build-carry-manifest.mjs` against committed data in both ' +
      'directions: `split` against `CROSSWALK.md`, `imports-departing` against the import edges the carry census ' +
      'records, `wave-2-anchor` against `anchor-debt.json`, `wave-1-collision` against the files wave 1 committed, and ' +
      '`abi-rigor` against the surface `eslint.config.js` enables `no-explicit-any` and `no-non-null-assertion` on. ' +
      'The others are declared, and what holds them is wave 2\'s diff against the frozen bodies.'
  )
  out.push('')
  out.push('| Reason | Rows | Authority and what changes |')
  out.push('|---|---|---|')
  for (const [reason, authority] of Object.entries(REASONS)) {
    const n = Object.values(placement).filter((r) => (r[3] ?? []).includes(reason)).length
    out.push(`| \`${reason}\` | ${n} | ${authority} |`)
  }
  out.push('')
  out.push('## The manifest')
  out.push('')
  // `Changed by` is the column added on 2026-11-01 with rule 6 of `check-carried-diff.mjs`. The
  // verdict beside it is what the CARRY did and it never moves again, so a row that still reads
  // `carried` after wave 3 rewrote its body would read right and be false: this column is what makes
  // that visible in the artefact a reviewer opens. The REASON lives in `wave-edits.json` and not here,
  // because a reason in two places is two artefacts that can disagree.
  out.push('| File | Core reach | To | Entry | Verdict | Why | Changed by |')
  out.push('|---|---|---|---|---|---|---|')
  for (const f of files) {
    const reach = reachOf(f)
    const row = placement[f.path]
    const [to, entry, verdict, reasons] = row ?? ['', '', '']
    // A DELETION SAYS SO, added by wave 6 with the arm `check-carried-diff.mjs` gained for it. A row
    // reading `carried` with `wave 6` beside it for a file the tree no longer has would read as an
    // edit, which is the quiet falsehood this column exists to prevent one level up: the verdict is
    // what the CARRY did and never moves, so the only place a deletion can be visible is here.
    const edit = Object.hasOwn(waveEdits, f.path)
      ? `wave ${waveEdits[f.path].wave}${waveEdits[f.path].deleted === true ? ', deleted' : ''}`
      : ''
    out.push(
      `| \`${f.path}\` | ${reach.kind === 'published' ? reach.detail : `${reach.kind}, ${reach.detail}`} | ` +
        `${to ? `\`${to}\`` : ''} | ${entry ? (entry === UNPUBLISHED ? UNPUBLISHED : `\`${entry}\``) : ''} | ${verdict} | ` +
        `${(reasons ?? []).join(', ')} | ${edit} |`
    )
  }
  out.push('')
  return out.join('\n')
}

function selfTest() {
  const failures = []
  let ran = 0
  const say = (label, ok, detail = '') => {
    ran++
    if (!ok) failures.push(label)
    console.log(`${ok ? 'ok  ' : 'FALLA'}  ${label}${ok || !detail ? '' : `  (${detail})`}`)
  }
  const file = (path, over = {}) => ({
    path,
    bytes: 10,
    newlines: 1,
    sha256: 'x',
    crlf: false,
    publishedBy: [],
    depth: null,
    imports: 0,
    namedBy: null,
    namedReach: [],
    declares: [],
    localImports: [],
    reExports: [],
    reExportsDefault: [],
    ...over,
  })
  const files = [file('src/a.ts', { publishedBy: ['.'], depth: 0, imports: 1 }), file('src/b.ts', { imports: 1 }), file('stubs/c.stub', { namedBy: 'configure.ts' })]
  const entries = ['.', '/types', '/models', '/sdk', '/plugin', '/events', '/egress', '/health', '/observability', '/exceptions', '/isolation', '/secrets', '/audit', '/metering', '/jobs', '/middleware', '/testing', '/commands', '/providers/sol_provider']
  const good = {
    'src/a.ts': ['packages/sol/src/a.ts', '.', 'carried'],
    'src/b.ts': ['packages/sol/src/b.ts', UNPUBLISHED, 'rewritten', ['seam']],
    'stubs/c.stub': ['', UNPUBLISHED, 'dropped'],
  }
  // The crosswalk count binds both ways since 2026-09-29, so the fixture declares the size of whatever
  // map a case passes. DECLARED WORK SPLIT: this is tautological on purpose, so the cases that test other
  // rules do not also test the count; the cases for the count pass a literal and can fail.
  // The layout document as a fixture. DECLARED WORK SPLIT, because this helper is deliberately
  // tautological and a reader has to know it: it renders a section 3 table that agrees with whatever
  // placement the case passes, so that the cases testing OTHER rules are not also testing this one and
  // do not have to restate a count each. The cases that test the layout rule pass a LITERAL table
  // instead, and they are the ones that can fail. Both layout floors are lowered here for the same
  // reason, the entry-from-destination rule is off, the re-declared list is empty and the crosswalk
  // count is the size of whatever map the case passes, and each of those has literal cases of its own.
  const layoutFrom = (placement) => {
    const dirs = new Map()
    let nestedFiles = 0
    const nestedDirs = new Set()
    for (const [to, , verdict] of Object.values(placement)) {
      if (verdict === 'dropped' || verdict === 'departs' || !to.startsWith(DESTINATION_ROOT)) continue
      const rel = to.slice(DESTINATION_ROOT.length)
      if (!rel.startsWith('src/')) continue
      const dir = rel.slice(0, rel.lastIndexOf('/'))
      if (dir.endsWith('/unpublished')) { nestedFiles++; nestedDirs.add(dir); continue }
      dirs.set(dir, (dirs.get(dir) ?? 0) + 1)
    }
    const rows = [...dirs].map(([d, n]) => `| \`${d}/\` | \`.\` | what belongs in it | ${n} |`)
    if (nestedFiles > 0) rows.push(`| \`src/<entry>/unpublished/\` | none | the unpublished half | ${nestedFiles} in ${nestedDirs.size} |`)
    return rows.join('\n')
  }
  const base = (over = {}) => ({
    files,
    entries,
    placement: good,
    ceiling: 0,
    crosswalkFloor: (over.placed ?? new Map()).size,
    layout: layoutFrom(over.placement ?? good),
    layoutDirFloor: 0,
    layoutFileFloor: 0,
    redeclared: {},
    publishedByInvariant: {},
    checkEntries: false,
    ...over,
  })

  const cases = [
    ['mutante nulo: tres filas bien puestas y un techo de cero no violan nada', base(), 0],
    ['una fila que nombra un fichero fuera del censo falla', base({ placement: { ...good, 'src/gone.ts': ['packages/sol/src/gone.ts', '.', 'carried'] } }), 1],
    ['un veredicto fuera del conjunto cerrado falla', base({ placement: { 'src/a.ts': ['packages/sol/src/a.ts', '.', 'moved'] }, ceiling: 2 }), 1],
    ['una entrada que 03-abi.md no declara falla', base({ placement: { 'src/a.ts': ['packages/sol/src/a.ts', '/nope', 'carried'] }, ceiling: 2 }), 1],
    ['un dropped con destino falla', base({ placement: { 'src/a.ts': ['packages/sol/src/a.ts', UNPUBLISHED, 'dropped'] }, ceiling: 2 }), 1],
    ['un dropped que publica falla', base({ placement: { 'src/a.ts': ['', '.', 'dropped'] }, ceiling: 2 }), 1],
    ['un carried sin destino falla', base({ placement: { 'src/a.ts': ['', '.', 'carried'] }, ceiling: 2 }), 1],
    ['un destino fuera de packages/sol/ falla', base({ placement: { 'src/a.ts': ['packages/other/a.ts', '.', 'carried'] }, ceiling: 2 }), 1],
    [
      'dos ficheros al mismo destino falla, porque un acarreo que escribe dos veces pierde uno',
      base({ placement: { 'src/a.ts': ['packages/sol/src/a.ts', '.', 'carried'], 'src/b.ts': ['packages/sol/src/a.ts', '.', 'carried'] }, ceiling: 1 }),
      1,
    ],
    // THE FOURTH VERDICT. A departing row names a package and not a path, so every rule that reads
    // the destination as a path has to be watched not firing on it, and the one rule that replaces
    // them has to be watched firing.
    [
      'un departs que nombra uno de los siete paquetes de la ola 10 no viola nada',
      base({ placement: { 'src/a.ts': ['@adonisjs-lasagna/metrics', UNPUBLISHED, 'departs'] }, ceiling: 2 }),
      0,
    ],
    [
      'un departs hacia un paquete que la ola 10 no construye falla',
      base({ placement: { 'src/a.ts': ['@adonisjs-lasagna/inventado', UNPUBLISHED, 'departs'] }, ceiling: 2 }),
      1,
    ],
    [
      'un departs sin destino falla, porque un fichero que se va se va a alguna parte',
      base({ placement: { 'src/a.ts': ['', UNPUBLISHED, 'departs'] }, ceiling: 2 }),
      1,
    ],
    [
      'un departs que aterriza bajo packages/sol falla: si aterriza en sol no se ha ido',
      base({ placement: { 'src/a.ts': ['packages/sol/src/a.ts', UNPUBLISHED, 'departs'] }, ceiling: 2 }),
      1,
    ],
    [
      'un departs que publica desde una entrada de sol falla',
      base({ placement: { 'src/a.ts': ['@adonisjs-lasagna/metrics', '/health', 'departs'] }, ceiling: 2 }),
      1,
    ],
    [
      'dos ficheros que se van al mismo paquete NO chocan, que es la forma esperada',
      base({
        placement: {
          'src/a.ts': ['@adonisjs-lasagna/metrics', UNPUBLISHED, 'departs'],
          'src/b.ts': ['@adonisjs-lasagna/metrics', UNPUBLISHED, 'departs'],
        },
        ceiling: 1,
      }),
      0,
    ],
    [
      'un departs que contradice el paquete al que CROSSWALK.md manda sus simbolos falla',
      base({
        files: [file('src/a.ts', { publishedBy: ['.'], depth: 0, imports: 1, declares: ['Widget'] }), files[1], files[2]],
        placement: { 'src/a.ts': ['@adonisjs-lasagna/webhooks', UNPUBLISHED, 'departs'] },
        placed: new Map([['Widget', '@adonisjs-lasagna/metrics']]),
        ceiling: 2,
      }),
      1,
    ],
    [
      'mutante nulo: el mismo departs de acuerdo con CROSSWALK.md no falla',
      base({
        files: [file('src/a.ts', { publishedBy: ['.'], depth: 0, imports: 1, declares: ['Widget'] }), files[1], files[2]],
        placement: { 'src/a.ts': ['@adonisjs-lasagna/metrics', UNPUBLISHED, 'departs'] },
        placed: new Map([['Widget', '@adonisjs-lasagna/metrics']]),
        ceiling: 2,
      }),
      0,
    ],
    [
      'un satelite que CROSSWALK.md nombra y SATELLITES no lleva falla, asi que la lista no envejece en silencio',
      base({ placement: {}, ceiling: 3, placed: new Map([['Widget', '@adonisjs-lasagna/nuevo']]) }),
      1,
    ],
    // The other half of the same rule. The first case is the defect of 2026-09-28 as it was
    // committed: two symbols placed at `/internal`, an entry 03-abi.md deletes, with every gate green.
    [
      'un simbolo que CROSSWALK.md coloca en una entrada que 03-abi.md no declara falla',
      base({ placement: {}, ceiling: 3, placed: new Map([['Widget', '/internal']]) }),
      1,
    ],
    [
      'un destino que empieza por punto y no es la entrada raiz falla, y no escapa entre las dos mitades',
      base({ placement: {}, ceiling: 3, placed: new Map([['Widget', './testing']]) }),
      1,
    ],
    [
      'mutante nulo: el mismo simbolo en una entrada que 03-abi.md si declara no falla',
      base({ placement: {}, ceiling: 3, placed: new Map([['Widget', '/testing']]) }),
      0,
    ],
    [
      'un destino que anchor-debt.json le da a una ola POSTERIOR no falla: la ola 2 crea el fichero y la 4 escribe el mecanismo',
      base({ placement: { 'src/a.ts': ['packages/sol/src/models/registry.ts', '.', 'carried'] }, ceiling: 2, anchors: new Map([['packages/sol/src/models/registry.ts', 4]]) }),
      0,
    ],
    [
      'un destino que el lastre le da a una ola ANTERIOR falla: nadie rellena un ancla en un fichero que no existe',
      base({ placement: { 'src/a.ts': ['packages/sol/src/models/registry.ts', '.', 'carried'] }, ceiling: 2, anchors: new Map([['packages/sol/src/models/registry.ts', 1]]) }),
      1,
    ],
    [
      'mutante nulo: el mismo destino cuando el lastre ya dice ola 2 no falla',
      base({ placement: { 'src/a.ts': ['packages/sol/src/models/registry.ts', '.', 'rewritten', ['wave-2-anchor']] }, ceiling: 2, anchors: new Map([['packages/sol/src/models/registry.ts', 2]]) }),
      0,
    ],
    // The crosswalk held against this table, which is the rule that keeps two committed artefacts
    // from placing the same code in two places while each reads correctly on its own.
    [
      'una fila que contradice a CROSSWALK.md falla',
      base({
        files: [file('src/a.ts', { publishedBy: ['.'], depth: 0, imports: 1, declares: ['Widget'] }), files[1], files[2]],
        placement: { 'src/a.ts': ['packages/sol/src/a.ts', '/models', 'carried'] },
        placed: new Map([['Widget', '/types']]),
        ceiling: 2,
      }),
      1,
    ],
    [
      'mutante nulo: la misma fila de acuerdo con CROSSWALK.md no falla',
      base({
        files: [file('src/a.ts', { publishedBy: ['.'], depth: 0, imports: 1, declares: ['Widget'] }), files[1], files[2]],
        placement: { 'src/a.ts': ['packages/sol/src/a.ts', '/types', 'carried'] },
        placed: new Map([['Widget', '/types']]),
        ceiling: 2,
      }),
      0,
    ],
    [
      'un fichero que parte entre dos entradas acepta cualquiera de las dos y no la tercera',
      base({
        files: [file('src/a.ts', { publishedBy: ['.'], depth: 0, imports: 1, declares: ['Widget', 'Gadget'] }), files[1], files[2]],
        placement: { 'src/a.ts': ['packages/sol/src/a.ts', '/sdk', 'rewritten', ['split']] },
        placed: new Map([['Widget', '/types'], ['Gadget', '/sdk']]),
        ceiling: 2,
      }),
      0,
    ],
    [
      'un destino de satelite no cuenta como entrada de sol, asi que no contradice una fila',
      base({
        files: [file('src/a.ts', { publishedBy: ['.'], depth: 0, imports: 1, declares: ['Widget', 'Gone'] }), files[1], files[2]],
        placement: { 'src/a.ts': ['packages/sol/src/a.ts', '/types', 'carried'] },
        placed: new Map([['Widget', '/types'], ['Gone', '@adonisjs-lasagna/quotas']]),
        ceiling: 2,
      }),
      0,
    ],
    [
      'retirar de la superficie un fichero cuyos simbolos CROSSWALK.md publica falla',
      base({
        files: [file('src/a.ts', { publishedBy: ['.'], depth: 0, imports: 1, declares: ['Widget'] }), files[1], files[2]],
        placement: { 'src/a.ts': ['packages/sol/src/a.ts', UNPUBLISHED, 'carried'] },
        placed: new Map([['Widget', '/types']]),
        ceiling: 2,
      }),
      1,
    ],
    ['un censo vacio falla', base({ files: [], placement: {}, ceiling: 0 }), 1],
    ['un techo por encima del recuento falla, asi que la lista solo encoge', base({ ceiling: 1 }), 1],
    // Written out rather than through `base` so that the placement really is empty, so it also states
    // the layout floors it is not testing.
    ['un techo por debajo del recuento falla', { files, entries, placement: {}, ceiling: 2, crosswalkFloor: 0, layout: '', layoutDirFloor: 0, layoutFileFloor: 0, redeclared: {}, publishedByInvariant: {} }, 1],
    ['un conjunto de entradas por debajo del suelo falla', base({ entries: entries.slice(0, 4) }), 1],
    [
      'un CROSSWALK.md vaciado deja la comprobacion cruzada inerte, asi que tiene suelo',
      base({ placed: new Map(), crosswalkFloor: 157 }),
      1,
    ],

    // 24-LAYOUT.MD HELD AGAINST THE ROWS. Every case here passes a LITERAL table, because the helper
    // above renders one that agrees by construction and could not fail. The first two are the drift
    // measured on 2026-09-25, when the rows were landed for the first time and two cells of section 3
    // still counted the state before the user's decision of 2026-09-24.
    [
      'una celda de la seccion 3 que cuenta un fichero mas que las filas falla',
      base({ layout: '| `src/` | `.` | what belongs in it | 3 |' }),
      1,
    ],
    [
      'mutante nulo: la misma celda con el recuento que las filas aterrizan no falla',
      base({ layout: '| `src/` | `.` | what belongs in it | 2 |' }),
      0,
    ],
    [
      'un directorio en el que las filas aterrizan y la seccion 3 no lista falla',
      base({
        placement: { 'src/a.ts': ['packages/sol/src/a.ts', '.', 'carried'], 'src/b.ts': ['packages/sol/src/models/b.ts', UNPUBLISHED, 'carried'] },
        layout: '| `src/` | `.` | what belongs in it | 1 |',
        ceiling: 1,
      }),
      1,
    ],
    [
      'una tabla de directorios reformulada deja el suelo corto y la corrida roja, asi que no enmudece',
      base({ layout: 'no table here', layoutDirFloor: 1 }),
      1,
    ],
    [
      'la clase unpublished/ anidada con un recuento de ficheros que no cuadra falla',
      base({
        placement: { 'src/a.ts': ['packages/sol/src/a.ts', '.', 'carried'], 'src/b.ts': ['packages/sol/src/models/unpublished/b.ts', UNPUBLISHED, 'carried'] },
        layout: '| `src/` | `.` | what belongs in it | 1 |\n| `src/models/` | `/models` | what belongs in it | 0 |\n| `src/<entry>/unpublished/` | none | the unpublished half | 2 in 1 |',
        ceiling: 1,
      }),
      1,
    ],
    [
      'la clase unpublished/ anidada con un recuento de directorios que no cuadra falla',
      base({
        placement: { 'src/a.ts': ['packages/sol/src/a.ts', '.', 'carried'], 'src/b.ts': ['packages/sol/src/models/unpublished/b.ts', UNPUBLISHED, 'carried'] },
        layout: '| `src/` | `.` | what belongs in it | 1 |\n| `src/models/` | `/models` | what belongs in it | 0 |\n| `src/<entry>/unpublished/` | none | the unpublished half | 1 in 2 |',
        ceiling: 1,
      }),
      1,
    ],
    [
      'una fila de la seccion 7 cuyo subsistema no es el destino de la fila falla',
      base({ layout: '| `src/` | `.` | what belongs in it | 2 |\n| `src/b.ts` | `health` |' }),
      1,
    ],
    [
      'mutante nulo: la misma fila de la seccion 7 cuando el destino si esta bajo su subsistema no falla',
      base({
        placement: { 'src/a.ts': ['packages/sol/src/a.ts', '.', 'carried'], 'src/b.ts': ['packages/sol/src/health/b.ts', UNPUBLISHED, 'carried'] },
        layout: '| `src/` | `.` | what belongs in it | 1 |\n| `src/health/` | `/health` | what belongs in it | 1 |\n| `src/b.ts` | `health` |',
        ceiling: 1,
      }),
      0,
    ],
    [
      'una fila de la seccion 7 para un fichero que se va falla, porque la regla 6 no llega a leerla nunca',
      base({
        placement: { 'src/a.ts': ['packages/sol/src/a.ts', '.', 'carried'], 'src/b.ts': ['@adonisjs-lasagna/metrics', UNPUBLISHED, 'departs'] },
        layout: '| `src/` | `.` | what belongs in it | 1 |\n| `src/b.ts` | `health` |',
        ceiling: 1,
      }),
      1,
    ],
    [
      'una tabla de la seccion 7 vaciada deja las treinta y una sentencias sin comprobar, asi que tiene suelo',
      base({ layoutFileFloor: 1 }),
      1,
    ],

    // THE RE-DECLARED LIST, held against what it claims. A line naming a symbol the crosswalk does not
    // place, an invariant INVARIANTS.md lacks, or a carried row publishing the frozen declaration from
    // the same entry is red; the null is the quota contract's own shape, the declaring file departing.
    ['un simbolo re-declarado que CROSSWALK.md no coloca en una entrada falla', base({ placement: {}, ceiling: 3, redeclared: { Nada: 'MTR-01' } }), 1],
    [
      'un simbolo re-declarado por un invariante que INVARIANTS.md no tiene falla',
      base({ placement: {}, ceiling: 3, placed: new Map([['Widget', '/metering']]), redeclared: { Widget: 'MTR-99' }, invariantIds: new Set(['MTR-01']) }),
      1,
    ],
    [
      'una fila acarreada que publica el simbolo re-declarado desde su entrada falla',
      base({
        files: [file('src/a.ts', { publishedBy: ['.'], depth: 0, imports: 1, declares: ['Widget'] }), files[1], files[2]],
        placement: { 'src/a.ts': ['packages/sol/src/metering/a.ts', '/metering', 'carried'] },
        placed: new Map([['Widget', '/metering']]), redeclared: { Widget: 'MTR-01' }, invariantIds: new Set(['MTR-01']), ceiling: 2,
      }),
      1,
    ],
    [
      'mutante nulo: el fichero que declara el simbolo re-declarado se va con su satelite y no falla',
      base({
        files: [file('src/a.ts', { publishedBy: ['.'], depth: 0, imports: 1, declares: ['Widget', 'Engine'] }), files[1], files[2]],
        placement: { 'src/a.ts': ['@adonisjs-lasagna/quotas', UNPUBLISHED, 'departs'] },
        placed: new Map([['Widget', '/metering'], ['Engine', '@adonisjs-lasagna/quotas']]), redeclared: { Widget: 'MTR-01' }, invariantIds: new Set(['MTR-01']), ceiling: 2,
      }),
      0,
    ],

    // A RENAMED SYMBOL does not publish from its frozen declaration: the file lands unpublished.
    [
      'un fichero cuyos simbolos colocados estan todos renombrados y publica su nombre congelado falla',
      base({
        files: [file('src/a.ts', { publishedBy: ['.'], depth: 0, imports: 1, declares: ['Widget'] }), files[1], files[2]],
        placement: { 'src/a.ts': ['packages/sol/src/observability/a.ts', '/observability', 'carried'] },
        placed: new Map([['Widget', '/observability']]), renamed: new Map([['Widget', 'widget']]), ceiling: 2,
      }),
      1,
    ],
    [
      'mutante nulo: el mismo fichero en el unpublished/ de su entrada no falla',
      base({
        files: [file('src/a.ts', { publishedBy: ['.'], depth: 0, imports: 1, declares: ['Widget'] }), files[1], files[2]],
        placement: { 'src/a.ts': ['packages/sol/src/observability/unpublished/a.ts', UNPUBLISHED, 'carried'] },
        placed: new Map([['Widget', '/observability']]), renamed: new Map([['Widget', 'widget']]), ceiling: 2,
      }),
      0,
    ],
    [
      'una fila default:X coloca el fichero que declara X, y contradecirla falla',
      base({
        files: [file('src/a.ts', { publishedBy: ['.'], depth: 0, imports: 1, declares: ['Widget', 'default'] }), files[1], files[2]],
        placement: { 'src/a.ts': ['packages/sol/src/a.ts', '/models', 'carried'] },
        placed: new Map([['default:Widget', '/types']]), ceiling: 2,
      }),
      1,
    ],

    // THE ENTRY IS A FUNCTION OF THE DESTINATION. Literal layouts, and the rule switched on.
    [
      'una fila cuya entrada no es la de su directorio falla',
      base({ placement: { 'src/a.ts': ['packages/sol/src/health/a.ts', '/audit', 'carried'] }, ceiling: 2, layout: '| `src/health/` | `/health` | x | 1 |', checkEntries: true }),
      1,
    ],
    [
      'mutante nulo: la misma fila con la entrada de su directorio no falla',
      base({ placement: { 'src/a.ts': ['packages/sol/src/health/a.ts', '/health', 'carried'] }, ceiling: 2, layout: '| `src/health/` | `/health` | x | 1 |', checkEntries: true }),
      0,
    ],
    [
      'una fila bajo unpublished/ con una entrada publicada falla',
      base({ placement: { 'src/a.ts': ['packages/sol/src/health/unpublished/a.ts', '/health', 'carried'] }, ceiling: 2, layout: '| `src/health/` | `/health` | x | 0 |\n| `src/<entry>/unpublished/` | none | x | 1 in 1 |', checkEntries: true }),
      1,
    ],
    [
      'una fila en un directorio que no es de ninguna entrada con una entrada publicada falla',
      base({ placement: { 'src/a.ts': ['packages/sol/src/boot/a.ts', '.', 'carried'] }, ceiling: 2, layout: '| `src/boot/` | none | x | 1 |', checkEntries: true }),
      1,
    ],
    [
      'en el directorio de una entrada de modulo solo su modulo lleva la entrada',
      base({
        placement: { 'src/a.ts': ['packages/sol/src/commands/main.ts', '/commands', 'carried'], 'src/b.ts': ['packages/sol/src/commands/b.ts', '/commands', 'carried'] },
        ceiling: 1, layout: '| `src/commands/` | `/commands`, through `main.ts` | x | 2 |', checkEntries: true,
      }),
      1,
    ],
    [
      'una entrada de modulo sin la fila de su modulo falla',
      base({ placement: { 'src/b.ts': ['packages/sol/src/commands/b.ts', UNPUBLISHED, 'carried'] }, ceiling: 2, layout: '| `src/commands/` | `/commands`, through `main.ts` | x | 1 |', checkEntries: true }),
      1,
    ],

    // NO ROW LANDS ON A BARREL WAVE 2 WRITES.
    ['una fila que aterriza donde la ola 2 escribe un barril falla', base({ placement: { 'src/a.ts': ['packages/sol/src/sdk/index.ts', '/sdk', 'carried'] }, ceiling: 2, layout: '| `src/sdk/` | `/sdk` | x | 1 |' }), 1],
    ['mutante nulo: index.ts en un directorio sin entrada no choca con ningun barril', base({ placement: { 'src/a.ts': ['packages/sol/src/boot/index.ts', UNPUBLISHED, 'carried'] }, ceiling: 2, layout: '| `src/boot/` | none | x | 1 |' }), 0],

    // THE VERDICT HAS A REASON, and four reasons are held against committed data in both directions.
    ['una razon fuera del vocabulario falla', base({ placement: { ...good, 'src/b.ts': ['packages/sol/src/b.ts', UNPUBLISHED, 'rewritten', ['porque si']] } }), 1],
    ['una fila rewritten sin razon falla, que es lo que hacia libre la columna', base({ placement: { ...good, 'src/b.ts': ['packages/sol/src/b.ts', UNPUBLISHED, 'rewritten'] } }), 1],
    ['una fila carried con razones falla', base({ placement: { ...good, 'src/a.ts': ['packages/sol/src/a.ts', '.', 'carried', ['seam']] } }), 1],
    [
      'un fichero que parte entre dos entradas sin decir split falla',
      base({
        files: [file('src/a.ts', { publishedBy: ['.'], depth: 0, imports: 1, declares: ['Widget', 'Gadget'] }), files[1], files[2]],
        placement: { 'src/a.ts': ['packages/sol/src/a.ts', '/sdk', 'rewritten', ['seam']] },
        placed: new Map([['Widget', '/types'], ['Gadget', '/sdk']]), ceiling: 2,
      }),
      1,
    ],
    [
      'una fila acarreada que importa un fichero que se va falla: es la mitad de la regla de carried que el censo puede ver',
      base({
        files: [file('src/a.ts', { publishedBy: ['.'], depth: 0, imports: 1, localImports: ['src/b.ts'] }), files[1], files[2]],
        placement: { 'src/a.ts': ['packages/sol/src/a.ts', '.', 'carried'], 'src/b.ts': ['@adonisjs-lasagna/metrics', UNPUBLISHED, 'departs'] }, ceiling: 1,
      }),
      1,
    ],
    [
      'mutante nulo: la misma fila rewritten con imports-departing no falla',
      base({
        files: [file('src/a.ts', { publishedBy: ['.'], depth: 0, imports: 1, localImports: ['src/b.ts'] }), files[1], files[2]],
        placement: { 'src/a.ts': ['packages/sol/src/a.ts', '.', 'rewritten', ['imports-departing']], 'src/b.ts': ['@adonisjs-lasagna/metrics', UNPUBLISHED, 'departs'] }, ceiling: 1,
      }),
      0,
    ],
    ['imports-departing sobre un fichero que no importa nada que se vaya falla', base({ placement: { ...good, 'src/b.ts': ['packages/sol/src/b.ts', UNPUBLISHED, 'rewritten', ['imports-departing']] } }), 1],
    [
      'un censo sin aristas deja la regla inerte, asi que es rojo',
      base({ files: files.map(({ localImports, ...rest }) => rest) }),
      1,
    ],
    ['un destino anclado en la ola 2 y acarreado sin decirlo falla', base({ placement: { 'src/a.ts': ['packages/sol/src/models/registry.ts', '.', 'carried'] }, ceiling: 2, anchors: new Map([['packages/sol/src/models/registry.ts', 2]]) }), 1],
    ['wave-2-anchor en un destino sin ancla de la ola 2 falla', base({ placement: { ...good, 'src/b.ts': ['packages/sol/src/b.ts', UNPUBLISHED, 'rewritten', ['wave-2-anchor']] } }), 1],
    ['una fila acarreada sobre un fichero ya commiteado falla', base({ committed: new Set(['packages/sol/src/a.ts']) }), 1],
    ['mutante nulo: la misma fila rewritten con wave-1-collision no falla', base({ placement: { ...good, 'src/a.ts': ['packages/sol/src/a.ts', '.', 'rewritten', ['wave-1-collision']] }, committed: new Set(['packages/sol/src/a.ts']) }), 0],
    ['wave-1-collision donde nada esta commiteado falla', base({ placement: { ...good, 'src/b.ts': ['packages/sol/src/b.ts', UNPUBLISHED, 'rewritten', ['wave-1-collision']] } }), 1],
    // THE CLOSING ROUND OF 2026-09-29, lens 2: the layout rule by parent and outside src/, the reasons
    // both ways, the renamed and re-declared rules tightened, and a case for each mutant it left alive.
    ['un unpublished/ bajo un directorio que la seccion 3 no lista falla', base({ placement: { 'src/a.ts': ['packages/sol/src/a.ts', '.', 'carried'], 'src/b.ts': ['packages/sol/src/services/unpublished/b.ts', UNPUBLISHED, 'carried'] }, ceiling: 1, layout: '| `src/` | `.` | x | 1 |\n| `src/<entry>/unpublished/` | none | x | 1 in 1 |' }), 1],
    ['un unpublished/ bajo un directorio sin entrada falla, porque ese directorio es plano', base({ placement: { 'src/a.ts': ['packages/sol/src/a.ts', '.', 'carried'], 'src/b.ts': ['packages/sol/src/boot/unpublished/b.ts', UNPUBLISHED, 'carried'] }, ceiling: 1, layout: '| `src/` | `.` | x | 1 |\n| `src/boot/` | none | x | 0 |\n| `src/<entry>/unpublished/` | none | x | 1 in 1 |' }), 1],
    ['mutante nulo: un unpublished/ bajo el directorio de una entrada de barril no falla', base({ placement: { 'src/a.ts': ['packages/sol/src/a.ts', '.', 'carried'], 'src/b.ts': ['packages/sol/src/models/unpublished/b.ts', UNPUBLISHED, 'carried'] }, ceiling: 1, layout: '| `src/` | `.` | x | 1 |\n| `src/models/` | `/models` | x | 0 |\n| `src/<entry>/unpublished/` | none | x | 1 in 1 |' }), 0],
    ['un fichero que aterriza fuera de src/ sin ser una plantilla falla', base({ placement: { ...good, 'src/a.ts': ['packages/sol/utils/a.ts', '.', 'carried'] } }), 1],
    ['una plantilla movida de su ruta congelada falla', base({ placement: { ...good, 'stubs/c.stub': ['packages/sol/stubs/other.stub', UNPUBLISHED, 'carried'] } }), 1],
    ['mutante nulo: la plantilla en su ruta congelada no falla', base({ placement: { ...good, 'stubs/c.stub': ['packages/sol/stubs/c.stub', UNPUBLISHED, 'carried'] } }), 0],
    // abi-rigor, the eighteenth word, landed 2026-10-31 with the thirty lint sites. The rule is
    // narrow on purpose: it refuses the word anywhere outside the surface eslint.config.js enables
    // the two rules on, which is what stops it becoming the reason a hand reaches for.
    ['abi-rigor sobre un destino fuera de la superficie de rigor falla', base({ placement: { ...good, 'src/b.ts': ['packages/sol/src/b.ts', UNPUBLISHED, 'rewritten', ['abi-rigor']] } }), 1],
    ['mutante nulo: abi-rigor sobre un destino en src/sdk/ no falla', base({ placement: { ...good, 'src/b.ts': ['packages/sol/src/sdk/b.ts', UNPUBLISHED, 'rewritten', ['abi-rigor']] } }), 0],
    ['mutante nulo: abi-rigor sobre un destino en src/exceptions/ no falla', base({ placement: { ...good, 'src/b.ts': ['packages/sol/src/exceptions/b.ts', UNPUBLISHED, 'rewritten', ['abi-rigor']] } }), 0],
    ['split sin particion en CROSSWALK.md ni en DECLARED_SPLITS falla', base({ placement: { ...good, 'src/b.ts': ['packages/sol/src/b.ts', UNPUBLISHED, 'rewritten', ['split']] } }), 1],
    ['mutante nulo: el mismo split declarado en DECLARED_SPLITS no falla', base({ placement: { ...good, 'src/b.ts': ['packages/sol/src/b.ts', UNPUBLISHED, 'rewritten', ['split']] }, declaredSplits: { 'src/b.ts': 'x' } }), 0],
    ['una linea de DECLARED_SPLITS cuya fila no dice split falla', base({ declaredSplits: { 'src/b.ts': 'x' } }), 1],
    [
      'un fichero mixto que publica y declara un simbolo renombrado sin partirse falla',
      base({
        files: [file('src/a.ts', { publishedBy: ['.'], depth: 0, imports: 1, declares: ['Widget', 'Gadget'] }), files[1], files[2]],
        placement: { 'src/a.ts': ['packages/sol/src/types/a.ts', '/types', 'carried'] },
        placed: new Map([['Widget', '/observability'], ['Gadget', '/types']]), renamed: new Map([['Widget', 'widget']]), ceiling: 2,
      }),
      1,
    ],
    [
      'mutante nulo: el mismo fichero mixto partido no falla',
      base({
        files: [file('src/a.ts', { publishedBy: ['.'], depth: 0, imports: 1, declares: ['Widget', 'Gadget'] }), files[1], files[2]],
        placement: { 'src/a.ts': ['packages/sol/src/types/a.ts', '/types', 'rewritten', ['split']] },
        placed: new Map([['Widget', '/observability'], ['Gadget', '/types']]), renamed: new Map([['Widget', 'widget']]), ceiling: 2,
      }),
      0,
    ],
    [
      'mutante nulo: un fichero de simbolos renombrados que se va no cae bajo la regla',
      base({
        files: [file('src/a.ts', { publishedBy: ['.'], depth: 0, imports: 1, declares: ['Widget'] }), files[1], files[2]],
        placement: { 'src/a.ts': ['@adonisjs-lasagna/metrics', UNPUBLISHED, 'departs'] },
        placed: new Map([['Widget', '/observability']]), renamed: new Map([['Widget', 'widget']]), ceiling: 2,
      }),
      0,
    ],
    [
      'un fichero de simbolos renombrados marcado unpublished pero plano en el directorio de la entrada falla',
      base({
        files: [file('src/a.ts', { publishedBy: ['.'], depth: 0, imports: 1, declares: ['Widget'] }), files[1], files[2]],
        placement: { 'src/a.ts': ['packages/sol/src/observability/a.ts', UNPUBLISHED, 'carried'] },
        placed: new Map([['Widget', '/observability']]), renamed: new Map([['Widget', 'widget']]), ceiling: 2,
      }),
      1,
    ],
    [
      'un fichero de simbolos renombrados en el unpublished/ de OTRA entrada falla',
      base({
        files: [file('src/a.ts', { publishedBy: ['.'], depth: 0, imports: 1, declares: ['Widget'] }), files[1], files[2]],
        placement: { 'src/a.ts': ['packages/sol/src/health/unpublished/a.ts', UNPUBLISHED, 'carried'] },
        placed: new Map([['Widget', '/observability']]), renamed: new Map([['Widget', 'widget']]), ceiling: 2,
        layout: '| `src/observability/` | `/observability` | x | 0 |\n| `src/health/` | `/health` | x | 0 |\n| `src/<entry>/unpublished/` | none | x | 1 in 1 |',
      }),
      1,
    ],
    [
      'una fila que publica el simbolo re-declarado desde otra entrada falla',
      base({
        files: [file('src/a.ts', { publishedBy: ['.'], depth: 0, imports: 1, declares: ['Widget'] }), files[1], files[2]],
        placement: { 'src/a.ts': ['packages/sol/src/sdk/a.ts', '/sdk', 'rewritten', ['seam']] },
        placed: new Map([['Widget', '/metering']]), redeclared: { Widget: 'MTR-01' }, invariantIds: new Set(['MTR-01']), ceiling: 2,
      }),
      1,
    ],
    [
      'una fila que aterriza e importa un fichero descartado que declara algo falla',
      base({
        files: [file('src/a.ts', { publishedBy: ['.'], depth: 0, imports: 1, localImports: ['src/b.ts'] }), file('src/b.ts', { imports: 1, declares: ['Thing'] }), files[2]],
        placement: { 'src/a.ts': ['packages/sol/src/a.ts', '.', 'carried'], 'src/b.ts': ['', UNPUBLISHED, 'dropped'] }, ceiling: 1,
      }),
      1,
    ],
    [
      'mutante nulo: importar un barril descartado no falla, porque la ola 2 escribe su sucesor',
      base({
        files: [file('src/a.ts', { publishedBy: ['.'], depth: 0, imports: 1, localImports: ['src/b.ts'] }), file('src/b.ts', { imports: 1, declares: [] }), files[2]],
        placement: { 'src/a.ts': ['packages/sol/src/a.ts', '.', 'carried'], 'src/b.ts': ['', UNPUBLISHED, 'dropped'] }, ceiling: 1,
      }),
      0,
    ],
    [
      'una fila default:X no coloca un fichero que declara X sin exportacion por defecto',
      base({
        files: [file('src/a.ts', { publishedBy: ['.'], depth: 0, imports: 1, declares: ['Widget'] }), files[1], files[2]],
        placement: { 'src/a.ts': ['packages/sol/src/a.ts', '/models', 'carried'] },
        placed: new Map([['default:Widget', '/types']]), ceiling: 2,
      }),
      0,
    ],
    ['una plantilla con una entrada publicada falla cuando la entrada se deriva', base({ placement: { 'src/a.ts': ['packages/sol/src/a.ts', '.', 'carried'], 'stubs/c.stub': ['packages/sol/stubs/c.stub', '.', 'carried'] }, ceiling: 1, layout: '| `src/` | `.` | x | 1 |', checkEntries: true }), 1],
    ['una fila sobre el barril de la entrada raiz falla', base({ placement: { 'src/a.ts': ['packages/sol/src/index.ts', '.', 'carried'] }, ceiling: 2, layout: '| `src/` | `.` | x | 1 |' }), 1],
    ['mutante nulo: index.ts en el directorio de una entrada de modulo no choca con ningun barril', base({ placement: { 'src/a.ts': ['packages/sol/src/commands/index.ts', UNPUBLISHED, 'carried'] }, ceiling: 2, layout: '| `src/commands/` | `/commands`, through `main.ts` | x | 1 |' }), 0],
    // THE CLOSING ROUND, the rest: re-exports, names of departing files, files an invariant publishes.
    ['un modulo publicado que re-exporta un modulo sin publicar sin decirlo falla', base({ files: [file('src/a.ts', { publishedBy: ['.'], depth: 0, imports: 1, reExports: ['src/b.ts'] }), files[1], files[2]] }), 1],
    ['mutante nulo: el mismo modulo con re-exports no falla', base({ files: [file('src/a.ts', { publishedBy: ['.'], depth: 0, imports: 1, reExports: ['src/b.ts'] }), files[1], files[2]], placement: { ...good, 'src/a.ts': ['packages/sol/src/a.ts', '.', 'rewritten', ['re-exports']] } }), 0],
    ['mutante nulo: re-exportar un modulo de la misma entrada no pide nada', base({ files: [file('src/a.ts', { publishedBy: ['.'], depth: 0, imports: 1, reExports: ['src/b.ts'] }), files[1], files[2]], placement: { ...good, 'src/b.ts': ['packages/sol/src/b2.ts', '.', 'carried'] } }), 0],
    ['re-exportar un default publica dos enlaces de un nombre, y sin decirlo falla', base({ files: [file('src/a.ts', { publishedBy: ['.'], depth: 0, imports: 1, reExports: ['src/b.ts'], reExportsDefault: ['src/b.ts'] }), files[1], files[2]], placement: { ...good, 'src/b.ts': ['packages/sol/src/b2.ts', '.', 'carried'] } }), 1],
    ['re-exports en un modulo que no re-exporta nada falla', base({ placement: { ...good, 'src/a.ts': ['packages/sol/src/a.ts', '.', 'rewritten', ['re-exports']] } }), 1],
    ['un censo sin aristas de re-exportacion es rojo', base({ files: files.map(({ reExports, ...rest }) => rest) }), 1],
    [
      'un fichero que el censo registra nombrando un fichero que se va, sin decirlo, falla',
      base({ files: [file('src/a.ts', { publishedBy: ['.'], depth: 0, imports: 1 }), files[1], file('stubs/c.stub', { namedBy: 'src/a.ts' })], placement: { ...good, 'stubs/c.stub': ['@adonisjs-lasagna/metrics', UNPUBLISHED, 'departs'] } }),
      1,
    ],
    [
      'mutante nulo: el mismo fichero con names-departing no falla',
      base({ files: [file('src/a.ts', { publishedBy: ['.'], depth: 0, imports: 1 }), files[1], file('stubs/c.stub', { namedBy: 'src/a.ts' })], placement: { ...good, 'src/a.ts': ['packages/sol/src/a.ts', '.', 'rewritten', ['names-departing']], 'stubs/c.stub': ['@adonisjs-lasagna/metrics', UNPUBLISHED, 'departs'] } }),
      0,
    ],
    ['names-departing en un fichero que no nombra nada que se vaya falla', base({ placement: { ...good, 'src/b.ts': ['packages/sol/src/b.ts', UNPUBLISHED, 'rewritten', ['names-departing']] } }), 1],
    ['un fichero que un invariante publica y la fila retira falla', base({ publishedByInvariant: { 'src/b.ts': ['/isolation', 'ISO-06'] } }), 1],
    ['mutante nulo: la misma fila publicando desde la entrada del invariante no falla', base({ publishedByInvariant: { 'src/b.ts': ['/isolation', 'ISO-06'] }, placement: { ...good, 'src/b.ts': ['packages/sol/src/b.ts', '/isolation', 'rewritten', ['seam']] } }), 0],
    ['un invariante que INVARIANTS.md no tiene en PUBLISHED_BY_INVARIANT falla', base({ publishedByInvariant: { 'src/b.ts': ['.', 'ISO-99'] }, invariantIds: new Set(['ISO-06']), placement: { ...good, 'src/b.ts': ['packages/sol/src/b.ts', '.', 'rewritten', ['seam']] } }), 1],
    ['unas razones escritas como texto y no como lista fallan una vez', base({ placement: { ...good, 'src/b.ts': ['packages/sol/src/b.ts', UNPUBLISHED, 'rewritten', 'seam'] } }), 1],
  ]

  for (const [label, input, want] of cases) {
    const got = validate(input).length
    say(label, got === want, `esperaba ${want}, dio ${got}`)
  }

  // The entry set comes out of the real document, which is the half a pure input cannot check.
  const abi = existsSync(ABI) ? readFileSync(ABI, 'utf8') : ''
  const parsed = entriesFrom(abi)
  say(`el set de entradas sale de 03-abi.md y da ${parsed.length}`, parsed.length === ENTRY_FLOOR && parsed.includes('.') && parsed.includes('/providers/sol_provider'), parsed.join(' '))

  // And a reworded table is a LOUD failure rather than a quiet one.
  say('una tabla reformulada deja el set por debajo del suelo y la corrida roja', validate({ files, entries: entriesFrom('no table here'), placement: {}, ceiling: 3 }).some((v) => v.includes('entry points, below the declared')))

  // THE READER IS SCOPED TO SECTION 3'S TABLE, and these are the closing round's reproduction of
  // 2026-09-29, over the real document: a table of deleted entries added under the paragraph that
  // deletes them put `/internal` back in the set while the reader matched the row shape anywhere.
  const withDeleted = abi.replace('**`/internal` is deleted.**', '| Deleted entry | Where its symbols go |\n|---|---|\n| `/internal` | gone |\n\n**`/internal` is deleted.**')
  const readDeleted = entriesFrom(withDeleted)
  say('una tabla de entradas borradas en otra parte de 03-abi.md no se lee como entradas', withDeleted !== abi && !readDeleted.includes('/internal') && readDeleted.length === parsed.length, readDeleted.join(' '))
  say('un documento sin la cabecera de la tabla no da ninguna entrada', entriesFrom('| `/types` | x |\n').length === 0)
  say('una entrada de mas es tan roja como una de menos', validate({ files, entries: [...entries, '/internal'], placement: {}, ceiling: 3 }).some((v) => v.includes('entry points, above the declared')))
  say('un CROSSWALK.md con una fila de mas que la cuenta declarada es rojo', validate({ files, entries, placement: {}, ceiling: 3, placed: new Map([['Widget', '/types']]), crosswalkFloor: 0 }).some((v) => v.includes('placed symbols, above the declared')))

  // The crosswalk reader, over the committed table rather than over a paraphrase of it, and the
  // split measurement that refutes finding 46 of the closing round of 2026-09-19.
  const table = existsSync(CROSSWALK) ? readFileSync(CROSSWALK, 'utf8') : ''
  const placedReal = crosswalkDestinations(table)
  say(`CROSSWALK.md da ${placedReal.size} simbolos colocados`, placedReal.size >= 157)

  // The layout readers, over the committed document rather than over the fixture, which is the half a
  // pure input cannot check: the fixture proves the rule fires, and only the real document proves the
  // regexes still reach the two tables the rule reads.
  const layoutReal = existsSync(LAYOUT) ? readFileSync(LAYOUT, 'utf8') : ''
  const dirsReal = layoutDirectories(layoutReal)
  say(`24-layout.md seccion 3 da ${dirsReal.directories.size} directorios`, dirsReal.directories.size >= LAYOUT_DIR_FLOOR && dirsReal.directories.has('src') && dirsReal.directories.has('src/commands'))
  say(`24-layout.md seccion 3 da la clase unpublished/ anidada`, dirsReal.nested !== null && Number.isInteger(dirsReal.nested.files) && Number.isInteger(dirsReal.nested.dirs), JSON.stringify(dirsReal.nested))
  const subsReal = layoutSubsystems(layoutReal)
  say(`24-layout.md seccion 7 da ${subsReal.size} filas por fichero`, subsReal.size >= LAYOUT_FILE_FLOOR && subsReal.get('src/concurrency.ts') === 'sdk')

  // THE NEW READERS OVER THE REAL DOCUMENTS, which is the half a fixture cannot check: that the regexes
  // still reach the rows they read.
  const renamesReal = crosswalkRenames(table)
  say(`CROSSWALK.md da ${renamesReal.size} renombres`, renamesReal.get('CircuitBreakerService') === 'breaker' && renamesReal.size >= 3)
  const ownersReal = layoutDirectories(layoutReal).owners
  say('24-layout.md seccion 3 da la entrada de cada directorio', ownersReal.get('src') === '.' && ownersReal.get('src/commands') === '/commands' && ownersReal.get('src/boot') === 'none' && ownersReal.get('src/contracts') === '/observability')
  say('cada simbolo re-declarado sigue colocado en una entrada de sol', Object.keys(REDECLARED).every((s) => (placedReal.get(s) ?? '').startsWith('/')))
  const censusReal = existsSync(CENSUS) ? JSON.parse(readFileSync(CENSUS, 'utf8')) : { files: [] }
  const pdc = censusReal.files.find((f) => f.path === 'src/services/plugin_data_change.ts')
  // The ledger's earliest wave per path, whatever order its keys are in: the round moved a wave-2 row
  // above two wave-9 rows of the same path and watched a carried row's verdict change.
  const w1 = anchorWaves({ unbuilt: { 'X|a|p.ts': 'wave 9, x', 'Y|b|p.ts': 'wave 2, y' } }).get('p.ts')
  const w2 = anchorWaves({ unbuilt: { 'Y|b|p.ts': 'wave 2, y', 'X|a|p.ts': 'wave 9, x' } }).get('p.ts')
  say('el lastre da la ola mas temprana de una ruta, en cualquier orden de claves', w1 === 2 && w2 === 2, `${w1} ${w2}`)
  // Wave 1's files are a declared list, held against the tree where the tree is present.
  say('WAVE_ONE_FILES existe en el arbol donde el arbol esta', !existsSync('packages/sol/src') || WAVE_ONE_FILES.every((f) => existsSync(f)))

  // ABI_RIGOR_SURFACE is a declared list and this is what holds it against the file it paraphrases,
  // where that file is present. Both directions: every directory here appears in a glob of the ABI
  // rigor block, and every glob of that block either appears here or names a directory sol does not
  // have. Without this the list could outlive a change to eslint.config.js and the `abi-rigor`
  // reason would be admitted on a surface no lint rule covers, which is the drift
  // _evidence/lint-scope-drift.mjs measured in the frozen tree's hand-written version of the block.
  //
  // THE SECOND DIRECTION IS A CONTAINMENT AND NOT AN EQUALITY SINCE 2026-12-11, and what forced the
  // change is a SUBJECT mismatch rather than a drifted expectation. The globs are
  // `packages/*/src/...`, so their subject is all five packages, while this list judges the landing
  // destinations of SOL's carry at the `abi-rigor` reason. Wave 1 of the AI bundle added
  // `src/runtime/` to that block in 89a5144, and eslint.config.js says in writing that sol has no
  // `src/runtime/` today, which this run re-measures rather than trusting. A glob naming a directory
  // sol does not have cannot be a landing destination of sol's carry, so its absence from this list
  // costs nothing. The set-aside is DERIVED from the tree and never read off a name, so the day sol
  // grows one of those directories the glob covers it, this case goes red again, and the list owes
  // the row. It is the same shape as rule 9 of the satellite carry gate, which derives a destination
  // instead of reading it off the row it is judging.
  const eslintConfig = existsSync('eslint.config.js') ? readFileSync('eslint.config.js', 'utf8') : null
  const rigorGlobs = eslintConfig
    ? [...eslintConfig.matchAll(/'packages\/\*\/(src\/[\w-]+\/)\*\*\/\*\.ts'/g)].map((m) => m[1])
    : null
  const solPresent = existsSync('packages/sol/src')
  const solHasDir = (dir) => existsSync(`packages/sol/${dir}`)
  const setAside =
    rigorGlobs === null ? [] : rigorGlobs.filter((d) => !ABI_RIGOR_SURFACE.includes(d) && !solHasDir(d))
  say(
    `ABI_RIGOR_SURFACE son los globos del bloque de rigor de eslint.config.js, ambas direcciones`,
    rigorGlobs === null ||
      (ABI_RIGOR_SURFACE.every((d) => rigorGlobs.includes(d)) &&
        (!solPresent || rigorGlobs.every((d) => ABI_RIGOR_SURFACE.includes(d) || !solHasDir(d)))),
    JSON.stringify({ declared: ABI_RIGOR_SURFACE, inConfig: rigorGlobs, setAsideSolHasNoSuchDir: setAside })
  )
  say('el censo registra las aristas, y la importacion dinamica de plugin_data_change.ts entre ellas', Array.isArray(pdc?.localImports) && pdc.localImports.includes('src/services/metrics_service.ts'))

  // The anchor reader, over the committed ledger rather than over a paraphrase of it.
  //
  // THIS CASE PINNED A FLOOR OF 28 UNTIL 2026-12-11 AND THE FLOOR POINTED THE WRONG WAY.
  // `anchor-debt.json` is a ledger that only SHRINKS, so a lower bound on its size goes red
  // precisely because the anchor work progressed, which is what it did: the ledger holds 16 rows
  // and 14 of them name a wave, so the 28 had been unreachable since the waves that closed the
  // rest. It is the shape the wave 8 close measured in check-record-closing-round.mjs, a fixture
  // reading the REAL ledger and asserting a count a later wave moved, and it stayed red where
  // nothing looked because no cadence runs a gate's own self-test.
  //
  // What the reader is FOR is held instead, and it survives the ledger emptying: it finds every row
  // that names a wave, and it answers an integer for each. The expected set is scraped from the raw
  // text rather than recomputed with the reader's own logic, so the two sides are independent. The
  // earliest-wave rule keeps its own subject in the fixture case above, which is where it belongs,
  // because no path in the ledger carries two anchors today and a real-data case cannot see that
  // rule at all.
  const debt = existsSync(ANCHORS) ? JSON.parse(readFileSync(ANCHORS, 'utf8')) : { unbuilt: {} }
  const waves = anchorWaves(debt)
  const rawWavePaths = new Set(
    [...(existsSync(ANCHORS) ? readFileSync(ANCHORS, 'utf8') : '').matchAll(/"([^"]*\|[^"]*)":\s*"wave\s+\d+/g)].map(
      (m) => m[1].split('|').pop()
    )
  )
  say(
    `anchor-debt.json da ${waves.size} ruta(s) con ola y el texto crudo da ${rawWavePaths.size}`,
    waves.size === rawWavePaths.size &&
      [...rawWavePaths].every((p) => waves.has(p)) &&
      [...waves.values()].every((w) => Number.isInteger(w))
  )

  // THE FIVE REACH WORDS, EACH WATCHED. `chained` was folded into `orphan` until 2026-09-22 and
  // five real files sat in the word a carry reads as dead code, so the class gets a case and the
  // fold gets a mutant: a reader that ignores `namedReach` answers `orphan` for the same file.
  say('published gana a todo lo demas', reachOf(file('x', { publishedBy: ['.'], imports: 3, namedBy: 'configure.ts' })).kind === 'published')
  say('named gana a imports', reachOf(file('x', { imports: 2, namedBy: 'src/commands/commands.json' })).kind === 'named')
  say('internal es imports sin publicacion ni nombre', reachOf(file('x', { imports: 2 })).kind === 'internal')
  const chainedFile = file('x', { namedReach: ['src/commands/tenant_doctor.ts'] })
  say('chained es alcanzado solo por la cadena de un fichero nombrado', reachOf(chainedFile).kind === 'chained')
  say('chained nombra una de las raices que lo alcanzan', reachOf(chainedFile).detail.includes('src/commands/tenant_doctor.ts'))
  say('mutante: un lector que ignora namedReach devuelve huerfano sobre el mismo fichero', reachOf({ ...chainedFile, namedReach: [] }).kind === 'orphan')
  say('orphan es no alcanzado por nada', reachOf(file('x')).kind === 'orphan')
  say(
    'un censo anterior a namedReach no rompe el lector, lo lee como huerfano',
    reachOf({ publishedBy: [], imports: 0, namedBy: null }).kind === 'orphan'
  )

  // The render is a table a person reads, so one case watches its shape.
  const shaped = render(
    { frozenAt: 'e861abd', entries: { '.': 'src/index.ts' }, files },
    entries,
    good,
    new Map([['Widget', '/types']])
  )
  const shapeOk =
    shaped.startsWith('# CARRY-MANIFEST') &&
    shaped.includes('| File | Core reach | To | Entry | Verdict | Why | Changed by |') &&
    shaped.includes('| `stubs/c.stub` | named, by `configure.ts` |') &&
    shaped.endsWith('\n')
  say('el render lleva cabecera, la tabla y una fila por fichero del censo', shapeOk)

  // THE HEADER IS ASSERTED WHOLE, not by a prefix. Written as `... | Verdict |` the case above passed
  // over both the six-column table and the seven-column one, so the column added on 2026-11-01 would
  // have been unwitnessed by the one case that watches this table's shape.
  const withEdit = render(
    { frozenAt: 'e861abd', entries: { '.': 'src/index.ts' }, files },
    entries,
    good,
    new Map([['Widget', '/types']]),
    new Map(),
    { 'src/a.ts': { wave: 3, why: 'LIF-01' } }
  )
  say(
    'una fila que una ola posterior declara haber cambiado lo dice en su columna',
    /\| `src\/a\.ts` \|.*\| wave 3 \|/.test(withEdit),
    (withEdit.split('\n').find((l) => l.startsWith('| `src/a.ts` |')) ?? '(sin fila)')
  )
  // UNA FILA BORRADA LO DICE, que es el brazo de la ola 6: la celda de una edicion y la de un
  // borrado se leerian igual, y el veredicto de al lado sigue diciendo `carried` para siempre porque
  // describe lo que hizo el ACARREO. Sin esta palabra, la unica huella de que el fichero no existe
  // vive en `wave-edits.json` y el artefacto que un revisor abre dice lo contrario.
  const withDeletion = render(
    { frozenAt: 'e861abd', entries: { '.': 'src/index.ts' }, files },
    entries,
    good,
    new Map([['Widget', '/types']]),
    new Map(),
    { 'src/a.ts': { wave: 6, deleted: true, why: 'CTR-02' } }
  )
  say(
    'una fila que una ola posterior declara BORRADA lo dice, y no se lee como una edicion',
    /\| `src\/a\.ts` \|.*\| wave 6, deleted \|/.test(withDeletion),
    (withDeletion.split('\n').find((l) => l.startsWith('| `src/a.ts` |')) ?? '(sin fila)')
  )
  say(
    'y sin declaracion la celda queda vacia en lugar de inventar una ola',
    /\| `src\/a\.ts` \|.*\|  \|$/m.test(shaped),
    (shaped.split('\n').find((l) => l.startsWith('| `src/a.ts` |')) ?? '(sin fila)')
  )

  // COUNTED RATHER THAN ADDED UP. This was `cases.length + 13`, one number for the case table and a
  // hand-written one for the assertions outside it, and on 2026-09-29 four new assertions over the
  // entry reader left the printed count at 46 where 50 ran. A suite that miscounts itself is the same
  // shape as a floor that cannot fall, so the count comes from `say`, the one place every assertion
  // passes through, and the floor stays a literal.
  const total = ran
  const FLOOR = 138
  if (total < FLOOR) {
    console.error(`\nbuild-carry-manifest --self-test: ${total} casos, por debajo del suelo declarado de ${FLOOR}`)
    process.exit(1)
  }
  if (failures.length > 0) {
    console.error(`\nbuild-carry-manifest --self-test: FALLA (${failures.length} de ${total})`)
    process.exit(1)
  }
  console.log(`\nbuild-carry-manifest --self-test: OK (${total} casos)`)
}

// Guarded so that importing this file does nothing: no read, no write, no output.
// `check-generators-honour-check.mjs` rule 2 enforces it by importing every module under `design/`
// and `scripts/` and failing any that prints or writes.
// Node 24.2.0 is where `import.meta.main` begins to exist. Below it the global is `undefined`,
// every guard below reads false and this script exits 0 having examined nothing, which is how
// all 33 of them were silent no-ops while `engines.node` still said `>=24.0.0`. Measured with a
// 24.1.0 binary on 2026-10-31. A floor that is not read is not a floor, so this refuses.
if (import.meta.main === undefined) {
  console.error(`this script needs Node >= 24.2.0, where import.meta.main exists. This is ${process.version}.`)
  process.exit(2)
}
if (import.meta.main) {
  if (process.argv.includes('--self-test')) selfTest()
  else {
    const census = JSON.parse(
      required(CENSUS, 'It is a committed measurement of the package frozen at e861abd: restore it from git, or take it again with node design/sol-build/take-census.mjs carry-surface.mjs --corpus <dir>.')
    )
    const entries = entriesFrom(required(ABI, 'It is the document that decides sol\'s entry points.'))
    const anchors = anchorWaves(JSON.parse(required(ANCHORS, 'It is the committed anchor ledger.')))
    const crosswalkText = required(CROSSWALK, 'Generate it with node design/sol-build/build-crosswalk.mjs.')
    const placed = crosswalkDestinations(crosswalkText)
    const renamed = crosswalkRenames(crosswalkText)
    const invariantIds = new Set(
      [...required(INVARIANTS, 'Generate it with node design/sol-build/build-invariants.mjs.').matchAll(/\b([A-Z]{3}-\d{2})\b/g)].map((m) => m[1])
    )
    const layout = required(LAYOUT, 'It is the authority every destination in this table cites, and the rows are checked against its section 3 and section 7 tables.')
    const violations = validate({ files: census.files, entries, placement: PLACEMENT, anchors, placed, layout, renamed, invariantIds })

    const waveEdits = JSON.parse(
      required(WAVE_EDITS, "It is where a wave after the carry declares that it changed a landed body, and rule 6 of scripts/check-carried-diff.mjs holds it against the tree in both directions. An empty list is written `{}` and not left out.")
    ).edits
    const rendered = render(census, entries, PLACEMENT, placed, renamed, waveEdits)
    if (process.argv.includes('--check')) {
      const current = existsSync(OUT) ? readFileSync(OUT, 'utf8') : ''
      if (current !== rendered) violations.push(`${OUT} does not match its sources. Regenerate it without --check.`)
    } else {
      writeFileSync(OUT, rendered)
    }

    const s = summarise(census.files, PLACEMENT)
    console.log(
      `ficheros: ${s.total}   colocados: ${s.placed}   sin fila: ${s.unrowed} (techo ${UNROWED_CEILING})   ` +
        `entradas de sol: ${entries.length}`
    )
    console.log(
      `publicados por core: ${s.byReach.published}   internos: ${s.byReach.internal}   ` +
        `por nombre: ${s.byReach.named}   por cadena de uno nombrado: ${s.byReach.chained}   ` +
        `huerfanos: ${s.byReach.orphan}`
    )
    const dest = (f) => destinationsFor(f, placed, renamed, REDECLARED)
    const guided = census.files.filter((f) => dest(f).entries.size + dest(f).renamedTo.size > 0)
    const split = census.files.filter((f) => dest(f).entries.size > 1)
    console.log(
      `simbolos colocados por CROSSWALK.md: ${placed.size}   ficheros con guia: ${guided.length}   ` +
        `ficheros que parten entre dos entradas: ${split.length}`
    )
    for (const f of split) {
      console.log(`  parte  ${f.path} -> ${[...dest(f).entries].sort().join(', ')}`)
    }
    for (const f of census.files) {
      const d = dest(f)
      if (d.leaving.size > 0 && d.entries.size > 0) {
        console.log(`  se parte del paquete  ${f.path} -> ${[...d.entries, ...d.leaving].sort().join(', ')}`)
      }
    }
    for (const v of violations) console.log(`VIOLACION  ${v}`)
    process.exitCode = violations.length > 0 ? 1 : 0
  }
}
