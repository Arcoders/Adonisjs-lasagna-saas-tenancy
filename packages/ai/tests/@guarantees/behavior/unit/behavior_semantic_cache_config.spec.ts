import { test } from '@japa/runner'
import { assertAiConfig } from '../../../../src/config/validate_config.js'
import type { AiConfig, AiSemanticCacheConfig } from '../../../../src/config/define_config.js'
import { AI_IDEMPOTENCY_MAX_BYTES } from '../../../../src/config/constants.js'

/**
 * The boot refusals that stand between a host and a shared cache that behaves in a way
 * they did not choose.
 *
 * Two of them are new with the similarity tier and neither is a taste question.
 * `maxDistance` is bounded by geometry: at a cosine distance of 1 two vectors are
 * orthogonal, which for text embeddings means the questions have nothing to do with
 * each other, so a ceiling at or above it would make whichever question was asked first
 * the answer to all the rest. And the ring has to FIT the store that holds it, because
 * an oversized write is skipped silently by design there, so a ring that only crosses
 * the cap once it fills up would make the cache work for a few minutes and then stop
 * learning forever with nothing to see.
 */

function withCache(semanticCache: AiSemanticCacheConfig, embedding?: AiConfig['embedding']) {
  return {
    allowedProviders: ['claude'],
    defaultProvider: 'claude',
    claude: { apiKey: 'sk-test', defaultModel: 'claude-opus-4-8' },
    semanticCache,
    ...(embedding === undefined ? {} : { embedding }),
  } as AiConfig
}

test.group('behavior | the semantic cache config refuses what it cannot mean', () => {
  test('the exact tier alone is a complete configuration', ({ assert }) => {
    // No `maxDistance` is not an incomplete config to be defaulted. It is a host asking
    // for sharing between identical asks and nothing more, which is the conservative
    // half of the feature and a sensible place to stop.
    assert.doesNotThrow(() => assertAiConfig(withCache({ enabled: true })))
  })

  /**
   * REWRITTEN BY B2 (D10-I2), AND IT ASSERTED THE DEFECT STATE AS THE CONTRACT.
   *
   * It read `withCache({ enabled: true, maxDistance: 0.08 })` with `embedding` OMITTED and
   * asserted that boots. It does not any more, and the case did not merely miss its defect: the
   * similarity tier only runs when there is an embedding backend to produce a vector, so a
   * distance set without one is a number validated, clamped, stored and read by nothing, which is
   * the severest pattern in this domain. With the old case in place the repair reads as a
   * regression, which is why `19-execution.md` section 5 wants the move written out rather than
   * folded into a diff.
   *
   * The helper already took `embedding` as an optional second argument, which is the part that
   * makes the rewrite small: every case that means "a distance the tier can use" now says so.
   */
  test('a distance ceiling inside the interval is accepted, with a backend to use it', ({
    assert,
  }) => {
    // A COMPLETE minimal block, copied from what `assertEmbeddingConfig` requires rather than
    // guessed: `baseUrl` is required too, and the first version of this fixture omitted it and
    // failed on the wrong refusal, which reads exactly like the refusal under test.
    const embedding = {
      apiKey: 'k',
      baseUrl: 'https://api.openai.com/v1',
    } as AiConfig['embedding']
    assert.doesNotThrow(() =>
      assertAiConfig(withCache({ enabled: true, maxDistance: 0.08 }, embedding))
    )
    assert.doesNotThrow(() =>
      assertAiConfig(withCache({ enabled: true, maxDistance: 0.999 }, embedding))
    )
  })

  test('the same distance with NO embedding block is refused, naming the acknowledgement', ({
    assert,
  }) => {
    assert.throws(
      () => assertAiConfig(withCache({ enabled: true, maxDistance: 0.08 })),
      /acknowledgeInertSimilarityTier/
    )
  })

  test('and the inert posture is admitted when a host says it is deliberate', ({ assert }) => {
    // A real case rather than an escape hatch: a host staging an embedding rollout can write the
    // distance it intends to use before the backend exists. The `ai_semantic_cache` doctor check
    // keeps reporting the posture, so it does not become invisible by being accepted.
    assert.doesNotThrow(() =>
      assertAiConfig({
        ...withCache({ enabled: true, maxDistance: 0.08 }),
        acknowledgeInertSimilarityTier: true,
      })
    )
  })

  test('a ceiling at or past orthogonality is refused, with the reason', ({ assert }) => {
    for (const maxDistance of [1, 1.5, 2]) {
      assert.throws(
        () => assertAiConfig(withCache({ enabled: true, maxDistance })),
        /answer every question with whichever one was asked first/
      )
    }
  })

  test('a ceiling of zero or below is refused', ({ assert }) => {
    // Zero asks for an identical vector, which is the exact tier's job and already free;
    // a negative one is a number no distance can be.
    for (const maxDistance of [0, -0.1]) {
      assert.throws(
        () => assertAiConfig(withCache({ enabled: true, maxDistance })),
        /must be a fraction between 0 and 1 exclusive/
      )
    }
  })

  test('a non-finite ceiling is refused rather than compared against', ({ assert }) => {
    for (const maxDistance of [Number.NaN, Number.POSITIVE_INFINITY]) {
      assert.throws(
        () => assertAiConfig(withCache({ enabled: true, maxDistance })),
        /must be a fraction between 0 and 1 exclusive/
      )
    }
    assert.throws(
      () => assertAiConfig(withCache({ enabled: true, maxDistance: '0.1' as unknown as number })),
      /must be a fraction between 0 and 1 exclusive/
    )
  })

  test('the default ring fits the store at the default dimension', ({ assert }) => {
    // The relation the default was chosen against. If either number moves without the
    // other, boot starts refusing a configuration that ships in the guide.
    assert.doesNotThrow(() => assertAiConfig(withCache({ enabled: true })))
    assert.doesNotThrow(() =>
      assertAiConfig(
        withCache(
          { enabled: true },
          {
            dimension: 1536,
            provider: 'openai',
            apiKey: 'k',
            baseUrl: 'https://api.openai.com',
          }
        )
      )
    )
  })

  test('a ring that would not fit is refused at boot, not on the day it filled', ({ assert }) => {
    assert.throws(
      () =>
        assertAiConfig(
          withCache(
            { enabled: true, maxIndexEntries: 512 },
            {
              dimension: 1536,
              provider: 'openai',
              apiKey: 'k',
              baseUrl: 'https://api.openai.com',
            }
          )
        ),
      /would be written until it filled up and then silently stop/
    )
  })

  test('the refusal carries the arithmetic and a number that would work', ({ assert }) => {
    // A ceiling message that only says "too big" leaves the operator guessing, on a knob
    // whose right value depends on a dimension they set in a different block.
    let message = ''
    try {
      assertAiConfig(
        withCache(
          { enabled: true, maxIndexEntries: 512 },
          {
            dimension: 1536,
            provider: 'openai',
            apiKey: 'k',
            baseUrl: 'https://api.openai.com',
          }
        )
      )
    } catch (error) {
      message = (error as Error).message
    }
    assert.include(message, '512')
    assert.include(message, '1536')
    assert.include(message, String(AI_IDEMPOTENCY_MAX_BYTES))
    assert.match(message, /Lower maxIndexEntries to at most \d+/)
  })

  test('a smaller dimension buys a bigger ring, which is the point of checking both', ({
    assert,
  }) => {
    // The check is a relation between two host numbers rather than a cap on one of them.
    // A deployment on a 384-dimension local model can hold four times the questions.
    assert.doesNotThrow(() =>
      assertAiConfig(
        withCache(
          { enabled: true, maxIndexEntries: 96 },
          {
            dimension: 384,
            provider: 'openai',
            apiKey: 'k',
            baseUrl: 'https://api.openai.com',
          }
        )
      )
    )
    assert.throws(
      () =>
        assertAiConfig(
          withCache(
            { enabled: true, maxIndexEntries: 96 },
            {
              dimension: 1536,
              provider: 'openai',
              apiKey: 'k',
              baseUrl: 'https://api.openai.com',
            }
          )
        ),
      /silently stop/
    )
  })

  test('an unknown key in the block is still a typo rather than an extension', ({ assert }) => {
    assert.throws(
      () =>
        assertAiConfig(
          withCache({ enabled: true, maxDistanc: 0.1 } as unknown as AiSemanticCacheConfig)
        ),
      /is not a known option/
    )
  })
})
