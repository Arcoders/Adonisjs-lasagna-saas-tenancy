import { test } from '@japa/runner'
import { HttpRequest } from '@adonisjs/core/http'
import {
  REQUEST_MACRO_DEADLINE_MS,
  registerTenantRequestMacro,
  __resetRequestMacrosForTests,
} from '../../../../src/http/request_macros.js'
import { requestMacro } from '../../../../src/plugin/builders.js'
import { pluginName } from '../../../../src/sdk/brands.js'
import type { ExtensionRun } from '../../../../src/sdk/execute_extension.js'

/**
 * F81's witnesses, and the first of them is the defect nothing in this repository could see.
 *
 * WHAT THE LEDGER ROW SAYS. `design/core-readiness/FINDINGS.md`'s F81: "A plugin request macro gets
 * no deadline, no abort signal and no execution scope: it is called raw. It is also memoized only
 * after the await, so two concurrent reads in one request both run `spec.resolve`, double-executing
 * a non-idempotent macro." Both halves live in one function, which is why `10-platform.md` section 1
 * says "the memoisation half lands in the same edit because it is the same function".
 *
 * WHY THE DOUBLE EXECUTION IS THIS REPOSITORY'S OWN SHAPE. The frozen body read
 * `if (memoKey in self) return self[memoKey]`, then awaited the resolver, then stored the value, and
 * the comment above it explained with real care why the check is for PRESENCE rather than
 * truthiness: so that a macro resolving to `undefined` memoises once instead of recomputing every
 * read. That reasoning is correct, and it is correct about sequential reads only. Two concurrent
 * reads both pass a presence check against a slot nothing has written yet. A control resolved,
 * documented, and wrong in the one dimension that mattered is `01-diagnosis.md`'s R4, and the care
 * in the comment is what made it survive.
 *
 * HOW THESE DRIVE A MACRO WITHOUT AN HTTP SERVER. `registerTenantRequestMacro` installs the resolver
 * on `HttpRequest.prototype` through AdonisJS's `macro`, so the cases read it back off the prototype
 * and call it with a `this` of their own. That is the real installed function, not a copy of its
 * body. `requireTenant` is left unset throughout, because `this.tenant()` is the tenant-resolution
 * path and not this invariant's subject.
 */

/** A `this` the installed macro is happy with: the memo lives on it under a private Symbol. */
function fakeRequest(): object {
  return Object.create(HttpRequest.prototype) as object
}

function readMacro(name: string, self: object): Promise<unknown> {
  const proto = HttpRequest.prototype as unknown as Record<string, unknown>
  const fn = proto[name]
  if (typeof fn !== 'function') throw new Error(`request.${name}() is not installed`)
  return (fn as (this: object) => Promise<unknown>).call(self)
}

test.group('F81 a request macro resolves once and runs bounded', (group) => {
  group.each.teardown(() => {
    __resetRequestMacrosForTests()
  })

  test('TWO CONCURRENT READS RUN THE RESOLVER ONCE', async ({ assert }) => {
    // The defect, as a test. Against the frozen body this asserts 1 and gets 2.
    let runs = 0
    registerTenantRequestMacro(
      requestMacro({
        name: 'report',
        resolve: async () => {
          runs += 1
          await new Promise((resolve) => setTimeout(resolve, 10))
          return runs
        },
      })
    )
    const self = fakeRequest()
    const [a, b] = await Promise.all([readMacro('report', self), readMacro('report', self)])
    assert.equal(
      runs,
      1,
      'the resolver ran twice, which is F81: the memo was written after the await'
    )
    assert.strictEqual(a, b, 'both readers must see one settlement and not two')
  })

  test('a macro resolving to undefined still memoises once, which is the property the frozen comment protected', async ({
    assert,
  }) => {
    // Discipline rule 9's half of this change: the presence check was there for a reason, and the
    // reason survives the repair. A truthiness check would recompute here, so this case is what
    // stops the repair from being written as `if (self[memoKey])`.
    let runs = 0
    registerTenantRequestMacro(
      requestMacro({
        name: 'maybe',
        resolve: () => {
          runs += 1
          return undefined
        },
      })
    )
    const self = fakeRequest()
    assert.isUndefined(await readMacro('maybe', self))
    assert.isUndefined(await readMacro('maybe', self))
    assert.equal(runs, 1)
  })

  test('two reads on DIFFERENT requests each resolve, because the memo is per request', async ({
    assert,
  }) => {
    let runs = 0
    registerTenantRequestMacro(
      requestMacro({
        name: 'perRequest',
        resolve: () => {
          runs += 1
          return runs
        },
      })
    )
    assert.equal(await readMacro('perRequest', fakeRequest()), 1)
    assert.equal(await readMacro('perRequest', fakeRequest()), 2)
  })

  test('a REJECTION is not memoised, so a later read tries again', async ({ assert }) => {
    // The one way the promise form is weaker than the value form if written without care: a stored
    // rejected promise makes every later read in the request fail with the first read's error,
    // including one that would now succeed, and on a slot nobody awaits it is an unhandled
    // rejection. The frozen body never stored anything on the error path, so this case pins that
    // the repair did not quietly change the failure behaviour.
    let runs = 0
    registerTenantRequestMacro(
      requestMacro({
        name: 'flaky',
        resolve: () => {
          runs += 1
          if (runs === 1) throw new Error('first read fails')
          return 'second read works'
        },
      })
    )
    const self = fakeRequest()
    await assert.rejects(() => readMacro('flaky', self), /first read fails/)
    assert.equal(await readMacro('flaky', self), 'second read works')
  })

  test('the resolver receives a run carrying the deadline signal and the capability', async ({
    assert,
  }) => {
    let seen: ExtensionRun | undefined
    registerTenantRequestMacro(
      requestMacro({
        name: 'bounded',
        resolve: (_request, run) => {
          seen = run
          return 1
        },
      })
    )
    await readMacro('bounded', fakeRequest())
    assert.instanceOf(seen?.signal, AbortSignal)
    assert.isDefined(seen?.caps, 'PLT-01 mints for this invocation like any other')
  })

  test('a hung resolver is abandoned at its deadline rather than holding the request', async ({
    assert,
  }) => {
    registerTenantRequestMacro(
      requestMacro({ name: 'hung', resolve: () => new Promise(() => {}) }),
      undefined,
      25
    )
    await assert.rejects(
      () => readMacro('hung', fakeRequest()),
      /exceeded its 25ms execution deadline/
    )
  })

  test('the deadline is the request-path number, not the lifecycle one', ({ assert }) => {
    // A macro shares the caller's latency budget, unlike a lifecycle hook, so this number is the
    // authorizer's and not the hook registry's ten minutes. Pinned so the two cannot be confused.
    assert.equal(REQUEST_MACRO_DEADLINE_MS, 1000)
  })

  test('a macro registered by a plugin is attributed to it at invocation', async ({ assert }) => {
    const plugin = pluginName('reporting')
    let seen: string | undefined
    registerTenantRequestMacro(
      requestMacro({
        name: 'attributed',
        resolve: (_request, run) => {
          seen = run.caps.plugin
          return 1
        },
      }),
      plugin
    )
    await readMacro('attributed', fakeRequest())
    assert.equal(seen, plugin)
  })

  test('a one-parameter resolver written before this wave still compiles and still runs', async ({
    assert,
  }) => {
    registerTenantRequestMacro(requestMacro({ name: 'legacy', resolve: () => 'value' }))
    assert.equal(await readMacro('legacy', fakeRequest()), 'value')
  })
})
