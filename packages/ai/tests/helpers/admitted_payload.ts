import { createOneShotCollector, type AdmittedPayload } from '../../src/stream/one_shot.js'
import { measure, type MeasuredFragment } from '../../src/stream/fragment_pipeline.js'
import type { StreamFragment } from '../../src/config/ai_provider_contract.js'

/**
 * Minting an {@link AdmittedPayload} in a spec, two ways, and the difference matters.
 *
 * X1 makes the one-shot collector the SOLE minter of an extraction's answer: the
 * brand's key is a module-private `unique symbol`, so the only route to a value of
 * that type outside `one_shot.ts` is an `as` cast, and
 * `check-ai-answer-minted.mjs` forbids one anywhere under `packages/ai/src`. Its
 * subject is deliberately the source tree and not this one, which is the design's
 * own scoping, because a spec has to be able to hand a loop an argument without
 * standing up a provider.
 *
 * SO THE CAST LIVES HERE, ONCE, AND IT IS NAMED FOR WHAT IT IS. `admittedForTests`
 * is a stand-in: it asserts the brand onto a string that passed no gate and no
 * bound, which is exactly the lie the brand exists to prevent, and it is safe only
 * because what those specs are testing is the loop's arithmetic rather than the
 * answer's provenance.
 *
 * `admitThrough` is the other one, and it is the one that proves anything about
 * provenance: it runs a real fragment through a real collector and hands back what
 * the collector minted. Any spec whose subject IS the minting uses that, and the
 * redaction witness does.
 */

/**
 * A payload that passed nothing, for a spec whose subject is downstream of the mint.
 *
 * The only `as AdmittedPayload` in this package. If a second one appears, the thing
 * to ask is whether that spec is about the loop or about the answer, because the
 * second kind wants {@link admitThrough}.
 */
export function admittedForTests(text: string): AdmittedPayload {
  return text as AdmittedPayload
}

/**
 * A payload minted the real way: through a collector, from what a gate returned.
 *
 * `gate` defaults to the identity, so the simple case is "what the provider sent,
 * admitted". Pass one that rewrites and the result is what the client would have
 * received, which is the property X1 exists for and the thing no spec could express
 * before: the answer used to be captured upstream of every gate.
 */
export function admitThrough(
  fragment: StreamFragment,
  gate: (measured: MeasuredFragment) => MeasuredFragment | null = (m) => m
): { readonly calls: readonly { name: string; arguments: AdmittedPayload }[] } {
  const collector = createOneShotCollector({
    validateFragment: gate,
    maxChars: Number.MAX_SAFE_INTEGER,
  })
  collector.validateFragment(measure(fragment))
  return { calls: collector.calls() }
}

/** One forced tool call, as a provider emits it. */
export function toolCallFragment(name: string, args: string): StreamFragment {
  return {
    data: '',
    tokens: 0,
    event: 'tool_call',
    toolCall: { id: 'call_1', name, arguments: args },
  }
}
