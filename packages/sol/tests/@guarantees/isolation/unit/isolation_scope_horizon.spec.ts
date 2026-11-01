import { test } from '@japa/runner'
import TenantContextResolver from '../../../../src/identity/tenant_context_resolver.js'
import TenantLogContext from '../../../../src/observability/tenant_log_context.js'
import TenantScopeExpiredException from '../../../../src/exceptions/tenant_scope_expired_exception.js'
import { admitTenantScope } from '../../../../src/scope/active_tenant_scope.js'
import { isPastHorizon } from '../../../../src/scope/horizon.js'
import { __configureTenancyForTests } from '../../../../src/boot/tenancy_seam.js'
import {
  __resetIsthmusCounters,
  __setIsthmusDispatcherForTests,
  snapshotIsthmusCounters,
} from '../../../../src/isthmus/audit.js'
import type { TenantModelContract } from '../../../../src/types/contracts.js'
import type { ActiveTenantScope } from '../../../../src/types/scope.js'

/**
 * SCP-01's runtime half, in the sharpened form the audit of 2026-09-14 insisted on.
 *
 * The invariant's first Mutant field read "open a scope, advance a clock past the horizon, request a
 * connection, assert refusal", and `AUDIT-2026-09-14.md` finding 5 rejected it: that mutant is
 * satisfied by a check at ENTRY, which is the one shape this invariant must not have, because a
 * four-minute job checked at entry keeps writing for four minutes after its tenant is suspended. The
 * sharpened form, which this file runs, is: route one query, advance the clock WITHOUT LEAVING THE
 * SCOPE, route a second through the same path, and assert that the second is refused. A check at entry
 * passes the first and the second alike, so only the per-query check survives this file.
 *
 * WHAT STANDS IN FOR "A MODEL QUERY" HERE, named rather than implied. The real two-query version runs
 * two Lucid queries against a database and belongs in the integration tier. The function those queries
 * reach on the way to a connection is `TenantContextResolver.currentId({ seal: true })`, which the
 * adapter calls on every routing, so calling it twice IS the per-query path with the database left
 * out. What this file therefore does not witness is that the adapter calls it; the adapter's own
 * routing spec is wave 4's, with ISO-12.
 *
 * THE RAW CONNECTION ROUTE IS RECORDED AND NOT ASSERTED AWAY, which the Mutant field also asks for:
 * `db.connection(name)` presents no scope to anyone, so nothing refuses it past the horizon.
 * `08-scope.md` section 6 carries that as the honest size of SCP-01 and `06-isolation.md` section 7's
 * decision 9 owns closing it. The last test here pins the shape of that hole so the day it closes,
 * this file goes red on purpose.
 */

const TENANT_ID = '11111111-1111-4111-8111-111111111111'

function tenantAt(status = 'active'): TenantModelContract {
  return {
    id: TENANT_ID,
    name: 'Tenant One',
    status,
    isDeleted: false,
  } as unknown as TenantModelContract
}

/** The resolver with its clock under the spec's control, which is what the protected seam is for. */
class ClockedResolver extends TenantContextResolver {
  public at = 0
  protected override now(): number {
    return this.at
  }
}

function horizonRefusals(): number {
  const row = snapshotIsthmusCounters().rejected.find((r) => r.id === 'seal.scope_horizon')
  return row?.value ?? 0
}

/** Run `fn` with `scope` bound to a live AsyncLocalStorage the way `tenancy.run` binds it. */
function inScope<T>(scope: ActiveTenantScope, fn: () => T): T {
  const logCtx = new TenantLogContext()
  __configureTenancyForTests({ logCtx })
  try {
    return logCtx.run(scope, fn)
  } finally {
    __configureTenancyForTests({})
  }
}

test.group('SCP-01 the scope horizon', (group) => {
  group.each.setup(() => {
    __resetIsthmusCounters()
    __setIsthmusDispatcherForTests(async () => {})
    return () => {
      __setIsthmusDispatcherForTests(undefined)
      __configureTenancyForTests({})
    }
  })

  test('the mint stamps a horizon from the door', ({ assert }) => {
    const scope = admitTenantScope({
      tenant: tenantAt(),
      entry: 'job',
      accepts: ['serve'],
      horizonMs: 1_000,
    })
    // Stamped from the real clock, so the assertion is about the WINDOW and not the instant.
    assert.isAbove(scope.expiresAt, Date.now() - 1)
    assert.isAtMost(scope.expiresAt, Date.now() + 1_000)
  })

  test('one query routes, and a second past the horizon is refused', ({ assert }) => {
    const scope = admitTenantScope({
      tenant: tenantAt(),
      entry: 'job',
      accepts: ['serve'],
      horizonMs: 1_000,
    })
    const resolver = new ClockedResolver()

    inScope(scope, () => {
      // First query, inside the horizon: it routes, which is half the mutant. A check that refused
      // everything would pass the second assertion below and fail this one.
      resolver.at = scope.expiresAt - 1
      assert.equal(resolver.currentId({ seal: true }), TENANT_ID)

      // The clock moves and the scope is NOT re-entered, which is the whole point.
      resolver.at = scope.expiresAt + 1
      assert.throws(
        () => resolver.currentId({ seal: true }),
        /outlived its validity horizon/,
        'an entry-only check passes here, which is the shape the audit refused'
      )
    })
  })

  test('the refusal is the typed exception and carries what an operator needs', ({ assert }) => {
    const scope = admitTenantScope({
      tenant: tenantAt(),
      entry: 'command',
      accepts: ['serve'],
      horizonMs: 1_000,
    })
    const resolver = new ClockedResolver()
    resolver.at = scope.expiresAt + 5_000

    inScope(scope, () => {
      try {
        resolver.currentId({ seal: true })
        assert.fail('the expired scope must be refused')
      } catch (error) {
        assert.instanceOf(error, TenantScopeExpiredException)
        const expired = error as TenantScopeExpiredException
        assert.equal(expired.tenantId, TENANT_ID)
        assert.equal(expired.entry, 'command')
        assert.equal(expired.expiresAt, scope.expiresAt)
        // The overdue amount is what tells a job that is simply too long from a horizon set too short.
        assert.match(expired.message, /by 5000ms/)
      }
    })
  })

  test('the refusal records on the seal plane', ({ assert }) => {
    const scope = admitTenantScope({
      tenant: tenantAt(),
      entry: 'job',
      accepts: ['serve'],
      horizonMs: 1_000,
    })
    const resolver = new ClockedResolver()
    const before = horizonRefusals()

    inScope(scope, () => {
      resolver.at = scope.expiresAt + 1
      try {
        resolver.currentId({ seal: true })
      } catch {
        // The throw is the refusal; this test is about it not being silent.
      }
    })

    assert.equal(horizonRefusals() - before, 1)
  })

  test('a scope inside its horizon records nothing', ({ assert }) => {
    const scope = admitTenantScope({
      tenant: tenantAt(),
      entry: 'job',
      accepts: ['serve'],
      horizonMs: 1_000,
    })
    const resolver = new ClockedResolver()
    const before = horizonRefusals()

    inScope(scope, () => {
      resolver.at = scope.expiresAt - 1
      resolver.currentId({ seal: true })
    })

    assert.equal(horizonRefusals() - before, 0, 'the seal must not fire on a live scope')
  })

  test('the boundary instant is expired, not the millisecond after it', ({ assert }) => {
    const scope = admitTenantScope({
      tenant: tenantAt(),
      entry: 'job',
      accepts: ['serve'],
      horizonMs: 1_000,
    })
    // `>=` and not `>`: it matters only for a frozen clock, which is exactly where an off-by-one
    // would otherwise hide, so it is pinned here rather than left to the implementation.
    assert.isTrue(isPastHorizon(scope, scope.expiresAt))
    assert.isFalse(isPastHorizon(scope, scope.expiresAt - 1))
  })

  test('RECORDED LIMIT: with no scope presented, nothing refuses past any horizon', ({
    assert,
  }) => {
    // This is the raw `db.connection(name)` route in the only form a unit spec can hold it: the
    // horizon check reads the scope out of AsyncLocalStorage, so code that presents no scope is not
    // refused, however stale the work is. It is not an assertion that the hole is acceptable; it is
    // the hole's shape, pinned, so the day `06-isolation.md` section 7's decision 9 closes it this
    // test goes red and is deleted on purpose.
    const resolver = new ClockedResolver()
    resolver.at = Number.MAX_SAFE_INTEGER
    const before = horizonRefusals()
    // Outside any scope the resolver falls through to the HTTP path and fails for a DIFFERENT reason
    // (no tenant header), which is what proves the horizon never ran.
    assert.throws(() => resolver.currentId({ seal: true }), /tenant/i)
    assert.equal(
      horizonRefusals() - before,
      0,
      'the horizon cannot refuse what never presented a scope'
    )
  })
})
