import { test } from '@japa/runner'
import CompanionStreamRunner, {
  type CompanionStreamBus,
  type CompanionStreamLease,
  type CompanionStreamSessions,
} from '../../../../src/companion/companion_stream.js'
import type { CompanionSessionRecord } from '../../../../src/companion/companion_envelope.js'
import type { StreamTarget } from '../../../../src/stream/stream_extension.js'
import { COMPANION_PAYLOAD_EVENT } from '../../../../src/runtime/sse_constants.js'
import { FakeIncomingMessage, FakeServerResponse } from '../../../helpers/fake_http_context.js'

/**
 * A heartbeat tick that fails must not take the pod with it.
 *
 * The tick does two things the stream cannot guard from the outside: it reads the
 * session, and it writes a frame to a socket. Both fail together when a client goes
 * away in the wrong order, and the frame write throws rather than returning false,
 * because the writer re-raises whatever the sink reported.
 *
 * The stream already holds that tick promise so teardown can join it, and teardown
 * attaches the handler that swallows a late failure. The gap is WHEN: teardown runs
 * when the request ends, and a stream waiting for somebody's phone lives for minutes.
 * For all of that time a tick that rejected is an unhandled rejection, and Node's
 * default for one of those is to end the process. One dead client would take down
 * every other stream on the pod.
 *
 * So this file asserts about the window rather than about the outcome: the stream is
 * still running when the check happens, deliberately, because after teardown the
 * question answers itself.
 */

const TENANT = 'tenant-1'
const SESSION = 'session-1'
const CHANNEL = `ai:cmp:ch:${TENANT}:${SESSION}`
const NOW = 1_000_000

function record(overrides: Partial<CompanionSessionRecord> = {}): CompanionSessionRecord {
  return {
    v: 1,
    owner: 'f'.repeat(64),
    principalHash: 'a'.repeat(64),
    openedAt: NOW,
    expiresAt: NOW + 300_000,
    rev: 0,
    payload: null,
    ...overrides,
  }
}

/** A response that dies on the payload frame, the way a socket does under a hangup. */
class DyingResponse extends FakeServerResponse {
  /** How many payload frames it refused, so a spec can wait for the throw to happen. */
  refusals = 0
  override write(chunk: string): boolean {
    if (chunk.includes(`event: ${COMPANION_PAYLOAD_EVENT}`)) {
      this.refusals += 1
      throw new Error('EPIPE')
    }
    return super.write(chunk)
  }
}

function target(res: FakeServerResponse): { target: StreamTarget; raw: FakeIncomingMessage } {
  const raw = new FakeIncomingMessage()
  return {
    raw,
    target: {
      sink: res as never,
      flushHeaders: () => res.flushHeaders(),
      disconnect: () => {
        const controller = new AbortController()
        const onClose = () => controller.abort()
        raw.on('close', onClose)
        return { signal: controller.signal, dispose: () => raw.removeListener('close', onClose) }
      },
    },
  }
}

const bus: CompanionStreamBus = {
  attach: async () => ({ release: () => {} }),
  reconciled: () => {},
}

const lease: CompanionStreamLease = {
  refresh: async () => {},
  release: async () => {},
}

const ready = {
  sessionId: SESSION,
  handle: `${SESSION}.x`,
  expiresAt: NOW + 300_000,
  token: 'aicp1.t',
}

/**
 * Wait until `condition` holds, on a real clock, or give up.
 *
 * A `setImmediate` loop is the wrong tool and it fails silently. Immediates run in the
 * check phase, so a tight chain of them can starve the TIMERS phase for as long as it
 * runs: the heartbeat interval never fires, nothing throws, and the spec passes while
 * measuring nothing at all. The first version of this file did exactly that and let a
 * mutant through. So: sleep on the timer phase, and wait for the CONDITION.
 */
async function until(condition: () => boolean, budgetMs = 2_000): Promise<boolean> {
  const deadline = Date.now() + budgetMs
  while (Date.now() < deadline) {
    if (condition()) return true
    await new Promise<void>((resolve) => setTimeout(resolve, 2))
  }
  return condition()
}

/** Let Node reach the end of a turn, which is when it decides a rejection is unhandled. */
async function settleVerdict(): Promise<void> {
  for (let index = 0; index < 3; index += 1) {
    await new Promise<void>((resolve) => setTimeout(resolve, 5))
  }
}

test.group('resilience: a failing heartbeat tick stays inside the stream', () => {
  test('a frame write that throws in a tick never becomes an unhandled rejection', async ({
    assert,
  }) => {
    const unhandled: unknown[] = []
    const onUnhandled = (reason: unknown) => unhandled.push(reason)
    process.on('unhandledRejection', onUnhandled)

    const res = new DyingResponse()
    const io = target(res)
    // The read answers with a payload the stream has not delivered, so the tick
    // reconciles and tries to flush it. That flush is the throw.
    const sessions: CompanionStreamSessions = {
      read: async () =>
        record({
          rev: 1,
          payload: {
            mediaType: 'image/png',
            data: 'AAAA',
            byteLength: 3,
            receivedAt: NOW,
          },
        }),
    }
    const runner = new CompanionStreamRunner({ sessions, bus, now: () => NOW })

    const running = runner.run({
      tenantId: TENANT,
      sessionId: SESSION,
      target: io.target,
      record: record(),
      ready,
      channel: CHANNEL,
      lease,
      // Short enough that a tick fires while this test is still watching, which is the
      // only window the defect lives in.
      heartbeatMs: 5,
    })

    // Wait for the tick to have actually failed. Asserting on a turn count instead
    // would be asserting that nothing had happened yet.
    const threw = await until(() => res.refusals > 0)
    assert.isTrue(threw, 'the heartbeat tick never reached the frame write')
    await settleVerdict()

    // The stream is deliberately STILL RUNNING here. Teardown is what attaches the
    // handler, so checking after the run resolves would check the wrong moment and
    // pass against the bug.
    assert.deepEqual(
      unhandled,
      [],
      'a tick that failed escaped the stream and would have ended the process'
    )

    io.raw.emitClose()
    await running
    await settleVerdict()
    process.off('unhandledRejection', onUnhandled)
    assert.deepEqual(unhandled, [], 'and nothing escaped during teardown either')
  })
})
