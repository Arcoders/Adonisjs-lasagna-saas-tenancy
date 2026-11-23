import { test } from '@japa/runner'
import { compileExtractSchema } from '../../../../src/extraction/extract_schema.js'
import {
  collectReferences,
  resolveReferenceSettings,
  resolveReferences,
} from '../../../../src/extraction/reference_gate.js'
import type { AIReference, AIReferenceContext } from '../../../../src/config/reference_resolver.js'

/**
 * The gate that asks the host whether an identifier the model read is real.
 *
 * Two things are under test and they pull in opposite directions. One is the
 * verdict: anything short of "yes, that exists" refuses the answer, and the three
 * ways of falling short are told apart because an operator's move differs for each.
 * The other is the cost, because this is the one seam in the package that points
 * from a model's output straight at the host's database, and every bound here is a
 * bound on what one document can make that database do.
 *
 * The bound tests are written against observable behaviour rather than against the
 * implementation: how many times the resolver was called, how many were in flight
 * at once, and how long the whole thing took. A test that asserted
 * `mapWithConcurrency` was imported would stay green through the refactor that
 * matters.
 */

const idle = new AbortController().signal
const settings = resolveReferenceSettings(undefined)

const reference = (index: number): AIReference => ({
  path: 'lines[].sku',
  kind: 'part',
  value: `P-${index}`,
})
const many = (count: number): AIReference[] => Array.from({ length: count }, (_, i) => reference(i))

const resolve = (options: {
  references: readonly AIReference[]
  /**
   * Present-and-empty fields, which X7(d) separated from absent ones. Defaults to none, so
   * every case that is not about them reads exactly as it did.
   */
  empty?: readonly { path: string; kind: string; required: boolean }[]
  resolver: (r: AIReference, c: AIReferenceContext) => boolean | Promise<boolean>
  settings?: ReturnType<typeof resolveReferenceSettings>
}) =>
  resolveReferences({
    references: { dialable: options.references, empty: options.empty ?? [] },
    resolver: options.resolver,
    settings: options.settings ?? settings,
    tenantId: 'tenant-1',
    schemaName: 'invoice',
    signal: idle,
  })

const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms))

test.group('the reference gate: reading references out of an answer', () => {
  test('walks the schema and fans an array level out per element', ({ assert }) => {
    const schema = compileExtractSchema({
      name: 'claim',
      schema: {
        type: 'object',
        properties: {
          policy: { 'type': 'string', 'x-ref': 'policy' },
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

    const found = collectReferences(schema, {
      policy: 'POL-9',
      parts: [{ sku: 'A' }, { sku: 'B' }, { sku: 'C' }],
    })

    assert.deepEqual(
      found.dialable.map((r) => `${r.path}=${r.value}`),
      ['policy=POL-9', 'parts[].sku=A', 'parts[].sku=B', 'parts[].sku=C']
    )
    // Two declarations, four lookups. This is precisely why a budget exists: the
    // schema is fixed at boot and the ANSWER decides how much work it becomes.
    assert.lengthOf(schema.referenceFields, 2)
  })

  test('a field the answer left out contributes nothing, and an EMPTY one is not left out', ({
    assert,
  }) => {
    // THIS CASE FILED THE DEFECT UNDER ITS OWN TITLE, which is what X7(d) found and why
    // `06-extraction.md` names these lines. `collectReferences(schema, { po: '' })` was
    // asserted to contribute nothing, in a case called "a field the answer left out", so a
    // field the answer DID carry, on a gate whose whole contract is that every marked field
    // is looked up, was pinned as absent by a spec. The condition was
    // `typeof node === 'string' && node.length > 0`, and the `> 0` is the whole bug.
    const schema = compileExtractSchema({
      name: 'invoice',
      schema: {
        type: 'object',
        properties: {
          po: { 'type': 'string', 'x-ref': 'purchase-order' },
          note: { type: 'string' },
        },
        required: ['po'],
      },
    })

    // Still true, and still for the stated reason: presence is the validator's job and it has
    // already run, so an optional field the host did not require is not something to refuse
    // twice. A non-string is the same case, and the compiler already refused a schema
    // declaring one.
    const absent = collectReferences(schema, { note: 'no po on this one' })
    assert.lengthOf(absent.dialable, 0)
    assert.lengthOf(absent.empty, 0, 'absent is not empty, which is the distinction')
    const wrongType = collectReferences(schema, { po: 42 })
    assert.lengthOf(wrongType.dialable, 0)
    assert.lengthOf(wrongType.empty, 0)

    const present = collectReferences(schema, { po: 'PO-1' })
    assert.lengthOf(present.dialable, 1)

    // THE THIRD CASE, with the host's own `required` carried out of the schema compiler.
    const blank = collectReferences(schema, { po: '' })
    assert.lengthOf(blank.dialable, 0, 'and it is never dialed, which is deliberate')
    assert.deepEqual(blank.empty, [{ path: 'po', kind: 'purchase-order', required: true }])
  })

  test('required-ness comes off the PARENT, because that is where JSON Schema keeps it', ({
    assert,
  }) => {
    // The field itself carries no trace of being required, so the compiler is the only place
    // that can see it and the request path has no way to ask.
    //
    // THE THIRD ROW IS WHY THE `items` LEVEL INHERITS, AND THE SECOND IS WHY INHERITING IS NOT
    // ENOUGH ON ITS OWN. `tables` is a required array OF identifiers, so its `items` node IS
    // the reference field and the array's own requiredness is the only statement there is about
    // it. `lines` is a required array of OBJECTS, and `lines[].sku` is required only if
    // `items.required` names it, which it does not: a required array does not make its
    // elements' properties required, and the properties level recomputes from its own
    // `required` rather than inheriting. A first version of this case asserted `true` there and
    // the walk was right.
    const schema = compileExtractSchema({
      name: 'order',
      schema: {
        type: 'object',
        properties: {
          po: { 'type': 'string', 'x-ref': 'purchase-order' },
          lines: {
            type: 'array',
            items: {
              type: 'object',
              properties: { sku: { 'type': 'string', 'x-ref': 'part' } },
            },
          },
          tables: { type: 'array', items: { 'type': 'string', 'x-ref': 'table' } },
        },
        required: ['lines', 'tables'],
      },
    })

    assert.deepEqual(
      schema.referenceFields.map((field) => `${field.path}:${String(field.required)}`),
      ['po:false', 'lines[].sku:false', 'tables[]:true']
    )
  })
})

test.group('the reference gate: the verdict', () => {
  test('an answer whose references all resolve passes, content-free', async ({ assert }) => {
    const verdict = await resolve({ references: many(3), resolver: () => true })

    assert.isTrue(verdict.ok)
    if (!verdict.ok) return
    // What comes back is a path and a kind per reference. The VALUE stays behind: it
    // is the untrusted string that might be somebody's account number, and this list
    // is what the audit trail is built from.
    // `how` rides along as of X7(d), and asserting the WHOLE object rather than the two
    // fields is deliberate: this case is the one that pins the list content-free, so a
    // property added upstream has to be admitted here before it can reach an audit trail.
    assert.deepEqual(
      [...verdict.resolved],
      [
        { path: 'lines[].sku', kind: 'part', how: 'resolved' },
        { path: 'lines[].sku', kind: 'part', how: 'resolved' },
        { path: 'lines[].sku', kind: 'part', how: 'resolved' },
      ]
    )
  })

  test('an optional field answered EMPTY ships, recorded, with nothing dialed', async ({
    assert,
  }) => {
    // X7(d)'s other arm, and the one the user's decision of 2026-11-23 left as record-and-ship:
    // a blank on a field the host did not require is a field the model left alone, which is
    // ordinary. What changed is that it is no longer INVISIBLE. The resolver is not called for
    // it, because a lookup for the empty identifier is a question the host never asked and
    // whose answer either way would be wrong to record.
    let dialed = 0
    const verdict = await resolve({
      references: [],
      empty: [{ path: 'po', kind: 'purchase-order', required: false }],
      resolver: () => {
        dialed++
        return true
      },
    })

    assert.isTrue(verdict.ok)
    if (!verdict.ok) return
    assert.equal(dialed, 0, 'the host resolver is never handed an empty identifier')
    assert.deepEqual(
      [...verdict.resolved],
      [{ path: 'po', kind: 'purchase-order', how: 'present_empty' }]
    )
  })

  test('a REQUIRED field answered empty refuses the answer, without dialing', async ({
    assert,
  }) => {
    // The user's decision of 2026-11-23, taking `06-extraction.md` section 8's recommendation
    // in its own words: a required identifier that is empty is an unresolved identifier. It
    // refuses before the budget and before any dial, because nothing about it needs the host
    // and spending a lookup to find out would charge an operator for the model's omission.
    let dialed = 0
    const verdict = await resolve({
      references: many(2),
      empty: [{ path: 'po', kind: 'purchase-order', required: true }],
      resolver: () => {
        dialed++
        return true
      },
    })

    assert.isFalse(verdict.ok)
    if (verdict.ok) return
    // Narrowed on `reason` rather than asserted on it, because `at` rides on that arm alone:
    // the verdict union is what keeps a caller from reading a path off `over_budget`.
    assert.equal(verdict.reason, 'unresolved')
    if (verdict.reason !== 'unresolved') return
    assert.deepEqual(verdict.at, { path: 'po', kind: 'purchase-order' })
    assert.equal(dialed, 0, 'and the other two references were never paid for either')
    // Content-free, like every other refusal here: a path and a kind, never the value.
    assert.notInclude(verdict.detail, 'P-0')
  })

  test('the host is told which tenant and which schema it is answering for', async ({ assert }) => {
    const seen: AIReferenceContext[] = []
    await resolve({
      references: many(1),
      resolver: (_r, context) => {
        seen.push(context)
        return true
      },
    })

    assert.lengthOf(seen, 1)
    assert.equal(seen[0]!.tenantId, 'tenant-1')
    assert.equal(seen[0]!.schemaName, 'invoice')
  })

  test('a lookup that says no refuses the answer, naming the field and never the value', async ({
    assert,
  }) => {
    const verdict = await resolve({
      references: [{ path: 'poNumber', kind: 'purchase-order', value: 'PO-SECRET-1' }],
      resolver: () => false,
    })

    assert.isFalse(verdict.ok)
    if (verdict.ok) return
    assert.equal(verdict.reason, 'unresolved')
    if (verdict.reason !== 'unresolved') return
    assert.deepEqual(verdict.at, { path: 'poNumber', kind: 'purchase-order' })
    assert.notInclude(verdict.detail, 'PO-SECRET-1')
  })

  test('anything that is not a yes is a no', async ({ assert }) => {
    // A resolver that answered with a truthy string, a null, or nothing at all has
    // not said the reference exists. Reading those as yes is the shape of bug that
    // ships a fail-open gate: it looks like it is checking, and it admits.
    for (const answer of ['yes', 1, null, undefined, {}]) {
      const verdict = await resolve({
        references: many(1),
        resolver: () => answer as unknown as boolean,
      })
      assert.isFalse(verdict.ok, `admitted ${JSON.stringify(answer) ?? 'undefined'}`)
      if (verdict.ok) continue
      assert.equal(verdict.reason, 'unresolved')
    }
  })

  test('a resolver that throws is the host’s rail, not the model’s answer', async ({ assert }) => {
    const verdict = await resolve({
      references: many(1),
      resolver: () => {
        throw new Error('connection pool exhausted')
      },
    })

    assert.isFalse(verdict.ok)
    if (verdict.ok) return
    // Deliberately NOT `unresolved`. It becomes a 503 the caller may retry, and an
    // operator reading it goes and looks at their own lookup instead of at the
    // vendor. Still fail-closed: the answer does not ship either way.
    assert.equal(verdict.reason, 'unavailable')
  })

  test('no references at all is a pass that costs nothing', async ({ assert }) => {
    let calls = 0
    const verdict = await resolve({
      references: [],
      resolver: () => {
        calls++
        return true
      },
    })

    assert.isTrue(verdict.ok)
    assert.equal(calls, 0)
  })
})

test.group('the reference gate: the three bounds', () => {
  test('an answer over the budget is refused before a single lookup is dialed', async ({
    assert,
  }) => {
    let calls = 0
    const verdict = await resolve({
      references: many(settings.maxReferences + 1),
      resolver: () => {
        calls++
        return true
      },
    })

    assert.isFalse(verdict.ok)
    if (verdict.ok) return
    assert.equal(verdict.reason, 'over_budget')
    // The whole point of the ordering. Refusing after resolving a prefix would both
    // spend the lookups and report that everything resolved about an answer nobody
    // finished checking, which is the amplification this bound exists to stop.
    assert.equal(calls, 0)
  })

  test('never more lookups in flight than the deployment allows', async ({ assert }) => {
    let inFlight = 0
    let peak = 0
    const bounded = resolveReferenceSettings({ referenceConcurrency: 3, referenceTimeoutMs: 5_000 })

    const verdict = await resolve({
      references: many(12),
      settings: bounded,
      resolver: async () => {
        inFlight++
        peak = Math.max(peak, inFlight)
        await sleep(10)
        inFlight--
        return true
      },
    })

    assert.isTrue(verdict.ok)
    // Both directions matter. Over three would be a pool nobody chose pointed at the
    // host's database; under three would mean the fan-out silently serialized, and a
    // document with a thousand line items would then time out rather than resolve.
    assert.equal(peak, 3)
  })

  test('the deadline is total, not per lookup', async ({ assert }) => {
    // Ten lookups of 50ms, one at a time, is half a second of work under a 100ms
    // budget. A per-lookup deadline would admit every one of them and hand the
    // client the sum; this returns at the deadline instead.
    const impatient = resolveReferenceSettings({
      referenceConcurrency: 1,
      referenceTimeoutMs: 100,
    })
    const startedAt = Date.now()
    const verdict = await resolve({
      references: many(10),
      settings: impatient,
      resolver: async () => {
        await sleep(50)
        return true
      },
    })
    const elapsed = Date.now() - startedAt

    assert.isFalse(verdict.ok)
    if (verdict.ok) return
    assert.equal(verdict.reason, 'unavailable')
    // A wide margin on purpose: the assertion is about the shape of the bound, not
    // about this machine's timers. 500ms is the serial sum, so anything comfortably
    // under it proves the total deadline fired rather than each lookup's own.
    assert.isBelow(elapsed, 400)
  })

  test('a resolver that hangs cannot hold the request open', async ({ assert }) => {
    const patient = resolveReferenceSettings({ referenceTimeoutMs: 50 })
    let handed: AbortSignal | undefined

    const verdict = await resolve({
      references: many(1),
      settings: patient,
      resolver: (_r, context) => {
        handed = context.signal
        return new Promise<boolean>(() => {})
      },
    })

    assert.isFalse(verdict.ok)
    if (verdict.ok) return
    assert.equal(verdict.reason, 'unavailable')
    // The deadline is enforced by racing it either way, but a query nobody cancelled
    // keeps running against the host's own pool long after the request is gone. So
    // the signal a resolver is handed has to have fired.
    assert.isTrue(handed?.aborted)
  })

  test('a client that disconnected stops the lookups too', async ({ assert }) => {
    const controller = new AbortController()
    controller.abort()

    let calls = 0
    const verdict = await resolveReferences({
      references: { dialable: many(2), empty: [] },
      resolver: () => {
        calls++
        return true
      },
      settings,
      tenantId: 'tenant-1',
      schemaName: 'invoice',
      signal: controller.signal,
    })

    assert.isFalse(verdict.ok)
    if (verdict.ok) return
    assert.equal(verdict.reason, 'unavailable')
    assert.equal(calls, 0)
  })
})

test.group('the reference gate: the deployment’s numbers', () => {
  test('defaults are the shipped ones', ({ assert }) => {
    assert.deepEqual(resolveReferenceSettings(undefined), {
      maxReferences: 16,
      concurrency: 4,
      timeoutMs: 2_000,
    })
  })

  test('a number over the ceiling clamps rather than running what was written', ({ assert }) => {
    // Boot validation refuses these outright; this is the backstop for a value that
    // reaches the gate without passing through it, and it clamps DOWN in every case
    // because every one of these numbers is a bound on load against the host.
    assert.deepEqual(
      resolveReferenceSettings({
        maxReferences: 5_000,
        referenceConcurrency: 500,
        referenceTimeoutMs: 600_000,
      }),
      { maxReferences: 64, concurrency: 16, timeoutMs: 30_000 }
    )
  })

  test('zero, a fraction and nonsense all land somewhere runnable', ({ assert }) => {
    assert.deepEqual(
      resolveReferenceSettings({
        maxReferences: 0,
        referenceConcurrency: 2.9,
        referenceTimeoutMs: Number.NaN,
      }),
      // Zero references would refuse every marked answer while looking like a bound,
      // a fraction truncates, and a number that is not one falls back to the default
      // rather than to zero.
      { maxReferences: 1, concurrency: 2, timeoutMs: 2_000 }
    )
  })
})

/**
 * Array nesting, which is where the reader and the compiler used to disagree.
 *
 * The compile walk appends one `[]` per `items` level, so a reference inside an array
 * of arrays compiles to `tables[][]`. The reader re-derived the hops by splitting the
 * dotted string and stripped exactly one suffix, so it went looking for a property
 * literally named `tables[]`, found nothing, and returned. The gate then reported that
 * the answer carried no identifiers, which is an affirmative statement, and a false
 * one, on a control whose contract is that every marked field is checked before the
 * answer ships.
 *
 * The reader no longer parses anything: the compiler emits the hops. These pin that
 * the two agree at every nesting depth, in both directions.
 */
test.group('the reference gate: references under array nesting', () => {
  const nested = (depth: number) => {
    let node: Record<string, unknown> = { 'type': 'string', 'x-ref': 'sku' }
    for (let i = 0; i < depth; i++) node = { type: 'array', items: node }
    return compileExtractSchema({
      name: 'catalogue',
      schema: { type: 'object', properties: { tables: node }, required: ['tables'] },
    })
  }

  test('a reference one array deep is collected', ({ assert }) => {
    const refs = collectReferences(nested(1), { tables: ['A-1', 'A-2'] })
    assert.deepEqual(
      refs.dialable.map((r) => r.value),
      ['A-1', 'A-2']
    )
  })

  test('a reference TWO arrays deep is collected, one per leaf', ({ assert }) => {
    // The defect. Before the compiler emitted the hops this returned [].
    const refs = collectReferences(nested(2), { tables: [['A-1', 'A-2'], ['B-1']] })
    assert.deepEqual(
      refs.dialable.map((r) => r.value),
      ['A-1', 'A-2', 'B-1']
    )
    // The reported path is still the compiled string, because that is what the audit
    // note and the guard metadata quote.
    assert.deepEqual(new Set(refs.dialable.map((r) => r.path)), new Set(['tables[][]']))
  })

  test('a reference THREE arrays deep is collected', ({ assert }) => {
    // ANTI-INERT for a fix that only added one more level. The reader peels a depth,
    // it does not special-case two.
    const refs = collectReferences(nested(3), { tables: [[['A-1']], [['B-1', 'B-2']]] })
    assert.deepEqual(
      refs.dialable.map((r) => r.value),
      ['A-1', 'B-1', 'B-2']
    )
  })

  test('a shape that is not the nesting the schema declares collects nothing, quietly', ({
    assert,
  }) => {
    // The other direction: the walk must not start inventing references out of a
    // shallower answer. Presence is the validator's job and it has already run.
    assert.lengthOf(collectReferences(nested(2), { tables: ['A-1'] }).dialable, 0)
    assert.lengthOf(collectReferences(nested(2), { tables: [] }).dialable, 0)
    assert.lengthOf(collectReferences(nested(2), {}).dialable, 0)
  })

  test('nesting under a named property still reads the property first', ({ assert }) => {
    const schema = compileExtractSchema({
      name: 'catalogue',
      schema: {
        type: 'object',
        properties: {
          page: {
            type: 'object',
            properties: {
              rows: {
                type: 'array',
                items: { type: 'array', items: { 'type': 'string', 'x-ref': 'sku' } },
              },
            },
          },
        },
      },
    })
    const refs = collectReferences(schema, { page: { rows: [['A-1'], ['B-1']] } })
    assert.deepEqual(
      refs.dialable.map((r) => r.value),
      ['A-1', 'B-1']
    )
    assert.deepEqual(new Set(refs.dialable.map((r) => r.path)), new Set(['page.rows[][]']))
  })
})
