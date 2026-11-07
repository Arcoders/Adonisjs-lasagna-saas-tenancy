import { getConfig } from '../../config.js'
import type { TenantModelContract } from '../../types/contracts.js'
import type { ActiveTenantScope } from '../../types/scope.js'
import { ISOLATION_CONTRACT_VERSION } from '../driver.js'
import type { DriverProtection } from '../driver.js'
import { deriveScopedRelations } from './derive_protected_relations.js'
import { registeredModels } from '../../models/registry.js'
import IsolationConfigException from '../../exceptions/unpublished/isolation_config_exception.js'
import { assertIsolationVerified } from './isolation_verification_gate.js'
import type {
  DestroyOptions,
  IsolationDriver,
  IsolationDriverName,
  MigrateOptions,
  MigrateResult,
  TableLocation,
} from '../driver.js'
import { assertSafeIdentifier } from '../../sdk/guarded_identifier.js'
import { DEFAULT_RLS_GUC } from '../rls.js'
import { type EngineCatalog, PG_CATALOG } from '../engine_catalog.js'

/** What this driver needs of Lucid: a named connection it can build a query on. */
interface RowScopeLucid {
  db: { connection(name: string): any }
}

async function defaultLucid(): Promise<RowScopeLucid> {
  const { default: db } = await import('@adonisjs/lucid/services/db')
  return { db } as RowScopeLucid
}

let lucid: () => Promise<RowScopeLucid> = defaultLucid

/**
 * Test-only: replace the Lucid service this driver resolves, or restore it with no argument.
 *
 * IT EXISTS BECAUSE A MUTANT SURVIVED, which is the only reason worth adding a seam for. ISO-05 made
 * `destroy()` read the DERIVED set rather than a configured table list, and the campaign's M26, a
 * filter that empties that subject, was killed only by `tsc` and for the wrong reason: nothing in the
 * suite could reach `destroy`'s body at all, because the body resolves the real Lucid service and a
 * unit run has none. So teardown, which is the path that DELETES a tenant's rows, had its subject
 * witnessed and its use of that subject not.
 *
 * It is a module-level binding rather than a constructor argument, because the constructor is called
 * by `BUILT_IN_ISOLATION_DRIVERS` from config and widening it would put a test concern in the
 * factory's signature. It sits in `unpublished/` where the driver does, so it is not published API,
 * which is the condition `models/unpublished/model_registry_seam.ts` records for the same pattern.
 */
export function __setRowScopeLucidForTests(fn?: () => Promise<RowScopeLucid>): void {
  lucid = fn ?? defaultLucid
}

/**
 * Single-database row-scoping isolation. All tenants share one database and
 * one schema; per-tenant separation is enforced at query time by adding a
 * `WHERE tenant_id = ?` predicate. Use the `withTenantScope()` model mixin
 * to apply that predicate automatically.
 *
 * Trade-offs vs schema-pg / database-pg:
 *   - Cheapest provisioning: nothing happens at tenant create time.
 *   - Lower OS-level isolation; a missing scope leaks across tenants.
 *   - Migrations are central: `migrate()` is a no-op here.
 *
 * `destroy()` and `reset()` walk the relations ISO-05 DERIVES from the registered models and run
 * `DELETE FROM <relation> WHERE <column> = ?` per relation. Until ISO-05 they walked the
 * `isolation.rowScopeTables` configuration array and a relation left off it was untouched, so
 * opting in was a per-table decision somebody had to remember; now a per-tenant model is in the
 * subject by declaring its plane, and an empty derived set is a refusal rather than a silent
 * success. See `destroy()` for why teardown reads the unfiltered set.
 */
export default class RowScopePgDriver implements IsolationDriver {
  readonly name: IsolationDriverName = 'rowscope-pg'

  /**
   * ISO-05's answer for this driver, and the cell that matters most in the whole record.
   *
   * Under `rowscope-pg` there is NO schema wall under the tenant plane at all:
   * `core-06-tenancy-and-connections.md` finding 14 says it in those words, that the tenant boundary
   * here is a query-shape convention with no structural backstop unless the operator separately
   * enables row security. So this plane answers `row-scope`, its `PLANE_ROW_SCOPE` entry is the
   * boundary rather than defence in depth, and that entry is `declinable: false` because a host
   * cannot decline the only wall it has. ISO-05's fourth mutant is this cell: with the tenant plane
   * written `schema` for every driver, a per-tenant model with no policy boots green here.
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
  static readonly catalog: EngineCatalog = PG_CATALOG

  readonly catalog: EngineCatalog = RowScopePgDriver.catalog

  readonly protection: DriverProtection = {
    tenant: { backstop: 'row-scope' },
    // Every PostgreSQL driver answers the same for the shared plane, and ISO-05 says why: it is one
    // schema for every tenant under all three, so its wall is the row policy alone. The report the
    // cross-tenant review validated wrote this cell as "Schema + RLS" and "Database + RLS", which
    // describes two layers where there is one.
    backoffice: { backstop: 'row-scope' },
    central: {
      backstop: 'none',
      reason:
        "the central plane holds the deployment's own relations, the tenants registry among them, " +
        'and no per-tenant rows, so there is nothing here for a per-tenant backstop to separate.',
    },
  }
  readonly contractVersion = ISOLATION_CONTRACT_VERSION
  readonly #centralConnectionName: string
  readonly #scopeColumn: string

  constructor(
    opts: {
      centralConnectionName?: string
      scopeColumn?: string
    } = {}
  ) {
    // rowscope-pg has no per-tenant connection: every tenant shares the
    // central connection. Fall back to the configured centralConnectionName
    // rather than a literal. The provider wires it from config at boot, and
    // getConfig() is always available by the time this driver is constructed
    // (boot runs setConfig() first; tests seed it via setupTestConfig()).
    this.#centralConnectionName = opts.centralConnectionName ?? getConfig().centralConnectionName
    this.#scopeColumn = opts.scopeColumn ?? 'tenant_id'
    // Validate config-time input once at construction so a typo blows up at boot rather than at the
    // first DELETE under load. The table list that used to be validated here is gone: ISO-05 derives
    // the relations from the registered models instead, and `relationOf` in
    // `derive_protected_relations.ts` holds each derived name to the same identifier check, so the
    // guarantee moved with the subject rather than being dropped with the configuration field.
    assertSafeIdentifier(this.#scopeColumn, 'rowScopeColumn')
  }

  connectionName(_tenantId: string): string {
    // All tenants share the same physical connection.
    return this.#centralConnectionName
  }

  tableLocation(tenant: TenantModelContract): TableLocation {
    // rowscope-pg has NO per-tenant namespace: placement is the shared
    // connection, the scope column, and the RLS predicate metadata. There is no
    // schema/database to qualify, and reporting one would be the exact cross-tenant leak
    // this seam exists to prevent. connectionName() returns the shared central
    // name WITHOUT asserting the id, so assert defensively here so a malformed
    // id never travels inside a placement value (logs, DDL builders, hooks).
    assertSafeIdentifier(tenant.id, 'tenant id')
    // IT READS THE DRIVER'S OWN DECLARATION AND NOT A CONFIGURATION FLAG, which is ISO-05 reaching
    // the second of the two fields it deletes. This used to be `isolation.rowScopeRls ?? false`, an
    // operator's claim that the policies were installed, and the `?? false` made an unset flag and a
    // deliberate "no" the same answer. Under this driver the tenant plane's `protection` is
    // `row-scope` and nothing a host configures changes that, because the row predicate is the whole
    // boundary here. So the DECLARED posture is what this accessor reports, which is all a
    // synchronous, IO-free accessor can honestly report: whether the migration that creates the
    // policies has actually been applied is a ledger read, and it is boot's question rather than this
    // method's. Boot refuses when the answer is wrong, so a caller holding a placement value is
    // already past that check.
    const rls = this.protection.tenant.backstop === 'row-scope'
    const base = {
      kind: 'rowscope' as const,
      scopeColumn: this.#scopeColumn,
      rls,
      connectionName: this.connectionName(tenant.id),
    }
    // rlsGuc is present if and only if rls is on. The rowscope central
    // migration creates the policy keyed on this GUC; the accessor only reports
    // which setting that policy reads.
    return rls ? { ...base, rlsGuc: DEFAULT_RLS_GUC } : base
  }

  /**
   * Delete this tenant's rows from every relation ISO-05 derives, or refuse.
   *
   * THE SUBJECT IS DERIVED AND THE CONFIGURED LIST IS GONE, which is ISO-05 reaching the one reader
   * of `isolation.rowScopeTables` that the invariant's own block does not mention. The array had two
   * readers: the RLS probe, which ISO-05 is about, and this method, which walks the same names to
   * issue `DELETE FROM <relation> WHERE <column> = ?`. Removing the array for one reader and leaving
   * the other on it would have been the axis declared twice that this invariant exists to delete, so
   * both read the derivation.
   *
   * IT READS THE UNFILTERED SET AND NOT THE PROTECTED ONE, which is the distinction worth being
   * careful about. `deriveProtectedRelations` narrows to the planes whose `installedBy` migration the
   * host has applied, because a relation with no policy is what the probe is looking for. Teardown
   * must not be narrowed that way: whether the host armed row-level security has nothing to do with
   * whether a destroyed tenant's rows exist, and filtering here would mean a host that never applied
   * the migration silently retains every destroyed tenant's data. That is a retention fault rather
   * than an isolation one, and under `compliance` it is the more expensive of the two.
   *
   * AN EMPTY DERIVED SET REFUSES, and that is a posture change the user took on 2026-11-02 rather
   * than a consequence of the rewrite. The line this replaces was `if (this.#scopedTables.length ===
   * 0) return`, so an unconfigured host destroyed a tenant, reported success, and kept every row: the
   * absence of a list MEANT "this tenant has no rows", which is the R6 shape folded into a successful
   * return. The two states are now distinguishable. A host whose process has registered no per-tenant
   * model gets a refusal naming the tenant, and a host that genuinely has no per-tenant relation
   * under this driver is a multitenancy deployment with no tenant data, which `rowscope-pg` is the
   * one driver that cannot be.
   */
  async destroy(tenant: TenantModelContract, opts: DestroyOptions = {}): Promise<void> {
    if (opts.keepData) return
    // Defense in depth: even though tenant.id will be passed as a parameter
    // (Lucid binds it), reject obviously malformed ids so they never reach
    // the database in any context (logs, hooks, etc.).
    assertSafeIdentifier(tenant.id, 'tenant id')
    const relations = deriveScopedRelations(registeredModels(), this.protection, this.#scopeColumn)
    if (relations.length === 0) {
      throw new IsolationConfigException(
        `Refusing to destroy tenant "${tenant.id}": under rowscope-pg every tenant's rows live in ` +
          `shared relations, and sol derived NONE from the registered models, so this call would ` +
          `report success having deleted nothing and the tenant's data would stay in the shared ` +
          `tables. Register the per-tenant models with registerModel() in a file this process ` +
          `imports. Until ISO-05 this method took isolation.rowScopeTables and returned silently ` +
          `when it was empty, which is the state that made deletion and retention the same result.`
      )
    }
    const { db } = await lucid()
    const client = db.connection(this.#centralConnectionName)
    for (const relation of relations) {
      await client.from(relation.relation).where(relation.tenantColumn, tenant.id).delete()
    }
  }

  async reset(scope: ActiveTenantScope): Promise<void> {
    // Reset == destroy under row-scoping. There's nothing to "recreate"
    // because tables live in the shared schema.
    await this.destroy(scope.tenant)
  }

  async connect(_scope: ActiveTenantScope, _opts: { bypassSoftCap?: boolean } = {}) {
    // The same gate as every other driver, and this driver is the one that needs it most: it hands
    // back the SHARED central connection, so what separates one tenant's rows from another's is
    // entirely the row-security policies ISO-05 and ISO-06 verify. A read served here before that
    // verification is a read with no mechanism behind it at all.
    await assertIsolationVerified()
    const { db } = await lucid()
    return db.connection(this.#centralConnectionName)
  }

  async disconnect(_tenant: TenantModelContract): Promise<void> {
    // The central connection is shared and managed elsewhere; never close
    // it on a per-tenant disconnect.
  }

  async migrate(_scope: ActiveTenantScope, _opts: MigrateOptions): Promise<MigrateResult> {
    // Migrations are central under row-scoping. Apps run them once via
    // their normal `node ace migration:run`.
    return { executed: 0, noop: true }
  }

  /**
   * Read the scoped column name (used by `withTenantScope` so the mixin
   * matches the driver's column convention).
   */
  get scopeColumn(): string {
    return this.#scopeColumn
  }
}

/**
 * Convenience: read the configured row-scope column from the global
 * multitenancy config without having to resolve the driver instance.
 * Used by `withTenantScope` when the mixin is loaded before the driver.
 */
export function configuredScopeColumn(): string {
  return getConfig().isolation?.rowScopeColumn ?? 'tenant_id'
}
