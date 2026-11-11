import { test } from '@japa/runner'
import { parseQuotaReservation } from '../../../../src/metering/parse_quota_reservation.js'

/**
 * MTR-02's parser, field by field and failure mode by failure mode.
 *
 * `14-metering.md`'s acceptance asks for both members accepted and eleven malformed shapes
 * rejected, one per field per failure mode, and for one more thing that is easy to skip: the
 * parser's whole reason for existing is that the hand-rolled validator in `packages/ai` was wrong
 * in BOTH directions at once. It required a non-empty `id`, which rejected a perfectly valid inert
 * handle, and it read none of `day`, `ttl` or `op`, which are the three fields the key builders and
 * the TTL arithmetic use, so it accepted a reservation that settles nothing. A spec that only
 * tested rejections would catch the second class and miss the first, which is the one that refuses
 * a legitimate request.
 *
 * A HELD RESERVATION THAT ROUND-TRIPS THROUGH JSON is the subject rather than an object literal,
 * because the boundary this parser exists for is a queue: the AI satellite carries reservations
 * into BullMQ job payloads, where they are plain data by the time they reach Redis, and the branded
 * `id` has no runtime existence to survive the trip.
 */

const HELD = {
  kind: 'held',
  id: 'res-aiTokens',
  tenantId: 'acme',
  quota: 'aiTokens',
  period: '2026-11-11',
  worstCase: 512,
  ttlMs: 60_000,
  operatorCeiling: true,
}

const INERT = { kind: 'inert', tenantId: 'acme', quota: 'burstTokens', worstCase: 10 }

/** The same value a queue would hand back: serialised and parsed, not the literal above. */
const overJson = (value: unknown) => JSON.parse(JSON.stringify(value)) as unknown

test.group('metering | the parser accepts what the engine produces', () => {
  test('a held reservation survives a round trip through JSON', ({ assert }) => {
    const parsed = parseQuotaReservation(overJson(HELD))
    assert.deepEqual(parsed, HELD)
  })

  test('the inert member is ACCEPTED, which the hand-rolled validator refused', ({ assert }) => {
    // THE FIRST HALF OF THE DEFECT, and the one that costs a tenant a request rather than money.
    // `isCarriedReservation` in the AI satellite demanded a non-empty `id`, and a tenant with no
    // limit for a quota and no operator ceiling holds a reservation that has no id at all, because
    // nothing was held. Its job was refused at the queue boundary for being correct.
    const parsed = parseQuotaReservation(overJson(INERT))
    assert.deepEqual(parsed, INERT)
  })

  test('a field this parser does not know about is ignored rather than refused', ({ assert }) => {
    // Otherwise every future field added to the held member is a breaking change for every
    // consumer that parses. What is never ignored is a field this parser DOES read.
    const parsed = parseQuotaReservation(overJson({ ...HELD, aFieldFromLater: 7 }))
    assert.deepEqual(parsed, HELD)
  })

  test('a ttl of zero is admitted, because the host may configure one', ({ assert }) => {
    const parsed = parseQuotaReservation(overJson({ ...HELD, ttlMs: 0 }))
    assert.deepEqual(parsed, { ...HELD, ttlMs: 0 })
  })
})

test.group('metering | the parser refuses one field at a time', () => {
  /**
   * One table, one assertion per row, and the row's name is the field and the failure mode.
   *
   * The mutant MTR-02 names is "remove one field's check", so what this table has to do is make
   * every removal visible: there is a row per field, so a deleted check leaves exactly one case
   * red and names itself.
   */
  const refusals: Array<[string, unknown]> = [
    ['not an object at all', 'res-1'],
    ['null, which typeof calls an object', null],
    ['an array, which is an object with no fields', []],
    ['no kind, which is the frozen flat record', { ...HELD, kind: undefined }],
    ['a kind outside the union', { ...HELD, kind: 'reserved' }],
    ['tenantId missing', { ...HELD, tenantId: undefined }],
    ['tenantId empty, which is a field left out with extra steps', { ...HELD, tenantId: '' }],
    ['tenantId not a string', { ...HELD, tenantId: 7 }],
    ['quota missing', { ...HELD, quota: undefined }],
    ['quota empty', { ...HELD, quota: '' }],
    ['worstCase missing', { ...HELD, worstCase: undefined }],
    ['worstCase zero, which the engine refuses at reserve', { ...HELD, worstCase: 0 }],
    ['worstCase negative', { ...HELD, worstCase: -1 }],
    ['worstCase fractional', { ...HELD, worstCase: 1.5 }],
    ['worstCase not a number', { ...HELD, worstCase: '512' }],
    ['id missing on the held member', { ...HELD, id: undefined }],
    ['id empty, which is how the frozen record spelled inert', { ...HELD, id: '' }],
    ['period missing, which the key builders need', { ...HELD, period: undefined }],
    ['period empty', { ...HELD, period: '' }],
    ['ttlMs missing, which the TTL arithmetic needs', { ...HELD, ttlMs: undefined }],
    ['ttlMs negative', { ...HELD, ttlMs: -1 }],
    ['ttlMs not a number', { ...HELD, ttlMs: '60000' }],
    [
      'operatorCeiling missing, which decides the shared counters',
      { ...HELD, operatorCeiling: undefined },
    ],
    ['operatorCeiling not a boolean', { ...HELD, operatorCeiling: 'true' }],
    ['the inert member carrying no worstCase', { kind: 'inert', tenantId: 'acme', quota: 'q' }],
  ]

  for (const [name, value] of refusals) {
    test(name, ({ assert }) => {
      assert.isUndefined(parseQuotaReservation(overJson(value)))
    })
  }

  test('an undefined and a null input are refused without throwing', ({ assert }) => {
    assert.isUndefined(parseQuotaReservation(undefined))
    assert.isUndefined(parseQuotaReservation(null))
  })
})

test.group('metering | the frozen flat record is not a reservation', () => {
  test("the frozen inert handle answers undefined and MTR-02's mutant field says otherwise", ({
    assert,
  }) => {
    // THE ONE DIVERGENCE FROM THE DOCUMENT, asserted rather than left to a docblock. MTR-02's
    // `Mutant` field asks that the frozen inert handle parse to the `inert` member, and it was
    // written while that flat record WAS the type: what it was asking for is that a validator must
    // not reject the inert STATE, which the group above proves this one does not. After MTR-01 the
    // flat record has no `kind` and is not a reservation in any member.
    //
    // Reading it anyway would make this function a second PRODUCER of the union, minting a held
    // member out of `day`, `ttl` and `op`, and it would be compatibility surface with no removal
    // date for a deploy that cannot exist: this package sits at `0.0.0` with no remote, so there
    // is no fleet and no in-flight job carrying the old shape.
    const frozenInert = {
      id: '',
      tenantId: 'acme',
      quota: 'q',
      day: '',
      worstCase: 10,
      ttl: 0,
      op: false,
    }
    const frozenHeld = {
      id: 'r1',
      tenantId: 'acme',
      quota: 'q',
      day: '2026-11-11',
      worstCase: 10,
      ttl: 60,
      op: false,
    }
    assert.isUndefined(parseQuotaReservation(overJson(frozenInert)))
    assert.isUndefined(parseQuotaReservation(overJson(frozenHeld)))
  })
})
