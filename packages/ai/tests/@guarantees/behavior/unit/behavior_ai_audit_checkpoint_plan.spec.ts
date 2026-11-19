import { test } from '@japa/runner'
import {
  CHECKPOINT_PLAN_KINDS,
  CHECKPOINT_WRITE_OUTCOMES,
  planCheckpointAdvance,
  writeOutcomeOf,
} from '../../../../src/audit/checkpoint_advance.js'

/**
 * A checkpoint write is a planned advance, and the plan is what carries the payload.
 *
 * These are pure unit cases with NO SQL text asserted, deliberately: the first design's mutant was
 * a substring assertion on the `WHERE EXCLUDED` clause, and `security_ai_audit_reader.spec.ts` is
 * that shape today and would stay green against `WHERE EXCLUDED.last_seq > 0`, which rewinds every
 * mark above zero. The clause is held by `check-ai-checkpoint-monotonic.mjs`, which reads the
 * comparison's right-hand side, and by the real-PG trigger spec. What is held here is the decision
 * that reaches the write at all.
 */
test.group(
  'behavior: a checkpoint advance is planned, and a rewind is one of the three answers',
  () => {
    test('a candidate above the mark is an advance carrying the payload', ({ assert }) => {
      const plan = planCheckpointAdvance({ seq: 9 }, { seq: 12, checksum: 'c12' })
      assert.equal(plan.kind, 'advance')
      if (plan.kind !== 'advance') return
      assert.equal(plan.from, 9)
      assert.equal(plan.advance.seq, 12)
      assert.equal(plan.advance.checksum, 'c12')
    })

    test('a tenant with no mark at all advances from zero, which is not a special case', ({
      assert,
    }) => {
      const plan = planCheckpointAdvance(undefined, { seq: 1, checksum: 'c1' })
      assert.equal(plan.kind, 'advance')
      if (plan.kind !== 'advance') return
      assert.equal(plan.from, 0)
    })

    test('a candidate BELOW the mark is a rewind, which is the defect this rail closes', ({
      assert,
    }) => {
      // The shipped behaviour: `tenant:ai:audit:archive --to <an old date>` reached an
      // unconditional `DO UPDATE SET last_seq = EXCLUDED.last_seq`, so this call lowered the mark
      // an incremental verify seeds from. The invariant's own mutant is this exact pair.
      const plan = planCheckpointAdvance({ seq: 9 }, { seq: 3, checksum: 'c3' })
      assert.equal(plan.kind, 'rewind')
      if (plan.kind !== 'rewind') return
      assert.equal(plan.at, 9)
      assert.equal(plan.proposed, 3)
    })

    test('an equal candidate is a noop and not an advance, so updated_at does not move either', ({
      assert,
    }) => {
      const plan = planCheckpointAdvance({ seq: 9 }, { seq: 9, checksum: 'c9' })
      assert.equal(plan.kind, 'noop')
      if (plan.kind !== 'noop') return
      assert.equal(plan.at, 9)
      assert.equal(plan.proposed, 9)
    })

    test('a rewind and a noop carry no payload at all, so neither can reach the write', ({
      assert,
    }) => {
      // The type is the mechanism and a runtime assertion cannot stand in for it: what this case
      // pins is that the refusal arms have no `advance` FIELD, so the compile error a caller would
      // get is not an accident of narrowing. Planting `plan.advance` on either arm is TS2339.
      const rewind = planCheckpointAdvance({ seq: 9 }, { seq: 3, checksum: 'c3' })
      const noop = planCheckpointAdvance({ seq: 9 }, { seq: 9, checksum: 'c9' })
      assert.notProperty(rewind, 'advance')
      assert.notProperty(noop, 'advance')
    })

    test('the two vocabularies are closed and complete, so a Record over them is total', ({
      assert,
    }) => {
      // The archive command reports through `Record<Exclude<CheckpointPlanKind,'advance'>, ...>`
      // and `Record<CheckpointWriteOutcome, ...>`. Pinning the arrays here is what makes a fourth
      // member a compile error at the command rather than a new unreported outcome.
      assert.deepEqual([...CHECKPOINT_PLAN_KINDS], ['advance', 'noop', 'rewind'])
      assert.deepEqual([...CHECKPOINT_WRITE_OUTCOMES], ['written', 'refused', 'unreadable'])
    })

    test('the write outcome is read from the row count, and an absent count is unreadable', ({
      assert,
    }) => {
      assert.equal(writeOutcomeOf({ rowCount: 1 }), 'written')
      assert.equal(writeOutcomeOf({ rowCount: 0 }), 'refused')
      assert.equal(writeOutcomeOf({ rowCount: Number.NaN }), 'unreadable')
      assert.equal(writeOutcomeOf({ rows: [] }), 'unreadable')
      assert.equal(writeOutcomeOf(undefined), 'unreadable')
    })
  }
)
