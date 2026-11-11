import { test } from '@japa/runner'
import AIException from '../../../../src/runtime/ai_exception.js'
import { AI_REDIS_MGET_CHUNK } from '../../../../src/config/constants.js'
import {
  deletedCountOf,
  resolveKeyPrefix,
  scanDelete,
  stripPrefix,
  unlinkAll,
  withDeletedCount,
  type RedisKeyspaceReader,
} from '../../../../src/runtime/redis_keyspace.js'

/**
 * The shared keyspace sweep, which is the code path a right-to-erasure runs on.
 *
 * The failure this file exists to make impossible is not a crash. It is a purge that
 * completes, reports `ok`, reports a count, and deleted nothing, because ioredis
 * applies a configured `keyPrefix` to a `del` argument but not to a `SCAN MATCH`. On
 * a prefixed deployment the obvious implementation matches zero keys forever, and the
 * only symptom is a number nobody was watching.
 *
 * So the double below is a Redis that PREFIXES, the way a configured one does: `scan`
 * sees raw stored keys, and every other command silently prepends the prefix to its
 * arguments. A sweep that forgets either half fails here.
 */

/** A Redis whose commands prefix their key arguments and whose SCAN does not. */
class PrefixedRedis implements RedisKeyspaceReader {
  readonly store = new Map<string, string>()
  readonly deleted: string[] = []
  /** Pages returned per SCAN round trip, so the cursor loop is actually driven. */
  page = 2
  failAfter: number | null = null
  #scans = 0
  #snapshot: string[] = []

  constructor(readonly prefix: string) {}

  get options(): { keyPrefix: string } {
    return { keyPrefix: this.prefix }
  }

  /** Seed a key the way an application write would: prefixed, invisibly. */
  seed(bareKey: string, value: string): void {
    this.store.set(this.prefix + bareKey, value)
  }

  async scan(
    cursor: string | number,
    _matchToken: 'MATCH',
    pattern: string,
    _countToken: 'COUNT',
    _count: number
  ): Promise<[cursor: string, elements: string[]]> {
    this.#scans += 1
    if (this.failAfter !== null && this.#scans > this.failAfter) {
      throw new Error('redis went away mid-sweep')
    }
    // SCAN reports the keys as they are STORED, prefix included, and matches the
    // pattern against those stored names. That asymmetry is the whole subject here.
    //
    // The match list is snapshotted when the cursor opens at '0' and paged from
    // there. A fake that re-read the live keyspace on every page would shift its own
    // indices as the sweep deleted, and the spec would then be measuring the double
    // rather than the sweep. Redis makes the weaker promise that a key present for
    // the whole scan is returned at least once, and a snapshot honours it.
    const start = Number(cursor)
    if (start === 0) {
      const matcher = globToRegExp(pattern)
      this.#snapshot = [...this.store.keys()].filter((key) => matcher.test(key)).sort()
    }
    const slice = this.#snapshot.slice(start, start + this.page)
    const next = start + this.page >= this.#snapshot.length ? '0' : String(start + this.page)
    return [next, slice]
  }

  readonly mgetBatches: number[] = []

  async mget(...keys: string[]): Promise<Array<string | null>> {
    this.mgetBatches.push(keys.length)
    return keys.map((key) => this.store.get(this.prefix + key) ?? null)
  }

  async del(...keys: string[]): Promise<number> {
    let removed = 0
    for (const key of keys) {
      this.deleted.push(key)
      if (this.store.delete(this.prefix + key)) removed += 1
    }
    return removed
  }
}

/**
 * Redis glob semantics, backslash escapes included.
 *
 * The escapes are the part that matters. A sweep that correctly escapes a bracket in
 * a configured keyPrefix would look BROKEN against a double that read the backslash
 * literally, so a matcher that skipped them would have argued for deleting the fix.
 */
function globToRegExp(pattern: string): RegExp {
  let body = ''
  for (let i = 0; i < pattern.length; i += 1) {
    const char = pattern[i]!
    if (char === '\\' && i + 1 < pattern.length) {
      body += escape(pattern[i + 1]!)
      i += 1
    } else if (char === '*') body += '.*'
    else if (char === '?') body += '.'
    else body += escape(char)
  }
  return new RegExp(`^${body}$`)
}

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

test.group('security: the shared keyspace sweep is prefix-correct', () => {
  test('a prefixed deployment still erases, and the delete never double-prefixes', async ({
    assert,
  }) => {
    const redis = new PrefixedRedis('app:')
    redis.seed('ai:mem:t1:a', '1')
    redis.seed('ai:mem:t1:b', '2')
    redis.seed('ai:mem:t1:c', '3')
    redis.seed('ai:mem:t2:a', 'other tenant')

    const removed = await scanDelete({ redis, pattern: 'ai:mem:t1:*' })

    assert.equal(removed, 3)
    // The keys handed to `del` are BARE. Passing the SCAN-returned names straight
    // through would ask Redis to delete `app:app:ai:mem:t1:a`, which removes nothing
    // and still returns a plausible-looking zero.
    assert.deepEqual(redis.deleted.sort(), ['ai:mem:t1:a', 'ai:mem:t1:b', 'ai:mem:t1:c'])
    assert.deepEqual([...redis.store.keys()], ['app:ai:mem:t2:a'])
  })

  test('the cursor is followed to the end, not read once', async ({ assert }) => {
    // Five keys over a page of two. A sweep that took the first page and stopped
    // would report two deletions and leave three behind, which is a partial erasure
    // reported as a complete one.
    const redis = new PrefixedRedis('app:')
    for (const suffix of ['a', 'b', 'c', 'd', 'e']) redis.seed(`ai:cmp:s:t1:${suffix}`, '{}')
    const removed = await scanDelete({ redis, pattern: 'ai:cmp:s:t1:*' })
    assert.equal(removed, 5)
    assert.isEmpty([...redis.store.keys()])
  })

  test('a keyPrefix that is not a string refuses the sweep instead of erasing nothing', async ({
    assert,
  }) => {
    const redis = new PrefixedRedis('app:')
    Object.defineProperty(redis, 'options', { get: () => ({ keyPrefix: 42 }) })
    redis.store.set('app:ai:mem:t1:a', '1')

    // The alternative is the one outcome a right-to-erasure cannot tolerate: a
    // successful-looking sweep of zero keys, indistinguishable from a tenant that had
    // no data. The message names what was not swept so an operator can act on it.
    await assert.rejects(
      () => scanDelete({ redis, pattern: 'ai:mem:t1:*' }),
      /refusing to sweep ai:mem:t1:\*/
    )
    assert.equal(redis.store.size, 1)
  })

  test('a filtered sweep reads the values and deletes only what the predicate picks', async ({
    assert,
  }) => {
    const redis = new PrefixedRedis('')
    redis.seed('ai:cmp:s:t1:one', '{"owner":"alice"}')
    redis.seed('ai:cmp:s:t1:two', '{"owner":"bob"}')
    redis.seed('ai:cmp:s:t1:three', '{"owner":"alice"}')

    const removed = await scanDelete({
      redis,
      pattern: 'ai:cmp:s:t1:*',
      keep: (_key, value) => value !== null && value.includes('"alice"'),
    })

    assert.equal(removed, 2)
    assert.deepEqual([...redis.store.keys()], ['ai:cmp:s:t1:two'])
  })

  test('the predicate sees the BARE key, the same string a delete would take', async ({
    assert,
  }) => {
    // Handing it the prefixed name would make every predicate written against the
    // key layout silently stop matching the moment a deployment sets a prefix.
    const redis = new PrefixedRedis('app:')
    redis.seed('ai:cmp:s:t1:one', '{}')
    const seen: string[] = []
    await scanDelete({
      redis,
      pattern: 'ai:cmp:s:t1:*',
      keep: (key) => {
        seen.push(key)
        return false
      },
    })
    assert.deepEqual(seen, ['ai:cmp:s:t1:one'])
  })

  test('a key that expired between the SCAN and the MGET reads as absent, not as a crash', async ({
    assert,
  }) => {
    // Ordinary, not exceptional: these families all carry a TTL. The predicate is
    // offered `null` and decides; nothing here treats it as a failure.
    const redis = new PrefixedRedis('')
    redis.seed('ai:cmp:s:t1:gone', '{}')
    const original = redis.mget.bind(redis)
    redis.mget = async (...keys: string[]) => {
      redis.store.clear()
      return original(...keys)
    }
    const seen: Array<string | null> = []
    const removed = await scanDelete({
      redis,
      pattern: 'ai:cmp:s:t1:*',
      keep: (_key, value) => {
        seen.push(value)
        return false
      },
    })
    assert.deepEqual(seen, [null])
    assert.equal(removed, 0)
  })

  test('a mid-sweep failure carries out how much it had already deleted', async ({ assert }) => {
    // "Erased nothing" and "erased four hundred and then Redis went away" are
    // different incidents. One is a purge to investigate, the other is a purge to
    // re-run, and a caller that cannot tell them apart reports the wrong one.
    const redis = new PrefixedRedis('')
    for (const suffix of ['a', 'b', 'c', 'd']) redis.seed(`ai:mem:t1:${suffix}`, '1')
    redis.page = 2
    redis.failAfter = 1

    let thrown: unknown
    try {
      await scanDelete({ redis, pattern: 'ai:mem:t1:*' })
    } catch (error) {
      thrown = error
    }
    assert.instanceOf(thrown, Error)
    assert.equal(deletedCountOf(thrown), 2)
  })

  test('the partial count survives the wrapper this package actually throws', async ({
    assert,
  }) => {
    // AIException takes `{ cause }` and stores it on `originalError` WITHOUT handing it
    // to Error, so on the real path `error.cause` is undefined. A reader that knew only
    // the standard name compiled, read well, and returned zero every single time.
    const raw = withDeletedCount(new Error('driver failed'), 7)
    const real = new AIException('companion_unavailable', 'not answering', { cause: raw })
    assert.isUndefined((real as { cause?: unknown }).cause, 'the premise of this test')
    assert.equal(deletedCountOf(real), 7)
  })

  test('the partial count survives a standard cause chain too', async ({ assert }) => {
    const raw = withDeletedCount(new Error('driver failed'), 7)
    const wrapped = new Error('the store is not answering', { cause: raw })
    assert.equal(deletedCountOf(wrapped), 7)
    // One hop and no further, so a count from an unrelated error further down the
    // chain is never picked up and reported as this sweep's.
    assert.equal(deletedCountOf(new Error('outer', { cause: wrapped })), 0)
    assert.equal(deletedCountOf(new Error('plain')), 0)
    assert.equal(deletedCountOf('a thrown string'), 0)
  })

  test('UNLINK is preferred and DEL is the fallback, not the other way round', async ({
    assert,
  }) => {
    // UNLINK frees the memory off the main thread. It is Redis 4+, so a backend that
    // does not expose it must still be erasable rather than silently skipped.
    const calls: string[] = []
    const withUnlink = {
      async unlink(...keys: string[]) {
        calls.push(`unlink:${keys.join(',')}`)
        return keys.length
      },
      async del(...keys: string[]) {
        calls.push(`del:${keys.join(',')}`)
        return keys.length
      },
    }
    assert.equal(await unlinkAll(withUnlink, ['a', 'b']), 2)
    assert.deepEqual(calls, ['unlink:a,b'])

    const olderRedis = {
      async del(...keys: string[]) {
        calls.push(`del:${keys.join(',')}`)
        return keys.length
      },
    }
    assert.equal(await unlinkAll(olderRedis, ['c']), 1)
    assert.deepEqual(calls, ['unlink:a,b', 'del:c'])
  })

  test('a page of values is read in bounded chunks, never all at once', async ({ assert }) => {
    // A scan page is a thousand key NAMES, which costs nothing. Their VALUES are whole
    // records, and a companion session record carries a base64 payload that can reach
    // about 1.4 MiB, so one MGET over a full page would ask this process to hold well
    // over a gigabyte, on the code path an operator runs when something is already
    // wrong.
    const redis = new PrefixedRedis('')
    redis.page = 200
    for (let index = 0; index < 200; index += 1) redis.seed(`ai:cmp:s:t1:${index}`, '{}')

    await scanDelete({ redis, pattern: 'ai:cmp:s:t1:*', keep: () => false })

    assert.isAbove(redis.mgetBatches.length, 1, 'the page was read in one go')
    assert.isAtMost(
      Math.max(...redis.mgetBatches),
      AI_REDIS_MGET_CHUNK,
      'a chunk read more values at once than the bound allows'
    )
  })

  test('a keyPrefix carrying a glob metacharacter still matches its own keys', async ({
    assert,
  }) => {
    // A host that namespaces with `app[eu]:` writes keys containing those literal
    // brackets, but Redis reads them in a MATCH as a character class. Unescaped, the
    // pattern matches nothing, the sweep reports a clean zero, and the erasure that
    // did not happen looks exactly like a tenant that had no data.
    const redis = new PrefixedRedis('app[eu]:')
    redis.seed('ai:mem:t1:a', '1')
    redis.seed('ai:mem:t1:b', '2')
    const removed = await scanDelete({ redis, pattern: 'ai:mem:t1:*' })
    assert.equal(removed, 2)
    assert.isEmpty([...redis.store.keys()])
  })

  test('a client with no options concept simply does not prefix', async ({ assert }) => {
    assert.equal(resolveKeyPrefix({}, 'anything'), '')
    assert.equal(resolveKeyPrefix({ options: {} }, 'anything'), '')
    assert.equal(resolveKeyPrefix({ options: { keyPrefix: 'app:' } }, 'anything'), 'app:')
    // A key that somehow does not carry the prefix comes back untouched rather than
    // losing its first characters to a blind slice.
    assert.equal(stripPrefix('app:key', 'app:'), 'key')
    assert.equal(stripPrefix('key', 'app:'), 'key')
  })
})
