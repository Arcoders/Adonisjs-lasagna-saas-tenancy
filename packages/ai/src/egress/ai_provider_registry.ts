import { assertContractCompat, checkContractCompat } from '@adonisjs-lasagna/sol/sdk'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'
import type { AIProviderContract } from '../config/ai_provider_contract.js'
import type { AiConfig } from '../config/define_config.js'
import { AI_CONTRACT_VERSION } from '../runtime/contract_version.js'
import AIException from '../runtime/ai_exception.js'
import { AI_GUARD_METADATA_MAX_CHARS, emitAiGuardEvent } from '../guards/ai_guard_audit.js'
import { resolveTenantProviderSelection } from './tenant_provider_selection.js'
import type { AiGuardId } from '../guards/ai_guard_registry.js'

/**
 * Why {@link admitAIProvider} refuses a provider. Three members, and each one is a REFUSAL this
 * registry already performed: the three were spread across two functions and a kernel call, and
 * the conformance harness paraphrased two of them and missed the third entirely.
 */
export type AIProviderRefusal = 'contract_newer' | 'streaming_absent' | 'tools_before_v2'

/**
 * What came of judging a provider, THREE LEVELS because that is the shape of the kernel's own
 * `ContractCompatLevel`: a provider can be fine, can be registrable with a caveat worth printing,
 * or can be refused.
 */
export type AIProviderAdmission =
  | { readonly level: 'ok' }
  | { readonly level: 'fail'; readonly reason: AIProviderRefusal; readonly message: string }

/**
 * Judge a provider the way {@link AIProviderRegistry.register} judges it, and emit nothing.
 *
 * K1 (D12-I1) of `12-conformance-and-guards.md`. `conformance.ts` reported `name`, `verifyConfig`,
 * `stream` and a paraphrase of the streaming gate, and it checked the CONTRACT VERSION with one of
 * four hand-rolled comparisons. What it never checked is the asymmetry this registry turns on, and
 * the asymmetry is the kernel's: `checkContractCompat` returns `warn` for an absent version and
 * for an older one while `assertContractCompat` throws only on `fail`, so an unversioned
 * TOOL-CARRYING provider registers past the version gate and is then thrown out by
 * {@link AIProviderRegistry.assertShape}. A host could pass conformance and fail the deploy, which
 * is exactly the sentence `03-public-surface.md` says a conformance checker exists to prevent.
 *
 * PURE, so the harness can call it on a laptop with no container, no Isthmus bus and no app. The
 * guard emission and the throw stay in `register`, where they were, mapped from the refusal
 * through a total `Record`, so registration is behaviour-identical and the predicate is not
 * re-read.
 *
 * ## TWO LEVELS AND NOT THREE, WHICH IS WHERE THIS NARROWS K1 AND WHY
 *
 * K1 asks for `{ level: 'ok' } | { level: 'warn'; message } | { level: 'fail'; reason; message }`,
 * "three-level because that is the shape of the kernel's own `ContractCompatLevel`". That is an
 * argument about a shape, and the `warn` arm would have had NO READER in either consumer. The
 * conformance harness must not report a courtesy warning, which this repository's own spec already
 * pins by asserting that an unversioned provider reports an empty list; and `register` gets the
 * warning from the kernel, for the reason below. An arm nobody reads is the R4 shape this bundle is
 * named after, so there are two.
 *
 * ## AND THE WARNING STAYS THE KERNEL'S, WHICH A GUARD IS WHAT TAUGHT US
 *
 * The first version of this change printed the warning here with `console.warn`, which is what the
 * kernel's own default does, and `check-ai-no-prompt-logging-for-training` went red at that line:
 * rule 1 forbids `console.*` ANYWHERE in this package, with no exemption list, because logging goes
 * through the injected metadata-only logger. `register` is synchronous and has no injected logger,
 * which is exactly why the kernel carried the console default in the first place, on the other side
 * of a package boundary where the rule does not apply. So `register` keeps calling
 * `assertContractCompat`, and the version predicate being read twice is NOT an eleventh
 * implementation of the rule: it is the kernel's one function called twice with the same inputs,
 * once for the verdict this harness needs and once for the printing this package may not do.
 * Registration stays behaviour-identical to what shipped, warning order included.
 */
export function admitAIProvider(provider: AIProviderContract): AIProviderAdmission {
  const compat = checkContractCompat(
    provider.contractVersion,
    AI_CONTRACT_VERSION,
    `ai provider "${provider.name}"`
  )
  if (compat.level === 'fail') {
    return { level: 'fail', reason: 'contract_newer', message: compat.message ?? '' }
  }

  // The one divergence from billing, and it is unconditional: a provider that does not declare
  // streaming fail-closes at registration, so it can never degrade a streaming call at runtime
  // whatever its version says.
  if (provider.capabilities?.streaming !== true) {
    return {
      level: 'fail',
      reason: 'streaming_absent',
      message:
        `ai provider "${provider.name}" does not declare capabilities.streaming; ` +
        `a non-streaming provider cannot serve the streaming gateway`,
    }
  }

  // The shape gate backing the v2 bump. Every member v2 added is optional, so a v1 provider object
  // still satisfies the v2 interface and stays welcome: the satellite simply never hands it a tool
  // turn, because the chat controller refuses a tool loop against a provider whose
  // `capabilities.tools` is not `true`. That leaves exactly one incoherent shape, a provider that
  // CLAIMS tools while declaring a pre-v2 contract. Tool support IS the v2 contract, so such a
  // provider cannot have known the tool wire shapes, and honouring its claim would route it turns
  // it has no way to parse.
  const declared = provider.contractVersion ?? 0
  if (provider.capabilities.tools === true && declared < 2) {
    return {
      level: 'fail',
      reason: 'tools_before_v2',
      message:
        `ai provider "${provider.name}" declares capabilities.tools but was built against ` +
        `contract v${declared || '(unversioned)'}; tool calling is contract v2+. Declare ` +
        `contractVersion: ${AI_CONTRACT_VERSION} once it handles role:'tool' turns and ` +
        `assistant toolCalls, or drop capabilities.tools.`,
    }
  }

  return { level: 'ok' }
}

/**
 * Which guard each refusal trips, total over {@link AIProviderRefusal}.
 *
 * `null` is a refusal that deliberately trips none, and it is a declared `null` rather than an
 * absent row for the reason `assertShape`'s own comment gave: a tools-before-v2 provider is a
 * boot-time misconfiguration an operator fixes, `ai_streaming_capability` names the streaming gate
 * specifically, and the tool matrix is scoped to its six request-path guards, so neither is honest
 * to reuse or worth widening. `contract_newer` is the kernel's refusal and has never emitted one.
 */
const GUARD_BY_PROVIDER_REFUSAL: Record<AIProviderRefusal, AiGuardId | null> = {
  contract_newer: null,
  streaming_absent: 'guard.ai_streaming_capability',
  tools_before_v2: null,
}

/**
 * Holds the registered AI providers plus the active default. `AiProvider` seeds
 * the built-ins from `config.ai`; tests and hosts register their own via
 * {@link AIProviderRegistry.register}.
 *
 * Stateful (Map-backed), so it must be resolved via `container.make(...)`, never
 * `new`-ed ad hoc. Mirrors `BillingDriverRegistry`, with two additions: an
 * unconditional streaming-presence gate at registration, and a per-tenant
 * `forTenant` selection behind the default-deny allow-list.
 */
export default class AIProviderRegistry {
  readonly #providers = new Map<string, AIProviderContract>()
  #activeName: string | undefined

  register(provider: AIProviderContract, opts: { activate?: boolean } = {}): this {
    // THE KERNEL'S WARNER FIRST, exactly where it was and for a reason that is not ordering: this
    // package may not call `console.*` and the kernel's default may, so the courtesy warning for a
    // version this build is lenient about stays on the kernel's side of the boundary. It THROWS on
    // a newer version, which is `admitAIProvider`'s `contract_newer` arm reached from the kernel
    // rather than from here and carrying the same message value, because `admitAIProvider` reads
    // it out of `checkContractCompat`. Registration is therefore byte-identical to what shipped.
    assertContractCompat(
      provider.contractVersion,
      AI_CONTRACT_VERSION,
      `ai provider "${provider.name}"`
    )

    // K1. ONE PREDICATE FOR THE REFUSALS, and this method keeps every effect: the guard emission
    // before the throw and the throw itself. What moved out is the DECISION, so the conformance
    // harness judges a provider by the rule that refuses a deploy instead of by a paraphrase of
    // two thirds of it.
    const admission = admitAIProvider(provider)
    if (admission.level === 'fail') {
      const guard = GUARD_BY_PROVIDER_REFUSAL[admission.reason]
      if (guard !== null) {
        emitAiGuardEvent(guard, {
          metadata: { provider: String(provider.name).slice(0, AI_GUARD_METADATA_MAX_CHARS) },
        })
      }
      throw new Error(admission.message)
    }

    this.#providers.set(provider.name, provider)
    if (opts.activate || !this.#activeName) {
      this.#activeName = provider.name
    }
    return this
  }

  /**
   * The shape gate backing the v2 contract bump, kept as a method and delegating.
   *
   * It stays because it is a published method a host may call, and it is one line because the
   * predicate lives in {@link admitAIProvider} now: K1's subject is that this rule had two
   * readers, here and in the conformance harness, and the harness's copy checked the version with
   * a comparison of its own and never checked this at all. `register` no longer calls it, since
   * the admission it delegates to already decided; calling it twice would be the second read this
   * rail exists to delete.
   */
  assertShape(provider: AIProviderContract): void {
    const admission = admitAIProvider(provider)
    if (admission.level === 'fail' && admission.reason === 'tools_before_v2') {
      throw new Error(admission.message)
    }
  }

  /** Switch the active provider to the named one. Throws if not registered. */
  use(name: string): this {
    if (!this.#providers.has(name)) {
      throw new Error(
        `AIProviderRegistry: provider "${name}" is not registered. ` +
          `Available: ${[...this.#providers.keys()].join(', ') || '(none)'}`
      )
    }
    this.#activeName = name
    return this
  }

  /** The active default provider. Throws if none has been registered. */
  active(): AIProviderContract {
    if (!this.#activeName) {
      throw new Error(
        'AIProviderRegistry: no active provider. Register one in the AI provider before resolving.'
      )
    }
    const provider = this.#providers.get(this.#activeName)
    if (!provider) {
      throw new Error(`AIProviderRegistry: active provider "${this.#activeName}" was unregistered.`)
    }
    return provider
  }

  get(name: string): AIProviderContract | undefined {
    return this.#providers.get(name)
  }

  has(name: string): boolean {
    return this.#providers.has(name)
  }

  list(): readonly string[] {
    return [...this.#providers.keys()]
  }

  clear(): this {
    this.#providers.clear()
    this.#activeName = undefined
    return this
  }

  /**
   * Resolve the provider a tenant streams through, behind the default-deny
   * allow-list. The selection is isolated in
   * {@link resolveTenantProviderSelection}. Throws
   * `provider_unavailable` if the selected provider is not registered (e.g. its
   * key was unconfigured so it was never registered).
   */
  forTenant(tenant: TenantModelContract, config: AiConfig | undefined): AIProviderContract {
    const { provider } = resolveTenantProviderSelection(tenant, config)
    const resolved = this.#providers.get(provider)
    if (!resolved) {
      throw new AIException(
        'provider_unavailable',
        `ai provider "${provider}" is selected for the tenant but not registered`
      )
    }
    return resolved
  }
}
