import { test } from '@japa/runner'
import { AI_SPAN } from '../../../../src/config/constants.js'
import type { StreamExtensionOptions } from '../../../../src/stream/stream_extension.js'
import type { StreamFragment } from '../../../../src/config/ai_provider_contract.js'
import {
  codedError,
  FakeQuota,
  FakeStreamTarget,
  fakeTenant,
  fragmentsProducer,
  hookedProducer,
  makeObservableService,
  testCircuitKey,
  testStreamTimeout,
} from '../../../helpers/stream_doubles.js'

function opts(overrides: Partial<StreamExtensionOptions> = {}): StreamExtensionOptions {
  return {
    label: 'ai.stream',
    tenant: fakeTenant,
    quota: 'aiTokens',
    worstCase: 100,
    timeoutMs: testStreamTimeout(),
    circuitKey: testCircuitKey,
    validateFragment: (f) => f,
    provider: 'claude',
    model: 'claude-opus-4-8',
    ...overrides,
  }
}

const SPAN_ATTR_ALLOWLIST = new Set(['tenant.id', 'provider', 'model'])

test.group('StreamExtensionService: observability', () => {
  test('wraps the dial in an ai.provider_call span with an allow-listed attribute set', async ({
    assert,
  }) => {
    const { svc, capture } = makeObservableService()
    await svc.stream(new FakeStreamTarget(), fragmentsProducer([{ data: 'hi', tokens: 3 }]), opts())
    assert.lengthOf(capture.spans, 1)
    assert.equal(capture.spans[0]!.name, AI_SPAN.providerCall)
    assert.deepEqual(capture.spans[0]!.attrs, {
      'tenant.id': 't1',
      'provider': 'claude',
      'model': 'claude-opus-4-8',
    })
    // No attribute key is anything but the allow-list (no prompt/response content).
    for (const key of Object.keys(capture.spans[0]!.attrs))
      assert.isTrue(SPAN_ATTR_ALLOWLIST.has(key))
  })

  test('emits integer request + token metrics on completion', async ({ assert }) => {
    const { svc, capture } = makeObservableService()
    await svc.stream(
      new FakeStreamTarget(),
      fragmentsProducer([
        { data: 'a', tokens: 2 },
        { data: 'b', tokens: 5 },
      ]),
      opts()
    )
    const byName = Object.fromEntries(capture.metrics.map((m) => [m.name, m.value]))
    assert.equal(byName['ai_requests'], 1)
    assert.equal(byName['ai_tokens_total'], 7)
    assert.isUndefined(byName['ai_errors'])
    // Every metric value is an integer (never a float / cost / content).
    for (const m of capture.metrics)
      assert.isTrue(Number.isInteger(m.value), `${m.name} is integer`)
  })

  test('emits ai_errors and ai_stream_disconnects on a client disconnect', async ({ assert }) => {
    const { svc, capture } = makeObservableService()
    const target = new FakeStreamTarget()
    const producer = hookedProducer([{ data: 'a', tokens: 1 }], () => target.abortDisconnect())
    await svc.stream(target, producer, opts())
    const names = capture.metrics.map((m) => m.name)
    assert.include(names, 'ai_errors')
    assert.include(names, 'ai_stream_disconnects')
  })

  test('a producer that throws before the first fragment emits ai_errors exactly once', async ({
    assert,
  }) => {
    const { svc, capture } = makeObservableService()
    const producer = (): AsyncIterable<StreamFragment> => ({
      async *[Symbol.asyncIterator]() {
        throw new Error('the socket died before the first chunk')
      },
    })
    const result = await svc.stream(new FakeStreamTarget(), producer, opts())

    // D2-I3's spine half. This resolves `failed_preflight`, because nothing committed,
    // and `#emitOutcomeMetrics` bumped `ai_errors` only inside the `aborted` arm: a
    // provider that hung or threw before its first fragment counted as ZERO errors, on
    // the one outcome class the runbook's `ai_errors_total - ai_stream_disconnects_total`
    // recipe exists to read. It is the commonest provider outage there is.
    assert.equal(result.outcome, 'failed_preflight')
    assert.isTrue(result.outcome === 'failed_preflight' && result.dialed)
    assert.lengthOf(
      capture.metrics.filter((metric) => metric.name === 'ai_errors'),
      1
    )
    // NOT a disconnect. The two are kept apart so the recipe above subtracts one
    // population from another rather than from part of itself.
    assert.notInclude(
      capture.metrics.map((metric) => metric.name),
      'ai_stream_disconnects'
    )
  })

  test('a pre-flight refusal that never dialed emits no ai_errors, which is deliberate', async ({
    assert,
  }) => {
    const quota = new FakeQuota()
    quota.reserveError = codedError('E_TENANT_QUOTA_EXCEEDED')
    const { svc, capture } = makeObservableService(quota)
    const result = await svc.stream(
      new FakeStreamTarget(),
      fragmentsProducer([{ data: 'never reached', tokens: 1 }]),
      opts()
    )

    // The other half of the discriminator, and the reason it is a boolean rather than a
    // new tag: an open circuit, a tripped breaker and a reserve that said no are this
    // package REFUSING, which is the mechanism working. Counting them would make a
    // budget wall look like an outage and would make the error rate of a healthy
    // deployment track its traffic.
    assert.equal(result.outcome, 'failed_preflight')
    assert.isTrue(result.outcome === 'failed_preflight' && !result.dialed)
    assert.notInclude(
      capture.metrics.map((metric) => metric.name),
      'ai_errors'
    )
    assert.equal(
      capture.metrics.filter((metric) => metric.name === 'ai_requests').length,
      1,
      'a refusal is still a request'
    )
  })

  test('never records content in a metric value or a span attribute', async ({ assert }) => {
    const { svc, capture } = makeObservableService()
    const secret = 'PROMPT-CONTENT-should-never-appear'
    await svc.stream(
      new FakeStreamTarget(),
      fragmentsProducer([{ data: secret, tokens: 1 }]),
      opts()
    )
    const serialized = JSON.stringify(capture)
    assert.notInclude(serialized, secret)
  })
})
