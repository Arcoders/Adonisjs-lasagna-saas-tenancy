import { test } from '@japa/runner'
import { assertAiConfig } from '../../../../src/config/validate_config.js'
import { defineAiConfig, type AiConfig } from '../../../../src/config/define_config.js'

function bare(): AiConfig {
  return {
    allowedProviders: ['claude'],
    defaultProvider: 'claude',
    claude: { apiKey: 'sk-test', defaultModel: 'claude-opus-4-8' },
  }
}

test.group('config preset | an unexpanded preset stops the boot', () => {
  test('a preset written into a bare object literal is refused', ({ assert }) => {
    // The one failure mode the whole design exists to make impossible: a config file
    // that names controls which are not on. Expansion removes the key, so a key still
    // here is proof it never happened, and there is nothing else to detect that by.
    assert.throws(
      () => assertAiConfig({ ...bare(), preset: 'hardened' }),
      /config\.ai\.preset reached boot validation unresolved/
    )
  })

  test('the refusal says what to do about it', ({ assert }) => {
    // An operator reads this at deploy time with no context. It has to name the fix.
    assert.throws(() => assertAiConfig({ ...bare(), preset: 'hardened' }), /defineAiConfig/)
  })

  test('the same config expanded first passes', ({ assert }) => {
    // The negative half. Without it this file passes against an assertAiConfig that
    // refuses every config it is handed.
    assert.doesNotThrow(() => assertAiConfig(defineAiConfig({ ...bare(), preset: 'hardened' })))
  })

  test('what the preset conjured is validated like anything the host wrote', ({ assert }) => {
    // A preset must not be able to smuggle a block past validation. The blocks it
    // writes reach assertAiConfig by the same path a hand-written block does, so a
    // future cell that is out of bounds aborts the boot instead of shipping.
    const resolved = defineAiConfig({ ...bare(), preset: 'hardened' })
    assert.isDefined(resolved.outputDlp)
    assert.isDefined(resolved.injection)
    assert.doesNotThrow(() => assertAiConfig(resolved))
  })
})

test.group('config preset | an unknown preset name is refused', () => {
  test('the name is checked at expansion, not left to a later read', ({ assert }) => {
    assert.throws(
      () => defineAiConfig({ ...bare(), preset: 'strict' } as unknown as AiConfig),
      /config\.ai\.preset must be one of/
    )
  })

  test('the message names the legal values', ({ assert }) => {
    // A closed vocabulary that refuses without naming its members makes the reader
    // go and read the source, which is the same pattern the detector list follows.
    assert.throws(
      () => defineAiConfig({ ...bare(), preset: 'strict' } as unknown as AiConfig),
      /'hardened'/
    )
  })
})

test.group('config preset | an unknown top-level option is refused', () => {
  test('a typo aborts the boot instead of running at the default', ({ assert }) => {
    // Seven nested blocks already refuse an unknown key; the top level did not, so
    // `maxPromtChars` booted clean and then ran at 32000 forever with nothing to say
    // the option the host wrote had never been read.
    assert.throws(
      () => assertAiConfig({ ...bare(), maxPromtChars: 4096 } as unknown as AiConfig),
      /config\.ai\.maxPromtChars is not a known option/
    )
  })

  test('the message lists what is accepted', ({ assert }) => {
    assert.throws(
      () => assertAiConfig({ ...bare(), maxPromtChars: 4096 } as unknown as AiConfig),
      /maxPromptChars/
    )
  })

  test('every field the interface declares is accepted', ({ assert }) => {
    // The negative half, and the one that keeps the list from being too narrow: a
    // key list missing a real option would refuse a config that has always worked.
    assert.doesNotThrow(() => assertAiConfig(bare()))
  })
})
