import { test } from '@japa/runner'
import AiAuditReplicator from '../../../../src/audit/ai_audit_replicator.js'
import type AiAuditReader from '../../../../src/audit/ai_audit_reader.js'
import type { AiAuditEntry } from '../../../../src/audit/ai_audit_writer.js'
import type { AiAuditReplicationBatch } from '../../../../src/audit/audit_seam.js'

/**
 * FLAGSHIP for off-site audit replication.
 *
 * The checkpoint is the only thing this feature actually produces. Everything else
 * (the bytes, the receipt, the gauge) exists to make one sentence true: every row of
 * this tenant up to seq N exists off this box. A checkpoint that advanced past a batch
 * the sink never confirmed makes that sentence FALSE, permanently and invisibly: the
 * next run resumes from the number it holds, so the unsent rows are never looked at
 * again, and the mechanism meant to catch gaps is the one that created it.
 *
 * So these assert the ordering and the non-advance, not merely that a failure is
 * reported. A replicator that called the sink, ignored the answer and advanced anyway
 * would pass a "reports a failure" test and fail every one of these.
 *
 * The accepted inverse is asserted too: a sink that wrote the batch but whose receipt
 * was lost leaves the mark behind, so the next run re-sends that range. Duplicate
 * off-site batches are harmless (same bytes, same range, same verification); gaps are
 * not. When only one can be avoided, this replicates twice rather than never.
 */

const TENANT = 'b3f6d0a1-2c4e-4a8b-9d10-5e6f7a8b9c0d'

function entry(seq: number): AiAuditEntry {
  return {
    id: `row-${seq}`,
    tenantId: TENANT,
    hashVersion: 1,
    seq,
    checksum: String(seq).padStart(64, '0'),
    prevChecksum: seq === 1 ? null : String(seq - 1).padStart(64, '0'),
    op: 'chat',
    outcome: 'completed',
    reason: null,
    principalHash: null,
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
    latencyMs: null,
    estimatedCostMicros: null,
    actualCostMicros: null,
    policyDigest: null,
    derivation: null,
  }
}

interface Harness {
  replicator: AiAuditReplicator
  /** Every event, in order, so ordering is asserted on one timeline rather than inferred. */
  timeline: string[]
  /** The persisted mark, as the next run would read it. */
  checkpoint: () => { seq: number; receipt: string } | undefined
  batches: AiAuditReplicationBatch[]
}

/**
 * A replicator over an in-memory chain of `rows` entries, resuming from `startAt`.
 * `sink` decides what each call does, by 1-based call number.
 */
function harness(options: {
  rows: number
  batchSize?: number
  startAt?: number
  sink: (call: number, batch: AiAuditReplicationBatch) => Promise<{ receipt: unknown }>
}): Harness {
  const timeline: string[] = []
  const batches: AiAuditReplicationBatch[] = []
  let stored: { seq: number; receipt: string } | undefined =
    options.startAt !== undefined
      ? { seq: options.startAt, receipt: 'receipt-from-an-earlier-run' }
      : undefined
  let call = 0

  const all = Array.from({ length: options.rows }, (_unused, i) => entry(i + 1))
  const size = options.batchSize ?? 2

  const reader = {
    readReplicationCheckpoint: async () =>
      stored
        ? {
            tenantId: TENANT,
            seq: stored.seq,
            headChecksum: '',
            receipt: stored.receipt,
            replicatedAt: '',
          }
        : undefined,
    advanceReplicationCheckpoint: async (
      _t: string,
      advance: { seq: number; checksum: string },
      receipt: string
    ) => {
      // The real method takes a planned advance, so the fake does too: a fake that still
      // accepted a bare seq would keep the shape the rail removed, which is how a double
      // outlives the production change it doubles.
      timeline.push(`checkpoint:${advance.seq}`)
      stored = { seq: advance.seq, receipt }
      return 'written' as const
    },
    readReplicationPositions: async () => [
      { tenantId: TENANT, headSeq: options.rows, replicatedSeq: stored?.seq ?? 0 },
    ],
    async *exportStream(filter: { fromSeq?: number }, batchSize: number) {
      // The real reader's contract: rows strictly after `fromSeq`, in chain order,
      // in pages of `batchSize`. Modelled rather than mocked away, because "resumes
      // with no gap" is a statement about exactly this.
      const after = filter.fromSeq ?? 0
      const pending = all.filter((e) => e.seq > after)
      for (let i = 0; i < pending.length; i += batchSize) {
        yield pending.slice(i, i + batchSize)
      }
    },
  }

  const replicator = new AiAuditReplicator({
    reader: reader as unknown as AiAuditReader,
    batchSize: size,
    sink: async (batch) => {
      call++
      timeline.push(`sink:${batch.fromSeq}-${batch.toSeq}`)
      batches.push(batch)
      return (await options.sink(call, batch)) as { receipt: string }
    },
  })

  return { replicator, timeline, checkpoint: () => stored, batches }
}

test.group('security: off-site replication never advances an unconfirmed checkpoint', () => {
  test('the sink is called BEFORE the checkpoint moves, every time', async ({ assert }) => {
    const h = harness({ rows: 4, batchSize: 2, sink: async () => ({ receipt: 'ok' }) })

    await h.replicator.replicateTenant(TENANT)

    // Strict alternation. A checkpoint appearing before its own sink call, or a run
    // that batched the writes at the end, both fail here rather than passing on a
    // "the failure was reported" technicality.
    assert.deepEqual(h.timeline, ['sink:1-2', 'checkpoint:2', 'sink:3-4', 'checkpoint:4'])
  })

  test('a throwing sink stops the run and leaves the mark where it was', async ({ assert }) => {
    const h = harness({
      rows: 6,
      batchSize: 2,
      sink: async (call) => {
        if (call === 2) throw new Error('the object store refused the PUT')
        return { receipt: `r${call}` }
      },
    })

    const result = await h.replicator.replicateTenant(TENANT)

    assert.isNotNull(result.failure)
    assert.match(result.failure!, /the sink refused seq 3-4/)
    // The first batch landed and is kept: partial progress is real progress, and
    // discarding it would re-send confirmed rows forever.
    assert.deepEqual(h.checkpoint(), { seq: 2, receipt: 'r1' })
    assert.equal(result.replicatedSeq, 2)
    // And it STOPPED. Trying seq 5-6 after 3-4 failed would confirm a range above a
    // hole, and the single high-water mark would then record the missing rows as
    // off-site: the one lie this whole design exists to prevent.
    assert.deepEqual(h.timeline, ['sink:1-2', 'checkpoint:2', 'sink:3-4'])
  })

  test('the next run resumes at the failure with no gap and no re-send', async ({ assert }) => {
    // Exactly the state the previous test left behind.
    const h = harness({ rows: 6, batchSize: 2, startAt: 2, sink: async () => ({ receipt: 'r' }) })

    await h.replicator.replicateTenant(TENANT)

    // Starts at 3 (not 1: no needless re-send) and covers every row through 6 with no
    // hole. Resuming on `seq` rather than on a timestamp is what makes this exact:
    // two rows can share an occurred_at, so a time-based resume would skip or repeat.
    assert.deepEqual(
      h.batches.map((b) => `${b.fromSeq}-${b.toSeq}`),
      ['3-4', '5-6']
    )
    assert.equal(h.checkpoint()?.seq, 6)
  })

  test('a malformed receipt is a failure, never a silent advance', async ({ assert }) => {
    for (const bad of [undefined, null, '', '   ', 42, 'x'.repeat(513)]) {
      const h = harness({ rows: 2, batchSize: 2, sink: async () => ({ receipt: bad }) })

      const result = await h.replicator.replicateTenant(TENANT)

      assert.isNotNull(result.failure, `receipt ${JSON.stringify(bad)} must not be accepted`)
      // Nothing was written. A checkpoint carrying a blank receipt makes exactly the
      // claim the feature exists to support with none of the evidence behind it.
      assert.isUndefined(h.checkpoint())
      assert.deepEqual(h.timeline, ['sink:1-2'])
    }
  })

  test('a hanging sink is a failure on its deadline, not an unbounded wait', async ({ assert }) => {
    // A sink reaching an object store over a network fails by HANGING at least as often
    // as by throwing, and an unbounded await there is a cron that silently stops
    // replicating while every gauge still reads healthy.
    const reader = {
      readReplicationCheckpoint: async () => undefined,
      advanceReplicationCheckpoint: async () => assert.fail('an unanswered batch must not advance'),
      readReplicationPositions: async () => [],
      async *exportStream() {
        yield [entry(1)]
      },
    }
    const replicator = new AiAuditReplicator({
      reader: reader as unknown as AiAuditReader,
      timeoutMs: 20,
      sink: () => new Promise(() => {}),
    })

    const result = await replicator.replicateTenant(TENANT)

    assert.match(result.failure!, /did not answer within 20ms/)
    assert.equal(result.replicatedSeq, 0)
  })

  test('a lost receipt re-sends the range rather than skipping it', async ({ assert }) => {
    // The accepted inverse, asserted so nobody "fixes" it later. The sink wrote the
    // bytes and the receipt never came back; the mark stays behind and the next run
    // sends 1-2 again. A duplicate off-site batch is harmless, a gap is not.
    const landed: string[] = []
    const first = harness({
      rows: 2,
      batchSize: 2,
      sink: async (_call, batch) => {
        landed.push(`${batch.fromSeq}-${batch.toSeq}`)
        throw new Error('socket closed after the PUT succeeded')
      },
    })
    await first.replicator.replicateTenant(TENANT)
    assert.isUndefined(first.checkpoint())

    const second = harness({ rows: 2, batchSize: 2, sink: async () => ({ receipt: 'r' }) })
    await second.replicator.replicateTenant(TENANT)

    assert.deepEqual(
      second.batches.map((b) => `${b.fromSeq}-${b.toSeq}`),
      ['1-2'],
      'the same range is replicated a second time, which is the safe direction'
    )
    assert.equal(second.checkpoint()?.seq, 2)
  })

  test('with no sink configured nothing is claimed and nothing is written', async ({ assert }) => {
    const reader = {
      readReplicationCheckpoint: async () => undefined,
      advanceReplicationCheckpoint: async () =>
        assert.fail('there is nowhere for rows to have gone'),
      readReplicationPositions: async () => [],
      async *exportStream() {
        yield [entry(1)]
      },
    }
    const replicator = new AiAuditReplicator({
      reader: reader as unknown as AiAuditReader,
      sink: undefined,
    })

    assert.isFalse(replicator.configured)
    const result = await replicator.replicateTenant(TENANT)
    assert.match(result.failure!, /no replication sink is configured/)
    assert.equal(result.replicatedSeq, 0)
  })
})
