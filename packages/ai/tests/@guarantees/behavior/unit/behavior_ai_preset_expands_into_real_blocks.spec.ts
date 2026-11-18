import { test } from '@japa/runner'
import { AI_PRESETS, AI_DLP_DETECTORS } from '../../../../src/config/constants.js'
import { deployPosture } from '../../../../src/compliance/posture.js'
import {
  defineAiConfig,
  defineExtractSchema,
  defineModelCatalog,
  defineObligation,
  defineRegulatoryProfile,
  type AiConfig,
} from '../../../../src/config/define_config.js'

/**
 * A minimal, valid config that writes NONE of the blocks any preset touches. Every
 * cell assertion below reads a field this base leaves out, which is the only way a
 * "the preset filled it in" claim can fail when the preset stops being applied.
 * Writing `injection: {}` or `outputDlp: {...}` here for tidiness would make most of
 * this file pass against a resolver that returns its argument.
 */
function bare(): AiConfig {
  return {
    allowedProviders: ['claude'],
    defaultProvider: 'claude',
    claude: { apiKey: 'sk-test', defaultModel: 'claude-opus-4-8' },
  }
}

test.group('config preset | the table is not empty', () => {
  // Every loop below iterates the table. A table that lost its rows would make all
  // of them pass over nothing, which is the shape this package keeps finding.
  test('hardened declares at least one block', ({ assert }) => {
    assert.isAbove(Object.keys(AI_PRESETS.hardened).length, 0)
  })

  test('every preset value is a plain object at most two levels deep', ({ assert }) => {
    // The resolver merges block, then field. A third level would be silently
    // overwritten wholesale rather than merged, so the table may not grow one.
    for (const [name, blocks] of Object.entries(AI_PRESETS)) {
      for (const [block, cells] of Object.entries(blocks)) {
        assert.isObject(cells, `${name}.${block}`)
        for (const [field, value] of Object.entries(cells)) {
          const nested = typeof value === 'object' && value !== null && !Array.isArray(value)
          assert.isFalse(nested, `${name}.${block}.${field} nests deeper than the merge goes`)
        }
      }
    }
  })
})

test.group('config preset | hardened writes the blocks it names', () => {
  test('an absent injection block is filled from the table', ({ assert }) => {
    const resolved = defineAiConfig({ ...bare(), preset: 'hardened' })
    assert.equal(resolved.injection?.onError, 'closed')
    assert.isTrue(resolved.injection?.scanRetrieved)
  })

  test('an absent outputDlp block gets every built-in detector', ({ assert }) => {
    const resolved = defineAiConfig({ ...bare(), preset: 'hardened' })
    assert.deepEqual([...(resolved.outputDlp?.detectors ?? [])], [...AI_DLP_DETECTORS])
  })

  test('onMatch is left alone so observe stays reachable', ({ assert }) => {
    // Writing it would resolve to the same 'block' the default already gives, so the
    // cell could not fail; leaving it out is what keeps a staged rollout available.
    const resolved = defineAiConfig({ ...bare(), preset: 'hardened' })
    assert.isUndefined(resolved.outputDlp?.onMatch)
  })

  test('the key is gone, so nothing downstream can branch on it', ({ assert }) => {
    const resolved = defineAiConfig({ ...bare(), preset: 'hardened' })
    assert.isUndefined(resolved.preset)
    assert.isFalse(Object.hasOwn(resolved, 'preset'))
  })

  test('hardened changes the observable deploy posture', ({ assert }) => {
    // The read-back assertions above would all still pass if the table were edited
    // to restate today's defaults. This one would not: it compares what the rest of
    // the package can actually see.
    const plain = deployPosture(defineAiConfig(bare()))
    const hard = deployPosture(defineAiConfig({ ...bare(), preset: 'hardened' }))
    assert.notDeepEqual(hard, plain)
    assert.deepEqual(plain.outputDlp, { kind: 'off' })
    // Read whole rather than by length, because the posture now carries what a match
    // DOES and a count cannot see it: a preset that enabled every detector under
    // `observe` would pass a length check and enforce nothing.
    assert.deepEqual(hard.outputDlp, {
      kind: 'on',
      detectors: AI_DLP_DETECTORS,
      action: 'block',
    })
  })
})

test.group('config preset | anything the host wrote wins', () => {
  test('a host field survives, field by field, for every cell in the table', ({ assert }) => {
    // Per cell rather than sampled: a merge that got one block right and inverted
    // another would pass a spot check.
    for (const [block, cells] of Object.entries(AI_PRESETS.hardened)) {
      for (const [field, presetValue] of Object.entries(cells)) {
        const sentinel = presetValue === true ? false : 'host-sentinel'
        assert.notDeepEqual(sentinel, presetValue, `${block}.${field} sentinel collides`)
        const resolved = defineAiConfig({
          ...bare(),
          preset: 'hardened',
          [block]: { [field]: sentinel },
        } as unknown as AiConfig)
        const got = (resolved as unknown as Record<string, Record<string, unknown>>)[block]
        assert.deepEqual(got?.[field], sentinel, `${block}.${field} was overwritten`)
      }
    }
  })

  test('a deliberately empty detector list is not refilled', ({ assert }) => {
    // The security row. An empty list is a written posture, not an omission, and a
    // merge that treated it as "nothing here" would turn five detectors on for a
    // host that had said no.
    const resolved = defineAiConfig({ ...bare(), preset: 'hardened', outputDlp: { detectors: [] } })
    assert.lengthOf(resolved.outputDlp?.detectors ?? [1], 0)
  })

  test('writing the one field that makes the injection cells matter keeps them', ({ assert }) => {
    // A block-level merge passes every other test in this file and fails this one.
    // The two injection cells do nothing without a classifier, so a host wiring one
    // is the only configuration where they are reachable at all; handing them back
    // at that exact moment would leave them dead everywhere.
    const resolved = defineAiConfig({
      ...bare(),
      preset: 'hardened',
      injection: { classifier: () => ({ action: 'allow' as const }) },
    })
    assert.equal(resolved.injection?.onError, 'closed')
    assert.isTrue(resolved.injection?.scanRetrieved)
    assert.isFunction(resolved.injection?.classifier)
  })
})

test.group('config preset | balanced and the no-preset path', () => {
  test('balanced is deep-equal to omitting the key', ({ assert }) => {
    // The testable form of "balanced sets nothing". A cell added to it later fails
    // here rather than silently re-configuring hosts that wrote the word.
    assert.deepEqual(defineAiConfig({ ...bare(), preset: 'balanced' }), bare())
  })

  test('no preset returns the very object it was handed', ({ assert }) => {
    const input = bare()
    assert.strictEqual(defineAiConfig(input), input)
  })
})

test.group('config preset | the authoring helpers are identities', () => {
  test('each returns its argument unchanged', ({ assert }) => {
    const profile = { id: 'p', name: 'n', obligations: [] } as unknown as Parameters<
      typeof defineRegulatoryProfile
    >[0]
    const obligation = { id: 'o' } as unknown as Parameters<typeof defineObligation>[0]
    const catalog = { models: [] } as unknown as Parameters<typeof defineModelCatalog>[0]
    const schema = { type: 'object' } as unknown as Parameters<typeof defineExtractSchema>[0]
    assert.strictEqual(defineRegulatoryProfile(profile), profile)
    assert.strictEqual(defineObligation(obligation), obligation)
    assert.strictEqual(defineModelCatalog(catalog), catalog)
    assert.strictEqual(defineExtractSchema(schema), schema)
  })
})
