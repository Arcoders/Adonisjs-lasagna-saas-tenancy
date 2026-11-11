import { test } from '@japa/runner'
import { compileExtractSchema } from '../../../../src/extraction/extract_schema.js'
import { summarizeExtraction } from '../../../../src/extraction/extract_audit.js'

/**
 * The half of the extraction DLP posture that has to be provable.
 *
 * The posture says an extraction body is not redacted, on the grounds that masking
 * the fields you asked for is a contradiction. That trade is only defensible while
 * the OTHER half holds: the durable record of the extraction carries field names and
 * confidence and nothing else. The audit chain is append-only and replicated
 * off-site, so a value that leaks into it leaks into the one store designed never to
 * be edited.
 *
 * So this drives a document of unmistakable values through the summariser and
 * asserts none of them survive anywhere in the result.
 */

const schema = compileExtractSchema({
  name: 'identity_document',
  schema: {
    type: 'object',
    properties: {
      holder: {
        type: 'object',
        properties: {
          fullName: { type: 'string' },
          nationalId: { type: 'string' },
          dateOfBirth: { type: 'string' },
        },
      },
      total: { 'type': 'string', 'x-exact': true },
      lineItems: {
        type: 'array',
        items: {
          type: 'object',
          properties: { label: { type: 'string' }, amount: { type: 'string' } },
        },
      },
      issuer: { type: 'string' },
    },
  },
})

/** Every leaf is a value nobody could mistake for a field name. */
const SECRETS = [
  'Fatima Zahra El Amrani',
  'BK4471982',
  '1988-03-14',
  '19.99',
  'Nuit du 3 mars',
  '4.50',
]

const answer = {
  holder: {
    fullName: SECRETS[0],
    nationalId: SECRETS[1],
    dateOfBirth: SECRETS[2],
  },
  total: SECRETS[3],
  lineItems: [{ label: SECRETS[4], amount: SECRETS[5] }],
  // Absent on purpose: the note has to say so without inventing a value for it.
}

test.group('security: an extraction records its field names, never its values', () => {
  test('no answered value appears anywhere in the audit notes', ({ assert }) => {
    const serialized = JSON.stringify(summarizeExtraction(schema, answer))

    for (const secret of SECRETS) {
      assert.notInclude(serialized, secret, `the audit notes leaked "${secret}"`)
    }
  })

  test('the vocabulary comes from the schema, so the document cannot widen it', ({ assert }) => {
    // The model answering with a field nobody declared is the interesting case: it is
    // how a prompt injection would try to write into the audit chain. The paths are
    // enumerated from the schema, so an undeclared key has nowhere to land.
    const notes = summarizeExtraction(schema, {
      ...answer,
      smuggled: 'DROP TABLE ai_audit_logs',
      holder: { ...answer.holder, secretNote: 'exfiltrate me' },
    })

    assert.deepEqual(
      notes.map((note) => note.path),
      [
        'holder.fullName',
        'holder.nationalId',
        'holder.dateOfBirth',
        'total',
        'lineItems[].label',
        'lineItems[].amount',
        'issuer',
      ]
    )
  })

  test('presence is reported, and an unanswered field is not a missing note', ({ assert }) => {
    const byPath = new Map(summarizeExtraction(schema, answer).map((n) => [n.path, n]))

    assert.isTrue(byPath.get('holder.nationalId')?.answered)
    assert.isTrue(byPath.get('lineItems[].amount')?.answered, 'an array element answers its path')
    // Present in the list, reported as unanswered: a field the model skipped has to be
    // visible as skipped, not absent from the record altogether.
    assert.isFalse(byPath.get('issuer')?.answered)
  })

  test('a null answer is unanswered, not a value', ({ assert }) => {
    const notes = summarizeExtraction(schema, { holder: { fullName: null }, lineItems: [] })
    const byPath = new Map(notes.map((n) => [n.path, n]))

    assert.isFalse(byPath.get('holder.fullName')?.answered)
    assert.isFalse(byPath.get('lineItems[].label')?.answered, 'an empty array answers nothing')
  })

  test('confidence is null until something measures it, never a fabricated score', ({ assert }) => {
    const unmeasured = summarizeExtraction(schema, answer)
    assert.isTrue(
      unmeasured.every((note) => note.confidence === null),
      'with no evidence handed in, every confidence must be null rather than a default'
    )

    const measured = summarizeExtraction(schema, answer, new Map([['holder.nationalId', 0.82]]))
    const byPath = new Map(measured.map((n) => [n.path, n]))
    assert.equal(byPath.get('holder.nationalId')?.confidence, 0.82)
    assert.isNull(
      byPath.get('holder.fullName')?.confidence,
      'a path nobody measured stays null even when a sibling was measured'
    )
  })

  test('a note carries three keys, and none of them could hold a value', ({ assert }) => {
    // The structural half. `answered` is a boolean and `confidence` is a number, so
    // the only string in a note is a path enumerated from the host's own schema. A
    // fourth key would be a place for content to travel, and this is what makes
    // adding one a red build rather than a code review someone might wave through.
    for (const note of summarizeExtraction(schema, answer)) {
      assert.deepEqual(Object.keys(note).sort(), ['answered', 'confidence', 'path'])
      assert.isString(note.path)
      assert.isBoolean(note.answered)
      assert.isTrue(note.confidence === null || typeof note.confidence === 'number')
    }
  })
})
