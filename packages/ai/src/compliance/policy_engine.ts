import type { HttpContext } from '@adonisjs/core/http'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'
import { evaluateEgress, isInForce } from './evaluate.js'
import { policyDigest } from './profile_digest.js'
import type {
  AIComplianceConfig,
  ComplianceDecision,
  EgressFacts,
  DeployPosture,
  Obligation,
  RegulatoryProfile,
} from './types.js'

/**
 * The request-time half of the policy engine: turn a tenant into the set of
 * obligations that govern this request, then judge each egress against them.
 *
 * Two things drive the shape of this module.
 *
 * **`applicableProfiles` is a host callback on the hot path** of every chat, embed and
 * retrieve. So it runs at most once per request (memoized on the request object via a
 * `Symbol`, the same way `request.tenant()` memoizes) and it runs under a deadline
 * with an `AbortSignal`. Without both, the single easiest way to turn a policy engine
 * into a latency incident is a host resolver that hangs, and a stuck request is worse
 * than a refused one because nobody gets paged for it.
 *
 * **Every failure is a refusal, never a pass.** A resolver that throws, overruns, or
 * returns a shape this engine cannot read, and a profile id that does not exist, all
 * refuse the egress. The alternative is a deployment that believes it is governed and
 * is not, which is precisely the state a compliance engine exists to make impossible.
 *
 * This module never emits a guard event or throws an HTTP error. It returns a
 * resolution and lets the residency gate do both, so `guard.ai_residency_denied` keeps
 * exactly one emission site.
 */

/** The obligations governing one request, and the digest that names them. */
export interface RequestPolicy {
  /** In force at this request's evaluation time, from every applicable profile. */
  readonly obligations: readonly Obligation[]
  /** SHA-256 over the canonicalized in-force obligations, or null when none govern. */
  readonly digest: string | null
  /** The instant the in-force window was evaluated against, held so every egress in one request agrees. */
  readonly evaluatedAt: Date
  evaluate(facts: EgressFacts, posture: DeployPosture): ComplianceDecision
}

/** Fail-closed by construction: there is no third state, and `ok: false` carries the refusal reason. */
export type PolicyResolution =
  | { readonly ok: true; readonly policy: RequestPolicy }
  | { readonly ok: false; readonly reason: string }

/**
 * The bounded extension runner, injected so this module never value-imports the eager kernel barrel.
 *
 * IT IS SOL'S TYPE NOW AND NOT A SECOND COPY OF IT. The frozen body declared its own `RunExtension`
 * with the shape the kernel had then, a body taking an `AbortSignal` and returning the value. Wave 6
 * changed the seam: the body takes an `ExtensionRun`, which carries the signal, and has to return
 * `run.complete(value)`, so only the mint can say that a run finished rather than threw.
 * `check-satellite-contract-debt.mjs` names this exact file and says what to do in those words,
 * import it or declare why this package owns a second one. A type-only import is erased at build, so
 * the reason the frozen declaration existed, keeping the eager barrel out of the unit runner, is
 * untouched.
 */
import type { RunExtension } from '@adonisjs-lasagna/sol/sdk'

export interface AiPolicyEngineDeps {
  readonly compliance: AIComplianceConfig
  readonly runExtension: RunExtension
  /** Raised when the runner's own deadline fires, so an overrun is distinguishable from a host throw. */
  readonly isTimeoutError?: (error: unknown) => boolean
}

/** Default deadline for the host resolver. Generous for a lookup, far short of a request budget. */
export const DEFAULT_POLICY_RESOLVER_TIMEOUT_MS = 2000

/** Where the memoized resolution lives on the request, mirroring `request.tenant()`. */
const RESOLVED_POLICY = Symbol('ai_resolved_policy')
/**
 * The settled resolution, kept alongside the in-flight promise.
 *
 * Two slots rather than one, because the two readers need different things. The gate
 * awaits, so a promise serves it and de-duplicates concurrent callers. The audit path
 * runs inside a fail-closed write and cannot await a host callback there, so it needs
 * a synchronous read that is either the answer or honestly nothing.
 */
const SETTLED_POLICY = Symbol('ai_settled_policy')

/** The request object with the memo slots, kept local so nothing else can reach for them. */
interface MemoCarrier {
  [RESOLVED_POLICY]?: Promise<PolicyResolution> | undefined
  [SETTLED_POLICY]?: PolicyResolution | undefined
}

export default class AiPolicyEngine {
  readonly #deps: AiPolicyEngineDeps
  readonly #byId: ReadonlyMap<string, RegulatoryProfile>

  constructor(deps: AiPolicyEngineDeps) {
    this.#deps = deps
    this.#byId = new Map(deps.compliance.profiles.map((p) => [p.id, p]))
  }

  /** The configured clock, defaulting to the wall clock. */
  #now(): Date {
    const now = this.#deps.compliance.now
    if (typeof now !== 'function') return new Date()
    try {
      const value = now()
      return value instanceof Date && Number.isFinite(value.getTime()) ? value : new Date()
    } catch {
      // A throwing clock seam is a host bug in test scaffolding, not a policy failure.
      // Falling back to the wall clock keeps evaluation running; a wrong clock would
      // still be caught by the effective-date specs.
      return new Date()
    }
  }

  /**
   * Resolve, once per request, the obligations that govern it.
   *
   * The MEMO HOLDS THE PROMISE, not the settled value. Two concurrent egress checks in
   * one request (chat provider selection and a RAG query embed, say) would otherwise
   * both see an empty slot and both call the host resolver, which defeats the point of
   * bounding it. Storing the in-flight promise makes the second caller await the first.
   */
  forRequest(ctx: HttpContext, tenant: TenantModelContract): Promise<PolicyResolution> {
    const carrier = ctx.request as unknown as MemoCarrier
    const memoized = carrier[RESOLVED_POLICY]
    if (memoized) return memoized
    const pending = this.#resolve(ctx, tenant).then((resolution) => {
      carrier[SETTLED_POLICY] = resolution
      return resolution
    })
    carrier[RESOLVED_POLICY] = pending
    return pending
  }

  /**
   * Resolve the governing obligations OFF the request path, for the async
   * ingestion job.
   *
   * Not memoized, deliberately: the memo above exists because several gates in
   * one request would otherwise each call the host resolver, and a job runs the
   * gate exactly once. There is also nowhere to put a memo, which is the honest
   * version of the same statement.
   *
   * The host resolver is handed `null` for the context. That is why
   * {@link ApplicableProfilesResolver} types its second parameter as nullable: a
   * resolver that only knows how to read a request header cannot govern
   * background work, and it is better for that to be a type error the host sees
   * once than a silent divergence between what governs a synchronous ingest and
   * what governs the same ingest queued.
   */
  forTenant(tenant: TenantModelContract): Promise<PolicyResolution> {
    return this.#resolve(null, tenant)
  }

  async #resolve(ctx: HttpContext | null, tenant: TenantModelContract): Promise<PolicyResolution> {
    const timeoutMs = this.#deps.compliance.resolverTimeoutMs ?? DEFAULT_POLICY_RESOLVER_TIMEOUT_MS

    let selected: unknown
    try {
      selected = await this.#deps.runExtension(
        async (run) => run.complete(await this.#deps.compliance.applicableProfiles(tenant, ctx)),
        { label: 'ai-compliance:applicableProfiles', timeoutMs }
      )
    } catch (error) {
      const timedOut = this.#deps.isTimeoutError?.(error) === true
      return { ok: false, reason: timedOut ? 'policy_resolver_timeout' : 'policy_resolver_error' }
    }

    if (!Array.isArray(selected) || !selected.every((id) => typeof id === 'string')) {
      return { ok: false, reason: 'policy_resolver_invalid' }
    }

    const evaluatedAt = this.#now()
    const obligations: Obligation[] = []
    // Sorted and de-duplicated so the digest for a given tenant does not depend on the
    // order a host happened to return ids in, and so a resolver that names a profile
    // twice does not double its obligations into the digest.
    for (const profileId of [...new Set(selected as string[])].sort()) {
      const profile = this.#byId.get(profileId)
      // An unknown id is a refusal, not a skip. A typo in a resolver would otherwise
      // silently ungovern a tenant, and it would look identical to a tenant that is
      // legitimately unregulated.
      if (!profile) return { ok: false, reason: 'policy_profile_unknown' }
      for (const obligation of profile.obligations) {
        if (isInForce(obligation, evaluatedAt)) obligations.push(obligation)
      }
    }

    const digest = policyDigest(obligations)
    const policy: RequestPolicy = {
      obligations,
      digest,
      evaluatedAt,
      evaluate: (facts, posture) => evaluateEgress({ facts, posture }, obligations, evaluatedAt),
    }
    return { ok: true, policy }
  }
}

/**
 * The digest of the policy that governed this request, read synchronously.
 *
 * Stamped onto every audit row, which is what makes the chain answer "under which
 * rules was this call made" years later rather than only "what was called".
 *
 * It never triggers a resolution of its own, and that restraint is deliberate: an
 * audit row is written on paths where the gate refused before any policy was needed,
 * and putting a host callback behind a fail-closed audit write would make a slow
 * resolver able to fail the write that exists to record the refusal. Null here means
 * no policy governed the row, which is a true statement rather than a missing one.
 */
export function policyDigestOf(ctx: HttpContext | null | undefined): string | null {
  if (!ctx) return null
  const carrier = ctx.request as unknown as MemoCarrier | undefined
  const settled = carrier?.[SETTLED_POLICY]
  if (!settled || !settled.ok) return null
  return settled.policy.digest
}

/** Seed a resolution onto a request. The only sanctioned way for a test to prime the memo. */
export function __setMemoizedPolicy(ctx: HttpContext, resolution: PolicyResolution): void {
  const carrier = ctx.request as unknown as MemoCarrier
  carrier[RESOLVED_POLICY] = Promise.resolve(resolution)
  carrier[SETTLED_POLICY] = resolution
}
