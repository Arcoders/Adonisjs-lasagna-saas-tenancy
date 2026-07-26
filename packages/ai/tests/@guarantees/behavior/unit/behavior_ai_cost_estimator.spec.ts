import { test } from '@japa/runner'
import {
  estimateInputTokens,
  estimateWorstCaseMicros,
  resolveCostSettings,
} from '../../../../src/gateway/cost_gate.js'
import { MAX_AI_CHARS_PER_TOKEN } from '../../../../src/constants.js'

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
