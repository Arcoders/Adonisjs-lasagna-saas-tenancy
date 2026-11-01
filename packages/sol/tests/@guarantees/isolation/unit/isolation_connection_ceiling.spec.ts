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
import { getConfig, setConfig } from '../../../../src/config.js'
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
function fakeDb(answer: { max: unknown; reserved: unknown } | 'throws'): Database {
  return {
    connection: () => ({
      rawQuery: async () => {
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
    __resetIsthmusCounters()
    __setIsthmusDispatcherForTests(async () => {})
    return () => {
      __resetProcessConnectionBudget()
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
    for (const fragment of [
      'max_connections=100',
      'deploymentNodes=10',
      'share is 8',
      'wants 53',
    ]) {
      assert.include(message, fragment)
    }
  })

  test('a configuration that fits installs the share as the ceiling', async ({ assert }) => {
    // The anti-inert half of the case above: a derivation that refused everything would satisfy it
    // and would stop every host from booting.
    seed({ maxTenantConnections: 20, deploymentNodes: 4 })
    const sink = collect()
    const outcome = await applyDerivedConnectionCeiling({
      db: fakeDb({ max: '200', reserved: '3' }),
      config: getConfig(),
      warn: sink.warn,
    })
    // (200 - 3 - 10) / 4 = 46, and the host wants 20 + 0 + 3.
    assert.deepEqual(outcome, { kind: 'derived', ceiling: 46 })
    assert.equal(connectionCeiling(), 46)
    assert.deepEqual(sink.messages, [], 'a derivation that worked says nothing')

    // THE BOUNDARY, because a share that is exactly the appetite fits: it is the configuration of a
    // host that did the arithmetic itself, and refusing it would refuse the right answer.
    // (100 - 0 - 10) / 2 = 45, and 42 + 0 + 3 is 45.
    __resetProcessConnectionBudget()
    seed({ maxTenantConnections: 42, deploymentNodes: 2 })
    assert.deepEqual(
      await applyDerivedConnectionCeiling({
        db: fakeDb({ max: '100', reserved: '0' }),
        config: getConfig(),
        warn: sink.warn,
      }),
      { kind: 'derived', ceiling: 45 }
    )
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
