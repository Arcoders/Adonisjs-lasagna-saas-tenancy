import { test } from '@japa/runner'
import { validateToolInput } from '../../../../src/tools/tool_input.js'
import AIException from '../../../../src/runtime/ai_exception.js'

/**
 * D4-I8 narrowed `parseInput` to return `Record<string, unknown> | undefined`, so this helper
 * carries the narrowed signature. A test that needs the shape the type refuses, an async
 * validator or a non-object return, casts at the call site, which makes the cast the SUBJECT
 * rather than a convenience: it is what a host with no types reaches the runtime door with.
 */
function tool(
  inputSchema: Record<string, unknown>,
  parseInput?: (raw: unknown) => Record<string, unknown> | undefined
) {
  return { name: 'read', inputSchema, ...(parseInput ? { parseInput } : {}) }
}

/** A validator the narrowed type refuses, as an untyped host would supply it. */
function untypedValidator(
  fn: (raw: unknown) => unknown
): (raw: unknown) => Record<string, unknown> | undefined {
  return fn as (raw: unknown) => Record<string, unknown> | undefined
}

const objSchema = (properties: Record<string, unknown>, required?: string[]) =>
  tool({ type: 'object', properties, ...(required ? { required } : {}) })

test.group('security: tool input validation (prototype-safe, dependency-free)', () => {
  test('__proto__ and constructor in args never pollute Object.prototype', ({ assert }) => {
    const args = validateToolInput(
      '{"safe":"ok","__proto__":{"polluted":true},"constructor":{"x":1}}',
      objSchema({ safe: { type: 'string' } }),
      {}
    )
    assert.deepEqual(args, { safe: 'ok' })
    assert.isUndefined(({} as Record<string, unknown>).polluted)
  })

  test('a nested __proto__ is dropped by the whitelist reconstruction', ({ assert }) => {
    const args = validateToolInput(
      '{"nested":{"keep":1,"__proto__":{"bad":1}}}',
      objSchema({ nested: { type: 'object', properties: { keep: { type: 'number' } } } }),
      {}
    )
    assert.deepEqual(args, { nested: { keep: 1 } })
    assert.isUndefined(({} as Record<string, unknown>).bad)
  })

  test('a __proto__ inside an array element is stripped (items-less array)', ({ assert }) => {
    // An array field with no `items` schema must still drop dangerous keys in its
    // element objects, not shallow-copy the raw parsed objects to the handler.
    const args = validateToolInput(
      '{"tags":[{"id":1,"__proto__":{"bad":1}}]}',
      objSchema({ tags: { type: 'array' } }),
      {}
    )
    const first = (args.tags as Record<string, unknown>[])[0]!
    assert.isFalse(Object.hasOwn(first, '__proto__'))
    assert.deepEqual(first, { id: 1 })
    assert.isUndefined(({} as Record<string, unknown>).bad)
  })

  test('a __proto__ inside an untyped field is stripped at every level', ({ assert }) => {
    // A property with no declared `type` holding an array of objects.
    const args = validateToolInput(
      '{"data":[{"__proto__":{"bad":1}}]}',
      objSchema({ data: {} }),
      {}
    )
    const first = (args.data as Record<string, unknown>[])[0]!
    assert.isFalse(Object.hasOwn(first, '__proto__'))
    assert.deepEqual(first, {})
    assert.isUndefined(({} as Record<string, unknown>).bad)
  })

  test('a required property named like an Object.prototype member is enforced via hasOwn', ({
    assert,
  }) => {
    // `'toString' in out` would be true via the prototype chain; the model omitted
    // it, so a hasOwn check must still reject the missing required property.
    assert.throws(
      () => validateToolInput('{}', objSchema({ toString: { type: 'string' } }, ['toString']), {}),
      /required property/
    )
  })

  test('a host parseInput return carrying a dangerous key at depth is REFUSED, not stripped', ({
    assert,
  }) => {
    // REWRITTEN BY D4-I8, and the title says what changed. It asserted that the return was
    // sanitized deeply, which was true and was the defect: a repair wearing a check's clothes.
    // The invariant is that a host hook's return is admitted or refused and never repaired,
    // because the same code path that silently stripped a key silently flattened a promise to
    // `{}` and ran the handler with no arguments at all.
    assert.throws(
      () =>
        validateToolInput(
          '{"a":1}',
          tool({}, () => ({ wrapper: JSON.parse('{"keep":1,"__proto__":{"bad":1}}') })),
          {}
        ),
      /prototype-polluting key, which is refused rather than stripped/
    )
    assert.isUndefined(({} as Record<string, unknown>).bad)
  })

  test('an async parseInput is refused instead of running the handler with no arguments', ({
    assert,
  }) => {
    // THE DEFECT D4-I8 EXISTS FOR, and it was reproduced by running before it was repaired: a
    // promise is an object and is not an array, so it passed the shipped shape test, and the
    // sanitizer found no own enumerable keys and answered `{}`. The handler ran with NO
    // arguments, silently, and no spec noticed. The cast is the subject: the narrowed type
    // makes an `async` validator a compile error, so this is a host with no types.
    assert.throws(
      () =>
        validateToolInput(
          '{"a":1}',
          tool(
            {},
            untypedValidator(async () => ({ bookingId: 'BK-1' }))
          ),
          {}
        ),
      /parseInput must be synchronous/
    )
  })

  test('a REJECTING async parseInput is refused without an unhandled rejection', async ({
    assert,
  }) => {
    // The second half of finding 208, which refusing alone does NOT close: by the time the door
    // runs, the host's promise exists with nothing attached, so a validator that rejects takes
    // the process down through `unhandledRejection` wherever that is fatal. Observed rather
    // than argued: the listener below is what says no rejection escaped.
    const escaped: unknown[] = []
    const onUnhandled = (reason: unknown): void => {
      escaped.push(reason)
    }
    process.on('unhandledRejection', onUnhandled)
    try {
      assert.throws(
        () =>
          validateToolInput(
            '{"a":1}',
            tool(
              {},
              untypedValidator(async () => {
                throw new Error('the host policy backend is down')
              })
            ),
            {}
          ),
        /parseInput must be synchronous/
      )
      // One macrotask is enough: an unhandled rejection is reported after the microtask queue
      // drains, so asserting synchronously here would pass with the handler absent.
      await new Promise((resolve) => setTimeout(resolve, 0))
      assert.deepEqual(escaped, [], 'the refusal must not leave a rejection unhandled')
    } finally {
      process.off('unhandledRejection', onUnhandled)
    }
  })

  test('a hand-rolled thenable is refused too, not only a real promise', ({ assert }) => {
    // The type half rejects `async` and nothing else: the reviewer's own tsc run recorded that
    // a hand-rolled thenable literal still compiles, so the runtime arm has to reach it.
    assert.throws(
      () =>
        validateToolInput(
          '{"a":1}',
          tool({}, () => ({ then: (resolve: (v: unknown) => void) => resolve({ x: 1 }) }) as never),
          {}
        ),
      /parseInput must be synchronous/
    )
  })

  test('a Date at depth is refused rather than flattened to an empty object', ({ assert }) => {
    // Measured before the repair: `deepSanitize` answered `{"when":{}}`, so the handler saw an
    // empty object where the host had put a date, and `argsHash` was computed over that. The
    // fix order puts this door BEFORE any change to `canonicalizeToolArgs` for exactly that
    // reason: repairing the hash downstream changes the hash domain and invalidates every
    // in-flight confirmation token for no gain.
    assert.throws(
      () =>
        validateToolInput(
          '{"a":1}',
          tool({}, () => ({ when: new Date('2026-11-12T00:00:00Z') }) as never),
          {}
        ),
      /plain JSON data/
    )
  })

  test('a plain nested object and an array of plain objects are admitted UNCHANGED', ({
    assert,
  }) => {
    // The anti-inert half. Every row above is a refusal, and a door that refuses everything
    // passes all of them while breaking every host that works today. This asserts identity
    // rather than equality for the nested value: "never repaired" means the handler is handed
    // the host's own object and not a rebuilt copy of it.
    const nested = { keep: 1, deeper: { ok: true } }
    const returned = { wrapper: nested, tags: [{ id: 1 }, { id: 2 }], when: null, n: 3 }
    const args = validateToolInput(
      '{"a":1}',
      tool({}, () => returned),
      {}
    )
    assert.strictEqual(args, returned)
    assert.strictEqual(args.wrapper, nested)
  })

  test('an oversized argument string is rejected BEFORE parse', ({ assert }) => {
    const huge = `{"x":"${'a'.repeat(9000)}"}`
    assert.throws(
      () => validateToolInput(huge, objSchema({ x: { type: 'string' } }), { maxArgsChars: 100 }),
      /Refusing the tool call/
    )
  })

  test('empty argument text is treated as an empty object', ({ assert }) => {
    assert.deepEqual(validateToolInput('', objSchema({}), {}), {})
  })

  test('non-JSON, non-object and undeclared-only inputs are handled', ({ assert }) => {
    assert.throws(() => validateToolInput('{bad', objSchema({}), {}), /not valid JSON/)
    assert.throws(() => validateToolInput('[]', objSchema({}), {}), /must be a JSON object/)
    // undeclared keys are stripped, not an error
    assert.deepEqual(validateToolInput('{"ghost":1}', objSchema({}), {}), {})
  })

  test('schema-subset mismatches are rejected (type, enum, required, maxLength, range)', ({
    assert,
  }) => {
    assert.throws(
      () => validateToolInput('{"n":"x"}', objSchema({ n: { type: 'number' } }), {}),
      /must be a number/
    )
    assert.throws(
      () =>
        validateToolInput('{"s":"z"}', objSchema({ s: { type: 'string', enum: ['a', 'b'] } }), {}),
      /allowed values/
    )
    assert.throws(
      () => validateToolInput('{}', objSchema({ n: { type: 'number' } }, ['n']), {}),
      /required property/
    )
    assert.throws(
      () =>
        validateToolInput(
          '{"s":"toolong"}',
          objSchema({ s: { type: 'string', maxLength: 3 } }),
          {}
        ),
      /maxLength/
    )
    assert.throws(
      () => validateToolInput('{"n":100}', objSchema({ n: { type: 'integer', maximum: 10 } }), {}),
      /above its maximum/
    )
  })

  test('an unsupported schema keyword fails closed (use parseInput for those)', ({ assert }) => {
    assert.throws(
      () => validateToolInput('{"s":"a"}', objSchema({ s: { type: 'string', pattern: '^a' } }), {}),
      /unsupported schema keyword/
    )
  })

  test('a valid input passes and reconstructs only declared keys', ({ assert }) => {
    const args = validateToolInput(
      '{"status":"active","limit":5,"ghost":"x"}',
      objSchema({
        status: { type: 'string', enum: ['active', 'closed'] },
        limit: { type: 'integer' },
      }),
      {}
    )
    assert.deepEqual(args, { status: 'active', limit: 5 })
  })

  test('a host parseInput supersedes the subset checker and stays prototype-safe', ({ assert }) => {
    const args = validateToolInput(
      '{"a":1,"__proto__":{"bad":1}}',
      tool({}, (raw) => ({ ...(raw as Record<string, unknown>), extra: true })),
      {}
    )
    assert.deepEqual(args, { a: 1, extra: true })
    assert.isUndefined(({} as Record<string, unknown>).bad)
  })

  test('a rejecting parseInput becomes a tool_input_invalid, not a raw throw', ({ assert }) => {
    let err: unknown
    try {
      validateToolInput(
        '{"a":1}',
        tool({}, () => {
          throw new Error('vine says no')
        }),
        {}
      )
    } catch (e) {
      err = e
    }
    assert.instanceOf(err, AIException)
    assert.equal((err as AIException).aiCode, 'tool_input_invalid')
  })
})
