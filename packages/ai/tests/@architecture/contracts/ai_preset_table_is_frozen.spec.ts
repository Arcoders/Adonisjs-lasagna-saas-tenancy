import { test } from '@japa/runner'
import { AI_PRESETS } from '../../../src/config/constants.js'

/**
 * The committed shape of every preset.
 *
 * This is the mechanism behind the promise that a preset never changes content
 * within a major version, and the promise is the only reason a preset is safe to
 * depend on: a host writes one word and stops thinking about those fields, so
 * tightening a cell in a minor would re-configure a deployment whose owner never
 * touched it and has no reason to look. Editing this golden is the moment to ask
 * whether the change belongs in a NEW preset name instead.
 *
 * Deliberately a literal rather than a serialization of the table it guards, which
 * would agree with any edit.
 */
const GOLDEN = {
  hardened: {
    injection: { onError: 'closed', scanRetrieved: true },
    outputDlp: {
      detectors: ['pan-luhn', 'iban-mod97', 'private-key-block', 'jwt', 'aws-access-key-id'],
    },
  },
  balanced: {},
}

test.group('contracts | the preset table is frozen for the major', () => {
  test('every preset matches its committed shape', ({ assert }) => {
    assert.deepEqual(JSON.parse(JSON.stringify(AI_PRESETS)), GOLDEN)
  })

  test('the preset names are exactly the committed ones', ({ assert }) => {
    // Separate from the deep-equal because a name is a different kind of promise: a
    // removed name breaks a config file that boots today, and a new one is the
    // sanctioned way to ship a hardening, so it should be a deliberate edit here.
    assert.deepEqual(Object.keys(AI_PRESETS).sort(), Object.keys(GOLDEN).sort())
  })

  test('the golden is not vacuous', ({ assert }) => {
    // A table narrowed to `Record<string, unknown>` somewhere upstream, or emptied,
    // would let both assertions above pass over nothing.
    assert.isAbove(Object.keys(GOLDEN.hardened).length, 0)
    assert.isAbove(Object.keys(AI_PRESETS).length, 1)
  })
})
