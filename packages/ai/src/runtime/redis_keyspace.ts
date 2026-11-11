import { AI_REDIS_MGET_CHUNK, AI_REDIS_SCAN_BATCH } from '../config/constants.js'

/**
 * Prefix-correct keyspace sweeps: the one place in this package that knows how to
 * erase a family of Redis keys without lying about how many it erased.
 *
 * It exists because of a single asymmetry in ioredis, and that asymmetry is the whole
 * reason this file is shared rather than copied. A configured `keyPrefix` is applied
 * to the KEY ARGUMENTS of a command (`get`, `set`, `del`, `unlink`, `mget` all get it
 * for free), but it is NOT applied to the `MATCH` pattern of a `SCAN`, because that
 * pattern is data, not a key. So a purge written the obvious way, `SCAN MATCH
 * ai:mem:<tenant>:*`, matches nothing at all on a deployment that sets a prefix, sweeps
 * zero keys, and reports a cheerful `ok`. A right-to-erasure that erased nothing and
 * said so is the worst failure this package can have, and it is invisible: the only
 * observable difference from "this tenant had no data" is a count nobody checks.
 *
 * Conversation memory got this right first. When the companion session became the
 * second key family with an erasure obligation, the choice was to copy those thirty
 * lines or to lift them, and a copy that drifts is exactly how one of two families
 * quietly stops being purged. So the sweep lives here, both families call it, and the
 * prefix handling has one implementation to get wrong.
 *
 * Three properties every caller inherits:
 *
 *  - The `MATCH` is prefixed by hand and the prefix is stripped back off before the
 *    delete, which re-applies it. Round trip, no double prefix, no miss.
 *  - A prefix that cannot be resolved THROWS. A malformed `keyPrefix` is the one case
 *    where returning zero would be indistinguishable from success, so it is refused
 *    loudly instead.
 *  - A mid-sweep failure carries its partial count out on the error (`deletedCount`),
 *    so the compliance summary can say "N deleted, then failed" rather than picking
 *    between a lie and a blank.
 *
 * There is deliberately no read-only `scanKeys` beside the delete. One was written and
 * removed: nothing called it, and an exported helper with no caller is uncovered lines
 * plus a docblock nobody is checking against a real use.
 *
 * Deliberately structural about its client: the types below are the command slice a
 * sweep uses and nothing else, so a test double implements five methods rather than
 * ioredis.
 */

/** The command slice a pattern sweep needs. Both `AiRedisMemory` and `AiRedisCompanion` widen it. */
export interface RedisKeyspace {
  /** Cursor scan, always issued as `SCAN cursor MATCH pattern COUNT n`. */
  scan(
    cursor: string | number,
    matchToken: 'MATCH',
    pattern: string,
    countToken: 'COUNT',
    count: number
  ): Promise<[cursor: string, elements: string[]]>
  /** Delete a batch; the removed count is what a purge reports. */
  del(...keys: string[]): Promise<number>
  /**
   * `UNLINK` (lazy delete) when the server has it. Optional because it is Redis 4+
   * and not every compatible backend exposes it, so the sweep feature-detects.
   */
  unlink?(...keys: string[]): Promise<number>
  /** Connection options; the sweep reads `options.keyPrefix` off it. */
  options?: { keyPrefix?: unknown }
}

/**
 * A keyspace whose VALUES can be read, which a filtered sweep requires.
 *
 * Separated from {@link RedisKeyspace} so the requirement is a compile error rather
 * than a runtime one: a caller that passes a `keep` predicate is asking for an `MGET`,
 * and a client that cannot `MGET` should not typecheck against that call rather than
 * discovering it mid-erasure.
 */
export interface RedisKeyspaceReader extends RedisKeyspace {
  /** Read a batch of values; a key that vanished between SCAN and MGET reads as `null`. */
  mget(...keys: string[]): Promise<Array<string | null>>
}

/**
 * Whether a scanned key should be deleted, given its value.
 *
 * `value` is `null` when the key was gone by the time the `MGET` landed, which is
 * ordinary: a TTL can expire mid-sweep. It is a STRING that the predicate cannot make
 * sense of that deserves a decision, and the decision belongs to the caller, not here.
 * A predicate is allowed to throw for that case, and the throw comes out of the sweep
 * carrying the partial count like any other failure.
 */
export type RedisKeyFilter = (key: string, value: string | null) => boolean

/** What a sweep takes. `keep` upgrades the client requirement, which is the point. */
export type ScanDeleteOptions =
  | {
      readonly redis: RedisKeyspace
      readonly pattern: string
      readonly count?: number
      readonly keep?: undefined
    }
  | {
      readonly redis: RedisKeyspaceReader
      readonly pattern: string
      readonly count?: number
      readonly keep: RedisKeyFilter
    }

/**
 * The configured ioredis `keyPrefix`, so a `SCAN MATCH` can be prefixed by hand.
 *
 * A real ioredis always exposes `options.keyPrefix` (default `''`), and a client with
 * no `options` concept does not prefix, so both read as `''`. Only a prefix that is
 * PRESENT but not a string is unresolvable, and that one case throws: a sweep that
 * could silently miss every prefixed key must fail loudly rather than return a false
 * zero. `subject` names what is being refused, so the operator reads which family did
 * not get erased instead of a generic complaint.
 */
export function resolveKeyPrefix(
  redis: { options?: { keyPrefix?: unknown } },
  subject: string
): string {
  const prefix = redis?.options?.keyPrefix
  if (prefix === undefined || prefix === null) return ''
  if (typeof prefix !== 'string') {
    throw new Error(
      `[ai] refusing to sweep ${subject}: the Redis keyPrefix is set to a non-string value, so a ` +
        'SCAN MATCH could silently miss prefixed keys (a right-to-erasure that erased nothing).'
    )
  }
  return prefix
}

/**
 * Escape the Redis glob metacharacters in a literal string.
 *
 * Only the PREFIX goes through this, never the pattern, because the pattern's `*` is
 * the whole point of a sweep. The prefix is a literal the host configured, and a host
 * that namespaces with something like `app[eu]:` would otherwise have every MATCH read
 * its brackets as a character class, match nothing, and report a clean erasure of zero
 * keys. That is the exact failure this module exists to prevent, arriving through a
 * door nobody was watching.
 */
function escapeGlob(literal: string): string {
  return literal.replace(/[\\*?[\]]/g, (char) => `\\${char}`)
}

/** Strip a known prefix so a SCAN-returned (prefixed) key can be handed to `del`/`unlink`, which re-apply it. */
export function stripPrefix(key: string, prefix: string): string {
  return key.startsWith(prefix) ? key.slice(prefix.length) : key
}

/**
 * Stamp how many keys a failing sweep had already removed onto the error itself.
 *
 * A count that travels on the error is the only way a caller can tell "erased nothing"
 * from "erased four hundred and then Redis went away", and those are different
 * incidents: the first is a purge to investigate, the second is a purge to re-run.
 * The property rides on the error rather than being returned because the sweep has to
 * fail. Swallowing the failure to return a number would report a partial erasure as
 * a complete one.
 *
 * Total by contract: a thrown primitive (rare, but legal) has nowhere to carry it, and
 * losing the count is not worth turning into a second failure.
 */
export function withDeletedCount<E>(error: E, deleted: number): E {
  if (error && typeof error === 'object') {
    ;(error as { deletedCount?: number }).deletedCount = deleted
  }
  return error
}

/**
 * Read that count back, following ONE wrapping hop.
 *
 * The hop is what makes this worth a function. A store wraps a driver failure in its
 * own typed refusal, so by the time a caller sees the error the count is one level
 * down; a reader that only looked at the top would find nothing and silently report a
 * partial erasure as zero.
 *
 * BOTH names, and that is not belt-and-braces. `AIException` accepts `{ cause }` and
 * stores it on `originalError` without handing it to `Error`, so on the real path
 * `error.cause` is undefined and only `originalError` holds anything. A reader that
 * knew about the standard name alone would compile, read well, and return zero every
 * single time, which is the worst shape a bug can take: an honest-looking number that
 * is always wrong in the same direction.
 *
 * One hop and no further. A chain walked to the bottom would start picking up counts
 * from errors that are not this sweep's.
 */
export function deletedCountOf(error: unknown): number {
  const wrapper = error as { cause?: unknown; originalError?: unknown } | null
  for (const candidate of [error, wrapper?.cause, wrapper?.originalError]) {
    const count = (candidate as { deletedCount?: unknown } | null)?.deletedCount
    if (typeof count === 'number' && Number.isFinite(count)) return count
  }
  return 0
}

/** `UNLINK` a batch (non-blocking on the server), falling back to `DEL` on a pre-4.0 Redis. Returns the count. */
export async function unlinkAll(
  redis: Pick<RedisKeyspace, 'del' | 'unlink'>,
  keys: string[]
): Promise<number> {
  try {
    if (typeof redis.unlink === 'function') return await redis.unlink(...keys)
  } catch {
    // UNLINK is Redis 4+; fall through to DEL.
  }
  return redis.del(...keys)
}

/**
 * Delete every key matching `pattern`, optionally only those whose value `keep` picks.
 * Returns the number removed.
 *
 * `SCAN` never `KEYS`: the latter blocks the server for the length of the keyspace,
 * which on a shared Redis is an outage for everything else the host runs, and a purge
 * is not urgent enough to buy with one.
 *
 * The filtered form reads each page's values with one `MGET` rather than a `GET` per
 * key, which is what keeps a user-scoped erasure over a shared family to two round
 * trips per page instead of a hundred. A key that expired between the `SCAN` and the
 * `MGET` reads as `null` and is offered to the predicate as such, because it is
 * already gone: nothing to erase and nothing to report.
 *
 * On a mid-sweep failure the partial count rides out on the thrown error as
 * `deletedCount`, so a caller can report "N deleted (partial)" honestly. Every delete
 * here is idempotent, so the retry that follows converges.
 */
export async function scanDelete(options: ScanDeleteOptions): Promise<number> {
  const { redis, pattern } = options
  const prefix = resolveKeyPrefix(redis, pattern)
  const match = escapeGlob(prefix) + pattern
  const batch = options.count ?? AI_REDIS_SCAN_BATCH
  let cursor = '0'
  let deleted = 0
  try {
    do {
      const [next, keys] = await redis.scan(cursor, 'MATCH', match, 'COUNT', batch)
      cursor = next
      if (keys.length === 0) continue
      const bare = prefix ? keys.map((key) => stripPrefix(key, prefix)) : keys
      const doomed = options.keep ? await select(options.redis, bare, options.keep) : bare
      if (doomed.length > 0) deleted += await unlinkAll(redis, doomed)
    } while (cursor !== '0')
  } catch (error) {
    throw withDeletedCount(error, deleted)
  }
  return deleted
}

/**
 * The keys of one scanned page whose values the predicate picks, read in chunks.
 *
 * The chunk is not tidiness. A SCAN page is a thousand key NAMES, which is nothing,
 * but their values are whole records, and a companion session record carries a
 * base64 payload that can reach about 1.4 MiB. One `MGET` over a full page would ask
 * Redis to serialize, and this process to hold, well over a gigabyte, on the one code
 * path an operator runs when something has already gone wrong. Reading a page in
 * chunks costs a few more round trips and bounds the peak.
 *
 * A number rather than a byte budget, because sizes are not knowable before the read.
 * The arithmetic behind it: {@link AI_REDIS_MGET_CHUNK} times the largest record this
 * package will store is the worst case held at once.
 */
async function select(
  redis: RedisKeyspaceReader,
  keys: string[],
  keep: RedisKeyFilter
): Promise<string[]> {
  const picked: string[] = []
  for (let start = 0; start < keys.length; start += AI_REDIS_MGET_CHUNK) {
    const chunk = keys.slice(start, start + AI_REDIS_MGET_CHUNK)
    const values = await redis.mget(...chunk)
    for (const [index, key] of chunk.entries()) {
      // A short reply reads as absent rather than as an index error: `mget` is
      // documented to answer positionally, and a backend that answers otherwise must
      // not be able to turn a purge into a crash.
      if (keep(key, values[index] ?? null)) picked.push(key)
    }
  }
  return picked
}
