import { AI_GUARD_METADATA_MAX_CHARS, emitAiGuardEvent } from '../guards/ai_guard_audit.js'
import AIException from '../runtime/ai_exception.js'
import {
  auditPrincipalMac,
  auditSourceMac,
  principalMacSelectors,
  type PrincipalMac,
  type SourceMac,
} from '../audit/audit_seam.js'
import type { PurgeIntent } from './commands/purge_intent.js'
import { assertNever } from '@adonisjs-lasagna/sol/sdk'
import type ConversationMemoryService from '../chat/conversation_memory_service.js'
import type VectorStoreService from '../retrieval/vector_store_service.js'
import type AiIdempotencyService from '../async/idempotency.js'
import type { AiRedisLock } from '../runtime/redis_seam.js'
import type { AiPurgeLeaseSeam } from './purge_lease.js'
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

/**
 * The purge's own lease namespace.
 *
 * A named constant rather than a literal spelled twice, because every Redis namespace
 * this package writes has to be declarable: `check-ai-purge-covers-stores` discovers
 * them from `const NAME = 'ai:…'` and requires a written erasure decision for each, and
 * a key assembled inline is one the guard cannot see and nobody has decided about. This
 * one survives an erasure, which is recorded there with its reason.
 */
export const PURGE_LOCK_KEY_PREFIX = 'ai:purge:lock'

export type PurgeScope = 'tenant' | 'user' | 'source'

/**
 * Every purge step, IN THE ORDER A PLAN RUNS THEM, which is why this is a tuple and
 * not a set.
 *
 * The vocabulary is derived from the order rather than the other way round, so a new
 * step cannot exist without a position, and `Record<PurgeStepName, …>` then refuses to
 * compile until it also has a descriptor. Reading the order off `Object.keys` of the
 * descriptor table instead would make a correctness-bearing sequence depend on a
 * property-order rule nobody declared.
 *
 * The epoch rotation is first because its whole purpose is to make pre-purge responses
 * unreachable before anything is deleted, and embeddings are last because they are the
 * one tenant-schema store, so a dropped schema ends the plan rather than interrupting
 * it.
 */
export const PURGE_STEP_ORDER = [
  'epoch',
  'memory',
  'companion',
  'feedback',
  'action_ledger',
  'embeddings',
] as const

export type PurgeStepName = (typeof PURGE_STEP_ORDER)[number]
export type PurgeStepStatus = 'ok' | 'failed' | 'skipped'

/**
 * Where a store physically keeps its rows, which is the only thing that decides
 * whether a dropped tenant schema already took them with it.
 *
 * `backoffice` is the one that matters: it is SHARED, so a row keyed by `tenant_id`
 * there outlives the tenant exactly the way a Redis key does, and forever, unless
 * something deletes it by name.
 */
export type PurgeResidency = 'redis' | 'backoffice' | 'tenant-schema'

/**
 * What a purge is keyed by, as one member per scope rather than one record with
 * nullable fields.
 *
 * The three user-scoped stores identify the same person three different ways and that
 * is not an accident to be smoothed over: memory and companion sessions key off the
 * RAW principal, embeddings off its SHA-256 `actor` hash. One value made to feed all
 * three is how two of the erasures silently no-op while the summary says `ok`.
 *
 * Carrying them as a discriminated union rather than as four nullable fields is what
 * removes the whole class. A tenant purge has no principal to read, so there is no
 * field to read it from; a user purge carries BOTH forms, each non-null, so a store
 * takes the one it needs with no assertion and no precondition check. The dead
 * `actorHash === null` arm this replaces was a branch no caller could reach, since
 * `purgeUser` takes a non-optional principal, kept alive against the day it became
 * reachable. It is now unrepresentable instead of merely unreached.
 */
export type PurgeSelector =
  | { readonly scope: 'tenant'; readonly tenant: TenantModelContract }
  | {
      readonly scope: 'user'
      readonly tenant: TenantModelContract
      readonly rawPrincipal: string
      /**
       * EVERY selector that could reach this person's rows, one per LIVE derivation, and a LIST
       * rather than a value for the reason A7's fix-order row gives. The erasure derives its
       * selector at call time while the stores hold whatever derivation wrote each row, so a
       * single digest reaches only today's rows and leaves the older ones behind while the
       * summary says `ok`. There is one member today and the shape is what matters: it comes
       * from `principalMacSelectors`, which maps the version vocabulary, so the day a second
       * derivation lands no call site here has to be found and changed.
       */
      readonly principalHashes: readonly PrincipalMac[]
    }
  | {
      readonly scope: 'source'
      readonly tenant: TenantModelContract
      readonly source: string
      readonly sourceHash: SourceMac
    }

/**
 * One store's delete per scope, each taking exactly the selector its scope carries.
 *
 * Mapped over `PurgeScope`, so a fourth scope is a compile error in every descriptor
 * rather than a silently missing arm, and `Extract` is what hands each cell the
 * narrowed member: the `user` cell cannot be written against a tenant selector, and
 * nothing in the table can reach a principal on a scope that has none.
 */
export type PurgeRuns = {
  readonly [S in PurgeScope]:
    | ((
        deps: AiComplianceDeps,
        selector: Extract<PurgeSelector, { scope: S }>
      ) => Promise<number | void>)
    | null
}

/**
 * What a store declares about itself, in the one place the decision is made.
 *
 * `run` is total over the three scopes: a `null` cell means this store has no delete
 * for that scope and is therefore not in that scope's plan, which is a different fact
 * from "its delete failed" and from "nobody wrote it down". A fourth `PurgeScope`
 * member is a compile error in every descriptor rather than a silently missing arm.
 */
export interface PurgeStoreDescriptor {
  readonly residency: PurgeResidency
  /**
   * The steps that must have succeeded before this one is attempted. A precondition
   * that failed produces a recorded `skipped`, never silence and never an absence.
   */
  readonly requires: readonly PurgeStepName[]
  /**
   * A CONFIGURATION precondition, kept apart from `requires` because it is a different
   * fact with a different remedy: `requires` is "an earlier step failed in this run",
   * this is "the host never wired this store". Both produce a recorded `skipped`, and
   * conflating them would send an operator to look at Redis when the answer is a config
   * block that was never filled in.
   */
  readonly configured: {
    readonly test: (deps: AiComplianceDeps) => boolean
    readonly code: string
  } | null
  /**
   * The AI error codes from this store's own delete that mean "nothing to purge here"
   * rather than "the purge failed". A refusal a host cannot act on is not a failure.
   */
  readonly skipOnCodes: readonly string[]
  /**
   * Whether this store's rows belong to a PERSON, as opposed to belonging to a tenant.
   *
   * It is declared rather than derived because nothing can derive it: whether a column
   * holds somebody's data is a judgement about content, not a property of a schema. What
   * declaring it buys is that `ai_purge_plan_is_total.spec.ts` refuses a store marked
   * `true` whose `run.user` cell is `null`, which makes the action ledger's own history
   * unrepeatable. That store held the handler's output unredacted from the day it shipped
   * and had no column to match a person by, so a per-user erasure completed, reported
   * `ok`, and left the row behind: a missing MECHANISM read as an absence of subject, and
   * a comment in a spec said so in as many words. The next store to hold a person's data
   * cannot be wired that way without the oracle naming it.
   */
  readonly holdsPrincipalData: boolean
  readonly run: PurgeRuns
}

/**
 * Every store an erasure must reach, and what each one depends on.
 *
 * This table replaces four hand-written sequences whose coupling was an accident of
 * line order. The defect it closes is that a single `if (!gateOpen) return` after the
 * epoch rotation protected the set of stores that happened to be written below it:
 * the two `backoffice` deletes sat there for no reason, so one Redis blip during a
 * tenant deletion abandoned them permanently in a SHARED schema, while a destroyed
 * schema removed the only remedy. The dependency is data now, and moving it is an
 * edit somebody has to justify in review.
 *
 * **`requires: ['epoch']` is a human judgement and this is where it is argued.**
 * `19-execution.md`'s analysis describes the rule as the epoch rotation for
 * Redis-resident stores and empty for everything else. Taken literally that is wrong
 * for embeddings, and the service's own `purgeSource` docblock is what refutes it: the
 * rotation exists to make pre-purge responses unreachable, and a cached answer can
 * quote an embedding exactly as it can quote a remembered turn. So the test is not
 * residency, it is whether a store's content can appear inside a cached answer.
 * Memory, companion sessions and embeddings can; the extraction corrections and the
 * action ledger cannot, being correction and control records that no answer quotes.
 * That keeps today's behaviour for the three that were already behind the gate and
 * decouples exactly the two that never needed it, which is the whole finding.
 *
 * Nothing proves the judgement. What the table guarantees is that it is written once
 * and enforced everywhere, instead of being re-derived from line order in four places.
 */
export const AI_PURGE_STORES: Record<PurgeStepName, PurgeStoreDescriptor> = {
  epoch: {
    residency: 'redis',
    requires: [],
    configured: null,
    skipOnCodes: [],
    holdsPrincipalData: false,
    run: {
      tenant: (deps, sel) => deps.idempotency.bumpEpoch(sel.tenant.id),
      user: (deps, sel) => deps.idempotency.bumpEpoch(sel.tenant.id),
      source: (deps, sel) => deps.idempotency.bumpEpoch(sel.tenant.id),
    },
  },
  memory: {
    residency: 'redis',
    requires: ['epoch'],
    configured: null,
    skipOnCodes: [],
    holdsPrincipalData: true,
    run: {
      tenant: (deps, sel) => deps.memory.purgeTenant(sel.tenant.id),
      // The RAW principal: memory keys off the identifier itself.
      user: (deps, sel) => deps.memory.purgeUser(sel.tenant.id, sel.rawPrincipal),
      source: null,
    },
  },
  companion: {
    residency: 'redis',
    requires: ['epoch'],
    // Never gated on `config.ai.companion.enabled`: a host that turned the feature
    // off still has whatever sessions were written while it was on, and every one of
    // them is somebody's document. The cost against a tenant that never used it is
    // three SCANs that match nothing.
    configured: null,
    skipOnCodes: [],
    holdsPrincipalData: true,
    run: {
      tenant: (deps, sel) => deps.companion.purgeTenant(sel.tenant.id),
      // Also the RAW principal: the record carries both a keyed MAC of it and the
      // hash, and the seam matches on either, so it derives what it needs itself.
      user: (deps, sel) => deps.companion.purgeUser(sel.tenant.id, sel.rawPrincipal),
      source: null,
    },
  },
  feedback: {
    residency: 'backoffice',
    requires: [],
    configured: null,
    skipOnCodes: [],
    holdsPrincipalData: false,
    run: {
      tenant: (deps, sel) => deps.feedback.purgeTenant(sel.tenant.id),
      user: null,
      source: null,
    },
  },
  action_ledger: {
    residency: 'backoffice',
    requires: [],
    configured: null,
    skipOnCodes: [],
    holdsPrincipalData: true,
    run: {
      tenant: (deps, sel) => deps.actionLedger.purgeTenant(sel.tenant.id),
      // THE HASH, not the principal, and this cell is T7's whole point. It read `null`
      // with a comment saying the rows carried no principal column, which was true and
      // was the gap: a per-user erasure completed, reported `ok`, and left a row still
      // disclosing that person's handler output to any request presenting the live
      // token. The column exists now and this is the delete that reaches it.
      user: (deps, sel) => deps.actionLedger.purgeUser(sel.tenant.id, sel.principalHashes),
      source: null,
    },
  },
  embeddings: {
    residency: 'tenant-schema',
    requires: ['epoch'],
    configured: { test: (deps) => deps.embeddingsEnabled, code: 'embeddings_not_configured' },
    // A rowscope tenant physically has no embeddings table, so the vector store's
    // refusal means "nothing to purge", not "the purge failed".
    //
    // **What this does not yet cover, in those words**: G5 asks that a DROPPED tenant
    // schema also map to `skipped`, so that `includeDeleted: true` is not a documented
    // remedy that always comes back red. Measured: no error code for an absent tenant
    // schema exists anywhere in this package, `rowscope_unsupported` being the only
    // member of this list, so the engine's `42P01` surfaces as a bare throw and lands
    // `failed`. Closing it needs a new AI error code raised by the vector store, which
    // moves the published surface, and widening `rowscope_unsupported` to carry it
    // instead would fold two causes with different remedies into one word.
    skipOnCodes: ['rowscope_unsupported'],
    holdsPrincipalData: true,
    run: {
      tenant: (deps, sel) =>
        deps.runScoped(sel.tenant, () => deps.vectorStore.purgeTenant(sel.tenant)),
      // The HASH, not the principal: the `actor` column stores the digest.
      user: (deps, sel) =>
        deps.runScoped(sel.tenant, () =>
          deps.vectorStore.deleteByActor(sel.tenant, sel.principalHashes)
        ),
      source: (deps, sel) =>
        deps.runScoped(sel.tenant, () => deps.vectorStore.deleteBySource(sel.tenant, sel.source)),
    },
  },
}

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
  /**
   * Whether THIS run wrote the `ai.purge` audit row and the purge counter, or found
   * another run already recording the same erasure.
   *
   * `deduped` does NOT mean nothing was erased. Every run erases: the lease sits off the
   * path to every delete, which is the repair G7 made. It means the record was written
   * once, which is the one thing a lease is still good for here. An operator reading
   * `deduped` should expect one audit row and two sets of DELETEs, and that is deliberate:
   * every delete is idempotent, and abandoning a non-retryable lifecycle erasure to avoid
   * redundant SCAN load is the trade this rail refused.
   */
  readonly emission: 'recorded' | 'deduped'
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

/**
 * A backoffice store that holds rows belonging to a PERSON, and therefore owes a per-user
 * erasure as well as a per-tenant one.
 *
 * The distinction is not decoration, it is which erasures the compiler can name. The
 * action ledger became one of these on 2026-11-12, when the replay hand-back was taken:
 * its `result` column had always held the handler's own output unredacted, and the
 * hand-back supplies the reader, so a settled row's content is shown to the principal who
 * approved the action. A row that holds somebody's data joins per-user erasure.
 *
 * REQUIRED on the descriptor rather than optional, for the reason the seam above records
 * about itself: the ledger shipped a `purgeTenant` documented as "the purge seam" and went
 * the whole of its life with no caller, so a tenant erasure left its rows behind and every
 * summary said `ok`. A store typed as principal-scoped cannot be wired without the method,
 * so the day a second store joins this list the compiler names every construction site.
 */
export interface AiBackofficePrincipalPurgeSeam extends AiBackofficePurgeSeam {
  /**
   * Erase every row one principal owns inside one tenant. Returns rows removed.
   *
   * Keyed by the HASHES and not the raw identifier, which is the same selector set the
   * embeddings `actor` column uses. The three user-scoped stores identify a person three
   * different ways and the purge selector is a discriminated union precisely so that one value
   * cannot be made to feed all three.
   *
   * A LIST, because the column holds whatever derivation was current when each row was written
   * and this table's own `hash_version` says so per row. One digest would erase one generation
   * of rows and report the whole erasure done.
   */
  purgeUser(tenantId: string, principalHashes: readonly string[]): Promise<number>
}

export interface AiComplianceDeps {
  readonly memory: ConversationMemoryService
  readonly vectorStore: VectorStoreService
  readonly idempotency: AiIdempotencyService
  readonly companion: AiCompanionPurgeSeam
  /** The correction loop's store (`backoffice.ai_extraction_feedback`). */
  readonly feedback: AiBackofficePurgeSeam
  /**
   * The action-tool at-most-once ledger (`backoffice.ai_action_ledger`).
   *
   * PRINCIPAL-scoped since T7, unlike the correction store beside it: its `result` column
   * carries the handler's own output and the replay hand-back shows that to the person who
   * approved the action, so the rows are somebody's data and a per-user erasure owes them.
   */
  readonly actionLedger: AiBackofficePrincipalPurgeSeam
  /** Run `fn` with `tenant` bound as the active tenancy scope (kernel `tenancy.run`), so the vector ContextSeal actively protects. */
  readonly runScoped: <T>(tenant: TenantModelContract, fn: () => Promise<T>) => Promise<T>
  /** Whether embeddings are configured; when false the vector step is skipped (no table to purge). */
  readonly embeddingsEnabled: boolean
  /** Raw Redis accessor (the `'redis'` binding) for the per-tenant purge dedup lock. */
  readonly getRedis: () => Promise<AiRedisLock>
  /**
   * The purge lease, as a seam rather than a Redis call this service makes itself.
   *
   * Injected because the thing worth testing is WHERE it is consulted, and a service that
   * builds its own lease from a Redis handle cannot be handed one that says `held`
   * without a fake Redis that understands `SET NX PX`. The shipped double did not: it
   * ignored `PX` and deleted unconditionally from a `Set`, which is structurally
   * incapable of exhibiting either defect this rail repairs, and is why the lock spec was
   * green over both.
   */
  readonly purgeLease: AiPurgeLeaseSeam
  /** Best-effort kernel audit of the admin action; absent ⇒ no audit row. */
  readonly auditLog?: (options: {
    tenantId: string
    actorType: 'admin'
    actorId: string | null
    action: string
    metadata: Record<string, unknown>
  }) => Promise<unknown>
  /**
   * Full AI-audit-chain verify (`AiAuditReader.verifyChain`), used only under `verifyChain`.
   *
   * THE SHAPE IS THE VERDICT UNION AND NOT `{ ok, checked }` ANY MORE, and the restatement it
   * replaced is why: a structural `{ ok: boolean }` was satisfiable by the fold's own locals, which
   * is the forgeable-evidence finding one layer up, and it also flattened the three answers into
   * two. What this purge records is the word, so `chainVerified` stops being a boolean that read
   * `true` for a deployment that holds no anchor at all.
   */
  readonly verifyAuditChain?:
    | ((tenantId: string) => Promise<{
        readonly verdict: 'intact' | 'unanchored' | 'broken'
        readonly checked: number
      }>)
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
  /**
   * Erase a tenant's AI data at the scope the MINTED intent names.
   *
   * ONE METHOD WHERE THERE WERE THREE, and the collapse is the mechanism rather than a
   * tidy-up. `purgeTenant`, `purgeUser` and `purgeSource` each took a different second
   * argument, so the command had to decide the scope itself and then pick the matching
   * call, which is where the ternary that fell through to a full-tenant purge lived. With
   * one method taking a `PurgeIntent`, there is no call to pick: an empty `--principal`
   * cannot reach a wider erasure than the one it names, because the only way to obtain an
   * intent is `parsePurgeIntent`, and the widening it used to produce is now a refusal
   * before this method is reached.
   *
   * The three stores of a user-scoped erasure still identify the same person three
   * different ways, memory and companion sessions off the RAW principal and embeddings
   * off its SHA-256 hash, and the selector still carries both so no store takes a value
   * made to feed all three. What changed is where that selector comes from: it is derived
   * from the intent here, once, instead of at three call sites.
   *
   * The hash-chained audit log is the one store that deliberately survives: it is non-PII
   * evidence that something happened, and the docs say so.
   */
  async purge(
    tenant: TenantModelContract,
    intent: PurgeIntent,
    opts: AiCompliancePurgeOptions = {}
  ): Promise<PurgeSummary> {
    // `actorId` comes off the intent, so an erasure cannot be recorded with an
    // attribution nobody supplied. An explicit `--actor` and a read OS user are
    // different provenance and the audit row keeps the distinction; `unavailable`
    // records no name, which is the honest row rather than an empty string.
    const withActor: AiCompliancePurgeOptions = {
      ...opts,
      actorId: intent.actor.kind === 'unavailable' ? null : intent.actor.id,
    }
    // THE GUARD FIRES HERE RATHER THAN IN THE COMMAND, and the reason is that this is
    // where the attribution reaches the audit row: the fact being reported is "a
    // right-to-erasure was recorded with no operator name", which is a property of the
    // record and not of the parsing. It also makes the guard reachable, since this
    // service is constructible with fakes while the command needs a booted ace app, and
    // a guard whose trip nothing can drive is the inert kind this package already refuses
    // elsewhere. The command keeps the OPERATOR-FACING warning, which is config-gated
    // and needs a logger; this keeps the counter, which is never silenced.
    if (intent.actor.kind === 'unavailable') {
      emitAiGuardEvent('guard.ai_purge_unattributed', {
        tenantId: tenant.id,
        metadata: { reason: intent.actor.code, scope: intent.scope },
      })
    }
    switch (intent.scope) {
      case 'tenant':
        return this.#run(
          tenant,
          'tenant',
          withActor,
          { principalHash: null, sourceHash: null },
          async (steps) => {
            await this.#runPlan(steps, { scope: 'tenant', tenant })
          }
        )
      case 'user': {
        // TWO derivations of the same person and they answer different questions. The audit row
        // records WHO was erased under today's derivation, because a trail row is written now and
        // read later; the selector list is what the stores are asked with, because a row written
        // under an older derivation is still that person's row.
        const actorHash = auditPrincipalMac(tenant.id, intent.rawPrincipal)
        const actorHashes = principalMacSelectors(tenant.id, intent.rawPrincipal)
        return this.#run(
          tenant,
          'user',
          withActor,
          { principalHash: actorHash, sourceHash: null },
          async (steps) => {
            await this.#runPlan(steps, {
              scope: 'user',
              tenant,
              rawPrincipal: intent.rawPrincipal,
              principalHashes: actorHashes,
            })
          }
        )
      }
      case 'source': {
        const sourceHash = auditSourceMac(tenant.id, intent.source)
        return this.#run(
          tenant,
          'source',
          withActor,
          { principalHash: null, sourceHash },
          async (steps) => {
            await this.#runPlan(steps, {
              scope: 'source',
              tenant,
              source: intent.source,
              sourceHash,
            })
          }
        )
      }
    }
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
    // Hoisted ABOVE the try on purpose: the outer catch reports what actually ran, and
    // a `steps` declared inside it was out of scope there, so an unexpected throw
    // reported an empty run and the operator was told nothing had happened.
    const steps: PurgeStep[] = []
    try {
      // The lifecycle plan is the tenant plan minus the tenant-schema stores. On
      // `tenant_deleted` the schema is already dropped so there is nothing to call,
      // and on `tenant_anonymized` embeddings are kept by design. Stated as the
      // residency it is rather than by leaving the call out of a hand-written list,
      // which is how the two backoffice deletes came to sit behind a Redis gate.
      await this.#runPlan(
        steps,
        { scope: 'tenant', tenant },
        (descriptor) => descriptor.residency !== 'tenant-schema'
      )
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
      // unexpected (e.g. a metric throw) so the listener never rejects. It reports
      // the steps that DID run rather than an empty list.
      this.#autoPurgeFailed(tenant, trigger, steps)
    }
  }

  // --- internals -----------------------------------------------------------

  async #run(
    tenant: TenantModelContract,
    scope: PurgeScope,
    opts: AiCompliancePurgeOptions,
    hashes: { principalHash: PrincipalMac | null; sourceHash: SourceMac | null },
    body: (steps: PurgeStep[]) => Promise<void>
  ): Promise<PurgeSummary> {
    // THE LEASE IS NOT ON THE PATH TO A DELETE, and that is the whole of G7.
    //
    // It used to be: `lock === 'held'` returned early with a fabricated
    // `{ step: 'epoch', status: 'skipped', code: 'purge_in_progress' }` and purged
    // nothing. On the operator path that is a confusing no-op. On the LIFECYCLE path it is
    // permanent, because by the time `autoPurge` runs the tenant schema is already dropped
    // and the rows left in the shared backoffice schema outlive the tenant for ever.
    //
    // So the erasure runs unconditionally and the lease decides ONE thing, below: whether
    // this run is the one that writes the `ai.purge` audit row and increments the counter.
    // Erasure fail-open, emission fail-closed, which are opposite postures and were
    // carried by one boolean.
    const acquisition = await this.#deps.purgeLease.acquire(tenant.id)
    try {
      const steps: PurgeStep[] = []
      await body(steps)
      // `held` means another run of this erasure is already recording it. `unavailable`
      // means nobody can say, and an unrecorded erasure is worse than a duplicated record,
      // so it records.
      const emission = acquisition.kind === 'held' ? 'deduped' : 'recorded'
      if (emission === 'deduped') {
        this.#deps.warn?.(
          '[ai] another purge for this tenant is recording this erasure; this run erased and did ' +
            'not write a second audit row'
        )
      }
      return this.#finish(tenant, scope, steps, opts, hashes, emission)
    } finally {
      if (acquisition.kind === 'acquired') await acquisition.lease.release()
    }
  }

  /**
   * The `bumpEpoch` gate: the cache-epoch rotation runs FIRST and
   * must succeed before any store is deleted. If it failed, the deletes are not
   * attempted: a clean abort (nothing half-done) that the operator retries, so
   * a purge never starts without first making pre-purge responses unreachable.
   */
  /**
   * Run one scope's whole plan, emitting exactly ONE step per plan member.
   *
   * The plan is the descriptors with a delete for this scope, in declaration order,
   * narrowed by `include` where a caller has a reason the table can state. Because the
   * loop is over the plan, `steps.length` equals the plan's length by construction
   * rather than by an assertion that could throw, and a store that produced no step at
   * all is unreachable: the three non-attempts are a failed precondition, an unwired
   * store and a refusal the store itself calls "nothing to purge", and each is a
   * recorded `skipped` carrying which one it was.
   *
   * This replaces four hand-written sequences and the single `#gateOpen` that followed
   * the epoch rotation in each. That gate protected whichever stores happened to be
   * written below it, so the set it guarded and the set that needed guarding were
   * related only by line order.
   */
  async #runPlan(
    steps: PurgeStep[],
    selector: PurgeSelector,
    include: (descriptor: PurgeStoreDescriptor, name: PurgeStepName) => boolean = () => true
  ): Promise<void> {
    for (const name of PURGE_STEP_ORDER) {
      const descriptor = AI_PURGE_STORES[name]
      const run = this.#runnerFor(descriptor, selector)
      if (run === null || !include(descriptor, name)) continue

      const unmet = descriptor.requires.find(
        (required) => !steps.some((s) => s.step === required && s.status === 'ok')
      )
      if (unmet !== undefined) {
        steps.push({ step: name, status: 'skipped', code: 'precondition_failed' })
        continue
      }
      if (descriptor.configured !== null && !descriptor.configured.test(this.#deps)) {
        steps.push({ step: name, status: 'skipped', code: descriptor.configured.code })
        continue
      }
      await this.#step(steps, name, descriptor, run)
    }
  }

  /**
   * Bind a descriptor's cell for this selector's scope, or `null` where it has none.
   *
   * The `switch` is what narrows: each cell is typed against its own scope's selector,
   * so this is the one place the union is read, and `assertNever` is what stops a
   * fourth `PurgeScope` member from inheriting an arm in silence. A switch can be
   * non-exhaustive with no diagnostic at all when nothing stands in the default.
   */
  #runnerFor(
    descriptor: PurgeStoreDescriptor,
    selector: PurgeSelector
  ): (() => Promise<number | void>) | null {
    switch (selector.scope) {
      case 'tenant': {
        const run = descriptor.run.tenant
        return run === null ? null : () => run(this.#deps, selector)
      }
      case 'user': {
        const run = descriptor.run.user
        return run === null ? null : () => run(this.#deps, selector)
      }
      case 'source': {
        const run = descriptor.run.source
        return run === null ? null : () => run(this.#deps, selector)
      }
      default:
        return assertNever(selector, 'ai purge selector scope')
    }
  }

  /** Run one delete/epoch step, recording ok/failed/skipped without ever throwing out. */
  async #step(
    steps: PurgeStep[],
    name: PurgeStepName,
    descriptor: PurgeStoreDescriptor,
    run: () => Promise<number | void>
  ): Promise<void> {
    try {
      const count = await run()
      steps.push({ step: name, status: 'ok', count: typeof count === 'number' ? count : undefined })
    } catch (error) {
      const code = error instanceof AIException ? error.aiCode : undefined
      // A refusal this store itself calls "nothing to purge here" is a skip, not a
      // failure, and which codes those are is the descriptor's declaration rather
      // than a comparison written into the runner.
      const status: PurgeStepStatus =
        code !== undefined && descriptor.skipOnCodes.includes(code) ? 'skipped' : 'failed'
      // Attach a partial deleted count when a mid-scan memory purge threw.
      const partial = (error as { deletedCount?: number } | null)?.deletedCount
      steps.push({
        step: name,
        status,
        count: typeof partial === 'number' ? partial : undefined,
        code: code ?? 'error',
      })
    }
  }

  async #finish(
    tenant: TenantModelContract,
    scope: PurgeScope,
    steps: PurgeStep[],
    opts: AiCompliancePurgeOptions,
    hashes: { principalHash: PrincipalMac | null; sourceHash: SourceMac | null },
    emission: 'recorded' | 'deduped'
  ): Promise<PurgeSummary> {
    const ok = steps.every((s) => s.status !== 'failed')
    // THE ONE PLACE THE LEASE IS CONSULTED. Everything above this line erased, whatever
    // the lease said. What it gates is the record: one audit row and one increment per
    // erasure, rather than one per run of it.
    const recording = emission === 'recorded'
    if (recording) this.#metric(tenant.id, AI_PURGE_TOTAL_METRIC, 1)
    // NOT gated by the lease, deliberately: a failed erasure failed on every run of it,
    // and an operator alerting on this counter has to see the second one too. The lease
    // deduplicates the RECORD of a successful erasure, not the fact that one went wrong.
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
    if (recording) await this.#auditPurge(tenant, scope, steps, ok, opts, hashes)
    return { tenantId: tenant.id, scope, steps, ok, emission }
  }

  /** Best-effort kernel audit of the purge action. A write failure warns + counts, never flips the purge. */
  async #auditPurge(
    tenant: TenantModelContract,
    scope: PurgeScope,
    steps: PurgeStep[],
    ok: boolean,
    opts: AiCompliancePurgeOptions,
    hashes: { principalHash: PrincipalMac | null; sourceHash: SourceMac | null }
  ): Promise<void> {
    const auditLog = this.#deps.auditLog
    if (!auditLog) return
    let chain: { verdict: 'intact' | 'unanchored' | 'broken'; checked: number } | undefined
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
      // THE WORD AND NOT A BOOLEAN. `chainVerified: chain.ok` reported `true` for a deployment
      // with no anchor, which is the conflation A2 exists to end, and this row is written into an
      // erasure's own audit record: the one place a flattened answer is hardest to notice later.
      chainVerdict: chain ? chain.verdict : null,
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
      metadata: {
        trigger: trigger.slice(0, AI_GUARD_METADATA_MAX_CHARS),
        failed: failed.slice(0, AI_GUARD_METADATA_MAX_CHARS) || 'unknown',
      },
    })
    this.#metric(tenant.id, AI_AUTO_PURGE_FAILURES_METRIC, 1)
    this.#deps.warn?.(
      `[ai] auto-purge (${trigger}) failed for a tenant; see guard.ai_auto_purge_failed`
    )
  }

  #metric(tenantId: string, name: string, value: number): void {
    try {
      this.#deps.metric?.(tenantId, name, value)
    } catch {
      // A metric write must never touch the purge path.
    }
  }
}
