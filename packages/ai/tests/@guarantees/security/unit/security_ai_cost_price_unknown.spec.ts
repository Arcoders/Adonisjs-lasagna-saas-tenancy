import { test } from '@japa/runner'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'
import type { IsthmusGuardTrippedPayload } from '@adonisjs-lasagna/sol/types'
import { __setAiGuardDispatcherForTests } from '../../../../src/guards/ai_guard_audit.js'
import { enforceCostGate, resolveModelPriceVerdict } from '../../../../src/cost/cost_gate.js'
import AIException from '../../../../src/runtime/ai_exception.js'
import { admittedGeometryForTests } from '../../../helpers/admitted_image.js'
import type { AiConfig } from '../../../../src/config/define_config.js'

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

/** A parent that never aborts, so the price book is bounded by its own deadline alone. */
const NEVER = new AbortController().signal

const LOOKUP = {
  // Q6: the gate composes the price-book race on top of this.
  signal: NEVER,
  tenant,
  provider: 'claude',
  model: 'test-model',
  promptChars: 4_000,
  maxOutputTokens: 1_000,
}

/** Build an `ai` config whose price book behaves however a spec needs. */
function withPriceBook(
  priceBook: NonNullable<AiConfig['cost']>['priceBook'],
  priceBookTimeoutMs?: number
): AiConfig {
  return {
    allowedProviders: ['claude'],
    cost: {
      priceBook,
      currency: 'TEST',
      ...(priceBookTimeoutMs === undefined ? {} : { priceBookTimeoutMs }),
    },
  } as AiConfig
}

async function refusal(config: AiConfig): Promise<AIException> {
  try {
    await enforceCostGate(LOOKUP, config)
  } catch (error) {
    return error as AIException
  }
  throw new Error('the cost gate admitted a call it could not price')
}

test.group(
  'security: a price book that does not answer in time is refused, by its own name',
  (group) => {
    // Q6's mutant (a), and the second assertion is the one that matters. A race placed INSIDE the
    // existing `try` would make this case pass for the wrong reason: the deadline's rejection would
    // be caught by the arm that reports `price_book_error`, the request would still refuse, and the
    // operator would be sent after a price book that was answering fine. So the reason is asserted,
    // not just the refusal.
    let captured: IsthmusGuardTrippedPayload[] = []

    group.each.setup(() => {
      captured = []
      __setAiGuardDispatcherForTests(async (payload) => {
        captured.push(payload)
      })
    })

    group.each.teardown(() => {
      __setAiGuardDispatcherForTests(undefined)
    })

    const reasons = (): unknown[] =>
      captured
        .filter((payload) => payload.id === 'guard.ai_cost_price_unknown')
        .map((payload) => (payload.metadata as { reason?: unknown } | undefined)?.reason)

    test('a price book that never settles refuses inside its deadline', async ({ assert }) => {
      const started = Date.now()
      const error = await refusal(
        withPriceBook(
          () => new Promise<never>(() => {}),
          // Short enough that the test is not waiting on the two-second default, and long enough
          // that a machine under load does not read it as an instant refusal.
          50
        )
      )
      const elapsed = Date.now() - started

      assert.equal(error.aiCode, 'cost_price_unknown')
      assert.equal(error.httpStatus, 402)
      assert.isBelow(elapsed, 2_000, 'the request was not held for the default deadline')
      assert.deepEqual(
        reasons(),
        ['price_book_timeout'],
        'a blown deadline is its own reason: reported as price_book_error it sends an operator ' +
          'after a price book that was answering fine'
      )
    })

    test('a price book that throws still reports price_book_error', async ({ assert }) => {
      // The other side of the line, so the case above cannot be satisfied by calling everything a
      // timeout. Same refusal, different reason, and the metadata is the only place they differ.
      const error = await refusal(
        withPriceBook(() => {
          throw new Error('the pricing service is down')
        })
      )
      assert.equal(error.aiCode, 'cost_price_unknown')
      assert.deepEqual(reasons(), ['price_book_error'])
    })

    test('the deadline is passed to the host, so a host can abandon its own work', async ({
      assert,
    }) => {
      // The compile-forced half, observed. The third argument is required, so a host receives a
      // signal whether or not it reads one; this asserts it is a LIVE signal that fires, which is
      // what makes the parameter worth more than a shape.
      let aborted = false
      await refusal(
        withPriceBook(
          (_tenant, _lookup, deadline) =>
            new Promise<never>(() => {
              deadline.signal.addEventListener('abort', () => {
                aborted = true
              })
            }),
          30
        )
      )
      assert.isTrue(aborted, 'the host was told the deadline had passed')
    })
  }
)

test.group('security: the price verdict separates a no from a silence', () => {
  // Q5's vocabulary, where it is minted. `isModelPriced` folded three outcomes into a boolean and
  // the router read the fold as the middle member, so a price-book outage was recorded as a pricing
  // DECISION. These five cases are the whole mapping, and two of them are the pair that a boolean
  // cannot hold apart.

  test('a covered model is priced', async ({ assert }) => {
    const verdict = await resolveModelPriceVerdict(
      tenant,
      { provider: 'claude', model: 'test-model' },
      withPriceBook(() => ({ inputMicrosPerKToken: 2, outputMicrosPerKToken: 10 })),
      NEVER
    )
    assert.equal(verdict, 'priced')
  })

  test('a book that answers NULL has said this model is not covered', async ({ assert }) => {
    // `null` is the documented way for a price book to say no, so this is a decision and the
    // router is right to drop the candidate `unpriced`.
    const verdict = await resolveModelPriceVerdict(
      tenant,
      { provider: 'claude', model: 'test-model' },
      withPriceBook(() => null),
      NEVER
    )
    assert.equal(verdict, 'unpriced')
  })

  test('a book that THROWS has said nothing at all', async ({ assert }) => {
    const verdict = await resolveModelPriceVerdict(
      tenant,
      { provider: 'claude', model: 'test-model' },
      withPriceBook(() => {
        throw new Error('the pricing service is down')
      }),
      NEVER
    )
    assert.equal(verdict, 'unavailable', 'an outage is not a pricing decision')
  })

  test('a MALFORMED answer is an outage too, which is a change from the boolean', async ({
    assert,
  }) => {
    // The predicate folded `null` and a malformed shape together as `false`, because a boolean has
    // nowhere to put the difference. They are different facts: one is the book saying no, the other
    // is the book failing to answer, which is a host bug with the same standing as a throw. The
    // consequence is deliberate and is the point of the case: a book returning garbage arms the
    // consent gate and reports `price_unavailable`, instead of telling an operator their catalog is
    // unpriced.
    for (const bad of [{ inputMicrosPerKToken: '3' }, 'not-a-price', 42, undefined]) {
      const verdict = await resolveModelPriceVerdict(
        tenant,
        { provider: 'claude', model: 'test-model' },
        withPriceBook(() => bad as never),
        NEVER
      )
      assert.equal(verdict, 'unavailable', `${JSON.stringify(bad)} is not an answer`)
    }
  })

  test('with no cost block at all every model is priced, because the rail is inert', async ({
    assert,
  }) => {
    // Filtering every candidate out on a rail nobody turned on would be the opposite of inert.
    const verdict = await resolveModelPriceVerdict(
      tenant,
      { provider: 'claude', model: 'test-model' },
      { allowedProviders: ['claude'] } as AiConfig,
      NEVER
    )
    assert.equal(verdict, 'priced')
  })

  test('a model with no name is unpriced, and the book is never asked', async ({ assert }) => {
    let consulted = false
    const verdict = await resolveModelPriceVerdict(
      tenant,
      { provider: 'claude', model: '' },
      withPriceBook(() => {
        consulted = true
        return { inputMicrosPerKToken: 2, outputMicrosPerKToken: 10 }
      }),
      NEVER
    )
    assert.equal(verdict, 'unpriced')
    assert.isFalse(consulted, 'asking the price book about "" would resolve a fallback price')
  })
})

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

  test('an image whose dimensions cannot be read is refused, not held at Infinity', async ({
    assert,
  }) => {
    // Q1's arm, and it is the one the gate's existing `image_price_unknown` check never covered.
    // That check fires when the price book declares no `imagePixelsPerToken`; here the price is
    // perfectly well formed and the IMAGE is not, so the estimate used to come out as
    // `Number.POSITIVE_INFINITY`. This config sets no `maxRequestMicros`, which is what makes the
    // old behaviour visible rather than academic: the cap defaults to `Infinity`, so
    // `Infinity > Infinity` is false, the request was admitted, and the plan carried a worst case
    // of `Infinity` into a reserve that core's `Math.floor(worst) > 0` precondition accepts.
    const config = withPriceBook(() => ({
      inputMicrosPerKToken: 2,
      outputMicrosPerKToken: 10,
      imagePixelsPerToken: 1_000,
    }))
    // M1. The geometries go through `admittedGeometryForTests`, which is the stand-in and is the
    // honest choice HERE rather than a shortcut: this case is the arithmetic's BACKSTOP, and
    // `estimateImageTokens`'s own docblock calls its zero-dimension arm exactly that, "the
    // backstop for a caller that reaches the arithmetic without passing" the admission. The real
    // mint refuses both of these, so a spec for a backstop cannot go through the thing it backs up.
    for (const image of [
      admittedGeometryForTests(0, 100),
      admittedGeometryForTests(100, Number.NaN),
    ]) {
      let plan
      try {
        plan = await enforceCostGate({ ...LOOKUP, images: [image] }, config)
      } catch (error) {
        assert.equal((error as AIException).aiCode, 'cost_price_unknown')
        assert.equal((error as AIException).httpStatus, 402)
        continue
      }
      assert.fail(
        `an unmeasurable image must be refused, and this one was admitted at ` +
          `${String(plan?.worstCaseMicros)} micros`
      )
    }
  })

  test('a measurable image is still priced and admitted', async ({ assert }) => {
    // The other direction, so the refusal above cannot be satisfied by refusing every image.
    const plan = await enforceCostGate(
      { ...LOOKUP, images: [admittedGeometryForTests(1_000, 1_000)] },
      withPriceBook(() => ({
        inputMicrosPerKToken: 2,
        outputMicrosPerKToken: 10,
        imagePixelsPerToken: 1_000,
      }))
    )
    assert.isNotNull(plan)
    assert.equal(plan!.worstCaseMicros, 14, '1000 prompt tokens + 1000 image tokens + 1000 output')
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

const TEXT_PRICE = { inputMicrosPerKToken: 2, outputMicrosPerKToken: 10 }
const VISION_LOOKUP = { ...LOOKUP, images: [admittedGeometryForTests(1_000, 1_000)] }

/** The refusal a vision request gets from a given price book. */
async function visionRefusal(config: AiConfig): Promise<AIException> {
  try {
    await enforceCostGate(VISION_LOOKUP, config)
  } catch (error) {
    return error as AIException
  }
  throw new Error('the cost gate admitted an image it could not price')
}

test.group('security: an image against a price with no image rate is refused', () => {
  test('a vision request whose price declares no divisor refuses 402', async ({ assert }) => {
    // The one case where the rule and plain arithmetic disagree: an unestimatable
    // image makes the worst case Infinity, and a host that set no per-request cap
    // would compare Infinity against Infinity, find it not greater, and reserve a
    // hold of nothing in particular. So the refusal is explicit and it comes
    // BEFORE the arithmetic.
    const error = await visionRefusal(withPriceBook(() => TEXT_PRICE))
    assert.equal(error.aiCode, 'cost_price_unknown')
    assert.equal(error.httpStatus, 402)
    assert.match(error.message, /imagePixelsPerToken/)
  })

  test('a zero or negative divisor is a malformed price, not a free image', async ({ assert }) => {
    for (const bad of [0, -1, Number.NaN]) {
      const error = await visionRefusal(
        withPriceBook(() => ({ ...TEXT_PRICE, imagePixelsPerToken: bad }) as never)
      )
      assert.equal(error.aiCode, 'cost_price_unknown', `${bad} pixels per token must be refused`)
    }
  })

  test('a declared divisor prices the image into the reservation', async ({ assert }) => {
    const plan = await enforceCostGate(
      VISION_LOOKUP,
      withPriceBook(() => ({ ...TEXT_PRICE, imagePixelsPerToken: 1_000 }))
    )
    // 1000 prompt tokens + 1000 image tokens at 2 micros/1k = 4, plus 1000 output
    // tokens at 10 micros/1k = 10.
    assert.equal(plan!.worstCaseMicros, 14)
    assert.equal(plan!.inputTokens, 2_000, 'the image tokens are part of the metered input side')
  })

  test('the same request without images is priced as it always was', async ({ assert }) => {
    const plan = await enforceCostGate(
      LOOKUP,
      withPriceBook(() => ({ ...TEXT_PRICE, imagePixelsPerToken: 1_000 }))
    )
    assert.equal(plan!.worstCaseMicros, 12)
  })
})
