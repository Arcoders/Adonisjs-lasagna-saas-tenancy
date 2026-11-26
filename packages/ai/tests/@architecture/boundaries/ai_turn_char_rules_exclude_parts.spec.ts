import { test } from '@japa/runner'
import {
  aiMessage,
  appendedTurnChars,
  TURN_CHAR_RULES,
} from '../../../src/runtime/content_parts.js'
import type { AIMessage } from '../../../src/config/ai_provider_contract.js'

/**
 * C2 (D2-I2): what a re-sent turn costs is decided field by field, and the one field it
 * must deliberately skip carries its reason.
 *
 * ## WHY THIS IS AN ARCHITECTURAL SPEC AND NOT A BEHAVIOURAL ONE
 *
 * The compiler already holds that `TURN_CHAR_RULES` is total over `keyof AIMessage`, so
 * a field added to the interface does not compile until somebody classifies it. What no
 * type can hold is WHICH WAY a field was classified and WHY, and for `parts` that is the
 * whole content of the decision: the first design of this invariant proposed one ruler
 * folding every field in, and it walked straight into INVARIANT I14.
 *
 * `content` IS the textual projection of `parts`, so a total counting both would
 * double-count every text part, and an image part contributes no text deliberately, so
 * folding `parts` in would price a base64 payload as prompt characters and change the
 * cost reservation for every vision request by orders of magnitude. The proposal was
 * withdrawn whole, and the exclusion that replaced it is worth exactly as much as the
 * reason attached to it: a future reader who finds `parts` unpriced and no reason will
 * price it, and the first vision request after that is billed for its pixels.
 *
 * So this spec pins the KIND and the REASON, which is the property the compiler cannot
 * check, in the shape `ai_route_reason_depth.spec.ts` already uses.
 */
test.group('boundaries | C2: TURN_CHAR_RULES prices a turn field by field', () => {
  test('`parts` is excluded and its reason cites I14', ({ assert }) => {
    const rule = TURN_CHAR_RULES.parts
    assert.equal(rule.kind, 'excluded', 'pricing `parts` double-counts every text part')
    assert.include(
      rule.kind === 'excluded' ? rule.reason : '',
      'I14',
      'the exclusion is worth what its reason is worth: without the citation the next ' +
        'reader prices it and the first vision request after that is billed for its pixels'
    )
  })

  test('every field is decided, and every exclusion says why', ({ assert }) => {
    const fields = Object.keys(TURN_CHAR_RULES) as (keyof AIMessage)[]
    // The interface has five members today. A floor rather than an equality, because the
    // compiler already refuses an incomplete table and what this arm is for is a table
    // that was NARROWED along with the interface.
    assert.isAtLeast(fields.length, 5)
    for (const field of fields) {
      const rule = TURN_CHAR_RULES[field]
      if (rule.kind === 'excluded') {
        assert.isAtLeast(
          rule.reason.length,
          40,
          `${field}'s exclusion reason is a sentence, not a shrug`
        )
      } else {
        assert.isFunction(rule.measure, `${field} is priced, so it knows how to measure itself`)
      }
    }
  })

  test('`content` and `toolCalls` are both priced, which is the omitted term', ({ assert }) => {
    assert.equal(TURN_CHAR_RULES.content.kind, 'priced')
    assert.equal(TURN_CHAR_RULES.toolCalls.kind, 'priced')

    // The defect in one assertion. The loop charged `assistantTurn.content.length`, so a
    // re-sent assistant turn's tool calls cost nothing while the vendor serialized every
    // one of them into the prompt.
    const withCalls = aiMessage({
      role: 'assistant',
      content: 'abc',
      toolCalls: [{ id: 'c1', name: 'count_bookings', arguments: '{"tenant":1}' }],
    })
    assert.equal(
      appendedTurnChars(withCalls),
      'abc'.length + 'count_bookings'.length + '{"tenant":1}'.length
    )
    assert.isAbove(
      appendedTurnChars(withCalls),
      withCalls.content.length,
      'the figure the shipped code produced'
    )
  })

  test('a parts-bearing turn is priced on its projection ONCE, not twice', ({ assert }) => {
    const multi = aiMessage({
      role: 'user',
      parts: [
        { kind: 'text', text: 'what is ' },
        { kind: 'text', text: 'this' },
      ],
    })
    // The arithmetic the first design would have produced. `content` IS the projection
    // of `parts`, so a ruler folding both in counts every text part twice: here that is
    // 24 instead of 12. The assertion is the equality rather than a bound, because the
    // defect is a specific wrong number and not a direction.
    assert.equal(appendedTurnChars(multi), multi.content.length)
    assert.equal(appendedTurnChars(multi), 'what is this'.length)
    assert.notEqual(appendedTurnChars(multi), 'what is this'.length * 2)

    // An image part is not constructible here, and that is M1's doing rather than a gap
    // in this case: `AIMessage.parts` admits only BRANDED image parts, so the only route
    // to one is the image admission. What that means for this ruler is already covered:
    // an image contributes no text to `content`, `content` is what is priced, and the
    // blind spot is inherited from I14 rather than invented here. If it becomes wrong it
    // becomes wrong for I14 first, and for the injection classifier and the DLP window
    // with it.
  })
})
