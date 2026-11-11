import { test } from '@japa/runner'
import AiCompanionSessionStore, {
  companionLeaseKey,
  companionSessionKey,
  companionTokenKey,
  companionTombstoneKey,
} from '../../../../src/companion/companion_session.js'
import { serializeCompanionSession } from '../../../../src/companion/companion_envelope.js'
import { FakeCompanionRedis } from '../../../helpers/companion_doubles.js'
import type { AiRedisCompanion } from '../../../../src/runtime/redis_seam.js'
import AIException from '../../../../src/runtime/ai_exception.js'
import { MAX_AI_COMPANION_SESSION_TTL_MS } from '../../../../src/config/constants.js'

/**
 * Right-to-erasure over the companion session, which is the one store in this
 * package whose key layout was chosen by somebody else.
 *
 * The phone knows a tenant, a session id and a token, and can never know who owns the
 * session, so the record has to be addressed by its id with the owner INSIDE it. That
 * single constraint is why a user-scoped erasure here reads records to match them
 * instead of deleting a pattern, and why nearly everything below is about the two
 * ways a record can be recognised and the ways a sweep can quietly miss one.
 */

const TENANT = '11111111-1111-4111-8111-111111111111'
const OTHER_TENANT = '22222222-2222-4222-8222-222222222222'
const ALICE = 'a'.repeat(64)
const BOB = 'b'.repeat(64)
const ALICE_HASH = 'f'.repeat(64)
const BOB_HASH = 'e'.repeat(64)

function makeStore(redis: FakeCompanionRedis): AiCompanionSessionStore {
  return new AiCompanionSessionStore({
    redis: async () => redis as unknown as AiRedisCompanion,
    now: () => redis.now,
  })
}

/** Seed one session plus the pairing token and lease that ride with it. */
async function seed(
  redis: FakeCompanionRedis,
  options: {
    tenantId?: string
    sessionId: string
    owner: string
    principalHash?: string | null
    openedAt?: number
  }
): Promise<void> {
  const tenantId = options.tenantId ?? TENANT
  const openedAt = options.openedAt ?? redis.now
  await redis.set(
    companionSessionKey(tenantId, options.sessionId),
    serializeCompanionSession({
      owner: options.owner,
      principalHash: options.principalHash ?? null,
      openedAt,
      expiresAt: openedAt + 60_000,
      rev: 0,
      payload: null,
    }),
    'PX',
    60_000
  )
  await redis.set(companionTokenKey(tenantId, options.sessionId, 'd'.repeat(64)), '1', 'PX', 60_000)
  await redis.set(companionLeaseKey(tenantId, options.owner), 'lease', 'PX', 60_000)
}

/** Every companion key present, sorted, so a survivor is named rather than counted. */
function keysOf(redis: FakeCompanionRedis): string[] {
  return [...redis.values.keys(), ...redis.sets.keys()].sort()
}

test.group('security: a companion purge reaches every key family', () => {
  test('a tenant purge erases sessions, pairing tokens and leases', async ({ assert }) => {
    const redis = new FakeCompanionRedis()
    const store = makeStore(redis)
    await seed(redis, { sessionId: 's1', owner: ALICE })
    await seed(redis, { sessionId: 's2', owner: BOB })

    const removed = await store.purgeTenant({ tenantId: TENANT })

    // Six keys: two records, two tokens, two leases. A sweep that covered only the
    // session family would report two and leave four behind, and the four it left
    // are the ones nobody thinks to look for.
    assert.equal(removed, 6)
    assert.deepEqual(
      keysOf(redis),
      [companionTombstoneKey(TENANT)],
      'nothing survives except the mark the purge itself armed'
    )
  })

  test('the tombstone the purge arms is not swept by the purge that armed it', async ({
    assert,
  }) => {
    // A tempting single pattern over the discriminator segment would have matched all
    // four families at once and deleted the high-water mark on its way past, which
    // leaves an in-flight handoff free to land behind the sweep.
    const redis = new FakeCompanionRedis()
    const store = makeStore(redis)
    await seed(redis, { sessionId: 's1', owner: ALICE })

    await store.purgeTenant({ tenantId: TENANT })

    assert.equal(redis.values.get(companionTombstoneKey(TENANT)), String(redis.now))
    assert.equal(
      redis.ttlOf(companionTombstoneKey(TENANT)),
      MAX_AI_COMPANION_SESSION_TTL_MS,
      'armed for the CEILING lifetime, because a purge does not know what TTL each live session was opened under'
    )
  })

  test('the mark is armed BEFORE anything is deleted', async ({ assert }) => {
    // For as long as a sweep runs, a phone can still post to a session it has not
    // reached yet. Arming afterwards would leave that whole window open, and on a
    // tenant with real traffic the window is not small.
    const redis = new FakeCompanionRedis()
    const store = makeStore(redis)
    await seed(redis, { sessionId: 's1', owner: ALICE })
    redis.commands.length = 0

    await store.purgeTenant({ tenantId: TENANT })

    const armed = redis.commands.findIndex((c) =>
      c.startsWith(`set:${companionTombstoneKey(TENANT)}`)
    )
    const firstDelete = redis.commands.findIndex((c) => c.startsWith('del:'))
    assert.isAbove(armed, -1, 'the mark was armed')
    assert.isAbove(firstDelete, armed, 'and it was armed before the first delete went out')
  })

  test('a tenant purge does not reach into the tenant next door', async ({ assert }) => {
    // ANTI-INERT for every assertion above: a sweep whose glob was one segment too
    // wide would pass all of them and erase the neighbours as well.
    const redis = new FakeCompanionRedis()
    const store = makeStore(redis)
    await seed(redis, { sessionId: 's1', owner: ALICE })
    await seed(redis, { tenantId: OTHER_TENANT, sessionId: 's9', owner: ALICE })

    await store.purgeTenant({ tenantId: TENANT })

    assert.isDefined(redis.values.get(companionSessionKey(OTHER_TENANT, 's9')))
    assert.isDefined(redis.values.get(companionLeaseKey(OTHER_TENANT, ALICE)))
  })

  test('a user purge takes that principal and leaves everybody else alone', async ({ assert }) => {
    const redis = new FakeCompanionRedis()
    const store = makeStore(redis)
    await seed(redis, { sessionId: 's1', owner: ALICE, principalHash: ALICE_HASH })
    await seed(redis, { sessionId: 's2', owner: BOB, principalHash: BOB_HASH })

    const removed = await store.purgeUser({
      tenantId: TENANT,
      owner: ALICE,
      principalHash: ALICE_HASH,
    })

    assert.equal(removed, 2, 'her session record and her lease')
    assert.isUndefined(redis.values.get(companionSessionKey(TENANT, 's1')))
    assert.isUndefined(redis.values.get(companionLeaseKey(TENANT, ALICE)))
    assert.isDefined(redis.values.get(companionSessionKey(TENANT, 's2')), "Bob's session stands")
    assert.isDefined(redis.values.get(companionLeaseKey(TENANT, BOB)), "Bob's lease stands")
  })

  test('either identifier alone is enough to recognise a record', async ({ assert }) => {
    // The two exist for different reasons and fail in different situations. The MAC
    // is keyed by the app key, so it is safe as a key segment and useless after a
    // rotation; the hash is rotation-proof and is the value the audit trail already
    // chose. Matching on one alone is a right-to-erasure with a hole in it, and the
    // hole is invisible because both matchers agree in the ordinary case.
    const redis = new FakeCompanionRedis()
    const store = makeStore(redis)
    // Written before a key rotation: the MAC no longer matches, the hash still does.
    await seed(redis, { sessionId: 'old', owner: 'c'.repeat(64), principalHash: ALICE_HASH })
    // Written with no principal recorded: only the MAC can find it.
    await seed(redis, { sessionId: 'new', owner: ALICE, principalHash: null })

    await store.purgeUser({ tenantId: TENANT, owner: ALICE, principalHash: ALICE_HASH })

    assert.isUndefined(redis.values.get(companionSessionKey(TENANT, 'old')), 'matched by hash')
    assert.isUndefined(redis.values.get(companionSessionKey(TENANT, 'new')), 'matched by MAC')
  })

  test('a record with no principal is not matched by a purge that has none either', async ({
    assert,
  }) => {
    // Two nulls comparing equal would make one careless call erase the tenant.
    const redis = new FakeCompanionRedis()
    const store = makeStore(redis)
    await seed(redis, { sessionId: 's1', owner: BOB, principalHash: null })

    const removed = await store.purgeUser({ tenantId: TENANT, owner: ALICE, principalHash: null })

    assert.equal(removed, 0)
    assert.isDefined(redis.values.get(companionSessionKey(TENANT, 's1')))
  })

  test('a user purge arms a mark for that user only', async ({ assert }) => {
    const redis = new FakeCompanionRedis()
    const store = makeStore(redis)
    await seed(redis, { sessionId: 's1', owner: ALICE, principalHash: ALICE_HASH })

    await store.purgeUser({ tenantId: TENANT, owner: ALICE, principalHash: ALICE_HASH })

    assert.equal(redis.values.get(companionTombstoneKey(TENANT, ALICE)), String(redis.now))
    assert.isUndefined(
      redis.values.get(companionTombstoneKey(TENANT)),
      'a tenant-wide mark would drop every other user handoff in flight'
    )
  })

  test('a record this build cannot read fails the purge instead of being skipped or deleted', async ({
    assert,
  }) => {
    // Skipping it under-erases and still reports ok. Deleting it destroys a third
    // party's live session on the strength of a record we admit we could not read.
    // Failing is the only answer that is neither, and what causes it is a rolling
    // deploy, so the retry after the rollout succeeds.
    const redis = new FakeCompanionRedis()
    const store = makeStore(redis)
    await seed(redis, { sessionId: 's1', owner: ALICE, principalHash: ALICE_HASH })
    await redis.set(companionSessionKey(TENANT, 'future'), '{"v":99}', 'PX', 60_000)

    let thrown: unknown
    try {
      await store.purgeUser({ tenantId: TENANT, owner: ALICE, principalHash: ALICE_HASH })
    } catch (error) {
      thrown = error
    }
    assert.instanceOf(thrown, AIException)
    assert.equal((thrown as AIException).aiCode, 'companion_payload_unreadable')
    assert.isDefined(
      redis.values.get(companionSessionKey(TENANT, 'future')),
      'and the record it could not read is still there, not destroyed on a guess'
    )
    // The sweep finished first, so the person got everything we COULD attribute and
    // the operator gets a true count beside the failure.
    assert.isUndefined(redis.values.get(companionSessionKey(TENANT, 's1')))
    assert.equal((thrown as { deletedCount?: number }).deletedCount, 1)
  })

  test('the unreadable refusal keeps its own code through the resilience runner', async ({
    assert,
  }) => {
    // A throw from inside the sweep predicate travels out through whatever runner the
    // host wired, and that runner treats a throw from the work it wraps as the
    // DEPENDENCY failing. Left that way, a rolling deploy would reach the operator as
    // `companion_unavailable` and would count against the Redis breaker: a healthy
    // store getting blamed, and a circuit that can trip on a deploy.
    const redis = new FakeCompanionRedis()
    const store = new AiCompanionSessionStore({
      redis: async () => redis as unknown as AiRedisCompanion,
      now: () => redis.now,
      runResilient: async (opts) => {
        try {
          return await opts.run()
        } catch {
          throw new AIException('companion_unavailable', 'the dependency is not answering')
        }
      },
    })
    await redis.set(companionSessionKey(TENANT, 'future'), '{"v":99}', 'PX', 60_000)

    let thrown: unknown
    try {
      await store.purgeUser({ tenantId: TENANT, owner: ALICE, principalHash: ALICE_HASH })
    } catch (error) {
      thrown = error
    }
    assert.equal((thrown as AIException).aiCode, 'companion_payload_unreadable')
  })

  test('a purge that fails partway reports what it had already removed', async ({ assert }) => {
    // "Erased nothing" and "erased some and then Redis went away" are different
    // incidents. The compliance summary reads this number, so a caller that lost it
    // would tell an operator the purge never started.
    const redis = new FakeCompanionRedis()
    const store = makeStore(redis)
    await seed(redis, { sessionId: 's1', owner: ALICE })
    const realDel = redis.del.bind(redis)
    let deletes = 0
    redis.del = async (...keys: string[]) => {
      deletes += 1
      if (deletes > 1) throw new Error('redis went away')
      return realDel(...keys)
    }

    let thrown: unknown
    try {
      await store.purgeTenant({ tenantId: TENANT })
    } catch (error) {
      thrown = error
    }
    assert.instanceOf(thrown, AIException)
    assert.equal((thrown as { deletedCount?: number }).deletedCount, 1)
  })

  test('a user purge that dies on the lease still reports the sessions it erased', async ({
    assert,
  }) => {
    // The lease delete is the one step outside the sweep, so it is the one that can
    // silently drop the running total. An operator reading zero here would go looking
    // for a purge that never started, when in fact every session record was gone.
    const redis = new FakeCompanionRedis()
    const store = makeStore(redis)
    await seed(redis, { sessionId: 's1', owner: ALICE, principalHash: ALICE_HASH })
    const realDel = redis.del.bind(redis)
    redis.del = async (...keys: string[]) => {
      if (keys[0] === companionLeaseKey(TENANT, ALICE)) throw new Error('redis went away')
      return realDel(...keys)
    }

    let thrown: unknown
    try {
      await store.purgeUser({ tenantId: TENANT, owner: ALICE, principalHash: ALICE_HASH })
    } catch (error) {
      thrown = error
    }
    assert.instanceOf(thrown, AIException)
    assert.equal((thrown as { deletedCount?: number }).deletedCount, 1)
  })

  test('an erased session is not brought back by a write that read it first', async ({
    assert,
  }) => {
    // The tombstone cannot close this one. A handoff reads the record and the mark
    // together, so a purge landing AFTER both and before the write is invisible to
    // it. What decides it is the write itself refusing to create a key that is gone.
    const redis = new FakeCompanionRedis()
    const store = makeStore(redis)
    await seed(redis, { sessionId: 's1', owner: ALICE, principalHash: ALICE_HASH })

    // Read the record the way an attach does, then erase underneath it.
    const record = await store.read({ tenantId: TENANT, sessionId: 's1' })
    assert.isDefined(record)
    await store.purgeTenant({ tenantId: TENANT })

    const outcome = await store.attachPayload({
      tenantId: TENANT,
      sessionId: 's1',
      payload: {
        mediaType: 'image/png',
        data: 'AAAA',
        byteLength: 3,
        receivedAt: redis.now,
      },
    })
    assert.equal(outcome, 'no_session')
    assert.isUndefined(
      redis.values.get(companionSessionKey(TENANT, 's1')),
      'the erased record stayed erased'
    )
  })

  test('a tenant id that is not an identifier never becomes a glob', async ({ assert }) => {
    // A purge builds a PATTERN out of the tenant id, which is the one place an id
    // stops being a key segment. An id carrying a wildcard would widen the sweep past
    // its own tenant, and in a delete that is a cross-tenant erasure.
    const redis = new FakeCompanionRedis()
    const store = makeStore(redis)
    await seed(redis, { sessionId: 's1', owner: ALICE })

    await assert.rejects(() => store.purgeTenant({ tenantId: '*' }))
    await assert.rejects(() =>
      store.purgeUser({ tenantId: '*', owner: ALICE, principalHash: ALICE_HASH })
    )
    assert.isDefined(redis.values.get(companionSessionKey(TENANT, 's1')))
    // And the refusal comes BEFORE anything is written. Arming the mark first would
    // leave a key behind under whatever string the caller passed, on a purge that then
    // refused to run at all.
    assert.deepEqual(
      [...redis.values.keys()].filter((key) => key.startsWith('ai:cmp:tomb:')),
      []
    )
  })
})
