import { request as httpsRequest } from 'node:https'
import { request as httpRequest } from 'node:http'
import { Readable } from 'node:stream'
import type { LookupFunction } from 'node:net'
import { emitIsthmusEvent } from '../isthmus/audit.js'
import {
  isLoopbackUrl,
  resolvePinnedHttpsTarget,
  resolvePinnedInternalTarget,
  type PinnedHttpsTarget,
} from './url.js'
import { composeSignals, RequestDisconnected, type AbortReason } from './signals.js'

// Re-exported from the seam rather than from `url.ts` directly, because the
// callers who need it are the ones configuring THIS: a satellite validating a
// declared origin at boot has to reach the same verdict the transport reaches at
// call time, and importing it from somewhere else is how those two drift.
export { isInternalAddressLiteral, validateExternalHttpsUrl } from './url.js'

/**
 * The single hardened seam for outbound HTTP the package makes to destinations it
 * does not fully control (webhook delivery, OIDC token/discovery) or to a small
 * set of first-party API hosts (billing). Routing every outbound call through
 * here means the SSRF posture is enforced in one place, and a static guard
 * (`@architecture/boundaries/no_raw_outbound_fetch.spec.ts`) keeps new code from
 * reaching the network any other way.
 *
 * Four modes. Two are pinned and two are not, and which is which is the whole
 * security posture of this file:
 *
 *  - PINNED (default). For attacker-influenced destinations. Resolve + validate
 *    the host ONCE, then connect to that exact validated address while presenting
 *    the original hostname for the Host header and TLS SNI. A name that rebinds
 *    to a private/metadata address after the check can never be reached, which
 *    closes the DNS-rebinding TOCTOU window. Redirects are never followed (a 3xx
 *    is returned for the caller to treat as terminal). Resolution failure fails
 *    closed.
 *  - PINNED-INTERNAL (`allowedOrigins`). For an address the caller's operator
 *    declared, in their own config, as infrastructure they run. Same single
 *    resolution, same pin, same refusal to follow a redirect; the ONLY thing that
 *    changes is which address class is acceptable, and it is inverted: loopback
 *    and RFC 1918 / ULA are required and everything else, public and link-local
 *    and metadata alike, is refused. This is what makes a self-hosted model
 *    server reachable, and it is the only mode that DECIDES a URL may be plain
 *    HTTP. The loopback hatch below also carries cleartext, on a caller's flag
 *    rather than on any judgement about the address.
 *  - TRUSTED-HOST (`trustedHost: true`). For first-party static API hosts that
 *    sit behind a CDN/edge (billing). Pinning a rotating CDN address would break
 *    payments, so these are deliberately NOT pinned. We assert the host is HTTPS
 *    and on the single-sourced allowlist, still refuse to follow redirects, and
 *    share the timeout handling, so they gain the guard without the pin.
 *  - LOOPBACK (`allowLoopback: true`). The dev/test escape hatch for in-process
 *    listeners, scoped to loopback and buffered.
 */

/** First-party static API hosts that route through safeFetch WITHOUT pinning. */
export const TRUSTED_FETCH_HOSTS: ReadonlySet<string> = new Set([
  'api.paddle.com',
  'sandbox-api.paddle.com',
  'api.lemonsqueezy.com',
])

export interface SafeFetchOptions {
  // @sol-invariant EGR-01 optionality
  /**
   * The most bytes this call may read from the response, and there is NO DEFAULT.
   *
   * ## Why it is required rather than optional
   *
   * `00-foundation.md`'s optionality construct: "I did not think about how big this could be" has
   * no spelling, because a call without a ceiling does not compile. A default would be a number
   * picked once here for every caller, and the right ceiling for an embeddings response and for a
   * webhook probe are three orders of magnitude apart, so the default would be wrong for one of
   * them in whichever direction somebody chose.
   *
   * ## Where it is counted, which is the correction that matters
   *
   * In the TRANSPORT and not at the caller. The pinned path buffers every chunk and concatenates
   * them BEFORE it constructs the `Response`, so a ceiling applied by whoever reads the body counts
   * bytes the heap is already holding; that is the ledger's F7, the critical row on this surface.
   * Past the ceiling the pinned path destroys the socket and rejects with `kind: 'too-large'`, and
   * the two streaming routes cancel the body. {@link readBounded} is the caller-side second layer,
   * for a caller that buffers, and it is the layer the scan protects.
   *
   * ## What it does NOT bound
   *
   * A response the caller never reads. On the streaming routes the ceiling fires as the body is
   * consumed, so a `Response` whose body is dropped unread was never counted and never needed to
   * be: nothing accumulated.
   */
  maxBytes: number
  // @sol-invariant-end EGR-01
  method?: string
  headers?: Record<string, string>
  body?: string | URLSearchParams
  /** Abort the request after this many ms (maps to the socket timeout / fetch signal). */
  timeoutMs?: number
  /** Caller-supplied abort signal (composed with timeoutMs). */
  signal?: AbortSignal
  /** Route to a first-party trusted host WITHOUT pinning (billing API hosts). */
  trustedHost?: boolean
  /**
   * Permit a loopback target without pinning (in-process test/dev listeners).
   * Only loopback is exempted; private (RFC 1918) and cloud-metadata ranges stay
   * blocked because a non-loopback host still goes through the pinned validation.
   */
  allowLoopback?: boolean
  /**
   * Stream the response body incrementally instead of buffering it.
   *
   * Honored on both PINNED paths, the public one and the declared-internal one,
   * because both drive `node:http(s)` directly and hand the response out chunk by
   * chunk when asked. The IP-pin is a connect-time property of the socket, so the
   * body streams off the same validated address and the pin is preserved.
   * Cancelling the returned `Response.body` destroys the socket.
   *
   * The trusted-host and loopback hatches go through a buffered helper, so asking
   * them to stream throws `streaming_unsupported_mode` rather than quietly
   * returning a fully-read body and calling it a stream.
   */
  streaming?: boolean
  /**
   * Exact origins (scheme + host + port) that the OPERATOR has declared, in their
   * own config file, to be infrastructure they run themselves. A URL whose origin
   * matches one of them is fetched without the public-address requirement, so a
   * model server on `http://vllm.internal:8000` or `http://127.0.0.1:11434` is
   * reachable at all.
   *
   * This is not a hole an attacker can aim, and the distinction is worth stating
   * because it is the whole justification. The pinned path exists for destinations
   * somebody else influences: a webhook target out of a tenant's row, a document
   * URL off a request. These origins come from the same file as the database
   * password. An attacker who can write that file does not need an SSRF bug.
   *
   * Declaring an origin is NOT a way around the pin, and the shape of the rule is
   * what makes that true rather than a promise. A declared origin still gets
   * resolved once and pinned to that exact address; what changes is which
   * addresses are acceptable, and the requirement is inverted rather than
   * dropped: it must be loopback or RFC 1918 / ULA. A declared origin that
   * resolves to a public address is REFUSED, which is why this cannot be used to
   * send an API key in cleartext to a vendor, and why there is nothing to be
   * gained by declaring a public endpoint that already works over HTTPS. Cloud
   * metadata is refused by name and by range, even though it is not public.
   *
   * The match is on the whole parsed origin with no wildcard and no suffix rule,
   * so `http://vllm.internal:8000` admits neither `http://vllm.internal.evil.com`
   * nor a second port on the same host. Redirects are still never followed, and
   * the timeout and caller signal still apply. An empty or absent list changes
   * nothing, which is what keeps every existing caller on exactly the path it is
   * on today.
   */
  allowedOrigins?: readonly string[]
}

/**
 * Every way a `safeFetch` call can fail to produce a response, closed and ordered. This is the
 * taxonomy the class carries itself, because callers kept re-deriving it and getting it wrong.
 *
 * `retryable` alone cannot express it: it answers "is another attempt worth
 * making", and TWO different failures answer that with no. A pin refusal will
 * never succeed because we will not dial the address; a TLS rejection will never
 * succeed because the certificate does not validate. Those need opposite remedies
 * from an operator (fix the allow-list vs fix the trust store) and they are not
 * the same incident, so a boolean cannot be the discriminant.
 */
export const SAFE_FETCH_FAILURE_KINDS = [
  /** The guard would not dial this address at all. Emits `guard.outbound_fetch`. */
  'refused',
  /** We dialled and nothing completed: DNS failure, connection refused, reset. */
  'transient',
  /** The box answered and the TLS handshake was rejected. It IS up. */
  'tls',
  /** Our own signal or `timeoutMs` cut the request. Nobody failed. */
  'aborted',
  /**
   * The body went past the ceiling the caller named, so the read was abandoned.
   *
   * EGR-01's fail posture, and the reason it is a REFUSAL rather than a short body: a truncated
   * JSON document that happens to parse is worse than an error, and a silently truncated
   * embeddings response is a silently wrong vector. Nothing past the ceiling is ever held, because
   * the count is in the transport's own data loop and the socket is destroyed there.
   */
  'too-large',
] as const

/**
 * Why a `safeFetch` call did not produce a response, as the element type of
 * {@link SAFE_FETCH_FAILURE_KINDS}.
 *
 * DERIVED FROM THE ARRAY RATHER THAN WRITTEN BESIDE IT, which is EGR-02's mechanism and
 * `00-foundation.md`'s discipline rule 12: a member added to the array is a member of this type in
 * the same edit, so the two cannot drift, and a consumer keying a `Record` on the array gets a
 * compile error until it decides what the new kind means. It used to be a hand-written union with
 * no array behind it, which is the two-vocabularies-over-one-axis shape `12-contracts.md`'s CTR-08
 * is named after, waiting to happen.
 *
 * The type stays closed. Sol owns the whole taxonomy of why an egress did not complete, and opening
 * it with a bare `| string` would collapse it to `string`, which lets a `Record` accept `{}` and
 * leaves a `switch` nothing to check. That is the spelling `check-closed-record-keys.mjs` refuses.
 */
export type SafeFetchFailureKind = (typeof SAFE_FETCH_FAILURE_KINDS)[number]

/**
 * Whether another attempt is worth making, for each kind, total over the array.
 *
 * THIS IS THE REASON `retryable` IS NO LONGER AN ARGUMENT, and it is the fifth escape on this
 * surface rather than one of the four `15-egress.md` names. The class took `retryable` and `kind`
 * as two independent inputs over one axis, and `kind` defaulted to this map's inverse written as an
 * expression, a ternary over `retryable`. Two inputs where one determines
 * the other is `12-contracts.md`'s CTR-08 shape: `{ retryable: true, kind: 'refused' }` was
 * constructible, said two contradictory things about one failure, and no gate could have seen it.
 * Deriving the boolean is the construct that makes the contradiction unspellable, and it is cheap
 * here because the projection is total and has no exception in either direction: a kind that
 * answered the retry question differently in two places would be two kinds.
 *
 * MEASURED BEFORE TAKING THE FIELD OFF THE CONSTRUCTOR, because the alternative reading is that
 * some caller needs to override it. No source file in any package of this workspace reads
 * `SafeFetchError.retryable` at all: the AI satellite classifies on `.kind` through `egressHttpClassOf` and
 * `base_provider.ts:306`, and the only other readers are this module and its own spec. So the field
 * was `01-diagnosis.md`'s R4, resolved and documented and read by nobody, while being the one input
 * that could disagree with the field everybody does read. It stays published and derived, because a
 * host may ask the question and the answer is the same one sol acts on.
 */
export const SAFE_FETCH_KIND_RETRYABLE: Record<SafeFetchFailureKind, boolean> = {
  'refused': false,
  'transient': true,
  'tls': false,
  'aborted': false,
  'too-large': false,
}

/**
 * Wrap a response body so it is abandoned the moment it passes `maxBytes`.
 *
 * This is the ceiling for the two routes that have no data loop of their own, the trusted-host and
 * loopback hatches, which call the global `fetch`, and for the pinned path's streaming branch. It
 * counts as the consumer pulls, cancels the underlying body past the ceiling and errors the stream
 * with `kind: 'too-large'`, so the refusal a caller sees is the same on every route.
 *
 * It is a TRANSFORM and not a buffer: at no point does it hold more than one chunk plus the running
 * total, which is the property that makes it a memory ceiling rather than a report. A body that is
 * never read is never counted, because nothing has accumulated to count.
 *
 * A null body is returned unchanged. A `Response` for a 204 or a 304 has none, and wrapping
 * `null` would turn a legal empty answer into a stream that errors on first pull.
 */
export function boundedBody(response: Response, maxBytes: number): Response {
  if (response.body === null) return response

  let seen = 0
  const source = response.body.getReader()
  const counted = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { done, value } = await source.read()
      if (done) {
        controller.close()
        return
      }
      seen += value.byteLength
      if (seen > maxBytes) {
        // Cancel first, so the socket goes before the error propagates: a caller that handles the
        // rejection and returns must not leave a live body behind it, which is the leak half of
        // the AI bundle's D1 rather than its ceiling half.
        await source.cancel().catch(() => {})
        controller.error(
          new SafeFetchError(
            'response_too_large',
            `safeFetch: response exceeded maxBytes (${maxBytes}), read abandoned`,
            'too-large'
          )
        )
        return
      }
      controller.enqueue(value)
    },
    async cancel(reason) {
      await source.cancel(reason).catch(() => {})
    },
  })

  // The status, the headers and the rest of the response are the ones that arrived. Only the body
  // is replaced, and `Response` refuses a body on a null-body status, which the guard above keeps
  // this function away from.
  return new Response(counted, { status: response.status, headers: response.headers })
}

/**
 * Read a response body into text, refusing past the ceiling rather than truncating.
 *
 * ## It is the SECOND layer and the scan is what makes it unavoidable
 *
 * The transport already stops at the ceiling, so this helper is not what makes a `safeFetch` call
 * safe; `scripts/check-bounded-reads.mjs` is. The response a caller holds is a standard `Response`
 * whose `.text()`, `.json()` and `.arrayBuffer()` cannot be removed, so the scan is what refuses a
 * caller reaching for one of them, and this is what it reaches for instead.
 *
 * ## Why it counts again when the transport already did
 *
 * Because the two ceilings can differ. The transport counts against the `maxBytes` of the CALL,
 * and a caller buffering a body it received from somewhere else, or reading with a tighter bound
 * than it dialled with, has a number of its own. Counting twice is cheap and a count that trusted
 * the caller's earlier promise would be a control that reads a value nobody re-checked.
 */
export async function readBounded(response: Response, maxBytes: number): Promise<string> {
  if (response.body === null) return ''

  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let seen = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      seen += value.byteLength
      if (seen > maxBytes) {
        throw new SafeFetchError(
          'response_too_large',
          `safeFetch: readBounded stopped at maxBytes (${maxBytes}) without truncating`,
          'too-large'
        )
      }
      chunks.push(value)
    }
  } finally {
    // Cancel on EVERY exit, including the refusal above: a reader left open on a rejected read is
    // a socket the caller cannot see and will not close.
    await reader.cancel().catch(() => {})
  }

  return new TextDecoder().decode(Buffer.concat(chunks.map((c) => Buffer.from(c))))
}

/**
 * Thrown when safeFetch refuses to make a request, or cannot complete one.
 *
 * `kind` says what happened and is the field to branch on when the remedy differs; see
 * {@link SafeFetchFailureKind}. `retryable` says whether another attempt is worth making and is
 * DERIVED from `kind` through {@link SAFE_FETCH_KIND_RETRYABLE}, so the two can never disagree.
 *
 * ## `kind` IS A REQUIRED POSITIONAL ARGUMENT, AND THAT IS THE REPAIR
 *
 * It used to default, to `retryable ? 'transient' : 'refused'`, and that default was honest when it
 * was written: the taxonomy was new, every throw site predated it, and the expression reproduced
 * what each site had already said. What made it load-bearing is one package over. Three total
 * `Record`s in the AI satellite are keyed on this union today, so a throw that forgot its `kind`
 * was not unclassified, it was classified in silence as whichever of two kinds the boolean
 * implied, and a reader of those maps saw a confident answer. An absence folded into a real value
 * is `01-diagnosis.md`'s R6, and the construct that removes it is the optionality one: a throw with
 * no kind does not compile.
 *
 * Requiring it cost six call sites in this module and eight fakes in the satellite's own tests,
 * every one of which had to state what it had been implying. That is the whole price and it is
 * paid once.
 */
export class SafeFetchError extends Error {
  readonly kind: SafeFetchFailureKind

  /** Whether another attempt is worth making, derived from `kind` and never set beside it. */
  readonly retryable: boolean

  /**
   * Who cut the request short, present exactly when `kind` is `aborted`.
   *
   * EGR-04, and the typing is what makes it unforgettable rather than documented: the overload
   * that admits `'aborted'` requires an `abortReason` in its options, and the one that does not
   * admit it has no parameter for a reason, so "something aborted" has no spelling and neither has
   * "refused, and here is who aborted it".
   */
  readonly abortReason: AbortReason | undefined

  /**
   * TWO OVERLOADS, AND THEY ARE EGR-04's MECHANISM. The invariant asks for a field "required on
   * that kind", and a single signature cannot say that: a fourth parameter whose requiredness
   * depends on the third needs either a generic class, which would put a type parameter on every
   * signature that mentions this error, or a union of argument tuples, which the implementation
   * then has to discriminate by hand. An overload pair says it directly, the compiler checks the
   * call against both, and `new SafeFetchError(code, message, 'aborted')` matches NEITHER. So
   * "something aborted" has no spelling, which is the construct and not a convention.
   */
  constructor(
    code: string,
    message: string,
    kind: 'aborted',
    options: ErrorOptions & { abortReason: AbortReason }
  )
  constructor(
    code: string,
    message: string,
    kind: Exclude<SafeFetchFailureKind, 'aborted'>,
    options?: ErrorOptions
  )
  constructor(
    public readonly code: string,
    message: string,
    kind: SafeFetchFailureKind,
    options?: ErrorOptions & { abortReason?: AbortReason }
  ) {
    super(message, options)
    this.name = 'SafeFetchError'
    this.kind = kind
    this.retryable = SAFE_FETCH_KIND_RETRYABLE[kind]
    this.abortReason = options?.abortReason
  }
}

/**
 * Node's error codes for "the box answered, and TLS said no". Every one of these
 * means a listener accepted the connection, so reporting them as "nothing is
 * there" sends an operator to restart a server that is already running. They are
 * NOT retryable: a certificate does not become trusted by asking again.
 */
const TLS_FAILURE_CODES = new Set([
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'CERT_HAS_EXPIRED',
  'CERT_NOT_YET_VALID',
  'ERR_TLS_CERT_ALTNAME_INVALID',
  'ERR_SSL_WRONG_VERSION_NUMBER',
  'EPROTO',
])

/**
 * Why a transport-level failure happened, as the operator's next question rather than as one word.
 *
 * THIS IS F99, the third of the four escapes the audit of 2026-09-14 anchored on this surface and
 * `15-egress.md` section 1 names open. Every socket-level code used to collapse into a retryable
 * `network_error`, so a dead port, broken DNS and a reset at byte 900 of a 1 MB body were one
 * incident with one message, and the remedies are three different things: start the service, fix the
 * resolver, look at what closed the connection. `kind` is deliberately NOT what separates them,
 * because all five are the same answer to "is another attempt worth making"; the whole point of the
 * four-member `kind` taxonomy is that `retryable` could not express the difference between a pin
 * refusal and a TLS rejection, and this is that argument one level down, where `kind` cannot express
 * the difference between the reasons a dial did not complete.
 *
 * `network_unclassified` IS A MEMBER AND IT IS THE LOAD-BEARING ONE. Node's error codes are an open
 * set, so a map over them is a map with a hole, and the hole has to have a name: folding an
 * unrecognised code into `connection_refused` would be an absence reported as a measurement, which
 * is `01-diagnosis.md`'s condition R6 and the shape this document's own failure taxonomy exists to
 * avoid. An operator reading `network_unclassified` has been told that sol did not recognise the
 * code, and the raw code travels in the message through {@link connectionFailureReason}.
 */
export const TRANSPORT_FAILURE_REASONS = [
  /** Our own signal or `timeoutMs` cut the request. Nobody failed. */
  'request_aborted',
  /** A listener accepted the connection and the certificate did not validate. The box IS up. */
  'tls_error',
  /** The name did not resolve. Nothing was dialled, so nothing can be said about the box. */
  'dns_failure',
  /** The address answered and nothing is listening on the port. The host is up, the service is not. */
  'connection_refused',
  /** The connection was established and then torn down, which may be mid-body. */
  'connection_reset',
  /** The dial did not complete in time at the socket level, below our own `timeoutMs`. */
  'connect_timeout',
  /** No route to the address at all, which is a network fact and not a service one. */
  'host_unreachable',
  /**
   * The dial was never attempted, because the request this module built was illegal.
   *
   * THE NINTH MEMBER, AND F97's MEASUREMENT PAID FOR IT. A synchronous throw out of
   * `transport(...)` carries one of Node's own argument-validation codes, and before this reason
   * existed the only honest answer for them was `network_unclassified`, whose kind is `transient`
   * and whose retry answer is yes. So a method with a space in it, which will be illegal on every
   * attempt until somebody edits the call, would have been reported as worth retrying. **Observed**
   * on Node 24.15.0: a bad method throws `ERR_INVALID_HTTP_TOKEN` and an unescaped path throws
   * `ERR_UNESCAPED_CHARACTERS`, both synchronously, both `TypeError`.
   *
   * It is the one reason here that is not about the network, which is why it is the one reason
   * whose kind is `refused`.
   */
  'request_malformed',
  /** Sol did not recognise the code. Said out loud, never folded into one of the above. */
  'network_unclassified',
] as const

/** Why a dial did not produce a response, as the element type of {@link TRANSPORT_FAILURE_REASONS}. */
export type TransportFailureReason = (typeof TRANSPORT_FAILURE_REASONS)[number]

/**
 * What each reason publishes as its `kind`, total over the reasons.
 *
 * Total on purpose, per `00-foundation.md`'s discipline rule 12: a reason added to the array above
 * does not compile until somebody decides its kind here, which is the one question a new socket
 * code actually raises. Note what is NOT a behaviour change: every reason that used to reach the
 * collapsed `network_error` keeps `kind: 'transient'`, so F99's repair moves the operator-facing
 * `code` and nothing else.
 *
 * IT CARRIED A `retryable` COLUMN UNTIL THE `kind` REPAIR AND THAT COLUMN WAS A SECOND AXIS.
 * Every row's boolean was `SAFE_FETCH_KIND_RETRYABLE[kind]` written out by hand, so a row could
 * contradict the kind beside it, which is exactly the state the campaign's fifth mutant planted.
 * The column is gone and the retry answer comes off the kind, which is why that mutant could be
 * re-pointed rather than kept: a mutant exists to document a defect that is reachable, and this one
 * no longer is.
 */
const TRANSPORT_FAILURE_VERDICTS = {
  request_aborted: 'aborted',
  tls_error: 'tls',
  dns_failure: 'transient',
  connection_refused: 'transient',
  connection_reset: 'transient',
  connect_timeout: 'transient',
  host_unreachable: 'transient',
  request_malformed: 'refused',
  network_unclassified: 'transient',
  // `as const satisfies` AND NOT AN ANNOTATION, which is a smaller decision with a reason. An
  // annotated `Record` gives every value the whole union's type, so a reader of one row cannot be
  // narrowed and the two pinned refusals below had to write `'transient'` as a literal to satisfy
  // EGR-04's overload, which is the second copy this table exists to delete. With `satisfies` the
  // totality check is unchanged and each row keeps its literal type.
} as const satisfies Record<TransportFailureReason, SafeFetchFailureKind>

/**
 * Node's own argument-validation codes, which mean this module built a request the library refused.
 *
 * SEPARATE FROM {@link SOCKET_CODE_REASONS} BECAUSE THAT MAP'S DOCBLOCK IS TRUE: those are socket
 * codes, read off a dial that happened. These are raised before a packet is sent, so folding them
 * into that map would make its one sentence wrong and would put a `transient` verdict on a call
 * that cannot succeed. Node owns this set too, so the absence of a row here is still reported as
 * `network_unclassified` rather than guessed at.
 */
const MALFORMED_REQUEST_CODES = new Set([
  'ERR_INVALID_HTTP_TOKEN',
  'ERR_UNESCAPED_CHARACTERS',
  'ERR_INVALID_CHAR',
  'ERR_HTTP_INVALID_HEADER_VALUE',
  'ERR_INVALID_ARG_TYPE',
  'ERR_INVALID_ARG_VALUE',
])

/**
 * Node's socket-level codes, mapped to the reason an operator can act on.
 *
 * NOT total over anything and it cannot be, which is why `network_unclassified` exists: this is a
 * map over an open set that somebody else owns. Adding a row is how sol learns a code; the absence
 * of a row is reported rather than guessed.
 */
const SOCKET_CODE_REASONS: Readonly<Record<string, TransportFailureReason>> = {
  ECONNREFUSED: 'connection_refused',
  ENOTFOUND: 'dns_failure',
  EAI_AGAIN: 'dns_failure',
  EAI_NODATA: 'dns_failure',
  EAI_NONAME: 'dns_failure',
  ECONNRESET: 'connection_reset',
  EPIPE: 'connection_reset',
  ECONNABORTED: 'connection_reset',
  ETIMEDOUT: 'connect_timeout',
  ESOCKETTIMEDOUT: 'connect_timeout',
  EHOSTUNREACH: 'host_unreachable',
  ENETUNREACH: 'host_unreachable',
  EHOSTDOWN: 'host_unreachable',
  ENETDOWN: 'host_unreachable',
}

/**
 * The reason a single error names, or `undefined` when it names none this map knows.
 *
 * Separate from {@link classifyTransportFailure} because the aggregate case below asks the same
 * question of each inner error, and asking it twice in two expressions is how the two come to
 * disagree.
 */
function reasonOfCode(err: { code?: string; name?: string }): TransportFailureReason | undefined {
  // `TimeoutError` is the name `AbortSignal.timeout` aborts with, and it reaches here on the two
  // routes that call the global `fetch`, because undici rejects with the signal's own reason rather
  // than with a socket error. Without it, `timeoutMs` elapsing on a trusted-host call answered
  // `network_unclassified`, which is the one arm that means "sol did not recognise this".
  if (err.name === 'AbortError' || err.name === 'TimeoutError' || err.code === 'ABORT_ERR') {
    return 'request_aborted'
  }
  if (err.code === undefined) return undefined
  if (TLS_FAILURE_CODES.has(err.code)) return 'tls_error'
  if (MALFORMED_REQUEST_CODES.has(err.code)) return 'request_malformed'
  return SOCKET_CODE_REASONS[err.code]
}

/** How far down a `cause` chain the classifier will follow, so a cyclic cause cannot hang a dial. */
const MAX_CAUSE_DEPTH = 4

/**
 * The reason an error names anywhere in the shape it arrived in: itself, its aggregate members, or
 * its cause chain.
 *
 * THE CAUSE WALK IS WHAT MAKES F38's REPAIR REAL, and reading `err.code` alone is why the first
 * draft of it was worth nothing. The global `fetch` does not reject with the socket error: undici
 * wraps it in `TypeError: fetch failed` whose own `code` is `undefined` and whose `cause` carries
 * the real one, so the two non-pinned routes would have classified every socket failure as
 * `network_unclassified` while looking classified. A trusted-host call to a dead port would have
 * said "sol did not recognise this code" about `ECONNREFUSED`, which is a worse answer than the
 * `network_error` F99 removed, because it is wrong rather than coarse.
 *
 * The aggregate rule is unchanged and applies at every level: members are used only when they
 * AGREE, since an aggregate of two different facts is neither of them.
 */
function reasonOfAny(err: unknown, depth = 0): TransportFailureReason | undefined {
  if (err === null || typeof err !== 'object' || depth > MAX_CAUSE_DEPTH) return undefined
  const shape = err as { code?: string; name?: string; errors?: unknown; cause?: unknown }

  const direct = reasonOfCode(shape)
  if (direct !== undefined) return direct

  if (Array.isArray(shape.errors)) {
    const inner = new Set<TransportFailureReason>()
    for (const one of shape.errors) {
      const found = reasonOfAny(one, depth + 1)
      if (found !== undefined) inner.add(found)
    }
    if (inner.size === 1) return [...inner][0]
    // Members that disagree are a decision and not a dead end: falling through to the cause chain
    // here would let one wrapped sibling answer for a set this function has just declined to.
    if (inner.size > 1) return undefined
  }

  return reasonOfAny(shape.cause, depth + 1)
}

/**
 * Turn a transport-level failure into the taxonomy.
 *
 * THE AGGREGATE ARM IS NOT DECORATION. Node's Happy-Eyeballs dial rejects with an `AggregateError`
 * whose own `code` is undefined and whose `errors` carry the real ones, which is the shape every
 * dual-stack host produces, so reading `err.code` alone reported `network_unclassified` on the
 * commonest multi-address failure there is. The inner reasons are read and used only when they
 * AGREE: four addresses all refusing is `connection_refused`, and a refusal beside a timeout is
 * `network_unclassified`, because an aggregate of two different facts is not either of them and
 * picking the first would make the answer depend on resolution order.
 */
export function classifyTransportFailure(
  err: Error & { code?: string; name?: string; errors?: unknown; cause?: unknown }
): {
  code: TransportFailureReason
  retryable: boolean
  kind: SafeFetchFailureKind
} {
  const code = reasonOfAny(err) ?? 'network_unclassified'
  const kind = TRANSPORT_FAILURE_VERDICTS[code]
  // `retryable` is returned because callers of this function have always read it, and it comes off
  // the kind through the one derivation rather than out of a column beside it.
  return { code, kind, retryable: SAFE_FETCH_KIND_RETRYABLE[kind] }
}

/**
 * Turn whatever a route rejected with into a `SafeFetchError` that carries the taxonomy.
 *
 * THIS IS THE ONE SITE THAT CLASSIFIES, which is what F38 and F97 both turned out to be about.
 * Before it, three routes out of this module rejected bare: the two non-pinned modes called the
 * global `fetch` with no `try`, and the pinned mode handed `res.on('error', reject)` the raw error
 * and let a synchronous throw out of `transport(...)` reject the promise as it stood. On those
 * paths a caller received undici's `TypeError`, for which `instanceof SafeFetchError` is false,
 * `isPinRefusal` is false and `.kind` is `undefined`, while this module's own class docblock said
 * it carried all five kinds. For `trustedHost`, which is every billing call, that sentence was
 * simply untrue.
 *
 * An error that is ALREADY a `SafeFetchError` passes through unchanged. That matters because the
 * ceiling throws one from inside the data loop and from inside `boundedBody`'s stream, and
 * re-classifying it would turn a `too-large` refusal into whatever its cause chain happened to say.
 */
function asSafeFetchError(err: unknown, url: string, sources?: AbortSources): SafeFetchError {
  if (err instanceof SafeFetchError) return err
  const shape = (err ?? new Error('unknown transport failure')) as Error & {
    code?: string
    name?: string
    errors?: unknown
    cause?: unknown
  }
  const { code, kind } = classifyTransportFailure(shape)
  const message = `safeFetch: ${redactUrl(url)} ${connectionFailureReason(shape)}`
  // EGR-04. The abort arm is the only one that needs a second fact, and it is the only one whose
  // overload demands it, so this branch is where the classifier's verdict meets the signals the
  // dial was waiting on. Every other kind takes the door that cannot be given a reason.
  if (kind === 'aborted') {
    const abortReason = abortReasonOf(sources)
    return new SafeFetchError(code, `${message} (${abortReason})`, 'aborted', {
      cause: shape,
      abortReason,
    })
  }
  return new SafeFetchError(code, message, kind, { cause: shape })
}

/**
 * Whether a thrown error is this guard REFUSING a request, as opposed to the
 * network failing to complete one.
 *
 * The class alone cannot tell those apart, and reaching for `instanceof` is the
 * obvious mistake because it looks like it can. `safeFetch` throws
 * `SafeFetchError` for both: `url_blocks_private` when it will not dial an
 * address, and `network_error` / `url_dns_failure` when it tried and the box was
 * not there.
 *
 * This asks {@link SafeFetchFailureKind}, NOT `retryable`. It used to ask
 * `retryable === false`, which was right only while those were the sole two
 * outcomes. They are not: a TLS rejection and an abort are both un-retryable and
 * neither is the guard refusing anything, so the boolean answered yes for two
 * cases it should answer no for. A caller that needs those apart branches on
 * `.kind`; this predicate stays a yes/no for the one question most callers have.
 *
 * Exported because every caller that must not confuse the two is outside this
 * module, and each of them writes the difference down somewhere a person reads
 * it: an AI provider choosing between "your endpoint is blocked" (a config fault,
 * fatal) and "the vendor is unreachable" (an outage, retryable), a doctor check
 * telling an operator which of those happened, a webhook delivery deciding
 * whether to schedule another attempt.
 *
 * A type predicate rather than a plain boolean, so a caller replacing an
 * `instanceof` keeps the narrowing it had and can still read `.code` in the
 * branch. Without that, swapping to the correct question costs you the type, and
 * a rule that makes correct code harder to write is a rule people route around.
 */
export function isPinRefusal(error: unknown): error is SafeFetchError {
  return error instanceof SafeFetchError && error.kind === 'refused'
}

/** How many distinct per-address reasons an aggregate failure is worth reporting. */
const MAX_AGGREGATE_REASONS = 4

/**
 * A non-empty reason for a failed connection, whatever shape Node rejected with.
 *
 * `err.message` alone is not enough and the gap opened the day pinning learned to
 * hand the socket the whole validated address set. With more than one address
 * Node takes its connect-multiple path and rejects with an `AggregateError` whose
 * OWN message is the empty string; the reasons sit one level down in `.errors`,
 * one per address it tried. Interpolating only `.message` produced
 * `"safeFetch: https://hooks.example.com/receive "` — trailing space, no
 * `ECONNREFUSED`, no `ETIMEDOUT` — and that string is the whole durable record:
 * `WebhookService` persists it as the delivery's response body, crypto's
 * `HttpKeyProvider` puts it in `keyprovider_unavailable`, and SSO's discovery
 * does the same. The operator lost exactly the signal that separates "the pin
 * refused it" from "the network is down", on essentially every real receiver,
 * because a host with one A record is the exception.
 *
 * Exported so it can be tested without a socket. Driving it through a real
 * connection would only reach the aggregate branch on a machine whose resolver
 * happens to answer `localhost` twice, which is not the machine CI runs on, and a
 * test that degenerates to the single-address case on CI proves nothing there.
 * Being exported, it reaches the `./safe-fetch` subpath like everything else in
 * this module, so it is public surface and is documented as such rather than
 * described as internal.
 */
export function connectionFailureReason(err: Error & { code?: string; errors?: unknown }): string {
  if (err.message) return err.message
  if (Array.isArray(err.errors)) {
    const reasons = new Set<string>()
    for (const inner of err.errors) {
      const reason = inner instanceof Error ? inner.message : String(inner)
      if (reason.length > 0) reasons.add(reason)
      if (reasons.size >= MAX_AGGREGATE_REASONS) break
    }
    if (reasons.size > 0) return [...reasons].join('; ')
  }
  return err.code ?? 'connection failed'
}

// Statuses that forbid a response body (RFC 9110): constructing a Response with a
// body for these throws, so we pass null instead.
const NULL_BODY_STATUS = new Set([101, 103, 204, 205, 304])

/** origin + pathname only, so a query string carrying a token never lands in an error/log. */
function redactUrl(value: string): string {
  try {
    const u = new URL(value)
    return `${u.origin}${u.pathname}`
  } catch {
    return '[unparseable url]'
  }
}

function normalizeBody(body: SafeFetchOptions['body']): string | undefined {
  if (body === undefined) return undefined
  if (body instanceof URLSearchParams) return body.toString()
  return body
}

/**
 * A custom DNS `lookup` that pins every connection attempt to one
 * already-validated address, so no second resolution can rebind the hostname to
 * a private/metadata target (the DNS-rebinding TOCTOU guard). The hostname
 * argument is ignored. There is no real lookup, only the pin.
 *
 * It must honour Node's Happy-Eyeballs contract: since Node 20, `autoSelectFamily`
 * (default true) invokes a custom lookup with `{ all: true }` and REQUIRES an
 * array result `[{ address, family }]`. A single-address callback there throws
 * `ERR_INVALID_IP_ADDRESS` at connect time, which silently broke every pinned
 * request on Node 24 (webhook delivery, OIDC token/discovery). The failure was
 * wrapped as a retryable `network_error`, so it read as flaky networking rather
 * than a hard bug. We return the pinned address in whichever shape the caller
 * asked for. Either way it is the same single validated address, so the pin holds.
 */
export function pinnedLookup(address: string, family: number): LookupFunction {
  return pinnedLookupAll([{ address, family }])
}

/**
 * The same pin over a validated SET of addresses rather than one.
 *
 * A name can legitimately answer on several records, and pinning an arbitrary one
 * of them is a coin flip about whether the connection reaches anything: on a
 * dual-stack host `localhost` answers `::1` first while a local model server is
 * bound to `127.0.0.1` only. Handing Node the whole set lets Happy Eyeballs fall
 * through to a sibling, and gives up nothing, because every member was validated
 * by the same rule before it got here. The set is the pin.
 *
 * The single-address form above is the common case and stays exactly as it was.
 */
export function pinnedLookupAll(
  addresses: ReadonlyArray<{ address: string; family: number }>
): LookupFunction {
  const pinned = [...addresses]
  const first = pinned[0]!
  return ((_hostname, options, callback) => {
    if (options && (options as { all?: boolean }).all) {
      ;(callback as (err: null, addresses: Array<{ address: string; family: number }>) => void)(
        null,
        pinned
      )
    } else {
      // The non-`all` contract can only carry one, so it gets the first validated
      // record. Node has used the `{ all: true }` form since 20 with
      // autoSelectFamily on, so this is the compatibility branch, not the hot one.
      ;(callback as (err: null, address: string, family: number) => void)(
        null,
        first.address,
        first.family
      )
    }
  }) as LookupFunction
}

/**
 * The signals a dial is waiting on, kept apart so an abort can be attributed afterwards.
 *
 * EGR-04's derivation rests on IDENTITY and not on inspecting the error: sol knows which signal
 * object it created for `timeoutMs`, and the caller's is the one it was handed. A composed signal
 * cannot answer "who fired" on its own, because `AbortSignal.any` propagates the reason and not the
 * source, so the two members are carried separately to the throw site.
 */
export interface AbortSources {
  /** The signal sol minted for `timeoutMs`, when the caller asked for one. */
  readonly timeout: AbortSignal | undefined
  /** The caller's own signal, which may itself be composed and may carry a disconnect. */
  readonly caller: AbortSignal | undefined
}

function combinedSignal(opts: SafeFetchOptions): {
  signal: AbortSignal | undefined
  sources: AbortSources
} {
  // Reuse the kernel's single composition point (utils/signals.ts) so safeFetch
  // and executeExtension never drift in how they compose caller + timeout signals.
  const timeout = opts.timeoutMs ? AbortSignal.timeout(opts.timeoutMs) : undefined
  return {
    signal: composeSignals([opts.signal, timeout]),
    sources: { timeout, caller: opts.signal },
  }
}

/**
 * Who cut the request short, read off the signals rather than out of the error.
 *
 * ## THE ORDER IS A DECISION AND NOT AN ACCIDENT
 *
 * The timeout is asked first because it is the one source sol OWNS: it minted that signal, so an
 * aborted timeout is a fact rather than an inference. Two signals aborting in the same tick is
 * possible and unobservable, so a simultaneous abort is reported as the one sol can be certain
 * about, which is stated here rather than discovered by somebody reading two incident reports.
 *
 * ## THE DISCONNECT IS IDENTIFIED BY CLASS
 *
 * `RequestDisconnected` is the reason {@link onRequestDisconnect} aborts with, so this reads an
 * `instanceof` and never a message. The first version of that seam aborted with
 * `new Error('client_disconnect')`, and attributing on that string would have been a control a
 * reworded message deletes. It is checked on the CALLER's signal because that is where a host
 * composes its disconnect latch in, and `AbortSignal.any` hands the reason through.
 *
 * ## AND `unknown` IS REACHED, which is why it is a member
 *
 * An `AbortError` can arrive from the socket layer with no signal of ours aborted at all. Reporting
 * that as a timeout would be an absence folded into a measurement, which is EGR-04's own fail
 * posture in its own words.
 *
 * ## EXPORTED SO IT CAN BE TESTED WITHOUT A SOCKET, which is this module's own precedent
 *
 * `connectionFailureReason` is exported for exactly this reason and says so: a branch that only a
 * particular machine reaches is a branch no suite on another machine covers. The `unknown` arm is
 * that branch here. Reaching it through `safeFetch` needs an abort raised with no signal of ours
 * holding anything, which no test can construct through the public seam, so an arm that is real in
 * production would have shipped with no witness at all, which is `06-isolation.md`'s ISO-04 shape
 * read from the inside. Exporting the pure function is what makes the fourth member of the
 * vocabulary assertable, and being exported it is public surface and documented as such rather
 * than described as internal.
 */
export function abortReasonOf(sources: AbortSources | undefined): AbortReason {
  if (sources === undefined) return 'unknown'
  if (sources.timeout?.aborted === true) return 'timeout'
  if (sources.caller?.aborted === true) {
    return sources.caller.reason instanceof RequestDisconnected
      ? 'client-disconnect'
      : 'caller-signal'
  }
  return 'unknown'
}

/**
 * Build the `fetch` init shared by the two non-pinned paths (trusted-host,
 * loopback): `redirect: 'manual'` plus the timeout/caller signal, with the
 * optional method/headers/body set ONLY when present. Setting a field to
 * `undefined` is equivalent to omitting it for `fetch`, but under
 * `exactOptionalPropertyTypes` the compiler refuses `undefined` on `RequestInit`'s
 * optional members, so we omit them explicitly.
 */
function nonPinnedInit(opts: SafeFetchOptions): {
  init: RequestInit
  sources: AbortSources
} {
  const init: RequestInit = { redirect: 'manual' }
  if (opts.method !== undefined) init.method = opts.method
  if (opts.headers !== undefined) init.headers = opts.headers
  const body = normalizeBody(opts.body)
  if (body !== undefined) init.body = body
  // The sources travel beside the init, because EGR-04's attribution happens in the CATCH and the
  // composed signal cannot say which of its members fired. Returning a pair rather than reaching
  // for `combinedSignal` a second time in the catch is the same argument this module makes about
  // the ceiling: a value computed twice is a value that comes to differ.
  const { signal, sources } = combinedSignal(opts)
  if (signal !== undefined) init.signal = signal
  return { init, sources }
}

/**
 * True when `url`'s origin is one the caller's operator declared as their own.
 *
 * Compared as parsed origins rather than as strings, so `HTTP://Vllm:8000/` and
 * `http://vllm:8000` are the same declaration and a trailing slash is not a
 * second one. Anything that fails to parse simply does not match and falls
 * through to the pinned path, which then refuses it properly.
 *
 * The `'null'` check is the one that matters. A URL with a scheme the parser does
 * not treat as special (`foo://bar`) has the literal origin `"null"`, and so does
 * a malformed declaration, so without this two unrelated unparseable things would
 * compare equal and a garbage entry in the list would admit a garbage URL.
 *
 * Exported because the transport is not the only place that asks this question. A
 * satellite reporting on an endpoint has to know whether the operator called it
 * their own infrastructure, and answering it with a second comparison is how the
 * two end up disagreeing about a trailing slash on the day it matters.
 */
export function matchesDeclaredOrigin(
  url: string,
  origins: readonly string[] | undefined
): boolean {
  if (!origins || origins.length === 0) return false
  let target: string
  try {
    target = new URL(url).origin
  } catch {
    return false
  }
  if (target === 'null') return false
  return origins.some((candidate) => {
    try {
      return new URL(candidate).origin === target
    } catch {
      return false
    }
  })
}

/**
 * Fetch a URL under the guard, with a ceiling the caller names.
 *
 * THE OPTIONS ARGUMENT LOST ITS `= {}` DEFAULT, and that is EGR-01 working rather than a
 * convenience removed. A default object cannot carry a `maxBytes`, so leaving it would have made
 * the required field optional at exactly the call shape most callers use, which is the one place
 * the optionality construct had to hold. Every call names a ceiling now, buffered or streamed,
 * which is the break the invariant states and the cost of a ceiling that cannot be forgotten.
 */
export async function safeFetch(url: string, opts: SafeFetchOptions): Promise<Response> {
  // Resolved once, up front, because it qualifies the streaming rule below as
  // well as choosing the path. Computing it inside the dispatch instead is how
  // adding a strictly MORE permissive flag ends up throwing: a caller that passed
  // both `allowLoopback` and a declared origin would trip the guard on its way to
  // a mode that streams perfectly well.
  const declared = matchesDeclaredOrigin(url, opts.allowedOrigins)

  // Streaming is a pinned-path feature, and both pinned paths support it. The
  // trusted/loopback modes use a buffered `fetch`, so honoring `streaming` there
  // would silently no-op; reject the combination instead of degrading it.
  if (opts.streaming && (opts.trustedHost || (opts.allowLoopback && !declared))) {
    throw new SafeFetchError(
      'streaming_unsupported_mode',
      'safeFetch: streaming is only supported on the pinned paths, not with trustedHost/allowLoopback',
      // The guard declining a combination of options, which is what `refused` means on this surface:
      // the call will never work and no retry changes that. It is not `aborted`, which is about a
      // request that started.
      'refused'
    )
  }
  // The two non-pinned routes call the global `fetch` and have no data loop of their own, so the
  // ceiling wraps their body HERE, in one place for both, rather than inside each. Writing it twice
  // is how a required option comes to be read on two modes and ignored on two, which is the shape
  // F38 measured on this same seam.
  if (opts.trustedHost) return boundedBody(await trustedHostFetch(url, opts), opts.maxBytes)
  // Ahead of the loopback hatch, because a declared origin MAY be loopback and
  // the two answer different questions: `allowLoopback` is a dev-time escape
  // hatch that gives up the pin, a declared origin keeps it and merely inverts
  // which addresses it will accept.
  if (declared) return declaredOriginFetch(url, opts)
  if (opts.allowLoopback && isLoopbackUrl(url)) {
    return boundedBody(await loopbackFetch(url, opts), opts.maxBytes)
  }
  return pinnedFetch(url, opts)
}

/**
 * Fetch an origin the operator declared as their own infrastructure.
 *
 * Pinned, exactly like the public path, and that is the point. The naive version
 * of this feature hands the URL to `fetch` and calls the declaration sufficient,
 * which quietly gives up three things at once: the single-resolution pin that
 * closes DNS rebinding, the guarantee that the address is the one that was
 * checked, and any say at all in whether the destination is really internal. All
 * three come back by reusing the same machinery with one requirement inverted.
 *
 * The inversion is the security argument. {@link resolvePinnedInternalTarget}
 * demands loopback or RFC 1918 / ULA and refuses everything else, so a declared
 * origin that resolves to a public address never gets dialed. Without that, one
 * config line would put an `Authorization: Bearer` header on a cleartext request
 * across the internet, and boot would have approved it.
 */
async function declaredOriginFetch(url: string, opts: SafeFetchOptions): Promise<Response> {
  const target = await resolvePinnedInternalTarget(url)
  if (typeof target === 'string') {
    // Same split as the public path: a DNS failure is transient and revalidates on a retry,
    // everything else is a structural refusal that will never succeed. Only the refusals trip the
    // Isthmus; flaky resolution is not an intrusion signal. The transient kind is read off the
    // taxonomy's own row for a resolver failure rather than written as a literal, so this seam and
    // `classifyTransportFailure` cannot come to answer the same fact differently.
    // NARROWED TO THE KINDS THIS DOOR ADMITS, which is EGR-04's overload arriving at a caller.
    // A refusal is never an abort, so the local says so and the compiler holds the constructor's
    // first overload out of reach rather than the author remembering it does not apply.
    const kind: Exclude<SafeFetchFailureKind, 'aborted'> =
      target === 'url_dns_failure' ? TRANSPORT_FAILURE_VERDICTS.dns_failure : 'refused'
    if (kind === 'refused') {
      emitIsthmusEvent('guard.outbound_fetch', { metadata: { reason: target } })
    }
    throw new SafeFetchError(
      target,
      `safeFetch: refusing to fetch declared origin ${redactUrl(url)} (${target})`,
      kind
    )
  }
  const https = target.url.protocol === 'https:'
  return pinnedRequest(target, opts, https)
}

async function trustedHostFetch(url: string, opts: SafeFetchOptions): Promise<Response> {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    throw new SafeFetchError('url_invalid', `safeFetch: invalid url ${redactUrl(url)}`, 'refused')
  }
  if (u.protocol !== 'https:') {
    throw new SafeFetchError(
      'url_must_be_https',
      `safeFetch: trusted host must be https (${u.protocol})`,
      'refused'
    )
  }
  if (!TRUSTED_FETCH_HOSTS.has(u.hostname.toLowerCase())) {
    emitIsthmusEvent('guard.outbound_fetch', {
      metadata: { reason: 'host_not_trusted', host: u.hostname.slice(0, 64) },
    })
    throw new SafeFetchError(
      'host_not_trusted',
      `safeFetch: ${u.hostname} is not in the trusted-host allowlist`,
      'refused'
    )
  }
  // Not pinned (CDN/edge rotation must keep working), but still no auto-redirect
  // and a shared timeout. body is normalized so URLSearchParams works uniformly.
  // safe-fetch-ok: the one trusted-host fetch, host allowlisted + https-asserted above.
  const { init, sources } = nonPinnedInit(opts)
  return classifiedFetch(url, init, sources)
}

async function loopbackFetch(url: string, opts: SafeFetchOptions): Promise<Response> {
  // Explicit loopback escape hatch (test/dev in-process listeners). The target is
  // a trusted local listener, not an attacker-influenced host, so it is not
  // pinned. safe-fetch-ok: loopback opt-in, gated by the caller's policy flag.
  const { init, sources } = nonPinnedInit(opts)
  return classifiedFetch(url, init, sources)
}

/**
 * The global `fetch`, with the taxonomy wrapped around it. F38, and the whole of it.
 *
 * The two routes above are the ones the audit of 2026-09-14 anchored: `trustedHostFetch` and
 * `loopbackFetch` called `fetch` with no `try`, so on the modes that carry every Paddle and Lemon
 * Squeezy call a dead port, a resolver that could not answer and a rejected certificate all
 * rejected with undici's raw `TypeError: fetch failed`. No `kind`, no `retryable`,
 * `instanceof SafeFetchError` false, `isPinRefusal` false. The remedy the ledger names is this one:
 * the same `classifyTransportFailure` mapping the pinned path uses.
 *
 * WRITTEN ONCE FOR BOTH ROUTES rather than twice, for the reason `safeFetch`'s own ceiling comment
 * gives about `boundedBody`: a control written at each of two call sites is how it comes to be read
 * at one of them. There is no third caller and the function is private, so the choke is the
 * function rather than a rule about it.
 */
async function classifiedFetch(
  url: string,
  init: RequestInit,
  sources: AbortSources
): Promise<Response> {
  try {
    return await fetch(url, init)
  } catch (error) {
    throw asSafeFetchError(error, url, sources)
  }
}

/**
 * The pinned dial's promise, with a synchronous throw out of the dial classified too.
 *
 * F97's SECOND HALF, and it is a hole of the promise constructor rather than of this module's
 * logic: a throw out of the executor rejects with whatever was thrown, so `transport(...)`
 * refusing a method with `ERR_INVALID_HTTP_TOKEN`, or `req.write(body)` refusing a body, reached a
 * caller as a raw `TypeError` on the DEFAULT mode. Every other rejection from that promise carried
 * a kind, which is what made this one hard to see: the arm that was missing is the one no test
 * exercises, because it needs a malformed call rather than a malformed network.
 *
 * WHAT IT DOES NOT REACH, said here rather than papered over with a control for an unreachable
 * state. A synchronous throw inside the response callback is not inside this `try`, because that
 * callback runs from node's IO loop long after the executor returned. The only synchronous throwers
 * in it are the `Headers.set` calls, over header names and values node's own parser has already
 * refused on the way in, so there is no wire input that enters that state, and writing a catch for
 * it would be `06-isolation.md`'s ISO-04 shape: a control whose state production cannot construct.
 */
function classifiedDial(
  url: string,
  sources: AbortSources,
  dial: (resolve: (value: Response) => void, reject: (reason: unknown) => void) => void
): Promise<Response> {
  return new Promise<Response>((resolve, reject) => {
    try {
      dial(resolve, reject)
    } catch (error) {
      reject(asSafeFetchError(error, url, sources))
    }
  })
}

async function pinnedFetch(url: string, opts: SafeFetchOptions): Promise<Response> {
  const target = await resolvePinnedHttpsTarget(url)
  if (typeof target === 'string') {
    // url_dns_failure is transient (retry re-validates); everything else is a
    // structural/security rejection that must not be retried. Only the
    // security rejections trip the Isthmus. A flaky DNS is not an intrusion
    // signal. Same derivation as the declared-origin path above, off the same row.
    // NARROWED TO THE KINDS THIS DOOR ADMITS, which is EGR-04's overload arriving at a caller.
    // A refusal is never an abort, so the local says so and the compiler holds the constructor's
    // first overload out of reach rather than the author remembering it does not apply.
    const kind: Exclude<SafeFetchFailureKind, 'aborted'> =
      target === 'url_dns_failure' ? TRANSPORT_FAILURE_VERDICTS.dns_failure : 'refused'
    if (kind === 'refused') {
      emitIsthmusEvent('guard.outbound_fetch', { metadata: { reason: target } })
    }
    throw new SafeFetchError(
      target,
      `safeFetch: refusing to fetch ${redactUrl(url)} (${target})`,
      kind
    )
  }

  return pinnedRequest(target, opts, true)
}

/**
 * Issue the request against an already-validated, already-chosen address.
 *
 * Shared by both pinned paths so the pin, the identity encoding, the manual
 * redirect posture, the streaming branch and the timeout are written once. They
 * were briefly written twice, and the second copy is always the one that turns
 * out to be missing something a year later.
 *
 * `https` selects the transport and the default port. It is a parameter rather
 * than something read off the URL inside because the two callers have already
 * decided which schemes they permit, and re-deriving it here would put that
 * decision in a third place.
 */
function pinnedRequest(
  target: PinnedHttpsTarget,
  opts: SafeFetchOptions,
  https: boolean
): Promise<Response> {
  const { url: u, hostname, address, family } = target
  const headers: Record<string, string> = {
    // Disable compression so we never have to decompress to read the body: these
    // endpoints honor identity and the responses are small JSON/text.
    'accept-encoding': 'identity',
    ...(opts.headers ?? {}),
    // `u.host`, not `u.hostname`: it carries the port when the URL names a
    // non-default one, and drops it when it does not. The bare hostname was
    // correct for as long as this path only ever dialed 443, and became wrong the
    // day it started dialing a model server on 8000, where a vhost-routing proxy
    // has nothing to route on.
    //
    // This is a behavior change, not a no-op, and it is worth being honest about
    // which callers see it: any pinned URL naming an explicit non-default port,
    // which in this repo means an OIDC issuer or a Vault endpoint on something
    // other than 443. They now receive `host:port`, which is what RFC 9110 asks
    // for and what every other HTTP client sends. A server that was relying on
    // the port being absent was being told something untrue.
    'host': u.host,
  }
  const body = normalizeBody(opts.body)
  const { signal, sources } = combinedSignal(opts)
  const transport = https ? httpsRequest : httpRequest

  return classifiedDial(u.href, sources, (resolve, reject) => {
    const req = transport(
      {
        host: hostname,
        // SNI + cert validation against the real hostname. Meaningless over
        // plain HTTP, and only ever set there, so it is scoped to the TLS case.
        ...(https ? { servername: hostname } : {}),
        port: u.port ? Number(u.port) : https ? 443 : 80,
        path: `${u.pathname}${u.search}`,
        method: opts.method ?? 'GET',
        headers,
        // PIN: every connection resolves to the validated address, or to the
        // validated SET when the resolver found several. The hostname argument is
        // ignored, so there is no second DNS lookup to rebind. Honours Node's
        // Happy-Eyeballs `{ all }` contract (see pinnedLookupAll).
        lookup: target.addresses
          ? pinnedLookupAll(target.addresses)
          : pinnedLookup(address, family),
        signal,
      },
      (res) => {
        const status = res.statusCode ?? 502
        const outHeaders = new Headers()
        for (const [k, v] of Object.entries(res.headers)) {
          if (typeof v === 'string') outHeaders.set(k, v)
          else if (Array.isArray(v)) outHeaders.set(k, v.join(', '))
        }

        // STREAMING (opt-in): hand the body to the Response as an incremental web
        // stream instead of buffering it. The pin is a connect-time `lookup`
        // property on the socket, so reading `res` chunk by chunk stays on the
        // same validated address (no second lookup, no rebind). Cancelling the
        // Response body destroys `res` (the socket). NULL_BODY statuses fall
        // through to the buffered path, which yields a null body.
        if (opts.streaming && !NULL_BODY_STATUS.has(status)) {
          // The ceiling rides on the web stream here, counted as the consumer pulls. Nothing is
          // accumulated on this branch, so a body that is dropped unread was never a ceiling's
          // business; what this stops is an incremental read that never ends.
          resolve(
            boundedBody(
              new Response(Readable.toWeb(res) as ReadableStream, { status, headers: outHeaders }),
              opts.maxBytes
            )
          )
          return
        }

        // @sol-invariant EGR-01 choke
        // THE CEILING IS COUNTED HERE AND NOT AT THE CALLER, which is finding 27 of the audit of
        // 2026-09-14 and the ledger's F7. This loop used to push every chunk and concatenate them
        // below with no cap of any kind, so the body a caller received was already resident and a
        // ceiling the caller applied counted bytes the heap was holding. Past the ceiling the
        // socket is DESTROYED and the promise rejects before any `Response` exists, so nothing
        // past it is ever held.
        const chunks: Buffer[] = []
        let seen = 0
        let refused = false
        res.on('data', (c: Buffer) => {
          if (refused) return
          seen += c.byteLength
          if (seen > opts.maxBytes) {
            refused = true
            // Destroy before rejecting: the socket goes whether or not the caller handles the
            // rejection, and `chunks` is released so the partial body is not held either.
            chunks.length = 0
            res.destroy()
            reject(
              new SafeFetchError(
                'response_too_large',
                `safeFetch: response exceeded maxBytes (${opts.maxBytes}), socket destroyed`,
                'too-large'
              )
            )
            return
          }
          chunks.push(c)
        })
        // @sol-invariant-end EGR-01
        res.on('end', () => {
          if (refused) return
          const payload =
            NULL_BODY_STATUS.has(status) || chunks.length === 0 ? null : Buffer.concat(chunks)
          // A 3xx is returned as-is; pinned mode never follows a redirect, so the
          // caller decides (every caller treats a 3xx as a terminal failure).
          resolve(new Response(payload, { status, headers: outHeaders }))
        })
        // F97's FIRST HALF. This was `res.on('error', reject)`, so an error raised AFTER the
        // headers arrived rejected bare: a connection torn down at byte 900 of a 1 MB body is the
        // commonest shape there is, and it reached a caller with no `kind` at all while the two
        // arms above it carried one. The classifier is the same one the connect error uses, which
        // is the point: a mid-body reset and a failed dial are both `connection_reset` territory
        // and nothing about the phase they happen in changes the operator's next question.
        res.on('error', (err) => reject(asSafeFetchError(err, u.href, sources)))
      }
    )
    req.on('error', (err) => reject(asSafeFetchError(err, u.href, sources)))
    if (body !== undefined) req.write(body)
    req.end()
  })
}
