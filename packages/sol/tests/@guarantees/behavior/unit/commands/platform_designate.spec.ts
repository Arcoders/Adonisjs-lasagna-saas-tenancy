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
 * `sol:platform:designate`, ISO-13's designation, and the one command here with FOUR modes decided in
 * one `run` by the order its branches appear in.
 *
 * THE ORDER IS THE CONTRACT AND NOTHING ELSE STATES IT. `--list` returns before the role is required,
 * so listing needs no argument; the missing-role refusal comes next, so `--withdraw` with no role is
 * refused rather than withdrawing nothing; `--withdraw` comes before the `--reason` check, so
 * withdrawing needs no reason while designating does. Four cases drive those boundaries, because a
 * reader reordering two of these branches would change what the command accepts without changing a
 * single message.
 *
 * AN EMPTY DESIGNATION SET IS A REFUSED HOST AND NOT A NARROWED ONE, which is why `--list` over
 * nothing WARNS rather than printing an empty list. With no live row every cross-tenant read on the
 * host is refused, whatever session is open and whatever grants it holds, and that is invisible from
 * outside the engine. The severity of that line is the whole of the difference, so a case asserts the
 * sentence rather than the absence of rows.
 *
 * TWO BRANCHES REPORT A NO-OP AS A STATE AND EXIT 0, deliberately and for the same reason
 * `sol:platform:revoke` does: a withdraw that matched nothing and a designate that hit `DO NOTHING`
 * both leave the postcondition the operator wanted, and each names the two states it could be so
 * neither has to be guessed from the ledger.
 *
 * AND THE SUCCESS LINE SAYS WHAT BEING DESIGNATED IS NOT. Designated is not GRANTED: an undesignated
 * grant still fails with `42501`, and the line says so, because the two are configured in different
 * places and an operator who designated a role and stopped there has done half the job.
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

async function runDesignate(
  argv: string[]
): Promise<{ exitCode: number | undefined; logs: readonly string[] }> {
  const kernel = await makeAceKernel({ bind: bindDb })
  const { default: PlatformDesignate } =
    await import('../../../../../src/commands/platform_designate.js')
  const command = (await kernel.create(PlatformDesignate as never, argv)) as {
    exec(): Promise<unknown>
    exitCode?: number
  }
  await command.exec()
  return { exitCode: command.exitCode, logs: readLogs(kernel) }
}

test.group('sol:platform:designate', (group) => {
  group.each.setup(() => {
    __resetConfigForTests()
    booted()
    resetDbDouble()
    return () => __resetConfigForTests()
  })
  group.teardown(() => disposeAceKernels())

  test('--list over an EMPTY SET WARNS that every cross-tenant read is refused', async ({
    assert,
  }) => {
    resetDbDouble({ answer: () => [] })
    const run = await runDesignate(['--list'])

    assert.isTrue(logged(run.logs, 'No live designation on "central"'))
    assert.isTrue(logged(run.logs, 'Every read across tenants on this host is'))
    // The severity is read off the marker the raw renderer prefixes, `[ yellow(warn) ]`, not off the
    // word "warning": the level is what makes this line different from the listing below it, and a
    // reader downgrading it to `info` would leave a refused host looking like a configured one.
    assert.isTrue(
      logged(run.logs, 'yellow(warn)'),
      'at warning severity, because an empty set is a refused host and not a narrowed one'
    )
    assert.notEqual(run.exitCode, 1, 'and it is not an error, because nothing was asked to change')
  })

  test('--list prints the live rows and writes nothing', async ({ assert }) => {
    resetDbDouble({
      answer: () => [
        { role_name: 'sweeper', reason: 'nightly rollups' },
        { role_name: 'analytics', reason: null },
      ],
    })
    const run = await runDesignate(['--list'])

    assert.isTrue(logged(run.logs, 'sweeper'))
    assert.isTrue(logged(run.logs, 'nightly rollups'))
    assert.isTrue(logged(run.logs, 'analytics'), 'a null reason still lists the role')
    assert.lengthOf(dbCalls(), 1, 'one read and no write')
  })

  test('--list needs NO role, which is what its position before the refusal buys', async ({
    assert,
  }) => {
    resetDbDouble({ answer: () => [] })
    const run = await runDesignate(['--list'])

    assert.isFalse(logged(run.logs, 'A role is required'))
  })

  test('without --list a missing role is refused with exit 1', async ({ assert }) => {
    const run = await runDesignate([])

    assert.equal(run.exitCode, 1)
    assert.isTrue(logged(run.logs, 'A role is required'))
    assert.deepEqual(dbCalls(), [])
  })

  test('--withdraw needs NO reason, which designating does', async ({ assert }) => {
    // The ordering that decides it: the withdraw branch sits above the `--reason` check, so the two
    // modes have different required arguments and nothing but the branch order says so.
    resetDbDouble({ answer: () => [{ role_name: 'sweeper' }] })
    const run = await runDesignate(['sweeper', '--withdraw'])

    assert.notEqual(run.exitCode, 1)
    assert.isFalse(logged(run.logs, 'A --reason is required'))
    assert.isTrue(logged(run.logs, '"sweeper" is withdrawn'))
  })

  test('a withdraw that matched nothing reports the STATE and exits 0', async ({ assert }) => {
    resetDbDouble({ answer: () => [] })
    const run = await runDesignate(['sweeper', '--withdraw'])

    assert.notEqual(run.exitCode, 1)
    assert.isTrue(logged(run.logs, 'holds no live designation on "central"'))
    assert.isTrue(logged(run.logs, 'It was never designated, or it was already withdrawn'))
    assert.isFalse(logged(run.logs, 'is withdrawn.'), 'and it does not claim to have withdrawn one')
  })

  test('the withdraw ROW STAYS, which the success line promises and the SQL has to honour', async ({
    assert,
  }) => {
    resetDbDouble({ answer: () => [{ role_name: 'sweeper' }] })
    const run = await runDesignate(['sweeper', '--withdraw'])

    const sql = dbCalls()[0]?.sql ?? ''
    assert.include(sql, 'UPDATE', 'it updates rather than deletes')
    assert.notInclude(sql.toUpperCase(), 'DELETE FROM')
    assert.isTrue(logged(run.logs, 'The row stays, with'))
  })

  test('designating without --reason is refused with exit 1 and no write', async ({ assert }) => {
    const run = await runDesignate(['sweeper'])

    assert.equal(run.exitCode, 1)
    assert.isTrue(logged(run.logs, 'A --reason is required'))
    assert.deepEqual(dbCalls(), [])
  })

  test('a designation that inserted says what being designated is NOT', async ({ assert }) => {
    // The second half of the operator's job lives in a different place, so the line names the error
    // code they would otherwise meet at the first sweep.
    resetDbDouble({ answer: () => [{ role_name: 'sweeper' }] })
    const run = await runDesignate(['sweeper', '--reason=nightly rollups'])

    assert.notEqual(run.exitCode, 1)
    assert.isTrue(logged(run.logs, 'may now have a cross-tenant read presented on it'))
    assert.isTrue(logged(run.logs, 'Being designated is not'))
    assert.isTrue(logged(run.logs, '42501'))
    assert.deepEqual([...(dbCalls()[0]?.bindings ?? [])], ['sweeper', 'nightly rollups'])
  })

  test('a designation that hit DO NOTHING reports the state and exits 0', async ({ assert }) => {
    resetDbDouble({ answer: () => [] })
    const run = await runDesignate(['sweeper', '--reason=nightly rollups'])

    assert.notEqual(run.exitCode, 1)
    assert.isTrue(logged(run.logs, 'is already designated on "central", so nothing was written'))
    assert.isTrue(logged(run.logs, 'keeps the reason and the operator'))
  })

  test('every statement is qualified with the configured central schema', async ({ assert }) => {
    resetDbDouble({ answer: () => [{ role_name: 'sweeper' }] })
    await runDesignate(['sweeper', '--reason=why'])
    await runDesignate(['sweeper', '--withdraw'])
    await runDesignate(['--list'])

    assert.lengthOf(dbCalls(), 3)
    for (const call of dbCalls()) {
      assert.include(call.sql, 'central_plane', `qualified: ${call.sql.slice(0, 40)}`)
    }
  })

  test('--connection moves every mode off the default connection', async ({ assert }) => {
    resetDbDouble({ answer: () => [{ role_name: 'sweeper' }] })
    await runDesignate(['sweeper', '--reason=why', '--connection=provisioning'])

    assert.lengthOf(callsOn('provisioning'), 1)
    assert.deepEqual(callsOn('central'), [])
  })
})
