import type { MultitenancyConfig } from '../../types/config.js'
import { readConfigPath } from '../assert_config_bounds.js'

/**
 * What sol does about a REQUIRED config value the host did not write.
 *
 * WHY THIS EXISTS, MEASURED. `MultitenancyConfig` requires twenty five values and a typed host cannot
 * omit one, but a config reaches the boot untyped more easily than that suggests: a JavaScript host,
 * a cast, or an `env.get` whose variable is not set. The boot checked five of the twenty five. The
 * rest arrived as `undefined` and were read as if they were answers, each in its own way: a missing
 * `queue.tenantQueuePrefix` named a tenant's queue `"undefined<tenantId>"`, and a missing
 * `ignorePaths` threw inside the guard middleware on every request the host served.
 *
 * So every required value is one of two things, and there is no third:
 *
 *  - `filled`: sol has a value that is safe to choose for a host that said nothing, and
 *    `resolveConfig` writes it. The empty `ignorePaths` is the clearest case, since it is the answer
 *    that exempts no path from the tenant guard.
 *  - `refused`: the value says where tenant data lives, how a request is matched to a tenant, or which
 *    server to reach. Any value sol invented would be a guess about somebody else's infrastructure,
 *    so the boot refuses and names it.
 *
 * WHAT FORCES IT IS THE COMPILER. The table is a total `Record` over {@link RequiredLeafPath}, which
 * is derived from the published type, so a required field added to `MultitenancyConfig` with no
 * decision here does not compile, and neither does a row left behind by a field that went away. What
 * the compiler cannot see is whether `resolveConfig` really fills a `filled` row, and
 * `required_config_leaves.spec.ts` holds that half by running it.
 *
 * FOUR OF THE FILLED VALUES ARE READ BY NOTHING, said here so a default is not mistaken for a
 * feature: `schemaCacheTtl`, `maintenanceSchedule.*` (both already in `config-readers.ledger.json`),
 * `queue.defaultConcurrency` and `cache.ttl`. The last two are nested, so
 * `check-config-has-reader.mjs`, whose subject is the top level, does not report them. They are filled
 * because the resolved type promises a number, and what removes them is deleting the field.
 */
type RequiredKeyOf<T> = { [K in keyof T]-?: object extends Pick<T, K> ? never : K }[keyof T]

/** What ends a path: a value a host writes whole, as opposed to a block with values inside it. */
type LeafValue = string | number | boolean | readonly unknown[] | ((...args: never[]) => unknown)

/** The dotted path of every value `T` requires, through every block it requires. */
export type RequiredLeafPath<T, Prefix extends string = ''> = {
  [K in RequiredKeyOf<T> & string]: T[K] extends LeafValue
    ? `${Prefix}${K}`
    : RequiredLeafPath<T[K], `${Prefix}${K}.`>
}[RequiredKeyOf<T> & string]

export const REQUIRED_CONFIG_LEAVES: Record<
  RequiredLeafPath<MultitenancyConfig>,
  'filled' | 'refused'
> = {
  'backofficeSchemaName': 'refused',
  'backofficeConnectionName': 'refused',
  'centralSchemaName': 'refused',
  'centralConnectionName': 'refused',
  'tenantConnectionNamePrefix': 'refused',
  'tenantSchemaPrefix': 'refused',
  'resolverStrategy': 'refused',
  'baseDomain': 'refused',
  'queue.redis.host': 'refused',
  'queue.redis.port': 'refused',
  'cache.redis.host': 'refused',
  'cache.redis.port': 'refused',
  'tenantHeaderKey': 'filled',
  'ignorePaths': 'filled',
  'schemaCacheTtl': 'filled',
  'maintenanceSchedule.backupHour': 'filled',
  'maintenanceSchedule.migrateAllHour': 'filled',
  'circuitBreaker.threshold': 'filled',
  'circuitBreaker.resetTimeout': 'filled',
  'circuitBreaker.rollingCountTimeout': 'filled',
  'circuitBreaker.volumeThreshold': 'filled',
  'queue.tenantQueuePrefix': 'filled',
  'queue.defaultConcurrency': 'filled',
  'queue.attempts': 'filled',
  'cache.ttl': 'filled',
}

/**
 * Whether a value is the absence of one.
 *
 * The empty string and `NaN` count because they are what an unset variable becomes on its way here,
 * through `env.get(name, '')` and through `Number(process.env.NAME)`. Zero and `false` are values.
 */
function isAbsent(value: unknown): boolean {
  return value === undefined || value === null || value === '' || Number.isNaN(value)
}

/** The `refused` values this config does not carry, all of them, in the order of the table. */
export function absentRequiredValues(config: MultitenancyConfig): string[] {
  return Object.entries(REQUIRED_CONFIG_LEAVES)
    .filter(([path, answer]) => answer === 'refused' && isAbsent(readConfigPath(config, path)))
    .map(([path]) => path)
}
