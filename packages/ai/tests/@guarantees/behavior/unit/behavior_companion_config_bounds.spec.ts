import { test } from '@japa/runner'
import { assertAiConfig } from '../../../../src/config/validate_config.js'
import {
  DEFAULT_AI_COMPANION_ATTACH_PER_USER_PER_MINUTE,
  DEFAULT_AI_COMPANION_HANDOFF_PER_MINUTE,
  DEFAULT_AI_COMPANION_HANDOFF_PER_TENANT_PER_MINUTE,
  MAX_AI_COMPANION_ATTACH_PER_USER_PER_MINUTE,
  MAX_AI_COMPANION_HANDOFF_PER_MINUTE,
  MAX_AI_COMPANION_HANDOFF_PER_TENANT_PER_MINUTE,
  MAX_AI_COMPANION_STREAMS_PER_USER,
} from '../../../../src/config/constants.js'
import { resolveCompanionSettings } from '../../../../src/config/companion_settings.js'
import type { AiConfig, AICompanionConfig } from '../../../../src/config/define_config.js'

/**
 * Boot validation of `config.ai.companion`, which had NO SPEC AT ALL before this file.
 *
 * That absence is the finding worth recording, and it is wider than P1. `assertCompanionConfig`
 * carries an unknown-key refusal, five `assertBoundedInteger` calls and, since before this rail, a
 * cross-field rule refusing a pairing token that outlives its session. A search of the whole test
 * tree for its message found nothing: every one of those refusals was reachable only by a host
 * writing the wrong config, and a refusal nobody has watched fire is the same shape as a guard
 * nobody has watched go red. P1 adds a second cross-field rule, so this is where both get a
 * witness.
 *
 * `assertAiConfig` is the choke under test rather than the companion helper directly, because that
 * is the function a host's boot actually reaches and the single `guard.ai_config_invalid` refusal
 * is what it emits. A spec driving the helper would pass with the helper unwired.
 */
function withCompanion(companion: Partial<AICompanionConfig>): AiConfig {
  return {
    allowedProviders: ['claude'],
    defaultProvider: 'claude',
    claude: { apiKey: 'sk-test', defaultModel: 'claude-opus-4-8' },
    companion: { enabled: true, acknowledgeNoCompanionGate: true, ...companion },
  } as AiConfig
}

test.group('behavior: the companion block is validated at boot', () => {
  test('the defaults pass, and so does a configured pair in order', ({ assert }) => {
    assert.doesNotThrow(() => assertAiConfig(withCompanion({})))
    assert.doesNotThrow(() =>
      assertAiConfig(withCompanion({ handoffPerMinute: 10, handoffPerTenantPerMinute: 1_000 }))
    )
    // Equal is admitted: the rule refuses a per-session rate ABOVE the tenant's, and a deployment
    // with one phone per tenant legitimately sets them the same.
    assert.doesNotThrow(() =>
      assertAiConfig(withCompanion({ handoffPerMinute: 50, handoffPerTenantPerMinute: 50 }))
    )
  })

  test('a per-session rate above the tenant ceiling is refused, naming both fields', ({
    assert,
  }) => {
    // P1's cross-field rule, and its mutant. The two buckets are consulted in series, the tenant's
    // first, so the effective per-session rate is the lesser of the two: a host writing 50 against
    // 10 has configured an allowance no session can reach and believes something false about its
    // own deployment.
    let message = ''
    try {
      assertAiConfig(withCompanion({ handoffPerMinute: 50, handoffPerTenantPerMinute: 10 }))
    } catch (err) {
      message = (err as Error).message
    }

    assert.include(message, 'handoffPerMinute')
    assert.include(message, 'handoffPerTenantPerMinute')
    assert.include(message, '50', 'the refusal reports the resolved per-session rate')
    assert.include(message, '10', 'and the resolved tenant rate')
    assert.include(
      message,
      'no session can reach',
      'and says WHY rather than only that the pair is wrong: the refusal has to tell an operator ' +
        'which of the two numbers is doing nothing'
    )
  })

  test('it is judged on RESOLVED values, so setting one of the two is still judged', ({
    assert,
  }) => {
    // The half a declared-value rule would miss. A host that sets only `handoffPerMinute`, above
    // the DEFAULT tenant rate, is in exactly the state the rule is about, and a comparison over
    // declared fields would see one number and nothing to compare it with.
    assert.isAbove(
      MAX_AI_COMPANION_HANDOFF_PER_MINUTE,
      DEFAULT_AI_COMPANION_HANDOFF_PER_MINUTE,
      'the fixture below needs room above the default to be meaningful'
    )
    // The default tenant rate is far above the per-session ceiling, which is the shipped posture,
    // so setting only the per-session rate cannot trip the rule however high it goes. That is the
    // decision recorded in the constants, asserted here so a future change to either default has
    // to come past it.
    assert.isAbove(
      DEFAULT_AI_COMPANION_HANDOFF_PER_TENANT_PER_MINUTE,
      MAX_AI_COMPANION_HANDOFF_PER_MINUTE,
      'the default tenant rate is above the per-session CEILING, so no legal per-session value ' +
        'alone can exceed it: a tight tenant ceiling has to be chosen deliberately'
    )
    assert.doesNotThrow(() =>
      assertAiConfig(withCompanion({ handoffPerMinute: MAX_AI_COMPANION_HANDOFF_PER_MINUTE }))
    )
    // And setting only the TENANT rate low does trip it, against the per-session default.
    assert.throws(() => assertAiConfig(withCompanion({ handoffPerTenantPerMinute: 1 })))
  })

  test('each rate is bounded by its own ceiling', ({ assert }) => {
    assert.throws(
      () =>
        assertAiConfig(
          withCompanion({ handoffPerMinute: MAX_AI_COMPANION_HANDOFF_PER_MINUTE + 1 })
        ),
      /handoffPerMinute must be a positive integer/
    )
    assert.throws(
      () =>
        assertAiConfig(
          withCompanion({
            handoffPerTenantPerMinute: MAX_AI_COMPANION_HANDOFF_PER_TENANT_PER_MINUTE + 1,
          })
        ),
      /handoffPerTenantPerMinute must be a positive integer/
    )
    for (const bad of [0, -1, 1.5, 'ten' as unknown as number]) {
      assert.throws(() => assertAiConfig(withCompanion({ handoffPerTenantPerMinute: bad })))
    }
  })

  test('the attach rate is bounded by its own ceiling, and tied to no other field', ({
    assert,
  }) => {
    // P3's bound. Its shape is its siblings': a positive integer at or below its ceiling, refused
    // at boot and clamped at the resolver, so a host hears about a typo rather than running under
    // a number nobody chose.
    assert.throws(
      () =>
        assertAiConfig(
          withCompanion({
            attachPerUserPerMinute: MAX_AI_COMPANION_ATTACH_PER_USER_PER_MINUTE + 1,
          })
        ),
      /attachPerUserPerMinute must be a positive integer/
    )
    for (const bad of [0, -1, 1.5, 'ten' as unknown as number]) {
      assert.throws(() => assertAiConfig(withCompanion({ attachPerUserPerMinute: bad })))
    }
    assert.doesNotThrow(() =>
      assertAiConfig(
        withCompanion({ attachPerUserPerMinute: MAX_AI_COMPANION_ATTACH_PER_USER_PER_MINUTE })
      )
    )

    // AND NO CROSS-FIELD RULE AGAINST THE CAP, which is an argued absence rather than an omission
    // and is asserted so a future author has to come past it. A rate below the concurrent cap is
    // not the incoherence a per-session rate above its tenant ceiling is: a principal allowed
    // eight streams and one attach a minute still reaches eight, because a session outlives the
    // window several times over. There is no unreachable number here to refuse.
    assert.doesNotThrow(() =>
      assertAiConfig(withCompanion({ attachPerUserPerMinute: 1, maxStreamsPerUser: 8 }))
    )
  })

  test('the attach rate resolves to its default and clamps to its ceiling', ({ assert }) => {
    assert.equal(
      resolveCompanionSettings(undefined).attachPerUserPerMinute,
      DEFAULT_AI_COMPANION_ATTACH_PER_USER_PER_MINUTE,
      'a deployment that configures nothing runs under the package default'
    )
    assert.equal(
      resolveCompanionSettings({
        attachPerUserPerMinute: MAX_AI_COMPANION_ATTACH_PER_USER_PER_MINUTE + 1_000,
      }).attachPerUserPerMinute,
      MAX_AI_COMPANION_ATTACH_PER_USER_PER_MINUTE,
      'the clamp is the second layer: boot refuses it, and this is what holds if a value ever ' +
        'reaches the request path without having been through boot'
    )
    assert.isAbove(
      DEFAULT_AI_COMPANION_ATTACH_PER_USER_PER_MINUTE,
      MAX_AI_COMPANION_STREAMS_PER_USER,
      'the default attach rate is above the concurrent CEILING, so a principal can always fill ' +
        'their own cap in one window: this bound refuses a real person and a tight default would ' +
        'show up as a user who cannot reopen their companion'
    )
  })

  test('a pairing token may not outlive its session, which had no witness before', ({ assert }) => {
    // Not P1's rule and not new: it has been in `assertCompanionConfig` since the companion
    // shipped and nothing in the test tree named it. It is here because P5 rewrote it to read the
    // resolver, and a rule that is being rewritten with no witness is the state this corpus is
    // named after.
    assert.throws(
      () => assertAiConfig(withCompanion({ tokenTtlMs: 300_000, sessionTtlMs: 300_000 })),
      /tokenTtlMs/
    )
    assert.doesNotThrow(() =>
      assertAiConfig(withCompanion({ tokenTtlMs: 60_000, sessionTtlMs: 300_000 }))
    )
  })

  test('an unknown companion key is refused, which is what COMPANION_KEYS is for', ({ assert }) => {
    assert.throws(
      () =>
        assertAiConfig(
          withCompanion({ handoffPerTenantPerMinutes: 10 } as unknown as AICompanionConfig)
        ),
      /is not a known option/
    )
  })
})
