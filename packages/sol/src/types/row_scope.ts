import type { Plane } from './isolation_kind.js'
import type { ScopedTransaction } from './scope.js'

/**
 * ISO-09's brand: the proof that a plane's row-scope precondition was established, and the second of
 * the two things `06-isolation.md`'s ISO-02 requires of a `forTenant` call.
 *
 * THE TWO BRANDS ANSWER DIFFERENT QUESTIONS and that is why there are two. LIF-02's
 * `ActiveTenantScope` answers WHICH TENANT, and it answers it for every door in this package.
 * This one answers WHICH PRECONDITION: on a plane whose rows are separated by a row predicate rather
 * than by a schema or a database, a query is isolated only when the setting that predicate reads has
 * been set on the connection the query will run on. ISO-09's own words: the setter is "minted after
 * the plane's row-scope precondition has been established, which under a driver that declares
 * `row-scope` for the plane means after the `SET LOCAL` statement has run and under a driver that
 * declares a schema or database wall means nothing was required". A scope alone cannot say that, and
 * folding the two into one handle is the arrangement `AUDIT-2026-09-14.md` section N argued this
 * design out of.
 *
 * IT CARRIES THE TRANSACTION, AND THAT IS NOT A CONVENIENCE. The setting is set with
 * `set_config(name, value, true)`, whose third argument makes it transaction-local, which
 * `isolation/rls.ts` has refused to make optional since the frozen tree: a session-level setting on a
 * pooled connection outlives the request and is read by whichever tenant reuses the connection next.
 * So the queries the brand vouches for are exactly the queries that run on THIS transaction, and a
 * brand that named no transaction would let a caller hold a bound from one transaction and a client
 * from another, which is the pair the engine answers with zero rows and no error. The transaction is
 * SCP-04's `ScopedTransaction`, so the tenant and the horizon travel with it and the adapter's
 * compare reads them off the client alone.
 *
 * WHAT IT IS NOT. It is not a claim and it is not a capability: holding one buys the holder nothing
 * the transaction it carries does not already buy. What it buys sol is that `forTenant`'s signature
 * can require it, so "I read the shared plane without setting the predicate it is protected by" has
 * no spelling at a call site the compiler sees. The fabrication a cast performs is ISO-09's own
 * stated limit, and what holds it is the mint-site scan rather than the compiler.
 *
 * THIS IS AN INTERFACE AND THE CLASS WITH THE PRIVATE CONSTRUCTOR IS UNPUBLISHED, which is the same
 * arrangement SCP-05's `PlatformSession` already has and is stronger rather than weaker: outside this
 * package the name resolves to a type and to nothing constructible, so a host cannot write
 * `new RowScopeBound()` even by accident. The class is
 * `isolation/unpublished/row_scope_bound.ts`, which no entry publishes.
 */
declare const ROW_SCOPE_BOUND: unique symbol

/**
 * The proof that `plane`'s row-scope precondition holds on `transaction`.
 *
 * It is generic over the plane rather than one type per plane, because ISO-09's record is a `Record`
 * over the closed plane array and a signature that required "a bound, any bound" would admit a
 * backoffice bound for a tenant-plane read. The parameter is what makes the two non-interchangeable.
 */
export interface RowScopeBound<P extends Plane> {
  /**
   * The brand. Unwritable outside the one mint, because the key above is a `unique symbol` this
   * module declares and does not export, so a literal of the right shape is a type error at every
   * call site.
   */
  readonly [ROW_SCOPE_BOUND]: true

  /** Which plane's precondition this is, carried as a value so a refusal can name it. */
  readonly plane: P

  /**
   * The tenant the setting was set for, which is the scope's own tenant at mint time.
   *
   * `forTenant` compares it against the scope it is handed, because the two brands are minted by
   * different functions and nothing in the type system ties one instance to another. That compare is
   * the one thing this pair cannot do at compile time, and it is stated here rather than discovered.
   */
  readonly tenantId: string

  /**
   * The transaction the setting was set on, and the only client `forTenant` will build a query
   * against.
   */
  readonly transaction: ScopedTransaction
}
