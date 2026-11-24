import {
  AI_SEMANTIC_CACHE_SHARED_PRINCIPAL,
  AI_SEMANTIC_PROBE_MAX_CHARS,
  DEFAULT_AI_SEMANTIC_CACHE_TTL_MS,
  DEFAULT_AI_SEMANTIC_INDEX_ENTRIES,
} from '../config/constants.js'
import type { AiSemanticCacheConfig } from '../config/define_config.js'
import { semanticScope } from '../async/idempotency.js'
import type {
  AiIdempotencyScope,
  AiSemanticIndexEntry,
  CachedSseResponse,
} from '../async/idempotency.js'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'

/**
 * The semantic cache: one answer, served to a second person who asked the same thing.
 *
 * It is the only feature in this package that can hand a paying customer an answer
 * that was never computed for them, so the whole module is organised around the one
 * question that decides whether that is safe: CAN THE ANSWER DIFFER BETWEEN TWO
 * CALLERS WHO SENT IDENTICAL BYTES? If it can, the request is not shareable, and no
 * amount of digest agreement makes it so.
 *
 * That is a sharper question than "is the field in the cache key", and the difference
 * is exactly where this would go wrong if it were built the obvious way. `retrieve` IS
 * bound into the operation MAC, so two requests carrying the same query produce the
 * same address; but the MAC binds the ASK and deliberately not the resolved document
 * ACL, which `RetrievalScope` computes per user AFTER the lookup. Two colleagues can
 * send byte-identical retrieval requests and be entitled to different documents.
 * Sharing on digest agreement alone would hand one of them the other's documents, and
 * every part of that failure is silent: same bytes in, a plausible answer out, no
 * error, no metric, nothing for a reviewer to notice.
 *
 * So eligibility is a decision about PROVENANCE, not about hashing, and it is total
 * over the request rather than a list of exclusions somebody remembers to extend.
 * `tests/@architecture/contracts/ai_semantic_cache_sharing_total.spec.ts` asserts that
 * every field of the parsed chat body is classified here as either principal-invariant
 * (with a written reason why the answer cannot vary by caller) or principal-varying
 * (which disqualifies the request), so the next body field cannot widen the cache by
 * being forgotten. That is the same shape as the operation-descriptor totality guard,
 * pointed at a different question.
 */

/**
 * Why a request is not eligible for the shared cache. Codes, never messages: this
 * rides a metric label, and a label carrying a reason in prose is one content leak
 * away from a sentence with a document in it.
 *
 * Open toward the host on purpose (see plan §5D): a caller matching on these should
 * treat an unknown value as "not shared", which is the safe reading of every future
 * member.
 */
export type SemanticCacheRefusal =
  /** The host has not configured `config.ai.semanticCache`, or set `enabled: false`. */
  | 'disabled'
  /** A retrieval ask: the document ACL resolves per user AFTER the lookup, so the answer is not a function of the bytes. */
  | 'retrieval_ask'
  /** A session: conversation memory replays prior turns that the MAC does not carry and that belong to one caller. */
  | 'session_bound'
  /** A tool loop: the registry resolves per caller and a tool acts under the caller's own authority. */
  | 'tool_loop'
  /** A confirming request: already never cacheable at all, because replaying the challenge frame is a livelock. */
  | 'tool_confirmation'
  /** No resolvable principal. Nothing is refused ON their behalf, but an unauthenticated caller must not populate a shared store either. */
  | 'no_principal'
  | (string & {})

/** Whether one request may read from, and write to, the shared cache. */
export type SemanticCacheDecision =
  | { readonly shareable: true }
  | { readonly shareable: false; readonly reason: SemanticCacheRefusal }

/**
 * Everything about a request that decides shareability.
 *
 * Named options rather than positional, and every field REQUIRED with no default, so
 * the compiler names every construction site the day a new one is added. A default
 * here would be a request quietly admitted to the shared cache because somebody did
 * not think about it, which is the precise failure this module exists to prevent.
 */
export interface SemanticCacheInput {
  /** `config.ai.semanticCache`, absent when the host never configured one. */
  readonly config: AiSemanticCacheConfig | undefined
  /** The resolved principal, or null when the request has none. */
  readonly principal: string | null
  /** `body.sessionId`. */
  readonly sessionId: string | null | undefined
  /** Whether the body carried a `retrieve` block. */
  readonly hasRetrieval: boolean
  /**
   * Whether this request COULD become a tool loop: the executor is wired and the host
   * configured `config.ai.tools`.
   *
   * Deliberately the coarse fact rather than the precise one. Whether a tool is
   * actually advertised is only known after `resolveToolRegistry`, which resolves the
   * registry PER CALLER and therefore costs a call; running it before the cheapest
   * possible cache lookup would invert the point of having a cache. So a deployment
   * that configured tools at all gets no answer sharing on chat, which over-refuses
   * and is the direction to over-refuse in: the precise version would have to be
   * computed on the one path where being wrong means serving a caller an answer shaped
   * by a tool registry that is not theirs.
   */
  readonly mayUseTools: boolean
  /** Whether the client presented an `X-Ai-Tool-Confirmation` token. */
  readonly hasToolConfirmation: boolean
}

/**
 * Decide whether one request may share an answer with the rest of its tenant.
 *
 * Ordered cheapest-first, and the order is also the order of certainty: a disabled
 * feature is not a judgement about the request at all, and the four request-shaped
 * refusals are each a single fact rather than a combination, so the reason a caller
 * reads is the reason that actually applied.
 */
export function decideSemanticCacheSharing(input: SemanticCacheInput): SemanticCacheDecision {
  if (input.config === undefined || input.config.enabled !== true) {
    return { shareable: false, reason: 'disabled' }
  }
  // An unauthenticated caller gets no idempotency at all for the same reason (a
  // cached response must never be shareable across unknown callers), and populating
  // a store that IS shared on their behalf would be strictly worse.
  if (input.principal === null) return { shareable: false, reason: 'no_principal' }
  if (input.hasToolConfirmation) return { shareable: false, reason: 'tool_confirmation' }
  if (input.hasRetrieval) return { shareable: false, reason: 'retrieval_ask' }
  if (input.sessionId !== null && input.sessionId !== undefined) {
    return { shareable: false, reason: 'session_bound' }
  }
  if (input.mayUseTools) return { shareable: false, reason: 'tool_loop' }
  return { shareable: true }
}

/**
 * R3 (D13-I3). The one value that decides which tier owns this request's verdict.
 *
 * ## WHAT IT REPLACES AND WHY SEVEN LOCALS WERE ONE BUG
 *
 * The controller held `sharing`, `opMac`, `sharedScope`, `similarityCeiling`, `askText`,
 * `probeBucket` and `willTrySimilarity`, and the similarity tier's eligibility was re-derived
 * from four of them at the call site four hundred lines below where `willTrySimilarity` was
 * computed. The two derivations DISAGREED: `willTrySimilarity` read the retrieval service and the
 * call-site gate did not, so with a distance ceiling configured and no embedding backend wired the
 * exact tier reported a miss here and the similarity method reported one on its way out. Two
 * misses per shareable request, against the partition invariant stated where `willTrySimilarity`
 * is computed, and the method's own docblock called its missing-service arm unreachable "while
 * `willTrySimilarity` gates the call site on the same fact" while that fact was never the one
 * being gated. B2 corrected the fourth clause; R3 deletes the possibility of a fourth clause.
 *
 * ## THE BRAND, AND WHAT IT BUYS THAT A PLAIN UNION DOES NOT
 *
 * The symbol is NOT exported, so `{ kind: 'exact' }` written at a call site is not a
 * `SemanticCachePlan` and cannot be handed to `#nearReplay` or to
 * {@link reportSemanticCacheOutcome}. That is the half that makes "one module decides" a type
 * rather than a convention: a second decision cannot be assembled anywhere, because the shape has
 * no spelling outside this module.
 *
 * ## THE `retrieval` SEAM IS NON-OPTIONAL ON THE SIMILARITY ARM, WHICH IS THE REPAIR
 *
 * `exact+similarity` carries the embedding seam as a required member, so the similarity method's
 * `retrieval === undefined` branch is DELETED BY THE COMPILER rather than guarded. That branch was
 * the one reporting the second miss, and the reason it existed was that the method could not trust
 * a caller's condition to stay total. It no longer has to: the condition is the discriminant.
 *
 * ## THE BRAND IS A TYPE AND NEVER A RUNTIME KEY, WHICH THIS RAIL PAID FOR ONCE
 *
 * The first mint was `{ [SEMANTIC_CACHE_PLAN]: 'plan', kind: 'off', ... }`. `declare const` gives
 * no runtime value, so that TYPECHECKS and throws a `ReferenceError` on the first request: 126
 * cases went red where the typecheck was clean. D11 landed the identical defect and recorded the
 * house idiom, which is what this uses: the shape has no brand member at all and {@link mint} is
 * the single cast, held by `check-ai-companion-brands.mjs` rule 1 rather than by reading.
 */
declare const SEMANTIC_CACHE_PLAN: unique symbol

/** The embedding dial the similarity tier needs, and nothing else of the retrieval service. */
export interface SemanticCacheRetrievalSeam {
  readonly embedQuery: (
    tenant: TenantModelContract,
    request: { readonly query: string },
    signal: AbortSignal
  ) => Promise<{
    readonly vector: readonly number[]
    readonly model: string
    readonly tokens: number
  }>
}

/** Everything the exact tier needs, carried by both arms that have one. */
interface SemanticCacheExactPlan {
  /** The address a shared entry is read from and written to. */
  readonly sharedScope: AiIdempotencyScope
  /** The operation MAC of the ask: the address itself. */
  readonly opMac: string
}

/**
 * Which tier owns this request's verdict, and everything that tier needs to run.
 *
 * `off` carries the reason the exact tier did not apply, which is what keeps a request that is not
 * eligible out of the denominator rather than counted as a miss.
 */
type SemanticCachePlanMember =
  | { readonly kind: 'off'; readonly reason: SemanticCacheRefusal }
  | ({ readonly kind: 'exact' } & SemanticCacheExactPlan)
  | ({
      readonly kind: 'exact+similarity'
      /** The text that gets compared, never null: a request too long to read is `exact`. */
      readonly askText: string
      /** The operation MAC over the same descriptor with the messages taken out. */
      readonly bucket: string
      /** The host's distance ceiling. Never null on this arm. */
      readonly ceiling: number
      /** The dial. Required, which is what deletes the method's unreachable arm. */
      readonly retrieval: SemanticCacheRetrievalSeam
    } & SemanticCacheExactPlan)

export type SemanticCachePlan = {
  readonly [SEMANTIC_CACHE_PLAN]: 'plan'
} & SemanticCachePlanMember

/**
 * A plan that HAS an outcome to report, which is every arm but `off`.
 *
 * It exists so {@link reportSemanticCacheOutcome} needs no runtime test for ineligibility. A
 * request that was never eligible is not in the population the three series partition, and the
 * first version of the reporter held that with an `if (plan.kind === 'off') return`, which is an
 * arm no caller can reach: `off` carries no shared scope, so neither tier runs. An unreachable arm
 * in the code written to delete unreachable arms is this rail's own subject, so the exclusion is a
 * type and the arm is gone.
 */
export type ReportableSemanticCachePlan = { readonly [SEMANTIC_CACHE_PLAN]: 'plan' } & Exclude<
  SemanticCachePlanMember,
  { readonly kind: 'off' }
>

/**
 * The one cast, and the reason it is a cast rather than a property.
 *
 * `declare const` declares a type and produces no value, so writing the symbol as a runtime key is
 * a `ReferenceError` on the first request behind a clean typecheck. This rail landed that defect
 * and 126 cases said so. The brand is therefore purely nominal and this is the single site that
 * asserts it; `check-ai-companion-brands.mjs` rule 1 refuses the same cast anywhere else.
 */
function mint(plan: SemanticCachePlanMember): SemanticCachePlan {
  return plan as SemanticCachePlan
}

/** What happened to one eligible request, as a value rather than as a metric call. */
export type SemanticCacheOutcome = 'hit' | 'near_hit' | 'miss'

/**
 * Everything the plan is a function of.
 *
 * BOTH MACS ARE THUNKS AND NEITHER IS A VALUE, which preserves the property the shipped code had
 * and the reason it had it: each is an `operationMac` call, and a request that is neither
 * idempotent nor shareable must pay for neither. Passing computed values would charge every
 * request for a tier most of them are not eligible for.
 *
 * It also deletes an arm rather than adding one. Written with `opMac: string | null` the mint
 * needs a member for "shareable but nothing addressed it", which no caller can produce, because
 * the shipped controller computes the MAC exactly when `scope || sharing.shareable`. An
 * unreachable arm in the value that exists to delete an unreachable arm is the failure this rail
 * is about, one level in. The caller memoises the thunk so its own idempotency scope and this
 * plan read ONE MAC, which is the half that matters: two producers of one address is the same
 * defect wearing different clothes.
 */
export interface SemanticCachePlanInput extends SemanticCacheInput {
  readonly tenantId: string
  /** The operation MAC of the ask: the shared entry's own address. Computed if shareable. */
  readonly mac: () => string
  /** The messages the similarity probe is rendered from. */
  readonly messages: readonly { readonly role: string; readonly content: string }[]
  /** The bucket MAC, computed only on the arm that carries one. */
  readonly bucket: () => string
  /** The embedding seam, absent when the host wired no retrieval service. */
  readonly retrieval: SemanticCacheRetrievalSeam | undefined
}

/**
 * The sole mint. Every arm is reached by one pass over the facts, in the order of certainty.
 *
 * THE SIMILARITY TIER'S FOUR PRECONDITIONS ARE TESTED HERE AND NOWHERE ELSE, which is the whole
 * invariant: a ceiling the host configured, a probe text short enough to embed, a shared scope to
 * file the question under, and a retrieval service to dial. Any one of them absent lands on
 * `exact`, so the exact tier owns the verdict and reports it once.
 */
export function planSemanticCache(input: SemanticCachePlanInput): SemanticCachePlan {
  const sharing = decideSemanticCacheSharing(input)
  if (!sharing.shareable) return mint({ kind: 'off', reason: sharing.reason })
  const opMac = input.mac()
  const exact = {
    sharedScope: semanticCacheScope({ tenantId: input.tenantId, operationMac: opMac }),
    opMac,
  } as const
  const ceiling = semanticSimilarityCeiling(input.config)
  if (ceiling === null) return mint({ kind: 'exact', ...exact })
  const askText = semanticProbeText(input.messages)
  if (askText === null) return mint({ kind: 'exact', ...exact })
  // The clause the shipped call site did not test, four hundred lines from where the invariant
  // was stated. It is the discriminant now, so the similarity method has no arm for its absence.
  if (input.retrieval === undefined) return mint({ kind: 'exact', ...exact })
  return mint({
    kind: 'exact+similarity',
    ...exact,
    askText,
    bucket: input.bucket(),
    ceiling,
    retrieval: input.retrieval,
  })
}

/**
 * The scope a shared entry is filed under: the tenant, the fixed shared principal, and
 * the operation MAC as the address.
 *
 * `headerKey` carries the MAC rather than a client-chosen name, which is what makes
 * this cache addressed by the QUESTION. It also makes the stored entry's own MAC check
 * a tautology, and that is left in place deliberately: it costs nothing and it is the
 * check that would catch a future caller building this scope from something else.
 *
 * `sessionId` is null and not merely absent, because a session disqualifies the
 * request entirely (see {@link decideSemanticCacheSharing}); there is no shareable
 * request with a session for it to distinguish.
 */
export function semanticCacheScope(options: {
  readonly tenantId: string
  readonly operationMac: string
}): AiIdempotencyScope {
  // N4. The literal becomes the mint, and this wrapper keeps what it always owned: the choice of
  // the shared principal, and the proof that the request was principal-invariant before an entry
  // was written or read. The mint is the carrier and nothing more.
  return semanticScope({
    tenantId: options.tenantId,
    principal: AI_SEMANTIC_CACHE_SHARED_PRINCIPAL,
    operationMac: options.operationMac,
  })
}

/**
 * The shareable projection of a completed response: the answer, with every per-caller
 * artifact removed.
 *
 * This exists because of a leak that the sharing decision alone does NOT prevent, and
 * that is worth stating plainly because it is subtle. A shareable request carries no
 * `sessionId` by definition, and conversation memory mints a NEW session for exactly
 * those requests, handing the token back on `X-Ai-Session`. The token is stored in the
 * cached entry so a client whose turn-1 connection dropped can still learn its session
 * on retry, which is correct for a caller replaying their OWN entry. Shared, it is a
 * capability: the second caller would receive the first caller's conversation token and
 * could read and append to their history. Refusing the request instead would have been
 * the wrong fix, because it would disable the cache for every deployment with memory
 * enabled, which is most of them.
 *
 * So the entry is projected rather than the request refused, and the projection is
 * TOTAL rather than a line that strips the one field somebody remembered:
 * `tests/@architecture/contracts/ai_semantic_cache_sharing_total.spec.ts` asserts every
 * field of the cached response is classified as shareable or stripped. A field added to
 * the envelope later cannot ride into the shared copy by being overlooked, which is
 * precisely how this one nearly did.
 */
export function shareableEntry(entry: CachedSseResponse): CachedSseResponse {
  // Named destructuring rather than a delete or a spread-and-overwrite, so a field
  // that is added to the envelope has to be routed here explicitly to reach `rest`.
  const { sessionToken: _perCallerSessionToken, ...rest } = entry
  return rest
}

/**
 * How many questions the tenant's index remembers. Resolved here for the same reason
 * the TTL is: one place decides what the host asked for, and the validator has already
 * bounded it.
 */
export function resolveSemanticIndexEntries(config: AiSemanticCacheConfig | undefined): number {
  return config?.maxIndexEntries ?? DEFAULT_AI_SEMANTIC_INDEX_ENTRIES
}

/**
 * Whether the SIMILARITY tier runs at all, and it is the presence of the host's
 * distance ceiling that decides.
 *
 * There is no default ceiling and there will not be one. A default here would be this
 * package guessing how far apart two questions can be worded and still deserve one
 * answer, which depends entirely on the embedding model the host chose and on what
 * their product does when it is wrong. Every other tier in this satellite refuses to
 * guess on cheaper questions than that one.
 *
 * So the exact tier and the similarity tier are separately opted into: a host that
 * enables the cache and names no ceiling gets answer sharing for identical asks and
 * nothing else, which is the conservative half of the feature and a perfectly sensible
 * place to stop.
 */
export function semanticSimilarityCeiling(
  config: AiSemanticCacheConfig | undefined
): number | null {
  if (config === undefined || config.enabled !== true) return null
  return config.maxDistance ?? null
}

/**
 * Encode one query vector for storage.
 *
 * Float32 rather than the JSON numbers the vector arrives as, because the ring is read
 * in full on every miss and a serialized double costs about three times what the
 * coordinate is worth. The precision lost is far below anything a distance ceiling can
 * distinguish: single precision carries about seven significant digits, and an
 * embedding coordinate is a number a model produced to two or three.
 *
 * Little-endian explicitly, never the platform's order. The bytes are written by one
 * process and read by another, and `Buffer` would happily hand a big-endian host the
 * coordinates of a completely different vector with no error anywhere.
 */
export function encodeQueryVector(vector: readonly number[]): string {
  const buffer = Buffer.allocUnsafe(vector.length * 4)
  for (const [index, value] of vector.entries()) buffer.writeFloatLE(value, index * 4)
  return buffer.toString('base64')
}

/**
 * Decode a stored vector, or refuse it.
 *
 * Null rather than a throw or a partial vector: this reads a value another process
 * wrote, and the only safe reading of anything unexpected is that there is no entry
 * here. A length that is not a whole number of floats is the shape of a truncated
 * write, and half a vector has a perfectly computable distance to anything.
 */
export function decodeQueryVector(encoded: string): Float32Array | null {
  const buffer = Buffer.from(encoded, 'base64')
  if (buffer.length === 0 || buffer.length % 4 !== 0) return null
  const out = new Float32Array(buffer.length / 4)
  for (let index = 0; index < out.length; index += 1) out[index] = buffer.readFloatLE(index * 4)
  return out
}

/**
 * Cosine distance between two vectors: `1 - cos(theta)`, in [0, 2], lower is closer.
 *
 * The same quantity `/ai/retrieve` already reports for a match, and deliberately the
 * same one. An operator calibrating a ceiling has exactly one source of real numbers
 * for their corpus and their embedding model, which is the distances that endpoint
 * hands back, and a cache that scored on some other scale would make those numbers
 * worthless for the one decision they are needed for.
 *
 * Returns null when the answer would not mean anything: mismatched lengths (two models,
 * or a truncated read) and a zero-magnitude vector, where the angle is undefined rather
 * than large. Null is not "far away"; it is "do not compare these", and the caller
 * treats it as an entry that is not there.
 */
export function cosineDistance(a: Float32Array, b: Float32Array): number | null {
  if (a.length !== b.length || a.length === 0) return null
  let dot = 0
  let normA = 0
  let normB = 0
  for (const [index, left] of a.entries()) {
    const right = b[index] ?? 0
    dot += left * right
    normA += left * left
    normB += right * right
  }
  if (normA === 0 || normB === 0) return null
  const distance = 1 - dot / (Math.sqrt(normA) * Math.sqrt(normB))
  if (!Number.isFinite(distance)) return null
  // Floating point puts identical vectors a hair either side of zero; the interval is
  // the definition, not the arithmetic.
  return Math.min(2, Math.max(0, distance))
}

/** A question the index remembered that is near enough to answer the one being asked. */
export interface SemanticNeighbour {
  /** The operation MAC the neighbour's answer is filed under. */
  readonly mac: string
  /** Its cosine distance from the question being asked, for the audit row and the log. */
  readonly distance: number
}

/**
 * The nearest remembered question inside the ceiling, or null.
 *
 * A full scan, on purpose. The ring holds at most a few dozen vectors of a few thousand
 * coordinates and every one of them expires within minutes, so the scan is a fraction
 * of a millisecond and it is exact. An approximate index would be the right answer to a
 * problem this does not have, and would cost a migration, a dimension to keep in step
 * and a second store to purge.
 *
 * Two things are FILTERED rather than scored, and for the same reason: a distance only
 * means something between vectors that describe the same kind of thing. `model` is the
 * embedding model, and a vector from another one is not far away, it is in a different
 * coordinate system, so the number between them means nothing while looking exactly
 * like one that does. `bucket` is everything the client decided that is NOT the text,
 * so two people asking the same words of two different chat models, or under two
 * different output caps, never resolve to one entry however close the words are.
 *
 * Ties break toward the FIRST entry, and the ring is newest-first, so two equally close
 * neighbours resolve to the more recent answer. That is the fresher one, which is the
 * side to err on for a cache whose only real risk is staleness.
 */
export function nearestNeighbour(options: {
  readonly vector: Float32Array
  readonly model: string
  readonly bucket: string
  readonly entries: readonly AiSemanticIndexEntry[]
  readonly maxDistance: number
}): SemanticNeighbour | null {
  let best: SemanticNeighbour | null = null
  for (const entry of options.entries) {
    if (entry.model !== options.model || entry.bucket !== options.bucket) continue
    const candidate = decodeQueryVector(entry.vector)
    if (candidate === null) continue
    const distance = cosineDistance(options.vector, candidate)
    if (distance === null || distance > options.maxDistance) continue
    if (best === null || distance < best.distance) best = { mac: entry.mac, distance }
  }
  return best
}

/**
 * The text a request is compared BY, or null when this request gets no similarity
 * lookup at all.
 *
 * Every turn, rendered the same way the operation MAC binds them, because the two have
 * to agree about what the ask is. Comparing only the last user turn would have been
 * cheaper and wrong: a client-supplied system turn changes the answer completely, and
 * two requests differing only there would have looked like one question.
 *
 * Null past {@link AI_SEMANTIC_PROBE_MAX_CHARS}, and that refusal is the whole reason
 * this returns an option instead of a string. The alternative is truncation, and a
 * truncated probe compares two asks by their opening paragraphs: two long requests that
 * agree for a page and then ask opposite things would embed to nearly the same vector
 * and one would be answered with the other's answer, silently, which is the exact
 * failure this feature has to be built to avoid rather than to arrange. A request too
 * long to read in full is simply not one this tier can serve, and it still gets the
 * exact tier, which reads all of it.
 *
 * The bound is also what keeps the probe inside one embedding call: the reservation is
 * a single chunk's worth of tokens ({@link DEFAULT_MAX_EMBEDDING_TOKENS_PER_CHUNK}, 512),
 * and text is roughly four characters to the token.
 */
export function semanticProbeText(
  messages: readonly { readonly role: string; readonly content: string }[]
): string | null {
  const rendered = messages.map((message) => `${message.role}: ${message.content}`).join('\n')
  if (rendered.length === 0 || rendered.length > AI_SEMANTIC_PROBE_MAX_CHARS) return null
  return rendered
}

/**
 * The replay window for shared entries.
 *
 * Resolved in ONE place, co-located with its consumer rather than defaulted in the
 * type or the validator, so "what the host asked for" and "what the package does" are
 * never two answers in two files. The validator has already bounded it; this only
 * fills the absence.
 */
export function resolveSemanticCacheTtlMs(config: AiSemanticCacheConfig | undefined): number {
  return config?.ttlMs ?? DEFAULT_AI_SEMANTIC_CACHE_TTL_MS
}
