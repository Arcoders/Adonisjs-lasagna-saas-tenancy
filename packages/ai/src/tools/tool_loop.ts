import AIException from '../runtime/ai_exception.js'
import { emitAiGuardEvent } from '../guards/ai_guard_audit.js'
import { aiMessage, appendedTurnChars } from '../runtime/content_parts.js'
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
import { resolveMaxRounds, resolveMaxToolsPerRound } from '../config/tool_bounds.js'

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
 * The brand key, NOT exported, so a {@link RoundAdmission} cannot be produced outside
 * this module except through an `as` cast. The cast is the one route back and is what
 * `check-ai-round-admission-mint.mjs` reads, on the footing every brand here has.
 */
declare const ROUND_ADMITTED: unique symbol

/**
 * Proof that a round passed the gate that could have prevented it.
 *
 * It carries no data and that is the point: it is a TOKEN, obtainable only from
 * {@link admitRound}, and the dial's one mutator demands one. So "record what this
 * round cost" has no value to pass until the limiter has answered, and
 * `deps.usage.calls += 1` above the gate is not a line anybody can write.
 */
export type RoundAdmission = { readonly [ROUND_ADMITTED]: 'round' }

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
 *
 * ## C2 (D2-I2): A CLASS, AND THE RENAME IS HALF THE MECHANISM
 *
 * It was `interface ToolLoopUsage { calls: number; extraPromptChars: number }`, and the
 * loop advanced it with `deps.usage.calls += 1` at the TOP of the round, above the
 * rate limiter. So a round the limiter denied was still billed as a dial: the wallet
 * was charged for a provider call that never happened, which is the over-recording half
 * of the defect, and a re-sent turn's tool-call characters were not charged at all,
 * which is the other.
 *
 * `deps.usage.calls += 1` now fails on three counts at once, and all three are needed
 * because each alone has a way round it. The TYPE is gone, so the name does not
 * resolve. The property is a getter with no setter, so `+=` has nothing to assign to.
 * And `record` demands a {@link RoundAdmission} that does not exist until the gate has
 * returned, so recording ahead of the gate has no value to pass.
 *
 * A structurally identical `{ calls: 0, extraPromptChars: 0 }` is not assignable to a
 * class with `#` private fields, so no caller can forge a dial that skips the interlock.
 * What a cast still does is the hole every nominal type here has, and the scan is what
 * reads for it rather than a claim that the type closes it.
 */
export class ToolLoopDial {
  #calls = 0
  #chars = 0

  /**
   * Provider calls DIALED. Read once, in the spine's settle.
   *
   * A getter with no setter, which is the second of the three counts: the shipped
   * `+=` has nothing to assign to, whatever it is spelled.
   */
  get calls(): number {
    return this.#calls
  }

  /**
   * Characters this request has re-sent beyond its first round's prompt, summed over
   * the rounds that re-sent them.
   *
   * Round two carries the model's own answer and the tool results, round three carries
   * both rounds' worth, and the vendor charges input on every one of them. Measured by
   * `appendedTurnChars`, which prices `content` AND `toolCalls` and excludes `parts`
   * with its reason, so the two halves of the input side are measured by one ruler.
   */
  get extraPromptChars(): number {
    return this.#chars
  }

  /**
   * Record one admitted round's dial and what it re-sent.
   *
   * The admission is a parameter it does nothing with, which is deliberate and is the
   * third count: the token's only job is to be unobtainable before the gate has run.
   */
  record(admission: RoundAdmission, appendedChars: number): void {
    void admission
    this.#calls += 1
    this.#chars += appendedChars
  }

  /**
   * The two numbers as a plain object, for the one reader that spreads them.
   *
   * ## A GETTER-ONLY CLASS IS NOT SPREADABLE, AND THE SETTLE SPREADS
   *
   * This method exists because of a defect the class introduced and the invariant does
   * not mention. `StreamExtensionService.#settleCost` prices a call with
   * `cost.plan.meter({ outputTokens, ...(cost.callProgress?.() ?? {}) })`, and a spread
   * copies OWN ENUMERABLE properties: `calls` and `extraPromptChars` are accessors on
   * the PROTOTYPE, so `{ ...dial }` is `{}`. Handing the dial itself to `callProgress`
   * typechecks, because the structural `Pick<CostProgress, ...>` the seam declares is
   * satisfied by the getters, and then every round's re-sent prompt priced at zero.
   *
   * It was measured rather than reasoned about: the billing spec's three-round case
   * settled 51,100 micros against 76,872, with the growth term missing entirely while
   * `dial.extraPromptChars` read 18,096 correctly one line away. A nominal type bought
   * the interlock and cost the readability of its own numbers, and the honest answer is
   * a projection rather than a looser type.
   *
   * Both readers call this, the chat controller and the billing spec, so the harness
   * cannot read the dial by a route production does not use.
   */
  progress(): { readonly calls: number; readonly extraPromptChars: number } {
    return { calls: this.#calls, extraPromptChars: this.#chars }
  }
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
  readonly dial?: ToolLoopDial | undefined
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
  // The default and the hard cap are the same number, so this is a clamp with one
  // admitted value above the default: it exists so a host writing 20 gets 16 rather
  // than 20, and `assertToolCallBoundary` refuses the triple at boot anyway.
  const maxToolCallsPerRequest = Math.min(
    deps.maxToolCallsPerRequest ?? MAX_TOOL_CALLS_PER_REQUEST,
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
      // (1) THE GATE FIRST, AND THEN THE DIAL, which is C2 and is this location group.
      //     Rounds >= 2 consult the limiter so the denial-of-wallet rail counts every
      //     upstream call; a denial throws an AIException that the spine renders in-band
      //     (headers already flushed).
      //
      //     It used to be the other way round. The dial was advanced at the TOP of the
      //     round, above this gate, with a comment arguing that the vendor commits its
      //     charges at the dial, which is true and is an argument about WHERE the
      //     increment goes relative to the provider call, not relative to the limiter.
      //     A round the limiter DENIED never reached a provider at all, and the wallet
      //     was charged for it anyway: on a tenant being rate limited, every refused
      //     round billed a call that did not happen.
      const admission = await admitRound(round, deps)
      // Billed at the dial, before anything can go wrong with the round: the vendor
      // charges a request fee and the whole input side for a call it accepted, whatever
      // it then answers. `admission` is proof the gate let this round through, and it
      // is the reason this line cannot move back above it: there is no token to pass.
      deps.dial?.record(admission, appendedChars)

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
      if (requestedThisRound > maxToolsPerRound) {
        deps.log?.(
          `ai tool loop: round ${round} requested ${requestedThisRound} tools ` +
            `(${retainedAnswerChars} retained answer characters); ` +
            `executing the first ${maxToolsPerRound} and dropping the rest`
        )
      }

      // (3b) THE TOTAL CEILING, HOISTED, which is C2 and is location `:291`. It was
      //      checked inside the execute loop below, per call, AFTER earlier calls in
      //      the same round had already run their effects: a round whose second call
      //      crossed the total ran the first and threw on the second, half-applied,
      //      which is exactly what the whole-round scan three steps down exists to
      //      prevent and documents. Deciding it here, before anything runs, is what
      //      leaves nothing in the run loop that can half-apply a round.
      //
      //      It takes the `admission`, so a call admission for a round the limiter
      //      never let through has no token to pass.
      const toExecute = admitRoundCalls(admission, {
        deps,
        calls,
        totalSoFar: totalToolCalls,
        maxToolCallsPerRequest,
      })
      totalToolCalls += toExecute.length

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
      // `appendedTurnChars` AND NOT `content.length`, which is location `:286`. A
      // re-sent assistant turn carries its tool calls, the vendor serializes every one
      // of them into the prompt, and this line charged for the text beside them and not
      // for them: a round whose tool call carried four thousand characters of arguments
      // settled as a round that carried none.
      appendedChars += appendedTurnChars(assistantTurn)
      for (const plan of planned) {
        if (signal.aborted) return
        if (plan.kind !== 'run') continue // unreachable: challenges returned above
        // NO CEILING CHECK HERE ANY MORE. It moved to `admitRoundCalls`, above the
        // whole-round scan, because this is the line that made a round half-appliable:
        // by the time it threw, every earlier `plan.run()` of the same round had
        // already run its effect.
        const result = await plan.run()
        messages.push(result)
        appendedChars += appendedTurnChars(result)
      }
      // Loop to round + 1 with the extended message history.
    }
  }
}

/**
 * The gate that could prevent a round, and the only producer of a {@link RoundAdmission}.
 *
 * Rounds two and later consult the host's per-round limiter; a denial throws and the
 * round never happens. Round one is admitted without asking, which is the shipped
 * posture and is deliberate: the request-level rate limit has already run by the time
 * this producer is built, and asking twice for the first call would make every chat
 * request pay two limiter round trips.
 *
 * THE SPLIT FROM {@link admitRoundCalls} IS A CORRECTION TO THE ANALYSIS, and it is
 * forced rather than chosen. C2 describes ONE function that "consults the before-round
 * hook for rounds two and later and applies the total-call ceiling, returning the
 * trimmed `toExecute` or throwing". Those two decisions sit on opposite sides of the
 * pump: the limiter has to answer BEFORE the provider is dialed, and the call count
 * does not exist until the round has finished streaming. One function cannot be called
 * at both points, and a function called twice with half its body skipped each time is
 * the arm-nobody-can-reach shape this bundle keeps deleting.
 *
 * What the split buys back is more than the fold would have: `admitRoundCalls` takes
 * the token too, so a call admission for a round the limiter never let through has no
 * value to pass either.
 */
async function admitRound(round: number, deps: ToolLoopDeps): Promise<RoundAdmission> {
  if (round >= 2 && deps.onBeforeRound) {
    await deps.onBeforeRound(round)
  }
  // The one mint. A cast, like every brand in this package, and the scan is what holds
  // that there is not a second one.
  return {} as RoundAdmission
}

/**
 * How many of this round's calls may run, decided before any of them does.
 *
 * It returns the trimmed list or throws, and both are the same decision seen from two
 * sides: a round that cannot run ENTIRELY is not run at all. The ceiling is the
 * request's total, so the trim is to what the total has left, and when the total has
 * nothing left the round is refused in band with the code and the guard trip the
 * shipped per-call check used.
 *
 * THE TRIM IS TO A WHOLE ROUND AND NOT TO A PREFIX, which is the part worth reading.
 * Running two of a round's three calls is a half-applied round whether the stop came
 * from the ceiling or from a throw, so a round that does not fit whole is refused.
 * That is also what makes the boot relation in `validate_config.ts` worth having: a
 * triple whose total is not a multiple of the per-round cap has a last round that can
 * never run, and refusing it at boot is cheaper than discovering it on the request
 * that reaches it.
 */
function admitRoundCalls(
  admission: RoundAdmission,
  options: {
    readonly deps: ToolLoopDeps
    readonly calls: readonly AIToolCall[]
    readonly totalSoFar: number
    readonly maxToolCallsPerRequest: number
  }
): AIToolCall[] {
  void admission
  const { deps, calls, totalSoFar, maxToolCallsPerRequest } = options
  const remaining = maxToolCallsPerRequest - totalSoFar
  if (remaining < calls.length) {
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
  return [...calls]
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

/** Best-effort `ai_tool_budget_exhausted` metric beside the guard trip; never breaks the throw. */
function bumpBudgetMetric(deps: ToolLoopDeps): void {
  try {
    deps.emitMetric?.(deps.tenantId, AI_TOOL_BUDGET_EXHAUSTED_METRIC, 1)
  } catch {
    /* metrics are best-effort */
  }
}
