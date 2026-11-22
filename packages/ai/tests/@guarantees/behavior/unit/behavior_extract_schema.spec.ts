import { test } from '@japa/runner'
import { compileExtractSchema } from '../../../../src/extraction/extract_schema.js'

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

  test('refuses a constraint keyword with no type, at boot and by name', ({ assert }) => {
    // The boot half of X4(a). The walk refuses it too, and has to, because
    // `validateAgainstSchema` is shared with the tool seam and no tool schema is
    // compiled here. What this half buys is that a host who wrote `maxLength` with
    // no type finds out at deploy time, naming the node, rather than on whichever
    // field a model happens to answer first.
    assert.throws(
      () =>
        compileExtractSchema({
          name: 'invoice',
          schema: { type: 'object', properties: { note: { maxLength: 200 } } },
        }),
      /invoice\.note declares maxLength with no `type`/
    )
    // Reported together rather than one per run, so a node with two of them is one
    // conversation.
    assert.throws(
      () =>
        compileExtractSchema({
          name: 'invoice',
          schema: { type: 'object', properties: { qty: { minimum: 0, maximum: 9 } } },
        }),
      /declares minimum, maximum with no `type`/
    )
    // And the null arm at boot: the three keywords that work without a type must
    // still compile, because refusing them would turn working deployments into
    // deploy failures. This is the arm that keeps the list at five.
    assert.doesNotThrow(() =>
      compileExtractSchema({
        name: 'invoice',
        schema: {
          type: 'object',
          properties: {
            choice: { enum: ['a', 'b'] },
            loose: { properties: {}, required: [] },
          },
        },
      })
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

  test('every x-ref field is derived once, with the host’s own word for what it names', ({
    assert,
  }) => {
    const compiled = compileExtractSchema({
      name: 'claim',
      schema: {
        type: 'object',
        properties: {
          policy: { 'type': 'string', 'x-ref': 'policy' },
          garage: {
            type: 'object',
            properties: { code: { 'type': 'string', 'x-ref': 'garage' } },
          },
          parts: {
            type: 'array',
            items: {
              type: 'object',
              properties: { sku: { 'type': 'string', 'x-ref': 'part' } },
            },
          },
        },
      },
    })

    // Paths are relative to the schema root and array levels are written `[]`, which
    // is what lets the gate fan one declaration out over however many elements the
    // answer actually carried.
    assert.deepEqual(
      compiled.referenceFields.map((field) => `${field.path}:${field.kind}`),
      ['policy:policy', 'garage.code:garage', 'parts[].sku:part']
    )
  })

  test('the ref annotation never reaches the provider', ({ assert }) => {
    // Same rule as x-exact: it is our keyword, and a provider that validates tool
    // schemas strictly rejects what it does not know.
    const compiled = compileExtractSchema({
      name: 'invoice',
      schema: {
        type: 'object',
        properties: { po: { 'type': 'string', 'x-ref': 'purchase-order' } },
      },
    })
    assert.notInclude(JSON.stringify(compiled.wireSchema), 'x-ref')
    assert.include(JSON.stringify(compiled.schema), 'x-ref')
  })

  test('refuses a ref mark that names nothing a resolver could switch on', ({ assert }) => {
    for (const mark of [true, '', '   ']) {
      assert.throws(
        () =>
          compileExtractSchema({
            name: 'invoice',
            schema: { type: 'object', properties: { po: { 'type': 'string', 'x-ref': mark } } },
          }),
        /must be a non-empty string naming what the/,
        `accepted ${JSON.stringify(mark)}`
      )
    }
    assert.throws(
      () =>
        compileExtractSchema({
          name: 'invoice',
          schema: {
            type: 'object',
            properties: { po: { 'type': 'string', 'x-ref': 'k'.repeat(65) } },
          },
        }),
      /is longer than 64 characters/
    )
  })

  test('refuses an identifier declared as a number', ({ assert }) => {
    // The exactness argument, one field over: JSON.parse rounds a long numeric id
    // before any resolver sees it, and a rounded id resolves to the wrong row or to
    // none. Both failures look exactly like a model that made the number up.
    assert.throws(
      () =>
        compileExtractSchema({
          name: 'invoice',
          schema: { type: 'object', properties: { po: { 'type': 'number', 'x-ref': 'po' } } },
        }),
      /marked x-ref but declares/
    )
  })

  test('a schema with no ref field compiles to an empty list, not a missing one', ({ assert }) => {
    const compiled = compileExtractSchema({
      name: 'note',
      schema: { type: 'object', properties: { text: { type: 'string' } } },
    })
    assert.deepEqual([...compiled.referenceFields], [])
  })
})
