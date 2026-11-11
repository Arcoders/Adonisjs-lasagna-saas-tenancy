import { test } from '@japa/runner'
// The no-baked-models guard is a repo-root script (it runs in `npm run check`); import its
// pure auditor to exercise the "which models exist is the host's answer" rule.
import { auditBakedModels } from '../../../../../scripts/check-ai-no-baked-models.mjs'

const SOME_MODULE = 'packages/ai/src/services/whatever.ts'
const PROVIDER_DEFAULTS = 'packages/ai/src/egress/providers/provider_constants.ts'

const scan = (source: string, path = SOME_MODULE) => auditBakedModels([{ path, source }])

test.group('architectural: no vendor model table is baked into the AI package', () => {
  test('a model id in ordinary source is a violation', ({ assert }) => {
    const problems = scan("const DEFAULT = 'gpt-4o'")
    assert.isAtLeast(problems.length, 1)
    assert.match(problems[0]!, /vendor model identifier in source/)
  })

  test('it catches the table the pricing scan cannot see', ({ assert }) => {
    // The gap this guard exists for. No money word anywhere on the line, so
    // check-ai-no-baked-pricing waves it through, and it is a catalog: exactly the thing
    // config.ai.models.catalog is the answer to.
    const problems = scan(
      [
        'const CAPABILITIES = {',
        "  'claude-opus-4-8': ['vision', 'tools'],",
        "  'gemini-1.5-pro': ['vision', 'longContext'],",
        '}',
      ].join('\n')
    )
    assert.isAtLeast(problems.length, 2)
  })

  test('a provider name is not a model id', ({ assert }) => {
    // The distinction the whole scan rests on. Provider names appear legitimately in the
    // allow-list, the registry and the config blocks; requiring the hyphen is what lets
    // this rule be strict instead of needing an allowlist that would rot.
    assert.deepEqual(scan("const BUILTIN_KEYS = ['claude', 'deepseek', 'kimi'] as const"), [])
    assert.deepEqual(scan("readonly name: AIProviderName = 'claude'"), [])
  })

  test('a vendor hostname is not a model id', ({ assert }) => {
    // Scanned as an ordinary module rather than the exempt one, so this proves the
    // hostnames are clean by the STRICT rule and not by the exemption.
    assert.deepEqual(
      scan(
        [
          "export const DEFAULT_DEEPSEEK_BASE_URL = 'https://api.deepseek.com'",
          "export const DEFAULT_KIMI_BASE_URL = 'https://api.moonshot.ai/v1'",
        ].join('\n')
      ),
      []
    )
  })

  test('the provider-defaults file may name a default model', ({ assert }) => {
    assert.deepEqual(
      auditBakedModels([
        {
          path: PROVIDER_DEFAULTS,
          source: [
            "export const DEFAULT_CLAUDE_MODEL = 'claude-opus-4-8'",
            "export const DEFAULT_DEEPSEEK_MODEL = 'deepseek-chat'",
            "export const DEFAULT_KIMI_MODEL = 'kimi-latest'",
          ].join('\n'),
        },
      ]),
      []
    )
  })

  test('the exempt file may not make a capability claim about one', ({ assert }) => {
    // An exemption with no rule of its own is a blank cheque, and the file allowed to name
    // a model is exactly where a table of them would be written next.
    const problems = auditBakedModels([
      {
        path: PROVIDER_DEFAULTS,
        source: [
          "export const DEFAULT_CLAUDE_MODEL = 'claude-opus-4-8'",
          "export const VISION_MODELS = ['claude-opus-4-8']",
        ].join('\n'),
      },
    ])
    assert.isAtLeast(problems.length, 1)
    assert.match(problems.join(' '), /capability claim about a named model/)
  })

  test('an exemption whose file stopped naming models is stale, and says so', ({ assert }) => {
    // Anti-inert. A scan whose only rule has nothing left to apply to reads green forever,
    // which is indistinguishable from a scan that is working.
    const problems = auditBakedModels([
      { path: PROVIDER_DEFAULTS, source: "export const DEFAULT_ANTHROPIC_VERSION = '2023-06-01'" },
    ])
    assert.isAtLeast(problems.length, 1)
    assert.match(problems.join(' '), /exemption this scan grants it is stale/)
  })

  test('a comment naming a model is not a table', ({ assert }) => {
    assert.deepEqual(scan('// a host might declare gpt-4o here, which is why we do not'), [])
  })
})
