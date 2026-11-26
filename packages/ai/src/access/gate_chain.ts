/**
 * The one ordered gate chain every priced AI operation runs through.
 *
 * Until this module existed, each JSON operation wrote the sequence out by hand:
 * resolve the tenant, authorize, resolve the governing policy, enforce residency,
 * parse the body, rate-limit the key, take the liveness handle, price the call,
 * write the intent row, do the work, and map a refusal onto a status and an audit
 * row. Three copies, none of them checked against the others, and a fourth
 * operation meant writing it a fourth time from memory.
 *
 * That is not a tidiness problem. **The order is the security.** The cost gate
 * before the reservation, the intent row before the egress, residency before a
 * model is chosen, authorization before anything a caller could spend. Those are
 * decisions with reasons, and a decision that lives in three places is a decision
 * that will eventually be made differently in one of them, in whichever copy the
 * next author reads least carefully.
 *
 * So the order became data. {@link AI_GATE_ORDER} is the whole sequence, written
 * once, in the order it runs. {@link AiGateStages} is a TOTAL record of the parts
 * an operation supplies: every stage is a required key, and a stage an operation
 * genuinely does not have is written `null` rather than left out. Adding a stage
 * to the chain is therefore a compile error in every operation until each one has
 * said what it does about it, which is the same technique the guard-emission
 * matrix uses and for the same reason.
 *
 * ## What the chain owns, and what it deliberately does not
 *
 * It owns the order, the liveness handle's lifetime, and the failure path: one
 * place where a typed refusal becomes its pinned status, its `Retry-After` when it
 * has an honest one, its `{ error: <code> }` body and its attribution row. It does
 * NOT own what any given stage does, and it does not own the success accounting:
 * an embed settles rows and a retrieval settles matches, and folding those into a
 * shared shape would have produced a lowest common denominator that fits nothing.
 *
 * ## Why chat is not on it
 *
 * Chat's chain is interleaved with the streaming spine: the reservation, the
 * fragment gate, memory replay and the tool loop all live between its gates rather
 * than after them. Migrating it would have meant rewriting the spine and the chain
 * at once, and a refactor you cannot test one half of at a time is a bet, not a
 * refactor. Chat's sequence is where this one was read from, and the two are kept
 * honest by review rather than by the compiler. That is a stated limit, not an
 * oversight.
 */
import type { HttpContext } from '@adonisjs/core/http'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'
import type AiPolicyEngine from '../compliance/policy_engine.js'
import type { PolicyResolution } from '../compliance/policy_engine.js'
import type TenantLivenessWatcher from './tenant_liveness_watcher.js'
import type { AiConfig } from '../config/define_config.js'
import type { AiOperationName } from '../async/idempotency.js'
import AIException from '../runtime/ai_exception.js'
import { authorizeAiAccess, resolveRequestTenant } from './access_gate.js'
import { disposeHostSeamScope, hostSeamScopeFor } from '../runtime/host_seam.js'
import { renderAiRefusal } from '../runtime/refusal_terminus.js'
import type { HostSeamScope } from '../runtime/host_seam.js'

/**
 * The chain, in the order it runs. This constant IS the order: the composer walks
 * nothing else, and `behavior_gate_chain_order.spec.ts` pins the observed sequence
 * against it, so the list cannot become a comment that describes what the code used
 * to do.
 *
 * Six of these are the composer's own and identical for every operation. The rest
 * are the operation's, and why each one sits where it does:
 *
 * - `tenant` / `access` first, because a caller who may not be here must not be
 *   able to spend, reserve, or even have their body parsed.
 * - `policy` before anything that writes or refuses, because every audit row this
 *   request writes stamps the resulting digest, and the first of them lands before
 *   the provider is dialed. Resolved lazily at the egress gate instead, the intent
 *   row would claim the call was ungoverned.
 * - `authorize` (the operation's own gate: may this caller WRITE to the index, WHICH
 *   documents may they see) before the body is even read, for the same reason
 *   `access` is first.
 * - `validate` after all of that, because a 400 is cheaper to be wrong about than a
 *   403 is, and because a body parsed for a caller who was going to be refused is
 *   work done for nobody.
 * - `replay` immediately after the body is known, because a cached answer must not
 *   consume the rate-limit budget, take a hold, reach a provider, or even pick one.
 * - `select` (which provider and model this call will use) before residency, because
 *   residency judges a CHOICE and there is nothing to judge until one is made. This
 *   is the honest reading of "residency before the model is chosen": the choice is a
 *   declared step of the chain rather than something that happens inside the work,
 *   so the gate after it cannot be skipped by an operation that forgot to ask.
 * - `residency` on that choice, before the rate limit and long before any hold, so a
 *   refused egress spends nothing at all.
 * - `rateLimit` before the liveness handle and before any reservation.
 * - `liveness` next, so everything downstream shares one abort signal and one
 *   disposal, whatever happens.
 * - `cost` before the intent row, because the estimate is evidence ON that row.
 * - `intent` immediately before `perform`, which is the whole point of it: no
 *   intent on disk, no egress.
 */
export const AI_GATE_ORDER = [
  'tenant',
  'access',
  'policy',
  'authorize',
  'validate',
  'replay',
  'select',
  'residency',
  'rateLimit',
  'liveness',
  'cost',
  'intent',
  'perform',
] as const

/** One step of {@link AI_GATE_ORDER}. */
export type AiGateStage = (typeof AI_GATE_ORDER)[number]

/**
 * The stages the composer implements itself, identical for every operation. They
 * are named rather than implied so a reader of {@link AI_GATE_ORDER} can tell at a
 * glance which steps an operation gets a say in.
 */
export const AI_GATE_FIXED_STAGES = [
  'tenant',
  'access',
  'policy',
  'liveness',
] as const satisfies readonly AiGateStage[]

/** A stage an operation supplies. Everything in the order that is not fixed. */
export type AiGateOpStage = Exclude<AiGateStage, (typeof AI_GATE_FIXED_STAGES)[number]>

/**
 * A stage may be synchronous. The audit seam's `append` is (the no-op sink returns
 * nothing), and forcing a wrapper around it at every call site would be ceremony
 * that adds a tick and hides nothing.
 */
type Awaitable<T> = T | Promise<T>

/** What every stage knows: the request, who it is for, what governs it, and its seam scope. */
export interface AiGateBase {
  readonly ctx: HttpContext
  readonly tenant: TenantModelContract
  /** The resolved regulatory obligations, or undefined when no engine is wired. */
  readonly policy: PolicyResolution | undefined
  /**
   * The request's host-seam scope: the real client-disconnect signal, and the memo that makes a
   * second ask of one host question free.
   *
   * On the base rather than past `liveness`, which is the point of W4's wiring half: every stage
   * BEFORE the liveness handle, `residency` among them, had no signal at all and had to mint one
   * from a fresh controller that could never fire. The liveness signal is still what downstream
   * work shares, and it still arrives where it always did; this is the one every host callback runs
   * under, and it exists from the first stage because that is where the first host callback is.
   */
  readonly scope: HostSeamScope
}

/** Past `authorize`: whatever that stage resolved rides along, typed. */
export interface AiGateAuthorized<TAuth> extends AiGateBase {
  readonly auth: TAuth
}

/** Past `validate`: the parsed body, typed by the operation. */
export interface AiGateParsed<TAuth, TBody> extends AiGateAuthorized<TAuth> {
  readonly body: TBody
}

/** Past `select`: which provider and model this call runs against, if it chooses one. */
export interface AiGateSelected<TAuth, TBody, TSel> extends AiGateParsed<TAuth, TBody> {
  readonly selection: TSel
}

/** Past `liveness`: the abort signal every downstream stage shares. */
export interface AiGateLive<TAuth, TBody, TSel> extends AiGateSelected<TAuth, TBody, TSel> {
  readonly signal: AbortSignal
}

/** Past `cost`: whatever pricing resolved, or null for an operation that prices elsewhere. */
export interface AiGatePriced<TAuth, TBody, TSel, TCost> extends AiGateLive<TAuth, TBody, TSel> {
  readonly cost: TCost
}

/**
 * The parts one operation supplies, as a TOTAL record.
 *
 * Every key is required. A stage an operation does not have is `null`, written
 * out, so the absence is a decision somebody made rather than a line nobody got to.
 * A stage added to the chain is a compile error here until each operation says what
 * it does about it.
 */
export interface AiGateStages<TAuth, TBody, TSel, TCost> {
  /**
   * The operation's own authorization, past the shared membership gate. Returns
   * whatever it resolved (a document ACL, say); `null` for an operation whose only
   * gate is membership.
   */
  readonly authorize: ((run: AiGateBase) => Promise<TAuth>) | null
  /** Parse and bound the request body. Required: every operation has one. */
  readonly validate: (run: AiGateAuthorized<TAuth>) => TBody | Promise<TBody>
  /**
   * Serve a cached answer. Returns true when it did, and the chain stops there
   * having reserved nothing, called nothing and charged nothing.
   */
  readonly replay: ((run: AiGateParsed<TAuth, TBody>) => Promise<boolean>) | null
  /**
   * Choose the provider and model this call runs against. `null` for an operation
   * whose backend is not a per-request choice: an embed goes to the embedding
   * backend the host configured, and there is nothing to pick.
   */
  readonly select: ((run: AiGateParsed<TAuth, TBody>) => Promise<TSel>) | null
  /** Whether this egress may leave at all, given the tenant's posture and the choice. */
  readonly residency: ((run: AiGateSelected<TAuth, TBody, TSel>) => Awaitable<void>) | null
  readonly rateLimit: ((run: AiGateSelected<TAuth, TBody, TSel>) => Awaitable<void>) | null
  /**
   * Price the call before anything is held. Returns the plan for the stages after
   * it; `null` for an operation that prices inside its own service.
   */
  readonly cost: ((run: AiGateLive<TAuth, TBody, TSel>) => Promise<TCost>) | null
  /** The durable pre-flight row. Fail-closed by being on the chain before `perform`. */
  readonly intent:
    | ((
        run: AiGatePriced<TAuth, TBody, TSel, TCost> & { readonly open: OpenIntent }
      ) => Awaitable<void>)
    | null
  /** The work, its settled attribution, and the response. Required. */
  readonly perform: (run: AiGatePriced<TAuth, TBody, TSel, TCost>) => Promise<void>
}

/** Both directions of "these two describe the same set". Either gap resolves to `never`. */
type MutuallyExhaustive<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never

/**
 * The tie between the order and the record, checked by the compiler.
 *
 * Without it the two could drift in the one way that would be silent: a stage added
 * to {@link AI_GATE_ORDER} but never given a key here would be a step the composer
 * has nothing to run for, and a key here with no place in the order would be a stage
 * that never runs. Either is a compile error while this line exists, and neither is
 * something a test could catch, because both are shapes rather than behaviours.
 */
const STAGES_COVER_THE_ORDER: MutuallyExhaustive<
  keyof AiGateStages<unknown, unknown, unknown, unknown>,
  AiGateOpStage
> = true
void STAGES_COVER_THE_ORDER

/**
 * What names an operation running on this chain.
 *
 * A superset of {@link AiOperationName} rather than that type itself, because that
 * one is defined as the operations that may hold an IDEMPOTENCY ENTRY, and the
 * companion attach holds none: it is a stream that waits for a phone, with no body
 * worth replaying and nothing that could be charged twice. Widening the idempotency
 * union instead would also have offered hosts a task name for an operation that
 * never picks a model.
 */
export type AiGateOperationName = AiOperationName | 'companion'

/** One operation's whole chain: what it is, what it needs, and what it supplies. */
/**
 * R7 (D13-I7). The receipt for an intent row that WAS written, and the only thing a failure row
 * may be addressed to.
 *
 * ## THE DEFECT WAS A MISSING CARRIER ON A SEAM FOUR OPERATIONS SHARE
 *
 * `auditFailure` was handed the request's base and nothing else, so an operation that writes N
 * intent rows had to reconstruct the fan-out from whatever data it had lying around. The embed
 * controller reconstructed it from `batchSources`, a DATA variable that says nothing about how
 * many rows were written: a batch refused BEFORE the intent stage wrote N failure rows closing
 * zero intent rows, and its own docblock promised "one failure row per document that got an intent
 * row" with no mechanism behind the sentence.
 *
 * The misinference is available to every future operation, which is why the fix is on the seam
 * rather than in that controller. The first design answered it with a stage ORDINAL, and that is
 * deleted rather than repaired: an ordinal names the last COMPLETED stage, while the intent stage
 * writes N rows in an unguarded loop, so an ordinal cannot tell a throw after three rows from a
 * throw after none. Only the code that wrote a row knows a row was written.
 *
 * ## NOMINAL BY A PRIVATE FIELD
 *
 * The class is unexported and carries a `#private` field, so `const sources = batchSources.length
 * > 0 ? batchSources : [null]` has nothing to be: there is no spelling of this type a call site
 * can construct, and a handle is obtainable only from the `open` the runner passes into the intent
 * stage.
 *
 * ## WHAT IS NOT CLOSED
 *
 * The type does not force the intent stage to call `open()` for every row it appends. An author
 * can append a row without minting a handle; that is one line in one stage, it is what the third
 * mutant plants, and closing it properly would mean handing the stage an appender that mints as a
 * side effect of appending, which merges two seams this chain deliberately keeps apart.
 */
class RecordedIntent {
  /** The field that makes this type nominal. */
  #source: string | null

  constructor(source: string | null) {
    this.#source = source
  }

  /** What the row was opened FOR: a document source, or null when the operation names none. */
  get source(): string | null {
    return this.#source
  }
}

/** A receipt for one intent row the operation actually wrote. Minted by {@link OpenIntent} alone. */
export type OpenedIntent = RecordedIntent

/**
 * The handle the runner passes into the intent stage: call it once per row you append.
 *
 * It RECORDS as well as mints, so the runner knows how many rows exist without asking the
 * operation, which is the half that makes the fan-out exact whatever stage threw and wherever
 * inside a loop it threw.
 */
export type OpenIntent = (source?: string | null) => OpenedIntent

export interface AiGateChain<TAuth, TBody, TSel, TCost> {
  /** Names the endpoint in the conflict guard's metadata and in the operation MAC. */
  readonly op: AiGateOperationName
  readonly ctx: HttpContext
  readonly config: AiConfig | undefined
  /** Absent leaves the egress ungoverned by profile, exactly as before the engine existed. */
  readonly policyEngine?: AiPolicyEngine | undefined
  readonly liveness: TenantLivenessWatcher
  readonly stages: AiGateStages<TAuth, TBody, TSel, TCost>
  /**
   * The operation's failure attribution, called once for any refusal past the
   * membership gate, before the status is sent.
   *
   * It gets the tenant and the error, and nothing else on purpose. Each operation's
   * audit event has its own frozen shape and its own idea of what is known at the
   * point of failure, and a shared "failure context" would have had to be the union
   * of all of them, mostly empty and mostly optional. A closure over the
   * controller's own locals says exactly as much as that operation actually knows.
   * The tenant is the one exception because the composer resolved it on the
   * operation's behalf, and every attribution row needs it.
   */
  readonly auditFailureFor: (
    run: AiGateBase,
    opened: OpenedIntent | null,
    error: unknown
  ) => Promise<void>
}

/**
 * Run one operation's chain.
 *
 * The failure path is the reason this is worth having in one place. Every refusal
 * past the membership gate lands here: it is attributed through the operation's own
 * seam, it answers with the code's pinned status and a `{ error: <code> }` body, and
 * it carries a `Retry-After` when the refusal knows when it will stop refusing.
 * Before this, an operation's residency and authorization refusals escaped to the
 * framework's renderer with no audit row at all, while its rate-limit refusal a few
 * lines later was caught and audited. Nobody decided that; it was just where two
 * `try` blocks happened to start.
 *
 * A non-AIException is re-thrown untouched. A bug is not a refusal, and dressing one
 * up as a tidy JSON error is how a 500 gets mistaken for a policy decision.
 *
 * The liveness handle is disposed in a `finally` covering everything after it, so a
 * throw between the acquire and the work cannot leak the handle.
 */
/**
 * Write one failure row, best effort, which is C5 (D2-I6) and location `gate_chain.ts:334`.
 *
 * ## THE DEFECT WAS A POSTURE THE COMPOSER DID NOT OWN
 *
 * `renderAiRefusal` says its attribution callback "is expected to swallow its own failures: an
 * attribution that throws here would replace the client's refusal with a 500 about the audit
 * sink". The callback above did not swallow anything: it called the operation's seam directly, so
 * a seam that threw escaped the renderer, the refusal was never written, and a tenant hitting its
 * stream cap during an audit outage got a 500 about the audit sink instead of the 429 it had
 * earned.
 *
 * Three of the four implementations wrapped THEMSELVES. So the guarantee the composer publishes,
 * that every refusal past the membership gate is attributed and answered with its own pinned
 * status, held for three operations and not for the fourth, and which one you got was a property
 * of which controller you were calling. That is the same shape `gate_chain.ts`'s own prose
 * describes one level up: coverage stopping being a property of where a `try` happens to start.
 *
 * ## THE SHORT-CIRCUIT COMES WITH IT, AND IT IS NOT AN OPTIMISATION
 *
 * When the error IS `audit_write_failed`, the writer has already tripped
 * `guard.ai_audit_write_failed`, which is the deployment's audit-outage alarm. Re-auditing fails
 * again and trips it a second time for one request, so the rate an operator alerts on tracks the
 * retry rather than the outage. All three copies carried this clause, each with its own wording;
 * it is one clause now.
 *
 * ## ORDER, WHICH THE FIX ORDER PUTS FIRST
 *
 * This lands BEFORE the three copies are deleted, in the same change but in that order. Deleting
 * them first leaves a window in which no site guards the seam at all, and that window is an audit
 * outage answering 500s.
 *
 * ## WHAT IT CANNOT DO
 *
 * Nothing in the type system requires a future operation's seam to be reached through here, and
 * `ai_audit_failure_is_wrapped.spec.ts` is what holds it: `chain.auditFailureFor` is referenced
 * exactly twice in this file, both inside this function. A fifth operation that called the seam
 * from its own `catch` would be outside both the wrapper and the spec's subject, which is the
 * boundary of a composer rather than a hole in it.
 */
async function attributeFailure<TAuth, TBody, TSel, TCost>(
  chain: AiGateChain<TAuth, TBody, TSel, TCost>,
  base: AiGateBase,
  opened: OpenedIntent | null,
  error: unknown
): Promise<void> {
  if (error instanceof AIException && error.aiCode === 'audit_write_failed') return
  try {
    await chain.auditFailureFor(base, opened, error)
  } catch {
    /* best-effort: a failed failure-audit must never replace the refusal it attributes */
  }
}

export async function runAiGateChain<TAuth, TBody, TSel, TCost>(
  chain: AiGateChain<TAuth, TBody, TSel, TCost>
): Promise<void> {
  const { ctx, config, stages } = chain
  // R7. What the intent stage recorded, in the order it recorded it. The runner owns this list
  // and the operation never sees it.
  const opened: OpenedIntent[] = []
  const open: OpenIntent = (source = null) => {
    const intent = new RecordedIntent(source)
    opened.push(intent)
    return intent
  }

  // `tenant` and `access`, outside the audited path. A caller the membership gate
  // refuses is not a request that happened: it has no attribution to write, and
  // writing one would let an unauthorized flood append to a hash-chained audit trail.
  // Both throw TenantAccessForbiddenException, which is not an AIException and so is
  // re-thrown by the handler below anyway; running them out here says why.
  const tenant = await resolveRequestTenant(ctx)
  await authorizeAiAccess(ctx, tenant, config)

  // `policy`, resolved once and memoized on the request, so a later stage asking
  // again gets the same answer rather than a second call to the host resolver. It
  // decides nothing by itself: the refusal is the residency gate's, which keeps that
  // guard to one emission site.
  //
  // Outside the audited path, like the two gates above it and for a different
  // reason. A policy resolver that throws is the host's own rail failing, not a
  // decision about this request, and there is nothing truthful to write down about a
  // request whose governing obligations were never established. It surfaces as the
  // 500 it is, which is what chat does with the same failure.
  const policy = await chain.policyEngine?.forRequest(ctx, tenant)
  const base: AiGateBase = { ctx, tenant, policy, scope: hostSeamScopeFor(ctx) }

  let liveness: { signal: AbortSignal; dispose: () => void } | undefined
  try {
    const auth = stages.authorize ? await stages.authorize(base) : (null as TAuth)
    const authorized: AiGateAuthorized<TAuth> = { ...base, auth }

    const body = await stages.validate(authorized)
    const parsed: AiGateParsed<TAuth, TBody> = { ...authorized, body }

    if (stages.replay && (await stages.replay(parsed))) return

    const selection = stages.select ? await stages.select(parsed) : (null as TSel)
    const selected: AiGateSelected<TAuth, TBody, TSel> = { ...parsed, selection }

    if (stages.residency) await stages.residency(selected)

    if (stages.rateLimit) await stages.rateLimit(selected)

    liveness = chain.liveness.acquire(tenant.id)
    const live: AiGateLive<TAuth, TBody, TSel> = { ...selected, signal: liveness.signal }

    const cost = stages.cost ? await stages.cost(live) : (null as TCost)
    const priced: AiGatePriced<TAuth, TBody, TSel, TCost> = { ...live, cost }

    // R7. The intent stage gets a MINT, and what it mints is what the catch below loops over.
    // Nothing hands the operation a list, so writing N failure rows for zero intent rows is not a
    // shape an operation can express: there is no N in scope.
    if (stages.intent) await stages.intent({ ...priced, open })

    await stages.perform(priced)
  } catch (error) {
    // R6 (D13-I6). THE RENDERER MOVED OUT AND THE SEQUENCE DID NOT. What used to be eleven lines
    // here is `renderAiRefusal`, so chat renders the same refusal the same way: the row, then the
    // `Retry-After`, then the body, with a non-`AIException` re-thrown. Chat is the fourth site of
    // what this chain was written to close, and it could not be put on the chain, because a stage
    // every other operation declares `null` for is a stage that never runs.
    //
    // It RETURNS rather than re-throwing on the rendered path, and `renderAiRefusal` throws on
    // the two paths that are not rendered: a non-`AIException`, which was never this chain's to
    // answer, and a refusal past the commit point, where a JSON body would break a stream.
    await renderAiRefusal(ctx, error, async () => {
      // R7. ONE FAILURE ROW PER INTENT ROW THE OPERATION ACTUALLY OPENED, or one row with `null`
      // when it opened none. The set of failure rows becomes the set of intent rows whatever
      // stage threw and wherever inside a loop it threw, which is what a data variable like
      // `batchSources` could never say: a batch refused before the intent stage wrote N failure
      // rows closing zero intent rows.
      //
      // C5 (D2-I6). THROUGH `attributeFailure`, which is the composer's posture rather than four
      // operations' each. `renderAiRefusal`'s docblock says this callback "is expected to swallow
      // its own failures: an attribution that throws here would replace the client's refusal with
      // a 500 about the audit sink" -- and the callback did not. Three of the four implementations
      // wrapped themselves and the composer that publishes the guarantee wrapped nothing, so
      // whether a refusal survived an audit outage was a property of which operation you were
      // using.
      if (opened.length === 0) await attributeFailure(chain, base, null, error)
      else for (const intent of opened) await attributeFailure(chain, base, intent, error)
    })
    return
  } finally {
    liveness?.dispose()
    // The seam scope's disconnect latch, released here for the same reason the handle is: this is
    // the one place that owns the whole request, and a latch nobody detaches is a listener on the
    // raw socket for as long as the request object lives.
    disposeHostSeamScope(ctx)
  }
}
