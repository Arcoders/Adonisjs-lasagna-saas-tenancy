import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { failLoudIfRealPgRequired } from '@adonisjs-lasagna/satellite-test-kit'
import {
  setupRealAudit,
  createAiAuditTable,
  dropAiAuditTable,
  aiAuditTableExists,
  centralConn,
} from '../../../helpers/real_audit_pg.js'

/**
 * The audit specs borrow `backoffice.ai_audit_logs` on whatever database they are
 * pointed at, and a developer's is usually the one the demo app migrated. This pins
 * that they give it back.
 *
 * Both directions are the point. A cleanup that always re-creates would pass the
 * first test and fail the second by leaving a table on a database no migration ever
 * told to have one; the unconditional drop this replaced passed the second and
 * failed the first, which is how a demo database ended up with a migration ledger
 * naming a table that was not there. Self-skips when Postgres is unavailable.
 */
let ready = false
let foundTable = false

test.group('the AI audit harness gives back the database it borrowed', (group) => {
  group.setup(async () => {
    const client = db.connection(centralConn())
    try {
      await client.rawQuery('SELECT 1')
      foundTable = await aiAuditTableExists(client)
      ready = true
    } catch (error) {
      failLoudIfRealPgRequired(
        `the AI audit harness round-trip could not reach the "${centralConn()}" connection ` +
          `(${(error as Error)?.message ?? String(error)})`
      )
    }
    // This spec is the one thing here that decides existence on purpose, so it
    // restores what IT found before handing the database to the next group.
    return async () => {
      if (!ready) return
      const c = db.connection(centralConn())
      if (foundTable) await createAiAuditTable(c)
      else await dropAiAuditTable(c)
    }
  })

  test('a database that already owned the table still owns it afterwards', async ({ assert }) => {
    const client = db.connection(centralConn())
    // Stands in for the host migration that owns the table on a shared database.
    await createAiAuditTable(client)

    const s = await setupRealAudit()
    assert.isTrue(s.ready, 'the harness provisioned')
    await s.cleanup()

    assert.isTrue(
      await aiAuditTableExists(client),
      'teardown handed the table back; dropping it strands the owner migration ledger ' +
        'claiming a table that is gone, and `backoffice:setup` then repairs nothing'
    )
  }).skip(() => !ready, 'postgres not available; runs in CI')

  test('a database that did not have the table does not gain one', async ({ assert }) => {
    const client = db.connection(centralConn())
    await dropAiAuditTable(client)

    const s = await setupRealAudit()
    assert.isTrue(s.ready, 'the harness provisioned')
    await s.cleanup()

    assert.isFalse(
      await aiAuditTableExists(client),
      'teardown left nothing behind on a database that owns no such table, so a later ' +
        'migration run is not met by an object it did not create'
    )
  }).skip(() => !ready, 'postgres not available; runs in CI')
})
