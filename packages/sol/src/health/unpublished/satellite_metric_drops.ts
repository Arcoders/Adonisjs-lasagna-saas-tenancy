/**
 * The monotonic drop counters behind `collectSatelliteMetrics`, keyed `satellite\0reason`, and the
 * test-only mutator that forgets them.
 *
 * They live here and not in `satellite_metrics.ts` because `/health` publishes every module directly
 * in `src/health/`: a process-wide test mutator left there would be published API (`24-layout.md`
 * rule 9, the user's decision of 2026-09-25 under MFT-07). The state moves with the mutator.
 */
export const drops = new Map<string, number>()

/** Test seam: forget the monotonic drop counters so a spec asserts absolute values. */
export function __resetSatelliteMetricDrops(): void {
  drops.clear()
}
