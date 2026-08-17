/**
 * An open-loop load generator: a request rate held over time, independent of how
 * fast the service answers.
 *
 * The existing `concurrent_client.ts` is closed-loop, and deliberately so: N workers
 * each issue the next request as soon as their last one returns. That is the right
 * shape for a correctness assertion under concurrency, and the wrong one for load,
 * because a service that slows down simply receives fewer requests. The queue never
 * builds, so the failure mode most worth measuring never happens.
 *
 * Two properties matter here, and both are things a naive version gets wrong.
 *
 * **No schedule is materialised.** A run of 10 minutes at 1000 rps is 600_000
 * requests; the obvious implementation creates 600_000 timers before the first one
 * fires, and spends the run measuring the event loop it just buried. Here the due
 * time of slot k is arithmetic (`stageStart + k / rps`), a fixed pool of workers
 * pulls the next slot off a counter, and at most `workers` timers exist at any
 * instant.
 *
 * **Falling behind is reported, not hidden.** When the pool cannot keep up, a
 * generator that just issues as fast as it can silently measures ITSELF and prints
 * percentiles that describe the client. `scheduleDebt` is the gap between when a
 * slot was due and when it was actually issued, so a run whose p99 debt is large is
 * a run whose latency numbers are about the harness. That is the difference between
 * a load test and a decorated `for` loop.
 */

export interface LoadStage {
  /** Requests per second held for this stage. */
  readonly rps: number
  readonly seconds: number
  /** Shown in the per-stage breakdown, e.g. 'warm', 'peak', 'brownout'. */
  readonly label: string
}

export interface LoadSample {
  readonly ok: boolean
  readonly latencyNs: number
  readonly status?: number
  readonly error?: string
}

export interface StageOutcome {
  readonly label: string
  readonly targetRps: number
  readonly sent: number
  readonly ok: number
  readonly errors: number
  readonly latencyNs: number[]
  readonly scheduleDebtMs: number[]
}

export interface LoadResult {
  readonly stages: readonly StageOutcome[]
  readonly sent: number
  readonly ok: number
  readonly errors: number
  readonly statusHistogram: Record<number, number>
  readonly latencyNs: number[]
  readonly scheduleDebtMs: number[]
  /** Up to 10 sampled failure reasons, so a red run says why without a debugger. */
  readonly sampleErrors: string[]
}

export interface LoadOptions {
  readonly stages: readonly LoadStage[]
  /** Size of the bounded worker pool. The only place concurrency is capped. */
  readonly workers: number
  /**
   * Issues ONE request and reports what happened. The tier supplies this, and it is
   * expected to drive the real service: a generator whose `issue` returns a
   * synthetic success measures nothing and reports it beautifully.
   */
  readonly issue: (slot: number) => Promise<LoadSample>
  /** Called once per elapsed millisecond band, to drive a composed fault profile. */
  readonly onElapsed?: (elapsedMs: number) => void | Promise<void>
  /** Injectable clock + sleep, so a test can drive this without real time. */
  readonly now?: () => number
  readonly sleep?: (ms: number) => Promise<void>
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, Math.max(0, ms)))

/** Total requests a profile asks for. Exact, because every stage is rate times seconds. */
export function plannedRequests(stages: readonly LoadStage[]): number {
  return stages.reduce((total, s) => total + Math.max(0, Math.round(s.rps * s.seconds)), 0)
}

/**
 * The slot schedule as pure arithmetic: which stage a slot belongs to and when it is
 * due, without building the list. Exported because it is the part worth testing
 * directly, and because a schedule you cannot interrogate is one you have to trust.
 */
export function slotAt(
  stages: readonly LoadStage[],
  slot: number
): { stageIndex: number; dueMs: number } | null {
  let consumed = 0
  let startMs = 0
  for (const [i, stage] of stages.entries()) {
    const count = Math.max(0, Math.round(stage.rps * stage.seconds))
    if (slot < consumed + count) {
      const within = slot - consumed
      // A zero-rps stage cannot contain a slot (count is 0), so rps > 0 here.
      return { stageIndex: i, dueMs: startMs + (within * 1000) / stage.rps }
    }
    consumed += count
    startMs += stage.seconds * 1000
  }
  return null
}

export async function runLoad(opts: LoadOptions): Promise<LoadResult> {
  const { stages, issue } = opts
  // Fractional milliseconds, not integer ones: at 1000 rps the slots are 1ms apart,
  // and a clock quantised to whole milliseconds would collapse the schedule it is
  // meant to be pacing and report the collapse as zero debt.
  const now = opts.now ?? (() => Number(process.hrtime.bigint()) / 1e6)
  const sleep = opts.sleep ?? defaultSleep
  const total = plannedRequests(stages)

  // The accumulator is the same shape with the readonly dropped: the result is
  // immutable to a caller, and building it is not.
  type MutableStage = { -readonly [K in keyof StageOutcome]: StageOutcome[K] }
  const outcomes: MutableStage[] = stages.map((s) => ({
    label: s.label,
    targetRps: s.rps,
    sent: 0,
    ok: 0,
    errors: 0,
    latencyNs: [],
    scheduleDebtMs: [],
  }))
  const statusHistogram: Record<number, number> = {}
  const sampleErrors: string[] = []

  let nextSlot = 0
  const startedAt = now()
  let lastElapsedTick = -1

  async function worker(): Promise<void> {
    for (;;) {
      const slot = nextSlot++
      if (slot >= total) return
      const scheduled = slotAt(stages, slot)
      if (!scheduled) return

      const dueAt = startedAt + scheduled.dueMs
      const before = now()
      if (before < dueAt) await sleep(dueAt - before)

      const issuedAt = now()
      const elapsed = issuedAt - startedAt
      // One tick per whole-millisecond band at most, so a fault profile is driven off
      // the same clock the rate is paced by rather than off a second timer that
      // drifts. Banded on the floor because the clock is fractional: comparing the
      // raw value would fire on every single request.
      const band = Math.floor(elapsed)
      if (opts.onElapsed && band !== lastElapsedTick) {
        lastElapsedTick = band
        await opts.onElapsed(elapsed)
      }

      const outcome = outcomes[scheduled.stageIndex]!
      // An `issue` that throws is a failed request, not a failed run: one unhandled
      // rejection would otherwise take down a worker and quietly shrink the pool.
      const sample: LoadSample = await issue(slot).catch((error: unknown) => ({
        ok: false,
        latencyNs: 0,
        error: (error as Error)?.message ?? String(error),
      }))

      outcome.sent++
      outcome.latencyNs.push(sample.latencyNs)
      outcome.scheduleDebtMs.push(Math.max(0, issuedAt - dueAt))
      if (sample.ok) outcome.ok++
      else {
        outcome.errors++
        if (sample.error && sampleErrors.length < 10) sampleErrors.push(sample.error)
      }
      if (sample.status !== undefined) {
        statusHistogram[sample.status] = (statusHistogram[sample.status] ?? 0) + 1
      }
    }
  }

  await Promise.all(Array.from({ length: Math.max(1, opts.workers) }, () => worker()))

  return {
    stages: outcomes,
    sent: outcomes.reduce((n, s) => n + s.sent, 0),
    ok: outcomes.reduce((n, s) => n + s.ok, 0),
    errors: outcomes.reduce((n, s) => n + s.errors, 0),
    statusHistogram,
    latencyNs: outcomes.flatMap((s) => s.latencyNs),
    scheduleDebtMs: outcomes.flatMap((s) => s.scheduleDebtMs),
    sampleErrors,
  }
}
