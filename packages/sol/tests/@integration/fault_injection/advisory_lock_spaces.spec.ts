import { test } from '@japa/runner'
import { withChainFixture } from '../../helpers/integration_pg.js'
import {
  ADVISORY_CLASSES,
  ADVISORY_FOREIGN_KEYS,
  advisoryLockKey,
} from '../../../src/sdk/advisory_lock_key.js'
import { rendezvousLock, takeAdvisoryLock } from '../../../src/isolation/advisory_lock.js'

/**
 * EGR-07's central assumption, turned into an observation, and EGR-08's rendezvous observed meeting.
 *
 * ## WHY THIS FILE EXISTS AND THE UNIT CASES DO NOT COVER IT
 *
 * `advisory_lock_allocator.spec.ts` asserts which statement leaves this package and with which
 * bindings, which a recording double answers exactly. What a double cannot answer is the fact the
 * whole partition rests on: that PostgreSQL's single-key and two-key advisory spaces are DISJOINT.
 * EGR-07's honesty bound says so in its own words, "that is documented behaviour and it is not
 * measured here", and names the `objsubid` read as what would turn it into an observation. This is
 * that read.
 *
 * ## THE TWO OBSERVATIONS EGR-08's GUARD FIELD ASKS FOR, and why they are two
 *
 * A failed `pg_try_advisory_*` neither waits nor registers, so it leaves NO `pg_locks` row to
 * compare: "we met" cannot be shown by a failed acquisition. So the first observation is a triple
 * comparison with the fixture released, which is what meeting means, and the second is the
 * contention with the fixture holding. A spec that only asserted the failed acquisition could not
 * distinguish meeting Lucid's lock from colliding with any unrelated holder of any key.
 *
 * ## WHAT `objsubid` IS, since the whole disjointness claim is read off it
 *
 * PostgreSQL records a single-key advisory lock as `objsubid = 1`, with the 64-bit key split across
 * `classid` and `objid`, and a two-key lock as `objsubid = 2`, with the two 32-bit arguments in
 * `classid` and `objid`. So a lock in one space can never be the same lock as one in the other, and
 * a spec that omitted that column would read the same for "we met" and "we passed each other in
 * adjacent key spaces".
 */

/** Every advisory lock this database currently holds, as the triple that identifies it. */
async function advisoryRows(client: {
  rawQuery(sql: string, bindings?: readonly unknown[]): Promise<unknown>
}): Promise<Array<{ classid: number; objid: number; objsubid: number }>> {
  const res = (await client.rawQuery(
    `SELECT classid, objid, objsubid FROM pg_locks
      WHERE locktype = 'advisory' AND database = (SELECT oid FROM pg_database WHERE datname = current_database())
      ORDER BY classid, objid, objsubid`
  )) as { rows: Array<Record<string, unknown>> }
  return res.rows.map((r) => ({
    classid: Number(r.classid),
    objid: Number(r.objid),
    objsubid: Number(r.objsubid),
  }))
}

// @sol-invariant EGR-08 spec
test.group('EGR-07 and EGR-08 against a real engine', () => {
  test('WE MET: the rendezvous lands on the same triple a fixture took by hand', async ({
    assert,
  }) => {
    await withChainFixture('egr08_rendezvous', async (fixture) => {
      // The fixture takes Lucid's key in the single-key form, by hand, which is the one place in
      // this tree a single-key statement is written outside the allocator: here it stands in for
      // Lucid itself, which is the party sol does not control.
      await fixture.owner.client.rawQuery('BEGIN')
      await fixture.owner.client.rawQuery('SELECT pg_advisory_xact_lock(1)')
      const byHand = await advisoryRows(fixture.owner.client)
      assert.lengthOf(byHand, 1, 'the fixture did not take a lock')
      await fixture.owner.client.rawQuery('ROLLBACK')

      // Released, so the doctor's own call can take the same key and be observed on it.
      await fixture.runtime.client.rawQuery('BEGIN')
      const outcome = await rendezvousLock(
        fixture.runtime.client,
        ADVISORY_FOREIGN_KEYS.lucidMigration
      )
      assert.equal(outcome.status, 'acquired')
      const byRendezvous = await advisoryRows(fixture.runtime.client)
      await fixture.runtime.client.rawQuery('ROLLBACK')

      // THE TRIPLE AND NOT THE SUCCESS. Equality here is what "we met" means; a successful
      // acquisition on its own says nothing about WHICH key was taken.
      assert.deepEqual(byRendezvous, byHand)
      assert.equal(byHand[0]?.objsubid, 1, 'Lucid key is a single-key lock, which is objsubid 1')
    })
  })

  test('WE LOSE: with the fixture holding, the rendezvous is contended and not acquired', async ({
    assert,
  }) => {
    await withChainFixture('egr08_contended', async (fixture) => {
      await fixture.owner.client.rawQuery('BEGIN')
      await fixture.owner.client.rawQuery('SELECT pg_advisory_xact_lock(1)')
      try {
        await fixture.runtime.client.rawQuery('BEGIN')
        const outcome = await rendezvousLock(
          fixture.runtime.client,
          ADVISORY_FOREIGN_KEYS.lucidMigration
        )
        // The doctor's reconcile exists to LOSE this race with a running migration, so the loss is
        // a status rather than an exception, and `contended` is what the row's `try` statement
        // produces.
        assert.equal(outcome.status, 'contended')
        await fixture.runtime.client.rawQuery('ROLLBACK')
      } finally {
        await fixture.owner.client.rawQuery('ROLLBACK')
      }
    })
  })

  test('THE PARTITION IS REAL: a minted key is a two-key lock and cannot be the single-key one', async ({
    assert,
  }) => {
    await withChainFixture('egr07_spaces', async (fixture) => {
      await fixture.runtime.client.rawQuery('BEGIN')
      const outcome = await takeAdvisoryLock(
        fixture.runtime.client,
        advisoryLockKey('ledger_reconcile', 'tenant-a'),
        { contention: 'try', legacy: { kind: 'none' } }
      )
      assert.equal(outcome.status, 'acquired')
      const rows = await advisoryRows(fixture.runtime.client)
      await fixture.runtime.client.rawQuery('ROLLBACK')

      assert.lengthOf(rows, 1)
      // THE OBSERVATION EGR-07's HONESTY BOUND ASKED FOR. The class is the allocation's own number
      // and the space is the two-key one, so no single-key key can name this lock whatever its
      // 64-bit value is: `objsubid` is what separates them and it is read here rather than assumed.
      assert.equal(rows[0]?.objsubid, 2, 'a minted key must be a two-key lock')
      assert.equal(rows[0]?.classid, ADVISORY_CLASSES.ledger_reconcile)
    })
  })

  test('AND THEY DO NOT CONTEND: Lucid holding its key does not block a minted one', async ({
    assert,
  }) => {
    // The behavioural half of the same fact, and the one an operator would feel. If the spaces
    // overlapped, reconciliation's per-tenant lock could be blocked by a running migration through
    // a key nobody chose, which is the over-serialisation the partition exists to make impossible
    // across owners.
    await withChainFixture('egr07_disjoint', async (fixture) => {
      await fixture.owner.client.rawQuery('BEGIN')
      await fixture.owner.client.rawQuery('SELECT pg_advisory_xact_lock(1)')
      try {
        await fixture.runtime.client.rawQuery('BEGIN')
        const outcome = await takeAdvisoryLock(
          fixture.runtime.client,
          advisoryLockKey('ledger_reconcile', 'tenant-a'),
          { contention: 'try', legacy: { kind: 'none' } }
        )
        assert.equal(outcome.status, 'acquired', 'the two spaces contended, so EGR-07 degrades')
        await fixture.runtime.client.rawQuery('ROLLBACK')
      } finally {
        await fixture.owner.client.rawQuery('ROLLBACK')
      }
    })
  })

  test('TWO OWNERS DO NOT CONTEND EITHER, which is the partition between sol own scopes', async ({
    assert,
  }) => {
    // The same scope text under two owners is the case a shared prefix convention gets wrong, and
    // it is the one that produced the ten-per-cent figure Conto's own document measured. Under the
    // allocation the classes differ, so the engine cannot see one lock here however `hashtext`
    // behaves.
    await withChainFixture('egr07_owners', async (fixture) => {
      await fixture.owner.client.rawQuery('BEGIN')
      const first = await takeAdvisoryLock(
        fixture.owner.client,
        advisoryLockKey('audit_chain', 'same-scope-text'),
        { contention: 'try', legacy: { kind: 'none' } }
      )
      assert.equal(first.status, 'acquired')
      try {
        await fixture.runtime.client.rawQuery('BEGIN')
        const second = await takeAdvisoryLock(
          fixture.runtime.client,
          advisoryLockKey('ledger_reconcile', 'same-scope-text'),
          { contention: 'try', legacy: { kind: 'none' } }
        )
        assert.equal(second.status, 'acquired', 'two owners shared one lock for one scope text')
        await fixture.runtime.client.rawQuery('ROLLBACK')
      } finally {
        await fixture.owner.client.rawQuery('ROLLBACK')
      }
    })
  })

  test('THE TRANSITION TAKES BOTH, and the old key is observable beside the new one', async ({
    assert,
  }) => {
    // The carrier's whole purpose is that a node on the old key and a node on the new key still
    // exclude each other for one release. What the engine shows is two locks, in two spaces, from
    // one call: the single-key one the old spelling took and the two-key one the allocation mints.
    await withChainFixture('egr07_legacy', async (fixture) => {
      const { legacyAdvisoryKey } = await import('../../../src/sdk/advisory_lock_key.js')
      await fixture.runtime.client.rawQuery('BEGIN')
      const outcome = await takeAdvisoryLock(
        fixture.runtime.client,
        advisoryLockKey('audit_chain', 'chain-1'),
        {
          contention: 'wait',
          legacy: {
            kind: 'key',
            value: legacyAdvisoryKey('auditChainSingleKey', 'prefix:chain-1'),
          },
        }
      )
      assert.equal(outcome.status, 'acquired')
      const rows = await advisoryRows(fixture.runtime.client)
      await fixture.runtime.client.rawQuery('ROLLBACK')

      assert.lengthOf(rows, 2, 'the transition must hold BOTH keys')
      assert.deepEqual(
        rows.map((r) => r.objsubid).sort(),
        [1, 2],
        'one lock in each space, which is what makes the rolling deploy safe'
      )
    })
  })
})

// @sol-invariant-end EGR-08
