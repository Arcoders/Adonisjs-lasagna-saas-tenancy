import { assertNever } from '../sdk/assert_never.js'
import CapabilityAbsentException from './capability_absent_exception.js'
import type { FailurePolicy } from '../contracts/failure_policy.js'
import type { LasagnaCapabilities } from './capabilities.js'

/**
 * BND-03 and MTR-05: a consumer declares which capability it needs and what its absence means.
 *
 * ## WHERE THE FIELD LIVES, AND THE CIRCULARITY THAT DECIDED IT
 *
 * BND-03's mechanism reads "every capability sol declares carries a `whenAbsent` field", and the
 * obvious home for it is {@link CapabilityProvision}, beside `sensitive` and `contractVersion`.
 * That home does not work and the reason is worth a paragraph, because it is the same mistake
 * `DECISION-2026-09-18-mint-and-read.md` declined a whole construct for: a provision is the
 * PROVIDER's declaration, so if the capability is absent there is no provision, and a refusal
 * whose posture is read off the thing that is missing has no non-circular fact to read.
 *
 * So the posture belongs to a declaration that exists whether or not a provider does. Sol owns the
 * contract, so sol owns what its absence means, and the declaration is a constant in the entry that
 * publishes the contract. `/metering` declares the metering rail's, which is MTR-05's `fail-closed`.
 *
 * ## Why a consumer cannot do this itself
 *
 * `CapabilityRegistry` lives in `src/plugin/unpublished/` and no entry publishes it, so before this
 * module there was no door at all: a satellite could PROVIDE a capability through `definePlugin`
 * and had no way to CONSUME one. Measured on 2026-11-11, which is why the AI satellite resolved the
 * quota engine from the container by its class, importing `@adonisjs-lasagna/quotas` directly. That
 * works and it is not a capability: it makes the engine's package a hard import of the consumer,
 * which is the second kernel `02-boundary.md` refuses, one layer down.
 */

/**
 * A capability a consumer requires, and the posture for its absence.
 *
 * `K` is keyed on {@link LasagnaCapabilities}, so a requirement cannot name a capability the
 * registry has no type for, and `requireCapability` answers that capability's own type with
 * no assertion anywhere in the path.
 */
export interface CapabilityRequirement<K extends keyof LasagnaCapabilities & string> {
  /** The registry key, which is the same string a provider passes to `defineCapability`. */
  readonly name: K
  /**
   * What an absence means, from CTR-08's closed vocabulary.
   *
   * `fail-closed` refuses the work with {@link CapabilityAbsentException}. `fail-open` answers
   * `undefined` and lets the caller carry on without whatever the capability was for.
   * `fail-open-announced` does the same and tells the operator, because some degradations must not
   * be silenceable.
   */
  readonly whenAbsent: FailurePolicy
}

/**
 * Resolve a required capability, applying the posture its requirement declares.
 *
 * ## THE POSTURE DECIDES THE RETURN TYPE, which is the half worth getting right
 *
 * Under `fail-closed` the call either answers the api or throws, so the overload for that posture
 * answers the capability's own type with no `undefined` in it and the caller writes no null check.
 * One signature for both would have made every fail-closed call site carry a branch that cannot be
 * taken, and a branch that cannot be taken is where a reader stops believing the type: within a
 * release somebody would have filled it in with a fallback, which is the posture configured away
 * at the one site it was supposed to hold.
 *
 * The open postures keep the `undefined`, because there it is the answer the caller asked for. A
 * requirement whose `whenAbsent` is a `FailurePolicy` rather than a literal also lands on the
 * second overload, which is correct: a posture nobody can read at compile time cannot be relied on
 * at compile time either.
 *
 * ## Every import here is lazy and that is a property rather than a style
 *
 * The container and the registry are reached with `await import()` inside the call, so this module
 * loads in a process with no application booted. `/plugin` is an entry a host imports to write a
 * plugin, and a top-level `app.booted` in its graph is EGR-06's class: it is what made sol's
 * `/observability` entry unimportable in a bare process until the AI carry of 2026-11-11 found it
 * by dying while collecting specs.
 */
export async function requireCapability<K extends keyof LasagnaCapabilities & string>(
  requirement: CapabilityRequirement<K> & { readonly whenAbsent: 'fail-closed' }
): Promise<LasagnaCapabilities[K]>
export async function requireCapability<K extends keyof LasagnaCapabilities & string>(
  requirement: CapabilityRequirement<K>
): Promise<LasagnaCapabilities[K] | undefined>
export async function requireCapability<K extends keyof LasagnaCapabilities & string>(
  requirement: CapabilityRequirement<K>
): Promise<LasagnaCapabilities[K] | undefined> {
  const found = await lookUp(requirement.name)
  if (found.kind === 'provided') return found.api

  switch (requirement.whenAbsent) {
    case 'fail-closed':
      throw new CapabilityAbsentException(
        `${found.because}, and this consumer declared fail-closed for the absence of the ` +
          `"${requirement.name}" capability, so the work is refused rather than done unmetered.`
      )
    case 'fail-open':
      return undefined
    case 'fail-open-announced':
      await announce(requirement.name, requirement.whenAbsent)
      return undefined
    default:
      return assertNever(requirement.whenAbsent, 'capability absence posture')
  }
}

/**
 * Ask the registry for a capability, and answer WHY it is not there when it is not.
 *
 * ## The two absences are two reasons and one posture, and both halves of that matter
 *
 * A host that did not install the provider, and a caller reaching this function where no
 * application exists, are different mistakes: the first is an `npm i` and the second is a bug. The
 * POSTURE is the same for both, because the question this function answers is "can I have the api
 * right now" and both answers are no, and that is what lets the posture be the only decision. What
 * must not be the same is the message, so `because` carries the reason into the refusal and an
 * operator is never sent to install a package over a wiring bug.
 *
 * ## It used to throw a TypeError here and that was a real defect
 *
 * `@adonisjs/core/services/app` resolves to `undefined` in a process where no application has been
 * created, so `app.container` threw a `TypeError` before the posture was reached: a caller that
 * had declared `fail-closed` got an untyped crash instead of {@link CapabilityAbsentException},
 * and a caller that had declared `fail-open` got a crash instead of carrying on. Measured on
 * 2026-11-11 by running the built module in a bare process, which is also the only tier sol has,
 * so the posture had no witness at all until this function stopped assuming an application.
 */
async function lookUp<K extends keyof LasagnaCapabilities & string>(
  name: K
): Promise<
  { kind: 'provided'; api: LasagnaCapabilities[K] } | { kind: 'absent'; because: string }
> {
  let app
  try {
    app = (await import('@adonisjs/core/services/app')).default
  } catch {
    return { kind: 'absent', because: 'the application service could not be loaded' }
  }
  if (app === undefined || app === null) {
    return { kind: 'absent', because: 'no application is running, so there is no registry to ask' }
  }

  const { default: CapabilityRegistry } = await import('./unpublished/capability_registry.js')
  const registry = await app.container.make(CapabilityRegistry)
  const api = registry.consume(name)
  if (api !== undefined) return { kind: 'provided', api }
  return { kind: 'absent', because: `no plugin provides the "${name}" capability` }
}

/**
 * Tell the operator that a capability is missing and the work went ahead anyway.
 *
 * It reuses `dependency.degraded`, which is already a member of `SOL_EVENT_CHANNELS`, rather than
 * minting a channel: a capability nobody provides IS a dependency that is unavailable, and
 * `09-isthmus.md`'s own gate says it cannot tell a real event row from a fabricated one, so adding
 * a name to that taxonomy is a decision for the document and not a side effect of this function.
 *
 * It is best-effort and swallows its own failure, for the reason every emitter in this package
 * does: observability that can break the request it describes is worse than observability that
 * occasionally misses one.
 */
async function announce(name: string, policy: FailurePolicy): Promise<void> {
  try {
    const { tracer } = await import('../observability/tracer.js')
    tracer.publishEvent('dependency.degraded', {
      'dependency.name': `capability:${name}`,
      'dependency.operation': 'capability.resolve',
      'dependency.policy': policy,
    })
  } catch {
    /* an announcement that cannot be made must not fail the work it describes */
  }
}
