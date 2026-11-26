import { admissionFor } from '../../../../src/egress/provider_circuit.js'
import { test } from '@japa/runner'
import type { MeasuredFragment } from '../../../../src/stream/fragment_pipeline.js'
import type { StreamExtensionOptions } from '../../../../src/stream/stream_extension.js'
import type { ProviderCircuitKey } from '../../../../src/egress/provider_circuit.js'
import {
  FakeQuota,
  FakeStreamTarget,
  fakeTenant,
  makeService as service,
  testCircuit,
  testCircuitKey,
  testStreamTimeout,
} from '../../../helpers/stream_doubles.js'
import type { StreamFragment } from '../../../../src/config/ai_provider_contract.js'

/**
 * The flagship for Wave 7: an OPEN circuit refuses, and refusing means nothing downstream
 * runs at all.
 *
 * "Nothing downstream" is the part worth a spec of its own. A breaker that opens but
 * still reserves budget, still consults the provider registry, or still opens a socket is
 * a breaker in name only: the whole reason to have one is that a call we already know
 * will fail should cost zero. So this drives the real spine and asserts on absence, which
 * is the assertion a fallback would quietly break.
 *
 * The other half is what an open circuit must NOT do. A bare retry against a second
 * provider looks like resilience and is a residency bypass: the posture and the
 * allow-list were evaluated against the provider that was selected. Re-routing is opt-in
 * and re-enters the whole gate chain, which the sibling controller spec proves; here the
 * property is simply that the spine itself never invents a second attempt.
 */

const KEY: ProviderCircuitKey = { provider: 'claude', keyFingerprint: 'fp-flagship' }

function opts(overrides: Partial<StreamExtensionOptions> = {}): StreamExtensionOptions {
  return {
    label: 'ai.stream',
    tenant: fakeTenant,
    quota: 'aiTokens',
    worstCase: 100,
    timeoutMs: testStreamTimeout(),
    circuitKey: testCircuitKey,
    validateFragment: (m: MeasuredFragment) => m,
    ...overrides,
  }
}

/** A producer that records whether the provider was ever pulled at all. */
function countingProducer(fragments: StreamFragment[]) {
  const calls = { pulls: 0 }
  const produce = async function* (signal: AbortSignal) {
    calls.pulls += 1
    for (const fragment of fragments) {
      if (signal.aborted) return
      yield fragment
    }
  }
  return { produce, calls }
}

/** A circuit already open on KEY, driven there through its own error arm. */
function openCircuit() {
  const circuit = testCircuit({ volumeThreshold: 4, errorRateThreshold: 0.5, openMs: 30_000 })
  for (let i = 0; i < 4; i++) {
    circuit.record(admissionFor(KEY, { holdsProbe: false }), {
      kind: 'failure',
      ttfbMs: 5,
      code: 'provider_unavailable',
    })
  }
  return circuit
}

test.group('security: an open provider circuit refuses without a fallback', () => {
  test('the provider is never dialed and no budget is reserved', async ({ assert }) => {
    const quota = new FakeQuota()
    const circuit = openCircuit()
    const { svc } = service(quota, undefined, circuit)
    const { produce, calls } = countingProducer([{ data: 'x', tokens: 1 }])

    const result = await svc.stream(new FakeStreamTarget(), produce, opts({ circuitKey: KEY }))

    assert.deepEqual(result, {
      outcome: 'failed_preflight',
      // `dialed: false` and the assertion below is why: an open circuit refuses before
      // the producer is pulled, so there is no provider failure to report.
      dialed: false,
      error: 'provider_circuit_open',
      spentMicros: undefined,
    })
    assert.equal(calls.pulls, 0, 'the producer must never be pulled')
    assert.lengthOf(quota.settles, 0)
    assert.equal(quota.reserveCalls, 0, 'an open circuit must cost zero reserved budget')
  })

  test('no bytes reach the socket and the headers are never flushed', async ({ assert }) => {
    const circuit = openCircuit()
    const { svc } = service(new FakeQuota(), undefined, circuit)
    const target = new FakeStreamTarget()

    await svc.stream(target, countingProducer([]).produce, opts({ circuitKey: KEY }))

    assert.isFalse(target.flushed, 'a pre-commit refusal leaves the response status settable')
    assert.equal(target.output, '')
  })

  test('the refusal keeps its OWN code rather than collapsing into provider_unavailable', async ({
    assert,
  }) => {
    // "We refused" and "they failed" are different incidents with different fixes, and an
    // operator reading a dashboard has to be able to tell them apart.
    const { svc } = service(new FakeQuota(), undefined, openCircuit())
    const result = await svc.stream(
      new FakeStreamTarget(),
      countingProducer([]).produce,
      opts({ circuitKey: KEY })
    )
    assert.equal(
      (result as { error: string }).error,
      'provider_circuit_open',
      'a distinct code is the whole point'
    )
  })

  test('a refused call records nothing, so refusing cannot extend its own outage', async ({
    assert,
  }) => {
    // If a refusal counted as a failure the circuit would feed itself: every refused
    // request would push the window further into the red and it would never recover.
    const circuit = openCircuit()
    const before = circuit.snapshot()[0]
    const { svc } = service(new FakeQuota(), undefined, circuit)

    for (let i = 0; i < 10; i++) {
      await svc.stream(
        new FakeStreamTarget(),
        countingProducer([]).produce,
        opts({ circuitKey: KEY })
      )
    }

    const after = circuit.snapshot()[0]
    assert.equal(after?.state, 'open')
    assert.equal(after?.observations, before?.observations)
  })

  test('a circuit open on ONE credential does not refuse another', async ({ assert }) => {
    const circuit = openCircuit()
    const { svc } = service(new FakeQuota(), undefined, circuit)
    const { produce, calls } = countingProducer([{ data: 'ok', tokens: 1 }])

    const result = await svc.stream(
      new FakeStreamTarget(),
      produce,
      opts({ circuitKey: { provider: 'claude', keyFingerprint: 'a-different-key' } })
    )

    assert.equal(result.outcome, 'completed')
    assert.equal(calls.pulls, 1)
  })
})
