import type { HttpContext } from '@adonisjs/core/http'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'
import type { AIToolHostDefinition, AIToolsConfig, ToolScope } from '../config/define_config.js'
import type { AIMessage, AIToolCall } from '../config/ai_provider_contract.js'
import type { ToolCallPlan, ToolConfirmationChallenge, ToolLoopExecutor } from './tool_loop.js'
import { resolveMaxToolResultChars } from '../config/tool_bounds.js'
import type { EmitMetric } from '../stream/stream_extension.js'
import {
  noopToolAuditSink,
  type AiToolAuditEvent,
  type AiToolAuditSink,
  type PrincipalMac,
} from '../audit/audit_seam.js'
import { aiMessage } from '../runtime/content_parts.js'
import AIException from '../runtime/ai_exception.js'
import {
  assertActionAllowed,
  assertActiveToolScope,
  claimRefusal,
  claimVerdict,
  noteReplayVerdict,
  verifyPresentedConfirmation,
  authorizeToolScope,
  renderActionSummary,
  decideActionConfirmation,
  resolveKnownTool,
} from './tool_gate.js'
import type { ActionBindingAttempt, ToolRegistry } from './tool_gate.js'
import { validateToolInput } from './tool_input.js'
import { hashToolArgs } from './tool_confirmation.js'
import type AiActionLedger from './action_ledger.js'
import { emitAiGuardEvent } from '../guards/ai_guard_audit.js'
import {
  AI_INJECTION_STRUCTURAL_METRIC,
  AI_TOOL_ACTION_EXECUTED_METRIC,
  AI_TOOL_ACTION_REPLAYED_METRIC,
  AI_TOOL_CALLS_METRIC,
  AI_TOOL_DENIALS_METRIC,
  AI_TOOL_ERRORS_METRIC,
  AI_TOOL_FENCE_TAG,
  AI_TOOL_LATENCY_METRIC,
  DEFAULT_MAX_TOOL_RESULT_CHARS,
  DEFAULT_TOOL_TIMEOUT_MS,
  MAX_TOOL_RESULT_CHARS,
  MAX_TOOL_TIMEOUT_MS,
} from '../config/constants.js'

/**
 * The injected seams. `runScoped`/`activeScopeTenantId` are the same tenancy pair
 * the vector store and audit writer take (`tenancy.run` / `tenancy.currentId`),
 * so the executor unit-tests with fakes and the provider wires the real kernel.
 * `getToolsConfig` reads `config.ai.tools` at execution time (per-request bounds).
 * `toolAudit` and `emitMetric` are best-effort observability seams (default inert):
 * one `op: 'tool'` audit row and the per-outcome / latency metrics per call, never
 * on the reject path.
 */
export interface ToolExecutorDeps {
  runScoped: <T>(tenant: TenantModelContract, fn: () => Promise<T>) => Promise<T>
  activeScopeTenantId: () => string | undefined
  getToolsConfig: () => AIToolsConfig | undefined
  /** The `op: 'tool'` audit sink. Absent ⇒ no audit row. */
  toolAudit?: AiToolAuditSink | undefined
  /** Per-tenant integer metrics (core's `MetricsService.emitMetric`). Absent ⇒ no metrics. */
  emitMetric?: EmitMetric | undefined
  /**
   * The confirmation MAC key, derived from APP_KEY. ABSENT MEANS NO
   * ACTION TOOL CAN RUN: without it nothing can be verified, and an unverifiable
   * mutation must not happen. Read tools never consult it.
   */
  confirmationMacKey?: Buffer | undefined
  /**
   * The at-most-once fence. Absent means no action tool can run, for the
   * same reason: an effect that cannot be fenced could fire twice.
   */
  actionLedger?: AiActionLedger | undefined
}

/**
 * A request-bound executor: what {@link ToolExecutorService.forRequest} returns.
 * The tool loop drives {@link ToolLoopExecutor.plan | plan} (scan a round, then run
 * or challenge); `execute` is the read/compat path that runs a single call to
 * completion, throwing on a challenge (which only the loop can turn into a client
 * frame).
 */
export interface RequestBoundExecutor extends ToolLoopExecutor {
  execute(call: AIToolCall, signal: AbortSignal, round: number): Promise<AIMessage>
}

/**
 * Executes one model-issued tool call under the full security gate order,
 * fulfilling the loop's {@link ToolLoopExecutor} seam. Stateful only
 * through its injected seams, so it registers as a container singleton and is
 * `container.make`-resolved, never `new`-ed ad hoc.
 *
 * `forRequest` binds a request's `ctx`, `tenant` and the FULL resolved tool set
 * (read + action, so the gate can tell an unknown tool from a disabled action one),
 * returning the {@link RequestBoundExecutor} the loop drives. `plan` runs the gate
 * in order: resolve the tool (`tool_unknown`), refuse a disabled action
 * (`tool_action_disabled`), authorize (`tool_denied`), validate arguments
 * (`tool_input_invalid`), re-assert the ambient tenancy scope (`tenant_scope_mismatch`,
 * the confused-deputy defense), then decide an action's confirmation, all WITHOUT
 * running the effect: it returns a `challenge` for the human or a `run` thunk. The
 * thunk runs the handler INSIDE `tenancy.run(tenant)` under a per-tool timeout that
 * actually unblocks the loop, fences the result as an untrusted `role: 'tool'` turn,
 * and (for an action) claims the fence + writes the fail-closed intent first. A FATAL
 * refusal throws from `plan` (the loop renders it in-band and aborts, before any
 * earlier call's thunk has run); a handler that merely fails (threw, even a nested
 * AIException, or timed out) degrades to a bounded error result so the loop continues.
 */
export default class ToolExecutorService {
  constructor(private readonly deps: ToolExecutorDeps) {}

  /**
   * Bind a request. The loop drives {@link RequestBoundExecutor.plan}; `execute` is
   * the read/compat shim that runs a call to completion. `confirmations` are the
   * tokens the client presented on THIS request; an empty list is the
   * normal read-only case and also the first turn of an action, before the human has
   * agreed to anything.
   */
  forRequest(
    ctx: HttpContext,
    tenant: TenantModelContract,
    fullSet: ToolRegistry,
    principalHash?: PrincipalMac | null,
    confirmations: readonly string[] = []
  ): RequestBoundExecutor {
    const plan = (call: AIToolCall, signal: AbortSignal, round: number): Promise<ToolCallPlan> =>
      this.#planOne(ctx, tenant, fullSet, call, signal, round, principalHash ?? null, confirmations)
    return {
      plan,
      execute: async (call, signal, round) => {
        const planned = await plan(call, signal, round)
        if (planned.kind !== 'run') {
          // Only the tool loop turns a challenge into a client-facing SSE frame;
          // reaching one through the direct path means an action was driven off-loop.
          throw new AIException(
            'tool_confirmation_required',
            'an action tool needs confirmation, which the tool loop issues, not this path'
          )
        }
        return planned.run()
      },
    }
  }

  /**
   * Classify one call under the full gate WITHOUT running its effect.
   * Resolve the tool (`tool_unknown`), refuse a disabled action
   * (`tool_action_disabled`), authorize (`tool_denied`), validate arguments
   * (`tool_input_invalid`), re-assert the ambient tenancy scope (`tenant_scope_mismatch`,
   * the confused-deputy defense): each is a FATAL throw the loop renders in-band.
   * Then, for an action, decide confirmation: a `challenge` to put to the human, or
   * a verified token to run under. The returned `run` thunk carries the effect (the
   * ledger claim, the fail-closed intent audit, the scoped+timed handler, the fenced
   * result), so nothing mutates until the loop invokes it once the whole round is
   * clear.
   */
  async #planOne(
    ctx: HttpContext,
    tenant: TenantModelContract,
    fullSet: ToolRegistry,
    call: AIToolCall,
    signal: AbortSignal,
    round: number,
    principalHash: PrincipalMac | null,
    confirmations: readonly string[]
  ): Promise<ToolCallPlan> {
    const toolsConfig = this.deps.getToolsConfig()
    const maxResultChars = resolveMaxToolResultChars(toolsConfig?.maxToolResultChars)
    const startedAt = Date.now()
    this.#metric(tenant.id, AI_TOOL_CALLS_METRIC, 1)

    // `tool` is captured for the catch (its `mode` labels the audit row): undefined
    // until the tool resolves, so a `tool_unknown` denial audits mode 'read'.
    let tool: AIToolHostDefinition | undefined
    try {
      // Gate order: each throws its own AIException (+ Isthmus guard) on refusal.
      const t = resolveKnownTool(fullSet, call.name, tenant.id)
      tool = t
      assertActionAllowed(t, tenant.id, toolsConfig)
      const scope = await authorizeToolScope(ctx, tenant, t, toolsConfig)
      const args = validateToolInput(call.arguments, t, {
        ...(toolsConfig?.maxToolArgsChars !== undefined
          ? { maxArgsChars: toolsConfig.maxToolArgsChars }
          : {}),
        tenantId: tenant.id,
      })

      // The confused-deputy re-assertion, BEFORE any `runScoped` binds the scope
      // (mirrors `ai_audit_writer.append` and `vector_store #target`): reading the
      // active scope here reflects the caller's AMBIENT scope, so if the request is
      // already running inside a tenancy scope it must be this tenant's. Reading it
      // inside the bind instead would compare the just-set scope to itself, a
      // tautology. It stays in THIS try so a breach is audited (outcome 'error'),
      // then rethrown as a FATAL abort. An undefined ambient scope (the normal
      // streaming path, none bound) trusts the caller; the kernel ContextSeal remains
      // the per-query backstop.
      assertActiveToolScope(this.deps.activeScopeTenantId(), tenant.id)

      // An action tool needs a human to have agreed to THIS call before it runs. The
      // decision is side-effect-free: a `challenge` mints a token but claims no fence
      // and runs nothing, so the loop can scan a whole round before committing.
      let confirmation: { effectKey: string; principalHash: PrincipalMac } | null = null
      if (t.mode === 'action') {
        const decision = await this.#planAction(t, tenant, args, principalHash, confirmations, call)
        if (decision.kind === 'challenge') {
          // A CHALLENGE IS A DURABLE EVENT AND IT USED TO BE WRITTEN NOWHERE. The frame
          // went out and the round ended with nothing in the chain, so "how many times
          // was a person asked to authorize this, and about what" had no answer. The
          // re-challenge arm makes that worse rather than introducing it, because that
          // one also discloses a recorded result to the principal.
          //
          // `latencyMs` is null for the same reason the intent row's is: no handler has
          // run, so there is nothing to time, and a number here would be the gate's own
          // cost wearing the handler's name.
          await this.#auditToolSafe(tenant.id, principalHash, call.name, 'action', round, {
            outcome: 'challenged',
            reason:
              decision.challenge.previous === undefined
                ? 'action_challenge'
                : 'action_rechallenge_settled',
            latencyMs: null,
          })
          return decision
        }
        confirmation = { effectKey: decision.effectKey, principalHash: decision.principalHash }
      }

      const confirmed = confirmation
      return {
        kind: 'run',
        run: () =>
          this.#runCall(
            ctx,
            tenant,
            t,
            call,
            args,
            scope,
            confirmed,
            round,
            principalHash,
            maxResultChars,
            startedAt,
            signal
          ),
      }
    } catch (error) {
      // A FATAL gate refusal (unknown / action-disabled / denied / invalid / a
      // failed summary) or the scope breach: meter the denial, audit it, and
      // rethrow so the loop renders it in-band and aborts. A scope breach is the one
      // 'error' outcome; the rest are 'denied'. The precise code rides in `reason`.
      this.#metric(tenant.id, AI_TOOL_DENIALS_METRIC, 1)
      const code = error instanceof AIException ? error.aiCode : 'error'
      await this.#auditToolSafe(tenant.id, principalHash, call.name, tool?.mode ?? 'read', round, {
        outcome: code === 'tenant_scope_mismatch' ? 'error' : 'denied',
        reason: code,
        latencyMs: Date.now() - startedAt,
      })
      throw error
    }
  }

  /**
   * Run one already-planned call to completion. For a confirmed action it FIRST
   * claims the fence and writes the fail-closed intent audit (a refusal there,
   * either a replay or the intent write failing, is fatal: meter, audit, rethrow like a
   * gate refusal). Then it runs the handler inside `tenancy.run` under the per-tool
   * timeout, fences the result, closes the fence, and audits the outcome. A handler
   * that merely fails degrades to a bounded error result so the loop continues.
   */
  async #runCall(
    ctx: HttpContext,
    tenant: TenantModelContract,
    tool: AIToolHostDefinition,
    call: AIToolCall,
    args: Record<string, unknown>,
    scope: ToolScope,
    confirmation: { effectKey: string; principalHash: PrincipalMac } | null,
    round: number,
    principalHash: PrincipalMac | null,
    maxResultChars: number,
    startedAt: number,
    signal: AbortSignal
  ): Promise<AIMessage> {
    let claimedKey: string | undefined
    if (confirmation) {
      try {
        claimedKey = await this.#claimAndAuditIntent(
          tenant,
          tool,
          confirmation.effectKey,
          round,
          confirmation.principalHash
        )
      } catch (error) {
        this.#metric(tenant.id, AI_TOOL_DENIALS_METRIC, 1)
        const code = error instanceof AIException ? error.aiCode : 'error'
        await this.#auditToolSafe(tenant.id, principalHash, call.name, 'action', round, {
          outcome: 'denied',
          reason: code,
          latencyMs: Date.now() - startedAt,
        })
        throw error
      }
    }

    const toolsConfig = this.deps.getToolsConfig()
    const timeoutMs = clamp(
      toolsConfig?.toolTimeoutMs,
      DEFAULT_TOOL_TIMEOUT_MS,
      MAX_TOOL_TIMEOUT_MS
    )

    // The handler run is HOISTED out of the `runScoped` callback, which is not a tidy-up: the
    // classifier has to read the abort's recorded cause, and `toolAbort`'s handle is declared
    // inside that callback and is out of scope at the catch. D4-I5's first draft put the
    // classifier at the catch and it was not callable.
    const run = await this.#runToolHandler({
      tenant,
      ctx,
      tool,
      args,
      scope,
      signal,
      timeoutMs,
      ...(claimedKey ? { claimedKey } : {}),
    })
    const failed = run.outcome !== 'completed'

    if (failed) this.#metric(tenant.id, AI_TOOL_ERRORS_METRIC, 1)
    // The METRIC keeps whole-call time on purpose: an operator watching tool latency wants what
    // the request paid, gate included. The durable ROW gets the handler's own time, which is a
    // different question, and conflating them is how the settled row came to overstate every
    // handler by however long its preflight took.
    this.#metric(tenant.id, AI_TOOL_LATENCY_METRIC, Date.now() - startedAt)

    // A tool result that forged the `</tool_result>` fence is neutralized by
    // buildToolResultTurn; when it did, surface the dedicated per-tenant structural
    // counter (the guard event fired tenant-less inside the neutralizer).
    const fenceStats = { neutralized: 0 }
    // The word the MODEL reads, which is the same word the durable row carries, so a person
    // reading the audit and a model reading the turn are told the same thing. The `??` that
    // stood here was dead: `AUDIT_REASON` is total over the outcome vocabulary and `completed`
    // is the only member with a null word, which this branch cannot reach. A fallback on a
    // total lookup is the fallback-shaped thing this bundle punishes, so it is gone.
    const failureWord = TOOL_FAILURE_WORD[run.outcome]
    const resultTurn =
      failureWord === null
        ? buildToolResultTurn(call.id, run.value, maxResultChars, fenceStats)
        : buildToolResultTurn(call.id, { error: failureWord }, maxResultChars, fenceStats)
    if (fenceStats.neutralized > 0) {
      this.#metric(tenant.id, AI_INJECTION_STRUCTURAL_METRIC, fenceStats.neutralized)
    }

    // Close the fence for an action. The recorded result is the bounded, fenced turn,
    // so a replay hands back exactly what the first attempt produced rather than
    // re-deriving it. `settle` is fail-closed and `fail` is best-effort: see the
    // ledger for why the two differ.
    if (claimedKey) {
      const action = LEDGER_ACTION[run.outcome]
      if (action === 'settle') {
        await this.deps.actionLedger?.settle(tenant.id, claimedKey, resultTurn.content)
      } else if (action === 'fail') {
        await this.deps.actionLedger?.fail(
          tenant.id,
          claimedKey,
          AUDIT_REASON[run.outcome] ?? 'tool_execution_failed'
        )
      }
      // `none` writes nothing and leaves the row at `claimed`. There is deliberately no third
      // branch and no `else`: the action came out of a total `Record`, so this reads every
      // member the vocabulary has.
    }

    await this.#auditToolSafe(tenant.id, principalHash, call.name, tool.mode ?? 'read', round, {
      outcome: AUDIT_OUTCOME[run.outcome],
      reason: AUDIT_REASON[run.outcome],
      latencyMs: run.millis,
    })
    return resultTurn
  }

  /**
   * The action-tool confirmation decision, side-effect-free. Called only
   * for `mode: 'action'`. `resolveActionConfirmation` re-derives the binding from
   * THIS request and reads only `jti`/`exp` off the wire, so a token for another
   * tenant, user, tool or arguments simply is not this value; it throws the fatal
   * cases (no machinery, no principal, a presented-but-unmatched token) and returns
   * either a `confirmed` token to run under or a `challenge` to put to the human. No
   * token at all is NOT an error: it is the first turn, and the challenge (with its
   * fail-closed, bounded, host-authored summary) is what the loop emits. NOTHING is
   * claimed or audited here: the fence and the intent write live in `#runCall`, so a
   * challenged round mutates nothing.
   */
  async #planAction(
    tool: AIToolHostDefinition,
    tenant: TenantModelContract,
    args: Record<string, unknown>,
    principalHash: PrincipalMac | null,
    confirmations: readonly string[],
    call: AIToolCall
  ): Promise<
    | { kind: 'challenge'; challenge: ToolConfirmationChallenge }
    // `principalHash` rides along because the ledger row needs it and because this arm
    // is where its non-nullness was ESTABLISHED: `decideActionConfirmation` refuses an
    // action with no principal before returning `confirmed`, and the binding it hands
    // back types the field as a plain `string`. Re-reading the nullable parameter above
    // and asserting it would be a cast standing in front of a proof already in hand.
    | { kind: 'run'; effectKey: string; principalHash: PrincipalMac }
  > {
    // Two ways there is no binding, kept apart all the way to the refusal. A null
    // hash means the arguments cannot be canonicalized injectively, which is a
    // different fact from an unauthenticated caller and has a different remedy.
    const argsHash = hashToolArgs(args)
    const attempt: ActionBindingAttempt =
      principalHash === null
        ? { kind: 'no_principal' }
        : argsHash === null
          ? { kind: 'unbindable_args' }
          : {
              kind: 'bound',
              binding: { tenantId: tenant.id, principalHash, toolName: tool.name, argsHash },
            }
    const decision = decideActionConfirmation(
      tool,
      tenant.id,
      attempt,
      // The verifier is handed in as a closure, so this function keeps the presented
      // tokens and the DECISION function never sees them. T1's count cannot be read
      // where the verdict is taken.
      (binding) =>
        this.deps.confirmationMacKey === undefined
          ? null
          : verifyPresentedConfirmation(
              this.deps.confirmationMacKey,
              confirmations,
              binding,
              tool.name
            ),
      this.deps.confirmationMacKey,
      this.deps.actionLedger !== undefined
    )
    if (decision.kind === 'confirmed') {
      const effectKey = decision.confirmation.effectKey
      // THE REPLAY IS DECIDED HERE, IN THE PLAN PHASE, AND THAT IS A CHANGE OF PLACE
      // AS MUCH AS OF ANSWER. The refusal used to be thrown from `run`, inside
      // `#claimAndAuditIntent`, which broke the one property the plan scan exists for:
      // a round proposing two actions could run the first and then die refusing the
      // second, half-applied, which `tool_loop.ts`'s scan is written to prevent and
      // says so. `peek` is a READ, so the plan phase stays free of effects: it takes
      // no fence, and `claim`'s own return in `run` remains the authority for the
      // narrow race where another request settles the key in between.
      const peeked = this.deps.actionLedger
        ? await this.deps.actionLedger.peek(tenant.id, effectKey)
        : null
      if (peeked !== null) {
        const verdict = noteReplayVerdict(
          claimVerdict({ kind: 'replay', state: peeked.state, result: peeked.result }),
          tenant.id,
          tool.name
        )
        if (verdict.kind === 'fatal') throw claimRefusal(verdict.state, tenant.id, tool.name)
        if (verdict.kind === 'rechallenge') {
          // A FRESH token, because the presented one is spent. Its nonce makes a new
          // effect key, so agreeing runs the action again rather than being fenced
          // out: that is the point. The human is the one who decides, and they decide
          // with the recorded result in front of them.
          const minted = decision.remint()
          return {
            kind: 'challenge',
            challenge: {
              id: call.id,
              name: tool.name,
              summary: renderActionSummary(tool, args, tenant.id),
              token: minted.token,
              expiresAt: minted.expiresAt,
              previous: verdict.previous,
            },
          }
        }
      }
      return { kind: 'run', effectKey, principalHash: decision.binding.principalHash }
    }
    return {
      kind: 'challenge',
      challenge: {
        id: call.id,
        name: tool.name,
        summary: renderActionSummary(tool, args, tenant.id),
        token: decision.minted.token,
        expiresAt: decision.minted.expiresAt,
      },
    }
  }

  /**
   * Claim the at-most-once fence and write the fail-closed intent audit, BEFORE the
   * effect. A `replay` means this exact token already fired: `assertClaimUsable`
   * throws so it never runs again. The intent write inverts the read-tool ordering
   * (which audits best-effort afterwards): a mutation that ran with no durable record
   * of intent is one nobody can account for, so if the intent cannot be written the
   * action does not happen. Returns the claimed effect key (the handler's optional
   * idempotency key).
   */
  async #claimAndAuditIntent(
    tenant: TenantModelContract,
    tool: AIToolHostDefinition,
    effectKey: string,
    round: number,
    principalHash: PrincipalMac
  ): Promise<string> {
    // `resolveActionConfirmation` refused when the ledger was absent, so reaching here
    // means it is present. The compiler cannot follow that through, and re-testing it
    // would add a second unreachable refusal path for the same fact.
    const claim = await this.deps.actionLedger!.claim(
      tenant.id,
      effectKey,
      tool.name,
      principalHash
    )
    if (claim.kind === 'replay') this.#metric(tenant.id, AI_TOOL_ACTION_REPLAYED_METRIC, 1)
    const verdict = claimVerdict(claim)
    // A REPLAY REACHING HERE IS THE RACE AND NOT THE COMMON CASE, because the plan
    // phase peeked and routed. `settled` therefore cannot go back to the human from
    // here: we owe the caller a result turn, the round is past its scan, and a
    // re-challenge at this point would end a stream that has already run whatever
    // preceded this call. Refusing is the honest answer, and it is the same refusal
    // the token has always earned once it is spent.
    if (verdict.kind === 'rechallenge') {
      throw claimRefusal('settled', tenant.id, tool.name)
    }
    if (verdict.kind === 'fatal') throw claimRefusal(verdict.state, tenant.id, tool.name)

    await (this.deps.toolAudit ?? noopToolAuditSink).append({
      tenantId: tenant.id,
      principalHash,
      toolName: tool.name,
      mode: 'action',
      outcome: 'intent',
      reason: 'action_intent',
      round,
      tokens: 0,
      occurredAt: new Date().toISOString(),
      // The handler has not run, so there is nothing to time yet. The settled row
      // carries the duration.
      latencyMs: null,
    })

    this.#metric(tenant.id, AI_TOOL_ACTION_EXECUTED_METRIC, 1)
    return effectKey
  }

  /** Best-effort per-tenant metric: a failing sink can never touch the tool call. */
  #metric(tenantId: string, name: string, value: number): void {
    try {
      this.deps.emitMetric?.(tenantId, name, value)
    } catch {
      /* metrics are best-effort */
    }
  }

  /**
   * Write one `op: 'tool'` audit row, best-effort (like the chat `#auditSafe`): a
   * read-tool audit failure must not fail the loop. The event carries only non-PII
   * fields (never the arguments or the result). NOTE: an action tool's
   * intent must instead be written FAIL-CLOSED before the effect; that path lands
   * with the action-tool confirmation flow.
   */
  /**
   * Run one handler and say which of the four things happened.
   *
   * THE CLASSIFICATION IS THE POINT and the shapes it separates are not interchangeable:
   *
   *   - `not_started`: the signal was already aborted when the run began, so the handler was
   *     never called. Definite, knowable, and today's behaviour kept because it is right.
   *   - `indeterminate`: the handler WAS called and the race rejected on an abort. The effect
   *     may have landed. Nothing here knows, and the whole of D4-I5 is that the record says so.
   *   - `threw`: the handler itself rejected. Definite: the handler decided.
   *   - `completed`: it returned.
   *
   * `threw` and `indeterminate` were ONE state before, both reached by the same bare `catch`,
   * and the abort's cause was then reconstructed by comparing elapsed time against the
   * configured timeout. `toolAbort` records its cause at the site that aborts, so the two are
   * told apart by what happened rather than by arithmetic on a clock.
   *
   * The race against the composed signal stays exactly as it was and for the same reason: a
   * handler that IGNORES its `AbortSignal` cannot hang the single pump past `toolTimeoutMs`, so
   * the pump, the reservation and the per-tenant concurrency slot are freed even though the
   * handler keeps running detached. That detachment is precisely why the outcome is
   * `indeterminate` and not `threw`.
   */
  async #runToolHandler(options: {
    readonly tenant: TenantModelContract
    readonly ctx: HttpContext
    readonly tool: AIToolHostDefinition
    readonly args: Record<string, unknown>
    readonly scope: ToolScope
    readonly signal: AbortSignal
    readonly timeoutMs: number
    readonly claimedKey?: string
  }): Promise<ToolRunResult> {
    const { tenant, ctx, tool, args, scope, signal, timeoutMs, claimedKey } = options
    const abort = toolAbort(signal, timeoutMs)
    const elapsed = markHandlerStart()
    try {
      if (abort.alreadyAborted) {
        return { outcome: 'not_started', value: undefined, millis: elapsed(), cause: abort.cause() }
      }
      try {
        const value = await this.deps.runScoped(tenant, async () =>
          runWithAbort(
            () =>
              tool.handler(args, {
                tenant,
                ctx,
                signal: abort.signal,
                ...(scope.kind === 'allow' && scope.filter ? { filter: scope.filter } : {}),
                // Only a confirmed action carries one. The satellite already fences the effect;
                // this is for a handler whose own downstream wants an idempotency key of its own.
                ...(claimedKey ? { idempotencyKey: claimedKey } : {}),
              }),
            abort.signal
          )
        )
        return { outcome: 'completed', value, millis: elapsed(), cause: null }
      } catch {
        // Fall through to the classification below.
      }
      // WHICH REJECTION THIS WAS, decided by the recorded cause and not by a clock. A cause
      // means the composed signal fired, which means the race rejected and the handler is still
      // running detached, so nothing here can say whether the effect landed.
      const cause = abort.cause()
      return {
        outcome: cause === null ? 'threw' : 'indeterminate',
        value: undefined,
        millis: elapsed(),
        cause,
      }
    } finally {
      abort.dispose()
    }
  }

  async #auditToolSafe(
    tenantId: string,
    principalHash: PrincipalMac | null,
    toolName: string,
    mode: 'read' | 'action',
    round: number,
    // DISCRIMINATED ON PURPOSE, which is the half of D4-I5's brand that does the work. A
    // DENIAL never reached a handler, so gate time is the only measurement there is and a plain
    // number is correct. A row about a RUN wants the handler's own elapsed time, and the two
    // differ by the gate, the confirmation check and the ledger claim. The settled row was
    // given gate time, so every one of them overstated its handler by however long the preflight
    // took, and nothing could see it because both are numbers. Only {@link markHandlerStart}
    // mints a `HandlerMillis`, so passing the round's elapsed time here does not compile.
    result:
      | { outcome: PreHandlerAuditOutcome; reason: string | null; latencyMs: number | null }
      | { outcome: PostRunAuditOutcome; reason: string | null; latencyMs: HandlerMillis }
  ): Promise<void> {
    try {
      await (this.deps.toolAudit ?? noopToolAuditSink).append({
        tenantId,
        principalHash,
        toolName,
        mode,
        outcome: result.outcome,
        reason: result.reason,
        round,
        tokens: 0,
        occurredAt: new Date().toISOString(),
        latencyMs: result.latencyMs,
      })
    } catch {
      /* best-effort: a guard.ai_audit_write_failed already tripped in the writer */
    }
  }
}

/**
 * Fence a handler's return as an untrusted `role: 'tool'` result turn.
 * The result is coerced to a string (`undefined`/`null` -> empty, non-string ->
 * JSON, non-serializable -> a safe placeholder), bounded to `maxChars`, and any
 * occurrence of the fence token inside it is neutralized so it cannot forge a
 * closing tag and "break out" of its block, exactly like the retrieved-context
 * fence. Role separation (a `tool` turn, never a trusted instruction turn) is the
 * real defense; the fence is defense-in-depth. Pure, so it unit-tests alone.
 */
export function buildToolResultTurn(
  toolCallId: string,
  result: unknown,
  maxChars: number,
  stats?: { neutralized: number }
): AIMessage {
  const serialized = serializeToolResult(result)
  const open = `<${AI_TOOL_FENCE_TAG}>`
  const close = `</${AI_TOOL_FENCE_TAG}>`
  const budget = Math.max(0, maxChars - open.length - close.length)
  // Neutralize is length-preserving (same-length replacement), so bound first.
  const bounded = serialized.length > budget ? serialized.slice(0, budget) : serialized
  const { text: body, neutralized } = neutralizeToolFence(bounded)
  if (neutralized && stats) stats.neutralized += 1
  return aiMessage({ role: 'tool', content: `${open}${body}${close}`, toolCallId })
}

function serializeToolResult(result: unknown): string {
  if (result === undefined || result === null) return ''
  if (typeof result === 'string') return result
  try {
    return JSON.stringify(result) ?? ''
  } catch {
    // Circular / BigInt / other non-JSON value: a bounded, safe placeholder.
    return '"tool result was not serializable"'
  }
}

/**
 * Neutralize the fence token inside a tool result (case-insensitive,
 * length-preserving), so a tool result cannot forge `</tool_result>` and break out
 * of its fenced `role: 'tool'` turn. It is OBSERVABLE the same way the
 * retrieved-context fence is: a real rewrite emits `guard.ai_injection_structural`
 * (tenant-less; the caller emits the per-tenant counter from `neutralized`) so a
 * tool probing for a fence breakout is no longer invisible. The neutralization
 * behavior is unchanged; role separation stays the control.
 */
function neutralizeToolFence(text: string): { text: string; neutralized: boolean } {
  const replaced = text.replace(new RegExp(AI_TOOL_FENCE_TAG, 'gi'), 'tool-result')
  const neutralized = replaced !== text
  if (neutralized) {
    emitAiGuardEvent('guard.ai_injection_structural', { metadata: { fence: AI_TOOL_FENCE_TAG } })
  }
  return { text: replaced, neutralized }
}

/**
 * Await `work()` but stop waiting the instant `signal` aborts (the per-tool
 * timeout, a client disconnect, or a liveness revoke). An `AbortSignal` is
 * cooperative, so a handler that never inspects it would otherwise block the single
 * pump indefinitely. This races the handler promise against the abort and
 * rejects on abort (the caller degrades the call). The handler may keep running
 * detached; its late settlement is consumed here so it never surfaces as an
 * unhandled rejection. An already-aborted signal rejects before `work` even starts.
 */
/**
 * What running one tool handler turned out to be.
 *
 * Four members and not a boolean, and the fourth is the whole invariant. `failed = true` covered
 * a handler that threw, a handler the timer aborted, and a handler that never started, and the
 * ledger then recorded a DEFINITE failure for all three. For a mutation that is a lie in the one
 * direction that costs money: the effect may have landed, the row said it did not, and the human
 * who was told so retried it. `indeterminate` is the honest word and it buys exactly one thing,
 * that the row is not rewritten, which is what makes the "unknown" the ledger already documents
 * reachable.
 *
 * `not_started` is kept DEFINITE because it is knowable: the signal was already aborted when the
 * run began, so the handler was never called. A timeout cannot produce it, `clamp` guaranteeing
 * at least one millisecond against a timer that fires on a later tick.
 */
export const TOOL_RUN_OUTCOMES = ['completed', 'threw', 'not_started', 'indeterminate'] as const

export type ToolRunOutcome = (typeof TOOL_RUN_OUTCOMES)[number]

/** Why the composed signal aborted. Two causes over three sites; see {@link toolAbort}. */
export const TOOL_ABORT_CAUSES = ['tool_timeout', 'request_aborted'] as const

export type ToolAbortCause = (typeof TOOL_ABORT_CAUSES)[number]

/**
 * What each outcome does to the at-most-once row.
 *
 * A `Record` and NOT a `switch` with a `default:`, which is the rule this bundle states in those
 * words: a `default` absorbs the member it exists to catch, so a fifth outcome would silently
 * inherit whichever arm it fell into. `if (failed) ledger.fail(...)` cannot be written against
 * this, there being no boolean and `none` being an entry rather than the absence of a branch.
 */
const LEDGER_ACTION: Record<ToolRunOutcome, 'settle' | 'fail' | 'none'> = {
  completed: 'settle',
  threw: 'fail',
  not_started: 'fail',
  // The row stays `claimed`, which `action_ledger.ts` already documents as meaning unknown. It
  // does not prevent a second execution and it is not trying to: the fence does that. What it
  // does is decline to lie about the first.
  indeterminate: 'none',
}

/**
 * What each outcome says on the durable audit row.
 *
 * Typed as the seam's union MINUS the two an already-run call cannot be: `intent` is the row
 * written before the effect and `denied` is a gate refusal, so naming either here would be a
 * row claiming the call never ran. Derived with `Exclude` rather than retyped, so a member added
 * to the seam arrives here.
 */
/**
 * Outcomes a call that never reached a handler can carry. `error` is here beside `denied`
 * because a scope breach is also a gate refusal: nothing ran, so gate time is the measurement.
 */
/**
 * `challenged` joins the pre-handler side, which is the half of this partition that
 * carries the meaning: a challenge happens with no handler run, so its `latencyMs` is
 * the gate's own time or null, and it must not be assignable to the `HandlerMillis` the
 * post-run arm requires. The partition is what makes that a compile error rather than a
 * row whose duration silently describes the wrong thing.
 */
type PreHandlerAuditOutcome = 'denied' | 'error' | 'challenged'

type PostRunAuditOutcome = Exclude<AiToolAuditEvent['outcome'], 'intent' | PreHandlerAuditOutcome>

const AUDIT_OUTCOME: Record<ToolRunOutcome, PostRunAuditOutcome> = {
  completed: 'completed',
  threw: 'failed',
  not_started: 'failed',
  indeterminate: 'unknown',
}

/**
 * The reason word each outcome writes, so an operator reading the row learns which of the four.
 *
 * ONE TABLE FOR BOTH READERS, the durable row and the tool-result turn the model receives. They
 * were two literals before and could disagree, which would have left a model told one thing and
 * an operator reading another about the same call.
 *
 * KEPT AS AN EXPORTED ARRAY TOO, AND THE REASON IS ABOUT AN INSTRUMENT. `build-wave0-census.mjs`
 * counts failure responses whose `error` field is a string LITERAL that is not a declared error
 * code, and its own docblock says it judges the literal and not the data flow. Routing this word
 * through a lookup made one of its six findings INVISIBLE, and the census fell from six to five
 * for no reason that is true of the tree: nothing was repaired. The words are listed here so a
 * reader looking for them finds them, and the census generator's docblock records that its five
 * is not progress.
 */
const AUDIT_REASON: Record<ToolRunOutcome, string | null> = {
  completed: null,
  threw: 'tool_execution_failed',
  not_started: 'tool_handler_not_started',
  indeterminate: 'tool_handler_indeterminate',
}

/** The same table, read by the turn builder. One source, so the two readers cannot disagree. */
const TOOL_FAILURE_WORD = AUDIT_REASON

/**
 * The words this module can put in a tool result's `error` field, named so they are greppable.
 *
 * Not a second vocabulary: it is derived from the one table above, so it cannot drift from it.
 */
export const TOOL_FAILURE_WORDS = TOOL_RUN_OUTCOMES.map((outcome) => AUDIT_REASON[outcome]).filter(
  (word): word is string => word !== null
)

/**
 * Milliseconds the HANDLER ran for, as distinct from milliseconds the whole gated call took.
 *
 * The two differ by the gate, the confirmation check and the ledger claim, and the settled row
 * wants the first. It was given the second, `Date.now() - startedAt` measured from before the
 * gate, so every settled row overstated the handler by however long the preflight took. The
 * brand makes passing the round's elapsed time a compile error rather than a number nobody
 * checks, and the denial rows keep gate time deliberately: for a call that never reached a
 * handler, gate time IS the measurement.
 */
declare const HANDLER_MILLIS: unique symbol

export type HandlerMillis = number & { readonly [HANDLER_MILLIS]: 'markHandlerStart' }

/**
 * Start the handler clock. The returned reader is the only mint, so a value of this type is one
 * somebody started a handler for.
 */
export function markHandlerStart(): () => HandlerMillis {
  const at = Date.now()
  return () => (Date.now() - at) as HandlerMillis
}

/** One handler run, classified, with the handler's own elapsed time. */
export interface ToolRunResult {
  readonly outcome: ToolRunOutcome
  readonly value: unknown
  readonly millis: HandlerMillis
  readonly cause: ToolAbortCause | null
}

function runWithAbort<T>(work: () => Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error('tool handler aborted before it started'))
      return
    }
    const onAbort = (): void => reject(new Error('tool handler aborted'))
    signal.addEventListener('abort', onAbort, { once: true })
    Promise.resolve()
      .then(work)
      .then(
        (value) => {
          signal.removeEventListener('abort', onAbort)
          resolve(value)
        },
        (error) => {
          signal.removeEventListener('abort', onAbort)
          reject(error)
        }
      )
  })
}

/**
 * Compose the request signal with a per-tool timeout into one child signal. It
 * aborts when the parent aborts (disconnect / deadline / budget) OR after
 * `timeoutMs`. `dispose` clears the timer and detaches the listener so a completed
 * tool leaves nothing pending.
 */
/**
 * The composed abort for one handler run, where every abort site RECORDS ITS OWN CAUSE.
 *
 * WHY THE CAUSE IS CONSTRUCTED RATHER THAN INFERRED, which is the half of D4-I5 that is not a
 * type. The caller used to decide, after the fact, whether an abort had been a timeout or a
 * client disconnect by comparing elapsed time against the configured timeout, and that is a
 * guess: a handler aborted by the parent at the moment the timer would also have fired reads as
 * a timeout, and the durable record then said the operator's timeout bit when the client had
 * gone. There are three abort sites and exactly two causes, so each one writes its answer down
 * here and nothing downstream has to reconstruct it.
 *
 * `alreadyAborted` is separate from `cause` on purpose. Both say `request_aborted`, and only one
 * of them means the handler never ran, which is the difference between a durable `failed` that
 * is TRUE and an `indeterminate` that declines to claim anything.
 */
function toolAbort(
  parent: AbortSignal,
  timeoutMs: number
): {
  signal: AbortSignal
  alreadyAborted: boolean
  cause: () => ToolAbortCause | null
  dispose: () => void
} {
  const controller = new AbortController()
  let cause: ToolAbortCause | null = null

  if (parent.aborted) {
    cause = 'request_aborted'
    controller.abort()
    return {
      signal: controller.signal,
      alreadyAborted: true,
      cause: () => cause,
      dispose: () => {},
    }
  }

  const onAbort = (): void => {
    cause = 'request_aborted'
    controller.abort()
  }
  parent.addEventListener('abort', onAbort, { once: true })
  const timer = setTimeout(() => {
    cause = 'tool_timeout'
    controller.abort()
  }, timeoutMs)
  if (typeof timer.unref === 'function') timer.unref()
  return {
    signal: controller.signal,
    alreadyAborted: false,
    cause: () => cause,
    dispose: () => {
      clearTimeout(timer)
      parent.removeEventListener('abort', onAbort)
      // LAST, AND IT WAS MISSING. Clearing the timer and detaching the parent
      // listener without aborting leaves this signal permanently DEFUSED: it can no
      // longer fire on the tool's own timeout, because the timer is gone, nor on a
      // client disconnect, because the listener is gone. And `#runHandler`'s own
      // comment, twenty lines up, states the precondition that makes that matter:
      // "a cause means the composed signal fired, which means the race rejected and
      // the handler is still running detached". A handler still running held a
      // signal that could never tell it to stop.
      //
      // This is the defect `host_deadline.ts` repaired in its own `dispose`, in a
      // SECOND COPY of that composition, which is what the first sentence of that
      // module predicts: "a second copy of a deadline is how one of them ends up
      // subtly weaker than the other". The copy exists for a reason this rail does
      // not take away, that every abort site records its own cause, so the fix is
      // the missing line and not a merge. It is safe here because `cause()` is read
      // inside the `try` and this runs in the `finally`, which is the same ordering
      // every other raced seam in this package relies on; a bare abort sets no
      // cause, so nothing downstream reads a different one.
      controller.abort(new Error('host_seam_closed'))
    },
  }
}

function clamp(value: number | undefined, fallback: number, ceiling: number): number {
  const v = value ?? fallback
  if (!Number.isInteger(v) || v < 1) return Math.min(fallback, ceiling)
  return Math.min(v, ceiling)
}
