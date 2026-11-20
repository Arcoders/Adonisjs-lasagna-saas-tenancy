import { clientScope } from '../../src/async/idempotency.js'
import type {
  AiIdempotencyScope,
  AiSharedRead,
  AiSharedWrite,
} from '../../src/async/idempotency.js'

/**
 * A client scope for a fixture, with the null answer turned into a loud failure.
 *
 * N4 brands `AiIdempotencyScope` on a non-exported `unique symbol`, so a spec cannot write the
 * object literal any more and that is the mechanism: the five literals in `src` were the defect and
 * the twenty in `tests` were how nobody noticed. `clientScope` answers `null` for a request that
 * gets no idempotency, which is the right shape for a controller and the wrong one for a fixture
 * that means to have a scope, so this unwraps it and says why it could not.
 *
 * It does NOT bypass the validation, deliberately. A fixture passing a malformed header still gets
 * the 400 and the guard emission, because that is what the spec driving the malformed case needs to
 * observe, and a helper that skipped it would be a second route to a scope: exactly the thing the
 * brand removes.
 */
export function clientScopeFor(input: {
  readonly tenantId: string
  readonly principal: string
  readonly headerKey: string
  readonly sessionId?: string | null
}): AiIdempotencyScope {
  const scope = clientScope(input)
  if (scope === null) {
    throw new Error(
      `clientScopeFor: no scope for tenant ${input.tenantId}. A fixture asked for one with a ` +
        'principal and a header, so this is the mint refusing the header rather than the fixture ' +
        'being ineligible.'
    )
  }
  return scope
}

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
 * What a double says when asked whether this deployment HAS a shared tier, and it says yes.
 *
 * READ THE DIRECTION BEFORE COPYING THIS, because it is the opposite of the two answers above and
 * the asymmetry is the point. `hasSharedTier` is not a health check: it reports whether a shared
 * layer is CONFIGURED in this process, never whether it can be reached. Those two were one fact
 * until the closing round of 2026-11-20 measured what that costs, so keeping them apart here is
 * the whole purpose of this helper.
 *
 * A double claiming a shared tier it then answers `unreachable` and `unknown` for is modelling the
 * ordinary state "the peer is installed and Redis is down", which is a real deployment and the one
 * the fail-closed arms exist for. Claiming NO shared tier would model a host with no cache peer, on
 * which the fail-closed arms deliberately fall back to the local layer, so every spec written
 * against a refusal would quietly start passing instead. That is why the default is `true`: it
 * keeps each of these doubles in the state its own cases were written against, and a spec that
 * wants the no-peer host says so itself.
 */
export async function claimsSharedTier(): Promise<boolean> {
  return true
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
