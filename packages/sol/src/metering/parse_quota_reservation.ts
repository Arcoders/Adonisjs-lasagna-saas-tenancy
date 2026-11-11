import { reservationId, type QuotaReservation } from './types.js'

/**
 * MTR-02: the reservation's parser, beside the type rather than beside the engine.
 *
 * ## Why it is here and not where `reserve` is
 *
 * `14-metering.md` section 2's second defect is what this closes, and the defect is not that
 * somebody wrote a bad validator. It is that a TypeScript interface emits no runtime validator, so
 * every consumer that receives a reservation across a boundary has to guess the shape, and the one
 * that guessed got it wrong in both directions at once: it required a non-empty `id`, which
 * REJECTED the documented inert handle, and it never read the three fields the key builders and the
 * TTL arithmetic use, so it ACCEPTED a reservation that settles nothing. The AI bundle's
 * `08-cost-quota.md` reached the right conclusion and gave it the wrong address, "export
 * `QuotaReservation` from core's entry point and ship a total parser beside `reserve()`". Beside
 * `reserve()` is the quotas satellite. The parser belongs beside the TYPE, and the type is here,
 * so `billing` and `conto` cannot each write a second and a third.
 *
 * ## It is a value, and that is why `/metering` exists as its own entry
 *
 * `03-abi.md` places the quota contract in `/metering` precisely so that importing this function
 * drags no container behind it: importing a value from the old core's `/services` top-level-awaited
 * `app.booted`, which threw in a bare process, and that is the measured reason the AI package
 * hand-rolled rather than imported. This module imports exactly one thing, `./types.js`, which
 * imports nothing at all.
 *
 * ## Hand-written, because sol carries no runtime dependencies
 *
 * `12-contracts.md` is why there is no schema library here. The cost is that every field is
 * checked by a line somebody has to read, and the benefit is that a host installing sol installs
 * nothing else.
 */

/** A string that is really there. An empty one is a field somebody left out with extra steps. */
function isFilled(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

/**
 * A count of units held. The engine floors `worstCase` and refuses anything that is not above
 * zero, so a fractional, negative or absent one did not come from a reservation it placed.
 */
function isHeldAmount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}

/**
 * A duration in milliseconds. Zero is admitted, because `plans.reservationTtlMs` is the host's and
 * a host may configure it to zero; what is refused is a negative, fractional or unsafe one.
 */
function isDurationMs(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

/**
 * Read an unknown value as a {@link QuotaReservation}, or answer `undefined`.
 *
 * ## The posture
 *
 * `undefined` on any malformed input, and the CALLER decides what that means. On the money rail
 * MTR-05 makes the caller's posture fail-closed, which is the right one for a value arriving from
 * a queue: a reservation that cannot be read is a hold that cannot be settled or released, so
 * proceeding with the work would spend against a budget nobody can reconcile.
 *
 * ## Both members are accepted and the inert one is the point
 *
 * The inert member carries no `id` and no `period`, because there was nothing to hold. A validator
 * that demands an id rejects it, which is exactly what the hand-rolled one did, so a tenant with
 * no limit for a quota had its perfectly valid handle refused at the queue boundary.
 *
 * ## IT DOES NOT READ THE FROZEN FLAT SHAPE, and MTR-02's mutant field reads otherwise
 *
 * That field asks that `{ id: '', day: '', ttl: 0, op: false, ... }` parse to the `inert` member.
 * It was written while that record WAS the type, and what it was asking for is that a validator
 * must not reject the inert STATE, which this function does not. After MTR-01 the inert state is
 * `{ kind: 'inert' }` and the flat record is not a reservation at all: it has no `kind`, so it
 * fails the first check and answers `undefined`.
 *
 * Reading it anyway was weighed and declined. It would make this function a second PRODUCER of the
 * union, minting a `held` member out of `day`, `ttl` and `op`, and it would be permanent
 * compatibility surface with no removal date, which is ABI-05's subject. What it would buy is a
 * deploy in which a worker reads a job enqueued by the previous version, and this package has
 * never been published: it sits at `0.0.0` with no remote, so there is no fleet, no queue and no
 * in-flight job. Published surface with no measured demand is withdrawn by the decision of
 * 2026-09-22, and that is the whole of the demand here.
 *
 * ## Unknown properties are IGNORED rather than refused
 *
 * A value that carries every field this reads, plus one nobody here knows about, is a reservation
 * from a version that has a field this one does not, and refusing it would make every future
 * addition to the held member a breaking change for every consumer that parses. What is NOT
 * ignored is a field this function reads and finds wrong, which is every rejection below.
 */
export function parseQuotaReservation(value: unknown): QuotaReservation | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const row = value as Record<string, unknown>

  if (!isFilled(row.tenantId)) return undefined
  if (!isFilled(row.quota)) return undefined
  if (!isHeldAmount(row.worstCase)) return undefined

  if (row.kind === 'inert') {
    return {
      kind: 'inert',
      tenantId: row.tenantId,
      quota: row.quota,
      worstCase: row.worstCase,
    }
  }

  if (row.kind !== 'held') return undefined

  if (!isFilled(row.id)) return undefined
  if (!isFilled(row.period)) return undefined
  if (!isDurationMs(row.ttlMs)) return undefined
  if (typeof row.operatorCeiling !== 'boolean') return undefined

  return {
    kind: 'held',
    // The guard above has already refused everything that is not a non-empty string, which is the
    // precondition the mint's own refusal exists to backstop rather than to do the work of.
    id: reservationId(row.id),
    tenantId: row.tenantId,
    quota: row.quota,
    period: row.period,
    worstCase: row.worstCase,
    ttlMs: row.ttlMs,
    operatorCeiling: row.operatorCeiling,
  }
}
