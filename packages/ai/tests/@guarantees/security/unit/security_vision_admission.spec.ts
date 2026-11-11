import { test } from '@japa/runner'
import { admitVisionRequest, resolveVisionSettings } from '../../../../src/gateway/image_gate.js'

/**
 * Vision belongs to the MODEL, and a request that carries pictures to a model
 * nobody declared can see is refused rather than flattened to its text.
 *
 * The failure this guards against does not look like a failure. A text model
 * handed a picture does not error: it answers off the words around the picture,
 * so a scan of an identity document comes back with confident, invented fields.
 * That is worse than a refusal, because a refusal is visible. Hence three
 * declarations that all have to agree, and a default of no.
 */

const CLAUDE_WITH_EYES = 'claude-sonnet-4-5-20260101'

/** The rail on, with one model declared. */
const seeing = resolveVisionSettings({ models: [CLAUDE_WITH_EYES] })

function verdict(overrides: Partial<Parameters<typeof admitVisionRequest>[0]> = {}) {
  return admitVisionRequest({
    imageCount: 2,
    provider: 'claude',
    providerVision: true,
    model: CLAUDE_WITH_EYES,
    settings: seeing,
    ...overrides,
  })
}

test.group('security: which model may be sent a picture', () => {
  test('admits images for a model the host declared, on an adapter that serializes them', ({
    assert,
  }) => {
    assert.deepEqual(verdict(), { ok: true })
  })

  test('refuses a model the host has not declared, whatever the adapter can do', ({ assert }) => {
    const result = verdict({ model: 'claude-haiku-text-only' })
    assert.isFalse(result.ok)
    if (result.ok) return
    assert.equal(result.reason, 'model_cannot_see')
    assert.include(result.detail, 'config.ai.vision.models')
  })

  test('the declaration is an exact id: a family prefix does not carry over to a build', ({
    assert,
  }) => {
    // A dated build is a different model with different capabilities, and a
    // prefix match is how a text-only sibling gets admitted by accident.
    const byFamily = resolveVisionSettings({ models: ['claude-sonnet'] })
    const result = verdict({ settings: byFamily })
    assert.isFalse(result.ok)
    if (!result.ok) assert.equal(result.reason, 'model_cannot_see')
  })

  test('refuses when the adapter does not declare it can serialize an image', ({ assert }) => {
    for (const declared of [undefined, false]) {
      const result = verdict({ providerVision: declared })
      assert.isFalse(result.ok)
      if (result.ok) continue
      assert.equal(result.reason, 'provider_cannot_serialize')
    }
  })

  test('refuses when the deployment accepts no images at all', ({ assert }) => {
    const result = verdict({ settings: resolveVisionSettings(undefined) })
    assert.isFalse(result.ok)
    if (result.ok) return
    assert.equal(result.reason, 'vision_disabled')
  })

  test('a vision block with no model list declares nothing, and nothing is the default', ({
    assert,
  }) => {
    const result = verdict({ settings: resolveVisionSettings({}) })
    assert.isFalse(result.ok)
    if (!result.ok) assert.equal(result.reason, 'model_cannot_see')
  })

  test('a request naming no model and a provider with no default is refused, not guessed', ({
    assert,
  }) => {
    const result = verdict({ model: '' })
    assert.isFalse(result.ok)
    if (result.ok) return
    assert.equal(result.reason, 'model_cannot_see')
    assert.include(result.detail, 'no model named')
  })
})

test.group('security: the text path is untouched', () => {
  test('a request with no images is admitted whatever the three declarations say', ({ assert }) => {
    assert.deepEqual(
      admitVisionRequest({
        imageCount: 0,
        provider: 'mock',
        providerVision: undefined,
        model: 'a-text-model',
        settings: resolveVisionSettings(undefined),
      }),
      { ok: true }
    )
  })

  test('a negative count is treated as none, never as a reason to refuse', ({ assert }) => {
    assert.deepEqual(verdict({ imageCount: -1 }), { ok: true })
  })
})

test.group('security: the refusal order says which thing to fix', () => {
  test('the rail is named first when nothing is configured, not the model', ({ assert }) => {
    // All three are wrong here. The operator's first move is turning the rail on
    // and choosing the bounds, so that is what the refusal names.
    const result = admitVisionRequest({
      imageCount: 1,
      provider: 'mock',
      providerVision: false,
      model: 'unknown',
      settings: resolveVisionSettings(undefined),
    })
    assert.isFalse(result.ok)
    if (!result.ok) assert.equal(result.reason, 'vision_disabled')
  })

  test('the adapter ceiling is named before the model list', ({ assert }) => {
    // A host adding the model to its list would still be refused, so naming the
    // model here would send them to fix the wrong thing.
    const result = verdict({ providerVision: false, model: 'not-declared' })
    assert.isFalse(result.ok)
    if (!result.ok) assert.equal(result.reason, 'provider_cannot_serialize')
  })
})
