/**
 * Every markdown table row in `docs/` must have the same cell count as its header.
 *
 * GFM does not warn about a mismatch, it TRUNCATES: a row with one cell too many
 * silently loses the extra one, and since the last column of a reference table is
 * almost always the description, what disappears from the published page is the
 * meaning of the option. The source file still reads correctly, so review does not
 * catch it and neither does any check that greps the raw text.
 *
 * The usual cause is a pipe inside a code span, which is how a union type is written:
 * `'a' | 'b'` needs its pipe escaped as `\|` or the row breaks. Twenty-three rows in
 * the configuration reference already escape it, which is the invariant this makes
 * explicit rather than one it invents.
 */
import { readFileSync, globSync } from 'node:fs'

const BACKSLASH = String.fromCharCode(92)
const SENTINEL = String.fromCharCode(0)

/** GFM cell count for one row. A pipe preceded by a backslash is content, not a separator. */
function countCells(row) {
  let inner = row.trim()
  if (inner.startsWith('|')) inner = inner.slice(1)
  if (inner.endsWith('|')) inner = inner.slice(0, -1)
  return inner
    .split(BACKSLASH + '|')
    .join(SENTINEL)
    .split('|').length
}

/** The `|---|---|` line that turns the row above it into a header. */
function isDelimiter(row) {
  const trimmed = row.trim()
  if (!trimmed.startsWith('|') || !trimmed.endsWith('|')) return false
  for (const character of trimmed) if (!' |-:'.includes(character)) return false
  return trimmed.includes('-')
}

const files = globSync('docs/**/*.md')
const offenders = []
let tables = 0
let rows = 0

for (const file of files) {
  const lines = readFileSync(file, 'utf8')
    .split('\n')
    .map((line) => line.replace(/\r$/, ''))
  let header = null
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]
    if (!line.trim().startsWith('|')) {
      header = null
      continue
    }
    if (isDelimiter(line)) {
      header = countCells(lines[index - 1] ?? '')
      tables++
      continue
    }
    if (header === null) continue
    rows++
    const found = countCells(line)
    if (found !== header) {
      offenders.push(`${file}:${index + 1} has ${found} cells under a ${header}-cell header`)
    }
  }
}

if (files.length === 0 || tables === 0) {
  console.error('check-docs-tables: FAILED — found no tables at all, so this guard proved nothing.')
  process.exit(1)
}

if (offenders.length > 0) {
  console.error('check-docs-tables: FAILED')
  for (const offender of offenders) console.error(`  ${offender}`)
  console.error(
    '\n  A row with more cells than its header loses the extra ones when rendered, and the\n' +
      '  last column is usually the description. The usual cause is an unescaped pipe inside\n' +
      '  a code span; write it as ' +
      BACKSLASH +
      '| there.'
  )
  process.exit(1)
}

console.log(
  `check-docs-tables: OK (${rows} data row(s) across ${tables} table(s) in ${files.length} doc page(s), every row matches its header).`
)
