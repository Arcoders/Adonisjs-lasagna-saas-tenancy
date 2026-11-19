import { reservationId } from '@adonisjs-lasagna/sol/metering'
import type { QuotaReservation, SettleOutcome } from '@adonisjs-lasagna/sol/metering'

/**
 * Factories for sol's `QuotaReservation` union, shared because MTR-01 gave eight specs in this
 * package the same two sentences to write.
 *
 * Before the union they each wrote a flat object literal and finished it with
 * `as QuotaReservation`, and the cast is what makes this file worth having rather than a
 * find-and-replace. An assertion does not check the shape it asserts, so those literals were
 * free to drift from the type and two of them had: the batch-submit spec declared four of the
 * seven fields and the embedding fail-closed spec declared NONE, returning `{}`. A factory that
 * RETURNS the type is checked on every field, and the one `as` left in the arrangement is the
 * sanctioned mint inside `reservationId`.
 */

/** The held member of the union, which is the only one that addresses a store. */
export type HeldReservation = Extract<QuotaReservation, { kind: 'held' }>

/**
 * A placed hold, with the fields a spec cares about overridable and the rest fixed.
 *
 * `id` is taken as a plain string and minted here, so a spec names a readable hold id without
 * having to know the brand exists.
 */
export function heldReservation(
  overrides: Partial<Omit<HeldReservation, 'kind' | 'id'>> & { id?: string } = {}
): HeldReservation {
  const { id, ...rest } = overrides
  return {
    kind: 'held',
    id: reservationId(id ?? 'res-1'),
    tenantId: 'tenant-a',
    quota: 'aiTokens',
    period: '2026-08-30',
    worstCase: 100,
    ttlMs: 120,
    operatorCeiling: false,
    ...rest,
  }
}

/**
 * What the ENGINE answers a settle, clamped the way the engine clamps.
 *
 * ## SIX FAKES ANSWERED `clampedBy: 0` OVER EVERY SETTLE, AND ONE SPEC'S WHOLE SUBJECT WAS THE CLAMP
 *
 * `security_ai_cost_reserve_ordering.spec.ts` carries a case titled "an under-estimate is clamped by
 * the rail and COUNTED", and the rail in its harness did not clamp: it answered
 * `{ committedDelta: cumulativeUsed, clampedBy: 0 }` whatever it was handed, including a settle of
 * 5,000 micros against a hold of 12. That case passed anyway, because the code under test did the
 * clamping ITSELF, comparing `micros > worstCaseMicros` and counting from its own arithmetic. So
 * the spec asserted a property of the rail that the rail did not have and the subject supplied,
 * which is the false-witness shape this bundle keeps finding: green for the wrong reason.
 *
 * Q2 is what made it visible. Once `settleCostMicros` reads `SettleOutcome.clampedBy` instead of
 * re-deriving the clamp, a fake that never clamps reports no clamp and the counter never fires, so
 * the case went red naming the thing it had always been about.
 *
 * Every fake in this package answers through here now, so a settle above a hold is clamped by
 * construction and no spec can be green over a clamp its harness refuses to perform.
 */
export function settledLike(
  reservation: QuotaReservation,
  cumulativeUsed: number
): Extract<SettleOutcome, { kind: 'settled' }> {
  const held = reservation.kind === 'held' ? reservation.worstCase : 0
  const clampedBy = Math.max(0, cumulativeUsed - held)
  return { kind: 'settled', committedDelta: cumulativeUsed - clampedBy, clampedBy }
}

/**
 * The id of a hold a spec expects to have been placed, for an assertion about WHICH hold was
 * settled or released.
 *
 * It throws on the inert member rather than answering the empty string, because a spec that
 * reached here holding an inert reservation is a spec whose subject never ran, and an empty
 * string would compare equal to another inert one and pass.
 */
export function heldId(reservation: QuotaReservation): string {
  if (reservation.kind !== 'held') {
    throw new Error(
      `expected a held reservation, got the ${reservation.kind} member: nothing was held, so ` +
        `there is no id for this assertion to be about`
    )
  }
  return reservation.id
}
