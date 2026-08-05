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
import type AIProviderRegistry from '../services/ai_provider_registry.js'
import type StreamExtensionService from './stream_extension.js'
import type TenantLivenessWatcher from '../services/tenant_liveness_watcher.js'
import type AiRateLimiter from '../services/ai_rate_limiter.js'
import { DISABLED_AI_RATE_LIMITER } from '../services/ai_rate_limiter.js'
import type AiIdempotencyService from './idempotency.js'
import { validateIdempotencyKeyHeader, type AiIdempotencyScope } from './idempotency.js'
import type AiPolicyEngine from '../compliance/policy_engine.js'
import { runAiGateChain } from './gate_chain.js'
import { enforceChatResidency } from '../services/residency_gate.js'
import { enforceCostGate, type CostPlan } from './cost_gate.js'
import { resolveExtractSchema } from './extract_registry.js'
import { summarizeExtraction } from './extract_audit.js'
import {
  extractWithRepair,
  resolveExtractSettings,
  type ExtractSettings,
  type RepairInstruction,
  type StructuredOutputAttempt,
} from './structured_output.js'
import { oneShotStreamTarget, runOneShot, type OneShotOutcome } from './one_shot.js'
import {
  admitImageBytes,
  admitImageSet,
  admitPreparedImage,
  admitVisionRequest,
  imageDigest,
  resolveVisionSettings,
} from './image_gate.js'
import { prepareImage } from './image_prepare.js'
import { aiMessage } from './content_parts.js'
import { boundedFragmentGate, composeOutputGate } from './output_gate.js'
import { createDlpStats } from './output_dlp.js'
import type { OutputWindowStats } from './output_window.js'
import type { RedactionStats } from './output_gate.js'
import {
  hashAuditPrincipal,
  noopExtractionAuditSink,
  type AiExtractionAuditEvent,
  type AiExtractionAuditSink,
} from './audit_seam.js'
import AIException, { type AIErrorCode } from '../exceptions/ai_exception.js'
import type { StreamAbortReason } from './stream_extension.js'
import type { TenantModelContract } from '@adonisjs-lasagna/saas-tenancy/types'
import type { AiConfig } from '../define_config.js'
import type { CompiledExtractSchema } from './extract_schema.js'
import type {
  AIContentPart,
  AIImagePart,
  AIMessage,
  AIProviderContract,
  AIStreamRequest,
} from '../types/ai_provider_contract.js'
import {
  AI_TOKENS_QUOTA,
  DEFAULT_AI_MAX_PROMPT_CHARS,
  DEFAULT_AI_MAX_TOKENS,
} from '../constants.js'

/** An admitted upload: decoded, its format proved by its bytes, not yet prepared. */
interface AdmittedImage {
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
  images: readonly AdmittedImage[]
  model?: string | undefined
  maxTokens?: number | undefined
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

/** What `select` resolved: the provider this call runs against, and the model it names. */
interface ExtractSelection {
  readonly provider: AIProviderContract
  readonly model: string
}

/** What `cost` resolved: the pictures as they will be sent, and the price of sending them. */
interface ExtractPlan {
  readonly images: readonly AIImagePart[]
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
  /** The per-key request rate limiter. Default: a disabled limiter. */
  rateLimiter?: AiRateLimiter
  /** The attribution seam. Default: the no-op sink. */
  audit?: AiExtractionAuditSink | undefined
  /** The regulatory-policy engine. Absent leaves the egress ungoverned, as before. */
  policyEngine?: AiPolicyEngine | undefined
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
    const principalHash = hashAuditPrincipal(principal)
    const settings = resolveExtractSettings(ai?.extract)
    // The attempts this request is allowed to make, and therefore the number of whole
    // priced calls the currency gate has to hold for.
    const totalAttempts = 1 + settings.maxRepairAttempts

    // Captured for the attribution rows, which can fire before any of them is known.
    // Null on such a row is the truth: nothing was asked for, because nothing was read.
    let schema: CompiledExtractSchema | undefined
    let requestedModel: string | null = null
    let providerName: string | null = null
    let costPlan: CostPlan | null = null
    let attempts = 0

    /**
     * One attribution row, with everything this request has learned so far already
     * on it. Written as a builder because the same row is emitted from four places
     * that know different amounts, and threading ten fields through each of them is
     * how one of them ends up omitting the one that mattered.
     */
    const auditEvent = (partial: AiExtractionAuditPart): AiExtractionAuditEvent => ({
      principalHash,
      provider: providerName,
      model: requestedModel,
      schemaHash: schema ? hashAuditPrincipal(schema.name) : null,
      attempts,
      fieldsDeclared: schema ? summarizeExtraction(schema, undefined).length : 0,
      occurredAt: new Date().toISOString(),
      modelVersion: null,
      latencyMs: null,
      estimatedCostMicros: costPlan?.worstCaseMicros ?? null,
      actualCostMicros: null,
      ...partial,
    })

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
        validate: () => {
          const body = parseExtractBody(ctx.request.body(), ai)
          const compiled = resolveExtractSchema(ai?.extract, body.schema)
          schema = compiled
          requestedModel = body.model ?? null
          return { body, schema: compiled }
        },
        replay: ({ tenant, body }) =>
          this.#replay(ctx, tenant.id, body.body, principal, auditEvent),
        select: async ({ tenant, body }) => {
          const provider = this.deps.registry.forTenant(tenant, ai)
          providerName = provider.name
          const model = body.body.model ?? provider.defaultModel ?? ''

          // Whether this model may be sent a picture at all, decided on the CHOICE
          // and before it is priced or dialed. Three declarations have to agree: the
          // rail is on, the adapter can serialize an image, and the host listed this
          // model as one that can see. A request carrying pictures against a model
          // this host has not declared is a 403, never a quiet flattening to text,
          // because an invented reading is worse than a refusal.
          const verdict = admitVisionRequest({
            imageCount: body.body.images.length,
            provider: provider.name,
            providerVision: provider.capabilities.vision,
            model,
            settings: resolveVisionSettings(ai?.vision),
          })
          if (!verdict.ok) {
            throw new AIException(
              'provider_not_allowed',
              `this model cannot be sent images: ${verdict.detail}`
            )
          }
          return { provider, model }
        },
        residency: ({ tenant, policy, selection }) =>
          enforceChatResidency(tenant, selection.provider.name, ai, policy, selection.model),
        rateLimit: ({ tenant, selection }) =>
          (this.deps.rateLimiter ?? DISABLED_AI_RATE_LIMITER).check({
            op: 'extract',
            tenantId: tenant.id,
            fingerprint: selection.provider.keyFingerprint ?? selection.provider.name,
          }),
        // Preparing the pictures lives here rather than in `validate` for two
        // reasons that point the same way: a preparer runs under the request's abort
        // signal, which only exists from the liveness handle onward, and pricing
        // needs the geometry that PREPARATION decides. A resized image is a
        // different number of tokens from the one that was uploaded, so measuring
        // the upload would price a call that never happened.
        cost: async ({ tenant, body, selection, signal }) => {
          const images = await this.#prepareImages(body.body.images, signal)
          costPlan = await enforceCostGate(
            {
              tenant,
              provider: selection.provider.name,
              model: selection.model,
              promptChars: assembledChars(body, ai),
              images: images.map((image) => ({ width: image.width, height: image.height })),
              // The AGGREGATE cap, like the tool loop's: every re-ask this request may
              // make is a whole priced call, so the hold matches what the request can
              // actually spend rather than the first slice of it.
              maxOutputTokens: resolveWorstCase(body.body.maxTokens, ai) * totalAttempts,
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
          })
          attempts = outcome.attempts

          const notes = summarizeExtraction(run.body.schema, outcome.value)
          const answered = notes.filter((note) => note.answered).length
          // Serialized once, for the cache. The client is sent the OBJECT, so the
          // live answer and a replay both reach the wire through one serializer
          // rather than two that are only promised to agree.
          const answer = {
            schema: run.body.schema.name,
            value: outcome.value,
            attempts: outcome.attempts,
          }

          await this.#audit().append(
            auditEvent({
              tenantId: run.tenant.id,
              outcome: 'completed',
              reason: null,
              tokens: outcome.tokensSettled,
              fieldsAnswered: answered,
              idempotentReplay: false,
              modelVersion: outcome.modelVersion ?? null,
              latencyMs: Date.now() - startedAt,
              actualCostMicros:
                run.cost.cost === null
                  ? null
                  : Math.min(
                      run.cost.cost.meter(outcome.tokensSettled),
                      run.cost.cost.worstCaseMicros
                    ),
            })
          )

          await this.#save(
            ctx,
            run.tenant.id,
            run.body.body,
            principal,
            JSON.stringify(answer),
            outcome.tokensSettled
          )
          ctx.response.status(200).send(answer)
        },
      },
      auditFailure: async ({ tenant }, error) => {
        const code = error instanceof AIException ? error.aiCode : null
        // The writer already tripped its own guard on an audit outage, and
        // re-auditing only fails again and double-trips it.
        if (code === 'audit_write_failed') return
        try {
          await this.#audit().append(
            auditEvent({
              tenantId: tenant.id,
              outcome: 'failed_preflight',
              reason: code ?? 'error',
              tokens: 0,
              fieldsAnswered: 0,
              idempotentReplay: false,
              // A refusal spent nothing, so zero rather than null when the governor is
              // configured: null would read as "never metered".
              actualCostMicros: costPlan === null ? null : 0,
            })
          )
        } catch {
          /* best-effort: never let a failed failure-audit mask the original error */
        }
      },
    })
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
    }
  ): Promise<{
    readonly value: Record<string, unknown>
    readonly attempts: number
    readonly tokensSettled: number
    readonly modelVersion: string | undefined
  }> {
    const { settings, signal, ctx } = context
    const { body, schema } = ask
    const ai = this.deps.config
    const worstCase = resolveWorstCase(body.maxTokens, ai)
    let tokensSettled = 0
    let modelVersion: string | undefined

    const result = await extractWithRepair({
      schema,
      settings,
      signal,
      tenantId: tenant.id,
      call: async ({ repair }): Promise<StructuredOutputAttempt> => {
        const request: AIStreamRequest = {
          messages: buildTurns(body, ai, schema, plan.images, repair),
          ...(body.model !== undefined ? { model: body.model } : {}),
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

        const calls: { name: string; arguments: string }[] = []
        const outcome = await runOneShot({
          spine: this.deps.stream,
          maxResponseChars: settings.maxOutputChars,
          target: oneShotStreamTarget(),
          produce: async function* (streamSignal) {
            for await (const fragment of selection.provider.stream(request, streamSignal)) {
              if (fragment.event === 'tool_call' && fragment.toolCall) calls.push(fragment.toolCall)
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
                    quota: plan.cost.quota,
                    // The whole figure the gate refused on, held by each attempt in
                    // turn, and NOT the aggregate divided by the attempt count. The
                    // division would have been wrong in the direction that hides money:
                    // the input side is charged once per CALL rather than shared across
                    // them, so a per-attempt slice under-reserves, and an under-reserve
                    // is what the settle clamps to. Every attempt settles what it
                    // actually spent and gives the rest back, so only one hold is ever
                    // live and the ledger records the real number.
                    worstCaseMicros: plan.cost.worstCaseMicros,
                    meter: plan.cost.meter,
                  },
                }
              : {}),
            circuitKey: {
              provider: selection.provider.name,
              keyFingerprint: selection.provider.keyFingerprint ?? selection.provider.name,
            },
            ...(ai?.timeoutMs !== undefined ? { timeoutMs: ai.timeoutMs } : {}),
            livenessSignal: signal,
            validateFragment: this.#fragmentGate(ctx, tenant),
          },
        })

        tokensSettled += tokensOf(outcome)
        modelVersion = modelVersionOf(outcome) ?? modelVersion

        if (outcome.outcome === 'failed_preflight') {
          throw new AIException(outcome.error, `the extraction was refused: ${outcome.error}`)
        }
        if (outcome.outcome === 'aborted') {
          // Every abort is a failure here, including the model's own. `text` on an
          // abort is partial by definition, and partial prose that was going to become
          // fields is the failure shape that looks most like an answer.
          throw new AIException(
            CODE_BY_ABORT[outcome.reason],
            `the extraction did not complete: ${outcome.reason}`
          )
        }

        const call = calls.find((candidate) => candidate.name === schema.name)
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
    return { value: result.value, attempts: result.attempts, tokensSettled, modelVersion }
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
  #fragmentGate(ctx: HttpContext, tenant: TenantModelContract) {
    const ai = this.deps.config
    const redactionStats: RedactionStats = { redactions: 0 }
    const windowStats: OutputWindowStats = { diverged: false }
    return composeOutputGate({
      bound: boundedFragmentGate,
      ctx,
      tenant,
      ...(ai?.extract?.inspectBody === true ? { dlp: ai.outputDlp } : {}),
      ...(ai?.redactOutput !== undefined ? { redactOutput: ai.redactOutput } : {}),
      redactionStats,
      windowStats,
      dlpStats: createDlpStats(),
    })
  }

  /**
   * Admit and prepare every uploaded picture.
   *
   * The set is admitted before any single one is prepared, so a request that was
   * never going to be allowed costs no preparation at all. Each refusal is an
   * `invalid_request` naming the reason and never the bytes, except a preparer that
   * failed or timed out, which is `image_prepare_failed` (503, retryable) because a
   * host rail not answering is not the caller's mistake.
   */
  async #prepareImages(
    uploads: readonly AdmittedImage[],
    signal: AbortSignal
  ): Promise<readonly AIImagePart[]> {
    if (uploads.length === 0) return []
    const settings = resolveVisionSettings(this.deps.config?.vision)

    const set = admitImageSet({
      byteLengths: uploads.map((upload) => upload.bytes.length),
      settings,
    })
    if (!set.ok) throw new AIException('invalid_request', set.detail)

    const parts: AIImagePart[] = []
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
      if (!prepared.ok) {
        const preparerFault =
          prepared.reason === 'preparer_timeout' ||
          prepared.reason === 'preparer_failed' ||
          prepared.reason === 'preparer_returned_junk' ||
          prepared.reason === 'preparer_exceeded_bound'
        throw new AIException(
          preparerFault ? 'image_prepare_failed' : 'invalid_request',
          prepared.detail
        )
      }
      const geometry = admitPreparedImage({
        width: prepared.image.width,
        height: prepared.image.height,
        settings,
      })
      if (!geometry.ok) throw new AIException('invalid_request', geometry.detail)

      parts.push({
        kind: 'image',
        mediaType: prepared.image.mediaType,
        bytes: prepared.image.bytes,
        width: prepared.image.width,
        height: prepared.image.height,
        digest: imageDigest(prepared.image.bytes),
      })
    }
    return parts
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
    const cached = await this.deps.idempotency.lookup(scope, this.#opMac(body), {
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
    serialized: string,
    tokensSettled: number
  ): Promise<void> {
    const scope = this.#scope(ctx, tenantId, principal)
    if (!scope) return
    await this.deps.idempotency.save(scope, {
      v: 4,
      kind: 'json',
      op: this.#opMac(body),
      status: 200,
      body: serialized,
      result: { tokensSettled, fragments: 0 },
    })
  }

  /**
   * The scope a cached answer may be shared within, or null when this request gets
   * no idempotency at all: a caller with no resolvable principal, or no well-formed
   * key. A cached response must never be shareable across unknown callers.
   */
  #scope(ctx: HttpContext, tenantId: string, principal: string | null): AiIdempotencyScope | null {
    const headerKey = ctx.request.header('idempotency-key')
    if (headerKey === undefined || principal === null) return null
    return {
      tenantId,
      principal,
      sessionId: null,
      headerKey: validateIdempotencyKeyHeader(headerKey, tenantId),
    }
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
 * What an abort means to a caller who wanted an object.
 *
 * Total over the reason union by construction, so a new abort reason is a compile
 * error here rather than a refusal that quietly reads as somebody else's fault. The
 * four `model_*` reasons are the model's own stop and share one code: re-asking buys
 * the same refusal at full price, which is why `output_stop_unexpected` is fatal.
 * `budget` keeps the code the cost rail already answers with, and the transport
 * reasons say the call did not finish rather than blaming the answer.
 */
const CODE_BY_ABORT: Record<StreamAbortReason, AIErrorCode> = {
  budget: 'over_budget',
  timeout: 'provider_unavailable',
  tenant_suspended: 'tenant_scope_mismatch',
  client_disconnect: 'provider_unavailable',
  // The output gate refused these bytes, or the answer crossed this host's total
  // bound. Either way what came back is not the whole object, and a partial object
  // is the one thing an extraction must never return.
  fragment_rejected: 'output_schema_invalid',
  provider_error: 'provider_unavailable',
  model_truncated: 'output_stop_unexpected',
  model_paused: 'output_stop_unexpected',
  model_refused: 'output_stop_unexpected',
  model_stop_unknown: 'output_stop_unexpected',
}

/** Tokens settled by one drained call, whatever its outcome. */
function tokensOf(outcome: OneShotOutcome): number {
  return outcome.outcome === 'failed_preflight' ? 0 : outcome.tokensSettled
}

/** What the provider reported it ran, when it reported anything. */
function modelVersionOf(outcome: OneShotOutcome): string | undefined {
  return outcome.outcome === 'failed_preflight' ? undefined : outcome.modelVersion
}

/**
 * The turns one attempt sends: the host's standing preamble, the document, and on a
 * re-ask what was wrong with the last answer.
 *
 * The host writes its own preamble roles (I4), so nothing here authors a system
 * turn. The document travels as a user turn, and its images ride as PARTS of that
 * turn rather than as turns of their own, so a caller's text and pictures stay one
 * document rather than becoming a conversation the model is invited to continue.
 */
function buildTurns(
  body: ExtractBody,
  ai: AiConfig | undefined,
  schema: CompiledExtractSchema,
  images: readonly AIImagePart[],
  repair: RepairInstruction | null
): readonly AIMessage[] {
  const turns: AIMessage[] = []
  for (const turn of ai?.extract?.prompt ?? []) {
    turns.push(aiMessage({ role: turn.role, content: turn.content }))
  }

  const parts: AIContentPart[] = []
  const text =
    body.text ?? `Read the attached document and answer by calling the ${schema.name} tool.`
  parts.push({ kind: 'text', text })
  for (const image of images) parts.push(image)
  turns.push(aiMessage({ role: 'user', parts }))

  if (repair) turns.push(aiMessage({ role: 'user', content: repair.instruction }))
  return turns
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
function parseExtractBody(raw: unknown, ai: AiConfig | undefined): ExtractBody {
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
  const images: AdmittedImage[] = []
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
      if (!admission.ok) invalid(`images[${index}]: ${admission.detail}`)
      images.push({ bytes, mediaType: admission.mediaType })
    })
  }

  if (text === undefined && images.length === 0) {
    invalid('an extraction needs text, images, or both')
  }

  if (body.model !== undefined && (typeof body.model !== 'string' || body.model.length === 0)) {
    invalid('model, when set, must be a non-empty string')
  }
  if (
    body.maxTokens !== undefined &&
    (typeof body.maxTokens !== 'number' || !Number.isInteger(body.maxTokens) || body.maxTokens <= 0)
  ) {
    invalid('maxTokens, when set, must be a positive integer')
  }

  return {
    schema: body.schema,
    text,
    images,
    model: body.model as string | undefined,
    maxTokens: body.maxTokens as number | undefined,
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
