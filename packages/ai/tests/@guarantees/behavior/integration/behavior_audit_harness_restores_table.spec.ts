import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { failLoudIfRealPgRequired } from '../../../../../sol/tests/helpers/real_pg.js'
import {
  setupRealAudit,
  createAiAuditTable,
  dropAiAuditTable,
  aiAuditTableExists,
  aiAuditReplicationTableExists,
  aiAuditCheckpointTableExists,
  aiAuditColumns,
  snapshotAiAudit,
  restoreAiAudit,
  centralConn,
  type AiAuditSnapshot,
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
 *
 * The last two tests are the half that existence alone does not cover, and they exist
 * because the same demo database broke a second time after the first repair. Giving
 * back a table is not giving back the table you took: the harness DDL tracks the newest
 * stub, so one borrowed at the ledger's shape came back with a column the ledger had
 * never applied, and the migration that adds it then failed "already exists" on every
 * run — `backoffice:setup` exiting 1 forever. The first two tests stay green through
 * all of that, which is why these are written separately rather than folded in.
 */
let ready = false
let found: AiAuditSnapshot = { columns: null, replication: false, checkpoints: false }

test.group('the AI audit harness gives back the database it borrowed', (group) => {
  group.setup(async () => {
    const client = db.connection(centralConn())
    try {
      await client.rawQuery('SELECT 1')
      found = await snapshotAiAudit(client)
      ready = true
    } catch (error) {
      failLoudIfRealPgRequired(
        `the AI audit harness round-trip could not reach the "${centralConn()}" connection ` +
          `(${(error as Error)?.message ?? String(error)})`
      )
    }
    // This spec is the one thing here that decides existence on purpose, so it
    // restores what IT found before handing the database to the next group — through
    // the same call the tests below hold the harness to, shape included.
    return async () => {
      if (!ready) return
      await restoreAiAudit(db.connection(centralConn()), found)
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

  test('a table borrowed at an older shape comes back at that shape', async ({ assert }) => {
    const client = db.connection(centralConn())
    // Stands in for a host whose ledger stops one migration short of this package's
    // DDL, which is every host between the day a stub adds a column and the day that
    // host migrates. The demo app sat there for a whole wave.
    await createAiAuditTable(client)
    await client.rawQuery('ALTER TABLE backoffice.ai_audit_logs DROP COLUMN "derivation"')

    const s = await setupRealAudit()
    assert.isTrue(s.ready, 'the harness provisioned')
    await s.cleanup()

    assert.notInclude(
      (await aiAuditColumns(client)) ?? [],
      'derivation',
      'teardown handed back the shape it borrowed. Handing back a NEWER one is not a ' +
        'favour: the migration that adds the column then fails "already exists" on every ' +
        'run, and the ledger it belongs to can never converge on its own again'
    )
  }).skip(() => !ready, 'postgres not available; runs in CI')

  test('a host owning only the chain table is not handed the replication one', async ({
    assert,
  }) => {
    const client = db.connection(centralConn())
    // The demo app exactly: a migration for the chain table, none for the checkpoints.
    await createAiAuditTable(client)
    await client.rawQuery('DROP TABLE IF EXISTS backoffice.ai_audit_replication_checkpoints')

    const s = await setupRealAudit()
    assert.isTrue(s.ready, 'the harness provisioned')
    await s.cleanup()

    assert.isTrue(await aiAuditTableExists(client), 'the borrowed chain table came back')
    assert.isFalse(
      await aiAuditReplicationTableExists(client),
      'the two tables are two separate loans. Deciding both from one flag leaves a host ' +
        'owning a table no migration of its own can ever drop'
    )
  }).skip(() => !ready, 'postgres not available; runs in CI')

  test('and the RETENTION checkpoint table is a third loan, settled on its own', async ({
    assert,
  }) => {
    // D6-I4 gave the harness a third table, because the monotonic guarantee is a property of
    // both checkpoint tables and a spec cannot assert on one the harness does not own. A loan
    // with no case is how the second one broke a demo database, so it gets its own.
    const client = db.connection(centralConn())
    await createAiAuditTable(client)
    await client.rawQuery('DROP TABLE IF EXISTS backoffice.ai_audit_checkpoints')

    const s = await setupRealAudit()
    assert.isTrue(s.ready, 'the harness provisioned')
    assert.isTrue(
      await aiAuditCheckpointTableExists(client),
      'the harness provisions it, which is what lets the monotonic spec exist at all'
    )
    await s.cleanup()

    assert.isFalse(
      await aiAuditCheckpointTableExists(client),
      'and gives it back: a host that has never archived owns no retention mark, and being ' +
        'handed one leaves a table no migration of its own can ever drop'
    )
  }).skip(() => !ready, 'postgres not available; runs in CI')
})
