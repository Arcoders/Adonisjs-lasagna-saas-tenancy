import { test } from '@japa/runner'
import {
  LIMIT_OUTCOME_KINDS,
  SETTLE_OUTCOME_KINDS,
  USAGE_OUTCOME_KINDS,
  reservationId,
  type LimitOutcome,
  type QuotaReservation,
  type SettleOutcome,
  type UsageOutcome,
} from '../../../../src/metering/types.js'

/**
 * `14-metering.md`'s four vocabularies, and the one RUNTIME thing in the module.
 *
 * WHAT THIS FILE CAN AND CANNOT WITNESS, said before the first assertion. MTR-01, MTR-03, MTR-06
 * and MTR-07 are types, and a type's guard is the compiler: the mutants those blocks name are
 * compile errors at a consumer, and the consumers are the quotas engine and the AI satellite,
 * whose own suites exercise the members against a real shape. Nothing here can re-witness that,
 * and a spec that asserted `kind === 'held'` over a literal it wrote itself would be asserting
 * that TypeScript assigns a literal to a union, which is not a property of this design.
 *
 * What IS here is the half with behaviour. `reservationId` is a published value with a refusal in
 * it, and `00-foundation.md`'s rule is that a guard nobody has watched fail is not a guard. The
 * three closed arrays are also values, and what a consumer builds on them is a total `Record`, so
 * a member added to one without the union following is the drift the pairing exists to prevent.
 */

test.group('metering | the mint refuses what is not an id', () => {
  test('a real id comes back as itself', ({ assert }) => {
    assert.equal(reservationId('01J8Z4K7'), '01J8Z4K7')
  })

  test('the empty string is refused, which is the whole point of the brand', ({ assert }) => {
    // MTR-01'S MUTANT IN THE ONE PLACE IT CAN RUN. The inert reservation used to be spelled as a
    // held one with `id: ''`, and `settle` and `release` recognised it with `if (!reservation.id)`.
    // An empty id is the member name a settle addresses inside the hold container, so it names
    // every hold or none depending on the store, and the type now has no way to carry one.
    assert.throws(() => reservationId(''), /Refusing to mint a reservation id/)
  })

  test('a non-string refused at runtime, because a parsed value arrives untyped', ({ assert }) => {
    // The signature says `string`, so this cannot happen from typed code. It can happen across a
    // JSON boundary, which is the boundary MTR-02's parser exists for, and the backstop is the
    // same defence-in-depth position `assertNever` holds for a union.
    assert.throws(() => reservationId(null as unknown as string), /Refusing to mint/)
    assert.throws(() => reservationId(7 as unknown as string), /Refusing to mint/)
  })

  test('the refusal names the value it was given', ({ assert }) => {
    // An operator reading this in a log needs to know WHAT arrived, not that something did.
    assert.throws(() => reservationId(''), /""/)
  })
})

test.group('metering | each closed array and its union carry the same members', () => {
  /**
   * The pairing, held the only way a spec can hold it: a total `Record` keyed on the array's
   * element type, whose values name a member of the union. A member added to an array without
   * the union following leaves a key with nothing to put under it, and a member added to a union
   * without the array following is a `Record` the compiler says is missing a key.
   */
  test('a settle handler keyed on the array is total over the union', ({ assert }) => {
    const handled: Record<(typeof SETTLE_OUTCOME_KINDS)[number], (o: SettleOutcome) => string> = {
      inert: () => 'nothing was held',
      settled: (o) => (o.kind === 'settled' ? `charged ${o.committedDelta}` : ''),
      reaped: () => 'the hold had already expired',
      unavailable: (o) => (o.kind === 'unavailable' ? `no ${o.dependency}` : ''),
    }
    assert.deepEqual(Object.keys(handled).sort(), [...SETTLE_OUTCOME_KINDS].sort())
    assert.equal(
      handled.settled({ kind: 'settled', committedDelta: 30, clampedBy: 0 }),
      'charged 30'
    )
    assert.equal(handled.unavailable({ kind: 'unavailable', dependency: 'redis' }), 'no redis')
  })

  test('a limit handler keeps unlimited and unknown-quota apart', ({ assert }) => {
    // MTR-06 in one assertion: these are different answers and the old shape gave both the same
    // number. A plan that declares no ceiling decided not to enforce one. A name no plan mentions
    // is a question nobody answered, and it is fail-closed where a spend would follow.
    const handled: Record<(typeof LIMIT_OUTCOME_KINDS)[number], (o: LimitOutcome) => string> = {
      'limited': (o) => (o.kind === 'limited' ? `ceiling ${o.value}` : ''),
      'unlimited': () => 'no ceiling, by decision',
      'unknown-quota': () => 'nobody declared this name',
    }
    assert.deepEqual(Object.keys(handled).sort(), [...LIMIT_OUTCOME_KINDS].sort())
    assert.notEqual(
      handled.unlimited({ kind: 'unlimited' }),
      handled['unknown-quota']({ kind: 'unknown-quota' })
    )
  })

  test('a usage handler keeps a counter of zero apart from a counter nobody read', ({ assert }) => {
    // MTR-07, which is the ledger's F4. `read` with `value: 0` is a store that holds no key yet,
    // and `unavailable` is a store that could not be reached. The second has no `value` field at
    // all, so the zero the frozen engine returned for it has nowhere left to live.
    const handled: Record<
      (typeof USAGE_OUTCOME_KINDS)[number],
      (o: UsageOutcome) => number | null
    > = {
      'read': (o) => (o.kind === 'read' ? o.value : null),
      'unknown-quota': () => null,
      'unavailable': () => null,
    }
    assert.deepEqual(Object.keys(handled).sort(), [...USAGE_OUTCOME_KINDS].sort())
    assert.equal(handled.read({ kind: 'read', value: 0 }), 0)
    assert.isNull(handled.unavailable({ kind: 'unavailable', dependency: 'redis' }))
  })
})

test.group(
  'metering | the reservation union is read without narrowing where both members agree',
  () => {
    test('worstCase is on both members, so a caller that only wants the size narrows nothing', ({
      assert,
    }) => {
      // MTR-01'S NULL MUTANT, and it has to stay green. `worstCase`, `tenantId` and `quota` are
      // common to both members on purpose: a caller that only wants to know how much was held
      // reads one field and never learns there are two members, and a caller that settles cannot
      // avoid learning it.
      const inert: QuotaReservation = {
        kind: 'inert',
        tenantId: 'acme',
        quota: 'aiTokens',
        worstCase: 10,
      }
      const held: QuotaReservation = {
        kind: 'held',
        id: reservationId('hold-1'),
        tenantId: 'acme',
        quota: 'aiTokens',
        period: '2026-11-11',
        worstCase: 10,
        ttlMs: 60_000,
        operatorCeiling: false,
      }
      const sizes = [inert, held].map((reservation) => reservation.worstCase)
      assert.deepEqual(sizes, [10, 10])
    })
  }
)
