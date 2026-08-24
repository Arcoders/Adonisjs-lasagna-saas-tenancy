import { test } from '@japa/runner'
import {
  estimateImageTokens,
  estimateInputTokens,
  estimateWorstCaseMicros,
  resolveCostSettings,
  actualSpentMicros,
} from '../../../../src/gateway/cost_gate.js'
import { MAX_AI_CHARS_PER_TOKEN, MAX_AI_IMAGE_PIXELS_PER_TOKEN } from '../../../../src/constants.js'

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
    const micros = estimateWorstCaseMicros({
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
    const capped = estimateWorstCaseMicros({
      promptChars: 4_000,
      maxOutputTokens: 4_000,
      charsPerTokenEstimate: 4,
      price: PRICE,
    })
    const smaller = estimateWorstCaseMicros({
      promptChars: 4_000,
      maxOutputTokens: 1_000,
      charsPerTokenEstimate: 4,
      price: PRICE,
    })
    assert.isAbove(capped, smaller)
  })

  test('a flat per-request charge is added on top', ({ assert }) => {
    const micros = estimateWorstCaseMicros({
      promptChars: 4_000,
      maxOutputTokens: 1_000,
      charsPerTokenEstimate: 4,
      price: { ...PRICE, requestMicros: 50 },
    })
    assert.equal(micros, 62)
  })

  test('a sub-micro fraction rounds UP, never to zero', ({ assert }) => {
    // One token at 2 micros per THOUSAND tokens is 0.002 micros. Rounding that to zero
    // would make a whole class of small requests free forever, and small requests are
    // exactly what a runaway client sends a lot of.
    const micros = estimateWorstCaseMicros({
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
    const micros = estimateWorstCaseMicros({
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
        estimateWorstCaseMicros({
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

  test('an image with no usable divisor is INFINITE, never free', ({ assert }) => {
    // Free is the one estimate that can never be corrected afterwards: settle
    // clamps to the reservation, so what was not reserved for stops being
    // recorded rather than being recorded late.
    for (const divisor of [undefined, 0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      assert.equal(
        estimateImageTokens([{ width: 100, height: 100 }], divisor),
        Number.POSITIVE_INFINITY
      )
    }
  })

  test('an image with no dimensions is infinite too', ({ assert }) => {
    assert.equal(estimateImageTokens([{ width: 0, height: 100 }], 1_000), Number.POSITIVE_INFINITY)
    assert.equal(
      estimateImageTokens([{ width: 100, height: Number.NaN }], 1_000),
      Number.POSITIVE_INFINITY
    )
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
    const micros = estimateWorstCaseMicros({
      promptChars: 4_000,
      maxOutputTokens: 1_000,
      charsPerTokenEstimate: 4,
      price: VISION_PRICE,
      images: [{ width: 1_000, height: 1_000 }],
    })
    assert.equal(micros, 14)
  })

  test('a text-only request prices exactly as it did before vision existed', ({ assert }) => {
    const withEmpty = estimateWorstCaseMicros({
      promptChars: 4_000,
      maxOutputTokens: 1_000,
      charsPerTokenEstimate: 4,
      price: VISION_PRICE,
      images: [],
    })
    const without = estimateWorstCaseMicros({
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
    const geometric = estimateImageTokens([{ width: 1_000, height: 1_000 }], 1_000)
    const asIfCharacters = estimateInputTokens(400_000, 4)
    assert.isAbove(asIfCharacters, geometric * 50)
  })

  test('the image estimator is total: no input shape throws', ({ assert }) => {
    assert.doesNotThrow(() => estimateImageTokens([{ width: Number.NaN, height: -1 }], Number.NaN))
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
test.group('what a refusal reports as actually spent', () => {
  // A plan whose fixed component is loud, so a zero-token reading cannot look like zero
  // by accident.
  const plan = { meter: (out: number) => 500 + out * 10, worstCaseMicros: 20_000 }

  test('no governor configured reports null, never a fabricated zero', ({ assert }) => {
    // Null and 0 say different things: "never metered" against "metered at nothing".
    assert.isNull(actualSpentMicros(null, { dialed: 0, tokens: 0 }))
    assert.isNull(actualSpentMicros(null, { dialed: 3, tokens: 900 }))
  })

  test('a refusal before the provider was dialed is zero, not the fixed fee', ({ assert }) => {
    // The defect, stated: meter(0) is 500 here, and 500 micros were never spent.
    assert.equal(plan.meter(0), 500)
    assert.equal(actualSpentMicros(plan, { dialed: 0, tokens: 0 }), 0)
  })

  test('one attempt that produced nothing still owes the fee and the input', ({ assert }) => {
    // ANTI-INERT for the case above. Zero tokens is NOT the trigger; zero DIALS is.
    // A call that was sent and came back empty spent the request fee and the input, so
    // collapsing the rule to "no tokens means no money" is also wrong.
    assert.equal(actualSpentMicros(plan, { dialed: 1, tokens: 0 }), 500)
  })

  test('a refusal after paid calls reports the metered figure', ({ assert }) => {
    assert.equal(actualSpentMicros(plan, { dialed: 3, tokens: 120 }), 1_700)
  })

  test('the figure is clamped to what was reserved', ({ assert }) => {
    // The row must never claim more was spent than was ever held, the same rule settle
    // runs on.
    assert.equal(actualSpentMicros(plan, { dialed: 2, tokens: 10_000 }), 20_000)
  })

  test('it reads the dial count, and an attempt is not a dial', ({ assert }) => {
    // The distinction this function turns on, pinned as a type-level fact rather than
    // left to the call site: an attempt is counted when the call closure is entered,
    // which is before the spine decides whether to dial at all. Round 2 found the
    // counter answering the audit row's question instead of this one, so a provider
    // outage that refused a thousand requests wrote a thousand fixed fees.
    //
    // Passing an `attempts` this function must ignore is the assertion: if it ever
    // reads that field again, this reads 500 instead of 0.
    const refusedBeforeDial = { dialed: 0, tokens: 0, attempts: 1 }
    assert.equal(actualSpentMicros(plan, refusedBeforeDial), 0)
  })
})
