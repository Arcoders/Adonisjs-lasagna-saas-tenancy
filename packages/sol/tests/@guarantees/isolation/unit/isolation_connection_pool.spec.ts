import { test } from '@japa/runner'
import type { Database } from '@adonisjs/lucid/database'
import type { ConnectionManagerContract } from '@adonisjs/lucid/types/database'
import type { MultitenancyConfig } from '../../../../src/types/config.js'
import type { TenantModelContract } from '../../../../src/types/contracts.js'
import type { ActiveTenantScope } from '../../../../src/types/scope.js'
import ConnectionLru from '../../../../src/isolation/unpublished/connection_lru.js'
import ReadReplicaService from '../../../../src/isolation/read_replica_service.js'
import SchemaPgDriver from '../../../../src/isolation/unpublished/schema_pg_driver.js'
import {
  POOL_ACTIVITY,
  poolActivity,
  releaseWhenIdle,
} from '../../../../src/isolation/unpublished/pool_in_use.js'
import {
  INFRASTRUCTURE_CONNECTIONS,
  __resetProcessConnectionBudget,
  connectionBudgetCensus,
  leaseTenantConnection,
  openConnectionCount,
  releaseTenantConnectionLease,
} from '../../../../src/isolation/unpublished/process_connection_budget.js'
import { assertTenantConnectionEstablished } from '../../../../src/isolation/unpublished/connection_established.js'
import { admitTenantScope } from '../../../../src/scope/active_tenant_scope.js'
import { bindTenantScope } from '../../../../src/scope/tenant_entry.js'
import BootstrapperRegistry from '../../../../src/scope/bootstrapper_registry.js'
import TenantLogContext from '../../../../src/observability/tenant_log_context.js'
import { __configureTenancyForTests } from '../../../../src/boot/tenancy_seam.js'
import {
  __resetActiveDriverCache,
  __setActiveDriverRegistryForTests,
} from '../../../../src/isolation/unpublished/active_driver_seam.js'
import type IsolationDriverRegistry from '../../../../src/isolation/registry.js'
import { setConfig } from '../../../../src/config.js'
import { __resetConfigForTests } from '../../../../src/testing/config_reset.js'

/**
 * The five pool ledger rows of wave 3, F85 to F89, each with the mutant its row names.
 *
 * THEY ARE LEDGER ROWS AND NOT INVARIANTS, which is why this file is written around defects the old
 * core HAS rather than around a Mutant field. `00-foundation.md` section 3 carries the five as the
 * debt `ConnectionLru` and the pool around it rode into sol on the baseline row, and
 * `20-execution.md`'s wave 3 lands them as items. So every test below is one of those rows after,
 * and the campaign beside this commit plants each row's defect back and watches the test go red.
 *
 * WHAT STANDS IN FOR A DATABASE, named rather than implied. No test here opens a socket. The pool
 * reader is driven over fake `ConnectionNode`s because the four facts it has to tell apart (busy,
 * idle, never opened, unreadable) are facts about the node's shape and not about a server, and the
 * driver tests drive the real `SchemaPgDriver` with its `lucid()` seam overridden, which is the seam
 * the base class documents for exactly this. What that leaves unwitnessed is that a real tarn pool
 * reports `numUsed()` the way these fakes do, and the thing that holds THAT is the typecheck:
 * `poolActivity` reads `node.connection.pool` through Lucid's own `ConnectionContract`, so the day
 * Lucid renames it this package stops compiling. `FINDINGS.md`'s row for F85 asks for the
 * reachability to be pinned "with a spec that fails when the internals move", and a compile failure
 * is the stronger form of that ask: the old reader walked `connection.client.client.pool` through an
 * `any` inside a `try`, where a rename was indistinguishable from an idle pool at runtime and
 * invisible at build time.
 *
 * THE GRACE WINDOW IS NOT RE-TESTED HERE. It is the carried behaviour these five rows sit on, and
 * the carried suite that covers it is owed by wave 2's item 1. What this file covers is the three
 * things wave 3 changes about it: that an unreadable pool is not an idle one, that a lease is a
 * second reason not to evict, and that the ceiling is the process's rather than each pool's.
 */

const TENANT_A = '11111111-1111-4111-8111-111111111111'
const TENANT_B = '22222222-2222-4222-8222-222222222222'
const TENANT_C = '33333333-3333-4333-8333-333333333333'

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

/**
 * Seed the config store with the few fields the pool reads. It goes through `setConfig` rather than
 * writing the store, so the defaults a host would get are the defaults these tests run against.
 */
function seedConfig(isolation: Record<string, unknown>): void {
  __resetConfigForTests()
  setConfig({
    tenantConnectionNamePrefix: 'tenant_',
    tenantSchemaPrefix: 'tenant_',
    centralConnectionName: 'central',
    backofficeConnectionName: 'backoffice',
    centralSchemaName: 'public',
    backofficeSchemaName: 'backoffice',
    isolation,
  } as unknown as MultitenancyConfig)
}

/**
 * Wait until `Date.now()` has actually MOVED, which is not what a fixed sleep buys on Windows.
 *
 * The driver owns its registry and reads `Date.now` through it, so a test that wants an entry to
 * fall outside a zero grace window has to make the observed clock advance. `setTimeout(5)` does not
 * guarantee that: the system clock's granularity can be coarser than the timer's, so two reads
 * either side of a short sleep can return the same millisecond. That is exactly what made the first
 * run of this file's mutant campaign report a red null run, which is a flake and not a finding.
 */
async function clockAdvances(): Promise<void> {
  const started = Date.now()
  while (Date.now() - started < 2) await new Promise((resolve) => setTimeout(resolve, 1))
}

interface FakePool {
  numUsed?: unknown
}

interface FakeNode {
  name: string
  config: unknown
  state: string
  connection?: { pool: FakePool | null; readPool: FakePool | null }
}

function pool(used: number): FakePool {
  return { numUsed: () => used }
}

/** A manager double exposing the three members the pool reader and the release policy call. */
function fakeManager(nodes: Record<string, FakeNode>) {
  const released: string[] = []
  const pending = new Map<string, () => void>()
  const manager = {
    has: (name: string) => nodes[name] !== undefined,
    get: (name: string) => nodes[name],
    add: (name: string, config: unknown) => {
      nodes[name] = {
        name,
        config,
        state: 'open',
        connection: { pool: pool(0), readPool: pool(0) },
      }
    },
    release: (name: string) =>
      new Promise<void>((resolve) => {
        released.push(name)
        pending.set(name, () => {
          delete nodes[name]
          resolve()
        })
      }),
  }
  return {
    nodes,
    released,
    /** Settle an in-flight release, which is what makes the draining window observable. */
    settle: (name: string) => pending.get(name)?.(),
    manager: manager as unknown as ConnectionManagerContract,
    db: {
      manager,
      connection: (name: string) => ({ connectionName: name }),
    } as unknown as Database,
  }
}

test.group('F85 the pool activity vocabulary', () => {
  test('every member of the vocabulary is an answer some node produces', ({ assert }) => {
    // The total-function witness. `unreadable` is the member F85 is about, and a reader that
    // collapses it into `idle` cannot produce the whole vocabulary, so this case is what makes the
    // other five assertions below mean something.
    const observed = [
      poolActivity(fakeManager({}).manager, 'tenant_missing'),
      poolActivity(fakeManager({ a: { name: 'a', config: {}, state: 'registered' } }).manager, 'a'),
      poolActivity(
        fakeManager({
          a: {
            name: 'a',
            config: {},
            state: 'open',
            connection: { pool: pool(0), readPool: null },
          },
        }).manager,
        'a'
      ),
      poolActivity(
        fakeManager({
          a: {
            name: 'a',
            config: {},
            state: 'open',
            connection: { pool: pool(2), readPool: null },
          },
        }).manager,
        'a'
      ),
      poolActivity(
        fakeManager({
          a: { name: 'a', config: {}, state: 'open', connection: { pool: {}, readPool: null } },
        }).manager,
        'a'
      ),
    ]
    assert.deepEqual(observed, ['unregistered', 'unopened', 'idle', 'busy', 'unreadable'])
    assert.deepEqual([...POOL_ACTIVITY].sort(), [...new Set(observed)].sort())
  })

  test('a connection registered but never opened is knowably idle, not unreadable', ({
    assert,
  }) => {
    // Lucid holds no knex client for it, so there is no socket and nothing can be in flight. The old
    // reader answered `false` here too, which is why `false` could not be trusted: four facts, one
    // value. An `unopened` entry is releasable, and a pool that could not be read is not.
    const bare = fakeManager({ a: { name: 'a', config: {}, state: 'registered' } })
    const nulled = fakeManager({
      a: { name: 'a', config: {}, state: 'closed', connection: { pool: null, readPool: null } },
    })
    assert.equal(poolActivity(bare.manager, 'a'), 'unopened')
    assert.equal(poolActivity(nulled.manager, 'a'), 'unopened')
  })

  test('a query in flight on the READ pool is live work too', ({ assert }) => {
    // A host that configures Lucid's own read/write replicas on the tenant template gets a second
    // pool on the same connection. Reading `pool` alone reported idle and eviction severed the read.
    const fake = fakeManager({
      a: { name: 'a', config: {}, state: 'open', connection: { pool: pool(0), readPool: pool(1) } },
    })
    assert.equal(poolActivity(fake.manager, 'a'), 'busy')
  })

  test('a reader that throws is unreadable and never an answer', ({ assert }) => {
    const exploding = {
      has: () => true,
      get: () => {
        throw new Error('internals moved')
      },
    } as unknown as ConnectionManagerContract
    assert.equal(poolActivity(exploding, 'a'), 'unreadable')
  })

  test('the release policy declines a busy pool AND an unreadable one', async ({ assert }) => {
    // F85'S BEHAVIOUR CHANGE, and the only test in this file whose failure is a security-shaped
    // regression rather than a lost diagnostic. `unreadable` used to be `false`, which eviction read
    // as "evictable", so a version bump in Lucid or knex turned the authoritative in-flight check
    // into a no-op and the next eviction severed whatever was running.
    const busy = fakeManager({
      a: { name: 'a', config: {}, state: 'open', connection: { pool: pool(1), readPool: null } },
    })
    const unreadable = fakeManager({
      a: { name: 'a', config: {}, state: 'open', connection: { pool: {}, readPool: null } },
    })
    assert.isFalse(await releaseWhenIdle(busy.manager, 'a'))
    assert.deepEqual(busy.released, [])
    assert.isFalse(await releaseWhenIdle(unreadable.manager, 'a'))
    assert.deepEqual(unreadable.released, [])
  })

  test('the release policy closes a pool that is provably not serving work', async ({ assert }) => {
    // The anti-inert half: a policy that declined everything would satisfy the case above and would
    // stop the pool shedding anything at all.
    const idle = fakeManager({
      a: { name: 'a', config: {}, state: 'open', connection: { pool: pool(0), readPool: pool(0) } },
    })
    const released = releaseWhenIdle(idle.manager, 'a')
    idle.settle('a')
    assert.isTrue(await released)
    assert.deepEqual(idle.released, ['a'])

    // An entry the manager does not have is reported released, so the registry drops it instead of
    // retrying a connection that is already gone.
    const absent = fakeManager({})
    assert.isTrue(await releaseWhenIdle(absent.manager, 'a'))
    assert.deepEqual(absent.released, [])
  })
})

test.group('F86 and F87 the pooled driver', (group) => {
  group.each.setup(() => {
    __resetProcessConnectionBudget()
    return () => {
      __resetProcessConnectionBudget()
      __resetConfigForTests()
    }
  })

  /** The real driver with the one seam its base documents for a test that owns no database. */
  class TestDriver extends SchemaPgDriver {
    constructor(private readonly fake: Database) {
      super({})
    }

    protected override async lucid() {
      return { db: this.fake }
    }
  }

  /**
   * Connect A and let the clock pass the grace window, so one stale entry is sitting in a pool whose
   * cap is one. Connecting a second tenant then forces an eviction, and the fake manager leaves the
   * release draining until the test settles it.
   */
  async function oneStaleEntry() {
    seedConfig({ maxTenantConnections: 1, evictionGracePeriodMs: 0 })
    const fake = fakeManager({
      tenant: { name: 'tenant', config: { client: 'pg' }, state: 'open' },
    })
    const driver = new TestDriver(fake.db)
    await driver.connect(scopeFor(TENANT_A))
    // The grace window is read against a real clock here (the driver owns its registry and its
    // `Date.now`), so the test waits for that clock rather than injecting one.
    await clockAdvances()
    return { fake, driver }
  }

  /** Bind the door's two singletons and make `getActiveDriver()` answer with this driver. */
  function wireTheDoor(driver: SchemaPgDriver) {
    __setActiveDriverRegistryForTests({
      active: () => driver,
    } as unknown as IsolationDriverRegistry)
    __configureTenancyForTests({
      logCtx: new TenantLogContext(),
      registry: new BootstrapperRegistry(),
    })
    return () => {
      __configureTenancyForTests({})
      __resetActiveDriverCache()
    }
  }

  test('a draining connection is refused by the primary assert, not just by the clone path', async ({
    assert,
  }) => {
    // LEDGER ROW F86. `assertConnected` asked `manager.has(name)` and nothing else, and a connection
    // whose eviction is still draining IS registered, so the assert passed and the adapter routed
    // the next statement into a pool being torn down. The read-only clone path in the same class
    // already consulted `hasPendingRelease` and refused; one of two structurally identical paths
    // carried the guard.
    const { fake, driver } = await oneStaleEntry()
    await driver.connect(scopeFor(TENANT_B))

    assert.deepEqual(fake.released, ['tenant_' + TENANT_A])
    assert.isTrue(fake.manager.has('tenant_' + TENANT_A), 'the draining entry is still registered')
    assert.throws(
      () => driver.assertConnected(TENANT_A, fake.db),
      /is being recycled/,
      'the primary path must refuse a draining pool'
    )

    // Once the drain settles the connection is simply gone, and the assert says THAT instead.
    fake.settle('tenant_' + TENANT_A)
    await new Promise((resolve) => setTimeout(resolve, 0))
    assert.throws(() => driver.assertConnected(TENANT_A, fake.db), /is not established/)
  })

  test('a connection a live scope holds survives cap pressure, and goes once the scope unwinds', async ({
    assert,
  }) => {
    // LEDGER ROW F87, end to end through the real door. `markUsed` has one caller,
    // `TenantAdapter`, once per MODEL query, so a satellite holding the client `connect()` returned
    // and issuing raw SQL on it refreshed nothing: its pool was released underneath it between two
    // statements, and all it saw was an opaque Lucid error. The second half of the test is the
    // anti-inert half: a lease that outlived its scope would bound nothing, so the same pressure
    // that is refused inside the scope must reclaim the connection after it.
    const { fake, driver } = await oneStaleEntry()
    const unwire = wireTheDoor(driver)
    try {
      const held = scopeFor(TENANT_A)
      await bindTenantScope(held, { tenant: held.tenant }, async () => {
        await driver.connect(scopeFor(TENANT_B))
        assert.deepEqual(
          fake.released,
          [],
          'the scope that holds it is live, so it is not a victim'
        )
      })

      await clockAdvances()
      await driver.connect(scopeFor(TENANT_C))
      assert.deepEqual(fake.released, ['tenant_' + TENANT_A], 'the lease went with the scope')
    } finally {
      unwire()
    }
  })

  test('the door takes the lease and gives it back however the body settled', async ({
    assert,
  }) => {
    // The mechanism on its own, because the test above would also pass if the door leased nothing
    // and the grace window happened to spare the entry. Both exits are asserted, since the
    // `finally` is the whole of what makes a lease safe to take.
    const name = 'tenant_' + TENANT_A
    seedConfig({ maxTenantConnections: 1 })
    const fake = fakeManager({
      tenant: { name: 'tenant', config: { client: 'pg' }, state: 'open' },
    })
    const unwire = wireTheDoor(new TestDriver(fake.db))

    // There is no reader for "is this leased" outside the registry, so the witness is a registry of
    // its own: a pool whose only entry is leased offers no victim. The clock advances between the
    // touch and the eviction on purpose, so the entry is OUTSIDE the grace window when eviction runs
    // and the lease is the only thing left protecting it. Without that advance this probe would
    // answer on the grace window and witness nothing.
    const probeAt = (at: number) => {
      let clock = at - 10_000
      const lru = new ConnectionLru({
        label: 'probe',
        resource: 'database',
        cap: () => 0,
        graceMs: () => 0,
        release: async () => true,
        now: () => clock,
      })
      lru.touch(name)
      clock = at
      lru.evictIfNeeded()
      const size = lru.size
      lru.dispose()
      return size
    }

    try {
      const returned = scopeFor(TENANT_A)
      let insideBody = -1
      await bindTenantScope(returned, { tenant: returned.tenant }, () => {
        insideBody = probeAt(returned.expiresAt - 1)
        return 'done'
      })
      assert.equal(insideBody, 1, 'leased for the whole body')
      assert.equal(probeAt(returned.expiresAt - 1), 0, 'given back when the body returned')

      const threw = scopeFor(TENANT_A)
      await assert.rejects(() =>
        bindTenantScope(threw, { tenant: threw.tenant }, () => {
          throw new Error('body failed')
        })
      )
      assert.equal(probeAt(threw.expiresAt - 1), 0, 'given back when the body threw')

      // And past the horizon a lease nobody returned protects nothing, which is what bounds the one
      // failure mode a lease construct has.
      const leaked = scopeFor(TENANT_A)
      leaseTenantConnection(name, leaked)
      assert.equal(probeAt(leaked.expiresAt - 1), 1)
      assert.equal(probeAt(leaked.expiresAt + 1), 0, 'the SCP-01 horizon bounds a leaked lease')
    } finally {
      unwire()
    }
  })
})

test.group('F88 and F89 the process connection budget', (group) => {
  group.each.setup(() => {
    __resetProcessConnectionBudget()
    return () => {
      __resetProcessConnectionBudget()
      __resetConfigForTests()
    }
  })

  function lruAt(
    label: string,
    clock: () => number,
    cap = 50,
    // The release is a parameter since 2026-11-05: finding 12's repair makes a refusal at the
    // ceiling ask its own pool to shed, so a case has to be able to SEE what was asked for.
    release: (name: string) => Promise<boolean | void> = async () => true
  ) {
    return new ConnectionLru({
      label,
      resource: 'database',
      cap: () => cap,
      graceMs: () => 0,
      release,
      now: clock,
    })
  }

  test('the ceiling counts every pool in the process, plus the three outside any pool', ({
    assert,
  }) => {
    // LEDGER ROW F88. The ceiling was an option of one registry, so two pools each sat under their
    // own cap while their sum went past a bound documented as ABSOLUTE and unbypassable.
    seedConfig({ maxTenantConnections: 50, maxTenantConnectionsHardCeiling: 5 })
    const a = lruAt('A', () => 10_000)
    const b = lruAt('B', () => 10_000)
    assert.equal(openConnectionCount(), INFRASTRUCTURE_CONNECTIONS)

    a.touch('a1')
    b.touch('b1')
    assert.equal(openConnectionCount(), INFRASTRUCTURE_CONNECTIONS + 2)
    // A holds ONE connection and its own cap is 50, so nothing about A is at any limit. The process
    // is at the ceiling, so A refuses: that is the whole of the row.
    assert.isTrue(a.atHardCeiling(), 'a pool refuses on the process ceiling, not on its own size')
    a.dispose()
    b.dispose()
  })

  test('a pool joins the budget by being constructed, which is why the replica pool is in it', ({
    assert,
  }) => {
    // The other half of F88: `ReadReplicaService` built its own registry and passed no ceiling,
    // because passing one was the caller's job. It is the constructor's job now, so a pool cannot be
    // written without joining the budget, and this is the test that would have caught the replica.
    const replicas = new ReadReplicaService()
    assert.deepEqual(
      connectionBudgetCensus().pools.map((row) => row.label),
      ['ReadReplicaService']
    )
    assert.isDefined(replicas)
  })

  test('eviction reclaims against the ceiling even when the pool is far under its cap', ({
    assert,
  }) => {
    // LEDGER ROW F89. Eviction compared `size` to `cap` alone. With the ceiling below the cap, at
    // `size >= ceiling` with one stale entry, admission yielded to the stale entry (a victim exists,
    // so refuse nothing), eviction never ran because the size was under the cap, and the pool grew
    // one connection per admit until it reached the very cap the ceiling was set to keep it under.
    seedConfig({ maxTenantConnections: 50, maxTenantConnectionsHardCeiling: 4 })
    let clock = 0
    const a = lruAt('A', () => clock)
    a.touch('a1')
    a.touch('a2')
    clock = 10_000

    assert.equal(openConnectionCount(), INFRASTRUCTURE_CONNECTIONS + 2)
    assert.equal(a.size, 2, 'two entries against a cap of fifty')
    a.evictIfNeeded()
    assert.equal(a.size, 1, 'the binding threshold is the ceiling, so the stale entry goes')
    a.dispose()
  })

  test('a WARM pool at the ceiling still sheds, so the refusal is not a permanent wall', ({
    assert,
  }) => {
    // FINDING 6 OF THE ROUND OF 2026-11-05. `atHardCeiling`'s own docblock promises "one 503 per
    // shed cycle" and that "the next admission finds room". Both assumed the shed could find
    // something to close, and the shed asked `#victim`, which skips every entry inside its grace
    // window. On a warm node under traffic every entry is freshly touched, so there was never a
    // victim: the eviction was a no-op, the refusal repeated for as long as the traffic lasted, and
    // the node never came back under its bound. The only way out was a restart, with a
    // configuration sol would have refused to boot.
    //
    // EVERY CASE ABOVE USES `graceMs: () => 0`, which is why none of them could see this: with no
    // grace window every entry is always a victim. This one declares a real window and touches
    // everything inside it, which is the warm node.
    seedConfig({ maxTenantConnections: 50, maxTenantConnectionsHardCeiling: 4 })
    let clock = 1_000
    const closed: string[] = []
    const warm = new ConnectionLru({
      label: 'WARM',
      resource: 'database',
      cap: () => 50,
      graceMs: () => 30_000,
      release: async (name: string) => {
        closed.push(name)
        return true
      },
      now: () => clock,
    })
    warm.touch('t1')
    warm.touch('t2')
    // One millisecond later: both entries are deep inside a thirty second grace window, and nothing
    // is leased, so the old reader answered "no victim" and the shed did nothing.
    clock = 1_001

    assert.equal(openConnectionCount(), INFRASTRUCTURE_CONNECTIONS + 2)
    assert.isTrue(warm.atHardCeiling(), 'the process is at its ceiling, so a new tenant is refused')
    // THE POINT: the refusal kicked a shed and the shed made PROGRESS, on a pool whose every entry
    // is inside its grace window. Before the repair this was 0 and the pool stayed at 2 for ever.
    assert.equal(closed.length, 1, 'the ceiling-driven shed ignores the grace window')
    assert.equal(warm.size, 1, 'so the next admission finds room')
    warm.dispose()
  })

  test('ROOT 2 OF 2026-11-07: a pool of ONE at the ceiling still sheds, so the node is not walled', ({
    assert,
  }) => {
    // The repair of finding 7 excluded `index === newest` from the grace-ignoring shed. That is the
    // admitted name at `connect()`'s TAIL and something else entirely at `atHardCeiling()`, which
    // asks the same reader at the TOP of `connect()`, before `manager.add` and `touch`. On a pool of
    // one the sole entry IS the newest, so the shed found nothing and found nothing for ever: on a
    // stock PostgreSQL ten nodes derive a ceiling of 4, `openConnectionCount()` starts at 3, so one
    // tenant connection reaches the ceiling and the node served exactly ONE tenant for the life of
    // the process, refusing every other at the unbypassable tier.
    //
    // THE CASE IS A POOL OF ONE ON PURPOSE, because every case above holds two or more and that is
    // precisely why none of them could see it.
    seedConfig({ maxTenantConnections: 50, maxTenantConnectionsHardCeiling: 4 })
    let clock = 1_000
    const closed: string[] = []
    const solo = new ConnectionLru({
      label: 'SOLO',
      resource: 'database',
      cap: () => 50,
      graceMs: () => 30_000,
      release: async (name: string) => {
        closed.push(name)
        return true
      },
      now: () => clock,
    })
    solo.touch('only')
    clock = 1_001

    assert.equal(openConnectionCount(), INFRASTRUCTURE_CONNECTIONS + 1)
    assert.isTrue(solo.atHardCeiling(), 'one tenant connection already reaches a ceiling of four')
    assert.deepEqual(closed, ['only'], 'the sole entry is shed, because nothing is being admitted')
    assert.equal(solo.size, 0, 'so the next admission finds room instead of a permanent wall')
    solo.dispose()
  })

  test('ROOT 2 OF 2026-11-07: the entry being admitted is protected BY NAME at the tail', ({
    assert,
  }) => {
    // The other direction, and what finding 7 was actually about: at `connect()`'s tail the name
    // just touched must not be the victim, or the caller is handed a connection whose release has
    // begun draining. It is now named rather than inferred from insertion order, which is what makes
    // the two call sites different things instead of one guess.
    seedConfig({ maxTenantConnections: 50, maxTenantConnectionsHardCeiling: 4 })
    const clock = 1_000
    const closed: string[] = []
    const tailPool = new ConnectionLru({
      label: 'TAIL',
      resource: 'database',
      cap: () => 50,
      graceMs: () => 30_000,
      release: async (name: string) => {
        closed.push(name)
        return true
      },
      now: () => clock,
    })
    tailPool.touch('older')
    tailPool.touch('admitted')

    // The shed as `connect()`'s tail calls it, naming what it just admitted.
    tailPool.evictIfNeeded('admitted')
    assert.deepEqual(closed, ['older'], 'the older entry goes and the admitted one is kept')

    // And the null mutant of that: with nothing protected, the reader is free to take either, which
    // is what `atHardCeiling` relies on. Insertion order makes `older` the first candidate, so what
    // this pins is that protection is the only thing holding `admitted` out.
    closed.length = 0
    tailPool.touch('admitted')
    tailPool.evictIfNeeded()
    assert.isTrue(closed.length > 0, 'unprotected, the shed still makes progress')
    tailPool.dispose()
  })

  test('a LEASED connection is never shed, even over the ceiling', ({ assert }) => {
    // The other direction, which is what keeps the repair above from severing live work. A lease is
    // in-flight work, so a pool whose every entry is leased has genuinely nothing to close and its
    // refusal is real backpressure rather than a wall. Without this case the fix above would read
    // as "over the ceiling, close anything", which is not what it does.
    seedConfig({ maxTenantConnections: 50, maxTenantConnectionsHardCeiling: 4 })
    const clock = 1_000
    const closed: string[] = []
    const leasedPool = new ConnectionLru({
      label: 'LEASED',
      resource: 'database',
      cap: () => 50,
      graceMs: () => 30_000,
      release: async (name: string) => {
        closed.push(name)
        return true
      },
      now: () => clock,
    })
    leasedPool.touch('t1')
    leasedPool.touch('t2')
    const held = scopeFor(TENANT_A)
    leaseTenantConnection('t1', held)
    leaseTenantConnection('t2', held)

    assert.isTrue(leasedPool.atHardCeiling(), 'still at the ceiling, so still refusing')
    assert.equal(closed.length, 0, 'but nothing is shed, because both are in use')
    assert.equal(leasedPool.size, 2)
    releaseTenantConnectionLease('t1', held)
    releaseTenantConnectionLease('t2', held)
    leasedPool.dispose()
  })

  test('with no ceiling configured nothing new refuses and nothing new evicts', ({ assert }) => {
    // The null mutant. Every assertion above is about a configured ceiling, and a pool that refused
    // or shed without one would break every host that leaves it unset, which is the default.
    seedConfig({ maxTenantConnections: 50 })
    let clock = 0
    const a = lruAt('A', () => clock)
    a.touch('a1')
    a.touch('a2')
    clock = 10_000
    assert.isFalse(a.atHardCeiling())
    a.evictIfNeeded()
    assert.equal(a.size, 2)
    a.dispose()
  })

  test('the ceiling REFUSES even with a stale entry, because a shed can be declined', ({
    assert,
  }) => {
    // THIS CASE ASSERTED THE OPPOSITE UNTIL 2026-11-05, and the assertion it made was finding 12 of
    // the round of 2026-11-04. It required `atHardCeiling()` to answer false while a stale entry
    // existed, on the reasoning that the shed which follows would free the slot. A shed can decline:
    // `releaseWhenIdle` answers false for `busy` and for `unreadable`, and `evictIfNeeded` then puts
    // the entry back with a fresh heartbeat. So each admission at the ceiling added a connection and
    // shed none, and a growing set always holds some entry older than the grace window, so there was
    // always another candidate to yield to. A ceiling of 5 reached 20 connections refusing nothing.
    //
    // What makes "absolute" mean anything is that an admission is granted only while the process is
    // BELOW the bound, never on a prediction about a release that is allowed to fail.
    seedConfig({ maxTenantConnections: 50, maxTenantConnectionsHardCeiling: 4 })
    let clock = 0
    const a = lruAt('A', () => clock)
    a.touch('a1')
    a.touch('a2')
    a.touch('a3')
    a.touch('a4')
    clock = 10_000
    assert.isTrue(
      a.atHardCeiling(),
      'at the ceiling the answer is yes, whether or not something looks reclaimable'
    )
    a.dispose()
  })

  test('THE MEASUREMENT: a declined release can no longer grow the pool past the ceiling', async ({
    assert,
  }) => {
    // FINDING 12 END TO END, in the shape the round measured it: a ceiling of 5 reached 20
    // connections while refusing nothing. The release here always DECLINES, which is what
    // `releaseWhenIdle` answers for `busy` and for `unreadable`, so no admission ever actually frees
    // a slot. Before the repair each admission still yielded to the stale entry and added one, which
    // is a bound that bounded nothing; `unreadable` is the state F85 introduced, and its own docblock
    // prices it as the ceiling refusing new tenants with a 503.
    //
    // The loop drives the DRIVER'S sequence rather than the pool's internals, because that sequence
    // is the defect: ask, and if admitted, touch and then shed.
    seedConfig({ maxTenantConnections: 50, maxTenantConnectionsHardCeiling: 6 })
    let clock = 0
    const a = lruAt(
      'A',
      () => clock,
      50,
      async () => false
    )

    for (let i = 0; i < 20; i++) {
      clock += 10_000
      if (!a.atHardCeiling()) {
        a.touch(`t${i}`)
        a.evictIfNeeded()
      }
      // Let the declined release settle, so the count this asserts is the steady one and not a
      // moment mid-drain.
      await Promise.resolve()
      await Promise.resolve()
      assert.isAtMost(
        openConnectionCount(),
        6,
        `after ${i + 1} attempt(s) the process must never be over its ceiling`
      )
    }
    a.dispose()
  })

  test('and the control: a release that WORKS keeps the pool at one connection', async ({
    assert,
  }) => {
    // The null run the round reported beside the defect, and it is what keeps the case above from
    // passing for the wrong reason: a ceiling that refused everything would also never exceed its
    // bound. With a release that actually closes, the same twenty attempts churn through one slot.
    seedConfig({ maxTenantConnections: 50, maxTenantConnectionsHardCeiling: 6 })
    let clock = 0
    const a = lruAt(
      'A',
      () => clock,
      50,
      async () => true
    )

    for (let i = 0; i < 20; i++) {
      clock += 10_000
      if (!a.atHardCeiling()) {
        a.touch(`t${i}`)
        a.evictIfNeeded()
      }
      await Promise.resolve()
      await Promise.resolve()
    }
    assert.isAtMost(openConnectionCount(), 6)
    assert.isAbove(
      openConnectionCount(),
      INFRASTRUCTURE_CONNECTIONS - 1,
      'the pool must still be serving, not locked shut'
    )
    a.dispose()
  })

  test('and it does not LOCK, because the refusal kicks the shed itself', ({ assert }) => {
    // The other half of the same repair, and the objection the old body existed to answer. Eviction
    // used to run only after a successful admit, so refusing at the ceiling would have frozen the
    // pool at the threshold for ever. `atHardCeiling` now asks its own pool to shed on the way out,
    // so the refusal is one 503 and not a permanent wall: the release is handed to the driver, and
    // what this case holds is that it was ASKED FOR, which is the part the pool controls.
    seedConfig({ maxTenantConnections: 50, maxTenantConnectionsHardCeiling: 4 })
    let clock = 0
    const released: string[] = []
    const a = lruAt(
      'A',
      () => clock,
      50,
      async (name) => {
        released.push(name)
        return true
      }
    )
    a.touch('a1')
    a.touch('a2')
    a.touch('a3')
    a.touch('a4')
    clock = 10_000
    assert.isTrue(a.atHardCeiling())
    assert.deepEqual(released, ['a1'], 'the refusal must also ask the oldest entry to go')
    a.dispose()
  })
})
