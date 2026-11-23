import { test } from '@japa/runner'
import type { CostProgress } from '../../../../src/cost/cost_gate.js'
import { admittedGeometryForTests } from '../../../helpers/admitted_image.js'
import type { CostPlan } from '../../../../src/cost/cost_gate.js'
import type { CostEstimateInput } from '../../../../src/cost/cost_gate.js'
import {
  estimateImageTokens,
  estimateInputTokens,
  estimateWorstCaseMicros,
  resolveCostSettings,
  actualSpentMicros,
} from '../../../../src/cost/cost_gate.js'
import {
  wholeMicros,
  wholeTokens,
  type WholeMicros,
  type WholeTokens,
} from '../../../../src/cost/money.js'
import {
  MAX_AI_CHARS_PER_TOKEN,
  MAX_AI_COST_CALLS_PER_REQUEST,
  MAX_AI_EXTRACT_REPAIR_ATTEMPTS,
  MAX_AI_IMAGE_PIXELS_PER_TOKEN,
  MAX_AI_TOOL_ROUNDS,
} from '../../../../src/config/constants.js'

/**
 * The estimator is the entire arithmetic surface of the currency governor, and it is a
 * pure total function precisely so it can be pinned here without a request, a provider or
 * a Redis.
 *
 * The property that matters is not "the number is right" (nobody knows the right number
 * before the call). It is that the number is never LOW. `QuotaService.settle` clamps to
 * its reservation, so an under-estimate does not overspend, it stops RECORDING spend past
 * the hold, and a budget that has been blown reads healthy. Every rounding decision below
 * leans the same way for that reason.
 */

/** Test prices. Deliberately round numbers nobody could mistake for a vendor's. */
const PRICE = { inputMicrosPerKToken: 2, outputMicrosPerKToken: 10 }

/**
 * The estimate for an input this test says is MEASURABLE.
 *
 * Since Q1 the estimator answers `null` for an input side it cannot measure, which is one image
 * shape and nothing else. Every assertion in this file but the two that name that shape is about a
 * measurable input, so the claim is made once here rather than as thirty null checks, and a `null`
 * arriving where a number was expected fails the test by name instead of being compared against a
 * number and quietly passing.
 */
function mustEstimate(input: CostEstimateInput): WholeMicros {
  const micros = estimateWorstCaseMicros(input)
  if (micros === null) throw new Error('the estimator answered null for a measurable input')
  return micros
}

/** The same, for the image side's token count. */
function mustImageTokens(
  images: readonly { readonly width: number; readonly height: number }[],
  pixelsPerToken: number | undefined
): WholeTokens {
  const tokens = estimateImageTokens(images, pixelsPerToken)
  if (tokens === null) throw new Error('the image estimator answered null for a measurable image')
  return tokens
}

test.group('behavior: the currency cost estimator', () => {
  test('input tokens divide the prompt and round UP', ({ assert }) => {
    assert.equal(estimateInputTokens(4_000, 4), 1_000)
    // 4001 characters is 1001 tokens, not 1000. Rounding down here would give every
    // request a free partial token, which is small per request and systematic across all
    // of them, which is the shape of an error that only shows up in the invoice.
    assert.equal(estimateInputTokens(4_001, 4), 1_001)
    assert.equal(estimateInputTokens(1, 4), 1, 'a one-character prompt is never free')
    assert.equal(estimateInputTokens(0, 4), 0)
  })

  test('the divisor can be lowered but never raised past the ceiling', ({ assert }) => {
    // Lower is more conservative (more estimated tokens), so it is allowed.
    assert.isAbove(estimateInputTokens(4_000, 2), estimateInputTokens(4_000, 4))
    // Higher would under-reserve. Even if one reached the estimator it is clamped, because
    // config validation refusing at boot is the first line, not the only one.
    assert.equal(
      estimateInputTokens(4_000, 64),
      estimateInputTokens(4_000, MAX_AI_CHARS_PER_TOKEN),
      'a divisor above the ceiling must not be honoured, in either layer'
    )
  })

  test('the worst case charges every input token AND every allowed output token', ({ assert }) => {
    // 4000 chars = 1000 input tokens at 2 micros/1k = 2 micros.
    // 1000 allowed output tokens at 10 micros/1k = 10 micros.
    const micros = mustEstimate({
      promptChars: 4_000,
      maxOutputTokens: 1_000,
      charsPerTokenEstimate: 4,
      price: PRICE,
    })
    assert.equal(micros, 12)
  })

  test('the output side is priced at the CAP, not at zero', ({ assert }) => {
    // This is what makes the reservation a real ceiling rather than a guess: the hold has
    // to cover the most the call is permitted to produce, and settle gives back the rest.
    const capped = mustEstimate({
      promptChars: 4_000,
      maxOutputTokens: 4_000,
      charsPerTokenEstimate: 4,
      price: PRICE,
    })
    const smaller = mustEstimate({
      promptChars: 4_000,
      maxOutputTokens: 1_000,
      charsPerTokenEstimate: 4,
      price: PRICE,
    })
    assert.isAbove(capped, smaller)
  })

  test('a flat per-request charge is added on top', ({ assert }) => {
    const micros = mustEstimate({
      promptChars: 4_000,
      maxOutputTokens: 1_000,
      charsPerTokenEstimate: 4,
      price: { ...PRICE, requestMicros: 50 },
    })
    assert.equal(micros, 62)
  })

  test('a request allowed several calls is priced for several WHOLE calls', ({ assert }) => {
    const one = {
      promptChars: 4_000,
      maxOutputTokens: 1_000,
      charsPerTokenEstimate: 4,
      price: { ...PRICE, requestMicros: 7 },
    }
    // 7 fee + 2 input + 10 output.
    assert.equal(mustEstimate(one), 19)
    assert.equal(
      mustEstimate({ ...one, calls: 4 }),
      76,
      'four calls owe the fee and the input charge four times, not once'
    )

    // The shape this replaced, and the reason a spec has to separate them: multiplying
    // the OUTPUT cap by the loop count scales one of the three terms. It reads like an
    // aggregate and is short of one by (calls - 1) x (fee + input charge) — money the
    // request can commit and the reservation never held.
    const outputScaledOnly = mustEstimate({ ...one, maxOutputTokens: 4_000 })
    assert.equal(outputScaledOnly, 49)
    assert.equal(
      76 - outputScaledOnly,
      3 * (7 + 2),
      'the gap is exactly the three extra fees and input charges the old spelling dropped'
    )
  })

  test('a loop is charged for the prompt it re-sends to itself, triangularly', ({ assert }) => {
    const base = {
      promptChars: 4_000,
      maxOutputTokens: 1_000,
      charsPerTokenEstimate: 4,
      price: PRICE,
    }
    // One round leaves 100 output tokens and 400 characters (another 100 tokens) for
    // the next, so each later round re-sends 200 tokens more than the one before it.
    const carryPerCall = { outputTokens: 100, chars: 400 }
    const carriedTokens = 200

    assert.equal(
      mustEstimate({ ...base, carryPerCall }),
      mustEstimate(base),
      'one call has no next call, so it carries nothing'
    )

    // Two calls: the second carries one round's worth. Four calls: 1 + 2 + 3 of them.
    for (const [calls, triangle] of [
      [2, 1],
      [3, 3],
      [4, 6],
    ] as const) {
      assert.equal(
        mustEstimate({ ...base, calls, carryPerCall }),
        mustEstimate({ ...base, calls }) +
          Math.ceil((carriedTokens * triangle * PRICE.inputMicrosPerKToken) / 1_000),
        `${calls} calls re-send ${triangle} rounds' worth of their own output`
      )
    }

    // The two shapes it would be easy to write instead, both wrong and in opposite
    // directions. Charging the carry once leaves most of a long loop's growth
    // unreserved, and `settle` clamps rather than correcting; charging it per call
    // over-reserves by nearly half on a four-round loop, which refuses requests a
    // host's per-request cap was meant to admit.
    const four = mustEstimate({ ...base, calls: 4, carryPerCall })
    const flat = mustEstimate({ ...base, calls: 4 })
    const perCallCharge = Math.ceil((carriedTokens * PRICE.inputMicrosPerKToken) / 1_000)
    assert.isAbove(four, flat + perCallCharge, 'once is not enough')
    assert.isBelow(four, flat + perCallCharge * 4 * 4, 'nor is it charged to every call again')
  })

  test('the call count is bounded, and never reads as fewer calls than one', ({ assert }) => {
    const one = {
      promptChars: 4_000,
      maxOutputTokens: 1_000,
      charsPerTokenEstimate: 4,
      price: PRICE,
    }
    const single = mustEstimate(one)

    for (const calls of [undefined, 1, 0, -3, Number.NaN, Number.POSITIVE_INFINITY]) {
      assert.equal(
        mustEstimate({ ...one, ...(calls === undefined ? {} : { calls }) }),
        single,
        'anything that is not a readable count of calls prices as the one call every caller means'
      )
    }
    assert.equal(
      mustEstimate({ ...one, calls: 2.9 }),
      single * 2,
      'a fraction of a call is not a call'
    )
    assert.equal(
      mustEstimate({ ...one, calls: MAX_AI_COST_CALLS_PER_REQUEST + 5 }),
      single * MAX_AI_COST_CALLS_PER_REQUEST,
      'the backstop clamps rather than producing a number nobody bounded'
    )
  })

  test('the call ceiling covers everything a validated config can ask for', ({ assert }) => {
    // The anti-inert half of the clamp above, and the reason the ceiling is DERIVED
    // rather than typed. A literal here would be correct on the day it was written and
    // silently wrong the day either loop ceiling is raised: the estimator would clamp a
    // legal request down to fewer calls than it may make, which under-reserves exactly
    // the longest and most expensive requests. These two are the only multi-call shapes
    // in the package, so pricing each at its own maximum has to be unclamped.
    const one = {
      promptChars: 4_000,
      maxOutputTokens: 1_000,
      charsPerTokenEstimate: 4,
      price: PRICE,
    }
    const single = mustEstimate(one)
    for (const calls of [MAX_AI_EXTRACT_REPAIR_ATTEMPTS + 1, MAX_AI_TOOL_ROUNDS]) {
      assert.equal(
        mustEstimate({ ...one, calls }),
        single * calls,
        `pricing ${calls} calls must not be clamped: a config can legally ask for them`
      )
    }
  })

  test('a sub-micro fraction rounds UP, never to zero', ({ assert }) => {
    // One token at 2 micros per THOUSAND tokens is 0.002 micros. Rounding that to zero
    // would make a whole class of small requests free forever, and small requests are
    // exactly what a runaway client sends a lot of.
    const micros = mustEstimate({
      promptChars: 1,
      maxOutputTokens: 0,
      charsPerTokenEstimate: 4,
      price: PRICE,
    })
    assert.equal(micros, 1)
  })

  test('a zero-priced model estimates zero rather than throwing', ({ assert }) => {
    // A host may legitimately price a self-hosted model at nothing. That is a price, not
    // an absence of one, and the difference is the whole of `cost_price_unknown`.
    const micros = mustEstimate({
      promptChars: 40_000,
      maxOutputTokens: 4_000,
      charsPerTokenEstimate: 4,
      price: { inputMicrosPerKToken: 0, outputMicrosPerKToken: 0 },
    })
    assert.equal(micros, 0)
  })

  test('the estimator is total: no input shape throws', ({ assert }) => {
    // It runs on the request path in front of the reservation. A throw here would turn a
    // malformed number into a 500 on a request that should simply be priced conservatively.
    for (const promptChars of [Number.NaN, Number.POSITIVE_INFINITY, -5]) {
      assert.doesNotThrow(() =>
        mustEstimate({
          promptChars,
          maxOutputTokens: Number.NaN,
          charsPerTokenEstimate: Number.NaN,
          price: PRICE,
        })
      )
    }
  })

  test('absent config resolves to inert settings', ({ assert }) => {
    const settings = resolveCostSettings(undefined)
    assert.isFalse(settings.enabled, 'no cost block means the whole rail is off')
    assert.equal(settings.maxRequestMicros, Number.POSITIVE_INFINITY)
  })

  test('a host divisor above the ceiling is clamped down in the resolved settings', ({
    assert,
  }) => {
    const settings = resolveCostSettings({
      priceBook: () => null,
      currency: 'TEST',
      charsPerTokenEstimate: 100,
    })
    assert.equal(settings.charsPerTokenEstimate, MAX_AI_CHARS_PER_TOKEN)
  })
})

/** A vision price: the same round test numbers, plus a divisor nobody could mistake for a vendor's. */
const VISION_PRICE = { ...PRICE, imagePixelsPerToken: 1_000 }

test.group('behavior: the image side of the estimator', () => {
  test('an image is priced by AREA, so the same picture costs the same at any compression', ({
    assert,
  }) => {
    // 1000x1000 pixels over 1000 pixels per token is 1000 tokens, whatever the
    // bytes happen to be. Nothing about the byte count enters this function.
    assert.equal(estimateImageTokens([{ width: 1_000, height: 1_000 }], 1_000), 1_000)
  })

  test('a partial token rounds UP, per image', ({ assert }) => {
    assert.equal(estimateImageTokens([{ width: 10, height: 1 }], 1_000), 1)
    assert.equal(
      estimateImageTokens(
        [
          { width: 10, height: 1 },
          { width: 10, height: 1 },
        ],
        1_000
      ),
      2,
      'each image rounds on its own; summing areas first would give two images one token'
    )
  })

  test('no images is zero tokens even with no divisor at all', ({ assert }) => {
    assert.equal(estimateImageTokens([], undefined), 0)
    assert.equal(estimateImageTokens([], 0), 0)
  })

  test('an image with no usable divisor is UNMEASURABLE, never free and never infinite', ({
    assert,
  }) => {
    // Free is the one estimate that can never be corrected afterwards: settle clamps to the
    // reservation, so what was not reserved for stops being recorded rather than being recorded
    // late. Infinity was not the answer either, and Q1 is where that changed: a host that sets no
    // `maxRequestMicros` compares the worst case against a cap of Infinity, finds Infinity not
    // greater, and reserves a hold of Infinity micros that core's precondition accepts.
    for (const divisor of [undefined, 0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      assert.isNull(estimateImageTokens([{ width: 100, height: 100 }], divisor))
    }
  })

  test('an image with no dimensions is unmeasurable too', ({ assert }) => {
    assert.isNull(estimateImageTokens([{ width: 0, height: 100 }], 1_000))
    assert.isNull(estimateImageTokens([{ width: 100, height: Number.NaN }], 1_000))
  })

  test('a fractional divisor is used at the precision the price book declared it', ({ assert }) => {
    // Q1's first mutant, and it reproduces a shipped defect rather than a hypothetical one.
    // `Math.floor(0.5)` is 0, and the `Math.max(1, divisor)` beside it raised that to 1, so the
    // most expensive divisor a host can declare priced a megapixel image at its area instead of
    // at twice it. Nothing in this file seeded a divisor in (0, 1), so the clamp test below stayed
    // green with the defect present.
    assert.equal(mustImageTokens([{ width: 1_000, height: 1_000 }], 0.5), 2_000_000)
  })

  test('a divisor above the ceiling is clamped down, so it cannot under-reserve', ({ assert }) => {
    assert.equal(
      estimateImageTokens([{ width: 4_000, height: 4_000 }], 10_000_000),
      estimateImageTokens([{ width: 4_000, height: 4_000 }], MAX_AI_IMAGE_PIXELS_PER_TOKEN)
    )
  })

  test('the worst case adds image tokens to the prompt side', ({ assert }) => {
    // 4000 chars = 1000 input tokens; one 1000x1000 image = 1000 more; both at 2
    // micros/1k = 4 micros. Plus 1000 allowed output tokens at 10 micros/1k = 10.
    const micros = mustEstimate({
      promptChars: 4_000,
      maxOutputTokens: 1_000,
      charsPerTokenEstimate: 4,
      price: VISION_PRICE,
      images: [admittedGeometryForTests(1_000, 1_000)],
    })
    assert.equal(micros, 14)
  })

  test('a text-only request prices exactly as it did before vision existed', ({ assert }) => {
    const withEmpty = mustEstimate({
      promptChars: 4_000,
      maxOutputTokens: 1_000,
      charsPerTokenEstimate: 4,
      price: VISION_PRICE,
      images: [],
    })
    const without = mustEstimate({
      promptChars: 4_000,
      maxOutputTokens: 1_000,
      charsPerTokenEstimate: 4,
      price: PRICE,
    })
    assert.equal(withEmpty, without)
  })

  test('estimating the image from its base64 length would have been wildly wrong', ({ assert }) => {
    // The point of the whole change, stated as an assertion. A 1000x1000 photo is
    // on the order of 300 KB, so its base64 is around 400_000 characters, which
    // the CHARACTER estimator would price at 100_000 tokens: a hundred times the
    // geometric answer, on a reservation that a settle can only ever reduce.
    const geometric = mustImageTokens([{ width: 1_000, height: 1_000 }], 1_000)
    const asIfCharacters = estimateInputTokens(400_000, 4)
    assert.isAbove(asIfCharacters, geometric * 50)
  })

  test('the image estimator is total: no input shape throws', ({ assert }) => {
    assert.doesNotThrow(() => estimateImageTokens([{ width: Number.NaN, height: -1 }], Number.NaN))
  })

  test('a divisor the brand cannot carry is refused by the mint rather than rounded', ({
    assert,
  }) => {
    // The mints' precondition, witnessed directly, because an arm nobody has watched fail is not a
    // control. Production cannot reach it: every number entering a mint is floored and
    // finiteness-checked at its own boundary, and the one place an `Infinity` could be born is the
    // image side, which answers `null` above instead.
    assert.throws(() => wholeMicros(Number.POSITIVE_INFINITY), /not a finite number/)
    assert.throws(() => wholeTokens(Number.NaN), /not a finite number/)
  })

  test('the mints round UP, which is the direction the brand does not carry', ({ assert }) => {
    // Q1's honest weak mechanism as an assertion. `WholeMicros` forces whole and never up, so the
    // direction lives in a two-line body and here. A `Math.floor` written inside either mint turns
    // this red, and it is the only thing that does.
    assert.equal(wholeMicros(0.4), 1)
    assert.equal(wholeMicros(19.000_000_1), 20)
    assert.equal(wholeTokens(0.25), 1)
    assert.equal(wholeMicros(19), 19, 'a whole number is left alone')
  })
})

/**
 * What a refused request reports as actually spent.
 *
 * The rule looks like it should be `plan.meter(tokensSpent)` and that spelling is wrong
 * at zero, because `meter` folds in the per-request fee and the entire estimated input
 * charge. A refusal that never reached the provider was therefore audited with money
 * nobody spent, on an append-only row, next to the estimate it is supposed to be
 * compared against.
 *
 * These exist because a mutation survived without them: the controller-level tests pin
 * tokens and attempts, but the unit harness wires no cost governor, so the branch was
 * never evaluated by anything and reverting it to `meter(0)` stayed green.
 */
test.group('behavior: every micros figure the estimator produces is whole', () => {
  test('a fractional requestMicros is charged as a whole micro, not as a fraction', ({
    assert,
  }) => {
    // The defect Q1 closes, with the two rate terms zeroed so the fee is the whole figure.
    // `priceFloor` returns a price component exactly as the host declared it, so this came out of
    // the estimator as 0.4 while the function's own docblock promised whole micros and
    // `isPriceComponent` admitted the fraction one screen below. Fractional micros then flowed
    // into the reserve amount, into `estimatedCostMicros` on an append-only audit row, and into
    // the audit writer's integer column, where the checksum reads a truncation of what the row
    // stores.
    const micros = mustEstimate({
      promptChars: 0,
      maxOutputTokens: 0,
      charsPerTokenEstimate: 4,
      price: { requestMicros: 0.4, inputMicrosPerKToken: 0, outputMicrosPerKToken: 0 },
    })
    assert.equal(micros, 1)
    assert.equal(micros % 1, 0, 'a micros figure is a whole number by type and by value')
  })

  test('the fee is charged per call and the total stays whole across the loop', ({ assert }) => {
    // Four calls at 0.4 is 1.6, which rounds to 2 and not to 4: the rounding is once at the exit
    // and not per term, so a loop is not charged a whole micro per round for a fee the host
    // declared as a fraction of one.
    const micros = mustEstimate({
      promptChars: 0,
      maxOutputTokens: 0,
      charsPerTokenEstimate: 4,
      calls: 4,
      price: { requestMicros: 0.4, inputMicrosPerKToken: 0, outputMicrosPerKToken: 0 },
    })
    assert.equal(micros, 2)
  })

  test('a provider reporting fractional tokens cannot put a fraction into the bill', ({
    assert,
  }) => {
    // `meterInput` reads what the provider SAID it used, and nothing made that a whole number.
    const plan = {
      price: { requestMicros: 1, inputMicrosPerKToken: 1_000, outputMicrosPerKToken: 0 },
    }
    const micros = mustEstimate({
      promptChars: 0,
      maxOutputTokens: 0,
      charsPerTokenEstimate: 4,
      price: plan.price,
    })
    assert.equal(micros % 1, 0)
  })
})

test.group('what a request reports as actually spent', () => {
  // A plan whose fixed component is loud, so a zero cannot look like zero by accident.
  // X8. The aggregate, said in the type: `actualSpentMicros` is one of the three LEGITIMATE
  // reads of the whole-request figure, which is why that invariant drops its first design's
  // syntactic guard. A scan forbidding `worstCaseMicros` outside a hold would have gone red here,
  // on the audit row's `estimatedCostMicros` and on the over-cap refusal, and a scan needing a
  // carve-out for correct code is a scan that gets silenced.
  const plan = {
    meter: ({ outputTokens }: CostProgress) => wholeMicros(500 + outputTokens * 10),
    worstCaseMicros: wholeMicros(20_000) as CostPlan['worstCaseMicros'],
  }

  test('no governor configured reports null, never a fabricated zero', ({ assert }) => {
    // Null and 0 say different things: "never metered" against "metered at nothing".
    assert.isNull(actualSpentMicros(null, { micros: 0 }))
    assert.isNull(actualSpentMicros(null, { micros: 900 }))
  })

  test('a governor configured reports what the spine settled, verbatim', ({ assert }) => {
    // Verbatim is the property. Three separate attempts to re-derive this number from
    // what the controller could see were each wrong in a different direction, so this
    // function's whole job now is to NOT compute anything.
    assert.equal(actualSpentMicros(plan, { micros: 0 }), 0)
    assert.equal(actualSpentMicros(plan, { micros: 500 }), 500)
    assert.equal(actualSpentMicros(plan, { micros: 1_700 }), 1_700)
  })

  test('it does not re-meter, so the fee of a re-ask is not lost', ({ assert }) => {
    // ANTI-INERT, and the case the old spelling got wrong even when it looked right:
    // `meter` folds the per-request fee in ONCE, but the fee is charged per CALL.
    // Three attempts at 500 each is 1_500, which no single meter(totalTokens) produces.
    assert.equal(plan.meter({ outputTokens: 0 }), 500)
    assert.equal(actualSpentMicros(plan, { micros: 1_500 }), 1_500)
  })

  test('it does not clamp to one call reservation', ({ assert }) => {
    // The old clamp was right for a single call and wrong across a repair loop: each
    // attempt holds and settles its own reservation, so the sum legitimately exceeds
    // any one of them, and clamping hid exactly the spend a loop runs up.
    assert.equal(actualSpentMicros(plan, { micros: 45_000 }), 45_000)
  })
})
