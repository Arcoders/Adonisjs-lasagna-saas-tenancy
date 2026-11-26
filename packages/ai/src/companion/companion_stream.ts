import { composeSignals } from '@adonisjs-lasagna/sol/egress'
import {
  AI_COMPANION_MAX_READ_FAILURES,
  AI_COMPANION_READ_TIMEOUT_MS,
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
 *
 * `revoked` and `unreadable` are D2-I3's two new members, and the type gained them
 * from the vocabulary rather than from a literal here, which is the half the fix
 * order insists on: reclassifying first would have forced a revocation into one of
 * the four words that already existed, which is the same defect wearing a new label.
 */
export type CompanionStreamEnding = Extract<
  AiCompanionSessionOutcome,
  'delivered' | 'expired' | 'disconnected' | 'unavailable' | 'revoked' | 'unreadable'
>

export interface CompanionStreamResult {
  readonly outcome: CompanionStreamEnding
  /** The highest payload revision this stream actually flushed, or 0 if none. */
  readonly deliveredRev: number
}

/**
 * The signals composed into this runner's wait, as a vocabulary.
 *
 * It exists so that {@link ATTRIBUTION_BY_SOURCE} can be total over it: a fourth
 * source handed to `composeSignals` without a decision about what its firing MEANS
 * is a compile error, which is what the single `disconnect.signal.aborted` check
 * this replaces could never be. That check was the whole attribution, so the
 * liveness signal, the one source that says the tenancy stopped existing, was
 * composed into the wait and read by nothing.
 */
export const AI_COMPANION_ABORT_SOURCES = ['liveness', 'deadline', 'disconnect'] as const

export type AiCompanionAbortSource = (typeof AI_COMPANION_ABORT_SOURCES)[number]

/**
 * What each source's firing means, which is an ENDING and not a guess.
 *
 * `deadline` is `expired` and that is the one row worth reading twice, because the
 * deadline is also aborted deliberately by `flush` and by the two in-band refusals.
 * Those three are OBSERVATIONS and win over attribution, so this row only ever
 * answers for a deadline nothing else explained: the session's absolute expiry
 * arriving with no phone, which is what `expired` has always meant.
 */
const ATTRIBUTION_BY_SOURCE: Record<AiCompanionAbortSource, CompanionStreamEnding> = {
  liveness: 'revoked',
  deadline: 'expired',
  disconnect: 'disconnected',
}

/**
 * What one ending emits, in one table instead of two sites 190 lines apart.
 *
 * (d) of D2-I3 asks for a `Record<CompanionStreamEnding, MetricDecision>` and the
 * decision it holds is this one rather than an identity. A table mapping each
 * ending to `aiCompanionSessionMetric(ending)` would restate `CompanionStreamEnding`
 * being an `Extract` over the metric vocabulary, which is the redundant device this
 * invariant's own honest limit names in those words: "a total `Record` over the
 * vocabulary merely restates the compiler". What is NOT a restatement is that one of
 * the six endings reports to a second family. An unreadable session record is a fact
 * about the PAYLOAD as well as about the session, and the payload emission used to
 * sit at the branch that discovered it while the session emission sat after the
 * `finally`, so nothing related them and either could move without the other.
 */
const EMISSION_BY_ENDING: Record<CompanionStreamEnding, readonly string[]> = {
  delivered: [aiCompanionSessionMetric('delivered')],
  expired: [aiCompanionSessionMetric('expired')],
  disconnected: [aiCompanionSessionMetric('disconnected')],
  unavailable: [aiCompanionSessionMetric('unavailable')],
  revoked: [aiCompanionSessionMetric('revoked')],
  unreadable: [aiCompanionSessionMetric('unreadable'), aiCompanionPayloadMetric('unreadable')],
}

/**
 * Which ending a stream that observed none had.
 *
 * Priority order, and it is `attributeAbort`'s at `stream_extension.ts` rather than a
 * second opinion: a revocation outranks a disconnect because the tenancy ending is a
 * larger fact than one desktop closing a tab, and a disconnect outranks the deadline
 * because a socket that went away explains the wait ending whatever the clock was
 * doing.
 *
 * The fourth arm is NOT an abort source and is deliberately outside the `Record`.
 * `waitFor` only resolves on an abort, so the one way to reach the resolver with
 * nothing fired is a throw during setup: the header flush, the ready frame or the
 * subscribe. That is a stream that broke rather than a stream that expired, and
 * `unavailable` is the word this vocabulary already uses for it at the read-failure
 * arm. The old state initialiser answered `expired` here, which reported a delivery
 * failure as a QR code nobody scanned.
 */
function attributeEnding(
  liveness: AbortSignal | undefined,
  deadline: AbortSignal,
  disconnect: AbortSignal
): CompanionStreamEnding {
  if (liveness?.aborted) return ATTRIBUTION_BY_SOURCE.liveness
  if (disconnect.aborted) return ATTRIBUTION_BY_SOURCE.disconnect
  if (deadline.aborted) return ATTRIBUTION_BY_SOURCE.deadline
  return 'unavailable'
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
    //
    // `observed` IS `| undefined`, which is D2-I3(a) and the whole of this location.
    // It used to be a `CompanionStreamOutcome` initialised to `'expired'`, so "nothing
    // has observed how this stream ended" and "the session's absolute expiry arrived
    // with no phone" were the same value: the one state a reporter must not be able to
    // confuse with a real answer was spelled as the most common real answer. Four
    // separate repairs were needed for the four branches that reached the end without
    // correcting it, and the type is what makes all four one.
    const state: { observed: CompanionStreamEnding | undefined; deliveredRev: number } = {
      observed: undefined,
      deliveredRev: 0,
    }
    /**
     * Record an ending something actually SAW, which outranks attribution.
     *
     * Last writer wins, and that is the honest order rather than first: the three
     * callers are a delivery, an unreadable record and a read outage, each of which
     * aborts the deadline and returns, so a second observation in one run is a state
     * this runner cannot reach. Writing it as last-wins rather than guarding it keeps
     * the function one line, and a guard over an unreachable case is the arm this
     * bundle keeps measuring.
     */
    const observe = (seen: CompanionStreamEnding): void => {
      state.observed = seen
    }
    /**
     * The resolved ending, written exactly once by the `finally` and read twice.
     *
     * Deliberately uninitialised. An initialiser here would be the defect this
     * location IS, one level out: the compiler is what holds that every path through
     * the block assigns it, and a value written down to satisfy the declaration would
     * be the answer every path that forgot to resolve would report.
     */
    let ending: CompanionStreamEnding
    let readFailures = 0
    let heartbeat: ReturnType<typeof setInterval> | undefined
    let attachment: CompanionBusAttachment | undefined
    // The tick's own work, held so the finally can wait for it. Without this a tick
    // whose Redis command is still outstanding keeps the response object alive and
    // then writes to it after the finally has ended it, which surfaces as an
    // unhandled rejection inside an interval callback and takes the pod down.
    let inFlight: Promise<void> | undefined
    /**
     * The highest revision the CHANNEL has announced, which is C7 (D2-I8).
     *
     * It was `pending: boolean`, and that one flag carried two meanings. The tick read it as
     * "the bus announced something since the last tick", and `reconcile` read it as "a fresh
     * announcement arrived while this read was in flight", which is what suppressed the
     * detached-subscriber counter. Two readers, two questions, one bit.
     *
     * A REVISION rather than a flag is also strictly better at the job the second reader had.
     * The counter asks whether the read found something the channel never announced, and a flag
     * answers that by racing: cleared at the top of the tick, set again by any announcement,
     * so a publish landing mid-read suppressed a count that was legitimate. Comparing the
     * highest announcement to the revision the read actually found answers the question the
     * counter is asking.
     */
    let announcedRev: number | undefined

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
      observe('delivered')
      deadline.abort()
    }

    /** One reconcile read. Returns false when the read itself failed. */
    const reconcile = async (): Promise<boolean> => {
      let record: CompanionSessionRecord | null | undefined
      try {
        // BOUNDED, which is C4's second half. The tick skips while one of these is
        // outstanding and `writer.writeHeartbeat()` lives inside the tick, so a read
        // that never settled meant no heartbeat was written for as long as it hung and
        // an upstream proxy reaped a stream that was still live. ioredis ships no
        // default command timeout and queues while offline, so the store cannot be
        // trusted to answer or to refuse.
        record = await withDeadline(
          this.#deps.sessions.read({ tenantId, sessionId }),
          AI_COMPANION_READ_TIMEOUT_MS
        )
      } catch {
        // A command over the bound arrives here as a read FAILURE, which is deliberate
        // and is the existing three-strike arm rather than a new posture: a store that
        // is too slow to answer is as useless to this stream as a store that threw, and
        // three of them in a row say so in band instead of holding a silent socket.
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
        // The ENDING, and the payload counter rides on it through
        // `EMISSION_BY_ENDING`. The emission used to be made here and the session
        // ending left at the initialiser, so a rolling deploy counted one payload as
        // unreadable and one session as expired: the two halves of one event, filed
        // under two different stories.
        observe('unreadable')
        deadline.abort()
        return true
      }
      if (record.rev > state.deliveredRev && record.payload !== null) {
        // The read found something the channel never announced, which is the signal that this
        // pod's subscriber has quietly detached. Delivery still happens; the counter is how an
        // operator learns it is happening on latency alone.
        //
        // The question is asked of the REVISION now and not of a flag, and `fromBus` is gone
        // with it: a reconcile the channel triggered has an announcement at or above what it
        // finds, by construction, so it cannot count itself. That is one parameter and one
        // boolean fewer for the same decision, made on the two numbers it is actually about.
        if (announcedRev === undefined || announcedRev < record.rev) {
          this.#deps.bus.reconciled(tenantId)
        }
      }
      await flush(record)
      return true
    }

    /**
     * Run one piece of store work, at most one at a time: THE WHOLE INTERLOCK, IN ONE PLACE.
     *
     * It exists because C7 gave this runner a second caller. The guard was written inside the
     * heartbeat's interval callback, and `wake()` needs exactly the same rule, so the first
     * version of C7 spelled the condition twice: two copies of an interlock whose entire job is
     * that there is only ever one outstanding command. Folding it here is the house answer to
     * three copies meaning one implementation, arriving at two.
     *
     * Skip while something is outstanding. Without this, a stalled Redis makes every live
     * stream enqueue a fresh read every heartbeat forever, and none of them ever settles; with
     * `wake` beside it, a burst of announcements would do the same thing faster.
     *
     * The `.catch` is the other half, and it is not caution. `inFlight` only gets a handler
     * attached in the `finally` that runs when the REQUEST ends, and a stream waiting on a phone
     * lives for minutes: between a throw in here and that `finally` the rejection is unhandled,
     * and Node's default takes the whole process down for one dead client. Work that rejected
     * has already lost the socket or the store, and the disconnect signal and the deadline are
     * what end the stream, so there is nothing to decide in it.
     */
    const runExclusive = (work: () => Promise<void>): void => {
      if (inFlight !== undefined || closed) return
      inFlight = work()
        .catch(() => {})
        .finally(() => {
          inFlight = undefined
        })
    }

    /**
     * Reconcile NOW, because the channel said something, which is C7's load-bearing line.
     *
     * Fire and forget, because the listener is synchronous: the bus hands it a string and has
     * nowhere to put a promise. It takes the interlock above, so an announcement arriving while
     * a tick is in flight costs nothing rather than queueing a second read against one response
     * object.
     */
    const wake = (): void => {
      runExclusive(async () => {
        await reconcile()
      })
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
        // THE LISTENER DOES WORK NOW, which is the whole of C7. It set a flag that nothing read
        // until the next heartbeat tick, so the channel shortened the wait by exactly nothing:
        // on the default interval a scan announced the instant a phone posted still took up to
        // fifteen seconds to reach the desktop, and three docblocks in this feature called the
        // bus a latency optimisation.
        //
        // What the split buys, and the invariant's own phrase for it is "visibility rather
        // than impossibility": `wake` has exactly one caller and `announcedRev` exactly one
        // reader, so a listener that stops waking is a function with no caller instead of an
        // assignment that looks consumed.
        //
        // THAT VISIBILITY IS A READER'S AND NOT THE BUILD'S, measured rather than assumed.
        // D2-I8 words it as "a listener that stops waking is a DEAD FUNCTION", which reads as
        // a compile failure, and it is not one: deleting this `void wake()` leaves `tsc
        // --noEmit` and `eslint` both SILENT, because `noUnusedLocals` is not set anywhere in
        // this repository's tsconfig and no lint rule covers an unused function-scoped `const`
        // arrow. Planted on 2026-11-26. So the dead function is obvious to somebody looking at
        // this file and invisible to every gate, which is exactly the strength this invariant
        // claims for itself and no more.
        //
        // The load-bearing control is therefore the latency spec named in the guard line, and
        // the gap that spec cannot see is `14-companion.md`'s: it runs through a double one
        // layer above the real Redis seam.
        listener: (message) => {
          const rev = Number.parseInt(message, 10)
          if (Number.isInteger(rev)) announcedRev = rev
          void wake()
        },
      })

      // Always re-emit on attach when the session already holds a payload. There is
      // deliberately no delivery cursor comparing SSE ids across two connections:
      // the ids are stamped per connection, so a cursor from one numbering origin
      // compared against another can suppress a scan permanently and silently. The
      // frame carries `rev` and the client de-duplicates on that.
      await flush(options.record)

      heartbeat = setInterval(() => {
        runExclusive(async () => {
          try {
            writer.writeHeartbeat()
          } catch {
            // The socket is gone. The disconnect signal is what ends the stream; a
            // heartbeat that cannot be written is the symptom, not the decision.
            return
          }
          const ok = await reconcile()
          if (ok) {
            readFailures = 0
          } else if (++readFailures >= AI_COMPANION_MAX_READ_FAILURES) {
            // A blip must not kill a stream somebody is watching, so the first two
            // failures only count. Three in a row is an outage, and the honest answer
            // is a typed retryable error the client can act on rather than a socket
            // that stays open saying nothing.
            observe('unavailable')
            await this.#say(writer, 'companion_unavailable')
            deadline.abort()
            return
          }
          try {
            // Bounded for the same reason the read above is, and it is the second of
            // the tick's two store commands: a refresh that queues offline holds
            // `inFlight` and therefore the next heartbeat with it.
            await withDeadline(options.lease.refresh(), AI_COMPANION_READ_TIMEOUT_MS)
          } catch {
            // The lease expires by score on its own, so a failed refresh costs the
            // user's slot back a little early. Ending a live stream over it would be
            // the worse trade, and that is as true of a slow refresh as of a failed one.
          }
        })
      }, heartbeatMs)
      if (typeof heartbeat.unref === 'function') heartbeat.unref()

      await waitFor(signal)
    } finally {
      // THE ENDING IS RESOLVED ONCE, HERE, and the single `disconnect.signal.aborted`
      // check this replaces is D2-I3's third location. That check asked about one of
      // the three sources composed eleven lines above it, so a tenant suspend or
      // delete aborted the wait and the stream reported whatever the initialiser said.
      // `ATTRIBUTION_BY_SOURCE` is total over the sources, so the fourth one somebody
      // composes does not compile until its meaning is written down.
      ending =
        state.observed ??
        attributeEnding(options.livenessSignal, deadline.signal, disconnect.signal)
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
      // D2-I3(c1). INSIDE the `finally`, which is the second half of this location.
      // It used to sit after the block, so every way out of `run` that was not a clean
      // return emitted nothing at all: a throw from the header flush, the ready frame
      // or the subscribe is exactly the outage an operator would chase, and it was the
      // one case the session counter could not see.
      //
      // Nothing that can throw is added here, which is a condition of the move rather
      // than a remark: `#emit` is fire-and-forget behind its own `.catch`, and the
      // resolution above reads three `.aborted` getters. A metric sink that throws
      // inside this `finally` would replace an in-flight exception with its own, which
      // is R12 arriving in a new file, and it is why the AUDIT row does not move here.
      for (const metric of EMISSION_BY_ENDING[ending]) this.#emit(tenantId, metric)
    }

    return { outcome: ending, deliveredRev: state.deliveredRev }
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

/**
 * Race a store command against a deadline, and call the loser off.
 *
 * Built on {@link deadlineAfter} rather than on a bare `setTimeout`, which is the half
 * worth stating: a race that leaves its timer armed arms one pending timer per command,
 * and the tick issues two per heartbeat for the life of the stream. That is the leak the
 * expiry timer above was fixed for, arriving once per tick instead of once per stream.
 *
 * It REJECTS rather than resolving a sentinel, so both callers keep the shape they
 * already had: the read's `catch` turns it into the read failure it is, and the lease
 * refresh's `catch` swallows it exactly as it swallows a refusal. A third state would
 * have meant two new branches for a condition both callers already handle.
 */
async function withDeadline<T>(work: Promise<T>, ms: number): Promise<T> {
  const deadline = deadlineAfter(ms)
  try {
    return await Promise.race([
      work,
      deadline.reached.then<never>(() => {
        throw new Error(`the companion store did not answer within ${ms}ms`)
      }),
    ])
  } finally {
    deadline.cancel()
  }
}

function waitFor(signal: AbortSignal | undefined): Promise<void> {
  if (signal === undefined) return new Promise<void>(() => {})
  if (signal.aborted) return Promise.resolve()
  return new Promise<void>((resolve) => {
    signal.addEventListener('abort', () => resolve(), { once: true })
  })
}
