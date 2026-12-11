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
 * `sol:platform:revoke`, the first of the six commands that value-import
 * `@adonisjs/lucid/services/db` to be run by anything, and the one that writes the most privileged
 * row this package has.
 *
 * HOW A SPEC REACHES IT AT ALL, which is the recipe the other five share. That service runs
 * `await app.booted(() => app.container.make(Database))` as its module loads, so this file must NOT
 * import the command at its own top level: it builds a kernel, binds the `Database` facade, and only
 * then `await import()`s the module. The facade is a single module-level object for a reason stated
 * in its own helper: the service caches its `db` on first load, so the first case in the process
 * fixes the object every later case sees.
 *
 * WHAT THE COMMAND DECIDES, and all four are decisions rather than mechanics. `--reason` is REQUIRED
 * and refused with exit 1, for the reason SCP-02 makes `unscoped`'s reason required: the most
 * privileged rows the platform writes are exactly where an optional justification leaves a fact with
 * no cause. The connection DEFAULTS to the central one, which the flag's own description says is
 * right only where that connection owns the ledger. Both relations in the statement are SCHEMA
 * QUALIFIED, which they were not until 2026-11-03, and the body says no gate can see the difference
 * because the defect is the ABSENCE of a name rather than a wrong one, so a case reads the SQL. And
 * a revoke that matched nothing exits 0, deliberately, because the postcondition the operator wanted
 * holds either way.
 */
const SESSION = '3f6a1c42-0000-4000-8000-000000000001'

function booted(): void {
  setConfig(
    {
      centralConnectionName: 'central',
      // `centralTable()` qualifies with this and nothing defaults it, so a fixture without it makes
      // every statement in this command throw a TypeError inside a template literal, which is how
      // the field was found.
      centralSchemaName: 'central_plane',
      backofficeConnectionName: 'backoffice',
      backofficeSchemaName: 'backoffice',
      tenantSchemaPrefix: 'tenant_',
    } as MultitenancyConfig,
    { inProduction: false }
  )
}

/** Build the kernel, bind the db, import the command only then, and run it. */
async function runRevoke(
  argv: string[]
): Promise<{ exitCode: number | undefined; logs: readonly string[] }> {
  const kernel = await makeAceKernel({ bind: bindDb })
  const { default: PlatformRevoke } = await import('../../../../../src/commands/platform_revoke.js')
  const command = (await kernel.create(PlatformRevoke as never, argv)) as {
    exec(): Promise<unknown>
    exitCode?: number
  }
  await command.exec()
  return { exitCode: command.exitCode, logs: readLogs(kernel) }
}

test.group('sol:platform:revoke', (group) => {
  group.each.setup(() => {
    __resetConfigForTests()
    booted()
    resetDbDouble()
    return () => __resetConfigForTests()
  })
  group.teardown(() => disposeAceKernels())

  test('a missing --reason is refused with exit 1 and no statement is run', async ({ assert }) => {
    const run = await runRevoke([SESSION])

    assert.equal(run.exitCode, 1)
    assert.isTrue(logged(run.logs, 'A --reason is required'))
    assert.deepEqual(dbCalls(), [], 'the refusal is before the write and not after it')
  })

  test('it writes to the CENTRAL connection by default', async ({ assert }) => {
    resetDbDouble({ answer: () => [{ session_id: SESSION }] })
    const run = await runRevoke([SESSION, '--reason=incident 4417'])

    assert.lengthOf(callsOn('central'), 1)
    assert.isTrue(logged(run.logs, `Session ${SESSION} is revoked`))
    assert.notEqual(run.exitCode, 1)
  })

  test('--connection overrides it, which is the only way to run as the real owner', async ({
    assert,
  }) => {
    resetDbDouble({ answer: () => [{ session_id: SESSION }] })
    await runRevoke([SESSION, '--reason=incident', '--connection=provisioning'])

    assert.lengthOf(callsOn('provisioning'), 1)
    assert.deepEqual(callsOn('central'), [], 'and nothing went to the default')
  })

  test('BOTH RELATIONS ARE SCHEMA QUALIFIED, which no gate can check', async ({ assert }) => {
    // The body says this in its own comment: the statement was unqualified until 2026-11-03, so the
    // write landed in whichever schema headed the provisioning connection's `search_path`, and
    // ISO-10's scan cannot see it because that scan looks for a hardcoded NAME while this defect is
    // the absence of one. A spec reading the SQL is the only control available, which is weaker than
    // a type and stronger than the comment that was there before.
    resetDbDouble({ answer: () => [{ session_id: SESSION }] })
    await runRevoke([SESSION, '--reason=incident'])

    // The qualified form is QUOTED on both sides, `"schema"."relation"`, which a first version of
    // this case did not expect and which matters: an unquoted identifier is folded to lower case by
    // the engine, so the quoting is part of what makes a configured schema name mean itself.
    const sql = dbCalls()[0]?.sql ?? ''
    assert.include(sql, '"central_plane"."sol_platform_session_closures"', 'the closure table')
    assert.include(sql, '"central_plane"."sol_platform_sessions"', 'and the session table it reads')
    assert.notInclude(
      sql,
      'INTO sol_platform_session_closures',
      'neither name appears bare, which is what search_path would have resolved'
    )
    assert.notInclude(sql, 'FROM sol_platform_sessions')
  })

  test('the reason and the id travel as BINDINGS and not as text', async ({ assert }) => {
    // Worth one assertion because the statement is a template literal carrying two qualified
    // identifiers, so a reader could reasonably assume the values are interpolated too.
    resetDbDouble({ answer: () => [{ session_id: SESSION }] })
    await runRevoke([SESSION, `--reason=it's an incident`])

    const call = dbCalls()[0]
    assert.deepEqual([...(call?.bindings ?? [])], [`it's an incident`, SESSION])
    assert.notInclude(call?.sql ?? '', 'incident')
  })

  test('a revoke that matched NOTHING exits 0 and names all three states it could be', async ({
    assert,
  }) => {
    // Deliberate, and the body argues it: no such session, already closed, already revoked. None is
    // an error, because the postcondition the operator wanted, that this session is not open, holds
    // in all three. A command that exited 1 here would make a safe re-run look like a failure.
    resetDbDouble({ answer: () => [] })
    const run = await runRevoke([SESSION, '--reason=incident'])

    assert.notEqual(run.exitCode, 1)
    assert.isTrue(logged(run.logs, `No open session ${SESSION} on "central"`))
    assert.isTrue(logged(run.logs, 'It does not exist, or it was already'))
    assert.isFalse(logged(run.logs, 'is revoked.'), 'and it does not claim it revoked anything')
  })

  test('it reads a { rows } answer as well as a bare array', async ({ assert }) => {
    // Both shapes are real: `rawQuery` answers an array on some drivers and an object carrying
    // `rows` on others, and the body normalises both in one expression. Asserting the second shape
    // is what stops a reader simplifying that expression to the first.
    resetDbDouble({ answer: () => ({ rows: [{ session_id: SESSION }] }) })
    const run = await runRevoke([SESSION, '--reason=incident'])

    assert.isTrue(logged(run.logs, `Session ${SESSION} is revoked`))
  })
})
