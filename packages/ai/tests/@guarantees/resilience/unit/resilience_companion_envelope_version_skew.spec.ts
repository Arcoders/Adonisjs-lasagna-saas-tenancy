import { test } from '@japa/runner'
import {
  COMPANION_ENVELOPE_VERSION,
  COMPANION_READABLE_ENVELOPE_VERSIONS,
  parseCompanionSession,
  serializeCompanionSession,
} from '../../../../src/companion/companion_envelope.js'

/**
 * What a rolling deploy does to a session somebody is holding a phone for.
 *
 * Two builds serve at once for minutes. The rule the package already has is that an
 * unknown storage version is a clean miss and never a partial interpretation, and it
 * is right: a build that reads the fields it recognises silently drops the one the
 * newer build added.
 *
 * This envelope keeps that rule and separates the version it WRITES from the set it
 * can READ, which the idempotency store does not need to do because its entries live
 * sixty seconds. Here a single literal would tell a person that the document they
 * just photographed does not exist, so a version joins the readable set one deploy
 * before it becomes the write version.
 */

const RECORD = {
  owner: 'f'.repeat(64),
  principalHash: 'a'.repeat(64),
  openedAt: 1_700_000_000_000,
  expiresAt: 1_700_000_300_000,
  rev: 1,
  payload: {
    mediaType: 'image/png',
    data: 'aGVsbG8=',
    byteLength: 5,
    receivedAt: 1_700_000_100_000,
  },
}

test.group('resilience: the companion envelope survives a rolling deploy', () => {
  test('what this build writes, this build reads back exactly', ({ assert }) => {
    const parsed = parseCompanionSession(serializeCompanionSession(RECORD))
    assert.deepEqual(parsed, { v: COMPANION_ENVELOPE_VERSION, ...RECORD })
  })

  test('the write version is always in the readable set', ({ assert }) => {
    // The anti-inert half, and it is not a tautology: the two are separate
    // declarations precisely so they can differ during a rollout, and the direction
    // that is safe is readable ⊇ {write}. Shrinking the readable set below the write
    // version makes a session this very process wrote unreadable to itself.
    assert.isTrue(
      COMPANION_READABLE_ENVELOPE_VERSIONS.has(COMPANION_ENVELOPE_VERSION),
      'a build that cannot read what it writes has no session at all'
    )
  })

  test('a version outside the readable set is a clean miss, not a partial read', ({ assert }) => {
    const future = JSON.stringify({ ...RECORD, v: COMPANION_ENVELOPE_VERSION + 1 })
    assert.isNull(parseCompanionSession(future))
    // And the caller's contract, stated where it is decided: null means "this build
    // cannot read that". It must not be confused with "there is no session", which
    // is what makes the difference between a delay and telling somebody their
    // document is gone.
    assert.isNull(parseCompanionSession(JSON.stringify({ ...RECORD, v: 0 })))
    assert.isNull(parseCompanionSession(JSON.stringify({ ...RECORD, v: '1' })))
  })

  test('every shape violation is null, and the parse never throws', ({ assert }) => {
    const cases: unknown[] = [
      null,
      '',
      'not json',
      '[]',
      '"a string"',
      '42',
      JSON.stringify({ ...RECORD }), // no v at all
      JSON.stringify({ ...RECORD, v: 1, owner: '' }),
      JSON.stringify({ ...RECORD, v: 1, owner: 42 }),
      JSON.stringify({ ...RECORD, v: 1, principalHash: 7 }),
      JSON.stringify({ ...RECORD, v: 1, openedAt: 0 }),
      JSON.stringify({ ...RECORD, v: 1, openedAt: -1 }),
      JSON.stringify({ ...RECORD, v: 1, expiresAt: Number.NaN }),
      JSON.stringify({ ...RECORD, v: 1, expiresAt: 1e21 }),
      JSON.stringify({ ...RECORD, v: 1, rev: -1 }),
      JSON.stringify({ ...RECORD, v: 1, rev: 1.5 }),
      JSON.stringify({ ...RECORD, v: 1, payload: 'a string' }),
      JSON.stringify({ ...RECORD, v: 1, payload: [] }),
      JSON.stringify({ ...RECORD, v: 1, payload: { ...RECORD.payload, mediaType: '' } }),
      JSON.stringify({ ...RECORD, v: 1, payload: { ...RECORD.payload, data: 42 } }),
      JSON.stringify({ ...RECORD, v: 1, payload: { ...RECORD.payload, byteLength: -1 } }),
      JSON.stringify({ ...RECORD, v: 1, payload: { ...RECORD.payload, receivedAt: 'now' } }),
    ]
    for (const raw of cases) {
      assert.doesNotThrow(() => parseCompanionSession(raw as string), `threw on ${String(raw)}`)
      assert.isNull(parseCompanionSession(raw as string), `should be null: ${String(raw)}`)
    }
  })

  test('a session with no payload yet is readable, and says so', ({ assert }) => {
    // The distinction the parse spends two return values on: "there is no payload"
    // is a legitimate state a session spends most of its life in, and it must not
    // read as "this record is corrupt". Getting it wrong the other way would refuse
    // every session between opening and the phone posting, which is all of them.
    const waiting = parseCompanionSession(serializeCompanionSession({ ...RECORD, payload: null }))
    assert.isNotNull(waiting)
    assert.isNull(waiting!.payload)
    assert.equal(waiting!.owner, RECORD.owner)
  })

  test('a null principal hash is a value, not a violation', ({ assert }) => {
    const parsed = parseCompanionSession(
      serializeCompanionSession({ ...RECORD, principalHash: null })
    )
    assert.isNotNull(parsed)
    assert.isNull(parsed!.principalHash)
  })

  test('the serializer is the only writer, so v can never be forgotten', ({ assert }) => {
    // Written as a property of the OUTPUT rather than a promise in a comment: every
    // string this module produces carries a version, whatever the caller passed.
    const raw = serializeCompanionSession({ ...RECORD, payload: null })
    assert.equal(JSON.parse(raw).v, COMPANION_ENVELOPE_VERSION)
    // Even when a caller hands it a stale v of its own, the serializer's wins,
    // because the field is written before the spread.
    const sneaky = serializeCompanionSession({ v: 99, ...RECORD } as never)
    assert.equal(JSON.parse(sneaky).v, COMPANION_ENVELOPE_VERSION)
  })
})
