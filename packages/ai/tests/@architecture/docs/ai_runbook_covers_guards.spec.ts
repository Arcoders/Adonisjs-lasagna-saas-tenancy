import { test } from '@japa/runner'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { AI_GUARD_REGISTRY } from '../../../src/isthmus/ai_guard_registry.js'
import { aiMetricFamilyNames } from '../../../src/isthmus/ai_metric_counters.js'

/**
 * The operations runbook has to stay tied to the guards it triages, in BOTH
 * directions.
 *
 * Forwards: a guard that trips at `high` or `critical` and has no runbook entry is
 * a page somebody opens mid-incident to find that the thing their alert just named
 * is not on it. That is the exact moment the page was written for, and the exact
 * moment nobody notices it rotted, because a guard is added months before it first
 * fires in anger.
 *
 * Backwards, and this is the direction that costs more: an entry naming a guard id
 * the registry no longer carries. A missing entry leaves an operator with nothing;
 * a dead id leaves them with a term they grep for across logs, dashboards and
 * source, find nowhere, and reasonably conclude the alert is misconfigured. The
 * severity annotation is held to the registry for the same reason: a guard that
 * reads `warn` on this page and trips as `critical` sends triage the wrong way,
 * which is worse than saying nothing about severity at all.
 *
 * Each entry also has to keep naming four concrete things, since an entry that
 * degrades to "investigate" passes a coverage check while helping nobody. So every
 * section is required to carry a guard row, a metric row and a doctor-check row,
 * and the names in those rows are validated against the code rather than merely
 * counted: metric families come from the Prometheus binding table and the `_METRIC`
 * constants, doctor check names from the `*_check.ts` factories.
 *
 * Every scan here carries a counter, because this repo has already shipped a docs
 * scan whose regex matched one pair in the whole corpus and read green for it. A
 * gate that cannot say how much it matched cannot say it matched anything.
 *
 * Files only (no Ignitor, no DB), so it belongs in the architectural tier.
 */

const PKG_ROOT = fileURLToPath(new URL('../../../', import.meta.url))
const REPO_ROOT = fileURLToPath(new URL('../../../../../', import.meta.url))
const RUNBOOK = join(REPO_ROOT, 'docs', 'guides', 'satellites', 'ai-runbook.md')
const SERVICES_DIR = join(PKG_ROOT, 'src', 'services')
const ISTHMUS_DIR = join(PKG_ROOT, 'src', 'isthmus')
const CONSTANTS = join(PKG_ROOT, 'src', 'constants.ts')

const read = (path: string) => readFileSync(path, 'utf8')

/**
 * Tripwire floors. They are not targets: each one sits well under the real number
 * and exists so a parser that silently stops matching fails loudly instead of
 * reporting an empty set as a clean bill of health.
 */
const MIN_SECTIONS = 12
const MIN_DOCTOR_CHECKS = 10
const MIN_DISTINCT_FAMILIES = 8

/** The guards an entry is mandatory for. Derived, never a written-down list. */
const MUST_APPEAR = AI_GUARD_REGISTRY.filter(
  (entry) => entry.severity === 'high' || entry.severity === 'critical'
).map((entry) => entry.id as string)

const REGISTERED = new Map<string, string>(
  AI_GUARD_REGISTRY.map((entry) => [entry.id as string, entry.severity as string])
)

/**
 * Every guard id mentioned anywhere on the page. The `+` matters: it means the
 * prose form `guard.ai_` (as in the event-subscription example, which matches on
 * that prefix) is not mistaken for a truncated id.
 */
function guardIdsOnPage(page: string): string[] {
  return [...new Set([...page.matchAll(/guard\.ai_[a-z0-9_]+/g)].map((m) => m[0]))].sort()
}

/** One `` `guard.x` (severity) `` annotation, which is how an entry's guard row is written. */
interface SeverityClaim {
  readonly id: string
  readonly severity: string
}

function severityClaims(page: string): SeverityClaim[] {
  return [...page.matchAll(/`(guard\.ai_[a-z0-9_]+)`\s*\((warn|high|critical)\)/g)].map((m) => ({
    id: m[1]!,
    severity: m[2]!,
  }))
}

/** One `### ` entry: its heading and the body up to the next heading of any level. */
interface Entry {
  readonly heading: string
  readonly body: string
}

function entries(page: string): Entry[] {
  const found: Entry[] = []
  let current: { heading: string; lines: string[] } | null = null
  for (const line of page.split('\n')) {
    const heading = /^### (.+)$/.exec(line)
    if (heading) {
      if (current) found.push({ heading: current.heading, body: current.lines.join('\n') })
      current = { heading: heading[1]!, lines: [] }
      continue
    }
    if (/^#{1,2} /.test(line) && current) {
      found.push({ heading: current.heading, body: current.lines.join('\n') })
      current = null
      continue
    }
    current?.lines.push(line)
  }
  if (current) found.push({ heading: current.heading, body: current.lines.join('\n') })
  return found
}

/** The cell of an entry's `| **Label** | ... |` row, or null when the row is absent. */
function labelledRow(body: string, label: string): string | null {
  const row = new RegExp(`^\\| \\*\\*${label}\\*\\* \\| (.+) \\|\\s*$`, 'm').exec(body)
  return row === null ? null : row[1]!
}

/** Backticked tokens in a table cell, with any Prometheus label selector stripped. */
function backticked(cell: string): string[] {
  return [...cell.matchAll(/`([^`]+)`/g)]
    .map((m) => m[1]!.replace(/\{.*$/, '').trim())
    .filter((token) => token.length > 0)
}

/**
 * Doctor check names, read from the factories that declare them. Derived so that
 * renaming a check turns a runbook reference red instead of leaving it pointing at
 * a `--check=` value the doctor no longer offers.
 */
function doctorCheckNames(): string[] {
  const names = new Set<string>()
  for (const file of readdirSync(SERVICES_DIR)) {
    if (!file.endsWith('_check.ts')) continue
    for (const match of read(join(SERVICES_DIR, file)).matchAll(/^\s*name: '(ai_[a-z_]+)',/gm)) {
      names.add(match[1]!)
    }
  }
  return [...names].sort()
}

/**
 * Every metric name this package can produce: the fleet Prometheus families plus
 * the per-tenant `_METRIC` constants. The runbook cites both, and it has to,
 * because two of the signals worth alerting on (`ai_memory_undecryptable`,
 * `ai_auto_purge_failures`) reach no family at all.
 */
function metricNames(): string[] {
  const names = new Set<string>(aiMetricFamilyNames())
  const sources = [read(CONSTANTS)]
  for (const file of readdirSync(SERVICES_DIR)) {
    if (file.endsWith('.ts')) sources.push(read(join(SERVICES_DIR, file)))
  }
  // The isthmus directory too, and it is not a tidiness fix. `ai_guard_rejections`
  // is declared there, and it is the ONLY thing an operator can alert on for a guard
  // classified `count-only`: those never broadcast an event, by design, so a runbook
  // entry for one has to name that counter or name nothing. Leaving this directory
  // out made the page unable to say the one true thing about them.
  for (const file of readdirSync(ISTHMUS_DIR)) {
    if (file.endsWith('.ts')) sources.push(read(join(ISTHMUS_DIR, file)))
  }
  for (const source of sources) {
    for (const match of source.matchAll(/_METRIC(?:S)?\s*(?::[^=]+)?=\s*'(ai_[a-z0-9_]+)'/g)) {
      names.add(match[1]!)
    }
  }
  return [...names].sort()
}

test.group('Docs integrity: the AI runbook covers the guards it triages', () => {
  test('every high or critical guard has a runbook entry', ({ assert }) => {
    const mentioned = new Set(guardIdsOnPage(read(RUNBOOK)))
    const missing = MUST_APPEAR.filter((id) => !mentioned.has(id))
    assert.deepEqual(
      missing,
      [],
      `These guards trip at high or critical severity and the runbook says nothing about them, ` +
        `so an operator whose alert names one arrives at a page that does not: ${missing.join(', ')}`
    )
  })

  test('no runbook reference names a guard the registry does not carry', ({ assert }) => {
    const dead = guardIdsOnPage(read(RUNBOOK)).filter((id) => !REGISTERED.has(id))
    assert.deepEqual(
      dead,
      [],
      `The runbook names guard ids that no longer exist. A dead id is worse than a missing ` +
        `entry: it is a term an operator greps for mid-incident and finds nowhere: ${dead.join(', ')}`
    )
  })

  test('each stated severity matches the registry', ({ assert }) => {
    const drifted = severityClaims(read(RUNBOOK))
      .filter((claim) => REGISTERED.get(claim.id) !== claim.severity)
      .map(
        (claim) =>
          `${claim.id} reads ${claim.severity}, the registry says ${REGISTERED.get(claim.id)}`
      )
    assert.deepEqual(
      drifted,
      [],
      `A severity on the runbook drifted from the registry, which sends triage the wrong ` +
        `way:\n${drifted.join('\n')}`
    )
  })

  test('the scan matched a real number of guard-to-entry pairs', ({ assert }) => {
    // The anti-inert counter. Without it, a regex that stopped matching would turn
    // all three tests above green while the page said nothing at all.
    const page = read(RUNBOOK)
    const claims = severityClaims(page)
    const annotated = new Set(claims.map((claim) => claim.id))

    assert.isAbove(MUST_APPEAR.length, 1, 'the registry produced no mandatory guards to check')
    assert.isAtLeast(
      claims.length,
      MUST_APPEAR.length,
      `the runbook annotates ${claims.length} guard/severity pairs but ${MUST_APPEAR.length} guards ` +
        `require an entry, so the parser is matching less than the page contains`
    )

    const unannotated = MUST_APPEAR.filter((id) => !annotated.has(id))
    assert.deepEqual(
      unannotated,
      [],
      `These guards are named on the page but never in an entry's guard row with a severity, ` +
        `so they have a mention rather than an entry: ${unannotated.join(', ')}`
    )
  })
})

test.group('Docs integrity: every AI runbook entry stays actionable', () => {
  const checks = doctorCheckNames()
  const metrics = metricNames()

  test('the parsers found the page and the vocabularies they validate against', ({ assert }) => {
    // Three tripwires, one per input. A section list, a check list or a metric list
    // that came back empty would make every assertion below vacuously true.
    assert.isAtLeast(entries(read(RUNBOOK)).length, MIN_SECTIONS, 'no runbook entries parsed')
    assert.isAtLeast(checks.length, MIN_DOCTOR_CHECKS, 'no doctor check names parsed from source')
    assert.isAtLeast(metrics.length, MIN_DISTINCT_FAMILIES, 'no metric names parsed from source')
  })

  test('every entry names its guards, its metrics and its doctor check', ({ assert }) => {
    const incomplete: string[] = []
    for (const entry of entries(read(RUNBOOK))) {
      const missing = (['Guards', 'Metrics', 'Doctor check'] as const).filter(
        (label) => labelledRow(entry.body, label) === null
      )
      if (missing.length > 0)
        incomplete.push(`"${entry.heading}" is missing: ${missing.join(', ')}`)
    }
    assert.deepEqual(
      incomplete,
      [],
      `An entry without all four of guard, metric, doctor check and action is a paragraph ` +
        `that says "investigate":\n${incomplete.join('\n')}`
    )
  })

  test('every doctor check an entry names is a check the doctor actually registers', ({
    assert,
  }) => {
    const known = new Set(checks)
    const wrong: string[] = []
    for (const entry of entries(read(RUNBOOK))) {
      const cell = labelledRow(entry.body, 'Doctor check')
      if (cell === null) continue // the completeness test above owns this case
      const named = backticked(cell)
      if (named.length === 0) wrong.push(`"${entry.heading}" names no check`)
      for (const name of named) {
        if (!known.has(name))
          wrong.push(`"${entry.heading}" names ${name}, which no factory declares`)
      }
    }
    assert.deepEqual(
      wrong,
      [],
      `A runbook entry points at a \`tenant:doctor --check=\` value that does not exist, so the ` +
        `one command in it fails:\n${wrong.join('\n')}`
    )
  })

  test('every metric an entry names is a metric this package emits', ({ assert }) => {
    const known = new Set(metrics)
    const cited = new Set<string>()
    const wrong: string[] = []
    for (const entry of entries(read(RUNBOOK))) {
      const cell = labelledRow(entry.body, 'Metrics')
      if (cell === null) continue
      // Only tokens shaped like a metric name are judged; a cell also carries label
      // selectors and prose, and holding those to the vocabulary would be noise.
      const named = backticked(cell).filter((token) => /^ai_[a-z0-9_]+$/.test(token))
      if (named.length === 0) wrong.push(`"${entry.heading}" names no metric`)
      for (const name of named) {
        if (known.has(name)) cited.add(name)
        else wrong.push(`"${entry.heading}" names ${name}, which this package never emits`)
      }
    }
    assert.deepEqual(
      wrong,
      [],
      `A runbook entry points at a metric that does not exist, so the dashboard it asks for ` +
        `cannot be built:\n${wrong.join('\n')}`
    )
    // The second half of the same guarantee: entries must not all collapse onto one
    // counter. `ai_guard_rejections_total` alone would satisfy the loop above while
    // making the page useless for anything except counting refusals.
    assert.isAtLeast(
      cited.size,
      MIN_DISTINCT_FAMILIES,
      `the entries cite only ${cited.size} distinct metrics, which means they are leaning on one ` +
        `counter rather than on the signal each incident actually shows up in`
    )
  })
})
