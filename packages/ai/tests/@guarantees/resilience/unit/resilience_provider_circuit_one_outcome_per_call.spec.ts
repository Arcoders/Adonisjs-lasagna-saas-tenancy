import { test } from '@japa/runner'
import type { MeasuredFragment } from '../../../../src/stream/fragment_pipeline.js'
import type { StreamExtensionOptions } from '../../../../src/stream/stream_extension.js'
import { admissionFor } from '../../../../src/egress/provider_circuit.js'
import type {
  ProviderAdmission,
  ProviderCircuitKey,
  ProviderCircuitSeam,
  ProviderOutcome,
} from '../../../../src/egress/provider_circuit.js'
import StreamExtensionService from '../../../../src/stream/stream_extension.js'
import AIException from '../../../../src/runtime/ai_exception.js'
import {
  FakeQuota,
  FakeStreamTarget,
  fakeRunExtension,
  fakeTenant,
  fragmentsProducer,
  isFakeTimeout,
  FakeTimeoutError,
  testCircuitKey,
  testStreamTimeout,
} from '../../../helpers/stream_doubles.js'
import type { StreamFragment } from '../../../../src/config/ai_provider_contract.js'

/**
 * One circuit observation per LOGICAL call, and only when the provider is the one who
 * has something to answer for.
 *
 * Both halves are subtle enough to be worth pinning. Recording per attempt is the bug the
 * reference implementation walked into by pairing an exponential-backoff retry policy
 * with a failure-counting breaker: one flaky call becomes N failures, and the breaker
 * ends up tripping on its own retry policy rather than on the provider's health. A tool
 * loop is the same shape here, five provider round trips inside a single pump.
 *
 * The other half is attribution. A client that hangs up, a tenant suspended mid-stream
 * and an exhausted output budget are all OUR reasons for stopping, and counting them
 * would let a flaky network or a chatty tenant open a circuit on a perfectly healthy
 * provider. Likewise a model allow-list refusal is a config fault that is permanently
 * true, so feeding it to a breaker would open a circuit that can never recover.
 */

/** A circuit that records everything it is told, and never refuses. */
function recordingCircuit(): {
  circuit: ProviderCircuitSeam
  outcomes: ProviderOutcome[]
  admits: number
} {
  const outcomes: ProviderOutcome[] = []
  const state = { admits: 0 }
  const circuit: ProviderCircuitSeam = {
    // W3: the double has to HAND BACK an admission, and it mints one through the exported seam
    // rather than building the object, because the brand key is unnameable outside the circuit's
    // own module. That is the point of the mint existing: a double needs the type, and the two
    // ways to get it without a named function are a cast, which the scan refuses, or making the
    // brand nameable, which removes the invariant.
    admit(key: ProviderCircuitKey) {
      state.admits += 1
      return admissionFor(key, { holdsProbe: false })
    },
    record(_admission: ProviderAdmission, outcome: ProviderOutcome) {
      outcomes.push(outcome)
    },
  }
  return {
    circuit,
    outcomes,
    get admits() {
      return state.admits
    },
  }
}

function serviceWith(circuit: ProviderCircuitSeam, quota = new FakeQuota()) {
  return new StreamExtensionService({
    quota,
    circuit,
    runExtension: fakeRunExtension,
    isTimeoutError: isFakeTimeout,
  })
}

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

/** A producer standing in for a multi-round tool loop: many provider turns, one pump. */
function toolLoopProducer(rounds: number) {
  return async function* (signal: AbortSignal) {
    for (let round = 0; round < rounds; round++) {
      if (signal.aborted) return
      yield { data: `round-${round}`, tokens: 1 }
    }
  }
}

test.group('resilience: exactly one circuit observation per logical call', () => {
  test('a plain completed stream records one success', async ({ assert }) => {
    const recorder = recordingCircuit()
    const { circuit, outcomes } = recorder
    const svc = serviceWith(circuit)

    await svc.stream(
      new FakeStreamTarget(),
      fragmentsProducer([
        { data: 'a', tokens: 1 },
        { data: 'b', tokens: 1 },
      ]),
      opts()
    )

    assert.lengthOf(outcomes, 1)
    assert.equal(outcomes[0]!.kind, 'success')
    assert.equal(recorder.admits, 1)
  })

  test('a five-round tool loop still records ONE observation', async ({ assert }) => {
    // The whole point: rounds are not attempts, and neither are an adapter's internal
    // retries. Recording per round would multiply one request's verdict by five.
    const { circuit, outcomes } = recordingCircuit()
    const svc = serviceWith(circuit)

    await svc.stream(new FakeStreamTarget(), toolLoopProducer(5), opts())

    assert.lengthOf(outcomes, 1, 'one logical call, one observation')
  })

  test('the success is measured at TIME TO FIRST FRAGMENT, not total duration', async ({
    assert,
  }) => {
    // A long answer must never look like a sick provider. The first fragment lands
    // immediately; the rest of the stream takes far longer.
    const { circuit, outcomes } = recordingCircuit()
    const svc = serviceWith(circuit)
    const slowTail = async function* (signal: AbortSignal) {
      yield { data: 'first', tokens: 1 }
      for (let i = 0; i < 3; i++) {
        if (signal.aborted) return
        await new Promise((resolve) => setTimeout(resolve, 30))
        yield { data: `tail-${i}`, tokens: 1 }
      }
    }

    await svc.stream(new FakeStreamTarget(), slowTail, opts())

    assert.lengthOf(outcomes, 1)
    assert.equal(outcomes[0]!.kind, 'success')
    assert.isBelow(outcomes[0]!.ttfbMs, 60, 'the tail must not inflate the measurement')
  })

  test('a provider outage before the first byte records one failure', async ({ assert }) => {
    const { circuit, outcomes } = recordingCircuit()
    const svc = serviceWith(circuit)
    const dead = async function* (): AsyncGenerator<StreamFragment> {
      throw new AIException('provider_unavailable', 'upstream returned HTTP 503')
    }

    const result = await svc.stream(new FakeStreamTarget(), dead, opts())

    assert.equal(result.outcome, 'failed_preflight')
    assert.lengthOf(outcomes, 1)
    assert.equal(outcomes[0]!.kind, 'failure')
  })

  test('a config-shaped refusal records NOTHING, so it cannot open a shared circuit', async ({
    assert,
  }) => {
    // The circuit is keyed on the credential, so one tenant asking for a model they are
    // not allowed would otherwise open the circuit every other tenant on that key uses.
    const { circuit, outcomes } = recordingCircuit()
    const svc = serviceWith(circuit)
    const refused = async function* (): AsyncGenerator<StreamFragment> {
      throw new AIException('provider_not_allowed', 'model is not allow-listed')
    }

    const result = await svc.stream(new FakeStreamTarget(), refused, opts())

    assert.deepEqual(result, {
      outcome: 'failed_preflight',
      // `dialed: true` and the circuit records NOTHING, which is the pair worth reading
      // together: the two judgements are separate. The producer was pulled, so this is
      // an error in the metric family; the refusal is the HOST's declaration and not the
      // vendor's health, so it is not an observation on a key other tenants share.
      dialed: true,
      error: 'provider_not_allowed',
      spentMicros: undefined,
    })
    assert.lengthOf(outcomes, 0)
  })

  test('a client disconnect records nothing, because it says nothing about the provider', async ({
    assert,
  }) => {
    const { circuit, outcomes } = recordingCircuit()
    const svc = serviceWith(circuit)
    const target = new FakeStreamTarget()
    // The socket dies before the provider has produced anything at all.
    const never = async function* (): AsyncGenerator<StreamFragment> {
      target.abortDisconnect()
    }

    const result = await svc.stream(target, never, opts())

    assert.equal(result.outcome, 'aborted')
    assert.lengthOf(outcomes, 0, 'our client hanging up is not the vendor being sick')
  })

  test('a stall before the first fragment records a failure', async ({ assert }) => {
    // The one timeout case that IS the provider's: nothing ever arrived.
    const { circuit, outcomes } = recordingCircuit()
    const svc = serviceWith(circuit)
    const stalled = async function* (): AsyncGenerator<StreamFragment> {
      throw new FakeTimeoutError('timed out')
    }

    await svc.stream(new FakeStreamTarget(), stalled, opts())

    assert.lengthOf(outcomes, 1)
    assert.equal(outcomes[0]!.kind, 'failure')
  })

  test('the circuit is admitted BEFORE the reservation', async ({ assert }) => {
    // Ordering, not just presence: an admission after the reserve would still hold
    // budget for a call we already knew we were going to refuse.
    const order: string[] = []
    const quota = new FakeQuota()
    const originalReserve = quota.reserve.bind(quota)
    quota.reserve = async () => {
      order.push('reserve')
      return originalReserve()
    }
    const circuit: ProviderCircuitSeam = {
      admit: (key) => {
        order.push('admit')
        return admissionFor(key, { holdsProbe: false })
      },
      record: () => {},
    }

    await serviceWith(circuit, quota).stream(
      new FakeStreamTarget(),
      fragmentsProducer([{ data: 'x', tokens: 1 }]),
      opts()
    )

    assert.deepEqual(order, ['admit', 'reserve'])
  })
})
