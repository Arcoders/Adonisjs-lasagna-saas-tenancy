import { test } from '@japa/runner'
import { compose } from '@adonisjs/core/helpers'
import { BaseModel } from '@adonisjs/lucid/orm'
import type { Database } from '@adonisjs/lucid/database'
import type { LucidModel } from '@adonisjs/lucid/types/model'
import TenantAdapter from '../../../src/isolation/unpublished/tenant_adapter.js'
import type IsolationDriverRegistry from '../../../src/isolation/registry.js'
import TenantLogContext from '../../../src/observability/tenant_log_context.js'
import { admitTenantScope } from '../../../src/scope/active_tenant_scope.js'
import { __configureTenancyForTests } from '../../../src/boot/tenancy_seam.js'
import { setConfig } from '../../../src/config.js'
import { __resetConfigForTests } from '../../../src/testing/config_reset.js'
import type { MultitenancyConfig } from '../../../src/types/config.js'
import type { TenantModelContract } from '../../../src/types/contracts.js'
import { PlaneUndeclaredError, planeOf } from '../../../src/models/plane.js'
import { registerModel, registeredModels } from '../../../src/models/registry.js'
import {
  BackofficePlane,
  CentralPlane,
  PerTenantBackofficePlane,
  TenantPlane,
} from '../../../src/models/planes.js'
import { TenantBackofficeModel } from '../../../src/models/tenant_backoffice_model.js'
import { ISOLATION_PLANES } from '../../../src/types/isolation_kind.js'
import {
  FixtureDeploymentFlag,
  FixtureInvoice,
  FixtureLedgerEntry,
  FixtureOrder,
  FixturePlanCatalogue,
  FixtureRedeclared,
  FixtureShadowed,
  FixtureUndeclared,
} from '../../fixtures/models/declared_models.js'

/**
 * ISO-01's three controls, and the division of labour between them, which is the part of this
 * invariant a reader gets wrong.
 *
 * The compiler guards at the CHOKE and nowhere else, because a static cannot be forced on a
 * subclass: `abstract static` is not a spelling TypeScript has. So the mutants below come in two
 * kinds. The ones that must not compile are `@ts-expect-error` directives in functions nobody calls,
 * following `active_tenant_scope_types.spec.ts` and for the reason its docblock records, that a
 * `declare const` has no runtime value and japa IMPORTS this file. The ones that DO compile are
 * fixtures, and what refuses them is `planeOf` at the model's first query. A reader who expects the
 * compiler to catch the second kind has read the invariant as stronger than it is, which is why its
 * own Extended field says "the compiler alone does not close this invariant".
 *
 * EVERY DIRECTIVE BELOW SITS ON THE `registerModel` LINE AND NOT ON THE OFFENDING STATIC, which is
 * ISO-01's corrected Fail posture with a measurement behind it: the class always compiles, because a
 * static's literal type is only CHECKED where the class is passed as a value. The first version of
 * this file put the directives for mutants 6 and 7 on the `platformRead` line and tsc reported both
 * as unused with the real error three lines down.
 *
 * WHAT THIS FILE DOES NOT WITNESS. The emit scan is the third control and it reads compiled
 * JavaScript, so `check-model-declarations.mjs` owns it; its self-test plants `static plane;` and
 * watches the scan go red. Here the shadowed fixture stands for the same defect one layer up, at
 * runtime, which is the layer a host actually meets it on.
 */

// @sol-invariant ISO-01 spec
test.group('ISO-01 the plane and scope declarations', () => {
  test('planeOf answers the declared plane for every authoring shape', ({ assert }) => {
    // One per plane and one per shape: composed, composed per-tenant backoffice, composed platform
    // backoffice, base-class per-tenant backoffice, composed central. ISO-01's guard field asks for
    // `typeof Model.plane === 'string'` after compilation, and this is that assertion with the
    // routing read in front of it.
    assert.equal(planeOf(FixtureOrder as unknown as LucidModel), 'tenant')
    assert.equal(planeOf(FixtureInvoice as unknown as LucidModel), 'backoffice')
    assert.equal(planeOf(FixturePlanCatalogue as unknown as LucidModel), 'backoffice')
    assert.equal(planeOf(FixtureLedgerEntry as unknown as LucidModel), 'backoffice')
    assert.equal(planeOf(FixtureDeploymentFlag as unknown as LucidModel), 'central')
    for (const model of [FixtureOrder, FixtureInvoice, FixtureDeploymentFlag]) {
      assert.isString(model.plane)
      assert.include([...ISOLATION_PLANES], model.plane)
    }
  })

  test('planeOf refuses an undeclared model instead of answering tenant', ({ assert }) => {
    // THE DEFECT ISO-01 IS ABOUT. The old core read `declared ?? 'tenant'`, so this class would have
    // been routed into per-tenant storage with nothing said. The refusal names the model, because a
    // message that does not is a message an operator cannot act on.
    assert.throws(
      () => planeOf(FixtureUndeclared as unknown as LucidModel),
      /FixtureUndeclared.*declares no isolation plane/s
    )
    try {
      planeOf(FixtureUndeclared as unknown as LucidModel)
    } catch (error) {
      assert.instanceOf(error, PlaneUndeclaredError)
      assert.equal((error as PlaneUndeclaredError).status, 500)
      assert.equal((error as PlaneUndeclaredError).code, 'E_PLANE_UNDECLARED')
    }
  })

  test('the shadow mutant compiles, registers, and is refused at the first query', ({ assert }) => {
    // `static plane: 'tenant'` with no initializer: the type says `'tenant'`, the emitted class has
    // no value, and `registerModel` accepted it for exactly that reason. This is the one case where
    // the compiler is on the defect's side, so the runtime read is the only thing between a host and
    // a silent route.
    assert.isUndefined(FixtureShadowed.plane as unknown)
    assert.throws(
      () => planeOf(FixtureShadowed as unknown as LucidModel),
      /declares no isolation plane/
    )

    // The null mutant: written `declare static`, the mixin's value survives and nothing is refused.
    // Without this case the one above would read as "never re-declare a static", which is wrong.
    assert.equal(FixtureRedeclared.plane, 'tenant')
    assert.equal(planeOf(FixtureRedeclared as unknown as LucidModel), 'tenant')
  })

  test('the adapter refuses an undeclared model on the ORDINARY routing path', ({ assert }) => {
    // THE CAMPAIGN IS WHY THIS TEST EXISTS. A mutant that replaced `planeOf(modelConstructor)` in
    // the adapter's schema-qualification branch with a raw read of the static LIVED: every case
    // above drives `planeOf` directly, and SCP-04's spec drives the adapter only through the
    // explicit-client branch. So the one path every ordinary query takes had no witness, and an
    // undeclared model would have gone back to being routed into per-tenant storage with the
    // refusal sitting unused one function away. That is the shape `00-foundation.md` calls a guard
    // nobody has watched fail: a control with a spec, and nothing in production entering the state
    // the control reads.
    __resetConfigForTests()
    setConfig({
      tenantConnectionNamePrefix: 'tenant_',
      tenantSchemaPrefix: 'tenant_',
      centralConnectionName: 'central',
      backofficeConnectionName: 'backoffice',
      centralSchemaName: 'public',
      backofficeSchemaName: 'backoffice',
      isolation: { driver: 'schema-pg' },
    } as unknown as MultitenancyConfig)

    // The builder carries `execQuery` and `clone` because SCP-05's gate REFUSES one that does not,
    // which is deliberate on its side: a Lucid rename would otherwise disable the per-statement
    // session check in silence. A stand-in for this test has to look like a builder it can gate.
    const builder = {
      withSchema: () => 'qualified',
      execQuery: async () => [],
      clone: () => builder,
    }
    const client = { modelQuery: () => builder }
    const db = { connection: () => client } as unknown as Database
    const drivers = {
      active: () => ({ connectionName: (id: string) => `tenant_${id}` }),
    } as unknown as IsolationDriverRegistry
    const adapter = new TenantAdapter(db, drivers)
    const tenant = {
      id: '11111111-1111-4111-8111-111111111111',
      status: 'active',
      isDeleted: false,
    } as unknown as TenantModelContract
    const scope = admitTenantScope({ tenant, entry: 'job', accepts: ['serve'] })
    const logCtx = new TenantLogContext()
    __configureTenancyForTests({ logCtx })

    logCtx.run(scope, () => {
      // A declared model routes, which is the null half: a refusal that fired on everything would
      // satisfy the assertion below and break every query in the package.
      assert.isDefined(adapter.query(FixtureOrder as unknown as LucidModel))
      assert.throws(
        () => adapter.query(FixtureUndeclared as unknown as LucidModel),
        /FixtureUndeclared.*declares no isolation plane/s
      )
    })

    __configureTenancyForTests({})
    __resetConfigForTests()
  })

  test('the registry holds every fixture that reached the choke, once each', ({ assert }) => {
    // The census half: `registerModel` is also where sol learns which models exist, and a double
    // registration must be one entry or the plane census would disagree with the tree.
    const models = registeredModels()
    assert.include(models, FixtureOrder)
    assert.include(models, FixtureInvoice)
    assert.notInclude(models, FixtureUndeclared as never)
    const before = models.length
    registerModel(FixtureOrder)
    assert.lengthOf(registeredModels(), before)
  })
})
// @sol-invariant-end ISO-01

/**
 * Mutant 1: a model on any plane with no `plane`, which is ISO-01's second mutant and the one its
 * probe observed by message: "Property 'plane' is missing in type 'typeof NoPlane'".
 */
export function noPlane(): void {
  class NoPlane extends BaseModel {}
  // @ts-expect-error the plane is missing, so the class satisfies no member of PlaneDeclaredModel
  registerModel(NoPlane)
}

/** Mutant 2: ISO-01's first mutant, a backoffice model with no `scope`. */
export function backofficeWithNoScope(): void {
  class Invoice extends compose(BaseModel, BackofficePlane) {}
  // @ts-expect-error the backoffice arm requires an axis, and this class declares none
  registerModel(Invoice)
}

/**
 * Mutant 2b: the three per-tenant statics present and the AXIS missing, which is the one shape that
 * asks whether `scope` itself is required. The campaign is why it exists: a mutant making the axis
 * optional LIVED, because mutant 2's class above declares none of the other three either, so the
 * constraint still refused it for a different reason and the directive stayed used.
 */
export function perTenantWithNoAxis(): void {
  class Invoice extends compose(BaseModel, BackofficePlane) {
    static tenantColumn = 'tenant_id'
    static tenantNull = 'not-null' as const
    static platformRead = { grant: 'shared-plane:read' } as const
  }
  // @ts-expect-error the axis is required even when everything it requires is already there
  registerModel(Invoice)
}

/** Mutant 3: the per-tenant arm with its axis and no tenant column. */
export function perTenantWithNoColumn(): void {
  class Invoice extends compose(BaseModel, PerTenantBackofficePlane) {
    static tenantNull = 'not-null' as const
    static platformRead = { grant: 'shared-plane:read' } as const
  }
  // @ts-expect-error `tenantColumn` is the model's own line and no shim can write it
  registerModel(Invoice)
}

/** Mutant 4: ISO-14's static missing, which is the half of the extension that lands with ISO-01. */
export function perTenantWithNoTenantNull(): void {
  class Invoice extends compose(BaseModel, PerTenantBackofficePlane) {
    static tenantColumn = 'tenant_id'
    static platformRead = { grant: 'shared-plane:read' } as const
  }
  // @ts-expect-error what a null tenant MEANS is required, because the renderer is total over it
  registerModel(Invoice)
}

/** Mutant 5: ISO-13's static missing. */
export function perTenantWithNoPlatformRead(): void {
  class Invoice extends compose(BaseModel, PerTenantBackofficePlane) {
    static tenantColumn = 'tenant_id'
    static tenantNull = 'not-null' as const
  }
  // @ts-expect-error who may read it across tenants is required, and silence is not a denial
  registerModel(Invoice)
}

/**
 * Mutant 6: a `platformRead` naming a grant the registry does not carry. The review's type probe
 * observed this one with a typo, `reporting:raed`; here it is the doc example of a satellite's
 * augmentation, which is the mistake a real author makes.
 */
export function platformReadWithUnknownGrant(): void {
  class Invoice extends compose(BaseModel, PerTenantBackofficePlane) {
    static tenantColumn = 'tenant_id'
    static tenantNull = 'not-null' as const
    static platformRead = { grant: 'reporting:read' } as const
  }
  // @ts-expect-error 'reporting:read' is not a member of PlatformGrantRegistry in this build
  registerModel(Invoice)
}

/**
 * Mutant 7: a grant AND a denial together, which the review's second panel registered and which a
 * renderer testing the grant first would have turned into a read across tenants of a relation its
 * author meant to deny. The `never` members are what refuse it; removing either one turns this red.
 */
export function platformReadWithBoth(): void {
  class Invoice extends compose(BaseModel, PerTenantBackofficePlane) {
    static tenantColumn = 'tenant_id'
    static tenantNull = 'not-null' as const
    static platformRead = { grant: 'shared-plane:read', denied: 'no' } as const
  }
  // @ts-expect-error the union is exclusive: a declaration cannot both open and deny a relation
  registerModel(Invoice)
}

/**
 * Mutant 8: `tenantNull` written without `as const`, which widens to `string`. It is the same trap
 * ISO-01 records for `static scope`, and the review's probe carried it, because a declaration that
 * widens is a declaration the renderer cannot switch on.
 */
export function tenantNullWidened(): void {
  class Invoice extends compose(BaseModel, PerTenantBackofficePlane) {
    static tenantColumn = 'tenant_id'
    static tenantNull = 'not-null'
    static platformRead = { grant: 'shared-plane:read' } as const
  }
  // @ts-expect-error `tenantNull` widened to string, so it names no member of TENANT_NULL_MEANINGS
  registerModel(Invoice)
}

/**
 * The null mutants, which MUST compile. Without them every directive above would be satisfied by a
 * constraint that refuses everything, which is the inert shape this bundle counts.
 */
export function theLegitimateShapes(): void {
  class Order extends compose(BaseModel, TenantPlane) {}
  registerModel(Order)
  class Flag extends compose(BaseModel, CentralPlane) {}
  registerModel(Flag)
  class Catalogue extends compose(BaseModel, BackofficePlane) {
    static scope = 'platform' as const
    static reason = 'every tenant reads one row set'
  }
  registerModel(Catalogue)
  class Entry extends TenantBackofficeModel {
    static tenantColumn = 'tenant_id'
    static tenantNull = 'shared-default' as const
    static platformRead = { denied: 'defaults are nobody else to read' }
  }
  registerModel(Entry)
}
