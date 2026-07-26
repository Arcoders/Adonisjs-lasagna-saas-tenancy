import { test } from '@japa/runner'
import type { TenantModelContract } from '@adonisjs-lasagna/saas-tenancy/types'
import { enforceCostGate } from '../../../../src/gateway/cost_gate.js'
import AIException from '../../../../src/exceptions/ai_exception.js'
import type { AiConfig } from '../../../../src/define_config.js'

/**
 * An unpriced egress is refused, never admitted free.
 *
 * This is the decision the whole governor rests on. A model the host's price book does not
 * cover is a model whose spend cannot be metered, so admitting it would put unbounded,
 * invisible spend outside the very budget the block exists to be, and it would do it
 * QUIETLY: the request succeeds, the tenant is charged nothing internally, and the only
 * place it shows up is the vendor invoice a month later.
 *
 * The refusal is a 402, deliberately not a 500. Nothing is broken in the library; the
 * operator's price book simply does not cover what was asked for, and "we will not spend
 * money at a rate we cannot name" is the correct answer rather than an error.
 */

const tenant = { id: 't1' } as unknown as TenantModelContract

const LOOKUP = {
  tenant,
  provider: 'claude',
  model: 'test-model',
  promptChars: 4_000,
  maxOutputTokens: 1_000,
}

/** Build an `ai` config whose price book behaves however a spec needs. */
function withPriceBook(priceBook: NonNullable<AiConfig['cost']>['priceBook']): AiConfig {
  return { allowedProviders: ['claude'], cost: { priceBook, currency: 'TEST' } } as AiConfig
}

async function refusal(config: AiConfig): Promise<AIException> {
  try {
    await enforceCostGate(LOOKUP, config)
  } catch (error) {
    return error as AIException
  }
  throw new Error('the cost gate admitted a call it could not price')
}

test.group('security: an unpriced egress is refused fail-closed', () => {
  test('a price book returning null refuses 402 cost_price_unknown', async ({ assert }) => {
    const error = await refusal(withPriceBook(() => null))
    assert.instanceOf(error, AIException)
    assert.equal(error.aiCode, 'cost_price_unknown')
    assert.equal(error.httpStatus, 402)
    assert.isFalse(error.isRetryable(), 'the price book will not have grown a price by the retry')
  })

  test('a price book that THROWS refuses identically', async ({ assert }) => {
    // A resolver bug must not become permission, exactly as with the residency resolver.
    const error = await refusal(
      withPriceBook(() => {
        throw new Error('the pricing service is down')
      })
    )
    assert.equal(error.aiCode, 'cost_price_unknown')
  })

  test('a malformed price shape refuses rather than being coerced', async ({ assert }) => {
    // Coercing `'3'` or `undefined` to a number here would silently price the call at
    // something nobody chose, which is worse than refusing it.
    for (const bad of [
      { inputMicrosPerKToken: '3', outputMicrosPerKToken: 15 },
      { inputMicrosPerKToken: 3 },
      { inputMicrosPerKToken: Number.NaN, outputMicrosPerKToken: 15 },
      { inputMicrosPerKToken: -3, outputMicrosPerKToken: 15 },
      'not-a-price',
      42,
    ]) {
      const error = await refusal(withPriceBook(() => bad as never))
      assert.equal(error.aiCode, 'cost_price_unknown', `${JSON.stringify(bad)} must be refused`)
    }
  })

  test('an unresolvable model is refused, and never reaches the price book', async ({ assert }) => {
    // Reached when the request names no model AND the provider exposes no default. Asking
    // the price book about `''` would quietly resolve to whatever that host's fallback
    // price happens to be, which is a price for a model nobody identified.
    let consulted = false
    const config = withPriceBook(() => {
      consulted = true
      return { inputMicrosPerKToken: 2, outputMicrosPerKToken: 10 }
    })
    try {
      await enforceCostGate({ ...LOOKUP, model: '' }, config)
      assert.fail('an unnameable model must be refused')
    } catch (error) {
      assert.equal((error as AIException).aiCode, 'cost_price_unknown')
    }
    assert.isFalse(consulted, 'asking the price book about "" would resolve a fallback price')
  })

  test('a zero price is a PRICE, and is admitted', async ({ assert }) => {
    // The difference between "this model is free" and "I do not know what this model
    // costs" is the entire point of the null return, so a free model must still stream.
    const plan = await enforceCostGate(
      LOOKUP,
      withPriceBook(() => ({ inputMicrosPerKToken: 0, outputMicrosPerKToken: 0 }))
    )
    assert.isNotNull(plan)
    assert.equal(plan!.worstCaseMicros, 0)
  })

  test('the per-request cap refuses before anything is reserved', async ({ assert }) => {
    const config: AiConfig = {
      allowedProviders: ['claude'],
      cost: {
        priceBook: () => ({ inputMicrosPerKToken: 2, outputMicrosPerKToken: 10 }),
        currency: 'TEST',
        maxRequestMicros: 5,
      },
    } as AiConfig
    const error = await refusal(config)
    assert.equal(error.aiCode, 'cost_cap_exceeded')
    assert.equal(error.httpStatus, 402)
    assert.match(error.message, /exceeds the per-request cap/)
  })

  test('a request exactly AT the cap is admitted, not refused', async ({ assert }) => {
    // Off-by-one on a spend ceiling is the kind of thing that only surfaces as a support
    // ticket, so the boundary is pinned rather than assumed.
    const config: AiConfig = {
      allowedProviders: ['claude'],
      cost: {
        priceBook: () => ({ inputMicrosPerKToken: 2, outputMicrosPerKToken: 10 }),
        currency: 'TEST',
        maxRequestMicros: 12,
      },
    } as AiConfig
    const plan = await enforceCostGate(LOOKUP, config)
    assert.equal(plan!.worstCaseMicros, 12)
  })

  test('with no cost block the gate is inert and prices nothing', async ({ assert }) => {
    const plan = await enforceCostGate(LOOKUP, { allowedProviders: ['claude'] } as AiConfig)
    assert.isNull(plan)
  })
})
