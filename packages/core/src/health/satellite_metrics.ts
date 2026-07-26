/**
 * The seam a satellite uses to put its own families into the operator's
 * Prometheus scrape.
 *
 * Before this existed, `renderPrometheus` hardcoded every family it knew about,
 * including a literal `isthmus?` field on the snapshot. That worked while the
 * only producer was the kernel, but a satellite's counters had nowhere to go:
 * they reached `backoffice.tenant_custom_metrics` per tenant and never reached
 * the scrape at all, so nothing about AI, crypto or billing was alertable
 * without querying a database.
 *
 * A satellite writing into the operator's scrape is a privileged position, so
 * the seam is defensive by construction. Everything a collector returns is
 * validated at collect time, and every rejection is COUNTED
 * (`multitenancy_satellite_metrics_dropped_total{satellite,reason}`) rather than
 * silently swallowed: the failure of the seam has to be as visible as the data
 * it carries, or an operator ends up trusting a graph that quietly stopped
 * being fed.
 *
 * The rule that matters most is the `tenant_id` ban. Core already documents
 * per-tenant labels as a cardinality bomb (the reason `QuotaCeilingStat` is
 * labelled by quota alone); this turns that comment into a mechanism a satellite
 * cannot bypass. Per-tenant amounts belong in `backoffice.tenant_custom_metrics`
 * where they already live. A scrape must never fan out per tenant.
 *
 * Bare-safe: this module imports nothing but its own vocabulary, so a satellite
 * (or a unit spec) can register and collect without booting an app.
 */

/** One labelled data point of a family. */
export interface SatelliteMetricSample {
  readonly labels: Readonly<Record<string, string>>
  readonly value: number
}

/**
 * One Prometheus family contributed by a satellite. `name` must be snake_case
 * and prefixed with the satellite's own name, so a scrape reads unambiguously
 * and two satellites can never collide on a family.
 */
export interface SatelliteMetricFamily {
  readonly name: string
  readonly type: 'counter' | 'gauge'
  readonly help: string
  readonly samples: readonly SatelliteMetricSample[]
}

/**
 * Produces a satellite's families at scrape time. Called on every scrape, so it
 * must be cheap and process-local: reading a database or fanning out per tenant
 * here turns the metrics endpoint into a load generator.
 */
export type SatelliteMetricsCollector = () =>
  | SatelliteMetricFamily[]
  | Promise<SatelliteMetricFamily[]>

/** Why a family, a sample or a whole satellite was dropped from a scrape. */
export type SatelliteMetricDropReason =
  | 'collector_failed'
  | 'collector_timeout'
  | 'invalid_name'
  | 'unprefixed_name'
  | 'invalid_type'
  | 'duplicate_family'
  | 'tenant_label'
  | 'invalid_label'
  | 'invalid_value'
  | 'family_limit'
  | 'sample_limit'

/** A validated family, tagged with the satellite that produced it. */
export interface CollectedSatelliteFamily extends SatelliteMetricFamily {
  readonly satellite: string
}

export interface SatelliteMetricsSnapshot {
  readonly families: readonly CollectedSatelliteFamily[]
  /** Monotonic per-process drop counters. Rows persist once seen, like any counter. */
  readonly dropped: readonly {
    satellite: string
    reason: SatelliteMetricDropReason
    value: number
  }[]
}

/**
 * Per-satellite bounds. A satellite that exceeds one is truncated rather than
 * dropped whole, because partial data plus a visible drop count is more useful
 * to an operator mid-incident than nothing at all. Fixed constants, not host
 * config: a tunable bound on the scrape's own safety limits is how a cardinality
 * incident gets configured into existence.
 */
export const MAX_SATELLITE_METRIC_FAMILIES = 64
export const MAX_SATELLITE_METRIC_SAMPLES = 2000

/**
 * Longest label value a satellite may render. A label is an identifier, not a
 * payload: anything long enough to need this bound is a message that belongs in
 * a log line, where it does not multiply by every series that carries it.
 */
export const MAX_SATELLITE_LABEL_VALUE_LENGTH = 128

/**
 * How long one satellite's collector may take before the scrape gives up on it.
 * The metrics endpoint is polled on a fixed interval and a hung collector must
 * never hold the whole response: the other satellites still render, and the
 * timeout is counted.
 */
export const SATELLITE_METRICS_TIMEOUT_MS = 2000

/** The label no satellite may set. See the module docblock. */
export const FORBIDDEN_SATELLITE_LABEL = 'tenant_id'

/** The kernel's own family prefix, which no satellite may register under. */
export const KERNEL_METRIC_PREFIX = 'multitenancy'

const NAME_PATTERN = /^[a-z][a-z0-9_]*$/
const LABEL_PATTERN = /^[a-z_][a-z0-9_]*$/

const collectors = new Map<string, SatelliteMetricsCollector>()
const drops = new Map<string, number>()

/**
 * Register (or replace) a satellite's collector. Call it once from the
 * satellite's `boot()`. An invalid satellite name throws HERE rather than
 * degrading at scrape time: a name is a compile-time-ish decision made once at
 * boot, and failing loudly then is far kinder than a family that silently never
 * appears on a dashboard three weeks later.
 */
export function registerSatelliteMetrics(
  satellite: string,
  collect: SatelliteMetricsCollector
): void {
  if (!NAME_PATTERN.test(satellite)) {
    throw new Error(
      `[multitenancy] registerSatelliteMetrics: "${satellite}" is not a valid satellite name ` +
        `(expected ${NAME_PATTERN}). The name prefixes every family this satellite exports.`
    )
  }
  if (satellite === KERNEL_METRIC_PREFIX) {
    throw new Error(
      `[multitenancy] registerSatelliteMetrics: "${KERNEL_METRIC_PREFIX}" is reserved for the ` +
        "kernel's own families. A satellite registering under it could shadow a family an " +
        'operator already alerts on.'
    )
  }
  collectors.set(satellite, collect)
}

/** Detach one satellite's collector, or all of them. Used by shutdown and by specs. */
export function clearSatelliteMetrics(satellite?: string): void {
  if (satellite === undefined) {
    collectors.clear()
    return
  }
  collectors.delete(satellite)
}

/** Which satellites currently contribute to the scrape. */
export function registeredSatellites(): string[] {
  return [...collectors.keys()].sort()
}

/** Test seam: forget the monotonic drop counters so a spec asserts absolute values. */
export function __resetSatelliteMetricDrops(): void {
  drops.clear()
}

function countDrop(satellite: string, reason: SatelliteMetricDropReason, by = 1): void {
  const key = `${satellite}\0${reason}`
  drops.set(key, (drops.get(key) ?? 0) + by)
}

function snapshotDrops(): SatelliteMetricsSnapshot['dropped'] {
  const rows: { satellite: string; reason: SatelliteMetricDropReason; value: number }[] = []
  for (const [key, value] of drops) {
    const [satellite, reason] = key.split('\0')
    rows.push({
      satellite: satellite ?? '',
      reason: (reason ?? 'collector_failed') as SatelliteMetricDropReason,
      value,
    })
  }
  return rows
}

export interface CollectSatelliteMetricsOptions {
  /** Surfaces a failing or slow collector. Defaults to silent (the drop counter still fires). */
  warn?: (message: string, meta: Record<string, unknown>) => void
  /** Override the per-collector deadline (specs only). */
  timeoutMs?: number
}

/**
 * Run every registered collector and return the families that survived
 * validation, plus the process-wide drop counters.
 *
 * Collectors are isolated from each other: one that throws, hangs or returns
 * garbage costs its own satellite's data and nothing else. That isolation is the
 * point. An operator adds a satellite to get MORE visibility, and a seam where a
 * new satellite can take down the whole scrape would make adding one a risk.
 */
export async function collectSatelliteMetrics(
  options: CollectSatelliteMetricsOptions = {}
): Promise<SatelliteMetricsSnapshot> {
  const timeoutMs = options.timeoutMs ?? SATELLITE_METRICS_TIMEOUT_MS
  const families: CollectedSatelliteFamily[] = []

  for (const [satellite, collect] of collectors) {
    try {
      // Validation runs INSIDE the same try as the collector call. It is written
      // to be total, but "written to be total" is not a property the scrape can
      // rely on: if any future rule throws on a shape nobody anticipated, the
      // throw has to cost this satellite and not the whole snapshot. Push last,
      // so a mid-validation throw cannot leave half a satellite's families in.
      const produced = await withDeadline(satellite, collect, timeoutMs, options.warn)
      families.push(...validate(satellite, produced))
    } catch (error) {
      const timedOut = error instanceof SatelliteCollectorTimeout
      countDrop(satellite, timedOut ? 'collector_timeout' : 'collector_failed')
      options.warn?.(
        `multitenancy: satellite "${satellite}" metrics collector ${timedOut ? 'timed out' : 'failed'}; ` +
          'its families are absent from this scrape',
        { satellite, error: (error as Error)?.message ?? String(error) }
      )
      continue
    }
  }

  return { families, dropped: snapshotDrops() }
}

class SatelliteCollectorTimeout extends Error {}

/**
 * Run a collector under a deadline. The timer is always cleared, so a fast
 * collector never leaves a pending handle that keeps a CLI process alive.
 */
async function withDeadline(
  satellite: string,
  collect: SatelliteMetricsCollector,
  timeoutMs: number,
  warn: CollectSatelliteMetricsOptions['warn']
): Promise<SatelliteMetricFamily[]> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const result = await Promise.race([
      Promise.resolve(collect()),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(
          () =>
            reject(
              new SatelliteCollectorTimeout(
                `satellite "${satellite}" metrics collector exceeded ${timeoutMs}ms`
              )
            ),
          timeoutMs
        )
        // A metrics deadline is not a reason to hold the event loop open.
        timer.unref?.()
      }),
    ])
    if (!Array.isArray(result)) {
      // Counted, not just warned: an operator reading the scrape has to be able
      // to see that a satellite contributed nothing on purpose rather than
      // because it had nothing to say.
      countDrop(satellite, 'collector_failed')
      warn?.(`multitenancy: satellite "${satellite}" metrics collector returned a non-array`, {
        satellite,
      })
      return []
    }
    return result
  } finally {
    if (timer) clearTimeout(timer)
  }
}

/**
 * Copy a sample's labels into a plain object of plain strings, or null when any
 * of them is unusable.
 *
 * Both halves matter. The VALUES are checked because the renderer stringifies
 * them, and `String(value)` throws on a null-prototype object or a throwing
 * `toString`; that exception would escape `renderPrometheus`, which is called
 * uncaught by the health controller, and take the whole scrape (kernel families
 * included) down with a 500. And the copy is taken because a label bag can be a
 * live object with getters: validating what a getter returns and then letting
 * the renderer call it again is validating a different value from the one that
 * gets rendered.
 */
function readLabels(labels: Readonly<Record<string, unknown>>): Record<string, string> | null {
  if (typeof labels !== 'object') return null
  const out: Record<string, string> = {}
  for (const key of Object.keys(labels)) {
    // Prometheus reserves the `__` prefix for its own internals (`__name__` is
    // the metric name itself), so a satellite may not mint one.
    if (!LABEL_PATTERN.test(key) || key.startsWith('__')) return null
    const value = labels[key]
    if (typeof value !== 'string' || value.length > MAX_SATELLITE_LABEL_VALUE_LENGTH) return null
    out[key] = value
  }
  return out
}

/**
 * Validate one satellite's output. Everything rejected here is counted against
 * that satellite, never against another, and the surviving families are returned
 * in the order the collector produced them.
 */
function validate(
  satellite: string,
  produced: SatelliteMetricFamily[]
): CollectedSatelliteFamily[] {
  const out: CollectedSatelliteFamily[] = []
  const seen = new Set<string>()
  let sampleBudget = MAX_SATELLITE_METRIC_SAMPLES

  for (let index = 0; index < produced.length; index += 1) {
    const family = produced[index] as SatelliteMetricFamily
    if (out.length >= MAX_SATELLITE_METRIC_FAMILIES) {
      // Count every family this scrape will not carry, once each: the operator
      // needs the size of what is missing, not just that something is.
      countDrop(satellite, 'family_limit', produced.length - index)
      break
    }
    if (!family || typeof family.name !== 'string' || !NAME_PATTERN.test(family.name)) {
      countDrop(satellite, 'invalid_name')
      continue
    }
    if (!family.name.startsWith(`${satellite}_`)) {
      countDrop(satellite, 'unprefixed_name')
      continue
    }
    if (family.type !== 'counter' && family.type !== 'gauge') {
      countDrop(satellite, 'invalid_type')
      continue
    }
    if (seen.has(family.name)) {
      countDrop(satellite, 'duplicate_family')
      continue
    }

    const samples: SatelliteMetricSample[] = []
    let rejectedFamily = false
    // Array.isArray rather than `?? []`: a non-iterable `samples` (a number, a
    // string, an object) would make the for-of throw, for the same reason the
    // value read below is optional-chained.
    for (const sample of Array.isArray(family.samples) ? family.samples : []) {
      const labels = sample?.labels ?? {}
      if (Object.prototype.hasOwnProperty.call(labels, FORBIDDEN_SATELLITE_LABEL)) {
        // The whole family goes, not just the offending sample: a family that
        // sometimes carries a tenant label is a family whose cardinality is
        // decided by traffic, and half of it on a dashboard is worse than none.
        countDrop(satellite, 'tenant_label')
        rejectedFamily = true
        break
      }
      // `sample?.value`, not `sample.value`: a collector returning a hole in its
      // array would otherwise throw out of here. The isolation promise has to
      // hold against a malformed return, not only a thrown one.
      if (typeof sample?.value !== 'number' || !Number.isFinite(sample.value)) {
        countDrop(satellite, 'invalid_value')
        continue
      }
      const safeLabels = readLabels(labels)
      if (safeLabels === null) {
        countDrop(satellite, 'invalid_label')
        continue
      }
      if (sampleBudget <= 0) {
        countDrop(satellite, 'sample_limit')
        continue
      }
      sampleBudget -= 1
      samples.push({ labels: safeLabels, value: sample.value })
    }
    if (rejectedFamily) {
      // Give the family's samples their budget back. It was spent on data that is
      // not going into the scrape, and charging a satellite for a family it lost
      // would silently truncate the families that come after it.
      sampleBudget += samples.length
      continue
    }

    seen.add(family.name)
    out.push({
      satellite,
      name: family.name,
      type: family.type,
      help: typeof family.help === 'string' ? family.help : '',
      samples,
    })
  }

  return out
}
