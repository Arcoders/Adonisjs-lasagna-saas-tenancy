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
import { composeSignals } from './signals.js'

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
            false,
            { kind: 'too-large' }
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
          false,
          { kind: 'too-large' }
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
 * `retryable` says whether another attempt is worth making. `kind` says what
 * happened, and is the field to branch on when the remedy differs; see
 * {@link SafeFetchFailureKind}. `kind` defaults to the pre-taxonomy meaning of
 * `retryable`, so every throw site that predates it keeps its exact behaviour.
 */
export class SafeFetchError extends Error {
  readonly kind: SafeFetchFailureKind

  constructor(
    public readonly code: string,
    message: string,
    public readonly retryable: boolean = false,
    options?: ErrorOptions & { kind?: SafeFetchFailureKind }
  ) {
    super(message, options)
    this.name = 'SafeFetchError'
    this.kind = options?.kind ?? (retryable ? 'transient' : 'refused')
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
  /** Sol did not recognise the code. Said out loud, never folded into one of the above. */
  'network_unclassified',
] as const

/** Why a dial did not produce a response, as the element type of {@link TRANSPORT_FAILURE_REASONS}. */
export type TransportFailureReason = (typeof TRANSPORT_FAILURE_REASONS)[number]

/**
 * What each reason means for a retry and for the published `kind`, total over the reasons.
 *
 * Total on purpose, per `00-foundation.md`'s discipline rule 12: a reason added to the array above
 * does not compile until somebody decides both of its answers here, which is the one question a new
 * socket code actually raises. Note what is NOT a behaviour change: every reason that used to reach
 * the collapsed `network_error` keeps `retryable: true` and `kind: 'transient'`, so F99's repair
 * moves the operator-facing `code` and nothing else. A reason whose retry answer differed from
 * today's would be a separate decision and is not smuggled in here.
 */
const TRANSPORT_FAILURE_VERDICTS: Record<
  TransportFailureReason,
  { readonly retryable: boolean; readonly kind: SafeFetchFailureKind }
> = {
  request_aborted: { retryable: false, kind: 'aborted' },
  tls_error: { retryable: false, kind: 'tls' },
  dns_failure: { retryable: true, kind: 'transient' },
  connection_refused: { retryable: true, kind: 'transient' },
  connection_reset: { retryable: true, kind: 'transient' },
  connect_timeout: { retryable: true, kind: 'transient' },
  host_unreachable: { retryable: true, kind: 'transient' },
  network_unclassified: { retryable: true, kind: 'transient' },
}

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
  if (err.name === 'AbortError' || err.code === 'ABORT_ERR') return 'request_aborted'
  if (err.code === undefined) return undefined
  if (TLS_FAILURE_CODES.has(err.code)) return 'tls_error'
  return SOCKET_CODE_REASONS[err.code]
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
  err: Error & { code?: string; name?: string; errors?: unknown }
): {
  code: TransportFailureReason
  retryable: boolean
  kind: SafeFetchFailureKind
} {
  let reason = reasonOfCode(err)
  if (reason === undefined && Array.isArray(err.errors)) {
    const inner = new Set<TransportFailureReason>()
    for (const one of err.errors) {
      const found = reasonOfCode((one ?? {}) as { code?: string; name?: string })
      if (found !== undefined) inner.add(found)
    }
    if (inner.size === 1) reason = [...inner][0]
  }
  const code = reason ?? 'network_unclassified'
  return { code, ...TRANSPORT_FAILURE_VERDICTS[code] }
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

function combinedSignal(opts: SafeFetchOptions): AbortSignal | undefined {
  // Reuse the kernel's single composition point (utils/signals.ts) so safeFetch
  // and executeExtension never drift in how they compose caller + timeout signals.
  return composeSignals([
    opts.signal,
    opts.timeoutMs ? AbortSignal.timeout(opts.timeoutMs) : undefined,
  ])
}

/**
 * Build the `fetch` init shared by the two non-pinned paths (trusted-host,
 * loopback): `redirect: 'manual'` plus the timeout/caller signal, with the
 * optional method/headers/body set ONLY when present. Setting a field to
 * `undefined` is equivalent to omitting it for `fetch`, but under
 * `exactOptionalPropertyTypes` the compiler refuses `undefined` on `RequestInit`'s
 * optional members, so we omit them explicitly.
 */
function nonPinnedInit(opts: SafeFetchOptions): RequestInit {
  const init: RequestInit = { redirect: 'manual' }
  if (opts.method !== undefined) init.method = opts.method
  if (opts.headers !== undefined) init.headers = opts.headers
  const body = normalizeBody(opts.body)
  if (body !== undefined) init.body = body
  const signal = combinedSignal(opts)
  if (signal !== undefined) init.signal = signal
  return init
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
      'safeFetch: streaming is only supported on the pinned paths, not with trustedHost/allowLoopback'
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
    // Same split as the public path: a DNS failure is transient and retryable,
    // everything else is a structural refusal that will never succeed. Only the
    // refusals trip the Isthmus; flaky resolution is not an intrusion signal.
    const retryable = target === 'url_dns_failure'
    if (!retryable) {
      emitIsthmusEvent('guard.outbound_fetch', { metadata: { reason: target } })
    }
    throw new SafeFetchError(
      target,
      `safeFetch: refusing to fetch declared origin ${redactUrl(url)} (${target})`,
      retryable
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
    throw new SafeFetchError('url_invalid', `safeFetch: invalid url ${redactUrl(url)}`)
  }
  if (u.protocol !== 'https:') {
    throw new SafeFetchError(
      'url_must_be_https',
      `safeFetch: trusted host must be https (${u.protocol})`
    )
  }
  if (!TRUSTED_FETCH_HOSTS.has(u.hostname.toLowerCase())) {
    emitIsthmusEvent('guard.outbound_fetch', {
      metadata: { reason: 'host_not_trusted', host: u.hostname.slice(0, 64) },
    })
    throw new SafeFetchError(
      'host_not_trusted',
      `safeFetch: ${u.hostname} is not in the trusted-host allowlist`
    )
  }
  // Not pinned (CDN/edge rotation must keep working), but still no auto-redirect
  // and a shared timeout. body is normalized so URLSearchParams works uniformly.
  // safe-fetch-ok: the one trusted-host fetch, host allowlisted + https-asserted above.
  return fetch(url, nonPinnedInit(opts))
}

async function loopbackFetch(url: string, opts: SafeFetchOptions): Promise<Response> {
  // Explicit loopback escape hatch (test/dev in-process listeners). The target is
  // a trusted local listener, not an attacker-influenced host, so it is not
  // pinned. safe-fetch-ok: loopback opt-in, gated by the caller's policy flag.
  return fetch(url, nonPinnedInit(opts))
}

async function pinnedFetch(url: string, opts: SafeFetchOptions): Promise<Response> {
  const target = await resolvePinnedHttpsTarget(url)
  if (typeof target === 'string') {
    // url_dns_failure is transient (retry re-validates); everything else is a
    // structural/security rejection that must not be retried. Only the
    // security rejections trip the Isthmus. A flaky DNS is not an intrusion
    // signal.
    const retryable = target === 'url_dns_failure'
    if (!retryable) {
      emitIsthmusEvent('guard.outbound_fetch', { metadata: { reason: target } })
    }
    throw new SafeFetchError(
      target,
      `safeFetch: refusing to fetch ${redactUrl(url)} (${target})`,
      retryable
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
  const signal = combinedSignal(opts)
  const transport = https ? httpsRequest : httpRequest

  return new Promise<Response>((resolve, reject) => {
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
                false,
                { kind: 'too-large' }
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
        res.on('error', reject)
      }
    )
    req.on('error', (err) => {
      const { code, retryable, kind } = classifyTransportFailure(err)
      reject(
        new SafeFetchError(
          code,
          `safeFetch: ${redactUrl(u.href)} ${connectionFailureReason(err)}`,
          retryable,
          { cause: err, kind }
        )
      )
    })
    if (body !== undefined) req.write(body)
    req.end()
  })
}
