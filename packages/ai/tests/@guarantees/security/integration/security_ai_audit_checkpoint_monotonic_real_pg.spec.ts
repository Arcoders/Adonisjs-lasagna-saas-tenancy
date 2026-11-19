import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { randomUUID } from 'node:crypto'
import { setupRealAudit, centralConn, rowsOfResult } from '../../../helpers/real_audit_pg.js'

/**
 * A checkpoint may only move FORWARD, proved against real Postgres.
 *
 * THIS CASE CARRIES THE WEIGHT OF D6-I4 AND HAS NO UNIT SUBSTITUTE, which is the invariant's own
 * statement and the reason the first design's mutant was deleted rather than kept. That mutant was
 * an SQL-substring assertion, and `security_ai_audit_reader.spec.ts` is that shape today: it would
 * stay green against `WHERE EXCLUDED.last_seq > 0`, which still rewinds every mark above zero. A
 * substring cannot read a comparison. Only the database can say what the clause and the trigger
 * actually do, and the trigger is the half that holds against SQL this package did not write: a
 * hand-written UPDATE at a psql prompt, a later migration, a tool.
 *
 * The lowering UPDATE here is issued RAW on purpose. Going through `advanceCheckpoint` could not
 * express it at all, since the payload only exists on the plan's `advance` arm, and that is the
 * application half of the same guarantee. What is left to prove is the half that survives the
 * application being bypassed.
 *
 * Self-skips when Postgres is unavailable, which in this repository is always: `packages/ai` has
 * no runnable integration tier, so this spec is red-by-absence rather than green-by-skip, and
 * `REQUIRE_REAL_PG` is what makes a hardened runner refuse to pretend otherwise.
 */
let ready = false

test.group('AI audit checkpoints are monotonic at the database (real pg)', (group) => {
  group.setup(async () => {
    const s = await setupRealAudit()
    ready = s.ready
    return s.cleanup
  })

  test('a raw UPDATE lowering the retention mark is rejected by the trigger', async ({
    assert,
  }) => {
    const tenant = randomUUID()
    const client = db.connection(centralConn())
    await client.rawQuery(
      'INSERT INTO backoffice.ai_audit_checkpoints (tenant_id, last_seq, last_checksum) VALUES (?, ?, ?)',
      [tenant, 9, 'c'.repeat(64)]
    )

    await assert.rejects(
      () =>
        client.rawQuery(
          'UPDATE backoffice.ai_audit_checkpoints SET last_seq = ? WHERE tenant_id = ?',
          [3, tenant]
        ),
      /may only move forward|check_violation/i
    )

    const res = await client.rawQuery(
      'SELECT last_seq FROM backoffice.ai_audit_checkpoints WHERE tenant_id = ?',
      [tenant]
    )
    assert.equal(Number(rowsOfResult(res)[0]!.last_seq), 9, 'the mark is untouched')
  }).skip(() => !ready, 'postgres not available; runs in CI')

  test('moving the retention mark forward is still allowed, so the trigger is not a freeze', async ({
    assert,
  }) => {
    // The anti-inert half. A trigger that refused every UPDATE would pass the case above and
    // break the second archive run of every host, which is precisely why the stubs say no
    // immutability trigger guards these tables.
    const tenant = randomUUID()
    const client = db.connection(centralConn())
    await client.rawQuery(
      'INSERT INTO backoffice.ai_audit_checkpoints (tenant_id, last_seq, last_checksum) VALUES (?, ?, ?)',
      [tenant, 9, 'c'.repeat(64)]
    )
    await client.rawQuery(
      'UPDATE backoffice.ai_audit_checkpoints SET last_seq = ? WHERE tenant_id = ?',
      [12, tenant]
    )
    const res = await client.rawQuery(
      'SELECT last_seq FROM backoffice.ai_audit_checkpoints WHERE tenant_id = ?',
      [tenant]
    )
    assert.equal(Number(rowsOfResult(res)[0]!.last_seq), 12)
  }).skip(() => !ready, 'postgres not available; runs in CI')

  test('the ON CONFLICT clause refuses a lowering upsert without raising', async ({ assert }) => {
    // The clause and the trigger are not two names for one control, and this is the case that
    // tells them apart. The upsert's `WHERE EXCLUDED.last_seq > cp.last_seq` filters the UPDATE
    // out, so no row changes and no trigger fires: the write resolves and reports ZERO rows,
    // which is what `writeOutcomeOf` reads as `refused`. That distinction is the whole reason the
    // command reports the write outcome rather than the plan.
    const tenant = randomUUID()
    const client = db.connection(centralConn())
    await client.rawQuery(
      'INSERT INTO backoffice.ai_audit_checkpoints (tenant_id, last_seq, last_checksum) VALUES (?, ?, ?)',
      [tenant, 9, 'c'.repeat(64)]
    )
    const res = await client.rawQuery(
      'INSERT INTO backoffice.ai_audit_checkpoints AS cp (tenant_id, last_seq, last_checksum, updated_at) ' +
        'VALUES (?, ?, ?, now()) ' +
        'ON CONFLICT (tenant_id) DO UPDATE SET last_seq = EXCLUDED.last_seq, ' +
        'last_checksum = EXCLUDED.last_checksum, updated_at = now() ' +
        'WHERE EXCLUDED.last_seq > cp.last_seq',
      [tenant, 3, 'd'.repeat(64)]
    )
    assert.equal((res as { rowCount?: number }).rowCount, 0)

    const after = await client.rawQuery(
      'SELECT last_seq FROM backoffice.ai_audit_checkpoints WHERE tenant_id = ?',
      [tenant]
    )
    assert.equal(Number(rowsOfResult(after)[0]!.last_seq), 9)
  }).skip(() => !ready, 'postgres not available; runs in CI')

  test('the replication mark carries the same guarantee, on its own column', async ({ assert }) => {
    const tenant = randomUUID()
    const client = db.connection(centralConn())
    await client.rawQuery(
      'INSERT INTO backoffice.ai_audit_replication_checkpoints ' +
        '(tenant_id, last_replicated_seq, head_checksum, receipt) VALUES (?, ?, ?, ?)',
      [tenant, 40, 'c'.repeat(64), 'receipt-40']
    )
    await assert.rejects(
      () =>
        client.rawQuery(
          'UPDATE backoffice.ai_audit_replication_checkpoints SET last_replicated_seq = ? WHERE tenant_id = ?',
          [10, tenant]
        ),
      /may only move forward|check_violation/i
    )
    const res = await client.rawQuery(
      'SELECT last_replicated_seq FROM backoffice.ai_audit_replication_checkpoints WHERE tenant_id = ?',
      [tenant]
    )
    assert.equal(Number(rowsOfResult(res)[0]!.last_replicated_seq), 40)
  }).skip(() => !ready, 'postgres not available; runs in CI')
})
