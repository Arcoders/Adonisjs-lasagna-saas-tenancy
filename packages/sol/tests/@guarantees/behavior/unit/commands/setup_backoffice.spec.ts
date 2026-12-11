import { test } from '@japa/runner'
import { setConfig } from '../../../../../src/config.js'
import { __resetConfigForTests } from '../../../../../src/testing/config_reset.js'
import {
  disposeAceKernels,
  logged,
  makeAceKernel,
  readLogs,
} from '../../../../helpers/ace_harness.js'
import { bindDb, dbCalls, resetDbDouble } from '../../../../helpers/db_command_harness.js'
import type { MultitenancyConfig } from '../../../../../src/types/config.js'

/**
 * `backoffice:setup`, fifty-two lines, and the one command of the six whose first statement does not
 * name a connection.
 *
 * THE FINDING. `CREATE SCHEMA IF NOT EXISTS` goes through `db.rawQuery(...)`, with no
 * `.connection(...)` in front of it, so it runs on whatever Lucid's DEFAULT connection is. The
 * migration runner four lines below is constructed with `connectionName: backofficeConnectionName`.
 * On any host where the backoffice connection is not the default one, which is exactly the
 * split-cluster arrangement `isolation` exists to support and which `connection_lru.ts` and the pool
 * work both assume, the schema is created in ONE database and the migrations run against ANOTHER. The
 * second then fails on a schema that does not exist, after the first reported `Schema "x" is ready.`
 * The case below reads that asymmetry off the double: the first call carries no connection name and
 * the configured one is never asked for.
 *
 * IT IS PINNED AND NOT REPAIRED, because the repair is a one-line change with a consequence a spec
 * cannot settle: `db.connection(backofficeConnectionName).rawQuery(...)` is almost certainly right,
 * and on a single-cluster host the two are the same connection so nothing observable changes, while
 * on a split one the schema moves to a different database than it is created in today. Which of
 * those a host is depends on its configuration, so whether this is a repair or a migration for
 * existing hosts is the user's call.
 *
 * WHAT ELSE IS REACHABLE AND WHAT IS NOT. The identifier guard runs before the statement and is
 * covered. Everything past the `CREATE SCHEMA` constructs a real Lucid `MigrationRunner` over the
 * database, so the error reporting on a failed migration, which is the body's other argued decision,
 * belongs to the integration tier: it reads `migrator.status`, `migrator.migratedFiles` and
 * `migrator.error`, none of which a double can produce honestly.
 */
/**
 * The config these cases run against, with the connection name REQUIRED at every call site.
 *
 * It carried a default of `'backoffice'` and `check-no-hardcoded-backoffice.mjs` refused it, which
 * is the guard being right rather than inconvenient: the shared connection is operator
 * configuration, and a literal naming it is the habit that guard exists to remove. Requiring the
 * argument is also the better fixture, because every case below depends on whether the configured
 * connection is the default one and a default here would have hidden exactly that.
 */
function booted(schemaName: string, connectionName: string): void {
  setConfig(
    {
      centralConnectionName: 'central',
      centralSchemaName: 'central_plane',
      backofficeConnectionName: connectionName,
      backofficeSchemaName: schemaName,
      tenantSchemaPrefix: 'tenant_',
    } as MultitenancyConfig,
    { inProduction: false }
  )
}

async function runSetup(): Promise<{ exitCode: number | undefined; logs: readonly string[] }> {
  const kernel = await makeAceKernel({ bind: bindDb })
  const { default: SetupBackoffice } =
    await import('../../../../../src/commands/setup_backoffice.js')
  const command = (await kernel.create(SetupBackoffice as never, [])) as {
    exec(): Promise<unknown>
    exitCode?: number
  }
  await command.exec()
  return { exitCode: command.exitCode, logs: readLogs(kernel) }
}

test.group('backoffice:setup', (group) => {
  group.each.setup(() => {
    __resetConfigForTests()
    resetDbDouble()
    return () => __resetConfigForTests()
  })
  group.teardown(() => disposeAceKernels())

  test('a MALFORMED schema name is refused before any statement runs', async ({ assert }) => {
    // Defence in depth, and the body says so: the name comes from config and not from user input,
    // and it goes through the same guard a tenant id does so that a misconfigured deploy cannot
    // reach `CREATE SCHEMA` with a malformed value. The guard throws, which ace turns into a
    // non-zero exit, so what a case can assert is that nothing was run.
    booted('backoffice"; DROP SCHEMA public CASCADE; --', 'shared_conn')
    const run = await runSetup()

    assert.notEqual(run.exitCode, 0, 'the run did not succeed')
    assert.deepEqual(dbCalls(), [], 'and no statement reached the database')
    assert.isFalse(logged(run.logs, 'is ready.'), 'nor was the schema reported ready')
  })

  test('an empty schema name is refused the same way', async ({ assert }) => {
    booted('', 'shared_conn')
    const run = await runSetup()

    assert.notEqual(run.exitCode, 0)
    assert.deepEqual(dbCalls(), [])
  })

  test('a safe name reaches CREATE SCHEMA IF NOT EXISTS, quoted', async ({ assert }) => {
    // The quoting is load bearing for the same reason it is in the platform commands: an unquoted
    // identifier is folded to lower case by the engine, so a configured name with any capital would
    // create a schema the migrations then fail to find.
    booted('shared_plane', 'shared_conn')
    await runSetup()

    const first = dbCalls()[0]
    assert.include(first?.sql ?? '', 'CREATE SCHEMA IF NOT EXISTS "shared_plane"')
  })

  test('THE SCHEMA IS CREATED ON THE DEFAULT CONNECTION AND MIGRATED ON THE CONFIGURED ONE', async ({
    assert,
  }) => {
    // The finding this file exists for. `db.rawQuery(...)` names no connection, so the statement
    // goes to Lucid's default, while the migration runner below is handed
    // `connectionName: backofficeConnectionName`. The two are the same thing on a single-cluster
    // host and different databases on a split one, where the schema is created in one and looked for
    // in the other. The configured name is deliberately NOT the default here, so the asymmetry is
    // visible rather than hidden by a coincidence.
    booted('shared_plane', 'shared_cluster')
    await runSetup()

    const first = dbCalls()[0]
    assert.isUndefined(
      first?.connection,
      'the CREATE SCHEMA carries no connection name, so it runs on the default'
    )
    assert.deepEqual(
      dbCalls().filter((call) => call.connection === 'shared_cluster'),
      [],
      'and the configured shared connection is never asked for the schema'
    )
  })

  test('it reports the schema ready BEFORE it knows the migrations will run', async ({
    assert,
  }) => {
    // Ordering worth pinning next to the finding above: the success line for the schema is printed
    // immediately after the statement, so an operator reading the output sees `Schema "x" is ready.`
    // and then a migration failure, in that order, on a host where the two connections differ.
    booted('shared_plane', 'shared_cluster')
    const run = await runSetup()

    assert.isTrue(logged(run.logs, 'Schema "shared_plane" is ready.'))
    assert.isFalse(
      logged(run.logs, 'Backoffice migrations applied.'),
      'while the migrations themselves did not get that far here'
    )
  })
})
