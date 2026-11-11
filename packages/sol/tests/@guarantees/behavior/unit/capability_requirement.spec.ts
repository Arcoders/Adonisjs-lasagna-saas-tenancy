import { test } from '@japa/runner'
import {
  requireCapability,
  type CapabilityRequirement,
} from '../../../../src/plugin/capability_requirement.js'
import CapabilityAbsentException from '../../../../src/plugin/capability_absent_exception.js'
import { METERING_CAPABILITY } from '../../../../src/metering/metering_capability.js'
import { FAILURE_POLICIES } from '../../../../src/contracts/failure_policy.js'

/**
 * MTR-05 and BND-03: the three postures for an absent capability, and the one this kernel declares.
 *
 * WHAT THIS TIER CAN WITNESS AND WHAT IT CANNOT, said before the first assertion. These cases run
 * in a process with NO application, so the registry cannot be asked at all and every capability is
 * absent. That is the half of the invariant this repository can reach: which refusal each posture
 * produces, that the refusal is typed, and that it carries the code and the status a caller
 * handles. MTR-05's own `Guard` field asks for "a fault-injection spec with the satellite absent",
 * and sol's `tests/` holds `@architecture` and `@guarantees` and no `@integration`, so the other
 * half, that an installed-and-registered provider is FOUND, is owed with that tier.
 *
 * THE REACHABILITY HERE IS ITSELF A REPAIR AND IT IS WORTH THE PARAGRAPH. The first version of
 * `requireCapability` read `app.container` from `@adonisjs/core/services/app`, which resolves to
 * `undefined` where no application has been created, so it threw a `TypeError` before the posture
 * was reached: a caller under `fail-closed` got an untyped crash instead of the typed refusal, and
 * a caller under `fail-open` got a crash instead of carrying on. Nothing would have noticed,
 * because there was no spec, and there was no spec because the function could not be called.
 */

test.group('plugin | an absent capability takes the posture its requirement declares', () => {
  test('fail-closed refuses with a typed exception carrying its code and status', async ({
    assert,
  }) => {
    const requirement: CapabilityRequirement<'metering'> = {
      name: 'metering',
      whenAbsent: 'fail-closed',
    }
    await assert.rejects(() => requireCapability(requirement), /fail-closed/)

    // The code and the status are what a host's exception handler branches on, so they are asserted
    // rather than left to the class name: a 503 says nothing is broken and something is not
    // installed, which is the one thing an operator can act on.
    let caught: unknown
    try {
      await requireCapability(requirement)
    } catch (error) {
      caught = error
    }
    assert.instanceOf(caught, CapabilityAbsentException)
    assert.equal(CapabilityAbsentException.code, 'E_CAPABILITY_ABSENT')
    assert.equal(CapabilityAbsentException.status, 503)
  })

  test('the refusal names the capability and says WHY it could not be had', async ({ assert }) => {
    // Two absences, one posture, two messages. A host that did not install the provider and a
    // caller reaching this with no application are different mistakes, and an operator sent to
    // `npm i` over a wiring bug has been told the wrong thing by the control that refused them.
    let message = ''
    try {
      await requireCapability({ name: 'metering', whenAbsent: 'fail-closed' })
    } catch (error) {
      message = (error as Error).message
    }
    assert.include(message, 'metering')
    assert.include(message, 'no application is running')
    assert.include(message, 'fail-closed')
  })

  test('fail-open answers undefined and does not throw', async ({ assert }) => {
    const resolved = await requireCapability({ name: 'metering', whenAbsent: 'fail-open' })
    assert.isUndefined(resolved)
  })

  test('fail-open-announced also answers undefined, and the announcement cannot break it', async ({
    assert,
  }) => {
    // The announcement is best-effort by construction: it reaches the tracer inside a `try` and
    // swallows its own failure, because observability that can break the work it describes is
    // worse than observability that occasionally misses one. In this tier the publish reaches a
    // diagnostics channel with no subscriber, which is exactly what it does in production with no
    // host bridge attached.
    const resolved = await requireCapability({
      name: 'metering',
      whenAbsent: 'fail-open-announced',
    })
    assert.isUndefined(resolved)
  })

  test('every posture in the vocabulary is handled, with no fourth answer', async ({ assert }) => {
    // The `switch` ends in `assertNever`, so a fourth member of FAILURE_POLICIES is a compile
    // error at that branch rather than a value falling into whichever arm happens to be last.
    // What this case adds is the runtime half: each member really produces its own outcome, so
    // the three are three and not two with an alias.
    const outcomes: string[] = []
    for (const policy of FAILURE_POLICIES) {
      try {
        const resolved = await requireCapability({ name: 'metering', whenAbsent: policy })
        outcomes.push(resolved === undefined ? 'undefined' : 'resolved')
      } catch (error) {
        outcomes.push((error as Error).constructor.name)
      }
    }
    assert.deepEqual(outcomes, ['CapabilityAbsentException', 'undefined', 'undefined'])
    assert.lengthOf(FAILURE_POLICIES, 3)
  })
})

test.group('metering | the kernel declares one requirement and it is fail-closed', () => {
  test('METERING_CAPABILITY names the capability and the posture MTR-05 states', ({ assert }) => {
    // The posture is `fail-closed` and the cost is one-directional: a host that installs `ai`
    // without `quotas` gets refusals rather than free inference. The opposite turns a missing npm
    // package into unbounded provider spend.
    assert.deepEqual({ ...METERING_CAPABILITY }, { name: 'metering', whenAbsent: 'fail-closed' })
  })

  test('its posture is a member of the vocabulary and not a string of its own', ({ assert }) => {
    assert.include([...FAILURE_POLICIES], METERING_CAPABILITY.whenAbsent)
  })

  test('the declared posture really refuses, which is the two halves meeting', async ({
    assert,
  }) => {
    // The declaration and the door are separate files, and a spec that only read the constant
    // would be asserting that a literal is the literal it is. This one hands the real requirement
    // to the real resolver, which is the only assertion here that could fail if either half moved.
    await assert.rejects(() => requireCapability(METERING_CAPABILITY), /fail-closed/)
  })
})
