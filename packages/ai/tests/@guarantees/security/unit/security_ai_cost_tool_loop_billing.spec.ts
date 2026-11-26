import { test } from '@japa/runner'
import { settledLike, heldReservation } from '../../../helpers/quota_holds.js'
import { enforceCostGate } from '../../../../src/cost/cost_gate.js'
import StreamExtensionService from '../../../../src/stream/stream_extension.js'
import { buildToolLoopProducer, ToolLoopDial } from '../../../../src/tools/tool_loop.js'
import { roundCarryChars } from '../../../../src/config/tool_bounds.js'
import type { ToolCallPlan, ToolLoopExecutor } from '../../../../src/tools/tool_loop.js'
import MockAIProvider from '../../../../src/testing/mock_ai_provider.js'
import AIException from '../../../../src/runtime/ai_exception.js'
import {
  AI_COST_ESTIMATE_CLAMPED_METRIC,
  AI_TOKENS_QUOTA,
} from '../../../../src/config/constants.js'
import {
  FakeStreamTarget,
  fakeTenant,
  fakeRunExtension,
  isFakeTimeout,
  testCircuit,
  testCircuitKey,
} from '../../../helpers/stream_doubles.js'
import type { AiConfig } from '../../../../src/config/define_config.js'
import type {
  AIToolCall,
  AIToolDefinition,
  StreamFragment,
} from '../../../../src/config/ai_provider_contract.js'
import type { QuotaReservation, SettleOutcome } from '@adonisjs-lasagna/sol/metering'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'

/**
 * What a TOOL-USING chat costs, measured where the money actually moves.
 *
 * The loop runs N provider calls inside ONE pump: one reservation, one settle. The
 * vendor does not see one call. It sees N, and it charges a request fee and the whole
 * input side on every one of them, against a prompt that grows each round with the
 * model's previous answers and the tool results collected so far. Folding the fixed
 * side in once priced a five-round answer as a one-round one, and `settle` does not
 * correct an under-estimate: it clamps to the reservation, so the missing spend is not
 * billed late, it is never recorded at all. A tenant's cap then admits roughly twice
 * the traffic it was set for, and only on the workloads that cost the most.
 *
 * These run the REAL spine, the REAL loop and the REAL gate, and read the micros off
 * the quota rail, because all four numbers involved live in different modules and the
 * defect was in how they combined rather than in any one of them.
 */

const PRICE = {
  inputMicrosPerKToken: 3_000,
  outputMicrosPerKToken: 15_000,
  requestMicros: 100,
}

/** Characters per token, pinned so the arithmetic below can be read rather than derived. */
const CHARS_PER_TOKEN = 4

function costConfig(): AiConfig {
  return {
    allowedProviders: ['mock'],
    cost: {
      priceBook: () => PRICE,
      currency: 'TEST',
      charsPerTokenEstimate: CHARS_PER_TOKEN,
    },
  } as unknown as AiConfig
}

/** Records every settle by quota, so the currency figure is read rather than inferred. */
class RecordingQuota {
  readonly settles: { quota: string; micros: number }[] = []
  readonly reserves: { quota: string; worstCase: number }[] = []

  async reserve(
    _tenant: TenantModelContract,
    quota: string,
    worstCase: number
  ): Promise<QuotaReservation> {
    this.reserves.push({ quota, worstCase })
    return heldReservation({
      id: `res-${quota}`,
      tenantId: 't1',
      quota,
      period: '2026-08-27',
      worstCase,
      ttlMs: 60_000,
    })
  }

  async settle(reservation: QuotaReservation, cumulativeUsed: number): Promise<SettleOutcome> {
    this.settles.push({ quota: reservation.quota, micros: cumulativeUsed })
    return settledLike(reservation, cumulativeUsed)
  }

  async release(): Promise<number> {
    return 0
  }

  /**
   * The LAST settle for a quota, which is the figure that stands. The spine settles
   * after every written fragment, so the first one is a partial: reading it would have
   * compared two runs at the same early point and found them identical.
   */
  settledFor(quota: string): number | undefined {
    return this.settles.filter((entry) => entry.quota === quota).at(-1)?.micros
  }
}

const TOOLS: AIToolDefinition[] = [
  { name: 'count_bookings', description: 'count the tenant bookings', inputSchema: {} },
]

/**
 * A tool answer at exactly the truncation ceiling, and an assistant turn at exactly the
 * round's output allowance. The loop below therefore runs at every bound the reservation
 * was computed from, which is the only run that can tell a hold that covers the worst
 * case from one that merely covers a cheap one.
 */
const TOOL_RESULT = 'x'.repeat(1_000)

class FixedExecutor implements ToolLoopExecutor {
  /** Which calls actually RAN their effect, so a half-applied round is a number. */
  readonly ran: string[] = []

  async plan(call: AIToolCall): Promise<ToolCallPlan> {
    return {
      kind: 'run',
      run: async () => {
        this.ran.push(call.id)
        return { role: 'tool' as const, content: TOOL_RESULT, toolCallId: call.id }
      },
    }
  }
}

function toolCall(id: string, args = '{}'): StreamFragment {
  return {
    data: '',
    tokens: 0,
    event: 'tool_call',
    toolCall: { id, name: 'count_bookings', arguments: args },
  }
}

const MAX_ROUNDS = 4
const PER_ROUND_MAX_TOKENS = 1_000
const MAX_TOOLS_PER_ROUND = 2
const MAX_TOOL_RESULT_CHARS = 1_000
/** The assistant's visible text each round: the round's whole output allowance, in characters. */
const ANSWER = 'y'.repeat(PER_ROUND_MAX_TOKENS * CHARS_PER_TOKEN)
/** The user's turn, priced before anything runs. */
/** A parent that never aborts, so the price book is bounded by its own deadline alone. */
const NEVER = new AbortController().signal

const PROMPT = 'z'.repeat(8_000)
/** Output tokens each round reports: its whole allowance, so the loop runs at its ceiling. */
const ROUND_TOKENS = PER_ROUND_MAX_TOKENS
/**
 * What one round leaves for the next: its answer, every tool result it may collect, AND
 * every tool call it re-sends.
 *
 * THE THIRD TERM IS C2 (D2-I2) AND IT WAS MISSING FROM BOTH SIDES. The loop charged
 * `assistantTurn.content.length`, so a re-sent assistant turn's `toolCalls` cost nothing,
 * and this constant agreed with it. The vendor serializes every one of those calls into
 * the prompt. `appendedTurnChars` prices `name + arguments` per call, which is sixteen
 * characters of tool name plus two of `'{}'` here, so the figure moves by 32 for a
 * two-tool round: small with these fixtures BY CONSTRUCTION, since the fixture uses
 * `'{}'` throughout, and that is exactly why the case below feeds 4,000 argument
 * characters instead.
 */
const TOOL_CALL_CHARS = MAX_TOOLS_PER_ROUND * ('count_bookings'.length + '{}'.length)
/**
 * The per-call argument ceiling this run reserves against.
 *
 * It is tiny on purpose, and the equality case is why. The reservation holds for the
 * WORST case a round can carry, which is every advertised tool called at the argument
 * ceiling; the fixture's calls carry `'{}'`. With the package default of 8,000 the hold
 * would be two orders of magnitude above what this run settles, and the case that says
 * "exactly the hold, neither over nor under" would be unwritable. Setting it to what
 * the fixture actually sends keeps the run sitting on every bound the estimate was built
 * from, which is the one run that can tell a hold covering the worst case from one
 * covering a cheap one.
 */
const MAX_TOOL_ARGS_CHARS_HERE = '{}'.length
const CARRY_PER_ROUND =
  ANSWER.length + MAX_TOOLS_PER_ROUND * MAX_TOOL_RESULT_CHARS + TOOL_CALL_CHARS

async function runToolChat(
  rounds: number,
  args = '{}'
): Promise<{
  quota: RecordingQuota
  dial: ToolLoopDial
  metrics: string[]
  reserved: number
}> {
  const quota = new RecordingQuota()
  const metrics: string[] = []
  const svc = new StreamExtensionService({
    quota,
    circuit: testCircuit(),
    runExtension: fakeRunExtension,
    isTimeoutError: isFakeTimeout,
    emitMetric: (_tenantId: string, name: string) => {
      metrics.push(name)
    },
  } as never)

  // Every round but the last asks for a tool; the last one answers and ends the loop.
  const script: StreamFragment[][] = []
  for (let round = 1; round < rounds; round++) {
    script.push([
      { data: ANSWER, tokens: 0 },
      ...Array.from({ length: MAX_TOOLS_PER_ROUND }, (_unused, index) =>
        toolCall(`c${round}-${index}`, args)
      ),
      { data: '', tokens: ROUND_TOKENS, event: 'usage' },
    ])
  }
  script.push([
    { data: ANSWER, tokens: 0 },
    { data: '', tokens: ROUND_TOKENS, event: 'usage' },
  ])
  const provider = new MockAIProvider({ rounds: script, defaultModel: 'test-model' })

  const plan = await enforceCostGate(
    {
      tenant: fakeTenant,
      provider: 'mock',
      model: 'test-model',
      promptChars: PROMPT.length,
      maxOutputTokens: PER_ROUND_MAX_TOKENS,
      signal: NEVER,
      calls: MAX_ROUNDS,
      carryPerCall: {
        outputTokens: PER_ROUND_MAX_TOKENS,
        // C2. THE PRODUCTION ARITHMETIC AND NOT A COPY OF IT, which is what this case
        // caught: the hold was hand-computed here as results-only while the settle
        // started charging the tool CALLS a round re-sends, so the settle ran 144 micros
        // past a hold of 111,400 and `QuotaService.settle` clamped. A clamp is the excess
        // stopping being RECORDED rather than being refused, so the equality below was
        // the only thing that could see it.
        chars: roundCarryChars({
          tools: TOOLS,
          maxToolsPerRound: MAX_TOOLS_PER_ROUND,
          maxToolResultChars: MAX_TOOL_RESULT_CHARS,
          maxToolArgsChars: MAX_TOOL_ARGS_CHARS_HERE,
        }),
      },
    },
    costConfig()
  )
  if (plan === null) throw new Error('the governor must be configured for this case')

  const dial = new ToolLoopDial()
  const producer = buildToolLoopProducer({
    dial,
    tenantId: 't1',
    provider,
    baseRequest: {
      messages: [{ role: 'user', content: PROMPT }],
      maxTokens: PER_ROUND_MAX_TOKENS,
    },
    tools: TOOLS,
    executor: new FixedExecutor(),
    perRoundMaxTokens: PER_ROUND_MAX_TOKENS,
    maxRounds: MAX_ROUNDS,
    maxToolsPerRound: MAX_TOOLS_PER_ROUND,
  })

  await svc.stream(new FakeStreamTarget(), producer, {
    label: 'ai:chat',
    tenant: fakeTenant,
    quota: AI_TOKENS_QUOTA,
    worstCase: PER_ROUND_MAX_TOKENS * MAX_ROUNDS,
    circuitKey: testCircuitKey,
    validateFragment: (fragment: StreamFragment) => fragment,
    cost: {
      // Q2: carried whole. The loop's own account of what it dialled is still a thunk, because the
      // number is not known when the hold is placed.
      plan,
      callProgress: () => dial.progress(),
    },
  } as never)

  return { quota, dial, metrics, reserved: plan.worstCaseMicros }
}

/** Micros for `tokens` at a per-1000 rate, the same rounding the gate uses. */
function perThousand(tokens: number, rate: number): number {
  return tokens <= 0 ? 0 : Math.ceil((tokens * rate) / 1_000)
}

/** The fee plus the whole input side of the ORIGINAL prompt: what one dial owes. */
const PER_ROUND_FIXED =
  PRICE.requestMicros + perThousand(PROMPT.length / CHARS_PER_TOKEN, PRICE.inputMicrosPerKToken)

test.group('security: a tool loop is billed for every round it dialed', () => {
  test('the settle carries one request fee and one input charge PER ROUND', async ({ assert }) => {
    const { quota, dial } = await runToolChat(3)

    assert.equal(dial.calls, 3, 'three rounds means three provider calls')

    const growthCharge = perThousand(
      Math.ceil(dial.extraPromptChars / CHARS_PER_TOKEN),
      PRICE.inputMicrosPerKToken
    )
    const outputCharge = perThousand(ROUND_TOKENS * 3, PRICE.outputMicrosPerKToken)

    assert.equal(
      quota.settledFor('aiCostMicros'),
      PER_ROUND_FIXED * 3 + growthCharge + outputCharge,
      'the bill is per call, plus the prompt each call re-sent'
    )

    // The number the old spelling produced, kept explicit: one fee, one input charge,
    // and no growth at all. It is what a three-round conversation used to settle at,
    // and the difference is stated exactly rather than as a ratio, so the case cannot
    // be satisfied by any other arithmetic that happens to be larger.
    const foldedOnce = PER_ROUND_FIXED + outputCharge
    assert.equal(
      (quota.settledFor('aiCostMicros') ?? 0) - foldedOnce,
      PER_ROUND_FIXED * 2 + growthCharge,
      'two extra dials and everything they re-sent are exactly what used to go unbilled'
    )
  })

  test('the prompt a loop re-sends to itself is charged, and it grows triangularly', async ({
    assert,
  }) => {
    const two = await runToolChat(2)
    const three = await runToolChat(3)

    // Round 2 carries round 1's answer and its tool result. Round 3 carries both
    // rounds' worth again, which is why the total is not linear in the round count.
    assert.equal(two.dial.extraPromptChars, CARRY_PER_ROUND)
    assert.equal(three.dial.extraPromptChars, CARRY_PER_ROUND + CARRY_PER_ROUND * 2)

    const growth =
      (three.quota.settledFor('aiCostMicros') ?? 0) - (two.quota.settledFor('aiCostMicros') ?? 0)
    assert.equal(
      growth,
      PER_ROUND_FIXED +
        perThousand(ROUND_TOKENS, PRICE.outputMicrosPerKToken) +
        perThousand(
          Math.ceil((CARRY_PER_ROUND * 3) / CHARS_PER_TOKEN),
          PRICE.inputMicrosPerKToken
        ) -
        perThousand(Math.ceil(CARRY_PER_ROUND / CHARS_PER_TOKEN), PRICE.inputMicrosPerKToken),
      'a third round adds its own dial, its own answer, and everything it had to re-send'
    )
  })

  test('the reservation covers the loop, so nothing is settled past the hold', async ({
    assert,
  }) => {
    // The half that makes the other half count. `QuotaService.settle` clamps to the
    // reservation, so charging per call without reserving per call would only have
    // moved the same money out of the ledger and into a clamp counter.
    const { quota, metrics, reserved } = await runToolChat(MAX_ROUNDS)
    // Equality, not a comfortable margin. This run sits on every bound the estimate was
    // built from: four dials, each answering its whole output allowance and collecting
    // its full complement of tool results at the truncation ceiling. So the hold is
    // exactly what the request can commit, which says both halves in one number. A
    // reservation that dropped the carry term would land here BELOW the settle, and the
    // clamp counter below would be the only trace of the difference.
    assert.equal(
      quota.settledFor('aiCostMicros'),
      reserved,
      'a loop at every one of its ceilings spends its hold exactly, neither over nor under'
    )
    assert.notInclude(
      metrics,
      AI_COST_ESTIMATE_CLAMPED_METRIC,
      'a clamp here would mean the reservation, not the meter, is the thing under-counting'
    )
  })

  test('a single-call producer is metered exactly as it was before the loop existed', async ({
    assert,
  }) => {
    // The regression guard for everything that does NOT loop: chat without tools,
    // embeddings, and every individual attempt of an extraction. They report no call
    // count, and the meter has to read that as the one call they are.
    const plan = await enforceCostGate(
      {
        tenant: fakeTenant,
        provider: 'mock',
        model: 'test-model',
        promptChars: PROMPT.length,
        maxOutputTokens: PER_ROUND_MAX_TOKENS,
        signal: NEVER,
      },
      costConfig()
    )
    if (plan === null) throw new Error('the governor must be configured for this case')

    assert.equal(plan.meter({ outputTokens: 0 }), PER_ROUND_FIXED)
    assert.equal(
      plan.meter({ outputTokens: 200 }),
      PER_ROUND_FIXED + perThousand(200, PRICE.outputMicrosPerKToken)
    )
    assert.equal(
      plan.meter({ outputTokens: 200, calls: 1, extraPromptChars: 0 }),
      plan.meter({ outputTokens: 200 }),
      'saying nothing and saying one call are the same statement'
    )
  })

  test('a producer that never reached the provider is charged nothing', async ({ assert }) => {
    // Zero calls is a real reading, and only for the meter: an estimate is a ceiling on
    // a request that has not run, and no request makes fewer than one call. A producer
    // aborted before its first dial spent nothing, and a meter folding in a fee and a
    // whole input side would put money nobody spent on an append-only row.
    const plan = await enforceCostGate(
      {
        tenant: fakeTenant,
        provider: 'mock',
        model: 'test-model',
        promptChars: PROMPT.length,
        maxOutputTokens: PER_ROUND_MAX_TOKENS,
        signal: NEVER,
        calls: MAX_ROUNDS,
      },
      costConfig()
    )
    if (plan === null) throw new Error('the governor must be configured for this case')

    assert.equal(plan.meter({ outputTokens: 0, calls: 0 }), 0)
    assert.isAbove(
      plan.worstCaseMicros,
      0,
      'the HOLD still covers a request that may make every one of its calls'
    )
  })
})

test.group('C2: the dial cannot turn before the round is admitted', () => {
  test('a tool call with 4,000 argument characters settles strictly higher than `{}`', async ({
    assert,
  }) => {
    // THE CASE THE INVARIANT NAMES, and it was unwritable against this file's fixtures:
    // every tool call here carries `'{}'`, so the omitted term was worth 32 characters
    // and no case could tell a ruler that charged it from one that did not.
    const cheap = await runToolChat(2)
    const expensive = await runToolChat(2, 'x'.repeat(4_000))

    assert.isAbove(
      expensive.dial.extraPromptChars,
      cheap.dial.extraPromptChars,
      'a re-sent assistant turn carries its tool calls and the vendor charges for them'
    )
    assert.equal(
      expensive.dial.extraPromptChars - cheap.dial.extraPromptChars,
      MAX_TOOLS_PER_ROUND * (4_000 - '{}'.length),
      'exactly the arguments, per call, and nothing else'
    )
  })

  test('a round the limiter denies is not billed as a dial', async ({ assert }) => {
    // The over-recording half. The dial was advanced at the TOP of the round, above the
    // limiter, so a tenant being rate limited had every refused round billed as a
    // provider call that never happened. `record` takes a `RoundAdmission` now and the
    // only producer is the gate, so the line cannot move back above it.
    const dial = new ToolLoopDial()
    const provider = new MockAIProvider({
      rounds: [[toolCall('c1')], [{ data: 'done', tokens: 0 }]],
    })
    const producer = buildToolLoopProducer({
      dial,
      tenantId: 't1',
      provider,
      baseRequest: { messages: [{ role: 'user', content: 'hi' }], maxTokens: 10 },
      tools: TOOLS,
      executor: new FixedExecutor(),
      perRoundMaxTokens: 10,
      maxRounds: 4,
      maxToolsPerRound: MAX_TOOLS_PER_ROUND,
      onBeforeRound: async () => {
        throw new AIException('rate_limited', 'denied')
      },
    })

    await assert.rejects(async () => {
      for await (const _fragment of producer(NEVER)) void _fragment
    })
    assert.equal(dial.calls, 1, 'round one dialed; round two was refused and is not a dial')
  })

  test('a round that cannot run whole runs none of it', async ({ assert }) => {
    // Mutant 3. With a total of 3 and two tools per round, round two's second call would
    // cross the total: the shipped check was INSIDE the execute loop, so the first call
    // of that round ran its effect and the second threw, half-applying a round that the
    // whole-round scan three steps above exists to keep whole.
    const dial = new ToolLoopDial()
    const executor = new FixedExecutor()
    const provider = new MockAIProvider({
      rounds: [
        [toolCall('r1-a'), toolCall('r1-b')],
        [toolCall('r2-a'), toolCall('r2-b')],
        [{ data: 'done', tokens: 0 }],
      ],
    })
    const producer = buildToolLoopProducer({
      dial,
      tenantId: 't1',
      provider,
      baseRequest: { messages: [{ role: 'user', content: 'hi' }], maxTokens: 10 },
      tools: TOOLS,
      executor,
      perRoundMaxTokens: 10,
      maxRounds: 4,
      maxToolsPerRound: 2,
      maxToolCallsPerRequest: 3,
    })

    await assert.rejects(async () => {
      for await (const _fragment of producer(NEVER)) void _fragment
    })
    assert.equal(
      executor.ran.length,
      2,
      'round one ran whole and round two ran NOTHING; the shipped code ran three'
    )
  })
})
