import { AI_GUARD_METADATA_MAX_CHARS, emitAiGuardEvent } from '../guards/ai_guard_audit.js'
import type { AiGuardReasonOf } from '../guards/ai_guard_registry.js'
import AIException from '../runtime/ai_exception.js'
import {
  AI_COST_ESTIMATE_CLAMPED_METRIC,
  AI_COST_MICROS_METRIC,
  AI_COST_QUOTA,
  AI_COST_RESERVE_ORPHANED_METRIC,
  AI_COST_TOKENS_PER_PRICE_UNIT,
  DEFAULT_AI_CHARS_PER_TOKEN,
  DEFAULT_AI_PRICE_BOOK_TIMEOUT_MS,
  DEFAULT_AI_COST_SOFT_THRESHOLD,
  MAX_AI_CHARS_PER_TOKEN,
  MAX_AI_COST_CALLS_PER_REQUEST,
  MAX_AI_IMAGE_PIXELS_PER_TOKEN,
  MAX_AI_PRICE_BOOK_TIMEOUT_MS,
} from '../config/constants.js'
// Q3: the ONE derivation the boot relation also calls, so the number boot refuses a configuration
// against and the number this reserve site asks for are the same arithmetic.
import { embeddingTokensFor } from '../config/bound_relations.js'
import type { AICostConfig, AiConfig, ModelPrice } from '../config/define_config.js'
// TYPE-ONLY, so the layering walker adds no `cost -> images` edge. See the note where
// `CostImage` used to be declared for why this is the geometry half of M1's brand and not the part.
import type { AdmittedImageGeometry } from '../images/image_gate.js'
import { runHostCallback, type HostCallFailure } from '../runtime/host_deadline.js'
import {
  settleCostMicros,
  wholeMicros,
  wholeTokens,
  type WholeMicros,
  type WholeTokens,
} from './money.js'
// Type-only, like the streaming spine's: importing a VALUE from the core `/services`
// barrel eagerly loads `@adonisjs/redis`, which throws in a bare unit runner.
import type {
  LimitOutcome,
  MeteringRail,
  QuotaReservation,
  UsageOutcome,
} from '@adonisjs-lasagna/sol/metering'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'

/**
 * The currency cost gate: the ONLY module in this package that resolves or applies a
 * price. Everything else deals in a resolved {@link CostPlan} and never sees the price it
 * came from, which is what invariant I10 and `check-ai-invariant-10.mjs` pin.
 *
 * That single-choke rule is not tidiness. The worked counter-example is in the
 * reference implementation this wave was designed against: it duplicated its price table
 * across `AIService.estimateCost` and `CostMeter.calculateCost`, so the number a request
 * was gated on and the number it was billed at could drift apart with nothing to notice.
 * One module resolves, one module applies, and a scan proves no third one exists.
 *
 * Three properties are load-bearing and each is easy to get wrong:
 *
 * There is no second reserve ledger. The currency budget is one more quota
 * (`aiCostMicros`) on the kernel's `QuotaService` rails, which already carry the
 * fail-closed reserve, the operator ceiling, the Redis Lua atomicity and the reservation
 * TTL. A ledger of our own would have to reproduce every one of those and would be the
 * one place they could disagree.
 *
 * The estimate is deliberately biased HIGH and corrected at settle. `settle` clamps to
 * its reservation, so an under-estimate is not a small error: spend past the hold simply
 * stops being recorded and the budget reads healthy while it is being blown. That is the
 * whole reason {@link MAX_AI_CHARS_PER_TOKEN} is a ceiling rather than a default.
 *
 * An unpriced model is a refusal, never a free pass. A model the host's price book does
 * not cover is one whose spend cannot be metered, and admitting it would put unbounded
 * invisible spend outside the budget this gate exists to be.
 */

/** The resolved, bounded settings the gate runs on. See {@link resolveCostSettings}. */
export interface CostSettings {
  /** Whether `config.ai.cost` is present at all. False means the whole rail is inert. */
  readonly enabled: boolean
  /** The operator's opaque accounting-currency label. Printed, never converted. */
  readonly currency: string
  /** Per-request ceiling in micros, or `Infinity` when the host set none. */
  readonly maxRequestMicros: number
  readonly softThresholdRatio: number
  readonly charsPerTokenEstimate: number
  readonly acknowledgeUnbudgeted: boolean
  /** How long the host's price book has to answer. See `AICostConfig.priceBookTimeoutMs`. */
  readonly priceBookTimeoutMs: number
}

/**
 * `CostImage` IS DELETED AND `AdmittedImageGeometry` REPLACES IT, which is M1 of `16-images.md`
 * taken in the one shape that keeps this module's own rule.
 *
 * What `CostImage` said about itself was load-bearing: "deliberately not an `AIContentPart`: the
 * estimator needs two numbers and must never be able to reach the bytes, so the only thing that
 * crosses into the pricing module is the size of the picture". What it could not say is where the
 * two numbers came from, so any `{ width, height }` priced, including a geometry nothing had
 * bounded. M1's statement replaces it with `AdmittedImagePart`, which carries `bytes`, and
 * `16-images.md`'s own honesty bound cites this rule as a blocker for a different row, so taking
 * the sentence literally would have deleted a documented property to satisfy a sentence about a
 * brand.
 *
 * `AdmittedImageGeometry` is the part's geometry half, branded on the same non-exported symbol, so
 * an `AdmittedImagePart` is assignable to it structurally and nothing at a call site changes. Both
 * halves hold: only the admission can produce a priced geometry, and the estimator still has no
 * byte in its type.
 *
 * Imported and NOT re-exported from here. `CostImage` was never published either, so nothing moves
 * at the surface, and a re-export would be the side door ABI-08 found on its first run: a name
 * leaving through a module that does not own its directory.
 */

/**
 * The two numbers the ARITHMETIC needs, which is one level below the door that requires the proof.
 *
 * THE BRAND GOES ON THE DOOR AND NOT ON EVERY HELPER, and drawing that line is a decision rather
 * than a convenience. `CostEstimateInput.images` and `CostGateInput.images` are where a request's
 * geometry enters the pricing rail, so those are what M1's sentence is about: "an image becomes a
 * message part, a provider payload or a price only as a value the admission minted".
 * {@link estimateImageTokens} is pure arithmetic over area that neither admits nor sends anything,
 * and `Pick` drops the brand deliberately, so a unit case can still hand it two numbers. Branding
 * it as well would have put the proof on a function whose answer is a token count, and the churn
 * would have been forty call sites restating a property the door already holds, which is exactly
 * the trade X5 declined when it refused `AuditColumn<N>`.
 */
export type ImageArea = Pick<AdmittedImageGeometry, 'width' | 'height'>

/** What a price is applied to. Pure data, so the arithmetic below unit-tests on its own. */
export interface CostEstimateInput {
  /** Characters of the assembled prompt, already bounded by `maxPromptChars`. */
  readonly promptChars: number
  /** The RESOLVED output cap for this call, i.e. the same worst case the token rail holds. */
  readonly maxOutputTokens: number
  readonly charsPerTokenEstimate: number
  readonly price: ModelPrice
  /** The images riding this request, if any. Priced by area, never by byte count. */
  readonly images?: readonly AdmittedImageGeometry[]
  /**
   * How many whole provider calls this request is ALLOWED to make. One unless the
   * caller runs a loop: an extraction is one attempt plus its re-asks, a tool-using
   * chat is one call per round.
   *
   * It multiplies the whole per-call figure rather than the output side, and that
   * distinction is the reason it exists. Multiplying `maxOutputTokens` by the loop
   * count (which is what both callers used to do) scales one of the three terms and
   * leaves the other two charged once, while every call in the loop pays the request
   * fee and the whole input charge again. The estimate then sits below what the
   * request can actually commit, and since `settle` clamps to the reservation, the
   * spend past it simply stops being recorded.
   */
  readonly calls?: number
  /**
   * The most one call may leave in the NEXT call's prompt, for a request that makes
   * several. Ignored when {@link calls} is one, because there is no next call.
   *
   * A tool loop grows its own prompt: every round re-sends the model's previous answers
   * and every tool result collected so far, and the vendor charges input on all of it
   * again. The growth is triangular rather than linear, which is why it is expressed
   * per call and summed here instead of being handed over as one number each caller
   * had to work out for itself. Both halves come from ceilings the host already set,
   * so this is the worst case a validated configuration permits, and `settle` gives
   * back whatever the rounds did not really carry.
   */
  readonly carryPerCall?: {
    /** Output tokens one call may leave behind, i.e. the answer it just produced. */
    readonly outputTokens: number
    /** Characters one call may add beyond that, i.e. the tool results it collected. */
    readonly chars: number
  }
}

/**
 * What a request has ACTUALLY sent, as the meter reads it. Named rather than positional
 * because two of its three members were added after the first, and a positional meter
 * could not have grown to carry them without breaking every caller.
 */
export interface CostProgress {
  /** Cumulative OUTPUT tokens reported so far, across every call this request has made. */
  readonly outputTokens: number
  /**
   * How many provider calls have been DIALED. Absent means one, which is what a
   * single-shot caller means by saying nothing.
   *
   * Zero is a real answer here, unlike in the estimate: a producer that was aborted
   * before it reached the provider dialed nothing, and charging it the request fee
   * plus a whole input side would put money nobody spent on an append-only row.
   */
  readonly calls?: number
  /**
   * Characters this request appended to the prompt AFTER its first call, summed over
   * every later call that re-sent them.
   *
   * A tool loop is the shape that needs it: round two carries the model's own answer
   * and the tool results, round three carries both rounds' worth, and the vendor
   * charges input on every one of them. Absent for a single-call request, whose whole
   * input side was known before it started.
   */
  readonly extraPromptChars?: number
}

/**
 * Cumulative micros for a request at the progress it has reached. Closed over the
 * resolved price, so a caller meters progress without ever holding a price.
 */
export type CostMeter = (progress: CostProgress) => WholeMicros

/**
 * One request's resolved cost position: the quota to hold against, the worst case to
 * hold, and the meters that turn progress into money. Carries no price.
 *
 * Two meters because the two egress shapes settle from different numbers. A streamed
 * completion learns its OUTPUT token count as it goes, on top of an input side that was
 * fixed before the call; an embedding has no output side at all and reports its real
 * INPUT token count when it answers, which is better than the estimate and should replace
 * it. One meter would have forced one of the two to settle from a number it does not have.
 */
/**
 * The two brands, and X8 is the whole of their reason: a money figure carries its SCOPE in its
 * type.
 *
 * Both are `WholeMicros` underneath, so arithmetic and comparison are unchanged and nothing is
 * wrapped. `declare const` for the same reason {@link WholeMicros} gives: the brand carries
 * nothing at runtime and the value is a plain number that gets compared, summed, reserved and
 * written to an append-only row.
 *
 * ## WHAT GOES WRONG WITH ONE TYPE, measured rather than imagined
 *
 * `worstCaseMicros` is what ALL N calls of a request can commit, and it is what every repair
 * attempt reserved. Attempt one holds the whole aggregate, settles what it actually spent and
 * gives the rest back; attempt two then asks for the whole aggregate again against a wallet that
 * is now short by what attempt one spent, and is DENIED a request the gate had already approved
 * for N calls. The hold and the aggregate are different quantities that were the same number, and
 * nothing in the type system could say so.
 *
 * `CallHold` is what ONE `spine.stream()` reserves, minted only by {@link nextCallHold}. So
 * `hold: plan.worstCaseMicros` is a type error at the one place that used to write it, while the
 * three legitimate aggregate reads (the audit row's `estimatedCostMicros`, the over-cap refusal
 * and `hasCostToHold`) keep compiling. That is why X8 drops the first design's syntactic guard:
 * it would have gone red on all three, and a scan needing a carve-out for correct code is a scan
 * that will be silenced.
 */
declare const REQUEST_SCOPE: unique symbol
declare const CALL_SCOPE: unique symbol

/** What the whole request may commit, over all of its calls. See the brands' docblock. */
export type RequestWorstCase = WholeMicros & { readonly [REQUEST_SCOPE]: 'requestWorstCase' }

/** What ONE call reserves, minted only by {@link nextCallHold}. See the brands' docblock. */
export type CallHold = WholeMicros & { readonly [CALL_SCOPE]: 'callHold' }

export interface CostPlan {
  readonly quota: string
  /**
   * The pre-flight worst-case estimate for the WHOLE request, in micros.
   *
   * Whole request, not one call: a request that is allowed to make several (an
   * extraction's re-asks, a tool loop's rounds) reserves what all of them together
   * can commit. {@link meter} is the other half of that pair and reads per CALL, so
   * a caller that settles once per call settles against a hold big enough for every
   * one of them.
   *
   * X8. It is a {@link RequestWorstCase} now and NOT what gets reserved: what gets reserved is a
   * {@link CallHold} from {@link nextCallHold}. For a one-call request the two are the same
   * number, which is every caller but the extraction repair loop.
   */
  readonly worstCaseMicros: RequestWorstCase
  /**
   * What a hold must cover from `round` onward, re-estimated rather than subtracted.
   *
   * X8's mint, as a CLOSURE over the resolved estimate for the reason `meter` beside it is one:
   * `cost_gate.ts` is the single pricing choke that invariant I10 pins, and the alternative,
   * putting the estimate input on the published plan, would hand a price object to every module
   * that holds a plan. The spine's own docblock says no price literal or price object ever
   * reaches it.
   *
   * RE-ESTIMATED AND NOT SUBTRACTED, which is the half that makes it correct whether or not
   * `carryPerCall` is set. A loop's carried prompt grows triangularly, so the remaining calls of
   * a five-round request do not cost four fifths of the whole; subtracting money would be wrong
   * in a direction that depends on a host's configuration. Running the estimator again over the
   * remaining rounds is right in both configurations and costs nothing a request can notice.
   *
   * Called through {@link nextCallHold} rather than directly, so the brand has one producer.
   */
  readonly holdFrom: (round: number) => CallHold
  /** Estimated input tokens, folded into every {@link meter} reading. Recorded for calibration. */
  readonly inputTokens: WholeTokens
  readonly currency: string
  /**
   * Progress to cumulative micros, for a streamed completion.
   *
   * It prices what {@link CostProgress} describes: the request fee and the whole input
   * side once per CALL, the appended prompt of a loop's later calls, and the output
   * tokens produced. A caller that reports nothing but its output tokens is metered as
   * the one call it is, which is every caller that does not loop.
   */
  readonly meter: CostMeter
  /** Actual input tokens to micros, ignoring the estimate. For an embedding egress. */
  readonly meterInput: (actualInputTokens: number) => WholeMicros
}

/**
 * What a request ACTUALLY cost, in micros, or null when no governor was configured and
 * there is therefore no number to report.
 *
 * It is a shape, not a calculation, and it took three wrong calculations to get here.
 * The figure is what the SPINE settled, summed over the attempts this request made,
 * because the spine is the only thing that knows: it holds the reservation, meters the
 * egress, and settles it in a `finally` that runs on every path including the ones that
 * throw. Every attempt to re-derive that number from what the controller could see was
 * wrong in a different direction.
 *
 * `plan.meter(tokensSpent)` is wrong at zero: {@link CostPlan.meter} folds in the
 * per-request fee and the whole estimated INPUT charge, so `meter(0)` is positive. On a
 * request the provider never received that is money nobody spent, written onto an
 * append-only row beside the `estimatedCostMicros` it is supposed to be compared
 * against. Keying it on an attempt COUNT was wrong the other way twice over: an attempt
 * is counted before the spine is consulted, and the spine's `failed_preflight` covers
 * both "refused before any byte" and "dialed, then failed before the first fragment" —
 * the second of which has already been billed. And metering cumulative tokens once
 * loses the per-request fee of every re-ask in a repair loop, since that fee is charged
 * per CALL.
 *
 * So there is no inference left here. Null means unmetered; a number means that is what
 * the reservations settled at.
 */
export function actualSpentMicros(
  plan: Pick<CostPlan, 'meter' | 'worstCaseMicros'> | null,
  spend: { readonly micros: number }
): number | null {
  if (plan === null) return null
  return spend.micros
}

/** The quota rail a non-streaming hold runs on (structurally satisfied by QuotaService). */
export type CostQuotaRail = Pick<MeteringRail, 'reserve' | 'settle' | 'release'>

/**
 * A placed currency hold for a NON-streaming egress (an embed, a retrieval query embed).
 *
 * The streaming spine has its own copy of this logic because it has to settle
 * incrementally as fragments arrive; these calls are one round trip, so they settle once.
 * Both obey the same two rules: the money is reserved before the tokens and given back if
 * the token reserve fails, and every settle and release is fail-open because a hold that
 * could break the request it protects is worse than no hold.
 */
export interface CostHold {
  readonly worstCaseMicros: number
  /** Reconcile from the provider's reported input tokens and return the remainder. */
  settleAndRelease(actualInputTokens: number): Promise<void>
  /** Return the hold having spent nothing (the call never happened). */
  release(): Promise<void>
}

/** A tenant's position against its currency budget, for the read surface and the headers. */
export interface CostBudgetSnapshot {
  /** The plan limit in micros, or null when the quota is unbudgeted (nothing to enforce). */
  readonly limit: number | null
  readonly spent: number
  /** `limit - spent`, floored at zero, or null when unbudgeted. */
  readonly remaining: number | null
  readonly currency: string
  /** The absolute micros figure the soft threshold sits at, or null when unbudgeted. */
  readonly softThreshold: number | null
  /** Whether `spent` has already crossed {@link softThreshold}. */
  readonly warned: boolean
}

/** The narrow quota-read seam the budget snapshot needs (structurally satisfied by QuotaService). */
export type CostBudgetQuota = Pick<MeteringRail, 'getLimit' | 'getUsage'>

/**
 * Fold `config.ai.cost` into resolved settings. Absent means inert, and every present
 * value has already been shape-validated at boot, so the clamps here are the second line
 * rather than the first.
 */
export function resolveCostSettings(cost: AICostConfig | undefined): CostSettings {
  return {
    enabled: cost !== undefined,
    currency: cost?.currency ?? '',
    maxRequestMicros: cost?.maxRequestMicros ?? Number.POSITIVE_INFINITY,
    softThresholdRatio: cost?.softThresholdRatio ?? DEFAULT_AI_COST_SOFT_THRESHOLD,
    // Clamped DOWNWARD only. A host that asks for more characters per token is asking to
    // under-reserve; boot already refused that, and this is what holds if it ever does not.
    charsPerTokenEstimate: Math.min(
      cost?.charsPerTokenEstimate ?? DEFAULT_AI_CHARS_PER_TOKEN,
      MAX_AI_CHARS_PER_TOKEN
    ),
    acknowledgeUnbudgeted: cost?.acknowledgeUnbudgeted === true,
    // Clamped DOWNWARD only, like the divisor above and for the same shape of reason: a host that
    // asks for a longer wait is asking to hold a request open before anything has been chosen,
    // reserved or dialled. Boot already refused a value over the ceiling, and this is what holds
    // if it ever does not.
    priceBookTimeoutMs: Math.min(
      cost?.priceBookTimeoutMs ?? DEFAULT_AI_PRICE_BOOK_TIMEOUT_MS,
      MAX_AI_PRICE_BOOK_TIMEOUT_MS
    ),
  }
}

/**
 * Estimated input tokens for a bounded prompt. Ceiling division, so a short prompt is
 * never estimated at zero tokens and a request can never look free.
 */
export function estimateInputTokens(promptChars: number, charsPerToken: number): WholeTokens {
  const chars = Number.isFinite(promptChars) ? Math.max(0, Math.floor(promptChars)) : 0
  const divisor = Math.max(1, Math.min(Math.floor(charsPerToken) || 1, MAX_AI_CHARS_PER_TOKEN))
  return wholeTokens(chars / divisor)
}

/**
 * The `aiTokens` an embedding reservation must hold for a given character bound.
 *
 * Q3 (D5-I3): THE TWO HALVES OF ONE RESERVATION READ THE SAME BOUND AND THE SAME DIVISOR, and
 * before this they read neither. The currency half estimated over the real characters, through
 * `enforceCostGate`'s `promptChars`; the token half reserved `maxEmbeddingTokens` per chunk, a
 * free-standing 512 that no bound and no divisor produced. On the `sourceUrl` path the gap was
 * about 500x: the whole fetched document goes in as ONE text, so one chunk's 512 tokens stood in
 * for a megabyte.
 *
 * Under-reserving is not merely imprecise. `QuotaService.settle` clamps a settle to its
 * reservation, so the excess is not overspent, it stops being RECORDED, and a budget reads healthy
 * while it is being blown. That is why the honest figure is a refusal rather than a correction.
 *
 * It is the one reader of `embeddingTokensFor`, which the boot relation also calls, so the number
 * boot refuses a configuration against and the number the reserve site asks for are the same
 * arithmetic rather than two authors agreeing. `settings.charsPerTokenEstimate` is already clamped
 * downward by `resolveCostSettings`, which is what makes the divisor the HOST's and never the
 * ceiling constant: on `charsPerTokenEstimate: 2` the currency side reads characters over 2, and
 * so does this.
 */
export function estimateEmbeddingTokens(chars: number, settings: CostSettings): WholeTokens {
  const bounded = Number.isFinite(chars) ? Math.max(0, Math.floor(chars)) : 0
  return wholeTokens(embeddingTokensFor(bounded, settings.charsPerTokenEstimate))
}

/**
 * Estimated input tokens for the images on a request: each one's area over the
 * model's declared pixels-per-token, ceiling-divided so no picture is free.
 *
 * Area, not bytes. The base64 of a photograph is on the order of a million
 * characters, and running that through the character estimator would price one
 * image like a novel; a PNG of the same picture at a different compression level
 * would price differently again, which is the giveaway that bytes were never the
 * unit.
 *
 * **`null` MEANS THIS SIDE CANNOT BE MEASURED, AND Q1 IS WHY IT IS NOT A NUMBER.** Both arms
 * below used to answer `Number.POSITIVE_INFINITY`, which is this bundle's R6 shape inside the
 * function that prices pictures: "I cannot say" wearing the representation of an answer. Zero was
 * never the alternative, since free is the one estimate nothing can correct later, but infinity is
 * not safe either, and the reason is measured rather than argued. A host that sets no
 * `maxRequestMicros` has a cap of `Infinity`, so `worstCaseMicros > settings.maxRequestMicros`
 * compares `Infinity > Infinity`, finds it NOT greater, admits the request and reserves a hold of
 * `Infinity` micros, which core's `Math.floor(worst) > 0` precondition accepts. A whole-number
 * brand cannot carry infinity, so typing the absence is what the invariant's own title forces, and
 * {@link enforceCostGate} turns it into the 402 that this arm's own comment claimed happened
 * upstream.
 *
 * The no-divisor arm IS refused before this function, by the gate's `image_price_unknown` check.
 * The zero-dimension arm is the one that claim did not cover: `image_gate.ts:368` refuses an
 * unmeasurable prepared image one layer out, and this is the backstop for a caller that reaches
 * the arithmetic without passing it.
 */
export function estimateImageTokens(
  images: readonly ImageArea[],
  pixelsPerToken: number | undefined
): WholeTokens | null {
  if (images.length === 0) return wholeTokens(0)
  if (typeof pixelsPerToken !== 'number' || !Number.isFinite(pixelsPerToken) || pixelsPerToken <= 0)
    return null
  // No floor and no `Math.max(1, ...)`: the divisor is used at the precision the price book
  // declared. Flooring it turned a declared 0.5 pixels per token into a divisor of zero, which the
  // clamp below then raised to 1, so the most expensive divisor a host can declare priced an image
  // at its area instead of at twice it. The gate has already refused a non-positive divisor by the
  // time a request reaches here, so the clamp was guarding a state that cannot arrive.
  const divisor = Math.min(pixelsPerToken, MAX_AI_IMAGE_PIXELS_PER_TOKEN)
  let tokens = 0
  for (const image of images) {
    const width = Number.isFinite(image.width) ? Math.max(0, Math.floor(image.width)) : 0
    const height = Number.isFinite(image.height) ? Math.max(0, Math.floor(image.height)) : 0
    // A part with no dimensions cannot be estimated, and the request that carries
    // one is refused upstream rather than charged nothing here.
    if (width === 0 || height === 0) return null
    tokens += Math.ceil((width * height) / divisor)
  }
  return wholeTokens(tokens)
}

/**
 * The whole arithmetic surface of the governor, as one pure total function.
 *
 * It is worst case on both sides: every estimated input token is charged, and every output
 * token the caller is ALLOWED to produce is charged as though it were produced. The output
 * side is what makes the reservation a real ceiling rather than a guess, and `settle`
 * gives back whatever the call did not use.
 *
 * Rounds UP to whole micros, and since Q1 that is the TYPE rather than this sentence. The
 * rounding happens once, here, at the exit, because every interior term is an ordinary `number`:
 * `priceFloor` hands back a price component exactly as the host declared it, so a `requestMicros`
 * of `0.4` multiplied by a call count is still fractional and used to leave this function that
 * way. Rounding down, or not at all, would let a stream of small requests each shave a fraction
 * and settle to less than they cost.
 *
 * `null` when the input side cannot be measured; see {@link estimateImageTokens}.
 */
export function estimateWorstCaseMicros(input: CostEstimateInput): WholeMicros | null {
  const inputTokens = estimateTotalInputTokens(input)
  if (inputTokens === null) return null
  const outputTokens = Number.isFinite(input.maxOutputTokens)
    ? Math.max(0, Math.floor(input.maxOutputTokens))
    : 0
  const perCall =
    priceFloor(input.price.requestMicros) +
    perThousand(inputTokens, input.price.inputMicrosPerKToken) +
    perThousand(wholeTokens(outputTokens), input.price.outputMicrosPerKToken)
  // Whole calls, so the whole figure. Every term of it is charged again by the next
  // call in a loop, including the two that do not vary with the answer's length.
  const calls = resolveCalls(input.calls)
  return wholeMicros(
    perCall * calls +
      perThousand(carriedInputTokens(input, calls), input.price.inputMicrosPerKToken)
  )
}

/**
 * The prompt a looping request re-sends to itself, in tokens, over all of its calls.
 *
 * Call `i` carries what the `i - 1` calls before it produced, so the total is
 * `carry x (1 + 2 + ... + (calls - 1))`, the triangular number. Charging `carry x calls`
 * would over-reserve by nearly a factor of two on a long loop, and charging it once
 * would leave most of the growth unreserved. Neither is the shape of the bill.
 */
function carriedInputTokens(input: CostEstimateInput, calls: number): WholeTokens {
  const carry = input.carryPerCall
  if (carry === undefined || calls < 2) return wholeTokens(0)
  const perCall =
    Math.max(0, Number.isFinite(carry.outputTokens) ? Math.floor(carry.outputTokens) : 0) +
    estimateInputTokens(carry.chars, input.charsPerTokenEstimate)
  return wholeTokens(perCall * ((calls * (calls - 1)) / 2))
}

/**
 * The whole input side in tokens: the prompt's characters plus the images' area.
 * One function so the reservation and the meter can never be computed from two
 * different totals, which is the drift I10 spends a scan preventing.
 */
export function estimateTotalInputTokens(input: CostEstimateInput): WholeTokens | null {
  const images = estimateImageTokens(input.images ?? [], input.price.imagePixelsPerToken)
  if (images === null) return null
  return wholeTokens(estimateInputTokens(input.promptChars, input.charsPerTokenEstimate) + images)
}

/**
 * Micros for `tokens` at a per-1000-token rate, rounded up to a whole micro.
 *
 * The token argument is branded, so a fractional or non-finite count cannot reach the
 * multiplication. A provider reporting `12.5` tokens used to put a fraction into the micros total
 * through this expression, past a docblock promising whole micros.
 */
function perThousand(tokens: WholeTokens, microsPerKToken: number): WholeMicros {
  const rate = priceFloor(microsPerKToken)
  if (rate === 0 || tokens <= 0) return wholeMicros(0)
  return wholeMicros((tokens * rate) / AI_COST_TOKENS_PER_PRICE_UNIT)
}

/**
 * How many calls to price, coerced.
 *
 * Absent or unreadable means one, which is what every single-shot caller means by
 * saying nothing. A finite value is floored to a whole call, never below one, and
 * never above {@link MAX_AI_COST_CALLS_PER_REQUEST}, which is derived from the two
 * loop ceilings so configuration cannot reach it. The clamp is unreachable from a
 * validated config on purpose: it is here so a caller bug produces a bounded number
 * rather than `NaN` micros, which would pass the per-request cap comparison and then
 * reserve nothing readable.
 */
function resolveCalls(calls: number | undefined): number {
  if (typeof calls !== 'number' || !Number.isFinite(calls)) return 1
  return Math.min(Math.max(1, Math.floor(calls)), MAX_AI_COST_CALLS_PER_REQUEST)
}

/**
 * How many calls to BILL, coerced.
 *
 * Deliberately not {@link resolveCalls}, and the difference is zero. An estimate is a
 * ceiling on a request that has not run, and no request makes fewer than one call, so
 * zero there would be a hold of nothing. A meter reports a request that HAS run, and
 * a producer aborted before it reached the provider really did dial nothing: charging
 * it the request fee and a whole input side would write money nobody spent onto an
 * append-only row, which is a mistake this package has already made three ways.
 */
function dialedCalls(calls: number | undefined): number {
  if (calls === undefined) return 1
  if (!Number.isFinite(calls)) return 1
  return Math.min(Math.max(0, Math.floor(calls)), MAX_AI_COST_CALLS_PER_REQUEST)
}

/** A price component, coerced to a non-negative finite number. A malformed one is caught earlier. */
function priceFloor(value: number | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0
}

/** Narrow an unknown price-book return to a usable {@link ModelPrice}; anything else refuses. */
function isModelPrice(value: unknown): value is ModelPrice {
  if (typeof value !== 'object' || value === null) return false
  const v = value as Record<string, unknown>
  return (
    isPriceComponent(v.inputMicrosPerKToken) &&
    isPriceComponent(v.outputMicrosPerKToken) &&
    (v.requestMicros === undefined || isPriceComponent(v.requestMicros)) &&
    // A divisor, unlike a rate, may not be zero: zero pixels per token is either a
    // division by zero or a free image, and both are refusals rather than prices.
    (v.imagePixelsPerToken === undefined || isPositiveDivisor(v.imagePixelsPerToken))
  )
}

function isPositiveDivisor(value: unknown): boolean {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
}

function isPriceComponent(value: unknown): boolean {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

/**
 * Refuse an unpriceable request: emit the guard once with the tenant, then throw the
 * pinned 402. The two refusals get their own functions rather than one with a code
 * parameter so each guard id appears as a LITERAL at its emission site, which is what the
 * registry's `guardFile` contract is checked against.
 */
/**
 * Why a request could not be priced, as a closed vocabulary.
 *
 * It was `reason: string` on `denyUnpriced`, and the reason reaches a guard's
 * metadata, which is what an operator alerts and groups on. A free string there is
 * a dashboard that gains a new bucket whenever somebody types a different word, so
 * the eight this gate actually raises are written down. X2 added the three at the
 * top by making the price book's three causes a total map rather than a ternary.
 */
export type AiUnpricedReason =
  | 'request_aborted'
  | 'price_book_timeout'
  | 'price_book_error'
  | 'model_unresolved'
  | 'model_unpriced'
  | 'malformed_price'
  | 'image_price_unknown'
  | 'image_unmeasurable'
  // M1. The estimate is arithmetic over two host-supplied numbers and a geometry, and nothing
  // checked that the product is representable. A host at both new pixel ceilings against the
  // smallest divisor a price book may declare can drive the worst case past
  // `Number.MAX_SAFE_INTEGER`, where a comparison against a cap stops meaning anything and a
  // reservation is a number core will floor into something else. It is a RUNTIME refusal and not a
  // boot one because the crossing needs the price book, which the host fetches per request.
  | 'estimate_unrepresentable'

/**
 * THE SLICE IS GONE HERE TOO, and this is the site that explains the `derived` arm of
 * {@link AiGuardReasons}. `AiUnpricedReason` is a nine-member closed union whose longest word is
 * 24 characters, and `reason.slice(0, 64)` over it bounded nothing while widening the payload to
 * `string`. So a vocabulary another type already owned reached the event bus as free-form text,
 * and this registry could not have named an owner for it while that line stood.
 */
function denyUnpriced(
  tenant: TenantModelContract,
  reason: AiUnpricedReason,
  message: string
): never {
  emitAiGuardEvent('guard.ai_cost_price_unknown', {
    tenantId: tenant.id,
    metadata: { reason },
  })
  throw new AIException('cost_price_unknown', message)
}

/**
 * Refuse a request whose worst case is over the per-request cap. See {@link denyUnpriced}.
 *
 * ONE WORD, AND THE SLICE IS GONE. The bound was applied to a `string` parameter whose single
 * caller passes a literal, so it bounded nothing and cost the type: B5 of `13-config-boot.md`
 * narrows this from the registry, and `AI_GUARD_METADATA_MAX_CHARS` belongs on a value a model or
 * a host authored rather than on a word written twelve lines away.
 */
function denyOverCap(
  tenant: TenantModelContract,
  reason: AiGuardReasonOf<'guard.ai_cost_cap_exceeded'>,
  message: string
): never {
  emitAiGuardEvent('guard.ai_cost_cap_exceeded', {
    tenantId: tenant.id,
    metadata: { reason },
  })
  throw new AIException('cost_cap_exceeded', message)
}

/** What one call needs priced. `maxOutputTokens` is 0 for an embedding egress. */
export interface CostGateInput {
  readonly tenant: TenantModelContract
  readonly provider: string
  readonly model: string
  readonly promptChars: number
  readonly maxOutputTokens: number
  /**
   * The images this request carries, by geometry. Absent or empty for every
   * text-only call, which is every call the spine made before vision existed, so
   * the priced result is byte-for-byte what it was.
   */
  readonly images?: readonly AdmittedImageGeometry[]
  /** How many whole provider calls this request may make. See {@link CostEstimateInput.calls}. */
  readonly calls?: number
  /** What each call leaves in the next one's prompt. See {@link CostEstimateInput.carryPerCall}. */
  readonly carryPerCall?: CostEstimateInput['carryPerCall']
  /**
   * The caller's own deadline, which this gate composes its price-book race on top of.
   *
   * REQUIRED, and Q6 is why: the race needs a parent, and a parent nobody passes is a race that
   * only ever fires on the timeout. Every caller has one, because every caller of this gate is on a
   * request path. What a caller supplies here is the signal that says the REQUEST is over; the
   * price book's own deadline comes from `cost.priceBookTimeoutMs` and is composed with it.
   */
  readonly signal: AbortSignal
}

/**
 * What the price book said about one model, as three answers rather than two.
 *
 * Q5 of `08-cost-quota.md`, and the vocabulary is the invariant. `isModelPriced` returned a
 * boolean over three outcomes: the book covers this model, the book does not cover it, and the
 * book could not be asked. The router read the fold as the middle member, so a price-book outage
 * was recorded as a pricing DECISION: the candidate was dropped `unpriced`, the operator read that
 * their catalog was not priced, and the consent gate that exists for "the provider we prefer
 * cannot serve this" was never armed, because nothing had gone down as far as the router could
 * see.
 *
 * Declared here and not in `runtime/`, because `cost_gate.ts` owns the price question by I10 and
 * the one module outside this rail that needs the word, `egress/model_router.ts`, needs it as a
 * TYPE: `egress -> cost` is not an edge of `AI_MODULE_GRAPH` and a type-only import adds none,
 * which is the same reading the dlp slice of `10-compliance-erasure.md` arrived at from the other
 * direction. Nothing outside this file reads the ARRAY.
 */
export const AI_PRICE_VERDICTS = ['priced', 'unpriced', 'unavailable'] as const

/** One of the three answers. See {@link AI_PRICE_VERDICTS}. */
export type AiPriceVerdict = (typeof AI_PRICE_VERDICTS)[number]

/**
 * What the host's price book says about this model for this tenant.
 *
 * **THE NAME IS THE MECHANISM AND THAT IS NOT A STYLE CHOICE.** This was `isModelPriced`, and Q5
 * is a RENAME rather than a return-type change because of the boolean-widening trap: this repo
 * enables no `strict-boolean-expressions`, control-checked in `eslint.config.js`, and all three
 * members are non-empty truthy strings. Widening the return type while the name stayed would have
 * left `if (await seams.isPriced(...))` compiling at the router's budget filter, unconditionally
 * true, admitting every candidate and switching the filter off in silence. Removing the symbol
 * removes that option: there is no expression at the call site that both compiles and ignores the
 * distinction. The foundation's discipline rule 11 exists because of this invariant.
 *
 * The router's budget filter lives here rather than there for the reason it always did: this is
 * the only module in the package allowed to ask the price book anything, which I10 spends a scan
 * on, and moving one more caller into it would put the question in two places even though only one
 * of them applies an answer. It returns a verdict and never the price, so nothing outside this
 * file can hold one.
 *
 * `'priced'` when the governor is not configured at all: a deployment with no price book has not
 * declared any model unaffordable, and filtering every candidate out on a rail nobody turned on
 * would be the opposite of inert.
 *
 * **A MALFORMED PRICE IS `'unavailable'` AND NOT `'unpriced'`, WHICH IS A CHANGE FROM THE
 * BOOLEAN.** The old predicate folded `null` and a malformed shape together as `false`, because a
 * boolean has nowhere to put the difference. They are different facts: `null` is the book's
 * documented way of saying this model is not covered, and a shape that fails {@link isModelPrice}
 * is the book failing to answer, which is a host bug and has the same standing as a throw. The
 * consequence is deliberate: a book that returns garbage arms the consent gate and reports
 * `price_unavailable`, instead of telling an operator that their catalog is unpriced.
 *
 * It emits NOTHING. A candidate the price book does not cover is a candidate that lost, not a
 * request that was refused, and `guard.ai_cost_price_unknown` counts refusals. When the request
 * really is unpriceable, {@link enforceCostGate} refuses it on the chain stage where the money is
 * held, from the one emission site, with the model that was actually going to be dialed.
 */
export async function resolveModelPriceVerdict(
  tenant: TenantModelContract,
  lookup: { readonly provider: string; readonly model: string },
  ai: AiConfig | undefined,
  signal: AbortSignal
): Promise<AiPriceVerdict> {
  const cost = ai?.cost
  if (cost === undefined) return 'priced'
  if (lookup.model.length === 0) return 'unpriced'
  const settings = resolveCostSettings(cost)
  // Q6: raced, not delegated. The router probes this once per candidate, so an unbounded price book
  // multiplied the wait by the candidate count before anything was chosen.
  const call = await runHostCallback({
    parent: signal,
    timeoutMs: settings.priceBookTimeoutMs,
    label: 'the ai price book',
    work: (deadline) => Promise.resolve(cost.priceBook(tenant, lookup, { signal: deadline })),
  })
  if (!call.ok) return PROBE_VERDICT_BY_CAUSE[call.cause]
  const resolved: unknown = call.value
  if (resolved === null) return 'unpriced'
  return isModelPrice(resolved) ? 'priced' : 'unavailable'
}

/**
 * What a price probe that did not answer tells the router, total over
 * {@link HostCallFailure}.
 *
 * ALL THREE ARE `unavailable` AND THE COLLAPSE IS THE RIGHT ANSWER HERE, which is
 * why it is written out. This is a per-candidate PROBE and its verdict is about one
 * model: a price book that threw, one that ran out of time and a caller that went
 * away have each told the router nothing about this candidate, and none of them is
 * evidence about the others, so the walk continues either way. If every candidate
 * lands here the cost gate refuses the request with the 402 and the guard it
 * already owns, which is where the cause does matter and is read.
 */
const PROBE_VERDICT_BY_CAUSE: Record<HostCallFailure, AiPriceVerdict> = {
  caller_aborted: 'unavailable',
  seam_deadline: 'unavailable',
  seam_threw: 'unavailable',
}

/**
 * The fail-closed gate's own reason, per cause, total over {@link HostCallFailure}.
 *
 * Three reasons for three causes, which this site already had as a nested ternary
 * and is the one place in the package that got the abort arm right: a client that
 * hung up is `request_aborted` and not the price book failing, so an operator is
 * not sent after a rail that was answering fine.
 */
const GATE_REASON_BY_CAUSE: Record<HostCallFailure, AiUnpricedReason> = {
  caller_aborted: 'request_aborted',
  seam_deadline: 'price_book_timeout',
  seam_threw: 'price_book_error',
}

/**
 * The fail-closed pre-flight: resolve a price, estimate the worst case, check it against
 * the per-request cap, and hand back the plan the reservation is made from.
 *
 * Returns `null` when `config.ai.cost` is absent, which is the inert path and the only
 * way this function admits a call without a price. Mirrors `resolvePosture` in
 * `residency_gate.ts`: a host callback that throws, hangs on a bad shape, or answers
 * `null` refuses the egress rather than letting a resolver bug quietly permit it.
 *
 * It runs BEFORE any reservation on every path, so a refusal costs zero held budget and
 * zero provider socket.
 */
export async function enforceCostGate(
  input: CostGateInput,
  ai: AiConfig | undefined
): Promise<CostPlan | null> {
  const cost = ai?.cost
  if (cost === undefined) return null
  const settings = resolveCostSettings(cost)

  // A model we cannot name is a model we cannot price. This only happens when the request
  // named none AND the provider exposes no default, and it refuses rather than asking the
  // price book about the empty string, which would quietly become whatever that host's
  // fallback price is. Naming a `defaultModel` on the provider block fixes it.
  if (input.model.length === 0) {
    denyUnpriced(
      input.tenant,
      'model_unresolved',
      'Refusing the request: no model could be resolved for this call, so it cannot be priced.'
    )
  }

  // Q6: what the invariant asks for is that a blown deadline reads as its own reason rather than as
  // a failure. THIS SITE IS THE PRECEDENT THE WHOLE RAIL FOLLOWS: of the four that told the three
  // causes apart by hand, it is the only one whose abort arm answered its own reason rather than
  // the seam's failure reason, and `request_aborted` is the answer it chose. Every map this rail
  // added copies it.
  const call = await runHostCallback({
    parent: input.signal,
    timeoutMs: settings.priceBookTimeoutMs,
    label: 'the ai price book',
    work: (deadline) =>
      Promise.resolve(
        cost.priceBook(
          input.tenant,
          { provider: input.provider, model: input.model },
          { signal: deadline }
        )
      ),
  })
  if (!call.ok) {
    denyUnpriced(
      input.tenant,
      GATE_REASON_BY_CAUSE[call.cause],
      'Refusing the request: the price book did not answer, so this call cannot be metered.'
    )
  }
  const resolved: unknown = call.value
  if (!isModelPrice(resolved)) {
    denyUnpriced(
      input.tenant,
      resolved === null ? 'model_unpriced' : 'malformed_price',
      'Refusing the request: no usable price for the selected model, so its spend cannot be metered.'
    )
  }

  const price = resolved
  const images = input.images ?? []

  // A picture against a price that says nothing about pictures. The refusal is
  // explicit and BEFORE the arithmetic rather than falling out of it, because an
  // unestimatable image makes the worst case Infinity, and a host that set no
  // per-request cap would compare Infinity against Infinity, find it not greater,
  // and reserve a budget of nothing-in-particular.
  if (images.length > 0 && !isPositiveDivisor(price.imagePixelsPerToken)) {
    denyUnpriced(
      input.tenant,
      'image_price_unknown',
      'Refusing the request: it carries an image and the price book declares no ' +
        'imagePixelsPerToken for this model, so the image cannot be metered.'
    )
  }

  const estimate: CostEstimateInput = {
    promptChars: input.promptChars,
    maxOutputTokens: input.maxOutputTokens,
    charsPerTokenEstimate: settings.charsPerTokenEstimate,
    price,
    images,
    ...(input.calls !== undefined ? { calls: input.calls } : {}),
    ...(input.carryPerCall !== undefined ? { carryPerCall: input.carryPerCall } : {}),
  }
  const inputTokens = estimateTotalInputTokens(estimate)
  const worstCaseMicros = estimateWorstCaseMicros(estimate)
  // The output side the estimate RESERVED for, which is what a meter falls back to when the
  // producer cannot say what it actually produced.
  const outputTokens = Number.isFinite(input.maxOutputTokens)
    ? Math.max(0, Math.floor(input.maxOutputTokens))
    : 0

  // An input side that cannot be measured is a refusal and not a number. The arm above covers a
  // price book that declares no `imagePixelsPerToken`; this covers an image whose own dimensions
  // are unreadable, which that arm cannot see because the price is perfectly well formed. Before
  // Q1 both answered `Infinity`, and on a host that sets no per-request cap `Infinity` is not
  // greater than the cap, so the request was admitted and held a reservation of `Infinity` micros.
  if (inputTokens === null || worstCaseMicros === null) {
    denyUnpriced(
      input.tenant,
      'image_unmeasurable',
      'Refusing the request: it carries an image whose dimensions cannot be read, so its ' +
        'input side cannot be estimated and its spend cannot be metered.'
    )
  }

  // M1. AN ESTIMATE THAT IS NOT A SAFE INTEGER IS A REFUSAL, for every rail and not only the two
  // that gained ceilings. Past `Number.MAX_SAFE_INTEGER` a double stops distinguishing adjacent
  // integers, so the comparison below answers about a number nobody computed, the reservation
  // `holdFrom` hands core is floored into something else, and `settle` clamps against a ceiling
  // that is not the one the estimate meant. Control grep before this landed: `MAX_SAFE_INTEGER`
  // returned ZERO hits in this file, and `assertBound` validates each vision field in isolation,
  // so a host at both pixel ceilings against the smallest divisor a price book may declare reaches
  // it with every bound satisfied. It sits BEFORE the cap comparison because the comparison is the
  // first thing the loss of precision makes meaningless.
  if (!Number.isSafeInteger(worstCaseMicros)) {
    denyUnpriced(
      input.tenant,
      'estimate_unrepresentable',
      `Refusing the request: its worst case of ${worstCaseMicros} micros is past the largest ` +
        'integer this arithmetic can represent, so neither the cap comparison nor the reservation ' +
        'would mean what it says.'
    )
  }

  if (worstCaseMicros > settings.maxRequestMicros) {
    denyOverCap(
      input.tenant,
      'over_request_cap',
      `Refusing the request: its worst case of ${worstCaseMicros} micros exceeds the ` +
        `per-request cap of ${settings.maxRequestMicros} micros.`
    )
  }

  const requestMicros = priceFloor(price.requestMicros)
  const fixedMicros = requestMicros + perThousand(inputTokens, price.inputMicrosPerKToken)
  return {
    quota: AI_COST_QUOTA,
    worstCaseMicros: worstCaseMicros as RequestWorstCase,
    // X8. The remaining rounds, re-estimated over the SAME input with a smaller `calls`, so the
    // carried-prompt triangle is recomputed rather than apportioned. `round` is 1-based and
    // clamped, because an attempt counter is a caller's number: round 0 or a round past the plan's
    // own `calls` both mean "everything that is left", which is the conservative reading and the
    // only one that cannot under-reserve.
    holdFrom: (round: number) => {
      const total = resolveCalls(estimate.calls)
      const remaining = Math.max(1, Math.min(total, total - Math.max(1, Math.floor(round)) + 1))
      const re = estimateWorstCaseMicros({ ...estimate, calls: remaining })
      // Unreachable: this estimate already produced a number above, and `calls` is the only
      // thing that changed. Falling back to the aggregate rather than throwing, because the
      // aggregate is the behaviour every caller had before X8 and over-reserving is the safe
      // direction; the arm exists so a future estimator change cannot make a hold `null`.
      return (re ?? worstCaseMicros) as CallHold
    },
    inputTokens,
    currency: settings.currency,
    meter: (progress: CostProgress) =>
      // The fixed side once per CALL. A loop re-enters the provider with the whole
      // conversation, so the vendor charges the request fee and the entire input side
      // again on every round; folding them in once priced a five-round answer as a
      // one-round one and left the difference off the tenant's budget entirely.
      wholeMicros(
        fixedMicros * dialedCalls(progress.calls) +
          perThousand(
            estimateInputTokens(progress.extraPromptChars ?? 0, settings.charsPerTokenEstimate),
            price.inputMicrosPerKToken
          ) +
          perThousand(
            // A count the producer could not give falls back to the ESTIMATE rather than to zero,
            // which is this module's standing direction: the number it reserved against is the
            // conservative one, and zero is the one answer `settle` can never correct. The
            // streaming spine cannot produce a non-finite count, because `FragmentPipeline.admit`
            // refuses such a fragment before it is accounted, but `CostProgress` is reachable from
            // the tool loop's own `callProgress` thunk as well, and a brand has to be total.
            wholeTokens(
              Number.isFinite(progress.outputTokens)
                ? Math.max(0, progress.outputTokens)
                : outputTokens
            ),
            price.outputMicrosPerKToken
          )
      ),
    meterInput: (actualInputTokens: number) =>
      wholeMicros(
        requestMicros +
          perThousand(
            wholeTokens(
              Number.isFinite(actualInputTokens)
                ? Math.max(0, Math.floor(actualInputTokens))
                : inputTokens
            ),
            price.inputMicrosPerKToken
          )
      ),
  }
}

/**
 * A currency hold that was actually placed, carrying the plan it was placed from.
 *
 * Q2's brand, and the reason it is a brand rather than an interface is the fix-order table one
 * invariant along: branding a field while its producer still hands back something anybody can
 * build is "the same defect under a new name, now blessed by a type". A value of this type is one
 * {@link reserveCostPlan} minted, and the scan forbids the cast everywhere else.
 */
declare const PLACED: unique symbol

export type PlacedCostReservation = {
  readonly reservation: QuotaReservation
  readonly plan: CostPlan
} & { readonly [PLACED]: 'reserveCostPlan' }

/**
 * THE one place in `packages/ai/src` that reserves currency.
 *
 * Q2 of `08-cost-quota.md`, and the gap it closes is an asymmetry rather than an omission: this
 * package spent an entire structural scan, I10, proving who may RESOLVE a price, and had no rule at
 * all about who may PLACE the hold. Three independent implementations of the estimate-to-reserve
 * step followed, with the reserve rail's precondition restated in two of them and absent from the
 * third, which is `reserveForOffload`, and that absence is a confirmed critical: core demands
 * `Math.floor(worstCase) > 0` and says so by throwing an UNTYPED `Error`, so a host pricing a model
 * at nothing got `rate_limit_unavailable`, a retryable 503 on every async ingest to that model for
 * ever, pointing the operator at the rate limiter while the cause sat in the price book.
 *
 * `null` is a plan with no money to hold, which is a supported posture and not a failure: a
 * self-hosted endpoint in an otherwise-priced catalog costs the tenant nothing per token, and that
 * is a price rather than the absence of one. A reserve FAILURE throws, which is the asymmetry
 * {@link holdCost}'s docblock already argues for: a reserve is the fail-closed budget gate, while
 * settle and release reconcile a call that already happened and must never take a request down.
 *
 * **What the file-scoped scan cannot do is stated where a reader meets it**: a second bare
 * `.reserve(` inside this module is caught, because the rule counts to exactly one AND holds that
 * one inside this function's own span, which is stronger than `08-cost-quota.md`'s honesty bound
 * claims for it. What is left is a caller that reserves through a rail it obtained some other way,
 * which no source rule reaches.
 */
export async function reserveCostPlan(
  rail: Pick<CostQuotaRail, 'reserve'>,
  tenant: TenantModelContract,
  plan: CostPlan | null,
  /**
   * What THIS call holds. X8.
   *
   * Required and branded, so the request aggregate cannot be passed here: that is the parameter
   * the whole invariant rests on, since `plan.worstCaseMicros` is a `RequestWorstCase` and does
   * not satisfy it. A one-call caller writes `nextCallHold(plan, 1)`, which is the same number it
   * reserved before X8, so nothing but the extraction repair loop changes behaviour.
   */
  hold: CallHold
): Promise<PlacedCostReservation | null> {
  if (plan === null || !hasCostToHold(plan)) return null
  const reservation = await rail.reserve(tenant, plan.quota, hold)
  return { reservation, plan } as PlacedCostReservation
}

/**
 * The one mint of a {@link CallHold}: what a hold must cover from `round` onward.
 *
 * X8. `round` is 1-based, so `nextCallHold(plan, 1)` is the whole aggregate and is what every
 * caller that makes one provider call wants. The extraction repair loop passes its attempt number,
 * which is the only behaviour change in the rail: attempt two now asks for what attempts two
 * onward can commit, against a wallet already short by what attempt one spent, instead of asking
 * for the whole aggregate again and being refused a request the gate approved.
 *
 * ## THE SCOPE CLAIM, NARROWED ON PURPOSE
 *
 * This serves the extract repair loop exactly. The tool loop's rounds and the async offload path
 * are named here as FUTURE consumers rather than claimed as served: the tool loop holds once for
 * its whole round budget and the offload reserves in one process and settles in another, and
 * neither has been measured against this. Saying so is the point; a mint advertised as serving
 * three paths while witnessed on one is the shape this package refuses.
 */
export function nextCallHold(plan: CostPlan, round: number): CallHold {
  return plan.holdFrom(round)
}

/**
 * Whether this plan has any money to hold.
 *
 * A host may price a model at nothing, and `enforceCostGate` accepts a zero rate on
 * purpose: a self-hosted endpoint in an otherwise-priced catalog costs the tenant
 * nothing per token, and that is a price rather than the absence of one. The whole
 * estimate then comes out at zero.
 *
 * The reservation rail refuses a hold of zero, and it is right to: `QuotaService.reserve`
 * demands a positive integer because a hold of nothing is a caller bug everywhere else,
 * and the throw that says so is an untyped `Error` with no code. Reaching it turned a
 * free model into `rate_limit_unavailable`, a retryable 503 on every request forever,
 * pointing the operator at the rate limiter while the cause sat in the price book.
 *
 * So a zero plan places no hold, and nothing is lost by not placing one: `settle` clamps
 * to its reservation, so a hold of zero could record nothing even if something were
 * somehow metered against it. The plan itself stays, so the trail still reports a
 * governed request that cost zero rather than an ungoverned one that reports null.
 */
export function hasCostToHold(plan: Pick<CostPlan, 'worstCaseMicros'> | null): boolean {
  return plan !== null && plan.worstCaseMicros > 0
}

/**
 * Place the currency hold for a non-streaming egress, or return `null` when the governor
 * is inert. `null` is the whole of the "cost is not configured" path: the caller reserves
 * its tokens exactly as it always did and nothing else changes.
 *
 * A reserve failure THROWS, unlike everything else on this rail. That asymmetry is the
 * design: a reserve is the fail-closed budget gate (Redis unreachable means we cannot
 * prove the budget, so we refuse), while settle and release are reconciliation of a call
 * that already happened and must never take a request down.
 */
export async function holdCost(
  rail: CostQuotaRail,
  tenant: TenantModelContract,
  plan: CostPlan | null,
  emitMetric: (tenantId: string, name: string, value: number) => void = () => {}
): Promise<CostHold | null> {
  // Nothing configured, or nothing to hold. Both mean the caller reserves its tokens exactly as it
  // always did and settles no money, which for a zero-priced model is the whole of the correct
  // behaviour. The precondition lives in the mint now, so this function cannot be the place it is
  // missing from, which was the shape of the critical.
  // X8. Round 1, which is the whole aggregate and therefore the number this path reserved before
  // the brands existed: a non-streaming egress makes one provider call.
  //
  // The `plan === null` arm is checked HERE as well as in the mint, and that is not the
  // precondition moving back out: what the mint owns is the ZERO-hold rule, `hasCostToHold`, and
  // it still does. This line exists only because a hold has to be minted FROM a plan, and the
  // alternative was a zero sentinel, which would be a second producer of a brand whose whole
  // mechanism is having one.
  if (plan === null) return null
  const placed = await reserveCostPlan(rail, tenant, plan, nextCallHold(plan, 1))
  if (placed === null) return null
  return resumeCostHold(rail, tenant, placed.plan, placed.reservation, emitMetric)
}

/**
 * Re-attach an ALREADY PLACED reservation to a plan, so it can be settled by
 * something other than whoever reserved it.
 *
 * The async ingestion offload is the reason this exists: the money is reserved
 * in the request (fail-closed, before a 202 promises anything) and settled in a
 * queue worker minutes later, in another process. A {@link CostHold} closes over
 * a price and cannot cross a queue boundary, and putting the price in the job
 * payload would put a second pricing site in the package, which is precisely
 * what invariant I10 forbids. So the worker re-resolves its own plan through
 * {@link enforceCostGate} over the document it actually fetched, and binds it to
 * the reservation the request placed.
 *
 * The plan the worker resolves may price the call differently from the one the
 * request estimated (a price book is host code and a document's real size is not
 * knowable at submit). That is safe in one direction only, and it is the safe
 * one: `settle` clamps to the reservation, so a worker can settle for less than
 * was held but never for more than the request already proved the tenant could
 * afford.
 */
export function resumeCostHold(
  rail: CostQuotaRail,
  tenant: TenantModelContract,
  plan: CostPlan,
  reservation: QuotaReservation,
  emitMetric: (tenantId: string, name: string, value: number) => void = () => {}
): CostHold {
  const give = async (): Promise<void> => {
    try {
      await rail.release(reservation)
    } catch {
      // Harmless on its own: the reservation's TTL expires the hold with no reaper and no
      // reconciliation job. Counted so a PATTERN of failures stays visible, because a
      // persistent one means holds sit for the whole TTL and the budget shrinks.
      safely(() => emitMetric(tenant.id, AI_COST_RESERVE_ORPHANED_METRIC, 1))
    }
  }

  // What was actually HELD, which is not what this plan estimated on the resumed path: there the
  // hold was placed from a conservative submit-time bound and this plan prices the real document.
  const held = reservation.worstCase
  return {
    worstCaseMicros: held,
    async settleAndRelease(actualInputTokens: number): Promise<void> {
      const micros = plan.meterInput(actualInputTokens)
      let recorded: number | null = null
      try {
        // Q2 routed this through `money.ts`, which is the only module that calls `.settle(` now.
        // What changed beyond the choke is that the clamp counter reads the ENGINE's answer rather
        // than comparing `micros > held` here, which was this module re-implementing the engine's
        // arithmetic one layer away over two numbers that are not the same quantity on the resumed
        // path.
        recorded = await settleCostMicros(rail, tenant.id, reservation, micros, emitMetric)
      } catch {
        /* fail-open: the hold is the guarantee, and its TTL is the backstop */
      }
      // The metric carries what was RECORDED, and a settle nobody could complete emits nothing
      // rather than the figure it handed over, which is what the comparison used to publish. Bound
      // to a const first, because a mutable local captured by the closure is not narrowed by the
      // check above and reads as nullable at the only place that would notice.
      const spent = recorded
      if (spent !== null) safely(() => emitMetric(tenant.id, AI_COST_MICROS_METRIC, spent))
      await give()
    },
    release: give,
  }
}

/** Run a best-effort side effect, swallowing whatever it throws. Metrics are never load-bearing. */
function safely(fn: () => void): void {
  try {
    fn()
  } catch {
    /* best-effort */
  }
}

/**
 * Read a tenant's position against its currency budget.
 *
 * Best-effort by contract: it feeds a response header and a read endpoint, never a
 * decision, so a Redis blip degrades to "no snapshot" rather than to a refusal. The hard
 * stop is the fail-closed reserve on the quota rail, which is a different call.
 *
 * An `unlimited` quota reads back as a `limit` of `null` rather than as a huge number, so a
 * caller cannot mistake "no budget configured" for "an enormous budget".
 *
 * ## MTR-07, and the one thing this function must not do
 *
 * `getUsage` used to answer a bare number and a store it could not reach answered `0`, so this
 * snapshot reported a tenant as having spent nothing when the truth was that nobody knew. The
 * `try` around the two reads was care that could not fire on the usage half, because that call
 * never threw. Both reads are verdicts now, and anything other than a real read produces NO
 * snapshot: fail-open on the read path means the request is not failed, and it has never meant
 * recording a zero somebody will later reconcile against.
 *
 * What `null` still cannot say is WHICH of the four reasons produced it, since the signature
 * already used it for a disabled gate. Widening it is the AI bundle's D5, which owns this
 * surface; what lands with the kernel contract is that an unreadable store stops being spelled
 * as a spend of zero.
 */
export async function readCostBudget(
  quota: CostBudgetQuota,
  tenant: TenantModelContract,
  settings: CostSettings
): Promise<CostBudgetSnapshot | null> {
  if (!settings.enabled) return null
  let ceiling: LimitOutcome
  let usage: UsageOutcome
  try {
    ceiling = await quota.getLimit(tenant, AI_COST_QUOTA)
    usage = await quota.getUsage(tenant, AI_COST_QUOTA)
  } catch {
    return null
  }

  // A counter nobody could read, and a quota name this host does not define, are both "there is
  // no position to report". Neither is a position of zero.
  if (usage.kind !== 'read') return null
  if (ceiling.kind === 'unknown-quota') return null

  const limit =
    ceiling.kind === 'limited' && Number.isFinite(ceiling.value)
      ? Math.max(0, Math.floor(ceiling.value))
      : null
  const used = Number.isFinite(usage.value) ? Math.max(0, Math.floor(usage.value)) : 0
  const softThreshold = limit === null ? null : Math.floor(limit * settings.softThresholdRatio)
  return {
    limit,
    spent: used,
    remaining: limit === null ? null : Math.max(0, limit - used),
    currency: settings.currency,
    softThreshold,
    warned: softThreshold !== null && used >= softThreshold,
  }
}
