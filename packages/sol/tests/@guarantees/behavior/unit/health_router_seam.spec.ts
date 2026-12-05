import { test } from '@japa/runner'
import type { HttpRouterService } from '@adonisjs/core/types'
import {
  __resetHealthRouterForTests,
  healthRouter,
  setHealthRouter,
} from '../../../../src/health/unpublished/router_seam.js'
import { multitenancyRoutes } from '../../../../src/health/routes.js'

/**
 * EGR-06's half that a bare import cannot see: the router seam's two states.
 *
 * The gate `scripts/check-entry-bare-import.mjs` asserts that `/health` IMPORTS in a process with
 * no application, which is what the seam is for. What it cannot assert is what happens when the
 * function is then CALLED, and that is where the change of behaviour lives: before this, a host
 * that called `multitenancyRoutes()` without sol's provider got three routes that mounted cleanly
 * and failed at request time, because the controller resolves `HealthService` from a container with
 * no binding for it. Now it gets a refusal at the call.
 *
 * ## WHY THIS SPEC EXISTS AT ALL, which is the ISO-04 question asked of the repair
 *
 * A seam the provider fills is an ordering the type system does not hold: nothing stops a host
 * calling the routes helper before the provider boots. So the unfilled state is reachable, and a
 * control for a reachable state needs a witness. These four cases are that witness, and the
 * refusal's message is asserted rather than its class, because the message is the whole value of
 * failing here instead of at the first probe.
 */
test.group('EGR-06: the health router seam', (group) => {
  group.each.setup(() => {
    __resetHealthRouterForTests()
    return () => __resetHealthRouterForTests()
  })

  test('with nothing in the seam, reading it refuses and says what is missing', ({ assert }) => {
    assert.throws(() => healthRouter(), /multitenancyRoutes\(\) needs the router/)
  })

  test('the refusal names the provider a host has to register, not just the symptom', ({
    assert,
  }) => {
    // The one thing a reader of this error has to be told is the ACTION. A message naming only the
    // missing binding would send somebody looking at their routes file, which is the one place the
    // fault is not.
    try {
      healthRouter()
      assert.fail('expected the seam to refuse')
    } catch (error) {
      const message = (error as Error).message
      assert.include(message, 'sol_provider')
      assert.include(message, 'before the routes file runs')
      // And it says why the import is not simply there, so the next person does not "fix" it by
      // putting `@adonisjs/core/services/router` back at the top of the module.
      assert.include(message, 'bare process')
    }
  })

  test('mounting the probes without the provider refuses rather than mounting nothing useful', ({
    assert,
  }) => {
    // THE CHANGE OF FAILURE MODE, asserted end to end through the published function.
    assert.throws(() => multitenancyRoutes({ metrics: false }), /needs the router/)
  })

  test('once the provider has filled it, the probes mount through the router it was given', ({
    assert,
  }) => {
    // A double rather than a real router: the subject is WHICH object the helper registers on, and
    // a real `HttpRouterService` needs an application, which is the very thing this entry no longer
    // requires in order to be imported. Recording the paths is what proves the seam is read rather
    // than bypassed.
    const paths: string[] = []
    const fake = {
      get: (path: string) => {
        paths.push(path)
        return undefined
      },
      group: (define: () => void) => {
        define()
        return { prefix: () => undefined, use: () => undefined }
      },
    } as unknown as HttpRouterService

    setHealthRouter(fake)
    multitenancyRoutes({ metrics: false })

    assert.deepEqual(paths, ['/livez', '/readyz', '/healthz'])
  })
})
