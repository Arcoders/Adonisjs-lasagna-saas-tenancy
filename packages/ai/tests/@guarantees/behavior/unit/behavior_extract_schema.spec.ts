import { test } from '@japa/runner'
import { compileExtractSchema } from '../../../../src/gateway/extract_schema.js'

/**
 * Compiling a declaration, which is where a schema mistake should be found.
 *
 * Every check here could have been left to the request path, and each one would
 * then have been found after a model call was paid for, by whoever happened to
 * be looking at a 502. The interesting one is the exactness contradiction: a
 * field declared `type: 'number'` and marked exact is a schema that promises to
 * protect a cent while asking for the shape that loses it, and nothing at
 * runtime can tell the difference between that and a model behaving badly.
 */

const invoice = {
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
  required: ['number', 'total'],
} as const

test.group('behavior: compiling an extraction schema', () => {
  test('collects every exact field, nested and inside arrays', ({ assert }) => {
    const compiled = compileExtractSchema({ name: 'invoice', schema: invoice })
    assert.deepEqual([...compiled.exactFields], ['total', 'lines[].amount'])
  })

  test('derives a wire copy with the annotation removed', ({ assert }) => {
    // `x-exact` is ours, not JSON Schema's, and a provider that validates tool
    // schemas strictly rejects a keyword it does not know. Stripping once here
    // beats remembering to strip it in each dialect forever.
    const compiled = compileExtractSchema({ name: 'invoice', schema: invoice })
    const wire = JSON.stringify(compiled.wireSchema)
    assert.notInclude(wire, 'x-exact')
    assert.include(wire, '"total":{"type":"string"}')
    assert.include(JSON.stringify(compiled.schema), 'x-exact', 'the declaration is left alone')
  })

  test('does not mutate the host’s own object', ({ assert }) => {
    // A declaration is routinely a module-level constant, and handing back a
    // mutated version of somebody else's constant is discovered a long way away.
    const declared = { type: 'object', properties: { t: { 'type': 'string', 'x-exact': true } } }
    const before = JSON.stringify(declared)
    compileExtractSchema({ name: 'x', schema: declared })
    assert.equal(JSON.stringify(declared), before)
  })

  test('refuses a field marked exact that is not a string', ({ assert }) => {
    assert.throws(
      () =>
        compileExtractSchema({
          name: 'invoice',
          schema: { type: 'object', properties: { total: { 'type': 'number', 'x-exact': true } } },
        }),
      /marked x-exact but declares/
    )
  })

  test('refuses a root that is not an object with properties', ({ assert }) => {
    assert.throws(
      () => compileExtractSchema({ name: 'x', schema: { type: 'string' } }),
      /must declare type: 'object' at the root/
    )
    assert.throws(
      () => compileExtractSchema({ name: 'x', schema: { type: 'object' } }),
      /must declare properties/
    )
  })

  test('refuses a name no provider dialect would accept', ({ assert }) => {
    for (const name of ['', 'has space', 'ünicode', 'x'.repeat(65)]) {
      assert.throws(
        () => compileExtractSchema({ name, schema: invoice }),
        /the schema name must match/,
        `accepted ${JSON.stringify(name)}`
      )
    }
  })

  test('refuses a schema nested past the validator’s bound', ({ assert }) => {
    // The validator recurses in step with the schema, so bounding the schema at
    // declaration time is what bounds the recursion at request time.
    let node: Record<string, unknown> = { type: 'string' }
    for (let i = 0; i < 20; i++) node = { type: 'object', properties: { deeper: node } }
    assert.throws(
      () => compileExtractSchema({ name: 'deep', schema: node }),
      /nests deeper than 16 levels/
    )
  })

  test('a schema with no exact field compiles to an empty list, not a missing one', ({
    assert,
  }) => {
    const compiled = compileExtractSchema({
      name: 'note',
      schema: { type: 'object', properties: { text: { type: 'string' } } },
    })
    assert.deepEqual([...compiled.exactFields], [])
    assert.deepEqual(compiled.wireSchema, compiled.schema)
  })
})
