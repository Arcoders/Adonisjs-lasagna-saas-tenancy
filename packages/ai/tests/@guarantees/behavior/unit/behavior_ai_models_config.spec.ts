import { test } from '@japa/runner'
import { assertAiConfig } from '../../../../src/config/validate_config.js'
import { MAX_AI_MODEL_CATALOG_TIMEOUT_MS } from '../../../../src/config/constants.js'
import { MODEL_CATALOG_CONTRACT_VERSION } from '../../../../src/config/model_catalog.js'
import type { AIModelsConfig, AiConfig } from '../../../../src/config/define_config.js'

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

/**
 * The task vocabulary is checked EAGERLY, unlike the catalog, and the asymmetry
 * is the point. The catalog is answered by a resolver at request time, where a
 * malformed answer is a refusal a tenant pays for. These are literals in a file
 * somebody edits, and boot is the cheapest place to reject them.
 *
 * The reach of that check is pinned here too, in both directions: shape and
 * bounds are caught, and the spelling of a capability is deliberately NOT, because
 * the vocabulary is the host's own and open. Whether anything can actually serve
 * a task is the router's answer, against a catalog, not a list this file holds.
 */
test.group('behavior: config.ai.models.tasks validation', () => {
  test('an absent vocabulary passes: declaring tasks is opt-in', ({ assert }) => {
    assert.doesNotThrow(() => assertAiConfig(withModels({ catalog })))
  })

  test('a well-formed vocabulary passes, including a task that requires nothing', ({ assert }) => {
    assert.doesNotThrow(() =>
      assertAiConfig(
        withModels({
          catalog,
          tasks: {
            contract_review: { requires: ['reasoning', 'longContext'] },
            triage: {},
            summary: { requires: [] },
          },
        })
      )
    )
  })

  test('a vocabulary that is not an object is refused, arrays included', ({ assert }) => {
    assert.throws(() => assertAiConfig(withModels({ catalog, tasks: [] })), /models\.tasks/)
    assert.throws(() => assertAiConfig(withModels({ catalog, tasks: 'chat' })), /models\.tasks/)
  })

  test('a declaration that is not an object names the task it is in', ({ assert }) => {
    assert.throws(
      () => assertAiConfig(withModels({ catalog, tasks: { ocr: ['vision'] } })),
      /models\.tasks\.ocr must be an object/
    )
  })

  test('an unknown key inside a declaration aborts boot', ({ assert }) => {
    assert.throws(
      () => assertAiConfig(withModels({ catalog, tasks: { ocr: { require: ['vision'] } } })),
      /models\.tasks\.ocr\.require is not a known option/
    )
  })

  test('requires must be a list of non-empty capability names', ({ assert }) => {
    assert.throws(
      () => assertAiConfig(withModels({ catalog, tasks: { ocr: { requires: 'vision' } } })),
      /models\.tasks\.ocr\.requires/
    )
    assert.throws(
      () => assertAiConfig(withModels({ catalog, tasks: { ocr: { requires: [''] } } })),
      /models\.tasks\.ocr\.requires/
    )
    assert.throws(
      () => assertAiConfig(withModels({ catalog, tasks: { ocr: { requires: [1] } } })),
      /models\.tasks\.ocr\.requires/
    )
  })

  test('the same capability twice is named rather than quietly deduplicated', ({ assert }) => {
    // Silently fixing a host's config is how a reader ends up believing the file
    // says something it does not.
    assert.throws(
      () =>
        assertAiConfig(withModels({ catalog, tasks: { ocr: { requires: ['vision', 'vision'] } } })),
      /names the same capability twice/
    )
  })

  test("a capability this package never heard of passes: the vocabulary is the host's", ({
    assert,
  }) => {
    // Pinned, because the tempting change is to check these against a list. There
    // is no list to check against: `AiModelCapability` is open by decision and the
    // catalog admits the same strings, so a closed set here would refuse exactly
    // the deployments the open union was written for. The cost is that a
    // misspelling survives boot, and the router is what charges for it, by name.
    assert.doesNotThrow(() =>
      assertAiConfig(
        withModels({ catalog, tasks: { notarize: { requires: ['seal_verification'] } } })
      )
    )
  })

  test('an empty task name is refused', ({ assert }) => {
    assert.throws(
      () => assertAiConfig(withModels({ catalog, tasks: { '': { requires: ['vision'] } } })),
      /a task name must be between 1 and/
    )
  })

  test('an over-long task name is refused', ({ assert }) => {
    assert.throws(
      () => assertAiConfig(withModels({ catalog, tasks: { ['x'.repeat(65)]: {} } })),
      /a task name must be between 1 and/
    )
  })

  test('a vocabulary past its ceiling is refused: the router matches every request against it', ({
    assert,
  }) => {
    const many = Object.fromEntries(Array.from({ length: 65 }, (_, i) => [`t${i}`, {}]))
    assert.throws(() => assertAiConfig(withModels({ catalog, tasks: many })), /past the 64 ceiling/)
    const atCeiling = Object.fromEntries(Array.from({ length: 64 }, (_, i) => [`t${i}`, {}]))
    assert.doesNotThrow(() => assertAiConfig(withModels({ catalog, tasks: atCeiling })))
  })

  test('a task demanding more than the requirement ceiling is a model id with extra steps', ({
    assert,
  }) => {
    const requires = Array.from({ length: 17 }, (_, i) => `cap-${i}`)
    assert.throws(
      () => assertAiConfig(withModels({ catalog, tasks: { everything: { requires } } })),
      /past the 16 ceiling/
    )
  })
})

test.group('behavior: config.ai.models.route validation', () => {
  test('an absent order is the catalog order, and passes', ({ assert }) => {
    assert.doesNotThrow(() => assertAiConfig(withModels({ catalog, route: {} })))
    assert.doesNotThrow(() => assertAiConfig(withModels({ catalog })))
  })

  test('every implemented criterion is accepted, in any order', ({ assert }) => {
    assert.doesNotThrow(() =>
      assertAiConfig(
        withModels({ catalog, route: { order: ['capabilities', 'status', 'context'] } })
      )
    )
  })

  test('an unknown criterion aborts boot rather than being ignored', ({ assert }) => {
    // Checked against a CLOSED list, unlike the capability vocabulary, and the
    // asymmetry is the point: a capability is the host's own word compared only to
    // another of the host's own words, while a criterion is a branch in OUR
    // comparator. Ignoring one would rank by an order nobody declared while the
    // config file says otherwise.
    assert.throws(
      () => assertAiConfig(withModels({ catalog, route: { order: ['latency'] } })),
      /which is none of preference, status, context, capabilities/
    )
  })

  test('a repeated criterion aborts boot: it can break no tie', ({ assert }) => {
    // Not untidy-but-harmless. The second application only ever sees entries the
    // first called equal, so it decides nothing, and whoever wrote it meant a
    // different criterion.
    assert.throws(
      () => assertAiConfig(withModels({ catalog, route: { order: ['status', 'status'] } })),
      /lists "status" twice/
    )
  })

  test('an unknown key under route aborts boot', ({ assert }) => {
    assert.throws(
      () => assertAiConfig(withModels({ catalog, route: { weights: { cost: 0.25 } } })),
      /config\.ai\.models\.route\.weights is not a known option/
    )
  })

  test('a non-array order is refused rather than coerced', ({ assert }) => {
    assert.throws(
      () => assertAiConfig(withModels({ catalog, route: { order: 'status' } })),
      /must be an array of criteria/
    )
  })
})

test.group('behavior: which models can see is declared once', () => {
  test('a catalog and a vision list together abort boot', ({ assert }) => {
    // Two doors onto one decision drift, and this pair drifts expensively: a model
    // added to the list and not the catalog is a picture that never gets sent, and
    // one added to the catalog and not the list is a picture refused 403 by a rail
    // nobody remembered was still on.
    assert.throws(
      () =>
        assertAiConfig({
          allowedProviders: ['claude'],
          claude: { apiKey: 'k' },
          models: { catalog },
          vision: { models: ['claude-opus-4-8'] },
        } as unknown as AiConfig),
      /cannot both be set/
    )
  })

  test('either one alone is fine, and so is the rest of the vision block beside a catalog', ({
    assert,
  }) => {
    // The bounds and the preparer are not a second declaration of anything: they say
    // how big a picture may be, not which model may read one.
    assert.doesNotThrow(() =>
      assertAiConfig({
        allowedProviders: ['claude'],
        claude: { apiKey: 'k' },
        models: { catalog },
        vision: { maxImageBytes: 1_000_000 },
      } as unknown as AiConfig)
    )
    assert.doesNotThrow(() =>
      assertAiConfig({
        allowedProviders: ['claude'],
        claude: { apiKey: 'k' },
        vision: { models: ['claude-opus-4-8'] },
      } as unknown as AiConfig)
    )
  })
})
