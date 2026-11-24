import type { HttpContext } from '@adonisjs/core/http'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'
import type { AIToolHostDefinition, AIToolsConfig, ToolScope } from '../config/define_config.js'
import type { AIToolDefinition } from '../config/ai_provider_contract.js'
import AIException from '../runtime/ai_exception.js'
import { assertNever, tokenizeTenantId } from '@adonisjs-lasagna/sol/sdk'
import { AI_GUARD_METADATA_MAX_CHARS, emitAiGuardEvent } from '../guards/ai_guard_audit.js'
import type { AiGuardReasonOf } from '../guards/ai_guard_registry.js'
import { checkToolDefinition } from '../config/tool_definition_shape.js'
import {
  boundedHumanText,
  type HumanTextRefusal,
  type WholeHumanText,
} from '../runtime/human_text.js'
import {
  mintToolConfirmation,
  verifyToolConfirmation,
  CONFIRMATION_DROP_REASONS,
  type MintedConfirmation,
  type PresentedConfirmations,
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
 * The brand on a resolved registry. A real `Symbol` and not a `declare const`, for the
 * reason `wire_budget.ts` records about its own: a brand that exists only in the type
 * system reads correctly everywhere and carries nothing at runtime, which is the R4 shape
 * this bundle is named after. Not exported, so no other module can spell the key.
 */
const TOOL_REGISTRY: unique symbol = Symbol('ai.tools.registry')

/**
 * The tenant's tool set, capped ONCE and carrying the cap it was capped at.
 *
 * The brand carries the cap rather than being a bare marker, so a registry cannot exist
 * without one having been applied, and {@link advertisedTools} and {@link resolveKnownTool}
 * accept nothing else. That is the property a plain array could not have: before D4-I3 the
 * cap lived in `advertisedTools` alone, so a tool past {@link MAX_TOOL_DEFS} was never named
 * to the model and was still EXECUTABLE, because `resolveKnownTool` searched the uncapped
 * list. "Advertised if and only if executable" was false no matter what predicate the two
 * shared, and a matrix driving a single tool cannot see it.
 *
 * It is an object with a `tools` member rather than a branded array so the mint is a CHECKED
 * LITERAL and not a cast: a field added here reddens the mint instead of passing under an
 * assertion. A cast to this type from outside the module is still possible, as it is for
 * every brand, and that is stated rather than implied.
 */
export interface ToolRegistry {
  readonly [TOOL_REGISTRY]: { readonly cappedAt: number; readonly dropped: number }
  readonly tools: readonly AIToolHostDefinition[]
}

/**
 * Resolve the FULL tool set available to a request, behind a per-tenant
 * default-deny (mirrors `allowedProviders`). Absent `config.ai.tools`
 * (or no `registry`/`resolveTools`) yields no tools. The static `registry` and
 * the dynamic `resolveTools` combine, first-wins by name; malformed entries are
 * dropped, and the set is capped at {@link MAX_TOOL_DEFS} HERE, once.
 *
 * Capping here is a behaviour change taken deliberately, by the user's decision of
 * 2026-11-12: a host with more than 64 tools loses the surplus from execution as well as
 * from the advertisement, where before it kept execution. It is a tightening toward the
 * default-deny posture this gate already publishes, and the alternative, one release
 * emitting only the guard event, leaves "advertised if and only if executable" false for
 * that release.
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
): Promise<ToolRegistry> {
  // ONE exit, so the mint has one call site and rule 1 of `check-ai-invariant-18.mjs` can
  // say so. An early return of an empty mint for the no-config case read better and
  // made the one-caller rule two callers, which is a rule that cannot be stated.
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
              tool: String((tool as { name?: unknown } | null)?.name ?? '').slice(
                0,
                AI_GUARD_METADATA_MAX_CHARS
              ),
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
  add(toolsConfig?.registry)
  if (toolsConfig?.resolveTools) {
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
  if (out.length > MAX_TOOL_DEFS) {
    emitAiGuardEvent('guard.ai_tool_denied', {
      tenantId: tenant.id,
      metadata: {
        reason: 'registry_over_cap',
        cap: MAX_TOOL_DEFS,
        dropped: out.length - MAX_TOOL_DEFS,
      },
    })
  }
  return mintToolRegistry(out)
}

/**
 * The only mint. It applies the cap and records it, so the two facts the brand asserts,
 * that a cap ran and what it was, cannot come apart.
 *
 * The literal is annotated by the return type rather than asserted, which is the shape
 * SCP-04's record argues for in sol: a field added to {@link ToolRegistry} reddens HERE
 * instead of passing under an assertion that does not check the shape it asserts.
 *
 * EXPORTED, AND THE ONE-CALLER RULE IS A SCAN RATHER THAN A HOPE. The specs need a
 * registry and a test-only seam would be a second producer nothing checks, so rule 1 of
 * `check-ai-invariant-18.mjs` holds this name to exactly ONE call site under
 * `packages/ai/src`, which is {@link resolveToolRegistry}. That is the device
 * `check-ai-invariant-15.mjs` uses for `verifyToolConfirmation`, and it buys the property
 * the brand is for: no production path can hand `advertisedTools` and `resolveKnownTool`
 * two different sets, because there is only one place a set becomes one.
 */
export function mintToolRegistry(resolved: readonly AIToolHostDefinition[]): ToolRegistry {
  const tools = resolved.slice(0, MAX_TOOL_DEFS)
  return {
    [TOOL_REGISTRY]: { cappedAt: MAX_TOOL_DEFS, dropped: resolved.length - tools.length },
    tools,
  }
}

/**
 * The wire-facing subset advertised to the model, stripped to the wire shape (no
 * handler, no authz, no summarizer). The cap is NOT applied here: it ran in
 * {@link resolveToolRegistry}, which is what the brand on its argument asserts.
 *
 * Action tools appear only when the kill-switch is on. With it off they are not
 * merely refused at execution, they are never named to the model, so it cannot
 * propose one and the human is never shown a confirmation for a write the operator
 * has disabled. A malformed action tool (no `summarizeArgs`) is unadvertised too:
 * it can never be executed, so offering it would only produce a refusal the model
 * would then narrate to the user as a failure.
 *
 * Membership is {@link actionRefusalFor} answering `null`, the SAME function
 * {@link assertActionAllowed} refuses by, so "advertised if and only if executable" is one
 * predicate rather than two that happen to agree. Before D4-I3 this filter re-derived the
 * rule from two of its three clauses and omitted `requiresConfirmation`, so a tool the
 * executor would refuse was still named to the model.
 */
export function advertisedTools(
  registry: ToolRegistry,
  toolsConfig?: AIToolsConfig | undefined
): AIToolDefinition[] {
  return registry.tools
    .filter((tool) => actionRefusalFor(tool, toolsConfig) === null)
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
  registry: ToolRegistry,
  name: string,
  tenantId: string
): AIToolHostDefinition {
  const tool = registry.tools.find((candidate) => candidate.name === name)
  if (!tool) {
    emitAiGuardEvent('guard.ai_tool_unknown', {
      tenantId,
      metadata: { tool: String(name).slice(0, AI_GUARD_METADATA_MAX_CHARS) },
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
  const reason = actionRefusalFor(tool, toolsConfig)
  if (reason !== null) denyAction(tenantId, tool.name, reason)
}

/**
 * Why this action tool may not run, or `null` when it may. A read tool is never refused and
 * answers `null` without reading the config at all.
 *
 * ONE PREDICATE, TWO READERS: {@link assertActionAllowed} throws on a non-null answer and
 * {@link advertisedTools} omits the tool, so advertise and execute cannot disagree. The
 * return is a reason rather than a boolean on purpose, and falsiness still means "allowed",
 * so neither reader can be widened into always-true by inverting a test.
 *
 * It answers only the refusals decidable from the tool and the config, which is why
 * {@link StaticActionRefusal} is a narrower union than {@link ActionRefusalReason}: a
 * summarizer that throws or returns nothing is discovered by running it, and returning
 * either of those from here would claim knowledge this function does not have.
 */
export function actionRefusalFor(
  tool: AIToolHostDefinition,
  toolsConfig?: AIToolsConfig | undefined
): StaticActionRefusal | null {
  if (tool.mode !== 'action') return null
  if (toolsConfig?.actionTools?.enabled !== true) return 'kill_switch_off'
  if (typeof tool.summarizeArgs !== 'function') return 'no_args_summary'
  // Kept for a host with NO TYPES, which is why the cast is here and not a mistake. D4-I3
  // narrowed the field to `?: true`, so the compiler now says this comparison can never
  // hold, and for a host that typechecks against us it cannot. A host on plain JavaScript,
  // or one casting its registry, still reaches this line, and the whole point of the
  // invariant is that all three doors refuse the same thing.
  if ((tool.requiresConfirmation as unknown) === false) return 'auto_execute_unsupported'
  return null
}

/** The refusals decidable before any call, from the tool and the config alone. */
export const STATIC_ACTION_REFUSALS = [
  'kill_switch_off',
  'no_args_summary',
  'auto_execute_unsupported',
] as const

/** The refusals only running the host's summarizer can discover. */
const RENDERED_ACTION_REFUSALS = ['summary_failed', 'summary_empty', 'summary_over_bound'] as const

/** One vocabulary for both, so {@link ACTION_REFUSALS} is total over every reason. */
export const ACTION_REFUSAL_REASONS = [
  ...STATIC_ACTION_REFUSALS,
  ...RENDERED_ACTION_REFUSALS,
] as const

export type StaticActionRefusal = (typeof STATIC_ACTION_REFUSALS)[number]
export type ActionRefusalReason = (typeof ACTION_REFUSAL_REASONS)[number]

/** Emit `guard.ai_tool_action_disabled` and throw. Typed `never` so callers narrow. */
function denyAction(tenantId: string, toolName: string, reason: ActionRefusalReason): never {
  emitAiGuardEvent('guard.ai_tool_action_disabled', {
    tenantId,
    metadata: { tool: toolName.slice(0, AI_GUARD_METADATA_MAX_CHARS), reason },
  })
  throw new AIException('tool_action_disabled', ACTION_REFUSALS[reason])
}

/**
 * One message per refusal reason, so a host reading a 403 learns which rule bit rather
 * than a generic "disabled".
 *
 * A `Record` over the closed vocabulary, with NO `default` member and no `??` fallback,
 * and that deletion is the point of D4-I3's half of this. The fallback was how a missing
 * member stopped being a compile error, and it was not hypothetical: `kill_switch_off` had
 * no row here at all and was served the `default` text, which happens to read correctly, so
 * nothing in the tree could tell a reason that was deliberately generic from one somebody
 * forgot. It has its own row now and a new reason without one does not compile.
 */
const ACTION_REFUSALS: Record<ActionRefusalReason, string> = {
  kill_switch_off: 'Refusing the tool call: action (mutating) tools are disabled',
  no_args_summary:
    'Refusing the tool call: this action tool ships no summarizeArgs, so a human cannot be shown ' +
    'what they would be confirming',
  summary_failed:
    'Refusing the action: its summarizeArgs threw, so a human cannot be shown what they would be ' +
    'confirming',
  summary_empty:
    'Refusing the action: its summarizeArgs produced no text for a human to read before confirming',
  summary_over_bound:
    'Refusing the action: its summarizeArgs produced more text than the documented ' +
    'bound, and the text a human reads before authorizing an effect is shown whole or not ' +
    'at all. Shorten the summary; it is not truncated for you, because half a sentence ' +
    'about a mutation is worse than a refusal.',
  // Turning `requiresConfirmation` off is refused rather than honored, a deliberate
  // narrowing, and since D4-I3 the field is typed `?: true` so a typed host cannot ask
  // for it at all. The at-most-once fence is keyed by the confirmation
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
}

/**
 * The plan-phase outcome of an action tool's confirmation check. A `confirmed`
 * carries the verified token (its MAC is the ledger + idempotency
 * key); a `challenge` carries a FRESHLY minted token the loop puts to the human.
 * The fatal cases (no machinery, no principal, a presented-but-unmatched token) are
 * thrown, not returned.
 */
export type ActionConfirmation =
  | {
      readonly kind: 'confirmed'
      readonly confirmation: MintedConfirmation
      /**
       * The binding the token verified against, handed back so a caller that has to
       * mint a REPLACEMENT token for the same call does not rebuild it.
       *
       * T10's re-challenge needs one: a settled replay sends the human back a fresh
       * token, and rebuilding the binding at that call site would mean re-testing
       * `attempt.kind === 'bound'`, a fact this function already established by not
       * throwing, and writing an arm for a state that cannot occur.
       */
      readonly binding: ToolConfirmationBinding
      /**
       * Mint a REPLACEMENT token for this same call, for the one caller that needs one:
       * T10's re-challenge of a settled replay, where the presented token is spent.
       *
       * It is a closure and not a key because the key is the thing worth not handing
       * out. This arm has already proved `macKey` is present by not throwing
       * `tool_action_unavailable`, so a caller minting from `deps.confirmationMacKey`
       * would either re-test that fact, adding a second unreachable refusal for it, or
       * assert it away with a `!`. The capability is obtainable only from the arm that
       * established the precondition, which is the arrangement sol's platform session
       * uses for the same reason.
       */
      readonly remint: (now?: number) => MintedConfirmation
    }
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
export function decideActionConfirmation(
  tool: AIToolHostDefinition,
  tenantId: string,
  attempt: ActionBindingAttempt,
  /**
   * Answers "does anything the caller holds authorize THIS binding". A FUNCTION and not
   * a token array, which is the whole of T1's mechanism at this site: there is no
   * `length` in scope, so `presented.length > 0` cannot be written here as a refusal,
   * and the binding is still built inside this function after the two attempt refusals
   * have been taken. {@link verifyPresentedConfirmation} is what a caller passes.
   */
  verify: (binding: ToolConfirmationBinding) => MintedConfirmation | null,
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
      metadata: {
        tool: tool.name.slice(0, AI_GUARD_METADATA_MAX_CHARS),
        reason: 'action_requires_principal',
      },
    })
    throw new AIException(
      'tool_denied',
      'Refusing the action: it must be attributable to a principal, and none resolved'
    )
  }
  if (attempt.kind === 'unbindable_args') {
    emitAiGuardEvent('guard.ai_tool_input_invalid', {
      tenantId,
      metadata: {
        tool: tool.name.slice(0, AI_GUARD_METADATA_MAX_CHARS),
        reason: 'args_not_canonicalizable',
      },
    })
    throw new AIException(
      'tool_input_invalid',
      'Refusing the action: its arguments cannot be written down injectively, so a ' +
        'confirmation for them would authorize every other call that shares their shape'
    )
  }
  const binding = attempt.binding

  const confirmed = verify(binding)
  if (confirmed) {
    return {
      kind: 'confirmed',
      confirmation: confirmed,
      binding,
      remint: (at = Date.now()) => mintToolConfirmation(macKey, binding, at),
    }
  }

  // NOTHING AUTHORIZED THIS CALL, AND THAT IS A QUESTION AND NOT A REFUSAL. The branch
  // deleted here read `if (confirmations.length > 0) throw`, which refused a client for
  // presenting SOMETHING rather than for presenting the wrong thing: one spent token
  // echoed beside a good one, which this package documents as normal client behaviour,
  // killed the request and every later action in the conversation with it. The two
  // outcomes it separated are now one, because they are one fact: no token in hand
  // authorizes this binding, so a human is asked. The observability for the
  // presented-and-unmatched case did not disappear with the refusal; it moved into
  // {@link verifyPresentedConfirmation}, which is where the array still exists.
  //
  // This is safe only WITH T10 landed, and the ordering is not a preference: a
  // challenge ends the stream, no tool turn survives in conversation memory, so the
  // model re-proposes the settled action on the re-submission and the still-live token
  // verifies. Without T10's re-challenge the ledger would refuse it one round earlier
  // and the 403 would have relocated rather than gone.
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
): WholeHumanText {
  let text: unknown
  try {
    text = tool.summarizeArgs ? tool.summarizeArgs(args) : undefined
  } catch {
    denyAction(tenantId, tool.name, 'summary_failed')
  }
  // WHOLE OR REFUSED, never shortened. The return type is branded, so restoring
  // `text.slice(0, AI_TOOL_ARGS_SUMMARY_MAX_CHARS)` returns a plain `string` and does not
  // compile, and identically for `substring` or any helper somebody writes: the brand is on the
  // type and not on the spelling.
  const verdict = boundedHumanText(text)
  if (verdict.kind === 'whole') return verdict.text
  denyAction(tenantId, tool.name, SUMMARY_REFUSAL[verdict.reason])
}

/**
 * Which action refusal each human-text verdict becomes.
 *
 * A `Record` over the mint's closed vocabulary rather than a `switch`, and with no `default`
 * arm, which is the rule `07-tools-hitl.md` states for T5 and applies here: a `default` absorbs
 * the member it exists to catch, so a fourth refusal reason would silently become whichever arm
 * it fell into. This way it does not compile. `not_a_string` and `empty` deliberately share a
 * message, because from the host's side they are the same fact, their summarizer produced no
 * text for a person to read.
 */
const SUMMARY_REFUSAL: Record<HumanTextRefusal, ActionRefusalReason> = {
  not_a_string: 'summary_empty',
  empty: 'summary_empty',
  over_bound: 'summary_over_bound',
}

/**
 * Emit the observability for a header parse, and nothing else. Returns the live entries so
 * a caller reads it as one step.
 *
 * IT LIVES HERE AND NOT BESIDE THE PARSER, and the reason is the parser's own docblock:
 * `tool_confirmation.ts` declares itself pure, with no store, no container and no
 * `HttpContext`, and a guard emitter is none of those but it is a side effect, so putting
 * it there would have made the module's first paragraph false. The parse stays total and
 * pure and this is where the event goes, next to the rail's other emits.
 *
 * It is also why the parse cannot emit for itself: a guard event with no `tenantId` is
 * DROPPED by `wireAiAuditAnomalyWatcher`, which filters on `typeof tenantId !== 'string'`,
 * and the parse runs before the tenant is known. So the caller emits once it knows whose
 * request this is. The payload carries counts only, never a token or a fragment of one.
 */
export function noteDroppedConfirmations(
  presented: PresentedConfirmations,
  tenantId: string
): readonly string[] {
  const total = CONFIRMATION_DROP_REASONS.reduce(
    (sum, reason) => sum + presented.dropped[reason],
    0
  )
  if (total > 0) {
    emitAiGuardEvent('guard.ai_tool_confirmation_dropped', {
      tenantId,
      metadata: { ...presented.dropped, live: presented.live.length },
    })
  }
  return presented.live
}

/**
 * THE ONE CALLER OF {@link verifyToolConfirmation} IN `packages/ai/src`, and the only
 * place a presented-but-unmatched token is observed.
 *
 * T1's subject is that the package decided an authorization question by COUNTING. The
 * docblock at `tool_confirmation.ts` stated the intent: a caller distinguishes "no
 * confirmation" from "a bad one" by how many tokens were presented. A client echoing one
 * spent token was therefore refused for presenting SOMETHING rather than for presenting
 * the wrong thing, and every later action in that conversation was refused with it.
 *
 * The repair is a verdict with no array behind it. This function answers one question,
 * "does anything presented authorize THIS binding", emits the observability itself when
 * something was presented and nothing matched, and hands back a value. Its callers get
 * `MintedConfirmation | null` and cannot reach a count, so `presented.length > 0` has
 * nowhere left to be written as a refusal.
 *
 * The emission stays because the signal is real: it is what distinguishes a redaction
 * layer eating every token from a model rephrasing a number. What changes is that it is
 * a WARN and no longer a refusal.
 */
export function verifyPresentedConfirmation(
  macKey: Buffer,
  presented: readonly string[],
  binding: ToolConfirmationBinding,
  subject: string,
  now: number = Date.now()
): MintedConfirmation | null {
  const confirmed = verifyToolConfirmation(macKey, presented, binding, now)
  if (confirmed === null && presented.length > 0) {
    emitAiGuardEvent('guard.ai_tool_confirmation_unmatched', {
      tenantId: binding.tenantId,
      metadata: {
        tool: subject.slice(0, AI_GUARD_METADATA_MAX_CHARS),
        presented: presented.length,
      },
    })
  }
  return confirmed
}

/**
 * Every state a ledger replay can report, as a tuple, so the verdict table below is a
 * `Record` over it and a fourth state without a verdict does not compile.
 */
export const CLAIM_REPLAY_STATES = ['claimed', 'settled', 'failed'] as const

export type ClaimReplayState = (typeof CLAIM_REPLAY_STATES)[number]

/**
 * What the human is told about the attempt that already ran, when they are asked
 * whether to run it again.
 *
 * WHOLE OR WITHHELD, NEVER CUT, which is T4's rule applied to a second kind of
 * human-facing text rather than a second rule invented for it. The recorded result goes
 * through {@link boundedHumanText}, the one mint, so a result too long to show is
 * `withheld` with its reason instead of a trimmed string a person would read as the
 * whole answer. Withholding does not refuse the challenge: a human who cannot be shown
 * the previous output can still be told that there was one, and refusing here would
 * wedge the conversation the challenge exists to unwedge.
 */
export type PreviousAttempt =
  | { readonly kind: 'shown'; readonly result: WholeHumanText }
  | { readonly kind: 'withheld'; readonly reason: HumanTextRefusal | 'absent' }

/**
 * The verdict on an action-ledger claim or peek. It never throws, so the caller decides
 * what a `fatal` becomes, and the two non-proceed arms are different facts.
 */
export type ClaimVerdict =
  | { readonly kind: 'proceed' }
  | { readonly kind: 'rechallenge'; readonly previous: PreviousAttempt }
  | { readonly kind: 'fatal'; readonly state: ClaimReplayState }

/**
 * Which replay state is fatal and which goes back to the human.
 *
 * A `Record` over {@link CLAIM_REPLAY_STATES} with NO `default` and deliberately no
 * `switch`, the device T5 uses, because a `default` arm absorbs the member it exists to
 * catch and a fourth ledger state would silently inherit whichever arm it fell into.
 *
 * `claimed` STAYS FATAL ON PURPOSE. It is the honest unknown: a previous attempt never
 * finished, so whether it took effect cannot be known from here, and telling a human
 * "this already ran and returned X" about it would be the lie the refusal prevents.
 * `failed` stays fatal for the opposite reason, that the token is spent on a decision
 * the system did observe.
 *
 * `settled` RE-CHALLENGES RATHER THAN COMPLETING THE ROUND, and that is the correction
 * an adversarial lens forced on 2026-11-15, measured by planting the invariant as it was
 * first written. Completing the round silently swallows a DELIBERATE REPEAT: the model
 * re-proposes identical arguments, so the binding and therefore the token are the same
 * value, `verifyToolConfirmation` consults no ledger and the token verifies for its
 * whole 300 second life, and the round would hand back the FIRST attempt's receipt as
 * this round's answer. The human is never asked, the second effect never happens, and
 * the model reports a success that did not occur. That is the swallowing
 * `MintedConfirmation.effectKey`'s own docblock says the MAC keying exists to prevent,
 * re-introduced one layer up. Re-challenging keeps the token spent, puts the repeat to a
 * person with the recorded result in front of them, and lets them decide.
 */
const REPLAY_VERDICT = {
  claimed: 'fatal',
  settled: 'rechallenge',
  failed: 'fatal',
} as const satisfies Record<ClaimReplayState, 'fatal' | 'rechallenge'>

/**
 * Turn a claim or a peek into a verdict. A `replay` means this exact confirmation
 * already fired, so the effect never happens again on this token in any arm.
 */
export function claimVerdict(
  claim: { kind: 'claimed' } | { kind: 'replay'; state: ClaimReplayState; result?: string | null }
): ClaimVerdict {
  if (claim.kind === 'claimed') return { kind: 'proceed' }
  const verdict = REPLAY_VERDICT[claim.state]
  // The fatal arm carries the state it WAS, not a guess at which of two it must have
  // been. The first version narrowed with `claim.state === 'failed' ? 'failed' :
  // 'claimed'`, which is correct only while the table maps exactly `settled` to
  // `rechallenge`: planting `settled: 'fatal'` made it refuse a settled row with the
  // words "an earlier attempt did not finish", a message that lies about a row the
  // system watched settle. A latent wrong message found by reading a mutant's output
  // rather than only its colour.
  if (verdict === 'fatal') return { kind: 'fatal', state: claim.state }
  return { kind: 'rechallenge', previous: previousAttemptOf(claim.result ?? null) }
}

/**
 * Emit the observability for a verdict, and nothing else. Returns the verdict so a
 * caller reads it as one step.
 *
 * It takes the VERDICT rather than a state so that the thing a witness drives is
 * {@link REPLAY_VERDICT} itself: mapping `settled` to `fatal` stops this emitting, which
 * is what makes the emission matrix's row a real oracle rather than a test of an
 * emitter. Only the re-challenge arm emits here; `fatal` emits from
 * {@link claimRefusal}, because a refusal and a question put back to a human are
 * different events and an operator watching one by rate must not be paged by the other.
 */
export function noteReplayVerdict(
  verdict: ClaimVerdict,
  tenantId: string,
  toolName: string
): ClaimVerdict {
  if (verdict.kind === 'rechallenge') {
    emitAiGuardEvent('guard.ai_tool_confirmation_replayed', {
      tenantId,
      metadata: {
        tool: toolName.slice(0, AI_GUARD_METADATA_MAX_CHARS),
        shown: verdict.previous.kind,
      },
    })
  }
  return verdict
}

/** The recorded result as something a human may be shown, or a named withholding. */
export function previousAttemptOf(result: string | null): PreviousAttempt {
  if (result === null) return { kind: 'withheld', reason: 'absent' }
  const verdict = boundedHumanText(result)
  return verdict.kind === 'whole'
    ? { kind: 'shown', result: verdict.text }
    : { kind: 'withheld', reason: verdict.reason }
}

/**
 * The refusal a `fatal` verdict becomes, with the message each state earns.
 *
 * A record still reading `claimed` means a previous attempt never finished, so whether
 * it took effect is genuinely unknown: saying "already done" could be a lie and saying
 * "it failed" would invite a retry that doubles it. The honest answer is to tell the
 * human to decide again, which mints a fresh token and a fresh effect.
 */
export function claimRefusal(
  state: ClaimReplayState,
  tenantId: string,
  toolName: string
): AIException {
  emitAiGuardEvent('guard.ai_tool_confirmation_unmatched', {
    tenantId,
    metadata: { tool: toolName.slice(0, AI_GUARD_METADATA_MAX_CHARS), reason: `replay_${state}` },
  })
  return new AIException('tool_confirmation_invalid', CLAIM_REFUSAL_MESSAGE[state])
}

/**
 * One message per replay state, as a `Record` over the closed vocabulary rather than a
 * ternary over two of them.
 *
 * `settled` has a message even though the table routes it to a re-challenge, and that is
 * the point: the state and the policy are different facts, so a later change of policy
 * cannot make a message describe the wrong state. The first version chose between two
 * strings by testing for `failed`, and a planted `settled: 'fatal'` immediately produced
 * a refusal telling a human "an earlier attempt did not finish" about an effect the
 * system had watched complete.
 */
const CLAIM_REFUSAL_MESSAGE: Record<ClaimReplayState, string> = {
  claimed:
    'Refusing the action: an earlier attempt with this confirmation did not finish, so ' +
    'whether it took effect is unknown. Start again to make a fresh decision.',
  settled: 'Refusing the action: this confirmation has already been used',
  failed: 'Refusing the action: this confirmation has already been used',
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

/**
 * Emit `guard.ai_tool_denied` and throw `tool_denied`. Typed `never` so callers narrow.
 *
 * `reason` comes from the registry rather than being restated, the same repair B5 of
 * `13-config-boot.md` forced on the companion's payload refusal: four of this guard's nine words
 * are written at emit sites that pass a literal straight to `emitAiGuardEvent`, and the other five
 * arrived through this helper's `string` parameter, which is why the vocabulary read as open while
 * every caller in the file was writing a word.
 */
function denyTool(
  tenantId: string,
  toolName: string,
  reason: AiGuardReasonOf<'guard.ai_tool_denied'>,
  cause?: unknown
): never {
  emitAiGuardEvent('guard.ai_tool_denied', {
    tenantId,
    metadata: { tool: String(toolName).slice(0, AI_GUARD_METADATA_MAX_CHARS), reason },
  })
  throw new AIException(
    'tool_denied',
    'Refusing the tool call: not authorized',
    cause !== undefined ? { cause } : undefined
  )
}
