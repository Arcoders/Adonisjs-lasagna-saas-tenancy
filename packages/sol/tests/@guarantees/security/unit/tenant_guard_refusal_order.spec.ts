import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { test } from '@japa/runner'
import TenantGuardMiddleware from '../../../../src/middleware/tenant_guard_middleware.js'
import { breaker } from '../../../../src/observability/breaker.js'
import { setConfig } from '../../../../src/config.js'
import { __resetConfigForTests } from '../../../../src/testing/config_reset.js'
import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'
import type { MultitenancyConfig } from '../../../../src/types/config.js'
import type { TenantModelContract, TenantStatus } from '../../../../src/types/contracts.js'

/**
 * WHICH GATE REFUSED, AND NOT MERELY THAT SOMETHING DID.
 *
 * `http_refusal.ts`'s docblock carries the posture this file holds, and it says in writing that the
 * ordering is the load-bearing part rather than the status codes: "a non-member probing a tenant
 * must not learn its provisioning or maintenance state, so the 503 waits until the caller has been
 * shown to belong". It also says why nothing in the code spells that ordering out any more. It used
 * to follow from the two refusal names in the frozen vocabulary, those names are gone, and it is now
 * carried as DATA in `HTTP_REFUSAL[...].gate`. Data nothing reads is the shape this package exists
 * to remove, and before this file nothing read it: no spec in `packages/sol/tests` imported
 * `src/middleware/tenant_guard_middleware.ts` by any path, so `REFUSED_BEFORE_AUTHORIZER` could have
 * been inverted, emptied or widened to both permanences and the only red would have been in
 * `behavior_lifecycle_door.spec.ts`, which holds the MAP and no runner that routes through it.
 *
 * WHY `security`. Every case here is about a tenant being served, or a caller learning something,
 * when the ordering says otherwise. A spec about the vocabulary's own totality would be `behavior`
 * and one exists; this is about the gate.
 *
 * ## THE TWO TRAPS THIS FILE IS WRITTEN AROUND
 *
 * FIRST, NO CASE ASSERTS A BARE STATUS. `TenantSuspendedException` and
 * `TenantAccessForbiddenException` BOTH carry 403, so "refused with 403" is satisfied by the
 * lifecycle floor and by an authorizer denial alike, and a repair that deleted the floor and let the
 * authorizer refuse instead would leave such an assertion green while moving the refusal to the
 * other side of the host's own membership check. Every case asserts the stable CODE, which is the
 * only thing in the response that names the gate.
 *
 * SECOND, AND IT IS THE ONE THAT ACTUALLY BIT: "the request was refused and `next` was not called"
 * is true of EVERY gate in the chain, so it says nothing about position. What pins position is a
 * monotone side effect, and the chain has exactly one: `breaker.run(tenant.id)` builds a circuit for
 * the tenant, so `breaker.getMetrics(id)` answers `null` before the breaker has ever been driven for
 * that id and a row afterwards, whether the probe passed or failed. Each case therefore uses a FRESH
 * tenant id and asserts whether the breaker was driven, which places the refusal before or after the
 * last gate in the handler. Without that, a plant moving a refusal later in the chain keeps every
 * other assertion green.
 *
 * ## WHAT DEPENDS ON PROCESS HISTORY HERE, MEASURED RATHER THAN ASSUMED
 *
 * Two things in this handler read module state that earlier specs in the same process can change,
 * and the shape of this file is mostly a consequence of that.
 *
 * `app.container.make(AuthorizerRegistry)` at `tenant_guard_middleware.ts:74` throws SYNCHRONOUSLY
 * in a process with no application, because `app` is then `undefined`; that is exactly why the
 * middleware wraps it in try/catch rather than `.catch`, which its own comment says. Run alone, this
 * file takes the `else if (configAuthorizer && ...)` arm. Run inside the full suite it takes the
 * registry arm, because an earlier spec boots a real application and the global service keeps it.
 * Every ordering assertion below is robust to that, deliberately: `AuthorizerRegistry.authorizeAll`
 * runs the config callback FIRST, so the call count and the ordering it measures are identical on
 * both arms. What this file does NOT claim is anything about the registry's own chain, its deadline
 * or its fail-closed conversion of a throw into a deny; those are `AuthorizerRegistry`'s to witness.
 *
 * The BREAKER's verdict was the other one until 2026-12-23. Its default probe RETURNED when
 * `@adonisjs/lucid/services/db` could not be imported, so alone this file reached the end of the
 * handler, over a database nobody had contacted, and inside the full suite, where an earlier spec had
 * booted an application, the probe went on and threw. It throws on both now, so the guard answers
 * `E_DEPENDENCY_UNAVAILABLE` for `tenant.circuit_probe` whatever ran before, and one case below holds
 * that. Nothing after the breaker is assertable in this process, so the one guarantee that lives
 * there, LIF-02's kernel-defect refusal, gets a child process whose breaker is told the tenant's
 * database answered.
 */

/**
 * A fresh tenant id per case, so `breaker.getMetrics(id)` is a per-case signal.
 *
 * The breaker's circuit map is module state keyed by tenant id and `reset()` deliberately does not
 * remove the entry, so reusing one id would make the "the breaker was never driven" half of every
 * later case vacuous. The prefix is this file's own, so a sibling spec cannot collide either.
 */
let idCounter = 0
function freshTenantId(): string {
  idCounter += 1
  return `3c2b1a09-8765-4321-9abc-${String(idCounter).padStart(12, '0')}`
}

function tenantRow(
  over: {
    status?: string
    isDeleted?: boolean
    isMaintenance?: boolean
    maintenanceMessage?: string | null
  } = {}
): TenantModelContract {
  return {
    id: freshTenantId(),
    name: 'Guarded Tenant',
    status: (over.status ?? 'active') as TenantStatus,
    isDeleted: over.isDeleted ?? false,
    isMaintenance: over.isMaintenance ?? false,
    maintenanceMessage: over.maintenanceMessage ?? null,
  } as unknown as TenantModelContract
}

/**
 * What one drive of the middleware recorded.
 *
 * The authorizer's call count is deliberately NOT here: it belongs to the config callback the case
 * installs, because a counter living on the context is one the middleware could satisfy without ever
 * consulting the host.
 */
interface Drive {
  readonly ctx: HttpContext
  readonly nextCalls: () => number
  readonly tenantCalls: () => number
  readonly headerReads: () => readonly string[]
  readonly next: NextFn
}

/**
 * A context carrying the three members the middleware actually reads off a request.
 *
 * The same object is handed to the authorizer, which is what production does: the middleware passes
 * `ctx` opaquely, so there is nothing for a fake to model beyond what the middleware itself touches.
 */
function drive(options: {
  path: string
  query?: string
  tenant?: TenantModelContract
  headers?: Record<string, string>
}): Drive {
  const counts = { next: 0, tenant: 0 }
  const headerReads: string[] = []
  const request = {
    url(includeQs: boolean): string {
      return includeQs && options.query ? `${options.path}?${options.query}` : options.path
    },
    async tenant(): Promise<TenantModelContract> {
      counts.tenant += 1
      if (!options.tenant)
        throw new Error('the case asked for no tenant but the guard resolved one')
      return options.tenant
    },
    header(name: string): string | undefined {
      headerReads.push(name)
      return options.headers?.[name]
    },
  }
  const next = (async () => {
    counts.next += 1
    return 'handler-ran'
  }) as unknown as NextFn
  return {
    ctx: { request } as unknown as HttpContext,
    nextCalls: () => counts.next,
    tenantCalls: () => counts.tenant,
    headerReads: () => headerReads,
    next,
  }
}

/** Install a config whose ignore paths, authorizer and maintenance block the case controls. */
function configure(over: {
  ignorePaths?: string[]
  authorizeTenantAccess?: (ctx: HttpContext, tenant: TenantModelContract) => Promise<boolean>
  maintenance?: {
    bypassToken?: string
    bypassHeader?: string
    retryAfterSeconds?: number
    defaultMessage?: string
  }
}): void {
  setConfig({
    centralConnectionName: 'central_conn',
    centralSchemaName: 'central_schema',
    tenantHeaderKey: 'x-tenant-id',
    ignorePaths: over.ignorePaths ?? [],
    isolation: { driver: 'schema-pg' },
    ...(over.authorizeTenantAccess ? { authorizeTenantAccess: over.authorizeTenantAccess } : {}),
    ...(over.maintenance ? { maintenance: over.maintenance } : {}),
  } as unknown as MultitenancyConfig)
}

function codeOf(err: unknown): string | undefined {
  return (err as { code?: string } | undefined)?.code
}

function statusOf(err: unknown): number | undefined {
  return (err as { status?: number } | undefined)?.status
}

/** Whether the breaker has ever been driven for this tenant, which is how far down the chain we got. */
function breakerDriven(tenantId: string): boolean {
  return breaker.getMetrics(tenantId) !== null
}

async function refusalOf(body: () => Promise<unknown>): Promise<unknown> {
  return body().then(
    () => undefined,
    (err: unknown) => err
  )
}

test.group('TenantGuardMiddleware: the ordered refusal', (group) => {
  group.each.setup(() => {
    __resetConfigForTests()
    return () => __resetConfigForTests()
  })

  test('an ignored path returns next() without ever resolving a tenant', async ({ assert }) => {
    configure({ ignorePaths: ['/health'] })
    const d = drive({ path: '/health' })
    assert.equal(await new TenantGuardMiddleware().handle(d.ctx, d.next), 'handler-ran')
    assert.equal(d.nextCalls(), 1)
    // The claim is not "the request succeeded" but "the tenant was never resolved". An ignore list
    // that still resolved would open a pool for a tenant on a liveness probe, which is the cost the
    // short circuit exists to avoid and which a success-only assertion cannot see.
    assert.equal(d.tenantCalls(), 0)
  })

  test('the ignore match is a path-segment prefix, so /healthz is NOT covered by /health', async ({
    assert,
  }) => {
    configure({ ignorePaths: ['/health'] })
    // `/healthz` is a different route that happens to share a string prefix. A bare `startsWith`
    // would hand it the short circuit and leave a tenant route ungated, which is the direction that
    // matters: the failure is a route serving without the guard rather than a probe being gated.
    const loose = drive({ path: '/healthz', tenant: tenantRow({ status: 'suspended' }) })
    assert.equal(
      codeOf(await refusalOf(() => new TenantGuardMiddleware().handle(loose.ctx, loose.next))),
      'E_TENANT_SUSPENDED'
    )
    assert.equal(loose.tenantCalls(), 1)
    assert.equal(loose.nextCalls(), 0)

    // Both admitted spellings, so the border is pinned from the inside too: the exact path, and a
    // child segment under it.
    for (const path of ['/health', '/health/live']) {
      const d = drive({ path })
      assert.equal(await new TenantGuardMiddleware().handle(d.ctx, d.next), 'handler-ran')
      assert.equal(d.tenantCalls(), 0, `${path} resolved a tenant`)
    }
  })

  test('a query string does not defeat the ignore match', async ({ assert }) => {
    configure({ ignorePaths: ['/health'] })
    const d = drive({ path: '/health', query: 'verbose=1' })
    assert.equal(await new TenantGuardMiddleware().handle(d.ctx, d.next), 'handler-ran')
    assert.equal(d.tenantCalls(), 0)
  })

  test('THE ORDERING: a permanent refusal precedes the authorizer and a retryable one follows it', async ({
    assert,
  }) => {
    // ONE CASE FOR BOTH HALVES, deliberately. Two separate cases would each stay green if a
    // permanence moved from one gate to the other, because each would only be asserting its own
    // half; the pairing is what makes the move visible. The authorizer's call count is the ordering,
    // the code is the gate, and the breaker signal is the position in the rest of the chain. None of
    // the three alone is the claim.
    const calls: string[] = []
    configure({
      async authorizeTenantAccess(_ctx, tenant) {
        calls.push(tenant.status)
        return true
      },
    })

    const suspendedTenant = tenantRow({ status: 'suspended' })
    const suspended = drive({ path: '/orders', tenant: suspendedTenant })
    const first = await refusalOf(() =>
      new TenantGuardMiddleware().handle(suspended.ctx, suspended.next)
    )
    assert.equal(codeOf(first), 'E_TENANT_SUSPENDED')
    assert.equal(statusOf(first), 403)
    assert.lengthOf(calls, 0, 'the authorizer was consulted about a suspended tenant')
    assert.equal(suspended.nextCalls(), 0)
    assert.isFalse(breakerDriven(suspendedTenant.id), 'the suspended refusal reached the breaker')

    const provisioningTenant = tenantRow({ status: 'provisioning' })
    const provisioning = drive({ path: '/orders', tenant: provisioningTenant })
    const second = await refusalOf(() =>
      new TenantGuardMiddleware().handle(provisioning.ctx, provisioning.next)
    )
    assert.equal(codeOf(second), 'E_TENANT_NOT_READY')
    assert.equal(statusOf(second), 503)
    assert.deepEqual(
      calls,
      ['provisioning'],
      'the retryable refusal was decided without showing the caller belongs'
    )
    assert.equal(provisioning.nextCalls(), 0)
    // And it is decided BEFORE the breaker: a provisioning tenant must not have a circuit opened,
    // nor a connectivity probe fired at a database that is still being created.
    assert.isFalse(
      breakerDriven(provisioningTenant.id),
      'a provisioning tenant was probed for connectivity'
    )
  })

  test('a soft-deleted tenant is refused before the authorizer too, whatever its status says', async ({
    assert,
  }) => {
    let consulted = 0
    configure({
      async authorizeTenantAccess() {
        consulted += 1
        return true
      },
    })
    const row = tenantRow({ status: 'active', isDeleted: true })
    const d = drive({ path: '/orders', tenant: row })
    assert.equal(
      codeOf(await refusalOf(() => new TenantGuardMiddleware().handle(d.ctx, d.next))),
      'E_TENANT_SUSPENDED'
    )
    assert.equal(consulted, 0)
    assert.isFalse(breakerDriven(row.id))
  })

  test('a denying authorizer refuses with the AUTHORIZER code, which is what makes the floor code mean something', async ({
    assert,
  }) => {
    // The companion of the ordering case. Both refusals answer 403, so unless a case shows that the
    // two codes are different values produced by different gates, asserting `E_TENANT_SUSPENDED`
    // above proves nothing about which gate ran.
    configure({ authorizeTenantAccess: async () => false })
    const row = tenantRow()
    const d = drive({ path: '/orders', tenant: row })
    const err = await refusalOf(() => new TenantGuardMiddleware().handle(d.ctx, d.next))
    assert.equal(codeOf(err), 'E_TENANT_ACCESS_FORBIDDEN')
    assert.equal(statusOf(err), 403)
    assert.equal(d.nextCalls(), 0)
    // A denied caller must not learn whether the tenant's database is reachable either, which is the
    // same disclosure argument one gate further down.
    assert.isFalse(breakerDriven(row.id))
  })

  test('the authorizer receives the SAME context object the middleware was handed', async ({
    assert,
  }) => {
    // The host's membership check decides on the authenticated caller, which it reads off the
    // context. A middleware that rebuilt or narrowed the object would hand the host something that
    // is not the request it is deciding about, and the signature cannot say so because both sides
    // are typed `HttpContext`.
    let seenCtx: unknown
    let seenTenant: unknown
    configure({
      async authorizeTenantAccess(ctx, tenant) {
        seenCtx = ctx
        seenTenant = tenant
        return false
      },
    })
    const row = tenantRow()
    const d = drive({ path: '/orders', tenant: row })
    await refusalOf(() => new TenantGuardMiddleware().handle(d.ctx, d.next))
    assert.strictEqual(seenCtx, d.ctx)
    assert.strictEqual(seenTenant, row)
  })

  test('maintenance is refused AFTER the authorizer and BEFORE the breaker, with its retry window and the tenant message', async ({
    assert,
  }) => {
    let consulted = 0
    configure({
      async authorizeTenantAccess() {
        consulted += 1
        return true
      },
      maintenance: { retryAfterSeconds: 42, defaultMessage: 'back soon' },
    })
    const row = tenantRow({ isMaintenance: true, maintenanceMessage: 'migrating indexes' })
    const d = drive({ path: '/orders', tenant: row })
    const err = await refusalOf(() => new TenantGuardMiddleware().handle(d.ctx, d.next))
    assert.equal(codeOf(err), 'E_TENANT_MAINTENANCE')
    assert.equal(consulted, 1, 'maintenance state was disclosed before the caller was authorized')
    assert.isFalse(breakerDriven(row.id), 'a tenant in maintenance was probed for connectivity')
    // The tenant's own message wins over the configured default, which is the only reason a
    // per-tenant column exists; a middleware that read the default first would make the column dead.
    assert.equal((err as { tenantMessage?: string | null }).tenantMessage, 'migrating indexes')
    assert.equal((err as { retryAfterSeconds?: number }).retryAfterSeconds, 42)
    assert.equal(d.nextCalls(), 0)
  })

  test('with no maintenance block the refusal still carries a retry window rather than nothing', async ({
    assert,
  }) => {
    // The absence-is-not-a-value case. `maintenance` is optional, so an unconfigured host reaches
    // `cfg?.retryAfterSeconds ?? 600`, and a 503 with no retry window tells a client to guess.
    configure({})
    const d = drive({ path: '/orders', tenant: tenantRow({ isMaintenance: true }) })
    const err = await refusalOf(() => new TenantGuardMiddleware().handle(d.ctx, d.next))
    assert.equal(codeOf(err), 'E_TENANT_MAINTENANCE')
    assert.equal((err as { retryAfterSeconds?: number }).retryAfterSeconds, 600)
    assert.isNull((err as { tenantMessage?: string | null }).tenantMessage)
  })

  test('the maintenance bypass needs the configured header and the exact token', async ({
    assert,
  }) => {
    configure({ maintenance: { bypassToken: 'let-me-in-please', bypassHeader: 'x-ops-key' } })

    /** One attempt at the bypass: what was refused, and whether it got past the maintenance gate. */
    async function attempt(headers: Record<string, string>): Promise<{
      code: string | undefined
      pastMaintenance: boolean
      nextCalls: number
      headerReads: readonly string[]
    }> {
      const row = tenantRow({ isMaintenance: true })
      const d = drive({ path: '/orders', tenant: row, headers })
      const err = await refusalOf(() => new TenantGuardMiddleware().handle(d.ctx, d.next))
      return {
        code: codeOf(err),
        pastMaintenance: breakerDriven(row.id),
        nextCalls: d.nextCalls(),
        headerReads: d.headerReads(),
      }
    }

    // A token of a DIFFERENT length is refused before the constant-time compare, which the code does
    // explicitly because `timingSafeEqual` throws on a length mismatch. Asserting it is what keeps
    // that early return from being replaced by a bare compare that crashes the request with a
    // TypeError instead of refusing it.
    const short = await attempt({ 'x-ops-key': 'nope' })
    assert.equal(short.code, 'E_TENANT_MAINTENANCE')
    assert.isFalse(short.pastMaintenance)

    // Same length, wrong bytes. This is the one a length check alone would admit.
    const wrong = await attempt({ 'x-ops-key': 'let-me-in-pleasX' })
    assert.equal(wrong.code, 'E_TENANT_MAINTENANCE')
    assert.isFalse(wrong.pastMaintenance)

    // The right token under the DEFAULT header name while a custom one is configured. A middleware
    // reading `'x-tenant-bypass-maintenance'` unconditionally would admit this.
    const wrongHeader = await attempt({ 'x-tenant-bypass-maintenance': 'let-me-in-please' })
    assert.equal(wrongHeader.code, 'E_TENANT_MAINTENANCE')
    assert.isFalse(wrongHeader.pastMaintenance)

    // AND THE RIGHT TOKEN UNDER THE RIGHT HEADER GETS PAST THE GATE. The observable is not "no
    // maintenance exception", which any unrelated throw would satisfy, and not "next ran", which
    // nothing after the gate allows in this tier: it is that the request reached the LAST gate in
    // the handler, the breaker, whose circuit for this tenant is the one monotone trace a gate
    // leaves behind.
    const allowed = await attempt({ 'x-ops-key': 'let-me-in-please' })
    assert.notEqual(allowed.code, 'E_TENANT_MAINTENANCE')
    assert.isTrue(allowed.pastMaintenance, 'the correct bypass token did not get past maintenance')
    assert.equal(allowed.nextCalls, 0)
    assert.include(allowed.headerReads, 'x-ops-key')
  })

  test('with no bypass token configured, presenting one does not bypass anything', async ({
    assert,
  }) => {
    configure({ maintenance: { retryAfterSeconds: 5 } })
    const row = tenantRow({ isMaintenance: true })
    const d = drive({
      path: '/orders',
      tenant: row,
      headers: { 'x-tenant-bypass-maintenance': 'anything' },
    })
    assert.equal(
      codeOf(await refusalOf(() => new TenantGuardMiddleware().handle(d.ctx, d.next))),
      'E_TENANT_MAINTENANCE'
    )
    assert.isFalse(breakerDriven(row.id))
    // The header is not even read, because `cfg?.bypassToken` is absent and the compare returns
    // before naming a header. An unconfigured bypass must not become a bypass on the empty string.
    assert.notInclude(d.headerReads(), 'x-tenant-bypass-maintenance')
  })

  test('a tenant whose database nobody could ask is refused as unavailable, and is not served', async ({
    assert,
  }) => {
    // The last gate in the handler, and the one that used to say yes for the wrong reason. Every
    // other gate here is satisfied, so this is the probe's answer and nothing else's, and the
    // message is what names it: `tenant.circuit_probe` and not the lookup or the connect.
    configure({})
    const row = tenantRow()
    const d = drive({ path: '/orders', tenant: row })
    const refusal = await refusalOf(() => new TenantGuardMiddleware().handle(d.ctx, d.next))
    assert.equal(codeOf(refusal), 'E_DEPENDENCY_UNAVAILABLE')
    assert.match(String((refusal as Error).message), /tenant\.circuit_probe/)
    assert.isTrue(breakerDriven(row.id))
    assert.equal(d.nextCalls(), 0, 'a tenant was served over a database nobody had contacted')
  })

  test('in a process with no application, a request that clears every gate with NO minted scope fails closed', ({
    assert,
  }) => {
    // LIF-02'S INVARIANT REFUSAL, AND IT SPAWNS FOR A MEASURED REASON RATHER THAN A STYLISTIC ONE.
    // The scope is minted by `request.tenant()` into a module-private `WeakMap` and read back here,
    // so a hand-made `request.tenant()` leaves exactly the state a kernel defect would produce. The
    // refusal sits BEHIND the breaker, and this tier has no tenant database for the breaker to ask.
    // So the child says that the database answered, by replacing the one method the guard awaits,
    // which is module state no sibling spec should inherit. A case that accepted the breaker's own
    // refusal instead would be satisfied by a different gate, and a plant deleting the scope check
    // would SURVIVE it.
    //
    // The child's exit codes are distinct clauses, so a red says which one failed, and it prints the
    // error it actually saw on the clause that is easiest to get wrong.
    const sourceUrl = (relative: string): string =>
      JSON.stringify(new URL(relative, import.meta.url).href)
    const script = [
      `const { setConfig } = await import(${sourceUrl('../../../../src/config.ts')})`,
      `const Guard = (await import(${sourceUrl('../../../../src/middleware/tenant_guard_middleware.ts')})).default`,
      `const { breaker } = await import(${sourceUrl('../../../../src/observability/breaker.ts')})`,
      `breaker.run = async () => {}`,
      `setConfig({ centralConnectionName: 'c', centralSchemaName: 's', tenantHeaderKey: 'x-tenant-id', ignorePaths: [], isolation: { driver: 'schema-pg' } })`,
      `let nextCalls = 0`,
      `const tenant = { id: '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d', status: 'active', isDeleted: false, isMaintenance: false, maintenanceMessage: null }`,
      `const ctx = { request: { url: () => '/orders', tenant: async () => tenant, header: () => undefined } }`,
      `let caught`,
      `try { await new Guard().handle(ctx, async () => { nextCalls += 1 }) } catch (err) { caught = err }`,
      `if (caught === undefined) process.exit(3)`,
      `if (!/no active tenant scope for this request/.test(String(caught.message))) { console.error('the guard refused for another reason: ' + caught.message); process.exit(4) }`,
      `if (!/kernel defect rather than a host error/.test(String(caught.message))) process.exit(5)`,
      `if (nextCalls !== 0) process.exit(6)`,
      `process.exit(0)`,
    ].join('\n')
    const run = spawnSync(
      process.execPath,
      ['--import', 'tsx', '--input-type=module', '-e', script],
      {
        cwd: fileURLToPath(new URL('../../../../', import.meta.url)),
        encoding: 'utf8',
        timeout: 60_000,
      }
    )
    const clause: Record<number, string> = {
      3: 'the guard did not refuse at all, so the handler ran with no bound tenant scope',
      4: 'the guard refused, but not with the kernel-defect refusal this case names',
      5: 'the refusal no longer tells the operator it is a kernel defect rather than a host error',
      6: 'the guard refused and called next() anyway',
    }
    assert.equal(
      run.status,
      0,
      `${clause[run.status ?? -1] ?? 'the child did not run'}: ${run.stderr?.slice(0, 500) ?? ''}`
    )
  })
})
