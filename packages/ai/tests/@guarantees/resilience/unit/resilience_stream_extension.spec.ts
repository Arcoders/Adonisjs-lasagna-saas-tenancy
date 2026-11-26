import { test } from '@japa/runner'
import type { StreamExtensionOptions } from '../../../../src/stream/stream_extension.js'
import AIException from '../../../../src/runtime/ai_exception.js'
import {
  FakeQuota,
  FakeStreamTarget,
  codedError,
  fakeTenant,
  fragmentsProducer,
  hookedProducer,
  makeService as service,
  sleep,
  testCircuitKey,
  testStreamTimeout,
} from '../../../helpers/stream_doubles.js'
import type { StreamFragment } from '../../../../src/config/ai_provider_contract.js'

function opts(overrides: Partial<StreamExtensionOptions> = {}): StreamExtensionOptions {
  return {
    label: 'ai.stream',
    tenant: fakeTenant,
    quota: 'aiTokens',
    worstCase: 100,
    timeoutMs: testStreamTimeout(),
    circuitKey: testCircuitKey,
    validateFragment: (f) => f,
    ...overrides,
  }
}

test.group('StreamExtensionService: pre-flight failures (no bytes)', () => {
  test('open breaker -> failed_preflight tenant_circuit_open, headers not flushed', async ({
    assert,
  }) => {
    const { svc, breaker } = service()
    breaker.open = true
    const target = new FakeStreamTarget()
    const result = await svc.stream(target, fragmentsProducer([{ data: 'x', tokens: 1 }]), opts())
    assert.deepEqual(result, {
      outcome: 'failed_preflight',
      // D2-I3. `dialed: false`: the tenant breaker refused and no socket was opened.
      // This is the half `ai_errors` must not count, and the three cases below it are
      // the half it must.
      dialed: false,
      // C5 (D2-I6). It was `provider_unavailable`, written by a bare
      // `catch { return { failed: <literal> } }`, so a tenant plane sick enough to open
      // sol's breaker was filed against the vendor. `classifyBreakerError` reads the
      // open rejection and names the right organ.
      error: 'tenant_circuit_open',
      spentMicros: undefined,
    })
    assert.isFalse(target.flushed)
    assert.equal(target.output, '')
  })

  test('a breaker that THREW something else fails closed, naming the gate', async ({ assert }) => {
    const { svc, breaker } = service()
    // Not an open rejection: the breaker itself could not decide, which on a real host is
    // its marker read failing or its library failing to load.
    breaker.failWith = new Error('the breaker could not read its markers')
    const result = await svc.stream(
      new FakeStreamTarget(),
      fragmentsProducer([{ data: 'x', tokens: 1 }]),
      opts()
    )

    // The other arm of the classifier, and it is a different fact about the request: a
    // pre-flight gate that cannot answer has not admitted anything, so the request is
    // refused under the code this package already uses for a gate dependency that did
    // not reply. The old bare literal answered `provider_unavailable` for this too, so
    // the two situations were indistinguishable from outside.
    assert.equal(result.outcome, 'failed_preflight')
    if (result.outcome === 'failed_preflight') {
      assert.equal(result.error, 'rate_limit_unavailable')
      assert.isFalse(result.dialed, 'nothing was dialed, so `ai_errors` does not count it')
    }
  })

  test('reserve over-budget -> failed_preflight over_budget', async ({ assert }) => {
    const quota = new FakeQuota()
    quota.reserveError = codedError('E_TENANT_QUOTA_EXCEEDED')
    const { svc } = service(quota)
    const result = await svc.stream(new FakeStreamTarget(), fragmentsProducer([]), opts())
    assert.deepEqual(result, {
      outcome: 'failed_preflight',
      dialed: false,
      error: 'over_budget',
      spentMicros: undefined,
    })
  })

  test('reserve on a Redis outage -> failed_preflight rate_limit_unavailable', async ({
    assert,
  }) => {
    const quota = new FakeQuota()
    quota.reserveError = codedError('E_DEPENDENCY_UNAVAILABLE')
    const { svc } = service(quota)
    const result = await svc.stream(new FakeStreamTarget(), fragmentsProducer([]), opts())
    assert.deepEqual(result, {
      outcome: 'failed_preflight',
      dialed: false,
      error: 'rate_limit_unavailable',
      spentMicros: undefined,
    })
  })

  test('a provider 429 before the first byte -> failed_preflight rate_limited', async ({
    assert,
  }) => {
    const { svc } = service()
    const producer = async function* (): AsyncIterable<StreamFragment> {
      throw new AIException('rate_limited', 'provider 429')
    }
    const target = new FakeStreamTarget()
    const result = await svc.stream(target, producer, opts())
    // The DIALED arm: the producer was iterated and threw. No governor here, so the
    // spine reports undefined rather than 0 — 'nothing was metered', not 'nothing was
    // spent'. The two read the same on this path and must not be conflated on the one
    // where a cost hold exists and has already been settled.
    assert.deepEqual(result, {
      outcome: 'failed_preflight',
      // D2-I3. `dialed: true` is now the fact this paragraph could only hint at: the
      // provider WAS reached and failed, so `ai_errors` counts it. It had to, because
      // `spentMicros` reads `undefined` here and on the pre-dial refusals alike
      // whenever no governor is wired, which is most deployments.
      dialed: true,
      error: 'rate_limited',
      spentMicros: undefined,
    })
    assert.isFalse(target.flushed)
  })

  test('a provider 5xx before the first byte -> failed_preflight provider_unavailable', async ({
    assert,
  }) => {
    const { svc } = service()
    const producer = async function* (): AsyncIterable<StreamFragment> {
      throw new AIException('provider_unavailable', 'provider 503')
    }
    const result = await svc.stream(new FakeStreamTarget(), producer, opts())
    assert.deepEqual(result, {
      outcome: 'failed_preflight',
      dialed: true,
      error: 'provider_unavailable',
      spentMicros: undefined,
    })
  })

  test('a fatal producer refusal keeps its own code, not a retryable provider_unavailable', async ({
    assert,
  }) => {
    // A model outside the allow-list (403) and a BYOK-endpoint block (400) are
    // fatal: the classifier must preserve the code so the gateway maps the real
    // status, never collapsing a permanent denial to a retryable 503.
    for (const code of ['provider_not_allowed', 'byok_endpoint_blocked'] as const) {
      const { svc } = service()
      const producer = async function* (): AsyncIterable<StreamFragment> {
        throw new AIException(code, `refusing: ${code}`)
      }
      const target = new FakeStreamTarget()
      const result = await svc.stream(target, producer, opts())
      assert.deepEqual(result, {
        outcome: 'failed_preflight',
        dialed: true,
        error: code,
        spentMicros: undefined,
      })
      assert.isFalse(target.flushed, 'a pre-commit refusal leaves headers unsent')
    }
  })
})

test.group('StreamExtensionService: mid-stream aborts', () => {
  test('a liveness abort -> aborted tenant_suspended', async ({ assert }) => {
    const { svc } = service()
    const target = new FakeStreamTarget()
    const liveness = new AbortController()
    const producer = hookedProducer(
      [
        { data: 'a', tokens: 1 },
        { data: 'b', tokens: 1 },
      ],
      () => liveness.abort()
    )
    const result = await svc.stream(target, producer, opts({ livenessSignal: liveness.signal }))
    assert.equal(result.outcome, 'aborted')
    if (result.outcome === 'aborted') {
      assert.equal(result.reason, 'tenant_suspended')
      assert.equal(result.fragments, 1)
    }
  })

  test('a client disconnect -> aborted client_disconnect, reservation settled-for-used', async ({
    assert,
  }) => {
    const { svc, quota } = service()
    const target = new FakeStreamTarget()
    const producer = hookedProducer(
      [
        { data: 'a', tokens: 4 },
        { data: 'b', tokens: 4 },
      ],
      () => target.abortDisconnect()
    )
    const result = await svc.stream(target, producer, opts())
    assert.equal(result.outcome, 'aborted')
    if (result.outcome === 'aborted') {
      assert.equal(result.reason, 'client_disconnect')
      assert.equal(result.tokensSettled, 4)
    }
    assert.equal(quota.releases, 1)
  })

  test('a response timeout -> aborted timeout', async ({ assert }) => {
    const { svc } = service()
    const producer = async function* () {
      yield { data: 'first', tokens: 1 } as StreamFragment
      await sleep(50) // exceeds timeoutMs below
      yield { data: 'never', tokens: 1 } as StreamFragment
    }
    const result = await svc.stream(
      new FakeStreamTarget(),
      producer,
      opts({ timeoutMs: testStreamTimeout(5) })
    )
    assert.equal(result.outcome, 'aborted')
    if (result.outcome === 'aborted') assert.equal(result.reason, 'timeout')
  })

  test('a producer that never yields is a DIALED failure, not an abort', async ({ assert }) => {
    const { svc, quota } = service()
    // The provider accepted the socket and said nothing. Before C4 this call had no
    // deadline at all on a deployment that had not configured one, so it hung until the
    // client went away and held both reservations for as long as it hung.
    const producer = (): AsyncIterable<StreamFragment> => ({
      async *[Symbol.asyncIterator]() {
        await sleep(10_000)
        yield { data: 'never', tokens: 1 } as StreamFragment
      },
    })
    const result = await svc.stream(
      new FakeStreamTarget(),
      producer,
      opts({ timeoutMs: testStreamTimeout(5) })
    )

    // `failed_preflight` AND NOT `aborted / timeout`, which is the half worth pinning:
    // nothing committed, so `#classifyCaught` takes the `!run.committed` branch and the
    // caller can still set a real status instead of being handed a 200 with no body.
    assert.equal(result.outcome, 'failed_preflight')
    if (result.outcome === 'failed_preflight') {
      assert.equal(result.error, 'provider_unavailable')
      // And D2-I3's discriminator says this one counts: it is the single commonest
      // provider outage there is, and it was reported as zero errors.
      assert.isTrue(result.dialed)
    }
    // The hold is handed back rather than left to its TTL, which is the other half of
    // what the missing deadline cost.
    assert.equal(quota.releases, 1)
  })

  test('a socket write error -> aborted client_disconnect', async ({ assert }) => {
    const { svc, quota } = service()
    const target = new FakeStreamTarget()
    // The sink errors on the first write attempt.
    const originalWrite = target.sink.write.bind(target.sink)
    let wrote = false
    target.sink.write = (chunk: string) => {
      if (!wrote) {
        wrote = true
        throw new Error('EPIPE')
      }
      return originalWrite(chunk)
    }
    const result = await svc.stream(target, fragmentsProducer([{ data: 'x', tokens: 1 }]), opts())
    assert.equal(result.outcome, 'aborted')
    if (result.outcome === 'aborted') assert.equal(result.reason, 'client_disconnect')
    assert.equal(quota.releases, 1)
  })
})

test.group('StreamExtensionService: fail-open finally', () => {
  test('a Redis blip on settle + release in the finally never breaks the stream', async ({
    assert,
  }) => {
    const quota = new FakeQuota()
    quota.settleError = codedError('E_DEPENDENCY_UNAVAILABLE')
    quota.releaseError = codedError('E_DEPENDENCY_UNAVAILABLE')
    const { svc } = service(quota)
    const target = new FakeStreamTarget()
    // The whole call must resolve completed with no throw escaping the finally.
    const result = await svc.stream(target, fragmentsProducer([{ data: 'x', tokens: 1 }]), opts())
    assert.equal(result.outcome, 'completed')
    assert.isTrue(target.flushed)
  })

  test('release runs exactly once even on an abort', async ({ assert }) => {
    const { svc, quota } = service()
    const target = new FakeStreamTarget()
    const producer = hookedProducer([{ data: 'a', tokens: 1 }], () => target.abortDisconnect())
    await svc.stream(target, producer, opts())
    assert.equal(quota.releases, 1)
  })
})
