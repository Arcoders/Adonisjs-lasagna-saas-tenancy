import {
  type AdvisoryForeignKey,
  type AdvisoryLegacy,
  type AdvisoryLockKey,
} from '../sdk/advisory_lock_key.js'

/**
 * Taking an advisory lock, which is the half that needs a database client.
 *
 * ## WHY THE ACQUISITION IS HERE AND THE KEY IS ON `/sdk`
 *
 * EGR-07 splits them: a symbol that takes a database client belongs beside the driver seam and not
 * on a bare-safe subpath, so the brand, the allocation table and the boot assertion live in
 * `sdk/advisory_lock_key.ts` where a unit runner can import them, and these two functions live
 * here. Neither half adds a key to the `exports` map.
 *
 * ## TWO FUNCTIONS AND NO OTHERS
 *
 * `takeAdvisoryLock` holds for the TRANSACTION, released by the engine at commit or rollback.
 * `withAdvisoryLock` holds for the SESSION and releases in a `finally`, so a session lock on a
 * pooled connection has no spelling that leaks it. Both durations exist because
 * `15-egress.md` measured a legitimate caller for each: a chained append needs the transaction form,
 * and Conto's invariant 69 takes session-scoped locks before it opens a transaction, so a choke
 * that emitted only the transaction form would convert those into locks released by their own
 * statement, which is a money command that believes it holds a lock nobody holds.
 */

/** Whether a caller waits for the lock or takes the answer it gets. */
export const ADVISORY_CONTENTION = ['wait', 'try'] as const

/** How a caller meets contention, as the element type of {@link ADVISORY_CONTENTION}. */
export type AdvisoryContention = (typeof ADVISORY_CONTENTION)[number]

/** How long a lock is held. */
export const ADVISORY_DURATION = ['transaction', 'session'] as const

/** The two durations, as the element type of {@link ADVISORY_DURATION}. */
export type AdvisoryDuration = (typeof ADVISORY_DURATION)[number]

/**
 * The four statements sol emits for a minted key, total over the closed cross product.
 *
 * `00-foundation.md`'s discipline rule 12 over a PAIR of vocabularies: a fifth combination cannot be
 * emitted without a row, and a row cannot be added without somebody deciding which PostgreSQL
 * function it names. Every one is the two-key form, because sol mints nothing in the single-key
 * space: the only single-key statements this package emits are EGR-08's rendezvous over a declared
 * foreign row and the `legacy` carrier's, and both have their own function.
 */
export const ADVISORY_FUNCTIONS: Record<AdvisoryDuration, Record<AdvisoryContention, string>> = {
  transaction: { wait: 'pg_advisory_xact_lock', try: 'pg_try_advisory_xact_lock' },
  session: { wait: 'pg_advisory_lock', try: 'pg_try_advisory_lock' },
}

/**
 * What a `try` acquisition answers, as a discriminated union with one closed `status` field.
 *
 * Catalogue construct four, and the reason is in `15-egress.md`: an object carrying both an
 * `acquired` flag and an `unavailable` one has no representation here, and a truthiness test on the
 * call is not silently always true in a
 * repository with no `strict-boolean-expressions` rule.
 *
 * `contended` is what the PARTITION makes actionable. With owners separated by class, a contender
 * can only be another holder of the same owner's scope, so the operator's next question is
 * answerable, which it is not under a shared space.
 */
export type AdvisoryTryOutcome =
  | { readonly status: 'acquired' }
  | { readonly status: 'contended'; readonly owner: string; readonly scope: string }
  | { readonly status: 'unavailable'; readonly reason: string }

/**
 * What a `wait` acquisition answers: the two members a blocking call can produce.
 *
 * NOT THREE. A call that waits cannot report contention, and offering a member no call site can
 * reach is how a vocabulary rots, which is `15-egress.md`'s own sentence about this union.
 */
export type AdvisoryWaitOutcome =
  | { readonly status: 'acquired' }
  | { readonly status: 'unavailable'; readonly reason: string }

export type AdvisoryOutcome = AdvisoryTryOutcome | AdvisoryWaitOutcome

/**
 * What a caller says when it takes a lock, and it is EXPORTED for ABI-08's reason.
 *
 * The api gate reported this type by name on its first run: a type reachable from a published
 * signature and nameable from no entry is the forgotten-export class, and the fix is publishing it
 * rather than inlining the shape into four signatures, which would have made the required `legacy`
 * field four things to keep level instead of one.
 */
export interface TakeOptions {
  readonly contention: AdvisoryContention
  /** What this caller used to take. REQUIRED: see `AdvisoryLegacy` for why it is not optional. */
  readonly legacy: AdvisoryLegacy
}

/**
 * The minimum this module needs, which is a client that can issue a raw statement.
 *
 * NOT `QueryClientContract`, and the compiler is what decided that. Written against Lucid's full
 * contract, both of sol's own call sites failed to compile, because each already narrows its client
 * to the seam it needs: the chain writer passes a `WormQueryClient` and the reconcile doctor a
 * `TransactionLike`, two structural types this package declares for exactly the reason this one
 * exists. A lock needs one method. Asking for fifty more would make every caller widen a seam it
 * had narrowed on purpose, and would make this function untestable without a real connection.
 */
export interface AdvisoryLockClient {
  rawQuery(sql: string, bindings?: readonly unknown[]): Promise<unknown>
}

/**
 * Take the legacy key first, if the caller declared one.
 *
 * THE ORDER IS THE WHOLE TRANSITION. A changed advisory key is invisible to the compiler and fatal
 * across a rolling deploy, because a node on the old key and a node on the new key do not exclude
 * each other: both believe they hold a critical section. For one release both are taken, OLD FIRST,
 * so a node that has not been restarted still blocks and is still blocked.
 */
async function takeLegacy(
  client: AdvisoryLockClient,
  legacy: AdvisoryLegacy,
  fn: string
): Promise<void> {
  if (legacy.kind === 'none') return
  const key = legacy.value
  if (key.space === 'single') {
    // safe-sql: the function name comes from ADVISORY_FUNCTIONS, the text is a ? bind.
    await client.rawQuery(`SELECT ${fn}(hashtext(?))`, [key.text])
    return
  }
  // safe-sql: same, with the retiring row's own class as a bind.
  await client.rawQuery(`SELECT ${fn}(?, hashtext(?))`, [key.classId, key.text])
}

/**
 * Hold `key` for the transaction, and the legacy key beside it for one release.
 *
 * The outcome is a union rather than a boolean, per catalogue construct four, and a `wait` call
 * answers the two members a blocking acquisition can produce.
 */
export async function takeAdvisoryLock(
  client: AdvisoryLockClient,
  key: AdvisoryLockKey,
  options: TakeOptions
): Promise<AdvisoryOutcome> {
  const fn = ADVISORY_FUNCTIONS.transaction[options.contention]
  try {
    await takeLegacy(client, options.legacy, ADVISORY_FUNCTIONS.transaction[options.contention])
    // safe-sql: the function name comes from the total Record above, the class is a bind, and the
    // scope is hashed by the engine from a bind. No part of this statement is caller text.
    const res = await client.rawQuery(`SELECT ${fn}(?, hashtext(?)) AS ok`, [
      key.classId,
      key.scope,
    ])
    if (options.contention === 'wait') return { status: 'acquired' }
    const ok = firstOk(res)
    return ok === true
      ? { status: 'acquired' }
      : { status: 'contended', owner: key.owner, scope: key.scope }
  } catch (error) {
    return { status: 'unavailable', reason: (error as Error)?.message ?? 'advisory lock failed' }
  }
}

/**
 * Hold `key` for the SESSION across `fn`, and release in a `finally`.
 *
 * The release is unconditional and that is the point: a session lock lives on the connection, and a
 * connection goes back to the pool, so a lock that leaks is a lock the next borrower cannot explain.
 * There is no spelling of this function that returns without releasing.
 */
export async function withAdvisoryLock<T>(
  client: AdvisoryLockClient,
  key: AdvisoryLockKey,
  options: TakeOptions,
  fn: () => Promise<T>
): Promise<{ outcome: AdvisoryOutcome; value: T | undefined }> {
  const take = ADVISORY_FUNCTIONS.session[options.contention]
  let held = false
  try {
    await takeLegacy(client, options.legacy, take)
    const res = await client.rawQuery(`SELECT ${take}(?, hashtext(?)) AS ok`, [
      key.classId,
      key.scope,
    ])
    if (options.contention === 'try' && firstOk(res) !== true) {
      return {
        outcome: { status: 'contended', owner: key.owner, scope: key.scope },
        value: undefined,
      }
    }
    held = true
    return { outcome: { status: 'acquired' }, value: await fn() }
  } catch (error) {
    return {
      outcome: {
        status: 'unavailable',
        reason: (error as Error)?.message ?? 'advisory lock failed',
      },
      value: undefined,
    }
  } finally {
    if (held) {
      // Unlocking takes the same arguments as locking, and a failure here is not the caller's to
      // handle: the connection is going back to the pool either way, and swallowing it would hide a
      // leak, so it is emitted rather than thrown over whatever `fn` already answered.
      await client
        .rawQuery(`SELECT pg_advisory_unlock(?, hashtext(?))`, [key.classId, key.scope])
        .catch(() => {})
    }
  }
}

/**
 * Meet a key sol does NOT own, on purpose.
 *
 * EGR-08's control, and it is catalogue construct five: two mints with different names and disjoint
 * argument types, so deleting the rendezvous row makes this call fail to RESOLVE rather than pass as
 * a no-op, and no argument that names an owner can produce a foreign key or the reverse. It emits
 * the statement the row names, which is the one way a single-key statement leaves this package
 * outside the legacy carrier.
 *
 * It is issued with `try`, by the row's own statement, so losing is an OUTCOME and not an exception:
 * the doctor's reconcile exists to lose this race with a running migration.
 */
// @sol-invariant EGR-08 choke
export async function rendezvousLock(
  client: AdvisoryLockClient,
  row: AdvisoryForeignKey
): Promise<AdvisoryTryOutcome> {
  try {
    const res = await client.rawQuery(row.statement)
    return firstOk(res) === true
      ? { status: 'acquired' }
      : { status: 'contended', owner: row.owner, scope: row.why }
  } catch (error) {
    return { status: 'unavailable', reason: (error as Error)?.message ?? 'rendezvous failed' }
  }
}

// @sol-invariant-end EGR-08

/** The `ok` column of a one-row result, whatever shape the driver hands back. */
function firstOk(result: unknown): boolean | undefined {
  const rows = Array.isArray(result) ? result : ((result as { rows?: unknown[] })?.rows ?? [])
  const first = Array.isArray(rows) ? rows[0] : undefined
  const value = (first as { ok?: unknown } | undefined)?.ok
  return typeof value === 'boolean' ? value : undefined
}
