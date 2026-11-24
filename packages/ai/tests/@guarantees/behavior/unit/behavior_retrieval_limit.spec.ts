import { test } from '@japa/runner'
import { resolveRetrievalLimit } from '../../../../src/retrieval/retrieval_limit.js'
import { DEFAULT_RETRIEVAL_LIMIT, MAX_RETRIEVAL_LIMIT } from '../../../../src/config/constants.js'
import type { AIRetrievalConfig } from '../../../../src/config/define_config.js'

/**
 * B2 (D10-I2): the one producer of the number that reaches `LIMIT ?`.
 *
 * **THIS SPEC CONSTRUCTS THE RESOLVER'S ARGUMENTS DIRECTLY AND DOES NOT GO THROUGH
 * `assertAiConfig`, DELIBERATELY, BECAUSE A PURE RESOLVER IS SPECIFIED OVER ITS WHOLE INPUT DOMAIN
 * AND NOT OVER THE DOMAIN BOOT ADMITS.** That sentence is in the invariant and it is here rather
 * than in a commit message for one reason: boot now refuses `{ maxLimit: 5 }` with `defaultLimit`
 * unset, so a later simplification that routed these cases through `assertAiConfig` would make the
 * self-contradictory pair unconstructible and quietly delete the only thing that kills the
 * unclamped-fallback mutant. The resolver has to be right for an input boot would never hand it,
 * because the boot relation is a second control and not this one's precondition.
 *
 * The two controls and which is which: the boot relation is the SAFETY mechanism, because with
 * `defaultLimit <= maxLimit` refused on resolved values the fallback branch cannot exceed
 * `maxLimit`; the clamp here is belt and braces. The rail corrected itself on that, having first
 * called the ordering "for legibility rather than for safety".
 */
test.group('behavior | the retrieval limit has one producer', () => {
  const retrieval = (block: Partial<AIRetrievalConfig>): AIRetrievalConfig =>
    block as AIRetrievalConfig

  test('an absent block resolves to the shipped default', ({ assert }) => {
    assert.equal(resolveRetrievalLimit(undefined, undefined), DEFAULT_RETRIEVAL_LIMIT)
  })

  test('an absent block clamps a request to the shipped ceiling', ({ assert }) => {
    assert.equal(resolveRetrievalLimit(5_000, undefined), MAX_RETRIEVAL_LIMIT)
  })

  test("a request's ask is honoured when it fits", ({ assert }) => {
    assert.equal(resolveRetrievalLimit(3, retrieval({ defaultLimit: 8, maxLimit: 20 })), 3)
  })

  test("a request's ask is clamped by maxLimit", ({ assert }) => {
    assert.equal(resolveRetrievalLimit(100, retrieval({ defaultLimit: 8, maxLimit: 20 })), 20)
  })

  /**
   * THE MUTANT'S ONLY KILLER, and the case the group's docblock exists to protect.
   *
   * Restore the unclamped fallback and this goes red: the shipped copies both clamped the branch
   * the client named and left the fallback alone, in two files, so a host with a maxLimit below
   * the resolved default served the default to every request that asked for nothing. Boot refuses
   * that pair now, which is exactly why this case cannot be rewritten to go through boot.
   */
  test('the FALLBACK branch is clamped too, which neither shipped copy did', ({ assert }) => {
    assert.equal(
      resolveRetrievalLimit(undefined, retrieval({ defaultLimit: 200, maxLimit: 50 })),
      50
    )
  })

  test('a configured default below the cap is served whole', ({ assert }) => {
    assert.equal(resolveRetrievalLimit(undefined, retrieval({ defaultLimit: 8, maxLimit: 50 })), 8)
  })

  test('the boundary is <=, so equal numbers resolve to that number', ({ assert }) => {
    assert.equal(resolveRetrievalLimit(undefined, retrieval({ defaultLimit: 8, maxLimit: 8 })), 8)
    assert.equal(resolveRetrievalLimit(8, retrieval({ defaultLimit: 8, maxLimit: 8 })), 8)
  })

  test('a partial block takes the shipped value for the half it did not name', ({ assert }) => {
    // Both halves, because a resolver that defaults one side and not the other is the shape the
    // two shipped copies had: each read `?? MAX_RETRIEVAL_LIMIT` and `?? DEFAULT_RETRIEVAL_LIMIT`
    // for itself, which is how they could agree on the defaults and disagree on the clamp.
    assert.equal(
      resolveRetrievalLimit(undefined, retrieval({ maxLimit: 20 })),
      DEFAULT_RETRIEVAL_LIMIT
    )
    assert.equal(resolveRetrievalLimit(5_000, retrieval({ defaultLimit: 4 })), MAX_RETRIEVAL_LIMIT)
  })
})
