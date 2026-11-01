import { Exception } from '@adonisjs/core/exceptions'
import type { ScopeEntryKind } from '../types/scope.js'
import type { RefusalPermanence, TenantRefusalReason } from '../types/lifecycle.js'

/**
 * LIF-02's refusal, in transport-neutral form.
 *
 * The door classifies and either mints a scope or throws this, and it is deliberately the ONE thing
 * the door can do on a refusal: `tenancy.run<T>` has no honest value of `T` to return for a tenant it
 * will not open, and an `undefined` in that position is the absence-conflated-with-a-value shape
 * (R6) that half the old core's defects fall into.
 *
 * IT NAMES NO TRANSPORT, which is the whole of LIF-01 applied to the thing LIF-01 exists for. The
 * status here is 503 and that is a framework default rather than a decision: a host that lets this
 * reach an HTTP response has skipped its own map, and the three maps LIF-01 landed
 * (`http_refusal.ts`, `job_refusal.ts`, `command_refusal.ts`) are what each transport answers with.
 * The permanence and the reason travel as fields precisely so a transport reads them off this object
 * through a total `Record` instead of re-classifying a tenant it no longer holds.
 */
export default class TenantLifecycleRefusedException extends Exception {
  static readonly status = 503
  static readonly code = 'E_TENANT_LIFECYCLE_REFUSED'

  /** Whether the refusal can change on its own, which is what every transport map is keyed on. */
  readonly permanence: RefusalPermanence

  /** The tenant state that refused, for the operator reading the message rather than for a branch. */
  readonly reason: TenantRefusalReason

  /** Which door refused, carried so a log line says it without the catcher knowing where it is. */
  readonly entry: ScopeEntryKind

  /** The tenant that was refused. */
  readonly tenantId: string

  constructor(args: {
    tenantId: string
    entry: ScopeEntryKind
    permanence: RefusalPermanence
    reason: TenantRefusalReason
  }) {
    super(
      `Refusing to open a tenant scope for "${args.tenantId}" from a ${args.entry}: ` +
        `the tenant is ${args.reason} and the refusal is ${args.permanence}.`
    )
    this.tenantId = args.tenantId
    this.entry = args.entry
    this.permanence = args.permanence
    this.reason = args.reason
  }
}

export { TenantLifecycleRefusedException }
