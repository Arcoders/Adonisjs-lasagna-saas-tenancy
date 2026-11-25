import { test } from '@japa/runner'
import {
  checkOutputParserBehavior,
  checkOutputParserConformance,
} from '../../../../src/testing/conformance.js'
import { OUTPUT_PARSER_CONTRACT_VERSION } from '../../../../src/config/output_parser.js'
import type { OutputParser } from '../../../../src/config/output_parser.js'

/**
 * The conformance suite a host runs against its own `parseOutput`, tested here
 * against parsers that look like they work.
 *
 * A contract a host can only read ages into folklore, so this one is executable.
 * The behavioral half is where the value is: every case below is a parser that
 * passes an eyeball review and breaks something downstream that nobody would
 * connect back to it.
 */

const VALID = { number: 'A-1', total: '1234.10' }
const INVALID = { number: 'A-1' }

const fixtures = (parser: OutputParser) => ({
  parser,
  schemaName: 'invoice',
  valid: { ...VALID },
  invalid: { ...INVALID },
})

/**
 * A parser that gets everything right EXCEPT what the case under test breaks, so
 * each failure below is reported alone rather than alongside the other four.
 */
const almost = (parse: OutputParser['parse']): OutputParser => ({
  parse(request) {
    if (request.signal.aborted) throw new Error('aborted')
    return parse(request)
  },
})

/** What a correct parser looks like: accepts the good one, throws on the bad one, honours the signal. */
const correct: OutputParser = {
  contractVersion: OUTPUT_PARSER_CONTRACT_VERSION,
  parse({ value, signal }) {
    if (signal.aborted) throw new Error('aborted')
    const record = value as Record<string, unknown>
    if (typeof record.total !== 'string') throw new Error('total is required')
    return record
  },
}

test.group('behavior: output parser conformance, the shape half', () => {
  test('a correct parser has nothing to report', ({ assert }) => {
    assert.deepEqual(checkOutputParserConformance(correct), [])
  })

  test('an object without parse() is named as such', ({ assert }) => {
    const problems = checkOutputParserConformance({} as OutputParser)
    assert.lengthOf(problems, 1)
    assert.match(problems[0] ?? '', /parse must be a function/)
  })

  test('a version newer than ours is a problem, not a courtesy warning', ({ assert }) => {
    // A parser written against a contract this build has never seen is the one
    // thing a satellite must not call and believe.
    const problems = checkOutputParserConformance({
      contractVersion: OUTPUT_PARSER_CONTRACT_VERSION + 1,
      parse: () => undefined,
    })
    assert.lengthOf(problems, 1)
    // K1 (D12-I1). THE SENTENCE IS PRODUCTIONS NOW, which is the whole of this rail at this
    // seam: the harness reports what a boot or a request path reports rather than its own
    // paraphrase of it. Rewritten in place with the reason rather than quietly relaxed, under
    // discipline rule 9: what may not change is that the mutant for the pattern this case
    // closes still makes it go red.
    assert.match(problems[0] ?? '', /newer than the 1 this satellite implements/)
  })

  test('declaring no version is allowed', ({ assert }) => {
    assert.deepEqual(checkOutputParserConformance({ parse: () => undefined }), [])
  })
})

test.group('behavior: output parser conformance, the half that matters', () => {
  test('a correct parser passes', async ({ assert }) => {
    assert.deepEqual(await checkOutputParserBehavior(fixtures(correct)), [])
  })

  test('catches a parser that accepts everything', async ({ assert }) => {
    // The failure with no symptom: validation that never refuses is decoration,
    // and every other check in this file passes for it.
    const problems = await checkOutputParserBehavior(fixtures(almost(({ value }) => value)))
    assert.lengthOf(problems, 1)
    assert.match(problems[0] ?? '', /accepted the invalid sample/)
  })

  test('catches a parser that refuses the valid answer', async ({ assert }) => {
    const problems = await checkOutputParserBehavior(
      fixtures({
        parse: () => {
          throw new Error('everything is wrong')
        },
      })
    )
    assert.match(problems.join('\n'), /refused the valid sample: everything is wrong/)
  })

  test('catches a parser that mutates the value it was handed', async ({ assert }) => {
    // That object is what the audit trail is about to describe.
    const problems = await checkOutputParserBehavior(
      fixtures(
        // A derived field written in place rather than into a copy: the shape a
        // host validator grows into on its second pass.
        almost(({ value }) => {
          const record = value as Record<string, unknown>
          if (typeof record.total !== 'string') throw new Error('total is required')
          record.totalCents = record.total.replace('.', '')
          return record
        })
      )
    )
    assert.lengthOf(problems, 1)
    assert.match(problems[0] ?? '', /mutated the value it was handed/)
  })

  test('catches a parser that answers a scalar', async ({ assert }) => {
    const problems = await checkOutputParserBehavior(
      fixtures(
        almost(({ value }) => {
          if (typeof (value as Record<string, unknown>).total !== 'string') {
            throw new Error('total is required')
          }
          return 'accepted'
        })
      )
    )
    assert.lengthOf(problems, 1)
    // K1 (D12-I1). THE SENTENCE IS PRODUCTIONS NOW, which is the whole of this rail at this
    // seam: the harness reports what a boot or a request path reports rather than its own
    // paraphrase of it. Rewritten in place with the reason rather than quietly relaxed, under
    // discipline rule 9: what may not change is that the mutant for the pattern this case
    // closes still makes it go red.
    assert.match(problems[0] ?? '', /parseOutput must return an object/)
  })

  test('catches a parser that ERASES the answer, which neither side could see before', async ({
    assert,
  }) => {
    // K1 (D12-I1)'s third positive mutant, and the gap table's row whose production side did not
    // exist: "`admitParserReturn`, which does not exist", with the consequence that "a parser that
    // erases the answer is caught by neither side". `runHostParser` already held the input as
    // `safe` and never compared the two, and the whole return becomes the answer, so a parser
    // handing back `{}` replaced an extraction with nothing and the only signal was an empty audit
    // row. `behavior_structured_output.spec.ts` carries the production half of this case.
    const problems = await checkOutputParserBehavior(
      fixtures(
        almost(({ value }) => {
          if (typeof (value as Record<string, unknown>).total !== 'string') {
            throw new Error('total is required')
          }
          return {}
        })
      )
    )
    assert.lengthOf(problems, 1)
    assert.match(problems[0] ?? '', /no keys at all/)
  })

  test('catches a parser that ERASES the answer, which neither side could see before', async ({
    assert,
  }) => {
    // K1 (D12-I1)'s third positive mutant, and the gap table's row whose production side did not
    // exist: "`admitParserReturn`, which does not exist", with the consequence that "a parser that
    // erases the answer is caught by neither side". `runHostParser` already held the input as
    // `safe` and never compared the two, and the whole return becomes the answer, so a parser
    // handing back `{}` replaced an extraction with nothing and the only signal was an empty audit
    // row. `behavior_structured_output.spec.ts` carries the production half of this case.
    const problems = await checkOutputParserBehavior(
      fixtures(
        almost(({ value }) => {
          if (typeof (value as Record<string, unknown>).total !== 'string') {
            throw new Error('total is required')
          }
          return {}
        })
      )
    )
    assert.lengthOf(problems, 1)
    assert.match(problems[0] ?? '', /no keys at all/)
  })

  test('catches a parser that ignores an aborted signal', async ({ assert }) => {
    const problems = await checkOutputParserBehavior(
      fixtures({
        parse: ({ value }) => {
          if (typeof (value as Record<string, unknown>).total !== 'string') {
            throw new Error('total is required')
          }
          return value
        },
      })
    )
    assert.lengthOf(problems, 1)
    assert.match(problems[0] ?? '', /answered on an already-aborted signal/)
  })

  test('a shape failure short-circuits the behavioral run', async ({ assert }) => {
    // No point handing samples to something that is not a parser.
    const problems = await checkOutputParserBehavior(fixtures({} as OutputParser))
    assert.lengthOf(problems, 1)
    assert.match(problems[0] ?? '', /parse must be a function/)
  })
})
