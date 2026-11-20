import type { AiSharedRead } from '../../src/async/idempotency.js'

/**
 * The shared-tier answer a double with no shared tier gives, in one place rather than in fifty.
 *
 * `AiIdempotencyStore.getShared` is a REQUIRED member, by D9-I1's mechanism: a store built without
 * a deliberate shared-tier answer does not compile, which is what landed it in every double in this
 * tree on the day it arrived. Almost none of those doubles models a fleet, and the honest answer for
 * one that does not is `unreachable` rather than a confirmation, so this is the default and it is
 * FAIL-CLOSED: a spec that unexpectedly reaches the shared tier refuses loudly instead of being told
 * that a rotation it never performed is visible everywhere.
 *
 * A double that needs the other answer writes it itself, and three do: the two map-backed stores
 * that drive `bumpEpoch` mirror their map, and the replay round trip's fake also honours its own
 * outage switches, so it can drive the refusal arm the purge now has.
 */
export async function noSharedTier(): Promise<AiSharedRead> {
  return { tier: 'unreachable', reason: 'no shared tier in this test double' }
}
