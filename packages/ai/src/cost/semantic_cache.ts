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
  /**
   * R4 (D13-I4): a wired `redactOutput`. The per-request output gate never runs on a replay, so a
   * caller-dependent transform is skipped for the second caller on another principal's bytes.
   */
  | 'output_transform'
  /**
   * R4: a wired injection `classifier`. Same shape one stage earlier: a shared replay returns
   * before the input guard, so a verdict that ran for caller A is skipped for caller B.
   */
  | 'input_guard'
  | (string & {})

/**
 * R4 (D13-I4). Every host hook in the config tree that can SEE an `HttpContext`, and therefore
 * every hook whose answer could depend on who is asking.
 *
 * ## THE DOMAIN IS THE FINDING, which R4 calls the bundle's trap arriving from a third direction
 *
 * `decideSemanticCacheSharing` is total over the chat BODY and was blind to the response pipeline.
 * Its own eligibility test is whether the answer can differ between two callers who sent identical
 * bytes, and the body is only half of what decides that. R4's first form enumerated "`AiConfig`
 * members whose declared type mentions `HttpContext`", which returns exactly ONE member,
 * `resolvePrincipal`, and misses `redactOutput`, the hook the whole invariant exists for, because
 * that member names an alias. The mechanism was not weak; it was pointed at a domain that did not
 * contain the hazard, and the invariant would have shipped green.
 *
 * ## THE SET IS ELEVEN AND R4 PREDICTS SIX, measured by the scan rather than argued
 *
 * `scripts/check-ai-caller-varying-hooks.mjs` derives this set from `define_config.ts` with
 * one-hop alias resolution plus a transitive walk, and it finds eleven. R4's anti-inert list names
 * six; the five it does not name are four authorization gates and a tool `handler`, each of which
 * sees a context for a reason that has nothing to do with the answer varying. They are classified
 * rather than dropped, because the point of a derived set is that a member cannot be left out by
 * not being thought about.
 *
 * ## THE VERDICT HAS THREE MEMBERS AND R4 GIVES IT TWO, which is the second correction
 *
 * R4 types the classification `SemanticCacheRefusal | typeof CALLER_INVARIANT`, so a hook is
 * either harmless or disqualifying. Three of its own six named hooks are neither: wiring a
 * `retrievalFilter` does not make a non-RAG chat vary by caller, and the request that DOES carry a
 * retrieve block is already refused `retrieval_ask` by the rung above. Typed with two members, a
 * `retrievalFilter` would have to read as disqualifying-when-wired, which would disable sharing for
 * every deployment that has one, on every request, which is a hit-rate regression R4 does not
 * describe and would not want.
 *
 * So `covered-by-request` is its own member: the hook can vary the answer, AND a rung that already
 * exists refuses exactly the requests where it does. That is a claim a reviewer checks against the
 * named reason, and it is the honest shape rather than two members and a footnote.
 */
export const AI_CALLER_VARYING_HOOKS = [
  'authorizeAIAccess',
  'authorizeAudit',
  'authorizeHandoff',
  'authorizeIngestion',
  'authorizeTool',
  'classifier',
  'handler',
  'redactOutput',
  'resolvePrincipal',
  'resolveTools',
  'retrievalFilter',
] as const

/** One of the eleven. */
export type AiCallerVaryingHook = (typeof AI_CALLER_VARYING_HOOKS)[number]

/**
 * What a hook's existence means for sharing. Total over the three ways a context-bearing hook can
 * relate to the question "can this answer differ between two callers who sent identical bytes".
 */
export type AiCallerVaryingVerdict =
  /** It cannot vary the ANSWER. The reason is written out, because that is the whole claim. */
  | { readonly kind: 'invariant'; readonly why: string }
  /** Wiring it disqualifies every shareable request. The only arm the ladder reads. */
  | {
      readonly kind: 'refuses-when-wired'
      readonly reason: SemanticCacheRefusal
      readonly why: string
    }
  /** It can vary the answer and an existing rung already refuses exactly those requests. */
  | {
      readonly kind: 'covered-by-request'
      readonly reason: SemanticCacheRefusal
      readonly why: string
    }

/**
 * Every member classified. A `Record` over the closed array, so a twelfth hook does not compile
 * until somebody says which of the three it is.
 */
export const AI_CALLER_VARYING_HOOK_VERDICTS: Record<AiCallerVaryingHook, AiCallerVaryingVerdict> =
  {
    authorizeAIAccess: {
      kind: 'invariant',
      why:
        'A membership gate decides whether this caller is served AT ALL, and it runs on every ' +
        'request before any cache lookup. Caller B passes their own gate or gets nothing, so it ' +
        'cannot shape an answer B is given.',
    },
    authorizeAudit: {
      kind: 'invariant',
      why: 'Gates the audit READ surface. It never runs on a chat completion.',
    },
    authorizeHandoff: {
      kind: 'invariant',
      why: 'Gates the companion handoff. It never runs on a chat completion.',
    },
    authorizeIngestion: {
      kind: 'invariant',
      why: 'Gates an embedding ingest. It never runs on a chat completion.',
    },
    authorizeTool: {
      kind: 'covered-by-request',
      reason: 'tool_loop',
      why:
        'It scopes a single tool call per caller, so it can shape the answer. Every request that ' +
        'could reach a tool is already refused `tool_loop`, on the coarse fact that the deployment ' +
        'configured tools at all, which over-refuses in the direction to over-refuse in.',
    },
    classifier: {
      kind: 'refuses-when-wired',
      reason: 'input_guard',
      why:
        'A shared replay returns BEFORE the input guard runs, so a block verdict that fired for ' +
        'caller A is skipped for caller B on the same bytes. The package cannot prove a host ' +
        'classifier is caller-invariant, and the module own test is that an unprovable case is not ' +
        'shareable.',
    },
    handler: {
      kind: 'covered-by-request',
      reason: 'tool_loop',
      why:
        'A tool handler runs under the caller own authority and its result reaches the answer, so ' +
        'it varies by caller. The `tool_loop` rung refuses every request that could reach one.',
    },
    redactOutput: {
      kind: 'refuses-when-wired',
      reason: 'output_transform',
      why:
        'THE HOOK THE INVARIANT EXISTS FOR. The per-request output gate never runs on a replay, so ' +
        'a transform that masked a field for caller A does not run on the bytes handed to caller ' +
        'B, and the bytes handed over are another principal answer.',
    },
    resolvePrincipal: {
      kind: 'invariant',
      why:
        'It decides WHO is asking, which is an input to this decision rather than to the answer. A ' +
        'caller it cannot resolve is refused `no_principal` by the rung above; a caller it can is ' +
        'one the shared scope deliberately does not carry.',
    },
    resolveTools: {
      kind: 'covered-by-request',
      reason: 'tool_loop',
      why:
        'The registry resolves per caller, so the tools the model is offered vary. The `tool_loop` ' +
        'rung refuses every request that could reach one.',
    },
    retrievalFilter: {
      kind: 'covered-by-request',
      reason: 'retrieval_ask',
      why:
        'The document ACL resolves per user AFTER the lookup, which is the hazard this whole module ' +
        'was built around. A request carrying a retrieve block is refused `retrieval_ask`; a chat ' +
        'that asks for no retrieval never reaches the filter, so wiring one does not disqualify it.',
    },
  }

/** The hooks whose mere presence disqualifies a request, derived from the table. */
const REFUSES_WHEN_WIRED = AI_CALLER_VARYING_HOOKS.filter(
  (hook) => AI_CALLER_VARYING_HOOK_VERDICTS[hook].kind === 'refuses-when-wired'
)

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
  /**
   * R4 (D13-I4). Which caller-varying host hooks this deployment has WIRED.
   *
   * Required with no default, like every field beside it and for the same reason: a default here
   * would be a request quietly admitted to the shared cache because somebody did not think about
   * it. Keyed on the closed array rather than on the open refusal union, so a twelfth hook is a
   * compile error at this construction site and at the classification table until both supply an
   * entry.
   */
  readonly hooks: Record<AiCallerVaryingHook, boolean>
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
  // R4 (D13-I4). THE RESPONSE PIPELINE, which this decision was blind to. The four rungs above
  // read the BODY; these read what the deployment WIRED, which is the other half of "can the
  // answer differ between two callers who sent identical bytes". The set is derived from the
  // config declarations by `check-ai-caller-varying-hooks.mjs` and classified in
  // `AI_CALLER_VARYING_HOOK_VERDICTS`, so a twelfth context-bearing hook is a red build rather
  // than a hole somebody has to notice.
  //
  // FAIL-CLOSED ON THE SHARING ARM: the package cannot prove a host hook is caller-invariant, and
  // the module's own test is that an unprovable case is not shareable. An operator who knows
  // better says so once, with the acknowledgement.
  // R4's additive escape, `semanticCache.acknowledgeCallerInvariantRedaction`, read HERE off the
  // block this function already holds rather than threaded as a twelfth input field. The package
  // cannot prove a host hook is caller-invariant; an operator can, and this is where they say so.
  // The documented example hook is caller-invariant, so a deployment following the docs sets it
  // once. It is read where the DECISION is taken, which is what `config_consumers.ts` means by a
  // field's reader and what the `handoffPerMinute` correction in that file's docblock is about.
  if (input.config.acknowledgeCallerInvariantRedaction !== true) {
    for (const hook of REFUSES_WHEN_WIRED) {
      if (!input.hooks[hook]) continue
      const verdict = AI_CALLER_VARYING_HOOK_VERDICTS[hook]
      if (verdict.kind !== 'refuses-when-wired') continue
      return { shareable: false, reason: verdict.reason }
    }
  }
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
