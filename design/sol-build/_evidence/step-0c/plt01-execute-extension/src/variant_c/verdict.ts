/**
 * VARIANT C. The only way TypeScript can refuse a plugin body that never touches its
 * capability: the body's RETURN must be a value only the capability can produce. This is
 * CTR-05's fourth construct (a result minted by the run) applied at the PLUGIN callback
 * rather than at the registry closure. Without it, the arity rule lets a two-parameter
 * body fill a three-parameter slot (see negative/arity.ts).
 */
import type { PluginName } from '@old-core/sdk/brands.js'
import type { PluginDb, TrustLevel, WriteHandle } from '../shared/capabilities.js'

let verdictMinter: ((allow: boolean, reason?: string) => AuthorizerVerdict) | undefined
let capsMinter: ((plugin: PluginName, trust: TrustLevel, signal: AbortSignal, db: PluginDb) => AuthorizerCaps) | undefined

export class AuthorizerVerdict {
  readonly #brand = true as const
  private constructor(
    readonly allow: boolean,
    readonly reason?: string
  ) {}
  static {
    verdictMinter = (allow, reason) => (reason === undefined ? new AuthorizerVerdict(allow) : new AuthorizerVerdict(allow, reason))
  }
  isMinted(): true {
    return this.#brand
  }
}

export class AuthorizerCaps {
  readonly #brand = true as const
  private constructor(
    readonly plugin: PluginName,
    readonly trust: TrustLevel,
    readonly signal: AbortSignal,
    readonly db: PluginDb
  ) {}
  static {
    capsMinter = (plugin, trust, signal, db) => new AuthorizerCaps(plugin, trust, signal, db)
  }
  allow(): AuthorizerVerdict {
    if (!verdictMinter) throw new Error('unreachable')
    return verdictMinter(true)
  }
  deny(reason: string): AuthorizerVerdict {
    if (!verdictMinter) throw new Error('unreachable')
    return verdictMinter(false, reason)
  }
  isMinted(): true {
    return this.#brand
  }
}

export function mintAuthorizerCaps(plugin: PluginName, trust: TrustLevel, signal: AbortSignal, handle: WriteHandle): AuthorizerCaps {
  if (!capsMinter) throw new Error('unreachable')
  const db: PluginDb =
    trust === 'trusted'
      ? { mode: 'read-write', select: handle.select, insert: handle.insert }
      : { mode: 'read-only', select: handle.select }
  return capsMinter(plugin, trust, signal, db)
}

export type TenantAuthorizerV3 = (
  ctx: import('../shared/authorizer_v2.js').Ctx,
  tenant: import('../shared/authorizer_v2.js').Tenant,
  caps: AuthorizerCaps
) => AuthorizerVerdict | Promise<AuthorizerVerdict>
