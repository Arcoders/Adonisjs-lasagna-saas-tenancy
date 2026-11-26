import type { HttpContext } from '@adonisjs/core/http'
import type RetrievalService from './retrieval_service.js'
import type TenantLivenessWatcher from '../access/tenant_liveness_watcher.js'
import type AiRateLimiter from '../cost/ai_rate_limiter.js'
import { DISABLED_AI_RATE_LIMITER } from '../cost/ai_rate_limiter.js'
import { resolveRetrievalScope } from '../access/access_gate.js'
import { runAiGateChain } from '../access/gate_chain.js'
import { enforceEmbeddingResidency } from '../egress/residency_gate.js'
import type AiPolicyEngine from '../compliance/policy_engine.js'
import {
  auditPrincipalMac,
  type PrincipalMac,
  noopRetrievalAuditSink,
  type AiRetrievalAuditSink,
} from '../audit/audit_seam.js'
import AIException from '../runtime/ai_exception.js'
import type { AiConfig, AIRetrievalConfig, RetrievalScope } from '../config/define_config.js'
import { DEFAULT_MAX_QUERY_CHARS } from '../config/constants.js'
import { callerModelRejection } from '../audit/caller_bounds.js'
import { resolveRetrievalLimit } from './retrieval_limit.js'
import type { RetrievalLimit } from './retrieval_limit.js'

/**
 * The retrieve request body. Everything else is ignored.
 *
 * `limit` is a `RetrievalLimit` and not a `number`, which is B2's mechanism: the brand travels on
 * the carriers so that the value reaching `LIMIT ?` provably came from one resolver.
 */
interface RetrieveBody {
  query: string
  model?: string | undefined
  limit: RetrievalLimit
}

export interface AiRetrieveControllerDeps {
  retrieval: RetrievalService
  liveness: TenantLivenessWatcher
  config: AiConfig | undefined
  /** The per-key request rate limiter. Default: a disabled limiter. */
  rateLimiter?: AiRateLimiter
  /** The attribution seam. Default: the no-op sink. */
  audit?: AiRetrievalAuditSink | undefined
  /** The regulatory-policy engine. Absent (or no config.ai.compliance) leaves the egress ungoverned, as before. */
  policyEngine?: AiPolicyEngine | undefined
}

/**
 * The `/ai/retrieve` choke point. The order it runs in is not written here: it
 * declares its stages and {@link runAiGateChain} runs them in the one order every
 * priced operation shares (authorize first, so a denied caller spends nothing; the
 * per-user document ACL before any cost; the body after that; the rate limit before
 * any reservation; the intent row before the query-embed egress). What is left here
 * is what only a retrieval knows.
 *
 * Returns JSON matches, not SSE. Instantiated per request (stateless).
 */
export default class AiRetrieveController {
  constructor(private readonly deps: AiRetrieveControllerDeps) {}

  async retrieve(ctx: HttpContext): Promise<void> {
    const ai = this.deps.config
    // The RAW principal: a tenant-scoped MAC cannot be derived before the chain resolves the
    // tenant, so the digest is taken per stage instead of once at the top.
    const principal = resolvePrincipal(ctx, ai)
    // Captured for the failure row, which may fire before the body was ever parsed
    // (a denied document ACL refuses two stages earlier than that). Null then, which
    // is the truth: no model was asked for, because no ask was read.
    let requestedModel: string | null = null

    await runAiGateChain<RetrievalScope, RetrieveBody, null, null>({
      op: 'retrieval',
      ctx,
      config: ai,
      policyEngine: this.deps.policyEngine,
      liveness: this.deps.liveness,
      stages: {
        // The per-user document ACL: WHICH documents may this caller see, resolved
        // before any cost and fail-closed when no hook is wired.
        authorize: ({ tenant }) => resolveRetrievalScope(ctx, tenant, ai),
        validate: () => {
          const body = parseRetrieveBody(ctx.request.body(), ai?.retrieval)
          requestedModel = body.model ?? null
          return body
        },
        replay: null,
        // A query embed goes to the embedding backend the host configured; there is
        // no per-request choice of provider or model to make.
        select: null,
        // Residency refuses shipping the query to a remote embedding backend when
        // the tenant is `local-only`, before the rate limiter, so a refused caller
        // spends nothing.
        residency: ({ scope, tenant, policy }) =>
          enforceEmbeddingResidency(scope, tenant, ai, policy),
        rateLimit: ({ tenant }) =>
          (this.deps.rateLimiter ?? DISABLED_AI_RATE_LIMITER).check({
            op: 'retrieve',
            tenantId: tenant.id,
            fingerprint: this.deps.retrieval.providerFingerprint,
          }),
        // A retrieval prices itself inside the reserve/embed/search/settle machine,
        // which holds tokens rather than currency, so there is nothing for the
        // currency gate to do ahead of it.
        cost: null,
        // The durable intent row, FAIL-CLOSED, before the query-embed egress. A
        // retrieval ships the query to a remote embedding backend and spends tokens
        // for it, so the same reasoning as chat applies: no intent on disk, no egress.
        intent: ({ tenant, body }) =>
          this.#audit().append({
            tenantId: tenant.id,
            actorHash: auditPrincipalMac(tenant.id, principal),
            model: body.model ?? null,
            matchCount: 0,
            tokens: 0,
            outcome: 'intent',
            reason: null,
            occurredAt: new Date().toISOString(),
            latencyMs: null,
          }),
        perform: async ({ tenant, auth: scope, body, signal }) => {
          const startedAt = Date.now()
          const result = await this.deps.retrieval.retrieve(
            tenant,
            { query: body.query, model: body.model, limit: body.limit, scope },
            signal
          )

          // R2. NARROWED, because `model` and `tokens` do not exist on the un-dialed member. The
          // honest value on that arm is `null`, per the doctrine at `audit_seam.ts`: null means
          // "not metered" and zero means "metered, at nothing". An empty string and a zero
          // silently reconcile as facts in a spend report; a null cannot, which is the whole
          // reason this is a type change rather than a one-line default.
          await this.#audit().append({
            tenantId: tenant.id,
            actorHash: auditPrincipalMac(tenant.id, principal),
            model: result.dialed ? result.model : null,
            matchCount: result.matches.length,
            tokens: result.dialed ? result.tokens : 0,
            outcome: 'completed',
            reason: null,
            occurredAt: new Date().toISOString(),
            latencyMs: Date.now() - startedAt,
          })
          ctx.response.status(200).send({ matches: result.matches })
        },
      },
      // R7. One row, as before: this operation opens exactly one intent, so the receipt is
      // read by nothing here and the shape is what changed.
      auditFailureFor: ({ tenant }, _opened, error) =>
        this.#auditFailure(
          { tenantId: tenant.id, actorHash: auditPrincipalMac(tenant.id, principal) },
          requestedModel,
          error
        ),
    })
  }

  #audit(): AiRetrievalAuditSink {
    return this.deps.audit ?? noopRetrievalAuditSink
  }

  /**
   * Failure attribution. The SUCCESS audit above is strict fail-closed (it runs before the
   * 200, so a write outage becomes a 503, never a silent 200).
   *
   * C5 (D2-I6) TOOK THE POSTURE OFF THIS METHOD. It used to carry its own `try/catch` and its
   * own `audit_write_failed` short-circuit, as did embed's and extract's, and the composer
   * that publishes the guarantee carried neither. Three copies of a posture means one
   * implementation, and the one that was missing was the one that decided whether a refusal
   * survived an audit outage at all. `runAiGateChain`'s `attributeFailure` owns both clauses
   * now, so this writes the row and says nothing about what a failure to write it means.
   */
  async #auditFailure(
    base: { tenantId: string; actorHash: PrincipalMac | null },
    model: string | null,
    error: unknown
  ): Promise<void> {
    await this.#audit().append({
      ...base,
      model,
      matchCount: 0,
      tokens: 0,
      outcome: 'failed_preflight',
      reason: error instanceof AIException ? error.aiCode : 'error',
      occurredAt: new Date().toISOString(),
      latencyMs: null,
    })
  }
}

function invalid(message: string): never {
  throw new AIException('invalid_request', message)
}

/**
 * Validate the retrieve body shape and bounds before any reservation or provider
 * call. `query` is a required non-empty string bounded by `maxQueryChars`;
 * `limit` is an optional positive integer clamped to `maxLimit` (defaulting to
 * `defaultLimit`); `model` is an optional per-request override. Error messages
 * name the field, never echo the query.
 */
function parseRetrieveBody(raw: unknown, retrieval: AIRetrievalConfig | undefined): RetrieveBody {
  if (typeof raw !== 'object' || raw === null) {
    invalid('the retrieve body must be a JSON object')
  }
  const body = raw as Record<string, unknown>

  if (typeof body.query !== 'string' || body.query.length === 0) {
    invalid('query must be a non-empty string')
  }
  const maxQueryChars = retrieval?.maxQueryChars ?? DEFAULT_MAX_QUERY_CHARS
  if (body.query.length > maxQueryChars) {
    invalid(`query must be at most ${maxQueryChars} characters`)
  }

  // X5. ONE RULE, FOUR SURFACES, and the length is the half that was missing: this read
  // `body.model.length === 0` and nothing else, so an oversized name passed every parser
  // and was truncated into the append-only trail by `boundAuditStrings`. The row then says,
  // for ever, that the request asked for a model it did not ask for. Fail-closed here
  // because the caller is still there to be told; fail-open at the writer because a row that
  // does not survive is the worse defect.
  const modelRejection = callerModelRejection(body.model)
  if (modelRejection !== undefined) invalid(modelRejection)

  // B2: the SHAPE check stays here, because a request body is untrusted and this is where a 400
  // is still possible; the RESOLUTION moved to the one producer, which clamps both branches. The
  // copy this replaces clamped only the branch the client named, so a host with a maxLimit below
  // the resolved default served the default to every request that asked for nothing.
  if (body.limit !== undefined) {
    if (typeof body.limit !== 'number' || !Number.isInteger(body.limit) || body.limit <= 0) {
      invalid('limit, when set, must be a positive integer')
    }
  }
  const limit = resolveRetrievalLimit(body.limit, retrieval)

  return {
    query: body.query,
    model: body.model as string | undefined,
    limit,
  }
}

/** The principal for attribution, or null when none is resolvable. */
function resolvePrincipal(ctx: HttpContext, ai: AiConfig | undefined): string | null {
  const raw = ai?.resolvePrincipal
    ? ai.resolvePrincipal(ctx)
    : (ctx as { auth?: { user?: { id?: unknown } } }).auth?.user?.id
  if (raw === null || raw === undefined) return null
  const principal = String(raw)
  return principal.length > 0 ? principal : null
}
