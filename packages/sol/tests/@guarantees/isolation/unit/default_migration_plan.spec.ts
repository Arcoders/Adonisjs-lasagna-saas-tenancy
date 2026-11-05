import { test } from '@japa/runner'
import { deriveDefaultMigrationPlan } from '../../../../src/isolation/unpublished/default_migration_plan.js'
import { PLANE_ROW_SCOPE } from '../../../../src/isolation/plane_row_scope.js'
import { SOL_CHAIN_MODELS } from '../../../../src/audit/unpublished/sol_chain_models.js'

/**
 * The plan entries that are NOT a plane's own backstop, so the test below can exempt them by name.
 *
 * It is a closed set written out rather than a predicate, because each member is here for its own
 * reason and a reader should meet the reason: two are sol's own chain relations, which are the plan's
 * because sol registers their models itself; two are the central plane's, which every PostgreSQL host
 * gets whatever it decided about the shared plane; and one is WRM-11's append route. A sixth name
 * appearing in the plan without joining this set is a migration nobody decided to publish by default,
 * which is the failure the exemption list exists to make visible rather than to hide.
 */
const NOT_A_PLANE: ReadonlySet<string> = new Set([
  'create_tenant_audit_logs_table',
  'create_worm_ledger_table',
  'create_platform_session_ledger',
  'create_platform_plane_functions',
  'create_audit_chain_append',
])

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
      if (NOT_A_PLANE.has(id)) continue
      assert.isTrue(installed.has(id), `${id} must be some plane's own installedBy`)
    }
  })

  test('the plan is in DEPENDENCY order, and every edge is a statement that fails if it runs early', ({
    assert,
  }) => {
    // THIS TEST ASSERTS THE OPPOSITE OF WHAT IT ASSERTED BEFORE 2026-11-05, and the old assertion was
    // the defect. It required the plane's own backstop to come BEFORE the platform plane, on the
    // reading that ISO-13's objects were for satellites to name later. That survived only because
    // `enable_rls_backoffice_isolation` carried a hand-written `TABLES` array whose names had mostly
    // left with their satellite packages, so the loop skipped them and the migration created almost
    // nothing. Finding 3 of the round of 2026-11-04 is that the array was protection the file was not
    // providing; rendering the policies from the registered models made the migration do real work,
    // and real work has prerequisites the old order did not satisfy.
    //
    // Each edge below is a hard failure and not a preference:
    //   relations before functions   the functions read the ledger's relations
    //   functions before policies    the policy text names `sol_platform_read_allowed` and
    //                                `sol_platform_read_denied`, and PostgreSQL resolves a function
    //                                in a `USING` expression when `CREATE POLICY` is parsed, so an
    //                                early run fails at `42883`
    //   chain tables before policies the derived shared-plane set on a bare install is sol's OWN two
    //                                chain relations, because sol registers both models by module
    //                                evaluation, so an early run fails at `42P01` on `ALTER TABLE`
    //   table before the append      the append migration's grants and revokes name
    //                                `tenant_audit_logs`
    //
    // `finalizeNewMigrations` seals this sequence into the timestamps, which is the only thing
    // `migration:run` reads, so the array order IS the execution order.
    const at = (id: string) => {
      const index = plan.indexOf(id as (typeof plan)[number])
      assert.isAbove(index, -1, `${id} must be in the plan`)
      return index
    }
    const auditTable = at('create_tenant_audit_logs_table')
    const wormTable = at('create_worm_ledger_table')
    const ledger = at('create_platform_session_ledger')
    const functions = at('create_platform_plane_functions')
    const append = at('create_audit_chain_append')
    const sharedPlane = at(
      PLANE_ROW_SCOPE.backoffice.rowScope ? PLANE_ROW_SCOPE.backoffice.installedBy : 'unreachable'
    )

    assert.isAbove(functions, ledger, 'the functions read the ledger relations')
    assert.isAbove(sharedPlane, functions, 'the policies name the functions, resolved at CREATE')
    assert.isAbove(sharedPlane, auditTable, 'the policies are applied TO the chain tables')
    assert.isAbove(sharedPlane, wormTable, 'the policies are applied TO the chain tables')
    assert.isAbove(append, auditTable, 'the append grants name tenant_audit_logs')
  })

  test("sol's OWN chain tables are in the plan, because sol registers their models itself", ({
    assert,
  }) => {
    // THE MEMBERSHIP HALF, and it is the half whose absence made a clean install unmigratable. These
    // two are not a `--with=audit` feature any more: decision 11 of `13-audit-worm.md` section 8
    // makes them per-tenant shared-plane relations SOL owns, `registerModel` is called in each
    // model's own module body, and `assertSolChainModelsRegistered` refuses a boot that cannot see
    // them. So every host's derived set contains both relations, every host's shared-plane migration
    // renders policies for both, and a host whose plan omitted the tables met `42P01`.
    //
    // Derived from `SOL_CHAIN_MODELS` rather than typed, so a third chain table added to that array
    // turns this red instead of arriving as a relation with no table and no policy.
    for (const model of SOL_CHAIN_MODELS) {
      const table = (model as unknown as { table: string }).table
      const named = plan.filter((id) => id.includes(table))
      assert.lengthOf(
        named,
        1,
        `exactly one migration of the plan must create ${table}; the plan is ${plan.join(', ')}`
      )
    }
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
