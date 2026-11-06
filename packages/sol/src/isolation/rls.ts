import { PLANE_ROW_SCOPE } from './plane_row_scope.js'
import { tenancy } from '../tenancy.js'
import { withScopedTenantRls } from './unpublished/scoped_tenant_rls.js'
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
  // THE TRANSACTION IS SCOPE-MINTED WHEN THERE IS A SCOPE TO MINT FROM, added 2026-11-05 for
  // finding 20 of the round of 2026-11-04, and the finding is that this function's own docblock
  // documented a spelling SCP-04 refuses. It said, and still says, to pass `trx` to every
  // tenant-scoped query inside `fn`, naming `model.useTransaction(trx)`; the transaction below is a
  // plain `db.transaction()`, so it carries no minting scope and SCP-04 answers `unbranded-client`.
  //
  // THE REPAIR OF FINDING 8 IS WHAT MADE THAT VISIBLE, which is worth recording because it looks
  // like a regression and is the opposite. Until that repair `useTransaction` escaped SCP-04's
  // compare entirely, so the documented spelling worked BY ACCIDENT: the control simply never ran on
  // that route. Putting the compare at statement time, where the client the builder actually holds is
  // knowable, turned a silent gap into a 500 on sol's own published advice. The ledger row for this
  // call site says ISO-11's `RlsBoundTransaction` lands in wave 4 and it is not in the tree, so the
  // behavioural consequence for host code was in no ledger at all.
  //
  // So the documented spelling is made CORRECT rather than the control relaxed: with a tenant scope
  // active for this same tenant, the transaction comes from `scope.transaction('tenant', fn)`, which
  // is the same shape `withBackofficeRls` beside it already has, and the client handed to `fn` is
  // branded, so `useTransaction(trx)` and `Model.query({ client: trx })` both pass by construction.
  // That is the slice of ISO-11 the ledger row describes, without inventing `RlsBoundTransaction`.
  //
  // WHEN IT FALLS THROUGH, and why each case is right. No active scope: there is nothing to mint
  // from, which is the carried `rowscope-pg` path this function was written for, and SCP-04 has
  // nothing to compare against either. A scope for a DIFFERENT tenant: deliberately not minted from,
  // because minting tenant A's transaction out of tenant B's scope is the confusion the compare
  // exists to catch, and falling through leaves an unbranded client that SCP-04 refuses at the first
  // statement with a message naming both tenants. A caller-supplied `transactor`: honoured, because
  // that argument exists so a caller can say which transactor to use and overriding it here would
  // make the option a suggestion.
  // THE MINT LIVES IN `unpublished/scoped_tenant_rls.ts` AND NOT HERE, which is the raw-transaction
  // ledger's own prescription: it keys by file and subject, and the row for `row_scope.ts` says that
  // one row cannot carry two opposite judgements, which is why the shared plane's sanctioned call
  // already sits apart from this file. The call below this branch is real debt owed to ISO-11; the
  // one that branch delegates to is the sanctioned mint. Keeping them in one file would have put both
  // judgements under one ledger row, which is the state that row exists to prevent.
  const active = tenancy.currentScope()

  // `active !== undefined` BEFORE the tenant compare, which is finding 18 of the round of
  // 2026-11-05. The condition was `active?.tenantId === tenantId`, and that folds two different
  // states together: with no scope open `active?.tenantId` is `undefined`, so a caller whose own
  // `tenantId` was also `undefined` at runtime compared EQUAL, entered this branch with `active`
  // undefined, and `withScopedTenantRls` dereferenced it. A host reading the tenant from untyped
  // input (`request.input('tenant')`) in a worker with no scope open therefore got
  // `TypeError: Cannot read properties of undefined` out of an unpublished module, where before
  // this branch existed it got sol's own typed refusal from `assertSafeIdentifier` naming the bad
  // id. It is this bundle's own R6 shape, an absence carried in the same representation as an
  // answer, so the absence is tested on its own.
  const sameTenantScope = active !== undefined && active.tenantId === tenantId

  // AND A NAMED CONNECTION IS A REFUSAL RATHER THAN A SILENT REDIRECT, which is finding 14. This
  // branch mints through `scope.transaction`, which asks the DRIVER which connection the tenant is
  // on and takes none from the caller, so `options.connectionName` had nowhere to go and was
  // dropped: a host naming a read replica got the plane's connection instead, with no warning and
  // no event, and the option's own published doc still said "Omit to use the default connection".
  // Falling through to the carried path to honour it is not the answer either, because that path
  // opens a transaction SCP-04 cannot recognise, which is the 500 finding 20 exists to have fixed.
  // So the two requests are reported as disagreeing, because they do: inside a scope for this
  // tenant sol already knows the connection, and a different one may not even carry the policy this
  // function sets a setting for. A refusal naming both is worth more than either silent choice.
  // IT IS TESTED ON THE ROUTE THAT WOULD DROP IT AND NOT ON THE SCOPE ALONE, which is finding 10 of
  // the round of 2026-11-06. The condition was `sameTenantScope && connectionName !== undefined`,
  // tested ABOVE the `transactor` branch, so the refusal fired on a call that was never going to take
  // the scoped mint: a caller passing `transactor` AND `connectionName` was refused by a message whose
  // own last clause recommends "pass your own transactor opened on that connection", which is exactly
  // what they had done. A control that refuses the remedy it prescribes is worse than no control, and
  // it broke a shape that worked before this branch existed, because the carried path honours both
  // options together. So the two requests are only in conflict when sol would mint the transaction
  // itself, and that is what `wouldMintFromScope` says.
  const wouldMintFromScope = options.transactor === undefined && sameTenantScope

  if (wouldMintFromScope && options.connectionName !== undefined) {
    throw new Error(
      `@adonisjs-lasagna/sol: withTenantRls was given connectionName ` +
        `"${options.connectionName}" while a scope for tenant ${tenantId} is active. The scoped ` +
        `route mints its transaction through scope.transaction, which asks the isolation driver ` +
        `which connection this tenant is on, so a caller-named connection cannot be honoured ` +
        `there and silently using the driver's would run this tenant's RLS against a connection ` +
        `you did not ask for. Drop connectionName to use the scope, or pass your own transactor ` +
        `opened on that connection if you mean to leave the scope's.`
    )
  }

  if (wouldMintFromScope) {
    return withScopedTenantRls(active, options.gucName ?? DEFAULT_RLS_GUC, fn)
  }

  const transactor = options.transactor ?? (await defaultTransactor(options.connectionName))
  return transactor.transaction(async (trx) => {
    await setTenantRlsGuc(trx, tenantId, { gucName: options.gucName })
    return fn(trx)
  })
}
