import { test } from '@japa/runner'
// The I10 guard is a repo-root script (it runs in `npm run check`); import its pure
// auditor to exercise the rule that no priced egress happens without a resolved price and
// that cost_gate.ts is the only module that resolves or applies one.
import {
  auditPricedEgress,
  auditPriceNameExemptions,
  auditScopeBrandCasts,
  PRICE_NAME_EXEMPT,
} from '../../../../../scripts/check-ai-invariant-10.mjs'

const GATE = 'packages/ai/src/cost/cost_gate.ts'
const SPINE = 'packages/ai/src/stream/stream_extension.ts'
const CHAT = 'packages/ai/src/chat/ai_chat_controller.ts'
const RETRIEVAL = 'packages/ai/src/retrieval/retrieval_service.ts'
const INGESTION = 'packages/ai/src/retrieval/embedding_ingestion_service.ts'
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
    // THREE findings and not one, since rule 3 began reading every token reserve: this fixture
    // has no gate anywhere, so the reserve also has no gate and no hold above it in its window.
    // Written out because the obvious expectation is one, and a count nobody re-reads is how a
    // case stops measuring what it names.
    assert.lengthOf(problems, 3)
    assert.isTrue(problems.some((problem) => /never calls enforceCostGate/.test(problem)))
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
    // The message is the window's since the `linesOf` repair: a hold that sits after the reserve is
    // a reserve with no hold ABOVE it, which is the same defect read from the reserve's side rather
    // than from the file's.
    assert.match(problems[0]!, /token reserve with no currency hold above it/)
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
      problems.some((problem) => /token reserve with no enforceCostGate above it/.test(problem)),
      `expected an ordering violation, got: ${problems.join(' | ')}`
    )
  })

  test('the SECOND token reserve in a file is examined, which it was not until Q2', ({
    assert,
  }) => {
    // THE INERT HALF OF THIS RULE, as a case. `08-cost-quota.md`'s honesty bound names it: the
    // reader answered the FIRST match per file, so in the ingestion service the gate and hold
    // inside `ingest` were the only pair ever examined, and `reserveForOffload`'s own pair a
    // hundred lines below was never read. The rule reported OK over a site it had not looked at.
    //
    // The fixture is the real file's shape: one correct egress, then a second one with no gate and
    // no hold of its own. Before the repair this was GREEN, because the first three lines satisfied
    // everything the rule asked of the whole file.
    const problems = auditPricedEgress(
      corpus({
        [INGESTION]: [
          goodEgress,
          'async reserveForOffload(tenant, request) {',
          '  tokenReservation = await this.deps.quota.reserve(tenant, AI_TOKENS_QUOTA, perChunk)',
          '}',
        ].join('\n'),
      })
    )
    assert.lengthOf(problems, 2)
    assert.isTrue(
      problems.every((problem) => /:5:/.test(problem)),
      `both findings must name the second reserve, got: ${problems.join(' | ')}`
    )
    assert.isTrue(problems.some((problem) => /no currency hold above it/.test(problem)))
    assert.isTrue(problems.some((problem) => /no enforceCostGate above it/.test(problem)))
  })

  test('a second egress with its OWN gate and hold passes, so the window is not a floor', ({
    assert,
  }) => {
    // The other direction, and it is the shape the real ingestion service has: two priced egresses
    // in one file, each with its own pair. `reserveCostPlan` counts as the hold here, because Q2
    // made it the mint and left `holdCost` a wrapper over it, so a rule naming only the wrapper
    // would have gone quiet on the one site that calls the mint directly.
    const problems = auditPricedEgress(
      corpus({
        [INGESTION]: [
          goodEgress,
          'const plan2 = await enforceCostGate({ tenant }, this.deps.aiConfig)',
          'const placed = await reserveCostPlan(this.deps.quota, tenant, plan2)',
          'tokenReservation = await this.deps.quota.reserve(tenant, AI_TOKENS_QUOTA, perChunk)',
        ].join('\n'),
      })
    )
    assert.deepEqual(problems, [])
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

/**
 * X8's cast rule, and it is the ONLY rule X8 adds to this guard.
 *
 * The first design wanted a syntactic rule over `worstCaseMicros` reads. It is dropped because it
 * would have gone red on three LEGITIMATE aggregate reads, the audit row's `estimatedCostMicros`,
 * the over-cap refusal and `hasCostToHold`, and a scan needing a carve-out for correct code is a
 * scan that gets silenced. What is left is the residue every brand here has: `CallHold` makes
 * `hold: plan.worstCaseMicros` a type error, and `as CallHold` puts it straight back.
 */
const MINT = [
  'export type RequestWorstCase = WholeMicros & { readonly [REQUEST_SCOPE]: 1 }',
  'export type CallHold = WholeMicros & { readonly [CALL_SCOPE]: 1 }',
  'return { worstCaseMicros: worstCaseMicros as RequestWorstCase, holdFrom: () => re as CallHold }',
].join('\n')

test.group('architectural: I10, the scope brands X8 added', () => {
  const brandCorpus = (overrides: Record<string, string> = {}) =>
    Object.entries({ [GATE]: MINT, ...overrides }).map(([path, source]) => ({ path, source }))

  test('the mint asserting both brands passes', ({ assert }) => {
    assert.deepEqual(auditScopeBrandCasts(brandCorpus()), [])
  })

  test('A FOREIGN CAST FAILS, which is the one door the type leaves open', ({ assert }) => {
    const problems = auditScopeBrandCasts(
      brandCorpus({ [CHAT]: 'hold: plan.worstCaseMicros as CallHold,' })
    )
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /one sanctioned site/)
  })

  test('and the laundered form inside the mint fails too', ({ assert }) => {
    // The other brand rules here do not need to say this; inside the mint a direct match passes
    // while `as unknown as` bypasses the compiler's only check on what is being minted.
    const problems = auditScopeBrandCasts(
      brandCorpus({ [GATE]: `${MINT}\nconst forged = x as unknown as CallHold` })
    )
    assert.isAtLeast(problems.length, 1)
    assert.isTrue(problems.some((problem) => /laundered/.test(problem)))
  })

  test('A MINT THAT STOPS ASSERTING FAILS, so the rule cannot go green by its subject leaving', ({
    assert,
  }) => {
    const problems = auditScopeBrandCasts(
      brandCorpus({ [GATE]: 'export type CallHold = WholeMicros\nreturn { worstCaseMicros }' })
    )
    assert.lengthOf(problems, 2, 'one per brand')
    assert.isTrue(problems.every((problem) => /no \`as /.test(problem)))
  })

  test('the gate missing entirely fails rather than passing', ({ assert }) => {
    const problems = auditScopeBrandCasts([{ path: CHAT, source: 'const x = 1' }])
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /examined nothing/)
  })

  test('a cast named only in a COMMENT is not a cast', ({ assert }) => {
    assert.deepEqual(
      auditScopeBrandCasts(
        brandCorpus({ [CHAT]: '// never write `x as CallHold` outside the mint' })
      ),
      []
    )
  })
})
