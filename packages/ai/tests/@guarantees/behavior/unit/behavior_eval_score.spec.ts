import { test } from '@japa/runner'
import { compileExtractSchema } from '../../../../src/extraction/extract_schema.js'
import {
  scoreExtraction,
  aggregateEvalScores,
  evalPrecision,
  evalRecall,
  evalF1,
  type EvalDocumentScore,
} from '../../../../src/testing/eval_score.js'

/**
 * The scorer is the whole of what the evaluation tier reports, so the failures
 * that matter here are the ones that make a model look better than it is. Each
 * group below is named for one of them.
 *
 * The schemas are compiled by the REAL `compileExtractSchema`, not hand-built, so
 * `exactFields` and the leaf paths come from the same walk production uses. A
 * hand-rolled fixture would let this suite agree with a scorer that disagrees
 * with the audit row.
 */

const INVOICE = compileExtractSchema({
  name: 'invoice',
  schema: {
    type: 'object',
    properties: {
      supplier: { type: 'string' },
      total: { 'type': 'string', 'x-exact': true },
      lines: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            label: { type: 'string' },
            amount: { 'type': 'string', 'x-exact': true },
          },
        },
      },
    },
  },
})

/** The declared leaves of INVOICE, so the specs can assert on the whole set. */
const LEAVES = ['supplier', 'total', 'lines[].label', 'lines[].amount']

function score(input: {
  expected: unknown
  actual: unknown
  comparisons?: Record<string, 'exact' | 'normalized'>
  document?: string
}): EvalDocumentScore {
  return scoreExtraction({
    document: input.document ?? 'doc-1',
    schema: INVOICE,
    expected: {
      family: 'invoices',
      schema: 'invoice',
      value: input.expected,
      ...(input.comparisons ? { comparisons: input.comparisons } : {}),
    },
    actual: input.actual,
  })
}

/** The error a call threw, so the message can be asserted on. `assert.throws`
 *  returns void, so a cast off it is a lie the typechecker rightly refuses. */
function caught(fn: () => unknown): Error {
  try {
    fn()
  } catch (error) {
    return error as Error
  }
  throw new Error('expected a throw, and nothing was thrown')
}

const PERFECT = {
  supplier: 'Acme Ltd',
  total: '120.00',
  lines: [{ label: 'Widget', amount: '100.00' }],
}

test.group('eval scoring: the paths are the audit row s paths', () => {
  test('every declared leaf is scored, named exactly as the schema declares it', ({ assert }) => {
    const result = score({ expected: PERFECT, actual: PERFECT })
    assert.deepEqual([...new Set(result.fields.map((f) => f.path))].sort(), [...LEAVES].sort())
  })

  test('an array occurrence carries a concrete index, the aggregate path does not', ({
    assert,
  }) => {
    const result = score({
      expected: { ...PERFECT, lines: [PERFECT.lines[0], { label: 'Bolt', amount: '20.00' }] },
      actual: { ...PERFECT, lines: [PERFECT.lines[0], { label: 'Bolt', amount: '20.00' }] },
    })
    const labels = result.fields.filter((f) => f.path === 'lines[].label')
    assert.deepEqual(
      labels.map((f) => f.at),
      ['lines[0].label', 'lines[1].label']
    )
  })
})

test.group('eval scoring: recall and precision fail apart', () => {
  test('a perfect answer is all hits, and both ratios are 1', ({ assert }) => {
    const result = score({ expected: PERFECT, actual: PERFECT })
    assert.equal(result.counts.hits, 4)
    assert.equal(result.counts.misses, 0)
    assert.equal(result.counts.wrong, 0)
    assert.equal(result.counts.spurious, 0)
    assert.equal(evalPrecision(result.counts), 1)
    assert.equal(evalRecall(result.counts), 1)
    assert.equal(evalF1(result.counts), 1)
  })

  test('a field left null is a recall miss and leaves precision untouched', ({ assert }) => {
    const result = score({
      expected: PERFECT,
      actual: { ...PERFECT, supplier: null },
    })
    assert.equal(result.counts.misses, 1)
    assert.equal(result.counts.spurious, 0)
    // The point of the whole split: the model asserted three things and all three
    // were true, so precision is still perfect. Only recall moved.
    assert.equal(evalPrecision(result.counts), 1)
    assert.equal(evalRecall(result.counts), 3 / 4)
  })

  test('an omitted key reads identically to an explicit null', ({ assert }) => {
    const withNull = score({ expected: PERFECT, actual: { ...PERFECT, supplier: null } })
    const omitted = score({
      expected: PERFECT,
      actual: { total: PERFECT.total, lines: PERFECT.lines },
    })
    assert.deepEqual(omitted.counts, withNull.counts)
  })

  test('a value nobody expected is a precision failure and leaves recall untouched', ({
    assert,
  }) => {
    const result = score({
      expected: { ...PERFECT, supplier: null },
      actual: PERFECT,
    })
    assert.equal(result.counts.spurious, 1)
    assert.equal(result.counts.misses, 0)
    assert.equal(evalRecall(result.counts), 1)
    assert.equal(evalPrecision(result.counts), 3 / 4)
  })

  test('a wrong answer costs BOTH ratios, never just one', ({ assert }) => {
    const result = score({
      expected: PERFECT,
      actual: { ...PERFECT, supplier: 'Acme GmbH' },
    })
    assert.equal(result.counts.wrong, 1)
    assert.equal(result.counts.hits, 3)
    // Counted in both denominators. If `wrong` were folded into `misses` alone,
    // precision would read 1 here for a model that stated something untrue.
    assert.equal(evalPrecision(result.counts), 3 / 4)
    assert.equal(evalRecall(result.counts), 3 / 4)
  })

  test('nothing measured is null, and null is not zero', ({ assert }) => {
    const empty = { hits: 0, misses: 0, wrong: 0, spurious: 0, absent: 7, exactMismatches: 0 }
    assert.isNull(evalPrecision(empty))
    assert.isNull(evalRecall(empty))
    assert.isNull(evalF1(empty))
    // And a real zero still reads as zero, so the null above is not just "falsy".
    const allWrong = { hits: 0, misses: 0, wrong: 3, spurious: 0, absent: 0, exactMismatches: 0 }
    assert.equal(evalPrecision(allWrong), 0)
    assert.equal(evalF1(allWrong), 0)
  })
})

test.group('eval scoring: numeric fidelity is its own axis', () => {
  test('a cent of drift on an x-exact field is wrong AND flagged exact', ({ assert }) => {
    const result = score({
      expected: PERFECT,
      actual: { ...PERFECT, total: '120.01' },
    })
    assert.equal(result.counts.wrong, 1)
    assert.equal(result.counts.exactMismatches, 1)
  })

  test('a wrong non-exact field is NOT counted as numeric drift', ({ assert }) => {
    const result = score({
      expected: PERFECT,
      actual: { ...PERFECT, supplier: 'Acme GmbH' },
    })
    assert.equal(result.counts.wrong, 1)
    // Same `wrong`, different cure. A report that could not tell these apart would
    // send a reader to rewrite a prompt over a float.
    assert.equal(result.counts.exactMismatches, 0)
  })

  test('the JSON type is part of the answer: a number is not the string it prints as', ({
    assert,
  }) => {
    // Chosen so the two sides are INDISTINGUISHABLE under string coercion: the
    // number 120 and the string "120" both print as `120`. An earlier version of
    // this test used "120.00" against 120.0, which differs under coercion too, so
    // it passed against a scorer that coerced and proved nothing.
    const result = score({
      expected: { ...PERFECT, total: '120' },
      actual: { ...PERFECT, total: 120 },
    })
    assert.equal(result.counts.wrong, 1)
    assert.equal(result.counts.exactMismatches, 1)

    // And the same collision one level down, where the digits are the point.
    const nested = score({
      expected: { ...PERFECT, lines: [{ label: 'Widget', amount: '100' }] },
      actual: { ...PERFECT, lines: [{ label: 'Widget', amount: 100 }] },
    })
    assert.equal(nested.counts.exactMismatches, 1)
  })

  test('an x-exact path cannot be compared loosely, and saying so is an error', ({ assert }) => {
    const error = caught(() =>
      score({ expected: PERFECT, actual: PERFECT, comparisons: { total: 'normalized' } })
    )
    assert.include(error.message, 'x-exact')
    assert.include(error.message, 'total')
  })

  test('the refusal covers array element paths too, not just the top level', ({ assert }) => {
    assert.throws(() =>
      score({ expected: PERFECT, actual: PERFECT, comparisons: { 'lines[].amount': 'normalized' } })
    )
  })

  test('an override addressed at no declared leaf of this schema is refused, exactly as one contradicting an x-exact mark is', ({
    assert,
  }) => {
    // K7 (D12-I7). The index is the shape that bites: the declared leaf is the index-free
    // `lines[].amount`, the host wrote the occurrence, and `comparisons[leaf.path] ?? 'exact'`
    // dropped it and scored the amount `exact`. Both cases below were SILENT before, and the two
    // tests above stayed green with the defect planted, which is why it shipped.
    const indexed = caught(() =>
      score({
        expected: PERFECT,
        actual: PERFECT,
        comparisons: { 'lines[0].amount': 'normalized' },
      })
    )
    assert.include(indexed.message, 'lines[0].amount')
    assert.include(indexed.message, 'no declared leaf')

    const typo = caught(() =>
      score({ expected: PERFECT, actual: PERFECT, comparisons: { 'lines[].amont': 'normalized' } })
    )
    assert.include(typo.message, 'lines[].amont')
  })

  test('an override from a sibling schema s namespace does not throw, scores identically and is traced', ({
    assert,
  }) => {
    // THE ANTI-INERT HALF, and it is the review's population rather than a contrived one.
    // `EvalExpectation` is per document and carries its own schema NAME, so a host holding one
    // shared `comparisons` map across sibling schemas is benign today and scores correctly today.
    // Refusing it would be a required rewrite of the host's harness; the namespace split refuses
    // exactly what is wrong and traces what is merely unused.
    const traced = score({
      expected: PERFECT,
      actual: PERFECT,
      comparisons: { 'customer.name': 'normalized' },
    })
    assert.deepEqual(traced.foreignComparisons, ['customer.name'])
    assert.deepEqual(traced.counts, score({ expected: PERFECT, actual: PERFECT }).counts)
    assert.deepEqual(score({ expected: PERFECT, actual: PERFECT }).foreignComparisons, [])
  })

  test('the comparison each occurrence was scored under is recorded, so the applied bucket is readable too', ({
    assert,
  }) => {
    const result = score({
      expected: PERFECT,
      actual: PERFECT,
      comparisons: { supplier: 'normalized' },
    })
    assert.equal(result.fields.find((f) => f.path === 'supplier')?.comparison, 'normalized')
    // An x-exact leaf is `exact` whatever the overrides say, which is the mark winning rather
    // than an override being absent.
    assert.equal(result.fields.find((f) => f.path === 'total')?.comparison, 'exact')
  })
})

test.group('eval scoring: comparison modes', () => {
  test('exact is the default, so whitespace and case are a mismatch', ({ assert }) => {
    const result = score({
      expected: PERFECT,
      actual: { ...PERFECT, supplier: '  acme   ltd ' },
    })
    assert.equal(result.counts.wrong, 1)
  })

  test('normalized folds trim, internal whitespace and case, and nothing else', ({ assert }) => {
    const same = score({
      expected: PERFECT,
      actual: { ...PERFECT, supplier: '  acme   LTD ' },
      comparisons: { supplier: 'normalized' },
    })
    assert.equal(same.counts.hits, 4)

    // Still a real comparison: normalization is not "close enough".
    const different = score({
      expected: PERFECT,
      actual: { ...PERFECT, supplier: 'Acme Limited' },
      comparisons: { supplier: 'normalized' },
    })
    assert.equal(different.counts.wrong, 1)
  })
})

test.group('eval scoring: arrays are compared positionally', () => {
  test('a line the model did not return is a miss per field, not one miss', ({ assert }) => {
    const expected = {
      ...PERFECT,
      lines: [
        { label: 'Widget', amount: '100.00' },
        { label: 'Bolt', amount: '20.00' },
      ],
    }
    const result = score({ expected, actual: PERFECT })
    // Both leaves of the missing element, not one "the array was short".
    assert.equal(result.counts.misses, 2)
    assert.equal(result.counts.spurious, 0)
  })

  test('a line the model invented is spurious per field', ({ assert }) => {
    const actual = {
      ...PERFECT,
      lines: [
        { label: 'Widget', amount: '100.00' },
        { label: 'Ghost', amount: '5.00' },
      ],
    }
    const result = score({ expected: PERFECT, actual })
    assert.equal(result.counts.spurious, 2)
    assert.equal(result.counts.misses, 0)
  })

  test('two empty arrays still occupy the report, so an unlooked-at field cannot flatter', ({
    assert,
  }) => {
    const result = score({
      expected: { supplier: 'Acme Ltd', total: '120.00', lines: [] },
      actual: { supplier: 'Acme Ltd', total: '120.00', lines: [] },
    })
    // Two hits above, and the two line fields present as `absent` rather than
    // disappearing. Dropping them would be invisible in the ratios but would make
    // the report claim a coverage it does not have.
    assert.equal(result.counts.absent, 2)
    assert.deepEqual([...new Set(result.fields.map((f) => f.path))].sort(), [...LEAVES].sort())
    // With no element to index, the location keeps the declared placeholder rather
    // than claiming an element zero that was never there.
    assert.deepEqual(
      result.fields.filter((f) => f.path.startsWith('lines')).map((f) => f.at),
      ['lines[].label', 'lines[].amount']
    )
  })

  test('a scalar where an object belongs is a recall failure per field beneath it', ({
    assert,
  }) => {
    const result = score({
      expected: PERFECT,
      actual: { supplier: 'Acme Ltd', total: '120.00', lines: ['Widget 100.00'] },
    })
    // The element exists, so it is compared; neither leaf is readable off a string,
    // so both are misses rather than the document being unscorable.
    assert.equal(result.counts.misses, 2)
    assert.equal(result.counts.hits, 2)
  })
})

test.group('eval scoring: aggregation', () => {
  test('family and path rollups are the same fields counted twice, so they agree', ({ assert }) => {
    const a = score({ document: 'a', expected: PERFECT, actual: PERFECT })
    const b = scoreExtraction({
      document: 'b',
      schema: INVOICE,
      expected: { family: 'credit-notes', schema: 'invoice', value: PERFECT },
      actual: { ...PERFECT, supplier: null },
    })
    const report = aggregateEvalScores([a, b])

    assert.equal(report.overall.hits, 7)
    assert.equal(report.overall.misses, 1)
    assert.equal(report.byFamily.get('invoices')?.hits, 4)
    assert.equal(report.byFamily.get('credit-notes')?.misses, 1)
    // The miss lands on the field that caused it, which is the view that says what
    // to fix. `total` is untouched in both documents.
    assert.equal(report.byPath.get('supplier')?.misses, 1)
    assert.equal(report.byPath.get('total')?.hits, 2)

    const familyTotals = [...report.byFamily.values()].reduce((sum, c) => sum + c.hits, 0)
    const pathTotals = [...report.byPath.values()].reduce((sum, c) => sum + c.hits, 0)
    assert.equal(familyTotals, report.overall.hits)
    assert.equal(pathTotals, report.overall.hits)
  })

  test('the host s family word is carried through untouched', ({ assert }) => {
    const result = scoreExtraction({
      document: 'x',
      schema: INVOICE,
      expected: { family: 'Facturas rectificativas', schema: 'invoice', value: PERFECT },
      actual: PERFECT,
    })
    // No casing, no slugging, no taxonomy of ours.
    assert.isTrue(aggregateEvalScores([result]).byFamily.has('Facturas rectificativas'))
  })

  test('an empty report is null everywhere rather than a perfect score', ({ assert }) => {
    const report = aggregateEvalScores([])
    assert.deepEqual(report.overall, {
      hits: 0,
      misses: 0,
      wrong: 0,
      spurious: 0,
      absent: 0,
      exactMismatches: 0,
    })
    assert.isNull(evalPrecision(report.overall))
    assert.isNull(evalRecall(report.overall))
  })
})

test.group('eval scoring: nested arrays', () => {
  const TABLES = compileExtractSchema({
    name: 'tables',
    schema: {
      type: 'object',
      properties: {
        grid: {
          type: 'array',
          items: { type: 'array', items: { type: 'string' } },
        },
      },
    },
  })

  test('one bracket per array level, filled in left to right', ({ assert }) => {
    const value = { grid: [['a', 'b'], ['c']] }
    const result = scoreExtraction({
      document: 'g',
      schema: TABLES,
      expected: { family: 'grids', schema: 'tables', value },
      actual: value,
    })
    assert.deepEqual(
      result.fields.map((f) => f.at),
      ['grid[0][0]', 'grid[0][1]', 'grid[1][0]']
    )
    // The declared name keeps both placeholders, which is what the audit row and a
    // correction key on.
    assert.deepEqual([...new Set(result.fields.map((f) => f.path))], ['grid[][]'])
    assert.equal(result.counts.hits, 3)
  })
})
