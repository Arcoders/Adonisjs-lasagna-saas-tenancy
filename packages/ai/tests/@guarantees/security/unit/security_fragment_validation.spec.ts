import { test } from '@japa/runner'
import type { MeasuredFragment } from '../../../../src/stream/fragment_pipeline.js'
import type { StreamExtensionOptions } from '../../../../src/stream/stream_extension.js'
import {
  FakeStreamTarget,
  fakeTenant,
  fragmentsProducer,
  makeService as service,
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
    validateFragment: (m) => m,
    ...overrides,
  }
}

test.group('StreamExtensionService: fragment validation', () => {
  test('a rejected fragment aborts and its bytes are never written', async ({ assert }) => {
    const { svc, quota } = service()
    const target = new FakeStreamTarget()
    const fragments: StreamFragment[] = [
      { data: 'safe', tokens: 1 },
      { data: 'SYSTEM PROMPT LEAK', tokens: 1 },
    ]
    // Reject any fragment that looks like a leak.
    // On the PAYLOAD, which is the string every output control reads as of X1. A
    // gate written against `data` would have been blind to an extraction answer,
    // because a `tool_call` frame carries `data: ''`.
    const validateFragment = (m: MeasuredFragment) => (m.payload.includes('LEAK') ? null : m)
    const result = await svc.stream(
      target,
      fragmentsProducer(fragments),
      opts({ validateFragment })
    )

    assert.equal(result.outcome, 'aborted')
    if (result.outcome === 'aborted') assert.equal(result.reason, 'fragment_rejected')
    assert.match(target.output, /data: safe/)
    assert.notMatch(target.output, /LEAK/) // the leaking bytes never reach the socket
    assert.equal(quota.releases, 1)
  })

  test('a negative token count is rejected as a leak', async ({ assert }) => {
    const { svc } = service()
    const target = new FakeStreamTarget()
    const result = await svc.stream(target, fragmentsProducer([{ data: 'x', tokens: -1 }]), opts())
    assert.equal(result.outcome, 'aborted')
    if (result.outcome === 'aborted') assert.equal(result.reason, 'fragment_rejected')
    assert.notMatch(target.output, /data: x/)
  })
})
