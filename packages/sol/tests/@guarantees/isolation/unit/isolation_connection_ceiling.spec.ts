import { readFileSync } from 'node:fs'
import { test } from '@japa/runner'
import type { Database } from '@adonisjs/lucid/database'
import type {
  MultitenancyConfig,
  ResolvedMultitenancyConfig,
} from '../../../../src/types/config.js'
import {
  DEFAULT_RESERVED_CONNECTION_HEADROOM,
  applyDerivedConnectionCeiling,
  connectionAppetite,
  deriveCeiling,
  retryDerivedConnectionCeiling,
  warnOnReinterpretedCeiling,
  __ceilingDerivationIsPending,
  __resetPendingCeilingDerivationForTests,
} from '../../../../src/isolation/unpublished/derive_connection_ceiling.js'
import {
  INFRASTRUCTURE_CONNECTIONS,
  __resetProcessConnectionBudget,
  connectionCeiling,
  setDerivedConnectionCeiling,
} from '../../../../src/isolation/unpublished/process_connection_budget.js'
import IsolationConfigException from '../../../../src/exceptions/unpublished/isolation_config_exception.js'
import {
  __resetIsthmusCounters,
  __setIsthmusDispatcherForTests,
  snapshotIsthmusCounters,
} from '../../../../src/isthmus/audit.js'
import { defineConfig, getConfig, setConfig } from '../../../../src/config.js'
import {
  __resetDeclaredConfigForTests,
  isIsolationFieldDeclared,
} from '../../../../src/boot/unpublished/declared_config_seam.js'
import { __resetConfigForTests } from '../../../../src/testing/config_reset.js'

/**
 * The connection ceiling derived at boot, which is the other half of wave 3's pool item and the one
 * structural ask `AUDIT-2026-09-14.md` section K makes: the number that decides whether
 * schema-per-tenant scales stops being an opinion and becomes this node's share of what the server
 * says it has.
 *
 * THE THREE POSTURES EACH HAVE A CASE HERE, and each is a decision taken on 2026-11-01 against a
 * named alternative, so a case that goes red is a posture being reversed rather than an arithmetic
 * slip. A read that fails warns and leaves the configured ceiling alone, because a database briefly
 * down at boot must not stop a process from starting. A configuration that cannot fit refuses,
 * because lowering a cap or correcting a node count is always available. And the configured field
 * can only tighten the derived share, because behind a transaction pooler `max_connections` answers
 * for the pooler rather than for the server.
 *
 * WHAT THE LAST CASE IS FOR. Everything above it drives `applyDerivedConnectionCeiling` directly,
 * which would all pass with the call deleted from the installer, and that is the shape
 * `00-foundation.md` calls a guard nobody has watched fail. The installer's own `boot` needs a real
 * container and a real Lucid to drive, so the witness here is a source read of the one thing a
 * behaviour test cannot reach, and it is named as the weaker mechanism it is rather than counted as
 * a behaviour witness.
 */

function seed(isolation: Record<string, unknown>, rest: Record<string, unknown> = {}): void {
  __resetConfigForTests()
  setConfig({
    tenantConnectionNamePrefix: 'tenant_',
    tenantSchemaPrefix: 'tenant_',
    centralConnectionName: 'central',
    backofficeConnectionName: 'backoffice',
    centralSchemaName: 'public',
    backofficeSchemaName: 'backoffice',
    isolation,
    ...rest,
  } as unknown as MultitenancyConfig)
}

/** A database double whose one query answers like PostgreSQL, or throws like one that is down. */
function fakeDb(
  answer: { max: unknown; reserved: unknown } | 'throws',
  // The two additions of 2026-11-05, both for finding 13. `asked` records WHICH connection the
  // derivation opened, because the defect was that it read the central one while the pool it bounds
  // is cloned from the template; `pool` is the template's declared knex pool, because the appetite is
  // now a product and the multiplier has to come from somewhere a case can set.
  options: { asked?: string[]; pool?: { min?: number; max?: number } } = {}
): Database {
  return {
    manager: {
      get: (name: string) => (options.pool ? { config: { pool: options.pool } } : undefined),
    },
    connection: (name: string) => ({
      rawQuery: async () => {
        options.asked?.push(name)
        if (answer === 'throws') throw new Error('ECONNREFUSED')
        return { rows: [{ max_connections: answer.max, superuser_reserved: answer.reserved }] }
      },
    }),
  } as unknown as Database
}

function collect() {
  const messages: string[] = []
  return { messages, warn: (message: string) => messages.push(message) }
}

test.group('the derived connection ceiling', (group) => {
  group.each.setup(() => {
    __resetProcessConnectionBudget()
    __resetPendingCeilingDerivationForTests()
    __resetIsthmusCounters()
    __setIsthmusDispatcherForTests(async () => {})
    return () => {
      __resetProcessConnectionBudget()
      // A retry armed by one case must not be owed by the next: the pending derivation is
      // module-level, which is what lets the connection path reach it without a handle.
      __resetPendingCeilingDerivationForTests()
      __resetConfigForTests()
      __resetIsthmusCounters()
    }
  })

  /** How many times the config-bounds guard has refused something. */
  function boundsRefusals(): number {
    return (
      snapshotIsthmusCounters().rejected.find((r) => r.id === 'guard.config_bounds')?.value ?? 0
    )
  }

  test('the share is what is left of the server, divided by the nodes that share it', ({
    assert,
  }) => {
    // Both server numbers are subtracted before the division: reserved superuser slots are not this
    // fleet's to divide, and the headroom is what the host chose to leave for everyone else. The
    // floor is because half a connection is none.
    const appetite = { maxTenantConnections: 10, replicaConnections: 0, infrastructure: 3 }
    assert.equal(
      deriveCeiling({ maxConnections: 100, superuserReserved: 3 }, 10, 10, appetite).share,
      8
    )
    assert.equal(
      deriveCeiling({ maxConnections: 100, superuserReserved: 3 }, 10, 7, appetite).share,
      12
    )
    // A headroom that eats the whole server is a share of zero and never a negative one, so the fit
    // refusal reports an impossible configuration instead of the arithmetic wrapping.
    assert.equal(
      deriveCeiling({ maxConnections: 20, superuserReserved: 3 }, 100, 2, appetite).share,
      0
    )
  })

  test('the appetite counts the replica pool only where replicas are configured', ({ assert }) => {
    // F88 made the ceiling the process's, so the sum the share is held against is every pool plus
    // the three connections outside any pool. Counting an unconfigured replica pool's default cap
    // would refuse boots over connections no host will ever open.
    seed({ maxTenantConnections: 20 })
    assert.deepEqual(connectionAppetite(getConfig()), {
      maxTenantConnections: 20,
      replicaConnections: 0,
      infrastructure: INFRASTRUCTURE_CONNECTIONS,
    })

    seed(
      { maxTenantConnections: 20 },
      { tenantReadReplicas: { hosts: [{ host: 'replica-1' }], maxReplicaConnections: 7 } }
    )
    assert.deepEqual(connectionAppetite(getConfig()), {
      maxTenantConnections: 20,
      replicaConnections: 7,
      infrastructure: INFRASTRUCTURE_CONNECTIONS,
    })
  })

  test('a host that declared no cap is not refused over sol own default, and gets a bound that binds', async ({
    assert,
  }) => {
    // FINDING 5 OF THE ROUND OF 2026-11-05, and the case the suite had no equivalent of: every
    // "fits" witness here seeds a `maxTenantConnections` of its own, so nothing exercised the
    // resolved DEFAULT. That default is 50, the appetite is `registrations * pool.max`, and knex's
    // own pool is `{min:2,max:10}`, so a host configuring nothing wanted 530 sockets at peak and
    // every PostgreSQL under 543 refused its boot. The operator was walked into it by sol's own
    // warning, which tells them to declare `deploymentNodes` so sol can divide the server, and
    // declaring it is precisely what made the share computable and the refusal fire.
    //
    // Stock PostgreSQL: 100 connections, 3 reserved, 10 of headroom, one node, so the share is 87.
    seed({ deploymentNodes: 1 })
    const sink = collect()
    const outcome = await applyDerivedConnectionCeiling({
      db: fakeDb({ max: '100', reserved: '3' }, { pool: { min: 2, max: 10 } }),
      config: getConfig(),
      warn: sink.warn,
    })

    // It BOOTS, and the refusal counter is untouched: there was no claim of the host's to refuse.
    assert.equal(outcome.kind, 'derived')
    assert.equal(boundsRefusals(), 0)

    // AND THE BOUND BINDS, which is the half that makes this derivation do any work at all. The
    // ceiling is `floor(share / pool.min)` = 43 registrations, and the resolved appetite is 50
    // tenant connections plus 3 infrastructure = 53. 43 < 53, so the ceiling is what stops this
    // process rather than `maxTenantConnections`. On every host whose boot PASSED the old refusal
    // this was impossible by algebra: a passing boot means `share >= registrations * pool.max`, and
    // `pool.min <= pool.max`, so the ceiling was always at least `registrations` and unreachable.
    assert.equal(connectionCeiling(), 43)
    assert.isBelow(43, getConfig().isolation.maxTenantConnections + 3)

    // Said rather than hidden: the host is told both numbers and which one it got.
    assert.isTrue(sink.messages.some((w) => w.includes('You configured no value')))
    assert.isTrue(sink.messages.some((w) => w.includes('530')))
  })

  test('a cap the host DID declare is still refused when it cannot fit', async ({ assert }) => {
    // The other direction of the same change, pinned so the gate cannot drift into never refusing.
    // Same server and same numbers as the case above; the only difference is that the host wrote
    // the value, which turns it from sol's invention into the host's claim.
    seed({ deploymentNodes: 1, maxTenantConnections: 50 })
    const sink = collect()
    await assert.rejects(
      () =>
        applyDerivedConnectionCeiling({
          db: fakeDb({ max: '100', reserved: '3' }, { pool: { min: 2, max: 10 } }),
          config: getConfig(),
          warn: sink.warn,
        }),
      IsolationConfigException
    )
    assert.equal(boundsRefusals(), 1)
    assert.isUndefined(connectionCeiling())
  })

  test('writing the cap as undefined is saying nothing, not declaring a value', async ({
    assert,
  }) => {
    // The distinction is drawn by the VALUE and not by key presence, because
    // `{ maxTenantConnections: undefined }` is a host saying nothing and `in` would call it a
    // declaration. Same server as the two cases above, so only the spelling differs.
    seed({ deploymentNodes: 1, maxTenantConnections: undefined })
    const sink = collect()
    const outcome = await applyDerivedConnectionCeiling({
      db: fakeDb({ max: '100', reserved: '3' }, { pool: { min: 2, max: 10 } }),
      config: getConfig(),
      warn: sink.warn,
    })
    assert.equal(outcome.kind, 'derived')
    assert.equal(boundsRefusals(), 0)
  })

  test('a configuration that cannot fit refuses the boot and names every number', async ({
    assert,
  }) => {
    // THE AUDIT'S OWN SENTENCE. 100 connections, 3 reserved, 10 of headroom, 10 nodes: this node's
    // share is 8, and a host asking for a tenant pool of 50 wants 53. The posture the refusal
    // demands is always reachable, which is what makes a refusal right here rather than a warning:
    // lower the cap, raise max_connections, or correct the node count.
    seed({ maxTenantConnections: 50, deploymentNodes: 10 })
    const sink = collect()
    await assert.rejects(
      () =>
        applyDerivedConnectionCeiling({
          db: fakeDb({ max: '100', reserved: '3' }),
          config: getConfig(),
          warn: sink.warn,
        }),
      IsolationConfigException
    )
    // And no ceiling is installed by a refused derivation, so a caller that swallowed the throw
    // cannot end up serving against a number this function rejected.
    assert.isUndefined(connectionCeiling())
    // The refusal is not silent either. It reuses `guard.config_bounds`, whose bug class is
    // `config-out-of-bounds`, which is this with the bound coming from the server.
    assert.equal(boundsRefusals(), 1)

    let message = ''
    try {
      await applyDerivedConnectionCeiling({
        db: fakeDb({ max: '100', reserved: '3' }),
        config: getConfig(),
        warn: sink.warn,
      })
    } catch (error) {
      message = (error as Error).message
    }
    // THE NUMBERS ARE SOCKETS NOW, which is finding 13 of the round of 2026-11-04. The appetite was
    // a count of REGISTERED LUCID CONNECTIONS held against a share counted in server sockets, and a
    // registered connection is a knex pool: `{ min: 2, max: 10 }` by default. So the comparison was
    // out by up to a factor of ten in the direction that ADMITS, and a grid of 2520 combinations gave
    // 1043 admitted configurations whose fleet exceeds the server even at `pool.min`.
    //
    // 50 tenant + 0 replica + 3 infrastructure is 53 registrations, which at `pool.max` of 10 is 530
    // sockets, against a share of 8. The refusal now prints the pool so an operator can reproduce the
    // product rather than being handed a number they cannot derive.
    for (const fragment of [
      'max_connections=100',
      'deploymentNodes=10',
      'share is 8',
      'wants 530 at peak',
      'knex pool of up to 10 (min 2)',
    ]) {
      assert.include(message, fragment)
    }
  })

  test('a configuration that fits installs the share as the ceiling', async ({ assert }) => {
    // The anti-inert half of the case above: a derivation that refused everything would satisfy it
    // and would stop every host from booting.
    // RESTATED IN SOCKETS on 2026-11-05. The numbers here were chosen when the appetite was a count
    // of registrations, so the old pair (20 tenant connections against a share of 46) reads as
    // comfortable and is in fact 230 sockets against 46. These fit.
    //
    // 5 tenant + 0 replica + 3 infrastructure is 8 registrations, 80 sockets at `pool.max` of 10.
    // (200 - 0 - 10) / 2 = 95 sockets of share, so 80 fits with room.
    seed({ maxTenantConnections: 5, deploymentNodes: 2 })
    const sink = collect()
    const outcome = await applyDerivedConnectionCeiling({
      db: fakeDb({ max: '200', reserved: '0' }),
      config: getConfig(),
      warn: sink.warn,
    })
    // THE CEILING IS IN REGISTRATIONS AND THE SHARE IS IN SOCKETS, which is the second unit the
    // user's decision of 2026-11-05 took deliberately: the refusal asks whether the fleet fits at
    // PEAK, so it uses `pool.max`, and the runtime ceiling asks how many registrations this process
    // may hold now, so the share is divided by `pool.min`. floor(95 / 2) = 47.
    assert.deepEqual(outcome, { kind: 'derived', ceiling: 47 })
    assert.equal(connectionCeiling(), 47)
    assert.deepEqual(sink.messages, [], 'a derivation that worked says nothing')

    // THE BOUNDARY, because a share that is exactly the appetite fits: it is the configuration of a
    // host that did the arithmetic itself, and refusing it would refuse the right answer. In sockets:
    // 5 + 3 is 8 registrations, 80 at `pool.max`, and (170 - 0 - 10) / 2 is exactly 80.
    __resetProcessConnectionBudget()
    seed({ maxTenantConnections: 5, deploymentNodes: 2 })
    assert.deepEqual(
      await applyDerivedConnectionCeiling({
        db: fakeDb({ max: '170', reserved: '0' }),
        config: getConfig(),
        warn: sink.warn,
      }),
      // floor(80 / 2) = 40.
      { kind: 'derived', ceiling: 40 }
    )
  })

  test('finding 13: the server asked is the one the TENANT POOL lands on', async ({ assert }) => {
    // The second half of finding 13. The two numbers were read from `centralConnectionName` while
    // the pool they bound is cloned from `templateConnectionName`, and on a split-cluster host those
    // are DIFFERENT SERVERS: a node divided the capacity of a database its tenant connections never
    // touch, so the bound described the wrong machine entirely. The template is also the config whose
    // `pool` every tenant registration inherits, so one connection answers both questions.
    seed({ maxTenantConnections: 5, deploymentNodes: 2 })
    const asked: string[] = []
    await applyDerivedConnectionCeiling({
      db: fakeDb({ max: '200', reserved: '0' }, { asked }),
      config: getConfig(),
      warn: collect().warn,
    })
    const config = getConfig()
    assert.deepEqual(
      asked,
      [config.isolation.templateConnectionName ?? config.centralConnectionName],
      'the capacity of the server the pool lands on is the only capacity worth dividing'
    )
  })

  test('finding 13: the POOL SHAPE moves both numbers, because a registration is not a socket', async ({
    assert,
  }) => {
    // The unit, driven from the one place a host declares it. A template with a pool of 1 makes a
    // registration cost one socket, so the appetite collapses onto the old registration count and the
    // ceiling equals the share: that is the arithmetic the derivation USED to do unconditionally, and
    // seeing it reappear only when the host actually declares `{ min: 1, max: 1 }` is what shows the
    // multiplier is being read rather than assumed.
    seed({ maxTenantConnections: 5, deploymentNodes: 2 })
    const one = await applyDerivedConnectionCeiling({
      db: fakeDb({ max: '200', reserved: '0' }, { pool: { min: 1, max: 1 } }),
      config: getConfig(),
      warn: collect().warn,
    })
    // share = (200 - 0 - 10) / 2 = 95 sockets; appetite = 8 registrations x 1 = 8; ceiling = 95 / 1.
    assert.deepEqual(one, { kind: 'derived', ceiling: 95 })

    // And a wider pool bounds the same host far lower, from the same server.
    __resetProcessConnectionBudget()
    seed({ maxTenantConnections: 5, deploymentNodes: 2 })
    const wide = await applyDerivedConnectionCeiling({
      db: fakeDb({ max: '200', reserved: '0' }, { pool: { min: 5, max: 10 } }),
      config: getConfig(),
      warn: collect().warn,
    })
    // Same 95 sockets of share, but a registration now costs 5 at rest: floor(95 / 5) = 19.
    assert.deepEqual(wide, { kind: 'derived', ceiling: 19 })
  })

  test('finding 14: an unreadable server leaves a RETRY owed, and a later read installs it', async ({
    assert,
  }) => {
    // FINDING 14. The server read was awaited once in `boot()`, and when it failed the function
    // warned and installed nothing. On a host that set `deploymentNodes` and therefore never
    // hand-computed `maxTenantConnectionsHardCeiling`, that left NO absolute bound for the life of
    // the process, on exactly the host the derivation exists for. The posture that a briefly
    // unreachable database must not stop the process from starting was chosen in writing and is kept
    // whole: what was wrong was never the boot continuing, it was that nothing ever looked again.
    seed({ maxTenantConnections: 5, deploymentNodes: 2 })
    const sink = collect()
    // A database that is DOWN and then comes back, which is the state the posture was written for.
    // The retry closure captures the collaborators boot had, so the recovery has to be in the db
    // itself; that is also what a real host does, because nothing about the `Database` object changes
    // when PostgreSQL restarts underneath it.
    let attempts = 0
    const recovering = {
      manager: { get: () => undefined },
      connection: () => ({
        rawQuery: async () => {
          attempts += 1
          if (attempts === 1) throw new Error('ECONNREFUSED')
          return { rows: [{ max_connections: '200', superuser_reserved: '0' }] }
        },
      }),
    } as unknown as Database
    assert.deepEqual(
      await applyDerivedConnectionCeiling({
        db: recovering,
        config: getConfig(),
        warn: sink.warn,
      }),
      { kind: 'unreadable' }
    )
    assert.isUndefined(connectionCeiling(), 'nothing is installed by a read that failed')
    assert.isTrue(__ceilingDerivationIsPending(), 'and the derivation is owed, not forgotten')
    assert.isTrue(
      sink.messages.some((message) => message.includes('RETRIED')),
      'the diagnostic says it will be retried, so an operator is not told it is permanent'
    )

    // The retry is throttled, so the next connection in the same instant does not re-ask a database
    // that is still away: passing the armed instant means the interval has not elapsed.
    retryDerivedConnectionCeiling(Date.now())
    assert.isTrue(__ceilingDerivationIsPending(), 'still owed, because it was too soon to ask')

    // Thirty seconds later the database is back. The retry derives and stops asking.
    retryDerivedConnectionCeiling(Date.now() + 31_000)
    await new Promise((resolve) => setImmediate(resolve))
    assert.isFalse(__ceilingDerivationIsPending(), 'a successful read disarms the retry')
    assert.equal(connectionCeiling(), 47, 'and the bound this process lacked is now installed')
  })

  test('ROOT 12 OF 2026-11-07: a SPREAD config does not turn sol defaults into host declarations', ({
    assert,
  }) => {
    // `resolveConfig` leaves a NON-ENUMERABLE mark and `setConfig` recorded any object lacking it. A
    // spread drops a non-enumerable property, and `export default { ...defineConfig({...}), extra }`
    // is an ordinary line to write, so the clone arrived at `setConfig` looking unresolved and every
    // isolation DEFAULT was recorded as something the host had declared. That reinstates finding 5's
    // boot refusal for a host that declared nothing: sol's default appetite is 530 sockets at peak,
    // so every PostgreSQL under 543 refused its boot.
    __resetConfigForTests()
    __resetDeclaredConfigForTests()

    // The host writes ONE isolation field and spreads the result, which is the measured shape.
    const resolved = defineConfig({
      tenantConnectionNamePrefix: 'tenant_',
      tenantSchemaPrefix: 'tenant_',
      centralConnectionName: 'central',
      backofficeConnectionName: 'backoffice',
      centralSchemaName: 'public',
      backofficeSchemaName: 'backoffice',
      isolation: { deploymentNodes: 4 },
    } as unknown as MultitenancyConfig)
    setConfig({ ...resolved } as unknown as MultitenancyConfig)

    assert.isTrue(
      isIsolationFieldDeclared('deploymentNodes'),
      'the one field the host wrote is still declared'
    )
    assert.isFalse(
      isIsolationFieldDeclared('maxTenantConnections'),
      'and a field only sol filled in is NOT, which is the whole point of this seam'
    )
  })

  test('ROOT 12 OF 2026-11-07: a SECOND defineConfig does not forget the first', ({ assert }) => {
    // `recordDeclaredIsolationFields` opened with `declared.clear()`, and `defineConfig` is
    // published, so any second call anywhere in the process emptied the record of what the host had
    // written. Every field then read as undeclared, which is the fail-open direction: sol stops
    // refusing a configuration the server cannot hold.
    __resetConfigForTests()
    __resetDeclaredConfigForTests()

    const base = {
      tenantConnectionNamePrefix: 'tenant_',
      tenantSchemaPrefix: 'tenant_',
      centralConnectionName: 'central',
      backofficeConnectionName: 'backoffice',
      centralSchemaName: 'public',
      backofficeSchemaName: 'backoffice',
    }
    defineConfig({ ...base, isolation: { deploymentNodes: 4 } } as unknown as MultitenancyConfig)
    defineConfig({
      ...base,
      isolation: { maxTenantConnections: 7 },
    } as unknown as MultitenancyConfig)

    assert.isTrue(isIsolationFieldDeclared('deploymentNodes'), 'the first call is not forgotten')
    assert.isTrue(isIsolationFieldDeclared('maxTenantConnections'), 'and the second is recorded')
    // The null mutant: a field NEITHER call wrote is still undeclared, so this is a union and not a
    // blanket yes.
    assert.isFalse(isIsolationFieldDeclared('rowScopeColumn'))
  })

  test('ROOT 7 OF 2026-11-07: an UNSERVABLE retry installs nothing and stays ARMED', async ({
    assert,
  }) => {
    // THE STATE FINDINGS 13 AND 14 EXIST TO FORBID, REACHED BY A DIFFERENT ROUTE. A host that
    // declares `deploymentNodes` has by definition hand-computed no ceiling, so the derivation is the
    // only bound it will ever have. If its database is away for the one boot read it gets
    // `unreadable`: no bound, retry armed, which is the written posture. The retry then answers
    // `unservable`, and that used to DISARM, so the process ran with no absolute bound for its whole
    // life on exactly the host the derivation exists for.
    //
    // The disarm's stated reason was that "asking the same server the same question again cannot
    // change that", and the refusal's own message refutes it: it tells the operator to raise
    // `max_connections`, which takes a PostgreSQL restart and no sol restart, so the next read can
    // answer differently without this process being replaced.
    //
    // NOTE THE SERVER IT COMES BACK AS: eleven nodes against max_connections 100 is the arithmetic
    // the module's own docblock works through, and it derives a ceiling of 3, which is
    // INFRASTRUCTURE_CONNECTIONS exactly. That is correct arithmetic and an unservable answer.
    seed({ deploymentNodes: 11 })
    const sink = collect()
    let attempts = 0
    const recovering = {
      manager: { get: () => undefined },
      connection: () => ({
        rawQuery: async () => {
          attempts += 1
          if (attempts === 1) throw new Error('ECONNREFUSED')
          return { rows: [{ max_connections: '100', superuser_reserved: '3' }] }
        },
      }),
    } as unknown as Database

    assert.deepEqual(
      await applyDerivedConnectionCeiling({
        db: recovering,
        config: getConfig(),
        warn: sink.warn,
      }),
      { kind: 'unreadable' }
    )
    assert.isTrue(__ceilingDerivationIsPending(), 'armed, because the read failed')

    // The database is back, and its honest answer is one this node cannot serve on.
    retryDerivedConnectionCeiling(Date.now() + 31_000)
    await new Promise((resolve) => setImmediate(resolve))

    assert.isUndefined(
      connectionCeiling(),
      'nothing is installed: a working node is not taken down'
    )
    assert.isTrue(
      __ceilingDerivationIsPending(),
      'and it stays ARMED, because raising max_connections needs no sol restart'
    )
    // AND THE WARNING SAYS WHAT ACTUALLY HAPPENED. The boot sentence describes what sol is refusing
    // to let happen; printed verbatim post-boot it told an operator their node refuses every request
    // at the exact moment sol had decided not to make that true.
    const said = sink.messages.join('\n')
    assert.include(said, 'NOT installing this bound')
    assert.include(said, 'no DERIVED ceiling')
    assert.include(said, 'ask again')
  })

  test('finding 19: a ceiling written as HEADROOM above the cap is told its meaning changed', ({
    assert,
  }) => {
    // FINDING 19, and it is the one of these that is blocking for the hosts that set the field rather
    // than for every host. F88 changed what `maxTenantConnectionsHardCeiling` bounds, from the tenant
    // pool's own size to three plus every registered pool, with no configuration change and no
    // diagnostic for THIS case. The check that existed compared the ceiling against
    // `maxTenantConnections` alone, so an operator who had followed the old docblock and left a
    // little headroom was above that comparison and still could not reach their cap: the node served
    // a fraction of the tenants it used to, and the symptom was a 503 while the pool sat below half
    // its configured cap with every number looking deliberate.
    seed({ maxTenantConnections: 20, maxTenantConnectionsHardCeiling: 22 })
    const sink = collect()
    warnOnReinterpretedCeiling(getConfig(), sink.warn)

    assert.lengthOf(sink.messages, 1, JSON.stringify(sink.messages))
    const message = sink.messages[0] ?? ''
    // It names BOTH readings, because an operator who meant either one has to be able to tell which
    // they wrote, and it gives the number for each.
    for (const fragment of [
      'is 22, which is below the 23',
      'used to bound the tenant pool alone',
      'raise it to at least 23',
      'lower isolation.maxTenantConnections to 19',
    ]) {
      assert.include(message, fragment)
    }
  })

  test('and a ceiling set with the NEW meaning in mind hears nothing', ({ assert }) => {
    // The anti-inert half. A diagnostic that fired for every configured ceiling would be noise an
    // operator learns to scroll past, which is worse than silence because it also hides the real one.
    seed({ maxTenantConnections: 20, maxTenantConnectionsHardCeiling: 40 })
    const sink = collect()
    warnOnReinterpretedCeiling(getConfig(), sink.warn)
    assert.deepEqual(sink.messages, [])

    // And an unset ceiling is not a small one: there is nothing to have reinterpreted.
    seed({ maxTenantConnections: 20 })
    const quiet = collect()
    warnOnReinterpretedCeiling(getConfig(), quiet.warn)
    assert.deepEqual(quiet.messages, [])
  })

  test('a server that cannot be asked warns and leaves the configured ceiling alone', async ({
    assert,
  }) => {
    // The posture taken on 2026-11-01 against refusing: today a host whose Postgres is down at boot
    // starts and serves 503s until it recovers, and the hardening round of 2026-09-17 counted four
    // host classes a refusal written this way would have bricked. The absence is reported rather
    // than folded into a number.
    seed({ maxTenantConnections: 20, deploymentNodes: 4, maxTenantConnectionsHardCeiling: 30 })
    const sink = collect()
    const outcome = await applyDerivedConnectionCeiling({
      db: fakeDb('throws'),
      config: getConfig(),
      warn: sink.warn,
    })
    assert.deepEqual(outcome, { kind: 'unreadable' })
    assert.equal(connectionCeiling(), 30, 'the configured ceiling still stands')
    assert.lengthOf(sink.messages, 1)
    assert.include(sink.messages[0] ?? '', 'could not read max_connections')
  })

  test('an undeclared node count derives nothing, because one is not the default', async ({
    assert,
  }) => {
    // A fleet that forgot the field would get a share computed as if it were alone on the server,
    // which is exactly the incident the derivation exists to prevent. One is a good VALUE and a
    // terrible default, so the absence is a diagnostic and not an assumption.
    seed({ maxTenantConnections: 20 })
    const sink = collect()
    const outcome = await applyDerivedConnectionCeiling({
      db: fakeDb({ max: '200', reserved: '3' }),
      config: getConfig(),
      warn: sink.warn,
    })
    assert.deepEqual(outcome, { kind: 'not-declared' })
    assert.isUndefined(connectionCeiling())
    assert.include(sink.messages[0] ?? '', 'isolation.deploymentNodes is not set')
  })

  test('a server answering something that is not a number is unreadable, not zero', async ({
    assert,
  }) => {
    // `Number(undefined)` is `NaN` and `Number('')` is 0, and a ceiling of zero would refuse every
    // connection in the process. Both map to "the server did not answer".
    seed({ maxTenantConnections: 20, deploymentNodes: 4 })
    const sink = collect()
    for (const answer of [
      { max: '', reserved: '3' },
      { max: undefined, reserved: '3' },
    ]) {
      assert.deepEqual(
        await applyDerivedConnectionCeiling({
          db: fakeDb(answer),
          config: getConfig(),
          warn: sink.warn,
        }),
        { kind: 'unreadable' }
      )
    }
    assert.isUndefined(connectionCeiling())
  })

  test('the configured field can only tighten the derived share', ({ assert }) => {
    // The user's decision of 2026-11-01: the derived number is the authority, so the field stops
    // being where the ceiling comes from, and the case that is not hypothetical keeps its escape.
    // Behind a transaction pooler, `max_connections` answers for the pooler and not for the server.
    seed({ maxTenantConnections: 20, maxTenantConnectionsHardCeiling: 10 })
    setDerivedConnectionCeiling(46)
    assert.equal(connectionCeiling(), 10, 'the tighter of the two wins')

    seed({ maxTenantConnections: 20, maxTenantConnectionsHardCeiling: 80 })
    setDerivedConnectionCeiling(46)
    assert.equal(connectionCeiling(), 46, 'and a looser configured number cannot raise the share')

    seed({ maxTenantConnections: 20 })
    setDerivedConnectionCeiling(46)
    assert.equal(connectionCeiling(), 46)
    setDerivedConnectionCeiling(undefined)
    assert.isUndefined(connectionCeiling(), 'no derivation and no field means no ceiling')
  })

  test('the default headroom is the one the derivation uses', ({ assert }) => {
    // Two spellings of one number is what discipline rule 3 forbids, and this is the cheap check
    // that the default in the config docblock is the default the arithmetic applies.
    assert.equal(DEFAULT_RESERVED_CONNECTION_HEADROOM, 10)
  })

  test('the installer awaits the derivation in boot, which no case above can witness', ({
    assert,
  }) => {
    // THE WEAKER MECHANISM, named as one. Every case above drives the function directly and would
    // pass with the call deleted from `isolation_wiring.ts`, so this reads the source of the one
    // edge a behaviour test here cannot reach: the installer's `boot` needs a container and a real
    // Lucid. A source scan sees a call and not a reachable one, which is the honest size of it.
    const source = readFileSync(
      new URL('../../../../src/boot/isolation_wiring.ts', import.meta.url),
      'utf8'
    )
    const boot = source.slice(source.indexOf('async boot('), source.indexOf('async start('))
    assert.include(boot, 'await applyDerivedConnectionCeiling({')
    assert.include(boot, "if (choice === 'schema-pg' || choice === 'database-pg') {")
  })
})
