import type OpossumCircuitBreaker from 'opossum'
import { getConfig } from '../config.js'
import type { CircuitMetrics, CircuitState, TenantBreaker } from '../contracts/breaker.js'

/**
 * CTR-02's breaker adapter, and the ONLY file in this package that names `opossum`.
 *
 * `24-layout.md` section 3 describes `src/adapters/` as the only modules naming a third-party
 * package, and this is the first one that does. The tracer's adapter landed here naming none,
 * because the audit of 2026-09-14 replaced its library with a Node built-in, so the lazy `import()`
 * with a `.catch(() => null)` that CTR-02's statement asks for gets its first real subject here.
 *
 * THE IMPORT AT THE TOP IS `import type` AND THAT IS THE MECHANISM, not a style choice. A value
 * import would be a runtime edge to `opossum` in this module's body, which is exactly what the
 * contract exists to remove: a host without the peer installed would fail to load this file, and the
 * `.catch(() => null)` below would never run because the module would never evaluate. `import type`
 * is erased by the compiler, so what reaches the build is the dynamic import alone and the name
 * `opossum` survives only in a type position.
 *
 * WHAT HAPPENS WITHOUT THE PEER, which is section 4's `TenantBreaker` row and the half this wave had
 * to decide. That row reads "without the peer: the existing `markers`, fail-open", and argues that
 * "the fast-fail path is already independent of opossum, so the protection survives". Measured
 * against the carried body, the second half of that sentence was FALSE: the markers map is
 * independent as a thing to READ, and every marker in it was written by an opossum `'open'` event,
 * so a host without the library would have had a breaker that could never trip and would have paid a
 * probe per request against a dead database for ever. Fail-open is still the right posture, because
 * refusing the boot would make an optional peer a hard dependency and that is what CTR-01 is about,
 * so what changed is the mechanism rather than the posture: {@link fallbackCircuit} below trips on
 * its own. Decided by the user on 2026-11-10, with the alternative kept visible, which was to correct
 * section 4's reason downwards and let a library-less host run with no breaker at all.
 *
 * WHAT THE DEGRADED CIRCUIT DOES NOT HAVE, stated plainly because a degraded mode that claims parity
 * is worse than one that does not exist. It counts CONSECUTIVE failures and trips at
 * `volumeThreshold`, where opossum trips when `threshold` per cent of the calls in a rolling
 * `rollingCountTimeout` window failed. So `circuitBreaker.threshold` is not read in this mode, which
 * is the one config field that goes unread when the peer is absent, and a tenant whose database
 * fails intermittently trips later here than it would with the library. What is preserved is every
 * property a request on the HTTP path depends on: the probe's 5s ceiling, the trip, the fast-fail,
 * the half-open trial after `resetTimeout`, and the counters the scrape renders.
 */

/**
 * Ceiling on the `SELECT 1` probe before a timeout counts as a failure.
 *
 * This is the single value that decides how long a tenant request blocks on a dead database before
 * the breaker trips, so it overrides opossum's 10s default with a tighter bound. The degraded
 * circuit applies the same number through its own `Promise.race`, because a promise this package
 * hands to a middleware must have the same ceiling whether or not a library is installed.
 */
const PROBE_TIMEOUT_MS = 5_000

/** Key prefix for the persisted breaker state in Redis. */
const REDIS_KEY_PREFIX = 'cb:state:'

/**
 * TTL on the persisted breaker state. Bounds how long an OPEN state survives a process restart
 * before it self-heals through HALF_OPEN.
 */
const PERSISTED_STATE_TTL_SECONDS = 60 * 60

/** An opossum-shaped fast-fail error, so a caller's `isOpenRejection` classifies both modes alike. */
function openRejection(): Error {
  const err = new Error('Breaker is open') as Error & { code?: string }
  err.code = 'EOPENBREAKER'
  return err
}

/**
 * The slice of a circuit this service uses, which is what lets the degraded mode be a sibling rather
 * than a second service.
 *
 * It is deliberately smaller than opossum's class. The carried body reached `fire`, `opened`,
 * `halfOpen`, `stats`, `open`, `close`, `shutdown` and three `.on` subscriptions, and nothing else,
 * so this is that list with the subscriptions turned into one constructor argument. Narrowing it
 * here is also what makes the fallback honest: a member this interface does not have is a member the
 * degraded mode cannot be accused of faking.
 */
interface Circuit {
  fire(): Promise<void>
  readonly opened: boolean
  readonly halfOpen: boolean
  readonly counters: { failures: number; successes: number; fallbackCalls: number }
  open(): void
  close(): void
  shutdown(): void
}

/** What a circuit tells the service when it changes state, which is how a marker gets written. */
type TransitionHandler = (state: CircuitState) => void

/** The resolved `circuitBreaker` block, read once per circuit so one circuit sees one config. */
interface BreakerSettings {
  threshold: number
  resetTimeout: number
  rollingCountTimeout: number
  volumeThreshold: number
}

/**
 * The seams a spec injects, and the reason they are constructor arguments rather than `protected`
 * methods.
 *
 * The carried service exposed `now`, `getRedis` and `buildProbe` as `protected` and told a reader to
 * subclass it. That worked while the service was a class a spec could extend, and it stops working
 * the moment ABI-08 requires the thing a host imports to be a `const` annotated with an interface:
 * there is no subclass of a value. Injection also reaches one thing subclassing never could, which
 * is the whole point of this wave: `loadLibrary` is how a case enters the degraded mode on a machine
 * where `opossum` IS installed. Without it the `.catch(() => null)` path would be a control nobody
 * can run, which is the shape `00-foundation.md` asks every guard to be checked for.
 */
export interface BreakerSeams {
  /** Current epoch milliseconds. A case advances a fake clock across the fast-fail window. */
  now?: () => number
  /** The Redis manager, or null when nothing is bound. */
  getRedis?: () => Promise<any>
  /** The connectivity probe for one tenant. */
  buildProbe?: (tenantId: string) => () => Promise<void>
  /** Lucid's database service, or null when it cannot be imported in this process. */
  getDb?: () => Promise<Awaited<ReturnType<typeof lazyDb>>>
  /** Resolves opossum's constructor, or null when the peer is not installed. */
  loadLibrary?: () => Promise<typeof OpossumCircuitBreaker | null>
  /**
   * The probe ceiling, defaulting to {@link PROBE_TIMEOUT_MS}.
   *
   * It is a seam for one reason: the ceiling is five seconds, and a case that witnessed it by
   * waiting would add five seconds to every run. The const remains the only value production uses,
   * since nothing but a test passes this, which is the same footing the clock seam has.
   */
  probeTimeoutMs?: number
  /** The logger, or null when the app has not booted. */
  getLogger?: () => Promise<{
    warn: (...args: any[]) => void
    info: (...args: any[]) => void
  } | null>
}

const lazyRedis = () =>
  import('@adonisjs/redis/services/main').then((m) => m.default).catch(() => null)

const lazyDb = () => import('@adonisjs/lucid/services/db').then((m) => m.default).catch(() => null)

const lazyLogger = () =>
  import('@adonisjs/core/services/logger').then((m) => m.default).catch(() => null)

/**
 * The lazy import CTR-02's statement names, memoised so a process imports the library once.
 *
 * The memo holds the PROMISE and not its value, so two tenants whose first probe races each other
 * share one import rather than starting two. A rejected import resolves to null through the
 * `.catch`, and that null is memoised too: a missing peer does not become missing again later, and
 * retrying it per circuit would turn an absent package into a per-request module resolution.
 */
let libraryPromise: Promise<typeof OpossumCircuitBreaker | null> | null = null

function loadOpossum(): Promise<typeof OpossumCircuitBreaker | null> {
  libraryPromise ??= import('opossum').then((m) => m.default).catch(() => null)
  return libraryPromise
}

/** The real circuit, which is opossum's object with its events turned into one handler. */
function opossumCircuit(
  Library: typeof OpossumCircuitBreaker,
  probe: () => Promise<void>,
  settings: BreakerSettings,
  tenantId: string,
  probeTimeoutMs: number,
  onTransition: TransitionHandler
): Circuit {
  const breaker = new Library(probe, {
    timeout: probeTimeoutMs,
    errorThresholdPercentage: settings.threshold,
    resetTimeout: settings.resetTimeout,
    rollingCountTimeout: settings.rollingCountTimeout,
    volumeThreshold: settings.volumeThreshold,
    name: `tenant_${tenantId}`,
  })

  // The handler runs as the FIRST thing on each transition and does no awaiting of its own, so a
  // caller reading isOpen() straight after a .open() sees the new state. The carried body made the
  // same promise with a comment and kept it by putting the marker write above every await in three
  // async listeners; one synchronous handler is the same guarantee without the ordering argument.
  breaker.on('open', () => onTransition('OPEN'))
  breaker.on('close', () => onTransition('CLOSED'))
  breaker.on('halfOpen', () => onTransition('HALF_OPEN'))

  return {
    async fire(): Promise<void> {
      await breaker.fire()
    },
    get opened(): boolean {
      return breaker.opened
    },
    get halfOpen(): boolean {
      return breaker.halfOpen
    },
    get counters() {
      const stats = breaker.stats
      return {
        failures: stats.failures,
        successes: stats.successes,
        fallbackCalls: stats.fallbacks,
      }
    },
    open: () => breaker.open(),
    close: () => breaker.close(),
    shutdown: () => breaker.shutdown(),
  }
}

/**
 * The circuit a host without the peer gets, and the reason section 4's row is now true.
 *
 * It trips on CONSECUTIVE failures rather than on a percentage of a rolling window, which is the
 * degradation named in this module's own docblock. `volumeThreshold` is the count.
 *
 * IT CARRIED A CLAMP TO AT LEAST ONE AND THE CLAMP IS GONE, which its own mutant is what established.
 * `numeric_config_fields.ts` enforces `min: 0` on that field, so zero is a value a host may legally
 * configure, and the clamp was written against the claim that an unclamped zero would trip the
 * circuit before its first probe had run. That claim is FALSE: the comparison below sits in the
 * `catch`, after the increment, so `consecutiveFailures` is never less than one where it is read, and
 * `0` and `1` are the same threshold here. The mutant that removed the clamp therefore survived the
 * whole suite, which is the campaign earning its place, and what it found was dead code holding a
 * false reason rather than a missing case. Zero behaving as one is also what opossum does with it,
 * since there the percentage applies from the first call and one failure out of one call exceeds any
 * threshold under a hundred.
 */
function fallbackCircuit(
  probe: () => Promise<void>,
  settings: BreakerSettings,
  now: () => number,
  probeTimeoutMs: number,
  onTransition: TransitionHandler
): Circuit {
  const tripAt = settings.volumeThreshold
  let consecutiveFailures = 0
  let failures = 0
  let successes = 0
  let fallbackCalls = 0
  let openUntil: number | null = null
  let trialPending = false

  const closed = (): boolean => openUntil === null && !trialPending

  return {
    async fire(): Promise<void> {
      if (openUntil !== null) {
        if (now() < openUntil) {
          // Fast-fail without touching the probe, which is the behaviour the window exists for.
          fallbackCalls++
          throw openRejection()
        }
        // The window elapsed, so one trial probe goes through. This is opossum's HALF_OPEN and it is
        // announced as such, because the service clears its marker on that transition and a tenant
        // whose database came back must stop fail-failing before the trial can prove it.
        openUntil = null
        trialPending = true
        onTransition('HALF_OPEN')
      }

      let timer: ReturnType<typeof setTimeout> | undefined
      try {
        // The ceiling the real circuit gets from opossum's `timeout` option. Without it a dead
        // database would block the request for the driver's own connect timeout, and
        // PROBE_TIMEOUT_MS's docblock promises a bound that does not depend on a peer.
        await Promise.race([
          probe(),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error('Breaker probe timed out')), probeTimeoutMs)
            // The handle is unref()-ed for the reason `shutdown_handles.ts` records about this
            // service: it borrows the shared loop and must not be a handle the teardown drains.
            timer.unref?.()
          }),
        ])
        successes++
        consecutiveFailures = 0
        if (trialPending) {
          trialPending = false
          onTransition('CLOSED')
        }
        return
      } catch (err) {
        failures++
        consecutiveFailures++
        if (trialPending || consecutiveFailures >= tripAt) {
          // A failed trial re-opens immediately, which is opossum's own posture: one probe was let
          // through, it failed, and the tenant goes back to failing fast for another window.
          trialPending = false
          consecutiveFailures = 0
          openUntil = now() + settings.resetTimeout
          onTransition('OPEN')
        }
        throw err
      } finally {
        if (timer !== undefined) clearTimeout(timer)
      }
    },
    get opened(): boolean {
      return openUntil !== null && now() < openUntil
    },
    get halfOpen(): boolean {
      return trialPending
    },
    get counters() {
      return { failures, successes, fallbackCalls }
    },
    open(): void {
      if (closed()) {
        openUntil = now() + settings.resetTimeout
        onTransition('OPEN')
      }
    },
    close(): void {
      if (openUntil !== null || trialPending) {
        openUntil = null
        trialPending = false
        consecutiveFailures = 0
        onTransition('CLOSED')
      }
    },
    shutdown(): void {
      openUntil = null
      trialPending = false
    },
  }
}

/**
 * Sol's breaker, behind CTR-02's contract.
 *
 * THE MARKERS ARE THE CARRIED BODY'S OWN MECHANISM AND THEY ARE UNCHANGED IN SUBSTANCE. A marker is
 * an epoch-ms deadline per tenant, set the instant a circuit opens and cleared when it half-opens,
 * closes, is reset or destroyed, and it is what lets `isOpen` and `run` answer "is this
 * tenant tripped?" WITHOUT the heavy circuit object, so a fleet-wide outage can shed every circuit
 * under memory pressure while fast-fail survives. What this wave adds is that the degraded circuit
 * writes markers too, through the same handler, which is the whole of section 4's row.
 *
 * WHY CIRCUIT CREATION IS ASYNC AND THE READERS ARE NOT. `getCircuit` was synchronous and public,
 * and it returned opossum's class, which is the declaration this contract exists to remove. It is
 * `#circuitFor` now, it is private, and it awaits the library. Nothing outside the carried service
 * ever called it, measured on the tree before the change, so no importer pays for the `await`: the
 * only caller was `run`, which was already async. Every synchronous reader was already reading the
 * map and the markers rather than creating, so none of them became async.
 */
class OpossumBreaker implements TenantBreaker {
  readonly #circuits = new Map<string, Circuit>()
  readonly #markers = new Map<string, number>()
  readonly #now: () => number
  readonly #getRedis: () => Promise<any>
  readonly #getDb: () => Promise<Awaited<ReturnType<typeof lazyDb>>>
  readonly #buildProbe: (tenantId: string) => () => Promise<void>
  readonly #loadLibrary: () => Promise<typeof OpossumCircuitBreaker | null>
  readonly #probeTimeoutMs: number
  readonly #getLogger: () => Promise<{
    warn: (...args: any[]) => void
    info: (...args: any[]) => void
  } | null>

  constructor(seams: BreakerSeams = {}) {
    this.#now = seams.now ?? (() => Date.now())
    this.#getRedis = seams.getRedis ?? lazyRedis
    this.#getDb = seams.getDb ?? lazyDb
    this.#buildProbe = seams.buildProbe ?? ((tenantId) => this.#defaultProbe(tenantId))
    this.#loadLibrary = seams.loadLibrary ?? loadOpossum
    this.#probeTimeoutMs = seams.probeTimeoutMs ?? PROBE_TIMEOUT_MS
    this.#getLogger = seams.getLogger ?? lazyLogger
  }

  /**
   * The connectivity action a circuit fires.
   *
   * It resolves the connection name from the active isolation driver rather than hardcoding
   * `${prefix}${tenantId}`: `database-pg` matches that shape, but `rowscope-pg` shares one central
   * connection, so the hardcoded name would not exist and every probe would fail.
   *
   * A PROBE THAT COULD NOT LOOK IS A FAILED PROBE. With no `@adonisjs/lucid` to ask, this returned,
   * and a returned probe is how a circuit learns that a tenant's database answered. So the breaker
   * counted successes against a database nobody had contacted and could never trip, which is F72's
   * fold on the request path. It throws, the guard answers a 503 naming the dependency, and repeated
   * failures open the circuit. `@adonisjs/lucid` is a required peer, so no supported host loses a
   * request over it that the first query would not have lost anyway.
   */
  #defaultProbe(tenantId: string): () => Promise<void> {
    return async () => {
      const db = await this.#getDb()
      if (!db) {
        throw new Error(
          `TenantBreaker: tenant "${tenantId}" could not be probed because ` +
            `@adonisjs/lucid is not available in this process`
        )
      }
      const { getActiveDriver } = await import('../isolation/active_driver.js')
      const driver = await getActiveDriver()
      await db.connection(driver.connectionName(tenantId)).rawQuery('SELECT 1')
    }
  }

  /** True while the tenant's fast-fail marker is set and its deadline is in the future. */
  #markerOpen(tenantId: string): boolean {
    const openUntil = this.#markers.get(tenantId)
    return openUntil !== undefined && openUntil > this.#now()
  }

  #settings(): BreakerSettings {
    // `circuitBreaker` is resolved: `setConfig` merges CONFIG_DEFAULTS, so every field is present
    // even for an untyped or partial config. That is what keeps the guarded request path, which
    // fires a circuit on every request, from throwing when a host omits or half-fills the block.
    const cfg = getConfig().circuitBreaker
    return {
      threshold: cfg.threshold,
      resetTimeout: cfg.resetTimeout,
      rollingCountTimeout: cfg.rollingCountTimeout,
      volumeThreshold: cfg.volumeThreshold,
    }
  }

  /** What every transition does, for both circuit kinds: move the marker, log, persist. */
  #onTransition(tenantId: string, resetTimeout: number, state: CircuitState): void {
    if (state === 'OPEN') this.#markers.set(tenantId, this.#now() + resetTimeout)
    else this.#markers.delete(tenantId)

    void this.#announce(tenantId, state)
    void this.#persistState(tenantId, state)
  }

  async #announce(tenantId: string, state: CircuitState): Promise<void> {
    const logger = await this.#getLogger()
    if (state === 'OPEN') logger?.warn({ tenantId }, 'Circuit OPEN, tenant DB unavailable')
    else if (state === 'CLOSED') logger?.info({ tenantId }, 'Circuit CLOSED, tenant DB recovered')
    else logger?.info({ tenantId }, 'Circuit HALF_OPEN, probing tenant DB')
  }

  async #circuitFor(tenantId: string): Promise<Circuit> {
    const existing = this.#circuits.get(tenantId)
    if (existing) return existing

    const settings = this.#settings()
    const probe = this.#buildProbe(tenantId)
    const onTransition: TransitionHandler = (state) =>
      this.#onTransition(tenantId, settings.resetTimeout, state)

    const Library = await this.#loadLibrary()
    const circuit =
      Library === null
        ? fallbackCircuit(probe, settings, this.#now, this.#probeTimeoutMs, onTransition)
        : opossumCircuit(Library, probe, settings, tenantId, this.#probeTimeoutMs, onTransition)

    // The await above is a yield, so a second probe for the same tenant may have built a circuit
    // while this one was loading the library. Keep the first one and drop this one, or the two
    // callers would accumulate failures in separate circuits and neither would reach the threshold.
    const raced = this.#circuits.get(tenantId)
    if (raced) {
      circuit.shutdown()
      return raced
    }

    this.#evictIfOverCapacity()
    this.#circuits.set(tenantId, circuit)

    // Best-effort restore: if this tenant was OPEN when the previous process exited, re-open now so
    // we fail fast against a still-down database instead of hammering it with 5s probes until the
    // threshold re-trips. Gated on marker absence, because a present marker means we are RE-creating
    // a circuit we just evicted under memory pressure, where the marker already governs fast-fail;
    // reading Redis then would re-open the very circuit we shed and block the self-heal probe.
    if (!this.#markers.has(tenantId)) {
      void this.#restorePersistedState(tenantId, circuit)
    }
    return circuit
  }

  /** Re-open a fresh circuit when Redis says it was OPEN at the last shutdown. */
  async #restorePersistedState(tenantId: string, circuit: Circuit): Promise<void> {
    try {
      const redis = await this.#getRedis()
      const state = await redis?.get(`${REDIS_KEY_PREFIX}${tenantId}`)
      if (state === 'OPEN' && !circuit.opened) circuit.open()
    } catch (err) {
      const logger = await this.#getLogger()
      logger?.warn(
        { tenantId, err: (err as Error)?.message ?? String(err) },
        'TenantBreaker: failed to restore persisted circuit state from Redis'
      )
    }
  }

  /**
   * Keep the circuit map bounded. When at or over capacity, shut down and drop the oldest circuits
   * (Map preserves insertion order) until the map is back under the cap.
   *
   * OPEN circuits are shed too: the memory pressure a fleet-wide outage creates is precisely a map
   * full of open circuits, each holding rolling-stats intervals, and their fail-fast decision is
   * preserved by the lightweight marker. HALF_OPEN ones are spared, because one is mid-probe and
   * evicting it drops an in-flight recovery check; if every tracked circuit is HALF_OPEN the map is
   * allowed to exceed the bound briefly rather than sever a live probe, which matches the connection
   * LRU's stance of never severing an active resource.
   */
  #evictIfOverCapacity(): void {
    const max = getConfig().circuitBreaker.maxTrackedCircuits
    if (this.#circuits.size < max) return
    for (const [tenantId, circuit] of this.#circuits) {
      if (this.#circuits.size < max) return
      if (circuit.halfOpen) continue
      if (circuit.opened) this.#ensureOpenMarker(tenantId)
      circuit.shutdown()
      this.#circuits.delete(tenantId)
    }
  }

  /** Ensure a fast-fail marker exists for an OPEN tenant we are about to evict. */
  #ensureOpenMarker(tenantId: string): void {
    if (this.#markers.has(tenantId)) return
    this.#markers.set(tenantId, this.#now() + getConfig().circuitBreaker.resetTimeout)
  }

  isOpen(tenantId: string): boolean {
    // The marker is authoritative and survives eviction of the circuit, so it is consulted first.
    // Once its window elapses, fall through to the circuit's own view: it may still exist and be
    // half-open or recovered.
    if (this.#markerOpen(tenantId)) return true
    const circuit = this.#circuits.get(tenantId)
    return circuit ? circuit.opened : false
  }

  async run(tenantId: string): Promise<void> {
    // Fast-fail from the marker WITHOUT materialising the circuit, which may have been evicted.
    if (this.#markerOpen(tenantId)) throw openRejection()
    // The marker window elapsed, or there was none: let a probe through. The circuit is built FIRST,
    // while a stale marker still suppresses the Redis restore, so a circuit we evicted re-creates
    // closed rather than being re-opened from persisted state; then the marker is dropped so the
    // fresh probe can run.
    const staleMarker = this.#markers.has(tenantId)
    const circuit = await this.#circuitFor(tenantId)
    if (staleMarker) this.#markers.delete(tenantId)
    await circuit.fire()
  }

  isOpenRejection(err: unknown): boolean {
    return (err as { code?: unknown })?.code === 'EOPENBREAKER'
  }

  getMetrics(tenantId: string): CircuitMetrics | null {
    const circuit = this.#circuits.get(tenantId)
    if (!circuit) return null
    const counters = circuit.counters
    return {
      tenantId,
      state: circuit.opened ? 'OPEN' : circuit.halfOpen ? 'HALF_OPEN' : 'CLOSED',
      failures: counters.failures,
      successes: counters.successes,
      fallbackCalls: counters.fallbackCalls,
    }
  }

  getAllMetrics(): Record<string, CircuitMetrics> {
    const result: Record<string, CircuitMetrics> = {}
    for (const [tenantId] of this.#circuits) {
      const m = this.getMetrics(tenantId)
      if (m) result[tenantId] = m
    }
    return result
  }

  reset(tenantId: string): void {
    // Clear the marker first, so an evicted-but-open tenant (circuit already shed, only the marker
    // left) also stops fast-failing.
    const hadMarker = this.#markers.delete(tenantId)
    const circuit = this.#circuits.get(tenantId)
    if (circuit) circuit.close()
    // Persist CLOSED when there was something to reset, so a restart does not restore a stale OPEN.
    // A reset on a wholly unknown tenant stays a true no-op with no Redis write.
    if (circuit || hadMarker) void this.#persistState(tenantId, 'CLOSED')
  }

  async destroy(tenantId: string): Promise<void> {
    this.#markers.delete(tenantId)
    const circuit = this.#circuits.get(tenantId)
    if (circuit) {
      circuit.shutdown()
      this.#circuits.delete(tenantId)
    }
    try {
      const redis = await this.#getRedis()
      await redis?.del(`${REDIS_KEY_PREFIX}${tenantId}`)
    } catch (err) {
      const logger = await this.#getLogger()
      logger?.warn(
        { tenantId, err: (err as Error)?.message ?? String(err) },
        'TenantBreaker: failed to clear persisted state on destroy'
      )
    }
  }

  async #persistState(tenantId: string, state: CircuitState): Promise<void> {
    try {
      const redis = await this.#getRedis()
      await redis?.setex(`${REDIS_KEY_PREFIX}${tenantId}`, PERSISTED_STATE_TTL_SECONDS, state)
    } catch (err) {
      // Surface persistence failures: the in-memory circuit keeps working, but ops needs to know
      // that on a restart we would read stale state from Redis, or none at all.
      const logger = await this.#getLogger()
      logger?.warn(
        { tenantId, state, err: (err as Error)?.message ?? String(err) },
        'TenantBreaker: failed to persist circuit state to Redis, in-memory state may diverge from persisted state on restart'
      )
    }
  }
}

/**
 * Build a breaker. The published binding calls this once with no seams; a case calls it per test.
 *
 * It returns the interface and not the class, so the only way to reach the implementation from
 * outside this module is through CTR-02's contract. That is the same arrangement the tracer has and
 * it is what keeps `OpossumBreaker` unexported: ABI-08 would otherwise have a declaration in
 * `src/adapters/`, a directory `24-layout.md` gives no owning entry.
 */
export function createBreaker(seams: BreakerSeams = {}): TenantBreaker {
  return new OpossumBreaker(seams)
}

/**
 * Forget the memoised library import. For a case that needs the resolution to happen again.
 *
 * It exists because the memo is module state: a case that drove the degraded path through
 * `loadLibrary` leaves the real memo untouched, but a case that exercised `loadOpossum` itself would
 * otherwise pin the first answer for the whole run.
 */
export function resetLibraryMemoForTesting(): void {
  libraryPromise = null
}
