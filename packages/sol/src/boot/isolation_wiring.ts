import { Database } from '@adonisjs/lucid/database'
import { getConfig } from '../config.js'
import { deriveScopedRelations } from '../isolation/unpublished/derive_protected_relations.js'
import { assertIsolationPreconditions } from '../isolation/isolation_preconditions.js'
import {
  registerRelationScopeHooks,
  registerRelationScopeHooksFromRegistry,
} from '../isolation/relation_scope_hooks.js'
import { armLateModelWiring } from '../models/unpublished/late_model_wiring_seam.js'
import { installStatementGate } from '../isolation/unpublished/statement_gate.js'
import {
  armIsolationVerification,
  recordIsolationVerified,
} from '../isolation/unpublished/isolation_verification_gate.js'
import { registeredModels } from '../models/registry.js'
import { assertSolChainModelsRegistered } from '../audit/unpublished/sol_chain_models.js'
import type { MultitenancyConfig } from '../types/config.js'
import TenantAdapter from '../isolation/unpublished/tenant_adapter.js'
import { SOL_BASE_MODELS } from '../models/unpublished/base_models.js'
import { planeOf } from '../models/plane.js'
import { declaredPlane } from '../models/unpublished/isolation_kind.js'
import type { LucidModel } from '@adonisjs/lucid/types/model'
import IsolationDriverRegistry from '../isolation/registry.js'
import { assertConfiguredDriverRegistered } from '../isolation/unpublished/validate_driver_choice.js'
import { BUILT_IN_ISOLATION_DRIVERS } from '../isolation/unpublished/built_in_drivers.js'
import TenantResolverRegistry from '../identity/registry.js'
import WarmPoolService from '../isolation/unpublished/warm_pool_service.js'
import { probePgBouncerAtBoot } from '../isolation/unpublished/pgbouncer_probe.js'
import {
  applyDerivedConnectionCeiling,
  warnOnReinterpretedCeiling,
} from '../isolation/unpublished/derive_connection_ceiling.js'
import type { InstallerContext, ProviderInstaller } from './installer.js'

/**
 * Isolation: the driver registry, the built-in driver registration + posture
 * checks, and the unified adapter that binds the three base models to their
 * routing. Owns adapter construction because its hard dependency is the driver
 * set (the enforced schema/connection selection); the resolver registry is a soft
 * dependency it reads lazily per query and only needs the registry OBJECT (present
 * at register), so there is no boot-order coupling to ResolutionWiring.
 */
export const isolationWiring: ProviderInstaller = {
  name: 'isolation',

  register(ctx: InstallerContext): void {
    ctx.app.container.singleton(IsolationDriverRegistry, () => new IsolationDriverRegistry())
    // F2 — the connection warm pool is a stateless, container-resolved service so
    // it can be resolved from ready() (and from a test) rather than new-ed ad hoc.
    ctx.app.container.singleton(WarmPoolService, () => new WarmPoolService())
  },

  async boot(ctx: InstallerContext): Promise<void> {
    const { app } = ctx
    const config = app.config.get<MultitenancyConfig>('multitenancy')

    // THIS USED TO NAME THREE CLASSES AND THERE WERE FOUR, which is the defect ISO-02 found here and
    // the reason the assignment is a loop. ISO-01 added `TenantBackofficeModel` and this block kept
    // reassigning the two older base classes, so a host that configured any `backofficeConnectionName`
    // other than the shipped default had every model extending the new class resolve a connection
    // Lucid does not have. `unpublished/base_models.ts` carries the list and the spec that closes it
    // against `src/models/`; what is derived HERE is which connection each one gets, out of
    // `planeOf`, total over the three planes, so a class on a plane nobody mapped is a refusal rather
    // than a class that silently keeps whatever Lucid gave it. The tenant plane is assigned nothing on
    // purpose: the driver names a connection per tenant and the adapter asks it per query.
    // AND EVERY REGISTERED MODEL, not just the four base classes, which is finding 15 of the round
    // of 2026-11-04. A model written the way `06-isolation.md` names as the DEFAULT,
    // `compose(Schema, TenantPlane)`, extends no sol base class: its prototype chain runs to Lucid's
    // `BaseModel`, so neither of these two loops reached it. Such a model kept Lucid's own adapter
    // and no connection, so Lucid routed it to the host's PRIMARY connection with no refusal, no
    // schema qualification, no SCP-04 compare and no SCP-05 check. Measured by running both loops
    // with sentinel values and reading the statics back off every registered fixture.
    //
    // The base classes stay in the subject because a host model that EXTENDS one inherits the static
    // through the prototype chain, and the registry covers the composed form and anything else a
    // host registers. A class in both gets the same value twice, which is why the set is deduped
    // rather than guarded: assigning the right value twice is not a state worth a branch.
    //
    // `planeOf` is total and throws on a model that declares no plane, which is ISO-01's refusal and
    // is correct here: `registerModel`'s constraint already required the declaration, so a
    // registered model without one is a model that reached the registry by a cast.
    for (const model of new Set([...SOL_BASE_MODELS, ...registeredModels()])) {
      const plane = planeOf(model as unknown as LucidModel)
      // THE CAST IS FOR THE REGISTRY'S TYPE AND NOT FOR THE VALUE. A registered model is typed
      // `LucidBaseModelClass & PlaneDeclaredModel`, which carries the declarations sol requires and
      // not Lucid's own statics, while `SOL_BASE_MODELS` carries both. Every member of this set is a
      // Lucid model class at runtime, so `connection` is there on all of them; what differs is which
      // type says so, and widening the registry's type to say it would make the registry claim
      // something ISO-01's constraint deliberately does not ask of a model.
      const target = model as unknown as { connection?: string }
      if (plane === 'backoffice') target.connection = config.backofficeConnectionName
      else if (plane === 'central') target.connection = config.centralConnectionName
    }

    const db = await app.container.make(Database)
    const drivers = await app.container.make(IsolationDriverRegistry)

    // Register the configured isolation driver into the registry made above.
    // The adapter reads the registry lazily on each query, so registering the
    // driver before the adapter is wired below is a convenience rather than a
    // requirement: the load-bearing constraints are that the driver is
    // registered before start()'s assertConfiguredDriverRegistered and before
    // the first tenant query. Built-in construction is a data-driven lookup
    // (BUILT_IN_ISOLATION_DRIVERS): a custom `choice` misses the map and is left
    // for the host to register in its own boot() (start() then verifies it).
    const choice = config.isolation?.driver ?? 'schema-pg'
    const buildDriver = BUILT_IN_ISOLATION_DRIVERS[choice]
    if (buildDriver && !drivers.has(choice)) {
      drivers.register(buildDriver(config), { activate: true })
    }
    // ISO-05 IS HERE, AND WHAT IT REPLACED WAS TWO CONDITIONS ON FACTS THAT DID NOT BEAR ON THE
    // QUESTION. Until this commit the probe ran behind `choice === 'rowscope-pg' &&
    // config.isolation.rowScopeRls === true`: a driver NAME compared at a call site, and an
    // operator's claim that the migration had run. For a `schema-pg` host, which is this package's
    // headline topology, that means the probe NEVER ran, so a host that applied the backoffice
    // backstop and declared per-tenant models on the shared plane had neither half checked. And the
    // subject was `isolation.rowScopeTables`, a hand-written list that nothing compared against the
    // models, so the decision that got skipped was adding a name for the relation added in a hurry.
    //
    // The trigger is now the derivation itself and the active driver's own `protection`, which is
    // what ISO-05's statement asks for, and the call is UNCONDITIONAL so that ISO-06 publishes a
    // name and adds `check-rls-probe-choke.mjs` rather than having to unwind a condition written
    // here. `verifyRowScopeBackstop` no-ops when the derived set is empty, which under
    // `sqlite-memory` it always is, because that driver answers `none` for all three planes.
    //
    // IT RUNS IN `ready` AND NOT HERE, which is finding 11 of the round of 2026-11-06 and the worst
    // thing this file has done. See the block in `ready` below for the measurement and for what the
    // move costs; the short version is that this phase cannot see a single one of the host's models,
    // so the subject of the whole verification was sol's own two chain relations and nothing else.
    // ISO-06'S CHOKE, AND IT IS ONE STATEMENT WITH ONE ARGUMENT BY DESIGN. Everything the boot
    // asserts about isolation goes through here, so a later precondition is a line inside the choke
    // rather than a second unconditional statement somebody has to remember to add here. The
    // argument is part of the subject `check-rls-probe-choke.mjs` reads: moving a gate INTO it,
    // `assertIsolationPreconditions(choice === 'rowscope-pg' ? protectedRelations : [])`, leaves the
    // call unconditional, singular and top-level while restoring the exact behaviour this invariant
    // replaced, so the scan requires the argument to be the identifier bound above.
    // ISO-12'S RELATION HOOKS, REGISTERED FROM THE REGISTRY AND BEFORE THE PRECONDITIONS. Before,
    // because a precondition can refuse the boot and a model that reached its first query with no
    // hook is the state the hooks exist to prevent: on a host that sets the backoffice flag the boot
    // continues past a plane with no engine wall, and there the hook is the only filter a `preload`
    // onto a per-tenant child ever meets. Registered from the REGISTRY rather than from a base class
    // because there are four authoring shapes on this plane and a fifth is one mixin away, so one
    // derivation covers every model that registered and a model that registered with no hook has no
    // spelling.
    // THROUGH THE ZERO-ARGUMENT FORM, changed 2026-11-05, and the change is the whole repair of
    // finding 6 of the round of 2026-11-04. This line read
    // `registerRelationScopeHooks(registeredModels())`, and replacing it with
    // `void registerRelationScopeHooks` left 22 guards green, the typecheck green and the suite at
    // its exact floor of five while every per-tenant shared-plane model lost its `before:find`,
    // `before:fetch` and `before:paginate` filters. The function had a spec; this call site had
    // none, which is `00-foundation.md`'s "a guard nobody has watched fail" one level up: the thing
    // nobody watched was not the filter but the fact that anything installs it.
    //
    // The wrapper takes NO ARGUMENTS, which is what makes it checkable rather than merely tidier.
    // `relation_scope_hooks.ts` has declared it as "Boot's call" since ISO-12 landed and boot did
    // not use it. With an argument list there was somewhere to narrow the subject;
    // `registerRelationScopeHooksFromRegistry()` has no argument for a gate to hide in, so rule 8 of
    // `check-rls-probe-choke.mjs` can require exactly one unconditional top-level call of it with
    // zero arguments, and `base_models.spec.ts` witnesses the call rather than the function by
    // asserting that a model registered before boot comes back already hooked.
    // SCP-04'S AND SCP-05'S PER-STATEMENT CHECKS, INSTALLED ON LUCID'S PROTOTYPE ONCE. Findings 7
    // and 8 of the round of 2026-11-04: both checks used to be wrapped onto the builder the adapter
    // returned, which covered only the builders the adapter created, so a relation's own builder, a
    // `preload`'s second statement and a `clone` all reached the engine unchecked, and a
    // `useTransaction` swapped the client after the compare had already run. `statement_gate.ts`
    // carries why a prototype beats Lucid's own hooks here, which is a measurement rather than a
    // preference: every hook site is guarded by `isFetchCall`, so a bulk `update()` and a `.pojo()`
    // read fire none, and moving to hooks would have opened a write hole while closing a read one.
    //
    // Installed here and not in the adapter's constructor because the adapter owns both checks, so
    // importing the gate from it would be a cycle. Idempotent, because a process that boots the
    // provider twice must not pay two ledger round trips per statement.
    installStatementGate(drivers)
    registerRelationScopeHooksFromRegistry()

    // F1 observable boot warning, REWRITTEN IN WAVE 3 BECAUSE IT DESCRIBED A FAILURE THAT NO LONGER
    // HAPPENS AND NEVER DESCRIBED THE ONE THAT DID. Ledger row F89 traced the real path: with the
    // ceiling below the cap, eviction compared the pool's size to `cap` alone, so it never ran, and
    // the pool grew one connection per admit instead of refusing anything. This text said the
    // opposite, that requests would be refused while evictable connections stayed open. Eviction
    // now reclaims against whichever threshold binds, so a ceiling below the cap is a COHERENT
    // configuration in which the ceiling wins and `maxTenantConnections` is simply unreachable.
    // That is worth saying out loud, because a host that set a cap of 50 and a ceiling of 10 did
    // not mean its cap to be 10. Deferred to app.booted for the logger, like the rowscope hint
    // above. The ceiling is the PROCESS's, so this warning no longer reads as being about the
    // tenant pool alone.
    if (choice === 'schema-pg' || choice === 'database-pg') {
      // THE CEILING IS DERIVED HERE, which is `AUDIT-2026-09-14.md` section K's one structural ask
      // and the half of the wave-3 pool item that F88 and F89 left. It runs in `boot` and is
      // awaited, so no connection is ever admitted against an underived ceiling, and only for the
      // two drivers that own a per-tenant pool: `rowscope-pg` shares one connection and
      // `sqlite-memory` has no server, so neither has anything to divide. A configuration that
      // cannot fit throws out of here and the boot stops; a server that cannot be asked only warns,
      // through the same `app.booted` sink as the hints below, because the logger binding does not
      // exist yet at this point.
      await applyDerivedConnectionCeiling({
        db,
        config: getConfig(),
        warn: (message) => ctx.warnWhenBooted((logger) => logger.warn(message)),
      })

      // FINDING 19 OF THE ROUND OF 2026-11-04, and this REPLACES a narrower warning rather than
      // joining it. The check here was `ceiling < maxTenantConnections`, which misses the host the
      // finding is about: an operator who followed the old docblock and set the ceiling as HEADROOM
      // above the cap is above that comparison and still cannot reach the cap, because F88 changed
      // what the field bounds from the tenant pool alone to three plus every registered pool. Such a
      // node serves a fraction of the tenants it used to and the symptom is a 503 while the pool sits
      // below half its configured cap. `warnOnReinterpretedCeiling` compares against the whole
      // appetite, so it catches that host and says both readings out loud; keeping the old comparison
      // beside it would be the same question asked twice with two answers.
      warnOnReinterpretedCeiling(getConfig(), (message) =>
        ctx.warnWhenBooted((logger) => logger.warn(message))
      )
    }

    // One unified adapter for every base model sol ships. It routes by each model's declarative
    // `static plane`, read through ISO-01's total `planeOf`, rather than by which adapter subclass
    // was attached, so the base classes are thin shims that write the declaration. Its
    // resolver-registry dependency is the singleton OBJECT (present since register()), consumed
    // lazily per query, so constructing it here, before ResolutionWiring seeds the chain, is safe.
    //
    // THE SAME OMISSION AS THE CONNECTIONS ABOVE AND A WORSE ONE, which is why this is a loop too.
    // Three classes were named and there were four: `TenantBackofficeModel` arrived with ISO-01 and
    // got neither assignment, so a model extending it kept Lucid's default adapter. Its queries were
    // never schema-qualified to `backofficeSchemaName`, SCP-04's explicit-client compare never ran on
    // them, and SCP-05's per-statement session check never ran either. ISO-02's `forTenant` hands its
    // client through `options.client`, which is exactly the branch that compare lives in, so the
    // invariant's only entry would have shipped with none of its runtime half.
    const resolvers = await app.container.make(TenantResolverRegistry)
    const unifiedAdapter = new TenantAdapter(db, drivers, resolvers)
    // THE SAME SUBJECT AS THE CONNECTION LOOP, for the same reason: finding 15 is that a composed
    // model got neither assignment, and an adapter is the worse half to miss. Without sol's adapter
    // a model keeps Lucid's, which routes by connection alone, so every control this package installs
    // at the adapter is absent for that model: the schema qualification, SCP-04's compare and
    // SCP-05's per-statement check all live there.
    for (const model of new Set([...SOL_BASE_MODELS, ...registeredModels()])) {
      // The same cast and the same reason as the connection loop above.
      ;(model as unknown as { $adapter?: unknown }).$adapter = unifiedAdapter
    }

    // AND THE SAME WIRING FOR WHATEVER REGISTERS LATER, which is finding 20 of the consolidated
    // round of 2026-11-05. Both loops above are a SNAPSHOT: nothing re-runs them, and
    // `app.start()` warms up the preload files only after `app.boot()` has finished, so no import
    // order a host can choose puts its models in this registry first. A model imported from
    // `start/models.ts` is as late as one imported lazily by a controller, and without this it keeps
    // Lucid's own adapter and queries the host's default connection with no tenant schema.
    //
    // It is armed with a FUNCTION and after the loops, both deliberately. A function, so the
    // knowledge of which plane gets which connection stays here, in the one place that already had
    // it, instead of becoming a second answer in the seam. After the loops, so the two sets do not
    // overlap and nothing is wired twice.
    armLateModelWiring((model) => {
      const target = model as unknown as { connection?: string; $adapter?: unknown }
      // THE ADAPTER IS ASSIGNED FIRST AND UNCONDITIONALLY, which is finding 9 of the round of
      // 2026-11-06 and the ordering is the repair. This closure began with
      // `planeOf(model)`, which is TOTAL and throws `PlaneUndeclaredError` on its fourth arm, and it
      // runs from `registerModel` during module evaluation of the host's own model file. So a model
      // carrying either of the two spellings ISO-01 says the compiler accepts (`static plane: Plane`
      // with no initializer, `declare static plane: Plane`) stopped being a refusal at its first
      // query and became an import failure of the host's model with sol's stack in it: a host that
      // served every route before the upgrade did not finish `app.start()` after it.
      // `late_model_wiring_seam.ts` promises in those words that this never throws, and named
      // `planeOf`'s first-query refusal as the reason it need not.
      //
      // Assigning the adapter is what KEEPS that refusal reachable, so it is not a consolation: sol's
      // adapter calls `planeOf` on every routing, so the undeclared model is refused by name at its
      // first query, which is where ISO-01's fail posture puts it and where `planeOf`'s own docblock
      // says it is. Leaving the adapter off instead would hand the model Lucid's, which routes by
      // connection alone and would query the host's default connection with no tenant schema, in
      // silence. That is finding 20's defect, and refusing to wire would have restored it.
      target.$adapter = unifiedAdapter
      // `declaredPlane` and not `planeOf`, for the reason above: this reader answers `undefined`
      // where the total one throws. There is nothing further to wire for a model with no plane, and
      // nothing is hidden by returning: `check-model-declarations.mjs` holds the source, and the
      // first query refuses by name.
      const plane = declaredPlane(model as unknown as LucidModel)
      if (plane === undefined) return
      if (plane === 'backoffice') target.connection = config.backofficeConnectionName
      else if (plane === 'central') target.connection = config.centralConnectionName
      // ISO-12's filters come from the same registry read, so a late model owes them too. The
      // registration is idempotent by its own `WeakSet`, which its spec pins, so offering a model
      // that boot already hooked costs nothing. It is below the `undefined` return because it calls
      // `planeOf` itself, on purpose and documented there: an unhooked per-tenant relation is a
      // refusal for that loop, and a model with no plane is never on the backoffice plane anyway, so
      // nothing is skipped but the throw.
      registerRelationScopeHooks([model as unknown as LucidModel])
    })
  },

  async start(ctx: InstallerContext): Promise<void> {
    const config = ctx.app.config.get<MultitenancyConfig>('multitenancy')

    // THE VERIFICATION IS ARMED HERE BECAUSE THIS IS THE LAST PHASE THAT PRECEDES THE LISTEN, and
    // closing the residual `ready` window is what it buys. `app.start(cb)` runs
    // `providersManager.start()` inside `warmUp()`, then `cb()`, which listens, and only then
    // `providersManager.ready()`, so a request can arrive before the phase that verifies anything.
    // Armed, every path that resolves a tenant connection waits for that verification instead of
    // reading a relation nobody checked. See `isolation_verification_gate.ts` for the measurement,
    // for the price the wait costs and for the one configuration the gate does not cover.
    //
    // IT IS THE FIRST STATEMENT OF THE PHASE, before the driver assertion below, so the invariant is
    // "if this phase ran at all, the gate is armed" rather than "if this phase ran to completion".
    // A refusal below leaves the gate pending, which the provider's own refusal path closes.
    armIsolationVerification()

    // Every provider's boot() has run by now, so a custom driver registered
    // by the host is visible. A typo'd built-in name compiles (the choice
    // type is open for custom drivers), so catch it here, at boot, instead of
    // letting the first tenant query fail with a generic "no active driver".
    const drivers = await ctx.app.container.make(IsolationDriverRegistry)
    assertConfiguredDriverRegistered(drivers, config.isolation?.driver ?? 'schema-pg')
  },

  async ready(ctx: InstallerContext): Promise<void> {
    const config = ctx.app.config.get<MultitenancyConfig>('multitenancy')
    const iso = config.isolation

    // ISO-05 AND ISO-06 VERIFY THE COMPLETE MODEL REGISTRY, AND THIS PHASE IS THE FIRST ONE THAT
    // HAS IT. Finding 11 of the round of 2026-11-06, and it is the same lifecycle fact finding 20 of
    // the round before it established, applied to the one subject nobody re-checked.
    //
    // WHAT WAS WRONG, MEASURED IN THE INSTALLED FRAMEWORK. `deriveScopedRelations(registeredModels())`
    // used to run in `boot`, and a model reaches the registry when its module is first imported.
    // `@adonisjs/application`'s `warmUp()` is `providersManager.start()`, then the `starting` hooks,
    // then the preload imports; `app.start(cb)` awaits `warmUp()`, then `cb()`, then
    // `providersManager.ready()`. So every host model registers after provider `boot` AND after
    // provider `start`, and there is no import order a host can choose that changes it. The subject
    // of the verification on every host was therefore sol's own `tenant_audit_logs` and
    // `worm_ledger` and never one relation of the host's: a host whose `invoices` declares the
    // shared plane per-tenant got no policy check, no refusal and no warning, and the boot it passed
    // said ISO-06 had verified it. That is this bundle's R4 in the place it can least afford one, a
    // security verification whose subject was empty, reported as green.
    //
    // THE PRICE OF THE MOVE, IN THE WORDS `00-foundation.md` ASKS FOR, because it is real and it is
    // not nothing. `providersManager.ready()` runs AFTER `app.start`'s callback, which is what starts
    // the HTTP server listening, so the refusal no longer lands before the request macro the way
    // ISO-06's fail posture says it does. A request arriving between the listen and this await USED
    // TO meet an unverified relation, which is the residual window section F of the record of
    // 2026-11-07 declared open; it is closed now, and the paragraph below says by what and at what
    // price. What the move itself buys is the difference between a verification with the wrong
    // subject and one with the right one, which is not a trade between two risks.
    //
    // BOTH NUMBERS IN THE SENTENCE THAT USED TO SIT HERE WERE WRONG, which is roots 1 and 16 of the
    // round of 2026-11-07, and the corrected version is worth more than the claim was.
    //
    // It said the window is "milliseconds on a cold process". It is at least FOUR serial database
    // round trips before this block can refuse: `readAppliedMigrations` is two, `probeRlsCatalog`
    // sends `CATALOG_SQL` and `HELD_ROLES_SQL`, and `probePlaneFunctions`, `probeTenantKeys` and
    // `probeRuntimeRoleShape` follow. Each is bounded by knex's `DEFAULT_ACQUIRE_TIMEOUT` of 60000,
    // which sol's stubs do not lower, and `readAppliedMigrations` deliberately throws on a failed
    // read rather than defaulting. `applyDerivedConnectionCeiling` stays in `boot` and only warns,
    // so a database that is slow or briefly away does NOT stop the boot: the window is widest on
    // exactly the hosts that reach it.
    //
    // And it said "the refusal still takes the process down, since a throw here rejects
    // `app.start()`". A throw rejects it into the starter kit's `process.exitCode = 1` catch, and
    // setting `exitCode` does not exit while a listening socket holds the event loop open. Two
    // lenses reproduced a process that kept answering requests, reported `isReady: false`, and had
    // run only the installers up to this one. `sol_provider.ts`'s `ready()` now closes the server
    // and ends the process itself; `stopServingAfterBootRefusal` carries that measurement.
    //
    // THE STRONGER SHAPE IS TAKEN NOW, and it is the one the record named: the verification is armed
    // in `start`, which is the last phase before the listen, and every path that resolves a tenant
    // connection waits on it. That closes the window completely, because no tenant data can be read
    // before a tenant connection is resolved. What it costs is that the first connection of a cold
    // process can wait for the four round trips above instead of proceeding, which is a request held
    // for the length of a boot verification rather than one served against an unverified relation.
    // `isolation_verification_gate.ts` carries both halves, including the one configuration it does
    // not cover, and `recordIsolationVerified` below is what opens it.
    //
    // It stays ONE call with the derivation's identifier as its only argument, which is what
    // `check-rls-probe-choke.mjs` reads; that gate's `HOST_METHOD` moves with this block, and its
    // rule-2 message carried boot's premise in prose, so it is corrected there too.
    const drivers = await ctx.app.container.make(IsolationDriverRegistry)
    // SOL'S OWN TWO RELATIONS, CHECKED INTO THE REGISTRY BEFORE ANYTHING READS IT. The derivation
    // below answers from `registeredModels()`, and until 2026-11-05 it answered ZERO on every host,
    // because `tenant_audit_logs` declared no axis and `worm_ledger` had no declaration at all. That
    // is finding 3 of the round of 2026-11-04 and it refused every bare install. The two are
    // registered by their own module bodies now, which makes them a function of this process's module
    // graph, so this reads the registry rather than trusting the graph. See `sol_chain_models.ts` for
    // why the edge is a value and not a side-effect import.
    assertSolChainModelsRegistered()
    const protectedRelations = deriveScopedRelations(
      registeredModels(),
      drivers.active().protection,
      config.isolation?.rowScopeColumn ?? 'tenant_id'
    )
    const preconditions = await assertIsolationPreconditions(protectedRelations)
    // THE GATE OPENS HERE AND NOWHERE ELSE: the choke returned, so the relations this process will
    // serve are verified. It is a statement AFTER the choke's call and never a wrapper around it,
    // because `check-rls-probe-choke.mjs`'s rule 2 requires that call to sit at the top level of this
    // method inside no try, loop or conditional. The refusal half is not here for the same reason: it
    // is the provider's, in `stopServingAfterBootRefusal`, one layer out from this call.
    recordIsolationVerified()
    // The warnings come back as DATA because the choke takes one argument, so the sink the provider
    // owns cannot travel into it. ISO-05 wrote the text and it has not moved. ISO-05's recording of
    // the protected set moved INTO the choke on this change, because the result type it reads is
    // declared in `unpublished/` and ABI-08 refuses an unpublished type reachable from a published
    // signature; the choke's own docblock carries that.
    for (const message of preconditions.warnings) {
      ctx.warnWhenBooted((logger) => logger.warn(message))
    }

    // F3 — probe for a PgBouncer front once the DB is up. Fail-closed: the probe
    // logs its finding and never raises a cap or breaks boot.
    if (iso?.pgBouncer && iso.pgBouncer.mode !== 'off') {
      void ctx.app.booted(async () => {
        try {
          await probePgBouncerAtBoot()
        } catch {
          // A detection probe must never fail app startup; the probe already
          // logs and degrades internally, this only guards a pathological throw.
        }
      })
    }

    // F2 — warm the operator-declared hot tenants once the app is fully booted, so
    // warming never blocks boot and the container logger exists. WarmPoolService
    // fails closed per tenant, so nothing here can break startup.
    if (iso?.warmPool?.enabled) {
      void ctx.app.booted(async () => {
        try {
          const warmPool = await ctx.app.container.make(WarmPoolService)
          await warmPool.warmAll()
        } catch {
          // WarmPoolService.warmAll never throws; this only guards a pathological
          // container.make failure so warming can never take boot down.
        }
      })
    }
  },
}
