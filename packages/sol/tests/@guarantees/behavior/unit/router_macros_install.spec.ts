import { test } from '@japa/runner'
import {
  installRouterMacros,
  toRouteMiddleware,
  __resetRouterMacrosForTests,
} from '../../../../src/http/router_macros.js'
import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'
import type { TenantMiddleware, TenantMiddlewareScope } from '../../../../src/plugin/middleware.js'

/**
 * WHAT `router.tenant()` HANDS THE ROUTE EXECUTOR, WHICH IS A SHAPE THE COMPILER CANNOT SEE.
 *
 * `router_macros.ts`'s own docblock at lines 24 to 38 states the defect it was written to close, and
 * it states it as something that already shipped: http-server's route executor invokes a plain
 * function as `fn(ctx, next)` and treats anything else as a ParsedNamedMiddleware whose `handle`
 * receives the CONTAINER RESOLVER first, so a bare middleware instance reaching `.use()` runs with
 * the resolver where it expects the HttpContext and 500s on every request of that scope. The
 * docblock then says why nothing objected: "the compiler never objected because the old call site
 * cast the array to `any`".
 *
 * MEASURED BEFORE THIS FILE WAS WRITTEN, which is the reason it is worth writing. No spec in
 * `packages/sol/tests` imported `src/http/router_macros.ts` at all, by name or by path, so the
 * repair carried no witness: the `toRouteMiddleware` call could be deleted from any of the three
 * macro bodies and nothing in this repository would have gone red. Both of this module's
 * dependencies are explicit test seams on the one exported installer, so the absence was never a
 * harness problem.
 *
 * WHY `behavior` AND NOT `isolation`. Every claim here is about the CALL SHAPE a route group is
 * given and about which scope's middleware lands on which group. Nothing here reads a tenant, mints
 * a scope or decides a refusal, so no case in this file would notice a tenant served that should
 * have been refused; that is the guard middleware's spec and it lives under `security`. A macro
 * stacking the wrong scope's middleware IS an isolation defect downstream, and the case that pins it
 * is still a statement about what the array is made of.
 *
 * THE ONE ASSERTION THAT COULD BE TRUE FOR THE WRONG REASON, named because a sibling spec of this
 * batch was bitten by exactly that. `typeof element === 'function'` is satisfied by a wrapper that
 * calls `handle(resolver, ctx, next)` just as happily as by one that calls `handle(ctx, next)`: the
 * wrapping is not the guarantee, the ARGUMENT POSITION is. So the first case asserts both, and the
 * second of the two is what a reader should trust.
 */

/** One `.use()` call captured off a fake route group, which is the whole of what a macro produces. */
interface StackedGroup {
  readonly middleware: readonly unknown[]
}

/**
 * A router whose `group()` answers a group that records what was stacked on it.
 *
 * It carries no `tenant`, `central` or `universal` member, so the installer's three
 * `typeof r.X !== 'function'` tests all pass and all three macros land. A case that wants the
 * already-installed branch assigns one before installing.
 */
function fakeRouter(): {
  router: Record<string, unknown>
  stacked: StackedGroup[]
  groupCalls: number
} {
  const stacked: StackedGroup[] = []
  const state = { groupCalls: 0 }
  const router: Record<string, unknown> = {
    group(callback: unknown) {
      state.groupCalls += 1
      void callback
      return {
        use(middleware: readonly unknown[]) {
          stacked.push({ middleware: [...middleware] })
          return this
        },
      }
    },
  }
  return {
    router,
    stacked,
    get groupCalls() {
      return state.groupCalls
    },
  }
}

/** A registry whose `resolve(scope)` answers whatever the case declared for that scope. */
function fakeRegistry(
  perScope: Partial<Record<TenantMiddlewareScope, readonly TenantMiddleware[]>>
): Parameters<typeof installRouterMacros>[1] {
  return {
    resolve(scope: TenantMiddlewareScope): readonly TenantMiddleware[] {
      // An absent scope answers the empty array and NOT undefined, which is the registry's own
      // documented shape ("Returns an empty array for a scope no plugin targeted"). Answering
      // undefined here would let the installer's `?? []` stand in for the registry's contract and
      // the case below about an untargeted scope would then be testing the installer's fallback
      // rather than the registry's answer.
      return perScope[scope] ?? []
    },
  } as unknown as Parameters<typeof installRouterMacros>[1]
}

function asRouter(router: Record<string, unknown>): Parameters<typeof installRouterMacros>[0] {
  return router as unknown as Parameters<typeof installRouterMacros>[0]
}

/** Invoke a stacked element the way http-server invokes a plain route middleware function. */
async function invoke(element: unknown, ctx: unknown, next: NextFn): Promise<unknown> {
  return (element as (c: unknown, n: NextFn) => unknown)(ctx, next)
}

test.group('the router macros stack plain functions and nothing else', (group) => {
  group.each.setup(() => {
    // The installer keeps a module-level `installed` flag, so a case that did not reset it would
    // make every later case in the process a no-op and leave them green over nothing. The teardown
    // also strips the three members from the fake router, which matters for the case that installs
    // twice onto two different routers.
    __resetRouterMacrosForTests()
    return () => __resetRouterMacrosForTests()
  })

  test('a plugin middleware given as an object reaches its handle with the CONTEXT first, not a resolver', async ({
    assert,
  }) => {
    const seen: unknown[][] = []
    const pluginInstance = {
      handle(...args: unknown[]) {
        seen.push(args)
        return 'handled'
      },
    }
    const { router, stacked } = fakeRouter()
    await installRouterMacros(
      asRouter(router),
      fakeRegistry({ tenant: [pluginInstance as unknown as TenantMiddleware] })
    )

    const tenantMacro = router.tenant as (cb: unknown) => unknown
    tenantMacro(() => {})
    const tenantStack = stacked[0]!.middleware

    // Direction one: nothing in the array is an instance. This is the shipped defect's own shape and
    // it is the assertion a reader notices first.
    for (const element of tenantStack) {
      assert.typeOf(element, 'function')
    }

    // Direction two, and it is the one that carries the guarantee. A wrapper that forwarded
    // `(resolver, ctx, next)` would satisfy every `typeof` above, so the case calls the adapted
    // element the way the executor calls a plain function and asserts the handle saw the ctx FIRST.
    const ctx = { marker: 'the-context' }
    const next: NextFn = (() => 'next-ran') as unknown as NextFn
    const pluginElement = tenantStack[tenantStack.length - 1]
    assert.equal(await invoke(pluginElement, ctx, next), 'handled')
    assert.lengthOf(seen, 1)
    assert.strictEqual(seen[0]![0], ctx)
    assert.strictEqual(seen[0]![1], next)
    assert.lengthOf(seen[0]!, 2)
  })

  test('the adapted function carries the wrapped middleware name, so a route trace names the real one', async ({
    assert,
  }) => {
    const { router, stacked } = fakeRouter()
    await installRouterMacros(asRouter(router), fakeRegistry({}))
    ;(router.tenant as (cb: unknown) => unknown)(() => {})
    ;(router.central as (cb: unknown) => unknown)(() => {})
    ;(router.universal as (cb: unknown) => unknown)(() => {})

    // The three core scope middleware, named rather than counted. A count would be satisfied by
    // three copies of the same wrapper, which is the exact mis-wiring a per-scope `resolve` typo
    // produces, and `middlewareDisplayName` is the only thing in the module that distinguishes them
    // once they are all anonymous closures.
    assert.equal((stacked[0]!.middleware[0] as { name: string }).name, 'TenantGuardMiddleware')
    assert.equal((stacked[1]!.middleware[0] as { name: string }).name, 'CentralOnlyMiddleware')
    assert.equal((stacked[2]!.middleware[0] as { name: string }).name, 'UniversalMiddleware')
  })

  test('a function middleware keeps its own name and an anonymous one gets the fallback', ({
    assert,
  }) => {
    // Asserted against `toRouteMiddleware` directly rather than through an install, because the
    // three branches of `middlewareDisplayName` are the subject and the installer only ever reaches
    // one of them. The fallback is the interesting arm: a name is what a debug trace prints, and an
    // empty string there reads as a middleware that is not there at all.
    function namedMiddleware(_ctx: HttpContext, _next: NextFn) {}
    assert.equal(toRouteMiddleware(namedMiddleware).name, 'namedMiddleware')
    const anonymous = ((_ctx: HttpContext, _next: NextFn) => {}) as unknown as TenantMiddleware
    Object.defineProperty(anonymous, 'name', { value: '', configurable: true })
    assert.equal(toRouteMiddleware(anonymous).name, 'tenantScopedMiddleware')
    // A bare object literal's constructor IS `Object`, which the display name refuses by name, so a
    // plugin that registered `{ handle }` rather than a class instance gets the fallback too.
    assert.equal(toRouteMiddleware({ handle: () => {} }).name, 'tenantScopedMiddleware')
  })

  test('each scope stacks its own plugin middleware after the core one, and no other scope sees it', async ({
    assert,
  }) => {
    const order: string[] = []
    const tag = (name: string) => {
      const fn = (_ctx: HttpContext, _next: NextFn) => {
        order.push(name)
      }
      Object.defineProperty(fn, 'name', { value: name, configurable: true })
      return fn as unknown as TenantMiddleware
    }
    const { router, stacked } = fakeRouter()
    await installRouterMacros(
      asRouter(router),
      fakeRegistry({
        tenant: [tag('tenantPlugin')],
        central: [tag('centralPlugin')],
        universal: [tag('universalPlugin')],
      })
    )
    ;(router.tenant as (cb: unknown) => unknown)(() => {})
    ;(router.central as (cb: unknown) => unknown)(() => {})
    ;(router.universal as (cb: unknown) => unknown)(() => {})

    // The whole array, by name, for each scope. This is the assertion about what the corpus is made
    // of rather than about its length: a macro resolving the wrong scope keeps the length at two and
    // moves a plugin's middleware onto a group whose requests never resolved a tenant.
    const names = (i: number) => stacked[i]!.middleware.map((m) => (m as { name: string }).name)
    assert.deepEqual(names(0), ['TenantGuardMiddleware', 'tenantPlugin'])
    assert.deepEqual(names(1), ['CentralOnlyMiddleware', 'centralPlugin'])
    assert.deepEqual(names(2), ['UniversalMiddleware', 'universalPlugin'])
  })

  test('a scope no plugin targeted stacks exactly the core middleware, which is an absence and not an empty slot', async ({
    assert,
  }) => {
    const { router, stacked } = fakeRouter()
    await installRouterMacros(asRouter(router), fakeRegistry({ central: [() => {}] }))
    ;(router.tenant as (cb: unknown) => unknown)(() => {})

    // `lengthOf 1` and not `isEmpty` on the tail: the distinction this package exists to keep is
    // between "no plugin middleware" and "one undefined element", and an array holding `undefined`
    // would pass a length-only check on the whole stack while handing the executor a non-function.
    assert.lengthOf(stacked[0]!.middleware, 1)
    assert.typeOf(stacked[0]!.middleware[0], 'function')
  })

  test('installing twice is a no-op, so the second router never gets the macros', async ({
    assert,
  }) => {
    const first = fakeRouter()
    const second = fakeRouter()
    await installRouterMacros(asRouter(first.router), fakeRegistry({}))
    await installRouterMacros(asRouter(second.router), fakeRegistry({}))

    assert.typeOf(first.router.tenant, 'function')
    // The guard is the module flag and not the member test: the second router is a different object
    // with no members at all, so if the flag stopped guarding, this would be a function too. That is
    // what separates the two idempotence mechanisms the module carries.
    assert.isUndefined(second.router.tenant)
    assert.isUndefined(second.router.central)
    assert.isUndefined(second.router.universal)
  })

  test('a router that already carries .tenant keeps it, and the other two still install', async ({
    assert,
  }) => {
    const { router } = fakeRouter()
    const sentinel = function preExisting() {
      return 'host-owned'
    }
    router.tenant = sentinel
    await installRouterMacros(asRouter(router), fakeRegistry({}))

    // Per-member and not whole-router: the three `typeof` tests are independent, and a repair that
    // short-circuited on the first occupied member would leave a host that defined its own
    // `router.tenant` with no `central()` or `universal()` at all.
    assert.strictEqual(router.tenant, sentinel)
    assert.typeOf(router.central, 'function')
    assert.typeOf(router.universal, 'function')
  })

  test('with no registry the macros still install and stack the core middleware alone', async ({
    assert,
  }) => {
    // The seam's documented fallback: "if unavailable, no plugin middleware is stacked". In this
    // process the container lookup either throws or answers an empty registry, and both answers are
    // the same observable, which is why the case asserts the observable rather than the route taken.
    const { router, stacked } = fakeRouter()
    await installRouterMacros(asRouter(router))
    ;(router.tenant as (cb: unknown) => unknown)(() => {})
    assert.lengthOf(stacked[0]!.middleware, 1)
    assert.equal((stacked[0]!.middleware[0] as { name: string }).name, 'TenantGuardMiddleware')
  })

  test('a macro returns the group so a host can keep chaining off it', async ({ assert }) => {
    // `.use()` answers the group in this fake, and the macro returns what `.use()` returned. A macro
    // that returned the `.use()` result of a group it built but answered `undefined` would break
    // every `router.tenant(...).prefix(...)` in a host's route file, which no type here catches
    // because the declared return is `RouteGroup` and the cast is at the seam.
    const { router } = fakeRouter()
    await installRouterMacros(asRouter(router), fakeRegistry({}))
    const returned = (router.tenant as (cb: unknown) => unknown)(() => {})
    assert.isDefined(returned)
    assert.typeOf((returned as { use: unknown }).use, 'function')
  })
})
