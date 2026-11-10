import { emitIsthmusEvent } from '../isthmus/audit.js'
import { FAILURE_POLICIES } from '../contracts/failure_policy.js'
import type { FailurePolicy } from '../contracts/failure_policy.js'
import type { MultitenancyConfig } from '../types/config.js'

/**
 * Refuse a configured value that is not a member of a closed vocabulary, with the accepted set
 * DERIVED from the vocabulary rather than written down again here.
 *
 * CTR-08'S SEVENTH CONSTRUCT, and the reason it is a construct at all is the one thing this file
 * must not do. The invariant's own words are that config validation "computes its accepted set from
 * the array instead of comparing against two literals, so a value the array does not contain cannot
 * be configured, and a member added to the array is accepted with no second edit to the validator".
 * The second half is the load-bearing one: if this file listed the postures it accepts, then adding
 * a fourth member to `FAILURE_POLICIES` would leave a host unable to configure it while every type
 * in the package said it could, and the two lists would be the two vocabularies over one axis that
 * CTR-08 exists to end. So `ACCEPTED` below is the array, and there is no other spelling of the set
 * anywhere in this module.
 *
 * WHY THIS IS NOT IN `assert_config_bounds.ts`, which is the obvious place and the wrong one. That
 * module range-checks numbers and its three helpers are `atLeast`, `inRange` and the secret-field
 * reader; a posture is not a bound, and folding it in would have meant a fourth helper whose subject
 * is a different kind of wrongness. It also lets `check-config-has-reader.mjs` keep telling the
 * truth: that gate's doctrine is that validating a block is not reading it, so this file joins its
 * `NOT_READERS` beside the three config-bounds modules, and a posture block that loses its last real
 * reader still goes red there rather than being masked by the validator that refuses bad values in
 * it.
 *
 * THE FIELD LIST IS THE ONE THING HERE A MACHINE HOLDS RATHER THAN A READER. `POSTURE_FIELDS` names
 * the config paths typed `FailurePolicy`, and a list of paths is itself a vocabulary that can drift
 * from the interface it describes: a posture field added to `MultitenancyConfig` and forgotten here
 * would typecheck, boot and accept any string at all, which is precisely the absence this invariant
 * is about. Rule 4 of `check-closed-record-keys.mjs` holds the two against each other in both
 * directions, so forgetting is a red gate rather than a silent hole. That rule is beyond what
 * CTR-08's text names, and it is here because nothing else in the repository would hold this list.
 *
 * WHAT IT CANNOT REACH. A host's config file is TypeScript, so the ordinary way to get a bad value
 * past the compiler is a cast or a value read from the environment, and both arrive here as a
 * string. What this does not see is a posture a host computes AFTER boot, because the config is
 * committed once by `setConfig` and this runs before it; there is no such path in this package
 * today, and `config_store.ts` refusing a second set in production is what keeps it that way.
 */

/** The accepted set, which is the vocabulary itself and never a copy of it. */
const ACCEPTED: readonly string[] = FAILURE_POLICIES

/**
 * Every config path whose value is a {@link FailurePolicy}.
 *
 * Each row carries its own reader rather than a dotted string this module then walks, so a path
 * that stops existing on `MultitenancyConfig` is a compile error here instead of an `undefined` the
 * loop quietly skips. The `path` string is for the refusal message and for rule 4 of
 * `check-closed-record-keys.mjs`, which is the only other place that needs to know these are the
 * posture fields.
 */
export const POSTURE_FIELDS: readonly {
  readonly path: string
  readonly read: (config: MultitenancyConfig) => FailurePolicy | undefined
}[] = [
  {
    path: 'resilience.redis.rateLimit',
    read: (config) => config.resilience?.redis?.rateLimit,
  },
]

/**
 * Refuse any configured posture the vocabulary does not contain, at boot, before `setConfig`.
 *
 * Keyed on presence like every check in `assert_config_bounds.ts`: an omitted posture keeps its
 * documented default and is skipped, because every posture field in this package is optional and
 * every default is the safe one. This is the one place CTR-08 refuses anything at runtime, and it
 * fails CLOSED, which is the only defensible answer: a host that asked for a posture sol cannot
 * name has asked for a behaviour nobody has written, and guessing which of the three they meant
 * would be the absence folded into a value all over again.
 */
export function assertConfigVocabularies(config: MultitenancyConfig): void {
  for (const field of POSTURE_FIELDS) {
    const value = field.read(config)
    if (value === undefined) continue
    if (ACCEPTED.includes(value)) continue
    // The same chokepoint the bounds gate uses, because this is the same refusal to an operator:
    // the config gate would not accept a value. No new isthmus id is minted for it, since the id
    // says the gate refused and the metadata says which rule, and inventing a second id would owe
    // `09-isthmus.md` a registry row for one message.
    emitIsthmusEvent('guard.config_bounds', {
      metadata: { path: field.path, rule: `one of ${ACCEPTED.join(', ')}` },
    })
    throw new Error(
      `multitenancy.${field.path} must be one of ${ACCEPTED.join(', ')}, got ${JSON.stringify(value)}.`
    )
  }
}
