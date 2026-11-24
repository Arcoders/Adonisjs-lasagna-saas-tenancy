import { test } from '@japa/runner'
import { assertAiConfig } from '../../../../src/config/validate_config.js'
import {
  MAX_AI_CHARS_PER_TOKEN,
  MAX_AI_COST_CURRENCY_CHARS,
} from '../../../../src/config/constants.js'
import type { AICostConfig, AiConfig } from '../../../../src/config/define_config.js'

/**
 * `config.ai.cost` boot validation.
 *
 * Most of this is ordinary shape checking, but one field is not, and it is the reason this
 * file exists separately from the general config spec: `charsPerTokenEstimate` is validated
 * with a CEILING rather than clamped, and refusing at boot is the deliberate choice over
 * silently correcting. A larger divisor estimates fewer input tokens, which under-reserves;
 * `QuotaService.settle` clamps a settle to its reservation, so the excess is not overspent,
 * it stops being RECORDED and the budget reads healthy while it is being blown. Quietly
 * clamping a host's `8` back to `4` would leave them believing a knob works. Refusing says so.
 */

const price = () => ({ inputMicrosPerKToken: 2, outputMicrosPerKToken: 10 })

function withCost(cost: unknown): AiConfig {
  return { allowedProviders: ['claude'], claude: { apiKey: 'k' }, cost } as AiConfig
}

const valid: AICostConfig = { priceBook: price, currency: 'TEST' }

test.group('behavior: config.ai.cost validation', () => {
  test('an absent block passes: the governor is opt-in', ({ assert }) => {
    assert.doesNotThrow(() =>
      assertAiConfig({ allowedProviders: ['claude'], claude: { apiKey: 'k' } } as AiConfig)
    )
  })

  test('the minimal valid block passes', ({ assert }) => {
    assert.doesNotThrow(() => assertAiConfig(withCost(valid)))
  })

  test('priceBook is required: a governor with no prices enforces nothing', ({ assert }) => {
    assert.throws(() => assertAiConfig(withCost({ currency: 'TEST' })), /cost\.priceBook/)
    assert.throws(
      () => assertAiConfig(withCost({ priceBook: 'nope', currency: 'TEST' })),
      /cost\.priceBook/
    )
  })

  test('currency is required: a budget in an unnamed unit is a number nobody can act on', ({
    assert,
  }) => {
    assert.throws(() => assertAiConfig(withCost({ priceBook: price })), /cost\.currency/)
    assert.throws(
      () => assertAiConfig(withCost({ priceBook: price, currency: '   ' })),
      /cost\.currency/
    )
    assert.throws(
      () =>
        assertAiConfig(
          withCost({ priceBook: price, currency: 'x'.repeat(MAX_AI_COST_CURRENCY_CHARS + 1) })
        ),
      /cost\.currency/
    )
  })

  test('charsPerTokenEstimate may be LOWERED but never raised', ({ assert }) => {
    // Lower over-reserves, which settle corrects. Higher under-reserves, which settle
    // cannot correct because it clamps. The floor is open and the ceiling is not.
    assert.doesNotThrow(() =>
      assertAiConfig(withCost({ ...valid, charsPerTokenEstimate: MAX_AI_CHARS_PER_TOKEN }))
    )
    assert.doesNotThrow(() => assertAiConfig(withCost({ ...valid, charsPerTokenEstimate: 1 })))
    assert.throws(
      () =>
        assertAiConfig(withCost({ ...valid, charsPerTokenEstimate: MAX_AI_CHARS_PER_TOKEN + 1 })),
      /UNDER-reserves/
    )
  })

  test('the refusal message says WHY, not just that the value is out of range', ({ assert }) => {
    // A host reading "must be <= 4" would reasonably assume the cap is arbitrary and reach
    // for a workaround. The message has to carry the settle-clamp reasoning or the next
    // person re-opens this as a bug.
    try {
      assertAiConfig(withCost({ ...valid, charsPerTokenEstimate: 8 }))
      assert.fail('a divisor above the ceiling must be refused')
    } catch (error) {
      assert.match((error as Error).message, /settle clamps to the reservation/)
      assert.match((error as Error).message, /never raise it/)
    }
  })

  test('softThresholdRatio must be a fraction, not a percentage', ({ assert }) => {
    // The same trap the provider circuit's rate fields carry: `80` meaning "80 percent"
    // can never be crossed, so the threshold would simply never fire.
    assert.doesNotThrow(() => assertAiConfig(withCost({ ...valid, softThresholdRatio: 0.9 })))
    assert.throws(
      () => assertAiConfig(withCost({ ...valid, softThresholdRatio: 80 })),
      /fraction between 0 and 1/
    )
    assert.throws(
      () => assertAiConfig(withCost({ ...valid, softThresholdRatio: 0 })),
      /fraction between 0 and 1/
    )
  })

  test('maxRequestMicros must be a positive integer within its ceiling', ({ assert }) => {
    assert.doesNotThrow(() => assertAiConfig(withCost({ ...valid, maxRequestMicros: 500_000 })))
    assert.throws(
      () => assertAiConfig(withCost({ ...valid, maxRequestMicros: 0 })),
      /cost\.maxRequestMicros/
    )
    assert.throws(
      () => assertAiConfig(withCost({ ...valid, maxRequestMicros: 1.5 })),
      /cost\.maxRequestMicros/
    )
    // A cap this large is indistinguishable from no cap, and usually means someone typed
    // currency units where micros were meant.
    assert.throws(
      () => assertAiConfig(withCost({ ...valid, maxRequestMicros: 10 ** 15 })),
      /cost\.maxRequestMicros/
    )
  })

  test('acknowledgeUnbudgeted must be a boolean', ({ assert }) => {
    assert.throws(
      () => assertAiConfig(withCost({ ...valid, acknowledgeUnbudgeted: 'yes' })),
      /acknowledgeUnbudgeted/
    )
  })

  test('a non-object cost block is refused', ({ assert }) => {
    assert.throws(() => assertAiConfig(withCost('enabled')), /config\.ai\.cost/)
    assert.throws(() => assertAiConfig(withCost(null)), /config\.ai\.cost/)
  })

  /**
   * B3 (D10-I3): this block had NO key walk at all, and it is one of eleven that did not.
   *
   * The singular `maxRequestMicro` is the whole point. It boots clean today, the cap it was
   * meant to set stays at no cap, and nothing in the deployment can tell the difference between
   * a cap somebody turned off and a cap somebody mistyped. The block is assembled in a variable
   * deliberately: TypeScript's excess-property check already refuses this written inline inside
   * `defineAiConfig`, and what survives that check is a block built in a variable, a spread, a
   * `Record` value, a cast, or a plain-JS host, which is the residue the walk is for.
   *
   * It asserts the ACCEPTED LIST is in the message as well as the key, because a refusal that
   * names the mistake and not the alternatives sends an operator to the source.
   */
  test('an unknown cost key is refused, and the message names it and the accepted list', ({
    assert,
  }) => {
    const mistyped = { ...valid, maxRequestMicro: 50_000 }
    assert.throws(() => assertAiConfig(withCost(mistyped)), /config\.ai\.cost\.maxRequestMicro /)
    assert.throws(() => assertAiConfig(withCost(mistyped)), /accepts: .*maxRequestMicros/)
  })
})
