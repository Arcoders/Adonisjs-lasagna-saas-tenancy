import type { Database } from '@adonisjs/lucid/database'
import { getConfig } from '../../config.js'
import type { TenantModelContract } from '../../types/contracts.js'
import type { ActiveTenantScope } from '../../types/scope.js'
import { ISOLATION_CONTRACT_VERSION } from '../driver.js'
import type { DriverProtection } from '../driver.js'
import type {
  DestroyOptions,
  IsolationDriverName,
  MigrateOptions,
  MigrateResult,
  ProvisionableDriver,
  TableLocation,
} from '../driver.js'
import { assertSafeIdentifier } from '../../sdk/guarded_identifier.js'
import { assertTenantConnectionEstablished } from './connection_established.js'
import { assertIsolationVerified } from './isolation_verification_gate.js'
import { runTenantMigrations } from './tenant_migration_runner.js'
import { type EngineCatalog, SQLITE_NO_CATALOG } from '../engine_catalog.js'

/**
 * Lazily resolve `db` to keep the Lucid runtime out of unit tests that only
 * exercise pure helpers. Mirrors the `lucid()` helper from the other drivers.
 */
async function lucid() {
  const [{ default: db }, { default: app }, { MigrationRunner }] = await Promise.all([
    import('@adonisjs/lucid/services/db'),
    import('@adonisjs/core/services/app'),
    import('@adonisjs/lucid/migration'),
  ])
  return { db, app, MigrationRunner }
}

/**
 * Testing-only isolation driver: each tenant gets its own in-memory SQLite
 * database. Provisioning is a no-op at the storage layer (SQLite creates the
 * DB on first connect); destroy releases the Lucid connection so the OS
 * reclaims the in-memory pages.
 *
 * Limitations (intentional, this is a TEST driver):
 *   - No backup/restore. The `tenant:backup` command will refuse to run when
 *     this driver is active.
 *   - No read replicas.
 *   - No persistence across process restarts.
 *   - SQLite SQL dialect ≠ PostgreSQL, so schema features (CTEs in DML, JSONB,
 *     RETURNING semantics) may behave differently. Use this driver for fast
 *     unit/integration suites; rely on the PG drivers for production parity.
 *
 * Requires `better-sqlite3` to be installed (declared as an optional peer
 * dependency). The driver lazy-imports it via Lucid; a missing dep surfaces
 * as a clear "client not installed" error from Lucid itself.
 */
export default class SqliteMemoryDriver implements ProvisionableDriver {
  readonly name: IsolationDriverName = 'sqlite-memory'

  /**
   * ISO-05's answer for the test driver, which is `none` three times WITH a reason each, and the
   * reason is the point. A driver with no engine behind it used to be skipped by a condition somebody
   * wrote at a call site; here it says what it is, so `16-health-doctor.md`'s HLT-04 can list every
   * plane whose protection is `none` and a host running tests against it is told rather than left to
   * infer. `11-config-boot.md`'s CFG-05 removed the environment branch that gave the deliberate
   * posture and the forgotten one the same running system: naming this driver IS the choice.
   */
  /**
   * ISO-06's catalog answer, declared as a STATIC and read by the instance member.
   *
   * The static exists so `DRIVER_CATALOG` can be a `Record` over `ISOLATION_DRIVERS` assembled from
   * the drivers' OWN declarations without constructing one: every built-in factory takes a config,
   * and a record built at module load has none. Writing the four answers into the record instead
   * would make it "a second statement of what a driver already declares", which ISO-06 says in
   * those words it must never become. One declaration, two readers.
   */
  static readonly catalog: EngineCatalog = SQLITE_NO_CATALOG

  readonly catalog: EngineCatalog = SqliteMemoryDriver.catalog

  readonly protection: DriverProtection = {
    tenant: {
      backstop: 'none',
      reason: 'sqlite-memory is a test driver with no engine-level row security to apply.',
    },
    backoffice: {
      backstop: 'none',
      reason: 'sqlite-memory is a test driver with no engine-level row security to apply.',
    },
    central: {
      backstop: 'none',
      reason:
        "the central plane holds the deployment's own relations and no per-tenant rows, and this " +
        'driver has no engine-level row security either way.',
    },
  }
  readonly contractVersion = ISOLATION_CONTRACT_VERSION

  connectionName(tenantId: string): string {
    assertSafeIdentifier(tenantId, 'tenant id')
    return `${getConfig().tenantConnectionNamePrefix}${tenantId}`
  }

  /** Fail closed with a typed error if this tenant's connection was never
   *  established, matching the PG drivers (sqlite-memory also owns a per-tenant
   *  connection). Single-sourced in `assertTenantConnectionEstablished`.
   *
   *  `draining: false` is a fact and not a default: this driver owns no `ConnectionLru`, so no
   *  eviction ever releases one of its connections and none of them can be mid-drain. */
  assertConnected(tenantId: string, db: Database): void {
    assertTenantConnectionEstablished(tenantId, this.connectionName(tenantId), db, {
      draining: false,
    })
  }

  tableLocation(tenant: TenantModelContract): TableLocation {
    // The in-memory database selected by the connection IS the namespace; there
    // is no schema or database to qualify. connectionName() asserts the id.
    return {
      kind: 'connection',
      connectionName: this.connectionName(tenant.id),
    }
  }

  async provision(scope: ActiveTenantScope): Promise<void> {
    // Touch the connection so the in-memory DB is created and registered.
    await this.connect(scope)
  }

  async destroy(tenant: TenantModelContract, opts: DestroyOptions = {}): Promise<void> {
    await this.disconnect(tenant)
    // `keepData` is meaningless for in-memory storage. Releasing the
    // connection drops the data either way. We honor the flag for API
    // symmetry with the PG drivers but log nothing.
    void opts
  }

  async reset(scope: ActiveTenantScope): Promise<void> {
    await this.disconnect(scope.tenant)
    await this.connect(scope)
  }

  async connect(scope: ActiveTenantScope, _opts: { bypassSoftCap?: boolean } = {}) {
    // The same gate as every other driver, so rule 10 of `check-rls-probe-choke.mjs` can require it
    // of every `connect` rather than of a list somebody maintains. It costs this driver nothing: a
    // host that boots sol arms the gate and a bare test does not, and this driver has no server for
    // a catalog probe to read anyway.
    await assertIsolationVerified()
    const tenant = scope.tenant
    const { db } = await lucid()
    const name = this.connectionName(tenant.id)

    if (db.manager.has(name)) {
      // No identity seal here (unlike schema-pg/database-pg): the connection name,
      // derived from the validated tenant id, IS the whole identity. There is no
      // shared searchPath or database field a stale registration could re-point at
      // another tenant, and the in-memory database is bound to this connection
      // alone. A name collision is impossible for distinct valid tenant ids.
      return db.connection(name)
    }

    db.manager.add(name, {
      client: 'better-sqlite3',
      connection: {
        filename: ':memory:',
      },
      useNullAsDefault: true,
    } as any)

    return db.connection(name)
  }

  async disconnect(tenant: TenantModelContract): Promise<void> {
    const { db } = await lucid()
    const name = this.connectionName(tenant.id)
    if (db.manager.has(name)) {
      await db.manager.release(name)
    }
  }

  async migrate(scope: ActiveTenantScope, opts: MigrateOptions): Promise<MigrateResult> {
    // Ensure the connection exists before the runner asks for it.
    await this.connect(scope)
    return runTenantMigrations(this.connectionName(scope.tenant.id), opts)
  }
}
