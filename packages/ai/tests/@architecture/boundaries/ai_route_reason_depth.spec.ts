import { test } from '@japa/runner'
import { AI_ROUTE_REASON_DEPTH, AI_ROUTE_REJECT_REASONS } from '../../../src/egress/model_router.js'

/**
 * The depth table is the router's whole answer to "which failure was the blocker",
 * and nothing was checking it.
 *
 * Two adversarial passes over this module have now found bugs in that table, both of
 * the same shape: two checkpoints sharing a number, so `drop()`'s strict `>` left the
 * winner to be decided by whichever row the host happened to write first in their
 * config file. The first pass found `provider_unregistered` tied with
 * `residency_refused` (a residency denial answered 422 with a false sentence and
 * `guard.ai_residency_denied` never fired) and `retired` tied with `circuit_open` (a
 * transient outage answered 410 Gone, which is FATAL).
 *
 * Both were fixed by hand, and by hand is exactly the problem: a collision compiles
 * green. The `Record` is total over {@link AI_ROUTE_REJECT_REASONS}, so TypeScript
 * checks that every reason HAS a number and says nothing about the numbers being
 * different from each other. The table is module-private, so it is not in the
 * api-extractor golden either. Every gate in the repo passes over a table that has
 * quietly gone back to deciding refusals by row order.
 *
 * So the properties are asserted rather than trusted. They are cheap, they are the
 * two the docblock already claims, and they are what the next renumbering will meet.
 */

/**
 * The reasons the RANKED walk can produce, as opposed to the per-candidate pass that
 * runs before ranking. Written out rather than derived, because the point is to
 * cross-check the source against an independent statement of the loop's shape.
 */
const REACHED_IN_THE_WALK = [
  'reroute_not_permitted',
  'circuit_open',
  'unpriced',
  // Q5's member, produced by the same budget filter as `unpriced` and one step deeper. This
  // list is written out rather than derived precisely so that adding a reason to the walk is an
  // edit somebody makes here too: a member added to the source and not to this statement of the
  // loop's shape would be counted as pre-ranking and the monotonicity case would read it wrong.
  'price_unavailable',
] as const

test.group('boundaries: the router depth table decides refusals, not row order', () => {
  test('every reason has a depth and nothing else does', ({ assert }) => {
    assert.deepEqual(
      Object.keys(AI_ROUTE_REASON_DEPTH).sort(),
      [...AI_ROUTE_REJECT_REASONS].sort(),
      'a reason without a depth sorts as if it failed the very first filter'
    )
  })

  test('the depths are pairwise distinct', ({ assert }) => {
    // The property both adversarial findings violated. Two reasons on one number
    // means `drop()` cannot promote between them, so the dominant one is whichever
    // candidate the host listed first, and the two reasons sharing a number have
    // never once been equivalent: they carried different statuses, different guards
    // and different operator actions.
    const depths = Object.values(AI_ROUTE_REASON_DEPTH)
    const collisions = depths.filter((depth, index) => depths.indexOf(depth) !== index)
    assert.deepEqual(collisions, [], 'two checkpoints share a depth')
    assert.lengthOf(
      depths,
      AI_ROUTE_REJECT_REASONS.length,
      'the count moved without this spec being read'
    )
  })

  test('everything the ranked walk can say is deeper than everything before it', ({ assert }) => {
    // The monotonicity the hand-back leans on. `routeModel` reads a cached consent
    // answer rather than re-asking, and that is sound only because a reason produced
    // by the walk always outranks one produced by the pass before it: it is what
    // makes "we only ever crossed providers after asking" true of `blocked`.
    //
    // It is also what keeps `reroute_not_permitted` unreachable as the dominant
    // reason, which matters because it is the one soft reason whose candidate must
    // never be handed downstream: the chain would dial the provider consent was
    // withheld for.
    const walk: readonly string[] = REACHED_IN_THE_WALK
    const beforeTheWalk = AI_ROUTE_REJECT_REASONS.filter((reason) => !walk.includes(reason))

    assert.isAbove(beforeTheWalk.length, 0)
    const deepestBefore = Math.max(...beforeTheWalk.map((reason) => AI_ROUTE_REASON_DEPTH[reason]))
    const shallowestInWalk = Math.min(
      ...REACHED_IN_THE_WALK.map((reason) => AI_ROUTE_REASON_DEPTH[reason])
    )

    assert.isBelow(
      deepestBefore,
      shallowestInWalk,
      'a pre-ranking failure now outranks one the walk found, which breaks the hand-back'
    )
  })

  test('the walk depths run in the order the walk runs them', ({ assert }) => {
    // `reroute_not_permitted` is checked before the circuit, and the circuit before
    // the price. Getting this backwards is how an outage came back as 410 Gone the
    // first time: the number has to say how far the candidate actually got.
    assert.isBelow(AI_ROUTE_REASON_DEPTH.reroute_not_permitted, AI_ROUTE_REASON_DEPTH.circuit_open)
    assert.isBelow(AI_ROUTE_REASON_DEPTH.circuit_open, AI_ROUTE_REASON_DEPTH.unpriced)
    // The two halves of the budget filter, in the order that decides which one an operator is
    // told about when both happened: a price book that could not be reached outranks a model it
    // answered about, because the first is the one that armed the consent gate.
    assert.isBelow(AI_ROUTE_REASON_DEPTH.unpriced, AI_ROUTE_REASON_DEPTH.price_unavailable)
  })
})
