import type { StreamFragment } from '../../src/config/ai_provider_contract.js'
import { WireBudget, type BudgetedByteSource } from '../../src/egress/wire/wire_budget.js'

/**
 * Build an async byte source from string chunks, so a test controls frame splitting.
 *
 * It returns a {@link BudgetedByteSource} because that is what the dialect parsers
 * accept after W1, and minting it HERE rather than at each call site is deliberate:
 * every spec that feeds a parser should feed it a budgeted stream, since that is
 * the only thing production can hand it. A test that wants an unbudgeted stream is
 * a test asserting the compile error, which belongs in the gate rather than in a
 * spec that would simply not build.
 *
 * The ceilings the budget mints are the production ones, so a spec that overruns
 * one sees the refusal a deployment would see. {@link smallBudgetSource} is for a
 * test that wants to reach a ceiling without allocating megabytes.
 */
export function byteSource(...chunks: string[]): BudgetedByteSource {
  return new WireBudget().source(encodeChunks(chunks))
}

/**
 * The same thing wrapped in a caller-supplied budget, for a spec that asserts a
 * ceiling fires.
 *
 * Handing the budget in rather than taking a number keeps the mint in one place: a
 * spec builds the budget, mints the accumulator it wants to watch, and feeds the
 * same budget to the parser, so what the parser bounds and what the spec reads are
 * the same object.
 */
export function budgetedSource(budget: WireBudget, ...chunks: string[]): BudgetedByteSource {
  return budget.source(encodeChunks(chunks))
}

function encodeChunks(chunks: readonly string[]): AsyncIterable<Uint8Array> {
  const encoder = new TextEncoder()
  return (async function* () {
    for (const chunk of chunks) yield encoder.encode(chunk)
  })()
}

/** Drain a fragment stream into an array. */
export async function collect(iter: AsyncIterable<StreamFragment>): Promise<StreamFragment[]> {
  const out: StreamFragment[] = []
  for await (const fragment of iter) out.push(fragment)
  return out
}
