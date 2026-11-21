import { test } from '@japa/runner'
import { countOf } from '../../../../src/async/reported_count.js'
import { heldReservation, type HeldReservation } from '../../../helpers/quota_holds.js'
import {
  batchPayloadBytes,
  batchStopsOn,
  buildBatchJobPayload,
  parseBatchJobPayload,
  resolveBatchSettings,
  summarizeBatch,
  type AiBatchJobItem,
  type BatchItemReport,
} from '../../../../src/async/batch_offload.js'
import {
  AI_QUEUE_PAYLOAD_MAX_BYTES,
  AI_MAX_BATCH_DOCUMENTS_CEILING,
  DEFAULT_MAX_BATCH_DOCUMENTS,
} from '../../../../src/config/constants.js'
import type { QuotaReservation } from '@adonisjs-lasagna/sol/metering'

/**
 * The batch payload is read by a worker out of Redis, which means it is read from
 * a place a different build wrote to, a rolling deploy half-migrated, and a person
 * with redis-cli can edit. Every test here is a shape that must not be believed.
 */

const TENANT = 'aa1e2f3c-0000-4000-8000-000000000001'

function reservation(overrides: Partial<Omit<HeldReservation, 'kind' | 'id'>> = {}) {
  return heldReservation({ tenantId: TENANT, ...overrides })
}

function item(overrides: Partial<AiBatchJobItem> = {}): AiBatchJobItem {
  return {
    source: 'contract-1',
    sourceUrl: 'https://docs.example.test/1.txt',
    metadata: {},
    tokenReservation: reservation(),
    costReservation: null,
    ...overrides,
  }
}

function payload(items: AiBatchJobItem[] = [item()]) {
  return buildBatchJobPayload({
    tenantId: TENANT,
    items,
    model: null,
    actorHash: null,
    submittedAt: '2026-08-30T10:00:00.000Z',
  })
}

test.group('batch payload: fail-closed on the way out of Redis', () => {
  test('a well-formed payload round-trips', ({ assert }) => {
    const parsed = parseBatchJobPayload(JSON.parse(JSON.stringify(payload())))
    assert.isTrue(parsed.ok)
    if (!parsed.ok) return
    assert.lengthOf(parsed.payload.items, 1)
    assert.equal(parsed.payload.items[0]!.sourceUrl, 'https://docs.example.test/1.txt')
  })

  test('an unknown key is refused BEFORE the version is looked at', ({ assert }) => {
    // The order matters and is the same as the single ingest's. A payload from a
    // future build carries both an unknown key and an unknown version; reporting
    // the version first would send somebody to look at a deploy when the real
    // news is that a field they have never seen arrived.
    const parsed = parseBatchJobPayload({ ...payload(), v: 99, documents: [] })
    assert.isFalse(parsed.ok)
    if (parsed.ok) return
    assert.include(parsed.reason, 'payload_unknown_field')
    assert.include(parsed.reason, 'documents')
  })

  test('an unsupported version is refused', ({ assert }) => {
    const parsed = parseBatchJobPayload({ ...payload(), v: 2 })
    assert.isFalse(parsed.ok)
    if (parsed.ok) return
    assert.equal(parsed.reason, 'payload_version_unsupported')
  })

  test('an empty item list is refused rather than completed with nothing', ({ assert }) => {
    // "Completed, zero documents" is a green job that did nothing, which is the
    // worst possible report because it looks like success.
    const parsed = parseBatchJobPayload({ ...payload(), items: [] })
    assert.isFalse(parsed.ok)
    if (parsed.ok) return
    assert.equal(parsed.reason, 'payload_items_invalid')
  })

  test('every item is checked, not just the first', ({ assert }) => {
    // One malformed item in a legal-looking list IS the hazard; a parser that
    // sampled would hand a fetch whatever the third element happened to hold.
    const parsed = parseBatchJobPayload(
      payload([item(), item(), item({ sourceUrl: '' as unknown as string })])
    )
    assert.isFalse(parsed.ok)
    if (parsed.ok) return
    assert.equal(parsed.reason, 'item_source_url_invalid:2')
  })

  test('an item carrying an unknown key is refused', ({ assert }) => {
    const raw = payload()
    const items = raw.items as unknown as Record<string, unknown>[]
    const parsed = parseBatchJobPayload({ ...raw, items: [{ ...items[0], input: ['text'] }] })
    assert.isFalse(parsed.ok)
    if (parsed.ok) return
    // The key that would arrive here is a document's TEXT, which is the one thing
    // the payload rule exists to keep out of Redis.
    assert.include(parsed.reason, 'item_unknown_field')
    assert.include(parsed.reason, 'input')
  })

  test('an item reservation naming ANOTHER tenant is refused', ({ assert }) => {
    // Plain data by the time it reaches Redis. A mismatched pair is either a bug
    // or somebody editing keys, and either way this item must not settle one
    // tenant's budget for another tenant's work.
    const other = 'bb1e2f3c-0000-4000-8000-000000000002'
    const parsed = parseBatchJobPayload(
      payload([item({ tokenReservation: reservation({ tenantId: other }) })])
    )
    assert.isFalse(parsed.ok)
    if (parsed.ok) return
    assert.equal(parsed.reason, 'item_token_reservation_invalid:0')
  })

  test('a cost reservation naming another tenant is refused too', ({ assert }) => {
    const other = 'bb1e2f3c-0000-4000-8000-000000000002'
    const parsed = parseBatchJobPayload(
      payload([item({ costReservation: reservation({ tenantId: other }) })])
    )
    assert.isFalse(parsed.ok)
    if (parsed.ok) return
    assert.equal(parsed.reason, 'item_cost_reservation_invalid:0')
  })

  test('a long queued batch is NOT re-bounded against maxDocuments', ({ assert }) => {
    // maxDocuments is a submit-time admission bound and it is host config, free to
    // shrink while a legally submitted batch waits. Refusing the queued work then
    // would strand a job whose money is already held, so the worker only requires
    // the list to be non-empty and well formed.
    const many = Array.from({ length: AI_MAX_BATCH_DOCUMENTS_CEILING + 5 }, (_, i) =>
      item({ source: `doc-${i}` })
    )
    const parsed = parseBatchJobPayload(payload(many))
    assert.isTrue(parsed.ok)
  })
})

test.group('batch payload: the size ceiling', () => {
  // Q7 MOVED THE PREDICATE AND THESE CASES FOLLOW IT, which is why they read the counter now. The
  // ceiling was `batchPayloadTooLarge`, attached to this payload SHAPE and called from the
  // controller, and the single-ingest submit beside it had no bound at all. What refuses now is
  // `AiIngestionQueue`'s one bounded dispatch, so the behaviour belongs to the queue's own spec and
  // what belongs here is the arithmetic these cases were always about.
  test('an ordinary batch is nowhere near it', ({ assert }) => {
    assert.isBelow(batchPayloadBytes(payload([item(), item(), item()])), AI_QUEUE_PAYLOAD_MAX_BYTES)
  })

  test('legal items with legal metadata can still be an illegal payload', ({ assert }) => {
    // The reason this ceiling exists. maxDocuments bounds the count and
    // maxMetadataBytes bounds ONE item; neither bounds their product, and Redis
    // accepts a multi-megabyte job without complaining once.
    const fat = { note: 'x'.repeat(16_000) }
    const many = Array.from({ length: 60 }, (_, i) => item({ source: `d-${i}`, metadata: fat }))
    assert.isAbove(batchPayloadBytes(payload(many)), AI_QUEUE_PAYLOAD_MAX_BYTES)
    assert.isAbove(60 * 16_000, AI_QUEUE_PAYLOAD_MAX_BYTES)
  })
})

test.group('batch settings', () => {
  test('absent config is the documented default, not zero', ({ assert }) => {
    assert.equal(resolveBatchSettings(undefined).maxDocuments, DEFAULT_MAX_BATCH_DOCUMENTS)
    assert.equal(resolveBatchSettings({}).maxDocuments, DEFAULT_MAX_BATCH_DOCUMENTS)
  })

  test('a host number is taken, and the ceiling still holds', ({ assert }) => {
    assert.equal(resolveBatchSettings({ maxDocuments: 3 }).maxDocuments, 3)
    // Boot refuses this; the clamp is the second line, for a config that reached
    // here without passing through it.
    assert.equal(
      resolveBatchSettings({ maxDocuments: 10_000 }).maxDocuments,
      AI_MAX_BATCH_DOCUMENTS_CEILING
    )
    assert.equal(resolveBatchSettings({ maxDocuments: 0 }).maxDocuments, 1)
  })
})

test.group('batch stop rule', () => {
  test('a failure about a SHARED resource stops the run', ({ assert }) => {
    for (const code of [
      'provider_circuit_open',
      'over_budget',
      'rate_limit_unavailable',
      'embedding_quota_exhausted',
      'vector_store_unavailable',
      'audit_write_failed',
      'tenant_scope_mismatch',
      'request_aborted',
    ]) {
      assert.isTrue(batchStopsOn(code), `${code} should stop the batch`)
    }
  })

  test('a failure about THIS document does not', ({ assert }) => {
    // The ordinary failure of a batch is one unreachable URL in fifty. Stopping
    // there would abandon forty-nine good documents over a typo.
    for (const code of ['doc_fetch_blocked', 'invalid_request', 'embedding_seal_failed']) {
      assert.isFalse(batchStopsOn(code), `${code} should fail one item only`)
    }
  })

  test('an unclassified failure fails one item, and the circuit is what saves us', ({ assert }) => {
    // The default direction, stated as a test so changing it is deliberate. It is
    // safe because a genuinely sick shared dependency opens the provider circuit,
    // and provider_circuit_open IS in the stop set: the first item to meet it
    // stops the run whether or not anybody classified the error underneath.
    assert.isFalse(batchStopsOn('something_nobody_has_written_yet'))
    assert.isFalse(batchStopsOn(null))
    assert.isTrue(batchStopsOn('provider_circuit_open'))
  })
})

test.group('batch summary', () => {
  test('the three item outcomes partition the total', ({ assert }) => {
    // N8 brands every count on a report row, so a fixture mints them the way production does. The
    // literals would not compile, which is the mechanism rather than an inconvenience: a raw number
    // is not a `ReportedCount`, and `countOf` is the one place one comes from.
    const reports: BatchItemReport[] = [
      { index: countOf(0), outcome: 'completed', reason: null, inserted: countOf(4) },
      { index: countOf(1), outcome: 'failed', reason: 'doc_fetch_blocked', inserted: countOf(0) },
      { index: countOf(2), outcome: 'skipped', reason: 'over_budget', inserted: countOf(0) },
      { index: countOf(3), outcome: 'skipped', reason: 'over_budget', inserted: countOf(0) },
    ]
    const summary = summarizeBatch(reports, {
      count: 4,
      inserted: 4,
      model: 'text-embed',
      dimension: 8,
    })
    assert.equal(summary.total, 4)
    assert.equal(summary.completed + summary.failed + summary.skipped, summary.total)
    assert.equal(summary.completed, 1)
    assert.equal(summary.skipped, 2)
    // The aggregate fields exist so a client reading only the shared status shape
    // still gets numbers instead of nulls.
    assert.equal(summary.count, 4)
    assert.equal(summary.model, 'text-embed')
  })
})
