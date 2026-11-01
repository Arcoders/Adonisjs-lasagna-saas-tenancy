import type { QueryClientContract } from '@adonisjs/lucid/types/database'
import type { Database } from '@adonisjs/lucid/database'
import type { MigratorOptions } from '@adonisjs/lucid/types/migrator'
import type { TenantModelContract } from '../types/contracts.js'
import type { ActiveTenantScope } from '../types/scope.js'
import type { PluginReadOnlyConfig } from '../types/config.js'

/**
 * The four shipped driver names, plus any custom name a host registers via
 * `IsolationDriverRegistry.register()` (the registry keys drivers by
 * `driver.name` at runtime, so the type must not close the set; see the
 * custom-isolation-driver cookbook). `(string & {})` keeps editor
 * autocomplete for the built-ins while admitting custom names.
 */
export type IsolationDriverName =
  | 'schema-pg'
  | 'database-pg'
  | 'rowscope-pg'
  | 'sqlite-memory'
  | (string & {})

export interface DestroyOptions {
  /**
   * If true, the underlying storage (schema/database) is left intact and
   * only the tenant's logical record is marked for soft-deletion. Used by
   * the recycle-bin pattern in `tenant:destroy --keep-schema`.
   */
  keepData?: boolean
}

/**
 * `up` runs pending migrations; `down` rolls back the last batch. Drivers
 * that don't actually own a connection (rowscope-pg) treat both as
 * no-ops and rely on the central migrations.
 */
export type MigrateOptions = Omit<MigratorOptions, 'connectionName'> & {
  /**
   * Additional per-tenant migration source directories to fold into this run,
   * on top of the connection's own configured `migrations.paths`. Reserved for
   * the per-tenant satellite-migration wiring: a satellite registers
   * its per-tenant migration directory and `tenant:migrate` threads it here.
   * The shipped drivers do not consume it yet; it is declared on the contract
   * now, riding the v2 bump, so that wiring can land later without a second
   * breaking change against a moving shape.
   */
  extraMigrationPaths?: string[]
}
export type MigrateDirection = 'up' | 'down'

export interface MigrateResult {
  /** Number of migration files executed in this run. */
  executed: number
  /** True if the driver does not own per-tenant migrations. */
  noop?: boolean
}

/**
 * The isolation-driver contract version: the shape of {@link IsolationDriver}
 * and {@link ProvisionableDriver}. A custom driver declares the version it was
 * built against via `contractVersion`; {@link IsolationDriverRegistry} compares
 * it to this constant so a driver compiled for a newer core fails loudly at
 * registration instead of calling methods the running core does not provide.
 * Bump as a MAJOR for a backward-incompatible change. INDEPENDENT of the
 * satellite ABI and the published version.
 *
 * v2: added the required {@link IsolationDriver.tableLocation} method
 * and the optional {@link MigrateOptions.extraMigrationPaths} field. Because a
 * required member was added, {@link IsolationDriverRegistry.register} pairs this
 * bump with an unconditional presence check that throws for any driver missing
 * `tableLocation()` (a bare version bump would only warn for a v1/unversioned
 * driver and let it register, then crash at first call).
 *
 * v3 (current): LIF-02. `connect`, `provision`, `reset` and `migrate` take an
 * {@link ActiveTenantScope} where they took a `TenantModelContract`. The four are exactly the methods
 * that open a tenant connection, so a custom driver compiled against v2 would accept a tenant nobody
 * classified at the one seam the lifecycle check exists to cover. This is a MAJOR bump and the
 * registry refuses a v2 driver rather than warning, because the shape change is in the parameter and
 * a v2 driver that registered would read `scope.id` as `undefined` and build a connection name from
 * it, which is a cross-tenant routing bug rather than a crash.
 */
export const ISOLATION_CONTRACT_VERSION = 3

/**
 * Where a tenant's per-tenant tables physically live, as a closed discriminated
 * union on `kind`. A satellite that stores per-tenant rows (embeddings, memory,
 * metering) asks the active driver via {@link IsolationDriver.tableLocation} and
 * switches on `kind` with a `never`-exhaustive default, so it never hardcodes a
 * `tenant_<id>` namespace and never branches on the concrete driver class. The
 * union is a plain value (every field `readonly`); there is no `null`/`none`
 * variant, so a caller never has to null-check a placement.
 *
 * Every namespace string a variant carries (`schema`, `database`, `scopeColumn`)
 * has already passed `assertSafeIdentifier`, so it is safe to interpolate into
 * DDL.
 */
export type TableLocation =
  | TableLocationSchema
  | TableLocationDatabase
  | TableLocationRowscope
  | TableLocationConnection

/** schema-per-tenant (schema-pg): the tenant owns a dedicated PostgreSQL schema. */
export interface TableLocationSchema {
  readonly kind: 'schema'
  /** The tenant's dedicated schema, e.g. `tenant_<id>`. `assertSafeIdentifier`-checked. */
  readonly schema: string
  /** The Lucid connection routed to that schema (equals `connectionName(tenant.id)`). */
  readonly connectionName: string
}

/** database-per-tenant (database-pg): the tenant owns a dedicated PostgreSQL database. */
export interface TableLocationDatabase {
  readonly kind: 'database'
  /** The tenant's dedicated database, e.g. `tenant_<id>`. `assertSafeIdentifier`-checked. */
  readonly database: string
  /** The Lucid connection routed to that database (equals `connectionName(tenant.id)`). */
  readonly connectionName: string
}

/**
 * shared schema + `tenant_id` predicate + RLS (rowscope-pg): the tenant has NO
 * per-tenant namespace. Placement is the shared connection plus the scope column
 * plus the RLS predicate metadata, never a schema/database to qualify.
 */
export interface TableLocationRowscope {
  readonly kind: 'rowscope'
  /**
   * The tenant-discriminator column (config `rowScopeColumn`, default
   * `tenant_id`). `assertSafeIdentifier`-checked.
   */
  readonly scopeColumn: string
  /**
   * Whether row-level security backstops the scope column. Reflects
   * `isolation.rowScopeRls`, which the provider BOOT-VERIFIES against the RLS
   * catalog when `true` (it refuses to start unless every scoped table has RLS
   * enabled, forced, policied, and a NOT NULL scope column). This accessor does
   * no IO; it reports that boot-verified configured intent.
   */
  readonly rls: boolean
  /**
   * The per-transaction setting the RLS policy reads (`DEFAULT_RLS_GUC`).
   * Present if and only if `rls` is `true`.
   */
  readonly rlsGuc?: string
  /** The shared/central Lucid connection every tenant uses (equals `connectionName(tenant.id)`). */
  readonly connectionName: string
}

/**
 * connection-IS-the-namespace (sqlite-memory test driver): no real schema or
 * database, so the per-tenant connection wholly defines placement.
 */
export interface TableLocationConnection {
  readonly kind: 'connection'
  /** The per-tenant connection that is itself the namespace (equals `connectionName(tenant.id)`). */
  readonly connectionName: string
}

/**
 * The core contract every isolation strategy must satisfy. A driver encapsulates
 * the answer to: "where does this tenant's data live, how do I get a Lucid
 * client to it, and how is the tenant boundary enforced on that client?".
 *
 * Storage *creation* is deliberately NOT here. A driver that shares one set of
 * tables across tenants (rowscope-pg) owns no per-tenant storage to provision,
 * and must not be forced to ship a `provision()` no-op that lies. That capability
 * lives on {@link ProvisionableDriver}; use {@link isProvisionableDriver} to
 * branch on it.
 *
 * Shipped drivers:
 *   - `schema-pg`: one PostgreSQL schema per tenant (default, provisionable)
 *   - `database-pg`: one PostgreSQL database per tenant (provisionable)
 *   - `rowscope-pg`: shared schema, `tenant_id` column, scoping via the
 *     `withTenantScope()` mixin (NOT provisionable)
 *   - `sqlite-memory`: in-memory per-tenant SQLite for tests (provisionable)
 */
export interface IsolationDriver {
  readonly name: IsolationDriverName

  /**
   * Contract version this driver was built against (see
   * {@link ISOLATION_CONTRACT_VERSION}). Omitted on legacy drivers, where the
   * registry warns rather than fails when it is absent.
   */
  readonly contractVersion?: number

  /**
   * OPTIONAL hook: stamp something on a client the adapter just resolved for
   * `tenantId`, called synchronously on every model-query routing. This is NOT
   * how the shipped drivers enforce their tenant boundary, so none of them
   * implement it:
   *   - connection-isolated drivers (schema-pg, database-pg, sqlite-memory):
   *     the per-tenant connection *is* the boundary; there is nothing to stamp.
   *   - row-scoping (rowscope-pg): the boundary is applied at query time by the
   *     `withTenantScope()` mixin and, when a hard boundary is required, per
   *     transaction via `withTenantRls()`; nothing is stamped synchronously.
   *
   * It exists only as an escape hatch for a custom driver that genuinely needs a
   * synchronous per-query touch on the client (an unusual design). Because the
   * adapter calls it as `driver.enforce?.(client, tenantId)`, omitting it is the
   * norm, not a gap.
   */
  enforce?(client: QueryClientContract, tenantId: string): void

  /**
   * Destroy the tenant's data. By default removes it; pass `{ keepData: true }`
   * for the recycle-bin pattern. Every driver can tear a tenant down (schema-pg
   * drops the schema, rowscope-pg deletes the scoped rows), so this
   * stays on the core contract.
   */
  destroy(tenant: TenantModelContract, opts?: DestroyOptions): Promise<void>

  /**
   * Drop and re-provision. Used by `tenant:migrate:fresh`. Drivers without
   * dedicated storage (rowscope-pg) implement this as a cascading
   * `DELETE WHERE tenant_id = ?` across registered tables.
   *
   * Takes the scope because every implementation that owns storage re-opens the tenant's connection
   * on the way through, so leaving it on the model would have left `connect`'s own door reachable
   * from here.
   */
  reset(scope: ActiveTenantScope): Promise<void>

  /**
   * Return (and lazily register) the Lucid client routed to this tenant's
   * storage. Implementations are expected to memoize within a connection
   * pool so repeated calls within a request reuse the same client.
   *
   * `bypassSoftCap` skips the opt-in SOFT connection-cap admission check
   * (`enforceConnectionCap`): operational paths (provisioning, migrations,
   * seeding) must not be refused by request-path backpressure. It does NOT skip
   * the absolute `maxTenantConnectionsHardCeiling`, which is unbypassable so no
   * path can exhaust the database. Drivers without a per-tenant pool ignore it.
   *
   * SINCE LIF-02 IT TAKES THE SCOPE AND NOT THE TENANT, which is the whole of that invariant at the
   * one place it can be enforced. The tenant travels inside the scope, so nothing is lost; what is
   * gained is that the argument cannot be written down. A caller holding a `TenantModelContract` and
   * wanting a connection has to go through `tenancy.run`, which classifies, because
   * `ActiveTenantScope` has no constructor anywhere else. `07-lifecycle.md`'s LIF-02 carries the
   * measurement: ten background sites reached this method with no lifecycle check on the path.
   */
  connect(
    scope: ActiveTenantScope,
    opts?: { bypassSoftCap?: boolean }
  ): Promise<QueryClientContract>

  /**
   * Close and unregister the tenant's connection from the Lucid manager.
   * No-op if the connection isn't currently registered.
   */
  disconnect(tenant: TenantModelContract): Promise<void>

  /**
   * The deterministic Lucid connection name used for this tenant. Takes
   * `tenantId` (not the full model) so synchronous callers like
   * `TenantAdapter` can resolve the name without loading the model.
   */
  connectionName(tenantId: string): string

  /**
   * Resolve WHERE this tenant's per-tenant tables physically live, as a
   * driver-agnostic {@link TableLocation} tagged union, so a satellite places
   * its own per-tenant tables (e.g. AI embeddings/memory) with zero
   * `tenant_<id>` hardcoding and zero branching on the concrete driver. Pure
   * and synchronous: it derives placement from config plus the tenant id only
   * (no Lucid, no IO), mirroring `connectionName()` / `schemaName()` /
   * `databaseName()`. Fails closed on a malformed tenant id (throws via
   * `assertSafeIdentifier`), so a caller can never receive an injectable
   * namespace.
   */
  tableLocation(tenant: TenantModelContract): TableLocation

  /**
   * Synchronously mark this tenant's connection as just-used, refreshing the
   * in-use grace window so a long-running request isn't evicted mid-flight.
   * Called by `TenantAdapter` on every model-query routing. Optional: drivers
   * without a per-tenant connection pool (rowscope-pg) don't implement it.
   */
  markUsed?(tenantId: string): void

  /**
   * OPTIONAL, and synchronous: fail closed if this tenant's primary connection was
   * never established. The adapter routes to a connection it does NOT register;
   * establishing it is the job of context entry (`request.tenant()` / `tenancy.run()`,
   * which call `connect()`). A query that reaches routing with no registered
   * connection (a cold worker, an LRU eviction, a custom entry point that forgot to
   * enter context) would let Lucid throw an opaque "connection is not registered";
   * this throws a typed, actionable error at the boundary instead. Only a driver with
   * a per-tenant connection pool (schema-pg, database-pg) needs it, since it owns the
   * pool and the single `db.manager` cast. A driver whose connection is always
   * registered (rowscope-pg's shared connection, sqlite-memory) omits it, and the
   * check is a no-op there.
   */
  assertConnected?(tenantId: string, db: Database): void

  /**
   * OPTIONAL, and synchronous: resolve the SELECT-only firewall connection for a
   * tenant. It is a clone of the already-registered primary, authenticated as the
   * read-only role, so Postgres (not a JS proxy) denies a write from untrusted
   * plugin code. Called by `TenantAdapter` when untrusted plugin code is on the
   * stack and `plugins.readOnly` is configured.
   *
   * The driver OWNS this clone: it builds/registers it on first use, tracks it in
   * the SAME connection pool as the primary (so it counts against the cap and is
   * touched on use), and releases it on `disconnect` (closing the per-tenant pool
   * leak an adapter-owned clone had). Only drivers with a per-tenant PG pool
   * (schema-pg, database-pg) implement it; a driver that omits it has no firewall
   * to offer, and the adapter fails CLOSED (denies the query) rather than routing
   * untrusted code to a writable or shared connection.
   *
   * `db` is passed by the adapter because resolution is synchronous. Fails closed
   * (throws) if the clone cannot be established.
   */
  ensureReadOnlyClient?(
    tenantId: string,
    db: Database,
    role: PluginReadOnlyConfig
  ): QueryClientContract

  /**
   * Run migrations against the tenant's storage. For drivers without
   * per-tenant storage (rowscope-pg) this returns
   * `{ executed: 0, noop: true }`, since central migrations are the canonical source.
   */
  migrate(scope: ActiveTenantScope, opts: MigrateOptions): Promise<MigrateResult>
}

/**
 * An isolation driver that owns per-tenant storage and can create it. Only
 * drivers that provision real storage (schema-pg, database-pg, sqlite-memory)
 * implement this; rowscope-pg shares the central tables and is a plain
 * {@link IsolationDriver}. Callers that need to provision a tenant must narrow
 * with {@link isProvisionableDriver} first.
 */
export interface ProvisionableDriver extends IsolationDriver {
  /**
   * Provision the underlying storage for a brand-new tenant. Idempotent:
   * a second call on an already-provisioned tenant must not throw.
   *
   * Takes the scope for the same reason `reset` does, and the scope a caller brings here is one whose
   * accepts set includes `provisioning`, because that is the state a tenant being provisioned is in.
   */
  provision(scope: ActiveTenantScope): Promise<void>
}

/**
 * Narrow an {@link IsolationDriver} to a {@link ProvisionableDriver}. True when
 * the driver owns per-tenant storage it can create (it implements `provision`);
 * false for shared-storage drivers like rowscope-pg.
 */
export function isProvisionableDriver(
  driver: IsolationDriver | null | undefined
): driver is ProvisionableDriver {
  return typeof (driver as ProvisionableDriver | null | undefined)?.provision === 'function'
}

export interface ResetOptions {
  /** Skip the `provision` step after dropping. Default: false. */
  dropOnly?: boolean
}
