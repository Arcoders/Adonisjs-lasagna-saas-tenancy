/**
 * Run `fn` over `items` with at most `limit` in flight, preserving RESULT ORDER
 * (result[i] is fn(items[i])). A fixed pool of `min(limit, items.length)` workers
 * pulls from one shared iterator, so the slowest item never blocks a free worker from
 * starting the next one. `limit` is floored at 1.
 *
 * THE ITERATOR IS WHAT MAKES THE BOUND A TYPE. The pool used to hold a cursor and read
 * `items[cursor]`, which `noUncheckedIndexedAccess` types as `T | undefined` and which the
 * frozen body asserted away with a `!`. A bounds check would have been worse than the
 * assertion rather than better, because `T` may itself include `undefined` and a worker that
 * skipped such an item would drop work silently. `entries()` carries the index with the item
 * and ends on its own, so the bound is the iterator's and nothing has to be asserted or
 * checked: `next()` is synchronous, so interleaved workers each get a distinct entry.
 *
 * Failure isolation is the CALLER's contract: this never rejects on a per-item
 * error, so a caller that wants one item's failure not to abort the batch catches
 * inside `fn` and returns an outcome. An `fn` that throws rejects the whole batch
 * (the worker's promise rejects and `Promise.all` surfaces it), which is the right
 * default for a caller that has NOT opted into isolation.
 */
export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length)
  const poolSize = Math.max(1, Math.min(Math.floor(limit), items.length))
  const pending = items.entries()

  // The pull is `next()` and not `for...of` ON PURPOSE. A `for...of` whose body throws calls
  // `return()` on the iterator, which closes it for every other worker, so a failing item would
  // stop the pool: the frozen cursor let the siblings run to exhaustion while `Promise.all`
  // rejected, and the Failure isolation paragraph above is written over that. This loop never
  // closes the iterator, so that behaviour is unchanged.
  const worker = async (): Promise<void> => {
    for (let next = pending.next(); next.done !== true; next = pending.next()) {
      const [index, item] = next.value
      results[index] = await fn(item, index)
    }
  }

  await Promise.all(Array.from({ length: poolSize }, () => worker()))
  return results
}
