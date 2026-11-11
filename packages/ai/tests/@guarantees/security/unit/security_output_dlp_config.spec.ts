import { test } from '@japa/runner'
import { assertAiConfig } from '../../../../src/config/validate_config.js'
import {
  AI_DLP_DETECTORS,
  DEFAULT_AI_OUTPUT_OVERLAP_CHARS,
  MAX_AI_OUTPUT_OVERLAP_CHARS,
} from '../../../../src/config/constants.js'

/**
 * Boot validation for `config.ai.outputDlp`.
 *
 * The value here is the NAMING failure. A mistyped detector in a list of five is
 * a control the operator believes is running and is not, which is strictly worse
 * than never having configured it; the message has to say which entry was wrong
 * and what the valid names are, because a boot abort reading "invalid config" at
 * 2am is a guessing game.
 */

const base = {
  allowedProviders: ['claude'],
  defaultProvider: 'claude',
  claude: { apiKey: 'sk-test' },
}

const withDlp = (outputDlp: unknown) => ({ ...base, outputDlp }) as never

test.group('security: outputDlp boot validation', () => {
  test('an absent block is accepted (the detectors are opt-in)', ({ assert }) => {
    assert.doesNotThrow(() => assertAiConfig(base as never))
  })

  test('every declared detector name is accepted', ({ assert }) => {
    assert.doesNotThrow(() => assertAiConfig(withDlp({ detectors: [...AI_DLP_DETECTORS] })))
  })

  test('an empty detector list is accepted and says nothing runs', ({ assert }) => {
    assert.doesNotThrow(() => assertAiConfig(withDlp({ detectors: [] })))
  })

  test('an unknown detector names itself in the abort', ({ assert }) => {
    assert.throws(
      () => assertAiConfig(withDlp({ detectors: ['pan-luhn', 'social-security-number'] })),
      /contains "social-security-number", which is not a built-in detector/
    )
  })

  test('a near-miss typo is refused rather than silently ignored', ({ assert }) => {
    assert.throws(() => assertAiConfig(withDlp({ detectors: ['pan_luhn'] })), /not a built-in/)
  })

  test('a missing detectors key is refused', ({ assert }) => {
    assert.throws(() => assertAiConfig(withDlp({ onMatch: 'block' })), /must be an array/)
  })

  test('an unknown action is refused and lists the valid ones', ({ assert }) => {
    assert.throws(
      () => assertAiConfig(withDlp({ detectors: [], onMatch: 'redact' })),
      /onMatch must be one of mask \| block \| observe/
    )
  })

  test('each valid action is accepted', ({ assert }) => {
    for (const onMatch of ['mask', 'block', 'observe']) {
      assert.doesNotThrow(() => assertAiConfig(withDlp({ detectors: [], onMatch })))
    }
  })

  test('overlapChars is bounded at both ends', ({ assert }) => {
    assert.doesNotThrow(() => assertAiConfig(withDlp({ detectors: [], overlapChars: 0 })))
    assert.doesNotThrow(() =>
      assertAiConfig(withDlp({ detectors: [], overlapChars: MAX_AI_OUTPUT_OVERLAP_CHARS }))
    )
    assert.throws(
      () =>
        assertAiConfig(withDlp({ detectors: [], overlapChars: MAX_AI_OUTPUT_OVERLAP_CHARS + 1 })),
      /overlapChars must be an integer between 0 and/
    )
    assert.throws(() => assertAiConfig(withDlp({ detectors: [], overlapChars: -1 })), /between 0/)
    assert.throws(() => assertAiConfig(withDlp({ detectors: [], overlapChars: 1.5 })), /integer/)
  })

  test('a non-object block is refused', ({ assert }) => {
    assert.throws(() => assertAiConfig(withDlp('yes')), /must be an object/)
  })

  test('the default carry sits under the ceiling', ({ assert }) => {
    assert.isBelow(DEFAULT_AI_OUTPUT_OVERLAP_CHARS, MAX_AI_OUTPUT_OVERLAP_CHARS)
  })
})
