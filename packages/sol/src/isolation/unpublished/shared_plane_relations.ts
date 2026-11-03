import type { LucidModel } from '@adonisjs/lucid/types/model'
import type { PlatformGrant } from '../../types/platform_grants.js'
import type { SharedPlaneRelation } from '../shared_plane_relation.js'
import type { PlatformRead } from '../../types/tenant_null.js'
import { planeOf } from '../../models/plane.js'
import { registeredModels } from '../../models/registry.js'
import { sharedPlaneRegistrySeam } from './shared_plane_registry_seam.js'
import {
  relationOf,
  tenantColumnOf,
  tenantNullOf,
  type ReadableModel,
} from './derive_protected_relations.js'

/**
 * ISO-01's registry of shared-plane declarations, which is a different subject from ISO-05's derived
 * set and the correction of 2026-09-16 is what the difference is for.
 *
 * `06-isolation.md`'s ISO-12 was written saying its choke "looks the name up in ISO-05's derived
 * set", and the cross-tenant review's panel refuted that in the block itself. ISO-05's set is
 * filtered twice, to the planes the active driver arms and to those whose `installedBy` migration the
 * host applied, so it is EMPTY on a host that declined the backstop and on a host whose migration has
 * not run yet. The choke reading it would refuse every relation in exactly the posture ISO-09
 * describes as the plane running "on the type, ISO-12's choke filter and the scan alone". ISO-05's set
 * also holds per-tenant relations only, so a `platform`-scoped relation was a case that set never
 * contained while ISO-12's statement promised it an unfiltered builder.
 *
 * So this module is the other subject: every shared-plane relation a registered model declares,
 * per-tenant and platform-scoped alike, before any filter by driver or by applied migration. Two
 * derivations over one registry, each answering its own question, which is the shape that keeps the
 * axis declared once: ISO-05 answers which relations must carry a policy, and this answers which
 * relations exist on the plane at all.
 *
 * IT LIVES IN `unpublished/` AND NOTHING PUBLISHED NAMES ITS TYPE. ISO-12's choke takes a relation
 * NAME and returns a Lucid builder, and ISO-13's renderer takes a model and returns SQL, so neither
 * published signature reaches {@link SharedPlaneRelation}. That is ABI-08's rule satisfied by the
 * shape of the surface rather than by a promise: a published signature naming a declaration no entry
 * publishes is what the golden gate refuses, and there is none here.
 */

/**
 * Who may read this relation from a platform session, or a refusal naming the model.
 *
 * It reads the static the way `tenantNullOf` reads its own and refuses on the same footing, because
 * the two are the same kind of fact with the same three controls behind them: `registerModel`'s
 * constraint asks for it at compile time, so a model reaching here without one was never registered,
 * was written in JavaScript, or was written `static platformRead: PlatformRead` with no initializer,
 * which compiles, emits a declaration with no value and reads `undefined`.
 *
 * THE EXCLUSIVITY IS CHECKED HERE AND NOT ONLY IN THE TYPE, which is the one thing this reader adds
 * over a `typeof` test. `PlatformRead`'s two arms are made mutually exclusive by `never` members, so
 * a declaration carrying both a grant and a denial has no representation in TypeScript; the review's
 * second panel registered one anyway, in JavaScript, and measured what a renderer testing the grant
 * first would do with it, which is to turn a relation its author meant to deny into a read across
 * tenants. So a value carrying both is refused here rather than resolved by the order of two `if`s in
 * the renderer.
 */
export function platformReadOf(model: ReadableModel): PlatformRead {
  const declared = model.platformRead
  if (declared === null || typeof declared !== 'object') {
    throw new Error(
      `Model "${model.name ?? '<anonymous>'}" declares \`scope = 'per-tenant'\` on the shared plane ` +
        `and no legal \`platformRead\`, read back as ${JSON.stringify(declared)}. It is either ` +
        `\`{ grant: '<a platform grant>' }\`, which opens this relation to a platform session ` +
        `holding that grant, or \`{ denied: '<reason>' }\`, which closes it to every session there ` +
        `can be. sol refuses rather than choosing: the two wrong choices here are a relation no ` +
        `operator can ever read and a relation every platform session can.`
    )
  }
  const { grant, denied } = declared as { grant?: unknown; denied?: unknown }
  const hasGrant = typeof grant === 'string' && grant.trim().length > 0
  const hasDenial = typeof denied === 'string' && denied.trim().length > 0
  if (hasGrant && hasDenial) {
    throw new Error(
      `Model "${model.name ?? '<anonymous>'}" declares \`platformRead\` with BOTH a grant ` +
        `(${JSON.stringify(grant)}) and a denial (${JSON.stringify(denied)}). The two arms are ` +
        `exclusive and the type makes them unrepresentable, so this model was not registered ` +
        `through registerModel or was written in JavaScript. sol refuses rather than testing one ` +
        `arm first: a renderer that read the grant first would publish a relation its author meant ` +
        `to deny to every session holding that grant.`
    )
  }
  if (hasGrant) return { grant: grant as PlatformGrant }
  if (hasDenial) return { denied: denied as string }
  throw new Error(
    `Model "${model.name ?? '<anonymous>'}" declares \`platformRead\` carrying neither a grant nor ` +
      `a denial: ${JSON.stringify(declared)}. One of the two is required, and an empty object is ` +
      `the absence this declaration exists to remove.`
  )
}

/**
 * The written reason a `platform`-scoped model gave, or a refusal naming the model.
 *
 * A platform-scoped relation owes a sentence rather than an axis, and the sentence is what
 * api-extractor carries into the golden, so declining to make a relation per-tenant is a reviewable
 * diff instead of an absent line. Read back empty it is a refusal on the same footing as every other
 * static here: the declaration's whole value is that somebody wrote it.
 */
function platformScopeReasonOf(model: ReadableModel): string {
  const reason = model.reason
  if (typeof reason !== 'string' || reason.trim().length === 0) {
    throw new Error(
      `Model "${model.name ?? '<anonymous>'}" declares \`scope = 'platform'\` on the shared plane ` +
        `and no \`reason\`, read back as ${JSON.stringify(reason)}. A platform-scoped relation ` +
        `carries rows that belong to the deployment rather than to a tenant, which is a claim worth ` +
        `one sentence: the sentence is what a reviewer reads in the golden and what tells the next ` +
        `author this was decided rather than forgotten.`
    )
  }
  return reason
}

/**
 * Every shared-plane relation the given models declare, pure and in registration order.
 *
 * It reads the plane through ISO-01's total `planeOf` and never off the static, which is discipline
 * rule 3 and a mutant this repository has watched survive: ISO-01's campaign found that a mutant
 * reading the static raw passed every test, because the ordinary routing path had no witness.
 * `planeOf` is also what refuses the two spellings that compile while reading `undefined`, so a model
 * with a shadowed `static plane` stops this derivation rather than quietly leaving its relation out
 * of the set, which would be a relation the choke refuses and the renderer never writes a policy for.
 */
export function deriveSharedPlaneRelations(
  models: readonly unknown[]
): readonly SharedPlaneRelation[] {
  const out: SharedPlaneRelation[] = []
  for (const candidate of models) {
    const model = candidate as ReadableModel
    if (planeOf(model as unknown as LucidModel) !== 'backoffice') continue
    if (model.scope === 'per-tenant') {
      out.push({
        scope: 'per-tenant',
        relation: relationOf(model),
        tenantColumn: tenantColumnOf(model),
        tenantNull: tenantNullOf(model),
        platformRead: platformReadOf(model),
        model: model.name ?? '<anonymous>',
      })
      continue
    }
    if (model.scope === 'platform') {
      out.push({
        scope: 'platform',
        relation: relationOf(model),
        reason: platformScopeReasonOf(model),
        model: model.name ?? '<anonymous>',
      })
      continue
    }
    // ISO-01's third control, at the one derivation whose subject is the whole plane. A shared-plane
    // model owes an axis and the constraint at `registerModel` is what normally asks for it, so
    // reaching here means the model was never registered or was written in JavaScript. It is a
    // refusal and not a skip for the reason every reader in this cluster refuses: a relation left out
    // of this set is one the choke refuses by name and one the renderer writes no policy for, so the
    // omission would arrive as "sol does not know that table" at a call site far from the model.
    throw new Error(
      `Model "${model.name ?? '<anonymous>'}" declares \`plane = 'backoffice'\` and no legal ` +
        `\`scope\`, read back as ${JSON.stringify(model.scope)}. A shared-plane model declares ` +
        `either \`'per-tenant'\`, with the column that says whose row it is, or \`'platform'\`, ` +
        `with the reason its rows belong to the deployment. One shared schema holds every tenant's ` +
        `rows, so this is the one plane where the question cannot be left unanswered.`
    )
  }
  return out
}

/**
 * The shared-plane relations this process has registered.
 *
 * It reads the registry at call time rather than caching, which costs a loop over the registered
 * models per call and buys the property the choke needs: a satellite that registers a model during
 * its own boot phase is visible to a choke call made after it, and a cache built at sol's boot would
 * answer "no such relation" for every relation registered later. The loop is over the models of one
 * process and the choke is not on a per-row path.
 */
export function sharedPlaneRelations(): readonly SharedPlaneRelation[] {
  // `??` AND NOT A FALSINESS TEST, because an injected empty list and no injection at all are two
  // states: the first asserts that the choke refuses every relation, and a reader that folded it into
  // the second would answer from the process registry and report a pass. See
  // `shared_plane_registry_seam.ts` for why the registry cannot be established in a spec directly.
  return deriveSharedPlaneRelations(sharedPlaneRegistrySeam.models ?? registeredModels())
}

/**
 * The declaration for one relation name, or `undefined` when no registered model declares it.
 *
 * `undefined` is an ordinary answer here and not an R6 conflation, which is worth the sentence
 * because every other reader in this cluster refuses instead. The difference is who is asking: the
 * readers above are handed a model that has already said it is on this plane, so a missing static is
 * an omission. Here the input is a STRING a caller passed, and "no registered model declares that
 * relation" is the legitimate answer the choke turns into its own typed refusal naming the name it
 * was given and the relations it knows.
 */
export function sharedPlaneRelationOf(relation: string): SharedPlaneRelation | undefined {
  return sharedPlaneRelations().find((candidate) => candidate.relation === relation)
}
