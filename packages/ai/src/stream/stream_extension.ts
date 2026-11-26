import type { HttpContext } from '@adonisjs/core/http'
// These two come from sol's `/metering`, and the import is type-only because nothing here needs
// a value. The reason that mattered has changed and is worth recording: the old core published
// the reservation shape from a `/services` barrel that eagerly loaded `@adonisjs/redis` through a
// top-level `app.booted`, which threw in a bare unit runner, so a value import was impossible and
// this package hand-rolled a validator instead. `/metering` imports NOTHING, which is MTR-02's
// stated reason for the entry, so a value import from it is safe here the day one is needed.
import type { MeteringRail, QuotaReservation } from '@adonisjs-lasagna/sol/metering'
import { composeSignals, onRequestDisconnect } from '@adonisjs-lasagna/sol/egress'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'
import SseWriter, { type SseSink } from './sse_writer.js'
import { SOL_ERROR } from '@adonisjs-lasagna/sol/exceptions'
import FragmentPipeline, { type FragmentGate } from './fragment_pipeline.js'
import { settleCostMicros, settleTokens } from '../cost/money.js'
import {
  AI_COST_ESTIMATE_CLAMPED_METRIC,
  AI_COST_MICROS_METRIC,
  AI_COST_RESERVE_ORPHANED_METRIC,
  AI_ERRORS_METRIC,
  AI_FRAGMENT_MAX_CHARS,
  AI_REQUESTS_METRIC,
  AI_SPAN,
  AI_STREAM_DISCONNECTS_METRIC,
  AI_TOKENS_TOTAL_METRIC,
  DEFAULT_HEARTBEAT_MS,
} from '../config/constants.js'
// Type-only: the one quota name this spine reserves against is a TYPE here and not a value,
// since Q2 narrowed `StreamExtensionOptions.quota` to it. The callers supply the value.
import type { AI_TOKENS_QUOTA } from '../config/constants.js'
import AIException, { type AIErrorCode } from '../runtime/ai_exception.js'
import { classifyThrownEgressFailure } from '../egress/egress_outcome.js'
import type { StreamFragment } from '../config/ai_provider_contract.js'
import type { StreamTimeoutMs } from '../config/stream_timeout.js'
import { providerHealthCode } from '../egress/provider_circuit.js'
import type {
  ProviderAdmission,
  ProviderCircuitKey,
  ProviderCircuitSeam,
} from '../egress/provider_circuit.js'
import { emitAiGuardEvent } from '../guards/ai_guard_audit.js'
import {
  STOP_EVENT,
  isFatalStop,
  isStopDisposition,
  sanitizeModelVersion,
  sanitizeStopReason,
} from '../egress/wire/stop_reason.js'
import type { AiStopDisposition } from '../egress/wire/stop_reason.js'
import { reserveCostPlan, type CallHold } from '../cost/cost_gate.js'
import type { CostPlan, CostProgress } from '../cost/cost_gate.js'

/** Produces the model's fragments; threads the composed abort into its transport. */
export type StreamProducer = (signal: AbortSignal) => AsyncIterable<StreamFragment>

/**
 * The inbound sink the service pumps to, abstracted so the service unit-tests
 * without an HttpContext. {@link httpStreamTarget} adapts a real request; a test
 * supplies a fake sink and a controllable disconnect signal.
 */
export interface StreamTarget {
  readonly sink: SseSink
  flushHeaders(): void
  disconnect(): { signal: AbortSignal; dispose: () => void }
}

/**
 * The quota reservation seam (structurally satisfied by the quotas satellite's QuotaService).
 *
 * `settle` answers sol's `SettleOutcome` rather than nothing, which is `14-metering.md`'s
 * MTR-03. This spine does not READ the verdict yet and that is deliberate rather than an
 * oversight: the clamp counter and the committed delta this rail owes are the AI bundle's D5, and
 * routing the nine settle sites through one choke is that rail's first step. What lands with the
 * kernel contract is the information being available at the seam instead of discarded inside the
 * engine.
 */
export type StreamQuota = Pick<MeteringRail, 'reserve' | 'settle' | 'release'>

/** The breaker pre-flight seam (structurally satisfied by core's CircuitBreakerService). */
export interface StreamBreaker {
  run(tenantId: string): Promise<void>
}

/**
 * The provider-health circuit seam, re-exported under the spine's naming so the deps bag
 * reads like its neighbours. Unlike {@link StreamBreaker} it is REQUIRED: see
 * {@link ProviderCircuitSeam} for why an optional one would reintroduce the fail-open.
 */
export type StreamProviderCircuit = ProviderCircuitSeam

/**
 * The injected extension runner, satisfied by sol's `executeExtension`. Injected rather than
 * imported so this module never pulls an eager kernel barrel into the bare unit runner, which a
 * type-only import does not do either.
 *
 * IT IS SOL'S TYPE AND SO IS ITS OPTIONS BAG. The frozen body declared both: a `RunExtension` whose
 * body took an `AbortSignal`, and a `RunExtensionOptions` described in its own words as a subset of
 * the kernel's `ExecuteExtensionOptions`. Wave 6 moved the seam, so the body now takes an
 * `ExtensionRun` and returns `run.complete(value)`, and the subset has nothing left to subset: the
 * three fields it carried, `label`, `timeoutMs` and `signal`, are all on the kernel's own bag. A
 * hand-written subset of a published type is a second shape to keep in step, which is the defect
 * `check-satellite-contract-debt.mjs` exists to report.
 */
import type { RunExtension } from '@adonisjs-lasagna/sol/sdk'

/** Records a per-tenant integer metric (satisfied by core's MetricsService.emitMetric). */
export type EmitMetric = (tenantId: string, name: string, value: number) => void | Promise<void>

/** Runs a callback inside a named span (satisfied by core's TelemetryService.withSpan). */
export type WithSpan = <T>(
  name: string,
  attrs: Record<string, string | number | boolean>,
  fn: () => Promise<T>
) => Promise<T>

export interface StreamExtensionServiceDeps {
  quota: StreamQuota
  breaker?: StreamBreaker
  /** The provider-health circuit. Required; see {@link StreamProviderCircuit}. */
  circuit: StreamProviderCircuit
  /** Core's `executeExtension`. */
  runExtension: RunExtension
  /** Recognizes core's `ExtensionTimeoutError`. Defaults to never (a caught error is a provider error). */
  isTimeoutError?: (error: unknown) => boolean
  /** Integer usage metrics. Defaults to a no-op. Best-effort: a failure is swallowed. */
  emitMetric?: EmitMetric
  /** Span wrapper. Defaults to a passthrough. */
  withSpan?: WithSpan
}

/**
 * The optional SECOND reservation a call may carry: the currency cost governor's hold on
 * `aiCostMicros`, beside the token hold on `aiTokens`. Absent means the cost rail is inert
 * (`config.ai.cost` was not configured) and the stream behaves byte-for-byte as before.
 *
 * The spine holds it and meters it but never prices it: `meter` arrives already closed
 * over the resolved price, so no price literal or price object ever reaches this module.
 * That is what keeps `cost_gate.ts` the single pricing choke (invariant I10).
 */
export interface StreamCostReservation {
  /**
   * The resolved plan, carried whole.
   *
   * Q2's correction, and the defect was structural rather than a bug: this interface used to copy
   * `quota`, `worstCaseMicros` and `meter` out of a `CostPlan`, hand-built at the chat
   * controller and again at the extraction controller, so the `(quota, worstCase, meter)` triple
   * had three authors and could drift at two of them. Carrying the plan gives it one.
   */
  plan: CostPlan
  /**
   * What THIS `stream()` reserves, which is not the plan's `worstCaseMicros`. X8.
   *
   * Required and branded. `plan.worstCaseMicros` is a `RequestWorstCase`, everything all N calls
   * can commit, and handing it here is a type error: it is what every repair attempt used to
   * reserve, so attempt one held the whole aggregate, settled what it spent, gave the rest back,
   * and attempt two was then refused the whole aggregate against a wallet already short by what
   * attempt one spent. A request the gate had approved for N calls was denied on its second.
   *
   * A caller that makes one provider call writes `nextCallHold(plan, 1)`, which is the same number
   * it reserved before X8. Only the extraction repair loop passes anything else.
   */
  hold: CallHold
  /**
   * What the PRODUCER has actually sent, read once at settle. Absent for a producer
   * that makes one provider call, which is every producer but the tool loop.
   *
   * It is a thunk rather than a value because the number is not known when the hold is
   * placed: the loop decides how many rounds it needs while the stream is already
   * live. The spine never interprets it, it only hands it to the meter, so the pricing
   * choke stays where invariant I10 pins it.
   */
  callProgress?: () => Pick<CostProgress, 'calls' | 'extraPromptChars'>
}

export interface StreamExtensionOptions {
  /** Names the extension for the timeout error and telemetry. */
  label: string
  /** The tenant, handed to `reserve` (which spans by tenant id). */
  tenant: TenantModelContract
  /**
   * The quota name to reserve against, which is one name.
   *
   * Q2 narrows this from `string`, and the measurement corrected the invariant: `08-cost-quota.md`
   * asks for a two-member union of the token quota and the embedding-count quota, so that the
   * reserve choke's scan can tell the token rail from the currency one without reading an
   * argument. There is no reserve against the embedding-count quota anywhere in this package. It
   * is read for a LIMIT in one place and reserved against nowhere, so admitting it here would have
   * widened the type to a quota nothing holds. One member is what the tree supports, and it makes
   * this field's value decidable rather than merely non-currency.
   */
  quota: typeof AI_TOKENS_QUOTA
  /** The per-request output cap = the reservation worst case (from request.maxTokens, config-bounded). */
  worstCase: number
  /**
   * The currency cost hold, when the governor is configured. Reserved BEFORE the token
   * hold and released if that one fails; see {@link StreamExtensionService} `#preflight`.
   */
  cost?: StreamCostReservation | undefined
  /**
   * Which provider-health circuit this call is admitted by and reports to: the provider
   * plus its credential fingerprint. Required, so a new streaming call site cannot be
   * written that bypasses the breaker without the compiler saying so.
   */
  circuitKey: ProviderCircuitKey
  /**
   * Response deadline in ms. The composed abort fires at the deadline (executeExtension's timer).
   *
   * C4 (D2-I4). REQUIRED, and a {@link StreamTimeoutMs} rather than a `number`, which is the
   * difference between a field a caller has to answer and one it could leave out. It was
   * `number | undefined` spread in conditionally below, so a host configuring nothing got a
   * streamed provider call with no deadline at all and the only thing that could end it was the
   * client hanging up: a provider that accepted a socket and said nothing held a token
   * reservation and a currency hold until their TTLs expired.
   *
   * Requiredness alone would not have closed it. Core reads `if (!timeoutMs)`, so `0` and `NaN`
   * are both a required field meaning "no deadline"; the brand is what makes neither
   * obtainable. See {@link resolveStreamTimeoutMs}, the one mint.
   */
  timeoutMs: StreamTimeoutMs
  /**
   * The output-bound fragment guard; returning null aborts without writing the leaking bytes.
   *
   * It takes a {@link MeasuredFragment} as of X1, so the bound and the inspectors read the
   * PAYLOAD rather than `data`. A `tool_call` frame carries `data: ''` and its payload in
   * `toolCall.arguments`, and on the extract path that payload is the answer, so every control
   * here measured the wrong string: the bound bounded nothing, a detector inspected nothing,
   * and a stage that REWROTE a payload changed nothing that shipped.
   */
  validateFragment: FragmentGate
  /**
   * A single library-built frame written once, immediately after the headers
   * commit and before the model's first fragment. Today that is the retrieval
   * provenance (`event: sources`).
   *
   * It skips the INSPECTION stages of the output gate on purpose, and the reason
   * is worth stating because "skips the output gate" is normally the wrong answer.
   * This frame is not model output: it is a library-serialized JSON payload built
   * from the tenant's own corpus keys, so running it through the sliding window
   * would put library-generated bytes into the overlap and let a document name
   * containing digits abort an answer. The mandatory BYTE BOUND still applies (see
   * `#writePreamble`), so every byte the spine writes is bounded, which is what I8
   * actually claims.
   *
   * It is also NOT counted as a fragment and never sets time-to-first-fragment,
   * so writing one cannot make a stalled provider look healthy to the circuit.
   */
  preamble?: StreamFragment | undefined
  /** G11: aborts the stream when the tenant is suspended or deleted mid-flight. */
  livenessSignal?: AbortSignal | undefined
  /** SSE heartbeat interval. Default {@link DEFAULT_HEARTBEAT_MS}. */
  heartbeatMs?: number | undefined
  /** Resume cursor from the client's Last-Event-ID. */
  lastEventId?: string | undefined
  /** Provider name, for the span attribute only (never content). */
  provider?: string | undefined
  /** Model name, for the span attribute only (never content). */
  model?: string | undefined
}

/**
 * Why a stream stopped after it committed (headers flushed).
 *
 * The four `model_*` reasons are the model's OWN stop reason, and they are named
 * apart from the six that describe something we or the transport did. That
 * separation is the point: an answer the model cut short at the output cap used
 * to arrive here as a clean end, and the audit row said `completed`, which is a
 * trail stating something untrue. They are four rather than one because the
 * operator's next move differs for each: raise `maxTokens`, resume a paused
 * turn, look at the prompt that was declined, or classify a word the vendor
 * added.
 */
export type StreamAbortReason =
  | 'budget'
  | 'timeout'
  | 'tenant_suspended'
  | 'client_disconnect'
  | 'fragment_rejected'
  | 'provider_error'
  | 'model_truncated'
  | 'model_paused'
  | 'model_refused'
  | 'model_stop_unknown'
  // W8. A round that said it was calling a tool and called none. RECORDED rather than fatal,
  // so the bytes that arrived still reach the caller, but it is its own word: the whole
  // defect was that this state and a clean answer were spelled the same.
  | 'model_tool_calls_empty'

/**
 * One stop disposition to the abort reason it becomes. Total over the
 * disposition union by construction, so a disposition added to the wire
 * classifier without a decision here is a compile error rather than a stop that
 * quietly reads as a clean end, which is precisely the failure this whole item
 * exists to remove. `normal` maps to `undefined`: nothing to report.
 */
/**
 * The brand key, NOT exported, so a {@link NormalizedFragment} cannot be produced outside this
 * module except through an `as` cast. The cast is the one route back and is what
 * `check-ai-normalized-fragment-mint.mjs` reads, on the footing every brand in this package has.
 */
declare const NORMALIZED: unique symbol

/**
 * A fragment whose host-supplied fields have been checked, which is C3 (D2-I5).
 *
 * ## THE DEFECT: A TRUSTED DECLARATION USED AS A KEY
 *
 * `StreamFragment.stopReason` is typed `AiStopDisposition` and a HOST provider fills it in. The
 * annotation is a claim the compiler believes and nothing verifies, so the spine indexed
 * {@link ABORT_REASON_BY_STOP} -- an object literal -- with whatever word arrived: a word outside
 * the union answered `undefined` and the frame read as a CLEAN END, and `'constructor'` answered
 * with a function. A host provider yielding `stopReason: 'content_filter'` resolved `completed`
 * and the chat controller wrote `outcome: 'completed', reason: null` for a request the model had
 * refused.
 *
 * The map is kept exactly as it was, which is the other half of the fix: it is an exhaustive
 * `Record<AiStopDisposition, ...>`, so what a disposition MEANS stays a compile-forced decision,
 * and only the adoption of the word is new.
 *
 * ## IT ALSO BOUNDS THE STOP FRAME'S `data`, which is location `:850`
 *
 * `sanitizeStopReason` existed and had no production caller outside the module that declares it:
 * the two shipped SSE parsers sanitize, and every provider those two do not cover -- a host's own
 * contract implementation -- did not, so the vendor's raw word reached guard metadata unbounded
 * and unstripped. That is the same sentence `sanitizeModelVersion`'s docblock already makes about
 * the 128-character bound existing twice inside two parsers and nowhere on the seam, and the
 * answer is the same: apply it where a fragment is ADOPTED.
 *
 * `data` is sanitized ONLY on a stop frame. On every other frame it is the answer, and
 * stripping it to `[a-z0-9_-]` would be the output gate's job done wrongly by the wrong file.
 */
export type NormalizedFragment = StreamFragment & { readonly [NORMALIZED]: 'adopted' }

/**
 * THE SOLE CONSTRUCTOR. Adopt one raw fragment from a provider.
 *
 * Three host-supplied fields are checked here and nowhere else: `stopReason` against the
 * disposition vocabulary, `modelVersion` against its column bound, and a stop frame's `data`
 * against the character set a guard metadata value may carry. Everything downstream takes a
 * `NormalizedFragment`, so the one site that uses a disposition as a KEY cannot be reached
 * without the membership check having run.
 */
function adoptFragment(raw: StreamFragment): NormalizedFragment {
  const stopReason = isStopDisposition(raw.stopReason) ? raw.stopReason : undefined
  const isStop = raw.event === STOP_EVENT
  return {
    ...raw,
    // A word that is NOT a disposition becomes `unknown` rather than disappearing, because a
    // control frame this package cannot read is exactly the case that must not resolve as a
    // clean end. A provider that reports NOTHING keeps the absence, which is the only honest
    // reading: it has told us nothing to act on, and it never emits the frame either.
    ...(raw.stopReason === undefined ? {} : { stopReason: stopReason ?? 'unknown' }),
    ...(isStop ? { data: sanitizeStopReason(raw.data) } : {}),
    ...(raw.modelVersion === undefined
      ? {}
      : { modelVersion: sanitizeModelVersion(raw.modelVersion) ?? '' }),
  } as NormalizedFragment
}

const ABORT_REASON_BY_STOP: Record<AiStopDisposition, StreamAbortReason | undefined> = {
  normal: undefined,
  truncated: 'model_truncated',
  paused: 'model_paused',
  refused: 'model_refused',
  unknown: 'model_stop_unknown',
  tool_calls_empty: 'model_tool_calls_empty',
}

/**
 * Why a stream never committed (resolved before headers, so a caller can set a
 * status). It is the AI error-code space: the pinned HTTP status and
 * retryability come from the exception's single-source-of-truth tables
 * (`httpStatusForAiCode` / `RETRYABILITY`), so a fatal typed refusal thrown
 * pre-commit (provider_not_allowed 403, byok_endpoint_blocked 400) keeps its own
 * status instead of collapsing to a retryable 503. The spine only ever produces
 * the pre-flight-reachable subset (over_budget, rate_limited,
 * rate_limit_unavailable, provider_unavailable, plus any AIException the
 * producer raises before the first byte); typing it as the full code space keeps
 * the status mapping from drifting into a second hand-maintained table.
 */
export type StreamPreflightError = AIErrorCode

export type StreamResult =
  | {
      outcome: 'completed'
      tokensSettled: number
      fragments: number
      lastEventId: string | undefined
      /** What the provider reported it ran, if it reported anything. See {@link StreamFragment.modelVersion}. */
      modelVersion: string | undefined
      /** What this call cost, in micros, or undefined with no governor. Settled, not estimated. */
      spentMicros: number | undefined
    }
  | {
      outcome: 'aborted'
      reason: StreamAbortReason
      tokensSettled: number
      fragments: number
      lastEventId: string | undefined
      modelVersion: string | undefined
      /** What this call cost before it was abandoned. An abort still spends. */
      spentMicros: number | undefined
    }
  | {
      outcome: 'failed_preflight'
      error: StreamPreflightError
      /**
       * Whether the provider was DIALED before this refusal, which is D2-I3's half of
       * this tag and the reason `ai_errors` can count it.
       *
       * The tag names two situations and the paragraph below this one has said so since
       * Q2, but it said it to a reader rather than to the metrics arm.
       * `#emitOutcomeMetrics` bumped `AI_ERRORS_METRIC` only inside the `aborted` arm, so
       * a provider that hung or threw before its first fragment resolved
       * `failed_preflight` and counted as ZERO errors, on the one outcome class the
       * runbook's `ai_errors_total - ai_stream_disconnects_total` recipe exists to read.
       * The deliberate pre-commit refusals are the other half and stay uncounted on
       * purpose: an open circuit, a tripped breaker and a reserve that said no are the
       * mechanism working, and counting them would make a budget wall look like an
       * outage.
       *
       * A `boolean` on the existing tag rather than a new tag, which is the additive
       * form of the two section 8 offered: a host switching on `outcome` keeps compiling
       * and every reader that ignores this field behaves exactly as it did. It is also
       * the fact `spentMicros` could only hint at, since a dial that threw before the
       * first byte spends nothing a host without a governor can see.
       */
      dialed: boolean
      /**
       * What this call actually cost, in micros, or undefined when no governor was
       * configured. Reported rather than inferred, because `failed_preflight` names
       * TWO situations and only the spine can tell them apart.
       *
       * Step 1 refuses before any byte: an open circuit, a tripped breaker, a reserve
       * that said no. Nothing was sent and the hold is handed back whole, so this is 0
       * with a governor wired and `undefined` without one, like every other arm.
       *
       * Step 3 returns the same tag when `committed` is false, which happens AFTER the
       * producer dialed the provider and the call threw, timed out, or came back with
       * a refusal stop before the first content fragment. `#settleAndRelease` has
       * already run by then and charged `meter(0)` — the per-request fee plus the whole
       * estimated input charge — so this is positive, and the vendor bills it.
       *
       * A caller cannot distinguish those from the tag, and one that guesses gets it
       * wrong in whichever direction it guessed: counting the tag as "never dialed"
       * under-reports real money, and counting it as a dial invents charges during an
       * outage. Both readings shipped, one after the other, before this field existed.
       */
      spentMicros: number | undefined
    }

/**
 * Adapt a real request into a {@link StreamTarget}: the SSE sink is the Node
 * `ServerResponse`, `flushHeaders` sets the event-stream headers and flushes,
 * and disconnect wiring goes through the core `onRequestDisconnect` seam (the
 * only sanctioned toucher of the raw inbound request).
 */
export function httpStreamTarget(ctx: HttpContext): StreamTarget {
  const res = ctx.response.response
  return {
    sink: res as unknown as SseSink,
    flushHeaders() {
      res.setHeader('Content-Type', 'text/event-stream')
      res.setHeader('Cache-Control', 'no-cache, no-transform')
      res.setHeader('Connection', 'keep-alive')
      res.flushHeaders()
    },
    disconnect() {
      return onRequestDisconnect(ctx)
    },
  }
}

/**
 * The mutable state of one in-flight streamed call, threaded through the extracted
 * `#preflight` / `#pump` / `#classifyCaught` / `#settleAndRelease` helpers so the
 * orchestrator stays readable without turning the whole thing into one long method.
 * The collaborators are `readonly`; the four fields the pump and catch mutate
 * (`committed`, `heartbeat`, `reason`, `preflightError`) are the only writable ones,
 * so the state machine is easy to follow: exactly those four move.
 */
class StreamRun {
  readonly tenantId: string
  readonly target: StreamTarget
  readonly writer: SseWriter
  readonly pipeline: FragmentPipeline
  readonly disconnect: { signal: AbortSignal; dispose: () => void }
  readonly budget: AbortController
  readonly composed: AbortSignal | undefined
  readonly reservation: QuotaReservation
  /** The currency hold and its meter, present only when the cost governor is configured. */
  readonly cost: HeldCost | undefined
  readonly heartbeatMs: number
  /** When the producer was first pulled, so time to first fragment is measurable. */
  readonly dialedAt: number
  /** The one-shot library frame written right after the commit. See {@link StreamExtensionOptions.preamble}. */
  readonly preamble: StreamFragment | undefined
  /** Cleared once the preamble has been attempted, so it is written at most once. */
  preamblePending: boolean
  committed: boolean
  heartbeat: ReturnType<typeof setInterval> | undefined
  preflightError: StreamPreflightError | undefined
  /** First non-empty `modelVersion` a fragment reported; providers repeat it, we keep the first. */
  modelVersion: string | undefined
  /** Time to the FIRST fragment, set once. Undefined means the provider produced nothing. */
  ttfbMs: number | undefined
  /** Set when the failure is attributable to the provider, so the circuit hears about it. */
  failureCode: AIErrorCode | undefined

  /**
   * Why this stream stopped, or `undefined` for a clean end.
   *
   * ## A GETTER, WHICH IS C6 (D2-I7)
   *
   * It was a plain mutable field and EIGHT lines assigned it. Four of those are exits from the
   * pump, and two of the four were correct only by accident: a terminal stop frame, where the
   * provider was about to end anyway, and a socket write failure, where the disconnect signal
   * fires for the same reason the write failed. The other two, a rejected fragment and a failed
   * preamble write, were simply wrong: the pump `break`s, the producer's own signal never fires,
   * and the provider call it is still inside keeps running.
   *
   * The getter is what makes all eight stop compiling, so there is no way to set a reason that
   * is not one of the two mutators below, and leaving the pump cancels the call because the one
   * mutator the pump may use does it.
   */
  #reason: StreamAbortReason | undefined

  get reason(): StreamAbortReason | undefined {
    return this.#reason
  }

  constructor(fields: StreamRunFields) {
    this.tenantId = fields.tenantId
    this.target = fields.target
    this.writer = fields.writer
    this.pipeline = fields.pipeline
    this.disconnect = fields.disconnect
    this.budget = fields.budget
    this.composed = fields.composed
    this.reservation = fields.reservation
    this.cost = fields.cost
    this.heartbeatMs = fields.heartbeatMs
    this.dialedAt = fields.dialedAt
    this.preamble = fields.preamble
    this.preamblePending = fields.preamble !== undefined
    this.committed = false
    this.heartbeat = undefined
    this.preflightError = undefined
    this.modelVersion = undefined
    this.ttfbMs = undefined
    this.failureCode = undefined
  }

  /**
   * THE PUMP'S ONE WAY OUT: record why, and cancel the provider call.
   *
   * The abort is the half the pump never had. `run.budget` is the controller composed into the
   * signal the producer is iterating, so aborting it is what tells the provider adapter to stop
   * reading; `break`ing out of a `for await` only stops consuming, and an HTTP stream nobody is
   * consuming is an HTTP stream still arriving. One exit did abort, the budget one, and it was
   * the only one.
   *
   * It is idempotent on purpose. `#pump` ends by calling `#commit` and writing the preamble on
   * every path including the broken ones, so a second exit reached on the way out must not
   * overwrite the first reason with a consequence of it.
   */
  endPump(reason: StreamAbortReason): void {
    if (this.#reason !== undefined) return
    this.#reason = reason
    this.budget.abort()
  }

  /**
   * Record a reason WITHOUT cancelling, for the three sites outside the pump.
   *
   * They are outside it because by the time they run the pump has already returned: the
   * post-`runExtension` attribution, and the two arms of `#classifyCaught`. There is no provider
   * call left to cancel, and aborting the budget there would be a signal fired at nobody.
   *
   * `check-ai-pump-single-exit.mjs` is what holds that this never appears inside `#pump`, because
   * no type can say where a method is called from.
   */
  noteReason(reason: StreamAbortReason): void {
    if (this.#reason !== undefined) return
    this.#reason = reason
  }
}

/** What a fresh {@link StreamRun} is built from. The collaborators, and nothing it decides itself. */
interface StreamRunFields {
  readonly tenantId: string
  readonly target: StreamTarget
  readonly writer: SseWriter
  readonly pipeline: FragmentPipeline
  readonly disconnect: { signal: AbortSignal; dispose: () => void }
  readonly budget: AbortController
  readonly composed: AbortSignal | undefined
  readonly reservation: QuotaReservation
  readonly cost: HeldCost | undefined
  readonly heartbeatMs: number
  readonly dialedAt: number
  readonly preamble: StreamFragment | undefined
}

/** A placed currency hold: what was reserved, the plan it was reserved from, and what settled. */
interface HeldCost {
  readonly reservation: QuotaReservation
  readonly plan: CostPlan
  readonly callProgress: (() => Pick<CostProgress, 'calls' | 'extraPromptChars'>) | undefined
  /**
   * Micros the ENGINE recorded at the last settle it completed, for the outcome metric and the
   * audit row's spend.
   *
   * Zero until a settle succeeds, and it stays at the last recorded figure when one fails rather
   * than advancing to the number that was handed over: before Q2 this was written from
   * `Math.min(micros, worstCaseMicros)` BEFORE the call and kept whatever happened, so a Redis
   * blip left an append-only row claiming a spend nothing had recorded.
   */
  settledMicros: number
}

/**
 * Pumps a provider's fragment stream to the client over SSE, metering cost per
 * chunk against a reservation and resolving a {@link StreamResult}. It is a thin
 * orchestrator over three collaborators: the {@link SseWriter} (frames,
 * backpressure, heartbeat, socket errors), the {@link FragmentPipeline}
 * (validate + token accounting), and the pump loop below. Register it as a
 * container singleton (its quota / breaker deps are resolved via the container).
 *
 * Lifecycle: pre-flight (breaker + reserve) can resolve `failed_preflight`
 * before any byte; the first fragment (or a clean empty end) is the commit point
 * after which nothing throws to the caller; the `finally` always settles the used
 * tokens and releases the remainder, fail-open so a transient Redis blip can
 * never break it (the mistake this design guards against).
 */
export default class StreamExtensionService {
  readonly #quota: StreamQuota
  readonly #breaker: StreamBreaker | undefined
  readonly #circuit: StreamProviderCircuit
  readonly #runExtension: RunExtension
  readonly #isTimeoutError: (error: unknown) => boolean
  readonly #emitMetric: EmitMetric
  readonly #withSpan: WithSpan

  constructor(deps: StreamExtensionServiceDeps) {
    this.#quota = deps.quota
    this.#breaker = deps.breaker
    this.#circuit = deps.circuit
    this.#runExtension = deps.runExtension
    this.#isTimeoutError = deps.isTimeoutError ?? (() => false)
    this.#emitMetric = deps.emitMetric ?? (() => {})
    this.#withSpan = deps.withSpan ?? ((_name, _attrs, fn) => fn())
  }

  /**
   * Wrap the dial in an `ai.provider_call` span (tenant/provider/model
   * attributes only, never content) and emit integer usage metrics on the
   * outcome. The span attributes and every metric value are integers or short
   * identifiers; no prompt or response text ever reaches telemetry.
   *
   * This span used to be called `ai.stream` and used to be the only one this
   * package emitted, which made it the answer to every latency question by
   * default. It is now one phase of {@link AI_SPAN}, opened under the
   * controller's `ai.request` root, so a slow input guard or a slow retrieval no
   * longer reads as a slow model.
   */
  async stream(
    target: StreamTarget,
    produce: StreamProducer,
    options: StreamExtensionOptions
  ): Promise<StreamResult> {
    const attrs: Record<string, string> = { 'tenant.id': options.tenant.id }
    if (options.provider) attrs.provider = options.provider
    if (options.model) attrs.model = options.model

    const result = await this.#withSpan(AI_SPAN.providerCall, attrs, () =>
      this.#runStream(target, produce, options)
    )
    this.#emitOutcomeMetrics(options.tenant.id, result)
    return result
  }

  /** Best-effort integer metrics. A metrics-backend failure is swallowed. */
  #metric(tenantId: string, name: string, value: number): void {
    try {
      void Promise.resolve(this.#emitMetric(tenantId, name, value)).catch(() => {})
    } catch {
      /* best-effort */
    }
  }

  #emitOutcomeMetrics(tenantId: string, result: StreamResult): void {
    this.#metric(tenantId, AI_REQUESTS_METRIC, 1)
    if (result.outcome === 'completed' || result.outcome === 'aborted') {
      this.#metric(tenantId, AI_TOKENS_TOTAL_METRIC, result.tokensSettled)
    }
    if (result.outcome === 'aborted') {
      this.#metric(tenantId, AI_ERRORS_METRIC, 1)
      if (result.reason === 'client_disconnect') {
        this.#metric(tenantId, AI_STREAM_DISCONNECTS_METRIC, 1)
      }
    }
    // D2-I3's spine half. A dial that failed before its first fragment is an error and
    // was counted as none, because this arm asked only about `aborted` and the dialed
    // failure resolves `failed_preflight`. With C4's defaulted deadline landing next,
    // leaving it would be strictly worse than before: a hanging provider becomes a
    // timed-out `failed_preflight`, so the commonest provider outage there is would be
    // SILENT in the exact family the runbook reads. That is why the discriminator lands
    // first, and it is the one fix-order row of this rail the review added.
    if (result.outcome === 'failed_preflight' && result.dialed) {
      this.#metric(tenantId, AI_ERRORS_METRIC, 1)
    }
  }

  async #runStream(
    target: StreamTarget,
    produce: StreamProducer,
    options: StreamExtensionOptions
  ): Promise<StreamResult> {
    // 1. Pre-flight, before any byte. A failure resolves failed_preflight so the
    //    caller can still set an HTTP status.
    const pre = await this.#preflight(options)
    // Nothing was reserved that survives this return: `#preflight` releases whatever
    // it held before refusing, so zero is a fact here rather than a default — for a
    // caller that wired a governor. Without one there is no zero to state.
    if ('failed' in pre) {
      // `undefined` when no governor is configured, and 0 when one is: the two values
      // this field's own docblock defines, told apart by the only fact that separates
      // them. A flat 0 here said "a governor priced this call at nothing", which is a
      // different claim from "nobody was pricing", and it made this the one arm of the
      // three where the field meant something else. Both callers happen to decide the
      // no-governor case from their OWN plan reference, so nothing read it wrongly
      // today — which is precisely the kind of luck that stops holding the moment a
      // third caller trusts the type.
      return {
        outcome: 'failed_preflight',
        // Step 1. Nothing was dialed: the circuit, the breaker or a reservation refused
        // before a socket was opened, which is this package deciding and not a provider
        // failing. It is the arm `ai_errors` must NOT count.
        dialed: false,
        error: pre.failed,
        spentMicros: options.cost === undefined ? undefined : 0,
      }
    }

    // 2. Set up the collaborators + the four-way composed abort, then pump.
    const run = this.#setup(target, options, pre.reservation, pre.cost)
    try {
      // `extension` and not `signal`, and not `run` either: the local `run` above is this spine's
      // own state bag, and wave 6's seam hands the body the kernel's `ExtensionRun`.
      await this.#runExtension(
        async (extension) => extension.complete(await this.#pump(run, produce, extension.signal)),
        {
          label: options.label,
          // UNCONDITIONAL, which is this location. The spread used to ask whether a deadline
          // existed, and on every deployment that had not configured one the answer was no.
          timeoutMs: options.timeoutMs,
          ...(run.composed !== undefined ? { signal: run.composed } : {}),
        }
      )
      if (run.reason === undefined && run.composed?.aborted) {
        // OUTSIDE the pump: by the time this runs the pump has returned, so there is no
        // provider call left to cancel and `noteReason` is what fits.
        run.noteReason(
          attributeAbort(options.livenessSignal, run.disconnect.signal, run.budget.signal)
        )
      }
    } catch (error) {
      await this.#classifyCaught(run, error)
    } finally {
      await this.#settleAndRelease(run)
      // 2b. Exactly one circuit observation per LOGICAL call, here rather than inside
      //     the pump, so a tool loop's five provider round trips and any adapter-internal
      //     retry still count once. Recording per attempt would let one flaky call inflate
      //     the failure count by the retry factor, and the breaker would then be tripping
      //     on our own retry policy instead of on the provider's health.
      this.#observe(run, pre.admission)
    }

    // 3. Assemble the result from what the run recorded.
    if (!run.committed) {
      // The dialed-and-failed arm: the producer was iterated and the provider was
      // reached, then the call threw or refused before the first content fragment.
      // `#settleAndRelease` already ran in the finally above, so whatever it charged
      // is spent, and `settledMicros` is that figure rather than an inference from it.
      return {
        outcome: 'failed_preflight',
        // Step 3. The producer WAS iterated and the provider was reached, so this is a
        // provider failure wearing the pre-flight tag, and `#emitOutcomeMetrics` counts
        // it. `run.committed` being false is exactly "dialed and no first fragment",
        // which is why the flag is derived here rather than tracked separately: a second
        // boolean saying what `committed` already says is how the two come to disagree.
        dialed: true,
        error: run.preflightError ?? 'provider_unavailable',
        spentMicros: run.cost?.settledMicros,
      }
    }
    const base = {
      tokensSettled: run.pipeline.cumulative,
      fragments: run.pipeline.count,
      lastEventId: run.writer.lastEventId,
      modelVersion: run.modelVersion,
      spentMicros: run.cost?.settledMicros,
    }
    return run.reason === undefined
      ? { outcome: 'completed', ...base }
      : { outcome: 'aborted', reason: run.reason, ...base }
  }

  /**
   * The pre-commit gate: the breaker and the quota reservations. Either resolves the
   * holds to pump against, or a `failed` pre-flight error the caller maps to a status.
   * Nothing here has flushed a byte, so a failure is always recoverable.
   *
   * When the cost governor is configured there are TWO holds, and their order is a
   * decision rather than an accident. Money is reserved first because the currency budget
   * is the tighter gate: a tenant over its spend cap should be refused without a token
   * reservation ever being placed, whereas the reverse order would hold tokens for a
   * request that was never going to be paid for. The cost of that choice is the one edge
   * this method has to get right, and it is the next paragraph.
   */
  async #preflight(options: StreamExtensionOptions): Promise<
    | {
        reservation: QuotaReservation
        cost: HeldCost | undefined
        /**
         * The gate's own answer, carried to `#observe`. W3: an outcome cannot be recorded
         * without the admission that produced it, and the two are forty lines apart here, so
         * the admission rides the preflight result rather than being re-derived at the end of
         * a stream that may have been running for a minute.
         */
        admission: ProviderAdmission
      }
    | { failed: StreamPreflightError }
  > {
    // The provider-health gate goes FIRST, before the tenant-DB breaker and before the
    // reservation, so a call we already know will fail costs nothing at all: no budget
    // held, no database probe, no provider socket. Its refusal keeps its own code rather
    // than collapsing into provider_unavailable, so "we refused" reads differently from
    // "they failed" in the logs.
    let admission: ProviderAdmission
    try {
      admission = this.#circuit.admit(options.circuitKey, options.tenant.id)
    } catch (error) {
      return { failed: error instanceof AIException ? error.aiCode : 'provider_circuit_open' }
    }
    if (this.#breaker) {
      try {
        await this.#breaker.run(options.tenant.id)
      } catch (error) {
        // C5 (D2-I6). A NAMED CLASSIFIER AND NOT A LITERAL, which is location `:553`. This
        // arm read `catch { return { failed: 'provider_unavailable' } }`, so a TENANT plane
        // that had been failing long enough to open sol's breaker was reported as the
        // PROVIDER being unavailable: an operator chasing a 503 spike opened the vendor's
        // status page, found it green, and had nothing left to look at. The two situations
        // have the same remedy for a client and different remedies for an operator, and the
        // code is the only thing that carries the difference.
        return { failed: classifyBreakerError(error) }
      }
    }

    let cost: HeldCost | undefined
    // Q2: the currency reserve goes through the package's one mint, which carries the precondition.
    // A hold of zero is not placed, and the mint answers `null` for it: a host may price a model at
    // nothing, and the reservation rail refuses a zero hold with an untyped throw that this method
    // would have read as `rate_limit_unavailable`, a retryable 503 on every request to that model
    // for ever, naming the wrong subsystem.
    if (options.cost) {
      try {
        const placed = await reserveCostPlan(
          this.#quota,
          options.tenant,
          options.cost.plan,
          options.cost.hold
        )
        if (placed !== null) {
          cost = {
            reservation: placed.reservation,
            plan: placed.plan,
            callProgress: options.cost.callProgress,
            settledMicros: 0,
          }
        }
      } catch (error) {
        return { failed: classifyReserveError(error) }
      }
    }

    try {
      return {
        reservation: await this.#quota.reserve(options.tenant, options.quota, options.worstCase),
        cost,
        admission,
      }
    } catch (error) {
      // The money is already held and the request is not happening. Give it back HERE
      // rather than leaving it to the caller: `#settleAndRelease` only runs once a run
      // object exists, and on this path there is none, so an unreleased hold would sit
      // against the tenant's budget for the whole reservation TTL while nothing was spent.
      // A tenant hitting a token-quota wall would watch its currency budget drain by the
      // worst case of every request that never ran.
      //
      // The release is itself fail-open, and it has to be: throwing here would turn a
      // clean 402 into an opaque failure. When it fails the hold is not leaked forever
      // either, because `QuotaReservation` carries a TTL and expires on its own; the
      // counter is how a PATTERN of failed releases stays visible even though any single
      // one heals itself.
      if (cost) await this.#releaseCost(options.tenant.id, cost)
      return { failed: classifyReserveError(error) }
    }
  }

  /** Return a currency hold, fail-open, counting the orphan when the release itself fails. */
  async #releaseCost(tenantId: string, cost: HeldCost): Promise<void> {
    try {
      await this.#quota.release(cost.reservation)
    } catch {
      this.#metric(tenantId, AI_COST_RESERVE_ORPHANED_METRIC, 1)
    }
  }

  /**
   * Settle the currency hold at the call's current progress. Fail-open like the token
   * settle beside it, and for the same reason: the budget guarantee is the up-front hold,
   * and a Redis blip must never break a stream that is already live.
   *
   * The clamp counter is the honest part. `QuotaService.settle` clamps to the reservation, so a
   * settle above the hold does not overspend, it simply stops being recorded. Without that counter
   * a systematically low estimate is invisible: the budget reads healthy while real spend runs
   * past it. One clamp is noise, a rate of them means the estimator needs re-calibrating against
   * this host's actual traffic.
   *
   * **Q2 MOVED BOTH THE SETTLE AND THE COUNTER OUT OF THIS METHOD**, into `money.ts`, which is the
   * only module in the package that calls `.settle(`. Two things changed with them. The clamp is
   * the engine's `clampedBy` rather than a local `micros > worstCaseMicros` comparison, so this
   * module stops re-deriving arithmetic it does not own; and the counter is no longer suppressed
   * after the first clamp of a stream. That `clamped` flag was described as counting once per
   * stream, and what it actually did was hide every later clamp of a long stream, so a run that
   * ran past its hold ten times looked exactly like one that did it once.
   */
  async #settleCost(run: StreamRun): Promise<void> {
    const cost = run.cost
    if (!cost) return
    // The producer's own account of what it sent, when it keeps one. A tool loop dials
    // once per round and grows its prompt as it goes, and neither number is visible from
    // the fragments: the spine sees output tokens and nothing else.
    const micros = cost.plan.meter({
      outputTokens: run.pipeline.cumulative,
      ...(cost.callProgress?.() ?? {}),
    })
    try {
      const recorded = await settleCostMicros(
        this.#quota,
        run.tenantId,
        cost.reservation,
        micros,
        this.#metric.bind(this)
      )
      if (recorded !== null) cost.settledMicros = recorded
    } catch {
      /* fail-open: a settle blip never aborts a stream that is already live */
    }
  }

  /** Build the collaborators and the four-way composed abort into a fresh run state. */
  #setup(
    target: StreamTarget,
    options: StreamExtensionOptions,
    reservation: QuotaReservation,
    cost: HeldCost | undefined
  ): StreamRun {
    const disconnect = target.disconnect()
    const budget = new AbortController()
    // A CONSTRUCTOR AND NOT A LITERAL, which is C6: a `StreamRun` carries `#reason` privately, so
    // there is no object literal shape that satisfies it and the eight assignments the pump and
    // the catch used to make have nowhere to land. The fields it does not take are the ones it
    // decides for itself, which is every one that used to be written as `undefined` here.
    return new StreamRun({
      tenantId: options.tenant.id,
      target,
      writer: new SseWriter(target.sink, { lastEventId: options.lastEventId }),
      pipeline: new FragmentPipeline(options.validateFragment, options.worstCase),
      disconnect,
      budget,
      composed: composeSignals([options.livenessSignal, disconnect.signal, budget.signal]),
      reservation,
      cost,
      heartbeatMs: options.heartbeatMs ?? DEFAULT_HEARTBEAT_MS,
      dialedAt: Date.now(),
      preamble: options.preamble,
    })
  }

  /**
   * Turn the finished run into at most ONE circuit observation.
   *
   * The order of the arms is the design. A failure we can attribute to the provider is a
   * failure even if bytes had already flowed, because a stream that dies mid-answer is
   * the provider's fault. A first fragment that did arrive is a success measured at
   * TIME TO FIRST FRAGMENT, so a genuinely long answer can never look slow. A stall with
   * no first fragment at all is a failure. And an abort we caused ourselves (the client
   * hung up, the tenant was suspended mid-flight, the output budget ran out) records
   * NOTHING, because none of those say anything about provider health and counting them
   * would let a flaky network or a chatty tenant open a circuit on a healthy provider.
   */
  #observe(run: StreamRun, admission: ProviderAdmission): void {
    const elapsed = Date.now() - run.dialedAt
    if (run.failureCode !== undefined) {
      this.#circuit.record(admission, {
        kind: 'failure',
        ttfbMs: run.ttfbMs ?? elapsed,
        code: run.failureCode,
      })
      return
    }
    if (run.ttfbMs !== undefined) {
      this.#circuit.record(admission, { kind: 'success', ttfbMs: run.ttfbMs })
      return
    }
    if (run.reason === 'timeout') {
      this.#circuit.record(admission, {
        kind: 'failure',
        ttfbMs: elapsed,
        code: 'provider_unavailable',
      })
      return
    }
    if (run.committed && run.reason === undefined) {
      // A clean end with zero fragments. Useless, but the provider did answer.
      this.#circuit.record(admission, { kind: 'success', ttfbMs: elapsed })
    }
  }

  /**
   * The commit point: flush the headers and start the heartbeat, exactly once.
   * After it, nothing throws to the caller (the stream is live), so every path that
   * writes a byte or ends cleanly calls it first.
   */
  #commit(run: StreamRun): void {
    if (run.committed) return
    run.committed = true
    run.target.flushHeaders()
    run.heartbeat = setInterval(() => {
      try {
        run.writer.writeHeartbeat()
      } catch {
        // socket is dead; the next fragment write surfaces it and aborts
      }
    }, run.heartbeatMs)
    if (typeof run.heartbeat.unref === 'function') run.heartbeat.unref()
  }

  /**
   * Pump the producer's fragments to the client: validate/admit, commit on the first
   * one, write, account, settle-after-write (fail-open), and stop on a rejected
   * fragment, a broken socket, or an exhausted budget. A clean end (including zero
   * fragments) still commits, so an empty stream resolves completed.
   */
  async #pump(run: StreamRun, produce: StreamProducer, signal: AbortSignal): Promise<void> {
    for await (const raw of produce(signal)) {
      if (signal.aborted) break
      // C3 (D2-I5). ADOPTED FIRST, and nothing below this line sees the provider's own object.
      // Three fields a host fills in are checked in `adoptFragment` and nowhere else, which is
      // what stops the one site that uses a disposition as a KEY from being reachable with a
      // word nobody checked.
      const fragment = adoptFragment(raw)
      // Read the reported model off the ADOPTED fragment, before the output gate, so a
      // host redactor that rewrites or drops a fragment cannot erase the record of
      // which model answered. It is provider metadata, never content.
      // Bounded at ADOPTION rather than once per adapter: the two shipped SSE parsers had
      // the bound and every other provider -- a host's own contract implementation --
      // did not, and the audit column it lands in is a varchar(255).
      run.modelVersion ??= fragment.modelVersion === '' ? undefined : fragment.modelVersion
      // Time to first fragment, measured on the RAW fragment before the output gate, for
      // the same reason the model version is: a host redactor that drops a fragment must
      // not be able to make a healthy provider look like it never answered.
      run.ttfbMs ??= Date.now() - run.dialedAt
      // The stop fragment is server-internal: it is read here and never reaches the
      // pipeline, the socket or the fragment count, so a client's frames and ids are
      // exactly what they were before the model's stop reason was looked at.
      if (fragment.event === STOP_EVENT) {
        const verdict = await this.#onStopFragment(run, fragment)
        if (verdict === 'refuse') return // pre-commit: the caller still gets a status
        if (verdict === 'abort') break
        continue
      }
      const admitted = run.pipeline.admit(fragment)
      if (admitted === null) {
        this.#commit(run)
        // THE EXIT THIS LOCATION IS ABOUT. It set the reason and `break`d, so the producer's
        // own signal never fired: `break` stops CONSUMING a `for await`, and an HTTP stream
        // nobody is consuming is an HTTP stream still arriving. The output gate had refused
        // these bytes as a leak and the provider went on sending them, metered, to a socket
        // that would never see them.
        run.endPump('fragment_rejected')
        break
      }
      this.#commit(run)
      if (!(await this.#writePreamble(run))) {
        run.endPump('client_disconnect')
        break
      }
      try {
        await run.writer.writeFragment(admitted)
      } catch {
        // CORRECT ONLY BY ACCIDENT before this, which is the half C6 names: a broken socket
        // write means the disconnect signal is about to fire for the same reason, so the
        // provider call was cancelled by something else a moment later. The accident is
        // removed rather than reasoned about.
        run.endPump('client_disconnect') // a broken socket write is a disconnect
        break
      }
      run.pipeline.account(admitted)
      // settle-after-write, fail-open: a drop between write and settle is still
      // charged by the finally; a settle blip never aborts the stream.
      try {
        await settleTokens(
          this.#quota,
          run.tenantId,
          run.reservation,
          run.pipeline.cumulative,
          (tenantId, name, value) => this.#metric(tenantId, name, value)
        )
      } catch {
        /* fail-open */
      }
      // The money moves with the tokens. Settling only at the end would lose a stream the
      // client hung up on halfway: the tokens were spent at the provider whether or not
      // anyone read them.
      await this.#settleCost(run)
      if (run.pipeline.budgetExhausted) {
        // The one exit that already aborted, which is where `endPump`'s shape came from.
        run.endPump('budget')
        break
      }
    }
    // A clean end (including zero fragments) commits an empty stream so it resolves
    // completed, not failed_preflight.
    this.#commit(run)
    // A retrieval that matched documents and a model that then said nothing is
    // exactly the case a caller most wants the provenance for, so the preamble is
    // written on the empty-stream path too. A failed write here changes nothing:
    // the stream is over and the terminal frame is the caller's to send.
    await this.#writePreamble(run)
  }

  /**
   * Act on the model's own stop reason.
   *
   * Three outcomes, and the split is where the honesty is. A refusal (or a word
   * this package has never seen) that arrives before a single byte was written
   * is a `refuse`: nothing is committed, so the caller can still set a real
   * status, and a 422 saying the model declined beats a 200 with an empty body.
   * The same refusal AFTER bytes flowed is an `abort`: the socket is long past
   * arguing, so it gets the in-band error frame every other post-commit failure
   * gets, and the audit row now names the refusal instead of calling it a
   * completed answer. A truncation or a pause is an `abort` with no error frame
   * at all: those bytes are a real, paid-for, incomplete answer, and the client
   * learns why from the terminal frame it already reads.
   *
   * No `failureCode` is set on any path, deliberately. A model that declines is
   * a healthy provider doing its job, and counting it as a provider failure
   * would let a tenant with a policy-tripping prompt open the circuit on a
   * vendor that is working perfectly.
   *
   * A stop fragment carrying no disposition is treated as `unknown` rather than
   * ignored: it can only come from a host provider, and a control frame we
   * cannot read is exactly the case that must not resolve as a clean end.
   */
  async #onStopFragment(
    run: StreamRun,
    fragment: NormalizedFragment
  ): Promise<'continue' | 'abort' | 'refuse'> {
    // A `NormalizedFragment` AND NOT A `StreamFragment`, which is what makes the membership
    // check unskippable: this method is where a host-supplied word is used as a KEY, and a raw
    // fragment is not assignable to the parameter.
    const disposition = fragment.stopReason ?? 'unknown'
    const reason = ABORT_REASON_BY_STOP[disposition]
    if (reason === undefined) return 'continue' // a clean end, reported for no reason

    if (isFatalStop(disposition)) {
      emitAiGuardEvent('guard.ai_model_stop_unexpected', {
        tenantId: run.tenantId,
        // The vendor's own word, sanitized and bounded by the classifier. It is the
        // whole value of the `unknown` arm: "a reason we do not know" is useless to
        // whoever has to classify it, and `pause_turn_v2` is an afternoon's work.
        // SANITIZED AT ADOPTION, which is location `:850`. `sanitizeStopReason` had no
        // production caller outside the module declaring it: the two shipped parsers bound
        // their own word and every host contract implementation did not, so the vendor's raw
        // text reached guard metadata unbounded and unstripped.
        metadata: { disposition, stopReason: fragment.data },
      })
      if (!run.committed) {
        run.preflightError = 'output_stop_unexpected'
        return 'refuse'
      }
      try {
        await run.writer.writeErrorEvent('output_stop_unexpected')
      } catch {
        /* socket already gone */
      }
    }

    // `endPump` AND NOT `noteReason`, which is a DIVERGENCE from the analysis and the reason
    // is the invariant's own sentence. C6 counts four sites outside the pump and this is one of
    // them; there are three, because a stop frame that aborts IS an exit from the pump and
    // "leaving it cancels the provider call" is what the invariant says. The analysis also calls
    // this exit one of the two that are correct only by accident, and the accident is exactly
    // that a provider which has just sent its stop frame was about to end anyway. Removing the
    // accident means cancelling here like every other exit.
    run.endPump(reason)
    return 'abort'
  }

  /**
   * Write the one-shot preamble frame, at most once, after the headers have
   * committed. Returns false only when the socket broke, which the caller treats
   * as the disconnect it is.
   *
   * `preamblePending` is cleared BEFORE the write rather than after. A write that
   * throws has still consumed its one attempt: retrying it on the next fragment
   * would mean a dying socket producing one failed provenance write per fragment
   * for the rest of the stream.
   *
   * The byte bound applies here too, so no path in this class writes an unbounded
   * frame. An over-bound preamble is a library bug (its builder bounds it well
   * under the cap), and the right cost of a library bug is the provenance frame,
   * never the answer the caller paid for, so it is dropped rather than aborted.
   */
  async #writePreamble(run: StreamRun): Promise<boolean> {
    if (!run.preamblePending || run.preamble === undefined) return true
    run.preamblePending = false
    if (run.preamble.data.length > AI_FRAGMENT_MAX_CHARS) return true
    try {
      await run.writer.writeFragment(run.preamble)
      return true
    } catch {
      return false
    }
  }

  /**
   * Classify a caught error against the commit point. Pre-commit, it becomes a
   * pre-flight error the caller maps to a status (a fatal typed refusal keeps its own
   * code). Post-commit, a timeout is an abort reason, and any other provider error is
   * an in-band error frame (code only, never an upstream body) then a clean close.
   */
  async #classifyCaught(run: StreamRun, error: unknown): Promise<void> {
    if (!run.committed) {
      run.preflightError = this.#isTimeoutError(error)
        ? 'provider_unavailable'
        : classifyProducerError(error)
      run.failureCode = providerHealthCode(run.preflightError)
    } else if (this.#isTimeoutError(error)) {
      // OUTSIDE the pump: `#classifyCaught` runs from `#runStream`'s `catch`, after the pump
      // has already thrown out. There is no call left to cancel.
      run.noteReason('timeout')
      // Deliberately no `failureCode` here. A deadline that fires AFTER fragments were
      // flowing usually means the answer was long, not that the provider is sick, and
      // #observe reads the pre-first-fragment case off `reason` instead.
    } else {
      run.noteReason('provider_error')
      const code = error instanceof AIException ? error.aiCode : 'provider_error'
      // An untyped throw mid-stream goes to the one classifier. It used to map to a provider
      // outage by a literal written here, which is right for an ECONNRESET and wrong for the two
      // kinds that reach this arm looking identical: an abort is nobody failing and a pin refusal
      // is a config fault, and counting either toward the breaker opens a circuit every tenant on
      // the key streams through.
      run.failureCode = providerHealthCode(
        error instanceof AIException ? error.aiCode : classifyThrownEgressFailure(error).code
      )
      try {
        await run.writer.writeErrorEvent(code)
      } catch {
        /* socket already gone */
      }
    }
  }

  /**
   * The fail-open teardown: stop the heartbeat, settle the used tokens and release
   * the remainder, and dispose the writer and disconnect wiring. A transient Redis
   * blip on settle or release must never throw out of here, so
   * every step swallows, and release runs exactly once.
   */
  async #settleAndRelease(run: StreamRun): Promise<void> {
    if (run.heartbeat) clearInterval(run.heartbeat)
    try {
      await settleTokens(
        this.#quota,
        run.tenantId,
        run.reservation,
        run.pipeline.cumulative,
        (tenantId, name, value) => this.#metric(tenantId, name, value)
      )
    } catch {
      /* fail-open */
    }
    try {
      await this.#quota.release(run.reservation)
    } catch {
      /* fail-open */
    }
    // The currency hold settles and releases on exactly the same terms as the token hold:
    // both are reconciled from what the call actually produced, and both give the
    // remainder back. Releasing the money after the tokens (the mirror of the reserve
    // order) keeps the two rails symmetric, which is the only way the invariant "a
    // released token hold implies a released cost hold" stays readable.
    if (run.cost) {
      await this.#settleCost(run)
      // Emitted here rather than in `#emitOutcomeMetrics` because this is the last point
      // the settled figure exists: it is a property of the hold, not of the StreamResult,
      // and widening the result union to carry money would put a second copy of the number
      // somewhere it could disagree with the rail.
      if (run.cost.settledMicros > 0) {
        this.#metric(run.tenantId, AI_COST_MICROS_METRIC, run.cost.settledMicros)
      }
      await this.#releaseCost(run.tenantId, run.cost)
    }
    run.writer.dispose()
    run.disconnect.dispose()
  }
}

/**
 * Map a breaker rejection onto a pre-flight error, which is C5's half of `#preflight`.
 *
 * Two arms, and they are two different facts about the same request. An OPEN breaker means
 * sol decided this tenant's plane has been failing and refused before touching it, which is
 * the mechanism working. Anything else means the breaker ITSELF could not answer, and since
 * a pre-flight gate that cannot answer must fail closed, the request is refused under the
 * code this package already uses for a gate dependency that did not reply.
 *
 * ## IT MATCHES A LITERAL AND THAT IS SOL'S GAP, recorded rather than repaired here
 *
 * The open rejection carries `code: 'EOPENBREAKER'`, set in
 * `adapters/breaker_opossum.ts`'s `openRejection`, and that spelling is NOT a member of
 * `SOL_ERROR_CODES`: every other code sol raises is `E_SOMETHING`, so there is no declared
 * name to import and `classifyReserveError` next door can read `SOL_ERROR.*` while this one
 * cannot. `check-error-codes.mjs`'s stray rule is keyed on `/^E_/`, so the literal is
 * invisible to it, which is why this compiles rather than being refused. Changing the thrown
 * code is a behaviour change for every sol consumer and is not this rail's, so the literal
 * is pinned here with the reason beside it.
 */
function classifyBreakerError(error: unknown): StreamPreflightError {
  // sol's breaker open rejection. See the docblock: the spelling predates SOL_ERROR_CODES.
  if ((error as { code?: string } | null)?.code === 'EOPENBREAKER') return 'tenant_circuit_open'
  // The breaker could not decide. Fail closed, because a gate that cannot answer is a gate
  // that has not admitted anything, and name the gate rather than the provider.
  return 'rate_limit_unavailable'
}

/** Map a reserve failure onto a pre-flight error by its stable exception code. */
function classifyReserveError(error: unknown): StreamPreflightError {
  const code = (error as { code?: string } | null)?.code
  // `SOL_ERROR` AND NOT THE LITERALS THIS LINE USED TO SPELL. `check-error-codes.mjs` rule 3
  // refuses a code spelt where it is not declared, and `12-contracts.md`'s CTR-07 names THESE
  // LINES as the measurement it was written from. The kernel's `error_codes.ts` published only the
  // array and the type, so until the AI carry there was no name to import: for
  // `E_DEPENDENCY_UNAVAILABLE` there still was not one, because the class that declares it is
  // unpublished. That module now publishes the vocabulary by name, derived from the same array.
  if (code === SOL_ERROR.TENANT_QUOTA_EXCEEDED) return 'over_budget'
  if (code === SOL_ERROR.DEPENDENCY_UNAVAILABLE) return 'rate_limit_unavailable'
  // An unexpected reserve failure fails closed (the reservation backend is the
  // budget gate); a 503-class error is the safe pre-flight answer.
  return 'rate_limit_unavailable'
}

/**
 * Map a pre-first-byte provider failure onto a pre-flight error. A typed
 * AIException keeps its own code (and thus its pinned status and retryability);
 * an untyped failure is a provider outage (retryable 503). Preserving the code
 * is load-bearing: a fatal refusal (model allow-list -> provider_not_allowed
 * 403, BYOK-endpoint block -> byok_endpoint_blocked 400) must not surface as a
 * retryable 503, or a client retry loop hammers a permanently-denied model or
 * endpoint.
 */
function classifyProducerError(error: unknown): StreamPreflightError {
  // The third copy of the same literal, and the one a reader would least expect to be a
  // classification: this function is NAMED for classifying and did it with a default.
  return error instanceof AIException ? error.aiCode : classifyThrownEgressFailure(error).code
}

/** Attribute a post-commit abort to the signal that fired (priority order). */
function attributeAbort(
  liveness: AbortSignal | undefined,
  disconnect: AbortSignal,
  budget: AbortSignal
): StreamAbortReason {
  if (liveness?.aborted) return 'tenant_suspended'
  if (disconnect.aborted) return 'client_disconnect'
  if (budget.aborted) return 'budget'
  return 'timeout' // executeExtension's internal timeout aborted the fn signal
}
