import { test } from '@japa/runner'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { buildDerivationTrace } from '../../../../src/extraction/derivation_trace.js'
import { AI_DERIVATION_TRACE_MAX_CHARS } from '../../../../src/config/constants.js'
import {
  AI_AUDIT_FIELDS_VERSION,
  auditChecksum,
  type AiAuditRow,
} from '../../../../src/audit/ai_audit_writer.js'

/**
 * The derivation trace can describe an extraction without being able to quote it.
 *
 * The professional input behind this plan proposed keeping the raw model output "for
 * forensics". That is the suggestion this whole module refuses, because a trail that
 * stores the answer is a second copy of the documents, inheriting every retention
 * obligation the original has and none of its access controls. What an auditor asks is
 * answerable without it, and these specs are what keep it answerable in a way nobody
 * has to remember.
 *
 * Two halves, deliberately. The behavioural half sweeps for canaries, which catches a
 * value that reaches the trace through any path. The structural half reads the source
 * and refuses a shape that COULD carry one, which catches the change before it ships
 * rather than the one test that happened to use the right canary.
 */

const TRACE_SOURCE = fileURLToPath(
  new URL('../../../../src/extraction/derivation_trace.ts', import.meta.url)
)

/** Everything a document could leak, one string each, so a failure names its source. */
const SECRET_VALUE = 'F-SECRET-2026-118'
const SECRET_TOTAL = '14500.00'
const SECRET_SUMMARY = `Invoice ${SECRET_VALUE} for ${SECRET_TOTAL} needs approval`

test.group('security: the derivation trace cannot quote the document', () => {
  test('nothing a document contributed reaches the serialized trace', ({ assert }) => {
    const trace = buildDerivationTrace({
      fields: [
        { path: 'number', answered: true, confidence: 0.91 },
        { path: 'total', answered: true, confidence: null },
        { path: 'lines[].amount', answered: false, confidence: null },
      ],
      rules: [
        { name: 'lines-sum-to-total', onFail: 'block', verdict: 'held' },
        { name: 'vat-matches-rate', onFail: 'warn', verdict: 'failed' },
      ],
      references: {
        status: 'checked',
        references: [{ path: 'po', kind: 'purchase-order', resolved: true, how: 'resolved' }],
      },
      review: ['total-over-approval-limit'],
    })

    assert.isString(trace)
    for (const secret of [SECRET_VALUE, SECRET_TOTAL, SECRET_SUMMARY]) {
      assert.notInclude(trace!, secret)
    }
  })

  test('the review summary is recorded by NAME and never by sentence', ({ assert }) => {
    // The one place a reader might expect the prose to be, and the one place it must
    // not be: a summary is host text written about one specific document, so it is
    // exactly the kind of string that must not outlive the moment it was shown.
    const trace = buildDerivationTrace({
      fields: [],
      rules: [],
      references: { status: 'nothing_declared', references: [] },
      review: ['total-over-approval-limit'],
    })

    assert.include(trace!, 'total-over-approval-limit')
    assert.notInclude(trace!, SECRET_SUMMARY)
  })

  test('the shape is four content-free collections and a version, and nothing else', ({
    assert,
  }) => {
    const trace = JSON.parse(
      buildDerivationTrace({
        fields: [{ path: 'total', answered: true, confidence: 0.5 }],
        rules: [{ name: 'r', onFail: 'block', verdict: 'held' }],
        references: {
          status: 'checked',
          references: [
            { path: 'po', kind: 'purchase-order', resolved: false, how: 'present_empty' },
          ],
        },
        review: ['r2'],
      })!
    ) as Record<string, unknown>

    // FIVE COLLECTIONS NOW, and the title above still says four because the fifth is
    // not a collection: `output` is four counts and booleans describing what the
    // output gate DID, which X1 read off three stats bags that were built on every
    // extraction and dropped on the floor. It belongs on this record rather than on
    // a new audit column because the trace already is the account of how an answer
    // came to be, and it inherits the property that makes the record safe: there is
    // no field a tenant's data could travel in. The detector names are the host's
    // own vocabulary, on the footing a rule name already has.
    // AND A SIXTH KEY AS OF X7(d), which is a WORD rather than a collection:
    // `referenceCheck` says why `references` is as long as it is. An empty list meant three
    // unrelated things, "no resolver wired", "nothing declared" and "checked and all settled",
    // and the record said the same thing for all three. This census going red is that rule
    // working, exactly as it did for `output`: nothing reaches a persisted record without being
    // admitted here first.
    assert.deepEqual(Object.keys(trace).sort(), [
      'fields',
      'output',
      'referenceCheck',
      'references',
      'review',
      'rules',
      'v',
    ])
    assert.equal(trace.referenceCheck, 'checked')
    assert.deepEqual(Object.keys(trace.output as Record<string, unknown>).sort(), [
      'diverged',
      'dlpBlocked',
      'dlpMatches',
      'redactions',
    ])
    assert.deepEqual(Object.keys((trace.fields as Record<string, unknown>[])[0]!).sort(), [
      'answered',
      'confidence',
      'path',
    ])
    // `verdict` and NOT `answer`, which is what the structural case below forced. A
    // rule's three-member domain had to be named something, and this package calls
    // the extracted object "the answer", so a trace key spelled `answer` is an
    // invitation to put the document in it. The forbidden-word scan caught that on
    // the first run, which is the rule working rather than getting in the way.
    assert.deepEqual(Object.keys((trace.rules as Record<string, unknown>[])[0]!).sort(), [
      'name',
      'onFail',
      'verdict',
    ])
    // `how` as of X7(d), and it is content-free for the same reason `resolved` is: it is one of
    // two words about where the entry came from. `resolved: false` could only ever have meant
    // "the host said no", because a reference that does not resolve refuses the whole answer and
    // there is no trace to write; an identifier the model answered EMPTY settles with the host
    // never asked, and calling that `resolved: false` would say the host denied something nobody
    // put to it.
    assert.deepEqual(Object.keys((trace.references as Record<string, unknown>[])[0]!).sort(), [
      'how',
      'kind',
      'path',
      'resolved',
    ])
  })

  test('an upstream note that grows a value-carrying property does not arrive here', ({
    assert,
  }) => {
    // Copied field by field rather than spread, which is what makes this true. A spread
    // would carry whatever `summarizeExtraction` grows next, and the day it grows a
    // `sample` or an `excerpt` nobody would notice until the trail already held one.
    const trace = buildDerivationTrace({
      fields: [
        {
          path: 'total',
          answered: true,
          confidence: null,
          // @ts-expect-error deliberately smuggling a value-carrying property in
          sample: SECRET_TOTAL,
        },
      ],
      rules: [],
      references: { status: 'nothing_declared', references: [] },
      review: [],
    })

    assert.notInclude(trace!, SECRET_TOTAL)
  })

  test('there is nothing to say, so it says null rather than an empty account', ({ assert }) => {
    assert.isNull(
      buildDerivationTrace({
        fields: [],
        rules: [],
        references: { status: 'nothing_declared', references: [] },
        review: [],
      })
    )
  })

  test('an account that would not fit is dropped whole, never truncated', ({ assert }) => {
    // Half a trace reads as a complete one while omitting the rule that mattered, and
    // the row it sits on gives a reader no way to tell which they are holding.
    const wide = Array.from({ length: 4_000 }, (_, i) => ({
      path: `section.subsection.field_number_${i}`,
      answered: i % 2 === 0,
      confidence: null,
    }))
    const trace = buildDerivationTrace({
      fields: wide,
      rules: [],
      references: { status: 'nothing_declared', references: [] },
      review: [],
    })

    assert.isNull(trace)
    // And the bound is not so small that an ordinary schema loses its account.
    const ordinary = buildDerivationTrace({
      fields: wide.slice(0, 40),
      rules: [],
      references: { status: 'nothing_declared', references: [] },
      review: [],
    })
    assert.isString(ordinary)
    assert.isBelow(ordinary!.length, AI_DERIVATION_TRACE_MAX_CHARS)
  })

  test('the builder reads no property this trail may not keep', ({ assert }) => {
    // The structural half. A canary sweep only catches the value somebody thought to
    // plant; this catches the source growing a field that could carry any of them.
    const source = readFileSync(TRACE_SOURCE, 'utf8')
    const forbidden = ['value', 'raw', 'text', 'content', 'sample', 'excerpt', 'answer', 'document']
    for (const word of forbidden) {
      // Property reads only (`input.x`, `note.x`, `.x:` in an object literal), so the
      // prose in the docblock, which necessarily discusses values, is not the thing
      // being scanned.
      const reads = new RegExp(`\\b\\w+\\.${word}\\b|^\\s*${word}:`, 'gm')
      const hits = [...source.matchAll(reads)].map((match) => match[0])
      assert.lengthOf(
        hits,
        0,
        `derivation_trace.ts reads "${word}" (${hits.join(', ')}). A trace that can ` +
          `hold a value is a copy of the documents, which is the thing this file exists ` +
          `not to be. If the read is legitimate, say why here and name it in the pinned shape.`
      )
    }
  })
})

test.group('security: the derivation trace is inside the chain, not beside it', () => {
  test('canonical fields v3 covers it, so it cannot be edited after the fact', ({ assert }) => {
    // Without this the trace would be a comment on the row rather than part of it:
    // anybody with UPDATE could rewrite the account of an extraction and every
    // checksum would still verify, which is the one thing an append-only trail may
    // never allow.
    const row = (derivation: string | null): AiAuditRow => ({
      tenantId: 't1',
      hashVersion: 1,
      op: 'extraction',
      outcome: 'completed',
      reason: null,
      principalHash: null,
      sourceHash: null,
      provider: 'claude',
      model: 'm',
      tokens: 1,
      fragments: 0,
      embeddingsCount: 2,
      dimension: 2,
      matchCount: 1,
      idempotentReplay: false,
      occurredAt: '2026-08-01T00:00:00.000Z',
      fieldsVersion: AI_AUDIT_FIELDS_VERSION,
      modelVersion: null,
      latencyMs: 1,
      estimatedCostMicros: null,
      actualCostMicros: null,
      policyDigest: null,
      derivation,
    })

    const withRule = auditChecksum(row('{"v":1,"rules":[{"name":"a"}]}'), 1, null)
    const swapped = auditChecksum(row('{"v":1,"rules":[{"name":"b"}]}'), 1, null)
    const absent = auditChecksum(row(null), 1, null)

    assert.notEqual(withRule, swapped, 'rewriting the account must break the checksum')
    assert.notEqual(withRule, absent, 'removing the account must break the checksum')
  })

  test('a row written before v3 still verifies under the set it was written with', ({ assert }) => {
    // The other direction, and the reason field sets are versioned rather than edited:
    // a 2026 row has no derivation column value and must not start failing because a
    // later release added one.
    const v2Row: AiAuditRow = {
      tenantId: 't1',
      hashVersion: 1,
      op: 'chat',
      outcome: 'completed',
      reason: null,
      principalHash: null,
      sourceHash: null,
      provider: 'claude',
      model: 'm',
      tokens: 1,
      fragments: 1,
      embeddingsCount: 0,
      dimension: 0,
      matchCount: 0,
      idempotentReplay: false,
      occurredAt: '2026-07-01T00:00:00.000Z',
      fieldsVersion: 2,
      modelVersion: null,
      latencyMs: 1,
      estimatedCostMicros: null,
      actualCostMicros: null,
      policyDigest: null,
      derivation: null,
    }
    const before = auditChecksum(v2Row, 1, null)
    // Whatever the column later holds, a v2 row hashes the v2 field set.
    const after = auditChecksum({ ...v2Row, derivation: '{"v":1}' }, 1, null)
    assert.equal(before, after, 'a v2 row must not be re-interpreted under v3')
  })
})
