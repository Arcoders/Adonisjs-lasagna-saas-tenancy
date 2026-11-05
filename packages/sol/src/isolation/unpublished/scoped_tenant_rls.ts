import type { ActiveTenantScope, ScopedTransaction } from '../../types/scope.js'
import type { RlsQueryRunner } from '../row_scope_runner.js'
import { PLANE_ROW_SCOPE } from '../plane_row_scope.js'

/**
 * `withTenantRls`'s SANCTIONED route: the tenant plane's setter inside a scope-minted transaction.
 *
 * WHY THIS IS A FILE OF ITS OWN, and it is the ledger's own prescription rather than a preference.
 * `raw-transaction.debt.json`'s row for `src/isolation/row_scope.ts` carries the matching judgement
 * for the shared plane and says, in those words, why that call does not live in `rls.ts` beside it:
 * "that file's call is real debt owed to ISO-11, the ledger keys by file and subject, and one row
 * cannot carry two opposite judgements". Finding 20's repair gives `withTenantRls` a second route
 * that IS the sanctioned mint, so `rls.ts` would have held both judgements in one file and one row,
 * which is the state that row was written to prevent. The sanctioned half moves here and the carried
 * half stays there, so each file's row says one thing.
 *
 * IT IS UNPUBLISHED, because nothing outside this package should reach it: a host calls
 * `withTenantRls`, which decides which route applies, or `scope.transaction('tenant', fn)` directly.
 * Publishing a third spelling of the same thing is what ISO-11 is for and this is not it.
 *
 * WHAT IT IS NOT. It does not mint a `RlsBoundTransaction`: ISO-11's construct makes the row-scope
 * precondition a property of the object rather than a fourth handle, and it lands in a later wave.
 * This is the slice the debt row describes, which is that the transaction a caller is handed comes
 * from the scope it is running in, so SCP-04's compare accepts it instead of refusing sol's own
 * published advice.
 */
export async function withScopedTenantRls<T>(
  scope: ActiveTenantScope,
  gucName: string,
  fn: (trx: RlsQueryRunner) => T | Promise<T>
): Promise<T> {
  return scope.transaction('tenant', async (trx: ScopedTransaction) => {
    // The same order `withBackofficeRls` uses for the other plane: the setter runs inside the
    // transaction, before the callback can issue a statement, so no query can reach the engine
    // before `SET LOCAL` did.
    await PLANE_ROW_SCOPE.tenant.set(trx as unknown as RlsQueryRunner, scope.tenantId, gucName)
    return fn(trx as unknown as RlsQueryRunner)
  })
}
