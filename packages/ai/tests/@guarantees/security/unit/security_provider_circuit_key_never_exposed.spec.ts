import { admissionFor } from '../../../../src/egress/provider_circuit.js'
import { test } from '@japa/runner'
import ProviderCircuit, {
  circuitToken,
  PROVIDER_CIRCUIT_TOKEN_PREFIX,
  resolveProviderCircuitSettings,
  type ProviderCircuitKey,
} from '../../../../src/egress/provider_circuit.js'
import {
  __resetAiGuardCounters,
  __resetAiGuardRateLimit,
  __setAiGuardDispatcherForTests,
} from '../../../../src/guards/ai_guard_audit.js'
import type { IsthmusGuardTrippedPayload } from '@adonisjs-lasagna/sol/types'

/**
 * The circuit is keyed on the CREDENTIAL, which is what makes it trip fast on a shared
 * operator key and stay isolated per BYOK key. That choice creates a disclosure risk that
 * has nothing to do with breakers: everything a breaker naturally wants to expose (a
 * metric label, a guard event, a doctor line, a snapshot) would be keyed by credential
 * too, and an unauthenticated `/metrics` scrape would then be an inventory of the keys
 * this process holds.
 *
 * So the fingerprint never leaves the module. Outward-facing surfaces carry an opaque
 * `ctok_` tag instead, and that is asserted here rather than left to a code comment,
 * because it is the kind of property a well-meaning "let us make this debuggable" patch
 * removes without any other test noticing.
 */

const SHARED: ProviderCircuitKey = {
  provider: 'claude',
  keyFingerprint: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
}
const BYOK: ProviderCircuitKey = { provider: 'claude', keyFingerprint: 'tenant-owned-key-digest' }

function circuit(): ProviderCircuit {
  return new ProviderCircuit({
    settings: {
      ...resolveProviderCircuitSettings(undefined),
      volumeThreshold: 2,
      errorRateThreshold: 0.5,
    },
  })
}

function trip(c: ProviderCircuit, key: ProviderCircuitKey): void {
  c.record(admissionFor(key, { holdsProbe: false }), {
    kind: 'failure',
    ttfbMs: 5,
    code: 'provider_unavailable',
  })
  c.record(admissionFor(key, { holdsProbe: false }), {
    kind: 'failure',
    ttfbMs: 5,
    code: 'provider_unavailable',
  })
}

test.group('security: the provider circuit never discloses a credential', (group) => {
  group.each.setup(() => {
    __resetAiGuardRateLimit()
    __resetAiGuardCounters()
    return () => {
      __setAiGuardDispatcherForTests(undefined)
      __resetAiGuardRateLimit()
      __resetAiGuardCounters()
    }
  })

  test('the token is not the fingerprint, nor derived from it in any readable way', ({
    assert,
  }) => {
    const token = circuitToken(SHARED)
    assert.isTrue(token.startsWith(PROVIDER_CIRCUIT_TOKEN_PREFIX))
    assert.notInclude(token, SHARED.keyFingerprint)
    assert.notInclude(token, SHARED.keyFingerprint.slice(0, 8))
    // A prefix of the fingerprint would be the classic mistake: short enough to look
    // harmless, long enough to correlate a key across two systems.
    assert.notEqual(
      token.slice(PROVIDER_CIRCUIT_TOKEN_PREFIX.length),
      SHARED.keyFingerprint.slice(0, 12)
    )
  })

  test('the token is stable for one credential and distinct across credentials', ({ assert }) => {
    assert.equal(circuitToken(SHARED), circuitToken(SHARED), 'an operator can still correlate')
    assert.notEqual(circuitToken(SHARED), circuitToken(BYOK))
    // Same key material, different provider, is a different circuit and a different tag.
    assert.notEqual(circuitToken(SHARED), circuitToken({ ...SHARED, provider: 'deepseek' }))
  })

  test('a snapshot carries the token and never the fingerprint', ({ assert }) => {
    const c = circuit()
    trip(c, SHARED)
    const samples = c.snapshot()

    assert.lengthOf(samples, 1)
    assert.equal(samples[0]!.circuitId, circuitToken(SHARED))
    assert.notInclude(JSON.stringify(samples), SHARED.keyFingerprint)
  })

  test('the guard event metadata carries the token and never the fingerprint', async ({
    assert,
  }) => {
    const payloads: IsthmusGuardTrippedPayload[] = []
    __setAiGuardDispatcherForTests(async (payload) => {
      payloads.push(payload)
    })

    const c = circuit()
    trip(c, SHARED)
    assert.throws(() => c.admit(SHARED, 'tenant-1'))
    // The dispatch is fire-and-forget, so let the microtask queue drain first.
    await new Promise<void>((resolve) => setImmediate(resolve))

    assert.lengthOf(payloads, 1)
    const serialized = JSON.stringify(payloads[0])
    assert.include(serialized, circuitToken(SHARED))
    assert.notInclude(serialized, SHARED.keyFingerprint)
  })

  test('a BYOK key gets its own circuit, so one tenant cannot open everyone else', ({ assert }) => {
    // The other half of keying on the credential. A tenant whose own key is revoked
    // must not be able to refuse every request that rides the shared operator key.
    const c = circuit()
    trip(c, BYOK)

    assert.equal(c.state(BYOK), 'open')
    assert.equal(c.state(SHARED), 'closed')
    assert.doesNotThrow(() => c.admit(SHARED, 'tenant-2'))
  })
})
