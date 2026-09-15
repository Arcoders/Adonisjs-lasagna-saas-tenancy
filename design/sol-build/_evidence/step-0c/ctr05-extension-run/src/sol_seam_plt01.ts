/**
 * The same seam with `12-contracts.md` section 7 decision 5 taken as recommended: `ExtensionRun`
 * carries PLT-01's capability object, minted per invocation by the same invoker. Two invokers are
 * declared that differ only in whether the plugin identity the mint needs is a REQUIRED or an
 * OPTIONAL option. `probe_plt01.ts` compiles both against the CTR-05 spelling to answer whether
 * PLT-01 is the same break as CTR-05 from the point of view of the invoker's signature.
 */

import type { PluginName } from '@core/sdk/brands.js'

const RESULT_BRAND: unique symbol = Symbol('sol.ExtensionResult')
const CAPS_BRAND: unique symbol = Symbol('sol.PluginCapabilities')

export interface ExtensionResult<T> {
  readonly [RESULT_BRAND]: true
  readonly value: T
}

/** PLT-01's object: what the plugin may do is what this exposes. Minted, never constructed. */
export interface PluginCapabilities {
  readonly [CAPS_BRAND]: true
  readonly plugin: PluginName | undefined
  readonly trusted: boolean
}

let mint!: (signal: AbortSignal, label: string, caps: PluginCapabilities) => ExtensionRun

export class ExtensionRun {
  readonly signal: AbortSignal
  readonly label: string
  readonly caps: PluginCapabilities

  private constructor(signal: AbortSignal, label: string, caps: PluginCapabilities) {
    this.signal = signal
    this.label = label
    this.caps = caps
  }

  static {
    mint = (signal, label, caps) => new ExtensionRun(signal, label, caps)
  }

  complete<T>(value: T): ExtensionResult<T> {
    return { [RESULT_BRAND]: true, value }
  }
}

export interface RunOptions {
  label: string
  timeoutMs?: number
  signal?: AbortSignal
}

export type ExtensionBody<T> = (run: ExtensionRun) => Promise<ExtensionResult<T>>

/** CTR-05's published spelling, unchanged by PLT-01: the body already receives the run. */
export type RunExtension = <T>(body: ExtensionBody<T>, options: RunOptions) => Promise<T>

function mintCaps(plugin: PluginName | undefined): PluginCapabilities {
  // Untrusted unless the operator allowlist says otherwise; the allowlist read is elided.
  return { [CAPS_BRAND]: true, plugin, trusted: false }
}

/** Variant R: the invoker cannot mint without knowing whose code it runs, so identity is required. */
export async function runExtensionRequired<T>(
  body: ExtensionBody<T>,
  options: RunOptions & { plugin: PluginName }
): Promise<T> {
  const controller = new AbortController()
  const run = mint(controller.signal, options.label, mintCaps(options.plugin))
  return (await body(run)).value
}

/** Variant O: identity is optional and its absence mints the untrusted object (fail-closed). */
export async function runExtensionOptional<T>(
  body: ExtensionBody<T>,
  options: RunOptions & { plugin?: PluginName }
): Promise<T> {
  const controller = new AbortController()
  const run = mint(controller.signal, options.label, mintCaps(options.plugin))
  return (await body(run)).value
}
