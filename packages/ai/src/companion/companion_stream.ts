import { composeSignals } from '@adonisjs-lasagna/sol/egress'
import {
  AI_COMPANION_MAX_READ_FAILURES,
  AI_COMPANION_TEARDOWN_GRACE_MS,
  DEFAULT_HEARTBEAT_MS,
  aiCompanionPayloadMetric,
  aiCompanionSessionMetric,
  type AiCompanionSessionOutcome,
} from '../config/constants.js'
import SseWriter from '../stream/sse_writer.js'
import { COMPANION_PAYLOAD_EVENT, COMPANION_READY_EVENT } from '../runtime/sse_constants.js'
import type { StreamTarget } from '../stream/stream_extension.js'
import type { CompanionSessionRecord } from './companion_envelope.js'
import type { CompanionBusAttachment } from './companion_bus.js'

/**
 * The desktop's half of a companion session: an SSE stream that waits for a phone.
 *
 * It does NOT go through the streaming spine, and that is the one decision here
 * worth reading twice, because reusing the spine looks obviously right and compiles.
 * The spine exists to pump a MODEL's fragments while metering tokens against a
 * reservation and reporting provider health, and a companion stream has none of
 * those things. Its six required options would all have to be answered with a
 * plausible lie: a synthetic circuit key is minted into the provider-health rail and
 * shows up in the doctor check as a provider that does not exist; a worst-case of
 * zero is a permanent retryable 503 and a worst-case of one holds a token
 * reservation for the whole pairing wait. Worse operationally, the spine commits at
 * the FIRST fragment, so a companion stream driven by it would flush no headers and
 * write no heartbeat until a phone posted, which is exactly the idle window a proxy
 * reaps.
 *
 * So it is its own runner. It is not its own WRITER: frame formatting, monotonic
 * ids, backpressure and out-of-band socket errors live in {@link SseWriter} and
 * nowhere else, and a second formatter is how the heartbeat's frozen-constant
 * identity quietly stops holding.
 *
 * Correctness never depends on pub/sub. The session record is the truth and the
 * channel is a latency optimisation, so every heartbeat tick also reconciles with
 * one read. A subscriber that silently detached (which the shared connection does on
 * any reconnect) costs about one heartbeat of delay, not a lost scan, and the
 * `reconciled` counter is what makes it visible.
 */

/** The session read this runner needs. Narrow on purpose, so a spec supplies four lines. */
export interface CompanionStreamSessions {
  read(options: {
    readonly tenantId: string
    readonly sessionId: string
  }): Promise<CompanionSessionRecord | null | undefined>
}

/** The bus surface this runner needs: listen, and say when a read did the bus's job. */
export interface CompanionStreamBus {
  attach(options: {
    readonly channel: string
    readonly tenantId: string
    readonly listener: (message: string) => void
  }): Promise<CompanionBusAttachment>
  reconciled(tenantId: string): void
}

/** A held stream lease. The runner refreshes it on the tick and releases it once. */
export interface CompanionStreamLease {
  refresh(): Promise<void>
  release(): Promise<void>
}

/** What the desktop is told the instant the stream opens, so it can render its QR. */
export interface CompanionReadyFrame {
  readonly sessionId: string
  /** The desktop's resume capability, `<sessionId>.<mac>`. Never given to the phone. */
  readonly handle: string
  /** Absolute death of the session, ms since epoch. */
  readonly expiresAt: number
  /**
   * The pairing token, present ONLY when this attach opened a new session.
   *
   * A resume deliberately does not mint another one. Two live write capabilities for
   * one session would both pass their own burn, so the second phone to post would
   * overwrite the first one's document, and the session record carries no way to
   * revoke the earlier token because it stores a MAC of nothing it can address. A
   * desktop that still needs a QR after losing its page opens a new session, which
   * costs one request and leaves exactly one token alive at a time.
   */
  readonly token?: string | undefined
}

export interface CompanionStreamOptions {
  readonly tenantId: string
  readonly sessionId: string
  readonly target: StreamTarget
  /** The session as it was read at admission. Already owner-verified by the controller. */
  readonly record: CompanionSessionRecord
  readonly ready: CompanionReadyFrame
  readonly channel: string
  readonly lease: CompanionStreamLease
  /** The client's `Last-Event-ID`, so a reconnect never reuses an id. */
  readonly lastEventId?: string | undefined
  /** Tenant lifecycle: a suspend or a delete revokes a live stream. */
  readonly livenessSignal?: AbortSignal | undefined
  readonly heartbeatMs?: number | undefined
}

/**
 * How a stream ended, for the audit row and the session metric.
 *
 * A subset of the shared vocabulary rather than a second list: `opened`, `resumed`
 * and `refused` describe how a stream STARTED or why it never did, and only a
 * controller can say those.
 */
export type CompanionStreamOutcome = Extract<
  AiCompanionSessionOutcome,
  'delivered' | 'expired' | 'disconnected' | 'unavailable'
>

export interface CompanionStreamResult {
  readonly outcome: CompanionStreamOutcome
  /** The highest payload revision this stream actually flushed, or 0 if none. */
  readonly deliveredRev: number
}

export interface CompanionStreamDeps {
  readonly sessions: CompanionStreamSessions
  readonly bus: CompanionStreamBus
  /** Per-tenant counters. Fire-and-forget: a metric sink never touches the stream. */
  readonly emitMetric?:
    | ((tenantId: string, name: string, value: number) => void | Promise<void>)
    | undefined
  readonly now?: (() => number) | undefined
}

export default class CompanionStreamRunner {
  readonly #deps: CompanionStreamDeps

  constructor(deps: CompanionStreamDeps) {
    this.#deps = deps
  }

  /**
   * Hold the stream open until the payload arrives, the session dies, or the client
   * goes away.
   *
   * Everything acquired here is released in the ONE finally at the bottom, and the
   * release closures are captured before the thing they release is acquired, so a
   * throw in the middle of setup cannot leave a subscription or a lease behind.
   */
  async run(options: CompanionStreamOptions): Promise<CompanionStreamResult> {
    const { tenantId, sessionId, target, channel } = options
    const heartbeatMs = options.heartbeatMs ?? DEFAULT_HEARTBEAT_MS

    const disconnect = target.disconnect()
    const deadline = new AbortController()
    const signal = composeSignals([disconnect.signal, deadline.signal, options.livenessSignal])

    // The deadline is the session's REMAINING life, computed from its absolute expiry
    // rather than from a duration, so a stream cannot outlive the record it is
    // watching. Unref'd at creation and cleared first in the finally: the common case
    // is delivery in seconds against a five-minute session, so a timer left behind
    // would hold the event loop open and keep a SIGTERM waiting for the longest
    // outstanding one on every rolling deploy.
    const remainingMs = Math.max(0, options.record.expiresAt - this.#now())
    const expiry = setTimeout(() => deadline.abort(), remainingMs)
    if (typeof expiry.unref === 'function') expiry.unref()

    const writer = new SseWriter(target.sink, { lastEventId: options.lastEventId })

    let closed = false
    // The two values the closures below move, held on one object rather than in two
    // `let`s. They are written from inside a listener and an interval callback, and a
    // plain local would read here as the literal it was initialised with.
    const state: { outcome: CompanionStreamOutcome; deliveredRev: number } = {
      outcome: 'expired',
      deliveredRev: 0,
    }
    let readFailures = 0
    let heartbeat: ReturnType<typeof setInterval> | undefined
    let attachment: CompanionBusAttachment | undefined
    // The tick's own work, held so the finally can wait for it. Without this a tick
    // whose Redis command is still outstanding keeps the response object alive and
    // then writes to it after the finally has ended it, which surfaces as an
    // unhandled rejection inside an interval callback and takes the pod down.
    let inFlight: Promise<void> | undefined
    // Set the moment a fresh revision is seen anywhere, so the pub/sub listener and
    // the reconcile read cannot both decide to flush the same one.
    let pending = false

    /** Flush the payload if the session now holds one this stream has not written. */
    const flush = async (record: CompanionSessionRecord): Promise<void> => {
      if (closed) return
      const payload = record.payload
      if (payload === null || record.rev <= state.deliveredRev) return
      await writer.writeFragment({
        event: COMPANION_PAYLOAD_EVENT,
        tokens: 0,
        data: JSON.stringify({
          rev: record.rev,
          mediaType: payload.mediaType,
          byteLength: payload.byteLength,
          data: payload.data,
        }),
      })
      state.deliveredRev = record.rev
      state.outcome = 'delivered'
      deadline.abort()
    }

    /** One reconcile read. Returns false when the read itself failed. */
    const reconcile = async (fromBus: boolean): Promise<boolean> => {
      let record: CompanionSessionRecord | null | undefined
      try {
        record = await this.#deps.sessions.read({ tenantId, sessionId })
      } catch {
        return false
      }
      if (closed) return true
      // A session that has gone is not a failure, it is the end: the record expired
      // or was erased, and holding the socket open would tell the desktop nothing.
      if (record === undefined) {
        deadline.abort()
        return true
      }
      // Written by a build this one cannot read. The record is left exactly where it
      // is, so a reconnect landing on the other pod delivers it; this stream says so
      // and ends rather than delivering a partial frame.
      if (record === null) {
        await this.#say(writer, 'companion_payload_unreadable')
        this.#emit(tenantId, aiCompanionPayloadMetric('unreadable'))
        deadline.abort()
        return true
      }
      if (record.rev > state.deliveredRev && record.payload !== null && !fromBus) {
        // The read found something the channel never announced, which is the signal
        // that this pod's subscriber has quietly detached. Delivery still happens;
        // the counter is how an operator learns it is happening on latency alone.
        if (!pending) this.#deps.bus.reconciled(tenantId)
      }
      await flush(record)
      return true
    }

    try {
      target.flushHeaders()
      await writer.writeFragment({
        event: COMPANION_READY_EVENT,
        tokens: 0,
        data: JSON.stringify(options.ready),
      })
      this.#emit(
        tenantId,
        aiCompanionSessionMetric(options.ready.token === undefined ? 'resumed' : 'opened')
      )

      // Subscribe BEFORE the first flush, so a payload that lands between the two is
      // announced rather than missed. A duplicate announcement costs one re-read; a
      // missed one costs a heartbeat.
      attachment = await this.#deps.bus.attach({
        channel,
        tenantId,
        listener: () => {
          pending = true
        },
      })

      // Always re-emit on attach when the session already holds a payload. There is
      // deliberately no delivery cursor comparing SSE ids across two connections:
      // the ids are stamped per connection, so a cursor from one numbering origin
      // compared against another can suppress a scan permanently and silently. The
      // frame carries `rev` and the client de-duplicates on that.
      await flush(options.record)

      heartbeat = setInterval(() => {
        // Skip while a tick is outstanding. Without this, a stalled Redis makes every
        // live stream enqueue a fresh read every heartbeat forever, and none of them
        // ever settles.
        if (inFlight !== undefined || closed) return
        const tick = (async () => {
          try {
            writer.writeHeartbeat()
          } catch {
            // The socket is gone. The disconnect signal is what ends the stream; a
            // heartbeat that cannot be written is the symptom, not the decision.
            return
          }
          const sawBus = pending
          pending = false
          const ok = await reconcile(sawBus)
          if (ok) {
            readFailures = 0
          } else if (++readFailures >= AI_COMPANION_MAX_READ_FAILURES) {
            // A blip must not kill a stream somebody is watching, so the first two
            // failures only count. Three in a row is an outage, and the honest answer
            // is a typed retryable error the client can act on rather than a socket
            // that stays open saying nothing.
            state.outcome = 'unavailable'
            await this.#say(writer, 'companion_unavailable')
            deadline.abort()
            return
          }
          try {
            await options.lease.refresh()
          } catch {
            // The lease expires by score on its own, so a failed refresh costs the
            // user's slot back a little early. Ending a live stream over it would be
            // the worse trade.
          }
        })()
          .catch(() => {
            // A tick that rejected has already lost the socket or the store: the only
            // work in it that is not guarded by its own catch is the reconcile read and
            // the frame it writes, and both fail for the same reason. The disconnect
            // signal and the deadline are what end the stream, so there is nothing to
            // decide here.
            //
            // What there IS to prevent is the rejection escaping. `inFlight` only gets a
            // handler attached in the finally below, which runs when the REQUEST ends,
            // and a stream waiting on a phone lives for minutes. Between the throw and
            // that finally the rejection is unhandled, and Node's default takes the
            // whole process down for one dead client.
          })
          .finally(() => {
            inFlight = undefined
          })
        inFlight = tick
      }, heartbeatMs)
      if (typeof heartbeat.unref === 'function') heartbeat.unref()

      await waitFor(signal)
      if (disconnect.signal.aborted && state.outcome !== 'delivered') {
        state.outcome = 'disconnected'
      }
    } finally {
      closed = true
      clearTimeout(expiry)
      if (heartbeat !== undefined) clearInterval(heartbeat)
      // Join the last tick before giving the slot back, because the tick's final act
      // is to REFRESH the lease. Releasing first and letting a refresh land after it
      // re-arms the member we just removed, and the user's slot is then held for a
      // full lease window by a stream that ended: exactly the leak the cap exists to
      // prevent, arriving through the code that maintains it.
      //
      // Bounded, though, and that is not caution for its own sake. The read inside a
      // tick goes to a connection this package does not own: ioredis ships no default
      // command timeout and queues offline, so an unbounded wait here would let a sick
      // Redis wedge the response itself. After the grace we stop waiting; the `closed`
      // flag has already made every later write a no-op, so the worst a late refresh
      // can now cost is one lease window, which is what a hard pod kill costs anyway.
      const grace = deadlineAfter(AI_COMPANION_TEARDOWN_GRACE_MS)
      try {
        await Promise.race([inFlight?.catch(() => {}) ?? Promise.resolve(), grace.reached])
      } finally {
        // The grace timer is cancelled the moment it is no longer needed. Leaving it
        // to expire on its own would arm one pending timer per stream teardown, which
        // is the very shape of leak the deadline above was fixed for.
        grace.cancel()
      }
      attachment?.release()
      await options.lease.release().catch(() => {})
      writer.dispose()
      disconnect.dispose()
    }

    this.#emit(tenantId, aiCompanionSessionMetric(state.outcome))
    return { outcome: state.outcome, deliveredRev: state.deliveredRev }
  }

  /** Write an in-band error frame. Post-headers, a throw is no longer an option. */
  async #say(writer: SseWriter, code: string): Promise<void> {
    try {
      await writer.writeErrorEvent(code)
    } catch {
      // The socket is already gone, which is the only way this fails. The stream is
      // ending either way and there is nobody left to tell.
    }
  }

  #emit(tenantId: string, name: string): void {
    const emit = this.#deps.emitMetric
    if (!emit) return
    // Fire and forget, off the stream's own path: a slow or throwing metric sink must
    // never be able to end a live SSE the user is watching.
    void Promise.resolve()
      .then(() => emit(tenantId, name, 1))
      .catch(() => {})
  }

  #now(): number {
    return this.#deps.now?.() ?? Date.now()
  }
}

/**
 * Resolve when the composed signal aborts.
 *
 * `undefined` never happens on the request path (a disconnect signal is always
 * composed in), but the type admits it, and a runner that returned immediately in
 * that case would close every stream the instant it opened.
 */
/** A bounded wait that can be called off, so a race never leaves its loser armed. */
function deadlineAfter(ms: number): { reached: Promise<void>; cancel: () => void } {
  let timer: ReturnType<typeof setTimeout> | undefined
  const reached = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, ms)
    if (typeof timer.unref === 'function') timer.unref()
  })
  return {
    reached,
    cancel: () => {
      if (timer !== undefined) clearTimeout(timer)
    },
  }
}

function waitFor(signal: AbortSignal | undefined): Promise<void> {
  if (signal === undefined) return new Promise<void>(() => {})
  if (signal.aborted) return Promise.resolve()
  return new Promise<void>((resolve) => {
    signal.addEventListener('abort', () => resolve(), { once: true })
  })
}
