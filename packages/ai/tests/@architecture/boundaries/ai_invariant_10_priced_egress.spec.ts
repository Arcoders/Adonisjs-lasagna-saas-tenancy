import { test } from '@japa/runner'
// The I10 guard is a repo-root script (it runs in `npm run check`); import its pure
// auditor to exercise the rule that no priced egress happens without a resolved price and
// that cost_gate.ts is the only module that resolves or applies one.
import { auditPricedEgress } from '../../../../../scripts/check-ai-invariant-10.mjs'

const GATE = 'packages/ai/src/gateway/cost_gate.ts'
const SPINE = 'packages/ai/src/gateway/stream_extension.ts'
const CHAT = 'packages/ai/src/gateway/ai_chat_controller.ts'
const RETRIEVAL = 'packages/ai/src/services/retrieval_service.ts'
const INGESTION = 'packages/ai/src/services/embedding_ingestion_service.ts'

/** A priced egress in the shape the real ones have: gate, money, tokens. */
const goodEgress = [
  'const plan = await enforceCostGate({ tenant, provider, model }, this.deps.aiConfig)',
  'const cost = await holdCost(this.deps.quota, tenant, plan, this.deps.emitMetric)',
  'reservation = await this.deps.quota.reserve(tenant, AI_TOKENS_QUOTA, worstCase)',
].join('\n')

/** Every pinned file, so a fixture only exercises the rule it is about. */
function corpus(overrides: Record<string, string> = {}) {
  const base: Record<string, string> = {
    [GATE]: 'export type ModelPriceResolver = () => ModelPrice | null\nconfig.cost.priceBook(t, l)',
    [SPINE]: 'const cost = options.cost\nawait this.#quota.reserve(t, q, w)',
    [CHAT]: [
      'costPlan = await enforceCostGate({ tenant, provider: provider.name }, ai)',
      'quota: AI_TOKENS_QUOTA,',
    ].join('\n'),
    [RETRIEVAL]: goodEgress,
    [INGESTION]: goodEgress,
  }
  return Object.entries({ ...base, ...overrides }).map(([path, source]) => ({ path, source }))
}

test.group('architectural: I10 priced-egress guard', () => {
  test('the real shape passes', ({ assert }) => {
    assert.deepEqual(auditPricedEgress(corpus()), [])
  })

  test('a priced egress that never runs the cost gate is a violation', ({ assert }) => {
    // The silent failure this guard exists for: the gate is inert when config.ai.cost is
    // absent, so a missing call looks exactly like a host who configured no governor.
    // Nothing else in the suite would go red.
    const problems = auditPricedEgress(
      corpus({
        [RETRIEVAL]: 'reservation = await this.deps.quota.reserve(tenant, AI_TOKENS_QUOTA, w)',
      })
    )
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /never calls enforceCostGate/)
  })

  test('a price resolved outside the gate is a violation', ({ assert }) => {
    // The reference implementation this wave was designed against kept its price table in
    // two modules, so its gate and its meter could disagree about what one request cost.
    const problems = auditPricedEgress(
      corpus({
        [CHAT]: [
          'costPlan = await enforceCostGate({ tenant }, ai)',
          'const price: ModelPrice = await ai.cost.priceBook(tenant, lookup)',
          'quota: AI_TOKENS_QUOTA,',
        ].join('\n'),
      })
    )
    assert.isAtLeast(problems.length, 1)
    assert.match(problems[0]!, /resolves or names a price outside cost_gate/)
  })

  test('holding the money AFTER the tokens is a violation', ({ assert }) => {
    // Reserving tokens first means an over-budget refusal has to unwind a token hold, and
    // an unwind that fails shrinks a budget for a request that never ran.
    const problems = auditPricedEgress(
      corpus({
        [INGESTION]: [
          'const plan = await enforceCostGate({ tenant }, this.deps.aiConfig)',
          'reservation = await this.deps.quota.reserve(tenant, AI_TOKENS_QUOTA, worstCase)',
          'const cost = await holdCost(this.deps.quota, tenant, plan)',
        ].join('\n'),
      })
    )
    assert.isAtLeast(problems.length, 1)
    assert.match(problems[0]!, /currency hold is placed AFTER the token reserve/)
  })

  test('gating AFTER the reservation is a violation', ({ assert }) => {
    // A refused call must cost zero reserved budget, which is the only reason the gate
    // sits where it does rather than immediately before the provider dial.
    const problems = auditPricedEgress(
      corpus({
        [RETRIEVAL]: [
          'reservation = await this.deps.quota.reserve(tenant, AI_TOKENS_QUOTA, worstCase)',
          'const plan = await enforceCostGate({ tenant }, this.deps.aiConfig)',
          'const cost = await holdCost(this.deps.quota, tenant, plan)',
        ].join('\n'),
      })
    )
    assert.isAtLeast(problems.length, 1)
    assert.isTrue(
      problems.some((problem) => /cost gate runs AFTER quota\.reserve/.test(problem)),
      `expected an ordering violation, got: ${problems.join(' | ')}`
    )
  })

  test('a conditional gate is a violation, because absence would mean permission', ({ assert }) => {
    const problems = auditPricedEgress(
      corpus({
        [INGESTION]: [
          'if (this.deps.costGate) {',
          '  const plan = await enforceCostGate({ tenant }, this.deps.aiConfig)',
          '}',
          'const cost = await holdCost(this.deps.quota, tenant, plan)',
          'reservation = await this.deps.quota.reserve(tenant, AI_TOKENS_QUOTA, worstCase)',
        ].join('\n'),
      })
    )
    assert.isAtLeast(problems.length, 1)
    assert.match(problems[0]!, /applied conditionally/)
  })

  test('a comment mentioning a price does not count as resolving one', ({ assert }) => {
    const problems = auditPricedEgress([
      ...corpus(),
      {
        path: 'packages/ai/src/services/notes.ts',
        source: '// a ModelPriceResolver lives in cost_gate.ts and nowhere else',
      },
    ])
    assert.deepEqual(problems, [])
  })

  test('a moved priced-egress module fails loudly rather than silently passing', ({ assert }) => {
    // A scan that finds nothing and reports OK is worse than no scan at all.
    const problems = auditPricedEgress(corpus().filter((file) => file.path !== INGESTION))
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /missing/)
  })
})
