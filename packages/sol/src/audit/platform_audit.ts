import type { PlatformGrant } from '../types/platform_grants.js'
import type { PlatformPrincipal } from '../types/platform_session.js'
import type { ScopeEntryKind } from '../types/scope.js'

/**
 * `13-audit-worm.md`'s WRM-07 extension: the closed vocabulary of things a platform session records,
 * and what each one carries.
 *
 * It lands with `08-scope.md`'s SCP-05 in wave 3 rather than with the rest of the WORM work, because
 * this block writes these rows from its first day and a vocabulary that arrived later would mean the
 * session's first weeks of rows were spelled by hand.
 *
 * THE PAYLOADS ARE A `Record` OVER THE ARRAY, so a sixth outcome does not compile until it says what
 * it carries. That is discipline rule 12's shape and it is load-bearing here for a specific reason: an
 * audit row whose payload is `Record<string, unknown>` is a row an operator cannot query, and the
 * whole altitude claim of SCP-05 is that "who read across tenants, under what authority, and until
 * when" stops being four per-call-site answers. A payload type per outcome is what makes that one
 * answer.
 *
 * THESE ROWS ARE UNCHAINED UNTIL WAVE 8 and the ordering is deliberate. `13-audit-worm.md`'s WRM-03
 * chains the audit table in wave 8; until then the audit service writes these rows plainly, so a
 * platform session's trail is as tamper-evident as the rest of the audit log and no more. The one
 * outcome that will move when the chain lands is `tenant-entered`, which is written into the ENTERED
 * TENANT's own chain rather than a platform one, so that a tenant's own audit trail says who entered
 * its data.
 *
 * THE EVENT NAMES ARE LITERALS AND NOT REGISTRY IDS, which SCP-05 states in those words. Each outcome
 * is written as the event `isthmus:audit:platform:<outcome>` of `09-isthmus.md`'s
 * `audit.platform_session` row, and that row joins `ISTHMUS_REGISTRY` in wave 10, the way the
 * `scope:bypass` rename is carried. So the strings below reach the audit service's own free-form
 * `action` field, and `emitIsthmusEvent` is not the route: its id parameter is typed off the registry
 * and `isthmusEntry` throws for a name no row declares. Writing a registry row early to make the
 * typing work would put a plane's row in the pillar gate eight waves before the plane exists, and
 * `check-isthmus-pillar.mjs` cannot tell a real row from an invented one, which its own docblock says
 * out loud.
 *
 * THIS MODULE PUBLISHES MORE NAMES THAN `03-abi.md` LISTS, and the excess is named here rather than
 * left for the golden to reveal. That table says `/audit` gains `WormChainKey` and
 * `PLATFORM_AUDIT_OUTCOMES`, and SCP-05's own additive field adds "its payload record". What also
 * lands is {@link PLATFORM_REFUSALS} and {@link PLATFORM_CLOSE_CAUSES} with their two types, because
 * the payload record cannot be written without them: `closed` carries a cause and `refused` carries a
 * refusal, and `13-audit-worm.md`'s WRM-07 extension enumerates both vocabularies in prose while
 * `03-abi.md`'s table counts only the array that names them. `PlatformRefusal` is published for a
 * second, harder reason: `PlatformSessionRefusedException` carries it as a readonly member on
 * `/exceptions`, so a host catching that exception and reading `.refusal` needs the type, and a
 * published member whose type is not published is the `ae-forgotten-export` class
 * `DECISION-2026-10-01-cross-entry-class.md` settled. The cross-entry ledger carries that row.
 * What did NOT land is the one name with no reader outside sol: `platformAuditAction` sits in
 * `unpublished/` beside its only caller, under the withdrawal rule of 2026-09-22.
 */
export const PLATFORM_AUDIT_OUTCOMES = [
  'opened',
  'refused',
  'swept',
  'tenant-entered',
  'closed',
] as const

/** One thing a platform session records. */
export type PlatformAuditOutcome = (typeof PLATFORM_AUDIT_OUTCOMES)[number]

/**
 * Why a session was refused, over a closed set.
 *
 * SCP-05's fail posture names four refusals and they are not interchangeable to an operator reading
 * the trail: `missing-hook` is a host that has not finished wiring, `not-dispatched` is a satellite
 * dispatching its own requests or a double cast, `anonymous` is nobody signed in, and
 * `authorizer-refused` is the host's own decision and the only one of the four that is working as
 * intended.
 */
export const PLATFORM_REFUSALS = [
  'missing-hook',
  'not-dispatched',
  'anonymous',
  'authorizer-refused',
  'roster-missing',
  'ledger-unavailable',
] as const

/** One reason a session did not open. */
export type PlatformRefusal = (typeof PLATFORM_REFUSALS)[number]

/**
 * How a session ended, over a closed set.
 *
 * `settled` and `threw` are what `runAsPlatform` writes when `fn` returns or raises; `closed-early`
 * is `session.close(reason)`; `revoked` is the owner's command, written by the command and not by any
 * serving process, which is section 7's decision 9.
 */
export const PLATFORM_CLOSE_CAUSES = ['settled', 'threw', 'closed-early', 'revoked'] as const

/** One way a session ended. */
export type PlatformCloseCause = (typeof PLATFORM_CLOSE_CAUSES)[number]

/**
 * What each outcome carries.
 *
 * `opened` CARRIES BOTH GRANT SETS AND THAT IS NOT REDUNDANCY. The hardening pass of 2026-09-17
 * measured the alternative: dropping the unheld grants silently records the reduced set with no trace
 * that more were asked for, and then surfaces either as a privilege refusal inside the sweep or, over
 * an empty relation, as the number zero with no error at all (**Observed**,
 * `_evidence/hardening-2026-09-17/engine/e3_open_attenuation.txt` [E3-A5b, E3-A5c, E3-A5d]), which is
 * `01-diagnosis.md`'s R6 shape. So `granted` and `requested` are two fields, their difference emits a
 * `refused` row naming them, and nothing is silent.
 */
export interface PlatformAuditPayloads {
  /** A session opened: who, with what, why, until when, and what it asked for but did not get. */
  'opened': {
    readonly sessionId: string
    readonly principal: PlatformPrincipal
    readonly granted: readonly PlatformGrant[]
    readonly requested: readonly PlatformGrant[]
    readonly reason: string
    readonly expiresAt: number
    /** Present for a system source only, which is what its ledger line names. */
    readonly system?: { readonly entry: ScopeEntryKind; readonly name: string }
  }

  /**
   * A session did not open, or opened with less than it asked for.
   *
   * `principal` is the principal AS RESOLVED, which may be the `anonymous` the host answered: a
   * refusal row naming nobody is still the row that says an unauthenticated caller reached the mint.
   */
  'refused': {
    readonly principal: PlatformPrincipal | { readonly kind: 'anonymous' }
    readonly requested: readonly PlatformGrant[]
    readonly reason: string
    readonly refusal: PlatformRefusal
    /** The authorizer's own `why`, or the roster's, where there is one. */
    readonly why?: string
    /** On a partial grant, what was withheld, which is the difference the two columns record. */
    readonly withheld?: readonly PlatformGrant[]
  }

  /**
   * A relation was first read across tenants inside this session.
   *
   * Written once per session and relation, at the FIRST sweep of that relation, which is what keeps a
   * sweep over ten thousand rows from writing ten thousand rows. Its writer is `06-isolation.md`'s
   * ISO-13 in wave 4; the shape is declared here with its siblings so the `Record` is total from the
   * day the vocabulary lands.
   */
  'swept': {
    readonly sessionId: string
    readonly relation: string
    readonly grant: PlatformGrant
    readonly reason: string
  }

  /**
   * A platform principal entered one tenant's data.
   *
   * THE ONE OUTCOME WHOSE ROW NAMES A TENANT, so it is written under `{ kind: 'scoped' }` into that
   * tenant's own chain once WRM-03 chains the audit table. Its writer is `session.enterTenant`, which
   * lands with the `ActiveTenantScope` member it sets.
   */
  'tenant-entered': {
    readonly sessionId: string
    readonly principal: PlatformPrincipal
    readonly tenantId: string
    readonly accepts: readonly string[]
    readonly reason: string
  }

  /** A session ended, and how. */
  'closed': {
    readonly sessionId: string
    readonly cause: PlatformCloseCause
    readonly reason: string
  }
}
