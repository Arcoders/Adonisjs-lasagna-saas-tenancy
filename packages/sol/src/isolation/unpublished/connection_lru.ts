import {
  atOrOverCeiling,
  connectionBudgetCensus,
  connectionIsLeased,
  INFRASTRUCTURE_CONNECTIONS,
  leasedConnectionCount,
  registerConnectionPool,
} from './process_connection_budget.js'

const lazyLogger = () =>
  import('@adonisjs/core/services/logger').then((m) => m.default).catch(() => null)

/** Default cap on simultaneously-open tenant connections in Lucid's manager. */
export const DEFAULT_MAX_TENANT_CONNECTIONS = 50

/**
 * Default in-use grace window (ms). A connection touched more recently than
 * this is treated as serving a request and is never evicted, even over cap.
 * Set comfortably above your p99 request duration.
 */
export const DEFAULT_EVICTION_GRACE_MS = 30_000

/**
 * What a pool built on this registry actually holds.
 *
 * WHY THIS IS A REQUIRED OPTION AND NOT A DEFAULT, which is finding 8 of the round of 2026-11-06.
 * `ConnectionLru` is a bounded, in-use-aware handle registry, and sol uses it for two different
 * resources: three pools of PostgreSQL connections, and `TenantQueueService`'s map of BullMQ `Queue`
 * handles, each of which owns an IOREDIS connection and no database connection at all. Until this
 * option existed the registry could not tell them apart, and two things followed that nobody had
 * asked for. Every Redis handle was counted by `openConnectionCount()`, so it consumed this
 * process's share of PostgreSQL's `max_connections`. And since `evictIfNeeded` began reclaiming
 * against the process ceiling, a PostgreSQL condition closed Redis handles, ignoring the grace
 * window to do it, which makes `TenantQueueService`'s own docblock false where it says "a handle
 * touched within the grace window is never evicted, so an in-flight dispatch is never severed".
 *
 * It is a closed vocabulary rather than a boolean because the fact is what the pool holds, which is
 * a property of the pool, and budget membership is derived from it here. It has NO DEFAULT for
 * ISO-01's reason: a fourth pool added without a thought about the budget is a compile error naming
 * this field, and the one pool that got it wrong got it wrong by not being asked.
 */
export type PooledResource = 'database' | 'redis'

export interface ConnectionLruOptions {
  /** Human-readable owner for log lines (e.g. `'SchemaPgDriver'`). */
  label: string
  /**
   * What this pool holds. `'database'` joins the process connection budget and is bound by its
   * ceiling; anything else is bounded by its own `cap` alone. See {@link PooledResource}.
   */
  resource: PooledResource
  /** Max entries before eviction kicks in. Read lazily so config changes apply. */
  cap: () => number
  /** In-use grace window in ms. Read lazily. */
  graceMs: () => number
  /**
   * When this returns true, the cap is a HARD cap: callers should refuse a new
   * connection (see `atHardLimit`) instead of exceeding it. Read lazily.
   * Defaults to false (the legacy "exceed the cap rather than sever" behavior).
   */
  hardCap?: () => boolean
  /**
   * THE CEILING IS NO LONGER AN OPTION OF A POOL, which is ledger row F88. It was one, and
   * `ReadReplicaService` built its own registry without passing it, so replica connections were
   * never counted against the bound the field documents as absolute. It lives in
   * `process_connection_budget.ts` now, every pool joins that budget in the constructor below, and
   * {@link ConnectionLru.atHardCeiling} compares the PROCESS's open connections to it.
   */
  /**
   * Close + unregister a connection by name. Return `false` to decline the close
   * (the connection has a query in flight and must stay open); the registry then
   * keeps it with a refreshed heartbeat so it is not retried until it goes idle.
   * Returning `true` or nothing means it was closed.
   */
  release: (name: string) => Promise<void | boolean>
  /** Clock source. Defaults to `Date.now`; injectable for deterministic tests. */
  now?: () => number
}

/**
 * Bounded, in-use-aware registry of open tenant connections.
 *
 * The previous per-driver LRU evicted the oldest entry purely by last-`connect()`
 * time, with no notion of "currently serving a request". Under more than `cap`
 * concurrent distinct tenants, that could `release()` a connection whose request
 * was still in flight, severing the pool mid-query (the cross-tenant data-loss
 * symptom seen under load).
 *
 * THREE guards now keep an active connection alive, and the third is wave 3's. First, the grace
 * window: `touch()` stamps a connection on every model query, and a connection touched within
 * `graceMs` is never a victim. Second, the lease: a live tenant scope that obtained this connection
 * holds it until it unwinds or until its SCP-01 horizon, which is the only one of the three that
 * covers a holder doing raw SQL, since none of that work touches the grace window (ledger row F87).
 * Third, the authoritative one: before it actually closes a victim, the driver asks
 * `releaseWhenIdle` what the pool is doing, and a release is declined when a query is still running
 * on it (even a single long query that outlived the grace window) or when the pool could not be read
 * at all (ledger row F85). So eviction only ever closes a pool that is PROVABLY not serving work.
 * When every candidate is protected the registry lets the pool exceed `cap` briefly and warns, which
 * beats killing live work, and at the process ceiling it refuses the admission instead.
 */
export default class ConnectionLru {
  readonly #map = new Map<string, number>()
  // In-flight release() promises keyed by connection name. A connection being
  // evicted is deleted from #map immediately but its pool drains asynchronously;
  // until that settles, the entry is still registered (state 'closing') in
  // Lucid's manager. `connect()` must await any pending release for a name
  // before its `manager.has()` check, or it would re-adopt a closing pool.
  readonly #pendingReleases = new Map<string, Promise<void>>()
  #lastOverCapWarnAt = 0
  #lastCeilingWarnAt = 0
  /** Removes this pool from the process budget. Held so a spec can build a pool and drop it. */
  readonly #leaveBudget: () => void

  /** Whether this pool's handles are database connections, so the process budget governs them. */
  readonly #inDatabaseBudget: boolean

  constructor(private readonly opts: ConnectionLruOptions) {
    // F88: joining the budget is the constructor's business and not the caller's. A pool whose
    // owner had to remember to pass a ceiling is the pool the replica service was written as, and
    // the count includes the draining ones because a pool that is being torn down still holds its
    // server connections until it has finished.
    //
    // BUT ONLY A POOL OF DATABASE CONNECTIONS JOINS IT, which is finding 8 of the round of
    // 2026-11-06: the budget is PostgreSQL's `max_connections` divided, and a BullMQ queue handle
    // owns an ioredis connection and no database connection. See {@link PooledResource}.
    this.#inDatabaseBudget = opts.resource === 'database'
    if (!this.#inDatabaseBudget) {
      this.#leaveBudget = () => {}
      return
    }
    this.#leaveBudget = registerConnectionPool({
      label: opts.label,
      // DRAINING ENTRIES ARE COUNTED ONCE, not twice, corrected 2026-11-05 and found by the witness
      // written for finding 12 rather than by reading. A declined release re-adds the entry to
      // `#map` in its `.then` while `.finally` clears `#pendingReleases` one microtask later, so for
      // that window the same connection was in both and the census read one too many. It erred
      // toward refusing, so it was never going to be reported as an incident, and it is still wrong:
      // a bound whose own count is approximate is a bound nobody can reason about, and this one is
      // the number ISO-15's warning prints to an operator. So a name present in `#map` is counted by
      // `#map` and nowhere else.
      open: () =>
        this.#map.size +
        [...this.#pendingReleases.keys()].filter((name) => !this.#map.has(name)).length,
    })
  }

  /**
   * Leave the process budget. Nothing in production calls it: a pool is registered for the life of
   * the driver that built it, and a driver lives as long as the process. A spec that builds pools
   * calls it, or the next spec's budget counts a pool nobody is using.
   */
  dispose(): void {
    this.#leaveBudget()
  }

  /**
   * Resolve once any in-flight release for `name` has settled. No-op when none
   * is pending. Callers await this before deciding whether the connection is
   * still registered.
   */
  async settlePending(name: string): Promise<void> {
    const pending = this.#pendingReleases.get(name)
    if (pending) await pending
  }

  /**
   * True while an eviction's `release()` for `name` is still draining its pool
   * (the connection is 'closing': `manager.has()` may still report it, but its
   * pool is being torn down). A synchronous caller that cannot `settlePending`
   * uses this to avoid re-adopting a draining pool.
   */
  hasPendingRelease(name: string): boolean {
    return this.#pendingReleases.has(name)
  }

  #now(): number {
    return (this.opts.now ?? Date.now)()
  }

  has(name: string): boolean {
    return this.#map.has(name)
  }

  get size(): number {
    return this.#map.size
  }

  delete(name: string): void {
    this.#map.delete(name)
  }

  /** Mark `name` as most-recently-used (re-inserts to move it to the tail). */
  touch(name: string): void {
    this.#map.delete(name)
    this.#map.set(name, this.#now())
  }

  /**
   * The connection eviction may close right now, or `undefined` when there is none. It is the
   * oldest one: `Map` preserves insertion order and `touch()` re-inserts, so the least recently
   * used entries come first.
   *
   * TWO THINGS PROTECT A CONNECTION FROM BEING PICKED, and this is the one place that says so. The
   * grace window, which `touch()` stamps on every model query, and since ledger row F87 a LEASE: a
   * live tenant scope has told the process it is holding this connection, which is the only thing
   * that covers a holder doing raw SQL between two statements, since nothing in that work touches
   * the grace window. A lease is bounded by the scope's SCP-01 horizon, so a holder that never gives
   * one back protects its connection until the horizon it was admitted with and not for ever.
   *
   * It is the one definition of a victim, read by the two admission tiers and by eviction itself.
   * Before this there were two loops with the same body, one deciding whether to refuse and one
   * deciding what to close, which is the asymmetric-guard shape ledger row F86 is an instance of.
   */
  /**
   * The next connection this pool may close, oldest first.
   *
   * `ignoreGrace` IS FOR THE ABSOLUTE CEILING ONLY, and it is the repair of finding 6 of the round
   * of 2026-11-05. The grace window exists so a connection that was just admitted is not churned
   * straight back out, which is the right trade against the SOFT cap, where refusing is optional and
   * availability wins. Against the absolute ceiling it inverted the mechanism: on a warm node under
   * traffic every entry is freshly touched, so there was never a victim, so the shed that
   * `atHardCeiling` kicks was a no-op, so the refusal repeated for as long as the traffic lasted.
   * The node never came back under its bound and the only way out was a restart. That is measured:
   * 25 admission attempts, 25 refusals, zero connections closed, pool size unchanged.
   *
   * A LEASE IS STILL HONOURED, which is what keeps this from severing live work. So when every
   * entry at the ceiling is leased there is genuinely nothing to close, and the refusal is real
   * backpressure rather than a wall: it says the process is full of connections in use, which is
   * the one honest reason to answer 503 here.
   */
  #victim(ignoreGrace = false, protect?: string): string | undefined {
    const graceMs = this.opts.graceMs()
    const now = this.#now()
    // THE ENTRY BEING ADMITTED IS NEVER A VICTIM, AND IT IS NAMED RATHER THAN INFERRED FROM POSITION,
    // which is root 2 of the round of 2026-11-07 and the correction of finding 7's own repair.
    //
    // WHAT THAT REPAIR GOT WRONG. It excluded `index === newest`, which is true of the admitted name
    // at `connect()`'s TAIL and true of something else entirely everywhere else. `atHardCeiling()`
    // asks this same reader at the TOP of `connect()` (`pooled_pg_driver.ts:277`), before
    // `manager.add` and `touch`, where no entry is being admitted and the newest is simply the most
    // recently used connection. So the exclusion removed the shed's only candidate on a pool of one:
    // on a stock PostgreSQL ten nodes derive a ceiling of 4, `openConnectionCount()` starts at
    // INFRASTRUCTURE_CONNECTIONS of 3, so one tenant connection reaches the ceiling and that single
    // entry could never be shed. The node booted clean and served exactly ONE tenant for the life of
    // the process, refusing every other at the unbypassable tier, provisioning and migration
    // included. It also lost a real victim on any pool whose newest entry was the only unleased one.
    // That is finding 6 of the round of 2026-11-05 reopened by the sibling repair in one commit.
    //
    // Naming the entry is what makes the two call sites different things rather than one guess: the
    // tail passes the name it just admitted, and `atHardCeiling` passes nothing, because at that
    // point there is nothing to protect. It is also unconditional on `ignoreGrace`, since the
    // grace-respecting reader already protects a just-touched entry by arithmetic and a second
    // mechanism for a case one already covers is how the first version of this went wrong.
    //
    // WHAT IT MEASURED. `connect()`'s tail is `manager.add(name)`, `touch(name)`, `evictIfNeeded()`,
    // `return db.connection(name)` (`pooled_pg_driver.ts`). `touch` re-inserts, so at the moment the
    // shed runs the name being admitted is LAST in insertion order, and the three guards that would
    // normally protect it do not: its grace window is what `ignoreGrace` discards, and it holds no
    // LEASE, because a lease is taken at the scope door in `bindTenantScope` and never in
    // `connect()`, which is F87's own recorded divergence. So on a node at its ceiling whose older
    // connections are all leased by live scopes, the only entry the shed could find was the one
    // `connect()` was about to return, and the caller got back a connection whose release had
    // already begun draining. Reproduced on the real registry.
    //
    // ONE ENTRY IS ALL THAT IS EXCLUDED, so finding 6's repair still holds: on a warm node every
    // entry is inside its grace window and the shed can still close any of them but the one being
    // admitted, so it continues to make progress where the grace-respecting reader found nothing.
    // When that entry is the only candidate there is genuinely nothing to shed, and `atHardCeiling`
    // then refuses the admission, which is the honest answer and the one that tier exists to give.
    for (const [name, touchedAt] of this.#map) {
      if (protect !== undefined && name === protect) continue
      if (!ignoreGrace && now - touchedAt <= graceMs) continue
      if (connectionIsLeased(name, now)) continue
      return name
    }
    return undefined
  }

  /**
   * True only when admitting a NEW connection should be refused: the hard cap is enabled, the
   * registry is at/over `cap`, and nothing is evictable (so `evictIfNeeded` could not free a slot
   * without severing in-flight or leased work). When a victim exists, or we are still under cap,
   * this returns false and the caller admits as usual: the pool bounds itself by SHEDDING, and
   * refuses only when it is full of connections that are genuinely in use. Refusing without the
   * victim check would lock the pool at the threshold, because eviction runs only on a successful
   * admit. Callers (the per-tenant drivers) translate `true` into a 503.
   */
  atHardLimit(): boolean {
    if (!this.opts.hardCap?.()) return false
    if (this.#map.size < this.opts.cap()) return false
    return this.#victim() === undefined
  }

  /**
   * The SECOND tier: true when admitting a NEW connection must be refused because the absolute
   * ceiling is reached and nothing here is evictable. Unlike {@link atHardLimit} (the soft cap,
   * gated on `hardCap`), this is ALWAYS on: it holds independent of `enforceConnectionCap`, so even
   * an availability-favouring pool can never grow without bound. Like the soft cap it yields to a
   * victim, so it refuses only when the connections at the ceiling are genuinely in use; that keeps
   * idle connections from locking the pool. With no ceiling configured it always returns false.
   *
   * THE NUMBER IT COMPARES IS THE PROCESS'S AND NOT THIS POOL'S, which is ledger row F88. A pool
   * asking whether ITS OWN size reached the ceiling is what let two pools each sit under a bound
   * that was documented as absolute while their sum went past it.
   *
   * IT NO LONGER YIELDS TO A VICTIM, corrected 2026-11-05, and that yield is finding 12 of the round
   * of 2026-11-04. It used to answer `this.#victim() === undefined`, so at the ceiling an admission
   * was GRANTED whenever a candidate victim existed, on the reasoning that the shed which follows
   * would free the slot. The shed can decline: `releaseWhenIdle` answers false for `busy` and for
   * `unreadable`, and `evictIfNeeded` then puts the entry back with a fresh heartbeat. So the net
   * effect of each admission at the ceiling was one more connection and none shed, and because the
   * growing set always contains some entry older than the grace window there was always another
   * candidate. Measured: a ceiling of 5 reached 20 connections while refusing nothing, against a null
   * run with a working release that stays at one.
   *
   * `unreadable` is the state F85 introduced, and its own docblock prices it as the ceiling refusing
   * new tenants with a 503. It did the opposite: an unreadable pool was the most reliable way to make
   * the bound disappear.
   *
   * SO THE ANSWER AT THE CEILING IS ALWAYS YES, which is what "absolute" has to mean: an admission
   * may be granted only while the process is BELOW the bound, never on a prediction about a release
   * that has not happened. A speculative yield cannot bound anything, because the thing it speculates
   * about is allowed to fail.
   *
   * AND THE SHED IS KICKED FROM HERE, which is what keeps that from locking the pool. The objection
   * this method's old body answered is real: eviction used to run only after a successful admit, so
   * refusing without the victim check would have frozen the pool at the threshold for ever. Breaking
   * that coupling is the other half of the repair, so a refusal now also asks this pool to shed and
   * the NEXT admission finds room.
   *
   * THE PRICE, SAID PLAINLY. A host sitting at its ceiling with idle connections now meets one 503
   * per shed cycle where before it met none and grew without bound. That is the ceiling's own stated
   * meaning, which its warning already spells out, and it is the trade this correction takes. The
   * better shape, not taken a week before publish, is for `connect` to AWAIT the pending release and
   * re-check rather than refuse, since `connect` is already asynchronous and `settlePending` already
   * exists for exactly that wait; that would remove the spurious refusal without weakening the bound.
   *
   * AND THE SENTENCE ABOVE WAS FALSE ON THE HOST THAT MATTERS MOST, which finding 6 of the round of
   * 2026-11-05 measured and this is the repair. "One 503 per shed cycle" and "the next admission
   * finds room" both assumed the shed could find something to close. The shed asked `#victim`, which
   * skips every entry inside its grace window, so on a WARM node under traffic there was never a
   * victim: the eviction was a no-op, the refusal repeated for as long as the traffic lasted, and
   * the node never returned under its bound. Measured at 25 attempts, 25 refusals and zero
   * connections closed. The ceiling-driven shed now ignores the grace window, which is scoped to
   * this tier and explained in `#victim`, so the promise above holds. A lease is still honoured, so
   * a process whose connections are all genuinely in use still refuses, and that refusal is real
   * backpressure rather than a wall.
   */
  atHardCeiling(): boolean {
    // THE DATABASE BUDGET GOVERNS DATABASE POOLS ONLY, which is finding 8 of the round of 2026-11-06.
    // See {@link PooledResource}: a BullMQ handle's ioredis connection is not one of PostgreSQL's
    // `max_connections`, so neither this refusal nor the shed below may be driven by that ceiling.
    if (!this.#inDatabaseBudget || !atOrOverCeiling()) return false
    // The same victim the shed below will look for, so the warning's "one shed in progress" is a
    // fact rather than a guess: it used to ask the grace-respecting reader while the shed asked the
    // same one, and on a warm node both answered none while the message still promised room.
    this.#warnAtCeiling(this.#victim(true) !== undefined)
    // Fire-and-forget, and deliberately AFTER the warning so an operator sees the ceiling before the
    // pool quietly fixes itself: the next admission is the one that benefits.
    this.evictIfNeeded()
    return true
  }

  #warnAtCeiling(sheddable: boolean): void {
    const now = this.#now()
    // Throttle: one warning per minute is enough to alert ops without flooding.
    if (now - this.#lastCeilingWarnAt < 60_000) return
    this.#lastCeilingWarnAt = now
    const census = connectionBudgetCensus()
    const label = this.opts.label
    const leased = leasedConnectionCount(now)
    void lazyLogger().then((logger) =>
      logger?.warn(
        { ...census, leased, owner: label },
        `${label}: the absolute connection ceiling (${census.ceiling}) is reached across this ` +
          `process (${census.open} open: ${census.pools
            .map((pool) => `${pool.label}=${pool.open}`)
            .join(', ')}, plus ${INFRASTRUCTURE_CONNECTIONS} infrastructure), with ${leased} ` +
          `connection(s) leased by a live tenant scope and ` +
          // IT REPORTS THE FACT AND NOT THE OUTCOME, which is finding 16 of the round of
          // 2026-11-06. It said "one shed in progress, so the next admission should find room", and
          // the second clause is a PREDICTION this code cannot make: `releaseWhenIdle` declines a
          // connection with a query in flight and one whose pool it could not read, and
          // `evictIfNeeded` then puts the entry back with a fresh heartbeat, so a shed that was
          // asked for is not a slot that appeared. An operator reading the old text and still
          // seeing 503s would conclude the ceiling was lying to them, when what happened is the one
          // outcome the shed is explicitly allowed to have.
          `${
            sheddable
              ? 'one shed asked for, which the driver may still decline for a connection with a ' +
                'query in flight'
              : 'none evictable'
          }. Refusing new tenant ` +
          `connections with 503 to protect the database. Raise ` +
          `isolation.maxTenantConnectionsHardCeiling, add PgBouncer, or scale out.`
      )
    )
  }

  /**
   * Fire-and-forget: when a threshold binds, evict the oldest connection that nothing protects.
   * No-op (with a throttled warning) when every connection is recently touched or leased.
   *
   * IT RECLAIMS AGAINST WHICHEVER THRESHOLD BINDS, which is ledger row F89. It compared the pool's
   * size to `cap` and to nothing else, so a ceiling set BELOW the cap was never enforced: at
   * `size >= ceiling` with one stale entry, admission yielded to the stale entry (a victim exists,
   * so refuse nothing), eviction did not run because the size was under the cap, and the pool grew
   * by one connection per admit until it reached the very cap the ceiling was set to keep it under.
   * Boot only warned, and the warning described the opposite failure. Now the process being at the
   * ceiling is a reason to shed in every pool, so a ceiling below the cap is a coherent
   * configuration where the ceiling simply wins.
   */
  evictIfNeeded(protect?: string): void {
    const cap = this.opts.cap()
    const overCap = this.#map.size > cap
    // Only a pool of database connections reclaims against the database budget: finding 8 of the
    // round of 2026-11-06, and see {@link PooledResource}. A Redis handle pool is bounded by its own
    // `cap` alone, which is what `TenantQueueService`'s docblock has always described.
    const overCeiling = this.#inDatabaseBudget && atOrOverCeiling()
    if (!overCap && !overCeiling) return

    // Over the ABSOLUTE ceiling the grace window does not protect a victim, so this shed can make
    // progress on a warm node; over the soft cap alone it still does, because that cap yields to
    // availability by design. See `#victim`.
    const victim = this.#victim(overCeiling, protect)

    if (victim === undefined) {
      // Everything is inside the grace window or leased, so it is all in use. Letting the pool
      // exceed the cap for a moment beats severing an active request; at the ceiling, admission is
      // refused instead, which `atHardCeiling` has already warned about.
      if (overCap) this.#warnOverCap(cap)
      return
    }

    this.#map.delete(victim)
    const name = victim
    // Track the in-flight release so a concurrent connect() for this same name
    // awaits the pool drain instead of re-adopting the closing connection.
    // Don't swallow: a failed release leaves a pool entry registered in the
    // manager (the LRU and the manager then disagree about open connections).
    const releasing = Promise.resolve(this.opts.release(name))
      .then((closed) => {
        // The driver declined because a query is still in flight on this
        // connection. Put it back with a fresh heartbeat so a long query is
        // never severed and we don't pick it again until it goes idle.
        if (closed === false) this.#map.set(name, this.#now())
      })
      .catch(async (err: unknown) => {
        const logger = await lazyLogger()
        logger?.warn(
          {
            connection: name,
            err: (err as Error)?.message ?? String(err),
            owner: this.opts.label,
          },
          `${this.opts.label}: failed to release evicted connection; pool entry may linger`
        )
      })
      .finally(() => {
        // Only clear if we're still the current pending release for this name
        // (a later re-add + re-evict could have replaced it).
        if (this.#pendingReleases.get(name) === releasing) {
          this.#pendingReleases.delete(name)
        }
      })
    this.#pendingReleases.set(name, releasing)
  }

  #warnOverCap(cap: number): void {
    const now = this.#now()
    // Throttle: one warning per minute is enough to alert ops without flooding.
    if (now - this.#lastOverCapWarnAt < 60_000) return
    this.#lastOverCapWarnAt = now
    const open = this.#map.size
    const label = this.opts.label
    void lazyLogger().then((logger) =>
      logger?.warn(
        { cap, open, owner: label },
        `${label}: all ${open} connections are within the in-use grace window or leased by a ` +
          `live tenant scope; exceeding the cap (${cap}) to avoid severing an active request. ` +
          `Raise the connection cap or scale out if this persists.`
      )
    )
  }
}
