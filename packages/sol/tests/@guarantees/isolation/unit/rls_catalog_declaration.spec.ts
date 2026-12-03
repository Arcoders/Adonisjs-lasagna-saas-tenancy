import { readFileSync } from 'node:fs'
import { test } from '@japa/runner'
import {
  RLS_CATALOG_COLUMNS,
  PROBED_RELKINDS,
  buildCatalogProjection,
  probeRlsCatalog,
  assertRowScopeRlsPresent,
  type RlsCatalogReport,
  type RlsVerdict,
} from '../../../../src/isolation/rls_boot_probe.js'
import { PLANE_ROW_SCOPE } from '../../../../src/isolation/plane_row_scope.js'
import { PLANE_POLICY_NAMES, renderPoliciesFor } from '../../../../src/isolation/plane_migration.js'
import type { SharedPlaneRelation } from '../../../../src/isolation/shared_plane_relation.js'
import type { ProtectedRelation } from '../../../../src/isolation/protected_relation.js'
import { TENANT_NULL_MEANINGS } from '../../../../src/types/tenant_null.js'
import {
  snapshotIsthmusCounters,
  __resetIsthmusCounters,
  __resetIsthmusRateLimit,
  __setIsthmusDispatcherForTests,
} from '../../../../src/isthmus/audit.js'

/**
 * ISO-08's declaration, ISO-07's report, and the readers they exist to make possible.
 *
 * EVERY CASE GOES THROUGH `probeRlsCatalog` AND NOT THROUGH A HAND-BUILT REPORT, which is a change
 * ISO-07 forced and an improvement. While the probe returned rows, a spec could hand the assertion a
 * literal; now the only accessor is a total function, so the honest way to drive the assertion is to
 * drive the probe, and the price is a stand-in Lucid per case. What it buys is that each case
 * exercises the whole path: the projection built from the declaration, the decoding of every field
 * from the wire spellings PostgreSQL actually uses, the verdict, and the refusal.
 *
 * WHAT IS WITNESSED HERE AND WHAT CANNOT BE. The declaration, the projection, the decoders, the
 * verdict, the role comparison and ISO-09's armed catalog guard are pure reads over values and are
 * complete here. What is NOT here is the half ISO-07's guard field says plainly cannot be: the
 * engine-level facts, that `ENABLE ROW LEVEL SECURITY` and `FORCE ROW LEVEL SECURITY` really do apply
 * to a partitioned parent and that `pg_policies` renders a qualifier the way these fixtures spell it,
 * need a real PostgreSQL, and this repository has no integration tier yet. ISO-07 says the tier is
 * part of the guard and not an implementation detail of it. So the SQL text is held by the
 * projection's derivation from the declaration, by the assertion below that the relation kinds reach
 * the query as a bound parameter, and by `check-rls-catalog-projection.mjs`. The engine's agreement
 * with it is owed to the tier that arrives with ISO-13's fault injection, and that is a named gap.
 */

const BACKOFFICE_GUC = PLANE_ROW_SCOPE.backoffice.guc

const RELATION: ProtectedRelation = {
  plane: 'backoffice',
  relation: 'tenant_invoices',
  tenantColumn: 'tenant_id',
  tenantNull: 'not-null',
  model: 'FixtureInvoice',
}

/** A relation the probe was never asked about, for ISO-07's totality. */
const UNASKED: ProtectedRelation = { ...RELATION, relation: 'tenant_ledger_entries' }

/** A policy's qualifier as the catalog renders the call both shipped stubs write. */
const reading = (guc: string) =>
  `(tenant_id = nullif(current_setting('${guc}'::text, true), ''::text))`

/**
 * One RAW catalog row, in the wire shape, so the decoders are on the path.
 *
 * The keys are the declaration's keys because ISO-08 aliases every projected column to the name it
 * was declared under, quoted, which is what deleted the snake-case mapping.
 */
function rawRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    relation: RELATION.relation,
    rowSecurity: true,
    forceRowSecurity: true,
    policyCount: 1,
    scopeColumnNotNull: true,
    scopeColumnPresent: true,
    policyRoles: [{ policy: 'tenant_isolation', roles: ['public'] }],
    policyQuals: [{ policy: 'tenant_isolation', qualifier: reading(BACKOFFICE_GUC), check: null }],
    ...overrides,
  }
}

/** A stand-in Lucid that answers both declared reads and records every call. */
function fakeDb(rows: Record<string, unknown>[], heldRoles: readonly string[] = ['app_user']) {
  const calls: { connection: string; sql: string; bindings: unknown[] }[] = []
  let connections = 0
  return {
    calls,
    connections: () => connections,
    probe: () => calls.find((call) => call.sql.includes('pg_class')),
    connection(name: string) {
      connections += 1
      return {
        async rawQuery(sql: string, bindings: unknown[] = []) {
          calls.push({ connection: name, sql, bindings })
          if (sql.includes('pg_has_role'))
            return { rows: heldRoles.map((rolname) => ({ rolname })) }
          return { rows }
        },
      }
    },
  }
}

/** Drive the real probe over a stand-in and hand back the report it built. */
async function reportFor(
  rows: Record<string, unknown>[],
  heldRoles: readonly string[] = ['app_user']
): Promise<RlsCatalogReport> {
  return probeRlsCatalog(
    fakeDb(rows, heldRoles),
    'backoffice_conn',
    'backoffice',
    [RELATION.relation],
    'tenant_id'
  )
}

/** How many times `guard.rls_guc_name` has been counted as a rejection. */
function gucTrips(): number {
  return snapshotIsthmusCounters().rejected.find((r) => r.id === 'guard.rls_guc_name')?.value ?? 0
}

const isthmusSetup = () => {
  __setIsthmusDispatcherForTests(async () => {})
  __resetIsthmusCounters()
  __resetIsthmusRateLimit()
  return () => {
    __setIsthmusDispatcherForTests(undefined)
    __resetIsthmusCounters()
    __resetIsthmusRateLimit()
  }
}

test.group('ISO-08 the catalog read is one declaration', (group) => {
  group.each.setup(isthmusSetup)

  test('the projection names every declared field as its own key and names nothing else', ({
    assert,
  }) => {
    const projection = buildCatalogProjection()
    const declared = Object.keys(RLS_CATALOG_COLUMNS)
    for (const field of declared) assert.include(projection, `AS "${field}"`)
    // THIS IS THE DERIVATION AND NOT A SPOT CHECK. The count in both directions is what refuses a
    // projection that grew an eighth column the declaration does not carry, which is the spelling
    // ISO-08's mapped type cannot forbid on its own: a mapped type derives, so it stops the row type
    // gaining a member and says nothing about the SQL.
    assert.lengthOf(projection.match(/ AS "/g) ?? [], declared.length)
    assert.sameMembers(declared, [
      'relation',
      'rowSecurity',
      'forceRowSecurity',
      'scopeColumnNotNull',
      // ISO-14's eighth field. It is in this list rather than only in the count, because the count
      // alone would pass over a field renamed in the declaration, and this list is the half a
      // reviewer reads as a diff.
      'scopeColumnPresent',
      'policyCount',
      'policyRoles',
      'policyQuals',
    ])
  })

  test('the probe issues both declared reads on one connection and decodes by the declared keys', async ({
    assert,
  }) => {
    const db = fakeDb([
      {
        relation: RELATION.relation,
        // The wire spellings PostgreSQL actually uses, which is why the decoders exist: 't' for a
        // boolean, NULL for an absent column, and a json aggregate as text.
        rowSecurity: 't',
        forceRowSecurity: true,
        scopeColumnNotNull: null,
        policyCount: '2',
        policyRoles: JSON.stringify([
          { policy: 'tenant_isolation', roles: ['public'] },
          { policy: 'sweep_read', roles: ['conto_sweep'] },
        ]),
        policyQuals: null,
        // An EIGHTH key the declaration does not carry. It must not reach the row, which is the
        // direction the mapped type does hold.
        relrowsecurity: true,
      },
    ])
    const report = await probeRlsCatalog(
      db,
      'backoffice_conn',
      'backoffice',
      [RELATION.relation],
      'tenant_id'
    )

    // ONE connection, TWO reads. ISO-08 asks for the role read to be issued "on the same connection
    // the probe runs on, at the same boot phase", and a caller cannot obtain the report without it.
    assert.equal(db.connections(), 1)
    assert.lengthOf(db.calls, 2)
    assert.isTrue(db.calls.every((call) => call.connection === 'backoffice_conn'))
    assert.isTrue(db.calls.some((call) => call.sql.includes('pg_has_role')))

    const verdict = report.verdictFor(RELATION)
    // NULL IS AN ABSENT COLUMN AND NOT A NULLABLE ONE, and since ISO-14 that is two fields rather
    // than one value doing both jobs. `bool_or` over no rows is NULL, which `decodeBool` reads as
    // false, so `scopeColumnNotNull` alone said the same thing about a column that admits nulls and
    // a column that is not there. `scopeColumnPresent` is the field that separates them, and the
    // refusal below is the absent one by name. The json handed back as text parsed, because the
    // sweep policy's role is on the row.
    assert.equal(verdict.kind, 'unprotected')
    if (verdict.kind !== 'unprotected') return
    assert.isTrue(verdict.row.rowSecurity)
    assert.isTrue(verdict.row.forceRowSecurity)
    assert.isFalse(verdict.row.scopeColumnNotNull)
    assert.isFalse(verdict.row.scopeColumnPresent)
    assert.isTrue(verdict.missing.some((reason) => reason.includes('does not carry the tenant')))
    assert.equal(verdict.row.policyCount, 2)
    // The public pseudo-role became its own arm rather than a role named `public`, and `json_agg`
    // over no rows was NULL and not an empty array.
    assert.deepEqual(verdict.row.policyRoles, [
      { policy: 'tenant_isolation', grant: 'public' },
      { policy: 'sweep_read', grant: 'roles', roles: ['conto_sweep'] },
    ])
    assert.deepEqual(verdict.row.policyQuals, [])
    // The eighth key the declaration does not carry is not on the row.
    assert.sameMembers(Object.keys(verdict.row), Object.keys(RLS_CATALOG_COLUMNS))
  })
})

test.group('ISO-07 the report answers for every relation it was asked about', (group) => {
  group.each.setup(isthmusSetup)

  test('a relation the report holds no row for answers not-found, by construction', async ({
    assert,
  }) => {
    // THE WHOLE INVARIANT IN ONE CASE. The carried probe returned an array, so a relation the query
    // never covered was absent from the result in exactly the way a relation with no policy is
    // absent, and reading an empty collection as a pass is the habit this replaces. There is no
    // collection here to misread: `verdictFor` is total and cannot return undefined.
    const report = await reportFor([rawRow()])
    assert.equal(report.verdictFor(RELATION).kind, 'protected')
    assert.deepEqual(report.verdictFor(UNASKED), { kind: 'not-found' })
  })

  test('not-found is a FAILURE and not a pass', async ({ assert }) => {
    // ISO-07's fail posture: a relation that was declared and cannot be found is either a typo or a
    // relation kind the probe does not cover, and both are reasons to stop. The refusal names the
    // relkind set, because "outside PROBED_RELKINDS" is the one of those two causes an operator
    // cannot guess from the relation's own name.
    const report = await reportFor([rawRow()])
    assert.throws(
      () => assertRowScopeRlsPresent(report, [UNASKED]),
      /did not find it[\s\S]*PROBED_RELKINDS/
    )
    assert.throws(
      () => assertRowScopeRlsPresent(report, [UNASKED]),
      /is a FAILURE and never a pass/
    )
  })

  test('the verdict is a discriminated OBJECT, so a string comparison does not compile', async ({
    assert,
  }) => {
    // What the object forces, in ISO-07's own words. It does NOT make a truthiness test a compile
    // error: that diagnostic fires on a function reference or a regexp literal, not on a call whose
    // type is an object union, and there is no `strict-boolean-expressions` rule in this
    // configuration. What it DOES force is that the shape cannot be guessed from a habit.
    const verdict: RlsVerdict = (await reportFor([rawRow()])).verdictFor(RELATION)
    // @ts-expect-error an object type and a string literal have no overlap, so this is an error
    assert.isFalse(verdict === 'protected')
    assert.equal(verdict.kind, 'protected')
  })

  test('unprotected carries the row that says why, and every reason it found', async ({
    assert,
  }) => {
    const report = await reportFor([
      rawRow({ rowSecurity: false, forceRowSecurity: false, scopeColumnNotNull: false }),
    ])
    const verdict = report.verdictFor(RELATION)
    assert.equal(verdict.kind, 'unprotected')
    if (verdict.kind !== 'unprotected') return
    assert.lengthOf(verdict.missing, 3)
    assert.equal(verdict.row.relation, RELATION.relation)
    // The refusal carries all of them at once rather than the first, so one deploy fixes one boot.
    assert.throws(
      () => assertRowScopeRlsPresent(report, [RELATION]),
      /ROW LEVEL SECURITY is not ENABLED; it is not FORCED/
    )
  })

  test('the relation kinds reach the query as a BOUND PARAMETER and include the partitioned parent', async ({
    assert,
  }) => {
    // THE DEFECT'S SUBJECT, held one tier below where it can be proven. The carried query pinned
    // `c.relkind = 'r'`, and a partitioned parent is `'p'`, which is where ENABLE and FORCE ROW LEVEL
    // SECURITY apply, so a partitioned money table under a correct policy was absent exactly as a
    // table with no policy is absent. What a unit run CAN see is that the set is a parameter and
    // carries 'p'; that the engine then behaves as described needs the integration tier ISO-07's
    // guard field names, and this file's header says so rather than implying the gap is covered.
    assert.deepEqual([...PROBED_RELKINDS], ['r', 'p'])
    const db = fakeDb([rawRow()])
    await probeRlsCatalog(db, 'c', 'backoffice', [RELATION.relation], 'tenant_id')
    const probe = db.probe()
    assert.isDefined(probe)
    assert.notInclude(probe!.sql, "relkind = 'r'")
    assert.include(probe!.sql, 'c.relkind = ANY(?)')
    // Bindings, in the order the fixed text spells them: the scope column out of the CTE, then the
    // schema, then the relation kinds, then the relation names.
    assert.deepEqual(probe!.bindings, ['tenant_id', 'backoffice', ['r', 'p'], [RELATION.relation]])
  })

  test('the host override reaches the query, and narrowing it brings the blind spot back', async ({
    assert,
  }) => {
    // The override `06-isolation.md` section 7's decision 4 says "exists for the case where somebody
    // has a reason", and what it costs when used is the blind spot the default removes. It is a
    // parameter and not a configuration field, which the constant's docblock measures.
    const db = fakeDb([rawRow()])
    await probeRlsCatalog(db, 'c', 'backoffice', [RELATION.relation], 'tenant_id', ['r'])
    assert.deepEqual(db.probe()!.bindings[2], ['r'])
  })
})

test.group('ISO-08 a policy nothing can satisfy is not protection', (group) => {
  group.each.setup(isthmusSetup)

  test('a policy restricted to a role this connection does not hold refuses the boot', async ({
    assert,
  }) => {
    // THE BRANCH ISO-08 EXISTS FOR, and the one `policyCount` cannot see: one policy, so the count
    // is satisfied, restricted to a role nothing in this process can be, so it filters nothing for
    // this connection and the relation is read unfiltered.
    const report = await reportFor([
      rawRow({ policyRoles: [{ policy: 'conto_sweep_read', roles: ['conto_sweep'] }] }),
    ])
    assert.throws(
      () => assertRowScopeRlsPresent(report, [RELATION]),
      /grants a role this connection holds/
    )
    assert.throws(() => assertRowScopeRlsPresent(report, [RELATION]), /held: app_user/)
  })

  test('the same policy passes once the connection holds the role', async ({ assert }) => {
    const report = await reportFor(
      [rawRow({ policyRoles: [{ policy: 'conto_sweep_read', roles: ['conto_sweep'] }] })],
      ['app_user', 'conto_sweep']
    )
    assert.doesNotThrow(() => assertRowScopeRlsPresent(report, [RELATION]))
  })

  test('a role read that came back empty is no role held and not every role held', async ({
    assert,
  }) => {
    const restricted = await reportFor(
      [rawRow({ policyRoles: [{ policy: 'conto_sweep_read', roles: ['conto_sweep'] }] })],
      []
    )
    assert.throws(() => assertRowScopeRlsPresent(restricted, [RELATION]), /held: none/)
    // And the fail-closed reading is not a blanket refusal: a public policy is satisfied whatever
    // the role read returned, which is why both shipped stubs keep booting.
    const publicPolicy = await reportFor([rawRow()], [])
    assert.doesNotThrow(() => assertRowScopeRlsPresent(publicPolicy, [RELATION]))
  })

  test('the four carried facts still refuse, so the role sentence never masks a missing policy', async ({
    assert,
  }) => {
    const report = await reportFor([rawRow({ policyCount: 0, policyRoles: [], policyQuals: [] })])
    assert.throws(() => assertRowScopeRlsPresent(report, [RELATION]), /it has no RLS policy/)
  })
})

test.group("ISO-09's catalog GUC guard, armed", (group) => {
  group.each.setup(isthmusSetup)

  test('a policy reading another setting refuses the boot naming both names and trips the guard', async ({
    assert,
  }) => {
    // THE EXPENSIVE CASE. An upgrade renamed the setting in `PLANE_ROW_SCOPE`, the applied policy
    // still reads the old one, and the setter now sets the new one, so every read of this relation
    // returns zero rows with no error. Both halves are individually correct and nothing else in this
    // package can see the state.
    const report = await reportFor([
      rawRow({
        policyQuals: [
          { policy: 'tenant_isolation', qualifier: reading('app.old_tenant_id'), check: null },
        ],
      }),
    ])
    assert.throws(
      () => assertRowScopeRlsPresent(report, [RELATION]),
      /"tenant_isolation" reads "app\.old_tenant_id"/
    )
    assert.throws(
      () => assertRowScopeRlsPresent(report, [RELATION]),
      new RegExp(`this plane declares "${BACKOFFICE_GUC.replace('.', '\\.')}"`)
    )
    assert.isAbove(gucTrips(), 0)
  })

  test('a relation no policy of which reads the declared setting refuses the boot', async ({
    assert,
  }) => {
    // The other shape in ISO-09's guard field: a host override "names a GUC no policy reads". It
    // cannot be folded into the case above, because an override to a name nothing mentions leaves no
    // mismatching name to find.
    const report = await reportFor([
      rawRow({
        policyQuals: [
          {
            policy: 'platform_read',
            qualifier: `(SELECT central.sol_platform_read_allowed('audit'::text, 'tenant_invoices'::text))`,
            check: null,
          },
        ],
      }),
    ])
    assert.throws(() => assertRowScopeRlsPresent(report, [RELATION]), /not one of them reads/)
    assert.isAbove(gucTrips(), 0)
  })

  test('a platform policy beside a tenant policy is admitted, because its qualifier names a function', async ({
    assert,
  }) => {
    // NOT REFUSING THIS IS THE DELIBERATE HALF. A rendered platform policy's qualifier names only
    // its check function, which the cross-tenant review printed as `pg_policies` returns it, so
    // refusing a policy that reads no setting would refuse every host that installed ISO-13.
    const report = await reportFor([
      rawRow({
        policyCount: 2,
        policyRoles: [
          { policy: 'tenant_isolation', roles: ['public'] },
          { policy: 'platform_read', roles: ['public'] },
        ],
        policyQuals: [
          { policy: 'tenant_isolation', qualifier: reading(BACKOFFICE_GUC), check: null },
          {
            policy: 'platform_read',
            qualifier: `(SELECT central.sol_platform_read_allowed('audit'::text, 'tenant_invoices'::text))`,
            check: null,
          },
        ],
      }),
    ])
    assert.doesNotThrow(() => assertRowScopeRlsPresent(report, [RELATION]))
    assert.equal(gucTrips(), 0)
  })

  test('the setting is read out of WITH CHECK as well as out of USING', async ({ assert }) => {
    // A policy written `FOR INSERT` has no `USING` clause at all, so `polqual` is null and the whole
    // tenant predicate lives in `polwithcheck`. Reading the qualifier alone would make the
    // write-side policy of a correctly installed host name no setting, and the refusal above would
    // fire on it.
    const report = await reportFor([
      rawRow({
        policyQuals: [{ policy: 'tenant_insert', qualifier: null, check: reading(BACKOFFICE_GUC) }],
      }),
    ])
    assert.doesNotThrow(() => assertRowScopeRlsPresent(report, [RELATION]))
    assert.equal(gucTrips(), 0)
  })

  test('neither shipped stub carries a setting of its own: both READ the record', ({ assert }) => {
    // THE NULL MUTANT, AND IT READS THE STUBS RATHER THAN A FIXTURE. The refusals above are only
    // safe to ship if what sol itself installs passes them, and the one way to know is to read the
    // text the host will run.
    //
    // WHAT THIS ASSERTED BEFORE ISO-10 AND WHY THE NEW FORM IS STRONGER. It used to require
    // `const GUC = '<the record's value>'` in each stub, so renaming a setting in `PLANE_ROW_SCOPE`
    // without re-rendering the stub turned it red. That is a comparison between two spellings of one
    // fact, and it could only ever catch the rename AFTER somebody had made the two disagree. ISO-10
    // takes the second spelling away: each stub names the published const, so there is no literal
    // left to disagree with the record, and what this test holds now is that absence. The rename
    // mutant is no longer representable rather than merely detected, which is the difference between
    // ISO-10's mechanism and the check it replaces.
    // THE TWO PLANES ARE NO LONGER SYMMETRIC, AND THE ASYMMETRY IS THE POINT, changed 2026-11-05.
    // The TENANT plane gives each tenant its own schema, so its stub renders one policy over the
    // relations of the schema it is applied to and still carries the statement itself; what ISO-10
    // took from it is the LITERAL, so it reads the published const. The BACKOFFICE plane holds every
    // tenant's rows in one table, so finding 3 of the round of 2026-11-04 moved its whole statement
    // set into `renderRegisteredRelationPolicies`, derived from the registered models. There is no
    // setting, no `current_setting` and no `CREATE POLICY` left in that file to compare against the
    // record, and this test therefore asserts their ABSENCE. That is a STRONGER claim than the one it
    // replaces: a second spelling is not merely held equal to the first, there is no second spelling
    // to hold. The positive half has not been dropped, it moved one layer down to the renderer, which
    // the next test asserts against the record directly.
    const tenantStub = readFileSync(
      new URL('../../../../stubs/migrations/enable_rls_tenant_isolation.stub', import.meta.url),
      'utf8'
    )
    const codeOf = (source: string) =>
      source
        .split('\n')
        .filter((line) => !/^\s*(\*|\/\/|\/\*)/.test(line))
        .join('\n')

    assert.include(tenantStub, `const GUC = DEFAULT_RLS_GUC`)
    // The literal is gone from the CODE. It survives in the prose above, where the docblock tells
    // an operator which setting to look for, so the region tested is the code and not the file.
    assert.notInclude(codeOf(tenantStub), `'${PLANE_ROW_SCOPE.tenant.guc}'`)
    assert.include(tenantStub, 'current_setting')
    // No `TO` clause, so the policy is public and ISO-08's role comparison is satisfied for free,
    // which is the claim that docblock makes about a sol-only host. The region between the verb
    // and the first clause is where a `TO` would have to sit, and reading the whole file for
    // ` TO ` would match the prose above the code.
    const created = tenantStub.slice(
      tenantStub.indexOf('CREATE POLICY'),
      tenantStub.indexOf('USING')
    )
    assert.isAbove(created.length, 0)
    assert.notInclude(created, ' TO ')

    const backofficeStub = readFileSync(
      new URL('../../../../stubs/migrations/enable_rls_backoffice_isolation.stub', import.meta.url),
      'utf8'
    )
    const backofficeCode = codeOf(backofficeStub)
    // THE ABSENCES, each of which was a line in this file before the repair. A setting named here
    // could disagree with the record; a `current_setting` here would be a predicate written twice;
    // a `CREATE POLICY` here would be the statement set this stub used to carry as a hand-edited
    // `TABLES` array, which is what left seven departed relations reading as protected.
    assert.notInclude(backofficeCode, 'const GUC')
    assert.notInclude(backofficeCode, PLANE_ROW_SCOPE.backoffice.guc)
    assert.notInclude(backofficeCode, 'current_setting')
    assert.notInclude(backofficeCode, 'CREATE POLICY')
    assert.notInclude(backofficeCode, 'TABLES')
    // And the one thing it DOES carry, so the absences above cannot be satisfied by an empty file:
    // it calls the renderer, in both directions.
    assert.include(backofficeCode, 'renderRegisteredRelationPolicies()')
    assert.include(backofficeCode, 'dropRegisteredRelationPolicies()')
    // AND IT SAYS WHAT IT COVERED, which is finding 11 of the consolidated round of 2026-11-05.
    // The statements are rendered from the migrating process's model registry, so what a host
    // applies is the set of shared-plane models that process happened to import, and a host whose
    // model is imported lazily by a controller got policies for sol's two chain relations, applied
    // them, recorded the migration as applied, and left its own relation with no row security at
    // all. Sol cannot enumerate a host's models, because it never imports a host's files, which is
    // the property ISO-01's registration seam exists to preserve. What it can stop doing is
    // applying a short set in SILENCE, so the migration names the relations it covered and says
    // what a missing one means.
    //
    // ON A CHANNEL SOMETHING READS, which is finding 14 of the round of 2026-11-06 and why this
    // assertion changed. The repair wrote the diagnostic as a `DO $sol$ BEGIN RAISE NOTICE ... END
    // $sol$`, and a PostgreSQL NOTICE is an asynchronous message delivered to the connection:
    // node-postgres emits it on its client's `notice` event, and knex subscribes to no such event,
    // Lucid exposes none, and nothing in sol listens. So the message was issued and reached nobody,
    // which is the R4 shape inside the repair written to end a silence. This spec asserted the
    // SQL spelling, so it pinned the broken channel rather than the property, and it is now the
    // `console.log` that `node ace migration:run` actually shows. The coverage call and the sentence
    // a host has to read are what matter and both are still asserted.
    assert.include(backofficeCode, 'registeredRelationPolicyCoverage()')
    assert.include(backofficeCode, 'console.log(')
    assert.notInclude(backofficeCode, 'RAISE NOTICE')
    assert.include(backofficeCode, 'NO row security')
  })

  test('the RENDERER is where the backoffice policy now names the record setting', ({ assert }) => {
    // THE POSITIVE WITNESS, AND WITHOUT IT THE TEST ABOVE WOULD BE WEAKER THAN WHAT IT REPLACED.
    // Asserting that the stub names no setting says nothing about whether the policy a host actually
    // applies names the right one: an empty renderer satisfies every absence. So the property ISO-10
    // is about, that the applied predicate reads the plane's declared setting and that there is one
    // place for that fact to live, is asserted here against `PLANE_ROW_SCOPE` itself. This is the
    // same sentence the old stub-side assertion made, read one layer down, where the fact moved.
    const entry = PLANE_ROW_SCOPE.backoffice
    assert.isTrue(entry.rowScope, 'the shared plane carries a row scope by declaration')
    const declaration: SharedPlaneRelation = {
      scope: 'per-tenant',
      relation: 'invoices',
      tenantColumn: 'tenant_id',
      tenantNull: 'not-null',
      platformRead: { grant: 'shared-plane:read' },
      model: 'Invoice',
    }
    const out = renderPoliciesFor(declaration, 'bo_schema', 'central_schema')
    const tenantPolicy = out.find((statement) =>
      statement.startsWith(`CREATE POLICY ${PLANE_POLICY_NAMES.tenant} `)
    )
    assert.isDefined(tenantPolicy, JSON.stringify(out))
    assert.include(tenantPolicy!, `current_setting('${entry.guc}', true)`)
    // The literal is not written here either: the expectation above is built FROM the record, so a
    // rename in `PLANE_ROW_SCOPE` moves both sides of this comparison together and this test cannot
    // be the second spelling it exists to forbid.
    assert.notInclude(tenantPolicy!, ' TO ')
  })

  test('every sol import a shipped stub makes names a symbol an entry publishes', ({ assert }) => {
    // THE GAP THIS CLOSES IS NOT ISO-10's AND IS WORTH ONE TEST ANYWAY: nothing in this repository
    // COMPILES a stub. They are templates under `package.json`'s `files`, outside every
    // `tsconfig.json` `include`, so a stub importing a name no entry publishes typechecks nowhere
    // and ships. ISO-10 made that reachable rather than theoretical, because rendering the schema
    // and the setting out of the literals is what gave these templates sol imports in the first
    // place. The committed goldens are the specification under ABI-01, so holding each import
    // against them is the cheapest real control available at this tier, and it is the one that would
    // have caught a typo in `DEFAULT_BACKOFFICE_RLS_GUC` before a host's migration did.
    // `audit` JOINED ON 2026-12-03 AND THIS TEST IS WHAT MADE IT JOIN. WRM-05's two chain-table
    // stubs now import `renderImmutabilityTriggers` and `dropImmutabilityTriggers` from
    // `@adonisjs-lasagna/sol/audit`, which is a third entry, and this map knew two: the run went red
    // on `imports from an entry this test has no golden for`, which is the hand-listed map doing
    // exactly what it should rather than silently passing over an entry nobody holds. A fourth entry
    // hits the same wall and gets the same sentence.
    const entryGolden = {
      '': 'sol.api.md',
      'isolation': 'sol.isolation.api.md',
      'audit': 'sol.audit.api.md',
    } as const
    const goldens = new Map(
      Object.entries(entryGolden).map(([entry, file]) => [
        entry,
        readFileSync(new URL(`../../../../etc/${file}`, import.meta.url), 'utf8'),
      ])
    )
    const stubs = [
      'stubs/migrations/enable_rls_tenant_isolation.stub',
      'stubs/migrations/enable_rls_backoffice_isolation.stub',
      'stubs/migrations/create_tenants_table.stub',
      'stubs/migrations/create_tenant_audit_logs_table.stub',
      'stubs/migrations/create_worm_ledger_table.stub',
      'stubs/migrations/add_maintenance_to_tenants_table.stub',
    ]
    let checked = 0
    for (const path of stubs) {
      const source = readFileSync(new URL(`../../../../${path}`, import.meta.url), 'utf8')
      const imports = source.matchAll(
        /import\s+(?:type\s+)?\{([^}]+)\}\s+from\s+'@adonisjs-lasagna\/sol(?:\/([a-z]+))?'/g
      )
      for (const match of imports) {
        const entry = match[2] ?? ''
        const golden = goldens.get(entry)
        assert.isDefined(
          golden,
          `${path} imports from an entry this test has no golden for: ${entry}`
        )
        for (const raw of match[1]!.split(',')) {
          const name = raw.trim()
          if (name === '') continue
          checked++
          assert.include(
            golden!,
            name,
            `${path} imports ${name} from @adonisjs-lasagna/sol${entry === '' ? '' : `/${entry}`}, which that entry's golden does not publish`
          )
        }
      }
    }
    // A run that checked nothing reports the same green as a clean tree, which is the shape this
    // bundle has been bitten by at the level of the probe, so the count is asserted too.
    assert.isAbove(checked, 0, 'no stub imports anything from sol, so this test read nothing')
  })
})

test.group('ISO-14 the column shape is held against the declaration, both ways', (group) => {
  group.each.setup(isthmusSetup)

  /** The same relation with another meaning declared, which is the only thing these cases vary. */
  const declaring = (meaning: ProtectedRelation['tenantNull']): ProtectedRelation => ({
    ...RELATION,
    tenantNull: meaning,
  })

  test('not-null over a nullable column refuses, naming the declaration and the column', async ({
    assert,
  }) => {
    // The direction that already refused before ISO-14, kept as a case because the mechanism under
    // it changed: it used to be an unconditional NOT NULL requirement and is now a comparison, so
    // the same red has to be re-earned rather than assumed to have survived.
    const report = await reportFor([rawRow({ scopeColumnNotNull: false })])
    const verdict = report.verdictFor(declaring('not-null'))
    assert.equal(verdict.kind, 'unprotected')
    if (verdict.kind !== 'unprotected') return
    assert.lengthOf(verdict.missing, 1)
    assert.include(verdict.missing[0]!, 'is nullable')
    assert.include(verdict.missing[0]!, "tenantNull = 'not-null'")
    assert.include(verdict.missing[0]!, 'requires the column to be NOT NULL')
  })

  test('a nullable meaning over a NOT NULL column refuses too, which is the new direction', async ({
    assert,
  }) => {
    // THE HALF A ONE-DIRECTIONAL CHECK WOULD MISS, and it is the reason ISO-14's comparison is
    // written as an equality against the declared shape rather than as "require NOT NULL unless the
    // meaning says otherwise". A relation declared `unattributed` whose column is NOT NULL cannot
    // hold the row the declaration is about: the platform ingest it was declared for raises on
    // every insert, and the model, the renderer and the policies all go on describing a row that
    // cannot exist. Nothing else in this package can see that state, because each half is
    // individually legal.
    const report = await reportFor([rawRow({ scopeColumnNotNull: true })])
    for (const meaning of ['unattributed', 'shared-default'] as const) {
      const verdict = report.verdictFor(declaring(meaning))
      assert.equal(verdict.kind, 'unprotected')
      if (verdict.kind !== 'unprotected') continue
      assert.lengthOf(verdict.missing, 1)
      assert.include(verdict.missing[0]!, 'is NOT NULL while the model declares')
      assert.include(verdict.missing[0]!, `tenantNull = '${meaning}'`)
      assert.include(verdict.missing[0]!, 'requires the column to be nullable')
    }
  })

  test('THE NULL MUTANT: a nullable column under a nullable meaning is protected', async ({
    assert,
  }) => {
    // This is the case that was a boot refusal before this commit and is correct after it, so it is
    // the one that says the change has reach rather than only strictness. `AUDIT-2026-09-14.md`'s
    // finding 18 named two Conto relations in exactly this state, a nullable tenant column with no
    // legal declaration; this is what they look like once they have one.
    const report = await reportFor([rawRow({ scopeColumnNotNull: false })])
    for (const meaning of ['unattributed', 'shared-default'] as const) {
      assert.equal(report.verdictFor(declaring(meaning)).kind, 'protected')
      assert.doesNotThrow(() => assertRowScopeRlsPresent(report, [declaring(meaning)]))
    }
  })

  test('an ABSENT column is its own reason and never the nullable one', async ({ assert }) => {
    // The hole ISO-14 would have opened without ISO-08's eighth field, written as a case because
    // the mistake is cheap to make again: with `scopeColumnPresent` gone, a relation that does not
    // carry its tenant column at all reads `scopeColumnNotNull === false`, which under two of the
    // three meanings is the CORRECT shape, so the comparison that exists to hold the declaration
    // against the catalog would have admitted it. Both meanings are driven here, because the one
    // that admits nulls is the one where the conflation pays.
    const report = await reportFor([
      rawRow({ scopeColumnNotNull: false, scopeColumnPresent: false }),
    ])
    for (const meaning of ['unattributed', 'shared-default', 'not-null'] as const) {
      const verdict = report.verdictFor(declaring(meaning))
      assert.equal(verdict.kind, 'unprotected')
      if (verdict.kind !== 'unprotected') continue
      assert.lengthOf(verdict.missing, 1)
      assert.include(verdict.missing[0]!, 'does not carry the tenant column')
      assert.notInclude(verdict.missing[0]!, 'requires the column to be')
    }
  })

  test('a meaning outside the vocabulary does not compile', ({ assert }) => {
    // The compile half, which is what makes the record total rather than merely exhaustive today.
    // `TENANT_NULL_MEANINGS` is the closed array and `TenantNullMeaning` is read off it, so a fourth
    // meaning has to be added to the array, and `TENANT_NULL_COLUMN_SHAPE`'s `satisfies` then fails
    // in the same build. What a spec can witness from outside the module is the other end of that
    // tie: the relation cannot carry a meaning the array does not.
    const relation: ProtectedRelation = {
      ...RELATION,
      // @ts-expect-error 'every-tenant' is not a member of TENANT_NULL_MEANINGS
      tenantNull: 'every-tenant',
    }
    assert.isDefined(relation)
    assert.deepEqual([...TENANT_NULL_MEANINGS], ['not-null', 'unattributed', 'shared-default'])
  })
})
