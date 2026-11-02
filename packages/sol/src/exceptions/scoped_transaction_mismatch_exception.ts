import { Exception } from '@adonisjs/core/exceptions'
import type { Plane } from '../types/isolation_kind.js'

/**
 * Why the adapter refused an explicit client, over the closed set of things that can be wrong with
 * one.
 *
 * A closed vocabulary rather than a message string, because the refusal is emitted as an Isthmus
 * event as well as thrown and an operator reading the event has to be able to tell a kernel defect
 * from an attack. `no-scope` on a job path is usually a caller that forgot `tenancy.run`;
 * `tenant-mismatch` on a request path is the F94 shape and is the one worth paging about.
 */
export const CLIENT_SCOPE_REFUSALS = [
  'no-scope',
  'unbranded-client',
  'tenant-mismatch',
  // ISO-02's member, and the one the other four do not cover: both of a tenant's own planes carry the
  // same tenant id and the same horizon, so a shared-plane client handed to a tenant-plane model
  // passes every compare above and reaches the shared schema under a predicate the tenant plane's
  // policy does not read. It is a member rather than a `connection-mismatch` with a different
  // message, because an operator reading the event has to be able to tell a caller who crossed
  // tenants from one who crossed planes inside one tenant.
  'plane-mismatch',
  'connection-mismatch',
] as const

export type ClientScopeRefusal = (typeof CLIENT_SCOPE_REFUSALS)[number]

/**
 * SCP-04's refusal: an explicit transaction client was handed to a tenant-plane or backoffice-plane
 * model and it did not come from the scope this query is running in.
 *
 * WHAT IT REPLACES IS A SILENT SUCCESS, which is the whole reason it is worth a type of its own. The
 * frozen adapter returned `options.client` before any seal ran (`tenant_adapter.ts:74`), so a
 * transaction opened inside tenant A's scope and used inside tenant B's reached A's schema, returned
 * rows, and emitted nothing. The old core's own ledger row F94 calls that route "the one unsealed
 * route to the wrong schema". So this exception is not a new failure mode: it is a cross-tenant read
 * becoming visible.
 *
 * IT IS 500 AND NOT 403, which is the opposite of the lifecycle refusals beside it. A tenant in the
 * wrong state is a fact about the request and the host answers it with a status. A client that
 * belongs to another scope is a defect in the code that assembled the query, and there is no
 * response a caller can retry into: telling the client it is forbidden would suggest credentials are
 * the problem when the problem is a transaction handle.
 */
export default class ScopedTransactionMismatchException extends Exception {
  static readonly status = 500
  static readonly code = 'E_SCOPED_TRANSACTION_MISMATCH'

  /** What was wrong with the client, over the closed set. */
  readonly refusal: ClientScopeRefusal

  /** The plane the model declares, which is why the client was checked at all. */
  readonly plane: Plane

  /** The tenant whose scope is active, or `undefined` when the refusal is that none is. */
  readonly tenantId: string | undefined

  constructor(args: {
    refusal: ClientScopeRefusal
    plane: Plane
    tenantId?: string
    detail: string
  }) {
    super(
      `Refusing a ${args.plane}-plane query: the explicit transaction client was not minted by the ` +
        `active tenant scope (${args.refusal}). ${args.detail} ` +
        `Open transactions with scope.transaction(plane, fn), which brands the client with the ` +
        `tenant, the horizon and the plane it belongs to.`
    )
    this.refusal = args.refusal
    this.plane = args.plane
    this.tenantId = args.tenantId
  }
}

export { ScopedTransactionMismatchException }
