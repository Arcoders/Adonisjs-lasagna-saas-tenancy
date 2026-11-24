import { test } from '@japa/runner'
import recordingStreamTarget from '../../../../src/stream/recording_target.js'
import { AI_IDEMPOTENCY_MAX_BYTES } from '../../../../src/config/constants.js'
import { HEARTBEAT_FRAME } from '../../../../src/runtime/sse_constants.js'
import type { StreamTarget } from '../../../../src/stream/stream_extension.js'

/**
 * R8 (D13-I8). A recording overflow is a COUNTED outcome, emitted by the code that observes it,
 * and the target cannot be built without an observer.
 *
 * ## WHY THERE WAS NO SPEC AT ALL BEFORE THIS
 *
 * No spec at `e861abd` asserted anything about the overflow path, and
 * `behavior_chat_memory_flow.spec.ts` never reaches 256 KiB. The cap dropped FOUR things with no
 * signal of any kind: the idempotency save, the shared cache copy, the semantic-index append and
 * the memory turn. Each drop is correct and deliberate, because reconstructing a partial answer
 * into a session's history would fabricate an assistant turn, which is worse than a hole. What was
 * wrong is that a threshold no client can see degraded a guarantee silently.
 *
 * ## THE CASES, AND WHAT EACH ONE IS FOR
 *
 * The emission, once and not per frame. The exactly-once half is the one a per-write latch gets
 * wrong, and a stream past the cap writes many more frames after crossing it. The required field,
 * which is the compile-forced half and is asserted by the TYPE rather than here, with its
 * consequence recorded. The wrapping, because this module's contract is that nothing in it may
 * abort or delay the stream, so a throwing callback must not reach the sink. And the narrowing,
 * because `frames` used to be readable on an overflowed recording and answered an EMPTIED array
 * that reads exactly like a response with nothing in it.
 */

function fakeTarget(): { target: StreamTarget; written: string[] } {
  const written: string[] = []
  const target: StreamTarget = {
    sink: {
      write(chunk: string) {
        written.push(chunk)
        return true
      },
      on: () => {},
      off: () => {},
      once: () => {},
    },
    flushHeaders: () => {},
    disconnect: () => ({ signal: new AbortController().signal, dispose: () => {} }),
  }
  return { target, written }
}

/** A frame of roughly `bytes` payload, shaped the way the writer shapes one. */
function frame(bytes: number): string {
  return `data: ${'x'.repeat(bytes)}\n\n`
}

test.group('behavior | a recording overflow is counted where it is observed', () => {
  test('crossing the cap emits exactly one sample, however many frames follow', ({ assert }) => {
    const inner = fakeTarget()
    const overflows: number[] = []
    const recorder = recordingStreamTarget(inner.target, {
      maxBytes: 1024,
      onOverflow: (bytes) => void overflows.push(bytes),
    })

    // Eight frames of ~512 bytes: the cap falls inside the second, and six more follow it.
    for (let i = 0; i < 8; i++) recorder.target.sink.write(frame(512))

    assert.lengthOf(
      overflows,
      1,
      'once, not once per frame past the cap: the latch is what makes this exactly-once, and a ' +
        'stream that overflows keeps writing'
    )
    assert.isAbove(overflows[0]!, 1024, 'and it carries the byte count that crossed')
    assert.lengthOf(inner.written, 8, 'every frame still reached the client untouched')
  })

  test('a recording that stays under the cap emits nothing and keeps its frames', ({ assert }) => {
    const inner = fakeTarget()
    const overflows: number[] = []
    const recorder = recordingStreamTarget(inner.target, {
      maxBytes: AI_IDEMPOTENCY_MAX_BYTES,
      onOverflow: (bytes) => void overflows.push(bytes),
    })

    recorder.target.sink.write(frame(16))
    recorder.target.sink.write(frame(16))

    assert.lengthOf(overflows, 0, 'the counter is for the degradation, not for every response')
    const recording = recorder.recording()
    assert.equal(recording.kind, 'complete')
    if (recording.kind !== 'complete') return
    assert.lengthOf(recording.frames, 2)
  })

  test('a THROWING observer cannot touch the stream, which is the module contract', ({
    assert,
  }) => {
    const inner = fakeTarget()
    const recorder = recordingStreamTarget(inner.target, {
      maxBytes: 64,
      onOverflow: () => {
        throw new Error('the metrics backend is having a bad day')
      },
    })

    // The write that crosses the cap must still return the inner sink's verdict rather than
    // throwing: nothing in this module may abort or delay the stream, and a metric is never
    // load-bearing.
    assert.doesNotThrow(() => recorder.target.sink.write(frame(256)))
    assert.lengthOf(inner.written, 1, 'and the frame still reached the client')
    assert.equal(recorder.recording().kind, 'overflowed')
  })

  test('an overflowed recording has NO frames to read, which is the narrowing', ({ assert }) => {
    const inner = fakeTarget()
    const recorder = recordingStreamTarget(inner.target, { maxBytes: 64, onOverflow: () => {} })

    recorder.target.sink.write(frame(16))
    recorder.target.sink.write(frame(256))

    const recording = recorder.recording()
    assert.equal(recording.kind, 'overflowed')
    if (recording.kind !== 'overflowed') return
    // The shipped shape was `frames(): string[]` beside `overflowed: boolean`, so a consumer could
    // read an EMPTIED array without ever asking about the flag, and an emptied array reads exactly
    // like a response with nothing in it. There is no `frames` on this member to read.
    assert.isAbove(recording.bytes, 64)
    assert.notProperty(recording, 'frames')
  })

  test('a heartbeat is not recorded and cannot push a response over the cap', ({ assert }) => {
    // The property that keeps the counter honest: a long-lived stream sends heartbeats, and
    // counting them would make the overflow rate a function of how long a client stayed connected.
    const inner = fakeTarget()
    const overflows: number[] = []
    const recorder = recordingStreamTarget(inner.target, {
      maxBytes: 64,
      onOverflow: (bytes) => void overflows.push(bytes),
    })

    for (let i = 0; i < 200; i++) recorder.target.sink.write(HEARTBEAT_FRAME)

    assert.lengthOf(overflows, 0)
    assert.equal(recorder.recording().kind, 'complete')
    assert.lengthOf(inner.written, 200, 'they still reach the client; they are just not recorded')
  })
})
