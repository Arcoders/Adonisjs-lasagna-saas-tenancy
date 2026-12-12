import { test } from '@japa/runner'
import { HttpRequest } from '@adonisjs/core/http'
import { __setMemoizedTenant } from '../../../../src/http/request_macros.js'
import type { TenantModelContract, TenantStatus } from '../../../../src/types/contracts.js'

/**
 * `request.tenant()`'S LIFECYCLE FLOOR, AND THE RE-CHECK THAT STOPS THE MEMO FROM LAUNDERING IT.
 *
 * The macro at `request_macros.ts:336` memoizes the resolved tenant on the request under a private
 * symbol and answers from that memo on every later read. `assertTenantActive` is called on the memo
 * hit as well as on the fresh resolve, and the comment above that call says why in one sentence: "an
 * earlier `allowInactive: true` call must not leak an inactive tenant into a later strict call
 * through the memo". That is the whole subject of this file, because it is a refusal that MUST
 * happen and whose absence is invisible: the strict read would answer a suspended tenant and every
 * other assertion about the macro would stay green.
 *
 * WHY `security` AND NOT `behavior`. The thing being held is that a suspended or soft-deleted tenant
 * is not served, and the way it fails is that an admin or recovery flow earlier in the same request
 * widens what a later ordinary read is allowed to see. A spec about which status code a vocabulary
 * maps to would be `behavior`; this one is about a tenant being served when it must be refused.
 *
 * WHAT MAKES IT CHEAP, measured rather than assumed. The memo branch returns at
 * `request_macros.ts:344` before the repository is resolved, before the tracer opens a span and
 * before any driver is asked to connect, so every case here runs in a process with no application,
 * no container binding and no database. `__setMemoizedTenant` is the seam `@adonisjs-lasagna/sol/testing`
 * already publishes for exactly this, and the macro reads the same symbol it writes.
 *
 * WHAT THIS FILE DOES NOT WITNESS, stated rather than implied. `assertTenantActive` is NOT exported,
 * so there is no way to call it other than through the macro, and that is the right shape: a case
 * calling it directly would hold the classifier, which
 * `tests/@guarantees/behavior/unit/behavior_lifecycle_door.spec.ts` already does, and would stop
 * holding that the macro consults it. The fresh-resolve half of the floor needs a repository and a
 * driver and is therefore not here; what IS here is the memo half, which is the half an attacker
 * reaches without either.
 *
 * AND THE ASSERTION IS ON THE CODE AND NEVER ONLY ON THE STATUS, because two different refusals in
 * this package answer 403: `E_TENANT_SUSPENDED` is the lifecycle floor's and
 * `E_TENANT_ACCESS_FORBIDDEN` is the authorizer's. A case asserting `status === 403` would stay
 * green if the floor were replaced by an authorizer denial, which is a different gate with a
 * different ordering, so the code is what names the gate that refused.
 */

const TENANT_ID = '7f1c4e1a-2b3d-4f5a-8c9e-0d1a2b3c4d5e'

/** A tenant row the case controls, shaped as the classifier reads it and nothing more. */
function tenantRow(over: { status?: string; isDeleted?: boolean } = {}): TenantModelContract {
  return {
    id: TENANT_ID,
    name: 'Tenant Under Test',
    status: (over.status ?? 'active') as TenantStatus,
    isDeleted: over.isDeleted ?? false,
  } as unknown as TenantModelContract
}

/**
 * The built-in macro, read off the prototype the module-scope side effect installed.
 *
 * It is read per call rather than captured once, so a case cannot be reading a handle the module
 * replaced. `.call` is how it is invoked, because `this` is the request and the fake request is the
 * only thing that needs to exist.
 */
function tenantMacro(): (
  this: unknown,
  options?: { allowInactive?: boolean }
) => Promise<TenantModelContract> {
  const macro = (HttpRequest.prototype as unknown as Record<string, unknown>)['tenant']
  if (typeof macro !== 'function') {
    throw new Error(
      'the built-in tenant macro is not installed on HttpRequest.prototype, so this file is ' +
        'asserting over nothing: importing request_macros.js is what installs it'
    )
  }
  return macro as (
    this: unknown,
    options?: { allowInactive?: boolean }
  ) => Promise<TenantModelContract>
}

/** A request object carrying nothing but whatever the memo seam writes onto it. */
function fakeRequest(): HttpRequest {
  return {} as unknown as HttpRequest
}

/** The error's stable code, which is what names the gate that refused. */
function codeOf(err: unknown): string | undefined {
  return (err as { code?: string } | undefined)?.code
}

function statusOf(err: unknown): number | undefined {
  return (err as { status?: number } | undefined)?.status
}

test.group('the tenant macro re-checks the lifecycle floor on every memo read', () => {
  test('the macro is installed on the prototype, which is what makes every case below reachable', ({
    assert,
  }) => {
    // The anti-inert case. Every other case in this file calls `tenantMacro()`, and if the
    // module-scope `HttpRequest.macro('tenant', ...)` ever stopped running, they would all throw the
    // helper's own error and read as failures of the floor rather than of the install. This one says
    // which it is.
    assert.typeOf(
      (HttpRequest.prototype as unknown as Record<string, unknown>)['tenant'],
      'function'
    )
  })

  test('a permissive read of a suspended tenant does not license the strict read that follows it', async ({
    assert,
  }) => {
    const request = fakeRequest()
    const suspended = tenantRow({ status: 'suspended' })
    __setMemoizedTenant(request, suspended)

    // THE ORDER IS THE WITNESS. The permissive read happens FIRST and succeeds, which is what puts
    // an inactive tenant in the memo in the only way a request path can: an admin or recovery flow
    // that legitimately asked for it. A file that only ever read strictly would pass against a macro
    // with no re-check at all, because the memo would hold nothing the floor had to catch.
    const served = await tenantMacro().call(request, { allowInactive: true })
    assert.strictEqual(served, suspended)

    const err = await tenantMacro()
      .call(request)
      .then(
        () => undefined,
        (e: unknown) => e
      )
    assert.isDefined(err, 'the strict read served a suspended tenant out of the memo')
    assert.equal(codeOf(err), 'E_TENANT_SUSPENDED')
    assert.equal(statusOf(err), 403)
  })

  test('the strict refusal does not burn: a second strict read is refused the same way', async ({
    assert,
  }) => {
    const request = fakeRequest()
    __setMemoizedTenant(request, tenantRow({ status: 'suspended' }))

    for (const attempt of [1, 2, 3]) {
      const err = await tenantMacro()
        .call(request)
        .then(
          () => undefined,
          (e: unknown) => e
        )
      assert.equal(
        codeOf(err),
        'E_TENANT_SUSPENDED',
        `read number ${attempt} was not refused by the lifecycle floor`
      )
    }
  })

  test('a soft-deleted tenant is refused even when its status column says active', async ({
    assert,
  }) => {
    // The independent axis the classifier's own docblock calls out: soft deletion OUTRANKS status, so
    // a row whose status is `active` and whose `deletedAt` is set is refused. A status-only floor
    // would serve this row and no other case in this file would notice.
    const request = fakeRequest()
    __setMemoizedTenant(request, tenantRow({ status: 'active', isDeleted: true }))
    const err = await tenantMacro()
      .call(request)
      .then(
        () => undefined,
        (e: unknown) => e
      )
    assert.equal(codeOf(err), 'E_TENANT_SUSPENDED')
  })

  test('the floor refuses the PERMANENT half only, so a provisioning tenant is still served here', async ({
    assert,
  }) => {
    // This is the half that is easy to get wrong in the safe-looking direction. The macro's own
    // comment states the posture: "`request.tenant()` still serves a provisioning or failed tenant
    // and the guard middleware still gates those later, because those are the retryable half and
    // this gate is not theirs." Widening the floor to every refusal would look like hardening and
    // would move a 503 from after the authorizer to before it, which is the ordering
    // `http_refusal.ts` exists to carry: a non-member must not learn a tenant's provisioning state.
    // So the two retryable statuses are asserted to pass THIS gate, by name.
    for (const status of ['provisioning', 'failed']) {
      const request = fakeRequest()
      const row = tenantRow({ status })
      __setMemoizedTenant(request, row)
      const served = await tenantMacro().call(request)
      assert.strictEqual(served, row, `the floor refused a ${status} tenant, which is not its gate`)
    }
  })

  test('an active tenant is served, which is what keeps every refusal above from being vacuous', async ({
    assert,
  }) => {
    const request = fakeRequest()
    const active = tenantRow()
    __setMemoizedTenant(request, active)
    assert.strictEqual(await tenantMacro().call(request), active)
  })

  test('an ABSENT allowInactive and an allowInactive set to undefined are both strict', async ({
    assert,
  }) => {
    // The absence-versus-value shape, which this repository treats as a defect class rather than a
    // style question. `options?.allowInactive` is read for truthiness, so four spellings have to
    // agree: no options object, the key absent, the key present and undefined, and an explicit false.
    // A refactor reaching for `'allowInactive' in options` would admit the third while the first two
    // stayed refused.
    //
    // THE THIRD SPELLING IS A COMPILE ERROR FOR A TYPED CALLER AND THE CAST IS WHY THIS CASE EXISTS
    // ANYWAY. `exactOptionalPropertyTypes` is on, so `{ allowInactive: undefined }` does not satisfy
    // `{ allowInactive?: boolean }`, which was measured by writing it without the cast and watching
    // `tsc` refuse it. That closes the door for TypeScript and not for the surface: this macro is
    // reachable from a plain-JS host and from anything that spreads a parsed object, where an absent
    // key arrives as a present undefined one. So the compiler holds the typed half and the case holds
    // the half it cannot see, which is the only honest division between the two.
    const spellings: Array<[string, unknown]> = [
      ['no options object', undefined],
      ['an empty options object', {}],
      ['an explicitly undefined key', { allowInactive: undefined }],
      ['an explicit false', { allowInactive: false }],
    ]
    for (const [label, options] of spellings) {
      const request = fakeRequest()
      __setMemoizedTenant(request, tenantRow({ status: 'suspended' }))
      const err = await tenantMacro()
        .call(request, options as { allowInactive?: boolean } | undefined)
        .then(
          () => undefined,
          (e: unknown) => e
        )
      assert.equal(codeOf(err), 'E_TENANT_SUSPENDED', `${label} was treated as an opt-in`)
    }
  })

  test('the memo is per request, so one request opting in does not widen another', async ({
    assert,
  }) => {
    // The symbol is written on the request OBJECT, so two concurrent requests for the same suspended
    // tenant cannot share a verdict. Written as a case because the alternative implementation, a
    // module-level Map keyed by tenant id, would pass every other case in this file and would leak an
    // admin flow's opt-in to every request in the process for as long as the entry lived.
    const admin = fakeRequest()
    const ordinary = fakeRequest()
    const suspended = tenantRow({ status: 'suspended' })
    __setMemoizedTenant(admin, suspended)
    __setMemoizedTenant(ordinary, suspended)

    assert.strictEqual(await tenantMacro().call(admin, { allowInactive: true }), suspended)
    const err = await tenantMacro()
      .call(ordinary)
      .then(
        () => undefined,
        (e: unknown) => e
      )
    assert.equal(codeOf(err), 'E_TENANT_SUSPENDED')
  })
})
