import { admissionFor } from '../../../../src/egress/provider_circuit.js'
import type { ProviderAdmission } from '../../../../src/egress/provider_circuit.js'
import { test } from '@japa/runner'
import StreamExtensionService from '../../../../src/stream/stream_extension.js'
import type { StreamExtensionOptions } from '../../../../src/stream/stream_extension.js'
import type {
  ProviderCircuitKey,
  ProviderCircuitSeam,
  ProviderOutcome,
} from '../../../../src/egress/provider_circuit.js'
import { STOP_EVENT } from '../../../../src/egress/wire/stop_reason.js'
import {
  __resetAiGuardCounters,
  __resetAiGuardRateLimit,
  __setAiGuardDispatcherForTests,
} from '../../../../src/guards/ai_guard_audit.js'
import type { AiStopDisposition } from '../../../../src/egress/wire/stop_reason.js'
import type { StreamFragment } from '../../../../src/config/ai_provider_contract.js'
import {
  FakeQuota,
  FakeStreamTarget,
  fakeRunExtension,
  fakeTenant,
  fragmentsProducer,
  isFakeTimeout,
  testCircuitKey,
  testStreamTimeout,
} from '../../../helpers/stream_doubles.js'

/**
 * What the spine does with the model's own stop reason.
 *
 * Before this existed the reason was consulted for exactly one value (`tool_use`)
 * and everything else fell through the clean-end path, so a model that declined
 * to answer produced a 200, an empty-looking answer, and an audit row that said
 * `completed`. An audit trail that states something untrue about what the model
 * did is worse than no trail, because it is believed.
 */

/** A circuit that records what it is told and never refuses. */
function recordingCircuit(): { circuit: ProviderCircuitSeam; outcomes: ProviderOutcome[] } {
  const outcomes: ProviderOutcome[] = []
  return {
    circuit: {
      admit(key: ProviderCircuitKey) {
        return admissionFor(key, { holdsProbe: false })
      },
      record(_admission: ProviderAdmission, outcome: ProviderOutcome) {
        outcomes.push(outcome)
      },
    },
    outcomes,
  }
}

const text = (data: string): StreamFragment => ({ data, tokens: 1 })

/** The stop fragment a wire parser emits for a given disposition. */
const stop = (disposition: AiStopDisposition, raw: string): StreamFragment => ({
  data: raw,
  tokens: 0,
  event: STOP_EVENT,
  stopReason: disposition,
})

/** Run one call, capturing what the output gate was shown and what reached the socket. */
async function run(fragments: StreamFragment[]) {
  const quota = new FakeQuota()
  const target = new FakeStreamTarget()
  const { circuit, outcomes } = recordingCircuit()
  const gated: StreamFragment[] = []
  const svc = new StreamExtensionService({
    quota,
    circuit,
    runExtension: fakeRunExtension,
    isTimeoutError: isFakeTimeout,
  })
  const options: StreamExtensionOptions = {
    label: 'ai.chat',
    tenant: fakeTenant,
    quota: 'aiTokens',
    worstCase: 100,
    timeoutMs: testStreamTimeout(),
    circuitKey: testCircuitKey,
    validateFragment: (measured) => {
      gated.push(measured.fragment)
      return measured
    },
  }
  const result = await svc.stream(target, fragmentsProducer(fragments), options)
  return { result, target, gated, outcomes }
}

test.group('the model stop reason | a refusal', () => {
  test('before a single byte, the caller still gets a real status', async ({ assert }) => {
    const { result, target } = await run([stop('refused', 'refusal')])

    // Nothing committed, so a status is still ours to set: a 422 saying the model
    // declined beats a 200 with an empty body, which is what used to happen.
    assert.equal(result.outcome, 'failed_preflight')
    assert.equal(result.outcome === 'failed_preflight' && result.error, 'output_stop_unexpected')
    assert.isFalse(target.flushed)
    assert.equal(target.output, '')
  })

  test('after bytes flowed, it aborts in-band and the row names it', async ({ assert }) => {
    const { result, target } = await run([text('I can'), stop('refused', 'refusal')])

    assert.equal(result.outcome, 'aborted')
    assert.equal(result.outcome === 'aborted' && result.reason, 'model_refused')
    // The bytes that did arrive stand; the socket is long past arguing about status.
    assert.include(target.output, 'I can')
    assert.include(target.output, 'event: error\ndata: output_stop_unexpected')
  })

  test('a healthy provider that declines is not a sick provider', async ({ assert }) => {
    const { outcomes } = await run([text('hm'), stop('refused', 'refusal')])

    // Counting a refusal as provider ill-health would let one tenant with a
    // policy-tripping prompt open the circuit on a vendor that is working.
    assert.lengthOf(outcomes, 1)
    assert.equal(outcomes[0]?.kind, 'success')
  })
})

test.group('the model stop reason | an incomplete answer', () => {
  test('the output cap is recorded, not refused', async ({ assert }) => {
    const { result, target } = await run([text('half a sen'), stop('truncated', 'max_tokens')])

    assert.equal(result.outcome, 'aborted')
    assert.equal(result.outcome === 'aborted' && result.reason, 'model_truncated')
    // Those bytes are a real, paid-for answer. No error frame: the client learns
    // why from the terminal frame it already reads.
    assert.include(target.output, 'half a sen')
    assert.notInclude(target.output, 'event: error')
  })

  test('a paused turn is its own reason, not a truncation', async ({ assert }) => {
    const { result } = await run([text('one'), stop('paused', 'pause_turn')])
    assert.equal(result.outcome === 'aborted' && result.reason, 'model_paused')
  })
})

test.group('the model stop reason | a word nobody classified', () => {
  test('an unrecognized reason is a typed failure, never a clean end', async ({ assert }) => {
    const { result } = await run([stop('unknown', 'pause_turn_v2')])

    assert.equal(result.outcome, 'failed_preflight')
    assert.equal(result.outcome === 'failed_preflight' && result.error, 'output_stop_unexpected')
  })

  test('a stop fragment with no disposition fails closed', async ({ assert }) => {
    // Only a host provider can mint one. A control frame we cannot read is exactly
    // the case that must not resolve as a completed answer.
    const { result } = await run([{ data: '', tokens: 0, event: STOP_EVENT }])
    assert.equal(result.outcome, 'failed_preflight')
    assert.equal(result.outcome === 'failed_preflight' && result.error, 'output_stop_unexpected')
  })
})

test.group('the model stop reason | it costs a client nothing', () => {
  test('the stop fragment reaches neither the gate, the socket nor the count', async ({
    assert,
  }) => {
    const { result, target, gated } = await run([
      text('a'),
      text('b'),
      stop('truncated', 'max_tokens'),
    ])

    // Two fragments in, two fragments counted: the ids a client resumes from and
    // the number on the audit row are what they were before the reason was read.
    assert.equal(result.outcome === 'aborted' && result.fragments, 2)
    assert.deepEqual(
      gated.map((f) => f.data),
      ['a', 'b']
    )
    assert.notInclude(target.output, STOP_EVENT)
  })

  test('a clean end is still a completed stream', async ({ assert }) => {
    // A parser emits no stop fragment for a normal end, and a host provider that
    // emits one anyway must not turn a good answer into an abort.
    const { result } = await run([text('done'), stop('normal', 'end_turn')])
    assert.equal(result.outcome, 'completed')
  })
})

test.group('C3: a provider-supplied disposition is checked before it is used as a key', (group) => {
  const tripped: { id: string; metadata: Record<string, unknown> }[] = []

  group.each.setup(() => {
    tripped.length = 0
    __resetAiGuardCounters()
    __resetAiGuardRateLimit()
    __setAiGuardDispatcherForTests(async (payload) => {
      tripped.push({
        id: payload.id,
        metadata: (payload.metadata ?? {}) as Record<string, unknown>,
      })
    })
  })
  group.each.teardown(() => {
    __setAiGuardDispatcherForTests(undefined)
    __resetAiGuardCounters()
    __resetAiGuardRateLimit()
  })

  /** A host provider's stop frame, with a word the contract TYPE admits and the union does not. */
  const hostStop = (word: string, raw: string): StreamFragment => ({
    data: raw,
    tokens: 0,
    event: STOP_EVENT,
    stopReason: word as AiStopDisposition,
  })

  test('a word outside the union is `unknown`, not a clean end', async ({ assert }) => {
    // `content_filter` is a WIRE key in `OPENAI_FINISH_REASONS` and not a member of
    // `AiStopDisposition`, which is a vocabulary this seam never consulted. The spine indexed
    // `ABORT_REASON_BY_STOP`, an object literal, with whatever arrived: a word outside the
    // union answered `undefined`, the frame read as a clean end, and the chat controller wrote
    // `outcome: 'completed', reason: null` for a request the model had REFUSED.
    const { result } = await run([text('partial'), hostStop('content_filter', 'content_filter')])

    assert.equal(result.outcome, 'aborted')
    if (result.outcome === 'aborted') assert.equal(result.reason, 'model_stop_unknown')
  })

  test('a hostile key puts no Function on the run', async ({ assert }) => {
    // The other half of trusting an annotation on a host-supplied value. An object literal
    // answers `'constructor'` with a function, so the spine would have taken a `Function` as
    // its abort reason and written it to an audit row. `classifyStopReason` took the
    // hostile-key posture ten lines away, on wire text from the same providers, for exactly
    // this reason.
    for (const key of ['constructor', '__proto__', 'toString']) {
      const { result } = await run([text('x'), hostStop(key, key)])
      assert.equal(result.outcome, 'aborted', key)
      if (result.outcome === 'aborted') {
        assert.equal(result.reason, 'model_stop_unknown', key)
        assert.isString(result.reason, key)
      }
    }
  })

  test('a stop frame’s own word is stripped before it reaches guard metadata', async ({
    assert,
  }) => {
    // Location `:850`. `sanitizeStopReason` existed and had NO production caller outside the
    // module declaring it: the two shipped SSE parsers bound their own word, and every provider
    // those two do not cover, which is any host contract implementation, did not. So the
    // vendor's raw text reached guard metadata unbounded and unstripped.
    await run([text('a'), hostStop('refused', 'I will not help with that.\nSorry.')])

    const trip = tripped.find((entry) => entry.id === 'guard.ai_model_stop_unexpected')
    assert.isDefined(trip, 'a refusal trips the guard')
    const word = String(trip?.metadata.stopReason ?? '')
    assert.match(word, /^[a-z0-9_-]*$/, 'the prose, the capitals and the newline are all gone')
    assert.notInclude(word, 'Sorry')
    assert.notInclude(word, '\n')
  })

  test('a declared disposition still means what the map says', async ({ assert }) => {
    // The anti-inert half. Every rule above REFUSES, so a seam that mapped every word to
    // `unknown` would pass all three and lose the four reasons the operator's next move
    // differs for. `ABORT_REASON_BY_STOP` is kept exactly as it was, which is why.
    const { result } = await run([text('a'), stop('truncated', 'max_tokens')])
    assert.equal(result.outcome, 'aborted')
    if (result.outcome === 'aborted') assert.equal(result.reason, 'model_truncated')
  })
})
