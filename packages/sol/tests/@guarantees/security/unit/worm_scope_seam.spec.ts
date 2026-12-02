import { test } from '@japa/runner'
import TenantLogContext from '../../../../src/observability/tenant_log_context.js'
import { admitTenantScope } from '../../../../src/scope/active_tenant_scope.js'
import { __configureTenancyForTests } from '../../../../src/boot/tenancy_seam.js'
import { solActiveScope } from '../../../../src/audit/sol_active_scope.js'
import { unscoped } from '../../../../src/scoping.js'
import {
  __resetIsthmusCounters,
  __setIsthmusDispatcherForTests,
} from '../../../../src/isthmus/audit.js'
import type { ActiveTenantScope, ScopeActor } from '../../../../src/types/scope.js'
import type { PlatformSession } from '../../../../src/types/platform_session.js'
import type { TenantModelContract } from '../../../../src/types/contracts.js'

/**
 * WRM-07's canonical seam, `solActiveScope`, and the ORDER of the four questions it asks.
 *
 * WHY THIS FILE EXISTS SEPARATELY FROM THE WRITER'S. The writer's spec drives the seam as a stub,
 * which is right for the posture table: the four members are values, so a fake seam is the honest way
 * to reach all four arms. What a stub cannot witness is the DERIVATION, and the derivation is where
 * the only ordering decision in WRM-07 lives. Without this file the writer's suite would have stayed
 * green against any order at all, which is the plant-survives shape this wave has already paid for
 * twice: both times the fix was right and the witness did not exist.
 *
 * THE ORDER IS THE WHOLE OF `solActiveScope` AND IT IS NOT ALPHABETICAL. `unscoped(fn)` does not
 * clear the tenancy scope. It opens an `AsyncLocalStorage` frame that disables the model filter, and
 * `tenancy.currentId()` keeps answering inside it, so a reader that asked about the tenant first
 * would report an ordinary `scoped` append for exactly the row whose subject is that the scoping was
 * dropped. That is worse than refusing it: `02-boundary.md` promises that row is never invisible, and
 * a row recorded as something it is not is invisible in the only sense that matters. `platform` is
 * asked before `scoped` for the same kind of reason one level in, since inside `session.enterTenant`
 * both the actor and the tenant id answer and the session is the more specific fact.
 *
 * ONE CAST AND IT IS NAMED. `ScopeActor`'s platform member carries a whole `PlatformSession`, whose
 * constructor is private and whose mint requires a host hook, an authorizer and a ledger write. What
 * this seam reads off it is `session.id`, so the fixture below carries an object with that one field
 * and says so. What this file therefore does not witness is that a real session's id arrives here
 * intact; `platform_tenant_entry.spec.ts` owns the mint.
 */

const TENANT_ID = 'tenant-seam-1'

function tenantAt(): TenantModelContract {
  return {
    id: TENANT_ID,
    name: 'Tenant Seam',
    status: 'active',
    isDeleted: false,
  } as unknown as TenantModelContract
}

function scopeWith(actor?: ScopeActor): ActiveTenantScope {
  return admitTenantScope({
    tenant: tenantAt(),
    entry: 'job',
    accepts: ['serve'],
    horizonMs: 60_000,
    ...(actor === undefined ? {} : { actor }),
  })
}

/** Bind a scope into a live AsyncLocalStorage the way `tenancy.run` binds it. */
async function inScope<T>(scope: ActiveTenantScope, fn: () => T | Promise<T>): Promise<T> {
  const logCtx = new TenantLogContext()
  __configureTenancyForTests({ logCtx })
  try {
    return await logCtx.run(scope, fn)
  } finally {
    __configureTenancyForTests({})
  }
}

test.group('WRM-07 solActiveScope, the canonical seam', (group) => {
  group.each.setup(() => {
    __resetIsthmusCounters()
    __setIsthmusDispatcherForTests(async () => {})
    return () => {
      __setIsthmusDispatcherForTests(undefined)
      __configureTenancyForTests({})
    }
  })

  test('outside every scope it answers `unscoped`, which is a statement', ({ assert }) => {
    assert.deepEqual(solActiveScope(), { kind: 'unscoped' })
  })

  test('inside a tenant scope it answers `scoped` with that tenant', async ({ assert }) => {
    await inScope(scopeWith(), () => {
      assert.deepEqual(solActiveScope(), { kind: 'scoped', tenantId: TENANT_ID })
    })
  })

  test('inside a platform actor it answers `platform` with the session id', async ({ assert }) => {
    const actor: ScopeActor = {
      kind: 'platform',
      session: { id: 'session-seam-1' } as unknown as PlatformSession,
    }
    await inScope(scopeWith(actor), () => {
      assert.deepEqual(solActiveScope(), { kind: 'platform', session: 'session-seam-1' })
    })
  })

  test('inside `unscoped()` with a live scope it answers `bypass` and NOT `scoped`', async ({
    assert,
  }) => {
    // THE ORDERING ASSERTION, and the one that fails if the questions are reordered. The tenancy
    // scope is still live here, which is the point: `unscoped()` drops the model filter and leaves
    // `currentId()` answering, so asking about the tenant first reports an ordinary append for the
    // row whose whole subject is that the scoping was dropped.
    await inScope(scopeWith(), async () => {
      await unscoped(() => {
        assert.deepEqual(solActiveScope(), { kind: 'bypass', released: TENANT_ID })
      })
    })
  })

  test('`unscoped()` with no tenant released answers `unscoped` and not a bypass', async ({
    assert,
  }) => {
    // A cross-tenant frame that dropped nothing has no tenant to attribute a row to, so there is no
    // `released` to carry. Folding it into `unscoped` is the fail-closed answer as well as the
    // honest one, since `unscoped` is the only member the posture refuses.
    await unscoped(() => {
      assert.deepEqual(solActiveScope(), { kind: 'unscoped' })
    })
  })

  test('leaving `unscoped()` restores the `scoped` answer', async ({ assert }) => {
    // The null arm of the ordering test: a seam that answered `bypass` for the whole request would
    // pass the assertion above and fail this one.
    await inScope(scopeWith(), async () => {
      await unscoped(() => {
        assert.equal(solActiveScope().kind, 'bypass')
      })
      assert.deepEqual(solActiveScope(), { kind: 'scoped', tenantId: TENANT_ID })
    })
  })
})
