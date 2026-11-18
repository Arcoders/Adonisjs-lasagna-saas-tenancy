import { createGuardAudit } from '@adonisjs-lasagna/sol/sdk'
import type {
  GuardCountersSnapshot,
  GuardEmitOptions,
  GuardMetricSink,
} from '@adonisjs-lasagna/sol/sdk'
import { aiGuardEntry, type AiGuardId } from './ai_guard_registry.js'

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
export function emitAiGuardEvent(id: AiGuardId, options: AiGuardEmitOptions = {}): void {
  audit.emit(id, options)
}

export type AiGuardMetricSink = GuardMetricSink
export type AiGuardEmitOptions = GuardEmitOptions
export type AiGuardCountersSnapshot = GuardCountersSnapshot<AiGuardId>
