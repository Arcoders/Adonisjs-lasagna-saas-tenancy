import type { AiConfig } from '../config/define_config.js'
import { emitAiGuardEvent } from '../guards/ai_guard_audit.js'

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
export type AiRouteOperation =
  | 'chat'
  | 'embed'
  | 'retrieve'
  | 'extract'
  | 'budget'
  | 'audit'
  | 'companion'

/**
 * Whether an operation registers anything OUTSIDE the authenticated route group.
 *
 * K5 of `12-conformance-and-guards.md`. `'authenticated'` means every route the operation
 * declares runs the host's chain, with `TenantGuard` first and their auth middleware after it.
 * `'anonymous_prologue'` means at least one of them does not, and today exactly one operation is
 * in that position: the companion's handoff, where the phone carries no principal and the only
 * thing standing in for one is a single-use token.
 *
 * It is a vocabulary rather than a boolean because the two words are what `AI_ROUTE_REACH` in
 * `routes.ts` is written against, and because the record is total over `AiRouteOperation`: a
 * seventh operation cannot be added without somebody saying which of the two it is, and a route
 * mounted unauthenticated for an operation declared `'authenticated'` refuses the boot.
 *
 * The totality is only as good as `AiRouteOperation` being closed, which it is: the union above
 * has no `(string & {})` tail. If it ever grows one, this record and the mount table both
 * degenerate into index signatures and both re-key on `(typeof AI_ROUTE_OPERATIONS)[number]` in
 * the same change.
 */
export type AiRouteReach = 'authenticated' | 'anonymous_prologue'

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
  'companion',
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
  /**
   * Wiring the `companion` operation needs and no other operation has. Required
   * whenever companion is mounted and `config.ai.companion.enabled` is true.
   */
  companion?: AiCompanionRouteOptions
}

/** The companion operation's own wiring. See {@link MultitenancyAiRoutesOptions.companion}. */
export interface AiCompanionRouteOptions {
  /**
   * The chain the phone's `POST {prefix}/companion/handoff` runs under.
   *
   * It is a SECOND chain, separate from `middleware`, because the phone's request
   * cannot run the first one: there is no session, no auth header and no principal
   * on it, and the body is raw bytes rather than the JSON a tenant-scoped AI chain
   * normally forces. Adonis route groups have no exclusion API, so a route that
   * needs a different chain has to be declared outside the group, which is what
   * this option pays for.
   *
   * REQUIRED rather than optional, for the reason `middleware` is: the alternative
   * is an unauthenticated, body-carrying route mounted with nothing in front of it
   * because somebody left a field out. What the chain owes is written down in the
   * companion guide, and the most important part is a parser body limit at or below
   * `config.ai.companion.payloadMaxBytes`. The controller refuses an over-length
   * payload, but a controller only runs once the parser has already read the bytes.
   */
  handoffMiddleware: AiRouteMiddleware
}

/**
 * Why a middleware chain was refused. Two members and deliberately not one.
 *
 * B6 of `13-config-boot.md`. Folding these into a boolean is what told a host pre-checking a
 * MALFORMED chain that their chain was absent, which is absence conflated with a value
 * reintroduced at the public surface by the fix for a hand-rolled foreign contract.
 */
export type AiMiddlewareParseFailure = 'absent' | 'not_an_entry'

/** A middleware chain that was admitted, or the reason it was not. */
export type AiMiddlewareParse =
  | { readonly ok: true; readonly chain: readonly AiMiddlewareEntry[] }
  | { readonly ok: false; readonly reason: AiMiddlewareParseFailure }

/**
 * Admit a middleware chain, or say which way it was wrong.
 *
 * B6 of `13-config-boot.md`, and the construct it replaces is the reason this is a parse rather
 * than a tidier predicate. {@link isAbsentAiMiddleware} used to enumerate the values it thought
 * were BAD, over a type owned by somebody else: `undefined`, `null`, `''` and the empty array. So
 * everything else was admitted, including `false`, `0`, `{}`, `[false]`, `[undefined]`, `[null]`
 * and `['']`, each of which reaches `group.use` through the `as any` the router's typings require.
 *
 * WHAT THAT COSTS IS NOT TIDINESS, and it is worst exactly where the warning says it should be
 * best. Under `acknowledgeNoMembershipGate: true` the mount gate's own warning states that the
 * host chain is the only access control, so a chain the router silently skips in that posture is
 * an unauthenticated, cost-bearing mount; on the companion handoff it is worse, because that route
 * carries no principal at all by design.
 *
 * So this admits exactly the three shapes {@link AiMiddlewareEntry} names and refuses every other
 * value, element-wise. The parse is DELIBERATELY INDEPENDENT of the router's behaviour: two lenses
 * of the design round disagreed about whether `RouteGroup.use(false)` reads as the end of the chain
 * or merely mounts a chain the router cannot run, and under a total parse the disagreement stops
 * mattering. This rail did not verify `@adonisjs/http-server` and does not need to.
 *
 * Pure, so the mount-gate matrix unit-tests without the router service.
 */
export function parseAiMiddleware(value: unknown): AiMiddlewareParse {
  if (value === undefined || value === null) return { ok: false, reason: 'absent' }
  // The empty string and the empty array are ABSENT rather than malformed, which is the one place
  // this parse keeps the shipped reading on purpose: a host that wrote `''` or `[]` left the chain
  // out, and telling them it is malformed would send them looking for a bad entry.
  if (value === '') return { ok: false, reason: 'absent' }
  if (Array.isArray(value)) {
    if (value.length === 0) return { ok: false, reason: 'absent' }
    const chain: AiMiddlewareEntry[] = []
    for (const element of value) {
      if (!isMiddlewareEntry(element)) return { ok: false, reason: 'not_an_entry' }
      chain.push(element)
    }
    return { ok: true, chain }
  }
  return isMiddlewareEntry(value)
    ? { ok: true, chain: [value] }
    : { ok: false, reason: 'not_an_entry' }
}

/**
 * One entry, in any of the three shapes Adonis' `group.use(...)` accepts: a registered middleware
 * name, a middleware function, or the `middleware.tenantGuard()` shape that carries a `handle`
 * method.
 *
 * A non-empty string, because `''` is not a registered middleware name and admitting it would put
 * the shipped empty-string hole back one level down, inside an array.
 */
function isMiddlewareEntry(value: unknown): value is AiMiddlewareEntry {
  if (typeof value === 'string') return value.length > 0
  if (typeof value === 'function') return true
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { handle?: unknown }).handle === 'function'
  )
}

/**
 * True when the middleware chain is effectively absent: undefined, null, an
 * empty string, or the dangerous EMPTY ARRAY (which `group.use` would accept
 * and silently guard nothing).
 *
 * IT ANSWERS ONLY ITS OWN QUESTION NOW, which is the whole of B6's public-surface decision. It is
 * one arm of {@link parseAiMiddleware} rather than a second implementation, so the two cannot
 * disagree, and {@link parseAiMiddleware} is published beside it: a host holding only the boolean
 * reads `false` for a chain that is malformed, which is the same conflation in the other direction.
 */
export function isAbsentAiMiddleware(middleware: unknown): boolean {
  const parse = parseAiMiddleware(middleware)
  return !parse.ok && parse.reason === 'absent'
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
): { warning?: string | undefined; chain: readonly AiMiddlewareEntry[] } {
  const parse = parseAiMiddleware(options.middleware)
  if (!parse.ok && parse.reason === 'absent') {
    emitAiGuardEvent('guard.ai_route_mount', { metadata: { reason: 'middleware_missing' } })
    throw new Error(
      'multitenancyAiRoutes: Refusing to mount AI routes without a middleware chain. Pass ' +
        'your TenantGuard + auth middleware, e.g. multitenancyAiRoutes({ middleware: ' +
        '[middleware.tenantGuard(), middleware.auth()] }). There is no public opt-out: AI ' +
        'routes are tenant-scoped and cost-bearing.'
    )
  }
  if (!parse.ok) {
    emitAiGuardEvent('guard.ai_route_mount', { metadata: { reason: 'middleware_invalid' } })
    throw new Error(
      'multitenancyAiRoutes: Refusing to mount AI routes: `middleware` is not a middleware ' +
        'chain. Every entry must be a registered middleware name, a function, or the ' +
        '`middleware.tenantGuard()` shape that carries a `handle` method. A value the router ' +
        'cannot run is worse than none, because the mount succeeds and every request answers ' +
        'with whatever is behind a chain that never ran.'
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
    return { warning: aiMembershipGateRisk(ai) ?? undefined, chain: parse.chain }
  }
  return { chain: parse.chain }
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
 * The shared no-companion-gate risk text, the same shape {@link aiMembershipGateRisk}
 * has: one wording for the mount-time warning and the `ai_companion_gate` doctor
 * check. Null when the posture is safe, or when the feature is switched off.
 */
export function aiCompanionGateRisk(ai: AiConfig | undefined): string | null {
  const companion = ai?.companion
  if (!companion || companion.enabled !== true) return null
  if (typeof companion.authorizeHandoff === 'function') return null
  if (companion.acknowledgeNoCompanionGate === true) {
    return (
      'multitenancy/ai: config.ai.companion.acknowledgeNoCompanionGate is true, so the phone ' +
      'handoff is authorized by the pairing token alone. It is the one mounted AI route that ' +
      'does not run authorizeAIAccess, because there is no principal on it. Wire ' +
      'config.ai.companion.authorizeHandoff to add a policy of your own.'
    )
  }
  return (
    'multitenancy/ai: config.ai.companion.authorizeHandoff is not set and ' +
    'acknowledgeNoCompanionGate is not true. The companion handoff is default-deny and refuses ' +
    'to mount in this posture.'
  )
}

/**
 * The companion operation's own mount gate.
 *
 * It exists because the handoff is the one route this package mounts outside the
 * membership gate, and the two ways that can go wrong are both silent. A missing
 * `handoffMiddleware` would leave an unauthenticated route with no chain in front of
 * it and no body limit, discovered when somebody posts a gigabyte. A missing
 * `authorizeHandoff` would leave the pairing token as the only control, which is a
 * defensible posture but not one anybody should arrive at by omission.
 *
 * So both are asked at the mount, in the same breath, and the second one takes the
 * `acknowledgeNoMembershipGate` shape: you may have it, you have to say so.
 *
 * Returns the acknowledged-posture warning for the caller to log, exactly as
 * {@link assertAiMountAllowed} does.
 */
export function assertCompanionMountAllowed(
  options: MultitenancyAiRoutesOptions,
  ai: AiConfig | undefined
): { warning?: string | undefined; chain: readonly AiMiddlewareEntry[] } {
  const parse = parseAiMiddleware(options.companion?.handoffMiddleware)
  if (!parse.ok && parse.reason === 'absent') {
    emitAiGuardEvent('guard.ai_route_mount', {
      metadata: { reason: 'companion_middleware_missing' },
    })
    throw new Error(
      'multitenancyAiRoutes: Refusing to mount the companion routes without ' +
        '`companion.handoffMiddleware`. The phone posts raw bytes with no principal, so it ' +
        'cannot run the chain the other AI routes run and is declared outside their group. ' +
        'Pass a chain that accepts the media types you allow and caps the request body at or ' +
        'below config.ai.companion.payloadMaxBytes.'
    )
  }
  if (!parse.ok) {
    emitAiGuardEvent('guard.ai_route_mount', {
      metadata: { reason: 'companion_middleware_invalid' },
    })
    throw new Error(
      'multitenancyAiRoutes: Refusing to mount the companion routes: ' +
        '`companion.handoffMiddleware` is not a middleware chain. Every entry must be a ' +
        'registered middleware name, a function, or the `middleware.tenantGuard()` shape that ' +
        'carries a `handle` method. This is the one AI route that carries no principal, so a ' +
        'chain the router cannot run leaves it with the pairing token and a body limit of ' +
        'whatever the application default happens to be.'
    )
  }

  const companion = ai?.companion
  if (
    typeof companion?.authorizeHandoff !== 'function' &&
    companion?.acknowledgeNoCompanionGate !== true
  ) {
    emitAiGuardEvent('guard.ai_route_mount', { metadata: { reason: 'companion_no_gate' } })
    throw new Error(
      'multitenancyAiRoutes: Refusing to mount the companion routes without a handoff gate. ' +
        'The phone request carries no principal, so config.ai.authorizeAIAccess never sees it. ' +
        'Set config.ai.companion.authorizeHandoff (false/throw means refuse), or acknowledge ' +
        'the token-only posture explicitly with ' +
        'config.ai.companion.acknowledgeNoCompanionGate = true.'
    )
  }

  if (typeof companion?.authorizeHandoff !== 'function') {
    return { warning: aiCompanionGateRisk(ai) ?? undefined, chain: parse.chain }
  }
  return { chain: parse.chain }
}

/**
 * Why an operation this satellite knows how to mount registered nothing.
 *
 * B5 of `13-config-boot.md`. A closed union, so a new skip condition with no reason is a compile
 * error until somebody widens it, and the author of that condition has to choose a word rather than
 * writing a bare `return`.
 */
export type AiMountSkipReason = 'extract_no_schemas' | 'companion_disabled'

/**
 * What one operation's mount closure did.
 *
 * THE UNION HAS NO EMPTY MEMBER AND THAT IS THE MECHANISM. A closure that registers nothing and
 * returns nothing does not typecheck, so the author must choose a named skip reason. Before this
 * the table was `Record<AiRouteOperation, () => void>`, and the reason there was no diagnostic for
 * a silent skip is not an omitted `logger.warn`: the closure's return type could not carry one.
 */
export type AiMountOutcome =
  | { readonly registered: readonly string[] }
  | { readonly skipped: AiMountSkipReason }

/**
 * What a completed mount walk did, accumulated across every operation it visited.
 *
 * Pure data, so {@link judgeAiMount} is a function of it and the whole decision unit-tests with no
 * router at all. B5 specifies the two integration cases on "an isolated router fixture"; this is
 * stronger and is the split this file's own docblock already states it exists for.
 */
export interface AiMountReport {
  readonly registered: readonly string[]
  readonly skipped: readonly {
    readonly operation: AiRouteOperation
    readonly reason: AiMountSkipReason
  }[]
}

/**
 * What the host asked for, as a VALUE rather than an inference.
 *
 * `named` is the half B5 adds and the reason the diagnostic can exist at all: the walk could not
 * tell an operation the host NAMED from one it got by default, so warning about a skip would have
 * warned every deployment that never passed `operations` about a feature it had not asked for.
 * `'all'` is the host that named nothing.
 */
export interface AiRouteOperationPlan {
  readonly mounted: ReadonlySet<AiRouteOperation>
  readonly named: 'all' | ReadonlySet<AiRouteOperation>
}

/**
 * Judge a completed mount walk: warn for a named operation that registered nothing, refuse a mount
 * that registered nothing at all.
 *
 * THE ASYMMETRY IS THE PANEL'S AND IT IS DELIBERATE. A 404 for a feature the config switched off is
 * intended behaviour, so refusing the whole boot over one skipped operation is the noise that gets
 * guards disabled. A gateway with no routes at all is a config bug every time, and the refusal
 * matches the one {@link resolveAiRouteOperations} already writes for an empty `operations` list.
 *
 * THE ZERO-ROUTE REFUSAL TAKES PRECEDENCE OVER THE NOTICES, so a boot that is about to die emits
 * one event naming every skipped operation rather than one event per operation and then a throw.
 * An operator reading `guard.ai_route_mount` gets the whole story in the payload it already has.
 */
export function judgeAiMount(
  report: AiMountReport,
  named: AiRouteOperationPlan['named']
): { readonly warnings: readonly string[] } {
  const asked = report.skipped.filter((entry) => named !== 'all' && named.has(entry.operation))

  if (report.registered.length === 0) {
    emitAiGuardEvent('guard.ai_route_mount', {
      metadata: {
        reason: 'operations_none_registered',
        skipped: report.skipped.map((entry) => entry.operation).join(',') || 'none',
      },
    })
    throw new Error(
      'multitenancyAiRoutes: Refusing to mount: the walk registered no routes at all. ' +
        (report.skipped.length === 0
          ? 'No operation was asked for. '
          : `Every operation asked for was skipped: ${report.skipped
              .map((entry) => `${entry.operation} (${entry.reason})`)
              .join(', ')}. `) +
        'Every AI request would 404 with nothing to explain why, which is what this refusal ' +
        'exists to replace. Either declare the config each operation needs, or stop naming the ' +
        'operations this deployment cannot serve.'
    )
  }

  const warnings: string[] = []
  for (const entry of asked) {
    emitAiGuardEvent('guard.ai_route_mount_incomplete', {
      metadata: { reason: 'operation_skipped', operation: entry.operation, cause: entry.reason },
    })
    warnings.push(
      `multitenancy/ai: the \`${entry.operation}\` operation was named in \`operations\` and ` +
        `registered nothing (${entry.reason}). Its endpoints will answer 404. This is the ` +
        'configuration asking for an operation whose config block is absent or switched off, ' +
        'which is a deployment that pays for surface it does not get.'
    )
  }
  return { warnings }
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
): AiRouteOperationPlan {
  // `named: 'all'` is the host that named nothing, and it is the half B5 adds. An operation
  // skipped under it is SILENT, because the host did not ask for it: warning there would fire the
  // diagnostic at every deployment that never passed `operations`, about a feature it has no
  // opinion on. That is B5's own null mutant and it is the one this plan makes expressible.
  if (operations === undefined) {
    return { mounted: new Set(AI_ROUTE_OPERATIONS), named: 'all' }
  }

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

  const mounted = new Set(operations)
  // `named` is the same set and not an alias of `mounted`, because the two diverge the moment a
  // condition removes an operation from the walk: what the host ASKED for never changes.
  return { mounted, named: new Set(operations) }
}
