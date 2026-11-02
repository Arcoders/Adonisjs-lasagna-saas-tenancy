import { DEFAULT_BACKOFFICE_RLS_GUC } from './rls.js'
import { mintRowScopeBound } from './unpublished/row_scope_bound.js'
import { setRowScopeGuc } from './unpublished/row_scope_guc.js'
import type { RowScopeBound } from '../types/row_scope.js'
import type { ActiveTenantScope } from '../types/scope.js'

/**
 * What a caller may override on {@link withBackofficeRls}, which is one thing and deliberately not
 * two: the setting's name. There is no option for the client and none for the connection, because a
 * caller who could choose either could choose one the setting was never set on, which the engine
 * answers with zero rows and no error.
 */
export interface WithBackofficeRlsOptions {
  /**
   * Override the setting name. Defaults to {@link DEFAULT_BACKOFFICE_RLS_GUC}, and it must match the
   * `current_setting(...)` name in the applied backoffice policy, which ISO-10 renders from the same
   * declaration rather than repeating it. A mismatch makes the policy read an unset setting and
   * return zero rows with no error, which is the failure ISO-09's catalog guard exists to end and
   * which ISO-08 gives that guard the projection for.
   */
  gucName?: string | undefined
}

/**
 * ISO-09's setter for the shared plane: open the scope's own transaction against the backoffice
 * connection, set the setting the policy reads, and hand `fn` the brand that says so.
 *
 * This is the function `06-isolation.md` section 4 puts in ISO-02's change rather than after it,
 * "because the brand is what `forTenant` requires on a row-scope plane and landing them apart means
 * `forTenant` exists for a wave with no way to say the precondition was established". Read the
 * arrangement in this order: the transaction comes from SCP-04's mint, so its connection is the one
 * the plane lives on and no caller chose it; the setting is set on that transaction and nowhere else,
 * so it is transaction-local and dies with the commit; and the brand names that transaction, so
 * `forTenant` builds its query against the client the setting was set on rather than against whatever
 * the pool hands out next.
 *
 * ```ts
 *   await withBackofficeRls(scope, async (bound) => {
 *     const open = await Invoice.forTenant(scope, bound).where('status', 'open')
 *   })
 * ```
 *
 * IT IS A FILE OF ITS OWN AND `rls.ts` IS WHERE IT WOULD HAVE GONE, which is worth one sentence
 * because the two are siblings in every other way. `rls.ts` is carried from the frozen tree and its
 * one `.transaction(` call is DEBT, declared in `raw-transaction.debt.json` and owed to ISO-11: it
 * opens its own transaction on the tenant plane and takes a tenant id rather than a scope. This
 * function is the opposite of that row, the sanctioned route the invariant predicted, and
 * `check-no-raw-transaction.mjs` keys its ledger by file and subject, so sharing a file would have
 * put one judgement on two calls that deserve opposite ones. The scan's own docblock says the ledger
 * is where the judgement lives; this split is what lets each judgement be true.
 *
 * WHAT IT DOES NOT ESTABLISH, which is ISO-09's own words and the reason the integration spec exists.
 * A setter written `async () => {}` satisfies every type here and mints the same brand, and the
 * policy then reads an unset setting and returns zero rows. Nothing in a type can see that. What sees
 * it is `row_scope_bound.spec.ts`'s no-op mutant, which asserts the statement was issued with this
 * plane's setting name and this tenant's id, and, against a real PostgreSQL with the policy applied,
 * the fault-injection spec that lands in this wave with ISO-13.
 *
 * IT TAKES THE SCOPE AND NOT A TENANT ID, unlike its carried sibling. A string is a thing any caller
 * can write and a scope is not, which is LIF-02's whole subject; the reason the carried one still
 * takes a string is that its callers are the `rowscope-pg` paths that predate the brand, and the day
 * they move that signature narrows too. Writing a second loose door here, in the same change that
 * closes twenty-two statics, would have been the new code arriving with the old habit.
 */
export async function withBackofficeRls<T>(
  scope: ActiveTenantScope,
  fn: (bound: RowScopeBound<'backoffice'>) => T | Promise<T>,
  options: WithBackofficeRlsOptions = {}
): Promise<T> {
  const guc = options.gucName ?? DEFAULT_BACKOFFICE_RLS_GUC
  return scope.transaction('backoffice', async (trx) => {
    await setRowScopeGuc(trx, 'backoffice', scope.tenantId, guc)
    return fn(mintRowScopeBound('backoffice', scope.tenantId, trx))
  })
}
