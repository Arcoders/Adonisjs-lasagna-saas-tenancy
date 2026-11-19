import { test } from '@japa/runner'
import AiAuditReader from '../../../../src/audit/ai_audit_reader.js'
import { auditChecksum } from '../../../../src/audit/ai_audit_writer.js'
import { fakeAuditEnv, sampleAuditRow } from '../../../helpers/fake_audit_db.js'

/** Build a valid chain of `count` rows for `tenantId` as the DB would return them (snake_case, seq-ascending). */
function chainRows(tenantId: string, count: number): Array<Record<string, unknown>> {
  const rows: Array<Record<string, unknown>> = []
  let prev: string | null = null
  for (let seq = 1; seq <= count; seq++) {
    const row = sampleAuditRow({ tenantId })
    const checksum = auditChecksum(row, seq, prev)
    rows.push({
      id: `id-${tenantId}-${seq}`,
      tenant_id: tenantId,
      seq,
      checksum,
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
      // The version has to round-trip, or verify would recompute a v2 row's
      // checksum under the v1 field set and report every row as tampered.
      fields_version: row.fieldsVersion,
      model_version: row.modelVersion,
      latency_ms: row.latencyMs,
      estimated_cost_micros: row.estimatedCostMicros,
      actual_cost_micros: row.actualCostMicros,
      policy_digest: row.policyDigest,
    })
    prev = checksum
  }
  return rows
}

/**
 * A verifier over those rows, ANCHORED unless told otherwise.
 *
 * The anchor defaults to the chain's own head per tenant, which is the state of a deployment that
 * has archived or replicated up to date, because that is the state in which the five interior-tamper
 * cases below are about the tamper rather than about the anchor. An UNANCHORED verifier is a
 * separate helper and its own cases, since "this deployment cannot tell" is A2's second verdict and
 * not a variation on the first.
 */
function verifierOver(
  rows: Array<Record<string, unknown>>,
  opts: { anchored?: boolean; checkpointRows?: Array<Record<string, unknown>> } = {}
) {
  const heads = new Map<string, Record<string, unknown>>()
  for (const row of rows) {
    const held = heads.get(String(row.tenant_id))
    if (!held || Number(row.seq) > Number(held.seq)) heads.set(String(row.tenant_id), row)
  }
  const checkpointRows =
    opts.checkpointRows ??
    (opts.anchored === false
      ? []
      : [...heads.values()].map((row) => ({
          tenant_id: row.tenant_id,
          last_seq: row.seq,
          last_checksum: row.checksum,
          source: 'retention',
        })))
  return new AiAuditReader(fakeAuditEnv({ verifyRows: rows, checkpointRows }).deps)
}

/** The seed a checkpoint at `seq` yields: that row's stored checksum, as the table stores it. */
function checkpointAt(rows: Array<Record<string, unknown>>, tenantId: string, seq: number) {
  return [
    {
      tenant_id: tenantId,
      last_seq: seq,
      last_checksum: String(rows.find((r) => r.seq === seq && r.tenant_id === tenantId)!.checksum),
      source: 'retention',
    },
  ]
}

test.group('behavior: the chain verify and its three verdicts', () => {
  test('an intact chain over an ANCHORED deployment is intact', async ({ assert }) => {
    const result = await verifierOver(chainRows('t1', 3)).verifyChain()
    assert.equal(result.verdict, 'intact')
    assert.equal(result.checked, 3)
    if (result.verdict !== 'intact') return
    // The evidence is the reconciliation, and it is the only thing an `intact` arm can carry: the
    // fold cannot build one, because its producer takes an `AnchorSet` whose own producer reads
    // the checkpoint tables, and the fold's module holds no client to read them from.
    assert.equal(result.reconciliation.anchoredTenants, 1)
    assert.deepEqual(result.reconciliation.sources, ['retention'])
  })

  test('THE SAME CLEAN CHAIN WITH NO ANCHOR IS UNANCHORED, NOT INTACT', async ({ assert }) => {
    // The defect, stated as a case. The fold only ever visits rows that EXIST, so with nothing
    // persisted outside the walked store it cannot tell a truncated tail, a wiped tenant or an
    // empty table from an intact chain, and the shipped code answered `{ ok: true }` for all four.
    const result = await verifierOver(chainRows('t1', 3), { anchored: false }).verifyChain()
    assert.equal(result.verdict, 'unanchored')
    assert.equal(result.checked, 3)
  })

  test('A TRUNCATED TAIL IS BROKEN, which no per-row fold can see', async ({ assert }) => {
    // Rows to seq 40 against a checkpoint at seq 100: the invariant's own mutant. Every row that
    // is here is intact, which is exactly why the interior walk reports nothing.
    const rows = chainRows('t1', 40)
    const result = await verifierOver(rows, {
      checkpointRows: [
        { tenant_id: 't1', last_seq: 100, last_checksum: 'c'.repeat(64), source: 'replication' },
      ],
    }).verifyChain()
    assert.equal(result.verdict, 'broken')
    if (result.verdict !== 'broken') return
    assert.deepEqual(result.break, { tenantId: 't1', seq: 100, reason: 'missing_head' })
  })

  test('AN ANCHORED TENANT CONTRIBUTING ZERO ROWS IS BROKEN, asserted on its own', async ({
    assert,
  }) => {
    // Asserted separately from the truncation because it is the case a row-fold cannot REACH at
    // all: the loop body never runs for a tenant with no rows, so no amount of per-row checking
    // notices it. `reconcile` iterates the ANCHOR SET'S KEYS, which is what makes the absent
    // tenant the first thing seen rather than the last.
    const rows = chainRows('t1', 3)
    const result = await verifierOver(rows, {
      checkpointRows: [
        {
          tenant_id: 't1',
          last_seq: 3,
          last_checksum: String(rows[2]!.checksum),
          source: 'retention',
        },
        { tenant_id: 't2', last_seq: 7, last_checksum: 'd'.repeat(64), source: 'replication' },
      ],
    }).verifyChain()
    assert.equal(result.verdict, 'broken')
    if (result.verdict !== 'broken') return
    assert.deepEqual(result.break, { tenantId: 't2', seq: 7, reason: 'missing_head' })
  })

  test('zero rows with one anchor is broken; zero rows with zero anchors is unanchored', async ({
    assert,
  }) => {
    const wiped = await verifierOver([], {
      checkpointRows: [
        { tenant_id: 't1', last_seq: 12, last_checksum: 'e'.repeat(64), source: 'retention' },
      ],
    }).verifyChain()
    assert.equal(wiped.verdict, 'broken')

    const empty = await verifierOver([], { anchored: false }).verifyChain()
    assert.equal(empty.verdict, 'unanchored')
    assert.equal(empty.checked, 0)
  })

  test('a chain that has grown PAST its anchor is still intact', async ({ assert }) => {
    // An anchor is a high-water mark and the chain grows past it between runs, so reaching beyond
    // one is the normal state. A rule that demanded equality would report every healthy deployment
    // as broken on the second append after an archive.
    const rows = chainRows('t1', 5)
    const result = await verifierOver(rows, {
      checkpointRows: checkpointAt(rows, 't1', 2),
    }).verifyChain()
    assert.equal(result.verdict, 'intact')
  })

  test('a rewritten row (recomputed checksum no longer matches) is reported at its seq', async ({
    assert,
  }) => {
    const rows = chainRows('t1', 3)
    rows[1]!.tokens = 9999 // tamper a data field without re-signing the row
    const result = await verifierOver(rows).verifyChain()
    assert.equal(result.verdict, 'broken')
    if (result.verdict !== 'broken') return
    assert.deepEqual(result.break, { tenantId: 't1', seq: 2, reason: 'checksum' })
  })

  test('a deleted row (seq gap) is reported', async ({ assert }) => {
    const rows = chainRows('t1', 3).filter((r) => r.seq !== 2)
    const result = await verifierOver(rows).verifyChain()
    assert.equal(result.verdict, 'broken')
    if (result.verdict !== 'broken') return
    assert.deepEqual(result.break, { tenantId: 't1', seq: 3, reason: 'gap' })
  })

  test('a broken prev-link is reported', async ({ assert }) => {
    const rows = chainRows('t1', 3)
    rows[2]!.prev_checksum = 'e'.repeat(64)
    const result = await verifierOver(rows).verifyChain()
    assert.equal(result.verdict, 'broken')
    if (result.verdict !== 'broken') return
    assert.deepEqual(result.break, { tenantId: 't1', seq: 3, reason: 'prev_link' })
  })

  test('verify scoped to one tenant ignores another tenant’s tampering', async ({ assert }) => {
    const t2 = chainRows('t2', 2)
    t2[1]!.tokens = 1 // tamper t2's chain
    const rows = [...chainRows('t1', 2), ...t2]
    // Scoped to the intact tenant: clean. The anchor set is the whole deployment's, so t2's
    // anchor is loaded too, and a single-tenant verify must not report `missing_head` for a tenant
    // it was not asked about: the walk's head for t2 is absent because the SQL filtered it out.
    const scoped = await verifierOver(rows, {
      checkpointRows: checkpointAt(rows, 't1', 2),
    }).verifyChain('t1')
    assert.equal(scoped.verdict, 'intact')
    // Unscoped: the t2 tamper surfaces.
    const all = await verifierOver(rows).verifyChain()
    assert.equal(all.verdict, 'broken')
    if (all.verdict !== 'broken') return
    assert.equal(all.break.tenantId, 't2')
  })
})

test.group('behavior: the checkpoint-aware verify', () => {
  test('an incremental verify over the tail equals a full walk (clean)', async ({ assert }) => {
    const rows = chainRows('t1', 5)
    const full = await verifierOver(rows).verifyChain('t1')
    assert.equal(full.verdict, 'intact')
    assert.equal(full.checked, 5)

    // THE SEED IS THE CHECKPOINT NOW, not an injected callback. That is the by-product A2 names:
    // `readCheckpoints()` was referenced nowhere at all, not even by a spec, and `readCheckpoint()`
    // had a unit spec and zero production callers, so the seeding path existed and nothing walked
    // it. The same row is both the seed and the anchor, which is why one table answers both.
    const incremental = await verifierOver(rows, {
      checkpointRows: checkpointAt(rows, 't1', 2),
    }).verifyChain('t1', { incremental: true })
    assert.equal(incremental.verdict, 'intact')
    assert.equal(incremental.checked, 3, 'only the tail (seq 3,4,5) is walked')

    // AND SEEDING IS OPT-IN, which is the half a regression taught: the same checkpoint with no
    // flag re-walks everything. An incremental walk verifies only `seq > checkpoint.seq`, so a row
    // rewritten below the mark is never recomputed again, and that trade belongs to the nightly
    // schedule rather than to an operator asking whether their chain is intact.
    const asked = await verifierOver(rows, {
      checkpointRows: checkpointAt(rows, 't1', 2),
    }).verifyChain('t1')
    assert.equal(asked.checked, 5, 'a verify nobody told to be incremental re-walks the chain')
  })

  test('an incremental verify catches a tail break at the same seq as a full walk', async ({
    assert,
  }) => {
    const rows = chainRows('t1', 5)
    rows[3]!.tokens = 9999 // tamper seq 4 (in the tail beyond the checkpoint)
    const full = await verifierOver(rows).verifyChain('t1')
    assert.equal(full.verdict, 'broken')
    if (full.verdict !== 'broken') return
    assert.deepEqual(full.break, { tenantId: 't1', seq: 4, reason: 'checksum' })

    const incremental = await verifierOver(rows, {
      checkpointRows: checkpointAt(rows, 't1', 2),
    }).verifyChain('t1', { incremental: true })
    assert.equal(incremental.verdict, 'broken')
    if (incremental.verdict !== 'broken') return
    assert.deepEqual(incremental.break, { tenantId: 't1', seq: 4, reason: 'checksum' })
  })

  test('a seeded verify never writes: no INSERT/UPDATE/DELETE touches a stored row', async ({
    assert,
  }) => {
    const rows = chainRows('t1', 4)
    const env = fakeAuditEnv({ verifyRows: rows, checkpointRows: checkpointAt(rows, 't1', 1) })
    await new AiAuditReader(env.deps).verifyChain('t1', { incremental: true })
    // The reader is read-only: the fake tracked no inserts, and every query was a SELECT.
    assert.lengthOf(env.inserts, 0)
    for (const q of env.queries) {
      assert.notMatch(q.sql, /\b(insert|update|delete)\b/i)
    }
  })
})
