import AIException from '../runtime/ai_exception.js'
import { countOf } from './reported_count.js'
import type { AiMetricEmitter } from '../guards/ai_metric_counters.js'
import { enforceEmbeddingResidency } from '../egress/residency_gate.js'
import { jobHostSeamScope } from '../runtime/host_seam.js'
import {
  batchStopsOn,
  parseBatchJobPayload,
  summarizeBatch,
  type AiBatchJobItem,
  type AiBatchJobPayload,
  type AiBatchJobResult,
  type BatchItemReport,
  type BatchProgress,
} from './batch_offload.js'
import {
  AI_BATCH_ABORTED_METRIC,
  AI_BATCH_COMPLETED_METRIC,
  AI_BATCH_FAILED_METRIC,
  AI_BATCH_ITEM_COMPLETED_METRIC,
  AI_BATCH_ITEM_FAILED_METRIC,
  AI_BATCH_ITEM_SKIPPED_METRIC,
} from '../config/constants.js'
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
 * The endings a run can observe about itself, closed so none can be invented.
 *
 * D9-I6's vocabulary. `walked` means every document was reached; `stopped` means a document failed
 * with a code the batch stops on, and it carries that code; `cancelled` means the tenant's liveness
 * watcher revoked the run while it was in flight.
 *
 * THREE WORDS BECAUSE THE PREVIOUS TWO WERE A PAIR PLUS A SILENCE. The run carried
 * `stopped: string | null`, and the abort arm READ `deps.signal.aborted` without ever assigning it,
 * so a run cancelled after item 1 of 50 reached the run-level emit with `stopped === null` and
 * reported itself COMPLETED having fetched nothing, embedded nothing and stored nothing. The two
 * constants' own docblock presents them as partitioning a finished run's outcomes, which is the claim
 * this array makes true.
 */
const BATCH_RUN_ENDINGS = ['walked', 'stopped', 'cancelled'] as const

/**
 * How a run ended, as a value rather than as an interpretation of a nullable.
 *
 * The stop code rides on the member that has one, which is what collapses the two places the old
 * nullable was read: "why was this item skipped" and "how did the run end" were two readings of one
 * field, and `const reason = stopped ?? 'request_aborted'` was the second one guessing.
 */
type BatchRunEnding =
  | { readonly kind: 'walked' }
  | { readonly kind: 'stopped'; readonly code: string }
  | { readonly kind: 'cancelled' }

/**
 * The run-level counter each ending emits, as a `Record` over the closed array.
 *
 * A `Record` and not a `switch` with a `default:` arm, which is D9-I6's mechanism: a fourth ending
 * is a compile error HERE, at the one place that has to decide what it means, where a default would
 * have absorbed it into whichever series happened to be the default. Keyed on
 * `(typeof BATCH_RUN_ENDINGS)[number]` rather than on the union, per the foundation's second trap.
 */
const BATCH_RUN_METRIC: Record<(typeof BATCH_RUN_ENDINGS)[number], string> = {
  walked: AI_BATCH_COMPLETED_METRIC,
  stopped: AI_BATCH_FAILED_METRIC,
  cancelled: AI_BATCH_ABORTED_METRIC,
}

/**
 * The worker half of a batched ingest: one job, N documents, each run through
 * the single-document machine unchanged.
 *
 * Everything the single ingest's job says about a queue boundary applies here and
 * is not repeated: the tenancy scope is re-established from the payload before
 * any storage call, each document is fetched with the SSRF pin evaluated NOW, and
 * the regulatory posture is re-read rather than inherited from submit time.
 * `check-ai-invariant-1` scans this directory for the scope re-assert.
 *
 * Two things are specific to a batch, and both are about not doing damage at
 * scale.
 *
 * ## THIS JOB ALMOST NEVER THROWS, AND THAT IS THE LOAD-BEARING DECISION
 *
 * A thrown job is a RETRIED job, and retrying a batch that got halfway is a money
 * bug rather than a recovery. Each item carries its own reservation pair; an item
 * that finished has already settled and released its pair, so a retry would
 * re-fetch that document, re-dial the embedding provider (which charges) and
 * settle against a reservation that no longer exists. The provider is paid twice
 * and the tenant's budget hears about it once.
 *
 * So a batch reports instead. A per-item failure is a line in the report, a
 * shared-resource failure stops the run and the rest report `skipped`, and either
 * way the job COMPLETES and the client decides whether to resubmit. Resubmitting
 * is an explicit, priced act; an automatic retry is not.
 *
 * It throws in exactly the two places the single ingest's job does, and for the
 * same reason: an unparseable payload and an unresolvable tenant. Nothing has run
 * and nothing has been released at either point, so a retry is the harmless kind.
 *
 * ## PARTIAL FAILURE IS A NORMAL OUTCOME
 *
 * The common failure of a batch is one unreachable URL in fifty. Failing the
 * whole run over it would make batches useless for the case they exist for, so an
 * item's failure is recorded against that item and the run continues. What stops
 * a run is a failure about something every remaining item ALSO depends on, which
 * {@link batchStopsOn} decides from a written set rather than from a guess.
 */

export interface AiBatchJobDeps {
  readonly ingestion: EmbeddingIngestionService
  /** Load the tenant named by the payload (the host's bound repository, live). */
  readonly resolveTenant: (tenantId: string) => Promise<TenantModelContract>
  /** Re-establish tenancy scope around the work. Live: core's `tenancy.run`. */
  readonly runScoped: <T>(tenant: TenantModelContract, fn: () => Promise<T>) => Promise<T>
  /** An abort signal for the run (live: the tenant-liveness watcher's). */
  readonly signal: AbortSignal
  readonly config: AiConfig | undefined
  readonly policyEngine?: AiPolicyEngine | undefined
  /** Build the audit sink for this job, given the digest of the policy that governed it. */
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
  /**
   * Publish the running counts. Live: BullMQ's `job.updateProgress`.
   *
   * Best-effort by contract and counts-only by shape. It is the one thing a
   * client can watch while a long batch runs, and it is still telemetry: a
   * progress write that fails must not fail the document it was describing, and
   * a progress value never carries a URL, a source name or an error message,
   * because it is stored in Redis under a retention nobody configured.
   */
  readonly reportProgress: (progress: BatchProgress) => Promise<void> | void
}

/** Run one submitted batch. Returns the per-item report; see the note above on why it does not throw. */
export async function runAiBatchJob(deps: AiBatchJobDeps, raw: unknown): Promise<AiBatchJobResult> {
  const parsed = parseBatchJobPayload(raw)
  if (!parsed.ok) {
    // No usable payload means no trustworthy tenant id, so there is nothing to
    // scope an audit row to and nothing to release.
    throw new AIException(
      'invalid_request',
      `Refusing the batch job: its payload did not parse (${parsed.reason}).`
    )
  }
  const payload = parsed.payload

  let tenant: TenantModelContract
  try {
    tenant = await deps.resolveTenant(payload.tenantId)
  } catch (error) {
    deps.emitMetric(payload.tenantId, AI_BATCH_FAILED_METRIC, 1)
    throw error
  }

  return deps.runScoped(tenant, async () => {
    const items = payload.items
    // N8. These were raw numbers, and `items.length` is one of the two in-repo writers that is an
    // integer by construction: the brand does not doubt it, it just insists the value came from the
    // one narrowing, so a fifth count added here cannot be filled from a payload field directly.
    await report(deps, {
      total: countOf(items.length),
      completed: countOf(0),
      failed: countOf(0),
      skipped: countOf(0),
    })

    // The re-gate, ONCE for the batch rather than once per item. A residency
    // posture is a property of the tenant, not of a document, so asking fifty
    // times would be fifty identical answers; and asking before the loop means a
    // tenant whose posture changed while queued spends nothing on the way to its
    // refusal.
    let policyDigest: string | null = null
    try {
      const policy = await deps.policyEngine?.forTenant(tenant)
      policyDigest = policy?.ok === true ? policy.policy.digest : null
      await enforceEmbeddingResidency(jobHostSeamScope(deps.signal), tenant, deps.config, policy)
    } catch (error) {
      return abandon(deps, payload, policyDigest, error)
    }

    const audit = deps.makeAudit(policyDigest)
    const reports: BatchItemReport[] = []
    const totals = { count: 0, inserted: 0, model: '', dimension: 0 }
    let ending: BatchRunEnding = { kind: 'walked' }

    for (const [index, item] of items.entries()) {
      // The cancellation is OBSERVED here, which is where the old code read the same flag and threw
      // the reading away. `walked` is the only ending a cancellation may overwrite, so a stop code
      // that already landed keeps its place: a run that stopped on `doc_fetch_blocked` and was then
      // revoked ended because of the code, which is the one an operator has to act on.
      if (ending.kind === 'walked' && deps.signal.aborted) ending = { kind: 'cancelled' }
      const startedAt = Date.now()
      const auditBase = {
        tenantId: payload.tenantId,
        // A BRAND CANNOT CROSS A QUEUE: the submit minted it and the payload carried the string.
        actorHash: storedPrincipalMac(payload.actorHash),
        // The same one-way hash the submit stamped THIS ITEM's intent row with, so
        // the two rows for one document carry the same `sourceHash` and join years
        // later. Per item, which is the whole reason a batch item has its own
        // `source` rather than sharing one with the batch.
        sourceHash: auditSourceMac(payload.tenantId, item.source),
      }

      if (ending.kind !== 'walked') {
        // One READING of the ending rather than a second interpretation of the field. The old
        // `stopped ?? 'request_aborted'` had to guess which of three outcomes it was looking at,
        // and the guess was wrong in exactly the case the nullable could not express.
        const reason = ending.kind === 'stopped' ? ending.code : 'request_aborted'
        // Never dialed, so its holds were never released by a run that owns them.
        await deps.ingestion.releaseOffloadHolds(holdsOf(item)).catch(() => {})
        // And its intent row is still open. An intent with nothing closing it is
        // how the chain says "a worker died holding this", which is exactly the
        // wrong thing to say about a document nobody touched.
        await auditItemFailure(audit, auditBase, payload.model, reason)
        reports.push({ index: countOf(index), outcome: 'skipped', reason, inserted: countOf(0) })
        deps.emitMetric(payload.tenantId, AI_BATCH_ITEM_SKIPPED_METRIC, 1)
        await report(deps, progressOf(items.length, reports))
        continue
      }

      try {
        const result = await deps.ingestion.runOffloaded(
          tenant,
          {
            source: item.source,
            sourceUrl: item.sourceUrl,
            metadata: item.metadata,
            model: payload.model ?? undefined,
            actorHash: payload.actorHash,
          },
          holdsOf(item),
          deps.signal
        )

        totals.count += result.count
        totals.inserted += result.inserted
        if (totals.model === '') totals.model = result.model
        if (totals.dimension === 0) totals.dimension = result.dimension

        // The completion row. Its failure is handled below rather than swallowed:
        // the rows exist, so the item did complete, and the batch stops because
        // every document after it would be embedded just as unattributably.
        let unattributed: string | null = null
        try {
          await audit.append({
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
        } catch (error) {
          unattributed = codeOf(error)
          ending = { kind: 'stopped', code: unattributed }
        }

        reports.push({
          index: countOf(index),
          outcome: 'completed',
          // Non-null on a completed item means exactly one thing: the rows landed
          // and the audit row did not. Reporting it as a failure would be the
          // opposite lie to reporting it as clean.
          reason: unattributed,
          inserted: countOf(result.inserted),
        })
        deps.emitMetric(payload.tenantId, AI_BATCH_ITEM_COMPLETED_METRIC, 1)
      } catch (error) {
        const code = codeOf(error)
        await auditItemFailure(audit, auditBase, payload.model, code)
        reports.push({
          index: countOf(index),
          outcome: 'failed',
          reason: code,
          inserted: countOf(0),
        })
        deps.emitMetric(payload.tenantId, AI_BATCH_ITEM_FAILED_METRIC, 1)
        if (batchStopsOn(code)) ending = { kind: 'stopped', code }
      }

      await report(deps, progressOf(items.length, reports))
    }

    // The one run-level emit, out of the total map. There is no nullable left whose absence could
    // be read as success: reaching this line requires an ending value, and every ending names its
    // own series.
    deps.emitMetric(payload.tenantId, BATCH_RUN_METRIC[ending.kind], 1)
    return summarizeBatch(reports, totals)
  })
}

/**
 * A refusal that lands before any document ran: give every hold back, close every
 * intent row, and report the batch as entirely skipped.
 *
 * Reported rather than thrown for the reason at the top of this file. Throwing
 * here would be safe on the FIRST failure (nothing has been settled), and unsafe
 * on the retry: the holds are released by then, so the retried run would embed
 * fifty documents against reservations that no longer exist and meter none of it.
 */
async function abandon(
  deps: AiBatchJobDeps,
  payload: AiBatchJobPayload,
  policyDigest: string | null,
  error: unknown
): Promise<AiBatchJobResult> {
  const { items, tenantId } = { items: payload.items, tenantId: payload.tenantId }
  const code = codeOf(error)
  const audit = deps.makeAudit(policyDigest)
  const reports: BatchItemReport[] = []

  for (const [index, item] of items.entries()) {
    await deps.ingestion.releaseOffloadHolds(holdsOf(item)).catch(() => {})
    await auditItemFailure(
      audit,
      {
        tenantId,
        actorHash: storedPrincipalMac(payload.actorHash),
        sourceHash: auditSourceMac(tenantId, item.source),
      },
      payload.model,
      code
    )
    reports.push({ index: countOf(index), outcome: 'skipped', reason: code, inserted: countOf(0) })
    deps.emitMetric(tenantId, AI_BATCH_ITEM_SKIPPED_METRIC, 1)
  }

  deps.emitMetric(tenantId, AI_BATCH_FAILED_METRIC, 1)
  await report(deps, progressOf(items.length, reports))
  return summarizeBatch(reports, { count: 0, inserted: 0, model: '', dimension: 0 })
}

/**
 * Best-effort failure attribution per item, mirroring the single job's: an audit
 * failure must never mask the outcome it was describing, and when the audit
 * ITSELF is what broke, re-auditing only breaks again and double-trips the guard
 * the writer already tripped.
 */
async function auditItemFailure(
  audit: AiEmbeddingAuditSink,
  base: { tenantId: string; actorHash: PrincipalMac | null; sourceHash: SourceMac | null },
  model: string | null,
  code: string | null
): Promise<void> {
  if (code === 'audit_write_failed') return
  try {
    await audit.append({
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
    /* best-effort: never let a failed failure-audit mask what it was recording */
  }
}

/** Publish progress without ever letting it break the run it describes. */
async function report(deps: AiBatchJobDeps, progress: BatchProgress): Promise<void> {
  try {
    await deps.reportProgress(progress)
  } catch {
    /* best-effort: progress is telemetry, and telemetry never fails the work */
  }
}

function progressOf(total: number, reports: readonly BatchItemReport[]): BatchProgress {
  return {
    total: countOf(total),
    completed: countOf(reports.filter((item) => item.outcome === 'completed').length),
    failed: countOf(reports.filter((item) => item.outcome === 'failed').length),
    skipped: countOf(reports.filter((item) => item.outcome === 'skipped').length),
  }
}

function holdsOf(item: AiBatchJobItem): OffloadHolds {
  return { tokenReservation: item.tokenReservation, costReservation: item.costReservation }
}

/** The reportable code for a thrown error. A CODE, never a message: a message can carry a URL. */
function codeOf(error: unknown): string {
  return error instanceof AIException ? error.aiCode : 'error'
}
