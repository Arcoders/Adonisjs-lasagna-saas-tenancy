import { test } from '@japa/runner'
import { setConfig } from '../../../../../src/config.js'
import { __resetConfigForTests } from '../../../../../src/testing/config_reset.js'
import {
  disposeAceKernels,
  logged,
  makeAceKernel,
  readLogs,
} from '../../../../helpers/ace_harness.js'
import { bindDb, callsOn, dbCalls, resetDbDouble } from '../../../../helpers/db_command_harness.js'
import type { MultitenancyConfig } from '../../../../../src/types/config.js'

/**
 * `sol:audit:harden`, the repair tool for the WORM chain's immutability triggers, and the one command
 * in this package whose refusals are about what it must NOT do.
 *
 * ITS DEFAULT CONNECTION IS THE BACKOFFICE ONE AND THE THREE PLATFORM COMMANDS DEFAULT TO CENTRAL.
 * That asymmetry is correct, because the chain tables live in the backoffice schema and the platform
 * ledger lives in the central one, and it is stated nowhere outside each flag's own description. A
 * case pins it, because an operator who learned the default from `sol:platform:revoke` would run this
 * one against the wrong database.
 *
 * TWO REFUSALS STOP BEFORE THE DDL AND BOTH ARE ARGUED IN THE BODY. An UNREADABLE catalog stops the
 * command, because the statements below would probably fail too and an operator who cannot be told
 * what the catalog holds should not be told what was changed. An ABSENT relation stops it because a
 * fresh host is not a broken one and the repair is the migration. Both set exit 1 and both say
 * "nothing was changed", which is the claim the cases below check by reading the double.
 *
 * `--check` IS THE THIRD STOP and it returns after reporting, so the transaction never opens. The
 * case for it asserts the ABSENCE of a transactional statement rather than the presence of a message,
 * because the message is cheap to keep by accident and the absence is the contract.
 *
 * WHAT IS NOT DRIVEN HERE. The repair path needs a trigger catalog the reader can parse into a full
 * matrix, and then a SECOND read whose verdicts differ from the first, which is a sequence only a
 * real PostgreSQL produces: the `still do not refuse` warning and the `moved` count both compare two
 * catalog reads. `check-stubs-render.mjs` compiles the statements this command installs and the
 * integration tier owns the round trip, so what is named rather than faked is the arm where the DDL
 * ran and did not take.
 */
function booted(): void {
  setConfig(
    {
      centralConnectionName: 'central',
      centralSchemaName: 'central_plane',
      backofficeConnectionName: 'backoffice',
      backofficeSchemaName: 'backoffice',
      tenantSchemaPrefix: 'tenant_',
    } as MultitenancyConfig,
    { inProduction: false }
  )
}

async function runHarden(
  argv: string[]
): Promise<{ exitCode: number | undefined; logs: readonly string[] }> {
  const kernel = await makeAceKernel({ bind: bindDb })
  const { default: AuditHarden } = await import('../../../../../src/commands/audit_harden.js')
  const command = (await kernel.create(AuditHarden as never, argv)) as {
    exec(): Promise<unknown>
    exitCode?: number
  }
  await command.exec()
  return { exitCode: command.exitCode, logs: readLogs(kernel) }
}

test.group('sol:audit:harden', (group) => {
  group.each.setup(() => {
    __resetConfigForTests()
    booted()
    resetDbDouble()
    return () => __resetConfigForTests()
  })
  group.teardown(() => disposeAceKernels())

  test('it defaults to the BACKOFFICE connection, not the central one', async ({ assert }) => {
    // The asymmetry with the three platform commands, which default to central. Both are right and
    // neither is stated outside a flag description, so an operator generalising from one would point
    // this command at the wrong database.
    resetDbDouble({ raises: new Error('relation "pg_trigger" does not exist') })
    await runHarden([])

    assert.isAbove(callsOn('backoffice').length, 0)
    assert.deepEqual(callsOn('central'), [])
  })

  test('--connection overrides it, which is the only way to run as the real owner', async ({
    assert,
  }) => {
    resetDbDouble({ raises: new Error('nope') })
    await runHarden(['--connection=provisioning'])

    assert.isAbove(callsOn('provisioning').length, 0)
    assert.deepEqual(callsOn('backoffice'), [])
  })

  test('AN UNREADABLE CATALOG STOPS IT, with exit 1 and no statement run', async ({ assert }) => {
    // The posture the body argues for: the install statements would probably fail too, and a tool
    // that cannot read the catalog has no business reporting what it changed. The evidence is that
    // NOTHING ran inside a transaction, which is where every repair statement goes.
    resetDbDouble({ raises: new Error('permission denied for table pg_trigger') })
    const run = await runHarden([])

    assert.equal(run.exitCode, 1)
    assert.isTrue(logged(run.logs, 'could not read the trigger catalog on "backoffice"'))
    assert.isTrue(logged(run.logs, 'Nothing was changed.'))
    assert.deepEqual(
      dbCalls().filter((call) => call.inTransaction),
      [],
      'no repair statement ran'
    )
  })

  test('the unreadable message carries the DATABASE reason and not just a verdict', async ({
    assert,
  }) => {
    // Without the engine's own words an operator cannot tell a missing grant from a missing
    // extension, and the command's only job on this path is to hand that over.
    resetDbDouble({ raises: new Error('permission denied for table pg_trigger') })
    const run = await runHarden([])

    assert.isTrue(logged(run.logs, 'permission denied for table pg_trigger'))
  })

  test('A HOST WITH NO CHAIN TABLES IS REFUSED AND POINTED AT THE MIGRATIONS', async ({
    assert,
  }) => {
    // A fresh host is not a broken one. The catalog answers nothing for every slot, which the reader
    // reports as `no-such-relation`, and the repair is the migration rather than this command.
    resetDbDouble({ answer: () => [] })
    const run = await runHarden([])

    assert.equal(run.exitCode, 1)
    assert.isTrue(logged(run.logs, "sol's"))
    assert.isTrue(logged(run.logs, 'migrations have not run here'))
    assert.isTrue(logged(run.logs, 'nothing was changed'))
    assert.deepEqual(
      dbCalls().filter((call) => call.inTransaction),
      []
    )
  })

  test('--check reports and opens NO transaction, which is its whole contract', async ({
    assert,
  }) => {
    // Asserted as the absence of a transactional statement rather than the presence of a message,
    // because the message survives a refactor that starts writing and the absence does not.
    resetDbDouble({ answer: () => [] })
    const run = await runHarden(['--check'])

    assert.deepEqual(
      dbCalls().filter((call) => call.inTransaction),
      []
    )
    assert.isAbove(dbCalls().length, 0, 'it did read the catalog')
    void run
  })

  test('it reports the BEFORE state per slot, which is what makes --check worth running', async ({
    assert,
  }) => {
    resetDbDouble({ answer: () => [] })
    const run = await runHarden(['--check'])

    assert.isTrue(logged(run.logs, 'before'), 'each slot is reported with its address and verdict')
    assert.isTrue(logged(run.logs, 'backoffice'), 'addressed in the configured schema')
  })
})
