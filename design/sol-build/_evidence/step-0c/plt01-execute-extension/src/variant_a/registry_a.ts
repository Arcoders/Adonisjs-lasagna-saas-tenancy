/**
 * VARIANT A. The capability is minted BESIDE `executeExtension`, by the invocation site,
 * inside the closure `executeExtension` already takes. `executeExtension` is imported from
 * the old core and is not redeclared anywhere in this program, so if this file compiles,
 * threading the value did not require touching execute_extension.ts:69-72.
 *
 * The one line that matters mirrors authorizer_registry.ts:147 with the third argument added.
 */
import {
  executeExtension,
  ExtensionTimeoutError,
  type ExecuteExtensionOptions,
} from '@old-core/services/extensions/execute_extension.js'
import type { AuthorizerDecision } from '@old-core/services/authorizer_registry.js'
import type { PluginName, AuthorizerName } from '@old-core/sdk/brands.js'
import { mintCapabilities, type WriteHandle } from '../shared/services_internal.js'
import type { TenantAuthorizerEntryV2, Ctx, Tenant } from '../shared/plugin_surface.js'

/**
 * Compile-time witness that the invoker used below is the old core's, with the old
 * core's parameter types. A change to execute_extension.ts:70 would fail this line.
 */
const witness: <T>(fn: (signal: AbortSignal) => Promise<T>, options: ExecuteExtensionOptions) => Promise<T> =
  executeExtension
export const invokerIsUnchanged = witness === executeExtension

/**
 * The registry has to know WHICH plugin registered an entry to mint for it. Today
 * define_plugin.ts:207 calls `register(entry)` with no plugin name; only the capability
 * registry gets one (define_plugin.ts:221). With the AsyncLocalStorage store gone
 * (plugin_execution_scope.ts:29 carried `plugin`), the name must travel at registration.
 */
export class AuthorizerRegistryA {
  readonly #entries = new Map<AuthorizerName, TenantAuthorizerEntryV2>()
  readonly #owners = new Map<AuthorizerName, PluginName>()

  constructor(
    private readonly trusted: ReadonlySet<PluginName>,
    private readonly handle: WriteHandle
  ) {}

  register(entry: TenantAuthorizerEntryV2, owner: PluginName): this {
    this.#entries.set(entry.name, entry)
    this.#owners.set(entry.name, owner)
    return this
  }

  async authorizeAll(ctx: Ctx, tenant: Tenant, deadlineMs: number): Promise<AuthorizerDecision> {
    for (const entry of this.#entries.values()) {
      const owner = this.#owners.get(entry.name)
      if (owner === undefined) return { allow: false, reason: `authorizer "${entry.name}" has no owner` }
      const trust = this.trusted.has(owner) ? 'trusted' : 'untrusted'
      let decision: AuthorizerDecision
      try {
        // authorizer_registry.ts:147, plus the capability. Minted inside the closure so it
        // can carry the deadline's signal without executeExtension knowing it exists.
        decision = await executeExtension(
          (signal) =>
            Promise.resolve(
              entry.authorize(ctx, tenant, mintCapabilities({ plugin: owner, trust, signal, handle: this.handle }))
            ),
          { label: `authorizer:${entry.name}`, timeoutMs: deadlineMs }
        )
      } catch (error) {
        const outcome = error instanceof ExtensionTimeoutError ? 'timeout' : 'threw'
        return { allow: false, reason: `authorizer "${entry.name}" ${outcome}` }
      }
      if (!decision.allow) return decision
    }
    return { allow: true }
  }
}
