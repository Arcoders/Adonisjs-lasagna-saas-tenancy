import { test } from '@japa/runner'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  aiBoundFamilyNames,
  aiMetricFamilyHelp,
  aiMetricFamilyNames,
} from '../../../src/isthmus/ai_metric_counters.js'

/**
 * The Prometheus family table on the security page has to say what the package
 * actually exports, in both directions.
 *
 * This guard is written because the table had silently fallen behind. Two families
 * shipped with no row (`ai_ingestion_total` and `ai_audit_replication_lag_seq`) and
 * nothing anywhere noticed, because the only metrics-aware docs spec in the package
 * checks the opposite direction: that a name the runbook CITES is real. Nothing asked
 * whether a name the code EXPORTS is written down.
 *
 * Which is the direction that costs somebody an afternoon. An operator reads the
 * table, builds a dashboard from it, and never learns that the signal they wanted has
 * been on the scrape endpoint the whole time under a name the page does not carry.
 * The reverse mistake, a row for a family nobody exports, is the cheaper one and is
 * checked here too, because a dashboard built on it is empty forever and reads as an outage.
 */

const HERE = dirname(fileURLToPath(import.meta.url))
const PAGE = join(HERE, '../../../../../docs/guides/satellites/ai-security.md')

/**
 * The family names in the `### Prometheus families` table, read from the first column.
 *
 * Scoped to that one table rather than the whole page on purpose: the page names
 * families in prose too, and a prose mention is not a row an operator can read labels
 * off. Anchoring on the heading also means the guard fails loudly if somebody renames
 * the section, instead of quietly matching nothing and passing.
 */
function documentedFamilies(markdown: string): string[] {
  const start = markdown.indexOf('### Prometheus families')
  if (start === -1) return []
  const section = markdown.slice(start, nextHeadingAfter(markdown, start))
  const names: string[] = []
  for (const line of section.split('\n')) {
    const match = /^\|\s*`(ai_[a-z0-9_]+)`\s*\|/.exec(line.trim())
    if (match) names.push(match[1]!)
  }
  return names.sort()
}

function nextHeadingAfter(markdown: string, from: number): number {
  const at = markdown.indexOf('\n## ', from + 1)
  const sub = markdown.indexOf('\n### ', from + 1)
  const candidates = [at, sub].filter((index) => index !== -1)
  return candidates.length > 0 ? Math.min(...candidates) : markdown.length
}

test.group('Docs integrity: the AI Prometheus families are documented', () => {
  test('every family the package can export has a row', ({ assert }) => {
    const documented = new Set(documentedFamilies(readFileSync(PAGE, 'utf8')))
    const missing = aiMetricFamilyNames().filter((name) => !documented.has(name))
    assert.deepEqual(
      missing,
      [],
      `These families reach the scrape endpoint and the security page does not list them, so ` +
        `an operator building a dashboard from that table cannot know they exist: ${missing.join(', ')}`
    )
  })

  test('no row names a family the package never exports', ({ assert }) => {
    const exported = new Set(aiMetricFamilyNames())
    const dead = documentedFamilies(readFileSync(PAGE, 'utf8')).filter(
      (name) => !exported.has(name)
    )
    assert.deepEqual(
      dead,
      [],
      `The table lists families nothing produces. A panel built on one of these is empty ` +
        `forever and reads as an outage: ${dead.join(', ')}`
    )
  })

  test('the table is actually being read', ({ assert }) => {
    // Anti-inert. Both checks above are satisfied by an empty set on either side, so a
    // renamed heading or a reshaped table would turn this whole file green while
    // measuring nothing at all.
    const documented = documentedFamilies(readFileSync(PAGE, 'utf8'))
    assert.isAbove(documented.length, 15, 'the Prometheus families table was not found or is empty')
    assert.include(documented, 'ai_requests_total')
  })

  test('a family the bindings can produce cannot hide from the page', ({ assert }) => {
    // The two checks above compare the page against `aiMetricFamilyNames()`, which is
    // the HELP table's keys. A family bound with no help entry is absent from that
    // list, so it would pass both while being exported on every scrape with a bare
    // HELP line and no row anywhere. This is the direction that closes.
    const documented = new Set(documentedFamilies(readFileSync(PAGE, 'utf8')))
    const invisible = aiBoundFamilyNames().filter(
      (name) => aiMetricFamilyHelp(name).trim().length === 0 || !documented.has(name)
    )
    assert.deepEqual(
      invisible,
      [],
      `these families are bound and are either unhelped or undocumented: ${invisible.join(', ')}`
    )
  })
})
