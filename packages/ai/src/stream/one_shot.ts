/**
 * A single-shot call, synthesized by draining the streaming spine.
 *
 * No method is added to {@link AIProviderContract} for this. A `complete()`
 * beside `stream()` would mean a provider could satisfy the contract without
 * streaming, and the registry's presence gate (`capabilities.streaming` must be
 * `true`) exists precisely so a non-streaming provider can never degrade a
 * streaming call at runtime. Draining `stream()` keeps that gate standing, and it
 * keeps three invariants true with no exception carved for the new shape: the
 * output bound (I8) still runs per fragment, admission still goes through the
 * provider circuit (I9), and egress is still metered fragment by fragment (I10).
 * An exception here would have meant widening three CI scans with a special case.
 *
 * The accumulator is bounded by construction rather than by a length check
 * afterwards. It wraps the caller's own fragment gate, which is the mechanism
 * that ALREADY refuses a fragment and aborts the stream, so passing the total
 * bound is a refusal on the fragment that would have crossed it: the buffer never
 * grows past the bound, and the spine settles what was actually spent. A check
 * after the fact would have had to hold the oversized string first, which is the
 * thing the bound exists to prevent.
 *
 * Only prose is collected, by ALLOW-list on the default event, the same direction
 * `reconstructAssistantText` takes and for the same reason: a control frame
 * (retrieval provenance, a tool-call notice, a confirmation challenge carrying a
 * live capability token) is not part of the answer, and a deny-list would make
 * every event added later part of it until someone remembered otherwise.
 */
import { DEFAULT_AI_MAX_ONE_SHOT_CHARS, MAX_AI_MAX_ONE_SHOT_CHARS } from '../config/constants.js'
import type { AIErrorCode } from '../runtime/ai_exception.js'
import { DEFAULT_EVENT } from '../runtime/sse_constants.js'
import type {
  StreamAbortReason,
  StreamExtensionOptions,
  StreamProducer,
  StreamResult,
  StreamTarget,
} from './stream_extension.js'
import type { SseSink } from './sse_writer.js'
import type { StreamFragment } from '../config/ai_provider_contract.js'

/** The streaming spine as a one-shot caller needs it. Satisfied by `StreamExtensionService`. */
export interface OneShotSpine {
  stream(
    target: StreamTarget,
    produce: StreamProducer,
    options: StreamExtensionOptions
  ): Promise<StreamResult>
}

/** The caller's own fragment gate: the output bound and any host redaction. */
export type FragmentGate = (fragment: StreamFragment) => StreamFragment | null

/** Accumulates the answer while enforcing the total bound. See {@link createOneShotCollector}. */
export interface OneShotCollector {
  /** The gate to hand the spine: the caller's, wrapped with the running total. */
  readonly validateFragment: FragmentGate
  /** The prose admitted so far, in fragment order. */
  text(): string
  /** True once a fragment was refused for crossing the bound. Never a truncated answer. */
  readonly exceeded: boolean
}

/**
 * Wrap a fragment gate so the accumulated answer is bounded.
 *
 * The caller's gate runs FIRST and its verdict wins: a fragment it rejects never
 * reaches the accumulator, and a fragment it rewrites (a host redactor) is
 * accumulated as rewritten, so what a one-shot returns is what a stream of the
 * same call would have written. Then the total is checked, and a fragment that
 * would cross the bound is refused rather than trimmed. Trimming would hand back
 * an answer that looks whole and is not, and for an extraction that is a silently
 * wrong object rather than a visible failure.
 */
export function createOneShotCollector(options: {
  readonly validateFragment: FragmentGate
  readonly maxChars: number
}): OneShotCollector {
  const { validateFragment, maxChars } = options
  const chunks: string[] = []
  let total = 0
  let exceeded = false

  return {
    validateFragment(fragment) {
      const admitted = validateFragment(fragment)
      if (admitted === null) return null
      // A control frame passes through to the client untouched and contributes
      // nothing to the answer or to its bound.
      if ((admitted.event ?? DEFAULT_EVENT) !== DEFAULT_EVENT) return admitted
      if (total + admitted.data.length > maxChars) {
        exceeded = true
        return null
      }
      total += admitted.data.length
      chunks.push(admitted.data)
      return admitted
    },
    text: () => chunks.join(''),
    get exceeded() {
      return exceeded
    },
  }
}

/**
 * Fold a caller's bound into the resolved one. Clamped toward strictness, like
 * every other bound in this package: boot validation refuses an out-of-range
 * value first, and this is what holds if it ever does not.
 */
export function resolveOneShotChars(configured: number | undefined): number {
  if (typeof configured !== 'number' || !Number.isInteger(configured) || configured < 1) {
    return DEFAULT_AI_MAX_ONE_SHOT_CHARS
  }
  return Math.min(configured, MAX_AI_MAX_ONE_SHOT_CHARS)
}

/** The sink that goes nowhere: a one-shot has no socket to write frames to. */
const DISCARDING_SINK: SseSink = {
  write: () => true,
  on: () => undefined,
  off: () => undefined,
  once: () => undefined,
}

/**
 * A {@link StreamTarget} for a call whose answer is a body rather than a stream.
 *
 * Frames are discarded and `flushHeaders` does nothing, which is what leaves the
 * caller free to set a status and a JSON body after the call: the spine's commit
 * point is about the socket, and here there is nothing on the socket to commit.
 * The disconnect wiring is real, and deliberately so. A client that hangs up
 * mid-extraction should stop the provider call, exactly as it does for a stream;
 * the only difference is where the answer was going. A caller with no request to
 * wire (a unit spec) passes nothing and gets a signal that never fires.
 */
export function oneShotStreamTarget(
  disconnect?: () => { signal: AbortSignal; dispose: () => void }
): StreamTarget {
  return {
    sink: DISCARDING_SINK,
    flushHeaders: () => {},
    disconnect: disconnect ?? (() => ({ signal: new AbortController().signal, dispose: () => {} })),
  }
}

/** What one drained call produced. Open on `reason`, so a new abort reason is not a break. */
export type OneShotOutcome =
  | {
      readonly outcome: 'completed'
      readonly text: string
      readonly tokensSettled: number
      readonly fragments: number
      readonly modelVersion: string | undefined
      /** What this call cost, in micros, or undefined with no governor. Settled, not estimated. */
      readonly spentMicros: number | undefined
    }
  | {
      readonly outcome: 'aborted'
      readonly reason: StreamAbortReason
      /** True when the abort was this module's total bound rather than the provider or the client. */
      readonly overBound: boolean
      /** What arrived before the abort. Incomplete by definition; never returned as an answer. */
      readonly text: string
      readonly tokensSettled: number
      readonly fragments: number
      readonly modelVersion: string | undefined
      /** What this call cost before it was abandoned. An abort still spends. */
      readonly spentMicros: number | undefined
    }
  | {
      readonly outcome: 'failed_preflight'
      readonly error: AIErrorCode
      /**
       * What the refused call already cost, in micros, or undefined with no governor.
       * See the spine's own field: this tag names two situations, one of which has
       * been billed, and no caller can tell them apart without being told.
       */
      readonly spentMicros: number | undefined
    }

/**
 * Run one call to completion and hand back its text.
 *
 * Everything about admission, reservation, metering, deadline and teardown is the
 * spine's, unchanged: this function contributes the accumulator and the target,
 * and nothing else. The result is the spine's own three-way outcome, so a caller
 * maps a pre-flight refusal to its pinned status exactly as the chat path does,
 * and an abort is never mistaken for an answer.
 *
 * `overBound` is separated from the reason rather than folded into it. The spine
 * reports `fragment_rejected` for any refused fragment, and a caller has to be
 * able to tell "the model wrote more than this host will hold" (its own bound,
 * worth surfacing as a bound) from "the output gate refused these bytes" (a
 * leak the gate caught), because they are different incidents.
 *
 * The `model_*` abort reasons deserve a caller's attention more than any other,
 * and an extraction caller must treat every one of them as a failure. `text` on
 * an abort is by definition partial, and partial prose that was going to be
 * parsed into fields is the worst shape a failure can take: `model_truncated`
 * hands back an object that looks whole and is missing whatever the output cap
 * cut off. Only a `completed` outcome is an answer.
 */
export async function runOneShot(options: {
  readonly spine: OneShotSpine
  readonly produce: StreamProducer
  readonly stream: StreamExtensionOptions
  readonly target?: StreamTarget
  /** The total-answer bound. Absent takes the package default; see {@link resolveOneShotChars}. */
  readonly maxResponseChars?: number | undefined
}): Promise<OneShotOutcome> {
  const collector = createOneShotCollector({
    validateFragment: options.stream.validateFragment,
    maxChars: resolveOneShotChars(options.maxResponseChars),
  })

  const result = await options.spine.stream(
    options.target ?? oneShotStreamTarget(),
    options.produce,
    { ...options.stream, validateFragment: collector.validateFragment }
  )

  if (result.outcome === 'failed_preflight') {
    // Relayed, not recomputed. This is the one figure a caller cannot derive from the
    // outcome: the tag covers both "never dialed" and "dialed and failed before the
    // first byte", and only the second has already been charged.
    return { outcome: 'failed_preflight', error: result.error, spentMicros: result.spentMicros }
  }
  const base = {
    text: collector.text(),
    tokensSettled: result.tokensSettled,
    fragments: result.fragments,
    modelVersion: result.modelVersion,
    spentMicros: result.spentMicros,
  }
  if (result.outcome === 'aborted') {
    return { outcome: 'aborted', reason: result.reason, overBound: collector.exceeded, ...base }
  }
  return { outcome: 'completed', ...base }
}
