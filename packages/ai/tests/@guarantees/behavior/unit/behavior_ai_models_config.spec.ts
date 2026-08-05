import { test } from '@japa/runner'
import { assertAiConfig } from '../../../../src/validate_config.js'
import { MAX_AI_MODEL_CATALOG_TIMEOUT_MS } from '../../../../src/constants.js'
import { MODEL_CATALOG_CONTRACT_VERSION } from '../../../../src/types/model_catalog.js'
import type { AIModelsConfig, AiConfig } from '../../../../src/define_config.js'

/**
 * `config.ai.models` boot validation.
 *
 * Two of these are the reason the file exists rather than a paragraph in the
 * general config spec.
 *
 * The unknown-key refusal matters more here than in any block before it.
 * `resolveTimeoutMs` for `resolverTimeoutMs` would silently restore the default
 * deadline; `catalogue` for `catalog` would leave a deployment that believes it
 * routes by capability doing nothing of the kind. Neither has a symptom until
 * somebody reads a bill, which is exactly the class of mistake a boot abort is
 * for.
 *
 * The contract-version refusal is the five-year half. A resolver written against
 * a newer seam than this satellite implements is refused at boot rather than
 * called and half-understood, which is the same answer the capability manifest
 * and the image preparer give.
 */

const catalog = { resolve: async () => ({ models: [] }) }

function withModels(models: unknown): AiConfig {
  return { allowedProviders: ['claude'], claude: { apiKey: 'k' }, models } as AiConfig
}

const valid: AIModelsConfig = { catalog }

test.group('behavior: config.ai.models validation', () => {
  test('an absent block passes: capability routing is opt-in', ({ assert }) => {
    assert.doesNotThrow(() =>
      assertAiConfig({ allowedProviders: ['claude'], claude: { apiKey: 'k' } } as AiConfig)
    )
  })

  test('the minimal valid block passes', ({ assert }) => {
    assert.doesNotThrow(() => assertAiConfig(withModels(valid)))
  })

  test('a non-object block is refused rather than coerced', ({ assert }) => {
    assert.throws(() => assertAiConfig(withModels('yes')), /config\.ai\.models/)
  })

  test('an unknown key aborts boot rather than being ignored', ({ assert }) => {
    assert.throws(
      () => assertAiConfig(withModels({ catalog, resolveTimeoutMs: 1000 })),
      /config\.ai\.models\.resolveTimeoutMs is not a known option/
    )
    assert.throws(
      () => assertAiConfig(withModels({ catalogue: catalog })),
      /config\.ai\.models\.catalogue is not a known option/
    )
  })

  test('catalog is required: a models block with no catalog is a router with nothing to rank', ({
    assert,
  }) => {
    assert.throws(() => assertAiConfig(withModels({})), /config\.ai\.models\.catalog/)
    assert.throws(
      () => assertAiConfig(withModels({ catalog: null })),
      /config\.ai\.models\.catalog/
    )
  })

  test('a catalog that is a bare function is refused: the seam is an object with resolve()', ({
    assert,
  }) => {
    // The price book is a bare function and this one is not, on purpose: only an
    // object can carry the contract version that makes the compat check possible.
    assert.throws(
      () => assertAiConfig(withModels({ catalog: async () => ({ models: [] }) })),
      /config\.ai\.models\.catalog/
    )
  })

  test('a catalog object with no resolve() names the method it is missing', ({ assert }) => {
    assert.throws(
      () => assertAiConfig(withModels({ catalog: { contractVersion: 1 } })),
      /config\.ai\.models\.catalog\.resolve must be a function/
    )
  })

  test('the version this satellite implements is accepted', ({ assert }) => {
    assert.doesNotThrow(() =>
      assertAiConfig(
        withModels({ catalog: { ...catalog, contractVersion: MODEL_CATALOG_CONTRACT_VERSION } })
      )
    )
  })

  test('a version NEWER than the satellite aborts boot rather than reading half a seam', ({
    assert,
  }) => {
    assert.throws(
      () =>
        assertAiConfig(
          withModels({
            catalog: { ...catalog, contractVersion: MODEL_CATALOG_CONTRACT_VERSION + 1 },
          })
        ),
      /newer than the .* this satellite implements/
    )
  })

  test('a malformed version is refused before it is compared', ({ assert }) => {
    assert.throws(
      () => assertAiConfig(withModels({ catalog: { ...catalog, contractVersion: 0 } })),
      /contractVersion, when set, must be a positive integer/
    )
    assert.throws(
      () => assertAiConfig(withModels({ catalog: { ...catalog, contractVersion: 1.5 } })),
      /contractVersion, when set, must be a positive integer/
    )
  })

  test('an unversioned resolver is accepted: declaring none means the pre-versioning shape', ({
    assert,
  }) => {
    assert.doesNotThrow(() => assertAiConfig(withModels({ catalog })))
  })

  test('resolverTimeoutMs past its ceiling aborts boot rather than being clamped in silence', ({
    assert,
  }) => {
    assert.doesNotThrow(() =>
      assertAiConfig(withModels({ catalog, resolverTimeoutMs: MAX_AI_MODEL_CATALOG_TIMEOUT_MS }))
    )
    assert.throws(
      () =>
        assertAiConfig(
          withModels({ catalog, resolverTimeoutMs: MAX_AI_MODEL_CATALOG_TIMEOUT_MS + 1 })
        ),
      /models\.resolverTimeoutMs/
    )
    assert.throws(
      () => assertAiConfig(withModels({ catalog, resolverTimeoutMs: 0 })),
      /models\.resolverTimeoutMs/
    )
  })
})
