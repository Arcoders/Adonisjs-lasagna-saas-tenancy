import { test } from '@japa/runner'
// The I4 guard is a repo-root script (it runs in `npm run check`); import its
// pure auditor to exercise the rule that the satellite never AUTHORS a
// system-role message (host system prompts pass through as data; retrieved
// content is fenced in a user turn by buildRetrievalContext).
import {
  auditStandingPromptPurity,
  auditSystemPromptPurity,
} from '../../../../../scripts/check-ai-invariant-4.mjs'

test.group('architectural: I4 system-prompt purity guard', () => {
  test('a user-role retrieved-context message passes', ({ assert }) => {
    const problems = auditSystemPromptPurity([
      { path: 'src/retrieval/context_builder.ts', source: "return { role: 'user', content }" },
    ])
    assert.deepEqual(problems, [])
  })

  test('the role TYPE union is not flagged (it is not a constructed message)', ({ assert }) => {
    const problems = auditSystemPromptPurity([
      {
        path: 'src/config/ai_provider_contract.ts',
        source: "readonly role: 'system' | 'user' | 'assistant'",
      },
    ])
    assert.deepEqual(problems, [])
  })

  test('a parse-time allow-list is not flagged', ({ assert }) => {
    const problems = auditSystemPromptPurity([
      { path: 'src/x.ts', source: "const ROLES = new Set(['system', 'user', 'assistant'])" },
    ])
    assert.deepEqual(problems, [])
  })

  test('a satellite-authored { role: "system", content } message is an I4 violation', ({
    assert,
  }) => {
    const problems = auditSystemPromptPurity([
      { path: 'src/x.ts', source: "messages.push({ role: 'system', content: retrieved })" },
    ])
    assert.lengthOf(problems, 1)
    assert.match(problems[0], /must not author a system-role message/)
  })

  test('a system role as the last property (role last) is still flagged', ({ assert }) => {
    const problems = auditSystemPromptPurity([
      { path: 'src/x.ts', source: 'const m = { content: x, role: "system" }' },
    ])
    assert.lengthOf(problems, 1)
  })

  test('a comment mentioning role: "system" is not flagged', ({ assert }) => {
    const problems = auditSystemPromptPurity([
      { path: 'src/x.ts', source: "// never construct role: 'system' from tenant data" },
    ])
    assert.deepEqual(problems, [])
  })
})

/**
 * I4's second clause. The first one cannot see this class at all: a host prompt
 * option that takes the request is a system prompt the satellite never authors and
 * never has to, because the host hands it a fresh one per call. That is the same
 * leak with the authorship moved, so the declaration is what gets scanned.
 */
test.group('architectural: I4 standing-prompt purity guard', () => {
  test('a prompt option declared as data passes', ({ assert }) => {
    const problems = auditStandingPromptPurity([
      { path: 'src/config/define_config.ts', source: '  prompt?: readonly AIExtractPromptTurn[]' },
    ])
    assert.deepEqual(problems, [])
  })

  test('an option that merely bounds a prompt is not a prompt', ({ assert }) => {
    const problems = auditStandingPromptPurity([
      { path: 'src/config/define_config.ts', source: '  maxPromptChars?: number' },
    ])
    assert.deepEqual(problems, [])
  })

  test('a prompt declared as an arrow type is a violation', ({ assert }) => {
    const problems = auditStandingPromptPurity([
      {
        path: 'src/config/define_config.ts',
        source: '  prompt?: (ctx: HttpContext, tenant: Tenant) => readonly AIExtractPromptTurn[]',
      },
    ])
    assert.lengthOf(problems, 1)
    assert.match(problems[0], /must be declared as data/)
  })

  test('the same leak wearing a resolver type is a violation', ({ assert }) => {
    // The shape this package already uses for "call the host per request", so the
    // day someone reaches for it here, the guard has to be the one that notices.
    const problems = auditStandingPromptPurity([
      { path: 'src/config/define_config.ts', source: '  systemPrompt?: PromptResolver' },
    ])
    assert.lengthOf(problems, 1)
  })

  test('a comment describing the forbidden shape is not flagged', ({ assert }) => {
    const problems = auditStandingPromptPurity([
      { path: 'src/config/define_config.ts', source: '  // never prompt?: (ctx) => turns' },
    ])
    assert.deepEqual(problems, [])
  })
})
