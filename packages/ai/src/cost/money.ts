// Type-only, for the reason `cost_gate.ts` carries in its own header: importing a VALUE from a
// metering barrel that reaches the engine eagerly loads `@adonisjs/redis`, which throws in a bare
// unit runner. `assertNever` comes from `/sdk`, which two carried modules already import as a value.
import type { MeteringRail, QuotaReservation, SettleOutcome } from '@adonisjs-lasagna/sol/metering'
import { assertNever } from '@adonisjs-lasagna/sol/sdk'

import { AI_TOKENS_CLAMPED_METRIC } from '../config/constants.js'

/**
 * The token rail's settle, and the only place in this package that reads what a settle answered.
 *
 * Q9 of `08-cost-quota.md`, landing in WAVE 0 rather than in the cost rail's wave 7, and the reason
 * is the least obvious constraint in `19-execution.md`: a clamp counter added after the reservation
 * is fixed can never demonstrate that it was ever firing, and a permanently silent counter is
 * indistinguishable from an inert one. So it lands first, fires on the real under-reservation, and
 * falls to zero when the sizing is repaired. The under-reservation it is here to make visible is
 * measured: the shipped defaults hold 512 tokens for a chunk bounded at 8,000 characters, which at
 * this package's own most conservative characters-per-token constant is at least 2,000 tokens, so
 * roughly a fourfold under-reservation that the engine clamps away instead of refusing.
 *
 * **IT READS `clampedBy` RATHER THAN COMPARING, AND THAT DIVERGES FROM THE INVARIANT AS WRITTEN.**
 * Q9 says "when `actualTokens` exceeds `reservation.worstCase` it emits `AI_TOKENS_CLAMPED_METRIC`",
 * which was the only shape available when it was written, because sol's settle answered nothing.
 * MTR-01 landed `SettleOutcome` on 2026-11-11 and its `settled` member carries `clampedBy`, so the
 * engine now reports its own clamp. Comparing here instead would re-implement the engine's
 * arithmetic one layer away and disagree with it the day its rounding moves, which is the same
 * defect the currency side still has at `cost_gate.ts`: that one compares `micros > held` and
 * discards the outcome. This is also the first reader of `SettleOutcome` anywhere in this package,
 * which is the debt the metering carry left behind: four seams declared the type and nothing read it.
 *
 * **THE FOUR CALL SITES KEEP THEIR OWN FAILURE POSTURES AND THAT IS DELIBERATE.** They do not agree
 * today and this mint must not make them: the ingestion settle has no `try` at all, retrieval's
 * rethrows after an error metric, and the spine's two swallow because "a settle blip never aborts the
 * stream". So this propagates whatever the rail throws and normalises nothing. Only the COUNTER is
 * fail-open, which is the honest half of the split, because a metric must never be able to fail a
 * request that the engine already settled.
 *
 * **Honest weak mechanism, in Q9's own words: a counter is evidence, not enforcement.** It does not
 * stop an under-reservation, it makes one visible. The enforcement half, the rule that `.settle(`
 * may be called only from here and `cost_gate.ts`, is `D5-I2`'s and arrives in wave 7 with
 * `scripts/check-ai-reserve-choke.mjs`, the script Q2 creates. Until then nothing stops a fifth
 * settle site being written, and saying so is cheaper than implying this choke is closed.
 */
export async function settleTokens(
  rail: TokenSettleRail,
  tenantId: string,
  reservation: QuotaReservation,
  cumulativeUsed: number,
  emit: MetricSink
): Promise<void> {
  const outcome: SettleOutcome = await rail.settle(reservation, cumulativeUsed)

  switch (outcome.kind) {
    case 'settled':
      // The clamp is the whole subject. `clampedBy` is how many units the engine refused to RECORD,
      // not how many were overspent: the hold is the guarantee and the excess was never charged, so
      // what a clamp costs is the truth of the budget, which then reads healthy while being wrong.
      if (outcome.clampedBy > 0) safely(() => emit(tenantId, AI_TOKENS_CLAMPED_METRIC, 1))
      return

    case 'inert':
      // An unbudgeted plan is a supported posture that boot accepts with severity `info`, so a
      // settle against the engine's inert handle is a no-op by design and counts nothing. Counting
      // it would make every unbudgeted host look like a host with a clamping problem.
      return

    case 'reaped':
      // The hold's TTL fired before the settle arrived. Nothing was clamped because nothing was
      // held, and the reaper is the backstop that made it safe; it belongs to whatever observes
      // reaping and not to a counter whose subject is an under-sized reservation.
      return

    case 'unavailable':
      // The engine could not be reached. This is NOT a clamp and must not be counted as one: a
      // Redis blip would otherwise inflate the very number the sizing repair is measured against,
      // and the counter's fall to zero is the evidence that repair worked.
      return

    default:
      // A fifth member of `SettleOutcome` stops compiling here rather than falling through as a
      // silent no-op, which is what a new engine answer would otherwise be: unread, uncounted, and
      // indistinguishable from the four above.
      return assertNever(outcome, 'token settle outcome')
  }
}

/** The narrowest rail this needs, so every one of the four seams satisfies it structurally. */
export type TokenSettleRail = Pick<MeteringRail, 'settle'>

/** The integer metric sink every call site already holds, spelled once. */
export type MetricSink = (tenantId: string, name: string, value: number) => void

/**
 * Run a best-effort side effect, swallowing whatever it throws. Metrics are never load-bearing.
 *
 * A SECOND COPY OF `cost_gate.ts`'s PRIVATE HELPER, DELIBERATELY AND WITH AN END DATE. Q9 says to
 * wrap the emit in "the existing `safely()` helper", and the existing one is private to a 700-line
 * request-path module. Exporting it from there, or moving it here, would add a fifth production file
 * to a wave whose opening claim is that it changes no request-path behaviour outside the four
 * routings named in `19-execution.md`, and it would point the dependency the wrong way: wave 7's Q2
 * moves the CURRENCY settle into this module, and that is the commit where the two become one. Five
 * lines of try/catch duplicated for one wave is the cheaper of the two mistakes available here.
 */
function safely(fn: () => void): void {
  try {
    fn()
  } catch {
    /* best-effort */
  }
}
