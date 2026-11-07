import { type EngineCatalog, PG_CATALOG } from '../engine_catalog.js'
import type { Database } from '@adonisjs/lucid/database'
import type { ConnectionManagerContract, QueryClientContract } from '@adonisjs/lucid/types/database'
import { getConfig } from '../../config.js'
import type { TenantModelContract } from '../../types/contracts.js'
import type { ActiveTenantScope } from '../../types/scope.js'
import type { PluginReadOnlyConfig } from '../../types/config.js'
import { ISOLATION_CONTRACT_VERSION } from '../driver.js'
import type { DriverProtection } from '../driver.js'
import { assertIsolationVerified } from './isolation_verification_gate.js'
import type {
  DestroyOptions,
  IsolationDriverName,
  MigrateOptions,
  MigrateResult,
  ProvisionableDriver,
  TableLocation,
} from '../driver.js'
import { assertSafeIdentifier } from '../../sdk/guarded_identifier.js'
import { runTenantMigrations } from './tenant_migration_runner.js'
import TenantConnectionLimitException from '../../exceptions/unpublished/tenant_connection_limit_exception.js'
import IsolationConfigException from '../../exceptions/unpublished/isolation_config_exception.js'
import ConnectionLru from './connection_lru.js'
import { assertTenantConnectionEstablished } from './connection_established.js'
import { releaseWhenIdle } from './pool_in_use.js'
import { retryDerivedConnectionCeiling } from './derive_connection_ceiling.js'
import {
  buildReadOnlyConnectionConfig,
  READ_ONLY_CONNECTION_SUFFIX,
} from './plugin_read_only_connection.js'

/**
 * Shared base for the two PostgreSQL drivers that own a per-tenant Lucid
 * connection pool: `schema-pg` (one schema per tenant) and `database-pg` (one
 * database per tenant). Everything that is IDENTICAL between them lives here: the
 * bounded, in-use-aware {@link ConnectionLru}, the connect/disconnect/
 * markUsed/migrate flow, the hard-cap admission check, and the cached-connection
 * identity seal. That keeps `markUsed`, the eviction/settle race handling, and the
 * firewall against re-adopting a draining pool implemented ONCE.
 *
 * A subclass supplies only what genuinely differs, through two hooks plus its
 * own DDL:
 *   - {@link buildTenantConfig}: turn the template connection config into this
 *     tenant's config (schema-pg sets `searchPath`, database-pg overrides
 *     `connection.database`).
 *   - {@link verifyCachedConnection}: the identity seal, which asserts a cached
 *     connection is still pinned to THIS tenant before serving it (schema-pg
 *     keys on `searchPath`, database-pg on `connection.database`).
 * plus `provision` / `destroy` / `reset` / `tableLocation` / `name`.
 */
export default abstract class PooledPgDriver implements ProvisionableDriver {
  /**
   * ISO-06's catalog answer for the pooled PostgreSQL family, declared ONCE here.
   *
   * `schema-pg` and `database-pg` differ in what walls the tenant plane, which is why `protection` is
   * declared per subclass, and they do not differ in whether PostgreSQL has a catalog. One fact, one
   * declaration. The static is what `DRIVER_CATALOG` reads, because a `Record` over `ISOLATION_DRIVERS`
   * is assembled at module load and every built-in factory takes a config, so there is no instance to
   * read; the instance member reads the same static, so the record cannot disagree with the driver.
   */
  static readonly catalog: EngineCatalog = PG_CATALOG

  readonly catalog: EngineCatalog = PooledPgDriver.catalog

  abstract readonly name: IsolationDriverName
  /**
   * ABSTRACT rather than declared here, because the two subclasses differ on exactly the plane this
   * base owns the pool for: `schema-pg` walls the tenant plane with a schema and `database-pg` with a
   * database. Writing a shared answer here would be the mistake an earlier version of ISO-05's own
   * block made, calling the tenant plane's backstop `schema` under every driver.
   */
  abstract readonly protection: DriverProtection
  readonly contractVersion = ISOLATION_CONTRACT_VERSION
  protected readonly templateConnectionName: string
  readonly #label: string
  readonly #lru: ConnectionLru

  constructor(opts: { templateConnectionName?: string | undefined; label: string }) {
    this.templateConnectionName = opts.templateConnectionName ?? 'tenant'
    this.#label = opts.label
    this.#lru = new ConnectionLru({
      label: opts.label,
      resource: 'database',
      cap: () => getConfig().isolation.maxTenantConnections,
      graceMs: () => getConfig().isolation.evictionGracePeriodMs,
      hardCap: () => getConfig().isolation.enforceConnectionCap ?? false,
      // The ceiling is the process's and lives in `process_connection_budget.ts` (F88); the
      // registry joins that budget itself, so there is nothing to pass here. The release policy is
      // `releaseWhenIdle`'s and lives in one module for both pools (F85, F86): it declines a
      // connection with a query in flight AND one whose pool it could not read, which is the
      // difference between "idle" and "I cannot tell" this driver used to collapse.
      release: async (name) => {
        const { db } = await this.lucid()
        return releaseWhenIdle(db.manager, name)
      },
    })
  }

  /**
   * Lazily resolve `db` so unit tests that only exercise pure helpers
   * (connectionName/schemaName/databaseName) don't drag the Lucid runtime, nor
   * the `await app.booted(...)` inside `@adonisjs/lucid/services/db`, into the
   * test process. Read replicas use the same pattern.
   */
  protected async lucid() {
    const { default: db } = await import('@adonisjs/lucid/services/db')
    return { db }
  }

  connectionName(tenantId: string): string {
    assertSafeIdentifier(tenantId, 'tenant id')
    return `${getConfig().tenantConnectionNamePrefix}${tenantId}`
  }

  /** Refresh the in-use grace window for a tenant's connection on every query. */
  markUsed(tenantId: string): void {
    const name = this.connectionName(tenantId)
    if (this.#lru.has(name)) this.#lru.touch(name)
  }

  /**
   * Fail closed with a typed, actionable error if the tenant's primary connection was never
   * established, OR is registered but draining, instead of letting Lucid throw an opaque
   * "connection is not registered" or handing back a pool that is being torn down. The
   * per-tenant-pool drivers own this; the guard itself is single-sourced in
   * `assertTenantConnectionEstablished`.
   *
   * THE SECOND HALF IS LEDGER ROW F86. The assert asked `manager.has(name)` and nothing else. A
   * connection that has been evicted but whose `release()` is still draining is still registered
   * (state `closing`), so the assert passed and the adapter routed the next statement to the
   * draining pool. This class already guarded exactly that on the read-only clone path, where
   * `ensureReadOnlyClient` consults `hasPendingRelease` and refuses, and the primary path, which is
   * every query a tenant makes, carried no equivalent. Passing the fact in rather than giving the
   * shared guard an LRU keeps it usable by `sqlite-memory`, which owns a connection and no pool.
   */
  assertConnected(tenantId: string, db: Database): void {
    const name = this.connectionName(tenantId)
    assertTenantConnectionEstablished(tenantId, name, db, {
      draining: this.#lru.hasPendingRelease(name),
    })
  }

  /** The Lucid connection name of a tenant's SELECT-only firewall clone. */
  readOnlyConnectionName(tenantId: string): string {
    return `${this.connectionName(tenantId)}${READ_ONLY_CONNECTION_SUFFIX}`
  }

  /**
   * Synchronously resolve the tenant's SELECT-only firewall connection, cloned
   * from the already-registered primary (same schema/database) but authenticated
   * as the read-only role. Built + registered on first use and tracked in the
   * SAME pool as the primary, so it is touched here, counts against the cap, and
   * is released on {@link disconnect} (this ownership is what closes the
   * per-tenant `__plugin_ro` pool leak the adapter-owned clone had). Fails CLOSED:
   * throws rather than returning a writable client if the clone cannot be built.
   */
  ensureReadOnlyClient(
    tenantId: string,
    db: Database,
    role: PluginReadOnlyConfig
  ): QueryClientContract {
    const primaryName = this.connectionName(tenantId)
    const roName = this.readOnlyConnectionName(tenantId)
    const manager = db.manager as ConnectionManagerContract | undefined
    // Without a real manager the clone cannot be established; refuse rather than
    // hand untrusted code the writable primary. (A bare unit-test double reaching
    // here under an untrusted scope is itself a misconfiguration.)
    if (!manager || typeof manager.has !== 'function') {
      throw new IsolationConfigException(
        `Untrusted plugin code requires the read-only connection firewall, but the ` +
          `database manager is unavailable for tenant ${tenantId}. Refusing to route ` +
          `untrusted code to the writable primary (fail-closed).`
      )
    }
    // A concurrent eviction may be draining this clone's pool (`manager.has` still
    // true, pool 'closing'). connect()/read-replica await settlePending here; this
    // path is synchronous and cannot, so refuse rather than re-adopt a draining
    // pool. Fail closed + transient: the next call rebuilds once the drain settles.
    if (this.#lru.hasPendingRelease(roName)) {
      throw new IsolationConfigException(
        `The read-only firewall connection "${roName}" for tenant ${tenantId} is being ` +
          `recycled; refusing to serve a draining pool (fail-closed, transient — retry).`
      )
    }
    if (!manager.has(roName) && typeof manager.add === 'function') {
      // The clone is a SECOND real PG connection (separate pool), so it counts
      // against the pool budget. Honor the same admission tiers as connect(), or
      // untrusted plugin traffic would push the pool past the cap/ceiling one clone
      // at a time. Refuse (fail-closed) rather than open connection N+1 for
      // untrusted code; an already-registered clone (checked above) still serves.
      if (this.#lru.atHardCeiling() || this.#lru.atHardLimit()) {
        throw new TenantConnectionLimitException()
      }
      // The primary must already be registered (context entry established it); its
      // config is the template for the clone.
      const primaryConfig = manager.get?.(primaryName)?.config
      if (primaryConfig) {
        // Seal the PRIMARY before cloning it read-only: refuse to build a
        // SELECT-only view of a connection that is not pinned to THIS tenant (a
        // stale or collided primary registration), which would otherwise hand
        // untrusted code a read-only window onto another tenant's data.
        this.verifyCachedConnection(
          { id: tenantId } as TenantModelContract,
          primaryConfig,
          primaryName
        )
        manager.add(roName, buildReadOnlyConnectionConfig(primaryConfig, role))
      }
    }
    if (!manager.has(roName)) {
      throw new IsolationConfigException(
        `Untrusted plugin code requires the read-only connection "${roName}", but it ` +
          `could not be established for tenant ${tenantId}. Refusing to route untrusted ` +
          `code to the writable primary (fail-closed).`
      )
    }
    this.#lru.touch(roName)
    // The name just admitted is protected by NAME: root 2 of the round of 2026-11-07.
    this.#lru.evictIfNeeded(roName)
    return db.connection(roName)
  }

  async connect(scope: ActiveTenantScope, opts: { bypassSoftCap?: boolean } = {}) {
    // ISO-06'S VERIFICATION IS WAITED FOR BEFORE ANY TENANT CONNECTION IS RESOLVED, which is what
    // closes the residual `ready` window. It is the FIRST statement because the cached-connection
    // return below is an early exit, and a gate under it would be open for every tenant whose pool
    // entry survived an earlier request. See `isolation_verification_gate.ts`: unarmed it returns on
    // one comparison, so a process with no provider pays nothing.
    await assertIsolationVerified()

    // LIF-02: the tenant arrives inside the scope, so the body below is unchanged and the
    // classification is something this method can now assume rather than hope for.
    const tenant = scope.tenant
    const { db } = await this.lucid()
    const name = this.connectionName(tenant.id)

    // If this connection was just evicted, wait for its pool to finish draining
    // before deciding it's still registered. Otherwise we'd re-adopt a closing
    // pool and queries would fail mid-flight.
    await this.#lru.settlePending(name)

    if (db.manager.has(name)) {
      // Verify the cached connection is still pinned to THIS tenant before serving
      // it (the shared cross-tenant identity seal). The subclass keys on the field
      // it overrides per tenant (searchPath / connection.database).
      this.verifyCachedConnection(tenant, db.manager.get(name)?.config, name)
      this.#lru.touch(name)
      return db.connection(name)
    }

    // Admission control, in two INDEPENDENT tiers:
    //   - the absolute ceiling: UNBYPASSABLE. It ALWAYS refuses at/above
    //     maxTenantConnectionsHardCeiling, even for an operational path, so no
    //     caller (provision, migrate, seed, doctor, a warm/parallel pool) can
    //     ever grow the pool toward PostgreSQL max_connections. This is the
    //     database's last-resort DoS backstop and must not have an escape hatch.
    //   - the soft cap: bypassable via `bypassSoftCap`. Provisioning/reset/
    //     migration pass it so onboarding is never refused by request-path
    //     backpressure (which would also orphan freshly created storage). It
    //     refuses only under enforceConnectionCap when no connection is evictable.
    // Bulk/parallel operational paths (F1 migration pool, F2 warm pool) draw from
    // a ceiling-derived operational budget, so their bypass of the soft cap can
    // never push the pool past the unbypassable ceiling.
    //
    // LEDGER ROW F87'S LEASE IS NOT TAKEN HERE, and the row's own wording says it should be
    // ("`connect()` registers a lease the LRU honours"). It is taken by `bindTenantScope`, the one
    // function every door unwinds through, because the completion of the row's sentence is a
    // release somebody has to remember and the measurement is that one caller would not have: the
    // `request.tenant()` macro mints a scope, calls this method and memoizes the scope for a guard
    // middleware that a route group is allowed not to have, so a lease taken here would outlive its
    // request by the whole SCP-01 horizon on that host and refuse new tenants at the ceiling for
    // connections nobody is using. Acquiring and releasing in one function cannot do that. The price
    // is that a path which connects WITHOUT binding a scope (the migration commands mint one
    // deliberately without entering, and the warm pool is a cache that must stay evictable) is
    // protected by the grace window and the in-flight check alone, exactly as it was before.
    // FINDING 14: if boot could not read the server, ask again here. Fire-and-forget and throttled,
    // so no request waits for it and a database that is still away is not asked once per connection.
    // This is the path that proves the database is back, which is why the retry lives on it rather
    // than on a timer: a process that serves no tenant needs no ceiling.
    //
    // BEFORE the admission tiers, so a successful retry binds from the very next connection rather
    // than one later, and deliberately NOT awaited: the ceiling is installed in the process budget
    // that the tiers below already read, so the work a retry does is for the next caller.
    retryDerivedConnectionCeiling()

    if (this.#lru.atHardCeiling()) {
      throw new TenantConnectionLimitException()
    }
    if (!opts.bypassSoftCap && this.#lru.atHardLimit()) {
      throw new TenantConnectionLimitException()
    }

    const template = db.manager.get(this.templateConnectionName)?.config
    if (!template) {
      throw new IsolationConfigException(
        `${this.#label}: template connection "${this.templateConnectionName}" not found in db.manager. ` +
          `Configure it in config/database.ts.`
      )
    }

    db.manager.add(name, this.buildTenantConfig(template, tenant))

    this.#lru.touch(name)
    // The name just admitted is protected by NAME: root 2 of the round of 2026-11-07.
    this.#lru.evictIfNeeded(name)

    return db.connection(name)
  }

  async disconnect(tenant: TenantModelContract): Promise<void> {
    const { db } = await this.lucid()
    // Release the primary AND its read-only firewall clone (whenever one was
    // established). The clone shares this pool, so leaving it registered leaks a
    // pool per tenant across provision/destroy cycles. That is the FD leak the
    // driver-owned clone closes.
    for (const name of [this.connectionName(tenant.id), this.readOnlyConnectionName(tenant.id)]) {
      this.#lru.delete(name)
      // If an eviction is already draining this pool, wait for it instead of
      // racing it with a second release (idempotent in Lucid, but the await
      // keeps the manager state deterministic for the `has()` check below).
      await this.#lru.settlePending(name)
      if (db.manager.has(name)) {
        // `release` both closes the pool and unregisters the connection from the
        // manager. `close` only ends the pool, so `manager.has()` would still
        // report true, leaking entries.
        await db.manager.release(name)
      }
    }
  }

  async migrate(scope: ActiveTenantScope, opts: MigrateOptions): Promise<MigrateResult> {
    const tenant = scope.tenant
    // Self-connect (bypassing the SOFT cap) so migrate() works regardless of
    // whether the caller pre-connected. An operational migration must never be
    // refused by request-path backpressure. The absolute ceiling still applies:
    // migrate cannot exhaust the database either.
    await this.connect(scope, { bypassSoftCap: true })
    return runTenantMigrations(this.connectionName(tenant.id), opts)
  }

  /**
   * Build this tenant's Lucid connection config from the template connection's
   * config. Called once, when the connection is first registered.
   */
  protected abstract buildTenantConfig(template: any, tenant: TenantModelContract): any

  /**
   * The cached-connection identity seal: throw (via `assertCachedConnectionIdentity`)
   * if the connection already registered under `name` is not pinned to THIS
   * tenant's storage. Called on the cached-connection fast path of `connect()`
   * before the cached client is served.
   */
  protected abstract verifyCachedConnection(
    tenant: TenantModelContract,
    cachedConfig: unknown,
    name: string
  ): void

  abstract provision(scope: ActiveTenantScope): Promise<void>
  abstract destroy(tenant: TenantModelContract, opts?: DestroyOptions): Promise<void>
  abstract reset(scope: ActiveTenantScope): Promise<void>
  abstract tableLocation(tenant: TenantModelContract): TableLocation
}
