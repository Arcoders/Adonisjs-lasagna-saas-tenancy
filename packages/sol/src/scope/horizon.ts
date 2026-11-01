import type { ActiveTenantScope } from '../types/scope.js'

/**
 * SCP-01's horizon: the two bounds, and the arithmetic that stamps and reads one.
 *
 * `00-foundation.md`'s discipline rule 3 asks for a `DEFAULT_*` and `MAX_*` pair in a constants
 * module, with the `MAX_*` imported into config validation and asserted at boot, and for an
 * architectural spec rather than a comment where two constants are coupled. This is that module, and
 * `scope_horizon_bounds.spec.ts` is that spec.
 *
 * IT IMPORTS ONLY A TYPE, ON PURPOSE. `boot/numeric_config_fields.ts` imports `MAX_SCOPE_HORIZON_MS`
 * from here so the boot bound is the constant rather than a number re-typed beside it. The mint, in
 * `active_tenant_scope.ts`, reaches the isthmus and the classifier; if the bounds lived there, `boot/`
 * would import that whole graph to read one number, which is a cycle waiting for its second edge.
 *
 * WHY THE DEFAULT IS SHORT, and this is the half a reviewer should argue with. LIF-02 classifies the
 * tenant ONCE, at entry, and nothing between two queries re-reads the disposition: the horizon is the
 * entire bound on how long a tenant suspended mid-flight keeps being served. Five minutes covers
 * essentially every HTTP request and every ordinary job while keeping that window short enough to
 * state. An hour as the ceiling is not a guess either: `08-scope.md` section 6 prices this invariant's
 * cost with the sentence "a job that legitimately runs for an hour has to re-enter", so the cap admits
 * exactly that case as the extreme and refuses to pretend anything longer is ordinary.
 *
 * THE COST IS REAL AND THE DESIGN SAYS SO. Section 6 calls SCP-01 "the invariant most likely to be
 * rejected on contact with real workloads", with no survey of job durations behind it. That is why the
 * horizon is per-door rather than global: an operational path that genuinely runs long declares its
 * own `horizonMs` and appears in review, instead of every host raising one number to suit its slowest
 * job.
 */

/** The horizon a scope gets when neither its door nor the host's config names one. */
export const DEFAULT_SCOPE_HORIZON_MS = 300_000

/**
 * SCP-05's pair, beside SCP-01's rather than in a module of its own.
 *
 * ONE CONSTANTS MODULE AND NOT TWO, which is discipline rule 3's shape and also what keeps
 * `boot/numeric_config_fields.ts` importing its bounds from one place. The two pairs are genuinely
 * different numbers for genuinely different objects, a tenant scope and a platform session, and they
 * happen to agree today: section 7's decision 6 chose five minutes for the session because it is the
 * same number SCP-01 recommends, a request or a report run being the unit of work in both cases. They
 * are written as two constants and not one alias BECAUSE they agree by argument rather than by
 * identity: the day a survey of real report durations moves one, it must be able to move without
 * moving the other.
 */
export const DEFAULT_PLATFORM_SESSION_HORIZON_MS = 300_000

/**
 * The longest horizon any door or host may ask for. A cap the host may NOT tune: it is the bound
 * `assertConfigBounds` enforces on `scope.horizonMs` at boot and the clamp the mint applies to a
 * per-door request, so neither route can widen the window past it.
 */
export const MAX_SCOPE_HORIZON_MS = 3_600_000

/**
 * The longest platform session any call or host may ask for, and the one bound in this module that is
 * enforced TWICE.
 *
 * `08-scope.md`'s SCP-05 caps the per-call `horizonMs` here, in sol, and again inside the ledger's
 * open function in SQL, and the second enforcement is not belt-and-braces: the open function runs for
 * any caller holding the runtime role, with the arguments that caller passes, which is the largest
 * thing SCP-05 does not close (**Observed**, `_evidence/review-2026-09-16/engine/RESULT.txt` [N17]).
 * So a cap that lived only in TypeScript would bound sol's own mint and nothing else. **Observed**
 * [N20]: a ten-hour horizon is capped at one hour by the open function.
 *
 * An hour for the same reason SCP-01's ceiling is an hour, read through decision 6: a report longer
 * than that re-opens and is recorded twice, which is the honest outcome, because a session nobody can
 * reach is bounded by this number alone once the revoke command is the only other way to end it.
 */
export const MAX_PLATFORM_SESSION_HORIZON_MS = 3_600_000

/**
 * The instant a scope entered at `now` expires, given what its door asked for and what the host
 * configured.
 *
 * Precedence is door, then host, then the default, and every route is clamped to
 * {@link MAX_SCOPE_HORIZON_MS}. The clamp is `Math.min` rather than a refusal because the door's
 * request is code in this package and the host's is already refused at boot by the bound: a clamp
 * here is the backstop for a value that reached the mint anyway, and silently serving a SHORTER
 * horizon than asked for is the fail-closed direction.
 *
 * A non-finite or non-positive request falls back to the default rather than producing an
 * already-expired scope, because `NaN` arithmetic would otherwise make every query refuse with a
 * horizon nobody chose, which reads as an outage rather than as a bound.
 */
export function horizonExpiry(now: number, requested?: number, configured?: number): number {
  return expiry(now, requested, configured, DEFAULT_SCOPE_HORIZON_MS, MAX_SCOPE_HORIZON_MS)
}

/**
 * The instant a platform session opened at `now` expires, given what the call asked for and what the
 * host configured.
 *
 * Identical arithmetic to {@link horizonExpiry} over SCP-05's pair, and it shares the body rather
 * than repeating it: the precedence, the clamp direction and the non-finite fallback are one decision
 * about what a horizon IS, and two copies of it would be two places for the fail-closed direction to
 * drift. What differs between the two is only which pair bounds them, which is why the pair is the
 * parameter.
 *
 * The value this returns is also NOT the last word, and that is the half worth knowing here: the
 * ledger's open function caps the horizon again in SQL, for the reason
 * {@link MAX_PLATFORM_SESSION_HORIZON_MS} states, so a session's real expiry is whatever the ledger
 * row says and the mint reads it back rather than trusting this number.
 */
export function platformSessionExpiry(
  now: number,
  requested?: number,
  configured?: number
): number {
  return expiry(
    now,
    requested,
    configured,
    DEFAULT_PLATFORM_SESSION_HORIZON_MS,
    MAX_PLATFORM_SESSION_HORIZON_MS
  )
}

function expiry(
  now: number,
  requested: number | undefined,
  configured: number | undefined,
  fallback: number,
  cap: number
): number {
  const asked = usable(requested) ?? usable(configured) ?? fallback
  return now + Math.min(asked, cap)
}

function usable(ms: number | undefined): number | undefined {
  if (ms === undefined) return undefined
  if (!Number.isFinite(ms) || ms <= 0) return undefined
  return ms
}

/**
 * Whether this scope has outlived its horizon at `now`.
 *
 * The comparison is `>=` rather than `>`, so a scope is expired AT its expiry instant and not one
 * millisecond after it. That matters only for a test holding a frozen clock, which is exactly where
 * the off-by-one would otherwise hide.
 */
export function isPastHorizon(scope: ActiveTenantScope, now: number): boolean {
  return now >= scope.expiresAt
}
