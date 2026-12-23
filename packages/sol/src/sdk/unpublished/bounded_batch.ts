/**
 * Pure, dependency-free bounded-concurrency batching. The branchy core behind
 * {@link mapTenants}: slice work into width-sized batches, run each batch
 * concurrently, and partition outcomes into results vs errors. Knows nothing about
 * tenancy or I/O, so every branch is unit-testable without a booted app.
 */

export interface BoundedBatchOptions<I> {
  /** Peak in-flight workers. Clamped to >= 1. `Infinity` runs everything at once. */
  concurrency: number
  /**
   * `true` (default at the caller): an item that throws is collected into `errors`
   * and the batch continues. `false`: the first error rejects the whole call,
   * but only after the in-flight slice has fully settled (no dangling rejections).
   */
  continueOnError: boolean
  /**
   * Stable key for an item, carried on both results and errors for correlation.
   *
   * Read once per item and BEFORE any worker runs. An item it throws for cannot be named, so neither
   * its result nor its error could be told apart from another item's, and the whole call is refused
   * with nothing done.
   */
  keyOf: (item: I) => string
}

export interface BoundedBatchResult<O> {
  results: Array<{ key: string; value: O }>
  errors: Array<{ key: string; error: Error }>
}

/** One item's key, or a refusal that says which item had none. */
function keyFor<I>(item: I, index: number, keyOf: (item: I) => string): string {
  try {
    return keyOf(item)
  } catch (error) {
    throw new Error(
      `The item at index ${index} has no key, so nothing in this batch was run: ` +
        `${error instanceof Error ? error.message : String(error)}`,
      { cause: error }
    )
  }
}

export async function boundedBatch<I, O>(
  items: I[],
  worker: (item: I) => Promise<O>,
  opts: BoundedBatchOptions<I>
): Promise<BoundedBatchResult<O>> {
  const width = Math.max(1, Math.floor(opts.concurrency) || 1)
  const results: Array<{ key: string; value: O }> = []
  const errors: Array<{ key: string; error: Error }> = []

  // EVERY KEY FIRST. The mapper used to read `keyOf` outside its own `try`, so a throwing key
  // rejected it and landed in a branch whose comment called itself unreachable, which filed the
  // failure under the literal key `unknown`: a value a real `keyOf` may also return. Reading them all
  // here leaves the mapper with nothing outside its `try`, so it cannot reject and the branch is gone.
  const keyed = items.map((item, index) => ({ item, key: keyFor(item, index, opts.keyOf) }))

  for (let i = 0; i < keyed.length; i += width) {
    const slice = keyed.slice(i, i + width)
    // The mapper catches, so `all` waits for the whole slice exactly as `allSettled` would. That is
    // what guarantees no worker is still in flight, and no rejection dangles, when we throw below.
    const settled = await Promise.all(
      slice.map(async ({ item, key }) => {
        try {
          // `await` normalizes a synchronous throw in `worker` into a rejection too.
          const value = await worker(item)
          return { key, value, ok: true as const }
        } catch (error) {
          return { key, error: error as Error, ok: false as const }
        }
      })
    )

    for (const r of settled) {
      if (r.ok) {
        results.push({ key: r.key, value: r.value })
      } else {
        if (!opts.continueOnError) throw r.error
        errors.push({ key: r.key, error: r.error })
      }
    }
  }

  return { results, errors }
}
