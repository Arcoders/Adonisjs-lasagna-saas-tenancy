/**
 * The quota rail's four vocabularies, and this module imports NOTHING.
 *
 * WHAT IS HERE AND WHY IT IS ONE FILE. `14-metering.md` writes four invariants over one surface:
 * MTR-01 makes a reservation a discriminated union whose inert case is a member, MTR-03 gives
 * `settle` a verdict with a member for not knowing, MTR-06 gives `getLimit` a member for a quota
 * name nobody defined, and MTR-07 gives `getUsage` a member for a counter it could not read. They
 * are four applications of one correction, which `01-diagnosis.md` calls condition two: a type
 * with no room in it for a state the system actually has. The states were spelled `id: ''`, `-1`,
 * `Infinity` and `0`, and each of those is a real answer to a different question, so none of them
 * could be told apart from the sentinel sitting in the same field.
 *
 * THE IMPORT LIST IS EMPTY ON PURPOSE AND IT IS MTR-02'S REASON FOR THIS DIRECTORY. The parser
 * that lands beside these types is a VALUE, so a consumer that validates a reservation at a
 * boundary loads this module at runtime. `03-abi.md` places the quota contract in `/metering`
 * precisely so that loading it drags no container behind it: importing a value from the old
 * core's `/services` top-level-awaited `app.booted`, which is the measured reason the AI package
 * hand-rolled its own validator rather than importing one. A single import here would hand that
 * property back, so there is none, and the same discipline `src/contracts/failure_policy.ts`
 * keeps for the posture vocabulary is kept here for these four.
 *
 * WHAT THESE TYPES DO NOT DO. They cannot make a provider derive the set of quota names a host's
 * plans define, which is what `unknown-quota` has to be measured against. MTR-06 says so in those
 * words and splits the invariant between two owners: sol makes the answer expressible and refuses
 * at MTR-04's registration a provider that cannot express it, and the derivation belongs to
 * whichever package holds the plan definitions, which since `11-config-boot.md`'s CFG-03 is never
 * sol. That is the weaker half and it is named here rather than left for a reader to discover.
 */

/**
 * The type-level key behind {@link ReservationId}.
 *
 * It is a `unique symbol` with no runtime existence, so there is nothing here for a runtime check
 * to look at and the brand costs no bytes in the emitted JavaScript. It is NOT exported, which is
 * the whole mechanism: outside this module the key cannot be named, so the only way to obtain a
 * `ReservationId` is {@link reservationId} or the parser that calls it.
 */
declare const RESERVATION_ID: unique symbol

/**
 * The id of a hold that was really placed in a store.
 *
 * MTR-01 asks for this to be branded for one reason: the inert reservation used to be spelled as
 * a held one with `id: ''`, and a type that admits the empty string cannot say which of the two
 * it is. Here the inert member has no `id` field at all, and the held member's id is a value no
 * caller can construct from a bare string, so the two states stopped sharing a representation
 * instead of agreeing to differ by convention.
 */
export type ReservationId = string & { readonly [RESERVATION_ID]: 'ReservationId' }

/**
 * The one sanctioned assertion site for {@link ReservationId}, and it refuses the empty string.
 *
 * It throws rather than returning `undefined` because its two callers both already know the value
 * is real: an engine minting a hold has just generated the id, and MTR-02's parser has already
 * established that the field is a non-empty string before it gets here. A throw on this path is a
 * backstop for a value that arrived from somewhere nobody modelled, in the same position
 * `assertNever` holds for a union, and it says which field was wrong so that a caller reading a
 * log knows what it was handed.
 *
 * The single assertion below is reached only once the guard above has refused everything that is
 * not a non-empty string, which is the arrangement `src/sdk/brands.ts` already keeps for the seven
 * identifier brands on the plugin surface.
 */
export function reservationId(raw: string): ReservationId {
  if (typeof raw !== 'string' || raw.length === 0) {
    throw new Error(
      `Refusing to mint a reservation id from ${JSON.stringify(raw)}. ` +
        `A held reservation's id is the member name its settle and release address, ` +
        `and an empty one addresses every hold in the container.`
    )
  }
  return raw as ReservationId
}

/**
 * A hold against a tenant's budget, or the recorded fact that there was nothing to hold.
 *
 * ## The inert member is the invariant
 *
 * When a tenant has no limit for a quota and no operator ceiling applies, there is nothing to
 * enforce, so a rail places no hold and touches no store. That is a real and supported state and
 * it has been a state for as long as the engine has existed; what it did not have was a spelling.
 * The frozen engine returned a handle with `id: ''` and `day: ''`, and `settle` and `release`
 * recognised it with `if (!reservation.id) return`. Three things follow from that and all three
 * are closed here. A caller could construct a held reservation with an empty id by accident and
 * nothing would complain. A caller reading the type could not learn that the state exists. And a
 * validator written against the type, which is what the AI package wrote, rejected the documented
 * inert handle while accepting a held one with no period and no ttl, because the shape it was
 * guessing at could not express the difference either.
 *
 * ## What a consumer has to do about it
 *
 * Narrow on `kind`, with `assertNever` in the default branch. `worstCase`, `tenantId` and `quota`
 * are on BOTH members and need no narrowing, which is deliberate: a consumer that only wants to
 * know how much was held reads one field and never learns there are two members, and a consumer
 * that settles cannot avoid learning it.
 */
export type QuotaReservation =
  | {
      readonly kind: 'inert'
      readonly tenantId: string
      readonly quota: string
      readonly worstCase: number
    }
  | {
      readonly kind: 'held'
      readonly id: ReservationId
      readonly tenantId: string
      readonly quota: string
      /** The accounting period the hold is filed under, as the engine spells it. */
      readonly period: string
      readonly worstCase: number
      /** The worst-case lifetime of this hold in milliseconds, before expiry reclaims it. */
      readonly ttlMs: number
      /** Whether a shared operator ceiling was held alongside the tenant's own budget. */
      readonly operatorCeiling: boolean
    }

/**
 * Every answer {@link SettleOutcome} has, closed and ordered from the cheapest to the worst.
 *
 * What the array buys is stated narrowly, because `12-contracts.md`'s CTR-08 measured that it is
 * easy to overstate: keying a consumer's handler `Record` on it says where the vocabulary lives,
 * and it is NOT what keeps the map total, since the compiler keeps a `Record` total over the
 * closed union just as well. What it genuinely buys is a set a validator can derive and one place
 * to add a fifth member.
 */
export const SETTLE_OUTCOME_KINDS = ['inert', 'settled', 'reaped', 'unavailable'] as const

/**
 * What reconciling a hold against real usage did.
 *
 * ## Why it is an object union and not a string union
 *
 * `strict-boolean-expressions` is not enabled in this repository, so a string union would let
 * `if (outcome)` compile and read as always-true, which is `00-foundation.md` section 5's reason
 * for the result construct. The object also carries the numbers, and the numbers are the point:
 * a caller that cannot learn the committed delta cannot count what it spent, which the demand
 * ledger calls the highest blast-radius row on this surface because it blocks three separate asks
 * at once.
 *
 * ## The three things a `void` return could not say
 *
 * A hold the store had already reaped is `reaped`, not a settle of zero. The frozen engine could
 * not tell those apart and it did worse than merge them: its one telemetry attribute computed
 * `clamped: requested > worst` over a `worst` of `0`, so a reaped hold reported a clamp on every
 * real usage, and no consumer of that attribute existed anywhere to notice.
 *
 * A settle that could not reach the store is `unavailable`, not a settle that committed nothing.
 * The engine's fail-open posture on this path is preserved exactly: fail-open means the REQUEST is
 * not failed, and it has never meant that the caller is told nothing happened.
 *
 * And a clamp is a number. `clampedBy` is how much of what was asked did not fit under the hold,
 * so nothing clamped is `0` rather than a `false` the reaped member would then have to borrow.
 */
export type SettleOutcome =
  | { readonly kind: 'inert' }
  | { readonly kind: 'settled'; readonly committedDelta: number; readonly clampedBy: number }
  | { readonly kind: 'reaped' }
  | { readonly kind: 'unavailable'; readonly dependency: string }

/**
 * Every answer {@link LimitOutcome} has, closed, with `unknown-quota` the member MTR-06 exists for.
 */
export const LIMIT_OUTCOME_KINDS = ['limited', 'unlimited', 'unknown-quota'] as const

/**
 * A quota's ceiling on a tenant's plan, with a member for a name no plan defines.
 *
 * MTR-06's subject is one line of arithmetic in the frozen engine: an unrecognised quota name
 * resolved to `Infinity` and `Infinity` is read as unlimited, so a typo in a quota name bought
 * unlimited spend, silently, on both the counter and the hold path. The urgency is not the typo
 * itself but the calendar: two satellites are about to mint quota names against this rail, and
 * every name minted before this member exists is a name that means unlimited the day somebody
 * misspells it.
 *
 * `unlimited` and `unknown-quota` are different answers to different questions and that is the
 * whole invariant. A plan that declares no ceiling for a name it knows about has decided not to
 * enforce one. A name that appears in no plan at all is a question nobody answered, and MTR-06's
 * posture for it is fail-closed on the reserve path and fail-open on the read path, so a spend
 * does not proceed and a dashboard does not break.
 */
export type LimitOutcome =
  | { readonly kind: 'limited'; readonly value: number }
  | { readonly kind: 'unlimited' }
  | { readonly kind: 'unknown-quota' }

// @sol-invariant MTR-07 record
/**
 * Every answer {@link UsageOutcome} has, closed, and the array a consumer keys its handler on.
 *
 * `unknown-quota` is spelled the same here as in {@link LIMIT_OUTCOME_KINDS} and means the same
 * thing, so the two reads of one quota cannot disagree about whether the quota exists.
 */
export const USAGE_OUTCOME_KINDS = ['read', 'unknown-quota', 'unavailable'] as const
// @sol-invariant-end MTR-07

// @sol-invariant MTR-07 result
/**
 * What reading a quota's current usage found.
 *
 * ## The member that closes the ledger's one untouched critical row
 *
 * `getUsage` returned a bare number, and a store it could not reach returned `0`. Unlike the
 * engine's other reads it did not pass through the resilience runner, so there was no policy, no
 * degraded event and no log either, and the admission check downstream computed
 * `current + amount <= limit` over that zero and admitted a tenant already at its ceiling. That
 * is the audit of 2026-09-14's finding 24, the ledger's F4, and it is rated critical because the
 * failure is silent in the direction of spending money.
 *
 * ## Zero is still an answer and it is NOT this member
 *
 * A store that holds no key for a counter is `read` with `value: 0`, because usage is defined as
 * the counter's value and an unwritten counter is zero. A store that could not be reached is
 * `unavailable`. Those are the two states that used to share the representation, and keeping the
 * first spelled as a real read is what stops this union from turning every empty counter into a
 * refusal.
 *
 * ## The posture, which is the same one MTR-06 states
 *
 * `unavailable` is fail-closed on the reserve path and fail-open on the read path. A consumer
 * deciding whether work may proceed refuses. A consumer that displays or reconciles usage shows
 * the value as unknown, does not fail the request, and above all does not record a zero: Conto's
 * usage sweep writing a watermark it believes is true is how a day of counter gets billed as
 * unused, and the gauge that would have reported it reads the period as reconciled.
 *
 * `dependency` is carried here exactly as {@link SettleOutcome} carries it, so the rail has one
 * spelling for a store it could not reach rather than one per method.
 */
export type UsageOutcome =
  | { readonly kind: 'read'; readonly value: number }
  | { readonly kind: 'unknown-quota' }
  | { readonly kind: 'unavailable'; readonly dependency: string }
// @sol-invariant-end MTR-07
