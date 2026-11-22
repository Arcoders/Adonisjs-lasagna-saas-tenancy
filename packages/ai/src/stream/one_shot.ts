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
import {
  applyPayload,
  measure,
  type FragmentGate,
  type MeasuredFragment,
} from './fragment_pipeline.js'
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

/**
 * The brand key, NOT exported, so an `AdmittedPayload` cannot be produced outside
 * this module except through an `as` cast. The cast is the one route back and is
 * what `check-ai-answer-minted.mjs` reads, on the footing every brand here has.
 */
declare const ADMITTED: unique symbol

/**
 * Text that passed the output gate and the total bound, in that order.
 *
 * Assignable TO `string`, so every consumer and `JSON.parse` are unaffected; a
 * plain `string` is not assignable to it, which is what makes
 * `{ kind: 'arguments', raw: call.arguments }` unwritable at the old capture site.
 */
export type AdmittedPayload = string & { readonly [ADMITTED]: 'admitted' }

/**
 * A forced tool call as the collector admitted it.
 *
 * `arguments` is the branded payload and not the provider's string, which is the
 * difference between "the model said this" and "the gate returned this". They were
 * the same value before X1 because nothing read the gate's output.
 */
export interface AdmittedToolCall {
  readonly name: string
  readonly arguments: AdmittedPayload
}

/** Accumulates the answer while enforcing the total bound. See {@link createOneShotCollector}. */
export interface OneShotCollector {
  /** The gate to hand the spine: the caller's, wrapped with the running total. */
  readonly validateFragment: FragmentGate
  /** The prose admitted so far, in fragment order. */
  text(): string
  /**
   * Every forced tool call the gate ADMITTED, in fragment order.
   *
   * The answer, on the extract path. It is here rather than captured beside the
   * gate by the producer, which is what the whole invariant is: a producer runs
   * strictly upstream of every gate, so a value it captures is the provider's and
   * not the one any control could have changed.
   */
  calls(): readonly AdmittedToolCall[]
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
  const admittedCalls: AdmittedToolCall[] = []
  let total = 0
  let exceeded = false

  return {
    validateFragment(measured) {
      const admitted = validateFragment(measured)
      if (admitted === null) return null

      // THE PAYLOAD AND NOT `data`, which is the widening. A `tool_call` frame
      // carries `data: ''`, so measuring `data` charged an extraction's entire
      // answer as zero characters and the total bound bounded nothing on this path.
      const event = admitted.fragment.event ?? DEFAULT_EVENT
      const isAnswer = event === DEFAULT_EVENT || event === 'tool_call'
      // A control frame that is neither prose nor a forced call (retrieval
      // provenance, a confirmation challenge carrying a live capability token)
      // passes through untouched and contributes nothing to the answer or its bound.
      // The ALLOW-list direction is kept from the shipped version and for the same
      // reason: a deny-list would make every event added later part of the answer
      // until somebody remembered otherwise.
      if (!isAnswer) return admitted

      if (total + admitted.payload.length > maxChars) {
        exceeded = true
        return null
      }
      total += admitted.payload.length

      if (event === 'tool_call') {
        const call = admitted.fragment.toolCall
        // Unreachable through `measure`, which only reports a `tool_call` payload
        // when the carrier is there. Written rather than asserted because the
        // alternative is a cast, and a cast is the one thing the brand cannot
        // survive: the scan that guards it has no way to tell a safe one from the
        // forged one it exists to refuse.
        if (call !== undefined) {
          // THE MINT, and the only one. `admitted.payload` is what the GATE
          // returned, so a stage that rewrote it has rewritten the answer: the 200
          // body, the idempotency entry and the review hold all read this value.
          // Before X1 the answer was `fragment.toolCall` captured inside the
          // producer, which runs strictly upstream of every gate.
          admittedCalls.push({ name: call.name, arguments: admitted.payload as AdmittedPayload })
        }
        // A tool-call frame contributes nothing to the prose, which is what the
        // old allow-list said by excluding it. The answer is in `calls()`.
        return admitted
      }

      chunks.push(admitted.payload)
      return admitted
    },
    text: () => chunks.join(''),
    calls: () => admittedCalls,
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
      /**
       * Every forced tool call the GATE admitted, which on the extract path is the
       * answer. See {@link OneShotCollector.calls}.
       */
      readonly calls: readonly AdmittedToolCall[]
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
  /**
   * Where the frames go. REQUIRED as of X1's signature change, which is X7's
   * correction riding with it: `options.target ?? oneShotStreamTarget()` was an
   * escape one level up from the factory X7 closes, so a caller that passed
   * nothing got a target whose disconnect signal can never fire and a client
   * hang-up mid-extraction stopped nothing. A spec that wants that still has it,
   * by calling `oneShotStreamTarget()` itself and saying so.
   */
  readonly target: StreamTarget
  /** The total-answer bound. Absent takes the package default; see {@link resolveOneShotChars}. */
  readonly maxResponseChars?: number | undefined
}): Promise<OneShotOutcome> {
  const collector = createOneShotCollector({
    validateFragment: options.stream.validateFragment,
    maxChars: resolveOneShotChars(options.maxResponseChars),
  })

  const result = await options.spine.stream(options.target, options.produce, {
    ...options.stream,
    validateFragment: collector.validateFragment,
  })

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
  return { outcome: 'completed', calls: collector.calls(), ...base }
}
