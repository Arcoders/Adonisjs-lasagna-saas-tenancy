import { test } from '@japa/runner'
import { enforceCostGate, nextCallHold } from '../../../src/cost/cost_gate.js'
import type { AiConfig } from '../../../src/config/define_config.js'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'

/**
 * X8 of `06-extraction.md` (D3-I8): a money figure carries its scope in its type.
 *
 * ## THE DEFECT, WHICH IS TWO QUANTITIES SHARING ONE NUMBER
 *
 * `CostPlan.worstCaseMicros` is what ALL N calls of a request can commit, and it is what every
 * repair attempt reserved. Attempt one holds the whole aggregate, settles what it actually spent
 * and gives the rest back; attempt two then asks for the whole aggregate again against a wallet
 * now short by what attempt one spent, and is DENIED a request the gate had already approved for N
 * calls. A wallet that can afford the request refuses its second attempt.
 *
 * The types say which is which now, `RequestWorstCase` against `CallHold`, and this file holds the
 * ARITHMETIC: that the hold shrinks as the rounds are used up, and that it shrinks by
 * re-estimating rather than by subtracting money. The denial itself is one layer out, where a
 * quota rail refuses; what makes it impossible is the number being smaller, and that is here.
 */
const tenant = { id: 't1' } as unknown as TenantModelContract
const NEVER = new AbortController().signal

function config(): AiConfig {
  return {
    allowedProviders: ['claude'],
    cost: {
      priceBook: () => ({
        requestMicros: 100,
        inputMicrosPerKToken: 2,
        outputMicrosPerKToken: 10,
      }),
      currency: 'TEST',
    },
  } as AiConfig
}

const lookup = (calls: number, carryOutputTokens?: number) => ({
  signal: NEVER,
  tenant,
  provider: 'claude',
  model: 'test-model',
  promptChars: 4_000,
  maxOutputTokens: 1_000,
  calls,
  ...(carryOutputTokens !== undefined
    ? { carryPerCall: { outputTokens: carryOutputTokens, chars: 0 } }
    : {}),
})

test.group('contracts: a call hold is not the request aggregate', () => {
  test('round one holds the whole aggregate, so a one-call caller is unchanged', async ({
    assert,
  }) => {
    // The compatibility claim, and it is the reason only the extraction repair loop changes
    // behaviour: every other caller writes `nextCallHold(plan, 1)` and reserves the number it
    // always reserved. A rail that started holding less for chat would be a budget change nobody
    // asked for riding in on a type.
    const single = await enforceCostGate(lookup(1), config())
    assert.isNotNull(single)
    assert.equal(nextCallHold(single!, 1), single!.worstCaseMicros)

    const four = await enforceCostGate(lookup(4), config())
    assert.isNotNull(four)
    assert.equal(nextCallHold(four!, 1), four!.worstCaseMicros)
  })

  test('THE HOLD SHRINKS AS THE ROUNDS ARE USED UP, which is what removes the denial', async ({
    assert,
  }) => {
    const plan = await enforceCostGate(lookup(4), config())
    assert.isNotNull(plan)
    const holds = [1, 2, 3, 4].map((round) => nextCallHold(plan!, round))

    // Strictly decreasing. Attempt two asking for less than attempt one is the whole mechanism:
    // the wallet is short by what attempt one spent, and the hold is short by what attempt one
    // was going to cost.
    assert.isAbove(holds[0]!, holds[1]!)
    assert.isAbove(holds[1]!, holds[2]!)
    assert.isAbove(holds[2]!, holds[3]!)

    // And the last round holds exactly one call's worth, which is the floor the sequence walks
    // down to. Compared against a freshly estimated one-call plan rather than against a division,
    // so this case cannot pass by agreeing with an apportionment.
    const one = await enforceCostGate(lookup(1), config())
    assert.equal(holds[3]!, one!.worstCaseMicros)
  })

  test('a round outside the plan is clamped toward over-reserving, never under', async ({
    assert,
  }) => {
    // An attempt counter is a caller's number. Round 0 and round 99 both mean "everything that is
    // left", and the clamp picks the conservative reading in both directions: a hold that is too
    // small is money that moves without a reservation behind it, which is the one failure this
    // rail must not introduce while fixing an over-hold.
    const plan = await enforceCostGate(lookup(4), config())
    assert.equal(nextCallHold(plan!, 0), plan!.worstCaseMicros)
    assert.equal(nextCallHold(plan!, -7), plan!.worstCaseMicros)
    const one = await enforceCostGate(lookup(1), config())
    assert.equal(nextCallHold(plan!, 99), one!.worstCaseMicros)
  })

  test('IT RE-ESTIMATES RATHER THAN SUBTRACTING, so a carried prompt is priced correctly', async ({
    assert,
  }) => {
    // The property that makes it right whether or not `carryPerCall` is set, and the reason the
    // invariant says "re-runs `estimateWorstCaseMicros` for the remaining rounds rather than
    // subtracting money". A loop re-sends what the previous rounds produced, so the carried input
    // grows as the triangular number: the remaining three rounds of a four-round request do NOT
    // cost three quarters of the whole. An apportionment would be wrong by an amount that depends
    // on a host's configuration, which is the worst kind of wrong.
    const carried = await enforceCostGate(lookup(4, 2_000), config())
    assert.isNotNull(carried)
    const whole = carried!.worstCaseMicros
    const fromTwo = nextCallHold(carried!, 2)

    // Three rounds of four, apportioned, would be exactly three quarters. It is not, and it is
    // LESS, because the triangle the first round carried is not in the remaining three.
    assert.notEqual(fromTwo, Math.ceil(whole * 0.75))
    assert.isBelow(fromTwo, Math.ceil(whole * 0.75))

    // The control: with no carry the apportionment happens to be right, and the assertion above
    // would pass for the wrong reason on this plan. Both are driven so the carry case is known to
    // be the one doing the work.
    const flat = await enforceCostGate(lookup(4), config())
    assert.equal(nextCallHold(flat!, 2), Math.ceil(flat!.worstCaseMicros * 0.75))
  })
})
