import AIException from '../runtime/ai_exception.js'
import { AI_GUARD_METADATA_MAX_CHARS, emitAiGuardEvent } from '../guards/ai_guard_audit.js'
import {
  AI_RESILIENCE_DEPENDENCY_REDIS,
  AI_RESILIENCE_OP_RATE_LIMIT,
  DEFAULT_AI_RESILIENCE_RATELIMIT_POLICY,
} from '../config/constants.js'
import { runResilientPassthrough, type RunResilient } from '../runtime/resilience_seam.js'
import type { FailurePolicy } from '@adonisjs-lasagna/sol/observability'

/**
 * The injected sliding-window consumer, structurally satisfied by core's
 * `consumeRateLimit` bound to a redis accessor. Injected rather than imported so
 * this module never value-imports the core `/services` barrel (which eagerly
 * loads redis and breaks the bare AI unit runner). Returns the request count in
 * the current window, this hit included.
 */
export type AiRateLimitConsumer = (params: {
  key: string
  windowSeconds: number
}) => Promise<{ count: number }>

/**
 * A per-key request rate-limit window (`config.ai.rateLimit`). Absent means no
 * per-key limit is enforced (the token cost reserve stays the only cap).
 */
export interface AiRateLimitPolicy {
  readonly limit: number
  readonly windowSeconds: number
}

/**
 * Build the BYOK per-key bucket key. Per-tenant is baked in so one tenant can
 * never exhaust another tenant's window; the `keyFingerprint` segment scopes the
 * limit to the specific provider key, so a future per-tenant BYOK
 * key gets its own budget with no code change. Colon-delimited to match the
 * kernel's `ext:<surface>:<name>:<tenant>` convention; every segment is a
 * hex/uuid/name with no embedded colon.
 */
export function aiRateLimitKey(op: AiRateLimitOp, tenantId: string, fingerprint: string): string {
  return `ext:ai:${op}:${tenantId}:${fingerprint}`
}

/**
 * Every operation this limiter bounds, as a closed vocabulary.
 *
 * P2 of `14-companion.md` needs it closed and nothing else did, so this is where it lands: the
 * audience record below is `Record<AiRateLimitOp, ...>`, and an op classified by nothing would
 * make the record's totality an impression. `op: string` was the shipped declaration, with a
 * docblock in `constants.ts` calling it "free-form by contract", and free-form is exactly what a
 * record cannot be total over.
 *
 * The union carries NO `(string & {})` tail, which is what keeps it out of the catalogue's second
 * trap: a tail would make the record degenerate into an index signature and the compile error
 * below would stop existing without anybody editing the record.
 *
 * P1 SPLITS THIS INTO TWO TUPLES AND ADDS TWO OPS, `companion_handoff_tenant` and
 * `companion_attach`, so that the three bounded ops require a policy while the four BYOK ops may
 * have none. That is its work and not this one's; what P2 needs is that the set is closed, so
 * adding either of those two is a compile error here until somebody says who reaches it.
 */
export const AI_RATE_LIMIT_OPS = [
  'chat',
  'embed',
  'extract',
  'retrieve',
  'companion_handoff',
] as const

export type AiRateLimitOp = (typeof AI_RATE_LIMIT_OPS)[number]

/**
 * Who can reach each operation: a caller the host has identified, or anybody.
 *
 * P2 of `14-companion.md`. `guard.ai_rate_limited` is ONE guard id reachable from five routes,
 * four of them behind the host's middleware chain and one of them the anonymous handoff, so the
 * decision about whether it may broadcast is not a property of the guard at all. It was a
 * property of nothing: the registry classified the handoff's OTHER guard `count-only` by hand,
 * with a correct argument in its own entry, and never applied the argument to this one.
 *
 * COMPUTED FROM THE RECORD AT THE EMISSION rather than remembered at the call site, which is the
 * whole mechanism: there is no per-call-site boolean to forget, and adding an op without
 * classifying its audience is a compile error. K5 covers the same emission from the other end,
 * through the anonymous-reach scope armed at the route mount, and the two are not duplication:
 * K5's decision is ambient `AsyncLocalStorage` state and this one is compile-forced from a total
 * record, so a limiter resolved from the container in a process whose scope was never armed is
 * still bounded here. Two mechanisms agreeing about one emission from opposite ends is worth its
 * cost; the callee-graph scan P2 also specified is not, and K5 landing is why it was never
 * written.
 */
export const AI_RATE_LIMIT_OP_AUDIENCE = {
  chat: 'principal',
  embed: 'principal',
  extract: 'principal',
  retrieve: 'principal',
  // The phone carries no principal and no auth header. Its one credential is a single-use token,
  // and the limit is what keeps the token guard behind it a detection signal rather than a volume
  // knob anybody can hold down, so this emission is precisely the one that must not be able to
  // spend the shared `warn` dispatch window.
  companion_handoff: 'anonymous',
} as const satisfies Record<AiRateLimitOp, 'principal' | 'anonymous'>

/**
 * The AI per-key request rate limiter, the defense against BYOK exploitation and
 * denial of wallet. It is a DIFFERENT rail from the token cost reserve: this
 * caps requests-per-window on a provider key, the reserve caps token spend. They
 * compose without double-counting (one counts requests, the other holds tokens).
 *
 * Fail-closed by construction. Over the window is a `rate_limited` (429); a
 * limiter-backend outage is a `rate_limit_unavailable` (503), never a silent
 * pass, because an AI cost surface must not run unmetered when the limiter is
 * blind. A policy denial rides the public `IsthmusGuardTripped` channel via
 * `guard.ai_rate_limited`; an outage does not (it is a dependency outage,
 * classified like the reserve rail's, not a guard trip).
 *
 * Register it as a container singleton (its redis-backed consumer is injected in
 * the AI provider, the one sanctioned toucher of the eager core barrel).
 */
export default class AiRateLimiter {
  readonly #consume: AiRateLimitConsumer
  readonly #policy: AiRateLimitPolicy | undefined
  readonly #runResilient: RunResilient
  readonly #outagePolicy: FailurePolicy

  constructor(deps: {
    consume: AiRateLimitConsumer
    policy?: AiRateLimitPolicy | undefined
    /**
     * The resilience seam (kernel `ResilienceService.run`), injected so the consume
     * degrades by a named policy with uniform observability. Absent ⇒ a local
     * passthrough with identical semantics (bare unit specs).
     */
    runResilient?: RunResilient
    /**
     * Outage policy for the consume. Default
     * {@link DEFAULT_AI_RESILIENCE_RATELIMIT_POLICY} (`fail-closed`, so a blind
     * limiter refuses); a host may set `fail-open` to allow on outage.
     */
    resiliencePolicy?: FailurePolicy | undefined
  }) {
    this.#consume = deps.consume
    this.#policy = deps.policy
    this.#runResilient = deps.runResilient ?? runResilientPassthrough
    this.#outagePolicy = deps.resiliencePolicy ?? DEFAULT_AI_RESILIENCE_RATELIMIT_POLICY
  }

  /** Whether a per-key rate limit is configured. When false, `check` is a no-op. */
  get enabled(): boolean {
    return this.#policy !== undefined
  }

  /**
   * Consume one hit against `ext:ai:<op>:<tenant>:<keyFingerprint>`. A no-op when
   * no policy is configured. Called pre-flight (before the reserve and before any
   * byte), so both refusals surface as the AIException's own HTTP status with the
   * SSE headers unsent.
   */
  async check(params: { op: AiRateLimitOp; tenantId: string; fingerprint: string }): Promise<void> {
    const policy = this.#policy
    if (!policy) return

    const key = aiRateLimitKey(params.op, params.tenantId, params.fingerprint)
    let count: number
    try {
      // Only the store op is guarded. The `count > limit` comparison below is a DOMAIN
      // decision, not an infrastructure failure, so it stays outside `run()` per the
      // ResilienceRunOptions contract. Default fail-closed: an outage refuses; a host
      // may configure fail-open, in which case the fallback's `count: 0` lets it pass.
      ;({ count } = await this.#runResilient<{ count: number }>({
        dependency: AI_RESILIENCE_DEPENDENCY_REDIS,
        operation: AI_RESILIENCE_OP_RATE_LIMIT,
        policy: this.#outagePolicy,
        tenantId: params.tenantId,
        fallback: () => ({ count: 0 }),
        run: () => this.#consume({ key, windowSeconds: policy.windowSeconds }),
      }))
    } catch {
      // Backend outage under fail-closed: map whatever the seam threw (the kernel
      // DependencyUnavailableException, or the raw store error via the passthrough
      // default) back to the AI code space, mirroring classifyReserveError's
      // E_DEPENDENCY_UNAVAILABLE -> rate_limit_unavailable so the code space stays
      // total. Not a guard trip (a dependency outage, not a policy refusal of
      // untrusted input), so no IsthmusGuardTripped emission.
      throw new AIException('rate_limit_unavailable', 'the AI rate limiter backend is unavailable')
    }

    if (count > policy.limit) {
      emitAiGuardEvent('guard.ai_rate_limited', {
        tenantId: params.tenantId,
        metadata: { op: params.op.slice(0, AI_GUARD_METADATA_MAX_CHARS) },
        // P2 of `14-companion.md`. Read off `AI_RATE_LIMIT_OP_AUDIENCE` and not written out as a
        // boolean, so there is nothing here for a sixth op to forget. It broadcasts for the four
        // operations behind the host's chain, which is where an operator wants it, and never for
        // the handoff, where an anonymous flood would otherwise spend the `warn` window shared
        // by thirty AI guards and silence every one of them for every tenant on the pod.
        dispatch: AI_RATE_LIMIT_OP_AUDIENCE[params.op] === 'principal',
      })
      throw new AIException(
        'rate_limited',
        'Refusing to stream: the AI request rate limit was exceeded'
      )
    }
  }
}

/**
 * A shared no-op limiter for call sites that do not inject one (the gateway
 * controller's default). Its policy is absent, so `check` returns immediately and
 * the consumer is never invoked. The real limiter is always injected by the AI
 * provider from `config.ai.rateLimit`.
 */
export const DISABLED_AI_RATE_LIMITER = new AiRateLimiter({
  consume: async () => ({ count: 0 }),
  policy: undefined,
})
