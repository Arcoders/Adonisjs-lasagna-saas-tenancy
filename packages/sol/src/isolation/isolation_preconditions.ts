import app from '@adonisjs/core/services/app'
import { Database } from '@adonisjs/lucid/database'
import { getConfig } from '../config.js'
import { getActiveDriver } from './active_driver.js'
import type { ProtectedRelation } from './protected_relation.js'
import { verifyRowScopeBackstop } from './unpublished/verify_row_scope_backstop.js'
import { recordProtectedSet } from './unpublished/protected_set_report.js'
import type { LedgerReader } from './unpublished/derive_protected_relations.js'
import {
  isolationPreconditionSeam,
  type IsolationPreconditionDeps,
} from './unpublished/isolation_precondition_seam.js'

/**
 * What the caller has to do with what the choke found.
 *
 * `warnings` is DATA and not an emission, which is the one shape change `assertIsolationPreconditions`
 * forces on its caller and it is worth a sentence. ISO-06 requires the call to take the derived set as
 * its SOLE argument, so the provider's `warnWhenBooted` sink cannot travel into it, and a function
 * that reached for the logger itself would be guessing at a binding that does not exist yet at this
 * phase. The text stays where ISO-05 wrote it, in `verify_row_scope_backstop.ts`, and the provider
 * forwards each line through the sink it owns.
 *
 * THE BACKSTOP RESULT IS NOT ON IT, and ABI-08 is what decided that rather than taste. The first
 * version of this interface carried the whole `RowScopeBackstopResult`, which is declared in
 * `unpublished/` and is therefore reachable from a published signature while being nameable from no
 * entry of the exports map: the golden gate reported it on this change's first run. The two honest
 * answers were to publish ISO-05's result type or to stop returning it, and the second is the one
 * that is true about the value, because boot never read it except to hand it to
 * `recordProtectedSet`. So the recording moved inside the choke, where ISO-06 says later
 * preconditions belong, and ISO-05's reason for recording rather than re-deriving travels with it.
 */
export interface IsolationPreconditions {
  readonly warnings: readonly string[]
}

async function resolveDeps(): Promise<IsolationPreconditionDeps> {
  const db = await app.container.make(Database)
  const driver = await getActiveDriver()
  return {
    db: db as unknown as LedgerReader,
    config: getConfig(),
    protection: driver.protection,
    catalog: driver.catalog,
    // THE ENVIRONMENT IS A COLLABORATOR AND NOT A SECOND ARGUMENT, for the reason the seam's own
    // docblock gives about every other field here: ISO-06 puts the choke's SOLE argument in
    // `check-rls-probe-choke.mjs`'s subject, so a boot refusal that needs to know which process it
    // is in has to learn it where the config and the driver already come from. Reading it here also
    // keeps the decision drivable without an app, which is the property the backstop verifier was
    // written for and which resolving the container deeper down would have destroyed.
    environment: app.getEnvironment(),
  }
}

/**
 * ISO-06's single choke: every boot-time isolation precondition, asserted over the derived set.
 *
 * WHAT IT REPLACES, AND THE CONDITION IS THE WHOLE DEFECT. The carried provider ran the catalog probe
 * behind `if (choice === 'rowscope-pg' && config.isolation?.rowScopeRls === true)` at
 * `isolation_wiring.ts:87-100`: two gates on facts that have nothing to do with whether a relation
 * needs a policy, one a driver NAME compared at a call site and one an operator's claim that the
 * migration had run. For a `schema-pg` host, which is this package's headline topology, the probe
 * never ran at all, so a host that applied the backoffice backstop and declared per-tenant models on
 * the shared plane had neither half checked. The trigger is now the derived set and the active
 * driver's own declaration, which is what ISO-06's statement asks for.
 *
 * THE ARGUMENT IS PART OF THE CHOKE AND NOT JUST THE CALL'S POSITION. ISO-06's inexpressibility field
 * names two bypasses an earlier version of the block left open and declared closed, because both leave
 * the call unconditional, singular and top-level:
 *
 *     assertIsolationPreconditions(config.isolation.driver === 'rowscope-pg' ? derived : [])
 *     assertIsolationPreconditions(derived.filter(readsTheOldFlag))
 *
 * Each restores the old behaviour exactly. So `check-rls-probe-choke.mjs` reads the sole argument as
 * well as the position, and requires it to be the identifier this module's caller bound to
 * `deriveScopedRelations`'s result, with no call, conditional, member access or spread in between.
 *
 * THE NAME IS PLURAL BECAUSE THE SET OF PRECONDITIONS IS MEANT TO GROW. Today it is ISO-05's third
 * fail state and ISO-08's catalog assertions, reached through the driver's own reader. ISO-15's owner
 * and role reads and ISO-13's dependency reads are wave 4's and land behind this same call, which is
 * the point of a choke: a later precondition is a line in this function rather than a second
 * unconditional statement somebody has to remember to add to the provider.
 *
 * WHAT IT CANNOT FORCE, which ISO-06 states and this docblock will not improve on: a satellite
 * choosing to call the published probe rather than writing a third one. Publication removes the reason
 * to write it and this choke keeps sol honest about its own path, and neither can reach into another
 * repository's source.
 */
export async function assertIsolationPreconditions(
  relations: readonly ProtectedRelation[]
): Promise<IsolationPreconditions> {
  const resolved = isolationPreconditionSeam.deps ?? (await resolveDeps())
  const warnings: string[] = []
  const backstop = await verifyRowScopeBackstop({
    db: resolved.db,
    config: resolved.config,
    protection: resolved.protection,
    catalog: resolved.catalog,
    environment: resolved.environment,
    scoped: relations,
    warn: (message) => warnings.push(message),
  })
  // ISO-05's observability half, recorded here rather than by the caller, and its reason is ISO-05's
  // own: the scrape and the doctor run much later on a different stack, and re-deriving there would
  // let a model registered after boot change a number this boot already refused on. It sits inside
  // the choke because the only thing boot ever did with the result was hand it to this function, and
  // returning a type declared in `unpublished/` from a published signature is what ABI-08 refused.
  recordProtectedSet(backstop)
  return { warnings }
}
