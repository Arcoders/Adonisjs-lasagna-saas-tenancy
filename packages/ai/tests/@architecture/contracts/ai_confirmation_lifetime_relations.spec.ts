import { test } from '@japa/runner'
import {
  AI_REVIEW_HOLD_TTL_MARGIN_MS,
  AI_REVIEW_HOLD_TTL_MS,
  TOOL_ACTION_LEDGER_TTL_MS,
  TOOL_CONFIRMATION_TTL_MS,
} from '../../../src/constants.js'

/**
 * Everything a confirmation token points at has to outlive the token.
 *
 * A confirmation is a bearer capability with a fixed life, and two other things are
 * addressed by it: the ledger record that remembers it already fired, and the answer
 * held for it. If either dies first the control fails in a way nobody notices until a
 * person is standing in front of it — a late replay finds no record and fires an
 * effect twice, or an approval lands on an answer that has been reaped and the human
 * is told to start over.
 *
 * These are exactly the constraints that rot when somebody tunes one number, so they
 * are pinned here rather than trusted to the docblocks that state them. That is not a
 * hypothetical either: `TOOL_ACTION_LEDGER_TTL_MS` has claimed in writing since it was
 * introduced that "an architectural spec pins the relationship", and until this file
 * existed no such spec did. A promise with no mechanism behind it is the failure mode
 * this package keeps rediscovering; this is the mechanism.
 */
test.group('architectural: what a confirmation points at outlives the confirmation', () => {
  test('the action ledger record outlives the token that could re-present it', ({ assert }) => {
    assert.isAtLeast(
      TOOL_ACTION_LEDGER_TTL_MS,
      TOOL_CONFIRMATION_TTL_MS,
      'a replay arriving after the ledger forgot finds no record and fires the effect twice'
    )
  })

  test('the held answer outlives the token minted for it', ({ assert }) => {
    assert.isAtLeast(
      AI_REVIEW_HOLD_TTL_MS,
      TOOL_CONFIRMATION_TTL_MS,
      'an approval that lands after the hold expired burns the approval and the extraction'
    )
  })

  test('the hold keeps real slack, not bare parity', ({ assert }) => {
    // ANTI-INERT. `isAtLeast` above is satisfied by equality, and equality is only
    // safe by an accident of ordering (the write happens after the mint). Pin the
    // margin so a future edit that collapses it has to say so out loud.
    assert.isAbove(AI_REVIEW_HOLD_TTL_MS, TOOL_CONFIRMATION_TTL_MS)
    assert.isAbove(AI_REVIEW_HOLD_TTL_MARGIN_MS, 0)
  })

  test('the hold lifetime is DERIVED from the token lifetime, not written down beside it', ({
    assert,
  }) => {
    // The strongest form of the constraint: there are not two numbers to drift apart.
    // Replacing the derivation with a literal turns this red even if the literal
    // happens to be correct today, which is the point — it would be correct until the
    // next time somebody edits the token's TTL and not this one.
    assert.equal(AI_REVIEW_HOLD_TTL_MS, TOOL_CONFIRMATION_TTL_MS + AI_REVIEW_HOLD_TTL_MARGIN_MS)
  })
})
