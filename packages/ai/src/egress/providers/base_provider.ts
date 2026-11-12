import { createHash } from 'node:crypto'
import {
  isPinRefusal,
  safeFetch,
  SafeFetchError,
  type SafeFetchOptions,
} from '@adonisjs-lasagna/sol/egress'
import { assertNever } from '@adonisjs-lasagna/sol/sdk'
import { AI_CONTRACT_VERSION } from '../../runtime/contract_version.js'
import { WireBudget, type BudgetedByteSource } from '../wire/wire_budget.js'
import {
  AI_PROVIDER_PROBE_MAX_BYTES,
  AI_PROVIDER_STREAM_MAX_BYTES,
} from '../../config/constants.js'
import AIException from '../../runtime/ai_exception.js'
import { assertModelAllowed } from './model_allowlist.js'
import type { AIProviderConfig, AIProviderName } from '../../config/define_config.js'
import type {
  AICapabilities,
  AIProviderContract,
  AIProviderProbe,
  AIStreamRequest,
  StreamFragment,
} from '../../config/ai_provider_contract.js'

/**
 * The injectable transport seam. `fetch` defaults to the kernel's SSRF-pinned
 * `safeFetch`; tests inject a fake fetch that returns a canned streaming Response
 * so the full adapter (request build to parse to error map) runs in CI without a
 * live key or the network. Mirrors SsoService's injectable-deps pattern.
 */
export interface AIProviderDeps {
  fetch: (url: string, opts: SafeFetchOptions) => Promise<Response>
  /**
   * The origins the operator declared in `config.ai.selfHosted.origins`, passed
   * straight through to the transport.
   *
   * It rides on the deps rather than on {@link AIProviderConfig} because it is a
   * property of the deployment, not of one vendor block, and because deps is the
   * transport seam: a host that injects its own `fetch` is injecting the thing
   * this list configures. Absent means every endpoint stays pinned, which is what
   * a deployment dialing public vendors gets and wants.
   */
  allowedOrigins?: readonly string[]
}

export const defaultAiProviderDeps: AIProviderDeps = { fetch: safeFetch }

/**
 * Build the deps a provider dials through, carrying this deployment's declared
 * self-hosted origins.
 *
 * Exported because a host that writes its own provider needs it. The satellite
 * builds the deps for the built-ins, so those reach a self-hosted endpoint on
 * their own; an object the HOST constructs is one the satellite never touches,
 * and it would silently fall back to {@link defaultAiProviderDeps} and be refused
 * by the pin. Handing them a one-liner beats a documentation note that says
 * "remember to spread this", because the note is the thing that gets forgotten.
 *
 * An empty list is treated as no list, the same way the transport treats it, so
 * the two cannot disagree about what an empty array means.
 */
export function aiProviderDeps(
  allowedOrigins: readonly string[] | undefined,
  base: AIProviderDeps = defaultAiProviderDeps
): AIProviderDeps {
  if (!allowedOrigins || allowedOrigins.length === 0) return base
  return { ...base, allowedOrigins }
}

/**
 * Read a provider response body as a {@link BudgetedByteSource}: the one place in
 * this package that takes a reader off a provider socket, and the one that gives
 * it back.
 *
 * It replaces `streamBytes`, and the rename is the smaller half of the change.
 * The old version released the lock in its `finally` and never cancelled, so an
 * abandoned read left the socket open: a consumer breaking out of the loop, a
 * ceiling refusing, a client hanging up, every one of them returned a lock and
 * held a connection. `cancel()` is what closes it, `releaseLock()` only stops
 * this reader using it, and the two are not alternatives.
 *
 * Handing back a branded source rather than a plain iterable is W1's compile-time
 * half: the framer accepts nothing else, so a future adapter cannot hand a
 * dialect parser a stream whose reader nobody owns, and the budget the brand
 * carries is what the parsers mint their accumulators from.
 */
export function readProviderBody(res: Response, budget: WireBudget): BudgetedByteSource {
  return budget.source(ownedChunks(res.body))
}

async function* ownedChunks(body: ReadableStream<Uint8Array> | null): AsyncGenerator<Uint8Array> {
  if (!body) return
  const reader = body.getReader()
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return
      if (value) yield value
    }
  } finally {
    await cancelQuietly(reader)
  }
}

/**
 * Cancel a reader and swallow what cancelling can throw.
 *
 * The swallow is deliberate and narrow: this runs in a `finally`, often while an
 * exception from an accumulator's ceiling is already in flight, and a rejection
 * here would replace a typed `provider_wire_overflow` with whatever the socket
 * said on its way out. There is nothing to report either way, because every
 * reason `cancel` rejects means the connection is already gone.
 */
async function cancelQuietly(reader: ReadableStreamDefaultReader<Uint8Array>): Promise<void> {
  try {
    await reader.cancel()
  } catch {
    // The socket is already closed; there is nothing left to close.
  }
  try {
    reader.releaseLock()
  } catch {
    // A cancelled reader may already have given the lock back.
  }
}

/**
 * Abandon a response body nobody is going to read.
 *
 * `streaming: true` means the transport handed back a LIVE unread body, so a
 * caller that classifies a non-2xx head and throws leaks the connection for as
 * long as the peer keeps it open. `05-egress.md`'s fix order puts this before
 * W2's rewrite of the same arm for exactly that reason: the arm is a
 * classification site and a leak site, and repairing the classification first
 * consumes the diff that would have carried the teardown.
 */
async function discardBody(res: Response): Promise<void> {
  if (!res.body) return
  try {
    await res.body.cancel()
  } catch {
    // Already gone, which is the outcome this wanted.
  }
}

/**
 * Shared HTTP+SSE provider base.
 *
 * It never passes `trustedHost`/`allowLoopback` to the transport. Those are the
 * kernel's own escape hatches, scoped to a billing host allow-list and to
 * loopback, and neither describes what an AI endpoint is; reaching for one here
 * would put this package's egress posture in somebody else's list.
 *
 * A `baseUrl` is always pinned. What the operator's declaration changes, arriving
 * as {@link AIProviderDeps.allowedOrigins}, is WHICH addresses the pin will
 * accept, and it inverts the rule rather than dropping it: an undeclared endpoint
 * must resolve public, and a declared one must resolve to loopback or a private
 * range. So a private endpoint is refused as `byok_endpoint_blocked` when it was
 * not declared, and a PUBLIC one is refused when it was, which is what stops a
 * declaration from becoming a way to put an API key on the open internet in
 * cleartext. Redirects and deadlines are enforced on both. The list only ever
 * holds what an operator wrote in the config file; nothing derived from a tenant
 * or a request is ever compared against it.
 *
 * A non-2xx head becomes a pre-first-byte `AIException` (429 -> rate_limited, else
 * provider_unavailable) so the gateway resolves a `failed_preflight` with the
 * right status. The API key is read from config, never logged and never placed in
 * a prompt or an error.
 */
export abstract class HttpAiProvider implements AIProviderContract {
  abstract readonly name: AIProviderName
  readonly contractVersion = AI_CONTRACT_VERSION
  readonly capabilities: AICapabilities = { streaming: true }

  #keyFingerprint?: string

  /** What {@link resolveModel} lands on when a request names no model. See the contract. */
  get defaultModel(): string {
    return this.cfg.defaultModel ?? this.builtinDefaultModel
  }

  /**
   * A one-way SHA-256 fingerprint of the configured API key, never the key
   * itself (mirrors `hashAuditPrincipal`). Feeds the per-key rate-limit bucket
   * (the denial-of-wallet defense) and audit attribution. Memoized; safe to log.
   */
  get keyFingerprint(): string {
    if (this.#keyFingerprint === undefined) {
      this.#keyFingerprint = createHash('sha256').update(this.cfg.apiKey).digest('hex')
    }
    return this.#keyFingerprint
  }

  protected constructor(
    protected readonly cfg: AIProviderConfig,
    protected readonly deps: AIProviderDeps = defaultAiProviderDeps,
    /** The provider's built-in recommended model, used when neither the request nor config sets one. */
    protected readonly builtinDefaultModel: string = ''
  ) {}

  async verifyConfig(): Promise<void> {
    if (typeof this.cfg.apiKey !== 'string' || this.cfg.apiKey.length === 0) {
      throw new AIException('config_missing', `${this.name} api key is not configured`)
    }
  }

  async *stream(request: AIStreamRequest, signal: AbortSignal): AsyncIterable<StreamFragment> {
    const model = this.resolveModel(request)
    const res = await this.post(request, model, signal)
    if (res.status < 200 || res.status >= 300) {
      // Before the throw, never after: the classification below ends this call and
      // nothing downstream holds the body. See {@link discardBody}.
      await discardBody(res)
      throw new AIException(
        res.status === 429 ? 'rate_limited' : 'provider_unavailable',
        `${this.name} returned HTTP ${res.status}`
      )
    }
    yield* this.parseBody(readProviderBody(res, new WireBudget()))
  }

  /** The request model, defaulted from config then the built-in, checked against the allow-list. */
  protected resolveModel(request: AIStreamRequest): string {
    const model = request.model ?? this.cfg.defaultModel ?? this.builtinDefaultModel
    assertModelAllowed(this.name, model, this.cfg.allowedModels, 'stream')
    return model
  }

  private async post(
    request: AIStreamRequest,
    model: string,
    signal: AbortSignal
  ): Promise<Response> {
    try {
      return await this.deps.fetch(this.endpoint(), {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify(this.requestBody(request, model)),
        streaming: true,
        // EGR-01's required ceiling, and a BACKSTOP rather than this rail's control: the per
        // accumulator budget is the AI bundle's D1, and a total for the whole response cannot
        // replace it. What this stops is an endpoint that passes the pin and then streams
        // without end, cut off by the transport before any accumulator exists.
        maxBytes: AI_PROVIDER_STREAM_MAX_BYTES,
        signal,
        // Spread rather than set, because `exactOptionalPropertyTypes` refuses an
        // explicit undefined here, and because "no list" and "an empty list" must
        // reach the transport as the same thing: neither exempts anything.
        ...(this.deps.allowedOrigins ? { allowedOrigins: this.deps.allowedOrigins } : {}),
      })
    } catch (error) {
      // safeFetch fails in five ways and they are five different incidents, so this
      // branches on `kind` rather than asking one yes/no question. Reading the class
      // alone reported a vendor's DNS blip as a blocked endpoint; asking only
      // `isPinRefusal` then folded a TLS rejection and an abort into "outage", which
      // is worse, because `provider_unavailable` is a PROVIDER-HEALTH code and feeds
      // the breaker that every tenant on this key streams through.
      if (error instanceof SafeFetchError) {
        switch (error.kind) {
          // The pin REFUSED the (BYOK) endpoint at call time: a config fault that
          // will never succeed, so it is fatal and keeps its own 400.
          case 'refused':
            throw new AIException('byok_endpoint_blocked', `${this.name} endpoint blocked`, {
              cause: error,
            })
          // The box answered; TLS said no. Reporting this as an outage told the
          // operator to restart a model server that was running fine, and told the
          // client to retry a handshake that will never succeed.
          case 'tls':
            throw new AIException(
              'byok_endpoint_untrusted',
              `${this.name} endpoint certificate was not trusted`,
              { cause: error }
            )
          // Nobody failed. This must not be a health code: a user pressing stop, a
          // browser navigating away, or our own deadline firing while a self-hosted
          // server loads weights would otherwise count toward opening the circuit.
          case 'aborted':
            throw new AIException('request_aborted', `${this.name} request was aborted`, {
              cause: error,
            })
          // Dialled, nothing completed. An outage that may clear on the next
          // attempt: the retryable 503 it always was.
          case 'transient':
            throw new AIException('provider_unavailable', `${this.name} endpoint unreachable`, {
              cause: error,
            })
          // The transport destroyed the socket at `maxBytes`. This arm did not exist
          // until W1 and the kind did: EGR-01 added `too-large` to
          // SAFE_FETCH_FAILURE_KINDS when it made `maxBytes` required, and a switch is
          // allowed to be non-exhaustive, so the refusal fell through to the rethrow
          // below and reached the gateway as a raw SafeFetchError with no AI code at
          // all. The comment above this block still said "four ways" while the
          // vocabulary had five.
          case 'too-large':
            throw new AIException(
              'provider_wire_overflow',
              `${this.name} response exceeded its byte ceiling`,
              { cause: error }
            )
          default:
            // So a sixth kind is a compile error here rather than a silent fall
            // through to the rethrow. Measured by planting: removing the arm above
            // while keeping this one reddens the typecheck naming `"too-large"`, and
            // removing both leaves the typecheck clean, which is exactly how the fifth
            // kind arrived unhandled in the first place.
            return assertNever(error.kind, 'safeFetch failure kind')
        }
      }
      throw error
    }
  }

  /**
   * The shared half of a reachability probe: one cheap GET over the same pinned
   * transport, turned into a verdict instead of an exception.
   *
   * Here rather than in each subclass because the SSRF discipline is the part that
   * must not be re-derived. A probe dials a URL that ultimately comes from config,
   * which is the same surface `byok_endpoint_blocked` exists for, so it goes
   * through `deps.fetch` carrying the operator's declared origins exactly like the
   * streaming call does. A subclass supplies the path and nothing else.
   *
   * It never throws. A probe that threw would leave the caller unable to tell "the
   * endpoint is not there" from "the probe is broken", which is the one distinction
   * it exists to make. An abort is reported as a timeout on the strength of the
   * signal rather than the error's name, because the transports disagree about what
   * they throw and agree about the signal.
   *
   * The refusal and the failed connection arrive as the same class and are told
   * apart by `isPinRefusal`. Getting that wrong is not cosmetic: a self-hosted box
   * that is simply down is the case this whole check exists for, and reading the
   * class alone reported it as an SSRF refusal, which sends an operator to audit
   * DNS and their origin list when the fix is to start the model server.
   */
  protected async probeReachability(url: string, signal: AbortSignal): Promise<AIProviderProbe> {
    const startedAt = Date.now()
    const since = (): number => Date.now() - startedAt
    try {
      const res = await this.deps.fetch(url, {
        method: 'GET',
        headers: this.headers(),
        // This reads the STATUS and never the body, so the ceiling only has to be large enough
        // not to turn a misconfigured gateway's error page into a transport refusal.
        maxBytes: AI_PROVIDER_PROBE_MAX_BYTES,
        signal,
        // Same reasoning as `post`: absent and empty must reach the transport as the
        // same thing, and `exactOptionalPropertyTypes` refuses an explicit undefined.
        ...(this.deps.allowedOrigins ? { allowedOrigins: this.deps.allowedOrigins } : {}),
      })
      const reason: AIProviderProbe['reason'] =
        res.status >= 200 && res.status < 300
          ? 'ok'
          : res.status === 401 || res.status === 403
            ? 'unauthorized'
            : 'http_error'
      // Something answered, so the box is up whatever it said. That IS the question.
      return { reachable: true, reason, latencyMs: since(), status: res.status }
    } catch (error) {
      if (signal.aborted) return { reachable: false, reason: 'timeout', latencyMs: since() }
      if (isPinRefusal(error)) {
        return { reachable: false, reason: 'endpoint_blocked', latencyMs: since() }
      }
      return { reachable: false, reason: 'unreachable', latencyMs: since() }
    }
  }

  protected abstract endpoint(): string
  protected abstract headers(): Record<string, string>
  protected abstract requestBody(request: AIStreamRequest, model: string): unknown
  /**
   * Parse a budgeted body into fragments.
   *
   * The parameter widened from `AsyncIterable<Uint8Array>` to
   * {@link BudgetedByteSource} with W1, and a host subclass keeps compiling:
   * TypeScript method parameters are bivariant and the plain iterable is the
   * supertype, so an override that declares the wider type is still assignable.
   * What the narrowing buys is that nothing INSIDE this package can call a
   * dialect parser with an unowned stream.
   */
  protected abstract parseBody(source: BudgetedByteSource): AsyncIterable<StreamFragment>
}
