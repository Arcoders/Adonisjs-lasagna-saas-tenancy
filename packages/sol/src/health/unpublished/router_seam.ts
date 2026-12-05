import type { HttpRouterService } from '@adonisjs/core/types'

/**
 * The router, held where `multitenancyRoutes` can read it WITHOUT importing a framework service.
 *
 * ## EGR-06, AND WHY THIS IS A SEAM RATHER THAN A LAZY IMPORT
 *
 * `@adonisjs/core/services/router` awaits `app.booted(...)` at its own top level, and in a process
 * nothing booted `app` is undefined, so importing it throws. `health/routes.ts` imported it at the
 * top, which made `/health` one of the two published entries that could not be imported in a bare
 * Node process. **Observed** by `scripts/check-entry-bare-import.mjs` on 2026-12-04.
 *
 * The repair the other red entry got, a dynamic import inside the function body, is not available
 * here and the reason is the function's signature. `multitenancyRoutes()` is SYNCHRONOUS, and it
 * has to be: a host calls it at the top level of `start/routes.ts`, and a version that returned a
 * promise would register its routes after the host's file finished, which is the kind of failure
 * that shows up as a 404 nobody can explain. There is no synchronous way to reach a container
 * binding in AdonisJS, so the service has to be PUSHED rather than pulled.
 *
 * ## IT IS THE SHAPE `config_store.ts` ALREADY USES, including the `Symbol.for`
 *
 * `getConfig()` reads a store the provider fills, and that store is stashed under a
 * `Symbol.for(...)` key on `globalThis` for a measured reason this seam inherits whole: the package
 * self-references its own `build/` output through the `exports` map, so a host importing
 * `@adonisjs-lasagna/sol/health` gets the `build/` copy of this module while an integration spec
 * importing `'../../src/...'` gets a second copy under `src/`. Two copies of a plain `let` are two
 * different seams, and the provider would fill the one nobody reads. A registry-keyed symbol
 * resolves to the same value across both.
 *
 * ## THE REFUSAL IS THE POINT, AND IT IS A CHANGE OF FAILURE MODE
 *
 * Before this, a host that called `multitenancyRoutes()` without sol's provider registered got
 * three routes that mounted cleanly and then failed at request time, because the controller
 * resolves `HealthService` from a container that has no binding for it. Now it gets a refusal at
 * the call, naming what is missing. That is fail-closed in the direction this bundle prefers: the
 * same fact, discovered at boot by the person deploying rather than in production by a probe.
 */
const SEAM_KEY = Symbol.for('@adonisjs-lasagna/sol/health-router-seam')

interface RouterSeam {
  current: HttpRouterService | null
}

function seam(): RouterSeam {
  const g = globalThis as unknown as Record<symbol, RouterSeam | undefined>
  let held = g[SEAM_KEY]
  if (!held) {
    held = { current: null }
    g[SEAM_KEY] = held
  }
  return held
}

/** Called once by the provider's diagnostics installer, in `boot`, before any routes file runs. */
export function setHealthRouter(router: HttpRouterService): void {
  seam().current = router
}

/**
 * The router, or a refusal naming why there is none.
 *
 * It does NOT fall back to importing the service. A fallback would be a second way to obtain the
 * same object, reachable only in the state this seam exists to handle, and it would put the
 * top-level `await app.booted` back in the module graph of a published entry the moment anybody
 * followed it. One door.
 */
export function healthRouter(): HttpRouterService {
  const held = seam().current
  if (held === null) {
    throw new Error(
      "multitenancyRoutes() needs the router, which sol's provider puts in place during boot. " +
        'Register `@adonisjs-lasagna/sol/providers/sol_provider` in adonisrc.ts before the routes ' +
        'file runs. (The router is pushed into a seam rather than imported here because importing ' +
        '@adonisjs/core/services/router at a published entry point breaks it in a bare process: ' +
        "see 15-egress.md's EGR-06.)"
    )
  }
  return held
}

/** Test-only reset, so a spec can drive both the refusal and the registration in one process. */
export function __resetHealthRouterForTests(): void {
  seam().current = null
}
