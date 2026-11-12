import { test } from '@japa/runner'
import { SafeFetchError } from '@adonisjs-lasagna/sol/egress'
import ClaudeProvider from '../../../../src/egress/providers/claude_provider.js'
import { DeepSeekProvider } from '../../../../src/egress/providers/openai_compatible_provider.js'
import { readProviderBody } from '../../../../src/egress/providers/base_provider.js'
import { parseAnthropicStream } from '../../../../src/egress/wire/anthropic_sse.js'
import { parseOpenAiStream } from '../../../../src/egress/wire/openai_sse.js'
import { parseSseFrames } from '../../../../src/egress/wire/sse_frames.js'
import { WireBudget } from '../../../../src/egress/wire/wire_budget.js'
import { wireAccumulator } from '../../../../src/runtime/wire_accumulator.js'
import AIException from '../../../../src/runtime/ai_exception.js'
import { AI_WIRE_FRAME_MAX_CHARS, MAX_TOOL_ARGS_CHARS } from '../../../../src/config/constants.js'
import { byteSource, collect } from '../../../helpers/sse_source.js'
import { fakeFetch } from '../../../helpers/fake_fetch.js'
import type { AIStreamRequest } from '../../../../src/config/ai_provider_contract.js'
import type { SseFrame } from '../../../../src/egress/wire/sse_frames.js'

const request: AIStreamRequest = { messages: [{ role: 'user', content: 'hi' }], maxTokens: 100 }

/** The code, or `undefined` where the stream drained without refusing. */
async function refusalOf(iter: AsyncIterable<unknown>): Promise<string | undefined> {
  try {
    for await (const _ of iter) void _
    return undefined
  } catch (error) {
    if (error instanceof AIException) return error.aiCode
    throw error
  }
}

/**
 * A byte source that counts how many chunks were actually pulled, which is the
 * observable proxy for peak accumulation: the parser's pending buffer is private,
 * and a refusal that arrives after two chunks cannot have held two megabytes.
 */
function countingSource(chunks: readonly string[]): {
  source: ReturnType<WireBudget['source']>
  pulled: () => number
} {
  const encoder = new TextEncoder()
  let count = 0
  const source = new WireBudget().source(
    (async function* () {
      for (const chunk of chunks) {
        count += 1
        yield encoder.encode(chunk)
      }
    })()
  )
  return { source, pulled: () => count }
}

function anthropicToolArgs(...deltas: string[]): string[] {
  const start = `event: content_block_start\ndata: ${JSON.stringify({
    index: 0,
    content_block: { type: 'tool_use', id: 'call_1', name: 'lookup' },
  })}\n\n`
  return [
    start,
    ...deltas.map(
      (partial) =>
        `event: content_block_delta\ndata: ${JSON.stringify({
          index: 0,
          delta: { type: 'input_json_delta', partial_json: partial },
        })}\n\n`
    ),
  ]
}

function openAiToolArgs(...deltas: string[]): string[] {
  return deltas.map(
    (args, at) =>
      `data: ${JSON.stringify({
        choices: [
          {
            delta: {
              tool_calls: [
                {
                  index: 0,
                  ...(at === 0 ? { id: 'call_1' } : {}),
                  function: { ...(at === 0 ? { name: 'lookup' } : {}), arguments: args },
                },
              ],
            },
          },
        ],
      })}\n\n`
  )
}

test.group('wire budget: the framer bounds its PENDING tail, not the response', () => {
  test('a 2 MB stream carrying no frame boundary is refused', async ({ assert }) => {
    // W1's named mutant oracle. The old framer held `buffer = buffer + decode(chunk)`
    // and shrank it only on a `\n\n`, so this stream grew one string to 2 MB with every
    // per-frame bound reading green.
    const block = 'data: '.concat('x'.repeat(65_530))
    const { source, pulled } = countingSource(Array.from({ length: 32 }, () => block))

    const code = await refusalOf(parseSseFrames(source))

    assert.equal(code, 'provider_wire_overflow')
    assert.isBelow(
      pulled(),
      4,
      'the refusal must arrive while the tail is still small, not after draining the response'
    )
  })

  test('a response far larger than the frame ceiling passes when it is framed', async ({
    assert,
  }) => {
    // The other half, and without it the case above proves only that SOMETHING refuses.
    // Thirty-two frames of 64 KiB each is 2 MB of response through a 64 KiB ceiling, and
    // it must pass, because the ceiling is on what is pending.
    const frames = Array.from({ length: 32 }, (_, at) => `data: ${'y'.repeat(60_000)}-${at}\n\n`)
    const collected: SseFrame[] = []
    for await (const frame of parseSseFrames(byteSource(...frames))) collected.push(frame)

    assert.lengthOf(collected, 32)
    assert.isTrue(collected.every((frame) => frame.data.length > 59_000))
  })

  test('a CRLF split across two chunks still frames, which the carry is for', async ({
    assert,
  }) => {
    // The rewrite moved normalisation off the whole buffer and onto each chunk, so a
    // `\r` ending one chunk and a `\n` opening the next had to be carried by hand. This
    // is the case that fails if the carry is deleted.
    const collected: SseFrame[] = []
    for await (const frame of parseSseFrames(
      byteSource('data: one\r', '\n\r\ndata: two\r\n\r\n')
    )) {
      collected.push(frame)
    }

    assert.deepEqual(
      collected.map((frame) => frame.data),
      ['one', 'two']
    )
  })
})

test.group('wire budget: an accumulator refuses before it grows', () => {
  test('an append over the ceiling throws and leaves the length untouched', ({ assert }) => {
    const accumulator = wireAccumulator(8)
    accumulator.append('1234')

    assert.throws(() => accumulator.append('56789'))
    assert.equal(accumulator.length, 4, 'a refused append must allocate nothing and keep nothing')
    assert.equal(accumulator.value, '1234')
  })

  test('a ceiling that is not a positive integer is refused at construction', ({ assert }) => {
    assert.throws(() => wireAccumulator(0))
    assert.throws(() => wireAccumulator(-1))
    assert.throws(() => wireAccumulator(1.5))
  })

  test('anthropic tool arguments past MAX_TOOL_ARGS_CHARS are refused', async ({ assert }) => {
    const oversized = 'a'.repeat(MAX_TOOL_ARGS_CHARS + 1)
    const code = await refusalOf(parseAnthropicStream(byteSource(...anthropicToolArgs(oversized))))

    assert.equal(code, 'provider_wire_overflow')
  })

  test('openai tool arguments past MAX_TOOL_ARGS_CHARS are refused', async ({ assert }) => {
    const half = 'b'.repeat(Math.ceil(MAX_TOOL_ARGS_CHARS / 2) + 1)
    const code = await refusalOf(parseOpenAiStream(byteSource(...openAiToolArgs(half, half))))

    assert.equal(code, 'provider_wire_overflow')
  })

  test('tool arguments inside the ceiling still arrive whole', async ({ assert }) => {
    const args = '{"q":"'.concat('c'.repeat(2_000), '"}')
    const fragments = await collect(
      parseAnthropicStream(
        byteSource(
          ...anthropicToolArgs(args),
          `event: content_block_stop\ndata: ${JSON.stringify({ index: 0 })}\n\n`,
          `event: message_delta\ndata: ${JSON.stringify({
            delta: { stop_reason: 'tool_use' },
          })}\n\n`
        )
      )
    )

    const call = fragments.find((fragment) => fragment.event === 'tool_call')?.toolCall
    assert.equal(call?.arguments, args)
  })
})

test.group('wire budget: the body is owned, so every exit closes the socket', () => {
  test('readProviderBody cancels the reader when the consumer stops early', async ({ assert }) => {
    let cancelled = false
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(new TextEncoder().encode('chunk'))
      },
      cancel() {
        cancelled = true
      },
    })

    for await (const _ of readProviderBody(new Response(body), new WireBudget())) {
      void _
      break
    }

    assert.isTrue(cancelled, 'an abandoned read must cancel the body, not merely release the lock')
  })

  test('readProviderBody cancels the reader when a ceiling refuses', async ({ assert }) => {
    let cancelled = false
    const encoder = new TextEncoder()
    const block = encoder.encode('data: '.concat('x'.repeat(AI_WIRE_FRAME_MAX_CHARS)))
    // Bounded at four blocks on purpose, and the bound is the witness rather than a
    // detail. The first version let `pull` enqueue for ever, so it terminated only
    // because the ceiling refused: planting `return` in place of the throw made this
    // case HANG instead of fail, and a hung suite is not a red suite. With a finite
    // stream the plant fails the assertion, which is what a plant has to do.
    let served = 0
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        served += 1
        if (served > 4) {
          controller.close()
          return
        }
        controller.enqueue(block)
      },
      cancel() {
        cancelled = true
      },
    })

    const code = await refusalOf(
      parseSseFrames(readProviderBody(new Response(body), new WireBudget()))
    )

    assert.equal(code, 'provider_wire_overflow')
    assert.isTrue(cancelled, 'the refusal must close the socket it refused')
  })

  test('a non-2xx head cancels the unread body before it classifies', async ({ assert }) => {
    // `streaming: true` means the transport hands back a LIVE unread body, so the old
    // arm classified and threw while the connection stayed open for as long as the peer
    // held it.
    let cancelled = false
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(new TextEncoder().encode('an error page'))
      },
      cancel() {
        cancelled = true
      },
    })
    const { deps } = fakeFetch(() => new Response(body, { status: 503 }))

    const code = await refusalOf(
      new ClaudeProvider({ apiKey: 'k' }, deps).stream(request, new AbortController().signal)
    )

    assert.equal(code, 'provider_unavailable')
    assert.isTrue(cancelled, 'a classified non-2xx must not leave its body live')
  })
})

test.group('wire budget: the transport ceiling has a code of its own', () => {
  test('a streaming too-large refusal becomes provider_wire_overflow', async ({ assert }) => {
    // EGR-01 added `too-large` to SAFE_FETCH_FAILURE_KINDS when it made `maxBytes`
    // required. Both switches had four arms, so this fell through to a bare rethrow and
    // reached the gateway as a raw SafeFetchError carrying no AI code at all.
    const { deps } = fakeFetch(() => {
      throw new SafeFetchError('EAI_TOO_LARGE', 'too large', false, { kind: 'too-large' })
    })

    const code = await refusalOf(
      new DeepSeekProvider({ apiKey: 'k' }, deps).stream(request, new AbortController().signal)
    )

    assert.equal(code, 'provider_wire_overflow')
  })

  test('a transient refusal is still provider_unavailable, so the arm is not a catch-all', async ({
    assert,
  }) => {
    const { deps } = fakeFetch(() => {
      throw new SafeFetchError('EAI_TRANSIENT', 'unreachable', true, { kind: 'transient' })
    })

    const code = await refusalOf(
      new DeepSeekProvider({ apiKey: 'k' }, deps).stream(request, new AbortController().signal)
    )

    assert.equal(code, 'provider_unavailable')
  })

  test('the overflow code is fatal and is not a provider-health signal', async ({ assert }) => {
    const error = new AIException('provider_wire_overflow', 'too large')

    assert.isFalse(error.isRetryable())
    assert.equal(error.httpStatus, 502)
  })
})
