/**
 * CTR-05 as `12-contracts.md` states it, and nothing more.
 *
 * "Sol publishes `RunExtension` as the only type a host seam declared in sol is written with, and
 * the body it takes is `(run: ExtensionRun) => Promise<ExtensionResult<T>>`. `ExtensionRun` carries
 * the deadline's `AbortSignal` and is the only producer of `ExtensionResult<T>`, which the body must
 * return."
 *
 * Mechanism, per the block: "the catalogue's third construct, a branded type with a private
 * constructor, married to its fourth, a result object. `ExtensionRun` is minted only by sol's
 * invoker and `ExtensionResult<T>` only by `run.complete(value)`."
 *
 * The brand keys are module-private `unique symbol`s, so no module outside this one can spell the
 * property that makes a value an `ExtensionResult`, and the constructor is private, so no module
 * outside this one can construct an `ExtensionRun`. The mint is captured by a static block into a
 * module-level binding the invoker alone closes over. Options mirror the subset core's
 * `ExecuteExtensionOptions` carries that a seam field actually names (label, timeoutMs, signal).
 */

const RESULT_BRAND: unique symbol = Symbol('sol.ExtensionResult')

export interface ExtensionResult<T> {
  readonly [RESULT_BRAND]: true
  readonly value: T
}

let mint!: (signal: AbortSignal, label: string) => ExtensionRun

export class ExtensionRun {
  readonly signal: AbortSignal
  readonly label: string

  private constructor(signal: AbortSignal, label: string) {
    this.signal = signal
    this.label = label
  }

  static {
    mint = (signal, label) => new ExtensionRun(signal, label)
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

/** The one published spelling of the seam. */
export type RunExtension = <T>(body: ExtensionBody<T>, options: RunOptions) => Promise<T>

/** Sol's invoker. Deadline and abort plumbing elided: the probe is about the types at the seam. */
export async function runExtension<T>(body: ExtensionBody<T>, options: RunOptions): Promise<T> {
  const controller = new AbortController()
  const run = mint(controller.signal, options.label)
  const result = await body(run)
  return result.value
}

/** The invoker is exactly the published spelling. */
export const runExtensionAsPublished: RunExtension = runExtension
