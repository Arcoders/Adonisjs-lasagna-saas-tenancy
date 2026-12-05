import { test } from '@japa/runner'
import {
  __resetSatelliteAdvisoryOwnersForTests,
  ADVISORY_CLASSES,
  ADVISORY_FOREIGN_KEYS,
  ADVISORY_LOCK_OWNERS,
  advisoryAllocations,
  advisoryLockKey,
  assertAdvisoryOwnersDisjoint,
  legacyAdvisoryKey,
  registerSatelliteAdvisoryOwner,
  SATELLITE_ADVISORY_CLASS_BAND,
  SOL_ADVISORY_CLASS_BAND,
} from '../../../../src/sdk/advisory_lock_key.js'
import {
  ADVISORY_FUNCTIONS,
  rendezvousLock,
  takeAdvisoryLock,
  withAdvisoryLock,
  type AdvisoryLockClient,
} from '../../../../src/isolation/advisory_lock.js'

/**
 * EGR-07 and EGR-08: an advisory lock key is minted from an allocated owner or it does not exist.
 *
 * ## WHAT THIS IS ABOUT, AND IT IS NOT THE COLLISION EVERYBODY EXPECTS
 *
 * Two distinct scopes hashing to one key over-serialize, which is a latency event and never a
 * correctness failure on its own. The dangerous shape is the INVERSE: two writers that must share a
 * key deriving different ones, through a typo in a prefix, a renumbering half-deployed, or a lock
 * silently changing duration, which leaves a critical section unguarded while both sides believe it
 * is held. A convention cannot tell those apart; a partition can, because under it the first is
 * confined to one owner and the second is a compile error.
 *
 * ## THE CLIENT IS A DOUBLE AND THE SUBJECT IS THE STATEMENT
 *
 * What these cases assert is which SQL leaves this package and with which bindings, which a double
 * answers exactly. What a double cannot answer is whether PostgreSQL's single-key and two-key spaces
 * are really disjoint, which EGR-07's honesty bound names as the assumption it rests on and which
 * the `pg_locks` observation in the integration tier is what turns into a fact.
 */

/** Records every statement and binding, which is the whole subject of these cases. */
function recorder(answers: { ok?: boolean } = {}): AdvisoryLockClient & {
  calls: Array<{ sql: string; bindings: readonly unknown[] }>
} {
  const calls: Array<{ sql: string; bindings: readonly unknown[] }> = []
  return {
    calls,
    async rawQuery(sql: string, bindings: readonly unknown[] = []) {
      calls.push({ sql, bindings })
      return { rows: [{ ok: answers.ok ?? true }] }
    },
  }
}

test.group('EGR-07: the allocation', (group) => {
  group.each.setup(() => {
    __resetSatelliteAdvisoryOwnersForTests()
    return () => __resetSatelliteAdvisoryOwnersForTests()
  })

  test('every owner has a class, and every class is inside sol band', ({ assert }) => {
    // The total `Record` is a compile-time control and the compiler holds it; what this asserts is
    // the half the `Record` cannot, that the numbers it carries are in the band the partition rests
    // on. A class outside the band can collide with a satellite's.
    for (const owner of ADVISORY_LOCK_OWNERS) {
      const classId = ADVISORY_CLASSES[owner]
      assert.isAtLeast(classId, SOL_ADVISORY_CLASS_BAND.min, `${owner} is below sol band`)
      assert.isAtMost(classId, SOL_ADVISORY_CLASS_BAND.max, `${owner} is above sol band`)
    }
  })

  test('the two bands do not overlap, which is what makes the partition arithmetic', ({
    assert,
  }) => {
    assert.isTrue(
      SOL_ADVISORY_CLASS_BAND.max < SATELLITE_ADVISORY_CLASS_BAND.min ||
        SATELLITE_ADVISORY_CLASS_BAND.max < SOL_ADVISORY_CLASS_BAND.min,
      'the bands overlap, so a satellite can claim a class sol already uses'
    )
  })

  test('an unallocated owner cannot mint a key at all', ({ assert }) => {
    // The state the whole module exists to make unreachable: a key in a space nobody allocated.
    assert.throws(() => advisoryLockKey('not_an_owner', 'scope'), /not an allocated owner/)
  })

  test('a minted key carries its owner and class, so a contended outcome can name them', ({
    assert,
  }) => {
    const key = advisoryLockKey('audit_chain', 'tenant_audit_logs:t1')
    assert.equal(key.owner, 'audit_chain')
    assert.equal(key.classId, ADVISORY_CLASSES.audit_chain)
    assert.equal(key.scope, 'tenant_audit_logs:t1')
  })

  test('a satellite registers into its band and then may mint', ({ assert }) => {
    // Section 7 decision 6: a reserved band with a boot assertion, not a row per known satellite in
    // sol's array, because the alternative couples every new satellite's first lock to a sol
    // release. It is fail-early and weaker than a compile error, which EGR-07 says out loud.
    assert.throws(() => advisoryLockKey('ai_vectors', 's'), /not an allocated owner/)
    registerSatelliteAdvisoryOwner('ai_vectors', SATELLITE_ADVISORY_CLASS_BAND.min + 1)
    const key = advisoryLockKey('ai_vectors', 's')
    assert.equal(key.classId, SATELLITE_ADVISORY_CLASS_BAND.min + 1)
    assert.lengthOf(advisoryAllocations(), ADVISORY_LOCK_OWNERS.length + 1)
  })

  test('two owners sharing a class fails at boot NAMING BOTH', ({ assert }) => {
    // EGR-07's fourth mutant. The one thing an operator cannot do with "duplicate class" is find
    // the other one, so the message carries both names.
    registerSatelliteAdvisoryOwner('ai_vectors', ADVISORY_CLASSES.audit_chain)
    try {
      assertAdvisoryOwnersDisjoint()
      assert.fail('expected the boot assertion to refuse')
    } catch (error) {
      const message = (error as Error).message
      assert.include(message, 'audit_chain')
      assert.include(message, 'ai_vectors')
    }
  })

  test('a satellite owner outside the band fails at boot naming the row', ({ assert }) => {
    registerSatelliteAdvisoryOwner('ai_vectors', SOL_ADVISORY_CLASS_BAND.min + 0x99)
    assert.throws(() => assertAdvisoryOwnersDisjoint(), /outside the satellite band/)
  })

  test('NULL ARM: a satellite inside the band and off sol classes boots clean', ({ assert }) => {
    registerSatelliteAdvisoryOwner('ai_vectors', SATELLITE_ADVISORY_CLASS_BAND.min + 7)
    assertAdvisoryOwnersDisjoint()
    assert.isTrue(true)
  })
})

test.group('EGR-07: what the acquisition emits', () => {
  test('a minted key is taken in the TWO-key form, never the single-key one', async ({
    assert,
  }) => {
    // Sol mints nothing in the single-key space, which is section 7 decision 5 as the user took it:
    // not "sol writes only the two-key form", which is not implementable because Lucid's migration
    // lock is single-key, but a rule about MINTING.
    const client = recorder()
    const key = advisoryLockKey('ledger_reconcile', 't1')
    await takeAdvisoryLock(client, key, { contention: 'try', legacy: { kind: 'none' } })
    assert.lengthOf(client.calls, 1)
    assert.include(client.calls[0]?.sql ?? '', '?, hashtext(?)')
    assert.deepEqual(
      [...(client.calls[0]?.bindings ?? [])],
      [ADVISORY_CLASSES.ledger_reconcile, 't1']
    )
  })

  test('the four statements are total over duration and contention', ({ assert }) => {
    // The cross product is closed and the `Record` is total over it, so a fifth combination cannot
    // be emitted without a row. Asserted as the four NAMES because they are what reaches the engine.
    assert.deepEqual(
      [
        ADVISORY_FUNCTIONS.transaction.wait,
        ADVISORY_FUNCTIONS.transaction.try,
        ADVISORY_FUNCTIONS.session.wait,
        ADVISORY_FUNCTIONS.session.try,
      ],
      [
        'pg_advisory_xact_lock',
        'pg_try_advisory_xact_lock',
        'pg_advisory_lock',
        'pg_try_advisory_lock',
      ]
    )
  })

  test('a try that loses answers CONTENDED and names the owner and the scope', async ({
    assert,
  }) => {
    // The partition is what makes this actionable: with owners separated by class, a contender can
    // only be another holder of the same owner's scope, so the operator's next question is
    // answerable. Under a shared space the same outcome said nothing.
    const client = recorder({ ok: false })
    const outcome = await takeAdvisoryLock(client, advisoryLockKey('audit_chain', 'c1'), {
      contention: 'try',
      legacy: { kind: 'none' },
    })
    assert.deepEqual(outcome, { status: 'contended', owner: 'audit_chain', scope: 'c1' })
  })

  test('a wait that completes answers ACQUIRED and never contended', async ({ assert }) => {
    // A blocking acquisition cannot report contention, so the union it answers has two members:
    // offering a third that no call site can reach is how a vocabulary rots.
    const client = recorder({ ok: false })
    const outcome = await takeAdvisoryLock(client, advisoryLockKey('audit_chain', 'c1'), {
      contention: 'wait',
      legacy: { kind: 'none' },
    })
    assert.deepEqual(outcome, { status: 'acquired' })
  })

  test('a statement that throws answers UNAVAILABLE rather than pretending', async ({ assert }) => {
    const client: AdvisoryLockClient = {
      async rawQuery() {
        throw new Error('connection terminated')
      },
    }
    const outcome = await takeAdvisoryLock(client, advisoryLockKey('audit_chain', 'c1'), {
      contention: 'try',
      legacy: { kind: 'none' },
    })
    assert.equal(outcome.status, 'unavailable')
  })

  test('the session form RELEASES in a finally, even when the body throws', async ({ assert }) => {
    // A session lock lives on the connection and the connection goes back to the pool, so a lock
    // that leaks is a lock the next borrower cannot explain. There is no spelling of
    // `withAdvisoryLock` that returns without releasing.
    const client = recorder()
    const key = advisoryLockKey('audit_chain', 'c1')
    await withAdvisoryLock(
      client,
      key,
      { contention: 'wait', legacy: { kind: 'none' } },
      async () => {
        throw new Error('body failed')
      }
    )
    const sql = client.calls.map((c) => c.sql)
    assert.isTrue(
      sql.some((s) => s.includes('pg_advisory_lock(')),
      'the session form was not used'
    )
    assert.isTrue(
      sql.some((s) => s.includes('pg_advisory_unlock(')),
      'the lock was not released'
    )
  })
})

test.group('EGR-07: the transition, which is the part that cannot be skipped', () => {
  test('the legacy key is taken FIRST, so a rolling deploy still excludes itself', async ({
    assert,
  }) => {
    // A changed advisory key is invisible to the compiler and fatal across a rolling deploy: a node
    // on the old key and a node on the new key do not exclude each other while both believe they
    // hold the section. Taken in the other order, a new node holds the new key and waits on the old
    // one while an old node holding the old key waits on nothing.
    const client = recorder()
    await takeAdvisoryLock(client, advisoryLockKey('audit_chain', 'c1'), {
      contention: 'wait',
      legacy: { kind: 'key', value: legacyAdvisoryKey('auditChainSingleKey', 'prefix:c1') },
    })
    assert.lengthOf(client.calls, 2)
    assert.notInclude(client.calls[0]?.sql ?? '', '?, hashtext(?)')
    assert.deepEqual([...(client.calls[0]?.bindings ?? [])], ['prefix:c1'])
    assert.include(client.calls[1]?.sql ?? '', '?, hashtext(?)')
  })

  test('a retiring TWO-key row carries its old class, which the single-key arm has no room for', ({
    assert,
  }) => {
    // The retiring table is discriminated on the space for the same reason the foreign one is: the
    // reconcile doctor's old key was a two-key lock under a class outside both bands, and the chain
    // writer's was single-key with no class at all. A `classId: number | undefined` on both arms
    // would have left the emitting branch an absence to handle.
    const two = legacyAdvisoryKey('ledgerReconcileOldClass', 't1')
    assert.equal(two.space, 'two')
    assert.equal(two.space === 'two' ? two.classId : undefined, 0x4c41)
    const single = legacyAdvisoryKey('auditChainSingleKey', 'prefix:c1')
    assert.equal(single.space, 'single')
  })

  test('NULL ARM: no legacy key means one statement and nothing else', async ({ assert }) => {
    const client = recorder()
    await takeAdvisoryLock(client, advisoryLockKey('audit_chain', 'c1'), {
      contention: 'wait',
      legacy: { kind: 'none' },
    })
    assert.lengthOf(client.calls, 1)
  })
})

test.group('EGR-08: the keys sol does not own', () => {
  test('the rendezvous emits the row own statement, in the single-key space', async ({
    assert,
  }) => {
    // The row's whole value is that a reader sees exactly what meets Lucid's lock. A two-key form
    // here would never contend, would always report acquired, and would let reconciliation run
    // beside a migration with no observable difference from success.
    const client = recorder()
    await rendezvousLock(client, ADVISORY_FOREIGN_KEYS.lucidMigration)
    assert.lengthOf(client.calls, 1)
    assert.equal(client.calls[0]?.sql, ADVISORY_FOREIGN_KEYS.lucidMigration.statement)
    assert.equal(ADVISORY_FOREIGN_KEYS.lucidMigration.space, 'single')
  })

  test('losing the rendezvous is an OUTCOME and not an exception', async ({ assert }) => {
    // The doctor's reconcile exists to lose this race with a running migration, so the row's
    // statement is a `try` and the loss is a status.
    const outcome = await rendezvousLock(
      recorder({ ok: false }),
      ADVISORY_FOREIGN_KEYS.lucidMigration
    )
    assert.equal(outcome.status, 'contended')
    assert.equal(outcome.status === 'contended' ? outcome.owner : '', 'lucid')
  })

  test('the foreign row names who owns the key and why we meet it', ({ assert }) => {
    // EGR-08's altitude: it replaces a literal `1` whose meaning lived in the comment beside it,
    // and with it the reader's assumption that every collision in this space is a bug.
    assert.equal(ADVISORY_FOREIGN_KEYS.lucidMigration.owner, 'lucid')
    assert.isTrue(ADVISORY_FOREIGN_KEYS.lucidMigration.why.length > 10)
  })
})
