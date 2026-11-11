import { test } from '@japa/runner'
import {
  buildReplicationBatch,
  laggingTenantCount,
  replicationLag,
  validateReceipt,
  worstReplicationLag,
} from '../../../../src/services/audit_replication.js'
import { auditEntryToRecord, toNdjsonLine } from '../../../../src/utils/ai_audit_export.js'
import {
  DEFAULT_AI_AUDIT_EXPORT_BATCH_SIZE,
  DEFAULT_AI_AUDIT_REPLICATION_BATCH_SIZE,
} from '../../../../src/config/constants.js'
import type { AiAuditEntry } from '../../../../src/services/ai_audit_writer.js'

/**
 * Byte-identity is what makes replication worth shipping over "just export to a file".
 *
 * The off-site copy is verified by the SAME `tenant:ai:audit:verify` walk that verifies
 * the live chain: recompute each row's checksum, link through the exported
 * `prevChecksum`, needing nothing live. That only holds while the replicated bytes are
 * exactly the export's bytes. The moment replication grows its own serialization, the
 * off-site copy becomes a second format that has to be trusted on its own terms, and
 * "verify the copy the same way" stops being true without anything going red.
 *
 * So this asserts the bytes against the export's own two functions rather than against
 * a hand-written fixture. A fixture would drift the day either side changed and would
 * quietly agree with whichever one broke.
 */

function entry(seq: number, over: Partial<AiAuditEntry> = {}): AiAuditEntry {
  return {
    id: `row-${seq}`,
    tenantId: 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d',
    seq,
    checksum: String(seq).padStart(64, '0'),
    prevChecksum: seq === 1 ? null : String(seq - 1).padStart(64, '0'),
    op: 'chat',
    outcome: 'completed',
    // A value carrying the characters a naive serializer mangles: quotes, a comma, a
    // newline and a non-ASCII glyph. If replication ever hand-rolled its emitter, this
    // is the row that would diverge first.
    reason: 'he said "ok", then\nthe stream ended — ✅',
    principalHash: 'p'.repeat(64),
    sourceHash: null,
    provider: 'claude',
    model: 'claude-opus-4-8',
    tokens: 10,
    fragments: 2,
    embeddingsCount: 0,
    dimension: 0,
    matchCount: 0,
    idempotentReplay: false,
    occurredAt: '2026-07-28T00:00:00.000Z',
    fieldsVersion: 2,
    modelVersion: null,
    latencyMs: 41,
    estimatedCostMicros: 1200,
    actualCostMicros: 900,
    policyDigest: null,
    derivation: null,
    ...over,
  }
}

const TENANT = entry(1).tenantId

/** What `tenant:ai:audit:export --format=ndjson` writes for these rows, by construction. */
function exportBytes(entries: readonly AiAuditEntry[]): string {
  return entries.map((e) => `${toNdjsonLine(auditEntryToRecord(e))}\n`).join('')
}

test.group('behavior: a replication batch is byte-identical to the export', () => {
  test('the batch bytes equal what the export writes over the same range', ({ assert }) => {
    const entries = [entry(1), entry(2), entry(3)]

    const built = buildReplicationBatch(TENANT, entries)!

    assert.equal(built.batch.ndjson, exportBytes(entries))
    // Including the trailing newline. An off-site file whose last line is unterminated
    // is a different file, and a line-by-line re-walk is exactly where that shows up.
    assert.isTrue(built.batch.ndjson.endsWith('\n'))
    assert.lengthOf(built.batch.ndjson.trimEnd().split('\n'), 3)
  })

  test('the batch names the range it actually contains', ({ assert }) => {
    const built = buildReplicationBatch(TENANT, [entry(7), entry(8), entry(9)])!

    assert.equal(built.batch.fromSeq, 7)
    assert.equal(built.batch.toSeq, 9)
    assert.equal(built.rowCount, 3)
    // The anchor is the LAST row's checksum: the chain head this batch carries the
    // evidence up to, and the value the checkpoint stores beside the receipt.
    assert.equal(built.batch.headChecksum, entry(9).checksum)
  })

  test('an empty range is nothing to do, not a failure', ({ assert }) => {
    // The ordinary state of a healthy cron: it runs, there is nothing new, it exits 0.
    assert.isNull(buildReplicationBatch(TENANT, []))
  })

  test('rows from another tenant or out of order are refused, never batched', ({ assert }) => {
    // Both would produce a batch whose fromSeq/toSeq describe a range the bytes do not
    // contain, and a checkpoint advanced on that basis records rows as off-site that
    // never were.
    assert.throws(
      () => buildReplicationBatch(TENANT, [entry(1), entry(2, { tenantId: 'other-tenant' })]),
      /mixes tenants/
    )
    assert.throws(() => buildReplicationBatch(TENANT, [entry(2), entry(1)]), /not in chain order/)
    assert.throws(() => buildReplicationBatch(TENANT, [entry(2), entry(2)]), /not in chain order/)
  })
})

test.group('behavior: a receipt is bounded and stored, never parsed', () => {
  test('any non-empty bounded string is accepted and trimmed', ({ assert }) => {
    // An S3 version id, a ledger digest and a URL have nothing in common, so guessing
    // at their structure would reject working destinations for no reason.
    for (const raw of ['v1.aBcD', 'sha256:deadbeef', 'https://worm.example/obj/1?v=9']) {
      const verdict = validateReceipt({ receipt: raw })
      assert.isTrue(verdict.ok)
      assert.equal((verdict as { receipt: string }).receipt, raw)
    }
    assert.deepEqual(validateReceipt({ receipt: '  padded  ' }), { ok: true, receipt: 'padded' })
  })

  test('absent, blank, non-string and oversized receipts are all refused', ({ assert }) => {
    assert.isFalse(validateReceipt({}).ok)
    assert.isFalse(validateReceipt(null).ok)
    assert.isFalse(validateReceipt({ receipt: '' }).ok)
    assert.isFalse(validateReceipt({ receipt: '\t \n' }).ok)
    assert.isFalse(validateReceipt({ receipt: 7 }).ok)
    // Bounded because it is PERSISTED: an unbounded string from an external system is
    // how a checkpoint table becomes somewhere to put a megabyte.
    assert.isTrue(validateReceipt({ receipt: 'x'.repeat(512) }).ok)
    assert.isFalse(validateReceipt({ receipt: 'x'.repeat(513) }).ok)
  })
})

test.group('behavior: replication lag arithmetic', () => {
  test('lag is committed minus confirmed, and never negative', ({ assert }) => {
    assert.equal(replicationLag({ tenantId: 't', headSeq: 10, replicatedSeq: 4 }), 6)
    assert.equal(replicationLag({ tenantId: 't', headSeq: 10, replicatedSeq: 10 }), 0)
    // A mark ahead of the head means rows were replicated and then removed from this
    // box. Strange, but not NEGATIVE exposure, and a gauge that went below zero would
    // stop meaning "how much is only here".
    assert.equal(replicationLag({ tenantId: 't', headSeq: 3, replicatedSeq: 9 }), 0)
    // Never replicated reads as fully exposed, which is the honest reading.
    assert.equal(replicationLag({ tenantId: 't', headSeq: 5, replicatedSeq: 0 }), 5)
  })

  test('the fleet numbers are a worst case and a count, never a per-tenant series', ({
    assert,
  }) => {
    const positions = [
      { tenantId: 'a', headSeq: 10, replicatedSeq: 10 },
      { tenantId: 'b', headSeq: 20, replicatedSeq: 5 },
      { tenantId: 'c', headSeq: 7, replicatedSeq: 6 },
    ]
    // The alert an operator wants is "is anything falling behind", which the maximum
    // answers exactly, without the scrape fanning out per tenant.
    assert.equal(worstReplicationLag(positions), 15)
    assert.equal(laggingTenantCount(positions), 2)
    assert.equal(worstReplicationLag([]), 0)
    assert.equal(laggingTenantCount([]), 0)
  })
})

test.group('architectural: the replication batch size is coupled to the export', () => {
  test('replicating and exporting use the SAME batch size', ({ assert }) => {
    // A coupled constant, on the TOOL_ACTION_LEDGER_TTL_MS precedent. Replicating in a
    // different batch size produces different file boundaries off-site, and the
    // "verify the off-site copy with the same walk" property silently stops holding
    // while every other test stays green. Splitting them has to be a red build.
    assert.equal(DEFAULT_AI_AUDIT_REPLICATION_BATCH_SIZE, DEFAULT_AI_AUDIT_EXPORT_BATCH_SIZE)
  })
})
