import { createHash } from 'node:crypto'
import {
  safeFetch,
  SafeFetchError,
  type SafeFetchOptions,
} from '@adonisjs-lasagna/saas-tenancy/safe-fetch'
import { AI_CONTRACT_VERSION } from '../sdk/contract_version.js'
import AIException from '../exceptions/ai_exception.js'
import { assertModelAllowed } from './model_allowlist.js'
import type { AIProviderConfig, AIProviderName } from '../define_config.js'
import type {
  AICapabilities,
  AIProviderContract,
  AIStreamRequest,
  StreamFragment,
} from '../types/ai_provider_contract.js'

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

/** Read a web ReadableStream body as an async iterable of byte chunks. */
export async function* streamBytes(
  body: ReadableStream<Uint8Array> | null
): AsyncIterable<Uint8Array> {
  if (!body) return
  const reader = body.getReader()
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return
      if (value) yield value
    }
  } finally {
    reader.releaseLock()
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
      throw new AIException(
        res.status === 429 ? 'rate_limited' : 'provider_unavailable',
        `${this.name} returned HTTP ${res.status}`
      )
    }
    yield* this.parseBody(streamBytes(res.body))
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
        signal,
        // Spread rather than set, because `exactOptionalPropertyTypes` refuses an
        // explicit undefined here, and because "no list" and "an empty list" must
        // reach the transport as the same thing: neither exempts anything.
        ...(this.deps.allowedOrigins ? { allowedOrigins: this.deps.allowedOrigins } : {}),
      })
    } catch (error) {
      // The pin rejected the (BYOK) endpoint at call time: a non-retryable block,
      // not a transient provider outage.
      if (error instanceof SafeFetchError) {
        throw new AIException('byok_endpoint_blocked', `${this.name} endpoint blocked`, {
          cause: error,
        })
      }
      throw error
    }
  }

  protected abstract endpoint(): string
  protected abstract headers(): Record<string, string>
  protected abstract requestBody(request: AIStreamRequest, model: string): unknown
  protected abstract parseBody(source: AsyncIterable<Uint8Array>): AsyncIterable<StreamFragment>
}
