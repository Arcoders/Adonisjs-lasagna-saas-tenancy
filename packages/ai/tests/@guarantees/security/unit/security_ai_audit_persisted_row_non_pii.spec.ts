import { test } from '@japa/runner'
import {
  PgChatAuditSink,
  PgEmbeddingAuditSink,
  PgRetrievalAuditSink,
} from '../../../../src/audit/audit_sinks.js'
import { auditPrincipalMac, auditSourceMac } from '../../../../src/audit/audit_seam.js'
import type AiAuditWriter from '../../../../src/audit/ai_audit_writer.js'
import type { AiAuditEntry, AiAuditRow } from '../../../../src/audit/ai_audit_writer.js'

/** A writer spy that captures the mapped row instead of persisting it. */
function spyWriter() {
  const rows: AiAuditRow[] = []
  const writer = {
    async append(row: AiAuditRow): Promise<AiAuditEntry> {
      rows.push(row)
      return { ...row, id: 'id', seq: 1, checksum: 'c', prevChecksum: null }
    },
  } as unknown as AiAuditWriter
  return { writer, rows }
}

/**
 * The exact non-PII column set every persisted row must carry, and nothing more.
 *
 * The canonical-fields v2 columns are here too, and each is non-PII by
 * construction: a vendor model identifier, two durations/amounts, and a digest
 * over policy metadata. That is what lets the version bump ship without weakening
 * invariant I5, and this list is the assertion of it rather than a claim.
 */
const EXPECTED_KEYS = [
  'tenantId',
  // A7. A schema-version integer in the same class as `fieldsVersion`, naming WHICH derivation
  // produced `principalHash`. It carries nothing about the person: what it buys is that two
  // digests of one person, taken either side of a derivation change, do not read as two people.
  'hashVersion',
  'op',
  'outcome',
  'reason',
  'principalHash',
  'sourceHash',
  'provider',
  'model',
  'tokens',
  'fragments',
  'embeddingsCount',
  'dimension',
  'matchCount',
  'idempotentReplay',
  'occurredAt',
  'fieldsVersion',
  'modelVersion',
  'latencyMs',
  'estimatedCostMicros',
  'actualCostMicros',
  'policyDigest',
  // v3 (D.4): the derivation trace. It belongs on a NON-PII list because it is
  // structurally unable to carry a value: host schema paths, host rule names, booleans
  // and numbers, and nothing a document could contribute a character to.
  'derivation',
].sort()

/** The tenant every event in this file is written under, now that a digest is scoped to one. */
const TENANT_ID = 't1'
const RAW_PRINCIPAL = 'user-secret-42'
const RAW_SOURCE = 's3://tenant/private-doc.pdf'

test.group('security: AI audit persisted row is non-PII', () => {
  test('the chat sink maps a gateway event to a fixed non-PII row', async ({ assert }) => {
    const { writer, rows } = spyWriter()
    const principalHash = auditPrincipalMac(TENANT_ID, RAW_PRINCIPAL)
    await new PgChatAuditSink(writer).append({
      tenantId: TENANT_ID,
      principalHash,
      provider: 'claude',
      model: 'claude-opus-4-8',
      outcome: 'completed',
      reason: null,
      tokensSettled: 42,
      fragments: 3,
      idempotentReplay: true,
      occurredAt: '2026-07-03T12:00:00.000Z',
      modelVersion: 'claude-opus-4-8-20260601',
      latencyMs: 1234,
      // Integer micros of an opaque currency label: an amount of money says how much a
      // request cost, never what was in it, so the non-PII property below still holds.
      estimatedCostMicros: 120,
      actualCostMicros: 84,
    })
    assert.deepEqual(Object.keys(rows[0]!).sort(), EXPECTED_KEYS)
    assert.equal(rows[0]!.estimatedCostMicros, 120)
    assert.equal(rows[0]!.actualCostMicros, 84)
    assert.equal(rows[0]!.op, 'chat')
    assert.equal(rows[0]!.modelVersion, 'claude-opus-4-8-20260601')
    assert.equal(rows[0]!.latencyMs, 1234)
    assert.equal(rows[0]!.tokens, 42)
    assert.equal(rows[0]!.fragments, 3)
    assert.isTrue(rows[0]!.idempotentReplay)
    assert.equal(rows[0]!.principalHash, principalHash)
    assert.match(rows[0]!.principalHash!, /^[0-9a-f]{64}$/)
    assert.notInclude(JSON.stringify(rows[0]), RAW_PRINCIPAL)
  })

  test('the embedding sink carries the source hash, dimension and count, never raw content', async ({
    assert,
  }) => {
    const { writer, rows } = spyWriter()
    const actorHash = auditPrincipalMac(TENANT_ID, RAW_PRINCIPAL)
    const sourceHash = auditSourceMac(TENANT_ID, RAW_SOURCE)
    await new PgEmbeddingAuditSink(writer).append({
      tenantId: TENANT_ID,
      actorHash,
      model: 'text-embed',
      dimension: 1536,
      embeddingsCount: 5,
      tokens: 100,
      sourceHash,
      outcome: 'completed',
      reason: null,
      occurredAt: '2026-07-03T12:00:00.000Z',
      latencyMs: 88,
    })
    assert.deepEqual(Object.keys(rows[0]!).sort(), EXPECTED_KEYS)
    assert.equal(rows[0]!.op, 'embedding')
    assert.equal(rows[0]!.dimension, 1536)
    assert.equal(rows[0]!.embeddingsCount, 5)
    assert.equal(rows[0]!.principalHash, actorHash)
    assert.equal(rows[0]!.sourceHash, sourceHash)
    assert.notInclude(JSON.stringify(rows[0]), RAW_PRINCIPAL)
    assert.notInclude(JSON.stringify(rows[0]), RAW_SOURCE)
  })

  test('the retrieval sink carries the match count, never the matches', async ({ assert }) => {
    const { writer, rows } = spyWriter()
    const actorHash = auditPrincipalMac(TENANT_ID, RAW_PRINCIPAL)
    await new PgRetrievalAuditSink(writer).append({
      tenantId: TENANT_ID,
      actorHash,
      model: 'text-embed',
      matchCount: 8,
      tokens: 12,
      outcome: 'completed',
      reason: null,
      occurredAt: '2026-07-03T12:00:00.000Z',
      latencyMs: 55,
    })
    assert.deepEqual(Object.keys(rows[0]!).sort(), EXPECTED_KEYS)
    assert.equal(rows[0]!.op, 'retrieval')
    assert.equal(rows[0]!.matchCount, 8)
    assert.equal(rows[0]!.principalHash, actorHash)
    assert.notInclude(JSON.stringify(rows[0]), RAW_PRINCIPAL)
  })
})
