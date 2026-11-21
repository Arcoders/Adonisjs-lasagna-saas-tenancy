import { AI_COMPANION_SUBSCRIBE_TIMEOUT_MS } from '../config/constants.js'
import type { CompanionRedis } from '../runtime/redis_seam.js'

/**
 * The one place in this package that subscribes to Redis, and the reason it is a
 * place rather than a line inside the stream runner.
 *
 * A companion stream wants to hear about one session. The obvious implementation is
 * a subscriber per stream, and it is how this class of feature takes a Redis down:
 * ioredis puts a connection into subscriber mode, so N live streams would be N
 * sockets. The framework's connection already multiplexes one subscriber connection
 * across every channel, which is the right shape, and this service exists to use it
 * SAFELY rather than to replace it.
 *
 * Safely, because `AbstractConnection.subscribe(channel, handler)` returns void and
 * registers the handler inside the `.then()` of the round trip. Two consequences,
 * both reachable on the normal weather for this feature, which is a phone on a
 * tunnel and a desktop that reloads:
 *
 * A stream that ends before its SUBSCRIBE lands would call `unsubscribe(channel,
 * handler)` first. The handler is not in the framework's map yet, so the branch that
 * protects a shared channel does not fire, a real UNSUBSCRIBE goes out, and then the
 * late `.then()` inserts the handler into the map anyway — an entry that claims a
 * listener Redis will never feed, and that no later release will ever remove. Worse,
 * the next stream on that channel makes the set size two, so ITS release finds a
 * non-empty set and returns without unsubscribing: the pod stays subscribed forever
 * and keeps receiving a channel nobody is listening to.
 *
 * So this service holds the refcount itself, keeps exactly ONE stable handler
 * identity per channel for the framework to see, and sequences every subscribe and
 * unsubscribe for a channel through a promise chain, so a release can never overtake
 * an unlanded subscribe. Fifty streams opened and closed return the channel count to
 * zero, which is the assertion this shape exists to be able to pass.
 */

/** What a listener is told: the raw published message, for its own parser to judge. */
export type CompanionBusListener = (message: string) => void

/** What the bus reports about itself, so a detached subscriber is visible rather than slow. */
export type CompanionBusOutcome = 'subscribed' | 'lost' | 'reconciled'

export interface AiCompanionBusDeps {
  /**
   * The host's pub/sub CONNECTION, injected as a seam and branded.
   *
   * Branded rather than merely typed, because the manager satisfies every command this
   * bus issues and silently drops `subscribe`'s third argument. See {@link companionPubSub}.
   */
  readonly redis: () => Promise<CompanionRedis>
  /** Per-tenant counters, so bus state is scraped from every pod rather than asked of one. */
  readonly emitMetric?: ((tenantId: string, outcome: CompanionBusOutcome) => void) | undefined
}

/** One live attachment. Releasing is synchronous, idempotent, and cannot throw. */
export interface CompanionBusAttachment {
  /**
   * Detach this listener. The stream is deaf the instant this returns, whatever the
   * connection does afterwards: the listener is removed from the fan-out set first,
   * and only then is the real UNSUBSCRIBE queued behind whatever else this channel
   * has outstanding.
   */
  release(): void
}

/** One channel's state: who is listening, and the tail of its command sequence. */
interface ChannelState {
  readonly listeners: Set<CompanionBusListener>
  /** The single function the framework ever sees for this channel. */
  readonly fanOut: CompanionBusListener
  /** Serializes subscribe/unsubscribe so a release cannot overtake an unlanded subscribe. */
  sequence: Promise<void>
  /** Whether the last SUBSCRIBE for this channel was observed to land. */
  attached: boolean
}

export default class AiCompanionBus {
  readonly #deps: AiCompanionBusDeps
  readonly #channels = new Map<string, ChannelState>()

  constructor(deps: AiCompanionBusDeps) {
    this.#deps = deps
  }

  /** Live channels this process holds. Read by specs and by the bus metric. */
  get channelCount(): number {
    return this.#channels.size
  }

  /**
   * Listen to one session's channel.
   *
   * Returns as soon as the listener is registered locally. It does NOT wait for
   * Redis to confirm the subscription: correctness never depends on the channel,
   * because the caller reconciles from the record on its own heartbeat, so a caller
   * that waited would hold a request open on a round trip whose failure is already
   * survivable. The wait for confirmation happens inside the channel's command
   * sequence, where it is needed to order a later unsubscribe, and the `lost`
   * counter is what makes a subscription that never landed visible.
   */
  async attach(options: {
    readonly channel: string
    readonly tenantId: string
    readonly listener: CompanionBusListener
  }): Promise<CompanionBusAttachment> {
    const { channel, tenantId, listener } = options
    let state = this.#channels.get(channel)
    if (!state) {
      const listeners = new Set<CompanionBusListener>()
      state = {
        listeners,
        // ONE identity, captured once and reused for the life of the channel. The
        // framework's map is keyed by function identity, so handing it a fresh
        // closure per stream is what lets its bookkeeping and ours drift apart.
        fanOut: (message: string) => {
          for (const each of listeners) each(message)
        },
        sequence: Promise.resolve(),
        attached: false,
      }
      this.#channels.set(channel, state)
    }
    state.listeners.add(listener)

    const opened = state
    if (opened.listeners.size === 1) {
      opened.sequence = opened.sequence
        .then(async () => {
          // Re-check under the sequence: a release may have run between the decision
          // above and this turn, and subscribing to a channel nobody wants is exactly
          // the leak this class exists to prevent.
          if (opened.listeners.size === 0) return
          const redis = await this.#deps.redis()
          // The step resolves when the subscription LANDS, not when it is issued, and
          // that is the whole fix. The framework registers its handler inside the
          // round trip's own continuation, so an UNSUBSCRIBE chained behind a merely
          // ISSUED subscribe still runs first: it finds nothing to remove, the late
          // continuation inserts the handler afterwards, and the channel is subscribed
          // forever with nobody listening. Ordering the two means waiting for the
          // landing here, bounded so a round trip that never reports cannot wedge
          // every later subscribe on this channel.
          await new Promise<void>((resolve) => {
            let settled = false
            const done = (attached: boolean, outcome: CompanionBusOutcome | null) => {
              if (settled) return
              settled = true
              opened.attached = attached
              if (outcome) this.#metric(tenantId, outcome)
              resolve()
            }
            const timer = setTimeout(() => done(false, 'lost'), AI_COMPANION_SUBSCRIBE_TIMEOUT_MS)
            if (typeof timer.unref === 'function') timer.unref()
            redis.subscribe(channel, opened.fanOut, {
              onSubscription: () => {
                clearTimeout(timer)
                done(true, 'subscribed')
              },
              onError: () => {
                clearTimeout(timer)
                done(false, 'lost')
              },
            })
          })
        })
        .catch(() => {
          // A subscribe that could not even be issued is a latency problem, not a
          // correctness one: the caller's reconcile read still delivers. Counting it
          // is what makes a pod that has silently stopped hearing anything visible.
          opened.attached = false
          this.#metric(tenantId, 'lost')
        })
    }

    let released = false
    return {
      release: () => {
        if (released) return
        released = true
        // Deaf first. Everything after this line is bookkeeping the stream no longer
        // depends on, which is what lets the whole method be non-throwing.
        opened.listeners.delete(listener)
        if (opened.listeners.size > 0) return
        // The channel entry stays until the sequenced cleanup removes it, and that is
        // load-bearing rather than laziness. Deleting it here would let the next
        // attach build a state with a FRESH sequence, so its SUBSCRIBE would not be
        // chained behind this UNSUBSCRIBE — and a reconnect fast enough to overlap
        // its own teardown would end up subscribed in our map and unsubscribed in
        // Redis. One chain per channel name, for as long as that channel has work.
        opened.sequence = opened.sequence
          .then(async () => {
            // A stream may have re-attached while this waited its turn, in which case
            // there is nothing to tear down and the entry stays.
            if (opened.listeners.size > 0) return
            const redis = await this.#deps.redis()
            await redis.unsubscribe(channel, opened.fanOut)
            opened.attached = false
            if (this.#channels.get(channel) === opened && opened.listeners.size === 0) {
              this.#channels.delete(channel)
            }
          })
          .catch(() => {
            // Fail-open by construction: the listener set is already empty, so the
            // fan-out is inert whatever the connection believes, and the framework
            // drops its own subscriptions on reconnect anyway. The entry is still
            // removed, or the channel would never be re-subscribed.
            if (this.#channels.get(channel) === opened && opened.listeners.size === 0) {
              this.#channels.delete(channel)
            }
          })
      },
    }
  }

  /** Publish one message. The caller decides what a failure means; this only sends. */
  async publish(options: { readonly channel: string; readonly message: string }): Promise<void> {
    const redis = await this.#deps.redis()
    await redis.publish(options.channel, options.message)
  }

  /**
   * Count a payload the reconcile read delivered because pub/sub did not.
   *
   * The signal that a subscriber has quietly detached, and it is a counter rather
   * than a doctor check on purpose: `tenant:doctor` runs in an ace process whose bus
   * has never subscribed to anything, so a check asking "is this process attached"
   * is structurally green there while every serving pod is degraded. Every pod is
   * scraped; no pod's bus is reachable from a CLI.
   */
  reconciled(tenantId: string): void {
    this.#metric(tenantId, 'reconciled')
  }

  /** Whether this process believes it is attached to a channel. For specs and the metric. */
  attached(channel: string): boolean {
    return this.#channels.get(channel)?.attached === true
  }

  /** Await whatever this channel has outstanding. Specs only; nothing on the request path waits. */
  async settled(channel: string): Promise<void> {
    await this.#channels.get(channel)?.sequence.catch(() => {})
  }

  #metric(tenantId: string, outcome: CompanionBusOutcome): void {
    this.#deps.emitMetric?.(tenantId, outcome)
  }
}
