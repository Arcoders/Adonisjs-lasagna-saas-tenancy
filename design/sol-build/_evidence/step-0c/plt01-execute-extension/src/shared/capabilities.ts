/**
 * PLT-01's capability object, written as 10-platform.md states it: a brand with a
 * private constructor, minted once per plugin invocation, carrying what the plugin
 * may do. What the plugin holds is what it may call. There is no ambient predicate.
 *
 * The brand is an ES private field, so the class is nominal: an object literal with
 * the same public shape is not assignable to it (TS2322), and `new` from outside the
 * class body is refused (TS2673). The minter is a module-level function fed by a
 * class static block, which is the only place a private constructor can be called.
 */
import type { PluginName } from '@old-core/sdk/brands.js'

export type TrustLevel = 'trusted' | 'untrusted'

/** The connection shape the invoker holds. The mint narrows it by trust. */
export interface WriteHandle {
  readonly select: (sql: string, signal: AbortSignal) => Promise<readonly unknown[]>
  readonly insert: (sql: string, signal: AbortSignal) => Promise<void>
}

/** What an untrusted plugin sees: no write method exists on the object. */
export interface ReadOnlyDb {
  readonly mode: 'read-only'
  readonly select: WriteHandle['select']
}
export interface ReadWriteDb {
  readonly mode: 'read-write'
  readonly select: WriteHandle['select']
  readonly insert: WriteHandle['insert']
}
export type PluginDb = ReadOnlyDb | ReadWriteDb

export interface MintArgs {
  readonly plugin: PluginName
  readonly trust: TrustLevel
  /** The deadline's signal, so a cooperative plugin can thread it into its queries. */
  readonly signal: AbortSignal
  readonly handle: WriteHandle
}

let minter: ((args: MintArgs) => PluginCapabilities) | undefined

export class PluginCapabilities {
  readonly #brand = true as const

  private constructor(
    readonly plugin: PluginName,
    readonly trust: TrustLevel,
    readonly signal: AbortSignal,
    readonly db: PluginDb
  ) {}

  static {
    minter = (a) =>
      new PluginCapabilities(
        a.plugin,
        a.trust,
        a.signal,
        a.trust === 'trusted'
          ? { mode: 'read-write', select: a.handle.select, insert: a.handle.insert }
          : { mode: 'read-only', select: a.handle.select }
      )
  }

  /** Reads the brand so the field is not dead under a stricter lint; no other purpose. */
  isMinted(): true {
    return this.#brand
  }
}

/**
 * The one minting site. Internal to sol: exported from the services barrel, never
 * from the plugin barrel (see plugin_surface.ts).
 */
export function mintCapabilities(args: MintArgs): PluginCapabilities {
  if (!minter) throw new Error('unreachable: the static block ran at class definition')
  return minter(args)
}
