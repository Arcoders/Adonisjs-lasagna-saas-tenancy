import { test } from '@japa/runner'
import {
  AI_MAX_RESIDUAL_TTL_MS,
  AI_REVIEW_HOLD_TTL_MARGIN_MS,
  AI_REVIEW_HOLD_TTL_MS,
  TOOL_ACTION_LEDGER_TTL_MS,
  TOOL_CONFIRMATION_TTL_MS,
} from '../../../src/constants.js'
import { MAX_IDEMPOTENCY_TTL_MS } from '../../../src/validate_config.js'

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

/**
 * The other direction, which the group above did not cover and which cost a finding.
 *
 * Everything up there says a lifetime must be LONG ENOUGH. Nothing said any of them
 * must be short enough, and the review hold quietly became the longest-lived thing the
 * package writes: 360 seconds, past the 300-second ceiling the config validator
 * refuses to let a host exceed and whose written purpose is bounding exactly this
 * window. A purge makes cached bytes unreachable; only a TTL reaps them. So the number
 * a DPO was given was smaller than the number the package actually kept, and the knob
 * they could turn did not reach the most content-dense entry of the lot.
 */
test.group('architectural: nothing outlives the published retention bound', () => {
  test('the bound covers the longest lifetime the package writes', ({ assert }) => {
    assert.isAtLeast(
      AI_MAX_RESIDUAL_TTL_MS,
      AI_REVIEW_HOLD_TTL_MS,
      'the hold is the longest-lived entry, so a bound below it is not a bound'
    )
  })

  test('the host knob cannot be configured past the bound', ({ assert }) => {
    // MAX_IDEMPOTENCY_TTL_MS is the validator's ceiling on `ai.idempotencyTtlMs`.
    // Both are retention, so one has to contain the other; which one is larger is the
    // fact that has to stay true, and it is a fact about two files that never meet.
    assert.isAtLeast(AI_MAX_RESIDUAL_TTL_MS, MAX_IDEMPOTENCY_TTL_MS)
  })

  test('the bound is not slack enough to be meaningless', ({ assert }) => {
    // ANTI-INERT. A bound set to a year satisfies every assertion above and bounds
    // nothing. It has to stay pinned to what is actually written, which is the hold.
    assert.equal(AI_MAX_RESIDUAL_TTL_MS, AI_REVIEW_HOLD_TTL_MS)
  })

  test('the documented number is the one the code enforces', ({ assert }) => {
    // The bound only means something if it is the number published to operators.
    // docs/reference/configuration.md states it; this pins the value that page has to
    // agree with, so raising the constant without revisiting the page fails here.
    assert.equal(AI_MAX_RESIDUAL_TTL_MS, 360_000)
  })
})
