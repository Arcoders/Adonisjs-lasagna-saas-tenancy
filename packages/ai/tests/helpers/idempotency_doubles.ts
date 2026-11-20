import type { AiSharedRead, AiSharedWrite } from '../../src/async/idempotency.js'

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

/**
 * The shared-tier WRITE answer a double with no shared tier gives, in one place rather than in fifty.
 *
 * The write twin of {@link noSharedTier} and the same argument one method over:
 * `AiIdempotencyStore.setShared` is REQUIRED by D9-I1's mechanism, so a store built without a
 * deliberate shared-tier answer does not compile, and the compiler named thirty-four files on the
 * day it arrived. Almost none of them models a fleet.
 *
 * IT ANSWERS `unknown` AND NOT `local-only`, which is the one decision in this helper worth arguing.
 * Both refuse, because the service's judgement admits `local-only` under the single-pod hatch and
 * never admits `unknown`, so `local-only` is a tier a double could be made to pass a fail-closed
 * write through by setting a config flag, and `unknown` is the one that cannot. A default that could
 * be silently accepted by a host setting is not a fail-closed default, and the whole purpose of a
 * default here is that a spec which unexpectedly reaches the shared tier refuses loudly instead of
 * being told a write landed somewhere it did not.
 *
 * A double that needs the other answer writes it itself, and the ones driving a durable write do:
 * they mirror their own map, because for those cases the map IS the fleet.
 */
export async function noSharedWrite(): Promise<AiSharedWrite> {
  return { tier: 'unknown', reason: 'no shared tier in this test double' }
}

/**
 * The shared-tier write a map-backed double gives: the map is the fleet, so a write to it is shared.
 *
 * It exists so the doubles that drive a durable write do not each spell the same three lines, which
 * is how thirty-four hand-written literals became the thing D9's fix order opens with. A double
 * holding its own Map passes that map here and gets the honest answer for a store whose only tier is
 * the one the spec can see.
 */
export function sharedWriteInto(
  map: Map<string, string>
): (tenantId: string, key: string, value: string) => Promise<AiSharedWrite> {
  return async (_tenantId, key, value) => {
    map.set(key, value)
    return { tier: 'shared' }
  }
}
