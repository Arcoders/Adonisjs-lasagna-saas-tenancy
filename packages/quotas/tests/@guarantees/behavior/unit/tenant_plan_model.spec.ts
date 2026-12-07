import { test } from '@japa/runner'
import { TENANT_NULL_MEANINGS } from '@adonisjs-lasagna/sol/types'
import { planeOf, registeredModels } from '@adonisjs-lasagna/sol/models'
import TenantPlan from '../../../../src/models/tenant_plan.js'

/**
 * The witness for wave 10's `tenant_plan` row, landed on 2026-12-07 as `rewritten` for `kernel-api`.
 * The frozen class extended `BackofficeBaseModel` and declared no axis; it extends
 * `TenantBackofficeModel` now and declares the column, the meaning of a null in it and who may read
 * the relation from outside every tenant.
 *
 * WHAT THIS FILE IS FOR THAT THE METRICS ONE IS NOT: the DENIAL. The user's decision of 2026-12-07
 * is that no platform session reads plan assignments across tenants, because no first-party reader
 * in this tree does and billing has been deferred since 2026-10-31. A denial is the half of
 * `PlatformRead` with nothing downstream to prove it: an admitted grant shows up as a policy calling
 * `sol_platform_read_allowed`, while a denial renders `sol_platform_read_denied`, and the only
 * difference a reader of this package can see is this declaration. So the shape is asserted here and
 * the rendering is ISO-13's, in sol's own integration tier.
 *
 * AND WHAT NO SPEC HERE CAN WITNESS, named rather than implied. ISO-01's compile check lives at
 * `registerModel`: removing the `platformRead` block was watched turning `npm run typecheck` red
 * with "Property 'platformRead' is missing", which is the only place that half is observable.
 * ISO-02's narrowing is type-level in the same way, which is why the three frozen readers of this
 * table, `assignPlan`, `getAssignedPlan` and `clearAssignedPlan`, are not in this package: each one
 * reached it through `TenantPlan.find`, `TenantPlan.create` or `TenantPlan.query`, three of the
 * twenty-two statics ISO-02 narrows to `never`.
 *
 * The row also owes a spec for the mechanical reason wave 10's first row did: `knip.json` makes
 * `tests/**` an entry of this package, the barrel publishes no model, and `src/plan_storage.ts`,
 * the one row that would import this module, is pending and waits on a `config.plans` block sol
 * deleted in `044cf63`.
 */
test.group('quotas | the plan model declares what ISO-01 asks of a shared-plane relation', () => {
  test('it is on the shared plane with the per-tenant axis, both as values', ({ assert }) => {
    // The axis comes from `TenantBackofficeModel` and not from a line on this class, which is the
    // correction to this row's plan: the base class declares it and sol's own `TenantAuditLog` does
    // not repeat it either.
    assert.equal(TenantPlan.plane, 'backoffice')
    assert.equal(TenantPlan.scope, 'per-tenant')
    assert.equal(planeOf(TenantPlan), 'backoffice')
  })

  test('the tenant column is also the primary key, which is what one row per tenant means', ({
    assert,
  }) => {
    assert.equal(TenantPlan.table, 'tenant_plans')
    assert.equal(TenantPlan.tenantColumn, 'tenant_id')
    // A string rather than merely truthy. `static tenantColumn: string` with no initializer
    // compiles at exit 0 and emits `static tenantColumn;`, so the type says `string` while the
    // value is `undefined` and ISO-05 derives a filter with no column.
    assert.isString(TenantPlan.tenantColumn)
    // The frozen class assigns its own primary key because the key IS the tenant id, so Lucid must
    // not generate one. Losing this line would make every assignment write a row under a key no
    // reader looks under.
    assert.isTrue(TenantPlan.selfAssignPrimaryKey)
  })

  test('a null in that column has no meaning here, because the key cannot be one', ({ assert }) => {
    // Read off the stub rather than chosen: `0001_create_tenant_plans_table.stub` writes
    // `table.uuid('tenant_id').primary()`, and a primary key is not nullable.
    assert.equal(TenantPlan.tenantNull, 'not-null')
    assert.include(TENANT_NULL_MEANINGS, TenantPlan.tenantNull)
  })

  test('the relation is closed to every platform session and says why in the declaration', ({
    assert,
  }) => {
    // `denied` carries the reason instead of a grant, which is the half of ISO-13's union that
    // makes declining a relation a reviewable diff rather than an absent line: a reader asking why
    // a fleet-wide plan roster comes back empty finds the answer on the model.
    assert.isString(TenantPlan.platformRead.denied)
    assert.isAbove(TenantPlan.platformRead.denied.length, 80)
    // The union is exclusive on purpose. A declaration carrying both is what the review's second
    // panel turned into a read across tenants of a relation its author meant to deny, so the
    // absence of a grant beside the denial is the assertion and not a formality.
    assert.isUndefined((TenantPlan.platformRead as { grant?: string }).grant)
  })
})

test.group('quotas | the plan model reaches ISO-01s choke and keeps ISO-02s narrowing', () => {
  test('importing the module registers it, which is where the compiler checked the statics', ({
    assert,
  }) => {
    assert.isTrue(
      registeredModels().includes(TenantPlan as never),
      'TenantPlan is not in the registry, so registerModel never ran for it'
    )
  })

  test('the narrowed statics are still the inherited functions at runtime', ({ assert }) => {
    // The `declare` emits nothing, so these are Lucid's own at runtime and `forTenant` reaches
    // `query` through the class. Without it the class emits `static query;` and the sanctioned
    // route throws along with the unscoped ones, which tsc exits 0 on.
    assert.equal(typeof TenantPlan.query, 'function')
    assert.equal(typeof TenantPlan.find, 'function')
  })
})
