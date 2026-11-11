import { test } from '@japa/runner'
import { buildSourcesFrame, provenanceOf } from '../../../../src/retrieval/sources_frame.js'
import { SOURCES_EVENT, DEFAULT_EVENT } from '../../../../src/runtime/sse_constants.js'
import { reconstructAssistantText } from '../../../../src/retrieval/context_builder.js'
import {
  AI_SOURCES_FRAME_MAX_CHARS,
  AI_SOURCES_HASH_CHARS,
  AI_SOURCE_MAX_CHARS,
  MAX_RETRIEVAL_LIMIT,
} from '../../../../src/config/constants.js'
import type { VectorMatch } from '../../../../src/retrieval/vector_store_service.js'

/**
 * The retrieval provenance frame: what the library reports about what it
 * retrieved, and the two properties that keep it from being a liability. It is
 * bounded whatever the corpus looks like, and it is not part of the assistant
 * turn.
 */

const match = (source: string, contentHash: string): VectorMatch => ({
  id: 'm',
  source,
  contentHash,
  content: 'irrelevant to provenance',
  metadata: {},
  distance: 0.1,
})

const parse = (data: string) => JSON.parse(data) as { retrieved: number; sources: unknown[] }

test.group('behavior: the sources provenance frame', () => {
  test('no matches means no frame at all', ({ assert }) => {
    assert.isUndefined(buildSourcesFrame([]))
  })

  test('it carries the source key and a truncated hash, in retrieval order', ({ assert }) => {
    const frame = buildSourcesFrame(
      provenanceOf([match('policy.md', 'a'.repeat(64)), match('faq.md', 'b'.repeat(64))])
    )
    assert.isDefined(frame)
    assert.equal(frame!.event, SOURCES_EVENT)
    assert.equal(frame!.tokens, 0, 'provenance is control, not generation')
    assert.deepEqual(parse(frame!.data), {
      retrieved: 2,
      sources: [
        { source: 'policy.md', hash: 'a'.repeat(AI_SOURCES_HASH_CHARS) },
        { source: 'faq.md', hash: 'b'.repeat(AI_SOURCES_HASH_CHARS) },
      ],
    })
  })

  test('it never carries the retrieved CONTENT', ({ assert }) => {
    const frame = buildSourcesFrame(provenanceOf([match('policy.md', 'h')]))
    assert.notInclude(frame!.data, 'irrelevant to provenance')
  })

  test('the worst case a retrieval can produce still fits the frame budget', ({ assert }) => {
    // maxLimit matches, each with a maximum-length source key: several times the
    // per-fragment byte bound if it were serialized whole.
    const worst = Array.from({ length: MAX_RETRIEVAL_LIMIT }, (_, i) =>
      match(`${i}`.padEnd(AI_SOURCE_MAX_CHARS, 'x'), 'h'.repeat(64))
    )
    const frame = buildSourcesFrame(provenanceOf(worst))
    assert.isDefined(frame)
    assert.isAtMost(frame!.data.length, AI_SOURCES_FRAME_MAX_CHARS)
  })

  test('a truncated frame still reports the true total', ({ assert }) => {
    const worst = Array.from({ length: MAX_RETRIEVAL_LIMIT }, () =>
      match('y'.repeat(AI_SOURCE_MAX_CHARS), 'h'.repeat(64))
    )
    const payload = parse(buildSourcesFrame(provenanceOf(worst))!.data)
    assert.equal(payload.retrieved, MAX_RETRIEVAL_LIMIT, 'the count is never truncated')
    assert.isBelow(
      payload.sources.length,
      MAX_RETRIEVAL_LIMIT,
      'entries are dropped to fit, which is why the count has to be carried separately'
    )
  })

  test('a single entry too large on its own reports the count and no entries', ({ assert }) => {
    const frame = buildSourcesFrame([
      { source: 'z'.repeat(AI_SOURCES_FRAME_MAX_CHARS * 2), hash: 'h' },
    ])
    const payload = parse(frame!.data)
    assert.equal(payload.retrieved, 1)
    assert.deepEqual(payload.sources, [], '"one document, not nameable here" is still an answer')
    assert.isAtMost(frame!.data.length, AI_SOURCES_FRAME_MAX_CHARS)
  })

  test('it is a single SSE data line, so a source key with a newline cannot forge a frame', ({
    assert,
  }) => {
    const frame = buildSourcesFrame(provenanceOf([match('evil\ndata: token\n\n', 'h')]))
    assert.notInclude(frame!.data, '\n', 'JSON.stringify escapes it')
  })

  test('it is NOT the default event, so it never becomes part of the assistant turn', ({
    assert,
  }) => {
    const frame = buildSourcesFrame(provenanceOf([match('policy.md', 'h')]))
    assert.notEqual(frame!.event, DEFAULT_EVENT)
    const replayed = reconstructAssistantText([
      `id: 1\nevent: ${SOURCES_EVENT}\ndata: ${frame!.data}\n\n`,
      `id: 2\nevent: ${DEFAULT_EVENT}\ndata: the answer\n\n`,
    ])
    assert.equal(replayed, 'the answer')
  })
})
