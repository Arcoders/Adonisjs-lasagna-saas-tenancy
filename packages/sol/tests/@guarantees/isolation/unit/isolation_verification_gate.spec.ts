import { test } from '@japa/runner'
import type { Database } from '@adonisjs/lucid/database'
import type { ConnectionManagerContract } from '@adonisjs/lucid/types/database'
import type { ApplicationService } from '@adonisjs/core/types'
import type { MultitenancyConfig } from '../../../../src/types/config.js'
import type { TenantModelContract } from '../../../../src/types/contracts.js'
import type { ActiveTenantScope } from '../../../../src/types/scope.js'
import SchemaPgDriver from '../../../../src/isolation/unpublished/schema_pg_driver.js'
import RowScopePgDriver from '../../../../src/isolation/unpublished/rowscope_pg_driver.js'
import SolProvider from '../../../../src/providers/sol_provider.js'
import { isolationWiring } from '../../../../src/boot/isolation_wiring.js'
import {
  __setBootRefusalTerminatorForTests,
  stopServingAfterBootRefusal,
} from '../../../../src/boot/unpublished/boot_refusal.js'
import {
  __resetIsolationVerificationForTests,
  armIsolationVerification,
  isolationVerificationState,
  recordIsolationVerified,
  refuseIsolationVerification,
} from '../../../../src/isolation/unpublished/isolation_verification_gate.js'
import { __resetProcessConnectionBudget } from '../../../../src/isolation/unpublished/process_connection_budget.js'
import { admitTenantScope } from '../../../../src/scope/active_tenant_scope.js'
import { setConfig } from '../../../../src/config.js'
import { __resetConfigForTests } from '../../../../src/testing/config_reset.js'
import type { InstallerContext } from '../../../../src/boot/installer.js'

/**
 * THE RESIDUAL `ready` WINDOW, WHICH SECTION F OF THE RECORD OF 2026-11-07 DECLARED OPEN.
 *
 * What the window is, in one sentence of the measurement `boot_refusal.ts` carries: ISO-05's and
 * ISO-06's verification runs in provider `ready()`, because that is the first phase whose model
 * registry is complete, and `ready()` runs AFTER `app.start`'s callback has listened, so a request
 * arriving in between met a relation nobody had verified. Root 16 of that round measured the window
 * at four serial database round trips or more and widest on the hosts that reach it.
 *
 * WHAT THESE TESTS WITNESS, AND WHY A TIMING IS NOT ONE OF THEM. Nothing here waits for a clock. The
 * gate is a state machine with four states, and each test drives it to one and then asks what a
 * tenant connection does from there, so a run on a loaded machine cannot turn a pass into a failure.
 * The one test that is about ORDER, the boot refusal's, observes the order from inside the
 * terminator seam rather than from a second timer.
 *
 * THE PLANTS EACH OF THESE WAS WATCHED FAILING AGAINST, since a guard nobody has watched fail is not
 * a guard. Deleting `await assertIsolationVerified()` from the pooled driver's `connect` turns the
 * first two red; moving it below the cached-connection return turns the third red while leaving the
 * first two green, which is why the third exists; deleting `armIsolationVerification()` from
 * `start()` turns the fifth red and, with it, every one of the first three, since an unarmed gate is
 * open by design; deleting `refuseIsolationVerification` from `stopServingAfterBootRefusal` turns the
 * sixth red; and deleting it from the provider's `shutdown()` turns the seventh red.
 */

const TENANT_A = '11111111-1111-4111-8111-111111111111'

function tenant(id: string): TenantModelContract {
  return {
    id,
    name: `Tenant ${id}`,
    status: 'active',
    isDeleted: false,
  } as unknown as TenantModelContract
}

function scopeFor(id: string): ActiveTenantScope {
  return admitTenantScope({ tenant: tenant(id), entry: 'job', accepts: ['serve'] })
}

function seedConfig(): void {
  __resetConfigForTests()
  setConfig({
    tenantConnectionNamePrefix: 'tenant_',
    tenantSchemaPrefix: 'tenant_',
    centralConnectionName: 'central',
    backofficeConnectionName: 'backoffice',
    centralSchemaName: 'public',
    backofficeSchemaName: 'backoffice',
    isolation: {},
  } as unknown as MultitenancyConfig)
}

/**
 * A manager double with the three members `connect` calls, seeded with whatever is already
 * registered. `preregistered` is what makes the cached-connection early return reachable.
 */
function fakeDb(preregistered: string[] = []) {
  // The template is always registered, because `connect` reads its config to build the tenant's and
  // refuses without it. A double that omitted it failed the first run of this file for a reason that
  // had nothing to do with the gate, which is the shape the record of 2026-11-07 calls a dishonest
  // double: the fix was the double and not the mechanism.
  const nodes = new Map<string, unknown>(
    ['template', ...preregistered].map((name) => [
      name,
      { name, config: { client: 'pg', connection: {} } },
    ])
  )
  const manager = {
    has: (name: string) => nodes.has(name),
    get: (name: string) => nodes.get(name),
    add: (name: string, config: unknown) => {
      nodes.set(name, { name, config })
    },
    release: async (name: string) => {
      nodes.delete(name)
    },
  }
  return {
    manager: manager as unknown as ConnectionManagerContract,
    db: {
      manager,
      connection: (name: string) => ({ connectionName: name }),
    } as unknown as Database,
  }
}

/** The real driver with the one seam its base documents for a test that owns no database. */
class TestDriver extends SchemaPgDriver {
  constructor(private readonly fake: Database) {
    super({ templateConnectionName: 'template' })
  }

  protected override async lucid() {
    return { db: this.fake }
  }
}

/**
 * Let every queued microtask and one macrotask run.
 *
 * This is what stands in for "it did not resolve": a promise that has not settled after the loop has
 * drained its microtask queue and turned over once is not waiting on a clock, it is waiting on the
 * gate. It is NOT a sleep, so it cannot be made flaky by a loaded machine.
 */
async function quiesce(): Promise<void> {
  await new Promise<void>((resolve) => setImmediate(resolve))
}

/** Whether a promise has settled, read without awaiting it. */
function watch<T>(promise: Promise<T>): { settled: () => boolean; failed: () => unknown } {
  let settled = false
  let failed: unknown
  void promise.then(
    () => {
      settled = true
    },
    (error: unknown) => {
      settled = true
      failed = error
    }
  )
  return { settled: () => settled, failed: () => failed }
}

test.group("the ready window: a tenant connection waits for ISO-06's verification", (group) => {
  group.each.setup(() => {
    __resetIsolationVerificationForTests()
    __resetProcessConnectionBudget()
    seedConfig()
    return () => {
      __resetIsolationVerificationForTests()
      __resetProcessConnectionBudget()
      __resetConfigForTests()
    }
  })

  test('an armed gate holds a tenant connection until the verification opens it', async ({
    assert,
  }) => {
    armIsolationVerification()
    assert.equal(isolationVerificationState(), 'pending')

    const driver = new TestDriver(fakeDb().db)
    const connecting = driver.connect(scopeFor(TENANT_A))
    const seen = watch(connecting)

    await quiesce()
    // THE WHOLE POINT OF THE CHANGE. Before it, this connection was already resolved and the
    // request behind it was reading a relation whose policies nobody had checked.
    assert.isFalse(seen.settled())

    recordIsolationVerified()
    const connection = await connecting
    assert.equal(isolationVerificationState(), 'verified')
    assert.equal((connection as { connectionName: string }).connectionName, `tenant_${TENANT_A}`)
  })

  test('a refused verification refuses the connection, with the boot refusal as its cause', async ({
    assert,
  }) => {
    armIsolationVerification()
    const reason = new Error('relation "invoices" declares the shared plane and carries no policy')
    refuseIsolationVerification(reason)
    assert.equal(isolationVerificationState(), 'refused')

    const driver = new TestDriver(fakeDb().db)
    const error = await driver.connect(scopeFor(TENANT_A)).then(
      () => undefined,
      (caught: unknown) => caught
    )

    // A 500 and deliberately not a 503: the condition is permanent until the deploy is fixed, and
    // `IsolationConfigException`'s own docblock records that the request path re-throws it as-is
    // rather than rewriting it into a retry-able backoff.
    assert.equal((error as { code?: string }).code, 'E_ISOLATION_CONFIG')
    assert.equal((error as { status?: number }).status, 500)
    assert.equal((error as { cause?: unknown }).cause, reason)
    // The cause is attached rather than summarised, and the message still carries the reason, so an
    // operator reading one line of a log is not sent to a second one.
    assert.include((error as Error).message, 'carries no policy')
  })

  test('a connection the manager already has waits too, because the gate is the first statement', async ({
    assert,
  }) => {
    // ROOT 2 OF THE ROUND OF 2026-11-07 IN THE OTHER DIRECTION. `connect` returns early for a
    // connection the manager already holds, so a gate placed after the admission tiers, which is
    // where the ceiling's retry sits and the obvious place to copy, would be open for every tenant
    // whose pool entry survived an earlier request. This is the test that tells the two placements
    // apart: it is green at the head of the method and red anywhere below the early return.
    armIsolationVerification()
    const driver = new TestDriver(fakeDb([`tenant_${TENANT_A}`]).db)

    const seen = watch(driver.connect(scopeFor(TENANT_A)))
    await quiesce()
    assert.isFalse(seen.settled())

    recordIsolationVerified()
    await quiesce()
    assert.isTrue(seen.settled())
  })

  test('the row-scoping driver is gated too, which is the driver that needs it most', async ({
    assert,
  }) => {
    // It hands back the SHARED central connection, so what separates one tenant's rows from
    // another's is entirely the policies the verification checks. An ungated read here has no
    // mechanism behind it at all, rather than the wrong schema.
    armIsolationVerification()
    const driver = new RowScopePgDriver({})
    const seen = watch(driver.connect(scopeFor(TENANT_A)))
    await quiesce()
    assert.isFalse(seen.settled())

    refuseIsolationVerification(new Error('no'))
    await quiesce()
    assert.isTrue(seen.settled())
  })

  test('an unarmed gate is open, which is the declared weak half of this mechanism', async ({
    assert,
  }) => {
    // Witnessed rather than left to a docblock, because it is the one state in which the gate
    // protects nothing. A process that never installs sol's provider never arms, which is what this
    // package's own unit tier does, and it has no window to close because it has no listen.
    assert.equal(isolationVerificationState(), 'unarmed')
    const driver = new TestDriver(fakeDb().db)
    const connection = await driver.connect(scopeFor(TENANT_A))
    assert.equal((connection as { connectionName: string }).connectionName, `tenant_${TENANT_A}`)
  })

  test('a refusal with no waiter does not become an unhandled rejection', async ({ assert }) => {
    // THE COMMON CASE IS A REFUSAL NOBODY IS WAITING FOR, since a boot usually refuses with no
    // request in the window at all. The gate's deferred is rejected then, and a rejection with no
    // handler is what Node ends a process over, with a stack about a promise in place of the
    // operator's reason. `armIsolationVerification` attaches a no-op handler at creation for exactly
    // that, and this case is what holds it: the campaign's M13 was ALIVE until this existed, which
    // is to say the line was right and nothing in the suite could tell whether it was still there.
    //
    // THE LISTENER IS THE MEASUREMENT AND NOT A SAFETY NET. With the mutant the rejection reaches it
    // and this goes red; without the mutant it is never called. Adding one also keeps a failing run
    // from taking the runner down, which is why the plant could not be watched any other way.
    const reported: unknown[] = []
    const onUnhandled = (reason: unknown): void => {
      reported.push(reason)
    }
    process.on('unhandledRejection', onUnhandled)
    try {
      armIsolationVerification()
      refuseIsolationVerification(new Error('refused with nobody waiting'))
      // Node reports an unhandled rejection once the microtask queue has drained, so one macrotask
      // later is the earliest point at which "nothing was reported" is a fact and not a race.
      await quiesce()
      await quiesce()
      assert.deepEqual(reported, [])
    } finally {
      process.off('unhandledRejection', onUnhandled)
    }
  })

  test('start() arms the gate before anything in that phase can fail', async ({ assert }) => {
    // The arming is the FIRST statement of `start()`, so the invariant is "if the phase ran at all,
    // the gate is armed" rather than "if the phase ran to completion". This drives the real
    // installer with a container that throws, which is the shape of a host whose driver registry
    // cannot be resolved, and asks what the gate is afterwards.
    const ctx = {
      app: {
        config: { get: () => ({ isolation: { driver: 'schema-pg' } }) },
        container: {
          make: async () => {
            throw new Error('no registry in this process')
          },
        },
      },
    } as unknown as InstallerContext

    const refusal = await isolationWiring.start?.(ctx)?.then(
      () => undefined,
      (caught: unknown) => caught
    )

    assert.instanceOf(refusal, Error)
    assert.equal(isolationVerificationState(), 'pending')
  })

  test('a boot refusal closes the gate BEFORE the socket, or the teardown waits on its own waiter', async ({
    assert,
  }) => {
    // THE ORDER IS THE MECHANISM AND IT IS OBSERVED FROM INSIDE THE SEAM. `terminate()` closes the
    // listening socket, and `server.close()` waits for what is in flight: a request blocked on a
    // gate nothing has settled is in flight for ever, so closing the gate after the socket would
    // hang the very teardown that is supposed to end the process. The terminator double records what
    // the gate was when it was called, which is a fact about order and not about elapsed time.
    armIsolationVerification()
    const whenTerminating: string[] = []
    const exits: number[] = []
    __setBootRefusalTerminatorForTests({
      report: () => {},
      terminate: async () => {
        whenTerminating.push(isolationVerificationState())
      },
      exit: (code) => exits.push(code),
    })

    const waiter = watch(new TestDriver(fakeDb().db).connect(scopeFor(TENANT_A)))
    await quiesce()
    assert.isFalse(waiter.settled())

    await stopServingAfterBootRefusal({} as unknown as ApplicationService, new Error('refused'))

    assert.deepEqual(whenTerminating, ['refused'])
    assert.deepEqual(exits, [1])
    // And the request that was waiting is refused rather than left holding the promise.
    await quiesce()
    assert.isTrue(waiter.settled())
    __setBootRefusalTerminatorForTests(undefined)
  })

  test('shutdown closes a gate that never settled, and leaves a verified one alone', async ({
    assert,
  }) => {
    // The one remaining shape in which a waiter could hold a promise for ever: `start()` armed,
    // `ready()` never reached the choke, and no boot refusal ran either, which is what happens when
    // `app.start()`'s own callback throws on the way to listening. The refusal is the first
    // statement of `shutdown()`, so the teardown that follows it may fail on a fake app without
    // taking the witness with it.
    const provider = new SolProvider({
      container: { make: async () => ({}) },
      config: { get: () => ({}) },
    } as unknown as ApplicationService)

    armIsolationVerification()
    await provider.shutdown().catch(() => {})
    assert.equal(isolationVerificationState(), 'refused')

    // A healthy process tears down with the gate OPEN, and closing it there would refuse the
    // connections a graceful teardown is still finishing.
    __resetIsolationVerificationForTests()
    armIsolationVerification()
    recordIsolationVerified()
    await provider.shutdown().catch(() => {})
    assert.equal(isolationVerificationState(), 'verified')
  })
})
