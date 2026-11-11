import { test } from '@japa/runner'
import { compileExtractSchema } from '../../../../src/extraction/extract_schema.js'
import { summarizeExtraction } from '../../../../src/extraction/extract_audit.js'

/**
 * Which declared fields the answer actually carried, under array nesting.
 *
 * This is the number `fieldsAnswered` on the audit row, and the `answered` flag every
 * derivation trace repeats. It is also the third place in this package to have
 * implemented "a dotted path with `[]` for array levels", and the third to get it
 * wrong the same way: one `[]` stripped from a name that carries one per level, so a
 * field under two arrays was looked up as a property literally named `tables[]`,
 * missed, and recorded as unanswered no matter what the model returned.
 *
 * The other two copies were unified by carrying the steps instead of re-parsing the
 * name. These cases exist so the third cannot drift back, and so the nesting depths
 * that were broken are the ones under test rather than the one depth that worked.
 */

/** One array level: the shape the old parser handled, kept as the anti-regression. */
const singleLevel = compileExtractSchema({
  name: 'invoice',
  schema: {
    type: 'object',
    properties: {
      lineItems: {
        type: 'array',
        items: { type: 'object', properties: { label: { type: 'string' } } },
      },
    },
  },
})

/** Two array levels: a table of rows of cells, which is an ordinary document shape. */
const twoLevels = compileExtractSchema({
  name: 'report',
  schema: {
    type: 'object',
    properties: {
      tables: {
        type: 'array',
        items: { type: 'array', items: { type: 'string' } },
      },
    },
  },
})

/** An object under two array levels, which is where the name and the walk diverged. */
const twoLevelsOfObjects = compileExtractSchema({
  name: 'ledger',
  schema: {
    type: 'object',
    properties: {
      pages: {
        type: 'array',
        items: {
          type: 'array',
          items: { type: 'object', properties: { amount: { type: 'string' } } },
        },
      },
    },
  },
})

function noteFor(notes: readonly { path: string; answered: boolean }[], path: string) {
  const note = notes.find((candidate) => candidate.path === path)
  if (note === undefined) throw new Error(`no note for ${path}; got ${notes.map((n) => n.path)}`)
  return note
}

test.group('behavior: what the audit row counts as answered, under array nesting', () => {
  test('one array level is answered when an element carries the field', ({ assert }) => {
    const notes = summarizeExtraction(singleLevel, { lineItems: [{ label: 'Nuit du 3 mars' }] })
    assert.isTrue(noteFor(notes, 'lineItems[].label').answered)
  })

  test('TWO array levels are answered, which is the case that was always false', ({ assert }) => {
    // The defect: `tables[][]` was split into a property named `tables[]` plus one
    // element step, so this read false for every possible answer.
    const notes = summarizeExtraction(twoLevels, { tables: [['A-1', 'A-2'], ['B-1']] })
    assert.isTrue(noteFor(notes, 'tables[][]').answered)
  })

  test('an object under two array levels is answered', ({ assert }) => {
    const notes = summarizeExtraction(twoLevelsOfObjects, {
      pages: [[{ amount: '19.99' }]],
    })
    assert.isTrue(noteFor(notes, 'pages[][].amount').answered)
  })

  test('the name still carries one bracket pair per level', ({ assert }) => {
    // The recorded vocabulary is the thing an operator queries on, so the fix had to
    // change the WALK and leave the names alone. If this ever reads `tables[]` the
    // audit history stops joining to itself.
    assert.deepEqual(
      summarizeExtraction(twoLevels, {}).map((note) => note.path),
      ['tables[][]']
    )
    assert.deepEqual(
      summarizeExtraction(twoLevelsOfObjects, {}).map((note) => note.path),
      ['pages[][].amount']
    )
  })

  test('nesting does not make everything answered either', ({ assert }) => {
    // ANTI-INERT. A walk that returned true whenever it ran out of steps would pass
    // every case above, so pin the other side at each depth: empty outer, empty inner,
    // and an element that carries nothing.
    assert.isFalse(noteFor(summarizeExtraction(twoLevels, { tables: [] }), 'tables[][]').answered)
    assert.isFalse(noteFor(summarizeExtraction(twoLevels, { tables: [[]] }), 'tables[][]').answered)
    assert.isFalse(
      noteFor(summarizeExtraction(twoLevelsOfObjects, { pages: [[{}]] }), 'pages[][].amount')
        .answered
    )
    assert.isFalse(
      noteFor(summarizeExtraction(twoLevelsOfObjects, {}), 'pages[][].amount').answered
    )
  })

  test('an array where an object is declared does not answer by accident', ({ assert }) => {
    // A model that returns the rows without the outer table would satisfy a walk that
    // treats "some array, somewhere" as a match.
    const notes = summarizeExtraction(twoLevelsOfObjects, { pages: [{ amount: '19.99' }] })
    assert.isFalse(noteFor(notes, 'pages[][].amount').answered)
  })
})
