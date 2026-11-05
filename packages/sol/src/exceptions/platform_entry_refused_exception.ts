import { Exception } from '@adonisjs/core/exceptions'

/**
 * Why a reach into one tenant's data was refused for want of a platform session, over the closed set
 * of things that can be wrong with the authority behind it.
 *
 * A CLOSED VOCABULARY RATHER THAN A MESSAGE STRING, for the reason `CLIENT_SCOPE_REFUSALS` beside it
 * gives: each refusal is emitted as an Isthmus event as well as thrown, and an operator reading the
 * event has to be able to tell a wiring mistake from a revocation landing mid-flight. The four are
 * not interchangeable. `missing-grant` is a call site asking to enter a tenant with a session that
 * never asked the host for `tenant:enter`. `no-platform-actor` is section 7's decision 8: a request
 * that resolved no tenant, which is the admin's and every central-domain request, opened a tenant
 * scope as though the work were the tenant's own. `session-closed` is the one that is working as
 * intended and is the point of the per-statement check: `sol:platform:revoke` ended the session and
 * the next statement in an operator's tenant scope stops. `session-unreadable` is the ledger
 * declining to say, which is refused rather than admitted because the row IS the authority.
 */
export const PLATFORM_ENTRY_REFUSALS = [
  'missing-grant',
  'no-platform-actor',
  'session-closed',
  'session-unreadable',
  // A FIFTH, added 2026-11-05 as finding 11 of the round of 2026-11-04, and it is not interchangeable
  // with `session-closed` either. Closed is a decision somebody took, by `sol:platform:revoke`;
  // EXPIRED is the horizon arriving on its own, which is the ordinary end of every session that was
  // not revoked, so an operator reading the event needs to tell "somebody stopped me" from "my
  // authority ran out". `enterTenant` checked only the first.
  //
  // WHAT MADE IT WORSE THAN A MISSING CHECK. The mint is handed
  // `horizonMs: this.expiresAt - Date.now()`, which is NEGATIVE for an expired session, and the
  // horizon helper discards a non-positive request as unusable and falls back to the configured
  // default. So an expired session did not merely enter a tenant: it minted a scope with a FRESH
  // five-minute horizon, and the one arithmetic that was supposed to make the scope die with the
  // session is what granted it a new life. The guard was right where it was written and wrong at the
  // one call site that can hand it a negative number by design.
  'session-expired',
] as const

export type PlatformEntryRefusal = (typeof PLATFORM_ENTRY_REFUSALS)[number]

/**
 * SCP-05's refusal on the tenant plane: this work is inside one tenant's data and no open platform
 * session stands behind it.
 *
 * WHAT IT REPLACES IS AN ATTRIBUTION THAT WAS SIMPLY WRONG, which is why it is worth a type of its
 * own rather than a reason on an existing one. In the old tree an operator's console code entering a
 * tenant from the central domain produced a scope indistinguishable from the tenant's own work: the
 * rows it wrote carried the tenant as actor, `packages/admin` recorded nothing at all for the twelve
 * handlers that return a tenant's data or state, and a mutation with no resolver wired wrote
 * `actorId: null` (**Observed**, `_evidence/review-2026-09-16/old-tree/RESULT.md`, sections 1 and
 * 2). So none of the four refusals below is a new failure mode. Each is a reach that already
 * happened, becoming visible.
 *
 * IT IS 500 AND NOT 403, which is the same call `ScopedTransactionMismatchException` makes beside it
 * and for the same reason. A tenant in the wrong state is a fact about the request and the host
 * answers it with a status, which is what `07-lifecycle.md`'s LIF-01 map is for. All four of these
 * are facts about the code that assembled the work: a session must ask for the grant it is going to
 * use, and a host serving an operator console on its central domain must open a session to enter a
 * tenant from it. There is no response a caller can retry into, and answering 403 would suggest the
 * end user's credentials are the problem when the problem is the call site. `session-closed` is the
 * one where that reads oddly, and it is still right: the operator's session was ended deliberately
 * by somebody holding the provisioning connection, and the work in flight has no way to continue.
 */
export default class PlatformEntryRefusedException extends Exception {
  static readonly status = 500
  static readonly code = 'E_PLATFORM_ENTRY_REFUSED'

  /** What was wrong with the authority, over the closed set. */
  readonly refusal: PlatformEntryRefusal

  /** The tenant whose data was being reached. */
  readonly tenantId: string

  /**
   * The session this refusal is about, where there is one.
   *
   * It is the correlation id and never a claim, which `/types`' `PlatformSessionId` argues (the name
   * is in backticks and not a `@link` because it is published by a DIFFERENT entry, and
   * api-extractor resolves a link against this entry's own exports): an operator
   * reading this exception can find the `opened` row and its closure, and can do nothing with the
   * value. `undefined` for `no-platform-actor`, because the refusal there is that there is no
   * session.
   */
  readonly sessionId: string | undefined

  constructor(args: {
    refusal: PlatformEntryRefusal
    tenantId: string
    sessionId?: string
    detail: string
  }) {
    super(
      `Refusing to reach tenant ${args.tenantId}: no open platform session stands behind this ` +
        `work (${args.refusal}). ${args.detail} ` +
        `A platform principal enters a tenant through session.enterTenant inside ` +
        `tenancy.runAsPlatform, which records who entered, under what authority, and until when.`
    )
    this.refusal = args.refusal
    this.tenantId = args.tenantId
    this.sessionId = args.sessionId
  }
}

export { PlatformEntryRefusedException }
