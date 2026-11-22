import { test } from '@japa/runner'
import {
  resolvePredicateSettings,
  runFieldPredicates,
  selectPredicates,
} from '../../../../src/extraction/field_predicates.js'
import type { AIFieldPredicate } from '../../../../src/config/field_predicate.js'

/**
 * The host's cross-field rules, run inside the gate.
 *
 * The rules themselves are the host's business and this package will never know
 * what a total is. What is under test is everything around them: that every
 * applicable rule runs before anything is decided, that block and warn are genuinely
 * different outcomes rather than two names for one, that a rule which does not
 * answer refuses the answer instead of passing it, and that nothing a rule saw ever
 * rides out on a verdict.
 */

const idle = new AbortController().signal
const settings = resolvePredicateSettings(undefined)

const rule = (
  name: string,
  onFail: 'block' | 'warn',
  check: AIFieldPredicate['check']
): AIFieldPredicate => ({ name, onFail, check })

const run = (predicates: readonly AIFieldPredicate[], value: Record<string, unknown> = {}) =>
  runFieldPredicates({
    predicates,
    value,
    settings,
    tenantId: 'tenant-1',
    schemaName: 'invoice',
    signal: idle,
  })

const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms))

test.group('field predicates: which rules apply', () => {
  test('a rule naming no schemas applies to every one of them', ({ assert }) => {
    const everywhere = rule('no-empty-strings', 'block', () => true)
    assert.lengthOf(selectPredicates([everywhere], 'invoice'), 1)
    assert.lengthOf(selectPredicates([everywhere], 'delivery_note'), 1)
  })

  test('a rule naming schemas runs only for those', ({ assert }) => {
    const invoiceOnly: AIFieldPredicate = {
      ...rule('lines-sum-to-total', 'block', () => true),
      schemas: ['invoice', 'credit_note'],
    }
    assert.lengthOf(selectPredicates([invoiceOnly], 'invoice'), 1)
    assert.lengthOf(selectPredicates([invoiceOnly], 'credit_note'), 1)
    assert.lengthOf(selectPredicates([invoiceOnly], 'delivery_note'), 0)
  })

  test('no rules declared at all is an empty list, not a crash', ({ assert }) => {
    assert.lengthOf(selectPredicates(undefined, 'invoice'), 0)
  })

  test('selection keeps declaration order', ({ assert }) => {
    // The report is the product here, and a report whose order changes between runs
    // is one nobody can diff.
    const rules = ['a', 'b', 'c'].map((name) => rule(name, 'warn', () => true))
    assert.deepEqual(
      selectPredicates(rules, 'invoice').map((r) => r.name),
      ['a', 'b', 'c']
    )
  })
})

test.group('field predicates: the verdict', () => {
  test('an object that satisfies every rule passes, saying which ran', async ({ assert }) => {
    const verdict = await run([
      rule('lines-sum-to-total', 'block', () => true),
      rule('vat-matches-rate', 'warn', () => true),
    ])

    assert.isTrue(verdict.ok)
    if (!verdict.ok) return
    assert.deepEqual(
      [...verdict.applied],
      [
        { name: 'lines-sum-to-total', onFail: 'block', verdict: 'held' },
        { name: 'vat-matches-rate', onFail: 'warn', verdict: 'held' },
      ]
    )
  })

  test('a blocking rule that fails refuses, and names the rule', async ({ assert }) => {
    const verdict = await run([rule('lines-sum-to-total', 'block', () => false)])

    assert.isFalse(verdict.ok)
    if (verdict.ok) return
    assert.equal(verdict.reason, 'blocked')
    if (verdict.reason !== 'blocked') return
    assert.deepEqual([...verdict.failed], ['lines-sum-to-total'])
    assert.include(verdict.detail, 'lines-sum-to-total')
  })

  test('a warning rule that fails lets the answer through and is recorded', async ({ assert }) => {
    // The whole point of declaring a rule you do not yet trust enough to enforce. If
    // this refused, `warn` would be a second spelling of `block` and the option would
    // be a lie.
    const verdict = await run([rule('vat-matches-rate', 'warn', () => false)])

    assert.isTrue(verdict.ok)
    if (!verdict.ok) return
    assert.deepEqual(
      [...verdict.applied],
      [{ name: 'vat-matches-rate', onFail: 'warn', verdict: 'failed' }]
    )
  })

  test('every rule runs before anything is decided', async ({ assert }) => {
    // Stopping at the first blocking failure would be cheaper and would report less.
    // Two failures usually name one cause; one failure names three possibilities.
    const ran: string[] = []
    const track = (name: string, onFail: 'block' | 'warn', answer: boolean) =>
      rule(name, onFail, () => {
        ran.push(name)
        return answer
      })

    const verdict = await run([
      track('first-block', 'block', false),
      track('a-warn', 'warn', false),
      track('second-block', 'block', false),
      track('one-that-holds', 'block', true),
    ])

    assert.deepEqual(ran, ['first-block', 'a-warn', 'second-block', 'one-that-holds'])
    assert.isFalse(verdict.ok)
    if (verdict.ok) return
    assert.equal(verdict.reason, 'blocked')
    if (verdict.reason !== 'blocked') return
    assert.deepEqual([...verdict.failed], ['first-block', 'second-block'])
    assert.lengthOf(verdict.applied, 4, 'the warn is on the record even though it refused nothing')
  })

  test('anything that is not a yes is a no', async ({ assert }) => {
    // A rule that answered with a truthy string or returned nothing has not said the
    // object is consistent. Reading those as yes is the shape of bug that ships a
    // gate which looks like it is checking and admits.
    for (const answer of ['yes', 1, null, undefined, {}]) {
      const verdict = await run([rule('r', 'block', () => answer as unknown as boolean)])
      assert.isFalse(verdict.ok, `admitted ${JSON.stringify(answer) ?? 'undefined'}`)
    }
  })

  test('a rule that did not answer is not a rule that failed', async ({ assert }) => {
    // THE CASE ABOVE PINS THE FAIL-CLOSED HALF and this one pins what that half was
    // hiding. A non-answer on a `block` rule refuses, and must: it has not cleared
    // the answer. On a `warn` rule the answer SHIPS, and what shipped with it was
    // `held: false`, so an append-only trace recorded that the rule had run its
    // comparison and come out false. It had not run at all. The ordinary way to get
    // here is a JavaScript branch that lost its `return`, which is invisible from
    // outside the rule.
    const verdict = await run([
      rule('vat-matches-rate', 'warn', (() => undefined) as never),
      rule('lines-sum-to-total', 'warn', () => false),
    ])

    assert.isTrue(verdict.ok, 'a warn rule refuses nothing, whatever it answered')
    if (!verdict.ok) return
    assert.deepEqual(
      [...verdict.applied],
      [
        { name: 'vat-matches-rate', onFail: 'warn', verdict: 'no_answer' },
        // Beside it on purpose: a rule that really did answer no is `failed`, and
        // the two were one value before the rename.
        { name: 'lines-sum-to-total', onFail: 'warn', verdict: 'failed' },
      ]
    )
  })

  test('a non-answer on a BLOCK rule still refuses, which is the posture kept', async ({
    assert,
  }) => {
    // Written out rather than left to the loop above, because it is the one way this
    // rename could have made a host worse off: `verdict === 'failed'` reads better
    // than the total map and is fail-OPEN. A block rule exists to refuse what it has
    // not cleared, and a rule that did not answer has cleared nothing.
    const verdict = await run([rule('lines-sum-to-total', 'block', (() => undefined) as never)])
    assert.isFalse(verdict.ok)
    if (verdict.ok) return
    assert.equal(verdict.reason, 'blocked')
    if (verdict.reason !== 'blocked') return
    assert.deepEqual([...verdict.failed], ['lines-sum-to-total'])
  })

  test('a caller that goes away is not the rule failing to answer', async ({ assert }) => {
    // The three causes used to be one `catch` answering `unavailable`, so a client
    // closing a tab mid-extraction paged whoever owns the rule. The cause rides on
    // the verdict now and the controller maps it to `request_aborted`.
    const client = new AbortController()
    const pending = runFieldPredicates({
      predicates: [
        rule('slow', 'block', async () => {
          await sleep(10_000)
          return true
        }),
      ],
      value: {},
      settings,
      tenantId: 'tenant-1',
      schemaName: 'invoice',
      signal: client.signal,
    })
    client.abort()
    const verdict = await pending

    assert.isFalse(verdict.ok)
    if (verdict.ok) return
    assert.equal(verdict.reason, 'unavailable')
    if (verdict.reason !== 'unavailable') return
    assert.equal(verdict.cause, 'caller_aborted')
    assert.match(verdict.detail, /went away/)
  })

  test('the rule is handed the tenant, the schema and the object', async ({ assert }) => {
    const seen: { tenantId: string; schemaName: string; total: unknown }[] = []
    await run(
      [
        rule('r', 'warn', (value, context) => {
          seen.push({
            tenantId: context.tenantId,
            schemaName: context.schemaName,
            total: value.total,
          })
          return true
        }),
      ],
      { total: '10.00' }
    )

    assert.deepEqual(seen, [{ tenantId: 'tenant-1', schemaName: 'invoice', total: '10.00' }])
  })

  test('no rules is a pass that costs nothing', async ({ assert }) => {
    const verdict = await run([])
    assert.isTrue(verdict.ok)
    if (!verdict.ok) return
    assert.lengthOf(verdict.applied, 0)
  })
})

test.group('field predicates: a rule that does not answer', () => {
  test('a rule that throws refuses the answer, as the deployment’s own failure', async ({
    assert,
  }) => {
    const verdict = await run([
      rule('lines-sum-to-total', 'block', () => {
        throw new TypeError("Cannot read properties of undefined (reading 'amount')")
      }),
    ])

    assert.isFalse(verdict.ok)
    if (verdict.ok) return
    // Not `blocked`. The set did not finish, so no statement about the answer can be
    // made, and the caller's move is to look at the rule rather than at the model.
    assert.equal(verdict.reason, 'unavailable')
  })

  test('a rule that only warns still refuses when it throws', async ({ assert }) => {
    // Deliberate, and worth stating: `warn` describes what a FAILING rule does, not
    // what a BROKEN one does. A rule that cannot run has not observed anything, so
    // treating its crash as a recorded warning would quietly turn a bug into a
    // permanent no-op.
    const verdict = await run([
      rule('vat-matches-rate', 'warn', () => {
        throw new Error('boom')
      }),
    ])

    assert.isFalse(verdict.ok)
    if (verdict.ok) return
    assert.equal(verdict.reason, 'unavailable')
  })

  test('the deadline is total, not per rule', async ({ assert }) => {
    // Ten rules of 50ms is half a second under a 100ms budget. A per-rule deadline
    // would admit every one of them and hand the client the sum.
    const impatient = resolvePredicateSettings({ predicateTimeoutMs: 100 })
    const slow = Array.from({ length: 10 }, (_, i) =>
      rule(`r${i}`, 'block', async () => {
        await sleep(50)
        return true
      })
    )
    const startedAt = Date.now()
    const verdict = await runFieldPredicates({
      predicates: slow,
      value: {},
      settings: impatient,
      tenantId: 'tenant-1',
      schemaName: 'invoice',
      signal: idle,
    })
    const elapsed = Date.now() - startedAt

    assert.isFalse(verdict.ok)
    if (verdict.ok) return
    assert.equal(verdict.reason, 'unavailable')
    // Wide margin on purpose: the assertion is about the shape of the bound, not
    // about this machine's timers. 500ms is the serial sum.
    assert.isBelow(elapsed, 400)
  })

  test('a rule that hangs cannot hold the request open, and its signal fires', async ({
    assert,
  }) => {
    const impatient = resolvePredicateSettings({ predicateTimeoutMs: 50 })
    let handed: AbortSignal | undefined

    const verdict = await runFieldPredicates({
      predicates: [
        rule('r', 'block', (_value, context) => {
          handed = context.signal
          return new Promise<boolean>(() => {})
        }),
      ],
      value: {},
      settings: impatient,
      tenantId: 'tenant-1',
      schemaName: 'invoice',
      signal: idle,
    })

    assert.isFalse(verdict.ok)
    if (verdict.ok) return
    assert.equal(verdict.reason, 'unavailable')
    assert.isTrue(handed?.aborted)
  })

  test('a client that disconnected stops the rules too', async ({ assert }) => {
    const controller = new AbortController()
    controller.abort()

    let calls = 0
    const verdict = await runFieldPredicates({
      predicates: [
        rule('r', 'block', () => {
          calls++
          return true
        }),
      ],
      value: {},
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

test.group('field predicates: the deployment’s number', () => {
  test('the default is the shipped one', ({ assert }) => {
    assert.deepEqual(resolvePredicateSettings(undefined), { timeoutMs: 2_000 })
  })

  test('over the ceiling clamps, and nonsense falls back', ({ assert }) => {
    // Boot validation refuses these outright; this is the backstop for a value that
    // reaches the runner without passing through it.
    assert.deepEqual(resolvePredicateSettings({ predicateTimeoutMs: 600_000 }), {
      timeoutMs: 30_000,
    })
    assert.deepEqual(resolvePredicateSettings({ predicateTimeoutMs: 0 }), { timeoutMs: 1 })
    assert.deepEqual(resolvePredicateSettings({ predicateTimeoutMs: Number.NaN }), {
      timeoutMs: 2_000,
    })
  })
})
