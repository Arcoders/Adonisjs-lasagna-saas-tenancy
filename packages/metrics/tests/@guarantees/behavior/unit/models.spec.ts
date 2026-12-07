import { test } from '@japa/runner'
import { TENANT_NULL_MEANINGS } from '@adonisjs-lasagna/sol/types'
import { planeOf, registeredModels } from '@adonisjs-lasagna/sol/models'
import TenantMetric from '../../../../src/models/tenant_metric.js'
import TenantCustomMetric from '../../../../src/models/tenant_custom_metric.js'
import TenantMetricMonthly from '../../../../src/models/tenant_metric_monthly.js'

/**
 * The witness for wave 10's three metrics model rows, landed on 2026-12-07 as `rewritten` rows for
 * `kernel-api`, two of them also for `docblock-rewrite`. The frozen classes extended
 * `BackofficeBaseModel`, declared no scope axis and reached no `registerModel`; they extend
 * `TenantBackofficeModel` now and declare the three facts no shim can know.
 *
 * WHAT A SPEC CAN WITNESS ABOUT A MODEL HERE AND WHAT IT CANNOT, declared because the gap is where
 * the controls divide. ISO-01's compile check lives at `registerModel` and no test can see it; a
 * missing `platformRead` was watched going red at `npm run typecheck` with the whole block removed,
 * which is the only place that half is observable. ISO-02's narrowing is type-level in the same way,
 * so `TenantMetric.create(...)` is a diagnostic and not a throw. And the engine policies these
 * declarations RENDER are ISO-13's, applied by a migration against a cluster, which the integration
 * tier reaches and a unit spec does not.
 *
 * SO WHAT IS LEFT IS THE ONE THING THAT IS NEITHER A TYPE NOR A POLICY: that each declaration reads
 * back AS A VALUE at runtime. That is not ceremony, it is the exact mutant
 * `scripts/check-emitted-statics.mjs` exists for: written `static tenantColumn: string` with no
 * initializer the class compiles at exit 0, with the same diagnostics at the same places, and emits
 * `static tenantColumn;`, which assigns `undefined` over the inherited value while the type still
 * says `string`. ISO-05's derivation then builds a filter with no column, which is the whole shared
 * relation handed to one tenant. A spec reading the value is the layer a host meets that on.
 *
 * These rows also owe a spec for the mechanical reason wave 10's first row did: `knip.json` makes
 * `tests/**` an entry of this package, the barrel publishes no model by the decision of 2026-12-06,
 * and the two readers that would import one, `src/flusher.ts` and the two ace commands, are pending
 * rows. Without a witness the modules are reachable from nothing and knip says so.
 */

const MODELS = [
  { model: TenantMetric, name: 'TenantMetric', table: 'tenant_metrics' },
  { model: TenantCustomMetric, name: 'TenantCustomMetric', table: 'tenant_custom_metrics' },
  { model: TenantMetricMonthly, name: 'TenantMetricMonthly', table: 'tenant_metrics_monthly' },
] as const

test.group('metrics | the three models declare what ISO-01 asks of a shared-plane relation', () => {
  for (const { model, name, table } of MODELS) {
    test(`${name} is on the shared plane with the per-tenant axis, both as values`, ({
      assert,
    }) => {
      // The axis comes from `TenantBackofficeModel` rather than from a line on the model, which is
      // the half the briefing for this row expected to be written by hand and the base class
      // already answers. Reading it here is what tells a shim that stopped supplying it from a
      // model that stopped needing it.
      assert.equal(model.plane, 'backoffice')
      assert.equal(model.scope, 'per-tenant')
      assert.equal(planeOf(model), 'backoffice')
    })

    test(`${name} names its relation and the column that says whose row it is`, ({ assert }) => {
      assert.equal(model.table, table)
      assert.equal(model.tenantColumn, 'tenant_id')
      // A string and not merely truthy: the shadow mutant's value is `undefined`, and
      // `assert.isString` is what separates "declared" from "declared with no value".
      assert.isString(model.tenantColumn)
    })

    test(`${name} declares what a null in that column would mean, from the vocabulary`, ({
      assert,
    }) => {
      // `not-null` is read off the stub rather than chosen: all three migrations write
      // `table.uuid('tenant_id').notNullable()`, so there is no null row to have a meaning. ISO-13's
      // renderer is a total function over this vocabulary, so a value outside it is a policy the
      // migration cannot render.
      assert.equal(model.tenantNull, 'not-null')
      assert.include(TENANT_NULL_MEANINGS, model.tenantNull)
    })

    test(`${name} opens the relation to the base grant and to no narrower one`, ({ assert }) => {
      // The user's decision of 2026-12-07. Fleet aggregation is why these tables exist, so the
      // relation asks for nothing beyond the grant every cross-tenant read of the shared plane
      // needs: `sol_platform_read_allowed` requires `shared-plane:read` AND the relation's own
      // grant, so naming the base one is how a relation says the gate is the session.
      assert.deepEqual(model.platformRead, { grant: 'shared-plane:read' })
      // The union is exclusive on purpose, and a declaration carrying both a grant and a denial is
      // what the review's second panel turned into a read across tenants of a relation its author
      // meant to deny. The type has no representation for it; this is the runtime half.
      assert.isUndefined((model.platformRead as { denied?: string }).denied)
    })
  }
})

test.group('metrics | the three models reach ISO-01s choke and ISO-02s narrowing survives', () => {
  test('importing a model registers it, which is where the compiler checked its statics', ({
    assert,
  }) => {
    // `registerModel` is called as a statement in each module body, so the import above is the
    // registration. Without that line nothing checks the declarations at all: a model that is never
    // registered and never listed compiles with none of them, and before 2026-12-07 a satellite
    // model was invisible to `check-model-declarations.mjs` as well, so neither control was in the
    // way.
    const registered = registeredModels()
    for (const { model, name } of MODELS) {
      assert.isTrue(
        registered.includes(model as never),
        `${name} is not in the registry, so registerModel never ran for it`
      )
    }
  })

  test('the narrowed statics are still the inherited functions at runtime', ({ assert }) => {
    // ISO-02 narrows these to `never` with `declare`, which emits nothing, so at runtime they are
    // Lucid's own and `forTenant` reaches `query` through the class. Drop the `declare` and the
    // class emits `static query;`, every query throws `is not a function`, and the sanctioned route
    // throws with them. This is that mutant one layer below the emit scan.
    for (const { model, name } of MODELS) {
      assert.equal(typeof model.query, 'function', `${name}.query was shadowed`)
      assert.equal(typeof model.create, 'function', `${name}.create was shadowed`)
    }
  })

  test('the three are distinct classes, so one declaration cannot answer for another', ({
    assert,
  }) => {
    const tables = MODELS.map((m) => m.model.table)
    assert.equal(new Set(tables).size, 3)
    assert.notStrictEqual(TenantMetric, TenantMetricMonthly)
    assert.notStrictEqual(TenantMetric, TenantCustomMetric)
  })
})
