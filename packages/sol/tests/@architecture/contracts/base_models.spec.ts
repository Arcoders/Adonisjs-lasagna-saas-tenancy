import { test } from '@japa/runner'
import { readFileSync, readdirSync } from 'node:fs'
import { BaseModel } from '@adonisjs/lucid/orm'
import type { LucidModel } from '@adonisjs/lucid/types/model'
import { isolationWiring } from '../../../src/boot/isolation_wiring.js'
import { setConfig } from '../../../src/config.js'
import { __resetConfigForTests } from '../../../src/testing/config_reset.js'
import { SOL_BASE_MODELS } from '../../../src/models/unpublished/base_models.js'
import { planeOf } from '../../../src/models/plane.js'
import { ISOLATION_PLANES } from '../../../src/types/isolation_kind.js'
import type { MultitenancyConfig } from '../../../src/types/config.js'
import { __setIsolationPreconditionDepsForTests } from '../../../src/isolation/unpublished/isolation_precondition_seam.js'
import { SQLITE_NO_CATALOG } from '../../../src/isolation/engine_catalog.js'
import SqliteMemoryDriver from '../../../src/isolation/unpublished/sqlite_memory_driver.js'
import {
  protectedSetReport,
  __resetProtectedSetForTests,
} from '../../../src/isolation/unpublished/protected_set_report.js'
import {
  modelRegistry,
  __resetModelRegistryForTests,
  __solOwnedModelsForTests,
} from '../../../src/models/unpublished/model_registry_seam.js'
import { registerModel } from '../../../src/models/registry.js'
import { TenantBackofficeModel } from '../../../src/models/tenant_backoffice_model.js'
import { registerRelationScopeHooks } from '../../../src/isolation/relation_scope_hooks.js'
import { __statementGateInstalled } from '../../../src/isolation/unpublished/statement_gate.js'
import { __resetLateModelWiringForTests } from '../../../src/models/unpublished/late_model_wiring_seam.js'
import {
  __resetIsolationVerificationForTests,
  isolationVerificationState,
} from '../../../src/isolation/unpublished/isolation_verification_gate.js'
import { compose } from '@adonisjs/core/helpers'
import { PerTenantBackofficePlane } from '../../../src/models/planes.js'
import {
  SOL_CHAIN_MODELS,
  assertSolChainModelsRegistered,
} from '../../../src/audit/unpublished/sol_chain_models.js'

/**
 * The base classes sol ships, held against `src/models/` in both directions, and the boot assignment
 * that reads them.
 *
 * THIS FILE EXISTS BECAUSE A HAND-WRITTEN LIST LOST A CLASS AND EVERY GATE STAYED GREEN. ISO-01 added
 * `TenantBackofficeModel` and `boot/isolation_wiring.ts` kept assigning `connection` and `$adapter`
 * by naming three classes each. The consequences were real and silent: a host configuring any
 * `backofficeConnectionName` other than the shipped default had every model extending the new class
 * resolve a connection Lucid does not have, and with no `$adapter` those models kept Lucid's default
 * one, so their queries were never schema-qualified, SCP-04's explicit-client compare never ran on
 * them and SCP-05's per-statement session check never ran either. ISO-02's `forTenant` hands its
 * client through `options.client`, which is the branch that compare lives in, so the invariant's only
 * entry would have shipped with none of its runtime half.
 *
 * REPAIRING THE LINES WOULD HAVE BEEN HALF A REPAIR. The other half is the shape where forgetting is
 * red, and that is what the first test is: the list is DERIVED from `src/models/` by the same
 * question `check-model-declarations.mjs` asks of that directory, and held against the array in both
 * directions. A fifth base class that is not in the array fails; an entry in the array that is not a
 * base class fails too.
 *
 * WHY THE DERIVATION READS THE SOURCE RATHER THAN IMPORTING THE BARREL. `/models` publishes mixins,
 * types and functions beside the classes, so an import would need a runtime test for "is this a base
 * class", which is `prototype instanceof BaseModel` plus "declares a plane" plus "is not a mixin's
 * return value" and would answer yes for a host's own model the day one is imported here. The source
 * answers the question directly: a top-level `export class X extends BaseModel` in this directory is
 * a base class sol ships, and there is nothing else it could be.
 */

const MODELS_DIR = new URL('../../../src/models/', import.meta.url)

/** Every top-level class in `src/models/` that extends `BaseModel` directly, by name. */
function declaredBaseClasses(): string[] {
  const names: string[] = []
  for (const entry of readdirSync(MODELS_DIR, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.ts')) continue
    const source = readFileSync(new URL(entry.name, MODELS_DIR), 'utf8')
    for (const match of source.matchAll(/^export class (\w+) extends BaseModel\b/gm)) {
      names.push(match[1]!)
    }
  }
  return names.sort()
}

test.group('sol base classes', () => {
  test('the array is exactly the base classes src/models/ declares', ({ assert }) => {
    // Both directions, which is the whole mechanism: the first assertion catches the class that was
    // added and not listed, which is what happened, and the second catches the entry that outlived
    // its class, which is the direction a hand-written list never fails in.
    assert.deepEqual(
      SOL_BASE_MODELS.map((model) => (model as unknown as LucidModel).name).sort(),
      declaredBaseClasses()
    )
  })

  test('every one of them declares a plane, so the boot derivation is total', ({ assert }) => {
    // The loop in boot decides the connection by `planeOf`, which refuses rather than defaulting. A
    // base class with no plane would therefore stop the boot, which is correct and is also a thing
    // worth knowing before it happens rather than after.
    for (const model of SOL_BASE_MODELS) {
      const plane = planeOf(model as unknown as LucidModel)
      assert.include([...ISOLATION_PLANES], plane)
    }
  })

  test('boot assigns the connection by plane and the adapter to all of them', async ({
    assert,
  }) => {
    // THE ASSERTION THE TWO LOST LINES WOULD HAVE FAILED. The connections are host-configured names
    // that are NOT the shipped defaults, so a class boot forgot keeps a literal and is visible; the
    // adapter is one object, so a class boot forgot keeps whatever it had and is visible too.
    const before = SOL_BASE_MODELS.map((model) => model.$adapter)
    const beforeConnections = SOL_BASE_MODELS.map((model) => model.connection)
    const config = BOOT_CONFIG
    const warnings: string[] = []
    const ctx = bootContext(warnings)

    __resetConfigForTests()
    setConfig(config as unknown as MultitenancyConfig)
    // THE MODEL REGISTRY IS EMPTIED FOR THE DURATION, and ISO-05 is why. Boot now derives the
    // relations that must carry a row policy from `registeredModels()`, reading each model's plane
    // through `planeOf`, which REFUSES a model whose `static plane` reads `undefined`. The fixture
    // directory registers two such models on purpose, for ISO-01's and ISO-02's runtime refusals, and
    // the registry is process-wide, so this test passed alone and failed in the suite the moment any
    // other spec imported those fixtures: `isolation_protected_set.spec.ts` does. The refusal is
    // correct and is not worked around here, it is watched in that spec's own cases; what this test
    // is about is the two assignments boot makes per plane, so it runs over a registry holding
    // nothing but SOL'S OWN models rather than over whichever fixtures japa happened to load first.
    //
    // NOT AN EMPTY REGISTRY, corrected 2026-11-05, and the correction is the seam's and not this
    // test's. The reset used to empty the set, which stopped being the same thing as "forget the
    // host's models" the day sol registered two of its own: those two are registered by module
    // evaluation, no host configuration can produce a process without them, and `boot` reads them
    // through `assertSolChainModelsRegistered`, which refused here. The reset now keeps sol's
    // baseline, so what this test runs over is the registry of a clean install, which is a better
    // fixture than empty ever was. `model_registry_seam.ts` carries why that is the seam's contract
    // rather than two lines every resetting spec would owe.
    const registered = [...modelRegistry]
    __resetModelRegistryForTests()
    // `boot` is optional on `ProviderInstaller`, so it is asserted before it is called: `boot?.()`
    // would have made this test pass over an installer that no longer has one, which is the vacuous
    // green this repository has paid for more than once.
    assert.isFunction(isolationWiring.boot)
    // ISO-06'S CHOKE TAKES ONE ARGUMENT, SO ITS COLLABORATORS COME THROUGH THE SEAM. The call in
    // `boot` is `assertIsolationPreconditions(protectedRelations)` and nothing else, because the
    // argument is part of what `check-rls-probe-choke.mjs` reads: a second argument is where a gate
    // hides, and a `protection` that walls no plane arms no plane, probes no group and reports the
    // boot clean. That leaves the choke resolving the container itself by default, which a unit run
    // has none of, so this test hands it what the stub ctx would have given it. The seam's own
    // docblock carries why it is a seam and not a parameter, and rule 5 of that scan is what keeps
    // production out of it.
    __setIsolationPreconditionDepsForTests({
      environment: 'web',
      // The db STAND-IN THROWS, and that is an assertion rather than laziness: the protection below
      // walls no plane, so `rowScopePlanesOf` is empty, so the choke must not read the applied
      // migration ledger at all. A stub that answered would have hidden a choke that opened a
      // connection on every boot of a host with nothing to protect.
      db: {
        connection: () => {
          throw new Error('the choke read the database with no plane walled by a row predicate')
        },
      } as never,
      config: config as unknown as MultitenancyConfig,
      protection: new SqliteMemoryDriver().protection,
      catalog: SQLITE_NO_CATALOG,
    })
    try {
      await isolationWiring.boot!(ctx as never)

      for (const model of SOL_BASE_MODELS) {
        const plane = planeOf(model as unknown as LucidModel)
        if (plane === 'backoffice') assert.equal(model.connection, 'configured_backoffice')
        if (plane === 'central') assert.equal(model.connection, 'configured_central')
        assert.isDefined(model.$adapter)
      }
      // One adapter for every class, which is what "unified" means and what the loop guarantees.
      const adapters = new Set(SOL_BASE_MODELS.map((model) => model.$adapter))
      assert.lengthOf(adapters, 1)
      // The derived ceiling cannot be read from a stand-in db, which warns rather than refusing: that
      // is the first of the three postures the user took on 2026-11-01, and seeing it here is the
      // posture being exercised rather than a surprise.
      assert.isArray(warnings)
      // ISO-05 AND ISO-06 RUN IN `ready` AND NOT IN `boot`, which is finding 11 of the round of
      // 2026-11-06 and why this case now drives both phases. `deriveScopedRelations` reads the model
      // registry, and AdonisJS imports a host's preload files inside `warmUp()`, after provider
      // `boot` and after provider `start`; so in `boot` the subject was sol's own two chain
      // relations and never one relation of the host's, and the verification reported clean over a
      // set that could not contain the thing it exists to check. A case that only called `boot` is
      // what let that stand, so the absence of this line is part of the finding.
      assert.isUndefined(protectedSetReport())
      // THE VERIFICATION GATE'S OPENING HALF, AND IT IS HERE BECAUSE THIS IS THE ONE FIXTURE IN THE
      // PACKAGE THAT DRIVES THIS PHASE. `isolation_verification_gate.ts` closes the residual `ready`
      // window by making every tenant connection wait for this phase, and `recordIsolationVerified`
      // is the only thing that opens it. Delete that call and this goes red, which is the same
      // footing the `protectedSetReport` assertions below stand on: without a case here, the opening
      // half would be deletable in silence and every tenant connection on a real host would wait
      // until the process shut down. This phase does not ARM, which is `start`'s job and is witnessed
      // in `isolation_verification_gate.spec.ts`, so the state before it is `unarmed`.
      assert.equal(isolationVerificationState(), 'unarmed')
      await isolationWiring.ready!(ctx as never)
      assert.equal(isolationVerificationState(), 'verified')

      // ISO-05's observability half ran. The report is ABSENT before the phase that records it and
      // present after, which is the distinction `protected_set_report.ts` keeps on purpose: a scrape
      // in a process that never booted sol has no answer, and three gauges reading zero would
      // publish "nothing is protected" as a measurement nobody made. Asserting it here is what makes
      // the recording reachable rather than merely written: delete the `recordProtectedSet` call and
      // this goes red, and the `isUndefined` above is what keeps the two phases from being
      // interchangeable to a reader.
      const report = protectedSetReport()
      assert.isDefined(report)
      assert.deepEqual(
        report!.map((row) => row.plane),
        [...ISOLATION_PLANES]
      )
      // All three planes answer `none` under this stub, so none is row-scope and none is armed.
      assert.deepEqual(
        report!.map((row) => [row.rowScope, row.armed, row.relations]),
        ISOLATION_PLANES.map(() => [false, false, 0])
      )
    } finally {
      __setIsolationPreconditionDepsForTests(undefined)
      __resetConfigForTests()
      __resetProtectedSetForTests()
      // THE LATE-WIRING SEAM IS DISARMED TOO, which is finding 17 of the round of 2026-11-06.
      // `boot` ARMS a module-level closure that wires any model registering afterwards, and that
      // closure captures THIS case's adapter, THIS case's config and a stand-in db whose `connection`
      // throws. Left armed, every model that any later spec registers is wired by it, which is the
      // exact leak the comment below records being paid for once already. Its reset had no caller
      // anywhere in the package, so the seam existed and did nothing.
      __resetLateModelWiringForTests()
      // The gate is module-level state in a process the whole suite shares, so a case that leaves it
      // open leaves a later case unable to witness it closed. Same reason as the seam above.
      __resetIsolationVerificationForTests()
      for (const model of registered) modelRegistry.add(model)
      // These are process-wide statics on classes other specs import, so the restore is not
      // politeness: `scoped_transaction.spec.ts` paid six failures in another file for a seam this
      // repository set and did not reset, and the runner's own tally is what made that visible.
      SOL_BASE_MODELS.forEach((model, at) => {
        model.$adapter = before[at]!
        if (beforeConnections[at] === undefined)
          delete (model as { connection?: string }).connection
        else model.connection = beforeConnections[at]!
      })
    }
  })
})

test.group('ISO-01 boot reaches a COMPOSED model, not just the four base classes', () => {
  test('a model composed the documented way gets the adapter and its plane connection', async ({
    assert,
  }) => {
    // FINDING 15 OF THE ROUND OF 2026-11-04, measured the way the round measured it: run the two
    // loops boot runs and read both statics back off the model. Boot assigned the adapter and the
    // connection by iterating `SOL_BASE_MODELS`, four classes, and a model written the way
    // `06-isolation.md` names as the DEFAULT, `compose(Schema, TenantPlane)`, extends none of them:
    // its prototype chain runs to Lucid's own `BaseModel`. So it kept Lucid's adapter and had no
    // connection, and Lucid routed it to the host's PRIMARY connection with no refusal, no schema
    // qualification, no SCP-04 compare and no SCP-05 check. Every control this package installs at
    // the adapter was simply absent for the authoring form the document recommends.
    //
    // The model is composed HERE rather than added to the fixture directory on purpose: those
    // fixtures are walked by ISO-05's source scan, so a new one would move that comparison's
    // expected set, which is a measurement about a different invariant.
    class ComposedBackoffice extends compose(BaseModel, PerTenantBackofficePlane) {
      static override table = 'composed_backoffice_things'
      static tenantColumn = 'tenant_id' as const
      static tenantNull = 'not-null' as const
      static platformRead = { denied: 'a fixture for finding 15' } as const
    }

    const registered = [...modelRegistry]
    const warnings: string[] = []
    const ctx = bootContext(warnings)
    setConfig(BOOT_CONFIG as unknown as MultitenancyConfig)
    __resetModelRegistryForTests()
    registerModel(ComposedBackoffice as never)
    __setIsolationPreconditionDepsForTests({
      environment: 'web',
      db: {
        connection: () => {
          throw new Error('the choke read the database with no plane walled by a row predicate')
        },
      } as never,
      config: BOOT_CONFIG as unknown as MultitenancyConfig,
      protection: new SqliteMemoryDriver().protection,
      catalog: SQLITE_NO_CATALOG,
    })
    try {
      assert.isFunction(isolationWiring.boot)
      await isolationWiring.boot!(ctx as never)

      // Both statics, because missing either one is a different failure and the round named both.
      assert.equal(
        (ComposedBackoffice as unknown as { connection?: string }).connection,
        'configured_backoffice',
        'the shared plane routes to the configured backoffice connection'
      )
      // And it is SOL'S adapter and not merely some adapter: the base classes get the same instance,
      // so comparing identity is what separates the repair from a model that inherited something.
      assert.equal(
        (ComposedBackoffice as unknown as { $adapter?: unknown }).$adapter,
        (SOL_BASE_MODELS[0] as unknown as { $adapter?: unknown }).$adapter,
        'one adapter for every model sol routes, composed or extended'
      )
    } finally {
      __setIsolationPreconditionDepsForTests(undefined)
      __resetConfigForTests()
      __resetProtectedSetForTests()
      __resetModelRegistryForTests()
      for (const model of registered) modelRegistry.add(model)
    }
  })
})

test.group(
  'ISO-12 boot INSTALLS the relation hooks, which is the call site and not the function',
  () => {
    test('a model registered before boot comes back already hooked', async ({ assert }) => {
      // THE WITNESS FINDING 6 OF THE ROUND OF 2026-11-04 SAID DID NOT EXIST. `registerRelationScopeHooks`
      // has a spec of its own with ten cases; the CALL in the provider's boot had none, so replacing it
      // with `void registerRelationScopeHooks` left 22 guards green, the typecheck green and the suite
      // at its exact floor of five while every per-tenant shared-plane model lost its `before:find`,
      // `before:fetch` and `before:paginate` filters. That is `00-foundation.md`'s "a guard nobody has
      // watched fail" one level up: what nobody watched was not the filter but that anything installs it.
      //
      // HOW IT OBSERVES, because the registration returns a count boot discards and writes nothing onto
      // the model a test could read. `relation_scope_hooks.ts` keeps a module-private `WeakSet` of the
      // models it has already hooked, so a SECOND registration of the same model returns 0 and its own
      // spec already pins that ("registering twice hooks once"). So the assertion is: register a model,
      // boot, then ask the function to hook it again and require 0. If boot stopped installing hooks,
      // the model is unhooked, the second call hooks it and answers 1, and this goes red.
      //
      // A FRESH CLASS AND NOT A SHIPPED ONE, deliberately. The `WeakSet` is process-wide, so asserting
      // on `TenantAuditLog` would pass the moment any earlier spec had hooked it, whatever boot did:
      // that is a vacuous green of exactly the kind this file's other cases warn about. A class declared
      // here cannot be in that set before this test registers it.
      class FreshlyRegistered extends TenantBackofficeModel {
        static override table = 'freshly_registered_things'
        static tenantColumn = 'tenant_id' as const
        static tenantNull = 'not-null' as const
        static platformRead = { denied: 'a fixture for ISO-12 call-site witness' } as const
      }

      const registered = [...modelRegistry]
      const warnings: string[] = []
      const ctx = bootContext(warnings)
      setConfig(BOOT_CONFIG as unknown as MultitenancyConfig)
      // THE RESET COMES FIRST, for the reason the case above spends a paragraph on: the fixture
      // directory registers models that declare no plane ON PURPOSE, for ISO-01's runtime refusal, the
      // registry is process-wide, and boot's derivation calls `planeOf` on everything in it. Booting
      // over those fixtures refuses with `PlaneUndeclaredError` about `FixtureShadowed`, which is the
      // refusal working correctly and has nothing to do with what this test asserts. Measured here on
      // the first run rather than reasoned about.
      __resetModelRegistryForTests()
      registerModel(FreshlyRegistered)
      __setIsolationPreconditionDepsForTests({
        environment: 'web',
        db: {
          connection: () => {
            throw new Error('the choke read the database with no plane walled by a row predicate')
          },
        } as never,
        config: BOOT_CONFIG as unknown as MultitenancyConfig,
        protection: new SqliteMemoryDriver().protection,
        catalog: SQLITE_NO_CATALOG,
      })
      try {
        assert.isFunction(isolationWiring.boot)
        await isolationWiring.boot!(ctx as never)
        assert.equal(
          registerRelationScopeHooks([FreshlyRegistered]),
          0,
          'boot must have hooked this model already; 1 means nothing installed the relation filters'
        )

        // AND THE PER-STATEMENT GATE, which is finding 8 of the round of 2026-11-05 and the same
        // class as the one this group exists for, reopened one commit after it was closed here for
        // ISO-12. `installStatementGate` was called from exactly one place in production and nothing
        // in this repository asserted that it was called: a lens deleted the import and the call and
        // the suite stayed at its exact floor of 5, `npm run check` stayed at 24 guards,
        // `--guard-self-tests`, the typecheck, the build, lint, knip and `gate -- sol` all stayed
        // green. Every spec in the per-statement family installs the gate itself, so all of them
        // kept passing over a host that had no patch on either prototype.
        //
        // `__statementGateInstalled` was exported at `statement_gate.ts` expressly so a spec could
        // assert this and had NO CALLER ANYWHERE, which is the shape this bundle calls R4: a control
        // resolved, validated, documented and read by nobody. This is its first reader.
        assert.isTrue(
          __statementGateInstalled(),
          "boot must have installed the per-statement gate; false means SCP-04's statement-time " +
            "compare and SCP-05's authority check are absent from every route on this host"
        )

        // AND A MODEL THAT ARRIVES AFTER BOOT IS WIRED TOO, which is finding 20 of the consolidated
        // round of 2026-11-05 and the half every case above is blind to, because every one of them
        // registers before booting. Boot's two loops are a SNAPSHOT of the registry, and the
        // exposure is not the lazily-imported model the round described: `app.start(callback)` calls
        // `warmUp()` before its callback and `startApp: true` runs `boot()` then `start()`, so the
        // preload files that import a host's models ALWAYS run after providers have booted. There is
        // no import order a host can choose that makes the snapshot complete, so without the seam
        // every host model keeps Lucid's own adapter and queries the default connection with no
        // tenant schema.
        // `compose(...)` AND NOT `extends TenantBackofficeModel`, and the first version of this case
        // got that wrong in a way worth recording: a class extending a sol base class INHERITS the
        // `$adapter` and `connection` boot assigned to that base through its prototype chain, so the
        // assertions below passed with the repair removed. It was the vacuous green this file's other
        // cases warn about, committed by the case written to catch one. `compose(BaseModel, ...)`
        // builds on Lucid's own base, so it inherits LUCID's adapter and nothing sol did, which is
        // what makes it the subject: it is also the authoring form `06-isolation.md` calls the
        // default and the one finding 15 was about.
        class RegisteredAfterBoot extends compose(BaseModel, PerTenantBackofficePlane) {
          static override table = 'registered_after_boot_things'
          static tenantColumn = 'tenant_id' as const
          static tenantNull = 'not-null' as const
          static platformRead = { denied: 'a fixture for the late-registration witness' } as const
        }
        registerModel(RegisteredAfterBoot as never)

        assert.equal(
          (RegisteredAfterBoot as unknown as { $adapter?: unknown }).$adapter,
          (SOL_BASE_MODELS[0] as unknown as { $adapter?: unknown }).$adapter,
          "a model registered after boot must still get SOL's adapter, which is where the tenant " +
            "plane's connection is asked of the driver per query"
        )
        assert.equal(
          (RegisteredAfterBoot as unknown as { connection?: string }).connection,
          'configured_backoffice',
          "and its plane's connection, which is the other half boot assigned"
        )
      } finally {
        __setIsolationPreconditionDepsForTests(undefined)
        __resetConfigForTests()
        __resetProtectedSetForTests()
        __resetModelRegistryForTests()
        for (const model of registered) modelRegistry.add(model)
      }
    })
  }
)

test.group("ISO-01 sol's own models survive a test reset, and the two lists agree", () => {
  test('the reset baseline is exactly SOL_CHAIN_MODELS, in both directions', ({ assert }) => {
    // THE SECOND PLACE NAMING SOL'S MODELS, HELD AGAINST THE FIRST. `__declareSolOwnedModel` is
    // called at each registration site and `SOL_CHAIN_MODELS` is the array the boot read compares,
    // so they are the same subject spelled twice and discipline rule 3 is about exactly that. Both
    // directions, because each failure is real and different: a sol model that registers without
    // declaring itself here is one the next reset silently drops, and a name in `SOL_CHAIN_MODELS`
    // that never reaches the baseline is a model nothing registers at all.
    assert.deepEqual(
      __solOwnedModelsForTests()
        .map((model) => (model as { name?: string }).name)
        .sort(),
      SOL_CHAIN_MODELS.map((model) => (model as { name?: string }).name).sort()
    )
  })

  test('a reset forgets a host model and keeps sol own', ({ assert }) => {
    // The contract in one case, and it is the state the refusal of 2026-11-05 was raised over: after
    // a reset the registry is a clean install and not an impossible process.
    //
    // IT CAPTURES AND RESTORES, which this test did not on its first run and which cost a green
    // suite. The registry is PROCESS-WIDE, so a reset here deletes the fixture models other spec
    // files registered by module evaluation, and `model_declarations.spec.ts` then failed asserting
    // its own fixtures were registered. That is the hazard this very file's other case has a comment
    // about, met by the test written to exercise the reset.
    const registered = [...modelRegistry]
    try {
      class HostOwned extends TenantBackofficeModel {
        static override table = 'host_owned_things'
        static tenantColumn = 'tenant_id' as const
        static tenantNull = 'not-null' as const
        static platformRead = { denied: 'a fixture' } as const
      }
      registerModel(HostOwned)
      assert.include([...modelRegistry], HostOwned)

      __resetModelRegistryForTests()
      assert.notInclude([...modelRegistry], HostOwned)
      for (const own of SOL_CHAIN_MODELS) {
        assert.include([...modelRegistry], own, `${(own as { name?: string }).name} must survive`)
      }
      // And the boot read that refused is satisfied over that registry, which is the whole point: the
      // assertion is on the function the failure came from rather than on the set it reads.
      assert.doesNotThrow(() => assertSolChainModelsRegistered())
    } finally {
      __resetModelRegistryForTests()
      for (const model of registered) modelRegistry.add(model)
    }
  })
})

/**
 * The configuration both boot cases run under, as one constant.
 *
 * Shared rather than written twice because the two tests assert about the SAME boot, and a second
 * copy is the axis declared twice: the case that drifted would be the one nobody re-read. The two
 * connection names are deliberately not the shipped defaults, because what the first test asserts is
 * that boot assigns the CONFIGURED name to every class on the plane.
 */
const BOOT_CONFIG = {
  backofficeConnectionName: 'configured_backoffice',
  centralConnectionName: 'configured_central',
  isolation: { driver: 'schema-pg' },
} as unknown as MultitenancyConfig

/**
 * The context boot is handed, with the container answering from {@link stubFor}.
 *
 * `warnWhenBooted` collects into the array the caller owns rather than swallowing, so a boot that
 * warns says so in the test's own output instead of passing quietly.
 */
function bootContext(warnings: string[]): unknown {
  const made = new Map<unknown, unknown>()
  return {
    app: {
      config: { get: () => BOOT_CONFIG },
      container: {
        make: async (what: { name?: string }) => {
          if (!made.has(what)) made.set(what, stubFor(what))
          return made.get(what)
        },
      },
    },
    warnWhenBooted: (emit: (logger: { warn: (m: string) => void }) => void) =>
      emit({ warn: (message: string) => void warnings.push(message) }),
  }
}

/**
 * What boot's container is asked for, answered with the narrowest thing that lets the block run.
 *
 * It is keyed by the class identity boot passes rather than by a name, because that is what
 * `container.make` is given and because a name test would answer for a class this file does not know
 * about. The stubs carry only what boot touches between the two assignments under test.
 */
function stubFor(what: { name?: string }): unknown {
  if (what.name === 'IsolationDriverRegistry') {
    // `active()` ANSWERS `protection` SINCE ISO-05, and it answers `none` for all three planes on
    // purpose. Boot now reads the active driver's protection to derive the relations that must carry
    // a row policy, so a stub without the member took the boot down with a TypeError, which is the
    // required contract member doing its job one layer further out than the registry's own refusal.
    // All `none` is `sqlite-memory`'s real answer and it is the honest minimum here: it keeps this
    // test about the two assignments it was written for, because a driver that walls no plane with a
    // row predicate makes boot read no migration ledger and probe no catalog. ISO-05's derivation,
    // its filter and its refusals have their own spec with their own fixtures.
    const protection = {
      tenant: { backstop: 'none', reason: 'a stand-in driver with no engine behind it' },
      backoffice: { backstop: 'none', reason: 'a stand-in driver with no engine behind it' },
      central: { backstop: 'none', reason: 'a stand-in driver with no engine behind it' },
    }
    return { has: () => true, register: () => {}, active: () => ({ protection }) }
  }
  if (what.name === 'WarmPoolService') return {}
  if (what.name === 'TenantResolverRegistry') return {}
  // The `Database` boot resolves, which the adapter keeps and never calls here.
  return { connection: () => ({}) }
}

/** Referenced so the import above is not a type-only one, which `BaseModel` has to be for the scan. */
void BaseModel
