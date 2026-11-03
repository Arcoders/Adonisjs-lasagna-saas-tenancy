import { Exception } from '@adonisjs/core/exceptions'

/**
 * Why ISO-12's choke refused a relation, over the closed set of things that can be wrong with the
 * pair it was given.
 *
 * A closed vocabulary rather than a message string, for the reason `CLIENT_SCOPE_REFUSALS` gives
 * about its own: a caller catching this has to be able to tell "sol does not know that table" from
 * "that transaction is on the wrong plane", because the first is a model nobody registered and the
 * second is a transaction opened against the wrong wall, and the repairs have nothing in common.
 */
export const SHARED_PLANE_REFUSALS = [
  /**
   * No registered model declares this relation on the shared plane.
   *
   * It is the refusal the choke exists to give rather than a failure of it: without a declaration
   * there is no tenant column to filter on, so the alternatives are an unfiltered read of a shared
   * relation and this. ISO-12's statement calls it "a typed refusal before any statement is issued".
   */
  'undeclared-relation',

  /**
   * The transaction was minted against a plane that is not the shared one.
   *
   * Both of a tenant's planes carry the same tenant id and the same horizon, which is the measurement
   * ISO-02 recorded when it added `plane-mismatch` to the adapter's own vocabulary, so a tenant-plane
   * transaction handed to this choke passes every other test and then reads a relation that does not
   * exist on its connection, or under `rowscope-pg` reads the central connection where it does.
   */
  'plane-mismatch',

  /**
   * A query against a per-tenant shared-plane relation ran with no tenant scope active and no
   * platform session on its client.
   *
   * It is the relation half of ISO-12's choke rather than the raw half, and it is the refusal that
   * makes a `preload` onto a per-tenant child safe: the hook has a column to filter on and nothing
   * to filter by, so the three answers are every tenant's rows, zero rows, and this. The first is the
   * defect the invariant exists for and the second would be a silence an operator reads as "no data".
   */
  'no-scope',
] as const

export type SharedPlaneRefusal = (typeof SHARED_PLANE_REFUSALS)[number]

/**
 * ISO-12's refusal: a shared-plane read was asked for and what it named cannot be served.
 *
 * IT IS 500 AND NOT 403, on the same footing as `ScopedTransactionMismatchException` and for the same
 * reason: no member of the vocabulary is a fact about the request. A relation nobody declared is a
 * model that was never registered, a transaction on the wrong plane is a defect in the code that
 * opened it, and a relation query with no scope is a call site that forgot `tenancy.run`. There is no
 * response a caller retries into.
 *
 * IT SERVES BOTH HALVES OF THE CHOKE, the raw builder and the relation hooks, which is one type for
 * one invariant rather than two for two mechanisms. The alternative was to reuse SCP-04's
 * `ScopedTransactionMismatchException` for the `no-scope` case, and it was refused on its message:
 * that one opens "the explicit transaction client was not minted by the active tenant scope", which
 * is a true sentence about an adapter refusal and a misleading one about a `preload` that carried no
 * client at all.
 */
export default class SharedPlaneRelationException extends Exception {
  static readonly status = 500
  static readonly code = 'E_SHARED_PLANE_RELATION'

  /** What was wrong, over the closed set. */
  readonly refusal: SharedPlaneRefusal

  /** The relation the caller named, carried so a handler can log it without parsing the message. */
  readonly relation: string

  constructor(args: { refusal: SharedPlaneRefusal; relation: string; detail: string }) {
    super(`Refusing a shared-plane read of "${args.relation}" (${args.refusal}). ${args.detail}`)
    this.refusal = args.refusal
    this.relation = args.relation
  }
}

export { SharedPlaneRelationException }
