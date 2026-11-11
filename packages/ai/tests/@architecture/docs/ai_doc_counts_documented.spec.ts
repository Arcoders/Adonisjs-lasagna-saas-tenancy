import { test } from '@japa/runner'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * Counts stated in prose must match the tables and the code they describe.
 *
 * This spec exists because the invariant table drifted for a whole item and no
 * gate noticed. `check-ai-invariant-14` shipped with its scan, its unit spec and
 * its enforcement, and the security page kept saying "twelve invariants" in three
 * places while listing twelve rows for a package that held fourteen. The count
 * was corrected by hand, which fixes that day and nothing else: the next
 * invariant would have drifted exactly the same way, because a number written in
 * a sentence has nothing holding it to the thing it counts.
 *
 * The same class had already bitten the vector count. `docs/guides/security.md`
 * said "18 threat vectors" long after the matrix was pinned at 22, and the matrix
 * spec could not see it: it checks its own array and the specs on disk, never the
 * pages that quote the number.
 *
 * So the rule here is one sentence: **anywhere in the docs, a number written next
 * to "invariants" or "vectors" in an AI context must equal what the AI security
 * page actually lists.** A mention counts as AI's when it is on an AI page or on a
 * line that names AI, which is what makes a hub page citing the satellite subject
 * to the same arithmetic as the satellite's own page.
 *
 * The other half is the direction that caused the original miss: a
 * `check-ai-invariant-N` scan with no row on the page is an invariant the build
 * enforces and the reader cannot find.
 *
 * Files only (no Ignitor, no DB), so it belongs in the architectural tier.
 */

const REPO_ROOT = fileURLToPath(new URL('../../../../../', import.meta.url))
const DOCS_ROOT = join(REPO_ROOT, 'docs')
const SCRIPTS_ROOT = join(REPO_ROOT, 'scripts')
const SECURITY_DOC = join(DOCS_ROOT, 'guides', 'satellites', 'ai-security.md')

const read = (path: string) => readFileSync(path, 'utf8')

/** Number words a technical page plausibly writes out. Digits are handled separately. */
const WORDS: Readonly<Record<string, number>> = {
  'zero': 0,
  'one': 1,
  'two': 2,
  'three': 3,
  'four': 4,
  'five': 5,
  'six': 6,
  'seven': 7,
  'eight': 8,
  'nine': 9,
  'ten': 10,
  'eleven': 11,
  'twelve': 12,
  'thirteen': 13,
  'fourteen': 14,
  'fifteen': 15,
  'sixteen': 16,
  'seventeen': 17,
  'eighteen': 18,
  'nineteen': 19,
  'twenty': 20,
  'twenty-one': 21,
  'twenty-two': 22,
  'twenty-three': 23,
  'twenty-four': 24,
  'twenty-five': 25,
  'thirty': 30,
}

/**
 * A count claim: a number (digits or a word), up to two adjectives, then the noun.
 * "the fourteen structural invariants" and "22 threat vectors" both match; "the
 * isolation invariants" does not, because there is no number to check.
 */
function countClaims(line: string, noun: 'invariants' | 'vectors'): number[] {
  const pattern = new RegExp(`\\b([\\w-]+)\\s+(?:[a-z-]+\\s+){0,2}${noun}\\b`, 'gi')
  const found: number[] = []
  for (const match of line.matchAll(pattern)) {
    const token = (match[1] ?? '').toLowerCase()
    if (/^\d+$/.test(token)) {
      found.push(Number(token))
      continue
    }
    const word = WORDS[token]
    if (word !== undefined) found.push(word)
  }
  return found
}

/** Every tracked markdown page under docs/, excluding the VitePress build output. */
function docPages(dir = DOCS_ROOT): string[] {
  const pages: string[] = []
  for (const entry of readdirSync(dir)) {
    if (entry === '.vitepress' || entry === 'node_modules') continue
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) pages.push(...docPages(full))
    else if (entry.endsWith('.md')) pages.push(full)
  }
  return pages
}

/**
 * Whether a mention on this line is about the AI satellite. Either the page is
 * one of its own, or the line names AI, which is how a hub page's one-line
 * summary of the satellite gets held to the satellite's numbers.
 */
function isAiContext(path: string, line: string): boolean {
  return path.replace(/\\/g, '/').includes('/satellites/ai') || /\bAI\b/.test(line)
}

/** Rows of the invariants table: `| **I13** | ... |`. */
function invariantRows(page: string): number[] {
  return [...page.matchAll(/^\| \*\*I(\d+)\*\* \|/gm)].map((m) => Number(m[1]))
}

/** Rows of the vector table: `| 8 | ... |`, between its heading and the next one. */
function vectorRows(page: string): number[] {
  const start = page.indexOf('## The threat model')
  const end = page.indexOf('\n## ', start + 1)
  const section = page.slice(start, end === -1 ? undefined : end)
  return [...section.matchAll(/^\| *(\d+) *\|/gm)].map((m) => Number(m[1]))
}

/** Invariant numbers that have a `check-ai-invariant-N.mjs` scan in scripts/. */
function scannedInvariants(): number[] {
  return readdirSync(SCRIPTS_ROOT)
    .map((name) => /^check-ai-invariant-(\d+)\.mjs$/.exec(name))
    .filter((match): match is RegExpExecArray => match !== null)
    .map((match) => Number(match[1]))
    .sort((a, b) => a - b)
}

test.group('Docs integrity: the AI invariant catalogue', () => {
  test('every invariant with a scan has a row on the security page', ({ assert }) => {
    // The direction that drifted: I14 shipped with a scan and no row, so the
    // build enforced a property no reader could find.
    const documented = new Set(invariantRows(read(SECURITY_DOC)))
    const undocumented = scannedInvariants().filter((n) => !documented.has(n))
    assert.deepEqual(
      undocumented,
      [],
      `These invariants are enforced by a check-ai-invariant scan but have no row in ` +
        `ai-security.md: ${undocumented.map((n) => `I${n}`).join(', ')}`
    )
  })

  test('each row points at its own scan, when it has one', ({ assert }) => {
    // A copy-pasted link is worse than a missing one: it sends a reader to a scan
    // that enforces something else and reads as corroboration.
    const page = read(SECURITY_DOC)
    const scanned = new Set(scannedInvariants())
    const wrong: string[] = []
    for (const line of page.split('\n')) {
      const row = /^\| \*\*I(\d+)\*\* \|/.exec(line)
      if (row === null) continue
      const number = Number(row[1])
      if (!scanned.has(number)) continue
      if (!line.includes(`check-ai-invariant-${number}`)) wrong.push(`I${number}`)
    }
    assert.deepEqual(wrong, [], `these rows do not link to their own scan: ${wrong.join(', ')}`)
  })

  test('the invariant rows are a contiguous set with no gaps or duplicates', ({ assert }) => {
    // Ids are append-only and cited from outside; a gap is either a retired
    // invariant that should still be listed as retired, or a row somebody dropped.
    const rows = invariantRows(read(SECURITY_DOC))
    assert.deepEqual(
      rows,
      Array.from({ length: rows.length }, (_, i) => i + 1),
      'the invariant table must list I1..In once each, in order'
    )
  })
})

test.group('Docs integrity: counts stated in prose', () => {
  const page = read(SECURITY_DOC)
  const expected = {
    invariants: invariantRows(page).length,
    vectors: vectorRows(page).length,
  }

  for (const noun of ['invariants', 'vectors'] as const) {
    test(`every stated ${noun} count matches the table`, ({ assert }) => {
      const wrong: string[] = []
      for (const path of docPages()) {
        const lines = read(path).split('\n')
        lines.forEach((line, index) => {
          if (!isAiContext(path, line)) return
          for (const claimed of countClaims(line, noun)) {
            if (claimed !== expected[noun]) {
              wrong.push(
                `${path.slice(REPO_ROOT.length).replace(/\\/g, '/')}:${index + 1} says ` +
                  `${claimed} ${noun}, the table lists ${expected[noun]}`
              )
            }
          }
        })
      }
      assert.deepEqual(
        wrong,
        [],
        `A count written in prose drifted from what the page actually lists. This is the ` +
          `failure that let "twelve invariants" survive two new invariants:\n${wrong.join('\n')}`
      )
    })
  }

  test('the counts are actually stated somewhere, so the check is not vacuous', ({ assert }) => {
    // Without this, deleting every sentence that states a count turns the gate
    // above green while making the page worse.
    let invariantMentions = 0
    let vectorMentions = 0
    for (const path of docPages()) {
      for (const line of read(path).split('\n')) {
        if (!isAiContext(path, line)) continue
        invariantMentions += countClaims(line, 'invariants').length
        vectorMentions += countClaims(line, 'vectors').length
      }
    }
    assert.isAbove(invariantMentions, 0, 'no page states the AI invariant count')
    assert.isAbove(vectorMentions, 0, 'no page states the AI threat-vector count')
  })
})
