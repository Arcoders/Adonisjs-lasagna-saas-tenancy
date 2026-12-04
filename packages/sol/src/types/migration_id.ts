/**
 * The migrations sol itself ships, as a closed array, and the type `installedBy` is written in.
 *
 * ISO-09's record names a migration per row-scope plane, and the first draft of that field was typed
 * `string`. A `string` there is a named type that checks nothing: the one defect it has to catch is a
 * typo in a migration name, because the consequence of one is that the applied-migration ledger is
 * asked about a row that can never exist, every host reads as not having applied the backstop, and a
 * boot refusal fires on a fact that is an artefact of the spelling. So the set is closed and the
 * compiler is what refuses an unknown name, which is the same arrangement `ISOLATION_PLANES` gives
 * `Plane` one directory over.
 *
 * WHAT A MIGRATION ID IS NOT IS AN `adonis_schema` NAME, and that measurement is the reason
 * `appliedMigrations` matches by suffix rather than by equality. A name here is the base name of a
 * stub under `stubs/migrations/`, which is the only half of the name sol chooses. When `configure`
 * publishes one, the host's file becomes `database/migrations/<timestamp>_<base>.ts` and Lucid's
 * migration source reports it, and `adonis_schema.name` stores it, as
 * `database/migrations/<timestamp>_<base>`. The timestamp is minted on the host at publish time, so
 * no constant in this package can carry it and an equality test against one of these ids would never
 * match a row. `health/unpublished/migration_drift_check.ts` says a name there "matches the
 * `adonis_schema.name` column byte-for-byte", and it can say that because it reads its names off the
 * host's own disk through Lucid rather than declaring them.
 *
 * THE LIST IS HELD AGAINST THE DISK IN BOTH DIRECTIONS by `migration_id.spec.ts`, which is the shape
 * `SOL_BASE_MODELS` and `base_models.spec.ts` landed in the commit before this one and for the same
 * reason: a list written in one file and consumed in another is a list the next entry does not join.
 * A stub this array does not name fails, and a name here with no stub fails too. The bundles in
 * `boot/configure_support.ts` are held against it in the one direction that is true, every migration
 * a bundle publishes is a migration sol ships, because a stub can reach a host through the derived
 * default plan rather than through a `--with` bundle.
 *
 * THE TWO STUBS THAT WERE WAITING FOR THEIR INVARIANT HAVE BOTH ARRIVED, as of 2026-11-05. This block
 * used to say that `create_worm_ledger_table` and `create_platform_session_ledger` were published by
 * no bundle because WRM-11 and SCP-05 had not landed. SCP-05 landed on 2026-11-01 and its ledger
 * joined the derived default plan with ISO-13's functions; WRM-11's append route lands now, as
 * `create_audit_chain_append`, and both chain tables join the default plan with it. What makes them
 * the plan's rather than a bundle's is that sol REGISTERS the two chain models itself, by module
 * evaluation, so every host's derived shared-plane set contains both relations and the shared plane's
 * own migration renders policies for them: a host without those tables is one whose default migration
 * fails on a relation that does not exist, which is what `default_migration_plan.ts` now orders.
 */
export const SOL_MIGRATIONS = [
  'add_maintenance_to_tenants_table',
  // WRM-03's BACKFILL, for a host whose audit table predates the chain. It is sorted here by name
  // and not by order of arrival, which is what `plane_row_scope.spec.ts` holds against the disk in
  // both directions: a stub added with no entry here could never be named by an `installedBy`, and
  // an entry that outlived its stub is the direction a hand-written list never fails in.
  'chain_tenant_audit_logs',
  // WRM-11's append route: the one SECURITY DEFINER function a row reaches `tenant_audit_logs`
  // through, and the revoke that makes it the only route. It is the CHAIN OWNER's migration, so it
  // carries the grants the shared plane's own migration deliberately omits.
  'create_audit_chain_append',
  'create_platform_session_ledger',
  // ISO-13's central-plane migration, which creates the six functions every platform policy calls
  // and the designated-role set the resolver reads. It is the CENTRAL plane's and not the shared
  // plane's, so it runs on every PostgreSQL host whatever that host decided about the shared plane's
  // backstop: a satellite's policy can then name these functions on a declined host as on a default
  // one, and a host that stops declining does not have to create them retroactively.
  'create_platform_plane_functions',
  'create_tenant_audit_logs_table',
  'create_tenants_table',
  'create_worm_ledger_table',
  'enable_rls_backoffice_isolation',
  'enable_rls_tenant_isolation',
] as const

/**
 * One of {@link SOL_MIGRATIONS}: the base name of a migration sol publishes, which is the half of
 * the name sol owns and the host does not.
 */
export type MigrationId = (typeof SOL_MIGRATIONS)[number]
