import { isLoopbackUrl } from '@adonisjs-lasagna/sol/egress'
import { DEFAULT_AI_RESIDENCY_RESOLVER_TIMEOUT_MS } from '../config/constants.js'
import { callHostSeam, HostSeamFailure } from '../runtime/host_seam.js'
import type { HostSeamFailureKind, HostSeamScope } from '../runtime/host_seam.js'
import { AI_GUARD_METADATA_MAX_CHARS, emitAiGuardEvent } from '../guards/ai_guard_audit.js'
import AIException from '../runtime/ai_exception.js'
import { deployPosture } from '../compliance/posture.js'
import type { PolicyResolution } from '../compliance/policy_engine.js'
import type { ComplianceDecision, EgressFacts } from '../compliance/types.js'
import type { AiConfig, AIProviderConfig, ResidencyPosture } from '../config/define_config.js'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'

/**
 * The data-residency / no-train gate, and now also the regulatory-policy gate. The
 * SINGLE emission site for `guard.ai_residency_denied` (so `no_silent_ai_guard` is
 * satisfied by one file), enforced at request time BEFORE any cost at two egress
 * points:
 *
 *  - chat provider selection (`enforceChatResidency`), after the global provider
 *    allow-list has already picked a provider;
 *  - the embedding egress (`enforceEmbeddingResidency`) used by `/ai/embed`,
 *    `/ai/retrieve`, and RAG-into-chat: the choke point the chat allow-list
 *    never sees (the embedding backend is configured separately).
 *
 * The per-tenant posture is resolved FAIL-CLOSED (mirroring the retrieval
 * ACL): a resolver that throws or returns a malformed shape refuses remote
 * egress rather than letting a resolver bug silently permit it. Residency checks
 * provider IDENTITY (name + whether the effective endpoint is loopback), NOT a
 * remote endpoint's geography, a documented honest limit (a BYOK `baseUrl` is
 * the host's to place).
 *
 * ## Two engines, and the law that keeps them from fighting
 *
 * The regulatory-profile engine is a SECOND policy engine over the same egress, so it
 * ships with the safety law that lets a reviewer accept it without re-auditing the
 * first one:
 *
 * > No profile can ever ADMIT an egress the residency posture refused.
 * > `final = residencyAllowed && complianceAllowed`. Never `||`. Neither engine can
 * > widen the other.
 *
 * That is structural here, not a convention: residency runs FIRST and a refusal
 * throws, so the policy pass is unreachable on a refused egress and has no expressible
 * way to overturn it. The reverse direction holds by the same shape.
 *
 * Both refusals land on the same guard and the same `residency_denied` 403. No new
 * error code, deliberately: a per-axis code would tell a caller WHICH policy refused
 * them, which is a map of the posture handed to whoever is probing it. The refusing
 * obligation id travels in the guard metadata, where the operator can see it and the
 * caller cannot.
 */

/** Refuse the request: emit the guard (with the tenant) once, then throw the 403. */
function denyResidency(tenant: TenantModelContract, reason: string): never {
  emitAiGuardEvent('guard.ai_residency_denied', {
    tenantId: tenant.id,
    metadata: { reason: reason.slice(0, AI_GUARD_METADATA_MAX_CHARS) },
  })
  throw new AIException(
    'residency_denied',
    'Refusing the request: the tenant data-residency posture does not permit this egress.'
  )
}

/** Narrow an unknown resolver return to a valid {@link ResidencyPosture}; anything else is fail-closed. */
function isResidencyPosture(value: unknown): value is ResidencyPosture {
  if (typeof value !== 'object' || value === null) return false
  const v = value as Record<string, unknown>
  if ('mode' in v) return v.mode === 'local-only'
  if ('allowedProviders' in v) {
    return (
      Array.isArray(v.allowedProviders) && v.allowedProviders.every((p) => typeof p === 'string')
    )
  }
  return false
}

/**
 * What the guard metadata says when the seam failed for a reason that is OURS rather than the
 * host’s.
 *
 * A total `Record` over `HostSeamFailureKind`, so a third kind of seam failure is a compile error
 * here rather than a refusal that silently reads `resolver_error`. The distinction is the whole
 * operator-visible gain of W4 on this path: before it, a resolver that was slow and a resolver
 * that was broken produced the same word, and the first is a rail to tune while the second is a
 * rail to fix.
 */
const SEAM_FAILURE_REASONS: Record<HostSeamFailureKind, string> = {
  deadline: 'resolver_timeout',
  disconnected: 'resolver_abandoned',
}

/**
 * Resolve the tenant's posture, fail-closed. Absent resolver ⇒ undefined
 * (residency unconstrained). A throw or malformed return refuses remote egress.
 *
 * Exported because the router judges a whole catalog against ONE posture: the
 * resolver is host code and asking it once per candidate would turn a request into
 * a fan-out against somebody's database, and worse, would let two candidates in one
 * request be judged against two different answers. Resolve once, judge many, and a
 * broken resolver still refuses the whole request here rather than quietly
 * shrinking the candidate set.
 *
 * SINCE W4 THAT PARAGRAPH HAS A MECHANISM AND NOT ONLY AN ARGUMENT. "Resolve once" was a rule
 * every caller had to remember and three callers did not: the chat re-route path asked the host
 * three times for one request. The memo lives in the scope now, so a second ask inside one
 * request is the first ask's promise, which makes two answers in one request unreachable
 * rather than merely discouraged, and makes the deadline the operator configures the number they
 * actually get rather than that number times the call count.
 */
export async function resolveResidencyPosture(
  scope: HostSeamScope,
  tenant: TenantModelContract,
  ai: AiConfig | undefined
): Promise<ResidencyPosture | undefined> {
  const resolver = ai?.residency
  if (resolver === undefined) return undefined
  let result: unknown
  try {
    result = await callHostSeam({
      scope,
      name: 'residency',
      timeoutMs: ai?.residencyResolverTimeoutMs ?? DEFAULT_AI_RESIDENCY_RESOLVER_TIMEOUT_MS,
      seam: resolver,
      args: [tenant],
    })
  } catch (error) {
    denyResidency(
      tenant,
      error instanceof HostSeamFailure ? SEAM_FAILURE_REASONS[error.kind] : 'resolver_error'
    )
  }
  if (!isResidencyPosture(result)) {
    denyResidency(tenant, 'invalid_posture')
  }
  return result
}

/**
 * True only for an explicit loopback endpoint; an absent baseUrl means the provider's default
 * PUBLIC endpoint, which is remote.
 *
 * ## It is the kernel's classifier now, and the hand-written one was WRONG
 *
 * The body this replaces ended in `host.startsWith('127.')`, which is true of
 * `127.0.0.1.attacker.example`. So under `mode: 'local-only'`, a tenant whose posture says its
 * data must not leave the box admitted an endpoint on the open internet, as long as the attacker
 * named it to begin with four characters. A prefix test on a hostname is not an address test:
 * loopback is a fact about an ADDRESS and a name is a DNS question the transport answers.
 *
 * `isLoopbackUrl` from the kernel's `egress` subpath matches `localhost`, 127.0.0.0/8, `::1` and
 * IPv4-mapped loopback, and states in its own docblock that private and cloud-metadata ranges stay
 * blocked and that a hostname which merely RESOLVES to loopback is not matched, so the exemption
 * cannot be abused through DNS rebinding.
 *
 * W2 is explicit that this is a correct function and not a forcing construct: nothing stops the
 * next hand-written hostname comparison, which is a known-uncaught row with a ticket rather than a
 * claim that the class is closed.
 */
function isLoopbackEndpoint(baseUrl: string | undefined): boolean {
  if (typeof baseUrl !== 'string' || baseUrl.length === 0) return false
  return isLoopbackUrl(baseUrl)
}

/** The configured base URL for a built-in/BYOK provider block, or undefined (its default public endpoint). */
function providerBaseUrl(providerName: string, ai: AiConfig | undefined): string | undefined {
  const block = (ai as Record<string, AIProviderConfig | undefined> | undefined)?.[providerName]
  return block?.baseUrl
}

/**
 * Enforce residency for the chat LLM egress. `local-only` refuses a provider
 * whose effective endpoint is not loopback; an explicit `allowedProviders`
 * posture refuses a provider name outside the tenant's list.
 */
export async function enforceChatResidency(
  scope: HostSeamScope,
  tenant: TenantModelContract,
  providerName: string,
  ai: AiConfig | undefined,
  policy?: PolicyResolution | undefined,
  model?: string | null
): Promise<void> {
  const posture = await resolveResidencyPosture(scope, tenant, ai)
  // The sink is passed HERE and nowhere else on the chat path: this is the one call that
  // represents a request rather than a candidate being considered.
  const reason = judgeChatEgress(posture, ai, policy, providerName, model ?? null, (decision) =>
    rehearsePolicy(decision, tenant)
  )
  if (reason !== undefined) denyResidency(tenant, reason)
}

/**
 * Whether this provider and model may be dialed, as a verdict: the refusing reason
 * when they may not, undefined when they may. Emits nothing and throws nothing.
 *
 * This is the whole decision {@link enforceChatResidency} makes, with the guard and
 * the 403 lifted off it. The split exists because the router asks the same question
 * about every candidate in a catalog, and a candidate that loses is not a request
 * that was refused: emitting `guard.ai_residency_denied` per rejected candidate
 * would turn one refused request into a dozen guard events and make the counter
 * read like a dozen refusals.
 *
 * Which is also why the router does not raise the 403 itself when EVERY candidate
 * loses here. It hands the chain a candidate anyway and the residency stage refuses
 * it through the function above, so the guard keeps exactly one emission site and
 * the operator sees one event with the reason the request actually died of.
 */
export function judgeChatEgress(
  posture: ResidencyPosture | undefined,
  ai: AiConfig | undefined,
  policy: PolicyResolution | undefined,
  providerName: string,
  model: string | null,
  onDecision?: (decision: ComplianceDecision) => void
): string | undefined {
  const endpointIsLoopback = isLoopbackEndpoint(providerBaseUrl(providerName, ai))
  if (posture !== undefined) {
    if ('mode' in posture) {
      if (!endpointIsLoopback) return 'local_only_remote_provider'
    } else if (!posture.allowedProviders.includes(providerName)) {
      return 'provider_not_in_residency'
    }
  }
  return judgePolicy(
    ai,
    policy,
    {
      egress: 'chat',
      provider: providerName,
      model,
      endpointIsLoopback,
    },
    onDecision
  )
}

/**
 * Enforce residency for the embedding egress (ingest / retrieve / RAG query
 * embed). `local-only` refuses a non-loopback embedding backend (so a
 * data-sovereign tenant never ships documents or a query to a remote embedder).
 * An `allowedProviders` posture does NOT narrow embeddings: the embedding
 * backend is deploy-global in 1.0, an honest limit, so only the `local-only`
 * posture constrains it.
 */
export async function enforceEmbeddingResidency(
  scope: HostSeamScope,
  tenant: TenantModelContract,
  ai: AiConfig | undefined,
  policy?: PolicyResolution | undefined
): Promise<void> {
  const posture = await resolveResidencyPosture(scope, tenant, ai)
  if (posture !== undefined && 'mode' in posture) {
    if (!isLoopbackEndpoint(ai?.embedding?.baseUrl)) {
      denyResidency(tenant, 'local_only_remote_embedding')
    }
  }
  enforcePolicy(tenant, ai, policy, {
    egress: 'embedding',
    provider: ai?.embedding?.provider ?? 'openai-compatible',
    // The embedding backend is deploy-global in 1.0, so a request names no model here.
    // A profile that pins models therefore refuses this egress rather than passing it,
    // which is the reading that cannot quietly ungovern half the traffic.
    model: null,
    endpointIsLoopback: isLoopbackEndpoint(ai?.embedding?.baseUrl),
  })
}

/**
 * The regulatory-policy pass, run after residency has had its say.
 *
 * Absent config or an absent resolution means inert: a deployment that configured no
 * profiles behaves byte-for-byte as it did before this engine existed.
 *
 * A resolution that FAILED is a refusal. The engine turns a throwing resolver, an
 * overrunning one, a malformed return and an unknown profile id all into `ok: false`,
 * and every one of those means nobody knows which rules govern this request. Shipping
 * a prompt to a model in that state is the failure this engine exists to prevent, so
 * it refuses and says why in the guard metadata.
 */
function enforcePolicy(
  tenant: TenantModelContract,
  ai: AiConfig | undefined,
  policy: PolicyResolution | undefined,
  facts: EgressFacts
): void {
  const reason = judgePolicy(ai, policy, facts, (decision) => rehearsePolicy(decision, tenant))
  if (reason !== undefined) denyResidency(tenant, reason)
}

/**
 * Report what an ADVISORY obligation would have refused, one event per would-be refusal.
 *
 * This is the production consumer of `wouldRefuseBy`, and it is the whole reason that
 * field is worth having: a field nothing reads is the R4 shape this rebuild is named
 * after, and the reviewer's finding against the first design was exactly that.
 *
 * FAIL-OPEN BY CONSTRUCTION. It is handed a decision that has already been reached and it
 * returns nothing, so there is no expressible way for a rehearsal to refuse a request.
 *
 * Bounded metadata, the same 64-character slice `denyResidency` applies, because an
 * obligation id and a capability id are host-authored strings and an operator's log line
 * is not a place to paste one of unknown length.
 *
 * **This is an honest weak mechanism, in those words.** Nothing type-level makes "skip
 * the deciders" unwritable, and a future author can put the `continue` back into
 * `evaluateEgress` and leave this function with an empty list to iterate. What it buys is
 * a registry-declared guard with a production caller on day one, pinned by
 * `no_silent_ai_guard.spec.ts` and the emission matrix, plus a counter an operator can
 * alert on, which is the harm the finding actually names.
 */
function rehearsePolicy(decision: ComplianceDecision, tenant: TenantModelContract): void {
  for (const would of decision.wouldRefuseBy) {
    emitAiGuardEvent('guard.ai_advisory_would_refuse', {
      tenantId: tenant.id,
      metadata: {
        obligation: would.obligationId.slice(0, AI_GUARD_METADATA_MAX_CHARS),
        capability: would.capability.slice(0, AI_GUARD_METADATA_MAX_CHARS),
        reason: would.reason.slice(0, AI_GUARD_METADATA_MAX_CHARS),
      },
    })
  }
}

/**
 * The policy pass as a verdict. See {@link judgeChatEgress} for why the two halves are split.
 *
 * `onDecision` is how the rehearsal reaches the enforcement path WITHOUT reaching the
 * router. The router asks this question about every candidate in a catalog, so emitting
 * from inside here would turn one refused request into a dozen guard events, which is the
 * defect the judge/gate split exists to prevent and which `guard.ai_residency_denied`
 * already pays a docblock to avoid. A caller that passes no sink cannot emit, so the
 * property is structural rather than a rule somebody remembers.
 */
function judgePolicy(
  ai: AiConfig | undefined,
  policy: PolicyResolution | undefined,
  facts: EgressFacts,
  onDecision?: (decision: ComplianceDecision) => void
): string | undefined {
  if (ai?.compliance === undefined || policy === undefined) return undefined
  if (!policy.ok) return policy.reason
  const decision = policy.policy.evaluate(facts, deployPosture(ai))
  onDecision?.(decision)
  if (decision.allowed) return undefined
  // Report the FIRST refusal in sorted order, not all of them. The evaluator sorts, so
  // "first" is deterministic and two audits of the same request name the same
  // obligation; carrying the whole list would blow the 64-char metadata bound and turn
  // a refusal into a policy dump.
  const first = decision.refusedBy[0]
  return first ? `policy:${first.obligationId}:${first.reason}` : 'policy_denied'
}
