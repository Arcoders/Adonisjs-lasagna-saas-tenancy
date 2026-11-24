/**
 * The pairs of numbers that have to relate, in one table instead of one `if`.
 *
 * ## The shape this exists for
 *
 * A host declares a quantity. A package constant caps something that quantity has
 * to fit inside. Neither number is wrong on its own, and the deployment is broken
 * from the moment it boots: the crossing is a fixed property of the configuration,
 * not a property of any request, so the first request to reach the limit is paid
 * for and then refused. One of these pairs was already checked at boot, the review
 * hold's, and it was checked in one `if` with its arithmetic inline; the other two
 * were checked nowhere and dropped their value silently at runtime.
 *
 * ## Why a table and not three `if`s
 *
 * Because the defect is the ABSENCE of the check, and an absence is invisible in a
 * file of `if`s. `check-ai-bound-relations.mjs` requires every `AI_*_MAX_BYTES` and
 * `AI_*_MAX_CHARS` constant in the package to appear here or to carry an
 * `@bound-unrelated` annotation with a reason, so the next ceiling somebody adds is
 * either related to something by name or declared not to be. That is the whole
 * mechanism; the arithmetic below is ordinary.
 *
 * ## What the relations can and cannot promise
 *
 * A relation is NECESSARY and not sufficient, and the reason is measurable rather
 * than hedged. `bytesPerChar` covers multi-byte text, which is what a document
 * actually contains; it does not cover JSON escaping, and the cache entry escapes
 * the answer TWICE, once into `body` and once when the entry itself is serialized.
 * Measured on the real envelope shape: a plain ASCII character costs 1.01 bytes, a
 * three-byte character 3.01, a quote or a backslash 4.01, and a control character
 * 7.01, because `\u0001` becomes six characters in `body` and seven once `body`'s
 * own backslash is escaped again. So an answer of nothing but control characters
 * crosses a relation that passed at boot.
 *
 * That is why every site that drops a value for size EMITS, and why the emission is
 * half of this mechanism rather than garnish. Boot refuses the configuration that
 * is certain to fail; the guard event is what makes the one that merely can fail
 * visible. The alternative, a multiplier of eight, would make the package's own
 * default extraction bound unbootable against its own idempotency cap, which is a
 * worse answer than a necessary condition plus an event.
 */
import {
  AI_DERIVATION_TRACE_MAX_CHARS,
  AI_CACHE_ENVELOPE_BYTES_PER_CHAR,
  AI_CACHE_ENVELOPE_HEADROOM_BYTES,
  AI_HOLD_ENVELOPE_BYTES_PER_CHAR,
  AI_HOLD_ENVELOPE_HEADROOM_BYTES,
  AI_IDEMPOTENCY_MAX_BYTES,
  DEFAULT_AI_CHARS_PER_TOKEN,
  DEFAULT_MAX_CHUNK_CHARS,
  DEFAULT_RETRIEVAL_LIMIT,
  MAX_RETRIEVAL_LIMIT,
} from './constants.js'
import type { AiConfig } from './define_config.js'

/**
 * ## B2 (D10-I2) ADDED THREE KINDS AND THIS STAYS ONE TABLE
 *
 * The three rows below were all the same shape, a host-declared CHARACTER count against a package
 * BYTE ceiling, so the interface and the table were the same thing. B2 brings three relations that
 * are not that shape: two host knobs that must be ordered, a derived quantity that must cover what
 * another block's divisor implies, and a block that may not be set without another block being
 * present. They join this table rather than getting one of their own, and the reason is the
 * invariant one rail over: two peer tables offered as a free choice is R14's own root, which B1
 * exists to close, and this bundle should not ship the pattern it is closing.
 *
 * So `kind` discriminates, and the boot pass switches on it totally. A fourth kind is a compile
 * error at the pass rather than a row nobody evaluates, which is the failure mode a table of
 * optional callbacks has.
 */
/** How a host-declared quantity is measured against a package ceiling. */
export interface EnvelopeRelation {
  /** Which shape of relation this is, so the boot pass can be total over the table. */
  readonly kind: 'envelope'
  /** Stable id, used by the boot refusal and by the scan's census. */
  readonly id: string
  /** The `config.ai` path a host sets. Named for the refusal message, not resolved here. */
  readonly configured: string
  /** The package constant the quantity has to fit inside, by name, for the scan. */
  readonly ceiling: string
  /** That constant's value. */
  readonly ceilingBytes: number
  /** Bytes the envelope spends whatever the payload is. */
  readonly headroomBytes: number
  /**
   * Bytes one character of payload may cost.
   *
   * Covers multi-byte text and NOT escaping, which is what makes every relation
   * here necessary rather than sufficient. See the module docblock for the measured
   * figures and why a sufficient multiplier was refused.
   */
  readonly bytesPerChar: number
  /** What breaks, in the voice the boot refusal speaks in. */
  readonly why: string
}

/**
 * Two host-writable numbers that must be ordered, B2's.
 *
 * `retrieval.defaultLimit` and `retrieval.maxLimit` were validated independently, so
 * `{ maxLimit: 5 }` with `defaultLimit` unset booted against a resolved default of 8 and every
 * request that named no limit asked for more rows than the host's own cap allowed. The rail
 * corrected itself about this row and the correction is the reason it exists: it called the
 * ordering "for legibility rather than for safety" and that was wrong, because with
 * `defaultLimit <= maxLimit` refused on RESOLVED values the unclamped fallback branch cannot
 * exceed `maxLimit`. The boot relation is the safety mechanism and the clamp is belt and braces.
 */
export interface OrderingRelation {
  readonly kind: 'ordering'
  readonly id: string
  /** The two `config.ai` paths, lower first, named for the refusal. */
  readonly lower: string
  readonly upper: string
  /** Both resolved, which is the half that matters: a default is a value a host did not write. */
  readonly resolve: (config: BoundRelationInputs) => {
    readonly lower: number
    readonly upper: number
  }
  readonly why: string
}

/**
 * A quantity that must cover what another block's divisor implies, B2's and D5-I3's.
 *
 * **The divisor is `cost.charsPerTokenEstimate` and not `MAX_AI_CHARS_PER_TOKEN`, and that clause
 * is load-bearing rather than a detail.** The ceiling constant gives the smallest token count the
 * config space allows, so a host on `charsPerTokenEstimate: 2` would have the currency side
 * reading characters over 2 while the token side read characters over 4: D5-I3's own title,
 * violated by the boot check written to enforce it. It is also why this row sits in the post-block
 * pass: `assertEmbeddingConfig` and `assertCostConfig` run one after the other and neither
 * receives the other's block.
 */
export interface DerivationRelation {
  readonly kind: 'derivation'
  readonly id: string
  /** The field that has to be at least the derived figure. */
  readonly configured: string
  /** The inputs the figure is derived from, named for the refusal. */
  readonly from: readonly string[]
  readonly resolve: (config: BoundRelationInputs) => {
    readonly declared: number
    readonly implied: number
  }
  readonly why: string
}

/**
 * A block that cannot be set without another block being present, B2's.
 *
 * The weakest of the three and it stays so: a boot check plus a doctor check and no type.
 * `semanticCache.maxDistance` governs a similarity tier that only runs when `config.ai.embedding`
 * is present, so with the distance set and no embedding block the knob is validated, clamped,
 * stored and read by nothing, which is this domain's severest pattern. A future author can add a
 * fourth conditionally-consumed knob and this table will not know.
 */
export interface RequiresBlockRelation {
  readonly kind: 'requires-block'
  readonly id: string
  /** The field whose presence demands the other block. */
  readonly configured: string
  /** The block it demands. */
  readonly requires: string
  /** The acknowledgement that admits the inert posture instead, named rather than implied. */
  readonly acknowledgement: string
  readonly resolve: (config: BoundRelationInputs) => {
    readonly set: boolean
    readonly present: boolean
    readonly acknowledged: boolean
  }
  readonly why: string
}

/**
 * The slice of `config.ai` the relation pass reads, named rather than taking the whole block.
 *
 * B3's presence rule is what asked for this and it is the THIRD function it has made declare what
 * it reads, after `assertOneVisionDeclaration` and the three cross-field helpers: a function
 * annotated with the whole config reads as a validator of the root block owing a key walk that the
 * root's own validator already does. The rule is a nuisance exactly once per function and then it
 * is documentation, because this list IS what the three relations consult and nothing here can
 * quietly start reading a sixth field.
 */
export type BoundRelationInputs = Pick<
  AiConfig,
  'acknowledgeInertSimilarityTier' | 'cost' | 'embedding' | 'retrieval' | 'semanticCache'
>

/** Every shape of relation this package knows. A fourth is a compile error at the boot pass. */
export type DerivedBoundRelation =
  | EnvelopeRelation
  | OrderingRelation
  | DerivationRelation
  | RequiresBlockRelation

/**
 * How many characters of payload an envelope relation admits.
 *
 * The one derivation, so the advertised ceiling and the boot refusal are the same
 * number by construction rather than by two authors agreeing. `MAX_AI_MAX_EXTRACT_CHARS`
 * is this function applied to the cache relation.
 *
 * It takes an `EnvelopeRelation` and not the union, because the arithmetic is the envelope's and
 * giving it the union would mean either a cast at every call site or three fields on rows that
 * have no bytes at all.
 */
export function admittedChars(relation: EnvelopeRelation): number {
  return Math.floor((relation.ceilingBytes - relation.headroomBytes) / relation.bytesPerChar)
}

/** The relation an id names, or `undefined`. Total over the table by construction. */
export function relationById(id: string): DerivedBoundRelation | undefined {
  return AI_DERIVED_BOUND_RELATIONS.find((relation) => relation.id === id)
}

/** The envelope relation an id names, narrowed, for the three call sites that do the arithmetic. */
export function envelopeById(id: string): EnvelopeRelation | undefined {
  const relation = relationById(id)
  return relation?.kind === 'envelope' ? relation : undefined
}

/**
 * Every pair this package knows has to relate.
 *
 * Three rows, and the first two look alike on purpose while being different
 * numbers. A REVIEW HOLD and a CACHED ANSWER both put an extraction into the
 * idempotency store, and they carry different envelopes: a hold carries the answer
 * and a challenge, a cache entry carries the answer plus the operation MAC, the
 * settled token figures and a status. Reusing the hold's pair for the cache was the
 * first design's actual error, and the number it would have produced is the one
 * worth recording: `(262144 - 4096) / 3` is 86,016 against an advertised 262,144, so
 * the package's own documented maximum was unreachable and nothing said so.
 */
export const AI_DERIVED_BOUND_RELATIONS: readonly DerivedBoundRelation[] = [
  {
    kind: 'envelope',
    id: 'review-hold',
    configured: 'config.ai.extract.maxOutputChars',
    ceiling: 'AI_IDEMPOTENCY_MAX_BYTES',
    ceilingBytes: AI_IDEMPOTENCY_MAX_BYTES,
    headroomBytes: AI_HOLD_ENVELOPE_HEADROOM_BYTES,
    bytesPerChar: AI_HOLD_ENVELOPE_BYTES_PER_CHAR,
    why:
      'with review rules configured an answer has to fit the idempotency store to be held ' +
      'for a person, so an extraction at the limit is paid for and then refused with ' +
      'held_answer_too_large',
  },
  {
    kind: 'envelope',
    id: 'answer-cache',
    configured: 'config.ai.extract.maxOutputChars',
    ceiling: 'AI_IDEMPOTENCY_MAX_BYTES',
    ceilingBytes: AI_IDEMPOTENCY_MAX_BYTES,
    headroomBytes: AI_CACHE_ENVELOPE_HEADROOM_BYTES,
    bytesPerChar: AI_CACHE_ENVELOPE_BYTES_PER_CHAR,
    why:
      'a 200 answer is cached so an Idempotency-Key replays it, and an entry over the store ' +
      'cap is DROPPED, so the retry a client was told it could make pays for the whole ' +
      'extraction a second time',
  },
  {
    kind: 'envelope',
    id: 'derivation-trace',
    configured: 'config.ai.extract.schemas (its leaf count) and config.ai.extract.review',
    ceiling: 'AI_DERIVATION_TRACE_MAX_CHARS',
    ceilingBytes: AI_DERIVATION_TRACE_MAX_CHARS,
    // The trace holds no payload: every string in it is a host-authored path or rule
    // name, and the rest are bounded primitives. So the headroom is the structure and
    // the per-character cost is the JSON escaping of names, which is why this row's
    // own figure is computed from the compiled schema at boot rather than from a
    // configured character count. See `traceWorstCaseChars`.
    headroomBytes: 0,
    bytesPerChar: 1,
    why:
      'the derivation trace is what a person reads when they are asked why an answer shipped, ' +
      'and a trace over the cap is DISCARDED, so the one row that needed an explanation is the ' +
      'one with none',
  },
  {
    kind: 'ordering',
    id: 'retrieval-limits',
    lower: 'config.ai.retrieval.defaultLimit',
    upper: 'config.ai.retrieval.maxLimit',
    resolve: (config) => ({
      lower: config.retrieval?.defaultLimit ?? DEFAULT_RETRIEVAL_LIMIT,
      upper: config.retrieval?.maxLimit ?? MAX_RETRIEVAL_LIMIT,
    }),
    why:
      'a request that names no limit is served the resolved default, and a default above the cap ' +
      'is a scan the host forbade being run on every one of them. The boundary is `<=`, so ' +
      'defaultLimit === maxLimit boots: that is a host saying every request takes the cap',
  },
  {
    kind: 'derivation',
    id: 'embedding-token-hold',
    configured: 'config.ai.embedding.maxEmbeddingTokens',
    from: ['config.ai.embedding.maxChunkChars', 'config.ai.cost.charsPerTokenEstimate'],
    resolve: (config) => {
      const chars = config.embedding?.maxChunkChars ?? DEFAULT_MAX_CHUNK_CHARS
      const divisor = config.cost?.charsPerTokenEstimate ?? DEFAULT_AI_CHARS_PER_TOKEN
      return {
        declared: config.embedding?.maxEmbeddingTokens ?? embeddingTokensFor(chars, divisor),
        implied: embeddingTokensFor(chars, divisor),
      }
    },
    why:
      'the token reservation and the currency estimate are two halves of ONE reservation and they ' +
      'read the same bound and the same divisor. A token hold below what the character bound ' +
      'implies under-reserves, and because settle clamps to the reservation the excess stops ' +
      'being RECORDED rather than being refused, so the budget reads healthy while it is spent',
  },
  {
    kind: 'requires-block',
    id: 'semantic-cache-tier',
    configured: 'config.ai.semanticCache.maxDistance',
    requires: 'config.ai.embedding',
    acknowledgement: 'config.ai.acknowledgeInertSimilarityTier',
    resolve: (config) => ({
      set: config.semanticCache?.maxDistance !== undefined,
      present: config.embedding !== undefined,
      acknowledged: config.acknowledgeInertSimilarityTier === true,
    }),
    why:
      'the similarity tier only runs when there is an embedding backend to produce a vector, so a ' +
      'distance set without one is a number validated, clamped, stored and read by nothing, which ' +
      'is this domain’s severest pattern. The acknowledgement admits the inert posture on ' +
      'purpose, and the ai_semantic_cache doctor check keeps reporting it',
  },
]

/**
 * The token figure a character bound implies, which is the ONE derivation Q3 and B2 share.
 *
 * It is here rather than in the cost rail because the boot relation and the reserve site must not
 * be two implementations: the whole of D5-I3 is that the two halves of one reservation read the
 * same bound and the same divisor, and a second copy of this arithmetic is how they stop doing so.
 * `estimateEmbeddingTokens` in `cost/cost_gate.ts` is the reserve site's reader and calls this.
 */
export function embeddingTokensFor(chars: number, charsPerToken: number): number {
  return Math.ceil(chars / Math.max(1, charsPerToken))
}
