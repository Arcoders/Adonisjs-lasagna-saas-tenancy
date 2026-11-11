import { test } from '@japa/runner'
import { heldReservation } from '../../../helpers/quota_holds.js'
import {
  buildIngestionJobPayload,
  offloadConflictsWithInlineInput,
  parseIngestionJobPayload,
  resolveIngestionOffload,
  shouldOffload,
} from '../../../../src/services/ingestion_offload.js'
import { AI_INGESTION_PAYLOAD_FIELDS } from '../../../../src/config/constants.js'

/**
 * The queue must not become a copy of every document a tenant ingests, and it
 * must not become a way around the SSRF pin.
 *
 * Both are properties of ONE thing, the closed payload field set, which is why
 * they are asserted together here. Document text is absent because Redis would
 * otherwise hold up to half a megabyte of tenant documents per job under a
 * retention nobody configured. A resolved IP address is absent because carrying
 * the submit-time resolution into the job is textbook DNS rebinding: a name that
 * resolves public when the request arrives is free to resolve link-local by the
 * time a worker runs, and a pin only means anything applied at the connection.
 *
 * The second one is the reason the assertion is on the FIELD SET rather than on
 * one call site. Adding `resolvedAddress` would look like an optimization to
 * whoever wrote it, and this spec is what makes it a red gate instead.
 */

const RESERVATION = heldReservation({
  id: 'res-1',
  tenantId: 'tenant-1',
  period: '2026-07-28',
  worstCase: 512,
  ttlMs: 60,
  operatorCeiling: true,
})

const payload = () =>
  buildIngestionJobPayload({
    tenantId: 'tenant-1',
    source: 'doc-1',
    sourceUrl: 'https://example.test/doc.txt',
    metadata: { kind: 'policy' },
    model: null,
    actorHash: 'actor-hash',
    tokenReservation: RESERVATION,
    costReservation: null,
    submittedAt: '2026-07-28T00:00:00.000Z',
  })

const ON = resolveIngestionOffload({ enabled: true })
const OFF = resolveIngestionOffload(undefined)

test.group('security: the ingestion job payload carries no document text', () => {
  test('the closed field set names no text-bearing and no address field', ({ assert }) => {
    const fields = [...AI_INGESTION_PAYLOAD_FIELDS]
    for (const forbidden of ['input', 'chunks', 'content', 'document', 'text', 'body']) {
      assert.notInclude(fields, forbidden, `${forbidden} would put document text in the queue`)
    }
    for (const forbidden of ['ip', 'address', 'resolvedIp', 'resolvedAddress', 'host']) {
      assert.notInclude(
        fields,
        forbidden,
        `${forbidden} would let the job inherit a submit-time DNS resolution, defeating the SSRF pin`
      )
    }
    // The sourceUrl is carried; the RESOLUTION of it is not. That distinction is the
    // whole design, so it is asserted rather than assumed.
    assert.include(fields, 'sourceUrl')
  })

  test('a built payload serializes to exactly the closed field set', ({ assert }) => {
    const keys = Object.keys(payload()).sort()
    assert.deepEqual(keys, [...AI_INGESTION_PAYLOAD_FIELDS].sort())
  })

  test('an extra field on the way OUT of the queue is refused, never ignored', ({ assert }) => {
    // An ignored extra is how a text-bearing field arrives one day and is tolerated.
    const smuggled = { ...payload(), input: ['the whole document text'] }
    const parsed = parseIngestionJobPayload(smuggled)
    assert.isFalse(parsed.ok)
    assert.match((parsed as { reason: string }).reason, /payload_unknown_field:input/)
  })

  test('a reservation naming another tenant is refused', ({ assert }) => {
    // The holds are plain data by the time they reach Redis. A mismatched pair would
    // settle one tenant's budget for another tenant's work.
    const crossed = {
      ...payload(),
      tokenReservation: { ...RESERVATION, tenantId: 'tenant-2' },
    }
    const parsed = parseIngestionJobPayload(crossed)
    assert.isFalse(parsed.ok)
    assert.match((parsed as { reason: string }).reason, /token_reservation_invalid/)
  })

  test('a payload from a newer build is refused rather than half-understood', ({ assert }) => {
    // A rolling deploy runs both versions at once. A worker that interpreted a
    // payload it only partly understands would embed the wrong thing against a live
    // reservation.
    const parsed = parseIngestionJobPayload({ ...payload(), v: 99 })
    assert.isFalse(parsed.ok)
    assert.match((parsed as { reason: string }).reason, /payload_version_unsupported/)
  })
})

test.group('security: what the offload will and will not take', () => {
  test('off means every request stays inline, sourceUrl or not', ({ assert }) => {
    assert.isFalse(shouldOffload({ input: [], sourceUrl: 'https://example.test/d' }, OFF))
    assert.isFalse(offloadConflictsWithInlineInput({ input: ['a'], sourceUrl: 'x' }, OFF))
  })

  test('on, a sourceUrl offloads and an inline-only batch does not', ({ assert }) => {
    assert.isTrue(shouldOffload({ input: [], sourceUrl: 'https://example.test/d' }, ON))
    // An inline batch's text exists only in the request body, so there is nowhere for
    // it to travel that is not the queue. It stays inline rather than being copied.
    assert.isFalse(shouldOffload({ input: ['a', 'b'] }, ON))
  })

  test('a request carrying both is a conflict, not a silent half-ingest', ({ assert }) => {
    assert.isTrue(
      offloadConflictsWithInlineInput({ input: ['a'], sourceUrl: 'https://example.test/d' }, ON)
    )
  })
})
