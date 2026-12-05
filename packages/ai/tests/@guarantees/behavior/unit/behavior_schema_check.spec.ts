import { test } from '@japa/runner'
import {
  auditExactness,
  deepFreeze,
  deepSanitize,
  isAiExactNumeral,
  SchemaCheckError,
  validateAgainstSchema,
} from '../../../../src/extraction/schema_check.js'
import { WALK_ROOT } from '../../../../src/extraction/walk_depth.js'

/**
 * The JSON Schema subset checker, now shared by the tool seam and the output
 * seam. Two halves are tested here: the subset itself, which used to live inside
 * `tool_input.ts` and must behave identically after the move, and the exactness
 * rule, which is new and is the reason the move happened.
 *
 * The exactness cases are the interesting ones. `JSON.parse('{"t":1234.10}')`
 * has already lost the cent by the time anything in this package runs, so the
 * only defensible answer is to refuse the shape that loses it, and to say why in
 * a message an operator can act on.
 */

const check = (schema: unknown, value: unknown) =>
  validateAgainstSchema({ schema, value, path: 'value' })

test.group('behavior: the shared schema subset', () => {
  test('rebuilds an object from the declared properties only', ({ assert }) => {
    const out = check(
      { type: 'object', properties: { a: { type: 'string' } } },
      { a: 'kept', b: 'dropped' }
    )
    assert.deepEqual(out, { a: 'kept' })
  })

  test('drops a polluting key even where the schema declares one', ({ assert }) => {
    const out = check(
      { type: 'object', properties: { __proto__: { type: 'string' }, a: { type: 'string' } } },
      JSON.parse('{"__proto__":{"polluted":true},"a":"x"}')
    ) as Record<string, unknown>
    assert.deepEqual(out, { a: 'x' })
    assert.isUndefined(({} as Record<string, unknown>).polluted)
  })

  test('refuses an unsupported keyword rather than ignoring it', ({ assert }) => {
    // Fail-closed: a schema this checker cannot fully enforce must never read as
    // enforced. `pattern` is the classic one, because ignoring it would silently
    // accept every string a host thought it had constrained.
    assert.throws(
      () => check({ type: 'string', pattern: '^a+$' }, 'bbb'),
      /unsupported schema keyword: pattern/
    )
  })

  test('a constraint keyword with no type is a schema fault, not a silent no-op', ({ assert }) => {
    // Each of the five is read INSIDE a declared type's arm: maxLength and
    // minLength in `case 'string'`, minimum and maximum through checkRange from
    // the two number arms, items in walkArray. So on an untyped node every one of
    // them was enforced by nothing, and a host who wrote a bound got a field this
    // checker silently does not bound while believing it had said something.
    for (const node of [
      { maxLength: 4 },
      { minLength: 2 },
      { minimum: 0 },
      { maximum: 10 },
      { items: { type: 'string' } },
    ]) {
      assert.throws(
        () => check(node, 'anything'),
        /with no `type`/,
        `${Object.keys(node)[0]} with no type must be refused`
      )
    }
    // And it is a SCHEMA fault, so the output side files it against whoever wrote
    // the declaration rather than re-asking the model for a different answer.
    try {
      check({ maxLength: 4 }, 'toolongvalue')
      assert.fail('expected a refusal')
    } catch (error) {
      assert.instanceOf(error, SchemaCheckError)
      assert.equal((error as SchemaCheckError).kind, 'schema')
    }
  })

  test('NULL ARM: enum, properties and required still work without a type', ({ assert }) => {
    // The first design of the rule above refused all three of these, and all three
    // already work: `enum` is checked BEFORE the type switch, and `properties` and
    // `required` are honoured for an untyped node through walkObject. Refusing them
    // would have turned three working declarations into deploy failures, so this
    // case is the arm that keeps the keyword list at five.
    assert.equal(check({ enum: ['a', 'b'] }, 'a'), 'a')
    assert.throws(() => check({ enum: ['a', 'b'] }, 'c'), /must be one of the allowed values/)
    assert.deepEqual(check({ properties: { kept: { type: 'string' } } }, { kept: 'x', gone: 1 }), {
      kept: 'x',
    })
    assert.throws(
      () => check({ properties: { need: { type: 'string' } }, required: ['need'] }, {}),
      /missing the required property need/
    )
  })

  test('an untyped node with NO properties keeps its value instead of emptying it', ({
    assert,
  }) => {
    // The array arm's rule applied to the shape beside it. `walkObject` keeps only
    // declared properties, so with none declared it answered `{}`: an untyped node
    // is a host declining to CONSTRAIN the field, and emptying the value is not
    // what declining means. It is still rebuilt rather than passed through, so a
    // polluting key is dropped at every level.
    const raw = JSON.parse('{"po":"PO-1","nested":{"__proto__":{"x":1},"deep":2}}')
    assert.deepEqual(check({ description: 'free form' }, raw), {
      po: 'PO-1',
      nested: { deep: 2 },
    })
    // A TYPED object with no properties is left alone on purpose: there the
    // emptying is the documented doctrine and a host said `type: 'object'` for it.
    assert.deepEqual(check({ type: 'object' }, { po: 'PO-1' }), {})
  })

  test('classifies a schema fault apart from a value fault', ({ assert }) => {
    // The kind is what lets the output side tell "the model wrote the wrong
    // thing" from "this schema was never usable", which are different bugs with
    // different owners.
    try {
      check({ type: 'string' }, 42)
      assert.fail('a number is not a string')
    } catch (error) {
      assert.instanceOf(error, SchemaCheckError)
      assert.equal((error as SchemaCheckError).kind, 'shape')
    }
    try {
      check({ type: 'nonsense' }, 'x')
      assert.fail('an unknown type is a schema fault')
    } catch (error) {
      assert.equal((error as SchemaCheckError).kind, 'schema')
    }
  })

  test('enforces required with hasOwn, not the prototype chain', ({ assert }) => {
    assert.throws(
      () =>
        check(
          { type: 'object', properties: { toString: { type: 'string' } }, required: ['toString'] },
          {}
        ),
      /missing the required property toString/
    )
  })
})

test.group('behavior: exactness, so a cent survives the round trip', () => {
  const exact = { 'type': 'string', 'x-exact': true }

  test('accepts a plain decimal numeral written as a string', ({ assert }) => {
    assert.equal(check(exact, '1234.10'), '1234.10')
    assert.equal(check(exact, '-0.05'), '-0.05')
    assert.equal(check(exact, '0'), '0')
  })

  test('refuses a JSON number for an exact field, and says which kind of failure it is', ({
    assert,
  }) => {
    try {
      check(exact, 1234.1)
      assert.fail('a number defeats the whole point of the mark')
    } catch (error) {
      assert.instanceOf(error, SchemaCheckError)
      assert.equal((error as SchemaCheckError).kind, 'exactness')
    }
  })

  test('refuses a string that is not a canonical numeral', ({ assert }) => {
    // Every one of these is a string a host's decimal library would either reject
    // later or, worse, coerce: an exponent loses digits, a separator is a locale
    // leaking into data, and the rest are a model improvising.
    for (const written of ['1.2e3', '1,234.10', '+5', '5.', '.5', '007', '', 'twelve', ' 1.5']) {
      assert.throws(() => check(exact, written), /plain decimal numeral/, `accepted ${written}`)
    }
  })

  test('refuses a numeral longer than the digit bound', ({ assert }) => {
    assert.throws(() => check(exact, '1'.repeat(41)), /plain decimal numeral/)
    assert.isTrue(isAiExactNumeral('1'.repeat(40)))
  })

  test('refuses a schema that marks a non-string field exact', ({ assert }) => {
    // The contradiction is caught wherever it is written rather than ignored,
    // because ignoring it leaves a schema author believing the cents are safe.
    for (const type of ['number', 'integer', 'boolean', 'object']) {
      try {
        check({ type, 'x-exact': true }, 1)
        assert.fail(`${type} must not be markable exact`)
      } catch (error) {
        assert.equal((error as SchemaCheckError).kind, 'schema')
        assert.match((error as Error).message, /marked x-exact but is not declared/)
      }
    }
  })

  test('an explicit false is a normal string field', ({ assert }) => {
    assert.equal(check({ 'type': 'string', 'x-exact': false }, 'not a numeral'), 'not a numeral')
  })

  test('reaches a marked field nested in an object and in an array', ({ assert }) => {
    const schema = {
      type: 'object',
      properties: {
        lines: { type: 'array', items: { type: 'object', properties: { amount: exact } } },
      },
    }
    assert.deepEqual(check(schema, { lines: [{ amount: '1.00' }] }), {
      lines: [{ amount: '1.00' }],
    })
    assert.throws(() => check(schema, { lines: [{ amount: 1 }] }), /x-exact/)
  })
})

test.group('behavior: the exactness-only audit', () => {
  const schema = {
    type: 'object',
    properties: {
      total: { 'type': 'string', 'x-exact': true },
      note: { type: 'string' },
      lines: {
        type: 'array',
        items: { type: 'object', properties: { amount: { 'type': 'string', 'x-exact': true } } },
      },
    },
  }

  test('says nothing about a value that is merely wrong elsewhere', ({ assert }) => {
    // This walk has one job. The schema is the validator's business, and an audit
    // that also reported shape problems would report them twice.
    assert.deepEqual(
      auditExactness({ schema, value: { total: '1.00', note: 42, extra: {} }, path: 'invoice' }),
      []
    )
  })

  test('names every exact field that arrived as a number', ({ assert }) => {
    const problems = auditExactness({
      schema,
      value: { total: 1, lines: [{ amount: '1.00' }, { amount: 2.5 }] },
      path: 'invoice',
    })
    assert.lengthOf(problems, 2)
    assert.match(problems[0] ?? '', /invoice\.total/)
    assert.match(problems[1] ?? '', /invoice\.lines\[1\]\.amount/)
  })

  test('catches a non-numeral string too', ({ assert }) => {
    const problems = auditExactness({ schema, value: { total: '1,00' }, path: 'invoice' })
    assert.lengthOf(problems, 1)
    assert.match(problems[0] ?? '', /not a plain decimal numeral/)
  })

  test('stops rather than following a self-referential schema forever', ({ assert }) => {
    // The value is not the host's, so this walk declines to trust the schema's
    // depth. The validator's own recursion is bounded at declaration time instead.
    const looping: Record<string, unknown> = { type: 'object', properties: {} }
    looping.properties = { child: looping }
    let value: Record<string, unknown> = { child: 1 }
    for (let i = 0; i < 64; i++) value = { child: value }
    assert.deepEqual(auditExactness({ schema: looping, value, path: 'v' }), [])
  })
})

test.group('behavior: deep sanitize', () => {
  test('drops dangerous keys at every level, arrays included', ({ assert }) => {
    const raw = JSON.parse('{"a":[{"__proto__":{"x":1},"b":2}],"constructor":3}')
    assert.deepEqual(deepSanitize(raw, WALK_ROOT), { a: [{ b: 2 }] })
  })

  test('a value nested past the bound is a typed refusal, not a RangeError', ({ assert }) => {
    // THE CASE ABOVE IS WHY THIS ONE EXISTS: it exercises this walk with no depth
    // case at all, so it was green while the walk had no bound and a deep value
    // left as an uncaught RangeError, which the edge answers as an untyped 500.
    // Five thousand levels, which is past the engine's stack and far past the
    // declared ceiling, so the assertion is about which failure arrives.
    let nested: unknown = { leaf: 1 }
    for (let i = 0; i < 5_000; i++) nested = { child: nested }

    assert.throws(
      () => deepSanitize(nested, WALK_ROOT),
      /nests deeper than 32 levels/,
      'an object nested past the bound is refused by name'
    )
    try {
      deepSanitize(nested, WALK_ROOT)
      assert.fail('expected a refusal')
    } catch (error) {
      assert.instanceOf(error, SchemaCheckError)
      // `shape` and not `schema`: the declaration may be fine and what arrived too
      // deep is the value, so it is the model's to fix and stays re-askable.
      assert.equal((error as SchemaCheckError).kind, 'shape')
    }
  })

  test('SINGLE-ELEMENT ARRAYS are refused too, which is the arm `.map` left broken', ({
    assert,
  }) => {
    // The second mutant, and the reason there are two. The array arm used to be
    // `value.map(deepSanitize)`, and `.map` passes the INDEX as the second
    // argument: with a plain `depth: number` that compiles and every level of a
    // single-element array is handed depth 0, so the bound never fires on exactly
    // the shape it exists for. `WalkDepth` makes that line TS2345.
    let nested: unknown = [1]
    for (let i = 0; i < 5_000; i++) nested = [nested]

    assert.throws(() => deepSanitize(nested, WALK_ROOT), /nests deeper than 32 levels/)
  })

  test('the freeze walk shares the counter, so it cannot refuse what validation took', ({
    assert,
  }) => {
    // `deepFreeze` lived in the extract controller claiming its depth was capped by
    // the compiled schema, which is false whenever a host `parseOutput` supersedes
    // the subset checker. It sits here now, and its bound is reachable from a spec
    // rather than only through a controller: that is the whole reason it moved.
    let nested: unknown = { leaf: 1 }
    for (let i = 0; i < 5_000; i++) nested = { child: nested }
    assert.throws(() => deepFreeze(nested, WALK_ROOT), /nests deeper than 32 levels/)

    // And the arm that matters more: anything the validator accepts, this freezes.
    // The two walks share one ceiling from one root, so a value at the deepest
    // depth validation admits is still freezable. A second counter would have made
    // this case fail while every other case passed.
    let legal: unknown = { leaf: 1 }
    for (let i = 0; i < 31; i++) legal = { child: legal }
    const rebuilt = deepSanitize(legal, WALK_ROOT)
    deepFreeze(rebuilt, WALK_ROOT)
    assert.isTrue(Object.isFrozen(rebuilt))
  })
})
