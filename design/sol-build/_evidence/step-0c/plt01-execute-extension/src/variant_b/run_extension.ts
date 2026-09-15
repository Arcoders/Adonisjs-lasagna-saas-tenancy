/**
 * VARIANT B. CTR-05's spelling with 12-contracts.md section 8 decision 5 taken as recommended:
 * ONE object. `ExtensionRun` carries the deadline's signal AND the capability, is minted
 * only by sol's invoker, and is the only producer of `ExtensionResult<T>`.
 *
 * This is a NEW published signature. The deadline and abort machinery is not rewritten:
 * `runExtension` delegates to the old core's `executeExtension` unchanged.
 */
import { executeExtension, type ExecuteExtensionOptions } from '@old-core/services/extensions/execute_extension.js'
import type { PluginName } from '@old-core/sdk/brands.js'
import { mintCapabilities, type PluginCapabilities, type WriteHandle } from '../shared/services_internal.js'
import type { TrustLevel } from '../shared/capabilities.js'

let resultMinter: (<T>(value: T) => ExtensionResult<T>) | undefined
let runMinter: ((signal: AbortSignal, caps: PluginCapabilities) => ExtensionRun) | undefined

export class ExtensionResult<T> {
  readonly #brand = true as const
  private constructor(readonly value: T) {}
  static {
    resultMinter = (value) => new ExtensionResult(value)
  }
  isMinted(): true {
    return this.#brand
  }
}

export class ExtensionRun {
  readonly #brand = true as const
  private constructor(
    readonly signal: AbortSignal,
    readonly caps: PluginCapabilities
  ) {}
  static {
    runMinter = (signal, caps) => new ExtensionRun(signal, caps)
  }
  complete<T>(value: T): ExtensionResult<T> {
    if (!resultMinter) throw new Error('unreachable')
    return resultMinter(value)
  }
  isMinted(): true {
    return this.#brand
  }
}

export interface RunOptions extends ExecuteExtensionOptions {
  readonly plugin: PluginName
  readonly trust: TrustLevel
  readonly handle: WriteHandle
}

/** The single published seam type (CTR-05 Statement). */
export type RunExtension = <T>(
  fn: (run: ExtensionRun) => Promise<ExtensionResult<T>>,
  options: RunOptions
) => Promise<T>

export const runExtension: RunExtension = async (fn, options) => {
  const { plugin, trust, handle, ...rest } = options
  const result = await executeExtension((signal) => {
    if (!runMinter) throw new Error('unreachable')
    return fn(runMinter(signal, mintCapabilities({ plugin, trust, signal, handle })))
  }, rest)
  return result.value
}
