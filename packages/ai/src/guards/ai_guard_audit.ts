import { AsyncLocalStorage } from 'node:async_hooks'
import { createGuardAudit } from '@adonisjs-lasagna/sol/sdk'
import type {
  GuardCountersSnapshot,
  GuardEmitOptions,
  GuardMetricSink,
} from '@adonisjs-lasagna/sol/sdk'
import { aiGuardEntry, type AiGuardId, type AiGuardReasonOf } from './ai_guard_registry.js'

/**
 * The AI satellite's Isthmus guard-audit: one instance of the shared
 * {@link createGuardAudit} factory (`@adonisjs-lasagna/sol/sdk`), bound
 * to the AI package's `AI_GUARD_REGISTRY`. The limiter mechanics, the counter
 * discipline, the fire-and-forget dispatch contract, and the 10s window all live
 * in the kernel factory now. This file is just the satellite-local binding plus
 * the exported names the AI provider and guard sites call.
 *
 * The factory gives each instance its OWN windows and counters, which is exactly
 * the divergence the satellite needs: an AI-surface burst cannot consume the
 * kernel's per-severity dispatch budget (masking kernel seal/critical events),
 * and AI trips never skew the kernel's dropped counters. The budget VALUES are
 * the shared `ISTHMUS_BUDGETS` inside the factory, so both layers stay tuned
 * together on a kernel retune.
 *
 * AI guard trips do NOT appear in the kernel's `multitenancy_isthmus_*`
 * Prometheus counters (those render kernel-internal state only). They surface
 * through the shared `IsthmusGuardTripped` event and, per tenant, through the
 * `ai_guard_rejections` integer metric via {@link setAiGuardMetricSink}.
 */

/** The per-tenant integer-metric bridge (`ai_guard_rejections`), wired by the provider. */
export const AI_GUARD_REJECTIONS_METRIC = 'ai_guard_rejections'

/**
 * How many characters of one guard-metadata value reach an event payload.
 *
 * The number was written out as `slice(0, 64)` at twenty-nine call sites in sixteen files, and what
 * it cost was not duplication but a COLLISION: `MAX_TOOL_DEFS` in `config/constants.ts` is also 64,
 * and the two are unrelated facts. One says how many tool definitions a round may advertise, the
 * other how much of an untrusted string a guard event may carry, so retuning either by searching
 * for the numeral retunes both. A name is the whole mechanism here, and it is the one this bundle
 * asks for: the quantity stops being load-bearing in a literal nobody can grep for safely.
 *
 * It lives beside {@link emitAiGuardEvent} because that is the sink the bound exists for, and
 * because `guards/` is the one module every call site may import: the sites sit in `tools/`,
 * `egress/`, `extraction/`, `cost/`, `compliance/` and `config/`, and `AI_MODULE_GRAPH` gives
 * `compliance` no `config` edge and `config` no `runtime` edge, so neither of those two is a home
 * all of them can reach.
 *
 * 64 is enough to identify a tool, a schema, a provider, a model or an obligation and short enough
 * that a hostile value cannot grow a payload. It is NOT a privacy control: a bounded prefix of
 * model-authored text is still model-authored text, and what keeps content out of these payloads is
 * which fields a site passes, held by `check-ai-invariant-11.mjs`.
 */
export const AI_GUARD_METADATA_MAX_CHARS = 64

/**
 * How many characters of one guard-metadata value that is a JOINED LIST reach a payload.
 *
 * A second quantity inside the same payload, and it was found by measuring rather than by reading:
 * the scan over `emitAiGuardEvent` calls reported two metadata values bounded at 256 rather than at
 * {@link AI_GUARD_METADATA_MAX_CHARS}, the `rules` field of `guard.ai_predicate_failed` and of
 * `guard.ai_extraction_review_required`. Both are `names.join(',')`, so the bound is over a set of
 * identifiers and not over one, and 64 would truncate a legitimate third rule away. Four times is
 * the shipped ratio, kept rather than retuned, because this change is about naming the quantities
 * and not about choosing new ones.
 *
 * Two names rather than one because they retune separately: widening what a single value may carry
 * is a decision about one identifier, and widening the list is a decision about how many rules an
 * operator sees before the field is cut. Which of the two a site reaches for is a reviewer's call
 * on whether the value is a joined list, because no scan can tell a `join` from a name.
 */
export const AI_GUARD_METADATA_LIST_MAX_CHARS = 256

const audit = createGuardAudit<AiGuardId>({
  lookup: aiGuardEntry,
  metricName: AI_GUARD_REJECTIONS_METRIC,
})

/**
 * Whether an event of this severity may dispatch now, under that severity's
 * fixed-window budget. Pure-ish (takes `now`) so the limiter is unit-testable.
 */
export const allowAiGuardEvent = audit.allow

/** Immutable counter snapshot for specs and diagnostics (one seam, one reader). */
export const snapshotAiGuardCounters = audit.snapshot

/** Test seam: reset the limiter so a spec starts from a clean window. */
export const __resetAiGuardRateLimit = audit.resetRateLimit

/** Test seam: reset the counters so a spec asserts absolute values. */
export const __resetAiGuardCounters = audit.resetCounters

/** Test seam: replace the dispatcher without booting an app. Pass undefined to restore. */
export const __setAiGuardDispatcherForTests = audit.setDispatcher

/**
 * Install the per-tenant metric bridge. `AiProvider.register()` points this at
 * `MetricsService.emitMetric`; pass undefined to detach (tests). Fires only for
 * trips that carry a tenant id (mount and boot guards are tenant-less), and is
 * fire-and-forget: a slow or failing metric write can never touch the reject
 * path.
 */
export const setAiGuardMetricSink = audit.setMetricSink

/**
 * Record an AI guard trip: bump the counters, bridge the per-tenant metric,
 * then dispatch the public `IsthmusGuardTripped` event (best-effort,
 * rate-limited, fire-and-forget). Synchronous and it NEVER throws. Call it on
 * the line BEFORE the guard's throw, never after. Must not read config:
 * config-phase guards trip before the app exists.
 */
export function emitAiGuardEvent<Id extends AiGuardId>(
  id: Id,
  options: AiGuardEmitOptionsFor<Id> = {}
): void {
  // The anonymous-reach scope ORs into the caller's own `dispatch: false`, and the
  // direction is the whole safety argument: this can only ever SUPPRESS a broadcast and
  // never enable one, so a mis-scoped region costs alerting fidelity and can never
  // become a starvation vector. The trip is still counted and still bridged to the
  // per-tenant metric either way, because both sit ahead of the dispatcher.
  audit.emit(id, insideAnonymousReach() ? { ...options, dispatch: false } : options)
}

// ---------------------------------------------------------------------------
// K5 of `12-conformance-and-guards.md`: reach is declared at the mount, and the
// scope ends at the fence by construction.
// ---------------------------------------------------------------------------

/**
 * Proof that an anonymous prologue reached its fence.
 *
 * A brand keyed on a `unique symbol` this module does not export, so no other module can write
 * the type down and therefore none can build a value of it. {@link crossFence} is the only mint,
 * and it mints only on a claim that SUCCEEDED, which is what makes
 * {@link leaveAnonymousReach}'s argument a proof rather than a parameter.
 */
declare const fenceCrossedBrand: unique symbol
export type FenceCrossed = { readonly [fenceCrossedBrand]: true }

/** What crossing the fence answered. Two named arms, because a refused claim is not a `null`. */
export type FenceOutcome =
  | { readonly kind: 'crossed'; readonly proof: FenceCrossed }
  | { readonly kind: 'refused' }

/**
 * The anonymous-reach scope.
 *
 * A mutable cell inside the store rather than two nested `run` calls, and that is what lets the
 * scope be ARMED at the mount and DISARMED at the fence without the handler being split in two at
 * the route. `12-conformance-and-guards.md` writes the mechanism as
 * `runAnonymouslyReachable(prologue, rest)`, and this is the one place K5 diverges from it. The
 * reason is `14-companion.md`'s P4, which landed first by the user's ordering of 2026-11-21: P4's
 * invariant is that every companion refusal leaves through ONE exit, and that exit is inside
 * `handoff`. Splitting the handler into a prologue and a rest at the mount puts the prologue's
 * refusals outside it, so the two invariants cannot both hold in the literal shape. What the
 * review's fatal correction actually asked for is honoured here and is the part worth keeping: the
 * DECISION is at the mount and not hand-wrapped in a controller body. What the brand still buys is
 * the half the review called a judgement: the scope cannot end at a line somebody chose, because
 * disarming it requires a value only the fence produces.
 */
const anonymousReach = new AsyncLocalStorage<{ crossed: boolean }>()

/**
 * Run `handler` with the anonymous-reach scope armed. The sole caller is
 * `mountUnauthenticated` in `boot/routes.ts`, which `check-ai-anonymous-route-scoped.mjs` holds in
 * both directions.
 */
export function runAnonymouslyReachable<T>(handler: () => T): T {
  return anonymousReach.run({ crossed: false }, handler)
}

/**
 * Whether unauthenticated, pre-fence code is on the stack. Synchronous, and false everywhere
 * except inside an armed scope that has not yet crossed its fence.
 *
 * An UNARMED scope is not suppressed, which is declared rather than hidden: a guard tripped by a
 * route nobody mounted through `mountUnauthenticated` broadcasts exactly as it does today, and
 * that is the fail-safe direction for an observability rail.
 */
export function insideAnonymousReach(): boolean {
  const scope = anonymousReach.getStore()
  return scope !== undefined && !scope.crossed
}

/**
 * Run the fence and mint the proof it was crossed.
 *
 * `claim` is the atomic single-use token burn, which is the one operation on the anonymous route
 * that succeeds only for a caller presenting a credential this package minted and has not yet
 * spent. `check-ai-anonymous-route-scoped.mjs` holds that this function is the sole wrapper of
 * `store.claimToken`, which is what makes "the fence" a location rather than an opinion.
 */
export async function crossFence(claim: () => Promise<boolean>): Promise<FenceOutcome> {
  const burned = await claim()
  // The one cast in the arrangement, and it is the mint. Rule 4 of
  // `check-ai-anonymous-route-scoped.mjs` bans it everywhere else, because a brand is a claim the
  // compiler accepts from whoever asserts it and `{} as FenceCrossed` written at a call site
  // would disarm the scope with the type's blessing.
  return burned ? { kind: 'crossed', proof: {} as FenceCrossed } : { kind: 'refused' }
}

/**
 * Disarm the scope, which only a holder of {@link FenceCrossed} can do.
 *
 * Past this point a guard SHOULD broadcast, and that is the design rather than a residue. A
 * post-fence trip is not floodable by an unauthenticated caller, because reaching it costs a
 * single-use token, so suppressing it would cost alerting fidelity for nothing.
 */
export function leaveAnonymousReach(proof: FenceCrossed): void {
  void proof
  const scope = anonymousReach.getStore()
  if (scope !== undefined) scope.crossed = true
}

export type AiGuardMetricSink = GuardMetricSink
export type AiGuardEmitOptions = GuardEmitOptions
export type AiGuardCountersSnapshot = GuardCountersSnapshot<AiGuardId>

/**
 * {@link AiGuardEmitOptions} with `metadata.reason` narrowed to what this guard's registry entry
 * declares. B5 of `13-config-boot.md`.
 *
 * The intersection is what makes this work and it is worth one sentence, because the obvious
 * spelling does not. The kernel types `metadata` as
 * `Record<string, string | number | boolean | null>`, so `reason` already resolves through the
 * index signature; intersecting a narrower `reason` makes the property's type the INTERSECTION of
 * the two, which is the declared words for a `'closed'` guard and `never` for a `'none'` one.
 * Replacing the index signature instead would have forbidden the other eleven metadata keys the
 * package passes beside a reason.
 *
 * THE NARROWING LIVES HERE AND NOT AT THE KERNEL EMITTER, which is this mechanism's first weak
 * half and B5 says so in those words: `createGuardAudit`'s own `emit` still takes a plain
 * `GuardEmitOptions`, so a satellite module that reached past this wrapper would be unnarrowed.
 * Nothing does, and `check-ai-invariant-11.mjs` is what reads the emit sites.
 *
 * THE SECOND WEAK HALF IS THAT A REASON IS STILL OPTIONAL. A `'closed'` guard emitted with no
 * reason at all compiles, and that is deliberate rather than overlooked: three ids pass a reason at
 * some sites and not others today, and forcing one at the silent sites would have invented
 * vocabulary for payloads nobody has designed. What this closes is a reason that is WRONG, not a
 * reason that is absent.
 */
export type AiGuardEmitOptionsFor<Id extends AiGuardId> = Omit<AiGuardEmitOptions, 'metadata'> & {
  readonly metadata?: Readonly<Record<string, string | number | boolean | null>> & {
    readonly reason?: AiGuardReasonOf<Id>
  }
}
