import { setConfig } from '../config.js'
import { assertConfigBounds } from './assert_config_bounds.js'
import { assertConfigVocabularies } from './assert_config_vocabularies.js'
import type { MultitenancyConfig } from '../types/config.js'
import type { InstallerContext, ProviderInstaller } from './installer.js'
import { assertAdvisoryOwnersDisjoint } from '../sdk/advisory_lock_key.js'
import { absentRequiredValues } from './unpublished/required_config_leaves.js'

/**
 * Asserts the shape that the rest of the package treats as load-bearing.
 * Cheaper than full schema validation, but catches the most common deploy
 * mistakes (missing required field, typoed strategy) at boot rather than
 * leaving them to surface as opaque "undefined" reads at request time.
 * `assertConfigBounds` relies on this having run: it proves the required
 * fields exist and the strategy is known, then bounds catches the next tier.
 *
 * It checked five of the twelve values it has to and threw at the first, so a host missing three
 * learned about them one deploy at a time. The list is derived from the published type now, by
 * `required_config_leaves.ts`, and the refusal names every absent value at once.
 */
function assertConfigShape(
  config: MultitenancyConfig | undefined
): asserts config is MultitenancyConfig {
  if (!config) {
    throw new Error(
      'multitenancy config is missing. Add `config/multitenancy.ts` exporting `defineConfig({...})` ' +
        'and register `SolProvider` in `adonisrc.ts`.'
    )
  }

  const absent = absentRequiredValues(config)
  if (absent.length > 0) {
    throw new Error(
      `multitenancy config is missing ${absent.length} required value(s): ` +
        `${absent.map((path) => `multitenancy.${path}`).join(', ')}. Each one names where tenant ` +
        'data lives, how a request is matched to a tenant, or which server to reach, so there is no ' +
        'safe default. Set them in `config/multitenancy.ts`, and check that any environment ' +
        'variable they read is defined.'
    )
  }

  const knownStrategies = ['subdomain', 'header', 'path', 'domain-or-subdomain', 'request-data']
  if (!knownStrategies.includes(config.resolverStrategy)) {
    throw new Error(
      `multitenancy.resolverStrategy "${config.resolverStrategy}" is not one of ` +
        `${knownStrategies.join(', ')}.`
    )
  }

  if (config.resolverChain) {
    if (!Array.isArray(config.resolverChain) || config.resolverChain.length === 0) {
      throw new Error('multitenancy.resolverChain must be a non-empty array when set.')
    }
  }
}

/**
 * The config gate. Runs FIRST in boot() so every later installer that reads
 * `getConfig()` succeeds and every unsafe config aborts the deploy before any
 * subsystem wires anything:
 *
 *  1. `assertConfigShape` narrows the config and fails fast on the common deploy
 *     mistakes.
 *  2. `assertConfigBounds` range-checks numeric/secret tunables and runs the
 *     fail-CLOSED resolution-safety gate outside a recognized dev/test env.
 *  3. `assertConfigVocabularies` refuses a configured value outside a closed vocabulary,
 *     with the accepted set derived from the vocabulary. It runs in dev and test too,
 *     unconditionally: a posture sol cannot name is a deploy mistake in every environment,
 *     and the bounds gate's dev/test leniency is about safety gates a developer has to be
 *     able to run without, which this is not.
 *  4. `setConfig` commits the immutable module singleton. This is the "setConfig first"
 *     invariant: `getConfig()` throws until this runs.
 *
 * The app is the single authority for which environment we are in: the
 * resolution-safety gate keys on dev/test (fail closed otherwise), and the
 * second-set refusal on production. Both come from `this.app` so neither re-reads
 * NODE_ENV behind the framework's back.
 */
export const foundationWiring: ProviderInstaller = {
  name: 'foundation',

  boot(ctx: InstallerContext): void {
    const config = ctx.app.config.get<MultitenancyConfig>('multitenancy')
    assertConfigShape(config)
    assertConfigBounds(config, { inDevOrTest: ctx.app.inDev || ctx.app.inTest })
    assertConfigVocabularies(config)
    // EGR-07's boot assertion, and it is an ASSERTION rather than a construct, which the invariant
    // says in its own words: what it holds is injectivity over a union assembled at runtime from
    // sol's own closed array and whatever satellites registered. The total `Record` beside that
    // array forces only that every owner HAS a class, so without this a second owner could carry
    // the first one's number and their scopes would share one lock space, which is an
    // over-serialisation nobody can see rather than a refusal. It runs HERE, in the first
    // installer's boot, because a satellite registers during its own `register` or `boot` and the
    // kernel's foundation boots before any of them: a check that ran later would be a check a
    // satellite could pass by registering after it.
    assertAdvisoryOwnersDisjoint()
    setConfig(config, { inProduction: ctx.app.inProduction })
  },
}
