import { test } from '@japa/runner'
import type { StreamExtensionOptions } from '../../../../src/stream/stream_extension.js'
import { sanitizeModelVersion } from '../../../../src/egress/wire/stop_reason.js'
import {
  FakeStreamTarget,
  fakeTenant,
  fragmentsProducer,
  makeService as service,
  testCircuitKey,
  testStreamTimeout,
} from '../../../helpers/stream_doubles.js'
import type { StreamFragment } from '../../../../src/config/ai_provider_contract.js'

/**
 * What a provider says it ran is bounded where the spine ADOPTS it, not once per
 * adapter.
 *
 * The bound existed as a bare `128` inside the two shipped SSE parsers and
 * nowhere on the seam, so it covered exactly the providers this package parses
 * itself. Every other one -- a host's own `AIProviderContract`, which the package
 * documents and the self-hosted work exists to support -- handed the value
 * straight through to a `varchar(255)` audit column. A gateway reporting its
 * model as a full route string would have made every request a 22001 on the audit
 * insert, and that path is fail-closed: a 503 returned after the model had
 * already been paid for.
 *
 * The tests drive `svc.stream` with fragments directly, which is precisely what a
 * host-written provider does. A test that went through a parser would prove only
 * that the parser still has its own copy of the bound.
 */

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

const AT_BOUND = 'm'.repeat(128)
const OVER_BOUND = 'm'.repeat(129)

test.group('security: a reported model version is bounded before it is persisted', () => {
  test('nothing reported stays nothing', ({ assert }) => {
    assert.isUndefined(sanitizeModelVersion(undefined))
  })

  test('an empty string is not a model version', ({ assert }) => {
    assert.isUndefined(sanitizeModelVersion(''))
  })

  test('a value at the bound is kept whole', ({ assert }) => {
    assert.equal(sanitizeModelVersion(AT_BOUND), AT_BOUND)
  })

  test('a value over the bound is DROPPED, never truncated', ({ assert }) => {
    // Truncating would record a model identifier that no vendor ever served, and
    // it would read exactly like a real one to whoever queries the column later.
    // The column is nullable so that "the provider did not say" is expressible,
    // and this is the case for it.
    assert.isUndefined(sanitizeModelVersion(OVER_BOUND))
  })

  test('a host-written provider cannot push an over-long version through the spine', async ({
    assert,
  }) => {
    const { svc } = service()
    const fragments: StreamFragment[] = [{ data: 'hi', tokens: 1, modelVersion: OVER_BOUND }]
    const result = await svc.stream(new FakeStreamTarget(), fragmentsProducer(fragments), opts())

    assert.equal(result.outcome, 'completed')
    assert.isUndefined(
      result.outcome === 'completed' ? result.modelVersion : 'unreachable',
      'an unbounded provider value reached the run, and from there the audit INSERT and a varchar(255)'
    )
  })

  test('a normal version still arrives intact', async ({ assert }) => {
    const { svc } = service()
    const fragments: StreamFragment[] = [
      { data: 'hi', tokens: 1, modelVersion: 'claude-opus-4-8-20260101' },
    ]
    const result = await svc.stream(new FakeStreamTarget(), fragmentsProducer(fragments), opts())

    assert.equal(result.outcome, 'completed')
    assert.equal(
      result.outcome === 'completed' ? result.modelVersion : undefined,
      'claude-opus-4-8-20260101',
      'the bound must not cost the record of which model answered'
    )
  })
})
