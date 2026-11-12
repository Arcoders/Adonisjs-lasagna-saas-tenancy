import type { HttpContext } from '@adonisjs/core/http'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'
import type { AIToolHostDefinition, AIToolsConfig, ToolScope } from '../config/define_config.js'
import type { AIToolDefinition } from '../config/ai_provider_contract.js'
import AIException from '../runtime/ai_exception.js'
import { assertNever, tokenizeTenantId } from '@adonisjs-lasagna/sol/sdk'
import { emitAiGuardEvent } from '../guards/ai_guard_audit.js'
import { checkToolDefinition } from '../config/tool_definition_shape.js'
import {
  mintToolConfirmation,
  verifyToolConfirmation,
  type MintedConfirmation,
  type ToolConfirmationBinding,
} from './tool_confirmation.js'
import { AI_TOOL_ARGS_SUMMARY_MAX_CHARS, MAX_TOOL_DEFS } from '../config/constants.js'

/**
 * The tool authorization + capability gates, the security
 * core of tool calling. Each function is pure of the loop and the executor, so a
 * spec (and the guard-emission matrix) drives it directly; each emits its own
 * Isthmus guard on the line before it throws, mirroring `access_gate.ts`. Every
 * gate is fail-closed and every refusal is a typed {@link AIException}, never a 500.
 */

/**
 * Resolve the FULL tool set available to a request, behind a per-tenant
 * default-deny (mirrors `allowedProviders`). Absent `config.ai.tools`
 * (or no `registry`/`resolveTools`) yields no tools. The static `registry` and
 * the dynamic `resolveTools` combine, first-wins by name; malformed entries are
 * dropped. This is the full set (read AND action) the executor gates a call
 * against; the advertised subset ({@link advertisedTools}) is what reaches the model.
 *
 * A `resolveTools` THROW is a refusal, not a 500 and not a silent tool-free chat:
 * the host's resolver is the per-tenant policy decision, so a resolver that cannot
 * decide (its policy backend is down) must not be read as "this tenant gets no
 * tools", which would answer ungrounded as though tool calling were unavailable.
 * It denies with the pinned `tool_denied`, mirroring how `authorizeToolScope` and
 * `resolveRetrievalScope` treat their own host hooks failing.
 */
export async function resolveToolRegistry(
  ctx: HttpContext,
  tenant: TenantModelContract,
  toolsConfig: AIToolsConfig | undefined
): Promise<AIToolHostDefinition[]> {
  if (!toolsConfig) return []
  const out: AIToolHostDefinition[] = []
  const seen = new Set<string>()
  const add = (list: readonly AIToolHostDefinition[] | undefined): void => {
    for (const tool of list ?? []) {
      const verdict = checkToolDefinition(tool)
      switch (verdict.kind) {
        case 'malformed':
          // Dropping was silent here until D4-I2, and a dynamic tool refused by the
          // boot validator but admitted by this one was the whole of the divergence.
          // The reason word says which field, so an operator reading the event can
          // tell a missing handler from a `mode` the union does not have.
          emitAiGuardEvent('guard.ai_tool_denied', {
            tenantId: tenant.id,
            metadata: {
              tool: String((tool as { name?: unknown } | null)?.name ?? '').slice(0, 64),
              reason: 'malformed_definition',
              field: verdict.field,
            },
          })
          continue
        case 'ok':
          if (seen.has(tool.name)) continue
          seen.add(tool.name)
          out.push(tool)
          continue
        default:
          return assertNever(verdict, 'ai tool definition verdict')
      }
    }
  }
  add(toolsConfig.registry)
  if (toolsConfig.resolveTools) {
    let resolved: readonly AIToolHostDefinition[] | undefined
    try {
      resolved = await toolsConfig.resolveTools(ctx, tenant)
    } catch (error) {
      emitAiGuardEvent('guard.ai_tool_denied', {
        tenantId: tenant.id,
        metadata: { reason: 'resolver_error' },
      })
      throw new AIException(
        'tool_denied',
        'Refusing the tool call: the per-tenant tool resolver failed',
        { cause: error }
      )
    }
    add(resolved)
  }
  return out
}

/**
 * The wire-facing subset advertised to the model, capped at {@link MAX_TOOL_DEFS}
 * and stripped to the wire shape (no handler, no authz, no summarizer).
 *
 * Action tools appear only when the kill-switch is on. With it off they are not
 * merely refused at execution, they are never named to the model, so it cannot
 * propose one and the human is never shown a confirmation for a write the operator
 * has disabled. A malformed action tool (no `summarizeArgs`) is unadvertised too:
 * it can never be executed, so offering it would only produce a refusal the model
 * would then narrate to the user as a failure.
 */
export function advertisedTools(
  fullSet: readonly AIToolHostDefinition[],
  toolsConfig?: AIToolsConfig | undefined
): AIToolDefinition[] {
  const actionsOn = toolsConfig?.actionTools?.enabled === true
  return fullSet
    .filter((tool) => {
      if (tool.mode !== 'action') return true
      return actionsOn && typeof tool.summarizeArgs === 'function'
    })
    .slice(0, MAX_TOOL_DEFS)
    .map((tool) => ({
      name: tool.name,
      description: tool.description,
      inputSchema: tool.inputSchema,
    }))
}

/**
 * Resolve a model-named tool against the tenant's registry. A name not in the
 * registry emits `guard.ai_tool_unknown` and throws `tool_unknown`: registering a
 * tool never auto-exposes it, and a hallucinated / probing name never executes.
 */
export function resolveKnownTool(
  tools: readonly AIToolHostDefinition[],
  name: string,
  tenantId: string
): AIToolHostDefinition {
  const tool = tools.find((candidate) => candidate.name === name)
  if (!tool) {
    emitAiGuardEvent('guard.ai_tool_unknown', {
      tenantId,
      metadata: { tool: String(name).slice(0, 64) },
    })
    throw new AIException('tool_unknown', 'Refusing the tool call: unknown tool')
  }
  return tool
}

/**
 * Refuse a mutating (`mode: 'action'`) tool unless the operator has switched action
 * tools on AND the tool is well-formed enough to be confirmed. A read tool passes
 * silently and never touches this.
 *
 * Two refusals, both `guard.ai_tool_action_disabled`, because from the caller's
 * side they are the same fact: this write cannot happen.
 *
 * 1. The kill-switch is off. One flag, every write off, however registered.
 * 2. The tool has no host-authored `summarizeArgs`. This looks like a config nit
 *    and is not: the human's decision is only as good as what they are shown, so a
 *    missing summary would mean confirming against either nothing or model-authored
 *    prose, and an injection that can write its own confirmation prompt has turned
 *    HITL into a rubber stamp. Refusing per tool is deliberate over a softer
 *    default: a doctor warning does not stop a rubber stamp that already shipped,
 *    and failing the whole boot would push hosts to switch confirmation off, which
 *    is worse than the thing being prevented.
 *
 * This does NOT check the confirmation itself. Whether a human agreed is decided
 * per call, against the arguments, by the executor.
 */
export function assertActionAllowed(
  tool: AIToolHostDefinition,
  tenantId: string,
  toolsConfig?: AIToolsConfig | undefined
): void {
  if (tool.mode !== 'action') return

  if (toolsConfig?.actionTools?.enabled !== true) {
    denyAction(tenantId, tool.name, 'kill_switch_off')
  }
  if (typeof tool.summarizeArgs !== 'function') {
    denyAction(tenantId, tool.name, 'no_args_summary')
  }
  if (tool.requiresConfirmation === false) {
    denyAction(tenantId, tool.name, 'auto_execute_unsupported')
  }
}

/** Emit `guard.ai_tool_action_disabled` and throw. Typed `never` so callers narrow. */
function denyAction(tenantId: string, toolName: string, reason: string): never {
  emitAiGuardEvent('guard.ai_tool_action_disabled', {
    tenantId,
    metadata: { tool: toolName.slice(0, 64), reason },
  })
  throw new AIException('tool_action_disabled', ACTION_REFUSALS[reason] ?? ACTION_REFUSALS.default!)
}

/**
 * One message per refusal reason, so a host reading a 403 learns which of the three
 * rules bit rather than a generic "disabled".
 */
const ACTION_REFUSALS: Record<string, string> = {
  no_args_summary:
    'Refusing the tool call: this action tool ships no summarizeArgs, so a human cannot be shown ' +
    'what they would be confirming',
  summary_failed:
    'Refusing the action: its summarizeArgs threw, so a human cannot be shown what they would be ' +
    'confirming',
  summary_empty:
    'Refusing the action: its summarizeArgs produced no text for a human to read before confirming',
  // `requiresConfirmation: false` is refused rather than honored, a deliberate
  // narrowing. The at-most-once fence is keyed by the confirmation
  // token's own MAC, and what makes that correct is the token's random nonce: one
  // token, one effect. An auto-executing action has no token, so no nonce, and
  // nothing is left to key a fence by that behaves. Keyed by the arguments, a
  // deliberate repeat of the same action would be indistinguishable from a retry and
  // would vanish; keyed by anything fresh per call, it is not a fence at all.
  // At-most-once is not reachable without a nonce or a client-supplied idempotency
  // key, so the choice was a subtly wrong semantic or a refusal.
  auto_execute_unsupported:
    'Refusing the tool call: requiresConfirmation false is not supported yet. With no ' +
    'confirmation there is no nonce to fence the effect by, so it could not be guaranteed to ' +
    'happen only once.',
  default: 'Refusing the tool call: action (mutating) tools are disabled',
}

/**
 * The plan-phase outcome of an action tool's confirmation check. A `confirmed`
 * carries the verified token (its MAC is the ledger + idempotency
 * key); a `challenge` carries a FRESHLY minted token the loop puts to the human.
 * The fatal cases (no machinery, no principal, a presented-but-unmatched token) are
 * thrown, not returned.
 */
export type ActionConfirmation =
  | { readonly kind: 'confirmed'; readonly confirmation: MintedConfirmation }
  | { readonly kind: 'challenge'; readonly minted: MintedConfirmation }

/**
 * What building this call's binding produced, as three members rather than one
 * nullable binding.
 *
 * The two failures are kept apart because they are different refusals with different
 * remedies. `no_principal` is a deployment that cannot say who is asking, and the fix
 * is an authenticated caller. `unbindable_args` is an argument set
 * {@link canonicalizeToolArgs} cannot write down injectively, and the fix is simpler
 * arguments; reporting it as the first would send an operator to look at
 * authentication while the real answer is that no MAC could stand behind this call.
 * Collapsing two causes into one class is the shape this package has been burned by
 * before, so the type refuses to allow it.
 */
export type ActionBindingAttempt =
  | { readonly kind: 'bound'; readonly binding: ToolConfirmationBinding }
  | { readonly kind: 'no_principal' }
  | { readonly kind: 'unbindable_args' }

/**
 * Decide the confirmation state of THIS action call. A read
 * tool never reaches here. Returns the state; the executor's plan phase runs no
 * effect off a `challenge`, so scanning a whole round through this cannot half-apply
 * it.
 *
 * The outcomes are deliberately distinct because a client reacts to each differently:
 *
 * - `tool_action_unavailable` (503, thrown): the machinery is not wired, so the
 *   effect can be neither verified nor fenced. Nothing is wrong with the request.
 * - `tool_denied` (403, thrown): no principal resolved. A confirmation binds to a
 *   person, and one bound to nobody would be spendable by any session holding it.
 * - `tool_input_invalid` (400, thrown): the arguments cannot be canonicalized, so
 *   there is no value to bind. Minting anyway would hand back a token that authorizes
 *   every other argument set sharing the same unrepresentable shape.
 * - `{ kind: 'challenge' }`: no token was presented at all. This is NOT a failure,
 *   it is the first turn of every action; the loop mints it into an SSE frame.
 * - `tool_confirmation_invalid` (403, thrown): a token WAS presented and none
 *   authorized this call. The client believed it had permission and did not; the
 *   shape both a stolen-token replay and the model rephrasing its arguments land in.
 * - `{ kind: 'confirmed' }`: a presented token authorizes this exact call.
 *
 * A presented-but-unmatched token is refused rather than re-challenged ON PURPOSE:
 * re-minting on every argument drift would let a model that rephrases a number each
 * turn loop forever asking the human, so drift instead surfaces as the
 * `guard.ai_tool_confirmation_unmatched` warn (the same posture as `ai_rate_limited`,
 * watched by rate not per event). Without it, "our redaction ate the token" and "the
 * model rephrased a number" would be the same non-signal forever.
 */
export function resolveActionConfirmation(
  tool: AIToolHostDefinition,
  tenantId: string,
  attempt: ActionBindingAttempt,
  confirmations: readonly string[],
  macKey: Buffer | undefined,
  ledgerReady: boolean,
  now: number = Date.now()
): ActionConfirmation {
  if (!macKey || !ledgerReady) {
    throw new AIException(
      'tool_action_unavailable',
      'Refusing the action: the confirmation and at-most-once machinery is not wired, so the ' +
        'effect can be neither verified nor guaranteed to happen only once'
    )
  }
  if (attempt.kind === 'no_principal') {
    emitAiGuardEvent('guard.ai_tool_denied', {
      tenantId,
      metadata: { tool: tool.name.slice(0, 64), reason: 'action_requires_principal' },
    })
    throw new AIException(
      'tool_denied',
      'Refusing the action: it must be attributable to a principal, and none resolved'
    )
  }
  if (attempt.kind === 'unbindable_args') {
    emitAiGuardEvent('guard.ai_tool_input_invalid', {
      tenantId,
      metadata: { tool: tool.name.slice(0, 64), reason: 'args_not_canonicalizable' },
    })
    throw new AIException(
      'tool_input_invalid',
      'Refusing the action: its arguments cannot be written down injectively, so a ' +
        'confirmation for them would authorize every other call that shares their shape'
    )
  }
  const binding = attempt.binding

  const confirmed = verifyToolConfirmation(macKey, confirmations, binding, now)
  if (confirmed) return { kind: 'confirmed', confirmation: confirmed }

  if (confirmations.length > 0) {
    emitAiGuardEvent('guard.ai_tool_confirmation_unmatched', {
      tenantId,
      metadata: { tool: tool.name.slice(0, 64), presented: confirmations.length },
    })
    throw new AIException(
      'tool_confirmation_invalid',
      'Refusing the action: the confirmation presented does not authorize this call'
    )
  }
  // No token at all: the genuine first turn. Mint the challenge the loop shows the
  // human; nothing runs until they agree and re-present it.
  return { kind: 'challenge', minted: mintToolConfirmation(macKey, binding, now) }
}

/**
 * Render the one line a human reads before confirming this action, by running the
 * tool's host-authored `summarizeArgs` over the VALIDATED
 * arguments. Fail-closed and bounded: a summarizer that throws, or returns anything
 * but a non-empty string, refuses the action rather than showing the human a blank
 * or a partial prompt they might rubber-stamp. `assertActionAllowed` has already
 * refused an action with no summarizer, so reaching a missing one here is defensive.
 *
 * The summary never contains model prose: it is host code on the host's side of the
 * boundary, which is the whole reason it is mandatory (an injection that authored its
 * own confirmation text would turn HITL into a rubber stamp).
 */
export function renderActionSummary(
  tool: AIToolHostDefinition,
  args: Record<string, unknown>,
  tenantId: string
): string {
  let text: unknown
  try {
    text = tool.summarizeArgs ? tool.summarizeArgs(args) : undefined
  } catch {
    denyAction(tenantId, tool.name, 'summary_failed')
  }
  if (typeof text !== 'string' || text.trim().length === 0) {
    denyAction(tenantId, tool.name, 'summary_empty')
  }
  return text.length > AI_TOOL_ARGS_SUMMARY_MAX_CHARS
    ? text.slice(0, AI_TOOL_ARGS_SUMMARY_MAX_CHARS)
    : text
}

/**
 * Turn an action-ledger claim into a go / no-go. A `replay` means this exact
 * confirmation already fired, so the effect must not happen again.
 *
 * The two replay messages differ because the states differ in kind. A settled or
 * failed record is a clean "already used". A record still reading `claimed` means a
 * previous attempt never finished, so whether it took effect is genuinely unknown:
 * saying "already done" could be a lie and saying "it failed" would invite a retry
 * that doubles it. The honest answer is to tell the human to decide again, which
 * mints a fresh token and a fresh effect.
 */
export function assertClaimUsable(
  claim: { kind: 'claimed' } | { kind: 'replay'; state: 'claimed' | 'settled' | 'failed' },
  tenantId: string,
  toolName: string
): void {
  if (claim.kind === 'claimed') return
  emitAiGuardEvent('guard.ai_tool_confirmation_unmatched', {
    tenantId,
    metadata: { tool: toolName.slice(0, 64), reason: `replay_${claim.state}` },
  })
  throw new AIException(
    'tool_confirmation_invalid',
    claim.state === 'claimed'
      ? 'Refusing the action: an earlier attempt with this confirmation did not finish, so ' +
          'whether it took effect is unknown. Start again to make a fresh decision.'
      : 'Refusing the action: this confirmation has already been used'
  )
}

/**
 * Resolve the per-tool authorization scope, mirroring `resolveRetrievalScope`.
 * Fail-closed: an absent hook denies unless `acknowledgeUnauthorizedTools` is set;
 * a throw, an invalid return, or an explicit `{ kind: 'deny' }` all deny with
 * `guard.ai_tool_denied` and a `tool_denied` (403), never a 500. Returns the
 * `{ kind: 'allow', filter? }` scope on success.
 *
 * An ACTION tool ignores `acknowledgeUnauthorizedTools`. That
 * escape hatch exists so a host can try read tools out without wiring authorization
 * first, where tenant isolation still holds and the worst case is reading its own
 * data. Extending the same convenience to writes would mean one boolean, set once
 * for a demo, silently authorizing every mutation the model can think of. An action
 * tool needs a real hook that really said allow.
 *
 * Takes the tool rather than its name so the mode comes from the definition itself:
 * a caller cannot pass the wrong one, or forget it and get the weaker path.
 */
export async function authorizeToolScope(
  ctx: HttpContext,
  tenant: TenantModelContract,
  tool: Pick<AIToolHostDefinition, 'name' | 'mode'>,
  toolsConfig: AIToolsConfig | undefined
): Promise<ToolScope> {
  const toolName = tool.name
  const hook = toolsConfig?.authorizeTool
  if (!hook) {
    if (toolsConfig?.acknowledgeUnauthorizedTools === true && tool.mode !== 'action') {
      return { kind: 'allow' }
    }
    denyTool(
      tenant.id,
      toolName,
      tool.mode === 'action' ? 'action_requires_authorizer' : 'unauthorized_unacknowledged'
    )
  }

  let scope: unknown
  try {
    scope = await hook(ctx, tenant, toolName)
  } catch (error) {
    denyTool(tenant.id, toolName, 'hook_error', error)
  }
  if (!isToolScope(scope)) denyTool(tenant.id, toolName, 'invalid_scope')
  if (scope.kind === 'deny') denyTool(tenant.id, toolName, 'denied')
  return scope
}

/**
 * The confused-deputy re-assertion, called by the executor BEFORE it binds
 * `tenancy.run(tenant)`: if the request is already running inside a tenancy scope
 * it MUST be this tenant's. Reading the AMBIENT scope before the bind (not after,
 * which would compare the just-set scope to itself, a tautology) is what makes the
 * check meaningful and faithfully mirrors the vector-store `#target` and
 * audit-writer `append` re-assert. A breach emits the CRITICAL
 * `guard.ai_tool_scope_mismatch` and throws `tenant_scope_mismatch`, so a
 * confused-deputy call running inside another tenant's scope cannot reach this
 * tenant's handler. `undefined` (no ambient scope, the normal streaming path)
 * trusts the caller; the kernel ContextSeal is the per-query backstop.
 */
export function assertActiveToolScope(active: string | undefined, tenantId: string): void {
  if (active !== undefined && active !== tenantId) {
    // `active` is a FOREIGN tenant id; tokenize it so the broadcast event never
    // fans a real cross-tenant id out to plugin listeners.
    emitAiGuardEvent('guard.ai_tool_scope_mismatch', {
      tenantId,
      metadata: { active: tokenizeTenantId(active) },
    })
    throw new AIException(
      'tenant_scope_mismatch',
      'Refusing the tool call: the request tenant does not match the active tenancy scope'
    )
  }
}

/** Whether a value is a well-formed {@link ToolScope} (a wired hook must return one). */
export function isToolScope(value: unknown): value is ToolScope {
  if (typeof value !== 'object' || value === null) return false
  const scope = value as { kind?: unknown; filter?: unknown }
  if (scope.kind === 'deny') return true
  if (scope.kind === 'allow') {
    return (
      scope.filter === undefined ||
      (typeof scope.filter === 'object' && scope.filter !== null && !Array.isArray(scope.filter))
    )
  }
  return false
}

/** Emit `guard.ai_tool_denied` and throw `tool_denied`. Typed `never` so callers narrow. */
function denyTool(tenantId: string, toolName: string, reason: string, cause?: unknown): never {
  emitAiGuardEvent('guard.ai_tool_denied', {
    tenantId,
    metadata: { tool: String(toolName).slice(0, 64), reason },
  })
  throw new AIException(
    'tool_denied',
    'Refusing the tool call: not authorized',
    cause !== undefined ? { cause } : undefined
  )
}
