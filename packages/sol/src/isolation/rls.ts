import { PLANE_ROW_SCOPE } from './plane_row_scope.js'
// Declared in a module of its own since ISO-05, because ISO-09's published `GucSetter` names it too
// and the shape used to exist twice under two names. See `row_scope_runner.ts`. It is IMPORTED and not
// re-exported from here: `/isolation`'s barrel already publishes it from its own module, and a second
// `export *` line offering the same name is the ambiguity node resolves by dropping the binding,
// which neither tsc nor api-extractor reports.
import type { RlsQueryRunner } from './row_scope_runner.js'

/**
 * PostgreSQL Row-Level Security (RLS) helpers for the `rowscope-pg` driver.
 *
 * `withTenantScope` injects `WHERE tenant_id = ?`, but a hand-written top-level
 * `orWhere` can compose a query the mixin cannot retroactively group, leaking
 * another tenant's rows (see docs/guides/data-isolation/rowscope-pg.md). RLS closes
 * that gap at the database: a policy keyed on a per-transaction setting is
 * enforced for EVERY query, regardless of how it is written.
 *
 * The contract is:
 *   1. Run the `enable_rls_tenant_isolation` migration so each scoped table has
 *      a fail-closed policy:
 *      `USING (tenant_id::text = nullif(current_setting('app.tenant_id', true), ''))`.
 *   2. At the start of each tenant request/job, set that setting on the
 *      connection that will run the queries. `setTenantRlsGuc()` does this.
 *   3. Because the setting is transaction-local, the queries must run on the
 *      SAME transaction. `withTenantRls()` opens one and hands you the `trx`.
 *
 * When the setting is unset (NULL) or reset to '' after a prior transaction on
 * a reused pooled connection, the `nullif(...)` makes the predicate NULL and it
 * matches no rows: a forgotten scope returns nothing instead of leaking. That
 * is the safe failure mode and the whole point of RLS here.
 */

/**
 * Default per-transaction setting the RLS policy reads, read from ISO-09's record.
 *
 * It keeps its literal type because {@link PLANE_ROW_SCOPE} is `as const`, so the published golden
 * still prints `"app.tenant_id"` and this is a change of provenance rather than of surface.
 */
export const DEFAULT_RLS_GUC = PLANE_ROW_SCOPE.tenant.guc

/**
 * The shared plane's own setting, which is the one ISO-09 was written about.
 *
 * Before this line it existed in exactly one place in the whole corpus, as the literal
 * `app.backoffice_tenant_id` inside a migration stub, and nothing in the package ever set it. A host
 * that applied the `rls-backoffice` bundle therefore got a policy reading an unset setting, which
 * makes `nullif(current_setting(..., true), '')` NULL, which matches no rows: every backoffice read
 * returned zero rows, fail-closed and silent, and no type, no boot check and no spec could tell that
 * state from an empty table. ISO-09's altitude field names it as "the question nobody asked about the
 * second one, which is whether anything sets what the policy reads".
 *
 * THESE TWO CONSTS ARE NOW READS OF ISO-09'S RECORD AND THAT PARAGRAPH IS DISCHARGED. Until ISO-05
 * landed, this block said that the day the record arrived "these two lines read from it rather than
 * declaring it", and `isolation/plane_row_scope.ts` is that record. The statement the invariant makes
 * is that a plane's setting, its setter and its migration are ONE declaration, so what is left here
 * is two published names pointing at it, which is what ISO-09 calls them: "published names reading
 * from that record". Neither one is the declaration any more, and a third spelling of either setting
 * anywhere in this package is what `guard.rls_guc_name` and ISO-10's stub scan exist to refuse.
 */
export const DEFAULT_BACKOFFICE_RLS_GUC = PLANE_ROW_SCOPE.backoffice.guc

/** Anything that can open a transaction: a Lucid `Database` or `QueryClient`. */
export interface RlsTransactor {
  transaction<R>(callback: (trx: RlsQueryRunner) => Promise<R>): Promise<R>
}

export interface SetTenantRlsGucOptions {
  /**
   * Override the setting name. Defaults to `app.tenant_id`. MUST match the
   * `current_setting(...)` name in your RLS policy migration. A mismatch makes
   * the policy read an unset setting and fail closed (every query returns zero
   * rows) with no error.
   */
  gucName?: string | undefined
}

/**
 * Set the `app.tenant_id` setting on `runner` so an RLS policy can enforce
 * tenant isolation. All three arguments are bound parameters of `set_config()`,
 * so neither the tenant id nor the setting name can break out of SQL; the
 * identifier check is defense in depth so a malformed id never becomes the
 * policy predicate.
 *
 * Prefer `withTenantRls()` unless you already hold the transaction the scoped
 * queries will run on.
 */
export async function setTenantRlsGuc(
  runner: RlsQueryRunner,
  tenantId: string,
  options: SetTenantRlsGucOptions = {}
): Promise<void> {
  await PLANE_ROW_SCOPE.tenant.set(runner, tenantId, options.gucName ?? DEFAULT_RLS_GUC)
}

export interface WithTenantRlsOptions {
  /** Lucid connection name. Omit to use the default connection. */
  connectionName?: string
  /** Override the setting name. Defaults to `app.tenant_id`. */
  gucName?: string
  /**
   * Advanced/testing: supply a transaction-capable client (anything with
   * `.transaction(cb)`). Defaults to the Lucid `db` service: the named
   * connection, or the default one when `connectionName` is omitted.
   */
  transactor?: RlsTransactor
}

async function defaultTransactor(connectionName?: string): Promise<RlsTransactor> {
  const { default: db } = await import('@adonisjs/lucid/services/db')
  return (connectionName ? db.connection(connectionName) : db) as unknown as RlsTransactor
}

/**
 * Run `fn` inside a transaction with `app.tenant_id` set for that transaction,
 * so a PostgreSQL RLS policy enforces tenant isolation for every query that
 * runs on the provided `trx`, regardless of query shape.
 *
 * IMPORTANT: pass `trx` to every tenant-scoped query inside `fn` (e.g.
 * `model.useTransaction(trx)`, or a raw `trx.from(...)` builder). A query that
 * ignores `trx` runs on a different pooled connection where the setting is not
 * set, so RLS (fail-closed) returns zero rows for it: no leak, but no data
 * either. This is the deliberate trade for shape-independent isolation.
 *
 * `withTenantRls` only sets the database setting; it does NOT open a
 * `tenancy.run()` scope. A `withTenantScope` model used inside the callback
 * therefore still needs an active tenant scope (the HTTP guard / `tenancy.run`)
 * or an `unscoped()` wrapper, or its strict-scope guard throws before RLS runs.
 *
 * @example
 * ```ts
 *   // RLS scopes this to the active tenant even though the orWhere is
 *   // ungrouped: the database policy enforces it, not the query.
 *   await withTenantRls(tenant.id, (trx) =>
 *     trx.from('posts').where('a', 1).orWhere('featured', true)
 *   )
 * ```
 */
export async function withTenantRls<T>(
  tenantId: string,
  fn: (trx: RlsQueryRunner) => T | Promise<T>,
  options: WithTenantRlsOptions = {}
): Promise<T> {
  const transactor = options.transactor ?? (await defaultTransactor(options.connectionName))
  return transactor.transaction(async (trx) => {
    await setTenantRlsGuc(trx, tenantId, { gucName: options.gucName })
    return fn(trx)
  })
}
