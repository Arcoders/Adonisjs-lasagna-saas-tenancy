import { emitAiGuardEvent } from '../isthmus/ai_guard_audit.js'
import AIException from '../exceptions/ai_exception.js'
import { deployPosture } from '../compliance/posture.js'
import type { PolicyResolution } from '../compliance/policy_engine.js'
import type { EgressFacts } from '../compliance/types.js'
import type { AiConfig, AIProviderConfig, ResidencyPosture } from '../define_config.js'
import type { TenantModelContract } from '@adonisjs-lasagna/saas-tenancy/types'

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
    metadata: { reason: reason.slice(0, 64) },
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
 * Resolve the tenant's posture, fail-closed. Absent resolver ⇒ undefined
 * (residency unconstrained). A throw or malformed return refuses remote egress.
 */
async function resolvePosture(
  tenant: TenantModelContract,
  ai: AiConfig | undefined
): Promise<ResidencyPosture | undefined> {
  const resolver = ai?.residency
  if (resolver === undefined) return undefined
  let result: unknown
  try {
    result = await resolver(tenant)
  } catch {
    denyResidency(tenant, 'resolver_error')
  }
  if (!isResidencyPosture(result)) {
    denyResidency(tenant, 'invalid_posture')
  }
  return result
}

/** True only for an explicit loopback endpoint; an absent baseUrl means the provider's default PUBLIC endpoint (remote). */
function isLoopbackEndpoint(baseUrl: string | undefined): boolean {
  if (typeof baseUrl !== 'string' || baseUrl.length === 0) return false
  let url: URL
  try {
    url = new URL(baseUrl)
  } catch {
    return false
  }
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '')
  return host === 'localhost' || host === '::1' || host === '127.0.0.1' || host.startsWith('127.')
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
  tenant: TenantModelContract,
  providerName: string,
  ai: AiConfig | undefined,
  policy?: PolicyResolution | undefined,
  model?: string | null
): Promise<void> {
  const posture = await resolvePosture(tenant, ai)
  if (posture !== undefined) {
    if ('mode' in posture) {
      if (!isLoopbackEndpoint(providerBaseUrl(providerName, ai))) {
        denyResidency(tenant, 'local_only_remote_provider')
      }
    } else if (!posture.allowedProviders.includes(providerName)) {
      denyResidency(tenant, 'provider_not_in_residency')
    }
  }
  enforcePolicy(tenant, ai, policy, {
    egress: 'chat',
    provider: providerName,
    model: model ?? null,
    endpointIsLoopback: isLoopbackEndpoint(providerBaseUrl(providerName, ai)),
  })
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
  tenant: TenantModelContract,
  ai: AiConfig | undefined,
  policy?: PolicyResolution | undefined
): Promise<void> {
  const posture = await resolvePosture(tenant, ai)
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
  if (ai?.compliance === undefined || policy === undefined) return
  if (!policy.ok) denyResidency(tenant, policy.reason)
  const decision = policy.policy.evaluate(facts, deployPosture(ai))
  if (decision.allowed) return
  // Report the FIRST refusal in sorted order, not all of them. The evaluator sorts, so
  // "first" is deterministic and two audits of the same request name the same
  // obligation; carrying the whole list would blow the 64-char metadata bound and turn
  // a refusal into a policy dump.
  const first = decision.refusedBy[0]
  denyResidency(tenant, first ? `policy:${first.obligationId}:${first.reason}` : 'policy_denied')
}
