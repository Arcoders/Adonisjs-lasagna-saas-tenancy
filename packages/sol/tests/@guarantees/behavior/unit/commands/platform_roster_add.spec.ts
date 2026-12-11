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
 * `sol:platform:roster:add`, which writes who MAY hold a platform grant, and whose two refusals are
 * both arguments about what a bad row would mean rather than input validation.
 *
 * `--kind` IS A TWO-WORD VOCABULARY and anything else is refused, because the column it writes is
 * half of the row's identity under `ON CONFLICT (principal_kind, principal_name)`: a third word would
 * create a parallel principal nobody looks up.
 *
 * A ROW WITH NO GRANTS IS WORSE THAN NO ROW, which the body says in those words, and it is the
 * sharper of the two refusals. `runAsPlatform` intersects what was asked against the roster and
 * records a `refused` row naming `roster-missing` when the intersection is short. A principal carried
 * by the roster with an empty grant set therefore produces a refusal saying the roster does not carry
 * it, about a principal it does, which is a message that sends the reader to the wrong place.
 *
 * AND THE GRANT NAMES ARE NOT VALIDATED, which is a measured limit this file pins rather than a gap
 * it reports. `PlatformGrant` is `keyof PlatformGrantRegistry`, closed at each consumer's COMPILE
 * time over the augmentations that compilation includes, so a satellite installed elsewhere declares
 * grants this command would reject and the engine cannot carry the vocabulary either. A misspelling
 * lands as a row that matches nothing, and what surfaces it is the `refused` audit row naming the
 * withheld grant. A case drives a nonsense grant to the end on purpose.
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

async function runRoster(
  argv: string[]
): Promise<{ exitCode: number | undefined; logs: readonly string[] }> {
  const kernel = await makeAceKernel({ bind: bindDb })
  const { default: PlatformRosterAdd } =
    await import('../../../../../src/commands/platform_roster_add.js')
  const command = (await kernel.create(PlatformRosterAdd as never, argv)) as {
    exec(): Promise<unknown>
    exitCode?: number
  }
  await command.exec()
  return { exitCode: command.exitCode, logs: readLogs(kernel) }
}

test.group('sol:platform:roster:add', (group) => {
  group.each.setup(() => {
    __resetConfigForTests()
    booted()
    resetDbDouble()
    return () => __resetConfigForTests()
  })
  group.teardown(() => disposeAceKernels())

  test('a --kind outside the two-word vocabulary is refused before the write', async ({
    assert,
  }) => {
    const run = await runRoster(['oncall', '--grant=tenant:enter', '--kind=robot'])

    assert.equal(run.exitCode, 1)
    assert.isTrue(logged(run.logs, '--kind must be operator or system, got "robot"'))
    assert.deepEqual(dbCalls(), [])
  })

  test('NO GRANT IS REFUSED, because the row it would write lies about itself', async ({
    assert,
  }) => {
    const run = await runRoster(['oncall'])

    assert.equal(run.exitCode, 1)
    assert.isTrue(logged(run.logs, 'At least one --grant is required'))
    assert.isTrue(
      logged(run.logs, 'sessions open with the empty set'),
      'and the refusal says what the bad row would do rather than only that it is bad'
    )
    assert.deepEqual(dbCalls(), [])
  })

  test('the kind DEFAULTS to operator and reaches the row as a binding', async ({ assert }) => {
    await runRoster(['oncall', '--grant=tenant:enter'])

    const call = dbCalls()[0]
    assert.deepEqual([...(call?.bindings ?? [])].slice(0, 2), ['operator', 'oncall'])
  })

  test('--kind=system is admitted, which is how a call site gets a roster row', async ({
    assert,
  }) => {
    const run = await runRoster(['tenant-exec', '--grant=tenant:enter', '--kind=system'])

    assert.notEqual(run.exitCode, 1)
    assert.deepEqual([...(dbCalls()[0]?.bindings ?? [])].slice(0, 2), ['system', 'tenant-exec'])
    assert.isTrue(logged(run.logs, 'system "tenant-exec" may hold: tenant:enter'))
  })

  test('the grants travel as ONE binding and not as joined text', async ({ assert }) => {
    // The column is an array, so the whole list is the third binding. Pinned because a reader
    // simplifying this to a join would produce a row whose single element is a comma-separated
    // string, which matches no grant and reads as a provisioned principal.
    await runRoster(['oncall', '--grant=tenant:enter', '--grant=audit:read'])

    assert.deepEqual([...(dbCalls()[0]?.bindings ?? [])][2], ['tenant:enter', 'audit:read'])
  })

  test('an absent --note becomes an empty string, which NULLIF turns into NULL', async ({
    assert,
  }) => {
    // The pairing is what makes it worth a case: the command passes `''` and the statement carries
    // `NULLIF(?, '')`, so neither half means anything without the other, and a reader removing the
    // `|| ''` would write an undefined binding instead of a NULL.
    await runRoster(['oncall', '--grant=tenant:enter'])

    const call = dbCalls()[0]
    assert.equal([...(call?.bindings ?? [])][3], '')
    assert.include(call?.sql ?? '', "NULLIF(?, '')")
  })

  test('a --note is passed through verbatim', async ({ assert }) => {
    await runRoster(['oncall', '--grant=tenant:enter', '--note=rota 2026-Q4'])

    assert.equal([...(dbCalls()[0]?.bindings ?? [])][3], 'rota 2026-Q4')
  })

  test('the relation is SCHEMA QUALIFIED, which search_path would otherwise have decided', async ({
    assert,
  }) => {
    await runRoster(['oncall', '--grant=tenant:enter'])

    const sql = dbCalls()[0]?.sql ?? ''
    assert.include(sql, '"central_plane"."sol_platform_roster"')
    assert.notInclude(sql, 'INTO sol_platform_roster')
  })

  test('it writes to central by default and --connection overrides', async ({ assert }) => {
    await runRoster(['oncall', '--grant=tenant:enter'])
    assert.lengthOf(callsOn('central'), 1)

    resetDbDouble()
    await runRoster(['oncall', '--grant=tenant:enter', '--connection=provisioning'])
    assert.lengthOf(callsOn('provisioning'), 1)
    assert.deepEqual(callsOn('central'), [])
  })

  test('A NONSENSE GRANT IS WRITTEN, which is the limit the body names', async ({ assert }) => {
    // Driven to the end deliberately. The vocabulary is a compile-time type and cannot be checked
    // here, so a misspelling lands as a row that matches nothing and the only thing that surfaces it
    // is a `refused` audit row naming the withheld grant, one command away. A case asserting a
    // refusal here would be asserting a control that cannot exist.
    const run = await runRoster(['oncall', '--grant=tenant:entre'])

    assert.notEqual(run.exitCode, 1)
    assert.deepEqual([...(dbCalls()[0]?.bindings ?? [])][2], ['tenant:entre'])
    assert.isTrue(logged(run.logs, 'may hold: tenant:entre'))
  })

  test('the success line says what the row does NOT decide', async ({ assert }) => {
    // Both clauses matter to an operator acting during an incident: the host's authorizer narrows
    // below the roster, so a row is a ceiling and not a grant, and a session already open does not
    // pick this change up, so adding a row does not widen anything in flight.
    const run = await runRoster(['oncall', '--grant=tenant:enter'])

    assert.isTrue(logged(run.logs, 'platform.authorize still narrows below this'))
    assert.isTrue(logged(run.logs, 'a session already open is'))
  })
})
