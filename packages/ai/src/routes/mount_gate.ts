import type { AiConfig } from '../define_config.js'
import { emitAiGuardEvent } from '../isthmus/ai_guard_audit.js'

/**
 * One middleware entry, in any of the shapes Adonis' `group.use(...)` accepts
 * at runtime: a registered middleware name, a middleware function, or a
 * named-middleware reference (the `middleware.tenantGuard()` shape, which
 * carries a `handle` method). Mirrors the reporting satellite's union.
 */
export type AiMiddlewareEntry =
  | string
  | ((...args: any[]) => any)
  | { name?: string; handle: (...args: any[]) => any }

/** The middleware chain a host attaches to the AI routes: one entry or an array. */
export type AiRouteMiddleware = AiMiddlewareEntry | AiMiddlewareEntry[]

/**
 * One operation a host may allow-list. `embed` covers both the ingest write and its
 * job-status read, which are one controller with one wiring and are never useful
 * apart.
 *
 * Spelled out as a union rather than derived from the catalogue below, unlike the
 * router's reason vocabulary, because the catalogue deliberately stays internal: a
 * host that could write `operations: [...AI_ROUTE_OPERATIONS]` would be back to a
 * list that widens the day this package adds a route, which is the one property the
 * option exists to prevent. A public type whose definition names a constant the
 * public entry point does not export is also just a broken declaration to read.
 */
export type AiRouteOperation = 'chat' | 'embed' | 'retrieve' | 'extract' | 'budget' | 'audit'

/**
 * Every operation this satellite knows how to mount, in the order the routes are
 * declared. Internal: it is the mount walk's order and the allow-list's vocabulary,
 * not something a host composes with.
 *
 * Both directions of drift are closed, in the two places that can close them.
 * `satisfies` refuses a name that is not an operation. An operation missing from the
 * list is caught by the module-budget spec, which cross-checks this against the
 * modules on disk and the dynamic imports `routes.ts` writes; and the loader table
 * there is typed `Record<AiRouteOperation, ...>`, so an operation with no mount site
 * does not compile in the first place.
 */
export const AI_ROUTE_OPERATIONS = [
  'chat',
  'embed',
  'retrieve',
  'extract',
  'budget',
  'audit',
] as const satisfies readonly AiRouteOperation[]

export interface MultitenancyAiRoutesOptions {
  /** Mount prefix for the AI routes. Default `/ai`. */
  prefix?: string
  /**
   * Which operations to mount. Omit it and every operation this version knows
   * about is mounted, which is what a host that never names them already gets.
   *
   * Naming them is how a deployment stops paying for surface it does not use: an
   * operation left out of the list is neither mounted NOR loaded, so its controller
   * and services never reach the module graph at all.
   *
   * The property that makes an explicit list worth writing is what it does to the
   * FUTURE. An operation this satellite adds in a later version does not appear on
   * its own in a host that declared a list; new surface is opt-in, always, and
   * upgrading the package cannot widen what a deployment exposes.
   *
   * Fail-closed on the ways a list can be wrong: an empty array refuses to mount
   * (it asks for an AI gateway with no AI in it, which is a config bug every time,
   * and silently mounting nothing turns it into a pile of 404s nobody can explain),
   * and a name this version does not know refuses too, naming the vocabulary. A
   * typo'd operation must never read as an operation deliberately left out.
   *
   * `extract` stays subject to `config.ai.extract.schemas` even when it is named:
   * a route whose every answer is "no such schema" is worse than no route.
   */
  operations?: readonly AiRouteOperation[]
  /**
   * Middleware applied to every AI route: the host's chain, TenantGuard first
   * (so `request.tenant()` is resolved and lifecycle-checked) then its auth
   * middleware (so the principal exists for `authorizeAIAccess` and
   * idempotency).
   *
   * REQUIRED, with NO public opt-out: unlike the reporting dashboard there is
   * no legitimate unauthenticated mount for tenant-scoped, cost-bearing AI
   * routes, so `false` is not an accepted value and an effectively-absent
   * chain (undefined, null, '', or the dangerous empty array) refuses to
   * mount.
   */
  middleware: AiRouteMiddleware
}

/**
 * True when the middleware chain is effectively absent: undefined, null, an
 * empty string, or the dangerous EMPTY ARRAY (which `group.use` would accept
 * and silently guard nothing). Pure, so the mount-gate matrix unit-tests without the
 * router service.
 */
export function isAbsentAiMiddleware(middleware: unknown): boolean {
  if (middleware === undefined || middleware === null) return true
  if (middleware === '') return true
  if (Array.isArray(middleware) && middleware.length === 0) return true
  return false
}

/**
 * The shared no-membership-gate risk text (the kernel's `membershipGateRisk`
 * pattern): one wording for the mount-time warning and the `ai_membership_gate`
 * doctor check, so both speak with one voice. Null when the posture is safe.
 */
export function aiMembershipGateRisk(ai: AiConfig | undefined): string | null {
  if (!ai) return null
  if (typeof ai.authorizeAIAccess === 'function') return null
  if (ai.acknowledgeNoMembershipGate === true) {
    return (
      'multitenancy/ai: config.ai.acknowledgeNoMembershipGate is true, so the AI routes mount ' +
      'WITHOUT a membership gate. Every authenticated principal of a tenant can stream (and ' +
      'spend) on its behalf; the host middleware chain is the only access control. Wire ' +
      'config.ai.authorizeAIAccess to scope access per principal.'
    )
  }
  return (
    'multitenancy/ai: config.ai.authorizeAIAccess is not set and acknowledgeNoMembershipGate ' +
    'is not true. AI routes are default-deny and refuse to mount in this posture.'
  )
}

/**
 * The fail-closed mount gate. Every refusal emits `guard.ai_route_mount`
 * before it throws, so a deploy that dies here still leaves an audit trace
 * (counted; usually a no_emitter drop, since the app has not booted). Returns
 * the acknowledged-posture warning for the caller to log when mounting is
 * allowed without a hook.
 */
export function assertAiMountAllowed(
  options: MultitenancyAiRoutesOptions,
  ai: AiConfig | undefined
): { warning?: string | undefined } {
  if (isAbsentAiMiddleware(options.middleware)) {
    emitAiGuardEvent('guard.ai_route_mount', { metadata: { reason: 'middleware_missing' } })
    throw new Error(
      'multitenancyAiRoutes: Refusing to mount AI routes without a middleware chain. Pass ' +
        'your TenantGuard + auth middleware, e.g. multitenancyAiRoutes({ middleware: ' +
        '[middleware.tenantGuard(), middleware.auth()] }). There is no public opt-out: AI ' +
        'routes are tenant-scoped and cost-bearing.'
    )
  }

  if (!ai) {
    emitAiGuardEvent('guard.ai_route_mount', { metadata: { reason: 'config_missing' } })
    throw new Error(
      'multitenancyAiRoutes: Refusing to mount AI routes: config.ai is absent. Declare the ' +
        'ai block in config/multitenancy.ts (allowedProviders, provider blocks, ' +
        'authorizeAIAccess) before mounting.'
    )
  }

  if (typeof ai.authorizeAIAccess !== 'function' && ai.acknowledgeNoMembershipGate !== true) {
    emitAiGuardEvent('guard.ai_route_mount', { metadata: { reason: 'no_membership_gate' } })
    throw new Error(
      'multitenancyAiRoutes: Refusing to mount AI routes without a membership gate. ' +
        'Set config.ai.authorizeAIAccess (false/throw => 403), or acknowledge the posture ' +
        'explicitly with config.ai.acknowledgeNoMembershipGate = true if the host middleware ' +
        'chain already scopes access per principal.'
    )
  }

  if (typeof ai.authorizeAIAccess !== 'function') {
    return { warning: aiMembershipGateRisk(ai) ?? undefined }
  }
  return {}
}

/**
 * A review rule and the machinery that makes one mean something, checked together.
 *
 * `config.ai.extract.review` says some answers must be seen by a person before they
 * ship. Holding one takes two things the extraction path does not own: a key to bind
 * the approval with, derived from `APP_KEY`, and the action ledger that records the
 * approval was given, which is switched off with the audit block. Missing either, the
 * controller refuses the hold with `tool_action_unavailable` AFTER the model has run
 * and the quota has been debited: a 503 the client is told to retry, on a request that
 * will fail identically forever, with no audit row and no guard event to say why. The
 * tenant pays for every attempt.
 *
 * So it is refused here instead, in the same breath as the mount, for exactly the harm
 * `validate_config` already refuses `maxOutputChars` above the holdable ceiling for:
 * paid for and then refused, by a rule fixed at boot. Both halves are asked at once
 * because either one alone leaves the same hole, and this is the only place that can
 * see both.
 *
 * Only when `extract` is actually being mounted with schemas declared: a host that
 * mounts no extraction cannot reach the hold, and refusing its boot over a block it
 * does not serve would be the noise that gets guards disabled.
 */
export function assertAiExtractReviewEvidenced(input: {
  readonly ai: AiConfig | undefined
  /** `process.env.APP_KEY`, passed in so the rule stays a pure function of its inputs. */
  readonly appKey: string | undefined
}): void {
  const review = input.ai?.extract?.review
  if (!Array.isArray(review) || review.length === 0) return

  const auditOff = input.ai?.audit?.enabled === false
  const noKey = input.appKey === undefined || input.appKey.length === 0
  if (!auditOff && !noKey) return

  const reason = auditOff ? 'review_without_audit' : 'review_without_app_key'
  emitAiGuardEvent('guard.ai_route_mount', { metadata: { reason } })
  throw new Error(
    'multitenancyAiRoutes: Refusing to mount /ai/extract: config.ai.extract.review declares ' +
      `${review.length} review rule(s), but ` +
      (auditOff
        ? 'config.ai.audit.enabled is false, so there is no ledger to record that a person ' +
          'agreed. '
        : 'APP_KEY is absent, so there is no key to bind an approval with. ') +
      'An extraction that fires a rule would be charged to the tenant and then refused with ' +
      'a retryable 503, on every attempt, with nothing written down. Turn the audit block on ' +
      '(and set APP_KEY), or remove config.ai.extract.review.'
  )
}

/**
 * The operations a mount will actually register, from what the host asked for.
 *
 * Kept apart from {@link assertAiMountAllowed} because it answers a different
 * question: that one decides whether mounting is safe at all, this one decides how
 * much of the satellite exists afterwards. Both are fail-closed and both emit
 * `guard.ai_route_mount` before they throw, so a deploy that dies on either still
 * leaves the same audit trace.
 *
 * Pure, so the allow-list matrix unit-tests without the router service, and the set
 * it returns is what `routes.ts` walks: an operation absent from it is never handed
 * to the router and its module is never imported.
 */
export function resolveAiRouteOperations(
  operations: readonly AiRouteOperation[] | undefined
): ReadonlySet<AiRouteOperation> {
  if (operations === undefined) return new Set(AI_ROUTE_OPERATIONS)

  // A JS host, or a value built from something that turned out not to be a list.
  // Without this, a bare string sails through as an iterable of characters and every
  // operation silently disappears.
  if (!Array.isArray(operations)) {
    emitAiGuardEvent('guard.ai_route_mount', { metadata: { reason: 'operations_not_a_list' } })
    throw new Error(
      'multitenancyAiRoutes: `operations` must be an array of operation names, e.g. ' +
        `{ operations: ['chat', 'budget'] }. Omit it entirely to mount all of ` +
        `${AI_ROUTE_OPERATIONS.join(', ')}.`
    )
  }

  if (operations.length === 0) {
    emitAiGuardEvent('guard.ai_route_mount', { metadata: { reason: 'operations_empty' } })
    throw new Error(
      'multitenancyAiRoutes: Refusing to mount AI routes with an empty `operations` list. ' +
        'Every AI request would 404 with nothing to explain why. Name the operations you ' +
        `want (${AI_ROUTE_OPERATIONS.join(', ')}), omit the option to mount all of them, or ` +
        'stop calling multitenancyAiRoutes.'
    )
  }

  const known: readonly string[] = AI_ROUTE_OPERATIONS
  const unknown = operations.filter((operation) => !known.includes(operation))
  if (unknown.length > 0) {
    emitAiGuardEvent('guard.ai_route_mount', { metadata: { reason: 'operations_unknown' } })
    throw new Error(
      `multitenancyAiRoutes: Unknown operation(s) in \`operations\`: ${unknown.join(', ')}. ` +
        `This version knows ${AI_ROUTE_OPERATIONS.join(', ')}. A misspelled name must not ` +
        'read as an operation you meant to leave out.'
    )
  }

  return new Set(operations)
}
