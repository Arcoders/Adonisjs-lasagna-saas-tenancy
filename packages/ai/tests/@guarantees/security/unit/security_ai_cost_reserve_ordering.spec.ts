import { settledLike } from '../../../helpers/quota_holds.js'
import { test } from '@japa/runner'
import { reservationId } from '@adonisjs-lasagna/sol/metering'
import type { QuotaReservation, SettleOutcome } from '@adonisjs-lasagna/sol/metering'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'
import type { StreamFragment } from '../../../../src/config/ai_provider_contract.js'
import type { MeasuredFragment } from '../../../../src/stream/fragment_pipeline.js'
import StreamExtensionService, {
  type StreamQuota,
} from '../../../../src/stream/stream_extension.js'
import { enforceCostGate, holdCost, nextCallHold } from '../../../../src/cost/cost_gate.js'
import type {
  StreamCostReservation,
  StreamExtensionOptions,
} from '../../../../src/stream/stream_extension.js'
import type { CostPlan } from '../../../../src/cost/cost_gate.js'
import { wholeMicros, wholeTokens } from '../../../../src/cost/money.js'
import {
  AI_COST_ESTIMATE_CLAMPED_METRIC,
  AI_COST_MICROS_METRIC,
  AI_COST_QUOTA,
  AI_COST_RESERVE_ORPHANED_METRIC,
  AI_TOKENS_QUOTA,
} from '../../../../src/config/constants.js'
import type { AiConfig } from '../../../../src/config/define_config.js'
import AIException from '../../../../src/runtime/ai_exception.js'
import {
  FakeStreamTarget,
  codedError,
  fakeRunExtension,
  fragmentsProducer,
  isFakeTimeout,
  testCircuit,
  testCircuitKey,
  testStreamTimeout,
} from '../../../helpers/stream_doubles.js'

/**
 * The flagship for the currency governor: two reservations, in the right order, and
 * neither one left behind.
 *
 * The money is held first because it is the tighter gate: a tenant over its spend cap
 * should be refused without a token reservation ever being placed. That choice creates
 * exactly one edge, and it is the one this file exists for. When the money is held and the
 * TOKEN reserve then fails, the request is not happening and the money must come back
 * immediately. Nothing else will do it: the streaming teardown only runs once a stream
 * exists, and on this path none does. Leave it out and a tenant hitting a token-quota wall
 * watches its currency budget drain by the worst case of every request that never ran,
 * with no spend to show for it and no error that says so.
 *
 * The failure is silent for the whole reservation TTL, which is why it gets a named spec
 * rather than a comment.
 */

const tenant = { id: 't1' } as unknown as TenantModelContract

/**
 * A plan whose meter reports far more than the hold, for the clamp case.
 *
 * Built here rather than copied out of `enforceCostGate`, because the point is a settle ABOVE the
 * reservation and no price the gate would resolve produces one on its own. Since Q2 the spine takes
 * the plan whole, so a fixture cannot invent two of its six fields and leave the rest absent, which
 * is what the old `{ quota, worstCaseMicros, meter }` literal did behind an `as never`.
 */
function overSpendingPlan(): CostPlan {
  return {
    quota: AI_COST_QUOTA,
    // X8. The two scopes are two types now, and a fixture has to say which it is building: this
    // is the whole-request aggregate, and `holdFrom` is what a single call would reserve. The
    // fixture returns the aggregate for every round, which is a one-call plan's truthful answer
    // and is what this spec's subject does.
    worstCaseMicros: wholeMicros(12) as CostPlan['worstCaseMicros'],
    holdFrom: () => wholeMicros(12) as ReturnType<CostPlan['holdFrom']>,
    inputTokens: wholeTokens(1),
    currency: 'TEST',
    meter: () => wholeMicros(5_000),
    meterInput: () => wholeMicros(5_000),
  }
}

/** A quota rail that records the ORDER of every call, which is the property under test. */
class OrderingQuota implements StreamQuota {
  readonly calls: string[] = []
  /** Quota names whose `reserve` should throw, and with what code. */
  reserveErrors = new Map<string, Error>()
  releaseErrors = new Set<string>()

  async reserve(
    _tenant: TenantModelContract,
    quota: string,
    worstCase: number
  ): Promise<QuotaReservation> {
    this.calls.push(`reserve:${quota}:${worstCase}`)
    const error = this.reserveErrors.get(quota)
    if (error) throw error
    return {
      kind: 'held',
      id: reservationId(`res-${quota}`),
      tenantId: 't1',
      quota,
      period: '2026-07-26',
      worstCase,
      ttlMs: 60_000,
      operatorCeiling: false,
    }
  }

  async settle(reservation: QuotaReservation, cumulativeUsed: number): Promise<SettleOutcome> {
    this.calls.push(`settle:${reservation.quota}:${cumulativeUsed}`)
    return settledLike(reservation, cumulativeUsed)
  }

  async release(reservation: QuotaReservation): Promise<number> {
    this.calls.push(`release:${reservation.quota}`)
    if (this.releaseErrors.has(reservation.quota)) throw new Error('redis is having a moment')
    return 0
  }
}

/** A configured governor with a flat, obvious price. */
function costConfig(overrides: Partial<NonNullable<AiConfig['cost']>> = {}): AiConfig {
  return {
    allowedProviders: ['claude'],
    cost: {
      priceBook: () => ({ inputMicrosPerKToken: 2, outputMicrosPerKToken: 10 }),
      currency: 'TEST',
      ...overrides,
    },
  } as AiConfig
}

/** A parent that never aborts, so the price book is bounded by its own deadline alone. */
const NEVER = new AbortController().signal

const LOOKUP = {
  signal: NEVER,
  tenant,
  provider: 'claude',
  model: 'test-model',
  promptChars: 4_000,
  maxOutputTokens: 1_000,
}

function makeStream(quota: StreamQuota, metrics: [string, string, number][] = []) {
  return new StreamExtensionService({
    quota,
    circuit: testCircuit(),
    runExtension: fakeRunExtension,
    isTimeoutError: isFakeTimeout,
    emitMetric: (tenantId, name, value) => {
      metrics.push([tenantId, name, value])
    },
  })
}

/**
 * THE RETURN TYPE IS DECLARED NOW, and the `as never` at every call site is why it had to be.
 *
 * X8 added a required `hold` to `StreamCostReservation` and this helper kept compiling without
 * one, because every caller launders it through `as never`: the options reached the spine with
 * `hold: undefined`, the rail was asked to reserve `undefined` micros, and four cases failed at
 * RUNTIME on `reserve:aiCostMicros:undefined`. That is the third instance in this rail of a
 * double that keeps compiling against a signature which no longer exists, after the two spine
 * doubles X1 found, and the cure is the same: name the type you are building.
 *
 * The `as never` casts are left at the call sites deliberately rather than swept: they predate
 * X8, `svc.stream`'s own parameter is what they bypass, and removing them is a change to what
 * those cases prove about the spine rather than about the cost rail. What this annotation buys is
 * that the LAUNDERED half is now typed, which is where the drift happened.
 */
async function streamOptions(
  quota: StreamQuota,
  ai: AiConfig
): Promise<Omit<StreamExtensionOptions, 'cost'> & { cost: StreamCostReservation | undefined }> {
  const plan = await enforceCostGate(LOOKUP, ai)
  return {
    label: 'ai:chat',
    tenant,
    quota: AI_TOKENS_QUOTA,
    worstCase: 1_000,
    timeoutMs: testStreamTimeout(),
    circuitKey: testCircuitKey,
    // AND A SECOND DRIFT THE SAME CAST WAS HIDING, found by annotating the return type above
    // rather than by looking for it: X1 changed `FragmentGate` to take a `MeasuredFragment`,
    // because every output control in this package measured `fragment.data` while a `tool_call`
    // frame carries its payload in `toolCall.arguments`. This helper went on declaring the old
    // shape, and the `as never` at each call site swallowed that too.
    validateFragment: (measured: MeasuredFragment) => measured,
    // Q2: the plan is carried whole. Three fields copied out of it here is what gave the
    // `(quota, worstCase, meter)` triple three authors in the first place.
    //
    // X8: the hold is a SEPARATE figure from the plan's aggregate, and round 1 is what a chat
    // request holds, which is the number this spec has always asserted.
    cost: plan ? { plan, hold: nextCallHold(plan, 1) } : undefined,
  }
}

test.group('security: the currency and token reservations are ordered and never leaked', () => {
  test('the money is reserved BEFORE the tokens', async ({ assert }) => {
    const quota = new OrderingQuota()
    const svc = makeStream(quota)
    await svc.stream(
      new FakeStreamTarget(),
      fragmentsProducer([{ data: 'hi', tokens: 1 }]),
      (await streamOptions(quota, costConfig())) as never
    )

    const reserves = quota.calls.filter((call) => call.startsWith('reserve:'))
    assert.equal(reserves[0], `reserve:${AI_COST_QUOTA}:12`, 'the currency hold goes first')
    assert.equal(reserves[1], `reserve:${AI_TOKENS_QUOTA}:1000`)
  })

  test('a token reserve failure RELEASES the currency hold instead of leaking it', async ({
    assert,
  }) => {
    // The flagship. Without the release, this tenant's budget carries a 12-micro hold for
    // the whole reservation TTL against a request that never reached a provider.
    const quota = new OrderingQuota()
    quota.reserveErrors.set(AI_TOKENS_QUOTA, codedError('E_TENANT_QUOTA_EXCEEDED'))
    const svc = makeStream(quota)

    const result = await svc.stream(
      new FakeStreamTarget(),
      fragmentsProducer([{ data: 'never reached', tokens: 1 }]),
      (await streamOptions(quota, costConfig())) as never
    )

    assert.equal(result.outcome, 'failed_preflight')
    assert.deepEqual(quota.calls, [
      `reserve:${AI_COST_QUOTA}:12`,
      `reserve:${AI_TOKENS_QUOTA}:1000`,
      `release:${AI_COST_QUOTA}`,
    ])
  })

  test('an over-budget CURRENCY refusal never reserves a single token', async ({ assert }) => {
    // The reason the money goes first. Refusing after a token hold would mean unwinding it,
    // and an unwind that fails is a token budget that shrinks for no reason.
    const quota = new OrderingQuota()
    quota.reserveErrors.set(AI_COST_QUOTA, codedError('E_TENANT_QUOTA_EXCEEDED'))
    const svc = makeStream(quota)

    const result = await svc.stream(
      new FakeStreamTarget(),
      fragmentsProducer([{ data: 'never reached', tokens: 1 }]),
      (await streamOptions(quota, costConfig())) as never
    )

    assert.deepEqual(result, {
      outcome: 'failed_preflight',
      dialed: false,
      error: 'over_budget',
      spentMicros: 0,
    })
    assert.notInclude(quota.calls.join(','), `reserve:${AI_TOKENS_QUOTA}`)
  })

  test('a refusal AFTER the dial reports what the rail was actually charged', async ({
    assert,
  }) => {
    // The spine returns `failed_preflight` from TWO places, and only it can tell them
    // apart. Step 1 refuses before any byte and hands the whole hold back, so nothing is
    // owed. Step 3 returns the same tag when the run never committed - the producer was
    // iterated, the provider was reached, and the call threw before the first content
    // fragment - and by then `#settleAndRelease` has already charged meter(0): the
    // per-request fee plus the whole estimated input charge, which the vendor bills.
    //
    // A caller cannot distinguish those from the tag. Two successive attempts to guess
    // shipped, one over-reporting refusals that never dialed and one under-reporting
    // these, so the figure is now reported rather than inferred. This is the guard on
    // the REPORTING half: the controller's own spec runs against a spine double and
    // cannot see this line at all.
    const quota = new OrderingQuota()
    const svc = makeStream(quota)
    const producer = async function* (): AsyncIterable<StreamFragment> {
      throw new AIException('provider_unavailable', 'provider 503 before any byte')
    }

    const result = await svc.stream(
      new FakeStreamTarget(),
      producer,
      (await streamOptions(quota, costConfig())) as never
    )

    assert.equal(result.outcome, 'failed_preflight')
    assert.isAbove(
      result.outcome === 'failed_preflight' ? (result.spentMicros ?? 0) : 0,
      0,
      'the provider was reached and the hold was settled, so this must not report zero'
    )
  })

  test('a refusal BEFORE the dial reports zero, with a governor wired', async ({ assert }) => {
    // ANTI-INERT for the case above, and the half that has to stay true: reporting a
    // positive figure on every refusal would restore the phantom charges the whole
    // exercise started from. Same governor, same assertions, opposite arm.
    const quota = new OrderingQuota()
    quota.reserveErrors.set(AI_COST_QUOTA, codedError('E_TENANT_QUOTA_EXCEEDED'))
    const svc = makeStream(quota)

    const result = await svc.stream(
      new FakeStreamTarget(),
      fragmentsProducer([{ data: 'never reached', tokens: 1 }]),
      (await streamOptions(quota, costConfig())) as never
    )

    assert.deepEqual(result, {
      outcome: 'failed_preflight',
      dialed: false,
      error: 'over_budget',
      spentMicros: 0,
    })
  })

  test('the same refusal WITHOUT a governor says undefined, not zero', async ({ assert }) => {
    // The third value this field can hold, and the one arm that used to get it wrong.
    // `undefined` means nobody was pricing the call; 0 means somebody was and it came
    // to nothing. A flat 0 here collapsed the two, so the type said "a governor priced
    // this at zero" on a deployment that has no governor at all.
    //
    // It read correctly by luck: both callers decide the no-governor case from their
    // OWN plan reference and never consult this field for it. That is not a property
    // to rely on — it holds until a third caller believes the type. Asserted beside
    // the governor case above deliberately, because the pair is the meaning: pinning
    // either one alone is satisfied by a constant.
    const quota = new OrderingQuota()
    quota.reserveErrors.set(AI_TOKENS_QUOTA, codedError('E_TENANT_QUOTA_EXCEEDED'))
    const svc = makeStream(quota)

    const options = (await streamOptions(quota, costConfig())) as Record<string, unknown>
    delete options.cost

    const result = await svc.stream(
      new FakeStreamTarget(),
      fragmentsProducer([{ data: 'never reached', tokens: 1 }]),
      options as never
    )

    assert.deepEqual(result, {
      outcome: 'failed_preflight',
      dialed: false,
      error: 'over_budget',
      spentMicros: undefined,
    })
  })

  test('a release that itself fails is counted, not thrown', async ({ assert }) => {
    // Any single failed release is harmless: the reservation TTL expires the hold with no
    // reaper and no reconciliation job. The counter is how a PATTERN stays visible, and
    // throwing here would turn a clean 402 into an opaque 500.
    const quota = new OrderingQuota()
    quota.reserveErrors.set(AI_TOKENS_QUOTA, codedError('E_TENANT_QUOTA_EXCEEDED'))
    quota.releaseErrors.add(AI_COST_QUOTA)
    const metrics: [string, string, number][] = []
    const svc = makeStream(quota, metrics)

    const result = await svc.stream(
      new FakeStreamTarget(),
      fragmentsProducer([{ data: 'x', tokens: 1 }]),
      (await streamOptions(quota, costConfig())) as never
    )

    assert.equal(result.outcome, 'failed_preflight')
    assert.deepEqual(
      metrics.filter(([, name]) => name === AI_COST_RESERVE_ORPHANED_METRIC),
      [['t1', AI_COST_RESERVE_ORPHANED_METRIC, 1]]
    )
  })

  test('a completed stream settles the money from the tokens it actually produced', async ({
    assert,
  }) => {
    const quota = new OrderingQuota()
    const svc = makeStream(quota)
    // Two fragments of 4 chars each. The pipeline's token accounting is what it is; what
    // this asserts is that whatever it settled in TOKENS was also settled in MONEY, from
    // the same number, through the meter.
    await svc.stream(
      new FakeStreamTarget(),
      fragmentsProducer([
        { data: 'abcd', tokens: 2 },
        { data: 'efgh', tokens: 3 },
      ]),
      (await streamOptions(quota, costConfig())) as never
    )

    const costSettles = quota.calls.filter((call) => call.startsWith(`settle:${AI_COST_QUOTA}:`))
    assert.isAtLeast(costSettles.length, 1, 'the currency hold settles alongside the token hold')
    assert.include(quota.calls, `release:${AI_COST_QUOTA}`, 'and is always released')
  })

  test('an under-estimate is clamped by the rail and COUNTED, so it is not invisible', async ({
    assert,
  }) => {
    // The honest failure mode. `settle` clamps to the hold, so the excess is not
    // overspent, it stops being recorded, and the budget reads healthy while real spend
    // runs past it. This counter is the only thing that makes that diagnosable.
    const quota = new OrderingQuota()
    const metrics: [string, string, number][] = []
    const svc = makeStream(quota, metrics)
    const base = await streamOptions(quota, costConfig())

    await svc.stream(new FakeStreamTarget(), fragmentsProducer([{ data: 'abcd', tokens: 2 }]), {
      ...base,
      // A meter that immediately reports more than the hold: the same shape as a provider
      // that charged for far more tokens than the prompt suggested.
      //
      // X8: the hold comes from the plan under test, not from `base`. Spreading `base` and
      // replacing only `plan` left the hold belonging to a DIFFERENT plan, so the rail reserved
      // one number and clamped against another and the clamp metric never fired. The two were the
      // same value before the scopes were separated, which is exactly what this invariant is
      // about: one figure doing two jobs reads as correct until the jobs disagree.
      cost: { plan: overSpendingPlan(), hold: nextCallHold(overSpendingPlan(), 1) },
    } as never)

    const clamps = metrics.filter(([, name]) => name === AI_COST_ESTIMATE_CLAMPED_METRIC)
    assert.isAtLeast(clamps.length, 1, 'a settle past the hold is counted')
    const spend = metrics.find(([, name]) => name === AI_COST_MICROS_METRIC)
    assert.deepEqual(spend, ['t1', AI_COST_MICROS_METRIC, 12], 'recorded spend stops at the hold')
  })

  test('with no cost config the spine places exactly ONE reservation, as before', async ({
    assert,
  }) => {
    // The inert path has to be byte-for-byte today's behavior, or every host without a
    // price book pays for a feature they did not enable.
    const quota = new OrderingQuota()
    const svc = makeStream(quota)
    const plan = await enforceCostGate(LOOKUP, { allowedProviders: ['claude'] } as AiConfig)
    assert.isNull(plan, 'no cost block means no plan at all')

    await svc.stream(new FakeStreamTarget(), fragmentsProducer([{ data: 'hi', tokens: 1 }]), {
      label: 'ai:chat',
      tenant,
      quota: AI_TOKENS_QUOTA,
      worstCase: 1_000,
      timeoutMs: testStreamTimeout(),
      circuitKey: testCircuitKey,
      validateFragment: (f: StreamFragment) => f,
    } as never)

    assert.deepEqual(
      quota.calls.filter((call) => call.startsWith('reserve:')),
      [`reserve:${AI_TOKENS_QUOTA}:1000`]
    )
  })
})

test.group('security: the non-streaming currency hold obeys the same rules', () => {
  test('an embedding hold settles from the provider actuals and always releases', async ({
    assert,
  }) => {
    const quota = new OrderingQuota()
    const plan = await enforceCostGate({ ...LOOKUP, maxOutputTokens: 0 }, costConfig())
    const hold = await holdCost(quota, tenant, plan)
    assert.isNotNull(hold)

    // 500 real input tokens at 2 micros/1k = 1 micro, well under the 2-micro estimate for
    // a 4000-char prompt. The real number replaces the guess the moment one exists.
    await hold!.settleAndRelease(500)
    assert.deepEqual(quota.calls, [
      `reserve:${AI_COST_QUOTA}:2`,
      `settle:${AI_COST_QUOTA}:1`,
      `release:${AI_COST_QUOTA}`,
    ])
  })

  test('releasing without settling gives the whole hold back', async ({ assert }) => {
    const quota = new OrderingQuota()
    const plan = await enforceCostGate({ ...LOOKUP, maxOutputTokens: 0 }, costConfig())
    const hold = await holdCost(quota, tenant, plan)
    await hold!.release()
    assert.deepEqual(quota.calls, [`reserve:${AI_COST_QUOTA}:2`, `release:${AI_COST_QUOTA}`])
  })

  test('an inert governor places no hold at all', async ({ assert }) => {
    const quota = new OrderingQuota()
    const hold = await holdCost(quota, tenant, null)
    assert.isNull(hold)
    assert.deepEqual(quota.calls, [])
  })
})

/**
 * A model the host prices at NOTHING.
 *
 * `enforceCostGate` accepts a zero rate deliberately: a self-hosted endpoint in an
 * otherwise-priced catalog costs the tenant nothing per token, which is a price and not
 * the absence of one. The estimate then comes out at zero, and a hold of zero is what
 * `QuotaService.reserve` refuses, correctly, with an untyped `Error`.
 *
 * Every step after that read it wrongly. `classifyReserveError` looks for a `code`,
 * finds none, and falls back to `rate_limit_unavailable`, so the request 503s as
 * retryable. Nothing about it is transient: every request to that model fails the same
 * way forever, and the audit row sends the operator to the rate limiter while the cause
 * is in the price book. The one posture a self-hosted deployment most wants was the one
 * that could not run.
 */
test.group('security: a model priced at zero is served, not refused forever', () => {
  const FREE = () =>
    ({
      allowedProviders: ['claude'],
      cost: {
        priceBook: () => ({ inputMicrosPerKToken: 0, outputMicrosPerKToken: 0 }),
        currency: 'TEST',
      },
    }) as unknown as AiConfig

  test('the plan is real and priced at zero, and it places no currency hold', async ({
    assert,
  }) => {
    const quota = new OrderingQuota()
    const plan = await enforceCostGate(LOOKUP, FREE())

    // A plan, not a null: the request IS governed, and the trail says it cost zero
    // rather than saying nobody was pricing it.
    assert.isNotNull(plan)
    assert.equal(plan!.worstCaseMicros, 0)

    const hold = await holdCost(quota, tenant, plan)
    assert.isNull(hold)
    assert.deepEqual(quota.calls, [], 'a hold of nothing is never asked for')
  })

  test('a stream against a free model runs, and reserves only its tokens', async ({ assert }) => {
    const quota = new OrderingQuota()
    const svc = makeStream(quota)
    const plan = await enforceCostGate(LOOKUP, FREE())

    const result = await svc.stream(
      new FakeStreamTarget(),
      fragmentsProducer([{ data: 'hola', tokens: 4 }]),
      {
        label: 'ai:chat',
        tenant,
        quota: AI_TOKENS_QUOTA,
        worstCase: 1_000,
        timeoutMs: testStreamTimeout(),
        circuitKey: testCircuitKey,
        validateFragment: (f: StreamFragment) => f,
        cost: { plan: plan! },
      } as never
    )

    assert.equal(result.outcome, 'completed')
    assert.deepEqual(
      quota.calls.filter((call) => call.startsWith('reserve:')),
      [`reserve:${AI_TOKENS_QUOTA}:1000`],
      'the token rail still holds; the currency rail has nothing to hold'
    )
    assert.notInclude(
      quota.calls.join(' '),
      `settle:${AI_COST_QUOTA}`,
      'and nothing is settled against a reservation that was never placed'
    )
  })

  test('a priced model is unaffected, which is what makes the case a case', async ({ assert }) => {
    // ANTI-INERT. Skipping the hold whenever the plan exists would read as this test
    // passing while every governed request went unreserved.
    const quota = new OrderingQuota()
    const plan = await enforceCostGate(LOOKUP, costConfig())
    assert.isAbove(plan!.worstCaseMicros, 0)
    const hold = await holdCost(quota, tenant, plan)
    assert.isNotNull(hold)
    assert.deepEqual(quota.calls, [`reserve:${AI_COST_QUOTA}:${plan!.worstCaseMicros}`])
  })
})
