import { test } from '@japa/runner'
// The I10 guard is a repo-root script (it runs in `npm run check`); import its pure
// auditor to exercise the rule that no priced egress happens without a resolved price and
// that cost_gate.ts is the only module that resolves or applies one.
import {
  auditPricedEgress,
  auditPriceNameExemptions,
  PRICE_NAME_EXEMPT,
} from '../../../../../scripts/check-ai-invariant-10.mjs'

const GATE = 'packages/ai/src/gateway/cost_gate.ts'
const SPINE = 'packages/ai/src/gateway/stream_extension.ts'
const CHAT = 'packages/ai/src/gateway/ai_chat_controller.ts'
const RETRIEVAL = 'packages/ai/src/services/retrieval_service.ts'
const INGESTION = 'packages/ai/src/services/embedding_ingestion_service.ts'
// One of the three modules allowed to NAME a price type without resolving one.
const VALIDATE = 'packages/ai/src/config/validate_config.ts'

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

  test('a price RESOLVED outside the gate is a violation', ({ assert }) => {
    // The reference implementation this wave was designed against kept its price table in
    // two modules, so its gate and its meter could disagree about what one request cost.
    // Calling the price book is the act the invariant is actually about, and nothing is
    // ever exempt from it — not even the three modules allowed to name the types.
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
    assert.match(problems[0]!, /calls the host price book outside cost_gate/)
  })

  test('merely NAMING a price type outside the gate is a violation too', ({ assert }) => {
    // The weaker half of the choke. A module that holds the type but never calls the book
    // is still a second place a price can come to live, so it is refused unless it is one
    // of the three that declare, export or validate the shape.
    const problems = auditPricedEgress(
      corpus({
        [CHAT]: [
          'costPlan = await enforceCostGate({ tenant }, ai)',
          'let price: ModelPrice | null = null',
          'quota: AI_TOKENS_QUOTA,',
        ].join('\n'),
      })
    )
    assert.isAtLeast(problems.length, 1)
    assert.match(problems[0]!, /resolves or names a price outside cost_gate/)
  })

  test('the naming exemption buys naming, never a lookup', ({ assert }) => {
    // validate_config.ts may say "ModelPrice" to explain the signature it wants. The day
    // it calls one, the unexemptable rule catches it — which is the whole reason the two
    // strengths are separate rules rather than one list of forgiven files.
    const named = auditPricedEgress([
      ...corpus(),
      { path: VALIDATE, source: "fail('must be a function returning ModelPrice | null')" },
    ])
    assert.deepEqual(named, [])

    const called = auditPricedEgress([
      ...corpus(),
      { path: VALIDATE, source: 'const p = await cost.priceBook(tenant, lookup)' },
    ])
    assert.isAtLeast(called.length, 1)
    assert.match(called[0]!, /calls the host price book outside cost_gate/)
  })

  test('a naming exemption that stops naming a price is stale and refused', ({ assert }) => {
    // Both directions, the way the purge coverage map is checked. An exemption standing
    // over a module that no longer needs it silently re-admits whatever moves in next.
    const complete = () =>
      Object.keys(PRICE_NAME_EXEMPT).map((path) => ({ path, source: 'type X = ModelPrice' }))

    assert.deepEqual(auditPriceNameExemptions(complete()), [])

    const stale = complete().map((file, index) =>
      index === 0 ? { ...file, source: 'nothing priced here' } : file
    )
    const problems = auditPriceNameExemptions(stale)
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /names no price type any more/)
  })

  test('a naming exemption for a module that is gone is refused', ({ assert }) => {
    const problems = auditPriceNameExemptions(
      Object.keys(PRICE_NAME_EXEMPT)
        .slice(1)
        .map((path) => ({ path, source: 'type X = ModelPrice' }))
    )
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /not in the scanned corpus/)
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
