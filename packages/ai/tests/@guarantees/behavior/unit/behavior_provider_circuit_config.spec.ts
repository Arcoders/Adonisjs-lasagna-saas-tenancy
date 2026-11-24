import { test } from '@japa/runner'
import { assertAiConfig } from '../../../../src/config/validate_config.js'
import { resolveProviderCircuitSettings } from '../../../../src/egress/provider_circuit.js'
import { aiProviderCircuitCheck } from '../../../../src/diagnostics/ai_provider_circuit_check.js'
import {
  DEFAULT_AI_PROVIDER_CIRCUIT_ERROR_RATE,
  DEFAULT_AI_PROVIDER_CIRCUIT_OPEN_MS,
  DEFAULT_AI_PROVIDER_CIRCUIT_SLOW_TTFB_MS,
  DEFAULT_AI_PROVIDER_CIRCUIT_VOLUME_THRESHOLD,
  DEFAULT_AI_PROVIDER_CIRCUIT_WINDOW_MS,
  MAX_AI_PROVIDER_CIRCUIT_OBSERVATIONS,
  MAX_AI_PROVIDER_CIRCUIT_OPEN_MS,
  MAX_AI_TIMEOUT_MS,
} from '../../../../src/config/constants.js'
import type { AiConfig } from '../../../../src/config/define_config.js'
import type { ProviderCircuitSample } from '../../../../src/egress/provider_circuit.js'

/**
 * The `config.ai.providerCircuit` block and the doctor check that reports its posture.
 *
 * Two classes of mistake are silent unless validation catches them, and both are the kind
 * an operator makes once and never notices. An `errorRateThreshold` of `5`, meaning "five
 * percent" to a human, can never be exceeded by a fraction, so the error arm simply never
 * fires and the breaker looks installed while doing nothing. And an `openMs` of a day
 * looks like a working breaker while actually being an outage nobody is told about.
 */

const base = { allowedProviders: ['claude'], claude: { apiKey: 'k' } }
const doctorCtx = { tenants: [], repo: {} as never, attemptFix: false }

function withCircuit(circuit: unknown): AiConfig {
  return { ...base, providerCircuit: circuit } as unknown as AiConfig
}

test.group('behavior: the provider-circuit config block', () => {
  test('absent means the named defaults, with the breaker ON', ({ assert }) => {
    const settings = resolveProviderCircuitSettings(undefined)

    // On by default, deliberately: a breaker that ships off is a breaker that gets
    // turned on after the incident rather than before it.
    assert.isTrue(settings.enabled)
    assert.isFalse(settings.reroute, 'but re-routing stays off, because it widens egress')
    assert.equal(settings.windowMs, DEFAULT_AI_PROVIDER_CIRCUIT_WINDOW_MS)
    assert.equal(settings.volumeThreshold, DEFAULT_AI_PROVIDER_CIRCUIT_VOLUME_THRESHOLD)
    assert.equal(settings.errorRateThreshold, DEFAULT_AI_PROVIDER_CIRCUIT_ERROR_RATE)
    assert.equal(settings.slowTtfbMs, DEFAULT_AI_PROVIDER_CIRCUIT_SLOW_TTFB_MS)
    assert.equal(settings.openMs, DEFAULT_AI_PROVIDER_CIRCUIT_OPEN_MS)
  })

  test('a partial block keeps every default it did not name', ({ assert }) => {
    const settings = resolveProviderCircuitSettings({ openMs: 5_000 })
    assert.equal(settings.openMs, 5_000)
    assert.equal(settings.windowMs, DEFAULT_AI_PROVIDER_CIRCUIT_WINDOW_MS)
    assert.isTrue(settings.enabled)
  })

  test('a well-formed block passes validation', ({ assert }) => {
    assert.doesNotThrow(() =>
      assertAiConfig(
        withCircuit({
          enabled: true,
          windowMs: 30_000,
          volumeThreshold: 10,
          errorRateThreshold: 0.1,
          slowTtfbMs: 5_000,
          slowRateThreshold: 0.4,
          openMs: 15_000,
          reroute: false,
        })
      )
    )
  })

  test('a percentage written as a whole number is a boot abort, not a dead arm', ({ assert }) => {
    // 5 meaning "5 percent". A fraction can never exceed it, so without this the error
    // arm would be permanently unreachable and nothing would ever say so.
    assert.throws(
      () => assertAiConfig(withCircuit({ errorRateThreshold: 5 })),
      /fraction between 0 and 1/
    )
    assert.throws(
      () => assertAiConfig(withCircuit({ slowRateThreshold: 50 })),
      /fraction between 0 and 1/
    )
  })

  test('a zero or negative rate is refused too', ({ assert }) => {
    assert.throws(() => assertAiConfig(withCircuit({ errorRateThreshold: 0 })), /fraction/)
    assert.throws(() => assertAiConfig(withCircuit({ slowRateThreshold: -0.1 })), /fraction/)
  })

  test('an open window past the ceiling is refused', ({ assert }) => {
    assert.throws(
      () => assertAiConfig(withCircuit({ openMs: MAX_AI_PROVIDER_CIRCUIT_OPEN_MS + 1 })),
      /providerCircuit\.openMs/
    )
  })

  test('the flags must be booleans and the block must be an object', ({ assert }) => {
    assert.throws(() => assertAiConfig(withCircuit({ enabled: 'yes' })), /must be a boolean/)
    assert.throws(() => assertAiConfig(withCircuit({ reroute: 1 })), /must be a boolean/)
    assert.throws(() => assertAiConfig(withCircuit('on')), /must be an object/)
  })
})

test.group('behavior: the ai_provider_circuit doctor check', () => {
  test('says nothing at all when the host has no AI config', async ({ assert }) => {
    const check = aiProviderCircuitCheck({ getAiConfig: () => undefined, snapshot: () => [] })
    assert.deepEqual(await check.run(doctorCtx), [])
  })

  test('a default posture with no tracked circuits reports nothing', async ({ assert }) => {
    const check = aiProviderCircuitCheck({
      getAiConfig: () => base as unknown as AiConfig,
      snapshot: () => [],
    })
    assert.deepEqual(await check.run(doctorCtx), [])
  })

  test('a disabled breaker is a warning, because the spend keeps flowing into a dead vendor', async ({
    assert,
  }) => {
    const check = aiProviderCircuitCheck({
      getAiConfig: () => withCircuit({ enabled: false }),
      snapshot: () => [],
    })
    const issues = await check.run(doctorCtx)
    assert.lengthOf(issues, 1)
    assert.equal(issues[0]!.code, 'ai_provider_circuit_disabled')
    assert.equal(issues[0]!.severity, 'warn')
  })

  test('re-routing being on is reported, because it widens where prompts may go', async ({
    assert,
  }) => {
    const check = aiProviderCircuitCheck({
      getAiConfig: () => withCircuit({ reroute: true }),
      snapshot: () => [],
    })
    const issues = await check.run(doctorCtx)
    assert.lengthOf(issues, 1)
    assert.equal(issues[0]!.code, 'ai_provider_circuit_reroute_enabled')
    assert.equal(issues[0]!.severity, 'info')
  })

  test('an open circuit is a warn, never an error, so a vendor blip is not a platform outage', async ({
    assert,
  }) => {
    // A doctor `error` with no tenantId reads as platform-wide and 503s the health
    // report. An open breaker is the mechanism working, so it must never do that.
    const sample: ProviderCircuitSample = {
      circuitId: 'ctok_abcdef123456',
      provider: 'claude',
      state: 'open',
      observations: 20,
      failures: 12,
      slow: 0,
      retryAfterMs: 12_000,
    }
    const check = aiProviderCircuitCheck({
      getAiConfig: () => base as unknown as AiConfig,
      snapshot: () => [sample],
    })

    const issues = await check.run(doctorCtx)
    assert.lengthOf(issues, 1)
    assert.equal(issues[0]!.code, 'ai_provider_circuit_open')
    assert.equal(issues[0]!.severity, 'warn')
    assert.include(issues[0]!.message, 'ctok_abcdef123456')
    assert.notInclude(JSON.stringify(issues), 'keyFingerprint')
  })

  test('a snapshot that throws degrades to a warning rather than looking like a bug', async ({
    assert,
  }) => {
    const check = aiProviderCircuitCheck({
      getAiConfig: () => base as unknown as AiConfig,
      snapshot: () => {
        throw new Error('circuit unavailable')
      },
    })
    const issues = await check.run(doctorCtx)
    assert.equal(issues[0]!.code, 'ai_provider_circuit_unreadable')
    assert.equal(issues[0]!.severity, 'warn')
  })

  test('the check names itself and describes itself for --check=list', ({ assert }) => {
    const check = aiProviderCircuitCheck({ getAiConfig: () => undefined, snapshot: () => [] })
    assert.equal(check.name, 'ai_provider_circuit')
    assert.isAbove(check.description.length, 20)
  })

  /**
   * B1 (D10-I1): THE CONSEQUENCE THAT MATTERS MOST IN THE WHOLE RAIL, AND IT IS ONE LINE.
   *
   * `volumeThreshold` was admitted by the weak helper with no ceiling, while
   * `MAX_AI_PROVIDER_CIRCUIT_OBSERVATIONS` is what caps `entry.observations.length`. So
   * `volumeThreshold: 1000` booted clean, reported healthy in `tenant:doctor`, and the breaker
   * could NEVER TRIP: the window holds at most 512 observations, so the volume gate is never
   * satisfied, the error metric stays flat at zero, and a flat zero is also what a healthy
   * breaker looks like. The doctor check cannot tell the two apart, which is why the posture is
   * a boot refusal rather than a warning: a warning about a state that already reads healthy is
   * ignorable by construction.
   *
   * The refusal has to name BOTH numbers, because an operator who chose 1000 needs to know what
   * the real ceiling is, not merely that theirs was wrong.
   */
  test('a volumeThreshold above the observation window is refused, naming both numbers', ({
    assert,
  }) => {
    assert.throws(
      () => assertAiConfig(withCircuit({ volumeThreshold: 513 })),
      /providerCircuit\.volumeThreshold must be a positive integer <= 512/
    )
    // And 512 itself boots, because the bound is the window and not one below it.
    assert.doesNotThrow(() =>
      assertAiConfig(withCircuit({ volumeThreshold: MAX_AI_PROVIDER_CIRCUIT_OBSERVATIONS }))
    )
  })

  /**
   * `slowTtfbMs` is the line below it and was unbounded the same way, which silently disables
   * the latency arm. It is not a filed location: one deletion closes both, which is the argument
   * for deleting the helper rather than patching the knob somebody filed.
   */
  test('slowTtfbMs is bounded too, by the deadline a request can never outlive', ({ assert }) => {
    assert.throws(
      () => assertAiConfig(withCircuit({ slowTtfbMs: MAX_AI_TIMEOUT_MS + 1 })),
      /providerCircuit\.slowTtfbMs must be a positive integer <= 600000/
    )
  })
})
