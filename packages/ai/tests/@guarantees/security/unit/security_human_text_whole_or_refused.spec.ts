import { test } from '@japa/runner'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'
import { renderActionSummary } from '../../../../src/tools/tool_gate.js'
import { runReviewRules } from '../../../../src/extraction/review_gate.js'
import { boundedHumanText, HUMAN_TEXT_REFUSALS } from '../../../../src/runtime/human_text.js'
import { AI_TOOL_ARGS_SUMMARY_MAX_CHARS } from '../../../../src/config/constants.js'
import AIException from '../../../../src/runtime/ai_exception.js'
import {
  __resetAiGuardCounters,
  __resetAiGuardRateLimit,
  __setAiGuardDispatcherForTests,
} from '../../../../src/guards/ai_guard_audit.js'
import type { AIToolHostDefinition } from '../../../../src/config/define_config.js'

const tenant = { id: 't1' } as unknown as TenantModelContract

function actionTool(summarizeArgs: AIToolHostDefinition['summarizeArgs']): AIToolHostDefinition {
  return {
    name: 'cancel_booking',
    description: 'cancel a booking',
    inputSchema: {},
    handler: async () => ({}),
    mode: 'action',
    ...(summarizeArgs ? { summarizeArgs } : {}),
  }
}

/**
 * The text a human reads before authorizing an effect is shown whole or not at all.
 *
 * THE BEHAVIOUR CHANGE IS DELIBERATE AND IS THE USER'S DECISION OF 2026-11-12: refuse by
 * default, with no escape hatch, the bound being documented to hosts and the host's fix
 * deterministic. A deployment whose `summarizeArgs` runs long goes from silently trimmed to
 * refused, and that is the point. What a person approves is the only thing standing between an
 * indirect prompt injection and a mutation, and half a sentence about a refund is worse than no
 * sentence, because no sentence refuses.
 *
 * NOTHING COVERED THIS BEFORE. The truncation shipped in two places, the filed
 * `tool_gate.ts:343` and the unfiled mirror in the review gate, and the suite was GREEN with the
 * brand landed and no spec added, which is how a silent trim survives a rewrite. The compiler
 * holds the half it can: planting `.slice(0, MAX)`, `.substring(0, MAX)` or even a
 * template-literal re-wrap at the narrowed return each give the same
 * `TS2322: Type 'string' is not assignable to type 'WholeHumanText'`, so the spelling does not
 * matter. These rows hold what a type cannot: which refusal a caller gets.
 */
test.group('security | a human-facing summary is whole or refused', (group) => {
  let captured: { id: string; metadata?: Record<string, unknown> }[] = []

  group.each.setup(() => {
    captured = []
    __resetAiGuardCounters()
    __resetAiGuardRateLimit()
    __setAiGuardDispatcherForTests(async (payload) => {
      captured.push(payload as unknown as { id: string; metadata?: Record<string, unknown> })
    })
  })

  group.each.teardown(() => {
    __setAiGuardDispatcherForTests(undefined)
    __resetAiGuardCounters()
    __resetAiGuardRateLimit()
  })

  test('a summary one character past the bound REFUSES rather than trimming', async ({
    assert,
  }) => {
    const long = 'x'.repeat(AI_TOOL_ARGS_SUMMARY_MAX_CHARS + 1)
    let caught: unknown
    try {
      renderActionSummary(
        actionTool(() => long),
        {},
        tenant.id
      )
    } catch (error) {
      caught = error
    }
    assert.instanceOf(caught, AIException)
    assert.equal((caught as AIException).aiCode, 'tool_action_disabled')
    assert.match((caught as AIException).message, /shown whole or not at all/)

    await new Promise((resolve) => setImmediate(resolve))
    const denied = captured.filter((event) => event.metadata?.reason === 'summary_over_bound')
    assert.lengthOf(denied, 1, 'the refusal is announced with its own reason word')
  })

  test('a summary exactly AT the bound is admitted', ({ assert }) => {
    // The off-by-one, both sides. A door refusing everything satisfies the row above, and the
    // documented bound is what a host is told it may use, so the boundary value has to work or
    // the documentation is wrong by one.
    const exact = 'x'.repeat(AI_TOOL_ARGS_SUMMARY_MAX_CHARS)
    const rendered = renderActionSummary(
      actionTool(() => exact),
      {},
      tenant.id
    )
    assert.lengthOf(rendered, AI_TOOL_ARGS_SUMMARY_MAX_CHARS)
    assert.equal(rendered, exact, 'and it is the same text, not a copy that happens to match')
  })

  test('the three refusals stay distinguishable, and over-bound is not the empty one', ({
    assert,
  }) => {
    // A throwing summarizer, an empty one and an over-long one are three different host bugs
    // with three different fixes, and collapsing them is the shape this package has been burned
    // by before. `summary_failed` is the throw, `summary_empty` the blank, `summary_over_bound`
    // the essay.
    const reasons = new Set<unknown>()
    for (const summarize of [
      (): string => {
        throw new Error('the host summarizer blew up')
      },
      () => '   ',
      () => 'x'.repeat(AI_TOOL_ARGS_SUMMARY_MAX_CHARS + 50),
    ]) {
      try {
        renderActionSummary(actionTool(summarize), {}, tenant.id)
        assert.fail('the action should have been refused')
      } catch (error) {
        assert.instanceOf(error, AIException)
        reasons.add((error as AIException).message)
      }
    }
    assert.lengthOf([...reasons], 3, 'three host bugs, three messages')
  })

  test('THE UNFILED MIRROR: a review rule past the bound makes the set unavailable', async ({
    assert,
  }) => {
    // `review_gate.ts:182-184` is the sibling nobody filed, and it truncated the same way. Its
    // refusal is a plain `throw` rather than a guard event, deliberately and for a reason the
    // invariant states separately: the runner already converts any throw here into the
    // `unavailable` verdict, which is the honest answer, since a held extraction nobody could
    // render a sentence for is one nobody can decide about.
    const verdict = await runReviewRules({
      rules: [
        {
          name: 'essay',
          when: () => true,
          summarize: () => 'y'.repeat(AI_TOOL_ARGS_SUMMARY_MAX_CHARS + 1),
        },
      ],
      value: {},
      settings: { timeoutMs: 1_000 },
      tenantId: tenant.id,
      schemaName: 'invoice',
      signal: new AbortController().signal,
    })
    assert.isFalse(verdict.ok)
    assert.equal(verdict.ok ? '' : verdict.reason, 'unavailable')
    assert.match(verdict.ok ? '' : verdict.detail, /whole or not at all/)
  })

  test('a review rule inside the bound still produces its demand', async ({ assert }) => {
    // Anti-inert for the row above, and it is the row that would have caught a refusal applied
    // to everything: the review path exists to hold a document for a person, and a rail that
    // answers `unavailable` to every rule holds nothing.
    const verdict = await runReviewRules({
      rules: [{ name: 'ok', when: () => true, summarize: () => 'Release invoice INV-1 for Ana' }],
      value: {},
      settings: { timeoutMs: 1_000 },
      tenantId: tenant.id,
      schemaName: 'invoice',
      signal: new AbortController().signal,
    })
    assert.isTrue(verdict.ok)
    assert.deepEqual(verdict.ok && verdict.required ? verdict.demands.map((d) => d.summary) : [], [
      'Release invoice INV-1 for Ana',
    ])
  })

  test('the mint answers every reason in its vocabulary, and nothing else', ({ assert }) => {
    // Anti-inert over the vocabulary: a reason nobody can produce is a reason nobody maintains.
    const produced = new Set<string>()
    for (const value of [
      undefined,
      42,
      '',
      '   ',
      'x'.repeat(AI_TOOL_ARGS_SUMMARY_MAX_CHARS + 1),
    ]) {
      const verdict = boundedHumanText(value)
      if (verdict.kind === 'refused') produced.add(verdict.reason)
    }
    assert.deepEqual([...produced].sort(), [...HUMAN_TEXT_REFUSALS].sort())

    const whole = boundedHumanText('a sentence a person can judge')
    assert.equal(whole.kind, 'whole')
  })
})
