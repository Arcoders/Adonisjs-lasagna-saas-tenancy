import { test } from '@japa/runner'
import { readFileSync } from 'node:fs'
import { AI_PRESETS } from '../../../src/config/constants.js'

const GUIDE = new URL('../../../../../docs/guides/satellites/ai.md', import.meta.url)
const REFERENCE = new URL('../../../../../docs/reference/configuration.md', import.meta.url)

const BACKSLASH = String.fromCharCode(92)
const SENTINEL = String.fromCharCode(0)

/** Split a GFM row into its cells. A pipe preceded by a backslash is content. */
function cells(row: string): string[] {
  let inner = row.trim()
  if (inner.startsWith('|')) inner = inner.slice(1)
  if (inner.endsWith('|')) inner = inner.slice(0, -1)
  return inner
    .split(BACKSLASH + '|')
    .join(SENTINEL)
    .split('|')
    .map((cell) =>
      cell
        .split(SENTINEL)
        .join(BACKSLASH + '|')
        .trim()
    )
}

function isDelimiter(row: string): boolean {
  const trimmed = row.trim()
  if (!trimmed.startsWith('|') || !trimmed.endsWith('|')) return false
  for (const character of trimmed) if (!' |-:'.includes(character)) return false
  return trimmed.includes('-')
}

function lines(url: URL): string[] {
  return readFileSync(url, 'utf8')
    .split('\n')
    .map((line) => line.replace(/\r$/, ''))
}

/** The guide's preset table, as header cells plus data rows. */
function presetTable(): { header: string[]; rows: string[][] } {
  const text = lines(GUIDE)
  for (let index = 1; index < text.length; index++) {
    if (!isDelimiter(text[index] ?? '')) continue
    const header = cells(text[index - 1] ?? '')
    if (header[0] !== 'Field') continue
    const rows: string[][] = []
    for (let cursor = index + 1; cursor < text.length; cursor++) {
      const row = text[cursor] ?? ''
      if (!row.trim().startsWith('|')) break
      rows.push(cells(row))
    }
    return { header, rows }
  }
  throw new Error('no preset table (a header row starting with "Field") in the AI guide')
}

/** How a primitive cell value is written in these tables. */
function published(value: unknown): string {
  return typeof value === 'string' ? `\`'${value}'\`` : `\`${String(value)}\``
}

/**
 * A preset you cannot read is magic, so the published table has to keep up with the
 * table in the code, cell for cell.
 *
 * Reading the whole ROW is not enough and that is the point of the parsing here. A
 * row carries the default alongside the preset's value, so "the line mentions
 * `'open'`" is satisfied by the Default column while the `hardened` column says
 * something else entirely. The check has to land on the cell under the preset's own
 * heading, or a maintainer can flip a cell, update the golden, regenerate the api
 * report, and go green with the guide still printing the old value.
 *
 * Declared split of work: values that are ARRAYS are checked for their field being
 * named, not for their contents, because the guide says "all five built-ins" rather
 * than listing them; `ai_preset_table_is_frozen.spec.ts` holds every value, arrays
 * included, against a committed golden. The count of exempted cells is asserted
 * below so the exemption cannot quietly grow to cover everything.
 */
test.group('docs | the published preset table keeps up with the code', () => {
  test('every preset name is a column of the guide table', ({ assert }) => {
    const { header } = presetTable()
    const missing = Object.keys(AI_PRESETS).filter((name) => !header.includes(`\`${name}\``))
    assert.deepEqual(missing, [], `preset names with no column in the guide: ${missing}`)
  })

  test('every field a preset writes has a row', ({ assert }) => {
    const { rows } = presetTable()
    const documented = new Set(rows.map((row) => row[0]))
    const missing: string[] = []
    for (const blocks of Object.values(AI_PRESETS)) {
      for (const [block, cellsOfBlock] of Object.entries(blocks)) {
        for (const field of Object.keys(cellsOfBlock)) {
          if (!documented.has(`\`${block}.${field}\``)) missing.push(`${block}.${field}`)
        }
      }
    }
    assert.deepEqual(missing, [], `fields a preset sets but the guide never names: ${missing}`)
  })

  test('every primitive cell is published with the value the code actually sets', ({ assert }) => {
    const { header, rows } = presetTable()
    const wrong: string[] = []
    let checked = 0
    let exempt = 0
    for (const [name, blocks] of Object.entries(AI_PRESETS)) {
      const column = header.indexOf(`\`${name}\``)
      if (column < 0) continue
      for (const [block, cellsOfBlock] of Object.entries(blocks)) {
        for (const [field, value] of Object.entries(cellsOfBlock)) {
          if (typeof value === 'object' && value !== null) {
            exempt++
            continue
          }
          const row = rows.find((candidate) => candidate[0] === `\`${block}.${field}\``)
          const printed = row?.[column]
          checked++
          if (printed !== published(value)) {
            wrong.push(
              `${name}.${block}.${field}: guide says ${printed}, code sets ${published(value)}`
            )
          }
        }
      }
    }
    assert.deepEqual(wrong, [], wrong.join('; '))
    assert.isAbove(checked, 0, 'no primitive cell was compared, so this guard proved nothing')
    assert.isBelow(
      exempt,
      checked,
      'more cells are exempt than checked; the exemption has eaten the guard'
    )
  })

  test('the ai.preset row renders as a row rather than being swallowed', ({ assert }) => {
    // An unescaped pipe inside a cell makes GFM read the row as having more cells
    // than the header, and it DISCARDS the excess ones. That is not cosmetic: the
    // description is the last column, so the whole meaning of the option vanishes
    // from the published page while the source still reads correctly, which is why
    // a check for the raw text passes over it.
    const text = lines(REFERENCE)
    const row = text.findIndex((line) => line.includes('`ai.preset`'))
    assert.isAbove(row, 0, 'ai.preset has no row in the config reference')
    let header = -1
    for (let index = row; index > 0; index--) {
      if (isDelimiter(text[index] ?? '')) {
        header = cells(text[index - 1] ?? '').length
        break
      }
    }
    assert.isAbove(header, 0, 'the ai.preset row is not inside a table')
    assert.equal(
      cells(text[row] ?? '').length,
      header,
      'the ai.preset row has a different cell count from its header, so the renderer drops the overflow'
    )
  })

  test('the comparison ran over a real table', ({ assert }) => {
    const { rows } = presetTable()
    assert.isAbove(rows.length, 0)
    assert.isAbove(Object.keys(AI_PRESETS).length, 1)
  })
})
