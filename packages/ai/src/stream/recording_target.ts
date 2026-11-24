import type { SseSink } from './sse_writer.js'
import type { StreamTarget } from './stream_extension.js'
import { HEARTBEAT_FRAME } from '../runtime/sse_constants.js'

/**
 * What a finished recording is, as a value rather than as a flag beside an array.
 *
 * R8 (D13-I8). The shipped shape was `frames(): string[]` plus `readonly overflowed: boolean`, so
 * a consumer could read `frames()` without ever asking about the flag and get an EMPTIED array
 * that reads exactly like a response with nothing in it. `frames` is reachable only after
 * narrowing to `complete` now.
 *
 * ## ONE CLAIM OF THE INVARIANT IS WITHDRAWN OUTRIGHT
 *
 * R8 says the union makes a consumer that ignores the overflow case a compile error. It does not:
 * TypeScript enforces no exhaustiveness outside an explicit `never` check, and
 * `if (rec.kind === 'complete' && memory && memorySession)` compiles with the overflow case
 * unmentioned, which is the shape the chat controller's memory persist has. What the union buys is
 * narrower and real: `frames` cannot be read while believing it holds the answer.
 */
export type Recording =
  | { readonly kind: 'complete'; readonly frames: readonly string[] }
  | { readonly kind: 'overflowed'; readonly bytes: number }

export interface RecordingStreamTarget {
  /** The tee'd target to hand the streaming service; writes pass through untouched. */
  readonly target: StreamTarget
  /** What was recorded: the frames, or the byte count that passed the cap. */
  recording(): Recording
}

/**
 * Tee a {@link StreamTarget} so every SSE frame the service writes is also captured for the
 * idempotency cache, without touching the stream itself: writes pass through synchronously with
 * the inner sink's own backpressure verdict, heartbeats are filtered by their frozen frame
 * constant, and passing the byte cap simply stops recording (and frees what was captured; an
 * overflowed response is uncacheable anyway). O(frames) appends; NOTHING HERE MAY ABORT OR DELAY
 * THE STREAM, which is this module's whole contract and the reason `onOverflow` is wrapped.
 *
 * ## R8: `onOverflow` IS REQUIRED, AND THAT IS THE FORCING FUNCTION
 *
 * The cap dropped FOUR things with no signal of any kind: the idempotency save, the shared cache
 * copy, the semantic-index append and the memory turn. Each drop is correct and deliberate, and
 * reconstructing a partial answer into a session's history would fabricate an assistant turn,
 * which is worse than a hole. What was wrong is that a threshold no client can see degraded a
 * guarantee silently.
 *
 * Emitting a metric at one of the four consumers fixes one quarter and leaves three behind a flag
 * the next consumer will also read as a boolean. Emitting once where the fact is OBSERVED covers
 * all four and stays correct when a fifth is added, and a required field is what makes that
 * genuinely compile-forced: a second construction site cannot be written without deciding what an
 * overflow means.
 *
 * It is called EXACTLY ONCE, inside the branch that flips the latch, and wrapped: a throwing
 * callback cannot touch the stream, because this module's contract is that nothing here delays or
 * aborts it. A metric is never load-bearing.
 */
export default function recordingStreamTarget(
  inner: StreamTarget,
  options: {
    readonly maxBytes: number
    /**
     * Called once, with the byte count that crossed the cap, the instant it crosses.
     *
     * REQUIRED and not optional, which is the invariant. Optional was the bypass, and it only
     * looked free because there is one construction site today.
     */
    readonly onOverflow: (bytes: number) => void
  }
): RecordingStreamTarget {
  const frames: string[] = []
  let bytes = 0
  let overflowedAt: number | null = null

  const sink: SseSink = {
    write(chunk: string): boolean {
      if (overflowedAt === null && typeof chunk === 'string' && chunk !== HEARTBEAT_FRAME) {
        bytes += Buffer.byteLength(chunk, 'utf8')
        if (bytes > options.maxBytes) {
          overflowedAt = bytes
          frames.length = 0
          try {
            options.onOverflow(bytes)
          } catch {
            /* best-effort: nothing in this module may abort or delay the stream */
          }
        } else {
          frames.push(chunk)
        }
      }
      return inner.sink.write(chunk)
    },
    on: (event, listener) => inner.sink.on(event, listener),
    off: (event, listener) => inner.sink.off(event, listener),
    once: (event, listener) => inner.sink.once(event, listener),
  }

  return {
    target: {
      sink,
      flushHeaders: () => inner.flushHeaders(),
      disconnect: () => inner.disconnect(),
    },
    recording: () =>
      overflowedAt === null
        ? { kind: 'complete', frames: [...frames] }
        : { kind: 'overflowed', bytes: overflowedAt },
  }
}
