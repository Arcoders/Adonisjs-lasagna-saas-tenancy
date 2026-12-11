import { test } from '@japa/runner'
import TenantRepl from '../../../../../src/commands/tenant_repl.js'
import { __resetConfigForTests } from '../../../../../src/testing/config_reset.js'
import { __resetActiveDriverCache } from '../../../../../src/isolation/unpublished/active_driver_seam.js'
import { disposeAceKernels, logged, runCommand } from '../../../../helpers/ace_harness.js'
import {
  bootedMigrationConfig,
  installMigrationDriver,
  wiredTenants,
} from '../../../../helpers/migration_command_harness.js'

/**
 * `tenant:repl`, of which exactly one arm is testable at this tier, and the measurement that says so
 * is the point of this file.
 *
 * WHAT WAS TRIED AND WHAT IT MEASURED. The interesting claim in this command is that its banner
 * advertises six names, "tenant, db, audit, queue, circuit, logCtx", three lines above a
 * `repl.start({ tenant, db, audit, queue, circuit, logCtx })` that supplies them: two independent
 * lists, one prose and one code, that nothing has ever compared, so an operator who types a promised
 * name and finds it undefined cannot tell which side was wrong. A case was written to parse the names
 * out of the banner and assert they are exactly the keys handed to `start`, with the REPL replaced by
 * a double bound as `'repl'` in the container.
 *
 * IT DOES NOT WORK AND THE REASON IS NOT A HARNESS GAP. `container.make('repl')` does not resolve a
 * value bound with `bindValue('repl', ...)`: measured, it answers an object carrying the keys
 * `colors` and `server`, which is the REAL REPL service the framework registers, and the binding made
 * in the spec loses. So every case past the lookup drives an actual REPL, which starts a server
 * reading stdin inside the unit suite. That is a process this tier has no business creating, so the
 * attempt was withdrawn rather than left in with a comment excusing it.
 *
 * WHAT THAT LEAVES, stated rather than papered over. The refusal below is reachable and covered: it
 * returns before the driver, before the container and before the REPL. The banner and the preloaded
 * context are covered by NOTHING, and closing that needs either a seam in this command, which is a
 * change to a `carried` body and so the user's decision, or the integration tier with a real REPL and
 * a torn-down process. The comparison is worth having, because a prose list and a code list three
 * lines apart is precisely the shape this package exists to remove, and it is recorded here so the
 * next reader does not have to rediscover why it is absent.
 */
test.group('tenant:repl', (group) => {
  group.each.setup(() => {
    __resetConfigForTests()
    bootedMigrationConfig()
    return () => {
      __resetActiveDriverCache()
      __resetConfigForTests()
    }
  })
  group.teardown(() => disposeAceKernels())

  test('a tenant that does not exist is refused with exit 1 before anything is opened', async ({
    assert,
  }) => {
    // The one arm that returns before the driver is asked for, so the one arm a unit spec can reach.
    // The driver double recording nothing is the evidence that the refusal is EARLY rather than
    // merely first in the output.
    const calls = installMigrationDriver()
    const run = await runCommand(TenantRepl, ['nope'], wiredTenants([]))

    assert.equal(run.exitCode, 1)
    assert.isTrue(logged(run.logs, 'Tenant "nope" not found'))
    assert.deepEqual(calls, [], 'no connection was opened for a tenant that does not exist')
  })

  test('the declared options are what make this command end itself rather than ace end it', async ({
    assert,
  }) => {
    // `staysAlive` is why the refusal above calls `terminate()` instead of simply returning, and why
    // a reader deleting that call would leave a process hanging on a mistyped id. It is a static
    // declaration, so asserting it is cheap, and this is the only place the pairing is written down.
    assert.isTrue(TenantRepl.options.staysAlive)
    assert.isTrue(TenantRepl.options.startApp)
    assert.equal(TenantRepl.commandName, 'tenant:repl')
  })
})
