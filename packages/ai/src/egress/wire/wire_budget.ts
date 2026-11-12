import AIException from '../../runtime/ai_exception.js'
import { wireAccumulator, type WireAccumulator } from '../../runtime/wire_accumulator.js'

/**
 * The brand key. It is deliberately NOT exported, and that absence is the whole
 * mechanism: outside this module no object literal can name this property, so
 * {@link BudgetedByteSource} has no spelling a caller can write. A plain
 * `AsyncIterable<Uint8Array>` stops being assignable to the framer's parameter,
 * which is what makes `parseAnthropicStream(someGenerator)` a compile error
 * rather than an unbounded read nobody noticed.
 *
 * It is a REAL symbol and not a `declare const`. The first version of this module
 * declared it type-only, which compiles and typechecks and brands nothing: the
 * key has no runtime value, so the mint attached no property and
 * {@link budgetOf} would have answered `undefined` on every branded source in
 * production while every type read correctly. A brand that exists only in the
 * type system is exactly the R4 shape this bundle is named after.
 */
const WIRE_BUDGET: unique symbol = Symbol('ai.wire.budget')

/**
 * A byte stream read by code that OWNS its reader and cancels it on every exit.
 *
 * The brand carries the budget rather than being a bare marker, so a branded
 * source cannot exist without one, and the only producer is
 * {@link WireBudget.source}, reached in this package only through
 * `readProviderBody`. What the type therefore says is the half of W1 a scan
 * cannot say: whatever is reading these bytes took the reader, and will cancel
 * it, so an accumulator refusing its ceiling closes the socket instead of
 * abandoning it live.
 */
export type BudgetedByteSource = AsyncIterable<Uint8Array> & {
  readonly [WIRE_BUDGET]: WireMint
}

/**
 * What a budgeted source hands a parser: the mint, and nothing that reads bytes.
 *
 * It exists because of what the api-extractor golden said, and the reason is worth
 * keeping. `HttpAiProvider.parseBody` is `protected abstract` and W1 widened its
 * parameter to {@link BudgetedByteSource}, so that alias is reachable from a
 * published declaration and so is every type it names. With the brand carrying
 * {@link WireBudget} the chain demanded the CLASS be published, which would have
 * handed a host `new WireBudget().source(anything)` and with it the power to brand
 * an unowned stream. The brand's own claim is that the reader is owned and will be
 * cancelled, so publishing the mint would have published a way to make that claim
 * falsely.
 *
 * Splitting the interface off keeps the surface to names a host can spell and
 * nothing it can construct, which is the arrangement sol uses for `PlatformSession`.
 * `source` is the member that is NOT here, and that is the whole point: minting a
 * branded stream stays inside this module, reached only through `readProviderBody`.
 */
export interface WireMint {
  /** Mint an accumulator with a required ceiling. */
  accumulator(cap: number): WireAccumulator
  /** Mint the framer's bounded pending tail. */
  frameBuffer(cap: number): SseFrameBuffer
}

/**
 * The framer's pending tail: the part of a frame that arrived without its
 * terminating blank line yet.
 *
 * Its ceiling applies to what is PENDING and not to the response, and that
 * distinction is what makes it useful rather than a second copy of the
 * transport's bound. A 32 MB response of ordinary small frames passes, because
 * every frame leaves the buffer as soon as its boundary arrives, while a 2 MB
 * stream carrying no `\n\n` at all is refused, because nothing ever leaves. That
 * second case is the defect: the old framer held
 * `buffer = buffer + decoder.decode(chunk)` with no bound, and no caller could
 * see how large it had become.
 */
export interface SseFrameBuffer {
  /** Charge `chunk` and append it to the pending tail, or refuse over the ceiling. */
  append(chunk: string): void
  /** The next complete frame, consumed, or `undefined` while none is terminated. */
  takeFrame(): string | undefined
  /** The pending tail, consumed, for a trailing frame that arrived without its blank line. */
  flush(): string
  /** Characters currently pending, for a spec that asserts the buffer does not grow. */
  readonly pending: number
}

/**
 * One response's budget: the mint for everything that grows while reading it.
 *
 * ## IT IS A MINT AND A BRAND CARRIER, NOT A METER, AND THE DIFFERENCE IS DELIBERATE
 *
 * It counts no bytes. The bytes are counted once, by the transport, against the
 * `maxBytes` this package passes it, which `EGR-01` made a required field of
 * `SafeFetchOptions` and which fails with a `too-large` kind of its own. Counting
 * them again here would be a second number that can disagree with the one that
 * actually destroys the socket, and `constants.ts`'s own note on
 * `AI_PROVIDER_STREAM_MAX_BYTES` already says why a response total cannot replace
 * a per-accumulator cap: four megabytes of tool arguments and four megabytes of
 * prose are the same number to a total and different incidents to a reader.
 *
 * So this type owns the part the transport cannot see. It is the only producer of
 * a {@link WireAccumulator} and an {@link SseFrameBuffer}, both of which take
 * their ceiling at construction, and it is what a {@link BudgetedByteSource}
 * carries, so the framer and the two dialect parsers reach a mint without the
 * budget being threaded in beside the source as a second parameter the two could
 * disagree about.
 *
 * `05-egress.md`'s W1 asks for these ceilings as `DEFAULT_*` and `MAX_*` pairs
 * asserted through `assertBoundedInteger`, which is the shape of a host-tunable
 * value, and they are NOT tunable here. A pair would publish a config field whose
 * only reader is this module and whose upward direction turns the control off: a
 * host raising the ceiling is a host choosing to hold an unbounded response in
 * memory, which is the resolved-validated-documented-and-unenforced shape this
 * bundle is named after. The two dialect accumulators ride the existing
 * `MAX_TOOL_ARGS_CHARS`, which is already a clamped tunable with a reader, and
 * the other two ceilings are hard.
 *
 * ## FAIL POSTURE
 *
 * Fail-closed, every time, with `provider_wire_overflow`. Truncate-and-continue
 * would hand the tool loop half a JSON document, and `tool_input.ts` already
 * states the bound-before-parse posture for exactly that reason: a payload past
 * the ceiling is refused, never trimmed. A silently short body is a silently
 * wrong answer, which is worse than a typed refusal the gateway can render.
 */
export class WireBudget implements WireMint {
  /**
   * Mint an accumulator for this response.
   *
   * It delegates to `runtime/wire_accumulator.ts`, which is where the type lives
   * and which explains why: the tool loop needs one too, and `tools/` to `egress/`
   * is an edge `AI_MODULE_GRAPH` does not declare. What this method is for is that
   * the two dialect parsers reach a producer through the budget their source
   * carries rather than importing a factory and picking their own ceiling.
   */
  accumulator(cap: number): WireAccumulator {
    return wireAccumulator(cap)
  }

  /** The only producer of an {@link SseFrameBuffer}. */
  frameBuffer(cap: number): SseFrameBuffer {
    return new PendingFrames(cap)
  }

  /**
   * Brand a byte stream: the only way a {@link BudgetedByteSource} comes to exist.
   *
   * There is no cast here, which is worth a sentence because an assertion is what
   * this would normally take. The returned object is a literal the compiler checks
   * against the branded type in full, so a field added to that type reddens this
   * line instead of passing under an assertion that never checks the shape it
   * asserts. That hole is one sol measured in SCP-04 and closed the same way.
   */
  source(chunks: AsyncIterable<Uint8Array>): BudgetedByteSource {
    const iterate = (): AsyncIterator<Uint8Array> => chunks[Symbol.asyncIterator]()
    return { [Symbol.asyncIterator]: iterate, [WIRE_BUDGET]: this }
  }
}

/**
 * The budget a {@link BudgetedByteSource} carries.
 *
 * This is why the brand carries the budget instead of being a bare marker. The
 * framer and the two dialect parsers are separate modules and cannot name the
 * brand key, so without this they would each need the budget threaded in beside
 * the source, which is two parameters that can disagree. Reading is safe and
 * minting is not: nothing here produces a branded source, so a caller holding a
 * budget still cannot make one.
 */
export function budgetOf(source: BudgetedByteSource): WireMint {
  return source[WIRE_BUDGET]
}

/** The pending tail behind {@link SseFrameBuffer}. Not exported: the interface is the surface. */
class PendingFrames implements SseFrameBuffer {
  readonly #cap: number
  #text = ''

  constructor(cap: number) {
    if (!Number.isInteger(cap) || cap <= 0) {
      throw new AIException(
        'config_missing',
        `a wire frame buffer needs a positive integer ceiling, not ${String(cap)}`
      )
    }
    this.#cap = cap
  }

  append(chunk: string): void {
    if (this.#text.length + chunk.length > this.#cap) {
      throw new AIException(
        'provider_wire_overflow',
        `an unterminated provider frame exceeded its ${this.#cap} character ceiling`
      )
    }
    this.#text += chunk
  }

  takeFrame(): string | undefined {
    const boundary = this.#text.indexOf('\n\n')
    if (boundary === -1) return undefined
    const frame = this.#text.slice(0, boundary)
    this.#text = this.#text.slice(boundary + 2)
    return frame
  }

  flush(): string {
    const rest = this.#text
    this.#text = ''
    return rest
  }

  get pending(): number {
    return this.#text.length
  }
}
