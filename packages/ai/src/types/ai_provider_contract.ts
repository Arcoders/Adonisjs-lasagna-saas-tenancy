import type { AIProviderName } from '../define_config.js'
import type { AiStopDisposition } from '../providers/wire/stop_reason.js'

/**
 * The kind of one {@link AIContentPart}. Published OPEN on purpose: a host that
 * switches on it has to treat an unknown kind as its default case, so the day
 * `audio` or `video` joins the union that host still compiles and adding a kind
 * stays a minor. The package's own switches run over the CLOSED
 * {@link AIContentPart} union and fail the build instead, which is the right
 * side of the trade to be strict on: inside, a dropped part is a bug; outside, a
 * required rewrite is a broken promise.
 */
export type AIContentPartKind = 'text' | 'image' | (string & {})

/** Text: the only kind a turn had back when a turn was only ever a string. */
export interface AITextPart {
  readonly kind: 'text'
  readonly text: string
}

/**
 * Image bytes, with the two numbers that make them affordable to reserve for.
 * `width` and `height` are REQUIRED, not conveniences: a vision model is priced
 * geometrically rather than by byte count, so a part that cannot say how big the
 * picture is cannot be estimated, and estimating from base64 length overshoots
 * by orders of magnitude, which inflates the reservation and can refuse a tenant
 * who has not spent anything.
 *
 * `digest` is a content hash. It is what the audit row records, together with
 * the media type and the dimensions, so the trail can say an image was present
 * without the trail becoming a place tenant documents are kept.
 */
export interface AIImagePart {
  readonly kind: 'image'
  readonly mediaType: string
  readonly bytes: Uint8Array
  readonly width: number
  readonly height: number
  readonly digest: string
}

/**
 * One ordered piece of a message's content. Closed inside the package so every
 * switch is total at compile time; see {@link AIContentPartKind} for the open
 * half of that contract.
 */
export type AIContentPart = AITextPart | AIImagePart

/**
 * A single chat message handed to a provider. `content` is ALWAYS a string (an
 * assistant round that only invokes tools carries `''`), so every
 * `.content.length` bound holds without a content union. The tool fields are
 * optional and server-internal: `toolCalls` rides the assistant round the model
 * used to call tools, and role `'tool'` with `toolCallId` is a fenced, bounded
 * result turn the gateway authors between rounds. The client-facing parser
 * (`parseChatBody`) admits only `system|user|assistant` string content, so a
 * client can never submit `toolCalls` or a `'tool'` turn: every tool turn is
 * server-authored, which closes the forged-tool-result surface at the front door.
 */
export interface AIMessage {
  readonly role: 'system' | 'user' | 'assistant' | 'tool'
  readonly content: string
  /**
   * The full ordered content, present only on a turn that carries more than
   * text. Absent on every turn the chat spine has ever assembled, which is why
   * this is additive rather than a `string | AIContentPart[]` union: the eight
   * places that measure `content.length` (the assembled-prompt total, the
   * `maxPromptChars` bound, the memory and retrieved-context budgets, the last
   * user turn, the injection classifier, the operation descriptor and the
   * memory writer) all measure TEXT, and the text stays exactly where it was.
   *
   * INVARIANT I14: `content` is always the textual projection of `parts`, which
   * is the concatenation of the text parts in order. An image contributes no
   * text, deliberately: it is not text, and minting a placeholder would make the
   * injection classifier and the DLP window look like they had seen something
   * they cannot see. That blind spot is written down in the threat model instead.
   *
   * The one real risk of an additive field is a message whose `content` and
   * `parts` disagree, so there is exactly one constructor that can mint one
   * (`aiMessage()`), and a source scan makes an object literal carrying `parts`
   * anywhere else a red build.
   */
  readonly parts?: readonly AIContentPart[]
  /** Present on an assistant round that invoked tools; `content` may be `''`. Server-authored, never client-submitted. */
  readonly toolCalls?: readonly AIToolCall[]
  /** Present on a `role: 'tool'` result turn: the id of the {@link AIToolCall} this answers. Server-authored. */
  readonly toolCallId?: string
}

/**
 * One tool invocation the model emitted. `arguments` is the raw accumulated JSON
 * text exactly as the provider streamed it, validated later against the tool's
 * schema before any execution, never `any` and never pre-parsed here. `id`
 * correlates the later `role: 'tool'` result turn.
 */
export interface AIToolCall {
  readonly id: string
  readonly name: string
  readonly arguments: string
}

/**
 * A tool advertised to the model on a request. Wire-facing: `inputSchema` is the
 * JSON-Schema object the provider shows the model so it formats arguments;
 * `mode` marks a read tool (the default) apart from an `action` (mutating) tool,
 * a hard-gated, off-by-default capability. This is the tool's public shape; a
 * host's executable definition (handler, authorization) extends it server-side.
 */
export interface AIToolDefinition {
  readonly name: string
  readonly description: string
  readonly inputSchema: Readonly<Record<string, unknown>>
  readonly mode?: 'read' | 'action'
}

/**
 * A request to stream a completion. `model` is a per-request override (validated
 * against the provider's `allowedModels`); `maxTokens` is the per-request output
 * cap that becomes the reservation worst case (config default applied when
 * omitted). Both are input, never class constants.
 */
export interface AIStreamRequest {
  readonly messages: readonly AIMessage[]
  readonly model?: string | undefined
  readonly maxTokens?: number
  /**
   * The tools advertised to the model this round. Present only on a tool-loop
   * request; absent leaves the provider serialization byte-for-byte a plain chat
   * call (zero overhead for non-tool chat). A provider whose `capabilities.tools`
   * is not `true` refuses a tools-carrying request rather than silently dropping.
   */
  readonly tools?: readonly AIToolDefinition[]
  /**
   * How the model may use the advertised tools: `'auto'` (the default when
   * `tools` is present) lets it choose, `'none'` forbids a call this round, and
   * `{ name }` forces one specific tool. Ignored when `tools` is absent.
   */
  readonly toolChoice?: 'auto' | 'none' | { readonly name: string }
}

/**
 * One streamed fragment. `data` is the raw token text; `tokens` is the cost of
 * this fragment and MUST be >= 0; `id` is an optional monotonic SSE id for
 * `Last-Event-ID` resume; `event` is an optional SSE event name (defaults to
 * `'token'`, with `'usage'`, `'tool_call'` and `'stop'` reserved). Readonly: a
 * provider hands back immutable fragments.
 */
export interface StreamFragment {
  readonly data: string
  readonly tokens: number
  readonly id?: string
  readonly event?: string
  /**
   * Set when `event` is `'tool_call'`: the tool the model invoked this round.
   * `tokens` is 0 (generation is metered by the `usage` fragment); the tool loop
   * intercepts these between rounds and never streams `arguments` to the client
   * by default.
   */
  readonly toolCall?: AIToolCall
  /**
   * Set when `event` is `'stop'`: what the model's own stop reason meant, with
   * the vendor's sanitized word in `data`. Emitted only when the reason is
   * something OTHER than a clean end, so a normal answer streams exactly the
   * fragments it always did.
   *
   * A provider that reports no stop reason simply never emits the fragment, and
   * the call is treated as a clean end — the only honest reading, since a
   * provider that does not say why it stopped has told us nothing to act on.
   */
  readonly stopReason?: AiStopDisposition
  /**
   * The model identifier the provider reported for THIS response, when its wire
   * format carries one (`message_start.message.model` on Anthropic, `model` on
   * every OpenAI-compatible chunk). Distinct from the requested model: an alias
   * like `claude-sonnet-latest` resolves to a dated build, and only recording what
   * came back makes a silent re-point visible after the fact.
   *
   * A provider that reports nothing simply omits it, and the audit column stays
   * null. This is a report, never a pin: for a remote API there is no artifact to
   * verify, so claiming otherwise would be a promise the library cannot keep.
   */
  readonly modelVersion?: string
}

/** What a provider declares it can do. The registry gates on `streaming`. */
export interface AICapabilities {
  readonly streaming: boolean
  /**
   * Whether the provider understands tool / function calling (emits `tool_call`
   * fragments and serializes tool turns). Optional and defaults to absent; a
   * request carrying `tools` to a provider without `tools === true` fails closed
   * rather than silently dropping the tools.
   */
  readonly tools?: boolean
  /**
   * Whether the adapter can serialize image parts into its dialect. It is a
   * CEILING, never the answer: vision belongs to the model, not to the vendor.
   * Anthropic serves models that see and models that do not; an OpenAI-compatible
   * endpoint serves whatever was loaded onto it. So an adapter declaring `true`
   * says only that it knows how to put a picture on the wire, and which models may
   * actually be sent one is the host's declaration (`config.ai.vision.models`,
   * later the model catalog).
   *
   * Absent means no, and a request carrying images is refused rather than being
   * quietly flattened to its text. A scan that silently drops the page it was
   * asked to read returns invented fields, which is worse than a refusal because
   * it looks like an answer.
   */
  readonly vision?: boolean
}

/**
 * Why a reachability probe ended, in a vocabulary an operator can act on.
 *
 * The split that matters is between the three that mean THE ENDPOINT ANSWERED and
 * the three that mean nothing did, because those are different jobs. A model
 * server that answers `401` is running and holding the wrong key; one that answers
 * nothing is not running, or is not where the config says. The provider-health
 * circuit already separates a slow call from a failed one by counting them apart,
 * and this separates the failed ones by cause.
 */
export type AIProbeReason =
  /** Answered 2xx. The endpoint is there and the credential is accepted. */
  | 'ok'
  /** Answered 401 or 403: the endpoint is there, the credential is not accepted. */
  | 'unauthorized'
  /** Answered some other non-2xx. The endpoint is there; not every server serves this path. */
  | 'http_error'
  /** Nothing answered: refused, reset, or a name that does not resolve. */
  | 'unreachable'
  /** Nothing answered inside the probe's deadline. */
  | 'timeout'
  /** The SSRF pin refused the endpoint. A config fault, permanently true until it is fixed. */
  | 'endpoint_blocked'
  /**
   * A listener accepted the connection and the TLS handshake was rejected: a
   * self-signed or expired certificate, a private CA the trust store does not carry,
   * or plaintext behind an `https:` origin. Separate from `unreachable` because the
   * box IS up, and telling an operator otherwise sends them to restart a healthy
   * model server instead of fixing the certificate.
   */
  | 'tls_untrusted'

/**
 * What a cheap, unpriced reachability probe found.
 *
 * `reachable` is the question the probe exists to answer and is deliberately NOT a
 * synonym for `reason === 'ok'`: an endpoint that answers `401` is reachable. A
 * caller deciding whether to page somebody about a box reads `reachable`; one
 * writing the operator a sentence reads `reason`.
 */
export interface AIProviderProbe {
  /** True when the endpoint answered at all, whatever it answered. */
  readonly reachable: boolean
  readonly reason: AIProbeReason
  /** Wall-clock from the request leaving to the answer arriving, or to giving up. */
  readonly latencyMs: number
  /** The HTTP status, present exactly when something answered. */
  readonly status?: number
}

/**
 * The contract every AI provider satisfies. A provider encapsulates one model
 * vendor's wire format and streams a completion as an async iterable of
 * fragments. It is the public extension seam: a host implements it to add a
 * provider, registers it on `AIProviderRegistry`, and allow-lists it per tenant.
 * It mirrors `BillingProviderContract`, with a per-tenant selection model and a
 * streaming-presence gate instead of billing's version-only check.
 */
export interface AIProviderContract {
  /** The provider's stable name (matches an `allowedProviders` entry / a config block). */
  readonly name: AIProviderName

  /**
   * The contract version this provider was built against (see
   * `AI_CONTRACT_VERSION`). Absent registers with a one-time "unversioned"
   * warning, never a failure; declare it to opt into the compatibility check.
   */
  readonly contractVersion?: number | undefined

  /**
   * What the provider can do. `streaming` MUST be `true`: the registry's
   * unconditional presence gate rejects a provider that does not declare it, so
   * a non-streaming provider can never degrade a streaming call at runtime.
   */
  readonly capabilities: AICapabilities

  /**
   * A stable, one-way fingerprint of the provider's active API key (never the
   * key itself), for the per-key request rate limit
   * (`ext:ai:<op>:<tenant>:<keyFingerprint>`, the denial-of-wallet defense) and audit attribution.
   * Optional: a provider that cannot expose one is keyed by its `name` instead.
   */
  readonly keyFingerprint?: string | undefined

  /**
   * The model this provider runs when a request names none: its configured
   * `defaultModel`, or its built-in recommendation. Read by the currency cost gate, which
   * has to price the model that will ACTUALLY be dialed rather than the one the client
   * happened to name, and a request that names none is the common case.
   *
   * Optional, so a host provider written against an earlier contract keeps working
   * unchanged. When it is absent and the request names no model, the cost gate cannot
   * identify what it is about to buy and refuses fail-closed rather than pricing an
   * unknown; that only ever bites a host that has switched the cost governor on.
   */
  readonly defaultModel?: string | undefined

  /**
   * Boot-time validation of the provider's config slice (key presence, and for
   * a BYOK `baseUrl` the endpoint against the SSRF guard). Runs from
   * `AiProvider.boot()` so a missing key fails at boot, not at the first stream.
   */
  verifyConfig(): Promise<void>

  /**
   * Stream a completion. Yields `StreamFragment`s until the model stops. The
   * `signal` is the composed abort (timeout, liveness, client disconnect,
   * budget early-stop); the provider MUST stop pulling and release its transport
   * when it fires. Implementations stream over the kernel's IP-pinned fetch, so
   * every AI-initiated URL stays SSRF-checked.
   */
  stream(request: AIStreamRequest, signal: AbortSignal): AsyncIterable<StreamFragment>

  /**
   * Ask the endpoint whether it is there, cheaply and without generating a token.
   *
   * OPTIONAL, and absent means "cannot say" rather than "unhealthy": a provider
   * written against an earlier contract keeps working, and the doctor reports it as
   * unprobed instead of inventing a verdict. It exists for the deployment that runs
   * its own model server, where "the endpoint is wrong" and "the model is loading"
   * look identical from the outside and only one of them is worth waking up for.
   *
   * Three things it must NOT do, and each is a rule the guards enforce. It must not
   * be admitted by the provider-health circuit: a probe is how you find out what the
   * circuit is reacting to, so gating it behind an open circuit answers the question
   * with the question. It must not reserve or spend quota, because it buys nothing.
   * And it must not run on a request path: it is an operator action, and one probe
   * per inbound request is an amplifier pointed at the vendor.
   *
   * `signal` carries the caller's deadline. Implementations return a verdict rather
   * than throwing; a probe that threw would make "unreachable" indistinguishable
   * from "the probe itself is broken".
   */
  probe?(signal: AbortSignal): Promise<AIProviderProbe>
}
