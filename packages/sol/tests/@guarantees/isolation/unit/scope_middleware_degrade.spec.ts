import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { test } from '@japa/runner'
import UniversalMiddleware from '../../../../src/middleware/unpublished/universal_middleware.js'
import CentralOnlyMiddleware from '../../../../src/middleware/unpublished/central_only_middleware.js'
import {
  memoizedScope,
  memoizedTenantId,
  setResolverRegistry,
  __resetResolverRegistryCacheForTests,
} from '../../../../src/http/request_macros.js'
import TenantLogContext from '../../../../src/observability/tenant_log_context.js'
import { admitTenantScope } from '../../../../src/scope/active_tenant_scope.js'
import { __configureTenancyForTests } from '../../../../src/boot/tenancy_seam.js'
import { tenancy } from '../../../../src/tenancy.js'
import { setConfig } from '../../../../src/config.js'
import { __resetConfigForTests } from '../../../../src/testing/config_reset.js'
import type { HttpContext, HttpRequest } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'
import type { MultitenancyConfig } from '../../../../src/types/config.js'
import type { TenantModelContract } from '../../../../src/types/contracts.js'
import type TenantResolverRegistry from '../../../../src/identity/registry.js'

/**
 * THE TWO SCOPE MIDDLEWARE READ THE SAME ANSWER AND MUST DO OPPOSITE THINGS WITH IT.
 *
 * `UniversalMiddleware` and `CentralOnlyMiddleware` both call `resolveTenant(request)` and nothing
 * else to decide. On a hit, one serves and one refuses with a 404; on a miss, one serves in central
 * mode and the other serves the central route. So the pair is one subject: the day somebody folds
 * the "did a tenant resolve" question into a shared helper, the thing that can break is the SIGN,
 * and a spec for either middleware alone would not notice. Measured before writing this file:
 * neither module was imported by any spec in `packages/sol/tests`, so both were at zero.
 *
 * WHY `isolation`. `universal_middleware.ts`'s own docblock names the stake in those words: serving
 * a tenant-targeted request in central mode "would hand it a request without its own data context,
 * the isolation footgun this package exists to prevent". The degrade is legitimate for a request
 * that named no tenant and is a cross-tenant data leak for one that did, and telling those two apart
 * is the whole of what these cases hold.
 *
 * ## THE SHAPE OF THE CLAIM: AN ABSENCE THAT MUST NOT BE A HALF-BOUND SCOPE
 *
 * A degrade has to leave the request indistinguishable from one that never entered a scope at all.
 * Three readers can tell: `tenancy.currentScope()` inside the handler, `memoizedScope(request)` and
 * `memoizedTenantId(request)`. All three are asserted, and the `currentScope` one comes with a live
 * reader control, because the whole reader answers `undefined` when no `TenantLogContext` is seeded
 * and an assertion against that would be true for a reason that has nothing to do with the
 * middleware. That is the "witness holding another layer's control" failure, and the control case
 * below is what rules it out.
 *
 * ## WHY HALF OF THIS FILE RUNS IN A CHILD PROCESS
 *
 * `#tryResolve` reaches `resolveTenantRepository()` immediately after the resolver answers, and that
 * function reads `app.container`. Whether an application exists in this process depends on which
 * specs ran before, because an earlier one boots a real one through a factory and the global service
 * keeps it; and whether `TENANT_REPOSITORY` is bound in it depends on which of those specs bound
 * what. Measured: run alone, every hit in this file would degrade at that line and the whole
 * repository half of the middleware would be unreachable. So the arms that need a repository are
 * driven once in a pristine child whose app service is faked through its own documented `setApp`
 * export, the arms that do not are driven here, and the split is by what the arm depends on rather
 * than by convenience.
 *
 * WHAT THE CHILD IS NOT: it is not a second harness for other specs to use, it binds nothing in this
 * process, and it is one spawn for eight arms, measured at under two seconds.
 */

const TENANT_ID = '11111111-2222-4333-8444-555555555555'

function baseConfig(): MultitenancyConfig {
  return {
    centralConnectionName: 'central_conn',
    centralSchemaName: 'central_schema',
    tenantHeaderKey: 'x-tenant-id',
    ignorePaths: [],
    isolation: { driver: 'schema-pg' },
  } as unknown as MultitenancyConfig
}

/** A registry whose async chain answers exactly what the case declares. */
function seedRegistry(answer: () => Promise<unknown>): void {
  setResolverRegistry({
    resolve: answer,
    resolveSync: () => undefined,
  } as unknown as TenantResolverRegistry)
}

function fakeRequest(): HttpRequest {
  return {} as unknown as HttpRequest
}

function ctxFor(request: HttpRequest): HttpContext {
  return { request } as unknown as HttpContext
}

function tenantRow(over: { status?: string } = {}): TenantModelContract {
  return {
    id: TENANT_ID,
    name: 'Scoped Tenant',
    status: over.status ?? 'active',
    isDeleted: false,
  } as unknown as TenantModelContract
}

test.group('the universal middleware degrades without residue', (group) => {
  group.each.setup(() => {
    __resetConfigForTests()
    setConfig(baseConfig())
    setResolverRegistry(undefined)
    __resetResolverRegistryCacheForTests()
    // A REAL log context, so `tenancy.currentScope()` is a reader that CAN answer. Without it the
    // absence assertions below would hold against a reader that answers `undefined` for every input,
    // which is the inert witness this repository punishes.
    __configureTenancyForTests({ logCtx: new TenantLogContext() })
    return () => {
      __configureTenancyForTests({})
      setResolverRegistry(undefined)
      __resetResolverRegistryCacheForTests()
      __resetConfigForTests()
    }
  })

  test('the scope reader can answer, which is what makes every absence assertion below mean something', ({
    assert,
  }) => {
    // The control. `tenancy.currentScope()` reads the seeded `TenantLogContext`, so a case asserting
    // that it is undefined inside a degraded handler is only informative if the same reader answers
    // a bound scope. Both halves are here, in the one case whose failure says "the instrument is
    // broken" rather than "the middleware is".
    const scope = admitTenantScope({ tenant: tenantRow(), entry: 'request', accepts: ['serve'] })
    const logCtx = new TenantLogContext()
    __configureTenancyForTests({ logCtx })
    assert.isUndefined(tenancy.currentScope())
    logCtx.run(scope, () => {
      assert.strictEqual(tenancy.currentScope()?.tenant.id, TENANT_ID)
    })
    assert.isUndefined(tenancy.currentScope())
  })

  test('a request that resolves no tenant runs the handler exactly once with nothing bound', async ({
    assert,
  }) => {
    seedRegistry(async () => undefined)
    const request = fakeRequest()
    let calls = 0
    let scopeInside: unknown = 'never ran'
    const out = await new UniversalMiddleware().handle(ctxFor(request), (async () => {
      calls += 1
      scopeInside = tenancy.currentScope()
      return 'handler-ran'
    }) as unknown as NextFn)

    assert.equal(out, 'handler-ran')
    // EXACTLY ONCE, not merely at least once. A middleware that called `next()` on the degrade path
    // AND again on the way out would serve the route twice, and the response would look right.
    assert.equal(calls, 1)
    // The three residue readers. An absent tenant has to be indistinguishable from a request that
    // never entered a scope, and a half-bound scope is the state that reads as "we have a tenant"
    // to every downstream consumer while carrying none of its data context.
    assert.isUndefined(scopeInside, 'the degraded handler ran inside a bound tenant scope')
    assert.isUndefined(memoizedScope(request))
    assert.isUndefined(memoizedTenantId(request))
  })

  test('a resolver that throws degrades rather than propagating, and still runs the handler once', async ({
    assert,
  }) => {
    // The resolver is host-supplied code: a custom resolver reading a header it was not given, or
    // calling out to a service that is down. Universal routes are the ones that must still serve, so
    // the throw is swallowed. What it must NOT do is swallow it and then half-bind, which is what the
    // residue assertions cover. Whether the swallow is ANNOUNCED through the app logger or through
    // `console.warn` depends on whether this process has an application, so that half of the claim is
    // asserted in the child below where the channel is decided.
    seedRegistry(async () => {
      throw new Error('the host resolver called a service that is down')
    })
    const request = fakeRequest()
    let calls = 0
    let scopeInside: unknown = 'never ran'
    // The announcement is swallowed rather than asserted here, and it is swallowed rather than left
    // to print because a passing case that writes a warning into the runner's output trains a reader
    // to ignore warnings. Which channel it travels down is decided by whether this process has an
    // application, so the channel's own case lives in the child group below.
    const realWarn = console.warn
    console.warn = () => {}
    const out = await new UniversalMiddleware()
      .handle(ctxFor(request), (async () => {
        calls += 1
        scopeInside = tenancy.currentScope()
        return 'handler-ran'
      }) as unknown as NextFn)
      .finally(() => {
        console.warn = realWarn
      })

    assert.equal(out, 'handler-ran')
    assert.equal(calls, 1)
    assert.isUndefined(scopeInside)
    assert.isUndefined(memoizedScope(request))
    assert.isUndefined(memoizedTenantId(request))
  })
})

test.group(
  'the central-only middleware refuses the same answer the universal one serves',
  (group) => {
    group.each.setup(() => {
      __resetConfigForTests()
      setConfig(baseConfig())
      setResolverRegistry(undefined)
      __resetResolverRegistryCacheForTests()
      return () => {
        setResolverRegistry(undefined)
        __resetResolverRegistryCacheForTests()
        __resetConfigForTests()
      }
    })

    test('a central route reached with a tenant resolved is refused, and the handler never runs', async ({
      assert,
    }) => {
      seedRegistry(async () => ({ type: 'id', tenantId: TENANT_ID }))
      let calls = 0
      const err = await new CentralOnlyMiddleware()
        .handle(ctxFor(fakeRequest()), (async () => {
          calls += 1
        }) as unknown as NextFn)
        .then(
          () => undefined,
          (e: unknown) => e
        )
      assert.equal((err as { code?: string } | undefined)?.code, 'E_CENTRAL_ROUTE_VIOLATION')
      assert.equal((err as { status?: number } | undefined)?.status, 404)
      assert.equal(calls, 0, 'a signup or admin page was served from a tenant context')
    })

    test('a DOMAIN envelope violates the central route too, not only an id hit', async ({
      assert,
    }) => {
      // The middleware tests `result !== undefined` rather than `result.type === 'id'`, and that is the
      // right test for a reason worth pinning: a custom domain resolving to a tenant is exactly the
      // context a central-only route must not be reachable from, and a domain envelope carries no
      // tenant id at all. A refactor that switched on `type` would admit it.
      seedRegistry(async () => ({ type: 'domain', domain: 'acme.example.com' }))
      let calls = 0
      const err = await new CentralOnlyMiddleware()
        .handle(ctxFor(fakeRequest()), (async () => {
          calls += 1
        }) as unknown as NextFn)
        .then(
          () => undefined,
          (e: unknown) => e
        )
      assert.equal((err as { code?: string } | undefined)?.code, 'E_CENTRAL_ROUTE_VIOLATION')
      assert.equal(calls, 0)
    })

    test('a central route reached with no tenant resolved runs its handler', async ({ assert }) => {
      seedRegistry(async () => undefined)
      let calls = 0
      const out = await new CentralOnlyMiddleware().handle(ctxFor(fakeRequest()), (async () => {
        calls += 1
        return 'signup-page'
      }) as unknown as NextFn)
      assert.equal(out, 'signup-page')
      assert.equal(calls, 1)
    })

    test('THE SIGN: one registry answer, and the two middleware go opposite ways on it', async ({
      assert,
    }) => {
      // The pair, in one case, because the sign is the thing that can invert and neither middleware's
      // own cases would see it. The SAME registry object answers both drives, so there is no room for
      // the two to have been reading different inputs.
      const outcomes: string[] = []
      for (const answer of [
        { label: 'hit', resolve: async () => ({ type: 'id', tenantId: TENANT_ID }) },
        { label: 'miss', resolve: async () => undefined },
      ]) {
        seedRegistry(answer.resolve)
        const universal = await new UniversalMiddleware()
          .handle(ctxFor(fakeRequest()), (async () => 'served') as unknown as NextFn)
          .then(
            (value) => `universal:${String(value)}`,
            (err: unknown) => `universal:refused:${(err as { code?: string }).code ?? 'unknown'}`
          )
        const central = await new CentralOnlyMiddleware()
          .handle(ctxFor(fakeRequest()), (async () => 'served') as unknown as NextFn)
          .then(
            (value) => `central:${String(value)}`,
            (err: unknown) => `central:refused:${(err as { code?: string }).code ?? 'unknown'}`
          )
        outcomes.push(`${answer.label} ${universal} ${central}`)
      }
      // Written as the whole table rather than as four separate assertions, so what a reader sees is
      // the matrix: on a hit they disagree, on a miss they agree, and nothing in between. The universal
      // side serves on the hit because this process binds no tenant repository, which is the degrade
      // arm and is the point: whatever universal does with a hit, it is never a refusal.
      assert.deepEqual(outcomes, [
        'hit universal:served central:refused:E_CENTRAL_ROUTE_VIOLATION',
        'miss universal:served central:served',
      ])
    })
  }
)

/**
 * One child run, eight arms, parsed once.
 *
 * The child fakes the app service through `setApp`, which `@adonisjs/core/services/app` exports and
 * documents for exactly this, binds `TENANT_REPOSITORY` to a repository the arm controls, injects an
 * isolation driver through the published test seam and seeds the tenancy singletons. It also answers
 * for the breaker, because this tier has no tenant database to probe and a probe that cannot look is a
 * refusal: without that line the healthy arm is a 503, which is the right answer here. It reports a
 * JSON object, so each arm below is its own named case and a red says which arm moved.
 */
interface ChildArm {
  readonly out?: string
  readonly calls: number
  readonly scopeTenant?: string | null
  readonly scopeBound?: boolean
  readonly memoId?: string | null
  readonly outsideScope?: boolean
  readonly connects?: readonly string[]
  readonly findByIdCalls?: number
  readonly code?: string | null
  readonly status?: number | null
  readonly message?: string | null
  readonly warnings?: readonly string[]
}

let child: Record<string, ChildArm> | undefined

function childScript(): string {
  const url = (relative: string): string => JSON.stringify(new URL(relative, import.meta.url).href)
  return [
    `const { setApp } = await import('@adonisjs/core/services/app')`,
    `const { setConfig } = await import(${url('../../../../src/config.ts')})`,
    `const rm = await import(${url('../../../../src/http/request_macros.ts')})`,
    `const seam = await import(${url('../../../../src/isolation/unpublished/active_driver_seam.ts')})`,
    `const { __configureTenancyForTests } = await import(${url('../../../../src/boot/tenancy_seam.ts')})`,
    `const TenantLogContext = (await import(${url('../../../../src/observability/tenant_log_context.ts')})).default`,
    `const BootstrapperRegistry = (await import(${url('../../../../src/scope/bootstrapper_registry.ts')})).default`,
    `const { tenancy } = await import(${url('../../../../src/tenancy.ts')})`,
    `const { breaker } = await import(${url('../../../../src/observability/breaker.ts')})`,
    `breaker.run = async () => {}`,
    `const Universal = (await import(${url('../../../../src/middleware/unpublished/universal_middleware.ts')})).default`,
    `const { TENANT_REPOSITORY } = await import(${url('../../../../src/types/contracts.ts')})`,
    `const TID = ${JSON.stringify(TENANT_ID)}`,
    `const report = {}`,
    `let warnings = []`,
    `const realWarn = console.warn`,
    `console.warn = (...args) => { warnings.push(args.map(String).join(' ')) }`,
    `function tenantRow(over) { return { id: TID, name: 'T', status: 'active', isDeleted: false, ...over } }`,
    `function bindRepo(repo) { setApp({ container: { make: async (key) => { if (key === TENANT_REPOSITORY) return repo; throw new Error('nothing is bound for ' + String(key)) } } }) }`,
    `function seedDriver(connect) { seam.__resetActiveDriverCache(); seam.__setActiveDriverRegistryForTests({ active: () => ({ connect, connectionName: (id) => 'tenant_' + id }) }) }`,
    `function seedResolver(resolve) { rm.setResolverRegistry({ resolve, resolveSync: () => undefined }) }`,
    `setConfig({ centralConnectionName: 'c', centralSchemaName: 's', tenantHeaderKey: 'x-tenant-id', ignorePaths: [], isolation: { driver: 'schema-pg' } })`,
    `__configureTenancyForTests({ logCtx: new TenantLogContext(), registry: new BootstrapperRegistry() })`,
    `async function arm(name, body) {`,
    `  warnings = []`,
    `  const request = {}`,
    `  let calls = 0`,
    `  let scopeInside = 'never ran'`,
    `  let out`,
    `  let caught`,
    `  const next = async () => { calls += 1; scopeInside = tenancy.currentScope(); return 'handler-ran' }`,
    `  const extra = body(request) || {}`,
    `  try { out = await new Universal().handle({ request }, next) } catch (err) { caught = err }`,
    `  report[name] = {`,
    `    out: out === undefined ? null : out,`,
    `    calls,`,
    `    scopeTenant: scopeInside && scopeInside.tenant ? scopeInside.tenant.id : null,`,
    `    scopeBound: scopeInside !== undefined && scopeInside !== 'never ran',`,
    `    memoId: rm.memoizedTenantId(request) === undefined ? null : rm.memoizedTenantId(request),`,
    `    outsideScope: tenancy.currentScope() === undefined,`,
    `    code: caught && caught.code ? caught.code : null,`,
    `    status: caught && typeof caught.status === 'number' ? caught.status : null,`,
    `    message: caught ? String(caught.message) : null,`,
    `    warnings: warnings.slice(),`,
    `    ...extra,`,
    `  }`,
    `}`,
    `const connects = []`,
    `seedDriver(async (scope) => { connects.push(scope.tenant.id) })`,
    `seedResolver(async () => ({ type: 'id', tenantId: TID }))`,
    `bindRepo({ findById: async () => tenantRow(), findByDomain: async () => null })`,
    `await arm('healthyHit', () => ({ connects }))`,
    `report.healthyHit.connects = connects.slice()`,
    `let findByIdCalls = 0`,
    `bindRepo({ findById: async () => { findByIdCalls += 1; throw new Error('central db unreachable') }, findByDomain: async () => null })`,
    `await arm('lookupThrows', () => ({}))`,
    `bindRepo({ findById: async () => tenantRow({ status: 'suspended' }), findByDomain: async () => null })`,
    `await arm('suspended', () => ({}))`,
    `bindRepo({ findById: async () => null, findByDomain: async () => null })`,
    `await arm('absentTenant', () => ({}))`,
    `findByIdCalls = 0`,
    `bindRepo({ findById: async () => { findByIdCalls += 1; return tenantRow() }, findByDomain: async () => null })`,
    `seedResolver(async () => ({ type: 'id', tenantId: 'not-a-uuid-at-all' }))`,
    `await arm('nonUuidHit', () => ({}))`,
    `report.nonUuidHit.findByIdCalls = findByIdCalls`,
    `seedResolver(async () => ({ type: 'domain', domain: 'acme.example.com' }))`,
    `bindRepo({ findById: async () => null, findByDomain: async () => null })`,
    `await arm('domainMiss', () => ({}))`,
    `seedResolver(async () => { throw new Error('the host resolver blew up') })`,
    `await arm('resolverThrows', () => ({}))`,
    `seedResolver(async () => undefined)`,
    `await arm('noTenant', () => ({}))`,
    `seedResolver(async () => ({ type: 'id', tenantId: TID }))`,
    `bindRepo({ findById: async () => tenantRow(), findByDomain: async () => null })`,
    `seedDriver(async () => { throw new Error('the tenant backend is down') })`,
    `await arm('connectThrows', () => ({}))`,
    `console.warn = realWarn`,
    `console.log('REPORT ' + JSON.stringify(report))`,
  ].join('\n')
}

function runChild(): Record<string, ChildArm> {
  const run = spawnSync(
    process.execPath,
    ['--import', 'tsx', '--input-type=module', '-e', childScript()],
    {
      cwd: fileURLToPath(new URL('../../../../', import.meta.url)),
      encoding: 'utf8',
      timeout: 120_000,
    }
  )
  const line = (run.stdout ?? '').split('\n').find((l) => l.startsWith('REPORT '))
  if (line === undefined) {
    throw new Error(
      `the child never reported (status ${String(run.status)}): ${(run.stderr ?? '').slice(0, 800)}`
    )
  }
  return JSON.parse(line.slice('REPORT '.length)) as Record<string, ChildArm>
}

function arm(name: string): ChildArm {
  if (child === undefined) throw new Error('the child report was not collected')
  const value = child[name]
  if (value === undefined) {
    throw new Error(
      `the child reported no arm named ${name}, only: ${Object.keys(child).join(', ')}`
    )
  }
  return value
}

test.group('the universal middleware against a bound tenant repository', (group) => {
  group.setup(() => {
    child = runChild()
    // The arms are named rather than counted, so a child that silently stopped running one of them
    // is a red here instead of a missing assertion eight cases later.
    const expected = [
      'healthyHit',
      'lookupThrows',
      'suspended',
      'absentTenant',
      'nonUuidHit',
      'domainMiss',
      'resolverThrows',
      'noTenant',
      'connectThrows',
    ]
    const missing = expected.filter((name) => child?.[name] === undefined)
    if (missing.length > 0) throw new Error(`the child skipped arms: ${missing.join(', ')}`)
    return () => {
      child = undefined
    }
  })

  test('a healthy tenant is connected and the handler runs INSIDE the scope that was minted for it', ({
    assert,
  }) => {
    const a = arm('healthyHit')
    assert.equal(a.calls, 1)
    assert.equal(a.out, 'handler-ran')
    // The positive control for the whole file: a bound scope is observable, it names this tenant, and
    // the driver was asked to connect before the handler ran.
    assert.equal(a.scopeTenant, TENANT_ID)
    assert.deepEqual([...(a.connects ?? [])], [TENANT_ID])
    assert.equal(a.memoId, TENANT_ID)
    // And the scope is gone afterwards. A binding that outlived the handler would leak one request's
    // tenant into whatever the event loop ran next on the same process.
    assert.isTrue(a.outsideScope)
  })

  test('a named tenant whose lookup THROWS fails closed and never runs the handler', ({
    assert,
  }) => {
    // The distinction the middleware's docblock makes and the one that matters most: a lookup that
    // RETURNS NULL degrades, and a lookup that THROWS does not, because degrading there would serve
    // a tenant-targeted request without its data context. A middleware with one `catch` around both
    // would look identical and would be a cross-tenant read.
    const a = arm('lookupThrows')
    assert.equal(a.calls, 0, 'a tenant-targeted request was served in central mode')
    assert.equal(a.code, 'E_DEPENDENCY_UNAVAILABLE')
    assert.equal(a.status, 503)
    // The operation names the phase, which is what tells an operator the central registry failed
    // rather than the tenant's own backend.
    assert.match(String(a.message), /tenant\.lookup/)
    assert.isNull(a.memoId)
  })

  test('a tenant whose own backend will not connect fails closed too, and leaves no memo behind', ({
    assert,
  }) => {
    const a = arm('connectThrows')
    assert.equal(a.calls, 0)
    assert.equal(a.code, 'E_DEPENDENCY_UNAVAILABLE')
    assert.match(String(a.message), /tenant\.connect/)
    // `__setMemoizedTenant` runs only on the success path, so a failed connect must not leave a
    // tenant memoized on the request: a later `request.tenant()` would answer from that memo and
    // hand a handler a tenant whose connection was never registered.
    assert.isNull(a.memoId)
  })

  test('a suspended tenant degrades to central as if it did not exist, with nothing bound', ({
    assert,
  }) => {
    const a = arm('suspended')
    assert.equal(a.calls, 1)
    assert.isFalse(a.scopeBound, 'a suspended tenant was served inside a bound scope')
    assert.isNull(a.memoId)
    assert.isNull(a.code)
  })

  test('a tenant that simply is not there degrades, which is the arm the throwing one must differ from', ({
    assert,
  }) => {
    const a = arm('absentTenant')
    assert.equal(a.calls, 1)
    assert.isFalse(a.scopeBound)
    assert.isNull(a.memoId)
  })

  test('a non-UUID id degrades BEFORE the repository is queried', ({ assert }) => {
    // The UUID border lives in the resolvers, and this is the middleware's own backstop for a custom
    // resolver that minted an opaque id. The sharp half is `findByIdCalls`: a non-canonical id must
    // not become a backoffice query, because the lookup key is what a rate-limit bucket and a metrics
    // row are later attributed by.
    const a = arm('nonUuidHit')
    assert.equal(a.calls, 1)
    assert.isFalse(a.scopeBound)
    assert.equal(a.findByIdCalls, 0)
  })

  test('a domain nobody claims degrades rather than refusing', ({ assert }) => {
    const a = arm('domainMiss')
    assert.equal(a.calls, 1)
    assert.isFalse(a.scopeBound)
    assert.isNull(a.code)
  })

  test('a resolver failure is ANNOUNCED, and a plain absence of tenant is not', ({ assert }) => {
    // THE PAIR IS THE CLAIM. A degrade nobody can see is the absence-conflated-with-a-value shape:
    // on a universal route "no tenant" is the ordinary case and must stay quiet, while "the resolver
    // threw and we served anyway" is an operator's problem. One line per degraded request would make
    // the ordinary case unreadable; no line on the failure would hide it.
    const failed = arm('resolverThrows')
    assert.equal(failed.calls, 1)
    assert.lengthOf(failed.warnings ?? [], 1)
    const announced = (failed.warnings ?? []).join(' ')
    assert.match(announced, /universal middleware degraded/)
    assert.match(announced, /resolver_failed/)
    // The error's own message travels with it, because "something failed" is not actionable.
    assert.match(announced, /the host resolver blew up/)

    const quiet = arm('noTenant')
    assert.equal(quiet.calls, 1)
    assert.lengthOf(quiet.warnings ?? [], 0, 'an ordinary central request wrote a warning')
  })
})
