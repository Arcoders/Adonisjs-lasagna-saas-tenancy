import {
  AI_SEMANTIC_CACHE_SHARED_PRINCIPAL,
  DEFAULT_AI_SEMANTIC_CACHE_TTL_MS,
} from '../constants.js'
import type { AiSemanticCacheConfig } from '../define_config.js'
import type { AiIdempotencyScope, CachedSseResponse } from './idempotency.js'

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
  return {
    domain: 'semantic',
    tenantId: options.tenantId,
    principal: AI_SEMANTIC_CACHE_SHARED_PRINCIPAL,
    sessionId: null,
    headerKey: options.operationMac,
  }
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
