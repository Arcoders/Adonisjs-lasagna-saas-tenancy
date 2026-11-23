import { test } from '@japa/runner'
// The I14 guard is a repo-root script (it runs in `npm run check`); import its
// pure auditor to exercise the rule that a message carrying `parts` can only be
// minted by aiMessage(), which derives `content` as the textual projection.
import { auditContentProjection } from '../../../../../scripts/check-ai-invariant-14.mjs'

/** The constructor module has to be present or the whole scan is vacuous. */
const constructorModule = {
  path: 'packages/ai/src/runtime/content_parts.ts',
  source: 'export function aiMessage(options: AiMessageOptions): AIMessage {}',
}

/** A file that calls the constructor, so the anti-inert half is satisfied. */
const caller = {
  path: 'packages/ai/src/retrieval/context_builder.ts',
  source: "return aiMessage({ role: 'user', content })",
}

test.group('architectural: I14 content-projection guard', () => {
  test('the constructor plus a caller passes', ({ assert }) => {
    assert.deepEqual(auditContentProjection([constructorModule, caller]), [])
  })

  test('a message literal that sets parts elsewhere is a violation', ({ assert }) => {
    const problems = auditContentProjection([
      constructorModule,
      caller,
      {
        path: 'packages/ai/src/extraction/ai_extract_controller.ts',
        source: "messages.push({ role: 'user', content: text, parts: built })",
      },
    ])
    assert.lengthOf(problems, 1)
    assert.match(problems[0] ?? '', /must not set `parts`/)
  })

  test('an array literal assigned to parts is a violation too', ({ assert }) => {
    const problems = auditContentProjection([
      constructorModule,
      caller,
      { path: 'packages/ai/src/x.ts', source: "const m = { role: 'user', parts: [part] }" },
    ])
    assert.lengthOf(problems, 1)
  })

  test('the interface that DECLARES the field is not flagged', ({ assert }) => {
    assert.deepEqual(
      auditContentProjection([
        constructorModule,
        caller,
        {
          path: 'packages/ai/src/config/ai_provider_contract.ts',
          source: '  readonly parts?: readonly AIContentPart[]',
        },
      ]),
      []
    )
  })

  test('a parameter annotated with the part type is not flagged', ({ assert }) => {
    assert.deepEqual(
      auditContentProjection([
        constructorModule,
        caller,
        {
          path: 'packages/ai/src/extraction/extract_schema.ts',
          source: 'function count(parts: readonly AIContentPart[]): number {}',
        },
      ]),
      []
    )
  })

  test('shorthand forwarding is not flagged (the value came from the constructor)', ({
    assert,
  }) => {
    assert.deepEqual(
      auditContentProjection([
        constructorModule,
        caller,
        { path: 'packages/ai/src/x.ts', source: '  ...(parts === undefined ? {} : { parts }),' },
      ]),
      []
    )
  })

  test('a property READ is not flagged', ({ assert }) => {
    assert.deepEqual(
      auditContentProjection([
        constructorModule,
        caller,
        { path: 'packages/ai/src/x.ts', source: 'if (message.parts !== undefined) return true' },
      ]),
      []
    )
  })

  test('a comment mentioning parts: is not flagged', ({ assert }) => {
    assert.deepEqual(
      auditContentProjection([
        constructorModule,
        caller,
        { path: 'packages/ai/src/x.ts', source: '// never write parts: [] by hand' },
      ]),
      []
    )
  })

  test('a similarly named key is not flagged', ({ assert }) => {
    assert.deepEqual(
      auditContentProjection([
        constructorModule,
        caller,
        { path: 'packages/ai/src/x.ts', source: 'const meta = { imageParts: 2, textParts: 1 }' },
      ]),
      []
    )
  })

  test('the constructor module itself may place parts onto the object', ({ assert }) => {
    assert.deepEqual(
      auditContentProjection([
        {
          path: 'packages/ai/src/runtime/content_parts.ts',
          source: 'return { role, content: text, ...(parts === undefined ? {} : { parts }) }',
        },
        caller,
      ]),
      []
    )
  })

  test('A PARENTHESISED TYPE ANNOTATION IS A DECLARATION, which M1 of 16-images.md earned', ({
    assert,
  }) => {
    // The filter admitted `readonly` and a capitalized identifier, which was every annotation in
    // the package until `AiMessageOptions.parts` narrowed to a union: a local holding what the
    // constructor takes is annotated `(AITextPart | AdmittedImagePart)[]`, whose value side opens
    // with `(`, and this guard reported `extract_turns.ts:46` as an I14 violation. That is the
    // class D4 measured twice elsewhere, a rule pinning a SPELLING rather than the thing it means.
    assert.deepEqual(
      auditContentProjection([
        constructorModule,
        caller,
        {
          path: 'packages/ai/src/extraction/extract_turns.ts',
          source: '  const parts: (AITextPart | AdmittedImagePart)[] = []\n',
        },
      ]),
      []
    )
  })

  test('and an actual construction on the same shape is still flagged', ({ assert }) => {
    // The direction that keeps the widening honest: admitting `(` must not admit a literal.
    const problems = auditContentProjection([
      constructorModule,
      caller,
      {
        path: 'packages/ai/src/extraction/extract_turns.ts',
        source: "  send({ parts: [{ kind: 'image' }] })\n",
      },
    ])
    assert.lengthOf(problems, 1)
    assert.match(problems[0] ?? '', /must not set `parts`/)
  })

  test('a missing constructor module fails rather than passing vacuously', ({ assert }) => {
    const problems = auditContentProjection([caller])
    assert.lengthOf(problems, 1)
    assert.match(problems[0] ?? '', /missing; I14 has no constructor/)
  })

  test('a constructor nothing calls is inert and fails', ({ assert }) => {
    const problems = auditContentProjection([constructorModule])
    assert.lengthOf(problems, 1)
    assert.match(problems[0] ?? '', /inert/)
  })
})
