import { test } from '@japa/runner'
import { readFileSync, readdirSync } from 'node:fs'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import { admitTenantScope } from '../../../../src/scope/active_tenant_scope.js'
import { withBackofficeRls } from '../../../../src/isolation/row_scope.js'
import { DEFAULT_BACKOFFICE_RLS_GUC, DEFAULT_RLS_GUC } from '../../../../src/isolation/rls.js'
import {
  __resetScopedTransactionOpener,
  __setScopedTransactionOpenerForTests,
} from '../../../../src/scope/scoped_transaction.js'
import { setConfig } from '../../../../src/config.js'
import { __resetConfigForTests } from '../../../../src/testing/config_reset.js'
import {
  __resetIsthmusCounters,
  __setIsthmusDispatcherForTests,
  snapshotIsthmusCounters,
} from '../../../../src/isthmus/audit.js'
import type { MultitenancyConfig } from '../../../../src/types/config.js'
import type { TenantModelContract } from '../../../../src/types/contracts.js'
import type { RowScopeBound } from '../../../../src/types/row_scope.js'
import type { ActiveTenantScope } from '../../../../src/types/scope.js'

/**
 * ISO-09's brand and its setter: the shared plane's row-scope precondition is established by one
 * function, and the value that says so is minted by that function and by nothing else.
 *
 * THE DEFECT THIS CLOSES IS A SILENT ZERO. Before this change the backoffice setting existed in
 * exactly one place in the whole corpus, as the literal `app.backoffice_tenant_id` inside a migration
 * stub, and nothing in the package ever set it. A host that applied the backoffice bundle therefore
 * had a policy reading an unset setting, which makes `nullif(current_setting(..., true), '')` NULL,
 * which matches no rows: every backoffice read returned zero rows, fail-closed and silent, and no
 * type, no boot check and no spec could tell that state from an empty table. ISO-09's altitude field
 * calls it "the question nobody asked about the second one, which is whether anything sets what the
 * policy reads".
 *
 * THE MUTANT THIS FILE IS WRITTEN AROUND IS THE NO-OP SETTER, which the invariant names in its own
 * Mutant field: "replace the setter's body with a no-op: the compiler stays green and the integration
 * spec goes red, which is the whole reason that spec exists". A no-op satisfies every type here and
 * mints the same brand, so what has to be asserted is the STATEMENT: the setting name the plane
 * declares, this tenant's id, and the transaction-local flag. That is as far as a unit spec reaches,
 * and the half it cannot reach is stated rather than implied: no policy is applied here, so the
 * engine's answer is the fault-injection spec's subject and lands with ISO-13.
 */

const TENANT = '11111111-1111-4111-8111-111111111111'
const BACKOFFICE_CONNECTION = 'shared_backoffice'

function scopeFor(id: string): ActiveTenantScope {
  return admitTenantScope({
    tenant: { id, status: 'active', isDeleted: false } as unknown as TenantModelContract,
    entry: 'job',
    accepts: ['serve'],
  })
}

/** Every statement the setter issued, with its bindings, which is the only thing a no-op changes. */
function openerRecording(statements: [string, unknown[]][]) {
  __setScopedTransactionOpenerForTests(async (connectionName) => ({
    transaction: async (cb) =>
      cb({
        connectionName,
        isTransaction: true,
        rawQuery: async (sql: string, bindings?: unknown[]) => {
          statements.push([sql, bindings ?? []])
          return []
        },
      } as unknown as TransactionClientContract),
  }))
}

function gucRejections(): number {
  const row = snapshotIsthmusCounters().rejected.find((r) => r.id === 'guard.rls_guc_name')
  return row?.value ?? 0
}

test.group('ISO-09 the row-scope setter and its brand', (group) => {
  group.each.setup(() => {
    __resetIsthmusCounters()
    __setIsthmusDispatcherForTests(async () => {})
    __resetConfigForTests()
    setConfig({
      backofficeConnectionName: BACKOFFICE_CONNECTION,
      backofficeSchemaName: 'shared',
    } as unknown as MultitenancyConfig)
    return () => {
      __setIsthmusDispatcherForTests(undefined)
      __resetScopedTransactionOpener()
      __resetConfigForTests()
    }
  })

  test('the setter issues set_config with the plane name, the tenant and is_local', async ({
    assert,
  }) => {
    // THE NO-OP MUTANT'S WITNESS. Replace the body with `async () => {}` and this is the assertion
    // that goes red; everything else about the brand stays true, which is the invariant's point.
    const statements: [string, unknown[]][] = []
    openerRecording(statements)
    const scope = scopeFor(TENANT)

    await withBackofficeRls(scope, async () => {})

    assert.lengthOf(statements, 1)
    const [sql, bindings] = statements[0]!
    // THE FLAG IS IN THE SQL AND NOT IN THE BINDINGS, which is ISO-13's second scan subject. This
    // assertion read `set_config(?, ?, ?)` with `true` as a third binding until
    // `check-rls-scope-choke.mjs` landed and reported the setter: that is the frozen monorepo's own
    // spelling at `services/isolation/rls.ts:91`, which ISO-13 says "is not carried across". Bound,
    // the flag is a runtime value that was correct at every caller and that nothing could hold.
    assert.equal(sql, 'select set_config(?, ?, true)')
    assert.deepEqual(bindings, [DEFAULT_BACKOFFICE_RLS_GUC, TENANT])
    // A session-level setting on a pooled connection would outlive the request and be read by
    // whichever tenant reuses the connection next, which is why there is no option here.
    assert.notInclude(sql, 'false')
  })

  test('the two planes name two settings, and neither is the other', ({ assert }) => {
    // ISO-09's statement: the tenant plane carries `app.tenant_id` and the backoffice plane carries
    // `app.backoffice_tenant_id`. One name for both planes would make a single `SET LOCAL` arm both
    // policies, which is precisely the conflation the record exists to prevent.
    assert.equal(DEFAULT_RLS_GUC, 'app.tenant_id')
    assert.equal(DEFAULT_BACKOFFICE_RLS_GUC, 'app.backoffice_tenant_id')
    assert.notEqual(DEFAULT_RLS_GUC, DEFAULT_BACKOFFICE_RLS_GUC)
  })

  test('the brand names the plane, the tenant and the transaction it was minted on', async ({
    assert,
  }) => {
    const statements: [string, unknown[]][] = []
    openerRecording(statements)
    const scope = scopeFor(TENANT)

    const bound = await withBackofficeRls(scope, async (b) => b)

    assert.equal(bound.plane, 'backoffice')
    assert.equal(bound.tenantId, TENANT)
    assert.equal(bound.transaction.connectionName, BACKOFFICE_CONNECTION)
    // Frozen, because the bound outlives the statement that built it and a mutable `tenantId` on a
    // value `forTenant` builds a predicate from is a filter a holder can rewrite.
    assert.isTrue(Object.isFrozen(bound))
  })

  test('the setting is set BEFORE the callback runs, which is the whole ordering', async ({
    assert,
  }) => {
    // A brand minted before the statement would say the precondition held when it did not, and the
    // engine answers that with zero rows rather than an error, so the ordering is the mechanism and
    // not a detail. This asserts it by observation rather than by reading the source.
    const statements: [string, unknown[]][] = []
    openerRecording(statements)
    const scope = scopeFor(TENANT)

    await withBackofficeRls(scope, async () => {
      assert.lengthOf(statements, 1, 'the setting must already be set inside the callback')
    })
  })

  test('a malformed setting name refuses and records on guard.rls_guc_name', async ({ assert }) => {
    // ISO-09's extension of that guard "to the second GUC". The event now carries the plane, because
    // with two planes setting two settings an event naming neither leaves a subscriber unable to say
    // which policy is blind.
    const statements: [string, unknown[]][] = []
    openerRecording(statements)
    const scope = scopeFor(TENANT)
    const before = gucRejections()

    await assert.rejects(
      () => withBackofficeRls(scope, async () => {}, { gucName: 'not a guc name' }),
      /unsafe RLS setting name .* for the backoffice plane/
    )

    assert.equal(gucRejections() - before, 1)
    assert.deepEqual(statements, [], 'a refused name sets nothing')
  })

  test('a legitimate override is honoured, which is the null mutant of the one above', async ({
    assert,
  }) => {
    // A refusal that fired on every name would satisfy the test above and break every host that
    // renamed its setting, which is the direction `nothing is hardwired` requires.
    const statements: [string, unknown[]][] = []
    openerRecording(statements)
    const scope = scopeFor(TENANT)

    await withBackofficeRls(scope, async () => {}, { gucName: 'tenancy.shared_tenant' })

    assert.equal(statements[0]![1][0], 'tenancy.shared_tenant')
    assert.equal(gucRejections(), 0)
  })

  test('the brand has ONE mint site in the whole package', ({ assert }) => {
    // ISO-09's sixth construct, held by a spec until `check-rls-scope-choke.mjs` lands with ISO-13.
    // It is the same arrangement `active_tenant_scope_mint.spec.ts` already holds for the two brands
    // LIF-02 and SCP-04 mint, and for the same reason: a private constructor stops a deliberate
    // `new`, and nothing in TypeScript stops a cast, so what holds the count is a scan over the
    // source rather than the compiler.
    const root = new URL('../../../../src/', import.meta.url)
    const callers: string[] = []
    const walk = (dir: URL) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const child = new URL(`${entry.name}${entry.isDirectory() ? '/' : ''}`, dir)
        if (entry.isDirectory()) {
          walk(child)
          continue
        }
        if (!entry.name.endsWith('.ts')) continue
        const source = readFileSync(child, 'utf8')
        const rel = decodeURIComponent(child.pathname).slice(
          decodeURIComponent(root.pathname).length
        )
        // The mint's own module declares it; every other occurrence of a CALL is a second site.
        if (rel === 'isolation/unpublished/row_scope_bound.ts') continue
        if (/\bmintRowScopeBound\s*\(/.test(source)) callers.push(rel)
      }
    }
    walk(root)
    assert.deepEqual(
      callers,
      ['isolation/row_scope.ts'],
      'the brand must be minted by the setter and by nothing else'
    )
  })

  test('the fabrication spelling compiles, and that is a recorded limit', ({ assert }) => {
    // ISO-09 weakened its own inexpressibility claim here and the weakening is the honest part:
    // `{} as RowScopeBound<'backoffice'>` compiles anywhere and a mint-site scan sees none of it, so
    // the accurate claim is that the unbound read has no spelling THAT SURVIVES CI. What refuses the
    // cast is `check-no-rls-brand-cast.mjs`, which is ISO-11's scan widened to this brand and lands
    // with it; ISO-11 is the one invariant of the seven that `06-isolation.md` section 4 says need
    // not land in this wave, so until it does the cast is a code-review event, which is the honest
    // weak form. This test is the hole's shape, pinned, and it goes red the day the scan exists and
    // this file is the first thing it reads.
    const forged = {} as unknown as RowScopeBound<'backoffice'>
    // Every fact the mint puts on the value is absent, and the TYPE says otherwise, which is the
    // whole size of what a cast buys and the whole size of what it costs: `forTenant` would read
    // `undefined` for the tenant and refuse on the compare, so the cast reaches no query here, but
    // nothing in the type system reported the lie.
    assert.isUndefined((forged as unknown as { plane?: unknown }).plane)
    assert.isUndefined((forged as unknown as { tenantId?: unknown }).tenantId)
    assert.isUndefined((forged as unknown as { transaction?: unknown }).transaction)
  })
})
