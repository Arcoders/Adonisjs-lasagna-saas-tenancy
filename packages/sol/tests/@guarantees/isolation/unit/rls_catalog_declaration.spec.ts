import { readFileSync } from 'node:fs'
import { test } from '@japa/runner'
import {
  RLS_CATALOG_COLUMNS,
  buildCatalogProjection,
  probeRlsCatalog,
  assertRowScopeRlsPresent,
  type PolicyGrant,
  type PolicyQualifier,
  type RlsCatalogProbe,
  type RlsCatalogRow,
} from '../../../../src/isolation/rls_boot_probe.js'
import { PLANE_ROW_SCOPE } from '../../../../src/isolation/plane_row_scope.js'
import type { ProtectedRelation } from '../../../../src/isolation/protected_relation.js'
import {
  snapshotIsthmusCounters,
  __resetIsthmusCounters,
  __resetIsthmusRateLimit,
  __setIsthmusDispatcherForTests,
} from '../../../../src/isthmus/audit.js'

/**
 * ISO-08's declaration and the two readers it exists to make possible.
 *
 * WHAT IS WITNESSED HERE AND WHAT CANNOT BE. The declaration, the projection built from it, the
 * decoding of every field, the role comparison and ISO-09's armed catalog guard are all pure reads
 * over values, so they belong in the unit tier and they are complete here. What is NOT here is the
 * half ISO-07's guard field says plainly cannot be: the engine-level facts, that `pg_policies`
 * renders a qualifier the way these fixtures spell it and that the runtime role may read the view at
 * all, need a real PostgreSQL, and this repository has no integration tier yet. So the SQL text is
 * held by the projection's derivation from the declaration and by
 * `check-rls-catalog-projection.mjs`, and the engine's agreement with it is owed to the tier that
 * arrives with ISO-13's fault injection. That is a named gap and not a covered one.
 */

const BACKOFFICE_GUC = PLANE_ROW_SCOPE.backoffice.guc

const RELATION: ProtectedRelation = {
  plane: 'backoffice',
  relation: 'tenant_invoices',
  tenantColumn: 'tenant_id',
  model: 'FixtureInvoice',
}

/** A policy whose qualifier reads one setting, spelled the way the catalog renders the stubs. */
function policyReading(name: string, guc: string): PolicyQualifier {
  return {
    policy: name,
    qualifier: `(tenant_id = nullif(current_setting('${guc}'::text, true), ''::text))`,
    check: null,
  }
}

/** A fully protected row, which each test then spoils in exactly one way. */
function row(overrides: Partial<RlsCatalogRow> = {}): RlsCatalogRow {
  return {
    relation: RELATION.relation,
    rowSecurity: true,
    forceRowSecurity: true,
    policyCount: 1,
    scopeColumnNotNull: true,
    policyRoles: [{ policy: 'tenant_isolation', grant: 'public' }],
    policyQuals: [policyReading('tenant_isolation', BACKOFFICE_GUC)],
    ...overrides,
  }
}

function probeOf(one: RlsCatalogRow, heldRoles: readonly string[] = ['app_user']): RlsCatalogProbe {
  return { rows: [one], heldRoles }
}

/** How many times `guard.rls_guc_name` has been counted as a rejection. */
function gucTrips(): number {
  const entry = snapshotIsthmusCounters().rejected.find((r) => r.id === 'guard.rls_guc_name')
  return entry?.value ?? 0
}

test.group('ISO-08 the catalog read is one declaration', (group) => {
  group.each.setup(() => {
    __setIsthmusDispatcherForTests(async () => {})
    __resetIsthmusCounters()
    __resetIsthmusRateLimit()
    return () => {
      __setIsthmusDispatcherForTests(undefined)
      __resetIsthmusCounters()
      __resetIsthmusRateLimit()
    }
  })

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
      'policyCount',
      'policyRoles',
      'policyQuals',
    ])
  })

  test('the probe issues both declared reads on one connection and decodes by the declared keys', async ({
    assert,
  }) => {
    const calls: { connection: string; sql: string; bindings: unknown[] }[] = []
    let connections = 0
    const db = {
      connection(name: string) {
        connections += 1
        return {
          async rawQuery(sql: string, bindings: unknown[] = []) {
            calls.push({ connection: name, sql, bindings })
            if (sql.includes('pg_has_role')) return { rows: [{ rolname: 'app_user' }] }
            return {
              rows: [
                {
                  relation: 'tenant_invoices',
                  // The wire spellings PostgreSQL actually uses, which is why the decoders exist:
                  // 't' for a boolean, NULL for an absent column, and a json aggregate as text.
                  rowSecurity: 't',
                  forceRowSecurity: true,
                  scopeColumnNotNull: null,
                  policyCount: '2',
                  policyRoles: JSON.stringify([
                    { policy: 'tenant_isolation', roles: ['public'] },
                    { policy: 'sweep_read', roles: ['conto_sweep'] },
                  ]),
                  policyQuals: null,
                  // An EIGHTH key the declaration does not carry. The decoded row must not have it,
                  // which is the direction the mapped type does hold.
                  relrowsecurity: true,
                },
              ],
            }
          },
        }
      },
    }

    const probe = await probeRlsCatalog(
      db,
      'backoffice_conn',
      'backoffice',
      ['tenant_invoices'],
      'tenant_id'
    )

    // ONE connection, TWO reads. ISO-08 asks for the role read to be issued "on the same connection
    // the probe runs on, at the same boot phase", and a caller cannot obtain the rows without it.
    assert.equal(connections, 1)
    assert.lengthOf(calls, 2)
    assert.isTrue(calls.every((call) => call.connection === 'backoffice_conn'))
    assert.isTrue(calls.some((call) => call.sql.includes('pg_class')))
    assert.isTrue(calls.some((call) => call.sql.includes('pg_has_role')))
    assert.deepEqual(calls[0]?.bindings, ['tenant_id', 'backoffice', ['tenant_invoices']])

    assert.deepEqual(probe.heldRoles, ['app_user'])
    const decoded = probe.rows[0]
    assert.sameMembers(Object.keys(decoded ?? {}), Object.keys(RLS_CATALOG_COLUMNS))
    assert.equal(decoded?.rowSecurity, true)
    assert.equal(decoded?.forceRowSecurity, true)
    // NULL is an absent column and not a false one, and both read false here, which is the
    // fail-closed reading the field's own docblock gives.
    assert.equal(decoded?.scopeColumnNotNull, false)
    assert.equal(decoded?.policyCount, 2)
    // `json_agg` handed back as text is parsed, and the public pseudo-role becomes its own arm
    // rather than a role named `public`.
    assert.deepEqual(decoded?.policyRoles as PolicyGrant[], [
      { policy: 'tenant_isolation', grant: 'public' },
      { policy: 'sweep_read', grant: 'roles', roles: ['conto_sweep'] },
    ])
    // `json_agg` over no rows is NULL and not an empty array.
    assert.deepEqual(decoded?.policyQuals, [])
  })
})

test.group('ISO-08 a policy nothing can satisfy is not protection', (group) => {
  group.each.setup(() => {
    __setIsthmusDispatcherForTests(async () => {})
    __resetIsthmusCounters()
    __resetIsthmusRateLimit()
    return () => {
      __setIsthmusDispatcherForTests(undefined)
      __resetIsthmusCounters()
      __resetIsthmusRateLimit()
    }
  })

  test('a policy restricted to a role this connection does not hold refuses the boot', ({
    assert,
  }) => {
    // THE BRANCH ISO-08 EXISTS FOR, and it is the one `policyCount` cannot see: one policy, so the
    // count is satisfied, restricted to a role nothing in this process can be, so it filters nothing
    // for this connection and the relation is read unfiltered.
    const spoiled = row({
      policyRoles: [{ policy: 'conto_sweep_read', grant: 'roles', roles: ['conto_sweep'] }],
    })
    assert.throws(
      () => assertRowScopeRlsPresent(probeOf(spoiled, ['app_user']), [RELATION]),
      /grants a role this connection holds/
    )
    assert.throws(
      () => assertRowScopeRlsPresent(probeOf(spoiled, ['app_user']), [RELATION]),
      /held: app_user/
    )
  })

  test('the same policy passes once the connection holds the role', ({ assert }) => {
    const spoiled = row({
      policyRoles: [{ policy: 'conto_sweep_read', grant: 'roles', roles: ['conto_sweep'] }],
    })
    assert.doesNotThrow(() =>
      assertRowScopeRlsPresent(probeOf(spoiled, ['app_user', 'conto_sweep']), [RELATION])
    )
  })

  test('a role read that came back empty is no role held and not every role held', ({ assert }) => {
    const restricted = row({
      policyRoles: [{ policy: 'conto_sweep_read', grant: 'roles', roles: ['conto_sweep'] }],
    })
    assert.throws(() => assertRowScopeRlsPresent(probeOf(restricted, []), [RELATION]), /held: none/)
    // And the fail-closed reading is not a blanket refusal: a public policy is satisfied whatever
    // the role read returned, which is why both shipped stubs keep booting.
    assert.doesNotThrow(() => assertRowScopeRlsPresent(probeOf(row(), []), [RELATION]))
  })

  test('the four carried facts still refuse first, so the role sentence never masks a missing policy', ({
    assert,
  }) => {
    const noPolicy = row({ policyCount: 0, policyRoles: [], policyQuals: [] })
    assert.throws(
      () => assertRowScopeRlsPresent(probeOf(noPolicy), [RELATION]),
      /it has no RLS policy/
    )
  })
})

test.group("ISO-09's catalog GUC guard, armed", (group) => {
  group.each.setup(() => {
    __setIsthmusDispatcherForTests(async () => {})
    __resetIsthmusCounters()
    __resetIsthmusRateLimit()
    return () => {
      __setIsthmusDispatcherForTests(undefined)
      __resetIsthmusCounters()
      __resetIsthmusRateLimit()
    }
  })

  test('a policy reading another setting refuses the boot naming both names and trips the guard', ({
    assert,
  }) => {
    // THE EXPENSIVE CASE. An upgrade renamed the setting in `PLANE_ROW_SCOPE`, the applied policy
    // still reads the old one, and the setter now sets the new one, so every read of this relation
    // returns zero rows with no error. Both halves are individually correct and nothing else in this
    // package can see the state.
    const stale = row({ policyQuals: [policyReading('tenant_isolation', 'app.old_tenant_id')] })
    assert.throws(
      () => assertRowScopeRlsPresent(probeOf(stale), [RELATION]),
      /"tenant_isolation" reads "app\.old_tenant_id"/
    )
    assert.throws(
      () => assertRowScopeRlsPresent(probeOf(stale), [RELATION]),
      new RegExp(`this plane declares "${BACKOFFICE_GUC.replace('.', '\\.')}"`)
    )
    assert.isAbove(gucTrips(), 0)
  })

  test('a relation no policy of which reads the declared setting refuses the boot', ({
    assert,
  }) => {
    // The other shape in ISO-09's guard field: a host override "names a GUC no policy reads". It
    // cannot be folded into the case above, because an override to a name nothing mentions leaves no
    // mismatching name to find.
    const functionOnly = row({
      policyQuals: [
        {
          policy: 'platform_read',
          qualifier: `(SELECT central.sol_platform_read_allowed('audit'::text, 'tenant_invoices'::text))`,
          check: null,
        },
      ],
    })
    assert.throws(
      () => assertRowScopeRlsPresent(probeOf(functionOnly), [RELATION]),
      /not one of them reads/
    )
    assert.isAbove(gucTrips(), 0)
  })

  test('a platform policy beside a tenant policy is admitted, because its qualifier names a function', ({
    assert,
  }) => {
    // NOT REFUSING THIS IS THE DELIBERATE HALF. A rendered platform policy's qualifier names only
    // its check function, which the cross-tenant review printed as `pg_policies` returns it, so
    // refusing a policy that reads no setting would refuse every host that installed ISO-13.
    const both = row({
      policyCount: 2,
      policyRoles: [
        { policy: 'tenant_isolation', grant: 'public' },
        { policy: 'platform_read', grant: 'public' },
      ],
      policyQuals: [
        policyReading('tenant_isolation', BACKOFFICE_GUC),
        {
          policy: 'platform_read',
          qualifier: `(SELECT central.sol_platform_read_allowed('audit'::text, 'tenant_invoices'::text))`,
          check: null,
        },
      ],
    })
    assert.doesNotThrow(() => assertRowScopeRlsPresent(probeOf(both), [RELATION]))
    assert.equal(gucTrips(), 0)
  })

  test('the setting is read out of WITH CHECK as well as out of USING', ({ assert }) => {
    // A policy written `FOR INSERT` has no `USING` clause at all, so `polqual` is null and the whole
    // tenant predicate lives in `polwithcheck`. Reading the qualifier alone would make the write-side
    // policy of a correctly installed host name no setting, and the refusal above would fire on it.
    const writeOnly = row({
      policyQuals: [
        {
          policy: 'tenant_insert',
          qualifier: null,
          check: `(tenant_id = nullif(current_setting('${BACKOFFICE_GUC}'::text, true), ''::text))`,
        },
      ],
    })
    assert.doesNotThrow(() => assertRowScopeRlsPresent(probeOf(writeOnly), [RELATION]))
    assert.equal(gucTrips(), 0)
  })

  test('both shipped stubs name the setting their plane declares', ({ assert }) => {
    // THE NULL MUTANT, AND IT READS THE STUBS RATHER THAN A FIXTURE. The refusals above are only
    // safe to ship if what sol itself installs passes them, and the one way to know is to read the
    // text the host will run. Renaming a GUC in `PLANE_ROW_SCOPE` without re-rendering the stub
    // turns this red, which is the same disagreement the boot guard refuses, found one tier earlier.
    const stubs = {
      tenant: 'stubs/migrations/enable_rls_tenant_isolation.stub',
      backoffice: 'stubs/migrations/enable_rls_backoffice_isolation.stub',
    } as const
    for (const [plane, path] of Object.entries(stubs)) {
      const entry = PLANE_ROW_SCOPE[plane as 'tenant' | 'backoffice']
      const source = readFileSync(new URL(`../../../../${path}`, import.meta.url), 'utf8')
      assert.include(source, `const GUC = '${entry.guc}'`)
      assert.include(source, 'current_setting')
      // No `TO` clause, so the policy is public and ISO-08's role comparison is satisfied for free,
      // which is the claim that docblock makes about a sol-only host. The region between the verb
      // and the first clause is where a `TO` would have to sit, and reading the whole file for ` TO `
      // would match the prose above the code.
      const created = source.slice(source.indexOf('CREATE POLICY'), source.indexOf('USING'))
      assert.isAbove(created.length, 0)
      assert.notInclude(created, ' TO ')
    }
  })
})
