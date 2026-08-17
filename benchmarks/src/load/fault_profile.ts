/**
 * Faults on the same clock as the load.
 *
 * The chaos tier injects faults with no load, and the throughput tiers drive load
 * with no faults. Several properties only break under both at once: isolation under
 * concurrency, breaker behaviour during a partial brownout, a reservation that leaks
 * only when a burst overlaps an outage. This composes the two.
 *
 * The composition is deliberately thin. It does not know how to break anything: a
 * window carries the caller's `start`/`stop`, which in practice are the same
 * `docker stop` / `docker start` calls the resilience tier makes. What it owns is
 * SEQUENCING against the load clock, so every sample can be attributed to the window
 * it fell in. Attribution is the whole value: "p99 was 4s" is noise, "p99 was 4s
 * while Redis was down and 40ms otherwise" is a finding.
 */

export interface FaultWindow {
  readonly label: string
  /** Seconds from the start of the run. */
  readonly atSeconds: number
  readonly durationSeconds: number
  readonly start: () => Promise<void> | void
  readonly stop: () => Promise<void> | void
}

export interface FaultTimeline {
  /** Drive from the load clock. Idempotent per window: opens once, closes once. */
  tick: (elapsedMs: number) => Promise<void>
  /** Close anything still open. Safe to call twice; a run that threw still cleans up. */
  settle: () => Promise<void>
  /** The window covering this instant, or null. Used to label a sample. */
  labelAt: (elapsedMs: number) => string | null
  /** What actually happened, so a run cannot claim a fault it never injected. */
  readonly log: readonly { label: string; event: 'start' | 'stop'; atMs: number }[]
}

export function composeFaults(windows: readonly FaultWindow[]): FaultTimeline {
  const opened = new Set<string>()
  const closed = new Set<string>()
  const log: { label: string; event: 'start' | 'stop'; atMs: number }[] = []

  const startMs = (w: FaultWindow) => w.atSeconds * 1000
  const endMs = (w: FaultWindow) => (w.atSeconds + w.durationSeconds) * 1000

  async function close(w: FaultWindow, atMs: number): Promise<void> {
    if (closed.has(w.label)) return
    closed.add(w.label)
    await w.stop()
    log.push({ label: w.label, event: 'stop', atMs })
  }

  return {
    log,
    labelAt(elapsedMs) {
      const hit = windows.find((w) => elapsedMs >= startMs(w) && elapsedMs < endMs(w))
      return hit?.label ?? null
    },
    async tick(elapsedMs) {
      for (const w of windows) {
        if (!opened.has(w.label) && elapsedMs >= startMs(w)) {
          opened.add(w.label)
          await w.start()
          log.push({ label: w.label, event: 'start', atMs: elapsedMs })
        }
        if (opened.has(w.label) && elapsedMs >= endMs(w)) await close(w, elapsedMs)
      }
    },
    async settle() {
      // Only windows that were actually opened. Calling `stop` on a fault that never
      // started would, for the docker case, start a container the run never stopped.
      for (const w of windows) if (opened.has(w.label)) await close(w, endMs(w))
    },
  }
}
