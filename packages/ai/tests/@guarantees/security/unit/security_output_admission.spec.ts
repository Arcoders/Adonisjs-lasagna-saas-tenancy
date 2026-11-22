import { test } from '@japa/runner'
import { compileExtractSchema } from '../../../../src/extraction/extract_schema.js'
import {
  resolveExtractSettings,
  validateStructuredOutput,
} from '../../../../src/extraction/structured_output.js'

/**
 * What a model writes is untrusted input, and until this landed the output side
 * of this package treated it as an answer.
 *
 * The tool seam has always known better: model-generated arguments are bounded
 * before parsing, rebuilt rather than spread, and checked against a schema
 * before a handler sees them. An extraction is the same bytes going the other
 * way, and the host does the same thing with them (writes them to a database,
 * prices them, files them), so it gets the same treatment from the same code.
 *
 * These are the properties that must not regress, whatever else changes about
 * how an extraction is assembled.
 */

const SCHEMA = compileExtractSchema({
  name: 'invoice',
  schema: {
    type: 'object',
    properties: {
      number: { type: 'string' },
      total: { 'type': 'string', 'x-exact': true },
      lines: {
        type: 'array',
        items: {
          type: 'object',
          properties: { amount: { 'type': 'string', 'x-exact': true } },
        },
      },
    },
  },
})

const admit = (raw: string, over?: Parameters<typeof resolveExtractSettings>[0]) =>
  validateStructuredOutput({
    schema: SCHEMA,
    raw,
    settings: resolveExtractSettings(over),
    signal: new AbortController().signal,
    tenantId: 'tenant-1',
  })

test.group('security: admitting a structured answer', () => {
  test('an oversized answer is refused before the parser sees it', async ({ assert }) => {
    // The bound runs first for the same reason it does on the tool side: refusing
    // a megabyte for being a megabyte is the check that costs nothing, and
    // `JSON.parse` on an adversarial payload is not free.
    const outcome = await admit(`{"number":"${'x'.repeat(4_000)}"}`, { maxOutputChars: 100 })
    assert.isFalse(outcome.ok)
  })

  test('a pollution payload never reaches Object.prototype or the host', async ({ assert }) => {
    const outcome = await admit(
      '{"number":"A","total":"1.00","__proto__":{"polluted":true},' +
        '"lines":[{"amount":"1.00","constructor":{"x":1}}]}'
    )
    assert.isTrue(outcome.ok)
    assert.isUndefined(({} as Record<string, unknown>).polluted)
    if (outcome.ok) {
      assert.deepEqual(outcome.value, {
        number: 'A',
        total: '1.00',
        lines: [{ amount: '1.00' }],
      })
    }
  })

  test('an undeclared field is dropped rather than passed through', async ({ assert }) => {
    // The rebuild is a whitelist, so a model inventing a field cannot smuggle it
    // into whatever the host writes this object to.
    const outcome = await admit('{"number":"A","total":"1.00","approved":true}')
    assert.isTrue(outcome.ok)
    if (outcome.ok) assert.notProperty(outcome.value, 'approved')
  })

  test('the refusal names the field and never echoes the value', async ({ assert }) => {
    // A message is a log line, and a log line that quotes the document is a copy
    // of the document in a place nobody purges.
    const outcome = await admit('{"number":"A","total":"4111111111111111.00 SECRET"}')
    assert.isFalse(outcome.ok)
    // ASSERTED rather than guarded, and that is a repair to this case. The
    // condition was `rejection !== 'unavailable'`, so any refusal that was not
    // that one skipped the whole body and the case passed having read no message
    // at all. With a second and a third terminal rejection in the vocabulary, the
    // same shape would have gone quiet on a real one.
    if (outcome.ok || outcome.rejection !== 'exactness_violated') {
      assert.fail(`expected an exactness refusal carrying problems: ${JSON.stringify(outcome)}`)
      return
    }
    const said = outcome.problems.join(' ')
    assert.include(said, 'invoice.total')
    assert.notInclude(said, 'SECRET')
    assert.notInclude(said, '4111111111111111')
  })

  test('a host validator cannot switch the exactness rule off', async ({ assert }) => {
    // `parseOutput` supersedes the schema check, which is what makes it a usable
    // escape hatch, and it deliberately does not supersede this: by the time any
    // validator runs, JSON.parse has already rounded the number.
    const outcome = await admit('{"number":"A","total":1234.10}', {
      parseOutput: { parse: ({ value }) => value },
    })
    assert.isFalse(outcome.ok)
    if (!outcome.ok) assert.equal(outcome.rejection, 'exactness_violated')
  })

  test('an exact field nested in an array is reached too', async ({ assert }) => {
    const outcome = await admit('{"number":"A","total":"1.00","lines":[{"amount":0.5}]}')
    assert.isFalse(outcome.ok)
    if (!outcome.ok) assert.equal(outcome.rejection, 'exactness_violated')
  })
})
