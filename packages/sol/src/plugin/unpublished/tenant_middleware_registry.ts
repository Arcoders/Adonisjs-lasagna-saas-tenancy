import ExtensionRegistry from '../../sdk/extension_registry.js'
import type { MiddlewareName } from '../../sdk/brands.js'
import {
  TENANT_MIDDLEWARE_CONTRACT_VERSION,
  type TenantMiddleware,
  type TenantMiddlewareEntry,
  type TenantMiddlewareScope,
} from '../middleware.js'
import PluginMiddlewareException from '../plugin_middleware_exception.js'

/**
 * Registry of plugin-injected route middleware. Bound as a container singleton by
 * `MultitenancyProvider`; plugins register entries in their `boot()`. Map-backed
 * (stateful): resolve via `container.make`, never `new`.
 *
 * `installRouterMacros` (core `start()`, after every `boot()`) pre-resolves each
 * scope through {@link resolve} and closes over the instances, so a plugin's
 * middleware is stacked onto `router.tenant()/central()/universal()` groups AFTER
 * the core scope middleware and BEFORE the host's own `.use()` chain.
 */
export default class TenantMiddlewareRegistry extends ExtensionRegistry<
  MiddlewareName,
  TenantMiddlewareEntry
> {
  protected readonly surfaceLabel = 'tenant middleware'

  protected override get surfaceContractVersion(): number {
    return TENANT_MIDDLEWARE_CONTRACT_VERSION
  }

  protected override collisionError(name: MiddlewareName): Error {
    return new PluginMiddlewareException(
      `A tenant middleware named "${name}" is already registered.`,
      { plugin: name }
    )
  }

  register(entry: TenantMiddlewareEntry): this {
    const name = this.assertRegistrable(entry)
    this.entries.set(name, entry)
    return this
  }

  list(): readonly MiddlewareName[] {
    return [...this.entries.keys()]
  }

  /**
   * The middleware attached to a scope, ordered by ascending `order` (default 0);
   * the Map preserves registration order and Array#sort is stable, so equal
   * `order` keeps registration order. Returns an empty array for a scope no plugin
   * targeted, byte-identical to the pre-seam router behavior.
   */
  resolve(scope: TenantMiddlewareScope): readonly TenantMiddleware[] {
    return [...this.entries.values()]
      .filter((e) => (e.scope ?? 'tenant') === scope)
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
      .map((e) => e.middleware)
  }
}
