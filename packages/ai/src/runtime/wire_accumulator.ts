import AIException from './ai_exception.js'

/**
 * A string that grows across wire chunks, with a ceiling it was built with.
 *
 * Published as an interface with no implementation exported, which is the
 * arrangement sol already uses for `PlatformSession` and `ActiveTenantScope`:
 * outside this module the name resolves to nothing constructible, so
 * {@link wireAccumulator} is the only producer and an accumulator with no ceiling
 * has no spelling.
 *
 * It has no `+`, no `+=` and no `concat`, and that is the point rather than an
 * omission. A field typed as this interface turns `block.args += delta` into a
 * type error on the exact line of the defect, which is what `npm run gate -- ai`
 * reddens on. `value` is a read, never a handle to grow.
 *
 * ## WHY IT LIVES IN `runtime/` AND NOT BESIDE THE WIRE BUDGET
 *
 * `05-egress.md`'s W1 puts this type in `providers/wire/wire_budget.ts`, and the
 * first version of this change did. The module layering ratchet refused it: the
 * fourth of W1's five accumulators is the tool loop's per-round answer text, in
 * `tools/`, and `AI_MODULE_GRAPH` declares no `tools` to `egress` edge. The spec
 * offers two ways out, move the code or declare the edge, and the edge is the
 * wrong one of the two: a bounded string is a leaf primitive like everything else
 * in this module, and `tools/` reaching into `egress/wire/` for a generic
 * container would be the tool loop importing the transport's internals to hold a
 * string. The name keeps W1's spelling because all four of its users accumulate
 * provider wire output; what moved is the module.
 */
export interface WireAccumulator {
  /** Charge `chunk` and append it, or refuse over the ceiling. */
  append(chunk: string): void
  /** What has been appended so far. A read: nothing here hands back a growable string. */
  readonly value: string
  /** Characters appended so far, for a spec that asserts peak accumulation under the cap. */
  readonly length: number
}

/**
 * The only producer of a {@link WireAccumulator}, so the cap is an argument rather
 * than a check somebody has to remember to write.
 *
 * `WireBudget.accumulator` delegates here, so the dialect parsers still mint from
 * the budget their source carries and nothing in `egress/` has to know this module
 * exists twice over.
 */
export function wireAccumulator(cap: number): WireAccumulator {
  return new BoundedString(cap)
}

/** The bounded string behind {@link WireAccumulator}. Not exported: the interface is the surface. */
class BoundedString implements WireAccumulator {
  readonly #cap: number
  #text = ''

  constructor(cap: number) {
    if (!Number.isInteger(cap) || cap <= 0) {
      throw new AIException(
        'config_missing',
        `a wire accumulator needs a positive integer ceiling, not ${String(cap)}`
      )
    }
    this.#cap = cap
  }

  append(chunk: string): void {
    // The check precedes the grow, which is the whole difference from the `+=` this
    // replaces: over the ceiling nothing is allocated and nothing is kept.
    if (this.#text.length + chunk.length > this.#cap) {
      throw new AIException(
        'provider_wire_overflow',
        `a provider accumulator exceeded its ${this.#cap} character ceiling`
      )
    }
    this.#text += chunk
  }

  get value(): string {
    return this.#text
  }

  get length(): number {
    return this.#text.length
  }
}
