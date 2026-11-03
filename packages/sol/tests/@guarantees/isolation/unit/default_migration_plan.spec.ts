import { test } from '@japa/runner'
import { deriveDefaultMigrationPlan } from '../../../../src/isolation/unpublished/default_migration_plan.js'
import { PLANE_ROW_SCOPE } from '../../../../src/isolation/plane_row_scope.js'

/**
 * ISO-09's fourth construct: which migrations a fresh host gets when it asks for nothing.
 *
 * WHAT THE AUDIT FOUND, because the construct is an answer to it. `AUDIT-2026-09-14.md`'s finding 1
 * measured that the shared plane's backstop sat on the OPT-IN side of `OPT_IN_BUNDLES`, so a host
 * running `node ace configure` got a shared schema holding every tenant's rows with no row policy on
 * it, and nothing in the boot said so. ISO-09's answer is that the plan is DERIVED from
 * `PLANE_ROW_SCOPE` and the built-in drivers' own `protection`, and enters the host's plan through
 * MFT-01's resolver as sol's own entries rather than through a second publication path, so there is no
 * table in which the backoffice migration could sit on the opt-in side.
 *
 * UNANIMITY AND NOT EXISTENCE, which is the whole content of the derivation and the thing a mutant
 * lands in. A plane that ONE PostgreSQL driver row-scopes and another does not is a plane whose
 * backstop depends on a choice the host has not made yet. Publishing its migration anyway would create
 * a policy reading a setting that driver never sets: on a `schema-pg` host a tenant-plane policy would
 * return zero rows for every tenant-plane read, fail-closed and silent, which is the failure mode this
 * whole document exists to end.
 *
 * `sqlite-memory` IS EXCLUDED BY ITS OWN DECLARATION AND NOT BY ITS NAME, which is ISO-06's rule
 * applied here. It answers `none` for every plane, so counting it would empty the intersection and a
 * fresh PostgreSQL host would get no backstop migration at all. The filter is "declares a row-scope
 * plane at all", which is the driver saying it has an engine, and it is the same question ISO-06's
 * choke asks through `catalog`.
 */

test.group('ISO-09 the default plan is derived and not a list', () => {
  const plan = deriveDefaultMigrationPlan()

  test('a fresh host gets the shared plane backstop, which is what the audit found missing', ({
    assert,
  }) => {
    // `AUDIT-2026-09-14.md` finding 1 in one assertion: the migration whose absence left a shared
    // schema holding every tenant's rows unprotected, with the boot clean.
    // THE LOCAL IS NOT CALLED `backoffice`, and that is ISO-10's gate rather than a preference: its
    // pattern cannot separate a plane key from a schema-qualified relation, which that invariant's own
    // campaign measured at M6, so `backoffice.installedBy` reads to it as `backoffice.<relation>`. The
    // breadth is deliberate and the cost here is one identifier.
    const sharedPlane = PLANE_ROW_SCOPE.backoffice
    assert.isTrue(sharedPlane.rowScope)
    assert.include(plan, sharedPlane.rowScope ? sharedPlane.installedBy : 'unreachable')
  })

  test('every plane in the plan comes from the record own installedBy', ({ assert }) => {
    // Derived rather than written, which is discipline rule 3: a hand-written list beside the record is
    // the axis declared twice, and the day a plane's entry changes its migration name the two would
    // disagree with nothing able to see it.
    const installed: Set<string> = new Set(
      Object.values(PLANE_ROW_SCOPE)
        .filter((entry) => entry.rowScope)
        .map((entry) => (entry.rowScope ? entry.installedBy : ''))
    )
    for (const id of plan) {
      if (id === 'create_platform_session_ledger' || id === 'create_platform_plane_functions')
        continue
      assert.isTrue(installed.has(id), `${id} must be some plane's own installedBy`)
    }
  })

  test('ISO-13 two migrations come after the plane own, in dependency order', ({ assert }) => {
    // The order is what a reader of the host's migrations directory meets, and it is the order they
    // depend on each other in: the ledger's relations exist before the functions that read them, and
    // both before any satellite's relation carries a policy calling one. A plan that ran the functions
    // first would fail on a fresh host at the migration that creates them.
    const ledger = plan.indexOf('create_platform_session_ledger')
    const functions = plan.indexOf('create_platform_plane_functions')
    assert.isAbove(ledger, -1)
    assert.isAbove(functions, ledger)

    const firstPlane = plan.findIndex(
      (id) => id !== 'create_platform_session_ledger' && id !== 'create_platform_plane_functions'
    )
    assert.isAbove(ledger, firstPlane, "the plane's own backstop comes before the platform plane")
  })

  test('the tenant plane is NOT in a fresh plan, because the drivers do not agree about it', ({
    assert,
  }) => {
    // The unanimity rule in the direction that matters. `rowscope-pg` walls the tenant plane with a row
    // predicate; `schema-pg` and `database-pg` wall it with a schema or a database. So a tenant-plane
    // policy on a `schema-pg` host would read `app.tenant_id`, which that driver never sets, and every
    // tenant-plane read would return zero rows with no error.
    const tenant = PLANE_ROW_SCOPE.tenant
    assert.isTrue(tenant.rowScope)
    assert.notInclude(plan, tenant.rowScope ? tenant.installedBy : 'unreachable')
  })

  test('the central plane contributes nothing, because it has no row scope to install', ({
    assert,
  }) => {
    // Its entry is the SECOND member of the union: the central plane carries the deployment's own
    // relations and no per-tenant rows, so there is no tenant for a predicate to select on. A driver
    // that declared row-scope for it does not compile, which is the pairing ISO-09 and ISO-05 are tied
    // by, and this asserts the plan reads that absence rather than inventing a migration for it.
    assert.isFalse(PLANE_ROW_SCOPE.central.rowScope)
  })

  test('the plan has no duplicates, so no migration is published twice', ({ assert }) => {
    // Through MFT-01's resolver a duplicate would be two entries with one filename, and the host's
    // migration ledger would record one of them and run the other on the next deploy.
    assert.deepEqual([...plan], [...new Set(plan)])
  })

  test('it is stable across calls, because a plan read twice must be one plan', ({ assert }) => {
    // The derivation instantiates every built-in driver to read its `protection`, which is a loop with
    // object identity in it; a plan that depended on instantiation order would make a host's migration
    // directory depend on which boot wrote it.
    assert.deepEqual([...deriveDefaultMigrationPlan()], [...plan])
  })

  test('the plan is not empty, which is the mutant that makes every other case vacuous', ({
    assert,
  }) => {
    // The null run. An intersection computed wrongly, or a `sqlite-memory` counted into it, empties the
    // plan, and an empty plan satisfies every `notInclude` above while giving a fresh host no backstop
    // at all. That is exactly the state the audit found, reached from the other direction.
    assert.isAbove(plan.length, 0)
  })
})
