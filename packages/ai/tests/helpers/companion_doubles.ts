import type { HttpContext } from '@adonisjs/core/http'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'
import { completedValue, fakeExtensionRun } from './extension_run.js'
import AiCompanionController from '../../src/companion/ai_companion_controller.js'
import CompanionStreamRunner from '../../src/companion/companion_stream.js'
import AiCompanionSessionStore from '../../src/companion/companion_session.js'
import AiCompanionLimiter from '../../src/companion/companion_limiter.js'
import AiCompanionBus from '../../src/companion/companion_bus.js'
import TenantLivenessWatcher from '../../src/access/tenant_liveness_watcher.js'
import AiRateLimiter, { resolveAiRateLimitPolicies } from '../../src/cost/ai_rate_limiter.js'
import type { AiCompanionAuditEvent, AiCompanionAuditSink } from '../../src/audit/audit_seam.js'
import { companionPubSub, type AiRedisCompanion } from '../../src/runtime/redis_seam.js'
import type { AiConfig } from '../../src/config/define_config.js'
import {
  companionUserMac,
  deriveAiCompanionMacKey,
  mintCompanionStreamId,
} from '../../src/companion/companion_token.js'
import { aiCompanionBusMetric } from '../../src/config/constants.js'
import type { CompanionLease } from '../../src/companion/companion_lease.js'
import { fakeHttpContext } from './fake_http_context.js'

/**
 * The doubles the companion specs share.
 *
 * One Redis fake rather than one per spec, because the companion flow spans four key
 * families and a channel, and a per-spec double that models three of them is how a
 * spec ends up asserting against a store that cannot express the bug. This one has
 * real expiry, a DEL that returns a removed COUNT (the single-use fence depends on
 * that number, not on a boolean), a sorted set with real scores, and a pub/sub pair
 * whose subscribe lands asynchronously the way the framework's does.
 *
 * It also honours `SET ... XX`, and that one is load-bearing rather than completeness
 * for its own sake. A fake that ignored `XX` would happily create the key a real
 * Redis would refuse to, so the write that must not resurrect an erased session would
 * pass here and resurrect it in production.
 *
 * `unlink` is deliberately ABSENT. The sweep feature-detects it and falls back to
 * `del`, so leaving it off is what keeps the fallback path exercised rather than
 * assumed.
 */

/** A Map-backed `AiRedisCompanion`, with a clock the spec drives. */
export class FakeCompanionRedis {
  readonly values = new Map<string, string>()
  readonly expiries = new Map<string, number>()
  readonly sets = new Map<string, Map<string, number>>()
  readonly published: { channel: string; message: string }[] = []
  readonly handlers = new Map<string, Set<(message: string) => void>>()
  /**
   * Every key-taking command, in order.
   *
   * It is here so a spec can say "this request never reached the store" rather than
   * "this request was refused". Those are different claims, and only the first one
   * can tell a bound that runs BEFORE any work from one that runs after: both answer
   * the same status, so a spec reading only the status passes either way.
   */
  readonly commands: string[] = []
  now = 1_000_000
  /** Flip to make every command throw, which is what an outage looks like from here. */
  down = false

  #guard(): void {
    if (this.down) throw new Error('companion redis is down')
  }

  #reap(): void {
    for (const [key, deadline] of this.expiries) {
      if (deadline <= this.now) {
        this.expiries.delete(key)
        this.values.delete(key)
        this.sets.delete(key)
      }
    }
  }

  async get(key: string): Promise<string | null> {
    this.#guard()
    this.commands.push(`get:${key}`)
    this.#reap()
    return this.values.get(key) ?? null
  }

  async set(key: string, value: string, ...args: Array<string | number>): Promise<'OK' | null> {
    this.#guard()
    this.commands.push(`set:${key}`)
    this.#reap()
    if (args.includes('NX') && this.values.has(key)) return null
    // Update-only. A real Redis refuses this when the key is gone, and the companion
    // payload write depends on that refusal to avoid re-creating an erased session.
    if (args.includes('XX') && !this.values.has(key)) return null
    this.values.set(key, value)
    const px = args.indexOf('PX')
    if (px >= 0) this.expiries.set(key, this.now + Number(args[px + 1]))
    return 'OK'
  }

  async del(...keys: string[]): Promise<number> {
    this.#guard()
    this.commands.push(`del:${keys.join(',')}`)
    this.#reap()
    let removed = 0
    for (const key of keys) {
      // A lease is a sorted set, so a purge that only looked at the string map would
      // report deleting it and leave it sitting there.
      if (this.values.delete(key) || this.sets.delete(key)) removed += 1
      this.expiries.delete(key)
    }
    return removed
  }

  async mget(...keys: string[]): Promise<Array<string | null>> {
    this.#guard()
    this.commands.push(`mget:${keys.join(',')}`)
    this.#reap()
    return keys.map((key) => this.values.get(key) ?? null)
  }

  /**
   * One-shot SCAN: every match in a single page, cursor straight back to `'0'`.
   *
   * A paging fake would be a better imitation and a worse test. What the sweep has to
   * get right is the cursor loop and the prefix arithmetic, and a spec that wants to
   * pin either of those should say so with a double built for it rather than rely on
   * this one happening to page.
   */
  async scan(
    cursor: string | number,
    _matchToken: 'MATCH',
    pattern: string,
    _countToken: 'COUNT',
    _count: number
  ): Promise<[cursor: string, elements: string[]]> {
    this.#guard()
    this.commands.push(`scan:${pattern}`)
    this.#reap()
    if (String(cursor) !== '0') return ['0', []]
    const matcher = globToRegExp(pattern)
    const keys = [...this.values.keys(), ...this.sets.keys()].filter((key) => matcher.test(key))
    return ['0', [...new Set(keys)]]
  }

  async zrem(key: string, ...members: string[]): Promise<number> {
    this.#guard()
    const set = this.sets.get(key)
    if (!set) return 0
    let removed = 0
    for (const member of members) {
      if (set.delete(member)) removed += 1
    }
    return removed
  }

  pipeline(): FakeCompanionPipeline {
    return new FakeCompanionPipeline(this)
  }

  async publish(channel: string, message: string): Promise<number> {
    this.#guard()
    this.published.push({ channel, message })
    for (const handler of this.handlers.get(channel) ?? []) handler(message)
    return 1
  }

  /**
   * TWO arguments, because that is what `RedisManager.subscribe` takes.
   *
   * This double used to take three and call `options?.onSubscription?.(set.size)`, so every unit
   * bus spec observed a `subscribed` outcome production could not produce and the unit tier was
   * structurally incapable of exhibiting P6's class. The manager's real signature is
   * `subscribe(channel, handler): void`; the landing callbacks live on the CONNECTION, which is
   * what {@link FakeCompanionRedis.connection} returns and what `companionPubSub` hops to.
   *
   * Keeping the arity honest is the whole point: a two-parameter function is assignable to the
   * seam's three-parameter signature, so the compiler cannot tell these two objects apart and the
   * only thing that can is a double that models both.
   */
  subscribe(channel: string, handler: (message: string) => void): void {
    // Landing on a later turn, exactly as the framework's connection does: it
    // registers its handler inside the round trip's continuation, which is the race
    // the bus above this seam exists to sequence.
    queueMicrotask(() => {
      this.#register(channel, handler)
    })
  }

  /**
   * The `.connection()` hop, and the only object here whose `subscribe` reports a landing.
   *
   * It shares this instance's handler map, so a message published through the manager reaches a
   * listener subscribed through the connection, which is what the real pair does: one subscriber
   * connection multiplexed behind a manager that forwards.
   */
  connection(): FakeCompanionConnection {
    return new FakeCompanionConnection(this)
  }

  /** Add a handler to a channel's fan-out set and answer the set's new size. */
  #register(channel: string, handler: (message: string) => void): number {
    let set = this.handlers.get(channel)
    if (!set) {
      set = new Set()
      this.handlers.set(channel, set)
    }
    set.add(handler)
    return set.size
  }

  /** Reached only through {@link FakeCompanionConnection}, which is the point of the split. */
  registerFromConnection(channel: string, handler: (message: string) => void): number {
    return this.#register(channel, handler)
  }

  /**
   * ONE argument on the manager, which is the same split as `subscribe` one method down.
   *
   * `RedisManager.unsubscribe(channel)` drops every handler for the channel;
   * `AbstractConnection.unsubscribe(channel, handler?)` can drop one. The bus passes a handler and
   * the manager ignored it, which is harmless there only because the bus keeps exactly one handler
   * per channel, so the two instructions coincide. Modelled rather than smoothed over, because the
   * second handler on a channel is the day they stop coinciding.
   */
  async unsubscribe(channel: string): Promise<unknown> {
    const set = this.handlers.get(channel)
    if (!set) return 0
    set.clear()
    this.handlers.delete(channel)
    return 1
  }

  /** How many members a lease set holds right now, expired ones included. */
  cardOf(key: string): number {
    return this.sets.get(key)?.size ?? 0
  }

  ttlOf(key: string): number | undefined {
    const deadline = this.expiries.get(key)
    return deadline === undefined ? undefined : deadline - this.now
  }
}

/**
 * What `.connection()` answers: the object whose `subscribe` reports its landing.
 *
 * It exists so the unit tier can tell the manager from the connection, which until P6 it could
 * not: the double offered the three-argument form on the manager itself, so every bus spec saw a
 * `subscribed` outcome production was incapable of producing, and the defect P6 repairs had no
 * runnable witness anywhere in the package. It delegates every command to the manager, because a
 * connection and its manager read the same keyspace, and it carries ONLY the pub/sub pair, because
 * that is the whole difference between them.
 */
export class FakeCompanionConnection {
  constructor(private readonly manager: FakeCompanionRedis) {}

  // Every command delegates, because a connection and its manager read one keyspace and the bus
  // publishes through the object it was branded from. Written out rather than proxied: the point of
  // this class is that exactly TWO methods differ from the manager's, and a reader should be able
  // to see which two.
  get(key: string): Promise<string | null> {
    return this.manager.get(key)
  }

  set(key: string, value: string, px: 'PX', ttlMs: number): Promise<'OK'>
  set(key: string, value: string, px: 'PX', ttlMs: number, nx: 'NX'): Promise<'OK' | null>
  set(key: string, value: string, px: 'PX', ttlMs: number, xx: 'XX'): Promise<'OK' | null>
  set(
    key: string,
    value: string,
    px: 'PX',
    ttlMs: number,
    mode?: 'NX' | 'XX'
  ): Promise<'OK' | null> {
    return mode === undefined
      ? this.manager.set(key, value, px, ttlMs)
      : mode === 'NX'
        ? this.manager.set(key, value, px, ttlMs, 'NX')
        : this.manager.set(key, value, px, ttlMs, 'XX')
  }

  zrem(key: string, ...members: string[]): Promise<number> {
    return this.manager.zrem(key, ...members)
  }

  pipeline(): FakeCompanionPipeline {
    return this.manager.pipeline()
  }

  publish(channel: string, message: string): Promise<number> {
    return this.manager.publish(channel, message)
  }

  scan(
    cursor: string | number,
    matchToken: 'MATCH',
    pattern: string,
    countToken: 'COUNT',
    count: number
  ): Promise<[cursor: string, elements: string[]]> {
    return this.manager.scan(cursor, matchToken, pattern, countToken, count)
  }

  del(...keys: string[]): Promise<number> {
    return this.manager.del(...keys)
  }

  mget(...keys: string[]): Promise<Array<string | null>> {
    return this.manager.mget(...keys)
  }

  /** The THREE-argument form, with both callbacks required, matching `PubSubOptions`. */
  subscribe(
    channel: string,
    handler: (message: string) => void,
    options?: { onSubscription(count: number): void; onError(error: unknown): void }
  ): void {
    // The landing is a later turn here too: the framework registers inside the round trip's own
    // continuation, which is the race the bus sequences rather than wishes away.
    queueMicrotask(() => {
      const size = this.manager.registerFromConnection(channel, handler)
      options?.onSubscription(size)
    })
  }

  /** TWO arguments, so a caller can drop one handler rather than the channel. */
  async unsubscribe(channel: string, handler?: (message: string) => void): Promise<unknown> {
    const set = this.manager.handlers.get(channel)
    if (!set) return 0
    if (handler) set.delete(handler)
    else set.clear()
    if (set.size === 0) this.manager.handlers.delete(channel)
    return 1
  }
}

/** Redis glob to RegExp: `*` and `?` are wildcards, everything else is literal. */
function globToRegExp(pattern: string): RegExp {
  const body = [...pattern]
    .map((ch) => (ch === '*' ? '.*' : ch === '?' ? '.' : ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
    .join('')
  return new RegExp(`^${body}$`)
}

/** The four-command sorted-set pipeline the lease issues, resolving the way ioredis does. */
export class FakeCompanionPipeline {
  readonly #ops: Array<() => [Error | null, unknown]> = []
  constructor(private readonly redis: FakeCompanionRedis) {}

  #set(key: string): Map<string, number> {
    let set = this.redis.sets.get(key)
    if (!set) {
      set = new Map()
      this.redis.sets.set(key, set)
    }
    return set
  }

  zremrangebyscore(key: string, _min: string | number, max: string | number): this {
    this.#ops.push(() => {
      const set = this.#set(key)
      for (const [member, score] of [...set]) {
        if (score <= Number(max)) set.delete(member)
      }
      return [null, 1]
    })
    return this
  }

  zadd(key: string, score: string | number, member: string): this {
    this.#ops.push(() => {
      this.#set(key).set(member, Number(score))
      return [null, 1]
    })
    return this
  }

  zcard(key: string): this {
    this.#ops.push(() => [null, this.#set(key).size])
    return this
  }

  pexpire(key: string, milliseconds: number): this {
    this.#ops.push(() => {
      this.redis.expiries.set(key, this.redis.now + milliseconds)
      return [null, 1]
    })
    return this
  }

  async exec(): Promise<Array<[Error | null, unknown]> | null> {
    if (this.redis.down) {
      // ioredis RESOLVES on a backend fault and reports per-command tuples rather
      // than rejecting, which is the shape the limiter has to read by hand.
      return this.#ops.map(() => [new Error('companion redis is down'), null])
    }
    return this.#ops.map((op) => op())
  }
}

/** Every audit row a spec's controller wrote, in order. */
export class RecordingCompanionAudit implements AiCompanionAuditSink {
  readonly rows: AiCompanionAuditEvent[] = []
  append(event: AiCompanionAuditEvent): void {
    this.rows.push(event)
  }
}

export const COMPANION_TENANT = { id: 'tenant-1' } as unknown as TenantModelContract
/** Any 32+ character string works; the MAC derivation only needs bytes. */
export const COMPANION_APP_KEY = 'companion-matrix-app-key-000000000!'

/** The smallest config that lets the companion routes run: enabled, and a gate acknowledged. */
export function companionConfig(overrides: Partial<AiConfig> = {}): AiConfig {
  return {
    acknowledgeNoMembershipGate: true,
    resolvePrincipal: () => 'person-1',
    companion: { enabled: true, acknowledgeNoCompanionGate: true },
    ...overrides,
  } as AiConfig
}

export interface CompanionHarness {
  controller: AiCompanionController
  redis: FakeCompanionRedis
  store: AiCompanionSessionStore
  limiter: AiCompanionLimiter
  bus: AiCompanionBus
  audit: RecordingCompanionAudit
  metrics: { tenantId: string; name: string; value: number }[]
}

/**
 * A controller wired to the real store, limiter, bus and runner over one fake Redis.
 *
 * Real collaborators on purpose. A spec that hands the controller a stubbed store
 * proves what the controller SAYS, never what the store does with it, and this is a
 * flow whose whole security argument lives in the interaction between the two: the
 * burn is a removed count, the cap is a sorted set, and the delivery is a record read.
 */
export function companionHarness(
  options: {
    config?: AiConfig
    redis?: FakeCompanionRedis
    appKey?: string | undefined
    runExtensionThrows?: boolean
    rateLimiter?: AiRateLimiter
  } = {}
): CompanionHarness {
  const redis = options.redis ?? new FakeCompanionRedis()
  const connect = async () => redis as unknown as AiRedisCompanion
  const metrics: { tenantId: string; name: string; value: number }[] = []
  const emitMetric = (tenantId: string, name: string, value: number) => {
    metrics.push({ tenantId, name, value })
  }

  // The bus reaches its Redis through the MINT, over the fake MANAGER, so the test tier takes
  // the same two steps production does: `companionPubSub` calls `.connection()` and brands what
  // comes back. Handing the bus `connect` directly no longer compiles, which is the brand
  // working, and handing the mint the fake is what makes the hop real here rather than a wrapper
  // written to satisfy a signature: the fake's own `subscribe` is the manager's two-argument form
  // and reports no landing, so a bus bound to it would see `lost` on every subscription, exactly
  // as production did.
  const busConnect = async () => companionPubSub(redis)

  const store = new AiCompanionSessionStore({ redis: connect, now: () => redis.now })
  const limiter = new AiCompanionLimiter({ redis: connect, now: () => redis.now })
  // WIRED THE WAY PRODUCTION WIRES IT, which it was not: the bus was built with no
  // `emitMetric` at all, so every bus outcome this feature counts (`subscribed`, `lost`,
  // `reconciled`) went nowhere in the unit tier and no spec could assert one. C7 (D2-I8) needed
  // the `reconciled` counter, and a harness whose collaborator is deaf is a harness no case about
  // that counter can be written against. The name is built here exactly as `AiProvider.register`
  // builds it, so the spec reads the series an operator would.
  const bus = new AiCompanionBus({
    redis: busConnect,
    emitMetric: (tenantId, outcome) => emitMetric(tenantId, aiCompanionBusMetric(outcome), 1),
  })
  const audit = new RecordingCompanionAudit()

  const controller = new AiCompanionController({
    store,
    bus,
    limiter,
    runner: new CompanionStreamRunner({ sessions: store, bus, emitMetric, now: () => redis.now }),
    liveness: new TenantLivenessWatcher(),
    config: options.config ?? companionConfig(),
    appKey: 'appKey' in options ? options.appKey : COMPANION_APP_KEY,
    audit,
    // REQUIRED SINCE P1, so the harness supplies one rather than spreading it conditionally. The
    // default is built from the harness's own config through the production resolver, which is the
    // point: a hand-written policy record here could disagree with what a real deployment gets, and
    // the bound under test is the one `resolveAiRateLimitPolicies` computes from
    // `companion.handoffPerMinute` and `companion.handoffPerTenantPerMinute`. Its consumer answers
    // a count of 1 for every key, so the default harness never trips a limit and every existing
    // case behaves as it did when the dep was absent.
    rateLimiter:
      options.rateLimiter ??
      new AiRateLimiter({
        consume: async () => ({ count: 1 }),
        policies: resolveAiRateLimitPolicies(options.config ?? companionConfig()),
      }),
    runExtension: async (fn) => {
      if (options.runExtensionThrows) throw new Error('the host hook ran past its deadline')
      return completedValue(await fn(fakeExtensionRun(new AbortController().signal)))
    },
    emitMetric,
  })

  return { controller, redis, store, limiter, bus, audit, metrics }
}

/** A request for the phone's handoff: two headers and a base64 body. */
export function handoffContext(options: {
  token?: string | undefined
  sessionId?: string | undefined
  data?: string | undefined
  contentType?: string | undefined
  tenant?: TenantModelContract | null
}): ReturnType<typeof fakeHttpContext> {
  const headers: Record<string, string> = {
    'content-type': options.contentType ?? 'application/json',
  }
  if (options.token !== undefined) headers['x-ai-companion-token'] = options.token
  if (options.sessionId !== undefined) headers['x-ai-companion-session'] = options.sessionId
  return fakeHttpContext({
    tenant: options.tenant === undefined ? COMPANION_TENANT : options.tenant,
    headers,
    body: options.data === undefined ? {} : { data: options.data },
  })
}

/** A request for the desktop's attach, opening a session or resuming one. */
export function attachContext(
  options: { handle?: string; lastEventId?: string; tenant?: TenantModelContract | null } = {}
): ReturnType<typeof fakeHttpContext> {
  const headers: Record<string, string> = {}
  if (options.lastEventId !== undefined) headers['last-event-id'] = options.lastEventId
  return fakeHttpContext({
    tenant: options.tenant === undefined ? COMPANION_TENANT : options.tenant,
    headers,
    body: options.handle === undefined ? {} : { handle: options.handle },
  })
}

/** Base64 of a one-pixel PNG. Real leading bytes, so the signature match is real. */
export const PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='

/** Base64 of bytes that match no signature this package knows. */
export const NOT_AN_IMAGE_BASE64 = Buffer.from('this is plain text, not an image').toString(
  'base64'
)

/**
 * Run an attach and hang up once the ready frame is actually on the socket.
 *
 * Waiting for the FRAME rather than for a fixed number of turns is what makes this
 * deterministic. The disconnect listener is registered inside the runner, which is
 * several awaits past the start of `attach` (the session write and the lease
 * acquisition are both round trips), so a hangup fired on a turn count races that
 * registration: too early and the close event lands before anything is listening,
 * the composed signal never aborts, and the spec hangs until the runner's timeout
 * rather than failing on what it meant to assert.
 */
export async function attachAndHangUp(
  harness: CompanionHarness,
  fake: ReturnType<typeof fakeHttpContext>
): Promise<void> {
  const running = harness.controller.attach(fake.ctx as HttpContext)
  const opened = await waitUntil(
    () => fake.res.output.includes('event: ready') || fake.responseFacade.sends > 0
  )
  // A refusal answers with a status instead of a stream, and there is nothing to
  // hang up on. Awaiting the handler is the whole assertion in that case.
  if (opened && fake.responseFacade.sends === 0) fake.rawRequest.emitClose()
  await running
}

/** Yield until the predicate holds, or give up. Returns whether it held. */
export async function waitUntil(predicate: () => boolean, turns = 200): Promise<boolean> {
  for (let i = 0; i < turns; i++) {
    if (predicate()) return true
    await new Promise<void>((resolve) => setImmediate(resolve))
  }
  return predicate()
}

/** Let every queued microtask and the fake's deferred subscribe run. */
export async function settleTurns(times = 8): Promise<void> {
  for (let i = 0; i < times; i++) {
    await new Promise<void>((resolve) => setImmediate(resolve))
  }
}

/** The three identifiers a `ready` frame hands the desktop. */
export interface OpenedCompanion {
  readonly sessionId: string
  readonly handle: string
  readonly token: string
}

/** Every SSE frame written to a fake response, as `{ event, data }`. */
export function sseFrames(output: string): { event: string; data: string }[] {
  const frames: { event: string; data: string }[] = []
  for (const block of output.split('\n\n')) {
    const event = /^event: (.+)$/m.exec(block)
    if (!event) continue
    const data = [...block.matchAll(/^data: (.*)$/gm)].map((m) => m[1]).join('\n')
    frames.push({ event: event[1]!, data })
  }
  return frames
}

/**
 * Open a real session by running an attach to its ready frame, then hanging up.
 *
 * The session outlives the stream: it is a Redis record with its own TTL, and the
 * stream ending only gives the lease back. That is exactly the state a phone posts
 * into, so it is the right starting point for a handoff spec.
 */
export async function openCompanionSession(
  harness: CompanionHarness,
  options: { holdLease?: boolean } = {}
): Promise<OpenedCompanion> {
  const fake = attachContext()
  await attachAndHangUp(harness, fake)
  const ready = sseFrames(fake.res.output).find((frame) => frame.event === 'ready')
  if (!ready) throw new Error('the attach wrote no ready frame; the harness is not wired')
  const opened = JSON.parse(ready.data) as OpenedCompanion

  if (options.holdLease) {
    // A second tab of the SAME principal, still live. The lease set is keyed on the
    // user MAC, so this is what fills a slot without holding a promise open for the
    // rest of the spec.
    const macKey = deriveAiCompanionMacKey(COMPANION_APP_KEY)
    await harness.limiter.acquire({
      tenantId: COMPANION_TENANT.id,
      userMac: companionUserMac(macKey, COMPANION_TENANT.id, 'person-1'),
      streamId: mintCompanionStreamId(),
      cap: 8,
      leaseTtlMs: 45_000,
    })
  }
  return opened
}

/**
 * A real lease over a real limiter, for a spec that writes a session record directly.
 *
 * `AiCompanionSessionStore.open` takes a `CompanionLease`, which is `14-companion.md`'s P3: the
 * write cannot precede the admission, because the value that proves the admission happened does
 * not exist until `acquire` has resolved. The brand key is a module-private `unique symbol`, so a
 * spec cannot type the object it used to not need at all.
 *
 * THIS HELPER IS AN ACQUIRE AND NOT A STAND-IN, which is the point rather than a cost. A fixture
 * that asserted a lease into existence would launder exactly the proof the signature asks for, and
 * a fake lease is the one thing that would make the four specs reading it pass while the mechanism
 * was gone. The cap is deliberately large: these specs are about what the store does with a
 * record, not about admission, and a cap of one would make them refuse each other.
 */
export async function companionLeaseFor(
  redis: () => Promise<AiRedisCompanion>,
  options: { readonly tenantId: string; readonly userMac: string }
): Promise<CompanionLease> {
  const admission = await new AiCompanionLimiter({ redis }).acquire({
    tenantId: options.tenantId,
    userMac: options.userMac,
    streamId: mintCompanionStreamId(),
    cap: 1_000,
    leaseTtlMs: 60_000,
  })
  if (!admission.ok) throw new Error('the harness limiter refused a lease at a cap of 1000')
  return admission.lease
}
