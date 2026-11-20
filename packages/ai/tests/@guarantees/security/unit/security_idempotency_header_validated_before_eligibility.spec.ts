import { test } from '@japa/runner'
import type { IsthmusGuardTrippedPayload } from '@adonisjs-lasagna/sol/types'
import AIException from '../../../../src/runtime/ai_exception.js'
import { clientScope } from '../../../../src/async/idempotency.js'
import {
  __resetAiGuardCounters,
  __resetAiGuardRateLimit,
  __setAiGuardDispatcherForTests,
} from '../../../../src/guards/ai_guard_audit.js'

/**
 * A PRESENT HEADER IS VALIDATED BEFORE ANY ELIGIBILITY TEST, in all four cells.
 *
 * N4's behavioural half. The brand and the un-export are compile-time and need no spec: a scope
 * literal does not typecheck anywhere, the compiler named all twenty-six sites on the day the brand
 * landed, and `validateIdempotencyKeyHeader` cannot be reached from outside the module. What no type
 * reaches is the ORDER of the two statements inside the mint, and that order is the defect.
 *
 * THE DEFECT WAS TWO DIFFERENT SKIPS AT TWO CALL SITES, which is why a per-site fix would have left
 * a third way to be wrong. The module's contract says an empty, oversized or non-printable key is a
 * malformed request: emit `guard.ai_idempotency_key` and reject with a 400. Chat gated the
 * validation on `confirmations.length === 0`, so a request carrying a confirmation header never
 * validated and never emitted. Extract returned BEFORE validating when the principal was null, and
 * its own `x-ai-extract-confirmation` header did not gate it at all. Both are "the controller
 * decides when to validate".
 *
 * **THE HONEST IMPACT IS THE GUARD SIGNAL AND THE DOCTRINE, NOT A BYPASS**, which both panel lenses
 * corrected in the same direction and which this file does not overstate: without a resolvable
 * principal the header is inert, so nothing was reachable that should not have been. What was lost
 * is the 400 and a counter reading ZERO on the endpoint somebody was probing, and a counter is what
 * an operator alerts on.
 *
 * WHY THE CELLS ARE AT THE MINT AND NOT AT THE TWO CONTROLLERS, which is a divergence from the way
 * `15-async-idempotency.md` specifies this and is worth stating. That document drives both
 * controllers, because when it was written the order lived IN them. After N4 a controller has
 * nothing left to decide: it hands over a raw header, a principal and a suppression flag, and the
 * compiler gives it no other route to a scope. So a controller-level cell would assert that the
 * controller calls the mint, which the brand already forces, while the property itself lives here.
 * The entry points are covered where it matters: `security_idempotency_header_tamper_rejected.spec.ts`
 * and the `guard.ai_idempotency_key` recipe in the emission matrix were both rewritten onto this
 * mint in the same commit as the un-export, and both of them were green before while `/ai/extract`
 * never reached the validator at all.
 */

const TENANT = 'tenant-1'
const MALFORMED = 'x'.repeat(10 * 1024)
const VALID = 'retry-abc-123'

let captured: IsthmusGuardTrippedPayload[] = []

/**
 * Let the guard dispatcher run, because the emission is ASYNC and the cells below count captures.
 *
 * Three of the four cells were red on their first run for exactly this: the refusal is synchronous
 * and the emission is not, so a count read in the same turn reads an empty array. A capture count
 * read too early is an assertion that passes for the wrong reason as soon as somebody "fixes" it by
 * expecting zero, which is the inert-witness shape this repository keeps finding.
 */
const settle = () => new Promise<void>((resolve) => setImmediate(resolve))

test.group('security: the header is validated before eligibility', (group) => {
  group.each.setup(() => {
    captured = []
    __resetAiGuardCounters()
    __resetAiGuardRateLimit()
    __setAiGuardDispatcherForTests(async (payload) => {
      captured.push(payload)
    })
  })

  group.each.teardown(() => {
    __setAiGuardDispatcherForTests(undefined)
    __resetAiGuardCounters()
    __resetAiGuardRateLimit()
  })

  test('CELL 1: no principal and a malformed header still refuses and still emits', async ({
    assert,
  }) => {
    // The cell that was red before N4, at both endpoints and for two different reasons. Extract
    // returned null here before validating; chat reached the validation only if no confirmation was
    // presented. A caller with no principal gets no idempotency either way, which is why the impact
    // is the signal rather than a bypass, and the signal is the whole point of a guard counter.
    const threw = refuse(() =>
      clientScope({ tenantId: TENANT, principal: null, headerKey: MALFORMED })
    )

    assert.instanceOf(threw, AIException)
    assert.equal(threw.aiCode, 'invalid_request')
    assert.equal(threw.httpStatus, 400)
    await settle()
    assert.lengthOf(captured, 1)
    assert.equal(captured[0]!.id, 'guard.ai_idempotency_key')
    assert.equal(captured[0]!.tenantId, TENANT)
  })

  test('CELL 2: a principal and a malformed header refuses and emits once', async ({ assert }) => {
    const threw = refuse(() =>
      clientScope({ tenantId: TENANT, principal: 'user-1', headerKey: MALFORMED })
    )

    assert.equal(threw.httpStatus, 400)
    await settle()
    assert.lengthOf(captured, 1, 'exactly one emission, not one per layer that noticed')
  })

  test('CELL 3: a suppressed request with a malformed header STILL refuses, which chat could not', async ({
    assert,
  }) => {
    // The cell chat's gate made unreachable. `suppressed` is what a confirming request passes, and
    // it is evaluated AFTER the validation now: a request that will not be cached is still a
    // request whose malformed header is a malformed request.
    const threw = refuse(() =>
      clientScope({
        tenantId: TENANT,
        principal: 'user-1',
        headerKey: MALFORMED,
        suppressed: true,
      })
    )

    assert.equal(threw.httpStatus, 400)
    await settle()
    assert.lengthOf(captured, 1)
  })

  test('CELL 4: a well-formed header mints for an eligible caller and emits nothing', async ({
    assert,
  }) => {
    const scope = clientScope({ tenantId: TENANT, principal: 'user-1', headerKey: VALID })

    assert.isNotNull(scope)
    assert.equal(scope!.headerKey, VALID)
    assert.equal(scope!.domain, 'client')
    await settle()
    assert.lengthOf(captured, 0, 'a valid key is not a guard event')
  })

  test('and an INELIGIBLE caller with a well-formed header gets no scope and no emission', async ({
    assert,
  }) => {
    // The null arm of the whole invariant, and the reason the order matters rather than the
    // validation alone: validating first must not turn an ineligible request into an eligible one.
    // Both of these are eligibility and neither is a guard event.
    assert.isNull(clientScope({ tenantId: TENANT, principal: null, headerKey: VALID }))
    assert.isNull(
      clientScope({ tenantId: TENANT, principal: 'user-1', headerKey: VALID, suppressed: true })
    )
    assert.isNull(
      clientScope({ tenantId: TENANT, principal: 'user-1', headerKey: undefined }),
      'an absent header is not a malformed one: it is a request that asked for no idempotency'
    )
    await settle()
    assert.lengthOf(captured, 0)
  })
})

/** Run a thunk that must throw an `AIException`, and hand back the exception. */
function refuse(thunk: () => unknown): AIException {
  try {
    thunk()
  } catch (error) {
    if (error instanceof AIException) return error
    throw error
  }
  throw new Error('expected a refusal and the call resolved')
}
