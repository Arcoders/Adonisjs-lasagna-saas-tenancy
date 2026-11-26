import AIException from '../runtime/ai_exception.js'
import { emitAiGuardEvent } from '../guards/ai_guard_audit.js'
import { aiMessage } from '../runtime/content_parts.js'
import type { StreamProducer, EmitMetric } from '../stream/stream_extension.js'
import type {
  AIMessage,
  AIProviderContract,
  AIStreamRequest,
  AIToolCall,
  AIToolDefinition,
  StreamFragment,
} from '../config/ai_provider_contract.js'
import { wireAccumulator } from '../runtime/wire_accumulator.js'
import {
  addFragmentChars,
  fragmentPayloadChars,
  NO_ANSWER_CHARS,
} from '../config/fragment_chars.js'
import {
  AI_ROUND_ANSWER_MAX_CHARS,
  AI_TOOL_BUDGET_EXHAUSTED_METRIC,
  DEFAULT_AI_MAX_TOOL_ROUNDS,
  DEFAULT_MAX_TOOLS_PER_ROUND,
  DEFAULT_MAX_TOOL_RESULT_CHARS,
  MAX_AI_TOOL_ROUNDS,
  MAX_TOOLS_PER_ROUND,
  MAX_TOOL_CALLS_PER_REQUEST,
  MAX_TOOL_RESULT_CHARS,
} from '../config/constants.js'
import { TOOL_CONFIRMATION_EVENT } from '../runtime/sse_constants.js'
import type { PreviousAttempt } from './tool_gate.js'

/**
 * A human-in-the-loop confirmation challenge for one proposed action call.
 * Everything the client needs to ask the human and, on
 * agreement, re-submit: the host-authored `summary`, the minted `token` (echoed
 * back in the `X-Ai-Tool-Confirmation` header), and its `expiresAt`. It carries no
 * tenant, principal, tool arguments, or model prose.
 */
export interface ToolConfirmationChallenge {
  /** The model's tool-call id, correlating this challenge with its `tool_call` notice. */
  readonly id: string
  /** The proposed tool's registered name (never its arguments). */
  readonly name: string
  /** The one line the host's `summarizeArgs` produced for the human to read. */
  readonly summary: string
  /** The opaque confirmation token to echo back in `X-Ai-Tool-Confirmation`. */
  readonly token: string
  /** Absolute expiry, ms since epoch. */
  readonly expiresAt: number
  /**
   * What an earlier attempt on the SPENT token recorded, present only when this
   * challenge is a re-challenge of a settled claim (T10).
   *
   * It is the difference between asking a human "approve this" and asking them "this
   * already ran and returned X, run it again?". Carrying it is what stops a deliberate
   * repeat from being answered with the first attempt's receipt, and what stops the
   * same repeat from being refused outright. The result is WHOLE or WITHHELD with a
   * reason, never trimmed, because a person authorizes an effect on the strength of
   * what they are shown.
   *
   * It carries no tenant, principal or arguments, for the same reason the rest of this
   * interface does not: a handler's own recorded output is the one thing here that is
   * the tenant's, and it reaches only the principal the spent token was bound to.
   */
  readonly previous?: PreviousAttempt
}

/**
 * The plan-phase outcome for one model-issued tool call.
 * `run` completes the call: the fenced, bounded `role: 'tool'` result turn to
 * re-inject next round, plus (for a confirmed action) the ledger claim and the
 * fail-closed intent audit. It runs NO effect until invoked, which is what lets
 * the loop scan a whole round before executing anything. `challenge` puts the
 * action to the human and runs nothing.
 *
 * A FATAL refusal (an unknown tool, a denied authorization, invalid arguments, a
 * scope breach, a presented-but-unmatched confirmation) is THROWN by `plan`, not
 * returned; the loop lets it propagate so the spine emits the code as an in-band
 * `event: error` frame and ends the stream. Because it throws DURING the scan,
 * before any `run` fires, a round is never half-applied around it.
 */
export type ToolCallPlan =
  | { readonly kind: 'run'; readonly run: () => Promise<AIMessage> }
  | { readonly kind: 'challenge'; readonly challenge: ToolConfirmationChallenge }

/**
 * The loop's seam onto the tool executor. `plan` classifies one call WITHOUT
 * running its effect (registry lookup, per-tool authorization, argument validation,
 * the confused-deputy re-assert, and the action confirmation decision), returning a
 * `run` thunk or a `challenge`. `signal` is the composed pump signal; the executor
 * composes the per-tool timeout on top of it inside `run`. `round` (1-based) is
 * carried through for the executor's `op: 'tool'` audit row. A handler that merely
 * fails (threw while running) does NOT surface as a throw: the `run` thunk resolves
 * to a bounded error result turn so the model can react and the loop continues.
 */
export interface ToolLoopExecutor {
  plan(call: AIToolCall, signal: AbortSignal, round: number): Promise<ToolCallPlan>
}

/** The per-round rate-limit hook. Called before rounds >= 2; a throw ends the loop in-band. */
export type OnBeforeRound = (round: number) => Promise<void>

/**
 * Where the loop records what it actually sent, so the currency settle can price it.
 *
 * Mutable and owned by the caller, because the two things that need it live on
 * opposite sides of the pump: the loop learns the numbers while the stream is running,
 * and the spine reads them once, in the `finally` that settles. A return value cannot
 * cross that boundary, since most of the ways a stream ends are throws.
 *
 * Neither number is derivable from the fragments. The spine counts output tokens and
 * sees nothing else, so without this a five-round answer settles as a one-round one.
 */
export interface ToolLoopUsage {
  /**
   * Provider calls DIALED. Incremented before each round's `stream()`, because the
   * vendor's request fee and input charge are committed by the dial rather than by
   * what comes back.
   */
  calls: number
  /**
   * Characters this request has re-sent beyond its first round's prompt, summed over
   * the rounds that re-sent them.
   *
   * Round two carries the model's own answer and the tool results, round three carries
   * both rounds' worth, and the vendor charges input on every one of them. Counted the
   * same way the cost gate counted the original prompt, as `content` characters, so
   * the two halves of the input side are measured by the same ruler.
   */
  extraPromptChars: number
}

/** Everything {@link buildToolLoopProducer} needs. Ceilings are resolved values; the loop clamps defensively. */
export interface ToolLoopDeps {
  /** The resolved request tenant id, for the `guard.ai_tool_budget_exhausted` trip. */
  readonly tenantId: string
  /** The provider whose `stream()` the loop re-enters each round. */
  readonly provider: AIProviderContract
  /**
   * The base request (assembled messages + model). The loop clones it per round,
   * appending the assistant tool-call turn and the fenced tool-result turns, and
   * overrides `maxTokens`/`tools`/`toolChoice`.
   */
  readonly baseRequest: AIStreamRequest
  /** The tools advertised to the model each round (from config, default-deny). */
  readonly tools: readonly AIToolDefinition[]
  /** The tool executor seam. */
  readonly executor: ToolLoopExecutor
  /** Per-round output-token cap: each round's `request.maxTokens`. The aggregate reservation is `this x maxRounds`. */
  readonly perRoundMaxTokens: number
  /** Per-round rate-limit hook (rounds >= 2). Optional; default no-op. */
  readonly onBeforeRound?: OnBeforeRound | undefined
  /** Max provider rounds. Default {@link DEFAULT_AI_MAX_TOOL_ROUNDS}, clamped to {@link MAX_AI_TOOL_ROUNDS}. */
  readonly maxRounds?: number | undefined
  /** Max tool calls executed per round. Default {@link DEFAULT_MAX_TOOLS_PER_ROUND}, clamped to {@link MAX_TOOLS_PER_ROUND}. */
  readonly maxToolsPerRound?: number | undefined
  /** Max total tool calls across the request. Default and hard cap {@link MAX_TOOL_CALLS_PER_REQUEST}. */
  readonly maxToolCallsPerRequest?: number | undefined
  /** Surface tool-call arguments in the client notice. Default false (name + id only). */
  readonly surfaceToolArgs?: boolean | undefined
  /** Structured drop/telemetry log (satisfied by the app logger). Optional; default no-op. */
  readonly log?: ((message: string) => void) | undefined
  /** Per-tenant integer metrics; used for `ai_tool_budget_exhausted`. Optional; default no-op. */
  readonly emitMetric?: EmitMetric | undefined
  /** Where the loop records the calls and the prompt growth it is billed for. */
  readonly usage?: ToolLoopUsage | undefined
}

/**
 * Build the multi-round tool-loop {@link StreamProducer}. It lives INSIDE the
 * producer closure the chat controller hands the streaming spine, so there is
 * still exactly one pump: one reservation (`perRoundMaxTokens x maxRounds`,
 * passed to the spine by the caller), one `flushHeaders`, one `SseWriter`
 * stamping monotonic ids across every round, and one aggregated `StreamResult`.
 * The aggregate budget is enforced for free by the spine's `FragmentPipeline`
 * (each round's `usage` fragments accumulate toward the reservation worst case).
 *
 * Per round it re-enters `provider.stream()` with the accumulated turns: text and
 * usage fragments stream through live, `tool_call` fragments are intercepted (a
 * redacted notice is emitted in their place, arguments excluded by default). When
 * the model answers without a tool call the loop returns. When it calls tools and
 * rounds remain, the tools run through the injected executor and their fenced
 * `role: 'tool'` results are appended for the next round. At the round ceiling
 * still calling, the loop throws `tool_budget_exhausted`, which the spine renders
 * as an in-band error frame (the already-streamed text stands).
 *
 * When `tools` is empty the caller does not build this; a non-tool chat keeps the
 * plain `provider.stream` closure with zero overhead.
 */
export function buildToolLoopProducer(deps: ToolLoopDeps): StreamProducer {
  const maxRounds = resolveMaxRounds(deps.maxRounds)
  const maxToolsPerRound = resolveMaxToolsPerRound(deps.maxToolsPerRound)
  const maxToolCallsPerRequest = resolveCeiling(
    deps.maxToolCallsPerRequest,
    MAX_TOOL_CALLS_PER_REQUEST,
    MAX_TOOL_CALLS_PER_REQUEST
  )

  return async function* toolLoop(signal: AbortSignal): AsyncIterable<StreamFragment> {
    const messages: AIMessage[] = [...deps.baseRequest.messages]
    let totalToolCalls = 0
    // What every round after the first re-sends: the turns this loop appended to the
    // prompt it was given. Tracked here rather than re-measured from `messages`,
    // because the base prompt was already priced and charging it twice would be the
    // mirror of the error this counter exists to fix.
    let appendedChars = 0

    for (let round = 1; round <= maxRounds; round++) {
      if (signal.aborted) return
      // Billed at the dial, before anything can go wrong with the round: the vendor
      // charges a request fee and the whole input side for a call it accepted,
      // whatever it then answers.
      if (deps.usage) {
        deps.usage.calls += 1
        deps.usage.extraPromptChars += appendedChars
      }

      // (1) Per-round rate limit: rounds >= 2 consult the limiter so
      //     the denial-of-wallet rail counts every upstream call. A denial throws
      //     an AIException that the spine renders in-band (headers already flushed).
      if (round >= 2 && deps.onBeforeRound) {
        await deps.onBeforeRound(round)
      }

      // (2) Pump this round. Text/usage stream through; tool_call fragments are
      //     intercepted and replaced by a redacted notice.
      const request: AIStreamRequest = {
        ...deps.baseRequest,
        messages,
        maxTokens: deps.perRoundMaxTokens,
        tools: deps.tools,
        toolChoice: deps.baseRequest.toolChoice ?? 'auto',
      }
      const calls: AIToolCall[] = []
      // C1 (D2-I1). WHAT THE MODEL ASKED FOR, counted before anything is discarded.
      //
      // It is a separate counter from `calls.length` and that ORDER is a fix-order row
      // of its own: the drop log below interpolates what was requested, and
      // `behavior_tool_loop.spec.ts` asserts the message fires exactly once. Capping
      // the array at admission while the log still read `calls.length` would make
      // `calls.length > maxToolsPerRound` permanently false, so the log would never
      // fire and a shipped spec would go red for a fix that is otherwise correct.
      // Count first, then discard.
      let requestedThisRound = 0
      // The round's retained answer size, MINTED. One number for what a round is
      // holding, read by the drop log below so an operator can see a model asking for
      // more than a round can carry in characters as well as in count.
      //
      // IT IS MEASURED AND REPORTED RATHER THAN ENFORCED, and that is the honest
      // statement. The retained total is already bounded by construction: at most
      // `maxToolsPerRound` entries survive the cap and each one's arguments were capped
      // at `MAX_TOOL_ARGS_CHARS` by the wire accumulators, which is D1-I1's doing and
      // not this rail's. A second ceiling here would be a redundant device, and a
      // refusal here would be strictly weaker than the shipped one: an over-bound call
      // is refused by `validateToolInput` at plan time with a typed, guarded
      // `tool_input_invalid` that names the bound, and dropping it quietly instead is
      // the silent cap this file's own drop log exists to refuse.
      let retainedAnswerChars = NO_ANSWER_CHARS
      // The round's answer text, bounded. It was `let assistantText = ''` grown with
      // `+=` on every fragment, which is the fourth of W1's five accumulators and the
      // one furthest from the socket: the provider's `maxTokens` is the product bound
      // and a provider may simply not honour it, so this is the heap bound behind it.
      //
      // It is minted from `runtime/` rather than from the provider's `WireBudget`,
      // and that is forced twice over. `AIProviderContract.stream` hands back
      // fragments and carries no budget, so this side of the seam cannot see the
      // response total even in principle, and widening the contract to carry one is a
      // breaking change to a published interface W1 itself calls additive. Reaching
      // into `egress/wire/` for the container instead is an edge `AI_MODULE_GRAPH`
      // does not declare, and the layering spec caught exactly that. What the
      // accumulator buys here is that the round's text cannot grow without a ceiling,
      // not that it shares a total with the socket.
      const assistantText = wireAccumulator(AI_ROUND_ANSWER_MAX_CHARS)
      for await (const fragment of deps.provider.stream(request, signal)) {
        if (signal.aborted) return
        if (fragment.event === 'tool_call') {
          if (fragment.toolCall) {
            requestedThisRound += 1
            // THE RETENTION CAP, which is this location. `calls` grew with no per-round
            // ceiling of any kind, so a provider yielding ten thousand tool-call frames
            // in one round had ten thousand argument strings resident while the round
            // ran, and the only thing that ever looked at the count was the trim BELOW,
            // after they were all in memory. The cap is the count rather than the
            // characters because the product is what bounds the heap: at most
            // `maxToolsPerRound` survive and each one's arguments were already capped by
            // the wire accumulators.
            if (calls.length < maxToolsPerRound) {
              calls.push(fragment.toolCall)
              retainedAnswerChars = addFragmentChars(
                retainedAnswerChars,
                fragmentPayloadChars(fragment)
              )
            }
            // The notice is still emitted for every call the model made, including the
            // ones past the cap. That is deliberate and it is what the drop log is
            // about: the client is told what was proposed, and the log says what was
            // run. Suppressing the notices would make a capped round indistinguishable
            // from a smaller one from the outside.
            yield toolCallNotice(fragment.toolCall, deps.surfaceToolArgs)
          }
          continue
        }
        if (fragment.event === undefined || fragment.event === 'token') {
          assistantText.append(fragment.data)
        }
        yield fragment
      }

      // (3) The model answered without calling a tool: the loop is done.
      //
      // `requestedThisRound` and not `calls.length`, which are equal here and would not
      // be if the cap were ever zero. Reading the requested count keeps this test about
      // what the MODEL did, which is what the sentence above says it is about.
      if (requestedThisRound === 0) return

      // (5) At the round ceiling but still calling: stop in-band, last text stands.
      if (round === maxRounds) {
        emitAiGuardEvent('guard.ai_tool_budget_exhausted', {
          tenantId: deps.tenantId,
          metadata: { reason: 'max_rounds' },
        })
        bumpBudgetMetric(deps)
        throw new AIException(
          'tool_budget_exhausted',
          'the tool loop reached its maximum number of rounds'
        )
      }

      // Report maxToolsPerRound: the first N are all that was RETAINED, and the drop is
      // logged (no silent cap). The `slice` is gone because the cap moved to the push
      // above, where it belongs: a trim here bounded nothing that mattered, since every
      // argument string was already resident by the time this line ran.
      const toExecute = calls
      if (requestedThisRound > maxToolsPerRound) {
        deps.log?.(
          `ai tool loop: round ${round} requested ${requestedThisRound} tools ` +
            `(${retainedAnswerChars} retained answer characters); ` +
            `executing the first ${maxToolsPerRound} and dropping the rest`
        )
      }

      // (4) Plan the WHOLE round before running anything. Each `plan` classifies a
      //     call with no side effect; a fatal refusal throws HERE, during the scan,
      //     so a bad call aborts the round before an earlier good one has run. This
      //     is what stops a two-write round from applying the first write and only
      //     then stopping to challenge the second.
      const planned: ToolCallPlan[] = []
      for (const call of toExecute) {
        if (signal.aborted) return
        planned.push(await deps.executor.plan(call, signal, round))
      }

      // (4a) Any action awaiting a human? Emit each challenge as its own
      //      `tool_confirmation_required` frame and STOP: run nothing this round, so
      //      the round is never half-applied around a pending confirmation. The
      //      stream ends cleanly (the assistant text and tool-call notices stand) and
      //      the client re-submits once the human agrees, carrying the token(s).
      const challenges = planned.filter(isChallenge)
      if (challenges.length > 0) {
        for (const { challenge } of challenges) yield confirmationFrame(challenge)
        return
      }

      // (4b) No confirmation pending: append the assistant tool-call turn (its text,
      //      if any, plus exactly the calls we will answer), then run each and append
      //      its fenced result. The assistant turn's calls MUST match the results, or
      //      a re-injected turn is malformed (a tool_use with no tool_result).
      const assistantTurn = aiMessage({
        role: 'assistant',
        content: assistantText.value,
        toolCalls: toExecute,
      })
      messages.push(assistantTurn)
      appendedChars += assistantTurn.content.length
      for (const plan of planned) {
        if (signal.aborted) return
        if (plan.kind !== 'run') continue // unreachable: challenges returned above
        totalToolCalls += 1
        if (totalToolCalls > maxToolCallsPerRequest) {
          emitAiGuardEvent('guard.ai_tool_budget_exhausted', {
            tenantId: deps.tenantId,
            metadata: { reason: 'max_calls' },
          })
          bumpBudgetMetric(deps)
          throw new AIException(
            'tool_budget_exhausted',
            'the request reached its maximum total number of tool calls'
          )
        }
        const result = await plan.run()
        messages.push(result)
        appendedChars += result.content.length
      }
      // Loop to round + 1 with the extended message history.
    }
  }
}

/**
 * A client-facing tool-call notice: `{ name, id }` only (arguments excluded
 * unless `surfaceToolArgs`), so the raw arguments never reach the client by
 * default. Carries `tokens: 0` (generation is metered by the `usage` fragment)
 * and rides the reserved `tool_call` event, and it passes the fragment gate like
 * any other client fragment.
 */
function toolCallNotice(call: AIToolCall, surfaceToolArgs: boolean | undefined): StreamFragment {
  const payload = surfaceToolArgs
    ? { name: call.name, id: call.id, arguments: call.arguments }
    : { name: call.name, id: call.id }
  return { data: JSON.stringify(payload), tokens: 0, event: 'tool_call' }
}

/** Narrow a plan to the challenge arm (a typed `filter` predicate). */
function isChallenge(
  plan: ToolCallPlan
): plan is { kind: 'challenge'; challenge: ToolConfirmationChallenge } {
  return plan.kind === 'challenge'
}

/**
 * A `tool_confirmation_required` SSE frame carrying one challenge as JSON. It rides
 * its own reserved event (never {@link TOOL_CONFIRMATION_EVENT}'s default sibling),
 * so the loop's assistant-text accumulation and `reconstructAssistantText` both skip
 * it and the live token is never folded into persisted memory. `tokens: 0` because a
 * challenge is control, not generation. `JSON.stringify` escapes any newline in the
 * summary, so the frame stays a single `data:` line.
 */
function confirmationFrame(challenge: ToolConfirmationChallenge): StreamFragment {
  return { data: JSON.stringify(challenge), tokens: 0, event: TOOL_CONFIRMATION_EVENT }
}

/** Resolve a ceiling: default when unset/malformed, clamped to the hard cap. */
function resolveCeiling(value: number | undefined, fallback: number, ceiling: number): number {
  const v = value ?? fallback
  if (!Number.isInteger(v) || v < 1) return Math.min(fallback, ceiling)
  return Math.min(v, ceiling)
}

/**
 * The effective max-rounds ceiling: the config value clamped to the hard cap.
 * Exported so the controller sizes the aggregate quota reservation
 * (`perRound × maxRounds`) with the EXACT clamp the loop enforces internally,
 * keeping the reservation and the loop's own round ceiling from ever drifting.
 */
export function resolveMaxRounds(value: number | undefined): number {
  return resolveCeiling(value, DEFAULT_AI_MAX_TOOL_ROUNDS, MAX_AI_TOOL_ROUNDS)
}

/**
 * The per-result truncation ceiling, resolved once for everyone who needs it.
 *
 * Two callers, and they have to agree: the executor truncates a tool's answer to it,
 * and the cost gate reserves for a round that carries the most a round may carry. Two
 * clamps of the same config field would let a raised ceiling reach the prompt without
 * reaching the reservation, which under-reserves precisely the requests that grow.
 */
export function resolveMaxToolResultChars(value: number | undefined): number {
  return resolveCeiling(value, DEFAULT_MAX_TOOL_RESULT_CHARS, MAX_TOOL_RESULT_CHARS)
}

/** Max tools executed in one round, resolved. The other half of a round's prompt growth. */
export function resolveMaxToolsPerRound(value: number | undefined): number {
  return resolveCeiling(value, DEFAULT_MAX_TOOLS_PER_ROUND, MAX_TOOLS_PER_ROUND)
}

/** Best-effort `ai_tool_budget_exhausted` metric beside the guard trip; never breaks the throw. */
function bumpBudgetMetric(deps: ToolLoopDeps): void {
  try {
    deps.emitMetric?.(deps.tenantId, AI_TOOL_BUDGET_EXHAUSTED_METRIC, 1)
  } catch {
    /* metrics are best-effort */
  }
}
