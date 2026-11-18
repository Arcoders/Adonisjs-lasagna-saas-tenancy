import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'
import type { AIProviderConfig, AiConfig } from '../config/define_config.js'
import { DEFAULT_AI_PROVIDER } from '../config/constants.js'
import AIException from '../runtime/ai_exception.js'
import { AI_GUARD_METADATA_MAX_CHARS, emitAiGuardEvent } from '../guards/ai_guard_audit.js'

/** The provider (and optional model) resolved for a tenant. */
export interface TenantProviderSelection {
  readonly provider: string
  readonly model?: string | undefined
}

const BUILTIN_KEYS = ['claude', 'deepseek', 'kimi'] as const
type BuiltinKey = (typeof BUILTIN_KEYS)[number]

/**
 * Whether this deployment opted into a provider, as a verdict. Emits nothing and
 * throws nothing.
 *
 * This is the whole default-deny decision with the guard and the 403 lifted off it,
 * the same split the residency gate has between `judgeChatEgress` and
 * `enforceChatResidency`, and it exists for the same reason: the router asks this
 * question about every row of a model catalog, and a candidate that loses is not a
 * request that was refused. Emitting `guard.ai_provider_allowlist` per rejected
 * candidate would turn one refused request into a handful of guard events and make
 * a counter that is supposed to read "somebody tried to reach a provider we never
 * opted into" read like a breach.
 *
 * An absent config answers false. There is no allow-list to be on.
 */
export function isProviderAllowListed(provider: string, config: AiConfig | undefined): boolean {
  return config?.allowedProviders.includes(provider) === true
}

/**
 * The `allowedModels` of a provider's own config block, or undefined when it
 * narrows nothing.
 *
 * Lives beside the provider allow-list because it is the same declaration read one
 * level down, and because both routing surfaces now need it: the router applies the
 * list the egress path applies, rather than letting a candidate rank first and be
 * refused by `assertModelAllowed` three stages later. Two gates reading one
 * declaration; the one that refuses is still the one that always refused.
 */
export function providerAllowedModels(
  providerName: string,
  config: AiConfig | undefined
): readonly string[] | undefined {
  const block = (config as Record<string, { allowedModels?: string[] } | undefined> | undefined)?.[
    providerName
  ]
  return block?.allowedModels
}

/**
 * Refuse an egress to a provider outside the allow-list: the guard, then the 403.
 *
 * The ONE emission site for `guard.ai_provider_allowlist`. Both callers reach the
 * same conclusion by different routes, which is exactly when a shared site earns
 * itself: the tenant selection below resolves a single configured provider and
 * finds it un-allow-listed, while the router judged a whole catalog and found that
 * none of its rows named a provider this deployment opted into. One event, one
 * status, one sentence, whichever way the request got here.
 */
export function denyProviderNotAllowed(tenant: TenantModelContract, provider: string): never {
  const named = String(provider).slice(0, AI_GUARD_METADATA_MAX_CHARS)
  emitAiGuardEvent('guard.ai_provider_allowlist', {
    tenantId: tenant.id,
    metadata: { provider: named },
  })
  throw new AIException(
    'provider_not_allowed',
    `Refusing the request: provider "${named}" is not allow-listed for this tenant`
  )
}

/**
 * Resolve which provider a tenant streams through, behind the per-tenant
 * default-deny allow-list. This is the single seam future per-tenant BYOK /
 * residency storage swaps for: it already takes the tenant model, so
 * reading a per-tenant override here is a non-breaking change to the body, not
 * the signature. Pure (no container, no boot) so it unit-tests without an app.
 */
export function resolveTenantProviderSelection(
  tenant: TenantModelContract,
  config: AiConfig | undefined
): TenantProviderSelection {
  if (!config) {
    throw new AIException(
      'config_missing',
      'the ai config block is absent; declare config.ai before streaming'
    )
  }

  // A future workstream reads a per-tenant provider / model override keyed by the
  // tenant here; until then every tenant resolves the configured default.
  const provider = config.defaultProvider ?? DEFAULT_AI_PROVIDER

  // Default-deny: the resolved provider must be explicitly allow-listed.
  if (!isProviderAllowListed(provider, config)) denyProviderNotAllowed(tenant, provider)

  const block: AIProviderConfig | undefined = BUILTIN_KEYS.includes(provider as BuiltinKey)
    ? config[provider as BuiltinKey]
    : undefined
  return { provider, model: block?.defaultModel }
}
