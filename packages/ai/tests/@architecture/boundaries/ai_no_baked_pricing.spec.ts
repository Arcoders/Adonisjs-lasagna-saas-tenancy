import { test } from '@japa/runner'
// The no-baked-pricing guard is a repo-root script (it runs in `npm run check`); import
// its pure auditor to exercise the "nothing hardwired" rule for the cost governor.
import { auditBakedPricing } from '../../../../../scripts/check-ai-no-baked-pricing.mjs'

const SOME_MODULE = 'packages/ai/src/services/whatever.ts'
const CONSTANTS = 'packages/ai/src/config/constants.ts'

const scan = (source: string, path = SOME_MODULE) => auditBakedPricing([{ path, source }])

test.group('architectural: no vendor price is baked into the AI package', () => {
  test('a price literal in source is a violation', ({ assert }) => {
    // The whole constitution for this block in one rule. A bundled price is wrong the week
    // a vendor changes a tier, wrong for every negotiated contract, and wrong for every
    // BYOK deployment, and being wrong here means enforcing a budget on a number nobody
    // chose.
    const problems = scan('const price = { inputMicrosPerKToken: 3, outputMicrosPerKToken: 15 }')
    assert.isAtLeast(problems.length, 1)
    assert.match(problems[0]!, /price-shaped identifier/)
  })

  test('it catches a price smuggled in under a different word', ({ assert }) => {
    for (const line of [
      'const costPerToken = 0.002',
      'const pricing = 15',
      'const tokenRate = 3',
      'export const claudeCost = 8',
    ]) {
      assert.isAtLeast(scan(line).length, 1, `"${line}" should be refused`)
    }
  })

  test('a vendor model name beside a money word is a violation', ({ assert }) => {
    // The shape of a price table even when no literal is on the same line.
    const problems = scan("const table = { 'gpt-4o': PRICE_USD_PER_KTOKEN }")
    assert.isAtLeast(problems.length, 1)
    assert.match(problems.join(' '), /vendor model name on a line that also mentions money/)
  })

  test('constants.ts may hold unit conversions and bounds, which are not prices', ({ assert }) => {
    // A price answers "what does this model cost". A tokens-per-price-unit conversion and
    // a chars-per-token ceiling answer neither, and the estimator needs both.
    assert.deepEqual(
      auditBakedPricing([
        {
          path: CONSTANTS,
          source: [
            'export const AI_COST_TOKENS_PER_PRICE_UNIT = 1_000',
            'export const MAX_AI_COST_REQUEST_MICROS = 1_000_000_000_000',
            'export const DEFAULT_AI_COST_SOFT_THRESHOLD = 0.8',
          ].join('\n'),
        },
      ]),
      []
    )
  })

  test('an error-code table is not a price table', ({ assert }) => {
    // The false positive that would make this guard useless: `cost_price_unknown: 402` is
    // a snake_case error code next to an HTTP status. Prices here are camelCase
    // properties, error codes are snake_case, and the rule encodes that difference rather
    // than needing an allowlist that would rot.
    assert.deepEqual(
      scan(
        [
          'const STATUS_BY_CODE = {',
          '  cost_price_unknown: 402,',
          '  cost_cap_exceeded: 402,',
          '  rate_limited: 429,',
          '}',
        ].join('\n'),
        'packages/ai/src/runtime/ai_exception.ts'
      ),
      []
    )
  })

  test('a zero is not a price', ({ assert }) => {
    // `settledMicros: 0` and friends are initial state, not a rate.
    assert.deepEqual(scan('const settledMicros = 0\nlet costMicros: number = 0'), [])
  })

  test('a comment about pricing is not pricing', ({ assert }) => {
    assert.deepEqual(
      scan('// a vendor might charge inputMicrosPerKToken: 3, which is why we do not'),
      []
    )
  })

  test('a model name with no money word beside it is fine', ({ assert }) => {
    // Model names are legitimate throughout the package: the allow-list, the provider
    // defaults, the docs. Only their appearance NEXT TO money is the tell.
    assert.deepEqual(scan("export const DEFAULT_CLAUDE_MODEL = 'claude-opus-4-8'"), [])
  })
})
