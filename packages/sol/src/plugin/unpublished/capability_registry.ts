import ExtensionRegistry from '../../sdk/extension_registry.js'
import { isTrustedSatellite } from './plugin_env.js'
import { pluginScope } from './plugin_execution_scope.js'
import { emitIsthmusEvent } from '../../isthmus/audit.js'
import type { CapabilityKey, PluginName } from '../../sdk/brands.js'
import { CAPABILITY_CONTRACT_VERSION, type CapabilityProvision } from '../capability_provision.js'
import type { LasagnaCapabilities } from '../capabilities.js'
import CapabilityCollisionException from '../capability_collision_exception.js'
import CapabilityTrustException from '../capability_trust_exception.js'

interface StoredCapability {
  readonly api: unknown
  readonly sensitive: boolean
}

/**
 * Registry for OPTIONAL, degradable cross-plugin composition. Bound as a container
 * singleton by `MultitenancyProvider`; plugins `register` (provide) in their
 * `boot()` and any code `consume`s at runtime. Map-backed (stateful): resolve via
 * `container.make`, never `new`.
 *
 * SINGLE-provider: two plugins providing the same key is a deploy-time conflict
 * ({@link CapabilityCollisionException}), not last-writer-wins. A `consume(key)`
 * must be unambiguous. `consume` returns `undefined` when the capability is
 * absent, so a consumer degrades gracefully ("use it if installed").
 *
 * SENSITIVE capabilities (`sensitive: true`) additionally cross a trust gate:
 * an untrusted plugin cannot provide or consume one. This is labeled in-process
 * friction (an installed plugin has full reach) that makes the trusted/untrusted
 * split explicit at the composition seam. See `.github/SECURITY.md`.
 */
export default class CapabilityRegistry extends ExtensionRegistry<
  string,
  StoredCapability,
  CapabilityProvision
> {
  protected readonly surfaceLabel = 'capability'

  protected override get surfaceContractVersion(): number {
    return CAPABILITY_CONTRACT_VERSION
  }

  protected override collisionError(name: string): Error {
    return new CapabilityCollisionException(
      `Capability "${name}" is already provided; two plugins cannot provide one key.`,
      { plugin: name }
    )
  }

  /**
   * Provide a capability. Throws on a duplicate key, an incompatible contract, or
   * (for a `sensitive` capability) a `providerName` not on the trusted allowlist.
   * `providerName` is the registering plugin's `definePlugin({ name })`; the facade
   * threads it in. A sensitive provision with no providerName (a hand-registration
   * that cannot be attributed) fails closed.
   */
  register(entry: CapabilityProvision, providerName?: PluginName): this {
    const name = this.assertRegistrable(entry)
    if (
      entry.sensitive === true &&
      !(providerName !== undefined && isTrustedSatellite(providerName))
    ) {
      const attributed = providerName ?? '(unattributed)'
      emitIsthmusEvent('guard.plugin_capability_trust', {
        metadata: { plugin: attributed, capability: entry.name, direction: 'provide' },
      })
      throw new CapabilityTrustException(
        `refusing to provide sensitive capability "${entry.name}" from untrusted plugin "${attributed}"`,
        { plugin: providerName }
      )
    }
    this.entries.set(name, { api: entry.api, sensitive: entry.sensitive === true })
    return this
  }

  /**
   * Read a capability's api, or `undefined` when absent (degradable). The typed
   * overload keys on {@link LasagnaCapabilities} so `consume('email')` is
   * `EmailApi | undefined` in a compilation that augmented it; a branded/opaque
   * key falls to `unknown`.
   *
   * A SENSITIVE capability consumed from inside an UNTRUSTED plugin execution scope
   * throws {@link CapabilityTrustException} (fail-closed) rather than degrading:
   * an untrusted plugin reaching a sensitive api is an attack, not an absence.
   */
  consume<K extends keyof LasagnaCapabilities & string>(name: K): LasagnaCapabilities[K] | undefined
  consume(name: CapabilityKey): unknown
  consume(name: string): unknown {
    const record = this.entries.get(name)
    if (record === undefined) return undefined
    if (record.sensitive && pluginScope.untrustedActive()) {
      const attributed = pluginScope.current()?.plugin ?? '(unknown)'
      emitIsthmusEvent('guard.plugin_capability_trust', {
        metadata: { plugin: attributed, capability: name, direction: 'consume' },
      })
      throw new CapabilityTrustException(
        `refusing to let untrusted plugin "${attributed}" consume sensitive capability "${name}"`,
        { plugin: pluginScope.current()?.plugin }
      )
    }
    return record.api
  }

  list(): readonly string[] {
    return [...this.entries.keys()]
  }
}
