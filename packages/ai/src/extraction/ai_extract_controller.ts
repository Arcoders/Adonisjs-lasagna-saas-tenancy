/**
 * The `/ai/extract` choke point: a document in, a validated object out.
 *
 * This is the operation the last several waves were building toward, and almost
 * nothing here is new machinery. The picture rail admits and prepares the image
 * (A.3/A.4), the one-shot drains the streaming spine rather than adding a second
 * way to call a model (A.4), the schema compiles once and marks which fields have
 * numeric consequence (A.5), the model's own stop reason is read and believed
 * (A.6), the answer is validated and re-asked for a bounded number of times (A.5),
 * and the whole thing runs on the one gate chain every priced operation shares
 * (B.1). What this file adds is the assembly and the four decisions that only an
 * extraction has to make.
 *
 * ## The four
 *
 * **The schema is the host's, named by the request.** A client asking for
 * `{ schema: 'invoice' }` is choosing between declarations this deployment made,
 * not writing one. A client-supplied schema would let a tenant decide the shape of
 * the ask, the size of the answer and the cost of the call, and would have to be
 * compiled on the request path where a deep declaration is a walk somebody else
 * pays for.
 *
 * **The answer is never trimmed.** Every failure is a typed refusal: a model that
 * would not call the tool, an answer that will not validate after the configured
 * re-asks, a number where the schema declared an exact string, a model that stopped
 * for a reason of its own. Partial prose that was going to be parsed into fields is
 * the worst shape a failure can take, because it looks like an answer.
 *
 * **The body is not redacted, and the record of it is field names.** Output DLP
 * leaves an extraction alone unless the host turns `inspectBody` on, because
 * masking the tax id a tenant asked for costs a call and returns nothing usable.
 * The audit row is the other half of that trade: it says which declared fields were
 * answered and it structurally cannot say what they said.
 *
 * **A re-ask is a whole priced call.** So the currency gate holds for every attempt
 * this request is allowed to make, not for one, and the audit row records how many
 * it took. An extraction that quietly cost three times what it looked like is a
 * support ticket nobody can answer.
 */
import type { HttpContext } from '@adonisjs/core/http'
import type AIProviderRegistry from '../egress/ai_provider_registry.js'
import type StreamExtensionService from '../stream/stream_extension.js'
import type TenantLivenessWatcher from '../access/tenant_liveness_watcher.js'
import type AiRateLimiter from '../cost/ai_rate_limiter.js'
import { DISABLED_AI_RATE_LIMITER, providerKeyFingerprint } from '../cost/ai_rate_limiter.js'
import type AiIdempotencyService from '../async/idempotency.js'
import { deepFreeze } from './schema_check.js'
import { WALK_ROOT } from './walk_depth.js'
import type { FragmentGate } from '../stream/fragment_pipeline.js'
import type { HostCallFailure } from '../runtime/host_deadline.js'
import {
  clientScope,
  holdScope,
  type AiEntryLifetime,
  type AiIdempotencyScope,
  type CachedJsonResponse,
} from '../async/idempotency.js'
import type AiPolicyEngine from '../compliance/policy_engine.js'
import { runAiGateChain } from '../access/gate_chain.js'
import {
  enforceChatResidency,
  judgeChatEgress,
  resolveResidencyPosture,
} from '../egress/residency_gate.js'
import {
  actualSpentMicros,
  enforceCostGate,
  nextCallHold,
  resolveModelPriceVerdict,
  type CostPlan,
} from '../cost/cost_gate.js'
import { resolveTaskRequirements, type AdmittedTask } from '../async/task_requirements.js'
import {
  denyProviderNotAllowed,
  isProviderAllowListed,
  providerAllowedModels,
} from '../egress/tenant_provider_selection.js'
import { resolveRerouteConsent } from '../egress/reroute_consent.js'
import { resolveModelCatalog, resolveModelCatalogSettings } from '../egress/model_catalog.js'
import { routeModel } from '../egress/model_router.js'
import { DEFAULT_AI_ROUTE_ORDER } from '../egress/model_router.js'
import type { ProviderCircuitState, ProviderHealthReader } from '../egress/provider_circuit.js'
import { resolveProviderCircuitSettings } from '../egress/provider_circuit.js'
import type { PolicyResolution } from '../compliance/policy_engine.js'
import { resolveExtractSchema } from './extract_registry.js'
import { summarizeExtraction } from './extract_audit.js'
import { collectReferences, resolveReferences, resolveReferenceSettings } from './reference_gate.js'
import {
  hashToolArgs,
  mintToolConfirmation,
  parseToolConfirmationHeader,
  type MintedConfirmation,
  type ToolConfirmationBinding,
} from '../tools/tool_confirmation.js'
import { noteDroppedConfirmations, verifyPresentedConfirmation } from '../tools/tool_gate.js'

/**
 * What `#verifyReview` proves, carried as one value so `#release` cannot be entered
 * without it.
 *
 * Four preconditions were checked in `#release` and three of them became unreachable
 * once T1 made the route a verdict rather than a count. Handing the proofs forward is
 * what lets those refusals be DELETED instead of left standing where nothing can reach
 * them: a verified confirmation exists, so a key existed; a ledger exists, so the
 * release can be recorded; and a principal resolved, so the hold can be addressed.
 */
interface ReviewRelease {
  readonly verified: MintedConfirmation
  readonly ledger: AiActionLedger
  readonly principal: string
  /**
   * The one-way hash of the approver, which the ledger row needs because the `result` it
   * carries is handed back to that person. It travels in this bundle for the same reason
   * everything else here does: `#verifyReview` established it was non-null in order to
   * build the binding at all, so re-testing it inside `#release` would be a refusal for a
   * state this type has already excluded.
   */
  readonly principalHash: PrincipalMac
}
import {
  resolveReviewSettings,
  runReviewRules,
  selectReviewRules,
  type ReviewDemand,
} from './review_gate.js'
import {
  buildDerivationTrace,
  type DerivationOutput,
  type DerivationReference,
  type ReferenceAccount,
} from './derivation_trace.js'
import type { PredicateOutcome } from './field_predicates.js'
import { AI_EXTRACT_REVIEW_NAME_PREFIX } from '../config/constants.js'
import { resolveStreamTimeoutMs } from '../config/stream_timeout.js'
import { AI_MODEL_SUNSET_ANNOUNCED_METRIC } from '../config/constants.js'
import type { EmitMetric } from '../stream/stream_extension.js'
import { httpStatusForAiCode } from '../runtime/ai_exception.js'
import { clampToModelBound } from '../config/model_catalog.js'
import type { HostSeamScope } from '../runtime/host_seam.js'
import { emitAiGuardEvent } from '../guards/ai_guard_audit.js'
import type AiActionLedger from '../tools/action_ledger.js'
import {
  resolvePredicateSettings,
  runFieldPredicates,
  selectPredicates,
} from './field_predicates.js'
import {
  extractWithRepair,
  resolveExtractSettings,
  type ExtractSettings,
  type RepairInstruction,
  type StructuredOutputAttempt,
} from './structured_output.js'
import { oneShotStreamTarget, runOneShot, type OneShotOutcome } from '../stream/one_shot.js'
import {
  admitImageBytes,
  admitPreparedPart,
  admitVisionRequest,
  imageDigest,
  resolveVisionSettings,
  type AdmittedImagePart,
} from '../images/image_gate.js'
import { prepareImage } from '../images/image_prepare.js'
import { throwImageRefusal } from './image_refusal.js'
import { aiImageMetadataMetric } from '../config/constants.js'
import { buildExtractTurns } from './extract_turns.js'
import { mintExtractionHandle, type ExtractionResolution } from './extraction_handle.js'
import { boundedFragmentGate, composeOutputGate } from './output_gate.js'
import { createDlpStats } from './output_dlp.js'
import type { OutputWindowStats } from '../stream/output_window.js'
import type { RedactionStats } from './output_gate.js'
import {
  auditLabelDigest,
  auditPrincipalMac,
  type PrincipalMac,
  noopExtractionAuditSink,
  type AiExtractionAuditEvent,
  type AiExtractionAuditSink,
} from '../audit/audit_seam.js'
import AIException, { type AIErrorCode } from '../runtime/ai_exception.js'
import type { StreamAbortReason } from '../stream/stream_extension.js'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'
import type { AiConfig } from '../config/define_config.js'
import type { CompiledExtractSchema } from './extract_schema.js'
import type {
  AIContentPart,
  AIImagePart,
  AIMessage,
  AIProviderContract,
  AIStreamRequest,
} from '../config/ai_provider_contract.js'
import {
  AI_REVIEW_HOLD_TTL_MS,
  AI_TOKENS_QUOTA,
  DEFAULT_AI_MAX_PROMPT_CHARS,
  DEFAULT_AI_MAX_TOKENS,
  MAX_AI_TASK_NAME_CHARS,
} from '../config/constants.js'
import { callerModelRejection } from '../audit/caller_bounds.js'

/**
 * An upload: decoded, its format proved by its bytes, not yet prepared and not yet bounded.
 *
 * RENAMED FROM `AdmittedImage` BY M1, in the same change that introduces `AdmittedImagePart`.
 * Two types one letter apart meaning "admitted at the front door" and "admitted for good" is how
 * the next reader reintroduces this rail's defect, which is the document's own reason for
 * asking.
 */
interface UploadedImage {
  readonly bytes: Uint8Array
  readonly mediaType: string
}

/** The extract request body. Everything else is ignored. */
interface ExtractBody {
  /** Names one of `config.ai.extract.schemas`. */
  schema: string
  /** The document as text. At least one of `text` or `images` is required. */
  text?: string | undefined
  /** The document as pictures, already decoded and format-proved. */
  images: readonly UploadedImage[]
  model?: string | undefined
  maxTokens?: number | undefined
  /**
   * What this request is FOR, named from `config.ai.models.tasks`. Carried raw and
   * unvalidated: whether the name is one this deployment declared is the router's
   * question, and answering it here would need the models block in the parser.
   */
  task?: string | undefined
}

/**
 * The parsed ask: the body and the compiled schema it named.
 *
 * Two fields rather than one because the body is the CLIENT'S vocabulary and the
 * schema is the host's. Keeping them apart is what lets the operation-descriptor
 * guard read `ExtractBody` and demand that every client-supplied field of it reach
 * the idempotency MAC, without a host-resolved object confusing that question.
 */
interface ExtractAsk {
  readonly body: ExtractBody
  readonly schema: CompiledExtractSchema
}

/**
 * A request's running spend, mutable on purpose.
 *
 * The one thing on this request that must be readable from a `catch`, so it is the one
 * thing that is not a return value. Every other figure the audit row carries describes
 * what was decided, and a decision that threw was not made; tokens and attempts
 * describe what was CONSUMED, and consumption is not undone by the throw that follows
 * it.
 *
 * `tokens` is what the provider reported across every completed call. `attempts` is
 * how many calls were started, including the one that failed.
 *
 * `micros` is what the spine REPORTED it settled, summed across attempts, and it is
 * reported rather than re-derived here for a reason worth stating, because two
 * successive attempts to derive it were both wrong.
 *
 * Deriving it from `attempts` over-reported: an attempt is counted before the spine is
 * consulted, so an open circuit audited a fixed fee for a call that never left. Adding
 * a `dialed` counter keyed on `outcome !== 'failed_preflight'` then under-reported,
 * because that tag names TWO situations — refused before any byte, and dialed then
 * failed before the first fragment — and the second has already been charged by
 * `#settleAndRelease`. Metering the cumulative tokens here was wrong a third way: the
 * per-request fee is charged once per CALL, so folding it once across a repair loop
 * loses the fee of every re-ask.
 *
 * The spine is the only thing that knows, so it is now the thing that says. Summed,
 * because each attempt holds and settles its own reservation in turn.
 */
interface ExtractSpendMeter {
  tokens: number
  attempts: number
  micros: number
  /**
   * Whether a row has already told the trail what this request spent.
   *
   * `actual_cost_micros` is a COUNTED-ONCE quantity, which is why `#release` and
   * `#replay` hard-code 0 with the reason written at the line. Tokens are not: they are
   * restated across rows on purpose, so an auditor can see how big each row's call was.
   *
   * The latch exists because a settling row and a failure row can both be written for
   * one request. That pairing became reachable when the `held_for_review` append moved
   * above the challenge write: the append lands, the challenge write throws, and the
   * gate chain's `auditFailure` reports the same meter again. Two rows, one extraction,
   * the same non-zero figure, and no correlation column to tell an operator they are one
   * request. Summing the column then bills the tenant twice for the same call.
   */
  costReported: boolean
}

/**
 * The rows that ACCOUNT for this request's spend, as opposed to the ones that restate it
 * as zero. Named rather than inlined so a new outcome has to be classified deliberately.
 */
const SETTLING_OUTCOMES: ReadonlySet<AiExtractionAuditEvent['outcome']> = new Set([
  'completed',
  'held_for_review',
])

/**
 * What a FAILURE row may claim this request spent.
 *
 * Zero once a settling row has taken it, and zero rather than null because the two mean
 * different things here and both are read: null is "no governor was ever pricing this",
 * zero is "priced, and this row accounts for none of it". That is the same distinction
 * `#release` and `#replay` encode by hand, applied at the one place that could not know
 * whether it was first.
 */
function unreportedCostMicros(
  plan: Pick<CostPlan, 'meter' | 'worstCaseMicros'> | null,
  spend: ExtractSpendMeter
): number | null {
  if (plan === null) return null
  return spend.costReported ? 0 : spend.micros
}

/** What `select` resolved: the provider this call runs against, and the model it names. */
interface ExtractSelection {
  readonly provider: AIProviderContract
  readonly model: string
  /**
   * The output ceiling the chosen catalog row declared, carried out of `#route`.
   *
   * W7. It rides the chain from `select` to `cost`, which is the shape the chain exists for:
   * the routing decision knows the bound and the pricing stage is what has to apply it, and
   * before this the two could not talk because the entry was dropped in between.
   */
  readonly maxOutputTokens: number | undefined
}

/** What `cost` resolved: the pictures as they will be sent, and the price of sending them. */
interface ExtractPlan {
  readonly images: readonly AdmittedImagePart[]
  readonly cost: CostPlan | null
}

/**
 * What one emission site of the attribution row knows on its own. Everything else
 * comes from the request's captured state; see the builder in `extract`.
 */
type AiExtractionAuditPart = Pick<
  AiExtractionAuditEvent,
  'tenantId' | 'outcome' | 'reason' | 'tokens' | 'fieldsAnswered' | 'idempotentReplay'
> &
  Partial<AiExtractionAuditEvent>

export interface AiExtractControllerDeps {
  stream: StreamExtensionService
  registry: AIProviderRegistry
  idempotency: AiIdempotencyService
  liveness: TenantLivenessWatcher
  config: AiConfig | undefined
  /**
   * Per-tenant integer metrics, satisfied by the kernel's `MetricsService.emitMetric`.
   *
   * W8 added the first reader on this rail: a routed request landing on a model whose announced
   * end has not arrived yet is the one fact `effectiveStatus` hides, and it is counted rather than
   * guarded because a guard would fire for the whole window.
   */
  emitMetric?: EmitMetric
  /** The per-key request rate limiter. Default: a disabled limiter. */
  rateLimiter?: AiRateLimiter
  /** The attribution seam. Default: the no-op sink. */
  audit?: AiExtractionAuditSink | undefined
  /** The regulatory-policy engine. Absent leaves the egress ungoverned, as before. */
  policyEngine?: AiPolicyEngine | undefined
  /**
   * The breaker's read-only view, for the router's health filter. Absent leaves that
   * filter inert, which is what it means for a deployment that never routes: without
   * a catalog there is one model and nothing to prefer it over, and the egress path
   * still holds the real circuit and still refuses.
   */
  circuit?: ProviderHealthReader | undefined
  /**
   * The MAC key a held extraction's confirmation is minted and verified under. Its own
   * HKDF domain, separate from the action-tool one, so neither family of token can ever
   * be spent on the other. ABSENT MEANS NO REVIEW CAN BE HELD, which is why a review
   * rule that fires without it refuses rather than shipping the answer.
   */
  confirmationMacKey?: Buffer | undefined
  /**
   * The MAC key the extraction handle is signed with. Absent ⇒ the answer carries
   * no `resolution` block and the correction loop is simply off for this
   * deployment, which is the honest reading of "no APP_KEY to sign with": a handle
   * nobody can verify is worse than no handle, because a correction filed against
   * an unverifiable one still lands in the metric.
   */
  handleMacKey?: Buffer | undefined
  /**
   * The durable record that an approval was given and spent. Absent, an answer cannot
   * be held: a control whose whole purpose is to be shown to an auditor is not one to
   * run without its evidence.
   */
  actionLedger?: AiActionLedger | undefined
}

/**
 * The extraction controller. Instantiated per request (stateless); the order its
 * gates run in belongs to {@link runAiGateChain}, not to this file.
 */
export default class AiExtractController {
  constructor(private readonly deps: AiExtractControllerDeps) {}

  async extract(ctx: HttpContext): Promise<void> {
    const ai = this.deps.config
    const principal = resolvePrincipal(ctx, ai)
    const settings = resolveExtractSettings(ai?.extract)
    // Tokens for a HELD extraction, on their own header. Deliberately not the one the
    // chat path uses, and THE REASON THIS COMMENT GAVE IS NO LONGER THE REASON: it said
    // that "presented but unmatched" is a refusal rather than a fresh challenge, so one
    // stray header would lock a client out of ever being offered a review. T1 removed that
    // refusal, so a stray tool token here is simply a token that authorizes nothing. What
    // survives is the domain argument, which is the better one anyway: a review approval
    // and a tool approval are different authorizations over different bindings, and one
    // header carrying both would make a client's accumulated tool tokens compete with its
    // review token for the same live budget.
    //
    // T9: the counts are noted where the tenant is known, which is the `replay` stage
    // below, because a guard event with no tenant is dropped by the anomaly watcher.
    const presented = parseToolConfirmationHeader(ctx.request.header('x-ai-extract-confirmation'))
    // The attempts this request is allowed to make, and therefore the number of whole
    // priced calls the currency gate has to hold for.
    const totalAttempts = 1 + settings.maxRepairAttempts

    // Captured for the attribution rows, which can fire before any of them is known.
    // Null on such a row is the truth: nothing was asked for, because nothing was read.
    let schema: CompiledExtractSchema | undefined
    let requestedModel: string | null = null
    let providerName: string | null = null
    let costPlan: CostPlan | null = null
    // What this request has actually spent by the time anything reads it.
    //
    // A MUTABLE METER rather than a pair of bindings assigned from `#extract`'s return,
    // and the difference is the whole point. Hoisting the bindings was the first
    // attempt at this and it did not work: the assignment sat immediately after
    // `await this.#extract(...)`, so it only ran when `#extract` RETURNED, while every
    // refusal it was written for throws from INSIDE it. A blocked cross-field rule, an
    // identifier that resolves to nothing, a review rule that could not decide, the
    // repair loop exhausted after three paid calls, an abort after the first token:
    // all of them skipped the assignment and audited as zero tokens over zero
    // attempts, for answers somebody had already paid for. The one spec that proved
    // the fix worked happened to use a review rule, the single gate that runs after
    // the assignment, so it was green on the only case that was never broken.
    //
    // Written at the moment the spend happens, it survives any throw, and there is
    // exactly one holder of the number so there is nothing left to drift.
    const spend: ExtractSpendMeter = { tokens: 0, attempts: 0, micros: 0, costReported: false }

    /**
     * One attribution row, with everything this request has learned so far already
     * on it. Written as a builder because the same row is emitted from four places
     * that know different amounts, and threading ten fields through each of them is
     * how one of them ends up omitting the one that mattered.
     *
     * It is also where the spend is claimed. Every row this request writes is built
     * here, so this is the one place that cannot be forgotten by a row site added later
     * — and the alternative, marking it at each append, is exactly the "four places that
     * know different amounts" this builder exists to stop. Claiming at BUILD rather than
     * after the append is safe because the writer's only failure is `audit_write_failed`,
     * and `auditFailure` writes nothing at all for that code.
     */
    const auditEvent = (partial: AiExtractionAuditPart): AiExtractionAuditEvent => {
      if (SETTLING_OUTCOMES.has(partial.outcome)) spend.costReported = true
      return {
        // The tenant comes off `partial`, which is the one thing every caller of this builder
        // knows: a tenant-scoped MAC cannot be derived once at the top of the request any more,
        // and deriving it here keeps the four row sites on one expression.
        principalHash: auditPrincipalMac(partial.tenantId, principal),
        provider: providerName,
        model: requestedModel,
        // NOT a MAC, deliberately: the schema name is the host's own vocabulary, so a keyed
        // per-tenant digest of it buys nothing and costs the only property the field has, that
        // two rows naming one schema carry one value.
        schemaHash: schema ? auditLabelDigest(schema.name) : null,
        attempts: spend.attempts,
        fieldsDeclared: schema ? summarizeExtraction(schema, undefined).length : 0,
        occurredAt: new Date().toISOString(),
        modelVersion: null,
        latencyMs: null,
        estimatedCostMicros: costPlan?.worstCaseMicros ?? null,
        actualCostMicros: null,
        // Null unless a row has an account to give. An intent row is written before the
        // model runs and a replay performs no derivation of its own, so both say null
        // rather than inventing one.
        derivation: null,
        ...partial,
      }
    }

    await runAiGateChain<null, ExtractAsk, ExtractSelection, ExtractPlan>({
      op: 'extract',
      ctx,
      config: ai,
      policyEngine: this.deps.policyEngine,
      liveness: this.deps.liveness,
      stages: {
        // Membership is the only gate an extraction has. It writes nothing to the
        // index and reads nothing from it, so there is no second permission to ask
        // about: the document arrives in the request.
        authorize: null,
        validate: ({ tenant }) => {
          const body = parseExtractBody(ctx.request.body(), ai, tenant.id)
          const compiled = resolveExtractSchema(ai?.extract, body.schema)
          schema = compiled
          requestedModel = body.model ?? null
          return { body, schema: compiled }
        },
        // Two different things share this stage, and only one of them is a cache. A
        // request carrying a confirmation is collecting an answer that already exists,
        // so it is served here for the same reason a replay is: no selection, no
        // pricing, no provider. It also suppresses the cache entirely, which is the
        // livelock the chat path already paid for.
        // T1: THE ROUTE IS THE VERDICT AND NOT THE COUNT. This read
        // `confirmations.length > 0`, so a request carrying one spent review token was
        // sent down the release path and refused there, which killed the READ path
        // rather than a mutation: the same stale token that only delays a tool call
        // made an extraction impossible. A token that authorizes nothing now means the
        // same thing as no token, which is what this package's own header docblock
        // already promised, and the only way into `#release` is holding the verified
        // value.
        replay: ({ tenant, body }) => {
          const release = this.#verifyReview(
            tenant,
            body,
            principal,
            auditPrincipalMac(tenant.id, principal),
            noteDroppedConfirmations(presented, tenant.id)
          )
          return release === null
            ? this.#replay(ctx, tenant.id, body.body, principal, auditEvent)
            : this.#release(ctx, tenant, body.schema, body.body, release, auditEvent)
        },
        select: async ({ scope, tenant, policy, body }) => {
          const routed = await this.#route(scope, tenant, policy, body.body)
          const provider = routed.provider
          providerName = provider.name
          const model = routed.model
          requestedModel = model

          // Whether this model may be sent a picture at all, decided on the CHOICE
          // and before it is priced or dialed. Three declarations have to agree: the
          // rail is on, the adapter can serialize an image, and this model is
          // declared able to read one. The third comes from the catalog when there
          // is one and from `config.ai.vision.models` when there is not, which is
          // why declaring both aborts the boot. A request carrying pictures against
          // a model this host has not declared is a 403, never a quiet flattening to
          // text, because an invented reading is worse than a refusal.
          const verdict = admitVisionRequest({
            imageCount: body.body.images.length,
            provider: provider.name,
            providerVision: provider.capabilities.vision,
            model,
            settings: resolveVisionSettings(ai?.vision),
            ...(routed.modelCanSee !== undefined ? { modelCanSee: routed.modelCanSee } : {}),
          })
          if (!verdict.ok) {
            throw new AIException(
              'provider_not_allowed',
              `this model cannot be sent images: ${verdict.detail}`
            )
          }
          return { provider, model, maxOutputTokens: routed.maxOutputTokens }
        },
        residency: ({ scope, tenant, policy, selection }) =>
          enforceChatResidency(scope, tenant, selection.provider.name, ai, policy, selection.model),
        rateLimit: ({ tenant, selection }) =>
          (this.deps.rateLimiter ?? DISABLED_AI_RATE_LIMITER).check({
            op: 'extract',
            tenantId: tenant.id,
            fingerprint: providerKeyFingerprint(selection.provider),
          }),
        // Preparing the pictures lives here rather than in `validate` for two
        // reasons that point the same way: a preparer runs under the request's abort
        // signal, which only exists from the liveness handle onward, and pricing
        // needs the geometry that PREPARATION decides. A resized image is a
        // different number of tokens from the one that was uploaded, so measuring
        // the upload would price a call that never happened.
        cost: async ({ tenant, body, selection, signal }) => {
          const images = await this.#prepareImages(body.body.images, tenant.id, signal)
          costPlan = await enforceCostGate(
            {
              tenant,
              provider: selection.provider.name,
              model: selection.model,
              promptChars: assembledChars(body, ai),
              // The signal this stage was handed, which is the one the comment above explains
              // only exists from the liveness handle onward.
              signal,
              // M1. The branded parts travel as they are. The `map` that used to stand here
              // rebuilt a bare `{ width, height }`, which was the whole hole on the price side: a
              // geometry nothing had bounded priced exactly as well as one that had.
              images,
              // One attempt's output cap, and the attempt COUNT beside it. The two
              // together are the aggregate; multiplying the output cap by the count
              // was not, and that is the whole of the bug this replaced. Each attempt
              // settles its own `meter()`, which folds the request fee and the entire
              // input charge in again every time, so a request allowed four attempts
              // can commit four fees and four input charges while an output-scaled
              // estimate had reserved one of each.
              // W7: the deployment ceiling, then the chosen model’s own. The clamp can only
              // lower, and until now nothing read the row’s bound at all: it was documented,
              // validated at admission as a positive integer, carried on the admitted row and
              // consumed by nobody, so an extraction routed to a 4k model under a 32k ask
              // reserved and dialled for 32k, once per attempt.
              maxOutputTokens: clampToModelBound(
                resolveWorstCase(body.body.maxTokens, ai),
                selection.maxOutputTokens
              ),
              calls: totalAttempts,
            },
            ai
          )
          return { images, cost: costPlan }
        },
        // The durable intent row, FAIL-CLOSED, before the model is dialed. No intent
        // on disk, no egress: an extraction that died mid-call would otherwise leave
        // spend with no record of what it was for.
        intent: ({ tenant }) =>
          this.#audit().append(
            auditEvent({
              tenantId: tenant.id,
              outcome: 'intent',
              reason: null,
              tokens: 0,
              fieldsAnswered: 0,
              idempotentReplay: false,
            })
          ),
        perform: async (run) => {
          const startedAt = Date.now()
          const outcome = await this.#extract(run.tenant, run.body, run.selection, run.cost, {
            settings,
            signal: run.signal,
            ctx,
            scope: run.scope,
            spend,
          })

          const notes = summarizeExtraction(run.body.schema, outcome.value)
          const answered = notes.filter((note) => note.answered).length
          // Serialized once, for the cache. The client is sent the OBJECT, so the
          // live answer and a replay both reach the wire through one serializer
          // rather than two that are only promised to agree.
          // Additive, and the whole reason a correction can name an extraction. The
          // three model fields are what the router actually resolved, so a hit rate
          // read later is per model rather than per deployment; the handle's tag
          // covers them, so a host cannot file a correction against a model that
          // did not answer. Serialized into the cached body too, so an idempotent
          // replay hands back the SAME handle: the same extraction, corrected once.
          const resolution: ExtractionResolution | undefined = this.deps.handleMacKey
            ? mintExtractionHandle(this.deps.handleMacKey, {
                tenantId: run.tenant.id,
                schemaName: run.body.schema.name,
                provider: run.selection.provider.name,
                model: run.selection.model.length > 0 ? run.selection.model : null,
                modelVersion: outcome.modelVersion ?? null,
              })
            : undefined
          const answer = {
            schema: run.body.schema.name,
            value: outcome.value,
            attempts: spend.attempts,
            ...(resolution ? { resolution } : {}),
          }
          // Everything the gates learned, in host vocabulary. Built once and used by
          // whichever of the two rows this request ends on.
          const derivation = (review: readonly string[]) =>
            buildDerivationTrace({
              fields: notes,
              rules: outcome.rules,
              references: outcome.references,
              review,
              output: outcome.output,
            })
          // The SAME reading the failure row uses. This line kept the derivation that
          // `actualSpentMicros` was extracted to replace, so one commit could declare
          // `Math.min(meter(tokens), worstCase)` wrong and leave it computing the
          // completed and held rows: it re-meters instead of reading what the spine
          // actually settled, and across a repair loop it folds the per-request fee once
          // when the fee is charged per call.
          const costMicros = actualSpentMicros(run.cost.cost, spend)

          // The last gate, and the only one that does not mean something is wrong. If a
          // person has to see this, the answer is held here and the request ends with a
          // challenge instead of an object.
          const review = await this.#review(run.tenant, run.body.schema, outcome.value, run.signal)
          if (review.required) {
            await this.#hold(
              ctx,
              run.tenant,
              run.body.schema,
              run.body.body,
              principal,
              auditPrincipalMac(run.tenant.id, principal),
              JSON.stringify(answer),
              review.demands,
              {
                tokens: spend.tokens,
                fieldsAnswered: answered,
                latencyMs: Date.now() - startedAt,
                modelVersion: outcome.modelVersion ?? null,
                costMicros,
                derivation: derivation(review.demands.map((demand) => demand.rule)),
              },
              auditEvent
            )
            return
          }

          await this.#audit().append(
            auditEvent({
              tenantId: run.tenant.id,
              outcome: 'completed',
              reason: null,
              tokens: spend.tokens,
              fieldsAnswered: answered,
              idempotentReplay: false,
              modelVersion: outcome.modelVersion ?? null,
              latencyMs: Date.now() - startedAt,
              actualCostMicros: costMicros,
              derivation: derivation([]),
            })
          )

          await this.#save(ctx, run.tenant.id, run.body.body, principal, {
            status: 200,
            body: JSON.stringify(answer),
            tokensSettled: spend.tokens,
          })
          ctx.response.status(200).send(answer)
        },
      },
      // R7. One row, as before. See `gate_chain.ts`: the rename is what made the compiler name
      // all four implementations so each was rewritten against the new shape in one change.
      // C5 (D2-I6). The `try/catch` and the `audit_write_failed` short-circuit that used to
      // wrap this body are `runAiGateChain`'s now, which is where the guarantee they protect is
      // published: three copies of a posture means one implementation, and the one that was
      // missing decided whether a refusal survived an audit outage at all. See
      // `attributeFailure`.
      auditFailureFor: async ({ tenant }, _opened, error) => {
        const code = error instanceof AIException ? error.aiCode : null
        await this.#audit().append(
          auditEvent({
            tenantId: tenant.id,
            outcome: 'failed_preflight',
            reason: code ?? 'error',
            tokens: spend.tokens,
            fieldsAnswered: 0,
            idempotentReplay: false,
            // What was really spent, which is zero for the refusals that happen before
            // the model is dialed and is NOT zero for the ones that judge the answer.
            // Zero rather than null when the governor is configured, because null
            // would read as "never metered" rather than "metered at nothing".
            //
            // The rule lives in `actualSpentMicros`, with the reason it is keyed on
            // ATTEMPTS rather than tokens. In short: `meter(0)` is not zero, so the
            // sentence above was claiming a property nothing implemented.
            actualCostMicros: unreportedCostMicros(costPlan, spend),
          })
        )
      },
    })
  }

  /**
   * Which provider and model this call runs against.
   *
   * Two paths, and the split is the whole compatibility story. A deployment with no
   * `config.ai.models` gets exactly what it got before the router existed: the
   * tenant's provider from the allow-list, and the model the request named or that
   * provider's default. Nothing about that path changed, which is what lets the
   * router ship without every existing deployment's extractions becoming 422s on
   * the morning of the upgrade.
   *
   * A deployment WITH a catalog gets the router: its task is resolved, its catalog
   * is read and believed only after validation, and the four filters run. What
   * comes back is a model the host declared, or a refusal naming which of those
   * steps could not be satisfied.
   */
  async #route(
    scope: HostSeamScope,
    tenant: TenantModelContract,
    policy: PolicyResolution | undefined,
    body: ExtractBody
  ): Promise<{
    readonly provider: AIProviderContract
    readonly model: string
    /** Whether the catalog answered the vision question, and what it said. */
    readonly modelCanSee: boolean | undefined
    /**
     * The output ceiling the chosen catalog row declared, or undefined when there is no row.
     *
     * W7. `RouteChoice` carried the whole entry and this method dropped it, so the one field
     * on the row that bounds what a request may cost never left the routing phase. Undefined
     * here means the provider came from the registry because the deployment declares no
     * catalog, so there is no declared bound and nothing is invented.
     */
    readonly maxOutputTokens: number | undefined
    /**
     * What this request is for, as the resolver admitted it.
     *
     * X7(c). The field is here to be REQUIRED rather than to be read: the branded type has
     * one producer, so a branch of this method that skips the resolver has nothing to put
     * in it and does not compile. See {@link AdmittedTask}.
     */
    readonly task: AdmittedTask
  }> {
    const ai = this.deps.config
    const models = ai?.models

    // WHAT THIS REQUEST IS FOR, AND IT IS RESOLVED BEFORE THE CATALOG QUESTION NOW, which
    // is X7(c). A malformed or undeclared name is `invalid_request` rather than a route to
    // the general default: a request that asked for something specific and quietly got the
    // general answer comes back looking like an answer, and a typo in a client's task name
    // is the likeliest way that happens.
    //
    // IT USED TO SIT BELOW THE NO-CATALOG RETURN, so on a deployment that declares no
    // catalog none of that ran. `task: "invoice_extraction"` was read off the wire,
    // validated by nobody, and answered by whatever `registry.forTenant` handed back: the
    // silent substitution this module's own docblock argues against, on the one path that
    // skipped it. Passing `models` through means a no-catalog deployment refuses a declared
    // task by the resolver's own rules and still admits the operation default for a request
    // that declared none, so the ordinary no-catalog request is untouched.
    const task = resolveTaskRequirements({ declared: body.task, op: 'extract', models })
    if (!task.ok) throw new AIException('invalid_request', task.detail)

    if (models === undefined) {
      const provider = this.deps.registry.forTenant(tenant, ai)
      return {
        provider,
        model: body.model ?? provider.defaultModel ?? '',
        modelCanSee: undefined,
        maxOutputTokens: undefined,
        task: task.requirements,
      }
    }

    // The catalog read happens here, before the liveness handle exists, so its only
    // cancellation is its own deadline. That is a stated limit rather than an
    // oversight: `select` runs before `liveness` because residency has to judge a
    // choice and there is nothing to judge until one is made, and moving the handle
    // earlier would mean holding it across a host call that has its own bound
    // anyway. The bound is what keeps it honest (2s by default, 30s ceiling).
    // ONE signal for the whole routing phase, and since W4 it is the REQUEST'S, for the reason
    // the chat controller states where it does the same: the fresh controller it used to be could
    // never fire, so the catalog seam's documented disconnect was false for both of its callers.
    const routingSignal = scope.signal
    const catalog = await resolveModelCatalog({
      tenant,
      models,
      settings: resolveModelCatalogSettings(models),
      signal: routingSignal,
    })
    if (!catalog.ok) {
      // The two reject groups never merge. A resolver that did not answer is a page
      // for whoever owns that database and fixes itself; a catalog that answered with
      // something unreadable is a page for whoever edited the file and does not.
      const unavailable = catalog.reason.startsWith('resolver_')
      throw new AIException(
        unavailable ? 'model_catalog_unavailable' : 'model_catalog_invalid',
        `the model catalog could not be used: ${catalog.detail}`
      )
    }

    // Resolved once for the whole catalog. Asking the host resolver per candidate
    // would fan one request out across somebody's database, and worse, would let two
    // candidates in one request be judged against two different answers. A broken
    // resolver still refuses the whole request in here, fail-closed, exactly as it
    // does at the residency stage.
    const posture = await resolveResidencyPosture(scope, tenant, ai)

    const outcome = await routeModel({
      models: catalog.models,
      request: {
        tenantId: tenant.id,
        requirements: task.requirements,
        named: body.model,
        imageMediaTypes: body.images.map((image) => image.mediaType),
        order: models.route?.order ?? DEFAULT_AI_ROUTE_ORDER,
      },
      seams: {
        isProviderRegistered: (name) => this.deps.registry.has(name),
        // Registration is not permission. The built-in providers are registered FROM
        // the allow-list so for them the two agree, but a host that registers a
        // custom or BYOK adapter of its own registers it directly, and before this
        // seam existed a catalog row naming that provider was enough to have a
        // tenant's document sent to it. Chat refused exactly this; extraction did not.
        isProviderAllowed: (name) => isProviderAllowListed(name, ai),
        allowedModels: (name) => providerAllowedModels(name, ai),
        egressPermitted: (name, model) =>
          judgeChatEgress(posture, ai, policy, name, model) === undefined,
        circuitState: (name) => this.#circuitState(name),
        // Passed as the thunk it is, so an extraction that routes to a healthy
        // preferred provider (which is every extraction on a normal day) never
        // calls the host's consent resolver at all.
        // Resolved from the config rather than read off `deps.circuit`, which is
        // deliberately the read-only health seam and has no settings to read. Same
        // pure function the container's circuit was built with, on the same config
        // block, so the two cannot say different things.
        rerouteAllowed: () =>
          resolveRerouteConsent({
            tenant,
            settings: resolveProviderCircuitSettings(ai?.providerCircuit),
          }),
        ...(ai?.cost !== undefined
          ? {
              priceVerdict: (name, model) =>
                resolveModelPriceVerdict(tenant, { provider: name, model }, ai, routingSignal),
            }
          : {}),
      },
    })

    if (!outcome.ok) {
      // The allow-list refusal goes through the one site that owns it, so this path
      // emits the same guard with the same metadata as the tenant selection chat
      // goes through, and an operator watching `guard.ai_provider_allowlist` sees
      // both surfaces on one counter.
      if (outcome.reason === 'provider_not_allowed' && outcome.provider !== undefined) {
        denyProviderNotAllowed(tenant, outcome.provider)
      }
      throw new AIException(
        outcome.reason === 'retired' ? 'model_retired' : 'model_not_available',
        outcome.detail
      )
    }

    // A model whose end has been announced and whose date has arrived still runs, and
    // the router has already said so on `guard.ai_model_deprecated`.
    const provider = this.deps.registry.get(outcome.choice.entry.provider)
    if (!provider) {
      // Unreachable through the router, which filters an unregistered provider out
      // of both the eligible set and the fallback. Kept because the alternative to a
      // named refusal here is a non-null assertion, and this file would rather say
      // what it assumed.
      throw new AIException(
        'provider_unavailable',
        `the catalog routes to provider "${outcome.choice.entry.provider}", which is not registered`
      )
    }
    // W8, for the reason the chat controller states where it does the same. Extraction routes
    // through the catalog on its ORDINARY path, so this is where the window is most often seen.
    if (outcome.choice.sunsetOn !== undefined) {
      try {
        this.deps.emitMetric?.(tenant.id, AI_MODEL_SUNSET_ANNOUNCED_METRIC, 1)
      } catch {
        /* metrics are best-effort */
      }
    }
    return {
      provider,
      model: outcome.choice.entry.id,
      // The catalog answered it: the capability filter refused every entry without
      // `vision` before this point, so a chosen entry either has it or the request
      // carried no pictures at all.
      modelCanSee: true,
      // X7(c). Carried out so the field has one producer per branch and the resolver cannot
      // be skipped by either of them.
      task: task.requirements,
      // W7: carried out rather than dropped. Extraction routes through the catalog on its
      // ORDINARY path, not only on a re-route, so this is where the clamp earns most of what
      // it is worth.
      maxOutputTokens: outcome.choice.entry.maxOutputTokens,
    }
  }

  /**
   * Ask, validate, and ask again a bounded number of times.
   *
   * The loop is `extractWithRepair`'s; what happens on each turn is here, and the
   * one decision worth naming is which failures are re-askable. A model that
   * declined, or stopped for a reason nobody recognizes, is NOT: re-asking buys the
   * same refusal at full price, so it throws `output_stop_unexpected` (422, fatal)
   * rather than being filed as a missing tool call and spending every attempt.
   */
  async #extract(
    tenant: TenantModelContract,
    ask: ExtractAsk,
    selection: ExtractSelection,
    plan: ExtractPlan,
    context: {
      readonly settings: ExtractSettings
      readonly signal: AbortSignal
      readonly ctx: HttpContext
      /**
       * The request's host-seam scope, here for ONE reason and it is X7(b)'s: its
       * `signal` is the real client disconnect and `context.signal` is not. That one is
       * the LIVENESS handle, a drain signal for the whole process, which the spine
       * already receives separately and composes. Handing it to the target would file a
       * shutdown as a client hang-up, and handing the target nothing is what shipped.
       */
      readonly scope: HostSeamScope
      /**
       * Where spend is recorded AS IT HAPPENS. Deliberately not returned instead: a
       * returned figure is only readable when this method returns, and most of the
       * ways it ends are throws. See the meter's declaration in `extract` for what
       * that cost.
       */
      readonly spend: ExtractSpendMeter
    }
  ): Promise<{
    readonly value: Record<string, unknown>
    readonly modelVersion: string | undefined
    /** What the cross-field rules did, for the derivation trace. Never a field value. */
    readonly rules: readonly PredicateOutcome[]
    /** Which identifiers were checked and what the host answered. Never their values. */
    readonly references: ReferenceAccount
    /** What every attempt's output gate did, summed. X1's clause (c). */
    readonly output: DerivationOutput
  }> {
    const { settings, signal, ctx, scope, spend } = context
    // What every attempt's output gate did, summed. It starts at a gate that did
    // nothing, which is the truthful reading for a deployment with no detectors and
    // no hook and also for a request that never reached one.
    let gateOutput: DerivationOutput = {
      redactions: 0,
      dlpMatches: {},
      dlpBlocked: false,
      diverged: false,
    }
    const { body, schema } = ask
    const ai = this.deps.config
    const worstCase = resolveWorstCase(body.maxTokens, ai)
    let modelVersion: string | undefined

    const result = await extractWithRepair({
      schema,
      settings,
      signal,
      tenantId: tenant.id,
      call: async ({ repair }): Promise<StructuredOutputAttempt> => {
        // Counted here, at the top, so an attempt that throws before it can return is
        // still an attempt that happened. `extractWithRepair` sets its own counter on
        // the same edge, so the two agree exactly on the path where both are readable.
        spend.attempts += 1
        const request: AIStreamRequest = {
          messages: buildExtractTurns({
            text: body.text,
            prompt: ai?.extract?.prompt,
            schema,
            images: plan.images,
            repair,
          }),
          // The model the SELECTION resolved, never the one the body asked for. They
          // were the same string before the router existed, so sending the body's was
          // harmless then; with a catalog they are not. The router picks an entry, the
          // residency gate judges that entry, the cost gate prices that entry, and
          // sending the client's field here would then have let the provider fall back
          // to its own default and dial a model nobody had gated or priced. Empty is
          // left out rather than sent, because the provider's default is exactly what
          // an empty selection means.
          ...(selection.model.length > 0 ? { model: selection.model } : {}),
          maxTokens: worstCase,
          // The wire schema, never the declared one: `x-exact` is our keyword, and a
          // provider that validates tool schemas strictly rejects what it does not know.
          tools: [
            {
              name: schema.name,
              description: schema.description ?? `Answer with the fields of ${schema.name}`,
              inputSchema: schema.wireSchema,
            },
          ],
          toolChoice: { name: schema.name },
        }

        // ONE GATE PER ATTEMPT, and its bags read after the drain. Per attempt
        // because the window carries a retained tail and a detector's novelty rule
        // is per stream, so sharing one across a repair loop would make the second
        // attempt's first fragment look like a continuation of the first attempt's
        // last. Summed, because what the row records is what this REQUEST's gate
        // did and a request is up to `1 + maxRepairAttempts` streams.
        const { gate, read } = this.#fragmentGate(ctx, tenant)
        const outcome = await runOneShot({
          spine: this.deps.stream,
          maxResponseChars: settings.maxOutputChars,
          // X7(b), AND THIS LINE IS THE WHOLE OF IT. `target` became required with X1
          // and the factory's parameter is required now too, so there is no longer a
          // way to ask for a one-shot target without saying where its disconnect comes
          // from. This deployment says: the request's own latch. Before X7 a client
          // that navigated away mid-extraction stopped the provider call in exactly no
          // deployment, because the only production caller passed nothing and got a
          // signal that could never fire, while the factory's docblock said the wiring
          // was real and deliberate.
          //
          // The SCOPE and not `signal`, which is the liveness handle: the spine already
          // receives that one and composes it, and it is what classifies a drain. Mixing
          // them would report a deploy as a client hang-up. It waited for X2 by fix
          // order, since making the hang-up routine before `caller_aborted` reached the
          // gates would have every departing client paging an operator about their own
          // reference repository being down.
          target: oneShotStreamTarget({ from: 'request', scope }),
          // A BARE YIELD, and the deleted line above it is the invariant. It read
          // `calls.push(fragment.toolCall)`, inside a generator that runs strictly
          // UPSTREAM of every gate: the spine admits only what the producer already
          // yielded, so the value captured here was the provider's and not the one
          // any control could have changed. The answer is minted by the collector
          // from what the gate returned now, which is what makes a host's
          // `redactOutput` hook reach the 200 body, the idempotency entry and the
          // review hold instead of being inert on this path.
          produce: async function* (streamSignal) {
            for await (const fragment of selection.provider.stream(request, streamSignal)) {
              yield fragment
            }
          },
          stream: {
            label: 'ai:extract',
            tenant,
            quota: AI_TOKENS_QUOTA,
            worstCase,
            ...(plan.cost
              ? {
                  cost: {
                    // The whole plan the gate resolved, held by each attempt in turn, and NOT the
                    // aggregate divided by the attempt count. The division would have been wrong
                    // in the direction that hides money: the input side is charged once per CALL
                    // rather than shared across them, so a per-attempt slice under-reserves, and
                    // an under-reserve is what the settle clamps to. Every attempt settles what it
                    // actually spent and gives the rest back, so only one hold is ever live and
                    // the ledger records the real number.
                    plan: plan.cost,
                    // X8, AND THIS IS THE RAIL. The line above hands every attempt the same
                    // plan, which is right: the input side is charged once per CALL rather than
                    // shared, so a per-attempt slice of the aggregate under-reserves. What was
                    // wrong is that the HOLD was that aggregate too. Attempt one held everything
                    // all N calls can commit, settled what it actually spent and gave the rest
                    // back; attempt two then asked for the whole aggregate again against a wallet
                    // short by what attempt one spent, and was refused a request the gate had
                    // already approved for N. A wallet that can afford the request denies its
                    // second attempt.
                    //
                    // `spend.attempts` is incremented at the top of this attempt, so it is this
                    // round's 1-based number, and `nextCallHold` re-estimates what the rounds
                    // from here on can commit rather than subtracting money, which is what makes
                    // it right whether or not `carryPerCall` is set.
                    hold: nextCallHold(plan.cost, spend.attempts),
                  },
                }
              : {}),
            circuitKey: {
              provider: selection.provider.name,
              keyFingerprint: selection.provider.keyFingerprint ?? selection.provider.name,
            },
            // C4. The conditional spread is gone: it asked whether a deadline existed, and
            // on every deployment that had not configured one the answer was no.
            timeoutMs: resolveStreamTimeoutMs(ai?.timeoutMs),
            livenessSignal: signal,
            validateFragment: gate,
          },
        })

        // Before the two throws below, deliberately: a preflight refusal or an abort
        // that already emitted usage fragments spent real tokens, and the row has to
        // say so.
        gateOutput = addGateOutput(gateOutput, read())
        spend.tokens += tokensOf(outcome)
        // What the spine settled for THIS attempt, summed. Not inferred from the
        // outcome tag: see ExtractSpendMeter for the two readings that were wrong.
        spend.micros += outcome.spentMicros ?? 0
        modelVersion = modelVersionOf(outcome) ?? modelVersion

        if (outcome.outcome === 'failed_preflight') {
          throw new AIException(outcome.error, `the extraction was refused: ${outcome.error}`)
        }
        if (outcome.outcome === 'aborted') {
          // Every abort is a failure here, including the model's own. `text` on an
          // abort is partial by definition, and partial prose that was going to become
          // fields is the failure shape that looks most like an answer.
          throw new AIException(
            abortCause(outcome),
            `the extraction did not complete: ${outcome.reason}`
          )
        }

        // FROM THE OUTCOME, which is to say from the gate. `outcome.calls` carries
        // what the collector minted out of the gate's return value; `calls.find(...)`
        // read a local array the producer had filled. The two were the same string
        // for as long as nothing in the gate chain rewrote a payload, which is to
        // say for as long as the masking this package documents did not work.
        const call = outcome.calls.find((candidate) => candidate.name === schema.name)
        if (!call) {
          return {
            kind: 'no_tool_call',
            detail: `the model answered without calling ${schema.name}`,
          }
        }
        return { kind: 'arguments', raw: call.arguments }
      },
    })

    if (!result.ok) {
      throw new AIException(result.code, result.detail)
    }

    // Frozen before any host code sees it, and deeply, because the rules below run
    // against the LIVE object and nothing stopped one from writing to it.
    //
    // A rule is a question, not an edit, and the difference is not cosmetic here. The
    // derivation trace and the answered-field count are computed from this object, and
    // the bytes held for a person and the bytes sent to the client are serialized from
    // it later, so a rule that normalises a field in passing (trimming a total before
    // comparing it, say) makes the account and the answer it claims to describe two
    // snapshots of different objects. A rule that deletes a key ships an answer that no
    // longer satisfies the schema it was validated against, which defeats I13 after the
    // fact, since the validator has already run.
    //
    // Freezing rather than cloning per rule: one pass over a bounded object instead of
    // one copy per rule, and a write becomes a loud TypeError under strict mode rather
    // than a silent divergence. The rule's own failure path then reports it as what it
    // is, a broken deployment rule.
    // The freeze walk's own bound cannot fire through this caller: it shares
    // `deepSanitize`'s counter and ceiling from the same root, so anything the
    // validator just accepted is freezable by construction. The catch is here
    // because "cannot fire" is an argument about today's two paths and not a type,
    // and the cost of being wrong about it is this request arriving at the edge as
    // an untyped 500, which is the failure shape the whole bound exists to replace.
    try {
      deepFreeze(result.value, WALK_ROOT)
    } catch (error) {
      throw new AIException(
        'output_bound_exceeded',
        `the answer could not be sealed: ${error instanceof Error ? error.message : 'too deep'}`
      )
    }

    // Shape, then substance. The answer matches its schema by this line; whether it
    // hangs together and whether the identifiers in it name anything real are two
    // further questions, and both are the host's to answer.
    //
    // Rules before references, because the order of the checks is the order of the
    // costs. A rule is arithmetic over an object already in memory; a reference is a
    // query against the host's database. An invoice whose lines do not add up is
    // refused without dialing the repository at all.
    const rules = await this.#checkPredicates(tenant, schema, result.value, signal)
    const references = await this.#checkReferences(tenant, schema, result.value, signal)

    return {
      value: result.value,
      modelVersion,
      rules,
      references,
      output: gateOutput,
    }
  }

  /**
   * Run the host's cross-field rules over the answer, or refuse it.
   *
   * Runs after validation and outside the repair loop, for the reference gate's
   * reasons plus one of its own: a rule failing is as often a document that is
   * genuinely inconsistent as it is a model that misread a digit, and spending an
   * attempt to find out which is a cost the caller did not agree to.
   *
   * A rule that only warns changes nothing here. It is carried out on the verdict so
   * the audit note can record it, which is the whole point of declaring a rule you
   * do not yet trust enough to enforce.
   */
  async #checkPredicates(
    tenant: TenantModelContract,
    schema: CompiledExtractSchema,
    value: Record<string, unknown>,
    signal: AbortSignal
  ): Promise<readonly PredicateOutcome[]> {
    const extract = this.deps.config?.extract
    const predicates = selectPredicates(extract?.predicates, schema.name)
    if (predicates.length === 0) return []

    const verdict = await runFieldPredicates({
      predicates,
      value,
      settings: resolvePredicateSettings(extract),
      tenantId: tenant.id,
      schemaName: schema.name,
      signal,
    })
    // The rules that RAN come back either way, because the derivation trace has to say
    // which ones were applied and a warn that failed is exactly the thing a host
    // declared a warn in order to see later.
    if (verdict.ok) return verdict.applied

    throw new AIException(
      verdict.reason === 'unavailable'
        ? CODE_BY_PREDICATE_FAILURE[verdict.cause]
        : 'predicate_failed',
      verdict.detail
    )
  }

  /**
   * Resolve every reference the answer carries, or refuse the answer.
   *
   * Runs after validation and never during the repair loop, and that ordering is the
   * decision worth naming. A re-ask exists to fix a shape the model got wrong, and
   * the model cannot fix an identifier that does not exist: it would either invent a
   * second one or hand back the same string, so spending an attempt on it buys a
   * refusal at twice the price. It also keeps the host's database off the retry path
   * entirely, which is what stops a document with a thousand line items from becoming
   * N attempts times a thousand lookups.
   *
   * No resolver means the marks are inert. That is fail-open, on purpose and on the
   * record in the config docblock: without a lookup there is no fact to fail closed
   * against, and refusing every extraction that carries an annotation would punish a
   * host for marking its schema up before wiring the query.
   */
  async #checkReferences(
    tenant: TenantModelContract,
    schema: CompiledExtractSchema,
    value: Record<string, unknown>,
    signal: AbortSignal
  ): Promise<ReferenceAccount> {
    const extract = this.deps.config?.extract
    const resolver = extract?.resolveReference
    // X7(d). Three exits, three words, and the status is what forced them apart: this used to
    // be `return []`, which read the same as a check that ran and settled everything.
    if (resolver === undefined) return { status: 'no_resolver', references: [] }
    if (schema.referenceFields.length === 0) {
      return { status: 'nothing_declared', references: [] }
    }

    const verdict = await resolveReferences({
      references: collectReferences(schema, value),
      resolver,
      settings: resolveReferenceSettings(extract),
      tenantId: tenant.id,
      schemaName: schema.name,
      signal,
    })
    // Every identifier that was checked, with the answer the host gave. A reference
    // that resolved is as much a fact worth keeping as one that did not: it is the
    // evidence that the check ran at all.
    if (verdict.ok) {
      return {
        status: 'checked',
        references: verdict.resolved.map((reference) => ({
          path: reference.path,
          kind: reference.kind,
          // A `present_empty` entry was never looked up, so it is not resolved. The two
          // facts are separate fields because collapsing them is what X7(d) found: either
          // spelling alone says something false about one of the two cases.
          resolved: reference.how === 'resolved',
          how: reference.how,
        })),
      }
    }

    // Two codes, and the split is whose failure it was. `unavailable` is the host's
    // own lookup not answering, so it is a 503 an operator reads as their rail; the
    // other two are about the answer, so they are the 502 that says the reply is not
    // usable. Collapsing them would tell an operator to go and look at the model
    // while their own repository is the thing that is down.
    //
    // And `unavailable` is now THREE causes rather than one, read through a total
    // record instead of folded into this ternary: a client that navigated away is
    // not the host's repository being down, and before the gate carried the cause
    // those were the same answer.
    throw new AIException(
      verdict.reason === 'unavailable'
        ? CODE_BY_REFERENCE_FAILURE[verdict.cause]
        : 'reference_unresolved',
      verdict.detail
    )
  }

  /**
   * This provider's circuit state, keyed the way the egress path keys it.
   *
   * The credential is what a circuit is keyed on, not the provider name, so asking
   * about the wrong key would answer about a circuit nobody dials. A provider that
   * is not registered has no credential and therefore no circuit; the router has
   * already dropped it by then, and `closed` is the truthful answer to "is the
   * circuit for a thing that does not exist open".
   */
  #circuitState(providerName: string): ProviderCircuitState {
    const circuit = this.deps.circuit
    if (circuit === undefined) return 'closed'
    const provider = this.deps.registry.get(providerName)
    if (provider === undefined) return 'closed'
    return circuit.state({
      provider: providerName,
      keyFingerprint: provider.keyFingerprint ?? providerName,
    })
  }

  /**
   * The output gate for an extraction body.
   *
   * The mandatory byte bound always runs. The DLP detectors run only when the host
   * turned `inspectBody` on, and that default is the considered posture rather than
   * an omission: a tenant declared the schema, so masking the field it asked for
   * costs a call and returns nothing usable. The `extraction.body.dlp` capability
   * publishes whichever way this deployment decided, so a compliance profile can
   * require the opposite.
   */
  /**
   * The output gate for one attempt, AND THE BAGS IT FILLS.
   *
   * It used to return the gate alone and create all three stats objects inside, so
   * every extraction built a redaction count, a window flag and a detector tally and
   * dropped them on the floor. That is the R4 shape this bundle is named after: a
   * control resolved, validated, documented and read by nobody. They come back now
   * and land on the derivation trace, which is already the record of how an answer
   * came to be and needs no migration to hold a count.
   */
  #fragmentGate(
    ctx: HttpContext,
    tenant: TenantModelContract
  ): { readonly gate: FragmentGate; readonly read: () => DerivationOutput } {
    const ai = this.deps.config
    const redactionStats: RedactionStats = { redactions: 0 }
    const windowStats: OutputWindowStats = { diverged: false }
    const dlpStats = createDlpStats()
    const gate = composeOutputGate({
      bound: boundedFragmentGate,
      ctx,
      tenant,
      ...(ai?.extract?.inspectBody === true ? { dlp: ai.outputDlp } : {}),
      ...(ai?.redactOutput !== undefined ? { redactOutput: ai.redactOutput } : {}),
      redactionStats,
      windowStats,
      dlpStats,
    })
    return {
      gate,
      // A thunk and not the objects, because the bags are MUTATED as the stream runs
      // and a caller that captured them before the first fragment would read zeros.
      // `dlpMatches` is rebuilt out of the Map here, since a Map serializes to `{}`.
      read: () => ({
        redactions: redactionStats.redactions,
        dlpMatches: Object.fromEntries(dlpStats.matches),
        dlpBlocked: dlpStats.blocked,
        diverged: windowStats.diverged,
      }),
    }
  }

  /**
   * Admit and prepare every uploaded picture, one admission per iteration.
   *
   * Every refusal leaves through {@link throwImageRefusal}, which reads the fault the refusal
   * carries: M3 moved that decision to the vocabulary's owner, so this method no longer holds a
   * list of which codes are the preparer's and cannot be short by one.
   *
   * M1 DELETED THE PRE-PASS, and losing it is the repair rather than a cost. `admitImageSet` ran
   * before any image was prepared, which reads as the cheap order and was the defect: the per-image
   * byte bound is on the UPLOAD, so the set's totals were taken over upload sizes while the thing
   * that reaches a provider is what the preparer returned, and the re-total could only ever
   * execute once every buffer was already resident. Peak memory was the count bound times the
   * per-image bound whatever the per-request budget said, 16 MiB on defaults and 320 MiB at the
   * ceilings. `admitPreparedPart` takes the accumulator this loop already builds, so each total is
   * running and the crossing image is refused as it arrives.
   */
  async #prepareImages(
    uploads: readonly UploadedImage[],
    tenantId: string,
    signal: AbortSignal
  ): Promise<readonly AdmittedImagePart[]> {
    if (uploads.length === 0) return []
    const settings = resolveVisionSettings(this.deps.config?.vision)

    const parts: AdmittedImagePart[] = []
    for (const upload of uploads) {
      const prepared = await prepareImage({
        bytes: upload.bytes,
        mediaType: upload.mediaType,
        settings,
        ...(this.deps.config?.vision?.preparer !== undefined
          ? { preparer: this.deps.config.vision.preparer }
          : {}),
        signal,
      })
      // M3. THIS WAS THE DISJUNCTION, and what it got wrong is both directions at once: it was
      // short by `preparer_declared_no_dimensions`, which only the host seam can cause and which
      // therefore billed a 400 to a client who sent a perfectly good picture, and it was
      // over-broad on `preparer_failed`, which absorbed an abandoned request and told a suspended
      // tenant to back off and retry while naming a preparer that was working fine. Both are one
      // bug: fault was decided here, four codes away from the vocabulary that owns it, so it could
      // only ever be as complete as whoever last read the list.
      if (!prepared.ok) throwImageRefusal({ refusal: prepared, tenantId })

      // K3 (D12-I3). THE COUNT IS HERE AND NOT IN A DOCTOR CHECK, which is the correction to that
      // invariant worth keeping: it specifies a `DoctorCheck` reporting how many images shipped
      // unverified, and `tenant:doctor` runs in a CLI process whose counters are fresh, so such a
      // check reads zero on every deployment forever. `ai_companion_bus_total`'s own help text
      // already records the same fact about the bus one family over. The count lives where a
      // scrape can read it, in the serving process; the doctor check reports the POSTURE instead.
      //
      // Every state is counted, including `stripped`, because the family has to partition the
      // images this package admits for `state="present"` over it to be a rate and not a number.
      this.deps.emitMetric?.(tenantId, aiImageMetadataMetric(prepared.metadata.state), 1)

      // M1. The object literal that used to be pushed here does not compile any more: the brand's
      // key is a symbol `image_gate.ts` does not export, so `parts.push({ kind: 'image', ... })`
      // has no spelling and neither does `aiMessage({ role: 'user', parts })` with an unbranded
      // image part. `sofar` is the accumulator rather than a fresh array, which is what makes both
      // request totals running.
      const admitted = admitPreparedPart({
        image: {
          kind: 'image',
          mediaType: prepared.image.mediaType,
          bytes: prepared.image.bytes,
          width: prepared.image.width,
          height: prepared.image.height,
          digest: imageDigest(prepared.image.bytes),
        },
        settings,
        sofar: parts,
      })
      if (!admitted.ok) throwImageRefusal({ refusal: admitted, tenantId })
      parts.push(admitted.part)
    }
    return parts
  }

  /**
   * Does this answer need a person? Throws when nobody could decide.
   *
   * Runs last, after the cross-field rules and the references, and that ordering is
   * the decision worth naming: an answer that does not hang together, or that names a
   * purchase order nobody has, is refused without a human being asked to look at it.
   * Asking somebody to approve a document we already know is wrong spends the scarcest
   * thing in the system.
   */
  async #review(
    tenant: TenantModelContract,
    schema: CompiledExtractSchema,
    value: Record<string, unknown>,
    signal: AbortSignal
  ): Promise<
    | { readonly required: false }
    | { readonly required: true; readonly demands: readonly ReviewDemand[] }
  > {
    const extract = this.deps.config?.extract
    const rules = selectReviewRules(extract?.review, schema.name)
    if (rules.length === 0) return { required: false }

    const verdict = await runReviewRules({
      rules,
      value,
      settings: resolveReviewSettings(extract),
      tenantId: tenant.id,
      schemaName: schema.name,
      signal,
    })
    if (!verdict.ok) {
      throw new AIException('review_check_unavailable', verdict.detail)
    }
    return verdict.required ? { required: true, demands: verdict.demands } : { required: false }
  }

  /**
   * Hold the answer and put it to a person.
   *
   * The answer exists, it was paid for, and it is not going out yet. What travels
   * instead is the sentence the host's rule wrote plus a token, and what stays behind
   * is the answer itself, stored where an idempotent replay is stored: same store,
   * same lifetime, same erasure path, keyed by the token's own MAC so that only
   * whoever holds the token can address it.
   *
   * The 428 is SENT rather than thrown, and that is not a style choice. A throw would
   * leave through `auditFailure`, which writes a preflight refusal, and this is the
   * opposite of a preflight refusal: the model ran, the money is spent and an answer
   * exists. The row has to say so.
   *
   * The refusals this method DOES throw are ordered against that. Every one of them
   * happens before the `held_for_review` row is appended, so a request that failed to
   * put anything to a person leaves one row saying it failed and none claiming it
   * asked. That ordering is why the challenge write moved above the audit append: it is
   * the last thing that can fail, and a row announcing a review nobody was ever
   * offered is worse than no row. The money is still reported either way — the spend
   * meter is written when the spend happens, not assembled from the return value.
   */
  async #hold(
    ctx: HttpContext,
    tenant: TenantModelContract,
    schema: CompiledExtractSchema,
    body: ExtractBody,
    principal: string | null,
    principalHash: PrincipalMac | null,
    serialized: string,
    demands: readonly ReviewDemand[],
    spend: {
      readonly tokens: number
      readonly fieldsAnswered: number
      readonly latencyMs: number
      readonly modelVersion: string | null
      readonly costMicros: number | null
      readonly derivation: string | null
    },
    auditEvent: (partial: AiExtractionAuditPart) => AiExtractionAuditEvent
  ): Promise<void> {
    const macKey = this.deps.confirmationMacKey
    // Both halves have to be present before anything is held. Without the key there is
    // no token to mint, and without the ledger there is no durable record that a person
    // ever agreed, which for a control that exists to be shown to an auditor is the
    // same as not having it. Retryable, because nothing about the request is wrong.
    if (!macKey || this.deps.actionLedger === undefined) {
      throw new AIException(
        'tool_action_unavailable',
        'Refusing to hold the extraction: the confirmation and record-keeping machinery is ' +
          'not wired, so an approval could be neither verified nor recorded'
      )
    }
    // A held answer is released to a PERSON, so it has to be held for one. An approval
    // bound to nobody is one any session holding the token could spend.
    if (principalHash === null || principal === null) {
      throw new AIException(
        'tool_denied',
        'Refusing to hold the extraction: a review has to be attributable to a principal, ' +
          'and none resolved'
      )
    }

    const binding = this.#reviewBinding(tenant.id, principalHash, schema, body)
    const minted = mintToolConfirmation(macKey, binding)

    // Stored BEFORE the challenge goes out, and through `saveDurable` rather than
    // `save`, because the ordering only buys the property the sentence claims if the
    // write can fail. `save` swallows an outage and an oversized payload and returns
    // `void`, so the challenge used to go out on the strength of a call that could not
    // report anything: the person read the summary, agreed, and got "submit the
    // document again" for an answer that was never written. Now a store that did not
    // take it refuses here, where the caller can simply retry, instead of there.
    await this.deps.idempotency.saveDurable(
      // `domain: 'hold'` is load-bearing, not decoration. `minted.effectKey` IS the
      // token's MAC, and the client is handed the whole token, so in the client
      // keyspace this address would be one the caller could type into an
      // `Idempotency-Key` header and collect through the ordinary replay path,
      // skipping the ledger claim and the release row.
      holdScope({ tenantId: tenant.id, principal, effectKey: minted.effectKey }),
      {
        v: 5,
        kind: 'json',
        op: this.#opMac(body),
        status: 200,
        body: serialized,
        result: { tokensSettled: spend.tokens, fragments: 0 },
      },
      // The hold's own lifetime, derived from the token's, not the replay cache's
      // 60-second default. See AI_REVIEW_HOLD_TTL_MS for why that default made the
      // whole control unusable at the only latency it exists to serve: a human one.
      { ttlMs: AI_REVIEW_HOLD_TTL_MS }
    )

    const challenge = {
      code: 'tool_confirmation_required',
      schema: schema.name,
      // The rule names and the host's own sentences, and nothing else. No field value
      // travels here, which is what lets this response be logged like any other.
      reasons: demands,
      token: minted.token,
      expiresAt: minted.expiresAt,
    }

    // Appended BEFORE the challenge is stored, and this ordering is a review panel's
    // finding rather than a preference. The previous order put the append last so a row
    // could never announce a review nobody was offered — but the mirror of that is
    // worse and it is reachable: `auditFailure` deliberately writes nothing when the
    // failing code is `audit_write_failed`, so an audit outage AFTER the challenge had
    // landed left no row of either kind while the client held a live token in a durably
    // cached 428. The retry replays it, a person approves, and `#release` writes
    // `completed`/`review_released`: a release with no request, which inverts the one
    // property this control exists to prove. This row is also the only carrier of the
    // extraction's cost, model, latency and derivation on this path, so losing it loses
    // the money too, against a quota that was already debited.
    //
    // Evidence before capability, then. If this append fails, nothing collectable was
    // ever handed out and no row is the honest answer; if it lands and the challenge
    // write then fails, the row over-reports a control that fired, which is the
    // conservative direction for an audit trail and the client is holding nothing.
    await this.#audit().append(
      auditEvent({
        tenantId: tenant.id,
        outcome: 'held_for_review',
        reason: demands
          .map((demand) => demand.rule)
          .join(',')
          .slice(0, 200),
        tokens: spend.tokens,
        fieldsAnswered: spend.fieldsAnswered,
        idempotentReplay: false,
        modelVersion: spend.modelVersion,
        latencyMs: spend.latencyMs,
        actualCostMicros: spend.costMicros,
        // A held answer carries the fullest account of any row on this path: it names
        // the review rules that fired alongside everything the earlier gates found.
        derivation: spend.derivation,
      })
    )

    // The challenge is saved under the CLIENT's key, exactly as an answer is, and this
    // used to be missing: `perform` returned straight after the hold, so nothing was
    // ever written under the caller's `Idempotency-Key`. A 428 lost to a dropped
    // connection or a proxy timeout therefore replayed as a whole second extraction:
    // the provider charged again, a second `held_for_review` row appeared, and a second
    // token was minted over an independently sampled answer, so which of the two
    // numbers the person approved depended on which token they happened to be shown.
    // That is the precise failure `Idempotency-Key` exists to prevent, on the one
    // request most likely to involve a slow human round trip.
    //
    // DURABLE, and this is the half that was left undone. Hardening the READ of this
    // entry closed the retry path and left the write on `save`, which returns `void`
    // after silently skipping an outage OR an oversized payload — so the same double
    // mint was still reachable from the other side, and the oversized case is not even
    // intermittent: a host whose review summaries are long loses retry safety on every
    // 428 it ever sends, with nothing anywhere saying so. The hold and the challenge
    // are two halves of one commit, and a commit half of which can silently vanish is
    // not a commit.
    //
    // The price, stated rather than hidden: if this write cannot land, the request is
    // refused with a retryable 503 instead of handing out a token whose replay is a
    // promise the store never accepted. The client retries and pays for a second
    // extraction — which is exactly what the silent path cost anyway — but it is never
    // holding two live capabilities over two different numbers, and the failure is in
    // an audit row instead of nowhere.
    //
    // Serialized once and sent from the same object, so a replay and the original reach
    // the wire through one serializer rather than two that are only promised to agree.
    // Replaying it hands back the SAME token, which is right: one hold, one token, and
    // the ledger still decides that it may be spent only once.
    await this.#saveDurable(ctx, tenant.id, body, principal, {
      status: httpStatusForAiCode('tool_confirmation_required'),
      body: JSON.stringify(challenge),
      tokensSettled: spend.tokens,
      // The TOKEN's lifetime, measured from the same instant the token was. Not the
      // service replay window, which expired four minutes before the thing it protects
      // and let a lost 428 become a second paid extraction with a second live
      // confirmation. And not the HOLD's, which is the over-correction that replaced
      // it: the hold outlives the token on purpose, so caching the challenge for that
      // long serves a 428 whose token has already expired. The client would then
      // present it, `verifyToolConfirmation` would skip it, and `#release` would answer
      // `tool_confirmation_invalid` — 403, fatal, "submit the document again" — while
      // the answer sat in the store, collectable. A wasted human approval on top of the
      // extraction.
      //
      // Handed down as the INSTANT rather than a duration, so the remainder is taken
      // against the clock at the write instead of here. Resolved at this line it spent
      // the epoch read inside its own window, and the entry outlived the token by that
      // round trip — this same defect, one term smaller. See `AiEntryLifetime` for why
      // the two shapes are not interchangeable.
      notAfter: minted.expiresAt,
    })

    ctx.response.status(httpStatusForAiCode('tool_confirmation_required')).send(challenge)
  }

  /**
   * Release an answer a person agreed to, without calling the model again.
   *
   * This runs at the replay stage, so a confirming request never reaches selection,
   * pricing or a provider: the answer it returns is the one that was held, byte for
   * byte. That is the whole reason the answer is held rather than re-derived. Nothing
   * in the provider contract carries a temperature or a seed, so a second extraction
   * would be an independent sample, and a person would be approving one number while
   * the client received another with no way for anyone to notice.
   *
   * Presenting a token also suppresses the ordinary idempotency cache, which the chat
   * path learned the hard way: the cache keys on the client's own header and not on the
   * token, so a client that keeps its `Idempotency-Key` across the confirming retry
   * would be served its own challenge forever, and no error or metric would tell it
   * apart from working.
   */
  /**
   * Does anything the client presented authorize releasing THIS held extraction?
   *
   * Returns a bundle that proves its own preconditions, or null, and null is never a
   * refusal: it routes to the ordinary service path. T1's rule is that the count decides
   * nothing, and the three states that used to be separate refusals collapse into it,
   * because all three mean the same thing, no token in hand authorizes this release:
   *
   * - The machinery is not wired. Nothing could have minted a review token on this host,
   *   so there is no hold to release and a fresh extraction is the right answer. The
   *   `tool_action_unavailable` refusal that stood here is DELETED rather than kept,
   *   because past this function it is unreachable, and an unreachable refusal is the
   *   control this repository punishes hardest.
   * - No principal resolved. A review binds to a person, so without one no token can
   *   verify at all: the `tool_denied` refusal was reachable only by reading the count.
   * - Nothing matched. The warn still fires, from `verifyPresentedConfirmation`.
   *
   * **This is a declared behaviour change.** A client presenting a stale or unusable
   * review token now gets an ordinary, charged extraction where it used to get a 403 or
   * a 503. What is NOT given away is the held answer: reaching `#release` requires the
   * verified value, so a release still needs a real approval, by construction rather
   * than by a check.
   */
  #verifyReview(
    tenant: TenantModelContract,
    body: { schema: CompiledExtractSchema; body: ExtractBody },
    principal: string | null,
    principalHash: PrincipalMac | null,
    confirmations: readonly string[]
  ): ReviewRelease | null {
    const macKey = this.deps.confirmationMacKey
    const ledger = this.deps.actionLedger
    if (!macKey || ledger === undefined) return null
    if (principal === null || principalHash === null) return null

    const binding = this.#reviewBinding(tenant.id, principalHash, body.schema, body.body)
    const verified = verifyPresentedConfirmation(
      macKey,
      confirmations,
      binding,
      `${AI_EXTRACT_REVIEW_NAME_PREFIX}${body.schema.name}`
    )
    return verified === null ? null : { verified, ledger, principal, principalHash }
  }

  async #release(
    ctx: HttpContext,
    tenant: TenantModelContract,
    schema: CompiledExtractSchema,
    body: ExtractBody,
    release: ReviewRelease,
    auditEvent: (partial: AiExtractionAuditPart) => AiExtractionAuditEvent
  ): Promise<boolean> {
    const { verified, ledger, principal, principalHash } = release

    // `lookupDurable`, not `lookup`: the miss below is FATAL, so this read is not
    // allowed to answer "not there" when what happened is "the store did not answer".
    // The hold is written fail-closed for that exact reason and was read on the replay
    // cache's fail-open policy, which turned a Redis blip during an approval into a
    // permanent 403 that burned a paid extraction and a human decision while the
    // answer sat in the store for another four minutes. An outage now raises a
    // retryable 503 and the same token works a moment later.
    const held = await this.deps.idempotency.lookupDurable(
      holdScope({ tenantId: tenant.id, principal, effectKey: verified.effectKey }),
      this.#opMac(body),
      { op: 'extract', kind: 'json' }
    )
    if (!held) {
      // Past the line above, this is a real absence: the entry expired, or a purge
      // rotated the epoch out from under it. Fatal, because re-presenting the same
      // token cannot bring back bytes that are gone, and the honest instruction is to
      // submit the document again rather than to retry.
      throw new AIException(
        'tool_confirmation_invalid',
        'Refusing to release the extraction: the held answer is no longer available, so the ' +
          'document has to be submitted again'
      )
    }

    // The durable record that this approval was spent. Fail-closed on purpose: a
    // release nobody can evidence is exactly what this control exists to prevent, so
    // when the record cannot be written the answer stays held.
    //
    // A replay verdict does NOT refuse. For a mutation it must, because the effect may
    // have landed and repeating it would double it. Releasing bytes a second time
    // repeats nothing, and refusing would burn a person's approval over a dropped
    // connection, leaving them to approve again an answer they never saw.
    const claim = await ledger.claim(
      tenant.id,
      verified.effectKey,
      `${AI_EXTRACT_REVIEW_NAME_PREFIX}${schema.name}`,
      principalHash
    )

    // Settle BEFORE the response goes out, not after, and the order is the whole point.
    // `settle` fails closed with a typed 503, and the gate chain RENDERS an AIException
    // as the response, so throwing it after `send` meant writing a second response over
    // one already on the wire and skipping the `completed` row entirely. The trail then
    // recorded a failure for a delivery that had happened, and the claim stayed
    // unsettled until the ledger TTL reaped it, leaving no evidence at all: exactly the
    // "release nobody can evidence" this branch is fail-closed against. Failing first
    // costs the caller a retry; failing last costs the record.
    //
    // Settled whenever the row is still `claimed`, which is NOT the same as "this call
    // claimed it". A previous attempt that claimed and then could not settle leaves the
    // record at `claimed`, and only a later attempt reading the replay verdict can
    // finish it. Keying on `claim.kind` alone left that row unsettled forever.
    const stillClaimed = claim.kind === 'claimed' || claim.state === 'claimed'
    // The SETTLE decides which delivery was the first to complete, not the claim's
    // verdict, because that verdict comes from a read that races. Two requests
    // presenting one token at the same time — a double-clicked approve, a retry on
    // timeout — both find the row at `claimed`, since the loser reads it before the
    // winner has settled. Deriving "first delivery" from that read had both of them
    // answering yes and writing a first-delivery row, so one hold reconciled against
    // two completions. The UPDATE is conditional on `claimed`, so exactly one call can
    // be told it moved the row, and the database is the only thing that can say so.
    const finishedIt = stillClaimed
      ? await ledger.settle(tenant.id, verified.effectKey, 'released')
      : false

    await this.#auditSafe(
      auditEvent({
        tenantId: tenant.id,
        outcome: 'completed',
        // `again` describes a delivery that already succeeded, and the settle is the
        // only thing that can answer it: a retry after a settle that moved nothing IS
        // the first delivery to complete, and one of two simultaneous releases is not.
        //
        // One case it CANNOT answer, stated here rather than left implied. A settle
        // whose UPDATE commits and then throws on the way back leaves the row settled
        // by a request that never delivered, so the attempt that does deliver reads a
        // settled row and reports itself a repeat. The hold then has no first-delivery
        // row at all. That is indistinguishable from inside this process, and the
        // alternative reading — trusting the claim's verdict — produces TWO of them on
        // a much more common path, so this is the direction the ambiguity is resolved
        // in. The failed attempt's own `tool_action_unavailable` row is what an auditor
        // reconciles against; the pair is recoverable from the trail, a duplicated
        // first delivery is not.
        reason: finishedIt ? 'review_released' : 'review_released_again',
        tokens: held.result.tokensSettled,
        // Counted once, on the hold. Zero here rather than null, because null would read
        // as never metered rather than as metered at nothing.
        fieldsAnswered: 0,
        idempotentReplay: true,
        estimatedCostMicros: this.deps.config?.cost ? 0 : null,
        actualCostMicros: this.deps.config?.cost ? 0 : null,
      })
    )

    // Last, once everything that could refuse has already run. `#auditSafe` swallows a
    // write failure by design (the writer trips its own guard and the seq gap stands),
    // so putting the row above this line costs nothing and buys the ordering.
    ctx.response.status(held.status).send(JSON.parse(held.body))
    return true
  }

  /**
   * What a held extraction's confirmation is bound to.
   *
   * The arguments slot carries the REQUEST digest rather than the answer, and that is
   * the load-bearing choice. Binding the answer would mean re-deriving it on the
   * confirming turn, which means running the model again, and the model is not
   * reproducible. Binding the request makes the binding derivable from the body alone.
   * Which held answer a token addresses is settled by the token's own nonce: every mint
   * carries a fresh one, its MAC is the storage key, and that key is unique.
   *
   * The name slot is namespaced for whoever reads the ledger row, never as a control.
   * The two token families are kept apart by being minted under different keys.
   */
  #reviewBinding(
    tenantId: string,
    principalHash: PrincipalMac,
    schema: CompiledExtractSchema,
    body: ExtractBody
  ): ToolConfirmationBinding {
    const argsHash = hashToolArgs({ op: this.#opMac(body) })
    if (argsHash === null) {
      // Unreachable: the digest is one short string this file produced. Kept because
      // the alternative to saying so is a non-null assertion on a security binding.
      throw new AIException(
        'invalid_request',
        'Refusing the extraction: its request digest could not be bound to a confirmation'
      )
    }
    return {
      tenantId,
      principalHash,
      toolName: `${AI_EXTRACT_REVIEW_NAME_PREFIX}${schema.name}`,
      argsHash,
    }
  }

  /**
   * Serve a cached extraction, byte for byte.
   *
   * The stored body is written verbatim rather than re-serialized from a parse: a
   * client may hash or sign an extraction, and a round trip through an object is not
   * promised to produce the same bytes. A replay performs no egress, so it writes no
   * intent row; it writes a `replayed` row of its own, because the client did receive
   * an answer and a served response with no evidence is the blind spot the
   * intent/settle pair exists to close.
   */
  async #replay(
    ctx: HttpContext,
    tenantId: string,
    body: ExtractBody,
    principal: string | null,
    auditEvent: (partial: AiExtractionAuditPart) => AiExtractionAuditEvent
  ): Promise<boolean> {
    const scope = this.#scope(ctx, tenantId, principal)
    if (!scope) return false
    // `lookupDurable`, for the same reason the hold read uses it, and this is the
    // sibling that was left behind when that one was fixed.
    //
    // The replay cache's default is fail-open, justified by "a skipped replay is safe,
    // the stream simply runs again". That is true of a chat stream and false of an
    // extraction: running again pays the provider a second time, which is the precise
    // thing an `Idempotency-Key` is presented to prevent. It is worse than that when
    // the cached entry is a 428 review challenge, because the re-run mints a SECOND
    // confirmation over an independently sampled answer while the first is still
    // spendable — two live capabilities over two different numbers.
    //
    // A false miss here cannot be told from a real one, so the read refuses instead of
    // guessing: a store outage becomes a retryable 503 and the same key works a moment
    // later. The cost is stated plainly rather than hidden: while the store is down,
    // extractions that PRESENT a key are refused. A request without one never reaches
    // this line, so nothing that declined retry safety is affected by it.
    const cached = await this.deps.idempotency.lookupDurable(scope, this.#opMac(body), {
      op: 'extract',
      kind: 'json',
    })
    if (!cached) return false

    ctx.response.status(cached.status).send(JSON.parse(cached.body))
    await this.#auditSafe(
      auditEvent({
        tenantId,
        outcome: 'replayed',
        reason: null,
        tokens: cached.result.tokensSettled,
        // Not re-derived from the cached body. The row says what this REQUEST did,
        // and what it did was serve bytes; counting fields off a parse would report
        // work that happened on a different request, minutes ago.
        fieldsAnswered: 0,
        idempotentReplay: true,
        // A replay performs no egress, so it is metered at nothing rather than not
        // metered: null would make replays invisible in a spend reconciliation
        // instead of visibly free.
        estimatedCostMicros: this.deps.config?.cost ? 0 : null,
        actualCostMicros: this.deps.config?.cost ? 0 : null,
      })
    )
    return true
  }

  /** Cache the answer, when this request was idempotent at all. */
  async #save(
    ctx: HttpContext,
    tenantId: string,
    body: ExtractBody,
    principal: string | null,
    /**
     * The whole response to replay, status included. A 428 challenge is saved here
     * exactly like a 200 answer: `CachedJsonResponse` carries a status precisely so an
     * operation whose outcome is not 200 replays as what it was.
     */
    response: {
      readonly status: number
      readonly body: string
      readonly tokensSettled: number
      /**
       * How long this entry has to stay collectable, when the service's replay window
       * is the wrong answer. Only the 428 challenge passes it: see the call site.
       */
      readonly ttlMs?: number
    }
  ): Promise<void> {
    const scope = this.#scope(ctx, tenantId, principal)
    if (!scope) return
    await this.deps.idempotency.save(
      scope,
      this.#entry(body, response),
      response.ttlMs === undefined ? {} : { ttlMs: response.ttlMs }
    )
  }

  /**
   * The same write, for an entry something downstream is TOLD exists.
   *
   * A completed answer's entry is a convenience: losing it costs a replay, and failing
   * the request to report that would fail a stream that already succeeded. The 428
   * challenge is not a convenience — it is the address the client is sent back to, and
   * a challenge that silently did not land turns the retry it invites into a second
   * paid extraction with a second live token.
   *
   * A lifetime is required here and optional next door, which is the whole difference
   * expressed in the signature: an entry something depends on has a lifetime that was
   * reasoned about, and inheriting the replay window by omission is exactly how this
   * challenge came to expire four minutes before the token it carries. It is an
   * {@link AiEntryLifetime} rather than a number so a caller can hand down the instant
   * its capability dies and let the write take the remainder against its own clock.
   */
  async #saveDurable(
    ctx: HttpContext,
    tenantId: string,
    body: ExtractBody,
    principal: string | null,
    response: {
      readonly status: number
      readonly body: string
      readonly tokensSettled: number
    } & AiEntryLifetime
  ): Promise<void> {
    const scope = this.#scope(ctx, tenantId, principal)
    if (!scope) return
    await this.deps.idempotency.saveDurable(
      scope,
      this.#entry(body, response),
      'ttlMs' in response ? { ttlMs: response.ttlMs } : { notAfter: response.notAfter }
    )
  }

  /** The stored shape both writes share, so the two cannot drift into two envelopes. */
  #entry(
    body: ExtractBody,
    response: { readonly status: number; readonly body: string; readonly tokensSettled: number }
  ): CachedJsonResponse {
    return {
      v: 5,
      kind: 'json',
      op: this.#opMac(body),
      status: response.status,
      body: response.body,
      result: { tokensSettled: response.tokensSettled, fragments: 0 },
    }
  }

  /**
   * The scope a cached answer may be shared within, or null when this request gets
   * no idempotency at all: a caller with no resolvable principal, or no well-formed
   * key. A cached response must never be shareable across unknown callers.
   */
  #scope(ctx: HttpContext, tenantId: string, principal: string | null): AiIdempotencyScope | null {
    // N4. This used to `return null` on an absent principal BEFORE validating, so a malformed key
    // on a request with no resolvable principal was never refused and never counted, and this
    // endpoint's own confirmation header did not gate the validation at all. The mint validates
    // first and decides afterwards.
    return clientScope({
      tenantId,
      principal,
      headerKey: ctx.request.header('idempotency-key'),
    })
  }

  /** What the client actually asked for, as opposed to the scope it may be shared within. */
  #opMac(body: ExtractBody): string {
    return this.deps.idempotency.operationMac({
      op: 'extract',
      model: body.model,
      maxTokens: resolveWorstCase(body.maxTokens, this.deps.config),
      // The document text as the single user turn it becomes. The host preamble is
      // deliberately out: it is identical for every request of this deployment, so it
      // cannot distinguish two asks, and folding it in would invalidate every cached
      // answer the day an operator improved a word of it.
      messages: body.text === undefined ? [] : [{ role: 'user', content: body.text }],
      retrieve: undefined,
      schema: body.schema,
      images: body.images.map((image) => imageDigest(image.bytes)),
      // Bound because it decides which model runs the ask. The same document under
      // two tasks is two different questions answered by two different models at two
      // different prices, and one key must not replay the first as the second.
      task: body.task,
    })
  }

  #audit(): AiExtractionAuditSink {
    return this.deps.audit ?? noopExtractionAuditSink
  }

  /** A replay's own row is best-effort: the answer is already on its way out. */
  async #auditSafe(event: AiExtractionAuditEvent): Promise<void> {
    try {
      await this.#audit().append(event)
    } catch {
      /* guard.ai_audit_write_failed tripped by the writer; the seq gap remains */
    }
  }
}

/**
 * The two ways a refused fragment ends an extraction, which are one code apart.
 *
 * `fragment_rejected` is EXCLUDED from the map below rather than carried in it,
 * and that exclusion is the mechanism. The spine reports that one reason for any
 * refused fragment, so the reason alone cannot say whether this host's own total
 * bound stopped the answer or whether the output gate caught something leaving.
 * The old single arm named the first for both cases, and its own comment said so:
 * "the output gate refused these bytes, or the answer crossed this host's total
 * bound", under `output_schema_invalid`, which names neither and blames the model
 * for both. An operator reading it went and raised a limit.
 *
 * Because the reason has no arm anywhere but through `overBound`, a cause that
 * ignores that field does not compile. The design that specified this called the
 * mechanism an honest weak one, on the reading that `abortCause` could still be
 * written to drop the field; excluding the reason from the total map is what
 * takes that reading away.
 */
/**
 * What each host-callback cause means at the reference gate and at the predicate gate.
 *
 * TWO MAPS AND NOT ONE, because the two seams answer different codes for the same
 * cause: a resolver that did not answer is `reference_check_unavailable` and a rule
 * that did not answer is `predicate_check_unavailable`, and an operator reading
 * either goes to a different place. Both are total over `HostCallFailure`, so a
 * fourth cause is a compile error at each of them.
 *
 * `caller_aborted` is `request_aborted` in both, which is the repair: it used to be
 * folded into the seam's own unavailable code by a ternary over `reason`, so a
 * client that navigated away mid-extraction paged whoever owns the repository or
 * the rule. `request_aborted` is what the rest of this package answers an abort
 * with, and deliberately NOT `tenant_scope_mismatch`, which the design named: that
 * one is a 500 documented as an internal invariant and never a client fault.
 */
const CODE_BY_REFERENCE_FAILURE: Record<HostCallFailure, AIErrorCode> = {
  caller_aborted: 'request_aborted',
  seam_deadline: 'reference_check_unavailable',
  seam_threw: 'reference_check_unavailable',
}

/** The predicate gate's own, for the reason the pair above gives. */
const CODE_BY_PREDICATE_FAILURE: Record<HostCallFailure, AIErrorCode> = {
  caller_aborted: 'request_aborted',
  seam_deadline: 'predicate_check_unavailable',
  seam_threw: 'predicate_check_unavailable',
}

const CODE_BY_REFUSED_FRAGMENT: Record<'bound' | 'gate', AIErrorCode> = {
  bound: 'output_bound_exceeded',
  gate: 'output_gate_refused',
}

/**
 * What an abort means to a caller who wanted an object.
 *
 * Total over the reason union by construction, so a new abort reason is a compile
 * error here rather than a refusal that quietly reads as somebody else's fault. The
 * FIVE `model_*` reasons since W8, and they are the model's own stop and share one code:
 * re-asking buys the same refusal at full price, which is why `output_stop_unexpected` is fatal.
 * The compiler found this record when the disposition union grew, which is the third total record
 * over that vocabulary and the one furthest from where the member was added: an extraction whose
 * round announced a tool call and made none is a round that returned no object, which is exactly
 * what `output_stop_unexpected` already says.
 * `budget` keeps the code the cost rail already answers with, and the transport
 * reasons say the call did not finish rather than blaming the answer.
 */
const CODE_BY_ABORT: Record<Exclude<StreamAbortReason, 'fragment_rejected'>, AIErrorCode> = {
  budget: 'over_budget',
  timeout: 'provider_unavailable',
  tenant_suspended: 'tenant_scope_mismatch',
  client_disconnect: 'provider_unavailable',
  provider_error: 'provider_unavailable',
  model_truncated: 'output_stop_unexpected',
  model_paused: 'output_stop_unexpected',
  model_refused: 'output_stop_unexpected',
  model_stop_unknown: 'output_stop_unexpected',
  model_tool_calls_empty: 'output_stop_unexpected',
}

/**
 * The code one aborted call answers with, read off the whole outcome.
 *
 * Takes the aborted arm rather than its `reason`, which is the point: the
 * projection `CODE_BY_ABORT[outcome.reason]` was the caller, and a projection
 * cannot see a field it does not take. Everything this decides is in scope here.
 */
function abortCause(outcome: Extract<OneShotOutcome, { outcome: 'aborted' }>): AIErrorCode {
  if (outcome.reason === 'fragment_rejected') {
    return CODE_BY_REFUSED_FRAGMENT[outcome.overBound ? 'bound' : 'gate']
  }
  return CODE_BY_ABORT[outcome.reason]
}

/** Sum two gate readings. A request is up to `1 + maxRepairAttempts` streams. */
function addGateOutput(left: DerivationOutput, right: DerivationOutput): DerivationOutput {
  const matches: Record<string, number> = { ...left.dlpMatches }
  for (const [detector, count] of Object.entries(right.dlpMatches)) {
    matches[detector] = (matches[detector] ?? 0) + count
  }
  return {
    redactions: left.redactions + right.redactions,
    dlpMatches: matches,
    // OR and not the last reading: a block or a divergence on attempt one is a fact
    // about this request whatever attempt two did, and a repair loop that recovered
    // still had a detector fire.
    dlpBlocked: left.dlpBlocked || right.dlpBlocked,
    diverged: left.diverged || right.diverged,
  }
}
/** Tokens settled by one drained call, whatever its outcome. */
function tokensOf(outcome: OneShotOutcome): number {
  return outcome.outcome === 'failed_preflight' ? 0 : outcome.tokensSettled
}

/** What the provider reported it ran, when it reported anything. */
function modelVersionOf(outcome: OneShotOutcome): string | undefined {
  return outcome.outcome === 'failed_preflight' ? undefined : outcome.modelVersion
}

/** What the assembled prompt costs in characters. Images are priced by area, not text. */
function assembledChars(ask: ExtractAsk, ai: AiConfig | undefined): number {
  let chars = ask.body.text?.length ?? 0
  for (const turn of ai?.extract?.prompt ?? []) chars += turn.content.length
  // The schema travels on every attempt as the forced tool's declaration, so it is
  // prompt and it is charged.
  chars += JSON.stringify(ask.schema.wireSchema).length
  return chars
}

/** The resolved output cap: the client's ask, bounded by the host's ceiling. */
function resolveWorstCase(requested: number | undefined, ai: AiConfig | undefined): number {
  const ceiling = ai?.maxTokens ?? DEFAULT_AI_MAX_TOKENS
  return requested === undefined ? ceiling : Math.min(requested, ceiling)
}

function invalid(message: string): never {
  throw new AIException('invalid_request', message)
}

/**
 * Validate the extract body and decode its pictures, before any reservation or
 * provider call.
 *
 * The image bytes are decoded and PROVED here rather than trusted: the declared
 * media type is checked against the leading bytes, so a client whose PNG quietly
 * became something else has a bug it can see. Error messages name the field or the
 * index, never the content.
 */
function parseExtractBody(raw: unknown, ai: AiConfig | undefined, tenantId: string): ExtractBody {
  if (typeof raw !== 'object' || raw === null) {
    invalid('the extract body must be a JSON object')
  }
  const body = raw as Record<string, unknown>

  if (typeof body.schema !== 'string' || body.schema.length === 0) {
    invalid('schema must be a non-empty string naming a declared extraction')
  }

  let text: string | undefined
  if (body.text !== undefined) {
    if (typeof body.text !== 'string' || body.text.length === 0) {
      invalid('text, when set, must be a non-empty string')
    }
    const maxChars = ai?.maxPromptChars ?? DEFAULT_AI_MAX_PROMPT_CHARS
    if (body.text.length > maxChars) {
      invalid(`text exceeds maxPromptChars (${maxChars})`)
    }
    text = body.text
  }

  const settings = resolveVisionSettings(ai?.vision)
  const images: UploadedImage[] = []
  if (body.images !== undefined) {
    if (!Array.isArray(body.images)) invalid('images, when set, must be an array')
    // The count is bounded BEFORE anything is decoded, so a caller cannot make this
    // request expensive by sending a thousand of them.
    if (body.images.length > settings.maxImagesPerRequest) {
      invalid(`images has more than maxImagesPerRequest (${settings.maxImagesPerRequest}) entries`)
    }
    body.images.forEach((entry: unknown, index: number) => {
      if (typeof entry !== 'object' || entry === null) {
        invalid(`images[${index}] must be a { mediaType, data } object`)
      }
      const image = entry as Record<string, unknown>
      if (typeof image.mediaType !== 'string' || image.mediaType.length === 0) {
        invalid(`images[${index}].mediaType must be a non-empty string`)
      }
      if (typeof image.data !== 'string' || image.data.length === 0) {
        invalid(`images[${index}].data must be base64 bytes`)
      }
      const bytes = decodeBase64(image.data, index)
      const admission = admitImageBytes({
        bytes,
        declaredMediaType: image.mediaType,
        settings,
      })
      // M3. Through the seam like the other three, even though every code `admitImageBytes` can
      // answer with is the caller's: the point of one converter is that the NEXT code added to
      // this vocabulary reaches it too, and a site that hand-wrote `invalid_request` because it
      // happened to be right today is how the disjunction above came to exist.
      if (!admission.ok) throwImageRefusal({ refusal: admission, tenantId, at: `images[${index}]` })
      images.push({ bytes, mediaType: admission.mediaType })
    })
  }

  if (text === undefined && images.length === 0) {
    invalid('an extraction needs text, images, or both')
  }

  // X5. ONE RULE, FOUR SURFACES, and the length is the half that was missing: this read
  // `body.model.length === 0` and nothing else, so an oversized name passed every parser
  // and was truncated into the append-only trail by `boundAuditStrings`. The row then says,
  // for ever, that the request asked for a model it did not ask for. Fail-closed here
  // because the caller is still there to be told; fail-open at the writer because a row that
  // does not survive is the worse defect.
  const modelRejection = callerModelRejection(body.model)
  if (modelRejection !== undefined) invalid(modelRejection)
  if (
    body.maxTokens !== undefined &&
    (typeof body.maxTokens !== 'number' || !Number.isInteger(body.maxTokens) || body.maxTokens <= 0)
  ) {
    invalid('maxTokens, when set, must be a positive integer')
  }
  // Shape only. Whether the NAME is one this deployment declared is the task
  // resolver's answer, and it needs the models block to give it; bounding the length
  // here is what stops a caller making the router match a novel against a vocabulary.
  if (
    body.task !== undefined &&
    (typeof body.task !== 'string' ||
      body.task.length === 0 ||
      body.task.length > MAX_AI_TASK_NAME_CHARS)
  ) {
    invalid(`task, when set, must be a string of 1 to ${MAX_AI_TASK_NAME_CHARS} characters`)
  }

  return {
    schema: body.schema,
    text,
    images,
    model: body.model as string | undefined,
    maxTokens: body.maxTokens as number | undefined,
    task: body.task as string | undefined,
  }
}

/** Decode base64 strictly: a string that is not base64 is a 400, never silent garbage. */
function decodeBase64(data: string, index: number): Uint8Array {
  const bytes = Buffer.from(data, 'base64')
  // Node's decoder skips what it cannot read, so a re-encode that does not round trip
  // is how a non-base64 payload is caught rather than sent on as a few valid bytes.
  if (bytes.toString('base64').replace(/=+$/, '') !== data.replace(/[\s=]+/g, '')) {
    invalid(`images[${index}].data is not valid base64`)
  }
  return new Uint8Array(bytes)
}

/** The principal for attribution and idempotency scope, or null when none is resolvable. */
function resolvePrincipal(ctx: HttpContext, ai: AiConfig | undefined): string | null {
  const raw = ai?.resolvePrincipal
    ? ai.resolvePrincipal(ctx)
    : (ctx as { auth?: { user?: { id?: unknown } } }).auth?.user?.id
  if (raw === null || raw === undefined) return null
  const principal = String(raw)
  return principal.length > 0 ? principal : null
}
