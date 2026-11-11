import { emitAiGuardEvent } from '../guards/ai_guard_audit.js'
import AIException from '../runtime/ai_exception.js'
import { hashAuditPrincipal } from '../audit/audit_seam.js'
import type ConversationMemoryService from '../chat/conversation_memory_service.js'
import type VectorStoreService from '../retrieval/vector_store_service.js'
import type AiIdempotencyService from '../async/idempotency.js'
import type { AiRedisLock } from '../runtime/redis_seam.js'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'

/**
 * The compliance orchestrator: composes the existing purge seams into
 * GDPR-grade erasure of a tenant's or a principal's AI data.
 *
 * Design (locked across three reviews):
 *  - `bumpEpoch` runs FIRST (the cache gate: it neutralizes the most-live PII,
 *    the raw response frames, and is verifiably fail-closed). Then memory, then the
 *    companion sessions beside it in Redis, then embeddings. Every step is best-effort-CONTINUE with an HONEST per-step
 *    summary (`ok` | `failed` | `skipped`), so a failure in one store never
 *    silently skips the others and never falsely claims success. All
 *    deletes are idempotent, so a non-zero exit + retry converges.
 *  - Vector work runs inside `tenancy.run(tenant)` so the raw-SQL ContextSeal
 *    ACTIVELY protects against a wrong tenant; a per-tenant Redis lock
 *    stops two concurrent purges double-firing the audit + counters.
 *  - The admin action is recorded via the KERNEL audit best-effort,
 *    never the fail-closed AI chain (which would throw AFTER data is gone).
 *  - The auto-purge path (tenant lifecycle) is NON-throwing but emits
 *    `guard.ai_auto_purge_failed` + a metric, so a silent failed erasure is
 *    impossible.
 *
 * Stateful only through its injected seams (a container singleton), and it never
 * value-imports the eager core barrel: `tenancy.run` and the kernel audit arrive
 * as narrow injected deps.
 */

/** Per-tenant integer metrics (never carrying content). */
export const AI_PURGE_TOTAL_METRIC = 'ai_purge_total'
export const AI_PURGE_FAILURES_METRIC = 'ai_purge_failures'
export const AI_PURGE_KEYS_DELETED_METRIC = 'ai_purge_keys_deleted'
export const AI_DELETE_BY_ACTOR_COUNT_METRIC = 'ai_delete_by_actor_count'
export const AI_AUTO_PURGE_FAILURES_METRIC = 'ai_auto_purge_failures'

/** How long the per-tenant purge dedup lock lives (long enough to cover a big batched erasure). */
const PURGE_LOCK_TTL_MS = 10 * 60 * 1000

/**
 * The purge's own dedup lock namespace.
 *
 * A named constant rather than a literal spelled twice, because every Redis namespace
 * this package writes has to be declarable: `check-ai-purge-covers-stores` discovers
 * them from `const NAME = 'ai:…'` and requires a written erasure decision for each, and
 * a key assembled inline is one the guard cannot see and nobody has decided about. This
 * one survives an erasure, which is recorded there with its reason.
 */
const PURGE_LOCK_KEY_PREFIX = 'ai:purge:lock'

export type PurgeScope = 'tenant' | 'user' | 'source'
export type PurgeStepName =
  | 'epoch'
  | 'memory'
  | 'embeddings'
  | 'companion'
  | 'feedback'
  | 'action_ledger'
export type PurgeStepStatus = 'ok' | 'failed' | 'skipped'

/** One step of a purge, with its outcome: the honest, PII-free unit of the summary. */
export interface PurgeStep {
  readonly step: PurgeStepName
  readonly status: PurgeStepStatus
  /** Rows/keys removed (present on an `ok` delete). */
  readonly count?: number | undefined
  /** A short reason code on `failed`/`skipped` (never content). */
  readonly code?: string
}

export interface PurgeSummary {
  readonly tenantId: string
  readonly scope: PurgeScope
  readonly steps: readonly PurgeStep[]
  /** True iff no step failed. The command exits non-zero when false. */
  readonly ok: boolean
}

export interface AiCompliancePurgeOptions {
  /** The operator identity for the kernel audit row. */
  readonly actorId?: string | null
  /** Run a FULL audit-chain verify and fold its result into the audit metadata. Default off (a full walk is O(n)). */
  readonly verifyChain?: boolean
}

/**
 * The companion session store, reduced to the two calls an erasure makes.
 *
 * A narrow seam rather than the store itself, and that is not tidiness. A user-scoped
 * companion erasure has to turn a raw principal into the keyed MAC the record was
 * written under, and the key for that MAC lives with the app key in the provider, not
 * in the store. Naming the seam by what it does lets the provider close over the
 * derivation once, keeps this service free of any crypto it would only be passing
 * through, and gives a spec two functions to fake instead of a Redis client.
 *
 * Required, not optional, and never gated on `config.ai.companion.enabled`. A host
 * that turns the feature off still has whatever sessions were written while it was
 * on, and every one of them is somebody's document. A purge that skipped them because
 * a flag reads false today would leave exactly the data an erasure request is about.
 * The cost of running it against a tenant that never used the feature is three SCANs
 * that match nothing.
 */
export interface AiCompanionPurgeSeam {
  /** Erase every companion key a tenant owns. Returns keys removed. */
  purgeTenant(tenantId: string): Promise<number>
  /** Erase one principal's companion sessions within a tenant. Returns keys removed. */
  purgeUser(tenantId: string, principal: string): Promise<number>
}

/**
 * A backoffice-resident store that a tenant erasure must clear.
 *
 * These are the ones the tenant schema drop does NOT take with it. `backoffice`
 * is shared and survives `tenant:purge-expired`, so a row keyed by `tenant_id`
 * there outlives the tenant exactly the way a Redis key does — which is why the
 * lifecycle auto-purge has to clear them too, and why it is no longer accurate to
 * describe that path as Redis-only.
 *
 * REQUIRED on the deps rather than optional, deliberately. An optional purge seam
 * is one nobody notices is unwired: the action ledger shipped a `purgeTenant`
 * documented as "the purge seam" and went the whole of its life with no caller,
 * so a tenant erasure left its rows behind and every summary said `ok`. Requiring
 * it makes the compiler name every construction site the day a store is added.
 */
export interface AiBackofficePurgeSeam {
  /** Erase every row a tenant owns in this store. Returns rows removed. */
  purgeTenant(tenantId: string): Promise<number>
}

export interface AiComplianceDeps {
  readonly memory: ConversationMemoryService
  readonly vectorStore: VectorStoreService
  readonly idempotency: AiIdempotencyService
  readonly companion: AiCompanionPurgeSeam
  /** The correction loop's store (`backoffice.ai_extraction_feedback`). */
  readonly feedback: AiBackofficePurgeSeam
  /** The action-tool at-most-once ledger (`backoffice.ai_action_ledger`). */
  readonly actionLedger: AiBackofficePurgeSeam
  /** Run `fn` with `tenant` bound as the active tenancy scope (kernel `tenancy.run`), so the vector ContextSeal actively protects. */
  readonly runScoped: <T>(tenant: TenantModelContract, fn: () => Promise<T>) => Promise<T>
  /** Whether embeddings are configured; when false the vector step is skipped (no table to purge). */
  readonly embeddingsEnabled: boolean
  /** Raw Redis accessor (the `'redis'` binding) for the per-tenant purge dedup lock. */
  readonly getRedis: () => Promise<AiRedisLock>
  /** Best-effort kernel audit of the admin action; absent ⇒ no audit row. */
  readonly auditLog?: (options: {
    tenantId: string
    actorType: 'admin'
    actorId: string | null
    action: string
    metadata: Record<string, unknown>
  }) => Promise<unknown>
  /** Full AI-audit-chain verify (AiAuditWriter.verify), used only under `verifyChain`. */
  readonly verifyAuditChain?:
    | ((tenantId: string) => Promise<{ ok: boolean; checked: number }>)
    | undefined
  /** Per-tenant integer metric sink (MetricsService.emitMetric). */
  readonly metric?: (tenantId: string, name: string, value: number) => void
  /** Metadata-only warn log (never content). */
  readonly warn?: (message: string) => void
}

export default class AiComplianceService {
  readonly #deps: AiComplianceDeps

  constructor(deps: AiComplianceDeps) {
    this.#deps = deps
  }

  /**
   * Erase ALL of a tenant's AI data: cache epoch, conversation memory, companion
   * sessions, every embedding, the extraction corrections and the action ledger.
   *
   * The last two are backoffice-resident, so unlike the tenant schema they are not
   * carried away by `tenant:purge-expired` and have to be deleted by name. The
   * hash-chained audit log is the one store that deliberately survives: it is
   * non-PII evidence that something happened, and the docs say so.
   */
  async purgeTenant(
    tenant: TenantModelContract,
    opts: AiCompliancePurgeOptions = {}
  ): Promise<PurgeSummary> {
    return this.#run(
      tenant,
      'tenant',
      opts,
      { principalHash: null, sourceHash: null },
      async (steps) => {
        await this.#step(steps, 'epoch', () => this.#deps.idempotency.bumpEpoch(tenant.id))
        if (!this.#gateOpen(steps)) return
        await this.#step(steps, 'memory', () => this.#deps.memory.purgeTenant(tenant.id))
        await this.#step(steps, 'companion', () => this.#deps.companion.purgeTenant(tenant.id))
        await this.#step(steps, 'feedback', () => this.#deps.feedback.purgeTenant(tenant.id))
        await this.#step(steps, 'action_ledger', () =>
          this.#deps.actionLedger.purgeTenant(tenant.id)
        )
        await this.#embeddingsStep(steps, () =>
          this.#deps.runScoped(tenant, () => this.#deps.vectorStore.purgeTenant(tenant))
        )
      }
    )
  }

  /**
   * Per-user right-to-erasure, across three stores that identify the same person
   * three different ways.
   *
   * Memory keys off the RAW principal. Embeddings key off its SHA-256 `actor` hash.
   * Companion sessions carry BOTH a keyed MAC of the principal and that same hash
   * inside the record, and match on either. One value must not be made to feed all
   * three, or two of the erasures silently no-op while the summary says `ok`. The
   * caller passes the raw principal and each seam derives what it needs.
   */
  async purgeUser(
    tenant: TenantModelContract,
    rawPrincipal: string,
    opts: AiCompliancePurgeOptions = {}
  ): Promise<PurgeSummary> {
    const actorHash = hashAuditPrincipal(rawPrincipal)
    return this.#run(
      tenant,
      'user',
      opts,
      { principalHash: actorHash, sourceHash: null },
      async (steps) => {
        await this.#step(steps, 'epoch', () => this.#deps.idempotency.bumpEpoch(tenant.id))
        if (!this.#gateOpen(steps)) return
        await this.#step(steps, 'memory', () =>
          this.#deps.memory.purgeUser(tenant.id, rawPrincipal)
        )
        // Above the embeddings block on purpose: the `no_principal` branch below
        // returns early, so a companion step written after it would silently stop
        // being emitted the day that branch is reachable.
        await this.#step(steps, 'companion', () =>
          this.#deps.companion.purgeUser(tenant.id, rawPrincipal)
        )
        if (actorHash === null) {
          steps.push({ step: 'embeddings', status: 'skipped', code: 'no_principal' })
          return
        }
        await this.#embeddingsStep(steps, () =>
          this.#deps.runScoped(tenant, () =>
            this.#deps.vectorStore.deleteByActor(tenant, actorHash)
          )
        )
      }
    )
  }

  /** Erase one document's embeddings (per-source erasure); bumps the cache epoch too, since a cached answer may quote it. */
  async purgeSource(
    tenant: TenantModelContract,
    source: string,
    opts: AiCompliancePurgeOptions = {}
  ): Promise<PurgeSummary> {
    const sourceHash = hashAuditPrincipal(source)
    return this.#run(tenant, 'source', opts, { principalHash: null, sourceHash }, async (steps) => {
      await this.#step(steps, 'epoch', () => this.#deps.idempotency.bumpEpoch(tenant.id))
      if (!this.#gateOpen(steps)) return
      await this.#embeddingsStep(steps, () =>
        this.#deps.runScoped(tenant, () => this.#deps.vectorStore.deleteBySource(tenant, source))
      )
    })
  }

  /**
   * The tenant-lifecycle auto-purge: everything that OUTLIVES the tenant schema.
   *
   * On `tenant_deleted` the schema is already dropped, so there is no vector call,
   * and on `tenant_anonymized` embeddings are kept by design. What is left is
   * everything stored somewhere the drop does not reach: Redis (the cache epoch,
   * conversation memory, companion sessions) and the shared `backoffice` schema
   * (the extraction corrections and the action ledger). This used to say
   * "Redis-resident data ONLY", which was true when it was written and stopped
   * being true the moment this package put a tenant-keyed row in backoffice.
   * NON-throwing (the core command already committed), but a
   * failure emits `guard.ai_auto_purge_failed` + a metric so it is never silent.
   */
  async autoPurge(
    tenant: TenantModelContract,
    trigger: 'tenant_deleted' | 'tenant_anonymized'
  ): Promise<void> {
    try {
      const steps: PurgeStep[] = []
      await this.#step(steps, 'epoch', () => this.#deps.idempotency.bumpEpoch(tenant.id))
      if (this.#gateOpen(steps)) {
        await this.#step(steps, 'memory', () => this.#deps.memory.purgeTenant(tenant.id))
        await this.#step(steps, 'companion', () => this.#deps.companion.purgeTenant(tenant.id))
        await this.#step(steps, 'feedback', () => this.#deps.feedback.purgeTenant(tenant.id))
        await this.#step(steps, 'action_ledger', () =>
          this.#deps.actionLedger.purgeTenant(tenant.id)
        )
      }
      const ok = steps.every((s) => s.status !== 'failed')
      this.#metric(tenant.id, AI_PURGE_TOTAL_METRIC, 1)
      await this.#auditPurge(
        tenant,
        'tenant',
        steps,
        ok,
        { actorId: `lifecycle:${trigger}` },
        {
          principalHash: null,
          sourceHash: null,
        }
      )
      if (!ok) this.#autoPurgeFailed(tenant, trigger, steps)
    } catch {
      // A step-runner throw is already caught inside #step; this guards anything
      // unexpected (e.g. a metric throw) so the listener never rejects.
      this.#autoPurgeFailed(tenant, trigger, [])
    }
  }

  // --- internals -----------------------------------------------------------

  async #run(
    tenant: TenantModelContract,
    scope: PurgeScope,
    opts: AiCompliancePurgeOptions,
    hashes: { principalHash: string | null; sourceHash: string | null },
    body: (steps: PurgeStep[]) => Promise<void>
  ): Promise<PurgeSummary> {
    const lock = await this.#acquireLock(tenant.id)
    if (lock === 'held') {
      this.#deps.warn?.('[ai] a purge for this tenant is already running; skipping the duplicate')
      return {
        tenantId: tenant.id,
        scope,
        steps: [{ step: 'epoch', status: 'skipped', code: 'purge_in_progress' }],
        ok: false,
      }
    }
    try {
      const steps: PurgeStep[] = []
      await body(steps)
      return this.#finish(tenant, scope, steps, opts, hashes)
    } finally {
      if (lock === 'acquired') await this.#releaseLock(tenant.id)
    }
  }

  /**
   * The `bumpEpoch` gate: the cache-epoch rotation runs FIRST and
   * must succeed before any store is deleted. If it failed, the deletes are not
   * attempted: a clean abort (nothing half-done) that the operator retries, so
   * a purge never starts without first making pre-purge responses unreachable.
   */
  #gateOpen(steps: PurgeStep[]): boolean {
    return !steps.some((s) => s.step === 'epoch' && s.status === 'failed')
  }

  /** Run one delete/epoch step, recording ok/failed/skipped without ever throwing out. */
  async #step(
    steps: PurgeStep[],
    name: PurgeStepName,
    run: () => Promise<number | void>
  ): Promise<void> {
    try {
      const count = await run()
      steps.push({ step: name, status: 'ok', count: typeof count === 'number' ? count : undefined })
    } catch (error) {
      const code = error instanceof AIException ? error.aiCode : undefined
      // Attach a partial deleted count when a mid-scan memory purge threw.
      const partial = (error as { deletedCount?: number } | null)?.deletedCount
      steps.push({
        step: name,
        status: 'failed',
        count: typeof partial === 'number' ? partial : undefined,
        code: code ?? 'error',
      })
    }
  }

  /** The embeddings step: skipped when embeddings are unconfigured, or when a rowscope tenant has none. */
  async #embeddingsStep(steps: PurgeStep[], run: () => Promise<number>): Promise<void> {
    if (!this.#deps.embeddingsEnabled) {
      steps.push({ step: 'embeddings', status: 'skipped', code: 'embeddings_not_configured' })
      return
    }
    try {
      const count = await run()
      steps.push({ step: 'embeddings', status: 'ok', count })
    } catch (error) {
      const code = error instanceof AIException ? error.aiCode : undefined
      // A rowscope tenant physically has no embeddings table, so a refusal
      // there is "nothing to purge", not a failure.
      const status: PurgeStepStatus = code === 'rowscope_unsupported' ? 'skipped' : 'failed'
      steps.push({ step: 'embeddings', status, code: code ?? 'error' })
    }
  }

  async #finish(
    tenant: TenantModelContract,
    scope: PurgeScope,
    steps: PurgeStep[],
    opts: AiCompliancePurgeOptions,
    hashes: { principalHash: string | null; sourceHash: string | null }
  ): Promise<PurgeSummary> {
    const ok = steps.every((s) => s.status !== 'failed')
    this.#metric(tenant.id, AI_PURGE_TOTAL_METRIC, 1)
    if (!ok) this.#metric(tenant.id, AI_PURGE_FAILURES_METRIC, 1)
    // Memory and companion keys land on ONE counter rather than two, because the
    // counter answers "how much did this erasure actually remove from Redis" and
    // splitting it would mean an operator adding two series to ask that. A partial
    // count from a failed step is included deliberately: it is what was deleted.
    const redisKeys =
      (steps.find((s) => s.step === 'memory')?.count ?? 0) +
      (steps.find((s) => s.step === 'companion')?.count ?? 0)
    if (redisKeys > 0) this.#metric(tenant.id, AI_PURGE_KEYS_DELETED_METRIC, redisKeys)
    const embDeleted = steps.find((s) => s.step === 'embeddings')?.count ?? 0
    if (scope === 'user' && embDeleted > 0) {
      this.#metric(tenant.id, AI_DELETE_BY_ACTOR_COUNT_METRIC, embDeleted)
    }
    await this.#auditPurge(tenant, scope, steps, ok, opts, hashes)
    return { tenantId: tenant.id, scope, steps, ok }
  }

  /** Best-effort kernel audit of the purge action. A write failure warns + counts, never flips the purge. */
  async #auditPurge(
    tenant: TenantModelContract,
    scope: PurgeScope,
    steps: PurgeStep[],
    ok: boolean,
    opts: AiCompliancePurgeOptions,
    hashes: { principalHash: string | null; sourceHash: string | null }
  ): Promise<void> {
    const auditLog = this.#deps.auditLog
    if (!auditLog) return
    let chain: { ok: boolean; checked: number } | undefined
    if (opts.verifyChain && this.#deps.verifyAuditChain) {
      try {
        chain = await this.#deps.verifyAuditChain(tenant.id)
      } catch {
        // Best-effort: a verify failure must not fail the purge audit.
      }
    }
    const metadata: Record<string, unknown> = {
      scope,
      ok,
      steps: steps.map((s) => ({
        step: s.step,
        status: s.status,
        count: s.count ?? null,
        code: s.code ?? null,
      })),
      principalHash: hashes.principalHash, // already a one-way SHA-256, non-PII
      sourceHash: hashes.sourceHash,
      chainVerified: chain ? chain.ok : null,
      chainChecked: chain ? chain.checked : null,
    }
    try {
      await auditLog({
        tenantId: tenant.id,
        actorType: 'admin',
        actorId: opts.actorId ?? null,
        action: 'ai.purge',
        metadata,
      })
    } catch {
      this.#metric(tenant.id, AI_PURGE_FAILURES_METRIC, 1)
      this.#deps.warn?.('[ai] the ai.purge audit row could not be written (best-effort)')
    }
  }

  #autoPurgeFailed(tenant: TenantModelContract, trigger: string, steps: PurgeStep[]): void {
    const failed = steps
      .filter((s) => s.status === 'failed')
      .map((s) => s.step)
      .join(',')
    emitAiGuardEvent('guard.ai_auto_purge_failed', {
      tenantId: tenant.id,
      metadata: { trigger: trigger.slice(0, 64), failed: failed.slice(0, 64) || 'unknown' },
    })
    this.#metric(tenant.id, AI_AUTO_PURGE_FAILURES_METRIC, 1)
    this.#deps.warn?.(
      `[ai] auto-purge (${trigger}) failed for a tenant; see guard.ai_auto_purge_failed`
    )
  }

  async #acquireLock(tenantId: string): Promise<'acquired' | 'held' | 'unavailable'> {
    try {
      const redis = await this.#deps.getRedis()
      const res = await redis.set(
        `${PURGE_LOCK_KEY_PREFIX}:${tenantId}`,
        '1',
        'NX',
        'PX',
        PURGE_LOCK_TTL_MS
      )
      return res === 'OK' ? 'acquired' : 'held'
    } catch {
      // Redis down: proceed WITHOUT the lock rather than block a lawful erasure.
      this.#deps.warn?.('[ai] purge dedup lock unavailable; proceeding without it')
      return 'unavailable'
    }
  }

  async #releaseLock(tenantId: string): Promise<void> {
    try {
      const redis = await this.#deps.getRedis()
      await redis.del(`${PURGE_LOCK_KEY_PREFIX}:${tenantId}`)
    } catch {
      // Best-effort: a stale lock self-expires at PURGE_LOCK_TTL_MS.
    }
  }

  #metric(tenantId: string, name: string, value: number): void {
    try {
      this.#deps.metric?.(tenantId, name, value)
    } catch {
      // A metric write must never touch the purge path.
    }
  }
}
