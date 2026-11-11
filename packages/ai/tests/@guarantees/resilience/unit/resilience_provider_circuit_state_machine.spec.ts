import { test } from '@japa/runner'
import ProviderCircuit, {
  resolveProviderCircuitSettings,
  type ProviderCircuitKey,
  type ProviderCircuitSettings,
} from '../../../../src/services/provider_circuit.js'
import AIException from '../../../../src/runtime/ai_exception.js'
import { MAX_AI_PROVIDER_CIRCUIT_KEYS } from '../../../../src/config/constants.js'

/**
 * The provider-health breaker's state machine, driven on a controllable clock.
 *
 * Everything here is about the two ways a breaker is usually wrong. It trips when it
 * should not (one bad request out of two opens it, and the operator turns it off), or it
 * never trips at all (the rate is computed over an all-time counter that decays, which is
 * the bug in the reference implementation this design was measured against). The volume
 * threshold answers the first and the sliding window answers the second, so both are
 * asserted directly rather than assumed.
 */

const KEY: ProviderCircuitKey = { provider: 'claude', keyFingerprint: 'fp-a' }
const TENANT = 't1'

/** A circuit on a clock the test moves by hand, so nothing here waits in real time. */
function circuitAt(overrides: Partial<ProviderCircuitSettings> = {}) {
  let now = 1_000_000
  const circuit = new ProviderCircuit({
    settings: { ...resolveProviderCircuitSettings(undefined), ...overrides },
    now: () => now,
  })
  return {
    circuit,
    advance: (ms: number) => {
      now += ms
    },
  }
}

function fail(circuit: ProviderCircuit, times: number, key = KEY): void {
  for (let i = 0; i < times; i++) {
    circuit.record(key, { kind: 'failure', ttfbMs: 5, code: 'provider_unavailable' })
  }
}

function succeed(circuit: ProviderCircuit, times: number, ttfbMs = 5, key = KEY): void {
  for (let i = 0; i < times; i++) {
    circuit.record(key, { kind: 'success', ttfbMs })
  }
}

test.group('resilience: the provider circuit state machine', () => {
  test('a fresh circuit admits, and stays closed while the provider is healthy', ({ assert }) => {
    const { circuit } = circuitAt()
    assert.doesNotThrow(() => circuit.admit(KEY, TENANT))

    succeed(circuit, 100)
    assert.equal(circuit.state(KEY), 'closed')
    assert.doesNotThrow(() => circuit.admit(KEY, TENANT))
  })

  test('the error arm opens the circuit once the window is both full and bad', ({ assert }) => {
    const { circuit } = circuitAt({ volumeThreshold: 20, errorRateThreshold: 0.05 })

    // 19 observations, all failing. Bad, but not yet evidence: the threshold is what
    // stops a quiet minute on a small tenant from opening anything.
    fail(circuit, 19)
    assert.equal(circuit.state(KEY), 'closed')

    fail(circuit, 1)
    assert.equal(circuit.state(KEY), 'open')

    const error = circuit.admit.bind(circuit, KEY, TENANT)
    assert.throws(error, /health circuit is open/)
  })

  test('a single failure in a healthy window never opens it (anti-flap)', ({ assert }) => {
    const { circuit } = circuitAt({ volumeThreshold: 20, errorRateThreshold: 0.05 })
    succeed(circuit, 19)
    fail(circuit, 1)
    // 1 in 20 is 5 percent, which is not ABOVE a 5 percent threshold.
    assert.equal(circuit.state(KEY), 'closed')
  })

  test('below the volume threshold nothing can open the circuit, however bad it looks', ({
    assert,
  }) => {
    const { circuit } = circuitAt({ volumeThreshold: 20 })
    fail(circuit, 19)
    assert.equal(circuit.state(KEY), 'closed', 'nineteen straight failures is still not a rate')
  })

  test('observations that fall out of the window stop counting', ({ assert }) => {
    // The bug this pins: a counter that never decays makes the "rate" an all-time
    // average, so the breaker eventually trips on ancient history and then never resets.
    const { circuit, advance } = circuitAt({ volumeThreshold: 10, windowMs: 60_000 })
    fail(circuit, 9)
    advance(60_001)
    fail(circuit, 9)
    assert.equal(circuit.state(KEY), 'closed', 'the first nine aged out, so the window is nine')
  })

  test('the latency arm opens on a slow-call RATE, not on one slow answer', ({ assert }) => {
    const { circuit } = circuitAt({
      volumeThreshold: 10,
      slowTtfbMs: 1_000,
      slowRateThreshold: 0.5,
    })

    // Nine fast answers and one very slow one. A "p99" over ten samples is the maximum,
    // so a percentile rule would open here, on what is just a long question.
    succeed(circuit, 9, 10)
    succeed(circuit, 1, 30_000)
    assert.equal(circuit.state(KEY), 'closed')

    // Most of the window slow is a different story: that is a brownout.
    succeed(circuit, 10, 30_000)
    assert.equal(circuit.state(KEY), 'open')
  })

  test('the latency arm trips with zero errors', ({ assert }) => {
    const { circuit } = circuitAt({ volumeThreshold: 4, slowTtfbMs: 100, slowRateThreshold: 0.5 })
    succeed(circuit, 4, 5_000)
    assert.equal(circuit.state(KEY), 'open', 'a provider can be sick without ever returning one')
  })

  test('an open circuit becomes half-open after openMs and admits exactly one probe', ({
    assert,
  }) => {
    const { circuit, advance } = circuitAt({
      volumeThreshold: 4,
      errorRateThreshold: 0.5,
      openMs: 30_000,
    })
    fail(circuit, 4)
    assert.equal(circuit.state(KEY), 'open')

    advance(29_999)
    assert.equal(circuit.state(KEY), 'open')
    assert.throws(() => circuit.admit(KEY, TENANT))

    advance(2)
    assert.equal(circuit.state(KEY), 'half_open')

    // One probe through, and the herd behind it still refused. Letting everyone in on
    // the first hint of recovery is how a recovering provider gets knocked over again.
    assert.doesNotThrow(() => circuit.admit(KEY, TENANT))
    assert.throws(() => circuit.admit(KEY, TENANT), /health circuit is open/)
  })

  test('a successful probe closes the circuit; a failed one re-opens it', ({ assert }) => {
    const { circuit, advance } = circuitAt({
      volumeThreshold: 4,
      errorRateThreshold: 0.5,
      openMs: 1_000,
    })

    fail(circuit, 4)
    advance(1_001)
    circuit.admit(KEY, TENANT)
    circuit.record(KEY, { kind: 'success', ttfbMs: 5 })
    assert.equal(circuit.state(KEY), 'closed')
    assert.doesNotThrow(() => circuit.admit(KEY, TENANT))

    fail(circuit, 4)
    advance(1_001)
    circuit.admit(KEY, TENANT)
    circuit.record(KEY, { kind: 'failure', ttfbMs: 5, code: 'provider_unavailable' })
    assert.equal(circuit.state(KEY), 'open', 'a failed probe buys another full open window')
  })

  test('a probe that never reports back cannot wedge the circuit forever', ({ assert }) => {
    // The process holding the probe died mid-call. Without a lease the circuit would sit
    // half-open with its one slot taken and never admit anything again.
    const { circuit, advance } = circuitAt({
      volumeThreshold: 4,
      errorRateThreshold: 0.5,
      openMs: 1_000,
    })
    fail(circuit, 4)
    advance(1_001)
    circuit.admit(KEY, TENANT)
    assert.throws(() => circuit.admit(KEY, TENANT))

    advance(1_001)
    assert.doesNotThrow(() => circuit.admit(KEY, TENANT), 'the lease expired, so a new probe runs')
  })

  test('the refusal carries a Retry-After that shrinks as the window elapses', ({ assert }) => {
    const { circuit, advance } = circuitAt({
      volumeThreshold: 4,
      errorRateThreshold: 0.5,
      openMs: 30_000,
    })
    fail(circuit, 4)

    assert.equal(circuit.retryAfterSeconds(KEY), 30)
    advance(20_000)
    assert.equal(circuit.retryAfterSeconds(KEY), 10)

    try {
      circuit.admit(KEY, TENANT)
      assert.fail('an open circuit must refuse')
    } catch (error) {
      assert.instanceOf(error, AIException)
      assert.equal((error as AIException).aiCode, 'provider_circuit_open')
      assert.equal((error as AIException).httpStatus, 503)
      assert.isTrue((error as AIException).isRetryable())
      assert.equal((error as AIException).retryAfterSeconds, 10)
    }
  })

  test('a closed circuit has nothing to say about retrying', ({ assert }) => {
    const { circuit } = circuitAt()
    assert.isUndefined(circuit.retryAfterSeconds(KEY))
  })

  test('disabled means inert: it never refuses and never accumulates', ({ assert }) => {
    const { circuit } = circuitAt({ enabled: false, volumeThreshold: 2 })
    fail(circuit, 50)
    assert.equal(circuit.state(KEY), 'closed')
    assert.doesNotThrow(() => circuit.admit(KEY, TENANT))
    assert.deepEqual(circuit.snapshot(), [])
  })

  test('record never throws, whatever it is handed', ({ assert }) => {
    // Total by contract: a breaker that can break the path it protects is worse than
    // no breaker at all.
    const { circuit } = circuitAt()
    assert.doesNotThrow(() =>
      circuit.record(undefined as unknown as ProviderCircuitKey, {
        kind: 'success',
        ttfbMs: Number.NaN,
      })
    )
  })

  test('the tracked-circuit map is bounded, and an OPEN circuit is never the eviction victim', ({
    assert,
  }) => {
    // Evicting an open circuit would silently re-admit traffic to a provider we already
    // know is down, which is the exact failure the breaker exists to prevent.
    const { circuit } = circuitAt({ volumeThreshold: 2, errorRateThreshold: 0.5 })
    const sick: ProviderCircuitKey = { provider: 'claude', keyFingerprint: 'sick-key' }
    fail(circuit, 2, sick)
    assert.equal(circuit.state(sick), 'open')

    for (let i = 0; i < MAX_AI_PROVIDER_CIRCUIT_KEYS + 5; i++) {
      succeed(circuit, 1, 5, { provider: 'claude', keyFingerprint: `byok-${i}` })
    }

    assert.isAtMost(circuit.snapshot().length, MAX_AI_PROVIDER_CIRCUIT_KEYS)
    assert.isAbove(circuit.evictions, 0, 'the cap was reached, so something was evicted')
    assert.equal(circuit.state(sick), 'open', 'the open circuit survived the eviction pressure')
  })
})
