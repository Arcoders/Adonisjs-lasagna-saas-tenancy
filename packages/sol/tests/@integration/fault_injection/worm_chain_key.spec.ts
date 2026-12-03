import { test } from '@japa/runner'
import { INTEGRATION_CONNECTION, withChainFixture } from '../../helpers/integration_pg.js'
import { TENANT_A, TENANT_B, installChainTables } from '../../helpers/integration_chain.js'
import WormLedgerWriter from '../../../src/audit/worm_ledger_writer.js'
import { renderChainKey } from '../../../src/audit/worm_chain_key.js'
import { renderImmutabilityTriggers } from '../../../src/audit/immutability_trigger_install.js'

/**
 * WRM-10 against a real engine: the chain key is what the uniqueness is keyed on, and the writer
 * sol publishes is what writes it.
 *
 * THIS IS THE FILE WRM-10's ANCHOR NAMES, declared debt from the day that invariant was written
 * until 2026-12-03, and like WRM-11's it was waiting on a harness rather than on a subject.
 *
 * WHAT MAKES IT WORTH A FILE OF ITS OWN IS THE WRITER, not the constraint. Every unit claim about
 * this chain runs against a fake, and the fake agrees with the writer about whatever they agree
 * about: w3 of this wave found `42804` on all three appends, because the table's `checksum` columns
 * are `char(64)` and the definer functions declared their OUT columns `text`, which `RETURN QUERY`
 * compares exactly, and all of those claims were GREEN over 980 unit tests. So this spec constructs
 * the REAL `WormLedgerWriter` over a real `pg` session, which the two-method `WormQueryClient` seam
 * makes possible with no application booted at all, and lets it compute its own `seq`, its own
 * `chain_key` and its own checksum through its own definer route.
 *
 * THE RED-FIRST HALF IS HERE AS WELL, on a scratch relation rather than on a chain table, which is
 * the only honest place for it. WRM-10's acceptance asks for the old shape holding first: two rows
 * at `seq` 1 with a null tenant under `UNIQUE (tenant_id, seq)`, which the cross-tenant review
 * observed on 2026-09-16. `worm_ledger` has had the new constraint since `d02c037`, so the old
 * shape cannot be reproduced on it; a table with the old constraint, created here, is what makes the
 * claim a measurement instead of a citation.
 */

// @sol-invariant WRM-10 spec
// WRM-10's spec anchor. The two claims are the two halves of its statement: a null tenant is no
// uniqueness at all under the old key, and the chain_key column is what the engine refuses on now.
test.group('WRM-10 the chain key against a real engine', () => {
  test('under the OLD key a null tenant is no uniqueness at all, which is the red-first', async ({
    assert,
  }) => {
    await withChainFixture('wrm10_old_key', async (fixture) => {
      await fixture.owner.client.rawQuery(
        `CREATE TABLE "${fixture.schema}"."old_shape" (
           tenant_id uuid,
           seq bigint NOT NULL,
           CONSTRAINT old_shape_tenant_seq_uq UNIQUE (tenant_id, seq)
         )`
      )
      const first = await fixture.owner.attempt(
        `INSERT INTO "${fixture.schema}"."old_shape" (tenant_id, seq) VALUES (NULL, 1)`
      )
      const second = await fixture.owner.attempt(
        `INSERT INTO "${fixture.schema}"."old_shape" (tenant_id, seq) VALUES (NULL, 1)`
      )
      // Both land, because a null is distinct from a null in a unique index. That is the defect: a
      // scope bypass, a tenantless admin action and every platform session row are not ONE chain
      // under this constraint, they are NO chain.
      assert.deepEqual(
        { first: first.outcome, second: second.outcome },
        { first: 'ok', second: 'ok' },
        `${first.detail} / ${second.detail}`
      )

      const counted = await fixture.owner.client.rawQuery(
        `SELECT count(*)::int AS n FROM "${fixture.schema}"."old_shape" WHERE seq = 1`
      )
      assert.deepEqual(counted.rows[0], { n: 2 })
    })
  })

  test('and under chain_key the same pair is refused with 23505', async ({ assert }) => {
    await withChainFixture('wrm10_new_key', async (fixture) => {
      await installChainTables(fixture)
      const insert =
        `INSERT INTO "${fixture.schema}"."worm_ledger"` +
        ` (tenant_id, chain_key, seq, checksum, action, occurred_at)` +
        ` VALUES ($1, 'platform', 1, repeat('a', 64), 'x', now())`
      const first = await fixture.owner.attempt(insert, [TENANT_A])
      const second = await fixture.owner.attempt(insert, [TENANT_B])
      assert.equal(first.outcome, 'ok', first.detail)
      // 23505 is `unique_violation`. The two rows name DIFFERENT tenants and the same chain, which
      // is what the old constraint could not see and is the state WRM-10 exists for: the chain a row
      // joins is a declared value now and not a derivation the index happened to make.
      assert.equal(second.outcome, '23505', second.detail)
    })
  })

  test('the published writer numbers two chains independently through its own definer route', async ({
    assert,
  }) => {
    await withChainFixture('wrm10_writer', async (fixture) => {
      await installChainTables(fixture)
      const writer = new WormLedgerWriter({
        getDb: async () => ({ connection: () => fixture.runtime.client }),
        connectionName: INTEGRATION_CONNECTION,
        schemaName: fixture.schema,
        // `unscoped` WITH THE ACKNOWLEDGEMENT, and the compiler is what settled it. `bypass` was
        // written here first and does not compile: WRM-07 requires `released`, the tenant whose
        // scoping was dropped, because a bypass with nothing to attribute it to IS `unscoped`.
        // So the honest answer for a spec that holds no request scope is `unscoped`, which is
        // the state every job, CLI command and migration is in, and the acknowledgement is this
        // caller saying so in the one place section 8's decision 4 admits a flag.
        activeScope: () => ({ kind: 'unscoped' as const }),
        acknowledgeUnscopedAuditAppends: true,
      })

      const row = (tenantId: string, action: string) => ({
        tenantId,
        action,
        subjectHash: null,
        category: null,
        reason: null,
        metadata: {},
        occurredAt: new Date().toISOString(),
      })

      const a1 = await writer.append(row(TENANT_A, 'a-one'))
      const a2 = await writer.append(row(TENANT_A, 'a-two'))
      const b1 = await writer.append(row(TENANT_B, 'b-one'))

      assert.deepEqual(
        [a1.seq, a2.seq, b1.seq],
        ['1', '2', '1'],
        'each chain numbers from 1 and they do not share a sequence'
      )
      assert.deepEqual(
        [renderChainKey(a1.chain), renderChainKey(b1.chain)],
        [`tenant:${TENANT_A}`, `tenant:${TENANT_B}`]
      )
      // The second row links to the first, which is the property no fake can refute and no
      // constraint can state: the chain is a chain because `prev_checksum` names a predecessor.
      assert.equal(a1.prevChecksum, null)
      assert.equal(a2.prevChecksum, a1.checksum)
      assert.equal(b1.prevChecksum, null)
    })
  })

  test('the chain verifies intact through the owner, and UNREADABLE through the serving role', async ({
    assert,
  }) => {
    await withChainFixture('wrm10_verify', async (fixture) => {
      await installChainTables(fixture)
      const writer = new WormLedgerWriter({
        getDb: async () => ({ connection: () => fixture.runtime.client }),
        connectionName: INTEGRATION_CONNECTION,
        schemaName: fixture.schema,
        activeScope: () => ({ kind: 'unscoped' as const }),
        acknowledgeUnscopedAuditAppends: true,
      })
      await writer.append({
        tenantId: TENANT_A,
        action: 'one',
        subjectHash: null,
        category: null,
        reason: null,
        metadata: { n: 1 },
        occurredAt: new Date().toISOString(),
      })
      await writer.append({
        tenantId: TENANT_A,
        action: 'two',
        subjectHash: null,
        category: null,
        reason: null,
        metadata: { n: 2 },
        occurredAt: new Date().toISOString(),
      })

      // THE ROUND TRIP IS THE CLAIM, and it has to be made through a session that can SEE the rows.
      // `verify` re-reads the stored columns and recomputes each checksum from them, so `intact`
      // means the driver gave back values that canonicalise to the same bytes the writer hashed on
      // the way in: the `bigint` as text, the `jsonb` with its keys in whatever order the engine
      // chose, and the `timestamptz` through its own round trip. That is the half a fake answers by
      // construction, since it hands back what it was given.
      const owned = new WormLedgerWriter({
        getDb: async () => ({ connection: () => fixture.owner.client }),
        connectionName: INTEGRATION_CONNECTION,
        schemaName: fixture.schema,
        activeScope: () => ({ kind: 'unscoped' as const }),
        acknowledgeUnscopedAuditAppends: true,
      })
      const verdict = await owned.verify({ budget: { rows: 100, ms: 10_000 } })
      assert.equal(verdict.kind, 'intact')
      assert.equal(verdict.kind === 'intact' ? verdict.checked : -1, 2)

      // AND THE SERVING ROLE ANSWERS `unreadable`, WHICH IS THE REPAIR OF WHAT THIS CLAIM FOUND.
      // Written on 2026-12-03 it asserted `empty`, because that is what the tree did: `verify` reads
      // the table DIRECTLY, the runtime role reaches a member of `IMMUTABLE_TABLES` only through
      // ISO-13's tenant policy, and a walk outside any claim therefore saw no row and reported the
      // verdict that means THE CHAIN HAS NO ROWS. That was WRM-02's own argument one layer out, since
      // the five-member verdict exists because `ok: true` stood in for "I could not measure".
      // `sol_worm_chains` is a definer read that names every chain and its tail, so the two states
      // are now provable apart, and the chain it could not see is NAMED.
      const blind = await writer.verify({ budget: { rows: 100, ms: 10_000 } })
      assert.equal(blind.kind, 'unreadable')
      assert.deepEqual(
        blind.kind === 'unreadable' ? { reason: blind.reason, chains: blind.chains } : {},
        { reason: 'row-security', chains: [`tenant:${TENANT_A}`] }
      )
      const seen = await fixture.runtime.client.rawQuery(
        `SELECT count(*)::int AS n FROM "${fixture.schema}"."worm_ledger"`
      )
      assert.deepEqual(seen.rows[0], { n: 0 }, 'the runtime role sees none of what it just wrote')
      const held = await fixture.owner.client.rawQuery(
        `SELECT count(*)::int AS n FROM "${fixture.schema}"."worm_ledger"`
      )
      assert.deepEqual(held.rows[0], { n: 2 }, 'while the owner sees both')
    })
  })

  test('a row rewritten by a SUPERUSER past the triggers verifies as broken, naming the position', async ({
    assert,
  }) => {
    await withChainFixture('wrm10_tamper', async (fixture) => {
      await installChainTables(fixture)
      // THE WRITER IS OVER THE OWNER HERE, for the reason the claim above it measured: `verify`
      // reads the table directly, so a walk on the serving role's connection answers `empty`
      // whatever the chain holds, and `broken` would be unreachable for the wrong reason.
      const writer = new WormLedgerWriter({
        getDb: async () => ({ connection: () => fixture.owner.client }),
        connectionName: INTEGRATION_CONNECTION,
        schemaName: fixture.schema,
        activeScope: () => ({ kind: 'unscoped' as const }),
        acknowledgeUnscopedAuditAppends: true,
      })
      for (const action of ['one', 'two']) {
        await writer.append({
          tenantId: TENANT_A,
          action,
          subjectHash: null,
          category: null,
          reason: null,
          metadata: {},
          occurredAt: new Date().toISOString(),
        })
      }

      // THE TAMPER NEEDS A SUPERUSER AND THAT IS THE WHOLE LAYERING ARGUMENT. The triggers stop
      // anything short of one, so the only way to reach the state the chain exists to detect is to
      // disable them as a role that may, which is exactly what WRM-05's honesty bound says a restore
      // session can do. The chain is the layer that notices afterwards.
      const table = `"${fixture.schema}"."worm_ledger"`
      await fixture.superuser.client.rawQuery(`ALTER TABLE ${table} DISABLE TRIGGER USER`)
      const rewritten = await fixture.superuser.attempt(
        `UPDATE ${table} SET action = 'rewritten' WHERE seq = 2`
      )
      // AND THE RESTORE GOES THROUGH THE RENDERER, because `ENABLE ALWAYS TRIGGER` takes a trigger
      // NAME and nothing else: `ENABLE TRIGGER USER` is legal and `ENABLE ALWAYS TRIGGER USER` is a
      // syntax error, which this spec found by writing it. So the only statement that puts a table
      // back into the state sol installs is the one sol renders, and re-running it here exercises
      // the idempotence w6 measured as well as restoring the fixture.
      for (const sql of renderImmutabilityTriggers('worm_ledger')) {
        await fixture.owner.client.rawQuery(sql)
      }
      assert.deepEqual(
        { outcome: rewritten.outcome, rows: rewritten.count },
        { outcome: 'ok', rows: 1 },
        `the tamper itself has to land or the claim below measures nothing: ${rewritten.detail}`
      )

      const verdict = await writer.verify({ budget: { rows: 100, ms: 10_000 } })
      assert.equal(verdict.kind, 'broken')
      assert.deepEqual(
        verdict.kind === 'broken' ? { seq: verdict.at.seq, reason: verdict.at.reason } : {},
        { seq: '2', reason: 'checksum' }
      )
    })
  })
})
// @sol-invariant-end WRM-10
