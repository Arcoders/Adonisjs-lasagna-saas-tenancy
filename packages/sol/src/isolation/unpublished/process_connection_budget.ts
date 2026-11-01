import { getStore } from '../../boot/config_store.js'
import type { ActiveTenantScope } from '../../types/scope.js'

/**
 * The PROCESS-WIDE connection budget: how many Lucid connections this process holds open across
 * every pool in it, and the absolute ceiling that number is held against.
 *
 * WHY IT IS A MODULE AND NOT A FIELD OF ONE POOL, which is the whole of ledger row F88. The ceiling
 * was documented as an ABSOLUTE upper bound on open tenant connections and as unbypassable, and it
 * was enforced per `ConnectionLru`: `ReadReplicaService` builds its own registry with a cap of its
 * own and passed no ceiling at all, so a replica connection was never counted against the bound a
 * host set to stay under PostgreSQL's `max_connections`. Two pools each under their own cap is not
 * one process under one budget, and the arithmetic that matters to the server is the sum. So the
 * ceiling lives here, every pool registers its live size on construction rather than being asked to
 * remember to, and `openConnectionCount()` is what the ceiling is compared against.
 *
 * THE UNIT IS A REGISTERED CONNECTION AND NOT A SOCKET, which is the honest size of this bound. Each
 * Lucid connection is a knex pool that opens up to its own `pool.max` sockets, so a process holding
 * N connections can hold rather more than N server connections. That is the unit the field this
 * module reads was always documented in ("safely under `max_connections * poolMax`" is the operator's
 * half of the sum), and widening it to sockets is the derived ceiling's business rather than this
 * row's.
 *
 * IT IS NOT {@link ../operational_budget}. That module bounds how many bulk or parallel OPERATIONAL
 * paths may run at once, a concurrency semaphore clamped to the ceiling this module resolves. This
 * one counts what is open right now and says whether the ceiling is reached.
 */

/**
 * The connections sol opens that belong to no per-tenant pool: the template connection the per-tenant
 * configs are cloned from, the central connection, and the backoffice connection. They are three
 * registered connections of the process's budget and they were missing from every count the ceiling
 * was ever compared against, which is the second half of F88's measurement ("total process
 * connections are driver-LRU plus replica-LRU plus backoffice plus central plus template").
 *
 * It is a constant rather than a census because those three are registered by the host's
 * `config/database.ts` and by sol's boot, not by a pool that could report itself, and because three
 * is the number for every host: a connection name per plane, with `rowscope-pg` sharing the central
 * one rather than adding a fourth. A host that points two of those names at ONE connection is
 * over-counted by one, which is the direction to be wrong in for a bound whose job is to keep the
 * process under the server's limit.
 */
export const INFRASTRUCTURE_CONNECTIONS = 3

/** What a pool reports about itself. `open` is read on every admission check, so it stays cheap. */
export interface ConnectionPoolCensus {
  /** Human-readable owner, used in the refusal and the warning. */
  readonly label: string
  /** How many connections this pool holds open right now, draining ones included. */
  readonly open: () => number
}

const pools = new Set<ConnectionPoolCensus>()

/**
 * Register a pool's live size with the process budget and return the function that removes it.
 *
 * Called from `ConnectionLru`'s constructor, which is the one place a pool of tenant connections is
 * built in this package, so a new pool cannot be added without joining the budget. That is the
 * difference between this and the field it replaces: a second pool had to be given a ceiling by
 * whoever wrote it, and `ReadReplicaService` was written without one.
 */
export function registerConnectionPool(census: ConnectionPoolCensus): () => void {
  pools.add(census)
  return () => {
    pools.delete(census)
  }
}

/** Every registered pool's open connections, plus the three the process holds outside any pool. */
export function openConnectionCount(): number {
  let open = INFRASTRUCTURE_CONNECTIONS
  for (const pool of pools) open += pool.open()
  return open
}

/**
 * This node's share of the server, derived at boot by `derive_connection_ceiling.ts`, or `undefined`
 * where no derivation happened (no node count declared, the server could not be asked, or a driver
 * that owns no per-tenant pool).
 *
 * Process-global for the same reason the pool registry is: there is one database server behind one
 * process, and the number is read on every admission check.
 */
let derived: number | undefined

/**
 * Install the derived share. Called once, from the isolation installer's `boot`, before anything is
 * served; a second call replaces it, which is what a test re-seeding the budget needs.
 */
export function setDerivedConnectionCeiling(share: number | undefined): void {
  derived = share
}

/**
 * The absolute ceiling, or `undefined` when nothing bounds the process.
 *
 * THE DERIVED NUMBER IS THE AUTHORITY AND THE CONFIGURED FIELD CAN ONLY TIGHTEN IT, which is the
 * user's decision of 2026-11-01 and the half of "the ceiling stops being a configured number" that
 * keeps an escape. The field was where the ceiling came from, and the operator had to compute it
 * against `max_connections` by hand; the server answers that question itself now. A host that wants
 * a TIGHTER bound than its share still has one, which is the case that is not hypothetical: behind a
 * transaction pooler, `max_connections` answers for the pooler and not for the server.
 *
 * Read through the config STORE rather than `getConfig()` so an unbooted process (a bare unit runner
 * exercising a pool) answers `undefined` instead of throwing, which is the same tolerance
 * `resolveOperationalConnectionBudget` takes for the same reason.
 */
export function connectionCeiling(): number | undefined {
  const configured = getStore().current?.isolation?.maxTenantConnectionsHardCeiling
  if (derived === undefined) return configured
  if (configured === undefined) return derived
  return Math.min(derived, configured)
}

/**
 * True when this process holds as many connections as the ceiling admits, so no pool may open
 * another one and every pool should shed whatever it can.
 *
 * It is the threshold `ConnectionLru.evictIfNeeded` reclaims against beside its own cap, which is
 * ledger row F89: eviction compared the pool's size to `cap` alone, so a ceiling set below the cap
 * was never enforced at all. At `size >= ceiling` with one stale entry, admission yielded to the
 * stale entry, eviction did not run because the size was under the cap, and the pool grew by one
 * connection per admit until it reached the cap it was supposed to be bounded below.
 */
export function atOrOverCeiling(): boolean {
  const ceiling = connectionCeiling()
  if (ceiling === undefined) return false
  return openConnectionCount() >= ceiling
}

/** The census behind a refusal or a warning, so the message names where the connections are. */
export function connectionBudgetCensus(): {
  open: number
  ceiling: number | undefined
  pools: Array<{ label: string; open: number }>
} {
  return {
    open: openConnectionCount(),
    ceiling: connectionCeiling(),
    pools: [...pools].map((pool) => ({ label: pool.label, open: pool.open() })),
  }
}

/**
 * The lease table: which connection names a live tenant scope is holding, and until when.
 *
 * WHY A LEASE EXISTS AT ALL, which is ledger row F87. `markUsed` refreshes the in-use grace window
 * and `TenantAdapter` is its only caller, once per MODEL query. A satellite reaches a connection
 * through the published `getActiveDriver().connect(scope)` and then issues raw SQL on the client it
 * was handed, so none of its work touches the grace window: a holder whose work is idle for longer
 * than `evictionGracePeriodMs` had its pool released underneath it and saw an opaque Lucid error,
 * with no documented way to say "I am still using this". The in-flight check covers a raw query that
 * is RUNNING; it cannot cover a holder between two of them.
 *
 * THE LEASE IS KEYED BY THE SCOPE AND BOUNDED BY ITS HORIZON, and both halves are load bearing. A
 * lease keyed by a counter leaks on any path that takes one and does not give it back, and that path
 * is the usual end of a lease construct. Keying it by the `ActiveTenantScope` that asked for the
 * connection makes a double lease by one scope idempotent, which a counter cannot be, and makes
 * SCP-01's `expiresAt` the lease's own expiry, which means a leaked lease is bounded by the horizon
 * the scope was admitted with rather than by whoever remembers to release it. Releasing early, at
 * the one place every door unwinds its scope, is then an optimisation and not a correctness
 * requirement.
 *
 * WHAT IT DOES NOT COVER, named here rather than implied. A lease is taken on the connection
 * `connect()` returns, which is the tenant's primary. The read replica's connections and the
 * read-only firewall clone carry their own names, so a lease on the primary does not protect them;
 * the clone is resolved per query by the adapter and so rides the grace window, and the replica's
 * holder is `ReadReplicaService` itself rather than a satellite.
 */
const leases = new Map<string, Set<ActiveTenantScope>>()

/** Drop the scopes of `held` that are past their horizon, and the entry itself once it is empty. */
function pruneExpired(name: string, held: Set<ActiveTenantScope>, now: number): void {
  for (const scope of held) {
    if (scope.expiresAt <= now) held.delete(scope)
  }
  if (held.size === 0) leases.delete(name)
}

/**
 * Record that `scope` is holding the connection named `name`, until its horizon at the latest.
 *
 * Idempotent per scope: a request that routes twice through `connect()` holds one lease, because the
 * set is keyed by the scope object the door minted.
 */
export function leaseTenantConnection(name: string, scope: ActiveTenantScope): void {
  const held = leases.get(name)
  if (held) {
    // Prune this name's expired holders while we are here. The release path empties the set in a
    // `finally`, so the only way one lingers is a lease whose release never ran at all, and this
    // keeps such an entry from holding a scope object (and the tenant model inside it) until
    // something else asks about the whole table.
    pruneExpired(name, held, Date.now())
    held.add(scope)
    leases.set(name, held)
    return
  }
  leases.set(name, new Set([scope]))
}

/**
 * Give back the lease `scope` holds on `name`. Called from the scope-exit choke, and a no-op for a
 * scope that never took one, so a caller never has to ask whether it leased.
 */
export function releaseTenantConnectionLease(name: string, scope: ActiveTenantScope): void {
  const held = leases.get(name)
  if (!held) return
  held.delete(scope)
  if (held.size === 0) leases.delete(name)
}

/**
 * True when some live scope is holding `name`, so eviction must not pick it however long it has been
 * since the grace window last moved.
 *
 * `now` is the caller's clock rather than `Date.now`, because the registry that asks this question
 * runs on an injected clock in its own specs and two clocks would make a lease expire at a different
 * instant than the grace window it sits beside.
 */
export function connectionIsLeased(name: string, now: number): boolean {
  const held = leases.get(name)
  if (!held) return false
  pruneExpired(name, held, now)
  return (leases.get(name)?.size ?? 0) > 0
}

/** Every leased name with a live holder, for the warning that says why nothing was evictable. */
export function leasedConnectionCount(now: number): number {
  let leased = 0
  for (const [name, held] of [...leases]) {
    pruneExpired(name, held, now)
    if ((leases.get(name)?.size ?? 0) > 0) leased++
  }
  return leased
}

/**
 * Test seam: forget every registered pool and every lease.
 *
 * The registry is process-wide on purpose, so a spec that builds a pool leaves it registered and the
 * next spec's budget would count a pool nobody is using. Production never calls this: a pool is
 * registered for the life of the process that built it.
 */
export function __resetProcessConnectionBudget(): void {
  pools.clear()
  leases.clear()
  derived = undefined
}
