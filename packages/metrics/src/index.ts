export * from './types.js'
export * from './metrics_service.js'
export * from './in_memory_counter_store.js'
// The doctor check is PUBLISHED and not registered by the provider, which is the frozen design's
// own posture rather than a new one: a fresh install legitimately has no metrics, so a check
// registered for every host would warn for ever. The host registers it when it runs the flush, and
// the frozen monorepo published the same name from its own doctor barrel.
export * from './metrics_freshness_check.js'
// The middleware module IS published, for the reason the quotas satellite's own middleware line
// argues one package over, and only the shape differs. `enforceRateLimit()` there is a per-route
// FACTORY a host calls, while this is a CLASS a host registers, so what this one owes is the named
// export at its tail: `export *` carries every name a module exports and a default binding is not
// one of them, which is why sol's own three middleware classes each carry `export { X }` under
// their `export default class X` and why this module now does too.
//
// AND IT DOES NOT MAKE MFT-07'S CLAUSE DUE IN THE GATE, which is measured rather than assumed. The
// user decided on 2026-12-06 that rule 4 of `scripts/check-satellite-carried-diff.mjs` gains a
// `namedExport` clause, held as the exact tail, so that a row whose ONLY change is that export
// stays `carried`. This row moves its imports, its service acquisition and its three call sites,
// so it is `rewritten` for three reasons before the tail is read at all, and a `rewritten` row
// admits any pair. The clause falls due on the first row whose whole diff is the export.
export * from './middleware/track_metrics_middleware.js'
