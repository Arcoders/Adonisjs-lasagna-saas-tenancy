import { test } from '@japa/runner'
import {
  STOP_EVENT,
  STOP_FATALITY,
  classifyStopReason,
  isFatalStop,
  sanitizeStopReason,
  type AiStopDisposition,
} from '../../../../src/egress/wire/stop_reason.js'
import { parseAnthropicStream } from '../../../../src/egress/wire/anthropic_sse.js'
import { parseOpenAiStream } from '../../../../src/egress/wire/openai_sse.js'
import { byteSource, collect } from '../../../helpers/sse_source.js'

/** One Anthropic `message_delta` carrying a stop reason (and nothing else). */
function anthropicStop(reason: string): string {
  return `event: message_delta\ndata: ${JSON.stringify({ delta: { stop_reason: reason } })}\n\n`
}

/** One OpenAI-compatible chunk whose only content is a finish reason. */
function openAiFinish(reason: string): string {
  return `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: reason }] })}\n\n`
}

test.group('stop reason | the classifier', () => {
  test('each dialect is read in its own vocabulary', ({ assert }) => {
    assert.equal(classifyStopReason('anthropic', 'end_turn'), 'normal')
    assert.equal(classifyStopReason('anthropic', 'tool_use'), 'normal')
    assert.equal(classifyStopReason('anthropic', 'max_tokens'), 'truncated')
    assert.equal(classifyStopReason('anthropic', 'pause_turn'), 'paused')
    assert.equal(classifyStopReason('anthropic', 'refusal'), 'refused')

    assert.equal(classifyStopReason('openai', 'stop'), 'normal')
    assert.equal(classifyStopReason('openai', 'tool_calls'), 'normal')
    assert.equal(classifyStopReason('openai', 'length'), 'truncated')
    assert.equal(classifyStopReason('openai', 'content_filter'), 'refused')
  })

  test("one dialect's word is not the other's", ({ assert }) => {
    // `stop` is a clean end at an OpenAI-compatible endpoint and a word Anthropic
    // never sends. Sharing one table would have made it a clean end for both, which
    // is exactly the silent-pass this module exists to prevent.
    assert.equal(classifyStopReason('anthropic', 'stop'), 'unknown')
    assert.equal(classifyStopReason('openai', 'end_turn'), 'unknown')
  })

  test('isFatalStop is the fatality table read, for every member of the union', ({ assert }) => {
    // W8. `isFatalStop` was `disposition === 'refused' || disposition === 'unknown'`, which
    // compiles clean for a union that has grown a member and classifies the new one as non-fatal
    // BY DEFAULT: the silent absorption the invariant exists to stop, planted by the fix itself.
    // The fix-order row says to land the table before adding `tool_calls_empty` for exactly that
    // reason.
    //
    // WHAT THIS CASE CANNOT DO, measured rather than assumed: reverting `isFatalStop` to the old
    // boolean was planted and the typecheck stayed CLEAN and this case stayed GREEN, because the
    // two agree on every member that exists today. The compiler holds the TABLE's totality and
    // nothing holds that `isFatalStop` reads it. So this is a derivation rather than a guard: it
    // makes the day they disagree visible, and that day is the day somebody adds a member.
    for (const disposition of Object.keys(STOP_FATALITY) as AiStopDisposition[]) {
      assert.equal(
        isFatalStop(disposition),
        STOP_FATALITY[disposition] === 'fatal',
        `${disposition} is classified once, in STOP_FATALITY`
      )
    }
    assert.equal(STOP_FATALITY.tool_calls_empty, 'recorded', "W8's stated fail posture")
  })

  test('a word from neither table is unknown, and unknown is fatal', ({ assert }) => {
    assert.equal(classifyStopReason('anthropic', 'pause_turn_v2'), 'unknown')
    assert.isTrue(isFatalStop('unknown'))
    assert.isTrue(isFatalStop('refused'))
    // The two the caller is handed rather than refused with.
    assert.isFalse(isFatalStop('truncated'))
    assert.isFalse(isFatalStop('paused'))
    assert.isFalse(isFatalStop('normal'))
  })

  test('a wire word that names an object property is not a disposition', ({ assert }) => {
    // The key comes off a hostile wire. A plain object lookup would answer
    // `constructor` with a function, which is not a disposition and would have
    // sailed past a `!== 'normal'` check as something truthy.
    for (const hostile of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
      assert.equal(classifyStopReason('anthropic', hostile), 'unknown')
      assert.equal(classifyStopReason('openai', hostile), 'unknown')
    }
  })

  test('the vendor word is kept, bounded and stripped', ({ assert }) => {
    assert.equal(sanitizeStopReason('Pause_Turn-2'), 'pause_turn-2')
    assert.equal(sanitizeStopReason('refusal\ndata: injected'), 'refusaldatainjected')
    assert.lengthOf(sanitizeStopReason('x'.repeat(500)), 64)
  })
})

test.group('stop reason | anthropic', () => {
  test('a clean end streams exactly the fragments it always did', async ({ assert }) => {
    const fragments = await collect(
      parseAnthropicStream(
        byteSource(
          `event: content_block_delta\ndata: ${JSON.stringify({
            delta: { type: 'text_delta', text: 'hi' },
          })}\n\n`,
          anthropicStop('end_turn'),
          'event: message_stop\ndata: {}\n\n'
        )
      )
    )
    assert.deepEqual(
      fragments.map((f) => f.data),
      ['hi']
    )
  })

  test('a refusal is reported instead of passing as a short answer', async ({ assert }) => {
    const fragments = await collect(parseAnthropicStream(byteSource(anthropicStop('refusal'))))
    assert.lengthOf(fragments, 1)
    assert.equal(fragments[0]?.event, STOP_EVENT)
    assert.equal(fragments[0]?.stopReason, 'refused')
    assert.equal(fragments[0]?.data, 'refusal')
    assert.equal(fragments[0]?.tokens, 0)
  })

  test('the output cap and a pause are reported, each as itself', async ({ assert }) => {
    const capped = await collect(parseAnthropicStream(byteSource(anthropicStop('max_tokens'))))
    assert.equal(capped[0]?.stopReason, 'truncated')
    const paused = await collect(parseAnthropicStream(byteSource(anthropicStop('pause_turn'))))
    assert.equal(paused[0]?.stopReason, 'paused')
  })

  test('a reason nobody has classified carries its own word out', async ({ assert }) => {
    const fragments = await collect(
      parseAnthropicStream(byteSource(anthropicStop('pause_turn_v2')))
    )
    assert.equal(fragments[0]?.stopReason, 'unknown')
    // The whole value of the unknown arm: whoever classifies it can read what to add.
    assert.equal(fragments[0]?.data, 'pause_turn_v2')
  })

  test('the stop comes after the usage this round reported', async ({ assert }) => {
    // Same guarantee as the OpenAI dialect, for the same reason: a consumer may
    // stop dead on the stop fragment and must still have been told the cost.
    const fragments = await collect(
      parseAnthropicStream(
        byteSource(
          `event: message_delta\ndata: ${JSON.stringify({
            delta: { stop_reason: 'max_tokens' },
            usage: { output_tokens: 12 },
          })}\n\n`,
          'event: message_stop\ndata: {}\n\n'
        )
      )
    )
    assert.deepEqual(
      fragments.map((f) => f.event),
      ['usage', STOP_EVENT]
    )
    assert.equal(fragments[0]?.tokens, 12)
  })

  test('a tool_use round that finalized NO call gets its own disposition', async ({ assert }) => {
    // W8. The vendor sends `tool_use` whether or not a usable call came with it, so before this a
    // round that announced a call and produced none ended exactly like a clean answer: the
    // fragment count was the same, the audit row said `completed`, the tool loop had nothing to
    // run, and no event anywhere said so. "Nothing was looked at" was spelled exactly like
    // "nothing was wrong".
    //
    // Here the block is opened and never completed, so `finalizeToolCalls` yields nothing.
    const fragments = await collect(
      parseAnthropicStream(
        byteSource(
          `event: content_block_start\ndata: ${JSON.stringify({
            index: 0,
            content_block: { type: 'tool_use', id: 'c1', name: 'read' },
          })}\n\n`,
          anthropicStop('tool_use')
        )
      )
    )
    assert.deepEqual(
      fragments.map((fragment) => fragment.event),
      [STOP_EVENT],
      'no tool_call, and a stop fragment where there used to be silence'
    )
    assert.equal(fragments[0]?.stopReason, 'tool_calls_empty')
    assert.equal(fragments[0]?.data, 'tool_use', 'the vendor word is still carried out')
  })

  test('a tool_use stop still emits its tool calls and no stop fragment', async ({ assert }) => {
    const fragments = await collect(
      parseAnthropicStream(
        byteSource(
          `event: content_block_start\ndata: ${JSON.stringify({
            index: 0,
            content_block: { type: 'tool_use', id: 'c1', name: 'read' },
          })}\n\n`,
          `event: content_block_stop\ndata: ${JSON.stringify({ index: 0 })}\n\n`,
          anthropicStop('tool_use')
        )
      )
    )
    assert.deepEqual(
      fragments.map((f) => f.event),
      ['tool_call']
    )
  })
})

test.group('stop reason | openai-compatible', () => {
  test('a tool_calls round that finalized NO call gets its own disposition', async ({ assert }) => {
    // The same defect in the other dialect, and `openai_sse.ts` is where it is cheapest to reach:
    // an entry with no id is DISCARDED on purpose and documented as such, so a round whose only
    // tool entry was id-less finalized nothing, and the case that covered it asserted
    // `assert.lengthOf(calls, 0)` and said nothing at all about the outcome.
    const idless = `data: ${JSON.stringify({
      choices: [
        { delta: { tool_calls: [{ index: 0, function: { name: 'read', arguments: '{}' } }] } },
      ],
    })}\n\n`
    const fragments = await collect(
      parseOpenAiStream(byteSource(idless, openAiFinish('tool_calls')))
    )
    assert.deepEqual(
      fragments.map((fragment) => fragment.event),
      [STOP_EVENT]
    )
    assert.equal(fragments[0]?.stopReason, 'tool_calls_empty')
  })

  test('a tool_calls round that DID finalize a call still emits no stop', async ({ assert }) => {
    // The anti-inert half: a disposition that fired whatever the round did would pass the case
    // above while reporting every real tool round as empty, and the whole point is that the two
    // are now different.
    const named = `data: ${JSON.stringify({
      choices: [
        {
          delta: {
            tool_calls: [{ index: 0, id: 'c1', function: { name: 'read', arguments: '{}' } }],
          },
        },
      ],
    })}\n\n`
    const fragments = await collect(
      parseOpenAiStream(byteSource(named, openAiFinish('tool_calls')))
    )
    assert.deepEqual(
      fragments.map((fragment) => fragment.event),
      ['tool_call'],
      'a round that called a tool is still a clean end'
    )
  })

  test('a clean end emits nothing extra', async ({ assert }) => {
    const fragments = await collect(parseOpenAiStream(byteSource(openAiFinish('stop'))))
    assert.lengthOf(fragments, 0)
  })

  test('length and content_filter each get their own disposition', async ({ assert }) => {
    const capped = await collect(parseOpenAiStream(byteSource(openAiFinish('length'))))
    assert.equal(capped[0]?.event, STOP_EVENT)
    assert.equal(capped[0]?.stopReason, 'truncated')

    const filtered = await collect(parseOpenAiStream(byteSource(openAiFinish('content_filter'))))
    assert.equal(filtered[0]?.stopReason, 'refused')
  })

  test('the stop is emitted after the usage chunk that follows it on the wire', async ({
    assert,
  }) => {
    // The real shape: this dialect sends usage in its OWN chunk, AFTER the one
    // carrying finish_reason. Every token it meters is in that frame (text
    // fragments carry tokens: 0), so a stop emitted where it is READ would let the
    // spine stop dead before the only number saying what the call cost — an answer
    // that ran to the full output cap, settled at zero.
    const fragments = await collect(
      parseOpenAiStream(
        byteSource(
          `data: ${JSON.stringify({ choices: [{ delta: { content: 'cut' } }] })}\n\n`,
          `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'length' }] })}\n\n`,
          `data: ${JSON.stringify({ choices: [], usage: { completion_tokens: 7 } })}\n\n`,
          'data: [DONE]\n\n'
        )
      )
    )
    assert.deepEqual(
      fragments.map((f) => f.event ?? 'token'),
      ['token', 'usage', STOP_EVENT]
    )
    assert.equal(fragments[1]?.tokens, 7)
  })

  test('a dialect-foreign word is unknown rather than quietly clean', async ({ assert }) => {
    const fragments = await collect(parseOpenAiStream(byteSource(openAiFinish('end_turn'))))
    assert.equal(fragments[0]?.stopReason, 'unknown')
  })
})

test.group('stop reason | totality', () => {
  test('every disposition is decided, not defaulted', ({ assert }) => {
    // A disposition added to the union without a decision would fail to compile in
    // the spine's ABORT_REASON_BY_STOP map; this is the runtime mirror of that, so
    // the union cannot grow a member nobody thought about.
    const decided: Record<AiStopDisposition, boolean> = {
      normal: false,
      truncated: false,
      paused: false,
      refused: true,
      unknown: true,
      tool_calls_empty: false,
    }
    for (const [disposition, fatal] of Object.entries(decided)) {
      assert.equal(isFatalStop(disposition as AiStopDisposition), fatal, disposition)
    }
  })
})
