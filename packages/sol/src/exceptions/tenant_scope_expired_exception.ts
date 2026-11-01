import { Exception } from '@adonisjs/core/exceptions'
import type { ScopeEntryKind } from '../types/scope.js'

/**
 * SCP-01's refusal: the scope presented for this query has outlived its horizon.
 *
 * It is a REFUSAL AT A BOUNDARY and never a cancellation mid-write, which is the posture
 * `08-scope.md` chose deliberately: the work that is already in flight finishes or fails on its own
 * terms, and the next query is the one that cannot proceed. So a host sees this thrown from a model
 * query, not from a signal interrupting one.
 *
 * WHAT A HOST IS SUPPOSED TO DO ABOUT IT is re-enter, which means the work has to be written to be
 * re-enterable. `08-scope.md` section 6 says in those words that this cost is real and unpriced, and
 * that no survey of job durations was done, so the message names the horizon and the door rather than
 * only the tenant: an operator reading it should be able to tell a job that is simply too long from a
 * host whose configured horizon is too short.
 */
export default class TenantScopeExpiredException extends Exception {
  static readonly status = 503
  static readonly code = 'E_TENANT_SCOPE_EXPIRED'

  /** The tenant whose scope expired. */
  readonly tenantId: string

  /** Which door opened the expired scope, so a log line says where to look. */
  readonly entry: ScopeEntryKind

  /** The horizon instant that passed, in epoch milliseconds. */
  readonly expiresAt: number

  constructor(args: { tenantId: string; entry: ScopeEntryKind; expiresAt: number; now: number }) {
    super(
      `The tenant scope for "${args.tenantId}" opened from a ${args.entry} outlived its validity ` +
        `horizon by ${args.now - args.expiresAt}ms and obtains no further connection. ` +
        `Long work must re-enter through tenancy.run, which re-classifies the tenant.`
    )
    this.tenantId = args.tenantId
    this.entry = args.entry
    this.expiresAt = args.expiresAt
  }
}

export { TenantScopeExpiredException }
