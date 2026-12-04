import { createHash } from 'node:crypto'
import {
  safeFetch,
  SafeFetchError,
  type SafeFetchFailureKind,
  type SafeFetchOptions,
} from '@adonisjs-lasagna/sol/egress'
import {
  classifyEgressFailure,
  classifyThrownEgressFailure,
  egressHttpClassOf,
} from '../egress_outcome.js'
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
/**
 * What the operator is told for each transport kind, as a `Record` over the same vocabulary the
 * verdicts use.
 *
 * A table and not a string built at the throw, because the CODE and the SENTENCE have to keep
 * agreeing: the hand-written switch this replaced carried both, so the day one arm's code
 * changed, its sentence was the only thing left saying what had happened. Two totals over one
 * vocabulary cannot disagree about which kinds exist.
 */
const EGRESS_MESSAGES: Record<SafeFetchFailureKind, string> = {
  'refused': 'endpoint blocked',
  'tls': 'endpoint certificate was not trusted',
  'aborted': 'request was aborted',
  'transient': 'endpoint unreachable',
  'too-large': 'response exceeded its byte ceiling',
}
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
    if (egressHttpClassOf(res.status) !== 'ok') {
      // Before the throw, never after: the classification below ends this call and
      // nothing downstream holds the body. See {@link discardBody}.
      await discardBody(res)
      // ONE classifier, and the ternary this replaced is the defect W2 is about: it made every
      // 4xx a PROVIDER-HEALTH code, so a vendor 400 or a rejected credential fed the breaker
      // that every tenant on this key streams through, and a retrying client manufactured the
      // failures that opened it.
      const verdict = classifyEgressFailure({ kind: 'http', status: res.status })
      throw new AIException(verdict.code, `${this.name} returned HTTP ${res.status}`)
    }
    yield* this.parseBody(readProviderBody(res, new WireBudget()))
  }

  /**
   * The request model, defaulted from config then the built-in, checked against the allow-list.
   *
   * IT USED TO RETURN THE EMPTY STRING AND DIAL WITH IT. `builtinDefaultModel` defaults to `''`,
   * so a subclass that passes no built-in, on a deployment whose config names no `defaultModel`,
   * for a request that names no model, resolved to `''` and sent `model: ''` to the vendor. What
   * came back was whatever that vendor does with an empty model field, classified as a provider
   * failure, after the request had reached the wire and been charged for.
   *
   * It refuses locally now, mirroring `openai_compatible_embedding_provider.ts`'s own
   * `#resolveModel`, which has always refused: the same defect in the same shape, one layer over,
   * and only one of the two had the guard. `invalid_request` rather than `config_missing`, for
   * the reason the embedding provider's comment gives, because a request that names no model on a
   * deployment that declares none is a bad request and not a broken box.
   *
   * W7 is explicit that this is DETECTION for this package's providers only. `resolveModel` is
   * `protected` and `requestBody` is `protected abstract`, so the population this cannot reach
   * is precisely the host subclass that overrides either, and the real fix for that one is an
   * assertion in `stream` between `resolveModel` and `post`, which belongs to the wave that
   * brings the conformance harness.
   */
  protected resolveModel(request: AIStreamRequest): string {
    const model = request.model ?? this.cfg.defaultModel ?? this.builtinDefaultModel
    if (model.length === 0) {
      throw new AIException('invalid_request', `${this.name} requires a model`)
    }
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
      // ONE classifier for the five kinds too, where a hand-written switch stood. The switch
      // was correct when it was read and twice was not: a switch is ALLOWED to be
      // non-exhaustive, so `tls` got lost once and `too-large` got lost again, and both times
      // the refusal fell through to the rethrow below and reached the gateway with no AI code.
      // `TRANSPORT_VERDICTS` is a `Record` over the KERNEL's own vocabulary, so a sixth kind is
      // a compile error in one place rather than a silent fall-through in six.
      if (error instanceof SafeFetchError) {
        const verdict = classifyEgressFailure({ kind: 'transport', error })
        throw new AIException(verdict.code, `${this.name} ${EGRESS_MESSAGES[error.kind]}`, {
          cause: error,
        })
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
      // THE SAME CLASSIFIER, which is the half of W2 that is easy to miss: this expression and
      // the one in `stream` read the same status a hundred lines apart and had no reason to
      // agree. Something answered, so the box is up whatever it said, and that IS the probe's
      // question: `reachable` comes off the verdict rather than being asserted here.
      const verdict = classifyEgressFailure({ kind: 'http', status: res.status })
      return {
        reachable: verdict.reachable,
        reason: verdict.probe,
        latencyMs: since(),
        status: res.status,
      }
    } catch (error) {
      // The signal is read FIRST and that is deliberate: the transports disagree about what
      // they throw on an abort and agree about the signal, which is why this one question is
      // not the classifier's.
      if (signal.aborted) return { reachable: false, reason: 'timeout', latencyMs: since() }
      // `isPinRefusal` is gone from here, and it was the weaker question W2 names: it answered
      // yes for a refusal and no for everything else, so a TLS rejection and an abort both read
      // as `unreachable` and the operator was sent to restart a healthy model server.
      const verdict = classifyThrownEgressFailure(error)
      return { reachable: verdict.reachable, reason: verdict.probe, latencyMs: since() }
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
