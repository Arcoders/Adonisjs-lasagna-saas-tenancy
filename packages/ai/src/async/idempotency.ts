import { createHmac, hkdfSync, randomBytes } from 'node:crypto'
import { assertNever } from '@adonisjs-lasagna/sol/sdk'
import AIException from '../runtime/ai_exception.js'
import { emitAiGuardEvent } from '../guards/ai_guard_audit.js'
import {
  AI_IDEMPOTENCY_EPOCH_TTL_FLOOR_MS,
  AI_IDEMPOTENCY_EPOCH_TTL_MULTIPLE,
  AI_IDEMPOTENCY_KEY_MAX_LENGTH,
  AI_IDEMPOTENCY_MAX_BYTES,
  AI_MAX_RESIDUAL_TTL_MS,
  AI_RESILIENCE_DEPENDENCY_REDIS,
  AI_RESILIENCE_OP_IDEMPOTENCY_LOOKUP,
  AI_RESILIENCE_OP_IDEMPOTENCY_SAVE,
  AI_SEMANTIC_INDEX_VERSION,
  DEFAULT_AI_IDEMPOTENCY_TTL_MS,
  DEFAULT_AI_RESILIENCE_IDEMPOTENCY_POLICY,
} from '../config/constants.js'
import { runResilientPassthrough, type RunResilient } from '../runtime/resilience_seam.js'
import type { FailurePolicy } from '@adonisjs-lasagna/sol/observability'

/**
 * A unique sentinel the epoch read returns from its resilience fallback when the
 * store could not answer (an outage under `fail-open`). Distinct from every real
 * store value (`string | undefined | null`), so `#currentEpoch` maps it to `null`
 * (no replays, the privacy-safe direction) while a healthy `undefined` / `null`
 * still maps to `'0'` (never bumped).
 */
const EPOCH_STORE_OUTAGE = Symbol('ai_idempotency_epoch_store_outage')

/**
 * Every write goes through here, so the published retention bound is a property of
 * the code rather than a sentence in a document.
 *
 * A caller asking for longer is a programming error, not a runtime condition: the two
 * lifetimes this package writes are both derived from constants, so the only way to
 * exceed the bound is to add a third and forget that a purge cannot delete what a TTL
 * has not yet reaped. It throws plainly rather than clamping, because a hold silently
 * shortened to fit is the original defect (an answer reaped while the person was still
 * reading) reintroduced by the guard meant to prevent a different one.
 *
 * It is called from exactly one place, `#writeEntry`, and that is what makes it a
 * mechanism instead of a habit. While `save` and `saveDurable` each applied it to
 * their own argument, deleting either call left the suite green: no spec drove a
 * lifetime past the bound through `save`, and the architectural scan that claimed to
 * cover this reads the LAST ARGUMENT of each `#store.set(` — still literally `ttlMs`
 * once the assertion around it is gone. Folding it into the single writer removes the
 * mutation rather than testing for it.
 */
function assertResidualBound(ttlMs: number): number {
  if (ttlMs > AI_MAX_RESIDUAL_TTL_MS) {
    throw new Error(
      `ai idempotency: refusing a ${ttlMs}ms entry. AI_MAX_RESIDUAL_TTL_MS is ` +
        `${AI_MAX_RESIDUAL_TTL_MS}ms and it is the retention bound this package publishes: ` +
        `bytes a purge makes unreachable are only reaped by their TTL. Raise the constant ` +
        `and the documented bound together, or use a shorter lifetime.`
    )
  }
  return ttlMs
}

/**
 * How long an entry lives: a DURATION, or the instant it must not outlive.
 *
 * The two are not interchangeable and the difference is a defect this package has now
 * shipped three fixes for. A duration is right for a lifetime that begins when the
 * write happens — the ordinary replay window, the review hold. A deadline is right for
 * an entry that carries something minted elsewhere with a clock already running, and
 * for those a duration is wrong by however long the code in between took: every
 * millisecond of it is time the entry outlives the thing it carries.
 */
export type AiEntryLifetime = { readonly ttlMs: number } | { readonly notAfter: number }

/**
 * What is left of a deadline, refusing rather than clamping when nothing is.
 *
 * Two reasons that point the same way. An entry that carries a capability already dead
 * is a guaranteed wasted approval, and a store lifetime of zero or less is not a short
 * entry: several stores read it as "no expiry", so the one entry the retention bound
 * most wants reaped would be the one that never is. Retryable, because nothing about
 * the request is wrong.
 *
 * Pure and two-argument on purpose. The branch is unreachable from a unit test through
 * a controller — it needs the deadline to pass between two adjacent lines — and a
 * branch no spec can reach is the shape of thing this package keeps finding broken.
 */
export function remainingLifetimeMs(notAfter: number, now: number): number {
  const remaining = notAfter - now
  if (remaining <= 0) {
    throw new AIException(
      'tool_action_unavailable',
      'Refusing to hold the extraction: the confirmation expired before it could be issued'
    )
  }
  // And a remainder LONGER than anything this package retains, which means the wall
  // clock stepped backwards between the mint and this line — an NTP correction or a
  // snapshot restore. Typed and retryable, deliberately, because `assertResidualBound`
  // downstream throws a plain `Error`: it reports a programming error, which is the
  // right reading for a duration derived from constants and the wrong one for a
  // deadline resolved against a clock that can move. Letting it get there turned a
  // clock step into an untyped framework 500 with no code for the client to branch on.
  if (remaining > AI_MAX_RESIDUAL_TTL_MS) {
    throw new AIException(
      'tool_action_unavailable',
      'Refusing to hold the extraction: the confirmation outlives the retention bound, ' +
        'which means the clock on this host moved. This can be tried again.'
    )
  }
  return remaining
}

/** {@link AiEntryLifetime} as a number of milliseconds, resolved against the clock now. */
function resolveEntryLifetimeMs(lifetime: AiEntryLifetime): number {
  return 'ttlMs' in lifetime ? lifetime.ttlMs : remainingLifetimeMs(lifetime.notAfter, Date.now())
}

/**
 * Idempotent replay for completed streams: unlike billing's dedup-only
 * ledger, this CACHES THE RESPONSE, so a client retry under the same
 * `Idempotency-Key` returns the same bytes without a second reservation or
 * provider charge.
 *
 * Every cache decision here fails OPEN toward "no replay": a store outage, a
 * corrupt entry, an unreadable epoch, an oversized response, all degrade to
 * running the stream normally. The fail-closed rails of the gateway remain
 * the mount/authz gates and the quota reservation; a retry convenience must
 * never take the service down with its backend. The one fail-closed edge is
 * the malformed header itself (`guard.ai_idempotency_key`, 400): the header
 * is the only client-supplied cache input, so a key outside the bound is a
 * malformed request, not a cache miss.
 *
 * Keying: `ai:idem:<epoch>:<hmac>` inside the kernel's per-tenant cache
 * namespace. The MAC (HMAC-SHA256 under an HKDF key derived from APP_KEY)
 * binds tenant, principal, session and header together, so no scope
 * component ever appears in a cache key and a forged key cannot collide with
 * another principal's entry. The per-tenant `epoch` segment is the
 * purge seam: bumping it makes every cached response unreachable at once and
 * the short TTL reaps the orphans.
 */

/** Frozen HKDF domain separation (the utils/crypto.ts discipline): changing it means a v2 segment, never an edit. */
const MAC_SALT = Buffer.from('lasagna-ai:idempotency:v1:key')
const MAC_INFO = Buffer.from('mac-key')
/**
 * The distinct HKDF label for the OPERATION MAC, frozen alongside the key label.
 * The two keys must not be the same: the entry key is a cache address the store
 * sees, while the operation MAC is a value compared inside an entry, and reusing
 * one key for both would let a stored value be reasoned about from a key.
 */
const MAC_INFO_OP = Buffer.from('op-mac-key')
const KEY_PREFIX = 'ai:idem'
const EPOCH_KEY = 'ai:idem:epoch'
/**
 * The similarity index: one key per tenant per epoch, holding the recent shareable
 * questions as vectors so a near-miss can be found without asking the provider.
 *
 * Under `ai:idem` on purpose, and specifically under the SAME epoch segment as the
 * entries it points at. The index is derived from the questions it indexes, so it is
 * exactly the kind of residue an erasure has to reach, and hanging it off its own
 * namespace would have meant a second thing for every purge path to remember. Here,
 * rotating the epoch orphans the index and the answers it addresses in one write, and
 * the guard that maps namespaces to purge steps sees a declaration rather than a key
 * assembled out of a bare string.
 */
const SEMANTIC_INDEX_PREFIX = 'ai:idem:sem'

/** Visible ASCII only: the header is an opaque client token, not free text. */
const PRINTABLE_KEY = /^[\x21-\x7E]+$/

/** Derive the 32-byte idempotency MAC key from the host's APP_KEY. */
export function deriveAiIdempotencyMacKey(appKey: string): Buffer {
  return Buffer.from(hkdfSync('sha256', Buffer.from(appKey, 'utf8'), MAC_SALT, MAC_INFO, 32))
}

/**
 * Derive the 32-byte OPERATION MAC key. Expanded from the already-derived
 * idempotency key rather than from APP_KEY again, so the service keeps a single
 * constructor input and every call site stays one wiring. HKDF-Expand under a
 * distinct `info` over a uniformly random 32-byte PRK gives the same domain
 * separation as a second derivation from the app key would.
 */
export function deriveAiOperationMacKey(idempotencyMacKey: Buffer): Buffer {
  return Buffer.from(hkdfSync('sha256', idempotencyMacKey, MAC_SALT, MAC_INFO_OP, 32))
}

/**
 * Validate a PRESENT `Idempotency-Key` header (an absent header simply means
 * no idempotency). Empty, oversized or non-printable keys are a malformed
 * request: emit `guard.ai_idempotency_key` and reject with a 400.
 */
function validateIdempotencyKeyHeader(header: string, tenantId?: string): string {
  if (
    header.length === 0 ||
    header.length > AI_IDEMPOTENCY_KEY_MAX_LENGTH ||
    !PRINTABLE_KEY.test(header)
  ) {
    emitAiGuardEvent('guard.ai_idempotency_key', {
      tenantId: tenantId ?? null,
      metadata: { length: header.length },
    })
    throw new AIException(
      'invalid_request',
      'Refusing the request: malformed Idempotency-Key header (empty, over ' +
        `${AI_IDEMPOTENCY_KEY_MAX_LENGTH} chars, or non-printable)`
    )
  }
  return header
}

/**
 * The operations that may hold an idempotency entry.
 *
 * Named rather than inlined because the same value has to reach two places that
 * would otherwise drift: the operation MAC (so one key reused across two KINDS of
 * ask is a conflict rather than a replay) and the conflict guard's metadata (so an
 * operator reading `guard.ai_idempotency_conflict` learns which endpoint it was).
 */
export type AiOperationName = 'chat' | 'embedding' | 'retrieval' | 'extract'

/**
 * Which keyspace an entry lives in. Closed and internal: the satellite decides it,
 * a host never names it, and a client can never supply it.
 *
 * It exists because `headerKey` is client-supplied for `'client'` entries and
 * satellite-derived for everything else, and without a separating segment the two
 * collide the moment a satellite-derived key is a value the client has seen. That
 * is not hypothetical: the human-review hold stored its answer under the
 * confirmation token's MAC, which the client is handed in the clear as the token's
 * fourth dot-segment, so re-sending the same body with `Idempotency-Key: <that MAC>`
 * addressed the held answer through the ordinary replay path and collected it
 * without the ledger claim and without the release audit row. The fix is a keyspace
 * separation the caller cannot forget, not a convention it must remember.
 */
export type AiIdempotencyDomain =
  /** Addressed by the client's own `Idempotency-Key` header. */
  | 'client'
  /** An answer parked by a gate for a later, authorized collection. Never client-addressable. */
  | 'hold'
  /**
   * Addressed by the ASK itself: `headerKey` is the operation MAC, so the entry's
   * address IS a digest of what was asked rather than a name the client chose.
   *
   * This is the only domain whose entries are shared ACROSS principals, and the
   * separation matters more here than anywhere else in this union. A `client` entry
   * is one caller's own answer handed back to that caller; a `semantic` entry is
   * somebody else's answer handed to a stranger who asked the same thing. The two
   * must never be reachable through one address: `domain` leads the MAC, so they are
   * not, and a client that guessed an operation MAC and sent it as its
   * `Idempotency-Key` lands in the `client` keyspace where it can only ever collect
   * its own work. That is the same class of separation the `hold` domain was added
   * for, after a confirmation token's MAC turned out to be client-addressable.
   *
   * The sharing is only sound because the request was PROVEN principal-invariant
   * before an entry was written or read; `gateway/semantic_cache.ts` owns that proof
   * and nothing else may mint this domain.
   */
  | 'semantic'

/**
 * One remembered question: where its answer is filed, and the encoded vector that
 * decides whether a new question is near enough to be served it.
 *
 * `vector` is an OPAQUE string here, and that is the seam. This service owns the
 * keyspace, the epoch and the retention bound; `gateway/semantic_cache.ts` owns what a
 * vector is, how it is encoded and what "near" means. Splitting it anywhere else would
 * have put embedding geometry inside the module that must never grow a second opinion
 * about where a key lives.
 */
export interface AiSemanticIndexEntry {
  /** The operation MAC the answer is addressed by, which is also this entry's identity. */
  readonly mac: string
  /**
   * The effective embedding model that produced {@link vector}, as the provider
   * reported it.
   *
   * Stored so a comparison can refuse to happen. Two vectors from two models share no
   * coordinate system, so a distance between them is a number with no meaning, and the
   * failure it produces is the bad kind: not an error, just a nearest neighbour that is
   * nearest to nothing. The vector store filters its own reads on `model` for exactly
   * this reason, and a model change here has the same consequence it has there, which
   * is a cold cache rather than mis-ranked hits.
   */
  readonly model: string
  /**
   * The operation MAC of this ask with its MESSAGES REMOVED: everything the client
   * decided that is not the text being compared.
   *
   * A near hit demands an exact match on this and a near match on the vector, which is
   * what keeps "near" a statement about the question rather than about the request. Two
   * people asking the same thing of two different chat models, or under two different
   * output caps, are not asking the same question: the answers come from different
   * places and are different lengths, and only the text would have looked alike.
   *
   * Derived by running the SAME total descriptor through the SAME keyed MAC rather than
   * by hashing a hand-picked tuple, so a field added to {@link AiOperationDescriptor}
   * lands in here the day it is added. A hand-picked list is how a new field silently
   * widens the set of questions that count as one.
   */
  readonly bucket: string
  /** The encoded query vector, written and read only by the semantic cache. */
  readonly vector: string
  /**
   * The instant this row stops being true, stamped by the one call that wrote the answer it points
   * at. REQUIRED, which is N5's mechanism.
   *
   * A ROW'S CLOCK USED TO RESTART AND ITS ANSWER'S DID NOT. `appendSemanticIndex` read the whole
   * ring, prepended, sliced and wrote the document back under a fresh `options.ttlMs`, so a row's age
   * was bounded by `min(maxEntries x inter-arrival, last append + ttlMs)`: roughly 48 minutes at the
   * defaults and two hours at the ceiling, while the answer it addressed was written once under a
   * TTL nothing refreshed. A dead row at distance 0.01 then shadowed a live one at 0.05 in
   * `nearestNeighbour`, `#nearReplay` received `cached === null`, and the request paid for an
   * embedding and the provider anyway. Worse than the wasted call, the depressed `near_hit` fed the
   * tuning guidance a number that pushes an operator to WIDEN the sharing ceiling to compensate for
   * a bug.
   *
   * Required and minted only inside {@link AiIdempotencyService.rememberShareable}, so no caller can
   * stamp or restart a deadline: what a caller may build is an {@link AiSemanticIndexDraft}, which
   * has no such field. Filing a row whose deadline differs from its answer's would need a second
   * `ttlMs` parameter on that method, which is a visible design act rather than an oversight.
   *
   * **Retention is deliberately NOT claimed here**, which the panel took off this defect:
   * `AI_MAX_RESIDUAL_TTL_MS` holds because the epoch bump orphans the whole ring and it is reaped
   * within its own `ttlMs`. This field is about the hit rate and about a row never occupying a slot
   * it cannot honour.
   */
  readonly notAfter: number
}

/**
 * What a CALLER may build: an index row without its deadline.
 *
 * N5's "field required at construction", in the direction that matters. The service stamps
 * `notAfter` from the same clock read that wrote the answer, so a draft is the only shape a caller
 * can produce and there is no argument anywhere for restarting a row's clock.
 */
export type AiSemanticIndexDraft = Omit<AiSemanticIndexEntry, 'notAfter'>

/** The scope one cached response is shared within. All five parts feed the MAC. */

/**
 * The brand that makes {@link AiIdempotencyScope} unforgeable, and it is NOT exported.
 *
 * N4's mechanism, the idiom copied from the kernel's own brands module and its
 * single-sanctioned-cast rule. A plain structural interface is satisfied by an object literal
 * anywhere, which is the foundation's fourth trap, and that is exactly what the five scope
 * literals in this tree were. With the brand keyed on a symbol no other module can name, the only
 * route to a scope is one of the three mints below.
 */
declare const SCOPE_BRAND: unique symbol
export interface AiIdempotencyScope {
  /**
   * The brand, so a structurally identical literal cannot be forged at a call site.
   *
   * N4. The symbol is not exported, so outside this module the key cannot be named and the only
   * route to a scope is `clientScope`, `holdScope` or `semanticScope`. Five object literals in this
   * tree satisfied the unbranded interface, and two of them reached the client keyspace through a
   * controller that had decided for itself when to validate the header.
   *
   * It is a PHANTOM: nothing ever assigns it, and each mint ends in a single sanctioned `as`. That
   * is the kernel's own idiom and it is not a style choice. `declare const` declares a type and no
   * runtime value, so a literal that writes this key throws a `ReferenceError` on the first mint,
   * which is what the first version of this invariant did: the compiler was satisfied, all 26 call
   * sites were correctly refused, and the suite died on the first scope anybody built.
   */
  readonly [SCOPE_BRAND]: 'AiIdempotencyScope'
  /**
   * REQUIRED, with no default, so the compiler names every construction site. A
   * default would silently put a new internal use back in the client's keyspace,
   * which is the whole defect this field exists to make impossible.
   */
  readonly domain: AiIdempotencyDomain
  readonly tenantId: string
  /** The authenticated principal (config.ai.resolvePrincipal). Callers with no principal get no idempotency. */
  readonly principal: string
  /** Optional conversation/session discriminator (conversation memory owns real sessions). */
  readonly sessionId?: string | null
  /** The validated Idempotency-Key header value, or the satellite-derived key for a non-client domain. */
  readonly headerKey: string
}

/**
 * Mint the scope a cached answer may be shared within, or answer null when this request gets none.
 *
 * **THE ORDER OF THE TWO STATEMENTS IS THE INVARIANT.** The header is validated FIRST, before the
 * eligibility test, unconditionally, whenever one is present. Then, and only then, a request with no
 * resolvable principal or with a suppressing condition gets no idempotency.
 *
 * WHAT THE TWO CALL SITES DID INSTEAD, and they did it differently, which is why a per-site fix
 * would have left a third way to be wrong. This module's contract says an empty, oversized or
 * non-printable key is a malformed request: emit `guard.ai_idempotency_key` and reject with a 400.
 * Chat gated the validation on `confirmations.length === 0`, so a request carrying a confirmation
 * header never validated and never emitted; extract returned BEFORE validating when the principal
 * was null, and its own `x-ai-extract-confirmation` header did not gate it at all. Both are "the
 * controller decides when to validate", and after this a controller has nothing left to decide: it
 * hands over a raw header and a principal and receives a scope or null.
 *
 * **THE HONEST IMPACT IS THE GUARD SIGNAL AND THE DOCTRINE, NOT A BYPASS**, which both panel lenses
 * corrected in the same direction: without a principal the header is inert, so what was lost is the
 * 400 and a counter reading zero on the endpoint being probed. That is worth closing because the
 * counter is what an operator alerts on, and a guard that cannot fire on the path somebody is
 * probing is the eleventh way a guard goes inert.
 *
 * A brand forces a shape and never a behaviour. It forces every call site to obtain a scope from
 * here; it does not force this function to have validated anything, and the four-cell spec is the
 * only thing standing there.
 */
export function clientScope(input: {
  readonly tenantId: string
  readonly principal: string | null
  readonly headerKey: string | undefined
  readonly sessionId?: string | null
  /**
   * A caller's own reason this request may not be cached, evaluated AFTER the validation.
   *
   * Chat passes `confirmations.length > 0` here: a confirming request is never cache-served and
   * never cached. It is a parameter rather than a condition the caller applies itself, because the
   * caller applying it is exactly how the validation came to be skipped.
   */
  readonly suppressed?: boolean
}): AiIdempotencyScope | null {
  const validated =
    input.headerKey === undefined
      ? null
      : validateIdempotencyKeyHeader(input.headerKey, input.tenantId)
  if (validated === null || input.principal === null || input.suppressed === true) return null
  // THE ONE SANCTIONED ASSERTION FOR THIS DOMAIN, reached only after the header has been
  // validated and the eligibility decided. The brand is a phantom the type carries and nothing
  // assigns: writing it into the literal is a `ReferenceError`, because `declare const` declares a
  // type and no value, and the suite is what found that rather than the compiler.
  return {
    domain: 'client',
    tenantId: input.tenantId,
    principal: input.principal,
    sessionId: input.sessionId ?? null,
    headerKey: validated,
  } as AiIdempotencyScope
}

/**
 * Mint the scope a parked answer is held under. Never client-addressable.
 *
 * `effectKey` is the confirmation token's MAC and the client holds the whole token, so in the client
 * keyspace this address would be one a caller could type into an `Idempotency-Key` header and
 * collect through the ordinary replay path, skipping the ledger claim and the release row. That is
 * why the domain is load-bearing rather than decoration, and why this mint takes no client-supplied
 * string at all.
 */
export function holdScope(input: {
  readonly tenantId: string
  readonly principal: string
  readonly effectKey: string
}): AiIdempotencyScope {
  return {
    domain: 'hold',
    tenantId: input.tenantId,
    principal: input.principal,
    sessionId: null,
    headerKey: input.effectKey,
  } as AiIdempotencyScope
}

/**
 * Mint the scope a SHARED answer is addressed by, where the address is a digest of the ask.
 *
 * The only domain whose entries cross principals, which is why `cost/semantic_cache.ts` owns the
 * proof that the request was principal-invariant before an entry was written or read. This mint is
 * the carrier only; that module's own wrapper stays the one place the proof is made and the one
 * place the shared principal is chosen.
 */
export function semanticScope(input: {
  readonly tenantId: string
  readonly principal: string
  readonly operationMac: string
}): AiIdempotencyScope {
  return {
    domain: 'semantic',
    tenantId: input.tenantId,
    principal: input.principal,
    sessionId: null,
    headerKey: input.operationMac,
  } as AiIdempotencyScope
}

/**
 * Everything the CLIENT supplied that decides what the operation is. The entry
 * key covers the scope one response is shared within; this covers the response
 * itself, so a key reused for a different ask is refused instead of replayed.
 *
 * Totality is the whole point, and it is guarded rather than trusted:
 * `tests/@architecture/contracts/ai_operation_descriptor_total.spec.ts` asserts
 * every field of the parsed chat body is either bound here or listed in that
 * spec's allowlist with a written reason. Adding a client-controlled body field
 * and forgetting this interface would otherwise silently reopen the defect this
 * exists to close, with no test going red.
 */
export interface AiOperationDescriptor {
  readonly op: AiOperationName
  readonly model: string | undefined
  /** The RESOLVED cap the provider is asked for, not the raw client ask. */
  readonly maxTokens: number
  /** Every turn, in order. Client-supplied `system` turns ride here too. */
  readonly messages: readonly { readonly role: string; readonly content: string }[]
  /**
   * The client's retrieval ask, canonicalized, or undefined for a plain chat.
   * This is the ASK, never the resolved document ACL: that resolves after the
   * lookup and is excluded on purpose (see the honesty bound in
   * design/ai-enterprise-hardening/07-request-integrity.md).
   */
  readonly retrieve: string | undefined
  /**
   * The extraction the client named, or undefined for every other operation. Bound
   * because it decides what the model is forced to answer with: the same document
   * asked for an invoice and asked for a delivery note is two different questions
   * with two different answers, and one key must not replay the first as the second.
   */
  readonly schema: string | undefined
  /**
   * The digest of each image the request carries, in order. Empty for a text-only
   * ask, which is every chat, embed and retrieval.
   *
   * Digests rather than the bytes, because this array is hashed and a MAC over
   * megabytes of base64 would be paid on every request that carries a picture. The
   * digest is already computed for the content part, so binding it here is free and
   * a second photograph under one key is a conflict rather than a replay of the
   * first one's reading.
   */
  readonly images: readonly string[]
  /**
   * The task the client declared, or undefined when it declared none.
   *
   * Bound because it decides which MODEL the request runs against, and therefore
   * what the answer is and what it costs. Two requests with the same document and
   * two different tasks are two different asks routed to two different models, and
   * replaying the first as the second would hand a caller a cached answer produced
   * by a model their request would never have reached.
   */
  readonly task: string | undefined
}

/**
 * The operation MAC: HMAC-SHA256 over a canonical POSITIONAL array, matching the
 * `canonicalAuditFields` discipline. Positional so a field added later has to be
 * a deliberate version bump rather than a silent hash change, and keyed rather
 * than a bare digest so a stored value is not an offline-dictionary handle on a
 * short prompt.
 *
 * The v4 bump was exactly that deliberate step: `schema` and `images` were appended
 * when extraction arrived, so every previously stored MAC described a different
 * array. v5 appends `task` for the same reason and a sharper one: the task decides
 * which MODEL is chosen, so two asks that differ only in it are two asks answered
 * by two different models at two different prices. Stored entries at the old
 * version are a plain miss (see the storage version below), which is the whole
 * reason the two have to move together.
 */
export function operationMac(opMacKey: Buffer, op: AiOperationDescriptor): string {
  const canonical = macPreimage([
    op.op,
    op.model ?? null,
    Number(op.maxTokens),
    op.messages.map((message) => [message.role, message.content]),
    op.retrieve ?? null,
    op.schema ?? null,
    [...op.images],
    op.task ?? null,
  ])
  return createHmac('sha256', opMacKey).update(canonical, 'utf8').digest('hex')
}

/**
 * One positional segment of a MAC preimage: a string, a number, `null`, or a nested array of the
 * same.
 *
 * THIS IS A SIGNATURE DECISION AND NOT A RENAME, which the first design of D9-I3 got wrong.
 * `operationMac`'s canonical array above is
 * `[string, string|null, number, [string,string][], string|null, string|null, string[],
 * string|null]`, which does not fit `readonly (string | null)[]`; and widening to `readonly
 * unknown[]` is rejected as too loose, because `JSON.stringify` renders an array `undefined` as
 * `null` and DROPS a function, so the day an optional segment is appended the boundary hazard this
 * type exists to close would reopen with nothing to notice. `AiMacSegment` types that array exactly,
 * after the `?? null` and `Number(...)` normalisation already present, and forbids `undefined`,
 * objects and symbols.
 *
 * Not exported. Both callers live in this module, so publishing the name would add ABI surface no
 * host can use and no demand asked for.
 */
type AiMacSegment = string | number | null | readonly AiMacSegment[]

/**
 * The ONE preimage encoder every MAC in this module goes through.
 *
 * WHAT IT BUYS, and it is a property of the encoder rather than a promise in a docblock:
 * `JSON.stringify` escapes newlines, quotes and backslashes inside every element and emits an
 * unambiguous element boundary, so no value of any segment can shift a boundary; and a segment
 * appended to a call's array literal inherits that for free, which is the part a hand-rolled
 * separator never does.
 *
 * WHY THIS IS A BUILD-TIME CONSTRUCT AND NOT A COMPILE-TIME ONE, stated in those words because the
 * adversarial review was right that the first version delivered a property spec dressed as a type:
 * nothing in TypeScript makes this the only preimage constructor. What holds it is
 * `security_idempotency_key_preimage_is_injective.spec.ts` as the primary guard, which stays red for
 * any future ad-hoc joiner rather than only for the one removed here, and
 * `check-ai-entrykey-no-joiner.mjs` as the secondary, which stays red for that one.
 *
 * WHAT IT DOES NOT CLOSE: injectivity, not SIZE. Nothing bounds the length of the host-supplied
 * principal, and bounding it would be a refusal on a value a host has already deployed, so it is
 * recorded as known-uncaught rather than quietly fixed.
 */
function macPreimage(parts: readonly AiMacSegment[]): string {
  return JSON.stringify(parts)
}

/**
 * What every cached entry carries, whatever shape the answer had.
 *
 * `v` is the storage version and the ONLY compatibility mechanism: an entry at any
 * other version is a plain miss, never a migration and never a conflict. That is
 * affordable precisely because the replay window is one `idempotencyTtlMs` (60s by
 * default), so a deploy that bumps the version crosses a cache that is cold within
 * the minute and no client ever sees a spurious 422. The v1→v2 step (when the
 * operation MAC became required) established the rule; v3, v4 and v5 follow it.
 *
 * Every one of them is load-bearing rather than bookkeeping. v4 appended the two
 * extraction positions; v5 appends the declared task. Either way every entry
 * written before the bump computes a DIFFERENT MAC for the same ask, and left at
 * the old version those entries would parse, look current, and mismatch the MAC,
 * which is the one thing this module treats as a real violation: a client retrying
 * across the deploy would have been answered 422 for a request that was perfectly
 * valid. Bumping the version turns all of them into the plain miss they are. A MAC
 * change and a version bump are one change, always.
 */
interface CachedAiResponseBase {
  /** Bumped to 5 when the MAC gained the declared task; an older stored entry is a plain miss. */
  readonly v: 5
  /** The {@link operationMac} of the operation that produced this answer. Required. */
  readonly op: string
  /**
   * What a replay's audit row reports about the ORIGINAL call. Shared by both
   * variants on purpose: a replayed answer has to be as visible in a spend
   * reconciliation as a live one, and it is the same row either way.
   */
  readonly result: {
    readonly tokensSettled: number
    /** Streamed fragments. A one-shot body is never fragmented, so it reports 0. */
    readonly fragments: number
  }
}

/**
 * A streamed answer: the SSE frames, replayed byte for byte.
 *
 * Frames rather than reconstructed text because a replay has to be
 * indistinguishable from the live stream down to the event ids, which is what lets
 * a client resume one with `Last-Event-ID` after replaying the other.
 */
export interface CachedSseResponse extends CachedAiResponseBase {
  readonly kind: 'sse'
  /** The raw SSE frames in write order (heartbeats excluded), replayed byte for byte. */
  readonly frames: readonly string[]
  /** The last id written by the original stream. */
  readonly lastEventId: string | undefined
  /**
   * The conversation-memory session token minted on this turn, if any.
   * Re-emitted as `X-Ai-Session` on replay so a client whose turn-1 connection
   * dropped after the mint still learns its session on retry (instead of
   * re-minting an empty one and losing the persisted turn).
   */
  readonly sessionToken?: string | undefined
}

/**
 * A one-shot answer: one JSON body, replayed byte for byte.
 *
 * The body is stored SERIALIZED rather than as a parsed object, and that is the
 * same reasoning the frames variant runs on. A re-serialized object is not
 * guaranteed to be the same bytes (key order survives a round trip today and is not
 * promised to), and an extraction answer is exactly the kind of thing a client
 * hashes or signs. Storing the string also keeps the byte cap honest, because the
 * bytes measured are the bytes sent.
 *
 * `status` rides along because a cached answer is a whole HTTP response, and an
 * operation whose success status is not 200 (a 202 for a batch, say) would
 * otherwise replay with a different status than it originally returned.
 */
export interface CachedJsonResponse extends CachedAiResponseBase {
  readonly kind: 'json'
  /** The status the original response carried. Replayed as-is. */
  readonly status: number
  /** The serialized body, written verbatim. Never re-serialized from a parse. */
  readonly body: string
}

/**
 * A cached answer, discriminated by the shape a replay has to reproduce.
 *
 * The discriminant is belt AND braces: `op` is already inside the operation MAC, so
 * an entry of the wrong shape cannot be reached under a matching MAC without a code
 * change. It exists so the compiler, not a comment, stops an SSE replay path from
 * being handed a body.
 */
export type CachedAiResponse = CachedSseResponse | CachedJsonResponse

/** The shapes a caller can replay. Each caller declares the one it can handle. */
export type CachedResponseKind = CachedAiResponse['kind']

/**
 * What a caller says it is looking for. Both parts are load-bearing: `kind` narrows
 * the return type to the variant that caller can actually write, and `op` names the
 * endpoint in the conflict guard's metadata, so a 422 is attributable instead of
 * being reported as whichever operation happened to be written first.
 */
export interface AiCachedResponseExpectation<K extends CachedResponseKind> {
  readonly op: AiOperationName
  readonly kind: K
}

/**
 * The tiers a shared-tier read can come back from, closed so neither can be invented.
 *
 * `shared` means the shared layer answered, and its `value` is what the other processes in the
 * fleet can see, `null` included. `unreachable` means the shared layer could not be consulted at
 * all, which is a different fact from an absent value and the whole reason this is a verdict rather
 * than a `string | undefined`. D9-I1 declares both and names the reason: a fail-closed caller whose
 * only failure detector is a throw has nothing to throw when the cache under it is built to
 * swallow, so the tier is returned instead of inferred.
 */
export const AI_SHARED_READ_TIERS = ['shared', 'unreachable'] as const

/** What {@link AiIdempotencyStore.getShared} answers. D9-I1's `AiSharedRead`, verbatim. */
export type AiSharedRead =
  | { readonly tier: 'shared'; readonly value: string | null }
  | { readonly tier: 'unreachable'; readonly reason: string }

/**
 * The tiers a shared-tier WRITE can land in, closed so none can be invented.
 *
 * The write half of {@link AI_SHARED_READ_TIERS}, and the half the seam went without until
 * 2026-11-20. `shared` means the bytes are in the tier the rest of the fleet reads. `local-only`
 * means they are in this process and the shared layer refused them, which is the state a fail-closed
 * writer exists to detect and the one a `Promise<void>` cannot report. `unknown` means the write
 * cannot be accounted for at all, so the caller does not know whether its retry is a retry or a
 * first attempt.
 *
 * THREE AND NOT TWO, and the reason is a fact about the library rather than a preference. The kernel
 * measures it on `bentocache@1.6.1`: an `E_L2_CACHE_ERROR` from a stack with no local layer means
 * the shared write failed, and a host that pins a build setting `l2CircuitBreakerDuration` turns the
 * same error into "or the breaker was open", at which point `local-only` would be a claim nobody
 * checked and `unknown` is the honest answer. A boolean here could not carry that, which is the whole
 * argument against the cheap version of this seam.
 */
export const AI_SHARED_WRITE_TIERS = ['shared', 'local-only', 'unknown'] as const

/** What {@link AiIdempotencyStore.setShared} answers. D9-I1's `AiSharedWrite`, verbatim. */
export type AiSharedWrite =
  | { readonly tier: 'shared' }
  | { readonly tier: 'local-only'; readonly reason: string }
  | { readonly tier: 'unknown'; readonly reason: string }

/**
 * A failing tier's own sentence, for the message a refusal carries.
 *
 * It takes the whole verdict rather than a `reason` string so the `shared` arm has somewhere to go:
 * that member carries no reason, by design, because there is nothing to explain about a write that
 * landed, and a signature taking `reason: string` would have made the caller narrow before it could
 * ask. The compiler is what makes this total.
 */
function describeTier(landed: AiSharedWrite): string {
  return landed.tier === 'shared' ? 'the shared tier took it' : landed.reason
}

/**
 * WHAT is being written, so the epoch's exemption from the residual bound is a member of a union.
 *
 * N2's "field required at construction". `#writeEntry` is the only place a VALUE enters this
 * keyspace, and its own docblock says so, but it took a lifetime as a NUMBER-shaped argument, which
 * meant the one caller whose value must outlive the published retention bound could not be told
 * apart from a caller that had simply computed a long one. The epoch is that caller: it is a pointer,
 * a random hex string that IS the purge seam, and reaping it early would make every pre-purge entry
 * reachable again, the exact opposite of what the bound exists for. So its exemption used to be a
 * `#store.set` BESIDE the writer rather than through it, which bought it no resilience seam, no AI
 * code mapping and no named lifetime, and left `assertResidualBound` applied to one of two writers.
 *
 * The `'epoch'` member carries NO lifetime field, so passing an epoch TTL is a compile error, and
 * the duration is derived inside the arm from two named constants instead of an inline
 * `Math.max(24 * 60 * 60 * 1000, this.#ttlMs * 10)` whose floor and multiplier were a hardwired pair
 * nobody could find.
 */
type AiWriteSubject =
  | { readonly kind: 'content'; readonly lifetime: AiEntryLifetime }
  | { readonly kind: 'epoch' }

/**
 * What a fail-closed write reports back out of band, and why it is not a return value.
 *
 * Two facts travel this way and each has its own reason. The REFUSAL SENTENCE does because the real
 * resilience seam discards the exception the arm throws: measured on 2026-11-20, it catches any
 * throw from `run` and raises its own under this policy, so a sentence carried in the error was
 * reachable only under the test double, and the sentence in question is the only operator-facing
 * pointer to the single-pod hatch. The TIER does because N2 routes the epoch write through
 * `#writeEntry`, which answers `void` to three callers that have no use for a tier, and the one
 * caller that does need it would otherwise have had to write beside the writer again, which is
 * exactly what N2 exists to stop.
 */
interface AiWriteOutcome {
  reason: string | null
  reachedSharedTier: boolean
}

/**
 * How a value is written under one policy, as the two questions the store publishes.
 *
 * `#writeEntry` selects by policy out of a total `Record`, which is D9-I1's third mechanism. The
 * signature answers `void` rather than a tier because the DECISION about a tier belongs to the arm
 * that has one: a fail-open write has no tier to report and a fail-closed one has already refused by
 * the time it returns, so handing a tier back up would be a second place to decide the same thing.
 */
type StoreWrite = (
  store: AiIdempotencyStore,
  tenantId: string,
  key: string,
  payload: string,
  ttlMs: number
) => Promise<void>

/**
 * How an epoch is read under one policy.
 *
 * D9-I1's `Record<FailurePolicy, StoreRead>`. The fail-closed read passes the local layer, so `'0'`,
 * the value meaning never bumped, is reachable only from a confirmed shared-tier absence; the
 * fail-open one takes whatever this process can answer fastest. **What it costs is a Redis round trip
 * on the hold path**, since `#epochForHold` no longer hits L1, and that is the price of a read whose
 * answer is about the fleet rather than about this process.
 */
type StoreRead = (
  store: AiIdempotencyStore,
  tenantId: string,
  key: string
) => Promise<string | null>

/**
 * What a stored epoch value means, in one place rather than in each arm of the reader `Record`.
 *
 * An absent value is `'0'`, the epoch meaning never bumped, and a stored non-string is `null`
 * rather than a guess: guessing is what would serve a pre-purge entry after an erasure. This used
 * to live inline in `#currentEpoch`, and it moved out when the policy arms arrived, because two
 * arms spelling the same three cases is two vocabularies over one axis.
 */
function normaliseEpoch(stored: string | undefined | null): string | null {
  if (stored === undefined || stored === null) return '0'
  return typeof stored === 'string' ? stored : null
}

/**
 * The tenant-aware storage seam the provider backs with the kernel's
 * `cacheFor(tenant)` namespace (memory L1 + Redis L2). Kept narrow and
 * injected so gateway modules never value-import the eager `/services`
 * barrel, and so unit specs run against a Map.
 *
 * `get` AND `getShared` ARE TWO QUESTIONS AND NOT TWO SPEEDS, which is the distinction this seam
 * exists to make spellable. `get` is the fail-open read every replay path wants: whatever this
 * process can answer fastest, and a store outage resolves to nothing rather than to an error.
 * `getShared` is the fail-closed one: it passes the local layer, so what it answers is a fact about
 * what the OTHER processes can see, and it says `unreachable` rather than inventing an absence when
 * the shared layer is down. Only `bumpEpoch` reaches it today, and the reason it has to is that its
 * own predecessor was a `get` whose answer the same call had just written.
 *
 * WHAT A `shared` TIER WITH A NULL VALUE DOES NOT PROVE, stated here because a future caller will
 * want it to. A host running without the kernel's optional cache peer has no shared layer at all,
 * and sol's contract folds that into a miss by CTR-09's fail posture, so this seam reports it as
 * `{tier: 'shared', value: null}`. That answer is safe to compare against a value the caller itself
 * just wrote, which is what the purge does, and unsafe to read as an answer in its own right: a
 * caller treating it as "no purge has happened" would be reading a fleet-wide fact off a process
 * that cannot see the fleet. Splitting that out is D9-I1's `Record<FailurePolicy, StoreRead>`, where
 * `#currentEpoch` picks its read by policy, and it is deliberately not done here.
 *
 * `set` AND `setShared` ARE THE SAME TWO QUESTIONS ON THE WRITE SIDE, and `set` keeping its
 * `Promise<void>` is a decision rather than a leftover. For a fail-open writer the outcome of a
 * cache write is deliberately ignored, and `void` is the honest spelling of that: a best-effort
 * write that reported a tier would invite a caller to act on one, which is what `save`'s own
 * post-success contract forbids. What was wrong was not `set`'s return type but that the FAIL-CLOSED
 * writers had only `set` to reach for, so "we have no way to tell" was the store's shape rather than
 * anybody's decision. A fail-closed writer reaches `setShared`; nothing else may.
 */
export interface AiIdempotencyStore {
  get(tenantId: string, key: string): Promise<string | undefined | null>
  getShared(tenantId: string, key: string): Promise<AiSharedRead>
  set(tenantId: string, key: string, value: string, ttlMs: number): Promise<void>
  setShared(tenantId: string, key: string, value: string, ttlMs: number): Promise<AiSharedWrite>

  /**
   * Whether this process has a shared tier AT ALL, which is a fact about the deployment.
   *
   * IT EXISTS BECAUSE THE CLOSING ROUND OF 2026-11-20 FOUND THE SAME DEFECT FROM FOUR SIDES, and
   * this member is the one fact that closes all of them. Without it the fail-closed READ asked
   * `getShared` unconditionally, and on a host with no cache peer that answers a confirmed
   * ABSENCE rather than a failure, because sol folds "there is no shared layer" into a miss so an
   * optional peer does not become a hard dependency. So `normaliseEpoch` turned that into `'0'`,
   * the epoch meaning never bumped, and the fail-closed keyspace was pinned there: a purge
   * reported success, rotated the epoch for every fail-open reader, and **the review hold stayed
   * collectable for ever**, because no purge could move the epoch the hold path addressed by. On a
   * host that had chosen `fail-closed` replays, one purge attempt also killed `Idempotency-Key`
   * replay protection permanently, so every retry paid the provider again.
   *
   * The reading that was wrong is exactly the one `getShared`'s own docblock forbids two paragraphs
   * up: a `shared` tier with a null value is safe to compare against something the caller itself
   * wrote and unsafe to read as an answer. The writer obeyed that rule and the reader did not.
   *
   * SO THE RULE IS ONE SENTENCE AND BOTH SIDES READ IT. Where a shared tier exists, a fail-closed
   * caller must not accept a local answer, because the fleet is real and cannot see it. Where none
   * exists, the local layer IS the fleet, sol has already announced the degradation loudly, and
   * refusing is a refusal to operate rather than a control. A single predicate consulted by the
   * write and by the read is what stops the two from disagreeing about where this deployment's
   * answers live, which is the state every one of those findings was.
   *
   * **It is not a health check.** `true` says a shared layer is configured in this process, never
   * that it is reachable; reachability is what `setShared`'s tier and `getShared`'s `unreachable`
   * answer, and conflating the two rebuilds the defect with the arrow reversed.
   */
  hasSharedTier(tenantId: string): Promise<boolean>
}

export interface AiIdempotencyServiceOptions {
  store: AiIdempotencyStore
  /** 32-byte MAC key from {@link deriveAiIdempotencyMacKey}. */
  macKey: Buffer
  /** Replay window per entry. Default {@link DEFAULT_AI_IDEMPOTENCY_TTL_MS}. */
  ttlMs?: number | undefined
  /** Cache-entry byte cap. Default {@link AI_IDEMPOTENCY_MAX_BYTES}. */
  maxBytes?: number
  /** Epoch value generator (test seam). Default: 8 random bytes, hex. */
  newEpoch?: () => string
  /**
   * The resilience seam (kernel `ResilienceService.run`), injected so the epoch and
   * entry reads degrade by a named policy with uniform observability. Absent ⇒ a
   * local passthrough with identical semantics (bare unit specs).
   */
  runResilient?: RunResilient
  /**
   * Outage policy for the idempotency READ (`lookup` / epoch). Default
   * {@link DEFAULT_AI_RESILIENCE_IDEMPOTENCY_POLICY} (`fail-open`, resolving to no
   * replay). `save` is always best-effort regardless, per its post-success contract.
   */
  resiliencePolicy?: FailurePolicy | undefined
  /**
   * The clock, injected so N5's deadline is drivable at all.
   *
   * `resolveEntryLifetimeMs` called `Date.now()` directly, which means the module had two clocks
   * the moment anything else needed one and the semantic-index mutant could not be written: a spec
   * cannot advance a deadline it has no way to move. One clock, defaulting to the real one.
   */
  now?: () => number
  /**
   * The single-pod hatch: a host declaring that `local-only` is as shared as its fleet gets.
   *
   * It exists because D9-I1 makes the fail-closed write REAL for the first time, and a deployment
   * that gets a working hold today starts getting a 503 whenever Redis blips. Per
   * `00-foundation.md`'s seventh discipline rule the answer to that is a hatch plus a doctor check,
   * never a silent relaxation, and the first operator to meet the new posture must not discover it in
   * production and reach for the nearest config field.
   *
   * **IT ADMITS `local-only` AND NEVER `unknown`, which is the three-member vocabulary earning its
   * third member a second time.** `local-only` means the bytes are in THIS process and the shared
   * layer refused them, which on a genuinely single-pod deployment is a true statement about the
   * whole fleet: there is no other pod to be stale. `unknown` means the write cannot be accounted for
   * at all, so nothing was established anywhere and no acknowledgement a host can give makes it safe.
   * A boolean seam could not have drawn that line, and a hatch that admitted both would be the silent
   * relaxation the rule forbids wearing a config field's name.
   *
   * What it does not do is check the claim. A host that sets it while running four pods gets exactly
   * the defect this rail closed, and nothing here can tell: it is an acknowledgement, which is why
   * `ai:doctor` reports it rather than leaving it to a config file nobody reads at three in the
   * morning.
   */
  acknowledgeSinglePodIdempotency?: boolean | undefined
}

/**
 * Container singleton (registered by `AiProvider.register()`, resolved via
 * `container.make`). Stateless itself; all state lives in the injected store.
 */
export default class AiIdempotencyService {
  readonly #store: AiIdempotencyStore
  readonly #macKey: Buffer
  readonly #opMacKey: Buffer
  readonly #ttlMs: number
  readonly #maxBytes: number
  readonly #newEpoch: () => string
  readonly #runResilient: RunResilient
  readonly #outagePolicy: FailurePolicy
  readonly #singlePodAcknowledged: boolean
  readonly #now: () => number

  constructor(options: AiIdempotencyServiceOptions) {
    this.#store = options.store
    this.#macKey = options.macKey
    this.#opMacKey = deriveAiOperationMacKey(options.macKey)
    this.#ttlMs = options.ttlMs ?? DEFAULT_AI_IDEMPOTENCY_TTL_MS
    this.#maxBytes = options.maxBytes ?? AI_IDEMPOTENCY_MAX_BYTES
    this.#newEpoch = options.newEpoch ?? (() => randomBytes(8).toString('hex'))
    this.#runResilient = options.runResilient ?? runResilientPassthrough
    this.#outagePolicy = options.resiliencePolicy ?? DEFAULT_AI_RESILIENCE_IDEMPOTENCY_POLICY
    this.#singlePodAcknowledged = options.acknowledgeSinglePodIdempotency ?? false
    this.#now = options.now ?? (() => Date.now())
  }

  /**
   * Judge a shared-tier write, as a total `Record` over the closed tier array.
   *
   * THIS IS THE CONSUMPTION SITE D9-I1'S MECHANISM NAMES, and it is a `Record` rather than an `if`
   * for a reason the seam's own shape forces: every member of {@link AiSharedWrite} is a truthy
   * object, so `if (await store.setShared(...))` is silently always true. That is the
   * boolean-widening trap wearing one costume, and the answer is that a tier is decided by a map
   * keyed on `(typeof AI_SHARED_WRITE_TIERS)[number]`, which a fourth tier breaks at compile time,
   * and never by a test on the value.
   *
   * It is keyed on the ARRAY and not on the published union, per the foundation's second trap: a
   * union a later release widens does not fail to compile here, and an array that gains a member
   * does.
   */
  #judgeSharedWrite(
    landed: AiSharedWrite,
    sharedTier: boolean
  ): {
    readonly refuse: string | null
    readonly reachedSharedTier: boolean
  } {
    const verdicts: Record<(typeof AI_SHARED_WRITE_TIERS)[number], () => string | null> = {
      'shared': () => null,
      // TWO DEPLOYMENTS ANSWER `local-only` AND ONLY ONE OF THEM IS A FAILURE, which the closing
      // round of 2026-11-20 measured and which the first version of this arm conflated.
      //
      // A host with NO shared tier answers `local-only` by construction, on every write, for ever:
      // nothing failed, the deployment simply has no second layer. Refusing there made every review
      // hold a permanent 503 on a configuration sol advertises as supported, and asymmetrically,
      // since the collect still worked. It was also pointless: there is no fleet to be invisible to,
      // sol has already announced the degradation loudly, and that host's pre-repair behaviour was
      // correct by this hatch's own argument, one pod, local IS the fleet.
      //
      // A host WITH a shared tier that answered `local-only` is the real failure: the fleet exists
      // and cannot see the value. That is what refuses, and that is what the hatch admits, on the
      // deployment's own word that it runs one process.
      'local-only': () =>
        !sharedTier || this.#singlePodAcknowledged
          ? null
          : 'the idempotency store kept the value in this process and the shared layer refused it, ' +
            `so another process serving this tenant cannot see it (${describeTier(landed)}). Retry, ` +
            'or set `ai.acknowledgeSinglePodIdempotency` if this deployment really is one process.',
      // Never admitted by the hatch: nothing was established anywhere, so there is no deployment
      // shape that makes this safe to proceed on.
      'unknown': () =>
        'the idempotency store could not account for the write at all, so it is not known whether ' +
        `the value was kept anywhere (${describeTier(landed)}). Retry.`,
    }
    return { refuse: verdicts[landed.tier](), reachedSharedTier: landed.tier === 'shared' }
  }

  /**
   * The write one policy performs, out of a total `Record` over `FailurePolicy`.
   *
   * THE WHOLE OF D9-I1'S REPAIR IS IN WHICH METHOD EACH ARM NAMES. Before this, every arm reached
   * `set`, which resolves `void` over a cache measured to swallow a dead shared layer when it has a
   * local one to fall back on, so the fail-closed arm's only failure detector was a throw the wired
   * adapter does not produce: a `saveDurable` that told a client to come back may have kept the
   * answer in one pod's memory, and nothing anywhere could notice.
   *
   * A `Record` rather than a `switch` with a default, because a fourth posture must not inherit an
   * arm. It is a method rather than a module constant for one reason: the fail-closed arm consults
   * the hatch, which is instance state, and a module constant would have had to take the service as
   * an argument to reach it, which is a closure wearing a constant's name.
   */
  #writerFor(policy: FailurePolicy, outcome: AiWriteOutcome): StoreWrite {
    const writers: Record<FailurePolicy, StoreWrite> = {
      // The two open postures share the void-returning write, and that is the honest spelling of
      // best effort: there is no tier to report because nobody is going to act on one.
      'fail-open': (store, tenantId, key, payload, ttlMs) =>
        store.set(tenantId, key, payload, ttlMs),
      'fail-open-announced': (store, tenantId, key, payload, ttlMs) =>
        store.set(tenantId, key, payload, ttlMs),
      'fail-closed': async (store, tenantId, key, payload, ttlMs) => {
        const landed = await store.setShared(tenantId, key, payload, ttlMs)
        const { refuse, reachedSharedTier } = this.#judgeSharedWrite(
          landed,
          await store.hasSharedTier(tenantId)
        )
        outcome.reachedSharedTier = reachedSharedTier
        if (refuse !== null) {
          // THE REASON IS RECORDED BEFORE IT IS THROWN, and that is a repair rather than a
          // belt-and-braces. The first version argued that the resilience seam lets a fail-closed
          // throw out unchanged, so the tier's own sentence would survive both frames. The closing
          // round of 2026-11-20 ran it against the REAL `ResilienceService` and it does not: that
          // seam catches ANY throw from `run`, reads `recovers: false` for this policy, and throws a
          // `DependencyUnavailableException` of its own, so `#writeEntry`'s catch sees a
          // non-`AIException` and produces the generic sentence. The code was right and the only
          // operator-facing pointer to the escape hatch was unreachable in every wiring but the test
          // double, on exactly the path the hatch exists for. So the sentence travels out of band,
          // where no collaborator can discard it.
          outcome.reason = refuse
          throw new AIException(
            'idempotency_store_unavailable',
            `Refusing to hold the answer: ${refuse}`
          )
        }
      },
    }
    return writers[policy]
  }

  /**
   * The epoch read one policy performs, out of a total `Record` over `FailurePolicy`.
   *
   * The fail-closed arm passes the local layer, which is what makes `'0'` mean "the shared tier says
   * nobody has bumped this" instead of "this process has not seen a bump". Reached only through
   * {@link #currentEpoch}, so the two arms cannot drift from the write's.
   */
  #readerFor(policy: FailurePolicy, cause: { reason: string | null }): StoreRead {
    const readers: Record<FailurePolicy, StoreRead> = {
      'fail-open': async (store, tenantId, key) => normaliseEpoch(await store.get(tenantId, key)),
      'fail-open-announced': async (store, tenantId, key) =>
        normaliseEpoch(await store.get(tenantId, key)),
      'fail-closed': async (store, tenantId, key) => {
        // THE ONE FACT, READ ON BOTH SIDES. Where this process has no shared tier the local layer
        // IS the fleet, so the fail-closed read takes it, which is what the fail-closed WRITE
        // already does on such a host. The first version of this arm asked `getShared`
        // unconditionally, and the closing round of 2026-11-20 found what that costs from four
        // sides: on a no-peer host the shared read answers a confirmed ABSENCE, which became `'0'`,
        // which pinned the fail-closed keyspace to the never-bumped epoch, so a purge reported
        // success while the review hold stayed collectable for ever and a `fail-closed` replay
        // policy lost its replay protection permanently. The two halves of one keyspace disagreed
        // about which layer this deployment's answers live in, and `hasSharedTier` is the sentence
        // they now both read.
        if (!(await store.hasSharedTier(tenantId))) {
          return normaliseEpoch(await store.get(tenantId, key))
        }
        const found = await store.getShared(tenantId, key)
        if (found.tier === 'unreachable') cause.reason = found.reason
        // `unreachable` is NOT an absence and must not become `'0'`: a fail-closed reader that
        // turned "I could not look" into "never bumped" would address entries under the pre-purge
        // epoch, which is the privacy-critical direction `#currentEpoch`'s docblock names.
        return found.tier === 'unreachable' ? null : normaliseEpoch(found.value)
      },
    }
    return readers[policy]
  }

  /**
   * The entry key for a scope under an epoch. Pure; exposed for key-scoping specs.
   *
   * The domain leads the MAC input, so two scopes that agree on every other field
   * still hash apart. The preimage comes from {@link macPreimage} and the segments
   * are positional, so no value of any of them can reach into its neighbour.
   *
   * THE ENUMERATION THAT USED TO SIT HERE IS DELETED RATHER THAN CORRECTED, and that
   * is D9-I3. It said `\n` separated the segments and that none of them could contain
   * one, then listed why: a closed union, a validated UUID, "the principal is a hash",
   * and a printable-ASCII header check. Two of those four were false. The principal is
   * `String(...)` off the host's own `resolvePrincipal` hook, which this package does
   * not own and does not validate, and `sessionId` was not in the list at all although
   * it is the one segment a CLIENT writes, checked only for type and a 1-to-200 length.
   * So the separator WAS the injection, for any host whose hook returns a
   * newline-bearing value. A promise with no mechanism is replaced by a mechanism with
   * no promise to keep, which is why there is nothing left here to enumerate.
   *
   * `sessionId ?? null` AND NOT `?? ''`, which is the second collision this rail closed and the one
   * no lens named. Under the old spelling an ABSENT session and an EMPTY one were the same five
   * bytes, so a principal with no session shared an address with one carrying an empty session id,
   * and the first reply either of them cached was replayed to the other. `null` and `""` are
   * different JSON. It sits here rather than beside the segment it describes because the mutant that
   * reproduces the defect has to anchor on text that survives comment stripping, so the preimage
   * call is kept clear of prose.
   *
   * CHANGING WHAT GOES INTO THIS MAC IS A DEPLOYMENT EVENT, not a refactor. Every
   * address moves at once, so during a rolling deploy the two binaries cannot see each
   * other's entries. For a `client` entry that is a cold cache and nobody notices. For
   * a `hold` it is not: the address is held for six minutes BY A PERSON, and the miss
   * path is `tool_confirmation_invalid` — 403, fatal, "submit the document again". So
   * every approval that crosses versions during the rollout burns an extraction the
   * tenant already paid for, and it reads as expired tokens rather than as a deploy.
   *
   * Two ways out, and the choice is the only thing that needs thinking about:
   *
   *  - Drain the review window. Holds live at most {@link AI_MAX_RESIDUAL_TTL_MS}, so a
   *    rollout that starts with no outstanding 428s and finishes inside one window
   *    cannot strand anything.
   *  - Or ship the read before the write: teach the new binary to look a hold up under
   *    both addresses, deploy that, change the write in the release after.
   *
   * Adding `domain` was itself such a change, and it was safe only because it predates
   * any published release. The next one will look equally harmless.
   */
  entryKey(scope: AiIdempotencyScope, epoch: string): string {
    const mac = createHmac('sha256', this.#macKey)
      .update(
        macPreimage([
          scope.domain,
          scope.tenantId,
          scope.principal,
          scope.sessionId ?? null,
          scope.headerKey,
        ]),
        'utf8'
      )
      .digest('hex')
    return `${KEY_PREFIX}:${epoch}:${mac}`
  }

  /**
   * The v1 entry key: the address a hold written by the PREVIOUS binary sits at.
   *
   * DELETE THIS IN THE RELEASE AFTER THE ONE THAT SHIPS IT, together with
   * `#durableAddresses`'s second element and `check-ai-entrykey-no-joiner.mjs`'s caller count. That
   * sentence is a ticket and not a mechanism, and it is written as a ticket on purpose: nothing in
   * the build knows when a rolling deploy finished, so a dated comment would be a promise with
   * nothing forcing it. What makes the window small enough to reason about is
   * {@link AI_MAX_RESIDUAL_TTL_MS}: a hold lives at most that long, so one window after the rollout
   * completes there is nothing left at a v1 address for anyone to read.
   *
   * It exists because D9-I3 moves EVERY address at once. During a rolling deploy the two binaries
   * cannot see each other's entries, and for a `client` entry that is a cold cache nobody notices.
   * For a `hold` it is a fatal 403 `tool_confirmation_invalid` telling a person to submit the
   * document again, so every approval in flight across the rollout would burn an extraction the
   * tenant already paid for, and it would read as expired tokens rather than as a deploy. Shipping
   * the READ first, in its own release, is the route the deployment paragraph below offers and the
   * one that was taken.
   *
   * THE JOINER IS DELIBERATELY STILL HERE, which is the one place in this file where that is true.
   * This function must reproduce the old preimage byte for byte or it addresses nothing, so it is
   * the v1 spelling frozen rather than code anybody should copy. `check-ai-entrykey-no-joiner.mjs`
   * does not reach it, and that is by construction rather than by an exemption: the scan names
   * `entryKey` and this is not that function. An exemption list would have hollowed the rule out.
   */
  #legacyEntryKeyV1(scope: AiIdempotencyScope, epoch: string): string {
    const mac = createHmac('sha256', this.#macKey)
      .update(
        `${scope.domain}\n${scope.tenantId}\n${scope.principal}\n${scope.sessionId ?? ''}\n${scope.headerKey}`
      )
      .digest('hex')
    return `${KEY_PREFIX}:${epoch}:${mac}`
  }

  /**
   * The addresses a DURABLE read tries, current first.
   *
   * A list rather than a flag, because a flag would make the read's shape depend on a boolean that
   * says nothing about what it is reading, and because this is the only caller that gets a second
   * address: `lookup`, the replay path, passes one, so a cold replay cache stays a cold replay cache
   * and no client read pays for the migration.
   *
   * THE SECOND ADDRESS IS SELF-DISARMING AND THAT IS WHY THIS SHIPS GREEN. While `entryKey` still
   * carries the v1 preimage the two mints agree, the comparison drops the duplicate, and this
   * release performs exactly the reads it performed before: the release is deployable with no
   * behaviour change at all, which is the whole claim a read-before-write rollout rests on. The day
   * the write changes they diverge and the fallback starts doing work, with no second edit here.
   */
  #durableAddresses(scope: AiIdempotencyScope, epoch: string): readonly string[] {
    const current = this.entryKey(scope, epoch)
    const legacy = this.#legacyEntryKeyV1(scope, epoch)
    return current === legacy ? [current] : [current, legacy]
  }

  /** The operation MAC for a descriptor, under this service's derived operation key. */
  operationMac(op: AiOperationDescriptor): string {
    return operationMac(this.#opMacKey, op)
  }

  /**
   * A cached completed response for this scope AND this operation, or null. Null
   * on ANY doubt: store outage, unreadable epoch, corrupt JSON, unknown shape, a
   * stored v1 entry.
   *
   * The one exception to fail-open is a real key-reuse violation: an entry that
   * parses, is current, and was produced by a DIFFERENT operation throws
   * `idempotency_key_reused` (422). Folding the operation into the entry KEY
   * instead would have turned the violation into a cache miss, so both requests
   * would run and the client would keep believing it had retry safety it never
   * had. A violation has to be observable, not dissolved.
   */
  async lookup<K extends CachedResponseKind>(
    scope: AiIdempotencyScope,
    opMac: string,
    expect: AiCachedResponseExpectation<K>
  ): Promise<Extract<CachedAiResponse, { kind: K }> | null> {
    // Mapped, not raw. The policy here is the HOST's (`resilience.idempotency.policy`),
    // and a host that chose `fail-closed` was getting the kernel's own
    // `DependencyUnavailableException` straight out of this call: not an `AIException`,
    // so the gate chain did not render it as one of this package's refusals, no AI
    // audit row was written for it, and the client saw a generic 503 with none of the
    // code that tells it whether retrying is worth anything. The refusal is the host's
    // decision and stands; only its shape was wrong.
    return this.#readMapped(
      scope,
      opMac,
      expect,
      this.#outagePolicy,
      'A replay could not be checked: the idempotency store did not answer. This can be ' +
        'tried again.',
      (epoch) => [this.entryKey(scope, epoch)]
    )
  }

  /**
   * The same read, but an outage RAISES instead of resolving to "not there".
   *
   * The mirror of {@link saveDurable}, and it exists for the same entry. The review
   * hold is written fail-closed on the grounds that there is no useful degraded mode
   * for "we told the client to come back for something we did not keep" — and then it
   * was read on the replay cache's policy, which defaults to fail-open and whose
   * degraded value is null. The caller cannot tell that null from an expired entry, so
   * a Redis blip during an approval was read as "the answer is gone", answered with a
   * FATAL 403 telling the person to submit the document again, and the paid extraction
   * plus the human decision were both discarded while the hold sat in the store,
   * collectable, for another four minutes.
   *
   * Fail-open is right for a replay cache, where a skipped replay simply runs the
   * operation again. A hold cannot run again: that is the whole reason it is a hold.
   * So this one refuses with a retryable 503 and lets the person try the same token in
   * a moment, which is the outcome the fatal branch was meant to be reserved for.
   */
  async lookupDurable<K extends CachedResponseKind>(
    scope: AiIdempotencyScope,
    opMac: string,
    expect: AiCachedResponseExpectation<K>
  ): Promise<Extract<CachedAiResponse, { kind: K }> | null> {
    return this.#readMapped(
      scope,
      opMac,
      expect,
      'fail-closed',
      'The held answer could not be read: the idempotency store did not answer. The ' +
        'confirmation is still valid, so this can be tried again.',
      (epoch) => this.#durableAddresses(scope, epoch)
    )
  }

  /**
   * The read, with whatever the resilience seam threw mapped back into the AI code
   * space. Under `fail-open` nothing reaches the catch, so this is the identity; under
   * `fail-closed` it is the difference between one of this package's refusals and a
   * kernel exception nobody downstream is expecting.
   */
  async #readMapped<K extends CachedResponseKind>(
    scope: AiIdempotencyScope,
    opMac: string,
    expect: AiCachedResponseExpectation<K>,
    policy: FailurePolicy,
    message: string,
    addresses: (epoch: string) => readonly string[]
  ): Promise<Extract<CachedAiResponse, { kind: K }> | null> {
    try {
      return await this.#read(scope, opMac, expect, policy, message, addresses)
    } catch (error) {
      // A key-reuse violation is a decision this read made, not a rail that failed,
      // and it must keep its own code all the way out.
      if (error instanceof AIException) throw error
      throw new AIException('idempotency_store_unavailable', message)
    }
  }

  async #read<K extends CachedResponseKind>(
    scope: AiIdempotencyScope,
    opMac: string,
    expect: AiCachedResponseExpectation<K>,
    policy: FailurePolicy,
    /**
     * The caller's own sentence, carried one frame further than the mapping above.
     * This branch used to state the DURABLE caller's wording unconditionally, and the
     * replay-check caller reaches it too the moment a host sets
     * `resilience.idempotency.policy: 'fail-closed'` — so a client whose replay lookup
     * hit a bad epoch was told "the confirmation is still valid" when it had no
     * confirmation at all. Parameterising the mapping and not this was stopping one
     * frame short of where the sharing actually is.
     */
    message: string,
    /**
     * The addresses to try, current first, derived from the epoch this read resolved.
     *
     * A function of the epoch rather than a list, because the epoch is resolved INSIDE this method
     * and a caller cannot know it. The durable caller is the only one that passes more than one;
     * see `#durableAddresses` for why that second address disarms itself.
     */
    addresses: (epoch: string) => readonly string[]
  ): Promise<Extract<CachedAiResponse, { kind: K }> | null> {
    // Only the store reads are guarded by the resilience policy; `parseCachedResponse`
    // stays outside it, so a corrupt cached JSON remains a plain miss (null) and never
    // rides the resilience path. Fail-open resolves an outage to no replay; fail-closed
    // lets the outage throw, which is the whole point of routing this through a policy
    // instead of a swallow-everything catch.
    const readCause: { reason: string | null } = { reason: null }
    const epoch = await this.#currentEpoch(scope.tenantId, policy, readCause)
    if (epoch === null) {
      // Under fail-closed this is the store answering with something that is not an
      // epoch. Returning null would hand the durable caller the one answer it must
      // never be given on doubt: "there is nothing here".
      switch (policy) {
        case 'fail-closed':
          throw new AIException(
            'idempotency_store_unavailable',
            readCause.reason === null
              ? `${message} (the store answered with something that is not an epoch)`
              : `${message} (the shared tier could not be read: ${readCause.reason})`
          )
        // The two open postures share this arm, which is sol's own shape in
        // `middleware/rate_limit_middleware.ts`: `fail-open-announced` is fail-open plus who gets
        // told, and this package has no louder channel here than the guard event the caller
        // already emits, so what the name buys is that ops read the posture the host chose.
        case 'fail-open':
        case 'fail-open-announced':
          return null
        default:
          return assertNever(policy, 'ai idempotency epoch failure policy')
      }
    }
    // EVERY ADDRESS GOES THROUGH THE RESILIENCE SEAM, one read each, and the loop stops at the
    // first one that answers with an entry. It must not stop at the first one that THROWS: under
    // fail-closed a store outage on the current address has to refuse rather than fall through to
    // the legacy address, because falling through would turn "I could not read" into "it is not
    // here", which is the conflation this whole rail exists to remove. `#runResilient` is what
    // decides that, per policy, so the loop simply does not catch.
    let raw: string | undefined | null = null
    for (const address of addresses(epoch)) {
      raw = await this.#runResilient<string | undefined | null>({
        dependency: AI_RESILIENCE_DEPENDENCY_REDIS,
        operation: AI_RESILIENCE_OP_IDEMPOTENCY_LOOKUP,
        policy,
        tenantId: scope.tenantId,
        fallback: () => null,
        run: () => this.#store.get(scope.tenantId, address),
      })
      if (typeof raw === 'string') break
    }
    if (typeof raw !== 'string') return null
    const cached = parseCachedResponse(raw)
    if (cached === null) return null
    // Plain `===`, deliberately not timingSafeEqual: the attacker supplied the body
    // this MAC is over, so they already know their own value. There is no secret to
    // learn from the comparison time.
    if (cached.op !== opMac) {
      emitAiGuardEvent('guard.ai_idempotency_conflict', {
        tenantId: scope.tenantId,
        metadata: { op: expect.op },
      })
      throw new AIException(
        'idempotency_key_reused',
        'Refusing the request: this Idempotency-Key was already used for a different ' +
          'operation. Retry with a fresh key, or re-send the original request.'
      )
    }
    // Past the MAC check the shape is already implied: `op` is inside the MAC, so a
    // chat entry cannot answer an extract lookup. A mismatch here therefore means a
    // code change broke that correspondence, and the safe direction is the one this
    // whole module runs on: no replay, run the operation normally. Throwing would
    // turn a library bug into a client-visible 422 on a request that is perfectly
    // valid.
    if (cached.kind !== expect.kind) return null
    return cached as Extract<CachedAiResponse, { kind: K }>
  }

  /**
   * Persist a completed response for replay. Skips when the payload exceeds the
   * byte cap or the store misbehaves: caching is best-effort and must never fail a
   * stream that already succeeded.
   *
   * IT USED TO SAY "SILENTLY SKIPS" AND MEANT IT, which is the half X6 removes. The
   * skip stays, because the alternative is failing a request whose answer was
   * computed and paid for; what is gone is the silence. An `Idempotency-Key` is a
   * promise that a retry is free, and an entry that was never written turns it into
   * a promise the deployment cannot keep, at full provider price, on exactly the
   * largest answers. Boot refuses the configuration where that is CERTAIN, through
   * the `answer-cache` relation; this reports the one where it merely happened.
   *
   * Use {@link saveDurable} instead whenever something downstream will be told the
   * entry exists. This one CANNOT report failure, by design, so a caller that acts on
   * a successful return is acting on nothing.
   *
   * `ttlMs` overrides the service's replay window for one entry. It exists for the
   * 428 review challenge, which is best-effort like any cached response but has to
   * outlive the token it carries: replaying the challenge is the only thing that
   * stops a lost 428 from becoming a second paid extraction with a second live
   * confirmation over an independently sampled answer. Absent, the service window
   * applies, which is right for every ordinary answer.
   */
  async save(
    scope: AiIdempotencyScope,
    response: CachedAiResponse,
    options: { readonly ttlMs?: number } = {}
  ): Promise<void> {
    const payload = JSON.stringify(response)
    const bytes = Buffer.byteLength(payload, 'utf8')
    if (bytes > this.#maxBytes) {
      emitAiGuardEvent('guard.ai_idempotency_entry_oversized', {
        tenantId: scope.tenantId,
        // Counts and the entry's SHAPE, never its body. `kind` is the discriminant,
        // which is what tells an operator whether it is the extraction answers or
        // the replayed SSE frames that stopped fitting, and those are different
        // conversations with different fixes.
        metadata: { bytes, cap: this.#maxBytes, kind: response.kind },
      })
      return
    }
    // Save is best-effort by contract (it must never fail a stream that already
    // succeeded), so it stays `fail-open` regardless of the configured read policy:
    // both the epoch read and the write skip silently on an outage.
    const epoch = await this.#epochBestEffort(scope.tenantId)
    if (epoch === null) return
    await this.#writeEntry(
      scope.tenantId,
      this.entryKey(scope, epoch),
      payload,
      { kind: 'content', lifetime: { ttlMs: options.ttlMs ?? this.#ttlMs } },
      'fail-open'
    )
  }

  /**
   * The tenant's remembered questions, newest first, or an empty list on any doubt.
   *
   * Fail-open in every direction, on the same reasoning the replay read is: a
   * similarity index that cannot be read means the next request asks the provider,
   * which is what would have happened without this feature at all. There is no
   * degraded mode worth inventing for a cache.
   *
   * The read is deliberately NOT routed through the host's configured idempotency
   * policy. A host that chose `fail-closed` did so about REPLAYS, where refusing is
   * the honest answer to "did this already happen"; this index answers "is there
   * something like this lying around", and there is no request a Redis blip should
   * turn into a 503 because an optimisation could not run.
   */
  async readSemanticIndex(tenantId: string): Promise<readonly AiSemanticIndexEntry[]> {
    const epoch = await this.#epochBestEffort(tenantId)
    if (epoch === null) return []
    let raw: string | undefined | null
    try {
      raw = await this.#runResilient<string | undefined | null>({
        dependency: AI_RESILIENCE_DEPENDENCY_REDIS,
        operation: AI_RESILIENCE_OP_IDEMPOTENCY_LOOKUP,
        policy: 'fail-open',
        tenantId,
        fallback: () => null,
        run: () => this.#store.get(tenantId, semanticIndexKey(epoch)),
      })
    } catch {
      return []
    }
    if (typeof raw !== 'string') return []
    return parseSemanticIndex(raw, this.#now())
  }

  /**
   * Remember one question, dropping the oldest when the ring is full.
   *
   * Read-modify-write over a single key, and the lost update that implies is ACCEPTED
   * rather than overlooked. Two requests that finish at the same moment can each read
   * the ring before the other writes, and the second write wins: the first question is
   * forgotten. What that costs is one future cache miss, which is one provider call
   * that would have happened anyway a minute ago. It cannot produce a wrong answer,
   * cross a tenant or resurrect a purged entry, because the losing write is simply not
   * there afterwards. Buying atomicity here would mean a Lua script, a second store
   * seam and a lock on the request path, all to protect a hit rate.
   *
   * Best-effort like {@link save} and for the same reason: this runs after a response
   * the client already received, so nothing it does may fail that request.
   */
  /**
   * Write the shared answer and the row that addresses it, in one call, off one clock read.
   *
   * N5. These were two calls at one site, and the site evaluated `resolveSemanticCacheTtlMs` TWICE,
   * once for each. Two facts that must agree, computed independently, next to each other: the kind
   * of thing that stays correct exactly as long as nobody edits one line. Collapsing them here is
   * the difference between installing the pattern at the seam that owns it and installing it at the
   * site that happens to call it.
   *
   * ONE CLOCK READ, and it is the injected one. `notAfter` is `now() + ttlMs` for the row, and the
   * answer is written under a plain `{ttlMs}` duration rather than a deadline, which is deliberate:
   * routing this through `remainingLifetimeMs` would add a typed throw to a path that runs AFTER the
   * client already has its answer and that the chat controller awaits unguarded once the SSE stream
   * has ended. That was the first design's mistake, it was caught by a human, and
   * `check-ai-notafter-single-producer` makes it a red build now.
   *
   * FAIL-OPEN, UNCHANGED, AND DELIBERATELY NOT MADE THROWABLE. The one thing this mechanism must not
   * do is add a failure mode to a best-effort path. Both writes go through the fail-open writer and
   * both swallow, exactly as the two calls did.
   *
   * **What this does not close**, stated rather than implied: the expiry filter is behaviour and not
   * a type, since nothing at the type level forces a reader to apply it, so the mutant spec is its
   * whole enforcement. And the read-modify-write lost update on the ring is untouched, which is an
   * accepted trade with a written argument one method up.
   */
  async rememberShareable(
    scope: AiIdempotencyScope,
    response: CachedAiResponse,
    draft: AiSemanticIndexDraft,
    options: { readonly ttlMs: number; readonly maxEntries: number }
  ): Promise<void> {
    // The one read. Everything below is stamped from it, so the answer and the row that points at
    // it cannot disagree about when they stop being true.
    const stampedAt = this.#now()
    await this.save(scope, response, { ttlMs: options.ttlMs })

    const epoch = await this.#epochBestEffort(scope.tenantId)
    if (epoch === null) return
    const entry: AiSemanticIndexEntry = { ...draft, notAfter: stampedAt + options.ttlMs }
    const existing = await this.readSemanticIndex(scope.tenantId)
    // Newest first, and the same question re-asked REPLACES its old row rather than
    // adding a second one. Without that, a popular question would fill the ring with
    // copies of itself and evict every other question in the tenant, which is the one
    // access pattern this cache is built for.
    const next = [entry, ...existing.filter((e) => e.mac !== entry.mac)].slice(
      0,
      options.maxEntries
    )
    const payload = JSON.stringify({ v: AI_SEMANTIC_INDEX_VERSION, entries: next })
    if (Buffer.byteLength(payload, 'utf8') > this.#maxBytes) return
    // Through the SAME writer as an answer, deliberately. This is a derived copy of
    // recent questions living in the tenant's keyspace, so the published retention bound
    // has exactly as much business governing it, and a second write path here is how
    // that bound would go back to being a convention. The guard that noticed is the one
    // written after the bound was deleted from the best-effort writer and nothing
    // turned red.
    await this.#writeEntry(
      scope.tenantId,
      semanticIndexKey(epoch),
      payload,
      { kind: 'content', lifetime: { ttlMs: options.ttlMs } },
      'fail-open'
    )
  }

  /**
   * Persist an entry that something downstream is about to be TOLD exists, with a
   * lifetime the caller chooses, and fail loudly when it does not land.
   *
   * The mirror image of {@link save} in both respects, because the human-review hold
   * needs the opposite of what a replay cache needs:
   *
   * - **It can fail.** `save` swallows an oversized payload and a store outage and
   *   returns `void`, so a caller cannot tell a stored answer from a lost one. The
   *   hold minted a confirmation token and returned a 428 on the strength of a call
   *   that could not report anything, which meant a person could read a summary,
   *   agree, and be told to submit the document again for an answer that was never
   *   written. The failure landed on them, which is exactly what the ordering was
   *   supposed to prevent.
   * - **It sets its own TTL.** The service-wide `#ttlMs` is a replay window (60s by
   *   default); an approval window is a human one. Passing it explicitly is what lets
   *   {@link AI_REVIEW_HOLD_TTL_MS} be derived from the token's life instead of
   *   inheriting a number that has nothing to do with it.
   *
   * Throws rather than returning a boolean: a caller that must not proceed is better
   * served by an exception it cannot ignore than by a result it can forget to read.
   * Two codes, because the two ways to fail want opposite things from the caller.
   * `idempotency_store_unavailable` (503, retryable) is a rail that is down and will
   * come back. `held_answer_too_large` (500, fatal) is the answer's own size, which
   * a retry reproduces exactly while paying the provider again.
   */
  async saveDurable(
    scope: AiIdempotencyScope,
    response: CachedAiResponse,
    options: AiEntryLifetime
  ): Promise<void> {
    const payload = JSON.stringify(response)
    if (Buffer.byteLength(payload, 'utf8') > this.#maxBytes) {
      // A DIFFERENT code from the two below, because this one is not an outage and
      // never becomes one: the store is healthy and the answer still does not fit.
      // Sharing `idempotency_store_unavailable` here told the caller to retry a thing
      // that cannot succeed, and each retry re-runs the extraction at full price.
      throw new AIException(
        'held_answer_too_large',
        'Refusing to hold the answer: it is larger than the idempotency store accepts, so ' +
          'a confirmation minted for it could never be collected. Lower ' +
          'ai.extract.maxOutputChars, or shorten what the review rules write.'
      )
    }
    // Fail-CLOSED on both reads and writes, deliberately against `save`'s contract and
    // against the host's configured read policy: there is no useful degraded mode for
    // "we told the client to come back for something we did not keep".
    //
    // Both are wrapped, because fail-closed does NOT route through `fallback`: the
    // kernel service throws DependencyUnavailableException and the passthrough default
    // rethrows the raw store error (resilience_seam.ts documents both). A `fallback`
    // that throws here would be dead code, and the AIException the docs promise would
    // never reach the client or the audit row. This is the ai_rate_limiter.check()
    // idiom: guard the store op, then map whatever the seam threw back into the AI
    // code space so it stays total.
    const epoch = await this.#epochForHold(scope.tenantId)
    await this.#writeEntry(
      scope.tenantId,
      this.entryKey(scope, epoch),
      payload,
      { kind: 'content', lifetime: options },
      'fail-closed'
    )
  }

  /**
   * The epoch read of a best-effort write or read: null on any doubt, and it cannot
   * throw.
   *
   * The mirror of {@link #epochForHold}, and it exists because the promise those callers
   * make is stronger than the one `fail-open` delivers. `fail-open` is a policy the
   * resilience SEAM is asked to honour, and the seam is an injected collaborator: the
   * kernel's `ResilienceService` today, something else tomorrow. A seam that throws
   * anyway would have escaped straight out of `save`, whose whole contract is that it
   * never fails a stream that already succeeded, and out of the similarity index write,
   * which runs after the client already has its answer.
   *
   * `#writeEntry` already carries that doubt for the WRITE, with the reasoning written
   * on it. This is the same doubt for the epoch read in front of it, which was the half
   * still resting on the seam behaving. A resilience spec injecting a broken seam found
   * it, which is precisely the fault a passthrough double cannot produce.
   */
  async #epochBestEffort(tenantId: string): Promise<string | null> {
    try {
      return await this.#currentEpoch(tenantId, 'fail-open')
    } catch {
      return null
    }
  }

  /** The epoch read of a durable write, with the seam's throw mapped into the AI code space. */
  async #epochForHold(tenantId: string): Promise<string> {
    // WHY THE SLOT: the fail-closed reader folds a shared tier it could not reach into the same
    // `null` a non-string stored value produces, so the branch below used to tell an operator
    // meeting a Redis outage to go looking for a corrupt value. The closing round of 2026-11-20
    // measured it: on a blip this refused with "answered with something that is not an epoch" while
    // nothing had answered with anything. Before this rail the store's throw reached the catch and
    // the message was accurate, so this is a diagnostic the repair itself broke.
    const cause: { reason: string | null } = { reason: null }
    let epoch: string | null
    try {
      epoch = await this.#currentEpoch(tenantId, 'fail-closed', cause)
    } catch {
      throw new AIException(
        'idempotency_store_unavailable',
        'Refusing to hold the answer: the idempotency store did not answer, so the held ' +
          'answer could not be addressed.'
      )
    }
    // Reachable without a throw when the store answers with a non-string: `#currentEpoch`
    // maps that to null rather than guessing an epoch, and guessing is what would serve
    // a pre-purge entry after an erasure.
    if (epoch === null) {
      throw new AIException(
        'idempotency_store_unavailable',
        cause.reason === null
          ? 'Refusing to hold the answer: the idempotency store answered with something that ' +
              'is not an epoch, so the held answer could not be addressed.'
          : 'Refusing to hold the answer: the idempotency store could not be read past this ' +
              `process's own memory, so the held answer could not be addressed (${cause.reason}).`
      )
    }
    return epoch
  }

  /**
   * The only place a VALUE is written into this keyspace, under either policy, and
   * therefore the only place the retention bound has to be remembered.
   *
   * It takes a resolved key rather than a scope so that everything this service stores
   * can go THROUGH it instead of beside it. The similarity index is not an entry and has
   * no scope, but it is a derived copy of recent questions sitting in the tenant's
   * keyspace, so it owes the bound exactly what an answer owes it; a writer that could
   * only address scoped entries would have forced the index to write itself, which is
   * how the bound stopped being a mechanism the last time.
   *
   * There used to be two writers with the same six lines and one difference, and each
   * applied {@link assertResidualBound} to its own argument. That made the bound a
   * convention rather than a mechanism: removing it from `save` left every spec green,
   * because no case drove an over-long lifetime through the best-effort path and the
   * architectural scan reads the last argument of `#store.set(`, which is still called
   * `ttlMs` with the assertion gone. There is nothing to remove now.
   *
   * The lifetime is resolved HERE rather than by the caller, and that is the point of
   * taking an {@link AiEntryLifetime} instead of a number. A deadline resolved before
   * `saveDurable` was called spent the epoch read inside its own window, so the entry
   * outlived what it carried by a Redis round trip — the same defect the deadline was
   * introduced to remove, one term smaller. By here the epoch read is done and only the
   * seam's own overhead and the `set` itself remain, which is irreducible while the
   * store speaks in durations rather than absolute expiries.
   *
   * Both rules are applied BEFORE the try, deliberately. They report a programming
   * error and a dead capability respectively, and both must escape as themselves;
   * mapping either to the store's outage code would tell a caller to retry a call that
   * cannot succeed, which is the exact confusion the oversize branch of
   * {@link saveDurable} exists to avoid.
   */
  async #writeEntry(
    tenantId: string,
    key: string,
    payload: string,
    subject: AiWriteSubject,
    policy: FailurePolicy,
    outcome: AiWriteOutcome = { reason: null, reachedSharedTier: false }
  ): Promise<void> {
    // THE BOUND IS APPLIED TO CONTENT AND THE EPOCH IS EXEMPT BY NAME, which is N2's whole move: the
    // exemption used to be a second writer that simply did not call this, so the bound was a
    // convention. An `'epoch'` subject carries no lifetime at all, so there is nothing to bound and
    // nothing to forget, and its duration is derived here from two named constants rather than from
    // a floor and a multiplier inlined at the one site that used them.
    const bounded =
      subject.kind === 'content'
        ? assertResidualBound(resolveEntryLifetimeMs(subject.lifetime))
        : Math.max(
            AI_IDEMPOTENCY_EPOCH_TTL_FLOOR_MS,
            this.#ttlMs * AI_IDEMPOTENCY_EPOCH_TTL_MULTIPLE
          )
    // The fail-closed arm's own sentence, carried out of band so no collaborator can discard it.
    // The real resilience seam does discard the exception: measured on 2026-11-20, it catches any
    // throw from `run` and raises a `DependencyUnavailableException` of its own under this policy,
    // which left the catch below producing a generic message and the escape hatch undiscoverable.
    try {
      await this.#runResilient<void>({
        dependency: AI_RESILIENCE_DEPENDENCY_REDIS,
        operation: AI_RESILIENCE_OP_IDEMPOTENCY_SAVE,
        policy,
        tenantId,
        // Under fail-open a skipped write IS the contract, so this returns. Under
        // fail-closed the seam throws instead of calling this, which its own docblock
        // says — but a seam is an injected collaborator, and the swallow eleven lines
        // below exists precisely because this package does not rest a promise on one
        // honouring its contract. The same doubt cuts both ways: a seam that routes
        // fail-closed failures through `fallback` would otherwise turn a lost durable
        // write into a success, hand out a live token for a hold that was never
        // stored, and reproduce the defect `saveDurable` exists to make impossible.
        fallback: () => {
          switch (policy) {
            // The two open postures share this arm, which is sol's own shape in
            // `middleware/rate_limit_middleware.ts`: `fail-open-announced` is fail-open plus who gets
            // told, and this package has no louder channel here than the guard event the caller
            // already emits, so what the name buys is that ops read the posture the host chose.
            case 'fail-open':
            case 'fail-open-announced':
              return undefined
            case 'fail-closed':
              throw new AIException(
                'idempotency_store_unavailable',
                'Refusing to hold the answer: the idempotency store rejected the write.'
              )
            default:
              return assertNever(policy, 'ai idempotency durable-write failure policy')
          }
        },
        run: () => this.#writerFor(policy, outcome)(this.#store, tenantId, key, payload, bounded),
      })
    } catch (error) {
      // `save` promises never to fail a stream that already succeeded, and that promise
      // should not rest on an injected seam honouring its own contract. A fail-open
      // write that throws anyway is swallowed here, where the promise is made.
      switch (policy) {
        // The two open postures share this arm, which is sol's own shape in
        // `middleware/rate_limit_middleware.ts`: `fail-open-announced` is fail-open plus who gets
        // told, and this package has no louder channel here than the guard event the caller
        // already emits, so what the name buys is that ops read the posture the host chose.
        case 'fail-open':
        case 'fail-open-announced':
          return
        case 'fail-closed':
          if (error instanceof AIException) throw error
          throw new AIException(
            'idempotency_store_unavailable',
            outcome.reason === null
              ? 'Refusing to hold the answer: the idempotency store rejected the write.'
              : `Refusing to hold the answer: ${outcome.reason}`
          )
        default:
          return assertNever(policy, 'ai idempotency save failure policy')
      }
    }
  }

  /**
   * The purge seam: rotate the tenant's epoch so every cached response
   * becomes unreachable immediately (their TTLs reap the bytes). Unlike the
   * cache ops this is FAIL-CLOSED: a GDPR purge that silently did nothing would
   * be a compliance bug, so the caller must see it.
   *
   * WHAT THIS DOCBLOCK CLAIMED UNTIL 2026-11-20 AND WHY IT WAS FALSE, which is worth more than the
   * repair. It said the rotation was "fail-closed VERIFIABLY", on the argument that a `set` a
   * misbehaving store silently no-ops resolves without throwing, so the epoch is read back and
   * "a store outage (the `set` or the read-back throws) or an unconfirmed value both throw, never a
   * false success". Every clause of that was true of the code and false of the deployment, because
   * BOTH halves of it ran against the same process's local memory layer:
   *
   *   - The `set` reached `cacheFor(tenant).write`, whose stack has an L1 in front of Redis.
   *     Measured on `bentocache@1.6.1`: a remote fault is swallowed into a fallback exactly when
   *     the stack has a local layer to fall back on, so with Redis down the write RESOLVED, having
   *     landed in this process and nowhere else.
   *   - The read-back was `get`, which is `local-first`, so it was answered by the very L1 entry
   *     the line above had just written. `confirmed === epoch` was therefore true by construction,
   *     for any store, in any state, including a dead one.
   *
   * So the one path in this package that a compliance obligation hangs off reported success having
   * rotated an epoch that no other pod could see, while every other process went on serving
   * pre-purge answers under the old one. Nothing could notice: this is round 1's location 61, and
   * the three cases in `security_idempotency_epoch_readback.spec.ts` were green throughout because
   * all three drove it with a store whose `get` does not reflect its own `set`, which is a state the
   * real wiring cannot be in.
   *
   * WHAT MAKES IT TRUE NOW is that the confirmation is a read the local layer cannot answer.
   * `getShared` goes through sol's `shared-only` mode, a stack built with no local driver at all, so
   * a confirmed rotation means the bytes are in the tier the rest of the fleet reads. A dead shared
   * layer comes back `unreachable` and refuses rather than confirming, and a value that is absent or
   * is not the one just written refuses as before. The price is declared rather than hidden: on a
   * host running without the cache peer there is no shared tier to confirm anything, so this call
   * refuses every time, and a purge on such a host cannot be completed until the peer is installed.
   * That is the posture `TenantQueue`'s row in `12-contracts.md` section 4 already took for the same
   * reason, and the alternative was to let one process's own memory certify a fleet-wide erasure,
   * which is the defect above.
   *
   * WHAT D9-I1 ADDED ON TOP, AND THE ONE PLACE IT DIVERGES FROM ITS OWN DESIGN. The write is
   * `setShared` now, so the rotation is confirmed TWICE by two independent facts: the tier the write
   * itself reports, and the shared-tier read below. `15-async-idempotency.md`'s N1 says this method
   * "has no read-back", and deleting it was that design's choice for a measured reason it states
   * plainly: "bentocache exposes no L1-bypassing read: what is deleted is not a control but the
   * appearance of one". **That premise is false in this tree and B3 is what falsified it**, by
   * building one: sol's `shared-only` mode is served from a stack with no local driver at all, which
   * is the read N1 could not have. So the read-back is kept, because what it answers is now a fact
   * about the fleet rather than an echo of this call's own write, and the invariant's altitude field
   * gets the stronger half of what it asked for rather than the half it could afford. Keeping both
   * is not redundancy: the write's verdict says the shared layer ACCEPTED these bytes, and the read
   * says the shared layer SERVES them, and the gap between those two is a bus that did not publish
   * or a key that was overwritten by a concurrent purge.
   *
   * WHAT NEITHER HALF REACHES, which is section 7's named residue and is unchanged by this. A peer
   * pod that already holds the old epoch in its own L1 is told to drop it by the invalidation bus,
   * which the configured stack publishes on the write `writeShared` does first; where that bus is
   * down, the rotation is on the shared tier and the peer goes on serving a pre-purge epoch until
   * its local entry expires. Closing that needs a read seam no consumer has asked for, and it is a
   * ticket rather than this wave.
   */
  async bumpEpoch(tenantId: string): Promise<void> {
    // Epoch lives well past any entry so a mid-window expiry cannot resurrect
    // pre-purge entries under the default epoch.
    const epoch = this.#newEpoch()
    const sharedTier = await this.#store.hasSharedTier(tenantId)
    // THE PRE-PURGE EPOCH, READ BEFORE ANYTHING IS WRITTEN, and it is what makes the confirmation
    // below ask the right question. See the comparison itself for what asking the wrong one cost.
    // Read only where a shared tier exists, because that is the only host whose confirmation is owed.
    const before = sharedTier ? await this.#store.getShared(tenantId, EPOCH_KEY) : null
    if (before !== null && before.tier === 'unreachable') {
      throw new AIException(
        'idempotency_store_unavailable',
        'Refusing to rotate the AI response-cache epoch: the shared tier could not be read before ' +
          `the rotation, so nothing here can tell afterwards whether it moved (${before.reason}). ` +
          'Retry the purge.'
      )
    }
    // D9-I1. The write is the first half of the confirmation and no longer a `set` whose `void` said
    // nothing: `setShared` answers which tier took the bytes, and anything but `shared` refuses here
    // rather than being discovered by the read below.
    // N2: THROUGH THE ONE WRITER, not beside it. This was a bare `#store.set` with an inline TTL,
    // so the rotation got no resilience seam, no AI code mapping and no named lifetime, and the
    // single-writer rule `#writeEntry`'s own docblock states was true of every value in this
    // keyspace except the one a compliance obligation hangs off. The write refuses from inside the
    // writer, under this package's own code, and what comes back here is the tier, which this caller
    // is the only one that acts on.
    const outcome: AiWriteOutcome = { reason: null, reachedSharedTier: false }
    await this.#writeEntry(tenantId, EPOCH_KEY, epoch, { kind: 'epoch' }, 'fail-closed', outcome)
    const reachedSharedTier = outcome.reachedSharedTier
    // THE READ-BACK IS SKIPPED EXACTLY WHEN THE HATCH ADMITTED THE WRITE, and getting this wrong
    // would have made the hatch inert, which is worth more than the branch. On a host with no shared
    // layer the write answers `local-only` and `getShared` answers `{tier: 'shared', value: null}`,
    // because sol folds "there is no shared layer" into a miss rather than making an optional peer a
    // hard dependency. So an acknowledged single-pod host would have passed the write and then been
    // refused by a read-back asking a tier that does not exist whether it holds the value: the
    // operator sets the flag, nothing changes, and the only escape left is to stop purging. A
    // confirmation is owed by a write that claimed the shared tier, and by nothing else.
    if (!reachedSharedTier) return
    const confirmed = await this.#store.getShared(tenantId, EPOCH_KEY)
    if (confirmed.tier === 'unreachable') {
      throw new AIException(
        'idempotency_store_unavailable',
        'Refusing to confirm the AI response-cache purge: the idempotency store could not be read ' +
          `past this process's own memory, so the rotation cannot be shown to have reached the ` +
          `other processes serving this tenant (${confirmed.reason}). Retry the purge.`
      )
    }
    // THE QUESTION IS "DID IT MOVE", NOT "IS IT MINE", and the difference is three person-data
    // deletes per occurrence. This compared `confirmed.value !== epoch`, which asks whether the
    // shared tier holds the value THIS call wrote: an exclusivity question. The closing round of
    // 2026-11-20 drove two concurrent purges of one tenant through the real `AiComplianceService`
    // and measured what that costs. Both rotations reach the shared tier, the loser reads the
    // winner's epoch, refuses, and `#runPlan` then skips memory, companion sessions and embeddings
    // with `precondition_failed` because all three declare `requires: ['epoch']`. So a
    // right-to-erasure run deleted NOTHING of the person's data while the rotation it needed was
    // already in place, and on the `tenant_deleted` path there is no retry that can succeed because
    // the schema is already gone. Two subject-access deletions in the same second reach it, or an
    // operator purge concurrent with the lifecycle hook.
    //
    // What the purge actually needs is that the pre-purge epoch is no longer the one being served,
    // because any rotation orphans every pre-purge entry whoever wrote it. So the comparison is
    // against `before`, and a concurrent purge is a success for both callers rather than a failure
    // for all but one. An absent value is still refused: a store that accepted the write and holds
    // nothing has not rotated anything, which is the silent no-op this read-back exists for.
    const rotated =
      confirmed.value !== null && confirmed.value !== (before === null ? null : before.value)
    if (!rotated) {
      throw new AIException(
        'idempotency_store_unavailable',
        'Refusing to confirm the AI response-cache purge: the idempotency epoch did not rotate ' +
          'verifiably. The shared store still serves ' +
          (confirmed.value === null
            ? 'no epoch at all, so the value this call wrote was not kept'
            : 'the epoch it served before the rotation') +
          '. Retry the purge.'
      )
    }
  }

  /**
   * The tenant's current epoch: the stored value, `'0'` when never bumped, or
   * null when the store cannot answer. Null (not `'0'`) on error, and in the
   * privacy-critical direction: after a purge, a store that cannot confirm the
   * epoch must yield NO replays rather than risk serving pre-purge entries.
   */
  async #currentEpoch(
    tenantId: string,
    policy: FailurePolicy,
    cause: { reason: string | null } = { reason: null }
  ): Promise<string | null> {
    const stored = await this.#runResilient<string | null | typeof EPOCH_STORE_OUTAGE>({
      dependency: AI_RESILIENCE_DEPENDENCY_REDIS,
      operation: AI_RESILIENCE_OP_IDEMPOTENCY_LOOKUP,
      policy,
      tenantId,
      fallback: () => EPOCH_STORE_OUTAGE,
      // D9-I1's `Record<FailurePolicy, StoreRead>`. The three cases a stored value can be are
      // normalised inside the arm now, so what comes back here is already an epoch or `null`.
      run: () => this.#readerFor(policy, cause)(this.#store, tenantId, EPOCH_KEY),
    })
    return stored === EPOCH_STORE_OUTAGE ? null : stored
  }
}

/** The similarity index key for one epoch, inside the store's per-tenant namespace. */
function semanticIndexKey(epoch: string): string {
  return `${SEMANTIC_INDEX_PREFIX}:${epoch}`
}

/**
 * Parse a stored index, or resolve to nothing.
 *
 * Every rejection returns an EMPTY list rather than a partial one. A payload this
 * function does not fully recognise was written by a binary that disagreed with this
 * one about the shape, and keeping the rows it happened to understand would mean
 * comparing vectors against half a document. Dropping it costs one round of misses.
 */
function parseSemanticIndex(raw: string, now: number): readonly AiSemanticIndexEntry[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return []
  }
  if (typeof parsed !== 'object' || parsed === null) return []
  const doc = parsed as { v?: unknown; entries?: unknown }
  if (doc.v !== AI_SEMANTIC_INDEX_VERSION || !Array.isArray(doc.entries)) return []
  const out: AiSemanticIndexEntry[] = []
  for (const row of doc.entries) {
    if (typeof row !== 'object' || row === null) return []
    const { mac, model, bucket, vector, notAfter } = row as {
      mac?: unknown
      model?: unknown
      bucket?: unknown
      vector?: unknown
      notAfter?: unknown
    }
    if (
      typeof mac !== 'string' ||
      typeof model !== 'string' ||
      typeof bucket !== 'string' ||
      typeof vector !== 'string'
    ) {
      return []
    }
    if (mac.length === 0 || bucket.length === 0 || vector.length === 0) return []
    if (typeof notAfter !== 'number' || !Number.isFinite(notAfter)) return []
    out.push({ mac, model, bucket, vector, notAfter })
  }
  // N5's read half. A row whose deadline has passed is DROPPED rather than returned, because a dead
  // row at distance 0.01 shadows a live one at 0.05 in `nearestNeighbour` and the caller then pays
  // for an embedding and the provider to learn nothing. This is behaviour and not a type: nothing
  // forces a reader to apply it, which is why the mutant spec is its whole enforcement.
  return out.filter((row) => row.notAfter > now)
}

/**
 * Parse + shape-check a stored entry; anything unexpected is a miss, never a throw.
 *
 * Every branch is a MISS rather than a conflict, including the older versions. A
 * stored v1 has no operation MAC, a stored v2 has no kind, and a v3 or v4 MAC was
 * computed over a shorter array, so none of them can be proved to belong to this
 * operation; and the cache is cold within one idempotencyTtlMs (60s by default), so
 * no drain is needed and nobody sees a spurious 422 across the deploy.
 */
function parseCachedResponse(raw: string): CachedAiResponse | null {
  try {
    const parsed = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null) return null
    if (parsed.v !== 5) return null
    if (typeof parsed.op !== 'string' || parsed.op.length === 0) return null
    const result = parsed.result
    if (typeof result !== 'object' || result === null) return null
    if (typeof result.tokensSettled !== 'number' || typeof result.fragments !== 'number') {
      return null
    }
    // The variant check is exhaustive by construction: an unknown `kind` falls
    // through to the final `return null`, so a future variant written by a newer
    // deploy is a miss on an older one rather than a half-read entry.
    if (parsed.kind === 'sse') {
      if (!Array.isArray(parsed.frames)) return null
      if (!parsed.frames.every((frame: unknown) => typeof frame === 'string')) return null
      if (parsed.lastEventId !== undefined && typeof parsed.lastEventId !== 'string') return null
      if (parsed.sessionToken !== undefined && typeof parsed.sessionToken !== 'string') return null
      return parsed as CachedSseResponse
    }
    if (parsed.kind === 'json') {
      if (!Number.isInteger(parsed.status)) return null
      if (typeof parsed.body !== 'string') return null
      return parsed as CachedJsonResponse
    }
    return null
  } catch {
    return null
  }
}
