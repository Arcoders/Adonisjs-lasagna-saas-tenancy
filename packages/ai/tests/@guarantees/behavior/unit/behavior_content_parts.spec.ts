import { test } from '@japa/runner'
import {
  aiMessage,
  isImagePart,
  isTextPart,
  messageImageParts,
  projectPartsText,
  requestImageParts,
} from '../../../../src/runtime/content_parts.js'
import { toAnthropicMessage } from '../../../../src/egress/providers/claude_provider.js'
import { toOpenAiMessage } from '../../../../src/egress/providers/openai_compatible_provider.js'
import type { AIImagePart } from '../../../../src/config/ai_provider_contract.js'
import type { AdmittedImagePart } from '../../../../src/images/image_gate.js'
import { admitImageThrough } from '../../../helpers/admitted_image.js'

/** A 1x1 PNG's worth of bytes: the value never matters here, only that it survives. */
const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47])

/**
 * An image part, MINTED THROUGH THE REAL ADMISSION since M1 of `16-images.md`.
 *
 * `AiMessageOptions.parts` only takes a branded image part now, so this helper had to choose
 * between the stand-in cast and the real mint. It takes the real one: every geometry these cases
 * use is 1024 by 768 inside the default bounds, so the admission admits them, and a projection
 * spec that mints its parts the way production does is a projection spec that keeps testing
 * something after the brand moves. The stand-in is for the cost cases, where the subject is an
 * arithmetic backstop the admission refuses by design.
 */
function image(overrides: Partial<AIImagePart> = {}): AdmittedImagePart {
  return admitImageThrough({
    kind: 'image',
    mediaType: 'image/png',
    bytes,
    width: 1024,
    height: 768,
    digest: 'sha256:abc',
    ...overrides,
  })
}

test.group('content parts: the textual projection', () => {
  test('is the text parts in order, concatenated', ({ assert }) => {
    assert.equal(
      projectPartsText([
        { kind: 'text', text: 'one' },
        { kind: 'text', text: 'two' },
      ]),
      'onetwo'
    )
  })

  test('an image contributes no text, so no bound charges for one', ({ assert }) => {
    assert.equal(projectPartsText([{ kind: 'text', text: 'ab' }, image()]), 'ab')
  })

  test('a parts list of only images projects to the empty string', ({ assert }) => {
    assert.equal(projectPartsText([image(), image()]), '')
  })

  test('order is preserved across interleaved kinds', ({ assert }) => {
    assert.equal(
      projectPartsText([{ kind: 'text', text: 'a' }, image(), { kind: 'text', text: 'b' }]),
      'ab'
    )
  })
})

test.group('content parts: aiMessage is the only constructor', () => {
  test('a text-only message keeps content and carries no parts key at all', ({ assert }) => {
    const message = aiMessage({ role: 'user', content: 'hello' })
    assert.equal(message.content, 'hello')
    // Absent, not undefined: exactOptionalPropertyTypes distinguishes them and
    // the idempotency layer hashes this object.
    assert.isFalse('parts' in message)
    assert.isFalse('toolCalls' in message)
    assert.isFalse('toolCallId' in message)
  })

  test('a parts message derives content from the parts (I14)', ({ assert }) => {
    const message = aiMessage({
      role: 'user',
      parts: [{ kind: 'text', text: 'read this ' }, image(), { kind: 'text', text: 'invoice' }],
    })
    assert.equal(message.content, 'read this invoice')
    assert.lengthOf(message.parts ?? [], 3)
  })

  test('passing content alongside parts is refused rather than reconciled', ({ assert }) => {
    assert.throws(
      () => aiMessage({ role: 'user', content: 'x', parts: [{ kind: 'text', text: 'x' }] }),
      /never both/
    )
  })

  test('an empty parts list is refused', ({ assert }) => {
    assert.throws(() => aiMessage({ role: 'user', parts: [] }), /must not be empty/)
  })

  test('a message with neither content nor parts is refused', ({ assert }) => {
    assert.throws(() => aiMessage({ role: 'user' }), /string content/)
  })

  test('the server-authored tool fields ride through untouched', ({ assert }) => {
    const withCalls = aiMessage({
      role: 'assistant',
      content: '',
      toolCalls: [{ id: 'c1', name: 'lookup', arguments: '{}' }],
    })
    assert.equal(withCalls.content, '')
    assert.lengthOf(withCalls.toolCalls ?? [], 1)

    const result = aiMessage({ role: 'tool', content: '<r>ok</r>', toolCallId: 'c1' })
    assert.equal(result.toolCallId, 'c1')
  })
})

test.group('content parts: narrowing helpers', () => {
  test('isTextPart and isImagePart narrow the closed union', ({ assert }) => {
    assert.isTrue(isTextPart({ kind: 'text', text: 'a' }))
    assert.isFalse(isTextPart(image()))
    assert.isTrue(isImagePart(image()))
    assert.isFalse(isImagePart({ kind: 'text', text: 'a' }))
  })

  test('messageImageParts is empty for a turn that has no parts at all', ({ assert }) => {
    assert.deepEqual(messageImageParts(aiMessage({ role: 'user', content: 'hi' })), [])
  })

  test('requestImageParts walks messages in order, then parts in order', ({ assert }) => {
    const images = requestImageParts([
      aiMessage({ role: 'user', parts: [image({ digest: 'a' })] }),
      aiMessage({ role: 'user', content: 'no image here' }),
      aiMessage({
        role: 'user',
        parts: [{ kind: 'text', text: 't' }, image({ digest: 'b' }), image({ digest: 'c' })],
      }),
    ])
    assert.deepEqual(
      images.map((part) => part.digest),
      ['a', 'b', 'c']
    )
  })
})

test.group('content parts: provider serialization', () => {
  test('a text-only turn serializes exactly as it always did, in both dialects', ({ assert }) => {
    const message = aiMessage({ role: 'user', content: 'hi' })
    assert.deepEqual(toAnthropicMessage(message), { role: 'user', content: 'hi' })
    assert.deepEqual(toOpenAiMessage(message), { role: 'user', content: 'hi' })
  })

  test('Anthropic gets base64 image blocks with the declared media type', ({ assert }) => {
    const message = aiMessage({
      role: 'user',
      parts: [{ kind: 'text', text: 'what is this?' }, image()],
    })
    assert.deepEqual(toAnthropicMessage(message), {
      role: 'user',
      content: [
        { type: 'text', text: 'what is this?' },
        {
          type: 'image',
          source: { type: 'base64', media_type: 'image/png', data: 'iVBORw==' },
        },
      ],
    })
  })

  test('an OpenAI-compatible endpoint gets the data-URL form, so no URL is fetched', ({
    assert,
  }) => {
    const message = aiMessage({
      role: 'user',
      parts: [{ kind: 'text', text: 'what is this?' }, image()],
    })
    assert.deepEqual(toOpenAiMessage(message), {
      role: 'user',
      content: [
        { type: 'text', text: 'what is this?' },
        { type: 'image_url', image_url: { url: 'data:image/png;base64,iVBORw==' } },
      ],
    })
  })

  test('a tool result turn is still a tool result, never a parts array', ({ assert }) => {
    const result = aiMessage({ role: 'tool', content: '<r>ok</r>', toolCallId: 'c1' })
    assert.deepEqual(toOpenAiMessage(result), {
      role: 'tool',
      tool_call_id: 'c1',
      content: '<r>ok</r>',
    })
    assert.deepEqual(toAnthropicMessage(result), {
      role: 'user',
      content: [{ type: 'tool_result', tool_use_id: 'c1', content: '<r>ok</r>' }],
    })
  })
})
