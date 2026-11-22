import AIException from '../runtime/ai_exception.js'
import { AI_GUARD_METADATA_MAX_CHARS, emitAiGuardEvent } from '../guards/ai_guard_audit.js'
import {
  AI_COMPANION_RATE_DENOMINATOR_SECONDS,
  AI_RESILIENCE_DEPENDENCY_REDIS,
  AI_RESILIENCE_OP_RATE_LIMIT,
  DEFAULT_AI_RESILIENCE_RATELIMIT_POLICY,
} from '../config/constants.js'
import { resolveCompanionSettings } from '../config/companion_settings.js'
import { runResilientPassthrough, type RunResilient } from '../runtime/resilience_seam.js'
import type { AICompanionConfig } from '../config/define_config.js'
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

declare const RATE_LIMIT_FINGERPRINT: unique symbol

/**
 * The bucket segment, as a value a caller cannot produce.
 *
 * P1 of `14-companion.md` (D8-I1). The handoff's bucket was `fingerprint: sessionId`, where
 * `sessionId` came straight off a request header, so N header rotations were N virgin buckets and a
 * configured limit was unreachable BY CONSTRUCTION rather than rarely. Reading
 * `settings.handoffPerMinute` into a policy would have shipped an operator-visible "the bound is
 * now enforced" that was false, which the rail calls worse than a knob everybody can see is dead,
 * because it retires the suspicion.
 *
 * The brand is over a `unique symbol` this module does not export, so no other module can write the
 * type down and therefore none can build a value of it: `fingerprint: sessionId` stops compiling
 * and the only way to obtain one is a producer below.
 *
 * WHAT A BRAND CANNOT DO, and it is the reason the tenant-wide bucket is the PRIMARY bound rather
 * than the second one. A brand forces a derivation's SHAPE and never its PROVENANCE: a producer
 * that takes caller-supplied input and brands it compiles perfectly, which is exactly what
 * {@link presentedSessionFingerprint} is. P1 lists three producers and leaves that one as a
 * hypothetical residue; this module ships it as a FOURTH, named for what it is, because the
 * per-session bucket the rail asks for cannot exist without it and a residue with a name and a scan
 * is worth more than a residue in a paragraph. See its own docblock.
 */
export type AiRateLimitFingerprint = string & { readonly [RATE_LIMIT_FINGERPRINT]: true }

/**
 * The BYOK bucket: the provider key this request will spend, or the provider's name when the
 * deployment uses one shared key.
 *
 * It replaces TWO by-hand conventions across five call sites, which is the altitude half of P1 and
 * not a tidy. Three sites wrote `provider.keyFingerprint ?? provider.name` inline and two read a
 * `providerFingerprint` getter that computed the same expression, so the convention lived in five
 * places and the type system had nothing to say about any of them.
 */
export function providerKeyFingerprint(provider: {
  readonly name: string
  readonly keyFingerprint?: string | undefined
}): AiRateLimitFingerprint {
  return (provider.keyFingerprint ?? provider.name) as AiRateLimitFingerprint
}

/**
 * The per-principal bucket, which P3 is the caller of.
 *
 * IT ARRIVES IN THE COMMIT THAT CONSUMES IT, one rail later than P1 lists it, and the withdrawal
 * was not a preference. Written into P1 with no caller, `check-ai-rate-limit-fingerprints.mjs`
 * rule 2 went red on the clean tree saying the derivation happens nowhere: a sanctioned producer
 * nothing performs is the R4 shape this rail exists to delete, and the rule caught its own author
 * before any reader could. `companion_attach` was held out of {@link AI_BOUNDED_RATE_LIMIT_OPS}
 * for the same reason and lands here too.
 *
 * It is a producer rather than a plain MAC read because of what it brands. `userMac` is an HMAC
 * over the tenant and the principal keyed with the host's APP_KEY, so a caller can neither choose
 * it nor compute it, which is what makes it a legitimate bucket at all: unlike
 * {@link presentedSessionFingerprint} there is no header to rotate. The attach route also refuses
 * a caller it cannot identify before this bucket is reached, so the value always exists by the
 * time it is wanted.
 */
export function principalFingerprint(userMac: string): AiRateLimitFingerprint {
  return userMac as AiRateLimitFingerprint
}

/**
 * The tenant-wide bucket, which is the whole point of P1.
 *
 * A CONSTANT, and that is the mechanism rather than an economy. There is nothing in it a caller can
 * vary, so every request a tenant receives on this route lands in one bucket however the caller
 * dresses it up, and the key stays per-tenant because {@link aiRateLimitKey} bakes the tenant in.
 * This is the bound that actually holds against an anonymous caller; the per-session one below it
 * bounds a client retrying a real pairing.
 */
export function tenantWideFingerprint(): AiRateLimitFingerprint {
  return 'tenant' as AiRateLimitFingerprint
}

/**
 * The per-session bucket, derived from the session id the caller PRESENTED.
 *
 * THIS PRODUCER IS THE RESIDUE, DECLARED RATHER THAN DISCOVERED LATER. Everything the three
 * producers above brand is server-derived; this one brands a value that arrived in a request header,
 * so an anonymous caller rotating the header gets a fresh bucket every time and this bound alone
 * stops nothing. It exists because `handoffPerMinute` is published as a per-session rate and a
 * client hammering ONE pairing is a real thing to bound, and because deleting it would mean
 * deleting a documented public field.
 *
 * It is named `presented` so that no reader can mistake what it carries, and
 * `check-ai-rate-limit-fingerprints.mjs` holds that it feeds `companion_handoff` and nothing else:
 * a bound built on caller input must never be the only bound on an operation. P1's own honesty bound
 * says a brand forces shape and not provenance, which makes this producer the sharpest instance of
 * that sentence in the package rather than a counter-example to it.
 */
export function presentedSessionFingerprint(sessionId: string): AiRateLimitFingerprint {
  return sessionId as AiRateLimitFingerprint
}

/**
 * Build the per-key bucket key. Per-tenant is baked in so one tenant can never exhaust another
 * tenant's window; the fingerprint segment scopes the limit within the tenant. Colon-delimited to
 * match the kernel's `ext:<surface>:<name>:<tenant>` convention; every segment is a hex/uuid/name
 * with no embedded colon.
 */
export function aiRateLimitKey(
  op: AiRateLimitOp,
  tenantId: string,
  fingerprint: AiRateLimitFingerprint
): string {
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
 * P1 SPLIT IT INTO THE TWO TUPLES BELOW, so that a bounded op REQUIRES a policy while a BYOK op may
 * have none, which is the difference between "this deployment buys no per-key limit" and "this
 * route has no bound". The union is still closed and still carries no tail, which is what P2's
 * audience record needs.
 */
export const AI_BYOK_RATE_LIMIT_OPS = ['chat', 'embed', 'extract', 'retrieve'] as const

/**
 * The operations whose bound is not optional, because an absent one is a hole rather than a choice.
 *
 * `config.ai.rateLimit` being absent legitimately means a deployment wants no per-key BYOK limit:
 * the token cost reserve is still there and the caller is behind the host's auth chain. Neither is
 * true of the companion handoff. It is the one route this package mounts that an anonymous caller
 * reaches, its bound is what keeps the token-invalid guard a detection signal rather than a volume
 * knob, and it had no enforced limit at all. So these ops carry a policy by TYPE, which is what
 * deletes the `?? DISABLED_AI_RATE_LIMITER` the route used to fall back to.
 *
 * `companion_attach` JOINED IT IN P3, THE COMMIT THAT CONSULTS IT, and the gap is worth keeping in
 * writing. P1 lists three bounded ops and landed two: a member here resolves a policy from a
 * configured bound, so adding the third before the attach route read it would have been exactly
 * the state `handoffPerMinute` was in for the life of the feature, which is what this rail exists
 * to delete. The tuple's meaning is that every member is bounded AND consulted, and the ordering
 * it forces is the one the mutant corpus and wave 1 already use. Adding one without classifying
 * its audience below is a compile error either way.
 */
export const AI_BOUNDED_RATE_LIMIT_OPS = [
  'companion_handoff',
  'companion_handoff_tenant',
  'companion_attach',
] as const

/** Every operation, for anything that has to be total over the vocabulary. */
export const AI_RATE_LIMIT_OPS = [...AI_BYOK_RATE_LIMIT_OPS, ...AI_BOUNDED_RATE_LIMIT_OPS] as const

export type AiByokRateLimitOp = (typeof AI_BYOK_RATE_LIMIT_OPS)[number]
export type AiBoundedRateLimitOp = (typeof AI_BOUNDED_RATE_LIMIT_OPS)[number]
export type AiRateLimitOp = AiByokRateLimitOp | AiBoundedRateLimitOp

/**
 * Every operation's policy, in the two shapes the two tuples mean.
 *
 * The intersection is the mechanism and the reason it is not one `Record` with optional values:
 * `Record<AiByokRateLimitOp, AiRateLimitPolicy | undefined>` admits absence for the four ops where
 * absence is a decision, and `Record<AiBoundedRateLimitOp, AiRateLimitPolicy>` refuses it for the
 * ops where it is a hole. Adding an op to either tuple without giving it a policy here does not
 * compile, and neither does constructing the limiter without one.
 */
export type AiRateLimitPolicies = Record<AiByokRateLimitOp, AiRateLimitPolicy | undefined> &
  Record<AiBoundedRateLimitOp, AiRateLimitPolicy>

/**
 * Fold `config.ai` into every operation's policy.
 *
 * ONE PLACE, because the alternative is each construction site deciding, which is how
 * `handoffPerMinute` came to be clamped, boot-validated, documented and read by nobody. The four
 * BYOK ops share `config.ai.rateLimit`, which is what they have always shared; the bounded ops read
 * the companion resolver, so the number an operator sets is the number the bucket enforces and the
 * doctor row reports, with no second reading anywhere.
 *
 * The denominator is fixed at {@link AI_COMPANION_RATE_DENOMINATOR_SECONDS} rather than
 * configurable, which is the user's decision of 2026-11-22 and is recorded where it binds: the
 * public fields are named `perMinute`, so a settable window would make their names false. Burst
 * tolerance is therefore unsettable and stays that way, and the honest alternative is a token-bucket
 * policy shape across every op and a wave of its own.
 *
 * THE PARAMETER IS THE TWO FIELDS IT READS AND NOT `AiConfig`, which is narrower than P1 implies and
 * is the better shape for one reason that is not about tests: this module is in `cost/` and the
 * whole config interface is a type it has no business depending on, when what it needs is a rate
 * window and a companion block. `AiConfig` is structurally assignable to it, so the provider passes
 * `ai` unchanged.
 */
export function resolveAiRateLimitPolicies(
  ai:
    | {
        readonly rateLimit?: AiRateLimitPolicy | undefined
        readonly companion?: AICompanionConfig | undefined
      }
    | undefined
): AiRateLimitPolicies {
  const byok = ai?.rateLimit
  const companion = resolveCompanionSettings(ai?.companion)
  return {
    chat: byok,
    embed: byok,
    extract: byok,
    retrieve: byok,
    companion_handoff: {
      limit: companion.handoffPerMinute,
      windowSeconds: AI_COMPANION_RATE_DENOMINATOR_SECONDS,
    },
    companion_handoff_tenant: {
      limit: companion.handoffPerTenantPerMinute,
      windowSeconds: AI_COMPANION_RATE_DENOMINATOR_SECONDS,
    },
    // The attach's own window, which bounds a DIFFERENT thing from the two above it and from the
    // stream cap. The cap refuses a principal holding too many streams at once and gives the slot
    // back the instant one ends, so open-hang-up-open is admitted every time while each admitted
    // attach leaves a session record living out its TTL. This is the rate those records are
    // created at, per principal, and `14-companion.md`'s P3 calls it an honest weak mechanism in
    // those words rather than a closure of the churn.
    companion_attach: {
      limit: companion.attachPerUserPerMinute,
      windowSeconds: AI_COMPANION_RATE_DENOMINATOR_SECONDS,
    },
  }
}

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
  // The tenant-wide bucket on the same route, so the same reasoning and more of it: this is the
  // bound that actually bites an anonymous flood, which makes its emission the one most likely to
  // fire in volume. P1 landing WITHOUT this row classified is the outcome P2's own fix order calls
  // worse than the status quo, because a now-biting limiter would hand an unauthenticated caller
  // the ability to silence every other AI guard on the pod.
  companion_handoff_tenant: 'anonymous',
  // THE ONE COMPANION OP WITH A PRINCIPAL, and that is why it is classified the other way from the
  // two above it rather than by its route's name. The attach's `authorize` stage refuses a caller
  // this package cannot identify before any bucket is consulted, so an unauthenticated flood
  // cannot reach this emission at all, and the operator watching `guard.ai_rate_limited` for a
  // tenant whose desktops are being refused is precisely who the broadcast is for. What the shared
  // `warn` window has to be protected from is an emission anybody can drive; this is not one.
  companion_attach: 'principal',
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
  readonly #policies: AiRateLimitPolicies
  readonly #runResilient: RunResilient
  readonly #outagePolicy: FailurePolicy

  constructor(deps: {
    consume: AiRateLimitConsumer
    /**
     * Every operation's policy, REQUIRED, which is P1's first mechanism.
     *
     * It was `policy?: AiRateLimitPolicy | undefined`, one window shared by every op and absent by
     * default, and that single optional field is what made `config.ai.companion.handoffPerMinute`
     * unenforceable: the companion route fell back to {@link DISABLED_AI_RATE_LIMITER}, whose
     * consumer answers `{ count: 0 }`, so `count > limit` was unreachable whatever a host
     * configured. A required field over the two-shape map means the bounded ops cannot be in that
     * state, and {@link resolveAiRateLimitPolicies} is the one place the map is built.
     */
    policies: AiRateLimitPolicies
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
    this.#policies = deps.policies
    this.#runResilient = deps.runResilient ?? runResilientPassthrough
    this.#outagePolicy = deps.resiliencePolicy ?? DEFAULT_AI_RESILIENCE_RATELIMIT_POLICY
  }

  /**
   * Whether a per-key BYOK rate limit is configured. When false, `check` is a no-op for the four
   * BYOK ops and unaffected for the bounded ones, which have a policy by type and cannot be off.
   *
   * The name and the reading are both narrower than they look, deliberately. Its two readers assert
   * that {@link DISABLED_AI_RATE_LIMITER} reports `false`, and what that now means is "this limiter
   * buys no per-key limit", not "this limiter bounds nothing": the companion ops are bounded in
   * every limiter there is. Asking it about the whole object would have made it answer `true` for
   * the disabled one, which is true of the policy map and false of the behaviour, since its consumer
   * answers zero.
   */
  get enabled(): boolean {
    return AI_BYOK_RATE_LIMIT_OPS.some((op) => this.#policies[op] !== undefined)
  }

  /**
   * Consume one hit against `ext:ai:<op>:<tenant>:<keyFingerprint>`. A no-op when
   * no policy is configured. Called pre-flight (before the reserve and before any
   * byte), so both refusals surface as the AIException's own HTTP status with the
   * SSE headers unsent.
   */
  async check(params: {
    op: AiRateLimitOp
    tenantId: string
    fingerprint: AiRateLimitFingerprint
  }): Promise<void> {
    // SURVIVES FOR THE FOUR BYOK OPS AND IS UNREACHABLE FOR THE BOUNDED ONES, which is the fail
    // posture stated as a type rather than as a comment. An absent `config.ai.rateLimit`
    // legitimately means no per-key limit, so this early return is correct there; the map's
    // `Record<AiBoundedRateLimitOp, AiRateLimitPolicy>` half means no companion op can arrive here
    // with nothing, so the route that used to have no bound cannot take this branch.
    const policy = this.#policies[params.op]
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
 * A shared no-op limiter for the four BYOK call sites that do not inject one. The real limiter is
 * always injected by the AI provider.
 *
 * WHAT IT IS NO LONGER REACHABLE FROM, which is P1's point and the reason this docblock changed.
 * The companion controller used to default to it through `?? DISABLED_AI_RATE_LIMITER`, so the one
 * route in this package an anonymous caller can reach fell back to the one object built to bound
 * nothing. `AiCompanionControllerDeps.rateLimiter` is required now, so that edge does not exist.
 *
 * ITS BOUNDED POLICIES ARE REAL AND INERT, and the distinction is worth stating because the type
 * forces the first half. `resolveAiRateLimitPolicies(undefined)` gives the companion ops their
 * default limits, so this object carries numbers rather than holes, and none of them can ever bite:
 * its consumer answers `{ count: 0 }` for every key, so `count > limit` is false for any limit.
 * That is why `enabled` reports `false` here and why it reads only the BYOK half.
 */
export const DISABLED_AI_RATE_LIMITER = new AiRateLimiter({
  consume: async () => ({ count: 0 }),
  policies: resolveAiRateLimitPolicies(undefined),
})
