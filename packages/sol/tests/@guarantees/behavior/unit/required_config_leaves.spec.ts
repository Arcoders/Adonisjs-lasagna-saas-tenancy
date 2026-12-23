import { readFileSync } from 'node:fs'
import { test } from '@japa/runner'
import { foundationWiring } from '../../../../src/boot/foundation_wiring.js'
import { CONFIG_DEFAULTS, resolveConfig } from '../../../../src/boot/config_defaults.js'
import {
  REQUIRED_CONFIG_LEAVES,
  type RequiredLeafPath,
} from '../../../../src/boot/unpublished/required_config_leaves.js'
import { getConfig, setConfig } from '../../../../src/config.js'
import { __resetConfigForTests } from '../../../../src/testing/config_reset.js'
import type { InstallerContext } from '../../../../src/boot/installer.js'
import type { MultitenancyConfig } from '../../../../src/types/config.js'

/**
 * AFTER THE BOOT GATE, EVERY VALUE THE CONFIG TYPE REQUIRES IS THERE, or the boot did not happen.
 *
 * The compiler holds that each required value has a decision, `filled` or `refused`. It cannot see
 * whether `resolveConfig` fills the first kind or whether the gate refuses the second, and this file
 * is that half. Both loops walk the table rather than a list of their own, so a row that changes side
 * changes what is asserted about it.
 *
 * These are also the first cases that run `foundationWiring.boot`, the first installer of the boot
 * sequence. Measured before writing them: no spec in this package named it.
 */

/** A working value for each thing sol will not invent. */
const HOST_VALUES: Record<string, unknown> = {
  'backofficeSchemaName': 'backoffice',
  'backofficeConnectionName': 'backoffice',
  'centralSchemaName': 'public',
  'centralConnectionName': 'public',
  'tenantConnectionNamePrefix': 'tenant_',
  'tenantSchemaPrefix': 'tenant_',
  'resolverStrategy': 'header',
  'baseDomain': 'example.test',
  'queue.redis.host': '127.0.0.1',
  'queue.redis.port': 6379,
  'cache.redis.host': '127.0.0.1',
  'cache.redis.port': 6379,
}

const pathsThatAre = (answer: 'filled' | 'refused') =>
  Object.entries(REQUIRED_CONFIG_LEAVES)
    .filter(([, value]) => value === answer)
    .map(([path]) => path)

function read(config: unknown, path: string): unknown {
  return path
    .split('.')
    .reduce<unknown>((at, key) => (at as Record<string, unknown> | undefined)?.[key], config)
}

/** A config holding exactly the refused values, with `over` replacing or adding some of them. */
function hostConfig(over: Record<string, unknown> = {}): MultitenancyConfig {
  const config: Record<string, unknown> = {}
  for (const [path, value] of Object.entries({ ...HOST_VALUES, ...over })) {
    const keys = path.split('.')
    let at = config
    for (const key of keys.slice(0, -1)) at = (at[key] ??= {}) as Record<string, unknown>
    at[keys.at(-1)!] = value
  }
  return config as unknown as MultitenancyConfig
}

/** Runs the real gate over a config, with an app that answers only what the gate asks it. */
function boot(config: MultitenancyConfig | undefined): void {
  const app = { config: { get: () => config }, inDev: false, inTest: true, inProduction: false }
  foundationWiring.boot!({ app } as unknown as InstallerContext)
}

function refusalOf(config: MultitenancyConfig | undefined): string {
  try {
    boot(config)
  } catch (error) {
    return (error as Error).message
  }
  return ''
}

test.group('the config gate | every required value is filled or refused', (group) => {
  group.each.setup(() => __resetConfigForTests())
  group.each.teardown(() => __resetConfigForTests())

  test('the paths come from the type: optional ones are skipped and blocks are entered', ({
    assert,
  }) => {
    interface Fixture {
      plain: string
      skipped?: string
      list: string[]
      block: { inner: number; skipped?: number; deeper: { word: 'a' | 'b' } }
      skippedBlock?: { inner: string }
    }
    const all: Record<RequiredLeafPath<Fixture>, true> = {
      'plain': true,
      'list': true,
      'block.inner': true,
      'block.deeper.word': true,
    }
    // @ts-expect-error a required value with no row does not compile, which is the control itself
    const short: Record<RequiredLeafPath<Fixture>, true> = { plain: true, list: true }
    assert.isAbove(Object.keys(all).length, Object.keys(short).length)
  })

  test('a host that wrote only what sol refuses to invent boots with every required value present', ({
    assert,
  }) => {
    assert.sameMembers(
      pathsThatAre('refused'),
      Object.keys(HOST_VALUES),
      'the table refuses a value this spec has no example of, or the other way round'
    )
    assert.isNotEmpty(pathsThatAre('filled'))

    boot(hostConfig())
    for (const path of Object.keys(REQUIRED_CONFIG_LEAVES)) {
      const value = read(getConfig(), path)
      assert.isDefined(value, `multitenancy.${path} is required and resolved to nothing`)
    }
    for (const path of pathsThatAre('filled')) {
      assert.deepEqual(read(getConfig(), path), read(CONFIG_DEFAULTS, path), path)
    }
  })

  test('each value sol will not invent is refused on its own, and only it is named', ({
    assert,
  }) => {
    for (const path of pathsThatAre('refused')) {
      // The four ways an unset variable arrives here, and `NaN` is `Number(undefined)`.
      for (const absent of [undefined, null, '', Number.NaN]) {
        const message = refusalOf(hostConfig({ [path]: absent }))
        assert.include(message, 'missing 1 required value(s)', `${path} as ${String(absent)}`)
        assert.include(message, `multitenancy.${path}.`)
        assert.throws(() => getConfig(), /not configured/)
      }
    }
  })

  test('ALL OF THEM ARE NAMED AT ONCE, so a host does not find them one deploy at a time', ({
    assert,
  }) => {
    const message = refusalOf({} as MultitenancyConfig)
    for (const path of pathsThatAre('refused')) assert.include(message, `multitenancy.${path}`)
    for (const path of pathsThatAre('filled')) assert.notInclude(message, `multitenancy.${path}`)
  })

  test('a value the host wrote is kept, and zero and an empty list are values', ({ assert }) => {
    boot(
      hostConfig({
        'tenantHeaderKey': 'x-org',
        'ignorePaths': ['/health'],
        'circuitBreaker.volumeThreshold': 0,
        'cache.ttl': 0,
        'queue.tenantQueuePrefix': 'q:',
        'queue.redis.port': 0,
      })
    )
    const config = getConfig()
    assert.strictEqual(config.tenantHeaderKey, 'x-org')
    assert.deepEqual(config.ignorePaths, ['/health'])
    assert.strictEqual(config.circuitBreaker.volumeThreshold, 0)
    assert.strictEqual(config.cache.ttl, 0)
    assert.strictEqual(config.queue.tenantQueuePrefix, 'q:')
    assert.strictEqual(config.queue.redis.port, 0)
  })

  test('A CACHE BLOCK THE HOST DID NOT WRITE IS NOT INVENTED, because it would have no endpoint', ({
    assert,
  }) => {
    // `setConfig` is reachable without the gate, and there an invented `{ ttl }` would give the cache
    // adapter `redis: undefined`, which the Redis client reads as localhost.
    const partial = { centralConnectionName: 'public' } as unknown as MultitenancyConfig
    assert.isUndefined(resolveConfig(partial).cache)
  })

  test('the header and the queue prefix are the ones the published config file carries', ({
    assert,
  }) => {
    const stub = readFileSync(
      new URL('../../../../stubs/config/multitenancy.stub', import.meta.url),
      'utf8'
    )
    assert.include(stub, `env.get('TENANT_HEADER_KEY', '${CONFIG_DEFAULTS.tenantHeaderKey}')`)
    assert.include(stub, `tenantQueuePrefix: '${CONFIG_DEFAULTS.queue.tenantQueuePrefix}'`)
  })

  test('the default list is copied, so freezing one config does not freeze the default', ({
    assert,
  }) => {
    setConfig(hostConfig())
    assert.isTrue(Object.isFrozen(getConfig().ignorePaths))
    assert.isFalse(Object.isFrozen(CONFIG_DEFAULTS.ignorePaths))
  })
})

test.group('the config gate | the refusals that are not about an absent value', (group) => {
  group.each.setup(() => __resetConfigForTests())
  group.each.teardown(() => __resetConfigForTests())

  test('no config at all says which file to write', ({ assert }) => {
    assert.include(refusalOf(undefined), 'config/multitenancy.ts')
  })

  test('an unknown strategy is refused by name, with the known ones beside it', ({ assert }) => {
    const message = refusalOf(hostConfig({ resolverStrategy: 'heder' }))
    assert.include(message, '"heder"')
    assert.include(message, 'domain-or-subdomain')
  })

  test('a resolver chain that is empty or not a list is refused, and an absent one is not', ({
    assert,
  }) => {
    assert.include(refusalOf(hostConfig({ resolverChain: [] })), 'non-empty array')
    assert.include(refusalOf(hostConfig({ resolverChain: 'header' })), 'non-empty array')
    assert.strictEqual(refusalOf(hostConfig()), '')
  })
})
