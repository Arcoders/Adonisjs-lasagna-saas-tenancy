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
 * `tenant:secrets:reencrypt`, the command an operator runs when secrets look wrong, and the three
 * things it decides before it reads a single ciphertext.
 *
 * `APP_KEY` IS REQUIRED AND THE REFUSAL IS FIRST, before the connection is touched, which is the
 * right order for a tool whose whole job is to re-encrypt: with no current key there is nothing to
 * re-encrypt TO, and a command that opened a connection first would have to decide what to do with
 * it.
 *
 * `OLD_APP_KEY` IS OPTIONAL AND ITS ABSENCE IS A DIFFERENT MODE, not a missing argument. Unset, or
 * set to the same value as the current key, means a CONTEXT migration: there is no separate key to
 * recover from, so the classifier uses the current key for its old-key attempts. Set and different,
 * it is a rotation as well. The mode is announced in one line and that line is the only place the
 * distinction is visible to an operator, so two cases read it.
 *
 * THE WORK LIST IS A REGISTRY AND NOT AN ARRAY, since 2026-11-05, which is why a satellite that adds
 * an encrypted column is covered without an edit to sol. A case asserts that the loop asks
 * `information_schema` about each registered table by name, because the registry being the source is
 * invisible from the output unless you look at which tables were asked about.
 *
 * WHAT IS NOT DRIVEN AND WHY IT IS NAMED. Past the installed-table check the command reads rows
 * through Lucid's QUERY BUILDER, `conn.query().from(table).select(...)`, and then hands each value to
 * `classifySecretRotation`, which needs real ciphertext written under a real key. A double for the
 * builder would be a double agreeing with itself about the one thing only the encryption can settle,
 * so the classifier's four outcomes, and the long argument in the body about naming what is KNOWN
 * rather than choosing between a lost key and a changed context, belong to the integration tier. The
 * arms below are the ones that return before any of that.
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

async function runReencrypt(
  argv: string[],
  env: { APP_KEY?: string; OLD_APP_KEY?: string }
): Promise<{ exitCode: number | undefined; logs: readonly string[] }> {
  const previous = { APP_KEY: process.env.APP_KEY, OLD_APP_KEY: process.env.OLD_APP_KEY }
  if (env.APP_KEY === undefined) delete process.env.APP_KEY
  else process.env.APP_KEY = env.APP_KEY
  if (env.OLD_APP_KEY === undefined) delete process.env.OLD_APP_KEY
  else process.env.OLD_APP_KEY = env.OLD_APP_KEY

  try {
    const kernel = await makeAceKernel({ bind: bindDb })
    const { default: TenantSecretsReencrypt } =
      await import('../../../../../src/commands/tenant_secrets_reencrypt.js')
    const command = (await kernel.create(TenantSecretsReencrypt as never, argv)) as {
      exec(): Promise<unknown>
      exitCode?: number
    }
    await command.exec()
    return { exitCode: command.exitCode, logs: readLogs(kernel) }
  } finally {
    // The environment is process-wide, so a case that leaked a key would decide the next one's mode.
    if (previous.APP_KEY === undefined) delete process.env.APP_KEY
    else process.env.APP_KEY = previous.APP_KEY
    if (previous.OLD_APP_KEY === undefined) delete process.env.OLD_APP_KEY
    else process.env.OLD_APP_KEY = previous.OLD_APP_KEY
  }
}

test.group('tenant:secrets:reencrypt', (group) => {
  group.each.setup(() => {
    __resetConfigForTests()
    booted()
    // Every registered table answers "not installed", which is what keeps these cases out of the
    // query builder and the classifier.
    resetDbDouble({ answer: () => ({ rows: [] }) })
    return () => __resetConfigForTests()
  })
  group.teardown(() => disposeAceKernels())

  test('no APP_KEY is refused with exit 1 before the connection is touched', async ({ assert }) => {
    const run = await runReencrypt([], {})

    assert.equal(run.exitCode, 1)
    assert.isTrue(logged(run.logs, 'APP_KEY is not set; cannot re-encrypt secrets.'))
    assert.deepEqual(dbCalls(), [], 'and no connection work was done first')
  })

  test('with no OLD_APP_KEY it announces a CONTEXT MIGRATION', async ({ assert }) => {
    const run = await runReencrypt([], { APP_KEY: 'current-key-value' })

    assert.isTrue(logged(run.logs, 'Mode: context migration.'))
    assert.isFalse(logged(run.logs, 'rotation'))
  })

  test('an OLD_APP_KEY EQUAL to the current one is the same mode, not a rotation', async ({
    assert,
  }) => {
    // The equality check is what makes a re-run after a rotation idempotent in its reporting: an
    // operator who left both variables set to the same value has not started a second rotation.
    const run = await runReencrypt([], {
      APP_KEY: 'current-key-value',
      OLD_APP_KEY: 'current-key-value',
    })

    assert.isTrue(logged(run.logs, 'Mode: context migration.'))
    assert.isFalse(logged(run.logs, 'rotation'))
  })

  test('a DIFFERENT OLD_APP_KEY announces a rotation as well as the migration', async ({
    assert,
  }) => {
    const run = await runReencrypt([], {
      APP_KEY: 'current-key-value',
      OLD_APP_KEY: 'previous-key-value',
    })

    assert.isTrue(logged(run.logs, 'Mode: APP_KEY rotation + context migration.'))
  })

  test('it asks information_schema about each REGISTERED table, on the backoffice connection', async ({
    assert,
  }) => {
    // The registry being the work list is invisible from the output, so what a case can see is WHICH
    // tables were asked about and that the schema is a binding rather than interpolated text.
    const run = await runReencrypt([], { APP_KEY: 'current-key-value' })
    void run

    assert.isAbove(
      callsOn('backoffice').length,
      0,
      'the whole loop runs on the backoffice connection'
    )
    assert.deepEqual(callsOn('central'), [])
    for (const call of callsOn('backoffice')) {
      assert.include(call.sql, 'information_schema.tables')
      assert.equal([...(call.bindings ?? [])][0], 'backoffice', 'the schema travels as a binding')
      assert.isString([...(call.bindings ?? [])][1], 'and so does the table name')
    }
  })

  test('a table that is not installed is SKIPPED by name rather than failing the run', async ({
    assert,
  }) => {
    // A host that installed sol without a satellite's migrations is not a broken host, and the skip
    // names the table so an operator can tell a deliberate absence from a missing migration.
    const run = await runReencrypt([], { APP_KEY: 'current-key-value' })

    assert.isTrue(logged(run.logs, 'not installed, skipped'))
    assert.notEqual(run.exitCode, 1, 'and skipping everything is not a failure')
  })

  test('--dry-run changes the WORDING and not the classification', async ({ assert }) => {
    // Written as full-log equality first, which was wrong and better than expected: the flag does
    // not only guard the write, it also moves the summary's verb and the closing line, so a dry run
    // never prints a sentence claiming work happened. The mode line and the skips are identical,
    // which is the half that matters, because it means a dry run reports the same decisions.
    const wet = await runReencrypt([], { APP_KEY: 'current-key-value' })
    resetDbDouble({ answer: () => ({ rows: [] }) })
    const dry = await runReencrypt(['--dry-run'], { APP_KEY: 'current-key-value' })

    const decisions = (logs: readonly string[]) =>
      logs.filter((line) => line.includes('Mode:') || line.includes('not installed, skipped'))
    assert.deepEqual([...decisions(dry.logs)], [...decisions(wet.logs)])

    assert.isTrue(logged(dry.logs, 'would re-encrypt 0'), 'the verb is conditional')
    assert.isTrue(logged(wet.logs, 're-encrypted 0'), 'and indicative on a real run')
    assert.isTrue(logged(dry.logs, 'Dry run complete'))
    assert.isTrue(logged(wet.logs, 'Secrets migrated'))
    assert.isFalse(
      logged(dry.logs, 'Secrets migrated'),
      'a dry run never claims the secrets were migrated'
    )
  })
})
