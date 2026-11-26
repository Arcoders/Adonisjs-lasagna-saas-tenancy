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
