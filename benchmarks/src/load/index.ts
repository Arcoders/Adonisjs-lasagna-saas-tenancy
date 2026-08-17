/**
 * Load tier: the AI pipeline under a rate, optionally while something is broken.
 *
 * Three stages of the pipeline, measured where each one can honestly be measured:
 *
 *   - **cost estimator** and **output window** run in process, from the built AI
 *     package, with no Ignitor. They are pure functions on the hot path of every
 *     request, so a distribution taken here is a distribution of the real thing.
 *   - **gate chain** is measured end to end over HTTP, because a gate chain without
 *     a request is not a gate chain: it resolves a tenant, authorizes, resolves
 *     policy, reserves and admits. Anything measured without those is a different
 *     function wearing its name.
 *
 * HARNESS ONLY. No baselines are committed for this tier and `bench:check` compares
 * nothing: the numbers this Windows box produces are not the numbers to ratchet
 * against, and a baseline captured here would be a claim about the wrong machine.
 * Capture on the Linux reference machine described in the README.
 *
 * Opt-in, because the HTTP leg needs a real app to point at:
 *
 *   BENCH_AI_BASE_URL=http://127.0.0.1:3333 \
 *   BENCH_AI_TENANT=<uuid> \
 *   npm run bench:load
 *
 * Add a fault window (the same docker calls the resilience tier makes) with:
 *
 *   BENCH_AI_FAULT_CONTAINER=lasagna_demo_redis \
 *   BENCH_AI_FAULT_AT=6 BENCH_AI_FAULT_FOR=4
 *
 * READ THE STATUS HISTOGRAM BEFORE THE PERCENTILES. The app under test has a request
 * rate limit of its own, and the demo's is 5 per 60s per (tenant, key): pointed at it
 * unchanged, a run answers `{"200":4,"429":60}` and the latency distribution is the
 * rate limiter's, not the pipeline's. That is a real part of the gate chain and worth
 * seeing once, but raise `config.ai.rateLimit` on the target before reading anything
 * into the numbers. The histogram is printed first for exactly this reason.
 */
import { execFileSync } from 'node:child_process'
import { summarize, printResults, zeroMetric, type BenchResult } from '../harness/runner.js'
import { percentileNs } from '../harness/concurrent_client.js'
import { writeResult } from '../harness/results.js'
import { estimateWorstCaseMicros, createOutputWindow } from './internal.js'
import { runLoad, plannedRequests, type LoadStage, type LoadResult } from './rps_profile.js'
import { composeFaults, type FaultWindow } from './fault_profile.js'

const BASE_URL = process.env.BENCH_AI_BASE_URL
const TENANT = process.env.BENCH_AI_TENANT
const HEADER = process.env.TENANT_HEADER_KEY ?? 'x-tenant-id'
const AI_USER = process.env.BENCH_AI_USER ?? 'bench-load'
const WORKERS = Number(process.env.BENCH_AI_WORKERS ?? 16)

/** A shape, not a tuned profile: ramp, hold, recover. Seconds are short on purpose. */
const STAGES: readonly LoadStage[] = [
  { label: 'warm', rps: Number(process.env.BENCH_AI_RPS_WARM ?? 5), seconds: 4 },
  { label: 'peak', rps: Number(process.env.BENCH_AI_RPS_PEAK ?? 20), seconds: 8 },
  { label: 'recover', rps: Number(process.env.BENCH_AI_RPS_WARM ?? 5), seconds: 4 },
]

/** p50/p95/p99 of a raw ns sample, as milliseconds, which is the unit an operator thinks in. */
function percentilesMs(samples: number[]): { p50: number; p95: number; p99: number } {
  return {
    p50: percentileNs(samples, 50) / 1e6,
    p95: percentileNs(samples, 95) / 1e6,
    p99: percentileNs(samples, 99) / 1e6,
  }
}

/** Time one synchronous call, `iterations` times, returning per-call ns. */
function sampleSync(fn: () => unknown, iterations: number): number[] {
  const samples: number[] = []
  for (let i = 0; i < iterations; i++) {
    const t0 = process.hrtime.bigint()
    fn()
    samples.push(Number(process.hrtime.bigint() - t0))
  }
  return samples
}

/**
 * The cost estimator, on the shape that costs the most: a full prompt, a full
 * completion, and the image path priced by area.
 */
function costEstimatorSamples(): number[] {
  const price = { inputMicrosPerKToken: 2, outputMicrosPerKToken: 10, requestMicros: 1 }
  const images = [{ width: 1024, height: 768 }]
  let sink = 0
  const samples = sampleSync(() => {
    sink += estimateWorstCaseMicros({
      promptChars: 32_000,
      maxOutputTokens: 1_024,
      charsPerTokenEstimate: 4,
      price: { ...price, imagePixelsPerToken: 750 },
      images,
    })
  }, 20_000)
  // Keep the result observable so the call cannot be optimised away into nothing.
  if (sink === 0) throw new Error('cost estimator returned zero for every sample')
  return samples
}

/**
 * The output window pump, driven with a pass-through inspector over realistic
 * fragment sizes. Pass-through is the case worth measuring: it is what every
 * fragment of every stream pays, whether or not a detector ever matches.
 */
function outputWindowSamples(): number[] {
  const stats = { diverged: false }
  const pump = createOutputWindow(
    (window: { overlap: string; fragment: string }) => window.overlap + window.fragment,
    { overlapChars: 256, tenantId: 'bench' },
    stats
  )
  const fragment = 'a completion fragment of a fairly ordinary length. '.repeat(4)
  let emitted = 0
  const samples = sampleSync(() => {
    const out = pump(fragment)
    if (out === null) throw new Error('the window aborted the stream; the inspector is wrong')
    emitted += out.length
  }, 20_000)
  if (stats.diverged) throw new Error('the window reported divergence on a pass-through inspector')
  if (emitted === 0) throw new Error('the window emitted nothing')
  return samples
}

function docker(action: 'stop' | 'start', name: string): void {
  execFileSync('docker', [action, name], { stdio: 'ignore' })
}

/** The fault windows this run was asked for. Empty is normal: load without faults. */
function faultWindows(): FaultWindow[] {
  const container = process.env.BENCH_AI_FAULT_CONTAINER
  if (!container) return []
  return [
    {
      label: `down:${container}`,
      atSeconds: Number(process.env.BENCH_AI_FAULT_AT ?? 6),
      durationSeconds: Number(process.env.BENCH_AI_FAULT_FOR ?? 4),
      start: () => docker('stop', container),
      stop: () => docker('start', container),
    },
  ]
}

async function driveGateChain(): Promise<{ result: LoadResult; faultLog: unknown[] }> {
  const timeline = composeFaults(faultWindows())
  const body = JSON.stringify({ messages: [{ role: 'user', content: 'bench: gate chain' }] })

  const result = await runLoad({
    stages: STAGES,
    workers: WORKERS,
    onElapsed: (ms) => timeline.tick(ms),
    issue: async () => {
      const t0 = process.hrtime.bigint()
      try {
        const res = await fetch(`${BASE_URL}/ai/chat`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            [HEADER]: TENANT!,
            'x-ai-user': AI_USER,
          },
          body,
        })
        // Drain, or the latency is time-to-headers and the stream is left open.
        await res.text()
        // `error` is omitted rather than set to undefined: exactOptionalPropertyTypes
        // is on repo-wide, and an explicit undefined is not an absent key.
        return {
          ok: res.status < 500,
          status: res.status,
          latencyNs: Number(process.hrtime.bigint() - t0),
          ...(res.status >= 500 ? { error: `HTTP ${res.status}` } : {}),
        }
      } catch (error) {
        return {
          ok: false,
          latencyNs: Number(process.hrtime.bigint() - t0),
          error: (error as Error)?.message ?? String(error),
        }
      }
    },
  })

  await timeline.settle()
  return { result, faultLog: [...timeline.log] }
}

async function main(): Promise<void> {
  if (process.argv.includes('--self-test')) {
    await import('./self_test.js')
    return
  }

  const results: BenchResult[] = []

  console.log('\nAI pipeline, in process (no Ignitor, built package):')
  const cost = costEstimatorSamples()
  const window = outputWindowSamples()
  for (const [name, samples] of [
    ['cost estimator (worst case, with an image)', cost],
    ['output window pump (pass-through)', window],
  ] as const) {
    const p = percentilesMs(samples)
    results.push(
      summarize(name, samples, {
        group: 'ai-pipeline',
        meta: { p50Ms: p.p50, p95Ms: p.p95, p99Ms: p.p99 },
      })
    )
    console.log(
      `  ${name}: p50 ${(p.p50 * 1000).toFixed(1)}µs  p95 ${(p.p95 * 1000).toFixed(1)}µs  ` +
        `p99 ${(p.p99 * 1000).toFixed(1)}µs  (${samples.length} samples)`
    )
  }

  if (!BASE_URL || !TENANT) {
    // Say it was NOT run. A tier that quietly prints its in-process half and exits 0
    // reads exactly like one that measured the gate chain, which is the vacuous-pass
    // failure this tier was written to avoid.
    console.log(
      '\ngate chain under load: NOT RUN (set BENCH_AI_BASE_URL and BENCH_AI_TENANT).\n' +
        'The gate chain is only itself over a real request, so there is no in-process stand-in here.'
    )
    results.push(zeroMetric('gate chain under load', { ran: false }, 'ai-pipeline'))
    writeResult('load', results, { meta: { gateChain: 'not-run' } })
    return
  }

  const planned = plannedRequests(STAGES)
  console.log(`\ngate chain under load: ${planned} requests against ${BASE_URL} …`)
  const { result, faultLog } = await driveGateChain()

  if (result.ok === 0) {
    // The reference implementation this tier learns from drove a stub that returned
    // SUCCESS unconditionally, so its load suite passed having proven nothing. A run
    // where the real service answered nothing is a failed run, not a fast one.
    console.error(
      `\nFAIL: ${result.sent} requests issued, none succeeded. ` +
        `First reasons: ${result.sampleErrors.slice(0, 3).join(' | ') || '(none recorded)'}`
    )
    process.exitCode = 1
  }

  const latency = percentilesMs(result.latencyNs)
  const debtP99 =
    percentileNs(
      result.scheduleDebtMs.map((ms) => ms * 1e6),
      99
    ) / 1e6

  console.log(
    `  sent ${result.sent}  ok ${result.ok}  errors ${result.errors}  ` +
      `statuses ${JSON.stringify(result.statusHistogram)}`
  )
  console.log(
    `  latency p50 ${latency.p50.toFixed(1)}ms  p95 ${latency.p95.toFixed(1)}ms  ` +
      `p99 ${latency.p99.toFixed(1)}ms`
  )
  console.log(
    `  schedule debt p99 ${debtP99.toFixed(1)}ms` +
      (debtP99 > 250
        ? '  <- the pool fell behind the target rate; these latencies describe the HARNESS'
        : '')
  )
  for (const stage of result.stages) {
    const p = percentilesMs(stage.latencyNs)
    console.log(
      `    ${stage.label} @${stage.targetRps}rps: sent ${stage.sent} ok ${stage.ok} ` +
        `p50 ${p.p50.toFixed(1)}ms p99 ${p.p99.toFixed(1)}ms`
    )
  }
  if (faultLog.length > 0) console.log(`  faults: ${JSON.stringify(faultLog)}`)

  results.push(
    summarize('gate chain under load', result.latencyNs, {
      group: 'ai-pipeline',
      meta: {
        ran: true,
        sent: result.sent,
        ok: result.ok,
        errors: result.errors,
        p50Ms: latency.p50,
        p95Ms: latency.p95,
        p99Ms: latency.p99,
        scheduleDebtP99Ms: debtP99,
        statusHistogram: result.statusHistogram,
        faults: faultLog,
      },
    })
  )

  printResults('AI pipeline under load', results)
  writeResult('load', results, { meta: { baselines: 'deferred to the Linux reference machine' } })
}

await main()
