// Type-only, for the reason `cost_gate.ts` carries in its own header: importing a VALUE from a
// metering barrel that reaches the engine eagerly loads `@adonisjs/redis`, which throws in a bare
// unit runner. `assertNever` comes from `/sdk`, which two carried modules already import as a value.
import type { MeteringRail, QuotaReservation, SettleOutcome } from '@adonisjs-lasagna/sol/metering'
import { assertNever } from '@adonisjs-lasagna/sol/sdk'

import { AI_COST_ESTIMATE_CLAMPED_METRIC, AI_TOKENS_CLAMPED_METRIC } from '../config/constants.js'

/**
 * ## Q1 of `08-cost-quota.md`: the two brands and the only way out of the arithmetic
 *
 * The estimator's own docblock promised that it "rounds UP to whole micros" and gave the reason.
 * The body never rounded the total. `priceFloor` returned a price component exactly as the host
 * declared it, so a `requestMicros: 0.4` was multiplied by the call count and added to two ceiled
 * terms, and the sum left the function fractional while two documented contracts said it could not.
 * Nothing held either of them: no type, no spec, no scan, in the module that gates money.
 *
 * So micros and tokens stop being `number`. A branded integer cannot be produced by arithmetic,
 * because the product of two `number`s is a `number`, and the only expression that yields one is a
 * call to the mint below. That is what makes the promise a mechanism rather than a sentence.
 *
 * **HONEST WEAK MECHANISM, AND IT IS THE SAME ONE Q1 CARRIES IN ITS OWN WORDS: THE BRAND CARRIES
 * WHOLE, NEVER UP.** `wholeMicros(Math.floor(x))` at a call site type-checks, and so would a
 * `Math.floor` written inside the mint's body. A file-scoped scan cannot see either. What the brand
 * buys is that the shaving has exactly one place left to hide, a two-line body with a unit spec on
 * it, instead of five arithmetic expressions spread across a 700-line request-path module.
 *
 * **WHY THE MINTS THROW, AND WHY THAT THROW IS NOT REACHABLE FROM A REQUEST.** A non-finite input
 * is a caller bug and not a request outcome, so it has no tenant-facing code and no guard id. Every
 * number that reaches these mints is bounded at its own boundary before it arrives: the gate floors
 * and finiteness-checks `promptChars`, `maxOutputTokens` and `carryPerCall`, `priceFloor` admits
 * only a finite price component, `dialedCalls` and `resolveCalls` clamp, and the stream spine's
 * `FragmentPipeline.admit` refuses a fragment whose `tokens` is non-finite before any of it reaches
 * the cumulative total a meter reads. The one place a production `Infinity` could still be born is
 * `estimateImageTokens`, and Q1 closes it by making "this image cannot be measured" a `null` rather
 * than a number, which is the whole reason that arm is typed and not coerced. The throw is the
 * precondition's backstop and it is witnessed directly, by a spec that calls the mint with
 * `Infinity` and with `NaN`, because an arm nobody has watched fail is not a control.
 */
declare const WHOLE_MICROS: unique symbol

declare const WHOLE_TOKENS: unique symbol

/**
 * A micros figure that is a whole number, rounded UP, minted only by {@link wholeMicros}.
 *
 * `declare const` rather than a real `Symbol`, for the reason `runtime/human_text.ts` states for
 * `WholeHumanText`: the brand carries nothing at runtime and the value is a plain number that gets
 * compared, summed, reserved and written to an append-only row. A real symbol key would mean a
 * wrapper object and an unwrap at every one of those sites, which is a cost paid everywhere for a
 * claim the type already makes.
 */
export type WholeMicros = number & { readonly [WHOLE_MICROS]: 'wholeMicros' }

/** A token count that is a whole number, rounded UP, minted only by {@link wholeTokens}. */
export type WholeTokens = number & { readonly [WHOLE_TOKENS]: 'wholeTokens' }

/**
 * The only exit from micros arithmetic. Rounds up, because the direction is the whole subject.
 *
 * Down is the one direction that cannot be corrected later: `settle` clamps to the reservation, so
 * every fraction shaved off an estimate is spend that stops being RECORDED rather than spend that
 * is refused, and a stream of small requests each shaving a fraction settles to less than it cost
 * while the budget reads healthy.
 */
export function wholeMicros(value: number): WholeMicros {
  if (!Number.isFinite(value)) throw new TypeError(`wholeMicros: not a finite number: ${value}`)
  return Math.ceil(value) as WholeMicros
}

/**
 * The only exit from token arithmetic, rounding up for the same reason, plus one of its own: a
 * ceiling division means a short prompt is never estimated at zero tokens, so no request and no
 * image can ever look free.
 */
export function wholeTokens(value: number): WholeTokens {
  if (!Number.isFinite(value)) throw new TypeError(`wholeTokens: not a finite number: ${value}`)
  return Math.ceil(value) as WholeTokens
}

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
 * stop an under-reservation, it makes one visible. The enforcement half is
 * `scripts/check-ai-reserve-choke.mjs`, which landed with Q2 and allows `.settle(` in this module
 * and nowhere else.
 *
 * **THAT RULE IS NARROWER THAN THE ONE THIS DOCBLOCK PROMISED, AND THE REASON IS WORTH THE
 * SENTENCE.** `08-cost-quota.md`'s Q9 says the rule admits "`money.ts` and `cost_gate.ts`, the
 * currency side keeping its own settle inside `resumeCostHold`". Written that way it would have
 * been RED the day it landed, on a site neither Q2 nor Q9 names: the streaming spine settles the
 * currency hold incrementally at `stream_extension.ts`, which is in neither admitted file. So the
 * currency settle moved HERE instead, as {@link settleCostMicros}, and the rule is one file rather
 * than two. What that buys beyond decidability is the defect this docblock used to describe as the
 * currency side's: it compared `micros > held` and discarded the outcome, in two places, and both
 * now read what the engine answered.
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

/**
 * The currency rail's settle, and the only other place in this package that calls `.settle(`.
 *
 * Q2's, not Q9's, and it exists because Q9's rule as written could not be true: the settle rule
 * admits this module and `cost_gate.ts`, and the streaming spine settles the currency hold
 * incrementally from a third file. Routing it here makes the rule one file wide and, more usefully,
 * gives the currency side the same arithmetic the token side got from MTR-01.
 *
 * **IT READS THE OUTCOME INSTEAD OF COMPARING, WHICH IS WHAT BOTH CALLERS USED TO DO WRONG.**
 * `resumeCostHold` compared `micros > held` against the reservation it had read, and the spine
 * compared `micros > cost.worstCaseMicros` against the plan's estimate; both then threw the
 * engine's answer away. Comparing re-implements the engine's clamp one layer out and disagrees with
 * it the day its rounding moves, and on the resumed path the two numbers are not even the same
 * quantity, because the hold was placed from a submit-time bound while the plan prices the real
 * document.
 *
 * **WHAT IT RETURNS IS WHAT WAS RECORDED, AND `null` MEANS NOBODY KNOWS.** The recorded figure is
 * `cumulativeMicros` less whatever the engine refused to record, which is the number an audit row
 * should carry as spend. A settle that threw returns nothing rather than the figure it handed over:
 * the old spine wrote `Math.min(micros, worstCase)` BEFORE the call and kept it whatever happened,
 * so a Redis blip left a row claiming a spend that was never recorded.
 *
 * The throw propagates, exactly as {@link settleTokens}'s does, because the two callers disagree
 * about failure and this mint must not make them agree: both swallow today, and both say in their
 * own words that a settle blip must never break a request the provider already served. Only the
 * COUNTER is fail-open here.
 */
export async function settleCostMicros(
  rail: TokenSettleRail,
  tenantId: string,
  reservation: QuotaReservation,
  cumulativeMicros: number,
  emit: MetricSink
): Promise<number | null> {
  const outcome: SettleOutcome = await rail.settle(reservation, cumulativeMicros)

  switch (outcome.kind) {
    case 'settled':
      // The clamp is the whole subject, and on the currency rail it has had a counter since the
      // module was written. What it has not had is the engine's own number.
      if (outcome.clampedBy > 0) safely(() => emit(tenantId, AI_COST_ESTIMATE_CLAMPED_METRIC, 1))
      return Math.max(0, cumulativeMicros - outcome.clampedBy)

    case 'inert':
      // An unbudgeted plan is a supported posture boot accepts with severity `info`. Nothing was
      // held, so nothing was recorded, and reporting a spend of zero would be a different claim.
      return null

    case 'reaped':
      // The hold's TTL fired before the settle arrived. Nothing was clamped because nothing was
      // held any more, and nothing was recorded either.
      return null

    case 'unavailable':
      // The engine could not be reached. NOT a clamp, and not a spend of zero: the request was
      // served and what it cost is simply unrecorded, which is the honest answer for an audit row.
      return null

    default:
      // A fifth member of `SettleOutcome` stops compiling here rather than falling through as a
      // silent no-op, which is what a new engine answer would otherwise be.
      return assertNever(outcome, 'currency settle outcome')
  }
}

/** The integer metric sink every call site already holds, spelled once. */
export type MetricSink = (tenantId: string, name: string, value: number) => void

/**
 * Run a best-effort side effect, swallowing whatever it throws. Metrics are never load-bearing.
 *
 * A SECOND COPY OF `cost_gate.ts`'s PRIVATE HELPER, AND THE END DATE IT WAS GIVEN TURNED OUT TO BE
 * WRONG. Q9 says to wrap the emit in "the existing `safely()` helper", and the existing one is
 * private to an 800-line request-path module, so wave 0 duplicated it and said the two would become
 * one when Q2 moved the currency settle here.
 *
 * Q2 moved the currency settle and the two did NOT become one. `cost_gate.ts` still needs its own,
 * for the orphaned-release counter in `resumeCostHold`'s `give`, which is not a settle and does not
 * belong in this module. Five lines of try/catch exist twice, permanently, because the alternative
 * is a shared module for one `try`/`catch` or an export that invites every file to swallow. Said
 * here rather than quietly left as a promise nobody checked.
 */
function safely(fn: () => void): void {
  try {
    fn()
  } catch {
    /* best-effort */
  }
}
