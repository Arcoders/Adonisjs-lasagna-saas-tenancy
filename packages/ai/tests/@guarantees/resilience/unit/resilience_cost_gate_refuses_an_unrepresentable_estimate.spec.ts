import { test } from '@japa/runner'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'
import { enforceCostGate } from '../../../../src/cost/cost_gate.js'
import AIException from '../../../../src/runtime/ai_exception.js'
import type { AiConfig } from '../../../../src/config/define_config.js'
import { admittedGeometryForTests } from '../../../helpers/admitted_image.js'

/**
 * M1 of `16-images.md`: an estimate that is not a safe integer is a REFUSAL, not a number.
 *
 * ## WHY THIS IS M1's AND NOT A SEPARATE CONCERN
 *
 * The invariant adds two pixel ceilings, and `assertBound` validates each vision field in
 * ISOLATION, so nothing in the package relates them to the price book: a host at both ceilings
 * against the smallest divisor a price book may declare drives the worst case past
 * `Number.MAX_SAFE_INTEGER` with every bound satisfied. Control grep when this landed:
 * `MAX_SAFE_INTEGER` returned ZERO hits in `cost_gate.ts`.
 *
 * It is a RUNTIME refusal and not a boot one, which is the divergence from how this repository
 * usually answers a bound relation. X6's boot refusal works because both sides of its envelope are
 * package constants; here one side is a price book the host fetches per request, so the crossing
 * cannot be computed at boot. `check-ai-bound-relations.mjs` reads `AI_*_MAX_BYTES` and
 * `AI_*_MAX_CHARS`, so it does not see a pixel ceiling either, and the two constants' docblocks
 * record the relation and name this refusal as what holds it.
 *
 * ## WHAT PAST THE FRONTIER ACTUALLY COSTS, which is why the arm is before the cap comparison
 *
 * A double stops distinguishing adjacent integers past 2^53, so three things stop meaning what
 * they say at once: the comparison against `maxRequestMicros` answers about a number nobody
 * computed, the reservation `holdFrom` hands core is floored into something else, and `settle`
 * clamps against a ceiling that is not the estimate's. The refusal sits ahead of the comparison
 * because the comparison is the first of the three.
 */

const tenant = { id: 'ten-unrepresentable' } as unknown as TenantModelContract

const LOOKUP = {
  tenant,
  provider: 'openai',
  model: 'gpt-x',
  promptChars: 0,
  maxOutputTokens: 0,
  signal: new AbortController().signal,
}

/**
 * An `ai` config whose price book answers whatever a case needs.
 *
 * COPIED FROM `security_ai_cost_price_unknown.spec.ts` RATHER THAN INVENTED, and the first version
 * here was invented: `priceBook` is a function, and wrapping it in `{ resolve }` made every case
 * fail on the price book refusal instead of on its own subject, which reads exactly like the
 * refusal under test.
 */
function withPriceBook(priceBook: NonNullable<AiConfig['cost']>['priceBook']): AiConfig {
  return { allowedProviders: ['openai'], cost: { priceBook, currency: 'TEST' } } as AiConfig
}

test.group('resilience: the cost gate refuses an unrepresentable estimate', () => {
  test('an estimate past Number.MAX_SAFE_INTEGER is refused rather than reserved', async ({
    assert,
  }) => {
    // Both pixel ceilings are reachable by configuration, and a price book may declare a divisor
    // below one. The product here is deliberately well past the frontier rather than a pixel over
    // it, because a case sitting ON the boundary of a double is a case about floating point and
    // not about the refusal.
    let threw: unknown
    try {
      await enforceCostGate(
        { ...LOOKUP, images: [admittedGeometryForTests(4_000_000, 4_000_000)] },
        withPriceBook(() => ({
          inputMicrosPerKToken: 1_000_000,
          outputMicrosPerKToken: 1,
          imagePixelsPerToken: 1,
        }))
      )
    } catch (error) {
      threw = error
    }
    assert.instanceOf(threw, AIException, 'the gate admitted an estimate it cannot represent')
    const refusal = threw as AIException
    assert.equal(refusal.aiCode, 'cost_price_unknown')
    assert.equal(refusal.httpStatus, 402)
    assert.include(refusal.message, 'largest integer this arithmetic can represent')
  })

  test('a representable estimate is still priced and still admitted', async ({ assert }) => {
    // The other direction, so the refusal above cannot be satisfied by refusing every priced
    // image: the same geometry against a divisor that keeps the product inside the frontier.
    const plan = await enforceCostGate(
      { ...LOOKUP, images: [admittedGeometryForTests(1_000, 1_000)] },
      withPriceBook(() => ({
        inputMicrosPerKToken: 2,
        outputMicrosPerKToken: 10,
        imagePixelsPerToken: 1_000,
      }))
    )
    assert.isTrue(Number.isSafeInteger(plan!.worstCaseMicros))
  })

  test('the frontier is the SAFE integer bound and not merely finiteness', ({ assert }) => {
    // Said as an assertion rather than left in prose: `Number.isFinite` is the test a careful
    // author reaches for first and it admits every value between 2^53 and 1.8e308, which is the
    // whole range where the arithmetic silently stops being arithmetic.
    const past = Number.MAX_SAFE_INTEGER + 2
    assert.isTrue(Number.isFinite(past))
    assert.isFalse(Number.isSafeInteger(past))
    assert.equal(past, past + 1, 'past the frontier two different integers are one value')
  })
})
