import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { randomUUID } from 'node:crypto'
import AiAuditReader from '../../../src/audit/ai_audit_reader.js'
import AiAuditReplicator from '../../../src/audit/ai_audit_replicator.js'
import { replicationStanding } from '../../../src/audit/audit_replication.js'
import { getConfig } from '@adonisjs-lasagna/sol'
import {
  auditRow,
  centralConn,
  realWriter,
  rowsOfResult,
  setupRealAudit,
} from '../../helpers/real_audit_pg.js'
import type { AuditDb } from '../../../src/audit/ai_audit_writer.js'
import { failLoudIfFaultInfraRequired } from '../../../../sol/tests/helpers/fault_infra.js'

/**
 * Fault-injection tier for off-site audit replication, against REAL Postgres.
 *
 * Three things here cannot be proven honestly by a unit spec, because all three are
 * statements about what the database is left holding.
 *
 * The FIRST is that a dead destination costs the request path nothing. The unit specs
 * prove the replicator reports a failure; only a real chain shows that the audit WRITE
 * that a request depends on still commits while the sink is refusing everything. That
 * is the whole reason replication is a command and not a per-row fan-out: if a
 * destination outage could touch a request, an object-store blip would be a 503 on
 * every AI call, which is availability damage in exchange for no integrity at all.
 *
 * The SECOND is that the checkpoint row genuinely does not exist after a failed run.
 * A double can only say it was not asked to write; the table can say nothing is there,
 * which is what the next run will actually read.
 *
 * The THIRD is the recovery: with the sink healthy again the same rows land, the mark
 * advances to the real chain head, and the lag the gauge and the doctor check report
 * goes to zero. A fail-closed design that cannot be un-stuck is not fail-closed, it is
 * just broken, so the recovery is asserted alongside the refusal.
 *
 * Non-gating and infra-dependent like the rest of this tier: without Postgres the
 * group reports itself skipped rather than passing vacuously.
 */

const tenantId = randomUUID()
let ready = false
let cleanup: () => Promise<void> = async () => {}

function reader(): AiAuditReader {
  return new AiAuditReader({
    getDb: async () => db as unknown as AuditDb,
    connectionName: centralConn(),
    schemaName: getConfig().backofficeSchemaName,
    activeScopeTenantId: () => undefined,
  })
}

/** A replicator whose sink is dead, alive, or hanging past its deadline. */
function replicator(mode: 'dead' | 'alive' | 'hangs'): AiAuditReplicator {
  return new AiAuditReplicator({
    reader: reader(),
    // Omitted rather than set to `undefined`: with exactOptionalPropertyTypes an
    // explicit undefined is not the same as an absent optional, and only the
    // absent one means "take the default deadline".
    ...(mode === 'hangs' ? { timeoutMs: 50 } : {}),
    sink: async (batch) => {
      if (mode === 'dead') throw new Error('the object store is unreachable')
      if (mode === 'hangs') return new Promise(() => {}) as never
      return { receipt: `worm-${batch.fromSeq}-${batch.toSeq}` }
    },
  })
}

test.group('fault: the off-site replication sink is down', (group) => {
  group.setup(async () => {
    const setup = await setupRealAudit()
    ready = setup.ready
    cleanup = setup.cleanup
    if (!ready) return
    // Five committed rows: a real chain, written through the real writer, so the seq
    // and checksum values the batches carry are the ones the chain actually produced.
    const writer = realWriter()
    for (let i = 0; i < 5; i++) await writer.append(auditRow(tenantId))
  })
  group.teardown(async () => cleanup())

  test('a dead sink writes no checkpoint at all, and the chain keeps committing', async ({
    assert,
  }) => {
    if (!ready) {
      failLoudIfFaultInfraRequired('Postgres is not reachable')
      return assert.isTrue(true, 'skipped: no Postgres')
    }

    const result = await replicator('dead').replicateTenant(tenantId)
    assert.isNotNull(result.failure)
    assert.equal(result.replicatedSeq, 0)

    const client = db.connection(centralConn())
    const marks = rowsOfResult(
      await client.rawQuery(
        'SELECT * FROM backoffice.ai_audit_replication_checkpoints WHERE tenant_id = ?',
        [tenantId]
      )
    )
    assert.lengthOf(marks, 0, 'an unconfirmed batch must leave nothing behind to resume from')

    // And the request path is untouched: a further audited operation still commits
    // while the destination is refusing everything. This is the property that makes
    // replication safe to run at all.
    await realWriter().append(auditRow(tenantId))
    const positions = await reader().readReplicationPositions()
    const mine = positions.find((p) => p.tenantId === tenantId)!
    assert.equal(mine.headSeq, 6, 'the chain advanced during the outage')
    assert.deepEqual(
      replicationStanding(mine),
      { kind: 'behind', rows: 6 },
      'and every row of it is still only in this database'
    )
  })

  test('a hanging sink fails on its deadline instead of stalling the run', async ({ assert }) => {
    if (!ready) {
      failLoudIfFaultInfraRequired('Postgres is not reachable')
      return assert.isTrue(true, 'skipped: no Postgres')
    }

    const result = await replicator('hangs').replicateTenant(tenantId)

    assert.match(result.failure!, /did not answer within 50ms/)
    assert.equal(result.replicatedSeq, 0)
  })

  test('once the sink recovers the same rows land and the lag reaches zero', async ({ assert }) => {
    if (!ready) {
      failLoudIfFaultInfraRequired('Postgres is not reachable')
      return assert.isTrue(true, 'skipped: no Postgres')
    }

    const result = await replicator('alive').replicateTenant(tenantId)

    assert.isNull(result.failure)
    assert.equal(result.rows, 6, 'nothing was skipped by the two failed runs before it')
    assert.equal(result.replicatedSeq, 6)
    assert.isNotNull(result.receipt)

    // The mark is durable and names the chain state, not just a number: the checksum
    // is what lets a later report say WHICH chain head was proven off-box.
    const mark = await reader().readReplicationCheckpoint(tenantId)
    assert.equal(mark?.seq, 6)
    assert.lengthOf(mark!.headChecksum, 64)
    assert.equal(mark!.receipt, result.receipt)

    const mine = (await reader().readReplicationPositions()).find((p) => p.tenantId === tenantId)!
    assert.deepEqual(replicationStanding(mine), { kind: 'current' })
  })

  test('a second run with nothing new is a no-op, not a re-send', async ({ assert }) => {
    if (!ready) {
      failLoudIfFaultInfraRequired('Postgres is not reachable')
      return assert.isTrue(true, 'skipped: no Postgres')
    }

    const calls: string[] = []
    const quiet = new AiAuditReplicator({
      reader: reader(),
      sink: async (batch) => {
        calls.push(`${batch.fromSeq}-${batch.toSeq}`)
        return { receipt: 'unexpected' }
      },
    })

    const result = await quiet.replicateTenant(tenantId)

    assert.deepEqual(calls, [], 'an up-to-date tenant sends nothing off-box')
    assert.equal(result.rows, 0)
    assert.equal(result.replicatedSeq, 6, 'and still reports what IS protected')
    assert.isNull(result.failure)
  })
})
