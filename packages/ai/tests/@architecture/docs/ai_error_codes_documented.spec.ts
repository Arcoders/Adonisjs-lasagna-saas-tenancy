import { test } from '@japa/runner'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import AIException, { AI_ERROR_CODES } from '../../../src/exceptions/ai_exception.js'

/**
 * Every AI refusal has a published row, and the row says what the code says.
 *
 * The failure this closes is the one the whole failure table exists to prevent,
 * arriving a year late: a wave adds a code, nobody adds a row, and a caller hitting
 * it reads an undocumented string. The next person to touch that path has no
 * published status to honour, so they invent one, and an error nobody gave a code
 * becomes a 500 — which tells a client nothing about whether to retry, pay, fix the
 * request or call somebody.
 *
 * Correcting the page by hand would fix an afternoon. This walks the correspondence
 * in both directions and compares the numbers, so the page cannot drift from the
 * code, cannot outlive a code that was deleted, and cannot quietly disagree about a
 * status. `AI_ERROR_CODES` has three tables behind it (status, retryability, and the
 * runtime mirror in the exception spec); this makes the published page the fourth,
 * and the only one a caller ever reads.
 *
 * Files only (no Ignitor, no DB), so it belongs in the architectural tier.
 */

const REPO_ROOT = fileURLToPath(new URL('../../../../../', import.meta.url))
const EXCEPTIONS_DOC = REPO_ROOT + 'docs/reference/exceptions.md'
const AI_DOC = REPO_ROOT + 'docs/guides/satellites/ai.md'
const SECURITY_DOC = REPO_ROOT + 'docs/guides/satellites/ai-security.md'

/** One row of the published table: `| \`code\` | \`status\` | retry | why |`. */
interface PublishedRow {
  readonly code: string
  readonly status: number
  readonly retryable: boolean
}

const read = (path: string) => readFileSync(path, 'utf8')

/**
 * Parse the `## AI refusals` table. Bounded to that section so an unrelated table
 * elsewhere on the page cannot contribute rows, and so a section that gets renamed
 * away is an empty parse the sanity check below catches rather than a silent pass.
 */
function publishedRows(source: string): PublishedRow[] {
  const start = source.indexOf('## AI refusals')
  if (start === -1) return []
  const rest = source.slice(start)
  const end = rest.indexOf('\n## ', 1)
  const section = end === -1 ? rest : rest.slice(0, end)

  const rows: PublishedRow[] = []
  for (const line of section.split('\n')) {
    const match = /^\|\s*`(\w+)`\s*\|\s*`(\d{3})`\s*\|\s*(retryable|fatal)\s*\|/.exec(line)
    if (match) {
      rows.push({ code: match[1]!, status: Number(match[2]!), retryable: match[3] === 'retryable' })
    }
  }
  return rows
}

/** What the runtime actually answers for a code, read through the public accessors. */
function runtime(code: string) {
  const exception = new AIException(code as (typeof AI_ERROR_CODES)[number], 'probe')
  return { status: exception.httpStatus, retryable: exception.isRetryable() }
}

test.group('docs integrity: every AI refusal is published, with its real numbers', () => {
  test('the table parses, so the checks below are not running over nothing', ({ assert }) => {
    const rows = publishedRows(read(EXCEPTIONS_DOC))
    assert.isAbove(
      rows.length,
      30,
      'the AI refusals table did not parse; a renamed section or a reformatted table would ' +
        'otherwise make every assertion below pass over an empty list'
    )
  })

  test('every code has exactly one row', ({ assert }) => {
    const rows = publishedRows(read(EXCEPTIONS_DOC))
    const published = rows.map((row) => row.code)

    const missing = AI_ERROR_CODES.filter((code) => !published.includes(code))
    assert.deepEqual(
      missing,
      [],
      `These codes can reach a caller and are not in docs/reference/exceptions.md, so whoever ` +
        `receives one has nothing to look up: ${missing.join(', ')}`
    )

    const duplicated = published.filter((code, i) => published.indexOf(code) !== i)
    assert.deepEqual(duplicated, [], `published twice, so one copy will drift: ${duplicated}`)
  })

  test('no row outlives the code it documents', ({ assert }) => {
    // A stale row is its own drift: it documents a refusal that can no longer happen,
    // and it hides the day a NEW code of the same name means something else.
    const stale = publishedRows(read(EXCEPTIONS_DOC))
      .map((row) => row.code)
      .filter((code) => !AI_ERROR_CODES.includes(code as (typeof AI_ERROR_CODES)[number]))

    assert.deepEqual(stale, [], `documented but no longer thrown: ${stale.join(', ')}`)
  })

  test('every published status and retryability is the one the code carries', ({ assert }) => {
    const wrong = publishedRows(read(EXCEPTIONS_DOC))
      .filter((row) => AI_ERROR_CODES.includes(row.code as (typeof AI_ERROR_CODES)[number]))
      .filter((row) => {
        const actual = runtime(row.code)
        return actual.status !== row.status || actual.retryable !== row.retryable
      })
      .map((row) => {
        const actual = runtime(row.code)
        const say = (s: number, r: boolean) => `${s}/${r ? 'retryable' : 'fatal'}`
        return `${row.code}: page says ${say(row.status, row.retryable)}, code answers ${say(actual.status, actual.retryable)}`
      })

    assert.deepEqual(
      wrong,
      [],
      `The published table disagrees with the exception itself. A caller reading the page would ` +
        `handle the wrong status, or retry something that will never succeed: ${wrong.join('; ')}`
    )
  })

  test('a status written anywhere in the AI docs matches the code beside it', ({ assert }) => {
    // The second-copy problem. The guide tabulates a handful of these codes in the
    // sections that teach them, and prose says things like "refused with 402
    // cost_price_unknown". Each of those is a number that can rot on its own, which
    // is exactly how the invariant counts on the security page ended up four waves
    // stale, so every code written near a status is held to the same source of truth
    // as the table.
    //
    // Paired by POSITION rather than by one alternating regex, and that is not a
    // detail: the first version matched "any word, then a status", so on a line like
    // "refused with 402 `cost_price_unknown`" it paired "with" against 402, dropped
    // the pair as not-a-code, and consumed the status on the way past. It checked one
    // pair in the whole documentation set and passed. Hence the count below.
    const wrong: string[] = []
    let checked = 0

    for (const [label, path] of [
      ['ai.md', AI_DOC],
      ['ai-security.md', SECURITY_DOC],
      ['exceptions.md', EXCEPTIONS_DOC],
    ] as const) {
      read(path)
        .split('\n')
        .forEach((line, i) => {
          const statuses = [...line.matchAll(/\b([45]\d\d)\b/g)].map((m) => ({
            at: m.index!,
            value: Number(m[1]),
          }))
          if (statuses.length === 0) return

          for (const code of AI_ERROR_CODES) {
            // Whole word: `tool_denied` must not match inside `tool_denied_reason`.
            for (const found of line.matchAll(new RegExp(`\\b${code}\\b`, 'g'))) {
              // Nearest status on the line, and only when it is close enough to be
              // ABOUT this code. One table cell away is close; the far end of a
              // sentence explaining a different code is not.
              const nearest = statuses
                .map((status) => ({ ...status, gap: Math.abs(status.at - found.index!) }))
                .sort((a, b) => a.gap - b.gap)[0]!
              if (nearest.gap > code.length + 24) continue
              checked += 1
              const actual = runtime(code).status
              if (actual !== nearest.value) {
                wrong.push(
                  `${label}:${i + 1}: "${code}" is written beside ${nearest.value}, but it is ${actual}`
                )
              }
            }
          }
        })
    }

    assert.isAbove(
      checked,
      10,
      'this scan found almost nothing to check, which means it is measuring its own regex ' +
        'rather than the documentation. Widen it before trusting the green.'
    )
    assert.deepEqual(
      wrong,
      [],
      `A status written next to a code has to be that code's status, wherever it is written. ` +
        `Otherwise the page a reader happens to open decides what they believe: ${wrong.join('; ')}`
    )
  })
})
