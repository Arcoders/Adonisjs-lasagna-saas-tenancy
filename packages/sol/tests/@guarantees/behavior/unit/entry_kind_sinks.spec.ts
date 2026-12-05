import { test } from '@japa/runner'
import { SCOPE_ENTRY_KINDS, type ScopeEntryKind } from '../../../../src/types/scope.js'
import { admitTenantScope } from '../../../../src/scope/active_tenant_scope.js'
import {
  __resetIsthmusRateLimit,
  __setIsthmusDispatcherForTests,
} from '../../../../src/isthmus/audit.js'
import type { TenantModelContract } from '../../../../src/types/contracts.js'

/**
 * BGD-01: a background entry declares its kind, and the kind reaches the refusal.
 *
 * ## WHAT WAS ALREADY TRUE AND WHAT WAS NOT, MEASURED 2026-12-05
 *
 * Two of the three sinks already carried the kind, because LIF-02 and LIF-04 needed it: the refusal
 * event `guard.background_refused` carries `entry` in its metadata, and `tenant_log_context.ts`
 * binds `tenantEntry`. **The SPAN did not**, and `options.entry` sits two statements below the
 * `withSpan` call, so a trace could say which tenant was active and not which of the four doors
 * opened it. That is precisely the "four callers looking identical to everything downstream" this
 * invariant replaces, surviving in the sink an operator reaches for first.
 *
 * ## THE SPAN IS NOT WITNESSED HERE AND THAT IS DELIBERATE, NOT AN OMISSION
 *
 * A first draft of this file asserted the span by calling `tracer.withSpan('tenancy.run', {...})`
 * with the attributes written out in the test. **That witness was INERT**: it asserts that the
 * tracer publishes what it is handed, which is `tracer_channels.spec.ts`'s subject, and says
 * nothing about whether `tenancy.ts`'s own call site includes the kind. It would have stayed green
 * with the attribute deleted from the real call, which is the one thing it existed to catch.
 *
 * Driving the real call site means `runWithTenant`, which opens a tenant connection and needs a
 * booted application, so the unit tier cannot reach it. So the span is held STATICALLY, by
 * `scripts/check-entry-kind-reaches-sinks.mjs` rule 2, which reads the attribute literal of that
 * specific `withSpan` call and goes red when the kind is not in it; its own self-test plants
 * exactly the deletion this spec could not see. That is the honest division, and the invariant's
 * `Guard` field says which half is which rather than implying a spec covers all three.
 */

const tenantAt = (status: string): TenantModelContract =>
  ({ id: 'acme', status }) as unknown as TenantModelContract

/**
 * Every guard event dispatched while `body` runs, read through the package's own test seam.
 *
 * `__setIsthmusDispatcherForTests` is the seam `emitIsthmusEvent` dispatches through, so this reads
 * what a host's subscriber would be handed rather than a counter. The helper SWALLOWS the throw on
 * purpose: LIF-04's order is to emit on the line before the throw, so the event is this spec's
 * subject and the refusal itself is `behavior_lifecycle_door.spec.ts`'s.
 */
async function refusalsDuring(
  body: () => void
): Promise<{ id: string; metadata?: Record<string, unknown> }[]> {
  const received: { id: string; metadata?: Record<string, unknown> }[] = []
  // THE RATE LIMIT IS RESET PER BODY, which the loop case below needs: `emit` drops a trip past its
  // severity's window and counts it as `rate_limited`, so four refusals in one tick would arrive as
  // fewer than four and the case would read as a missing kind rather than a throttle.
  __resetIsthmusRateLimit()
  __setIsthmusDispatcherForTests(async (event: unknown) => {
    received.push(event as { id: string; metadata?: Record<string, unknown> })
  })
  try {
    body()
  } catch {
    // See above: the throw is another invariant's subject.
  }
  // THE DISPATCH IS A MICROTASK and this await is why. `emit` ends in
  // `void Promise.resolve().then(() => dispatch(payload))`, fire-and-forget so the reject path never
  // waits on listeners, so reading `received` synchronously after `body()` finds it EMPTY. A first
  // draft of this helper did exactly that and all three cases failed against correct code.
  await new Promise<void>((resolve) => setImmediate(resolve))
  // Restored after the await, not in a `finally` before it: `emit` captures the dispatcher
  // eagerly, so an early restore still delivers, but relying on that would make this helper read
  // as if the order did not matter.
  __setIsthmusDispatcherForTests(undefined)
  return received
}

test.group('BGD-01: the vocabulary is closed and derived', () => {
  test('the four kinds are exactly the four the invariant names', ({ assert }) => {
    // A fifth kind needs a row wherever a transport maps a disposition, which is LIF-01's Record.
    // This is the array that makes that a compile error rather than an omission.
    assert.deepEqual([...SCOPE_ENTRY_KINDS], ['request', 'job', 'command', 'tick'])
  })

  test('the type is the array, so neither can drift from the other', ({ assert }) => {
    // Not a tautology to a reader: the alternative shipped in this repository more than once, a
    // hand-written union beside an array, where adding a member to one leaves the other silent.
    const kinds: readonly ScopeEntryKind[] = SCOPE_ENTRY_KINDS
    assert.lengthOf(kinds, 4)
    for (const kind of kinds) assert.isTrue(SCOPE_ENTRY_KINDS.includes(kind))
  })
})

test.group('BGD-01: the kind reaches the refusal, which is the sink it names', () => {
  test('a refused JOB says it was a job', async ({ assert }) => {
    const published = await refusalsDuring(() => {
      admitTenantScope({ tenant: tenantAt('suspended'), entry: 'job', accepts: ['serve'] })
    })
    const refusal = published.find((m) => m.id === 'guard.background_refused')
    assert.exists(refusal, 'no guard.background_refused was published')
    assert.equal(refusal?.metadata?.entry, 'job')
  })

  test('and a refused TICK says tick, so the four do not read alike', async ({ assert }) => {
    // THE WHOLE POINT OF THE INVARIANT. Before the kind reached the event, an operator paged by a
    // refusal could not tell a scheduled tick from an inbound request, and the two are acted on
    // differently: one is a deploy's problem and the other is a caller's.
    const published = await refusalsDuring(() => {
      admitTenantScope({ tenant: tenantAt('suspended'), entry: 'tick', accepts: ['serve'] })
    })
    const refusal = published.find((m) => m.id === 'guard.background_refused')
    assert.equal(refusal?.metadata?.entry, 'tick')
  })

  test('every one of the four kinds arrives as itself', async ({ assert }) => {
    // Driven over the array rather than over a list written here, so a fifth kind joins this case
    // the day it joins the vocabulary instead of being quietly untested.
    for (const entry of SCOPE_ENTRY_KINDS) {
      const published = await refusalsDuring(() => {
        admitTenantScope({ tenant: tenantAt('suspended'), entry, accepts: ['serve'] })
      })
      const refusal = published.find((m) => m.id === 'guard.background_refused')
      assert.equal(refusal?.metadata?.entry, entry, `${entry} did not reach the refusal event`)
    }
  })
})
