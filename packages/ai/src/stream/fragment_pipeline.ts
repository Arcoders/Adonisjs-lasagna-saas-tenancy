import type { StreamFragment } from '../config/ai_provider_contract.js'

/**
 * A fragment together with the text that IS its payload, whichever carrier it
 * travels on.
 *
 * ## The second carrier, which is the whole of X1
 *
 * On a prose frame the payload is `data`. On a `tool_call` frame `data` is the
 * empty string and the payload is `toolCall.arguments`, and on the extract path
 * that payload is not an intercepted control frame, it IS THE ANSWER: the object
 * the client is sent, the bytes the idempotency entry replays, the value a review
 * holds for a person.
 *
 * Every output control in this package measured `data`. So the total bound did not
 * bound an extraction, a DLP detector did not inspect one, and a host's
 * `redactOutput` hook could not mask one: a stage returning `null` refused the
 * answer and a stage REWRITING the payload changed nothing that shipped. Three
 * published statements said otherwise, including the config docblock that promises
 * masked extractions.
 *
 * Measuring is therefore not a convenience. It is the one place that decides which
 * carrier the payload is on, so no gate downstream has to know, and
 * {@link applyPayload} writes a rewritten payload back onto the carrier it came
 * from, which is what makes a rewrite reach the client at all.
 */
export interface MeasuredFragment {
  readonly fragment: StreamFragment
  /** `data` for a prose frame, `toolCall.arguments` for a `tool_call` frame. */
  readonly payload: string
}

/** Read a fragment's payload off whichever carrier it travels on. */
export function measure(fragment: StreamFragment): MeasuredFragment {
  if (fragment.event === 'tool_call' && fragment.toolCall !== undefined) {
    return { fragment, payload: fragment.toolCall.arguments }
  }
  return { fragment, payload: fragment.data }
}

/**
 * Write a payload back onto the carrier it was read from.
 *
 * The identity when nothing rewrote it, which keeps the ordinary path
 * byte-for-byte what it was. When a stage DID rewrite, this is what makes the
 * rewrite reach the socket, the cache entry and the review hold rather than being
 * discarded: before X1 the gates returned a fragment nobody read the payload of.
 */
export function applyPayload(measured: MeasuredFragment): StreamFragment {
  const { fragment, payload } = measured
  if (fragment.event === 'tool_call' && fragment.toolCall !== undefined) {
    if (payload === fragment.toolCall.arguments) return fragment
    return { ...fragment, toolCall: { ...fragment.toolCall, arguments: payload } }
  }
  if (payload === fragment.data) return fragment
  return { ...fragment, data: payload }
}

/** The caller's own fragment gate: the output bound and any host redaction. */
export type FragmentGate = (measured: MeasuredFragment) => MeasuredFragment | null

/**
 * The per-fragment stage of the streaming pump, kept separate from the socket
 * and the quota so it unit-tests without either: it validates a fragment (the
 * output-bound guard), rejects a negative or non-finite token count, and tracks the running
 * token total and fragment count. The cumulative total is what the service hands
 * to `settle` (which clamps it to the reservation worst case) and what the budget
 * early-stop compares against, so the clamp itself lives in one place (the quota
 * seam), not here.
 */
export default class FragmentPipeline {
  #cumulative = 0
  #count = 0

  constructor(
    private readonly validate: FragmentGate,
    private readonly worstCase: number
  ) {}

  /**
   * Run the output-bound validator and the token-sanity check. Returns the accepted
   * fragment, or null to abort the stream (a leaking fragment or a bad token
   * count is never written).
   *
   * MEASURING AND APPLYING ARE BOTH HERE, which is what keeps this method's
   * signature the spine's: the spine hands over a fragment and gets a fragment
   * back. What changed is the string the gate between them sees. `applyPayload` is
   * the half that makes a rewrite reach the socket, and it is the identity when
   * nothing rewrote, so the ordinary path is byte-for-byte what it was.
   */
  admit(fragment: StreamFragment): StreamFragment | null {
    const validated = this.validate(measure(fragment))
    if (validated === null) return null
    if (!Number.isFinite(validated.fragment.tokens) || validated.fragment.tokens < 0) return null
    return applyPayload(validated)
  }

  /** Record a written fragment's tokens toward the running total. */
  account(fragment: StreamFragment): void {
    this.#count += 1
    this.#cumulative += fragment.tokens
  }

  get cumulative(): number {
    return this.#cumulative
  }

  get count(): number {
    return this.#count
  }

  /** Whether reported usage has reached the worst-case hold (the budget early-stop trip). */
  get budgetExhausted(): boolean {
    return this.#cumulative >= this.worstCase
  }
}
