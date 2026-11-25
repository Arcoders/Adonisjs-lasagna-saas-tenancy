import { test } from '@japa/runner'
import { admittedForTests } from '../../../helpers/admitted_payload.js'
import { compileExtractSchema } from '../../../../src/extraction/extract_schema.js'
import {
  extractWithRepair,
  resolveExtractSettings,
  validateStructuredOutput,
  type StructuredOutputAttempt,
} from '../../../../src/extraction/structured_output.js'
import type { OutputParser } from '../../../../src/config/output_parser.js'

/**
 * The output side of the gateway: an answer is complete and valid, or it is a
 * typed refusal, and there is nothing in between.
 *
 * The three refusals are kept apart on purpose. "The model never called the
 * tool" is usually a prompt or a model that cannot force one; "the answer does
 * not match" is a schema the model cannot satisfy; "an exact field came back as
 * a number" is a cent about to go missing. One code for all three would have
 * sent every one of those investigations to the same dead end.
 */

const SCHEMA = compileExtractSchema({
  name: 'invoice',
  schema: {
    type: 'object',
    properties: {
      number: { type: 'string' },
      total: { 'type': 'string', 'x-exact': true },
    },
    required: ['number', 'total'],
  },
})

const settings = (over: Parameters<typeof resolveExtractSettings>[0] = undefined) =>
  resolveExtractSettings(over)

const validate = (raw: string, over?: Parameters<typeof resolveExtractSettings>[0]) =>
  validateStructuredOutput({
    schema: SCHEMA,
    raw,
    settings: settings(over),
    signal: new AbortController().signal,
    tenantId: 'tenant-1',
  })

/** A model that answers with a scripted sequence, one entry per attempt. */
function scripted(script: readonly StructuredOutputAttempt[]) {
  const seen: (string | null)[] = []
  return {
    seen,
    call: async (input: { attempt: number; repair: { instruction: string } | null }) => {
      seen.push(input.repair?.instruction ?? null)
      return script[input.attempt - 1] ?? script[script.length - 1]!
    },
  }
}

test.group('behavior: validating one structured answer', () => {
  test('accepts an answer that matches, and rebuilds it', async ({ assert }) => {
    const outcome = await validate('{"number":"A-1","total":"1234.10","stray":"dropped"}')
    assert.isTrue(outcome.ok)
    // The rebuild is the same one the tool side uses: only declared keys survive.
    if (outcome.ok) assert.deepEqual(outcome.value, { number: 'A-1', total: '1234.10' })
  })

  test('refuses an answer past the bound BEFORE parsing it', async ({ assert }) => {
    const outcome = await validate(`{"number":"${'x'.repeat(64)}"}`, { maxOutputChars: 16 })
    assert.isFalse(outcome.ok)
    if (!outcome.ok && outcome.rejection === 'schema_invalid') {
      assert.match(outcome.problems[0] ?? '', /longer than the 16-character bound/)
    }
  })

  test('refuses text that is not JSON, and JSON that is not an object', async ({ assert }) => {
    const notJson = await validate('I could not read the document')
    assert.isFalse(notJson.ok)
    const notObject = await validate('[{"number":"A-1"}]')
    assert.isFalse(notObject.ok)
  })

  test('an exact field written as a number is its own rejection', async ({ assert }) => {
    const outcome = await validate('{"number":"A-1","total":1234.10}')
    assert.isFalse(outcome.ok)
    if (!outcome.ok) assert.equal(outcome.rejection, 'exactness_violated')
  })

  test('a missing required field is a schema rejection, not an exactness one', async ({
    assert,
  }) => {
    const outcome = await validate('{"number":"A-1"}')
    assert.isFalse(outcome.ok)
    if (!outcome.ok) assert.equal(outcome.rejection, 'schema_invalid')
  })

  test('drops a pollution key before anything else looks at the value', async ({ assert }) => {
    const outcome = await validate('{"number":"A-1","total":"1.00","__proto__":{"bad":true}}')
    assert.isTrue(outcome.ok)
    assert.isUndefined(({} as Record<string, unknown>).bad)
  })
})

test.group('behavior: the host’s own parseOutput', () => {
  const parser = (parse: OutputParser['parse'], contractVersion?: number): OutputParser =>
    contractVersion === undefined ? { parse } : { contractVersion, parse }

  test('supersedes the subset checker, schema keywords included', async ({ assert }) => {
    // The whole point of the escape hatch: a schema the subset refuses to enforce
    // (`pattern`) is fine when the host brought its own validator.
    const schema = compileExtractSchema({
      name: 'invoice',
      schema: { type: 'object', properties: { number: { type: 'string', pattern: '^A-' } } },
    })
    const outcome = await validateStructuredOutput({
      schema,
      raw: admittedForTests('{"number":"A-1"}'),
      settings: settings({ parseOutput: parser(({ value }) => value) }),
      signal: new AbortController().signal,
    })
    assert.isTrue(outcome.ok)
  })

  test('does NOT supersede exactness, because the cent is gone before it runs', async ({
    assert,
  }) => {
    let called = false
    const outcome = await validate('{"number":"A-1","total":1234.10}', {
      parseOutput: parser(({ value }) => {
        called = true
        return value
      }),
    })
    assert.isFalse(outcome.ok)
    if (!outcome.ok) assert.equal(outcome.rejection, 'exactness_violated')
    assert.isFalse(
      called,
      'the parser must never be handed a value whose precision is already lost'
    )
  })

  test('a throw is how it refuses, and the reason is carried without the value', async ({
    assert,
  }) => {
    const outcome = await validate('{"number":"A-1","total":"1.00"}', {
      parseOutput: parser(() => {
        throw new Error('line total does not sum')
      }),
    })
    assert.isFalse(outcome.ok)
    if (!outcome.ok && outcome.rejection === 'schema_invalid') {
      assert.match(outcome.problems[0] ?? '', /parseOutput rejected the answer: line total/)
    }
  })

  test('nothing returned means accepted as it stands', async ({ assert }) => {
    const outcome = await validate('{"number":"A-1","total":"1.00"}', {
      parseOutput: parser(() => undefined),
    })
    assert.isTrue(outcome.ok)
    if (outcome.ok) assert.deepEqual(outcome.value, { number: 'A-1', total: '1.00' })
  })

  test('a parser that ERASES the answer is refused, and not re-asked', async ({ assert }) => {
    // K1 (D12-I1). `admitParserReturn` is the rule and this is its production half: the return
    // REPLACES the answer, so a validator handing back `{}` turned an extraction into nothing
    // and the only signal was an empty audit row. Nothing on either side compared the two.
    //
    // `schema_unusable` AND NOT `schema_invalid`, which is the decision rather than the shape: a
    // parser that erases the answer erases it again on the next attempt, so the re-askable arm
    // would buy a paid re-ask per configured repair and blame the model for the host's parser,
    // which is the correction `CHECK_FAILURE_ARMS` records one screen up.
    const outcome = await validate('{"number":"A-1","total":"1.00"}', {
      parseOutput: parser(() => ({})),
    })
    assert.isFalse(outcome.ok)
    if (!outcome.ok) assert.equal(outcome.rejection, 'schema_unusable')
  })

  test('and a parser that restructures rather than erasing is still accepted', async ({
    assert,
  }) => {
    // THE ANTI-OVER-FIRE HALF, and it is the case that REFUTED K1's second erasure clause. The
    // invariant reads "zero own keys where `input` carried keys, OR ONE DROPPING EVERY TOP-LEVEL
    // KEY", and `config/output_parser.ts` explicitly permits a parser to coerce, restructure and
    // add derived fields. Implemented as written, the sibling case below went red: it shares no
    // top-level key with its input and is a parser doing its job.
    const outcome = await validate('{"number":"A-1","total":"1.00"}', {
      parseOutput: parser(() => ({ ok: true })),
    })
    assert.isTrue(outcome.ok)
  })

  test('what it returns is sanitized on the way back too', async ({ assert }) => {
    const outcome = await validate('{"number":"A-1","total":"1.00"}', {
      parseOutput: parser(() => JSON.parse('{"ok":true,"nested":{"__proto__":{"bad":true}}}')),
    })
    assert.isTrue(outcome.ok)
    if (outcome.ok) assert.deepEqual(outcome.value, { ok: true, nested: {} })
  })

  test('a parser that hangs is the rail failing, not the answer', async ({ assert }) => {
    // Folding this into "the model wrote garbage" would send somebody debugging a
    // model that was working perfectly.
    const outcome = await validate('{"number":"A-1","total":"1.00"}', {
      parseOutput: parser(() => new Promise(() => {})),
      parseTimeoutMs: 20,
    })
    assert.isFalse(outcome.ok)
    if (!outcome.ok) {
      assert.equal(outcome.rejection, 'unavailable')
      if (outcome.rejection === 'unavailable') assert.match(outcome.detail, /within 20ms/)
    }
  })

  test('an array return is not an object', async ({ assert }) => {
    const outcome = await validate('{"number":"A-1","total":"1.00"}', {
      parseOutput: parser(() => [1, 2]),
    })
    assert.isFalse(outcome.ok)
  })
})

test.group('behavior: asking again, a bounded number of times', () => {
  const run = (
    script: readonly StructuredOutputAttempt[],
    over?: Parameters<typeof resolveExtractSettings>[0]
  ) => {
    const model = scripted(script)
    return extractWithRepair({
      schema: SCHEMA,
      settings: settings(over),
      signal: new AbortController().signal,
      tenantId: 'tenant-1',
      call: model.call,
    }).then((result) => ({ result, seen: model.seen }))
  }

  test('one attempt when the first answer is good', async ({ assert }) => {
    const { result, seen } = await run([
      { kind: 'arguments', raw: admittedForTests('{"number":"A","total":"1.00"}') },
    ])
    assert.isTrue(result.ok)
    if (result.ok) assert.equal(result.attempts, 1)
    assert.deepEqual(seen, [null])
  })

  test('a second attempt fixes it, and the re-ask names the field and the rule', async ({
    assert,
  }) => {
    const { result, seen } = await run([
      { kind: 'arguments', raw: admittedForTests('{"number":"A","total":1.5}') },
      { kind: 'arguments', raw: admittedForTests('{"number":"A","total":"1.50"}') },
    ])
    assert.isTrue(result.ok)
    if (result.ok) assert.equal(result.attempts, 2)
    assert.match(seen[1] ?? '', /invoice\.total/)
    assert.match(seen[1] ?? '', /must be written as strings/)
  })

  test('exhausted re-asks refuse with the LAST failure’s code', async ({ assert }) => {
    const { result } = await run([
      { kind: 'arguments', raw: admittedForTests('{"number":"A","total":1.5}') },
    ])
    assert.isFalse(result.ok)
    if (!result.ok) {
      assert.equal(result.code, 'output_exactness_violated')
      assert.equal(result.attempts, 2)
    }
  })

  test('a model that never calls the tool has its own code', async ({ assert }) => {
    const { result, seen } = await run([
      { kind: 'no_tool_call', detail: 'the model answered in prose' },
    ])
    assert.isFalse(result.ok)
    if (!result.ok) assert.equal(result.code, 'output_tool_call_missing')
    assert.match(seen[1] ?? '', /did not call the invoice tool/)
  })

  test('zero re-asks is a real posture: one call, then the refusal', async ({ assert }) => {
    const { result, seen } = await run([{ kind: 'arguments', raw: admittedForTests('not json') }], {
      maxRepairAttempts: 0,
    })
    assert.isFalse(result.ok)
    if (!result.ok) {
      assert.equal(result.attempts, 1)
      assert.equal(result.code, 'output_schema_invalid')
    }
    assert.lengthOf(seen, 1)
  })

  test('the ceiling holds even when config asks for more', async ({ assert }) => {
    const { result, seen } = await run([{ kind: 'arguments', raw: admittedForTests('not json') }], {
      maxRepairAttempts: 99,
    })
    assert.isFalse(result.ok)
    if (!result.ok) assert.equal(result.attempts, 4) // 1 + the ceiling of 3
    assert.lengthOf(seen, 4)
  })

  test('a host validator that never answers stops the loop rather than paying again', async ({
    assert,
  }) => {
    const model = scripted([
      { kind: 'arguments', raw: admittedForTests('{"number":"A","total":"1.00"}') },
    ])
    const result = await extractWithRepair({
      schema: SCHEMA,
      settings: settings({
        parseOutput: { parse: () => new Promise(() => {}) },
        parseTimeoutMs: 20,
      }),
      signal: new AbortController().signal,
      call: model.call,
    })
    assert.isFalse(result.ok)
    if (!result.ok) {
      assert.equal(result.code, 'output_parse_unavailable')
      assert.equal(result.attempts, 1)
    }
    assert.lengthOf(model.seen, 1)
  })

  test('a client that hangs up does not buy a re-ask nobody will read', async ({ assert }) => {
    const controller = new AbortController()
    const model = scripted([{ kind: 'arguments', raw: admittedForTests('not json') }])
    const result = await extractWithRepair({
      schema: SCHEMA,
      settings: settings({ maxRepairAttempts: 3 }),
      signal: controller.signal,
      call: async (input) => {
        controller.abort()
        return model.call(input)
      },
    })
    assert.isFalse(result.ok)
    if (!result.ok) assert.equal(result.attempts, 1)
  })

  test('a liveness abort between attempts is an abort, not a schema refusal', async ({
    assert,
  }) => {
    // THE CASE ABOVE IS WHY THIS ONE EXISTS. It drives the identical path and
    // asserts only that the call failed once, so it was green while the abort was
    // reported as whatever the previous attempt had been refused for: the `break`
    // fell into the exhaustion return, which reads `repair`. A spec that never
    // reads `result.code` cannot see a misattribution, and this is the one defect
    // in the loop that is ONLY a misattribution.
    const controller = new AbortController()
    const model = scripted([{ kind: 'arguments', raw: admittedForTests('not json') }])
    const result = await extractWithRepair({
      schema: SCHEMA,
      settings: settings({ maxRepairAttempts: 3 }),
      signal: controller.signal,
      call: async (input) => {
        controller.abort()
        return model.call(input)
      },
    })
    assert.isFalse(result.ok)
    if (result.ok) return
    assert.equal(result.code, 'request_aborted')
    assert.equal(result.rejection, 'caller_aborted')
    // One call, and the detail says who left rather than what the model wrote.
    assert.equal(result.attempts, 1)
    assert.match(result.detail, /caller went away/)
  })

  test('a host schema fault is refused once, not re-asked', async ({ assert }) => {
    // `pattern` is a keyword the shipped checker refuses by name, and the compile
    // step does not look for it, so this is a fault in one of the operator's own
    // files arriving on the request path. It used to be filed as the re-askable
    // verdict, so a deployment with three repairs configured bought FOUR priced
    // provider calls that could not succeed, and the counter blamed the model.
    const unenforceable = compileExtractSchema({
      name: 'invoice',
      schema: {
        type: 'object',
        properties: { iban: { type: 'string', pattern: '^[A-Z]{2}' } },
      },
    })
    const model = scripted([{ kind: 'arguments', raw: admittedForTests('{"iban":"NL91"}') }])
    const result = await extractWithRepair({
      schema: unenforceable,
      settings: settings({ maxRepairAttempts: 3 }),
      signal: new AbortController().signal,
      call: model.call,
    })
    assert.isFalse(result.ok)
    if (result.ok) return
    assert.equal(result.code, 'extract_schema_unusable')
    assert.equal(result.rejection, 'schema_unusable')
    // The money assertion: one call, not `1 + maxRepairAttempts`.
    assert.equal(result.attempts, 1)
    // And nothing was quoted back to the model, because nothing it wrote was wrong.
    assert.deepEqual(model.seen, [null])
  })

  test('a throw the checker does not raise is a host fault, not a bad answer', async ({
    assert,
  }) => {
    // The arm that survived the first design. The catch was total over the three
    // kinds the checker THROWS and the map's last branch absorbed everything
    // else, so a bug in the checker itself was reported as the model writing the
    // wrong shape and re-asked at full price.
    //
    // A throwing accessor on a compiled node is the one way to reach that arm
    // from outside, because every refusal the checker authors is a
    // `SchemaCheckError` by construction. It is a stand-in for a defect in the
    // checker and not a shape a host can post: what is being asserted is the
    // CLASSIFICATION, which is why the stand-in is honest here. The compile step
    // refuses the simpler shapes (no `properties`, no root `type`), so there is
    // no declaration that reaches this arm.
    const hostile = compileExtractSchema({
      name: 'invoice',
      schema: { type: 'object', properties: { number: { type: 'string' } }, required: ['number'] },
    })
    const node = (hostile.schema as { properties: Record<string, Record<string, unknown>> })
      .properties.number
    Object.defineProperty(node, 'type', {
      get() {
        throw new TypeError('the checker blew up reading this node')
      },
      configurable: true,
    })
    const model = scripted([{ kind: 'arguments', raw: admittedForTests('{"number":"A-1"}') }])
    const result = await extractWithRepair({
      schema: hostile,
      settings: settings({ maxRepairAttempts: 3 }),
      signal: new AbortController().signal,
      call: model.call,
    })
    assert.isFalse(result.ok)
    if (result.ok) return
    assert.equal(result.code, 'extract_schema_unusable')
    assert.equal(result.rejection, 'schema_unusable')
    assert.equal(result.attempts, 1)
    assert.match(result.detail, /blew up reading this node/)
  })
})

test.group('behavior: resolving the extract settings', () => {
  test('absent config is the documented defaults', ({ assert }) => {
    assert.deepEqual(resolveExtractSettings(undefined), {
      maxOutputChars: 32_768,
      maxRepairAttempts: 1,
      parseTimeoutMs: 2_000,
      parser: undefined,
    })
  })

  test('every bound clamps toward strictness', ({ assert }) => {
    const resolved = resolveExtractSettings({
      maxOutputChars: 10_000_000,
      maxRepairAttempts: 99,
      parseTimeoutMs: 10_000_000,
    })
    // 87_040 AND NOT 262_144, which is X6's documentation break landing where a
    // reader meets it. The old figure was an independent literal whose argument was
    // that text past it never accumulates upstream; the number that actually binds
    // is what the idempotency store can HOLD, and an answer at the old ceiling
    // filled the store's entire cap with its own characters before the envelope was
    // written, so the cache entry was dropped and the retry a client was told it
    // could make paid for the extraction again. It is derived from the cache
    // relation now, `(262144 - 1024) / 3`, so the advertised ceiling and the boot
    // refusal are one number. Asserted as the literal rather than against the
    // constant on purpose: a spec that reads the constant cannot tell anybody the
    // published figure moved.
    assert.equal(resolved.maxOutputChars, 87_040)
    assert.equal(resolved.maxRepairAttempts, 3)
    assert.equal(resolved.parseTimeoutMs, 30_000)
  })

  test('nonsense falls back to the default rather than to nothing', ({ assert }) => {
    const resolved = resolveExtractSettings({
      maxOutputChars: -1,
      maxRepairAttempts: -1,
      parseTimeoutMs: 0.5,
    })
    assert.equal(resolved.maxOutputChars, 32_768)
    assert.equal(resolved.maxRepairAttempts, 1)
    assert.equal(resolved.parseTimeoutMs, 2_000)
  })
})
