import { test } from '@japa/runner'
import AiAuditReader from '../../../../src/audit/ai_audit_reader.js'
import AiAuditWriter, {
  auditChecksum,
  canonicalAuditFields,
  CANONICAL_FIELD_SETS,
  AI_AUDIT_FIELDS_VERSION,
  AI_AUDIT_FIELDS_VERSIONS,
  type AiAuditRow,
} from '../../../../src/audit/ai_audit_writer.js'
import { fakeAuditEnv, sampleAuditRow } from '../../../helpers/fake_audit_db.js'

/**
 * The canonical-fields version cutover.
 *
 * The chain checksum covers a FROZEN POSITIONAL array, so adding a column is a
 * deliberate version bump rather than an edit. The property that matters is not
 * that v2 works, it is that v1 rows written before the bump keep verifying
 * FOREVER: an audit trail that stops validating its own history at the moment you
 * extend it is not an audit trail.
 *
 * The version lives on the row rather than in a per-tenant cutover table. That
 * removes the window where a tenant's first v2 row lands before its cutover
 * marker does, lets the all-tenants sweep stay one query, and makes an export
 * self-describing.
 */

/** A v1 row: the pre-bump field set, with every v2 column at its absent value. */
function v1Row(over: Partial<AiAuditRow> = {}): AiAuditRow {
  return sampleAuditRow({
    fieldsVersion: 1,
    modelVersion: null,
    latencyMs: null,
    estimatedCostMicros: null,
    actualCostMicros: null,
    policyDigest: null,
    ...over,
  })
}

/** A db row as the driver returns it, from an in-memory row plus its chain fields. */
function dbRow(row: AiAuditRow, seq: number, prev: string | null): Record<string, unknown> {
  return {
    id: `id-${seq}`,
    tenant_id: row.tenantId,
    seq,
    checksum: auditChecksum(row, seq, prev),
    prev_checksum: prev,
    op: row.op,
    outcome: row.outcome,
    reason: row.reason,
    principal_hash: row.principalHash,
    source_hash: row.sourceHash,
    provider: row.provider,
    model: row.model,
    tokens: row.tokens,
    fragments: row.fragments,
    embeddings_count: row.embeddingsCount,
    dimension: row.dimension,
    match_count: row.matchCount,
    idempotent_replay: row.idempotentReplay,
    occurred_at: row.occurredAt,
    // A row written before the migration has no such column, so the driver hands
    // back undefined. v1 rows below deliberately leave it that way.
    ...(row.fieldsVersion === 1
      ? {}
      : {
          fields_version: row.fieldsVersion,
          model_version: row.modelVersion,
          latency_ms: row.latencyMs,
          estimated_cost_micros: row.estimatedCostMicros,
          actual_cost_micros: row.actualCostMicros,
          policy_digest: row.policyDigest,
        }),
  }
}

test.group('behavior: AI audit canonical-field versions', () => {
  test('a chain spanning the cutover verifies clean end to end', async ({ assert }) => {
    // Two rows from before the bump, two from after, one continuous chain. This is
    // the exact shape every deployed host has the moment the migration lands.
    const rows: Array<Record<string, unknown>> = []
    let prev: string | null = null
    const chain: AiAuditRow[] = [
      v1Row(),
      v1Row(),
      sampleAuditRow({ modelVersion: 'claude-opus-4-8-20260601', latencyMs: 812 }),
      sampleAuditRow({ modelVersion: 'claude-opus-4-8-20260601', latencyMs: 640 }),
    ]
    chain.forEach((row, index) => {
      const entry = dbRow(row, index + 1, prev)
      rows.push(entry)
      prev = String(entry.checksum)
    })

    // ANCHORED AT THE HEAD, spelled out rather than defaulted, because an absent anchor is A2's
    // second verdict and not a missing fixture: a clean fold with nothing persisted outside the
    // walked store answers `unanchored`, and a helper that invented an anchor would hand this spec
    // the verdict the invariant exists to stop being free.
    const head = rows[rows.length - 1]!
    const result = await new AiAuditReader(
      fakeAuditEnv({
        verifyRows: rows,
        checkpointRows: [
          {
            tenant_id: head.tenant_id,
            last_seq: head.seq,
            last_checksum: head.checksum,
            source: 'retention',
          },
        ],
      }).deps
    ).verifyChain()

    assert.equal(
      result.verdict,
      'intact',
      'pre-bump rows must keep verifying after the field set grows'
    )
    assert.equal(result.checked, 4)
  })

  test('a v1 row verified under the v2 field set would fail, which is why the version is stored', ({
    assert,
  }) => {
    // The negative that earns the column its place. Without a per-row version the
    // verifier would have to pick one field set for everything, and whichever it
    // picked, half the chain would read as tampered.
    const row = v1Row()
    const underV1 = auditChecksum(row, 1, null)
    const underV2 = auditChecksum({ ...row, fieldsVersion: 2 }, 1, null)
    assert.notEqual(underV1, underV2)
  })

  test('the v2 array is the v1 array plus its new tail, never a reordering', ({ assert }) => {
    // Positional means positional: if a later version inserted a field in the
    // middle instead of appending, every historical row would silently rehash.
    const row = sampleAuditRow({ modelVersion: 'm-1', latencyMs: 5 })
    const v1 = CANONICAL_FIELD_SETS[1](row, 7)
    const v2 = CANONICAL_FIELD_SETS[2](row, 7)

    assert.equal(v2[0], 2, 'v2 leads with its own version marker')
    assert.deepEqual(v2.slice(1, 1 + v1.length), v1, 'the v1 prefix survives verbatim')
    assert.deepEqual(v2.slice(1 + v1.length), ['m-1', 5, null, null, null])
  })

  test('flipping a stored version breaks the checksum rather than re-interpreting the row', ({
    assert,
  }) => {
    // The version marker is INSIDE the v2 array precisely so this holds: an
    // attacker who could rewrite `fields_version` cannot make a row verify under a
    // field set it was never written with.
    const row = sampleAuditRow({ modelVersion: 'm-1', latencyMs: 5 })
    const honest = auditChecksum(row, 3, 'a'.repeat(64))
    const flipped = auditChecksum({ ...row, fieldsVersion: 1 }, 3, 'a'.repeat(64))
    assert.notEqual(honest, flipped)
  })

  test('an absent cost or policy hashes as null, never as zero', ({ assert }) => {
    // An unpriced request and a genuinely free one are different facts. Collapsing
    // both to 0 would make the audit trail claim a price it never resolved.
    const absent = canonicalAuditFields(sampleAuditRow({ estimatedCostMicros: null }), 1)
    const free = canonicalAuditFields(sampleAuditRow({ estimatedCostMicros: 0 }), 1)
    assert.notEqual(absent, free)
  })

  test('every declared version has a field set, and the current one is declared', ({ assert }) => {
    // The record is keyed by the version union, so a missing entry is already a
    // compile error. This pins the other direction: a version listed in the union
    // with no entry, or a current version outside the union, is caught at runtime
    // rather than at the first verify after a deploy.
    for (const version of AI_AUDIT_FIELDS_VERSIONS) {
      assert.isFunction(CANONICAL_FIELD_SETS[version], `version ${version} has no field set`)
    }
    assert.include([...AI_AUDIT_FIELDS_VERSIONS], AI_AUDIT_FIELDS_VERSION)
  })
})
