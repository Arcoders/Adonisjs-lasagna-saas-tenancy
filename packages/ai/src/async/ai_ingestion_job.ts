import AIException from '../runtime/ai_exception.js'
import type { AiMetricEmitter } from '../guards/ai_metric_counters.js'
import { enforceEmbeddingResidency } from '../egress/residency_gate.js'
import { jobHostSeamScope } from '../runtime/host_seam.js'
import { parseIngestionJobPayload } from './ingestion_offload.js'
import { AI_INGESTION_COMPLETED_METRIC, AI_INGESTION_FAILED_METRIC } from '../config/constants.js'
import {
  auditSourceMac,
  storedPrincipalMac,
  type PrincipalMac,
  type SourceMac,
} from '../audit/audit_seam.js'
import type EmbeddingIngestionService from '../retrieval/embedding_ingestion_service.js'
import type { OffloadHolds } from '../retrieval/embedding_ingestion_service.js'
import type AiPolicyEngine from '../compliance/policy_engine.js'
import type { AiEmbeddingAuditSink } from '../audit/audit_seam.js'
import type { AiConfig } from '../config/define_config.js'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'

/**
 * The worker half of the async ingestion offload.
 *
 * This package is dispatch-only, exactly as the kernel is: it never spawns a
 * BullMQ `Worker`. The host's per-tenant worker matches on
 * `AI_INGESTION_JOB_NAME` and calls {@link runAiIngestionJob} with the job's
 * data. Keeping the `Worker` in the host's hands is what leaves concurrency,
 * retry policy and graceful shutdown where the operator can see them.
 *
 * Three things happen here that did NOT happen at submit, and each one is the
 * point rather than a repetition:
 *
 * The tenancy scope is re-established from the payload before any storage call.
 * A queue boundary carries no request, and therefore no ContextSeal: whatever
 * scope the submitting request had died with it. A job that assumed an ambient
 * scope would write into whichever tenant the worker happened to have touched
 * last, which is the confused-deputy shape this package spends most of its
 * guards on. `check-ai-invariant-1` scans this directory for the re-assert.
 *
 * The document is fetched HERE, with the SSRF pin evaluated now. A submit-time
 * address carried forward would be textbook DNS rebinding: the name that
 * resolved to a public host when the request arrived is free to resolve to
 * link-local by the time the worker runs, and the pin only means anything if it
 * is applied at the moment of the connection.
 *
 * The residency and regulatory gates run again. A tenant's posture is host data
 * that can change while a job sits in a queue, and a job admitted under
 * yesterday's posture is not admitted under today's.
 */

/** What a completed job stores as its return value, and what the status route reports. */
export interface AiIngestionJobResult {
  readonly count: number
  readonly inserted: number
  readonly model: string
  readonly dimension: number
}

export interface AiIngestionJobDeps {
  readonly ingestion: EmbeddingIngestionService
  /** Load the tenant named by the payload (the host's bound repository, live). */
  readonly resolveTenant: (tenantId: string) => Promise<TenantModelContract>
  /**
   * Re-establish tenancy scope around the work. Live: core's `tenancy.run`, which
   * binds the connection scope, the log context and the bootstrappers together.
   */
  readonly runScoped: <T>(tenant: TenantModelContract, fn: () => Promise<T>) => Promise<T>
  /** An abort signal for the run (live: the tenant-liveness watcher's). */
  readonly signal: AbortSignal
  readonly config: AiConfig | undefined
  /** The regulatory-policy engine, absent when the host configured no compliance block. */
  readonly policyEngine?: AiPolicyEngine | undefined
  /**
   * Build the audit sink for this job, given the digest of the policy that
   * governed it. A factory rather than a sink because the digest is per-job:
   * there is no request for the usual reader to read it off, and a job that wrote
   * `policyDigest: null` while a policy really did govern it would put a false
   * statement in an append-only chain.
   */
  readonly makeAudit: (policyDigest: string | null) => AiEmbeddingAuditSink
  /**
   * The fleet-and-tenant metric sink, BRANDED since N7, so a plain arrow does not compile here.
   *
   * The type used to be the bare signature, and `=> void` in TypeScript is not "returns nothing",
   * it is "return value ignored": the one signature that makes assigning an async function legal and
   * its rejection silent. So `emitMetric: (t, n, v) => metrics.emitMetric(t, n, v)` typechecked at
   * every wiring site while handing this job a promise nobody attaches a catch to, and inside a
   * BullMQ worker an unhandled rejection is a thrown job, a thrown job is a retried job, and
   * retrying a half-finished batch re-pays for every document that already succeeded.
   *
   * The only route to one is `bridgeAiMetrics`, whose body owns the catch, so there is no promise at
   * any wiring site left to forget.
   */
  readonly emitMetric: AiMetricEmitter
}

/**
 * Run one offloaded ingest. Throws on failure so BullMQ records the job as
 * failed and applies the host's retry policy; the audit row and the released
 * holds are written first, so a retry starts from a clean position.
 */
export async function runAiIngestionJob(
  deps: AiIngestionJobDeps,
  raw: unknown
): Promise<AiIngestionJobResult> {
  const parsed = parseIngestionJobPayload(raw)
  if (!parsed.ok) {
    // No usable payload means no trustworthy tenant id, so there is nothing to
    // scope an audit row to and nothing to release. Fail loudly instead.
    throw new AIException(
      'invalid_request',
      `Refusing the ingestion job: its payload did not parse (${parsed.reason}).`
    )
  }
  const payload = parsed.payload
  const holds: OffloadHolds = {
    tokenReservation: payload.tokenReservation,
    costReservation: payload.costReservation,
  }

  const tenant = await deps.resolveTenant(payload.tenantId)

  return deps.runScoped(tenant, async () => {
    const startedAt = Date.now()
    const auditBase = {
      tenantId: payload.tenantId,
      // A BRAND CANNOT CROSS A QUEUE. The submitting request minted this digest and the payload
      // carried it through redis as a string, so the job re-admits what it was handed instead of
      // re-deriving: re-deriving here would need the raw principal in the payload, which is the
      // one thing a job payload must never hold.
      actorHash: storedPrincipalMac(payload.actorHash),
      // The same one-way hash the submitting request stamped its `intent` row with,
      // so the two rows for one operation carry the same `sourceHash` and can be
      // joined years later.
      sourceHash: auditSourceMac(payload.tenantId, payload.source),
    }

    // The re-gate. It runs BEFORE the fetch and before anything is embedded, so a
    // tenant whose posture changed while queued spends nothing on the way to its
    // refusal.
    let policyDigest: string | null = null
    let started = false
    try {
      const policy = await deps.policyEngine?.forTenant(tenant)
      policyDigest = policy?.ok === true ? policy.policy.digest : null
      await enforceEmbeddingResidency(jobHostSeamScope(deps.signal), tenant, deps.config, policy)

      started = true
      const result = await deps.ingestion.runOffloaded(
        tenant,
        {
          source: payload.source,
          sourceUrl: payload.sourceUrl,
          metadata: payload.metadata,
          model: payload.model ?? undefined,
          actorHash: payload.actorHash,
        },
        holds,
        deps.signal
      )

      // The completion row, written under the same fail-closed discipline as the
      // inline path's: rows were created, so a record that they were is not
      // optional. A write outage fails the job, which is retryable and leaves the
      // `ON CONFLICT DO NOTHING` dedup to make the retry a no-op at the store.
      await deps.makeAudit(policyDigest).append({
        ...auditBase,
        model: result.model,
        dimension: result.dimension,
        embeddingsCount: result.count,
        tokens: result.tokens,
        outcome: 'completed',
        reason: null,
        occurredAt: new Date().toISOString(),
        latencyMs: Date.now() - startedAt,
      })
      deps.emitMetric(payload.tenantId, AI_INGESTION_COMPLETED_METRIC, 1)

      return {
        count: result.count,
        inserted: result.inserted,
        model: result.model,
        dimension: result.dimension,
      }
    } catch (error) {
      // A refusal before the run started still holds budget, and only this branch
      // knows that: `runOffloaded` releases its own holds in a `finally`, so
      // releasing again here would be a double release on the path that already did.
      if (!started) await deps.ingestion.releaseOffloadHolds(holds).catch(() => {})
      deps.emitMetric(payload.tenantId, AI_INGESTION_FAILED_METRIC, 1)
      await auditFailure(deps, auditBase, policyDigest, payload.model, error)
      throw error
    }
  })
}

/**
 * Best-effort failure attribution, mirroring the controller's: an audit failure
 * must never mask the real error, and when the audit itself is what broke,
 * re-auditing only breaks again and double-trips the guard the writer already
 * tripped.
 */
async function auditFailure(
  deps: AiIngestionJobDeps,
  base: { tenantId: string; actorHash: PrincipalMac | null; sourceHash: SourceMac | null },
  policyDigest: string | null,
  model: string | null,
  error: unknown
): Promise<void> {
  const code = error instanceof AIException ? error.aiCode : null
  if (code === 'audit_write_failed') return
  try {
    await deps.makeAudit(policyDigest).append({
      ...base,
      model,
      dimension: 0,
      embeddingsCount: 0,
      tokens: 0,
      outcome: 'failed_preflight',
      reason: code ?? 'error',
      occurredAt: new Date().toISOString(),
      latencyMs: null,
    })
  } catch {
    /* best-effort: never let a failed failure-audit mask the original error */
  }
}
