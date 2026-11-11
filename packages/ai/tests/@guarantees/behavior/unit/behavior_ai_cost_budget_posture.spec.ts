import { test } from '@japa/runner'
import type { UsageOutcome } from '@adonisjs-lasagna/sol/metering'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'
import {
  readCostBudget,
  resolveCostSettings,
  type CostBudgetQuota,
} from '../../../../src/cost/cost_gate.js'
import {
  aiCostBudgetCheck,
  aiCostBudgetPosture,
  assertAiCostBudgetOrAbort,
} from '../../../../src/diagnostics/ai_cost_budget_check.js'
import { AI_COST_QUOTA } from '../../../../src/config/constants.js'
import type { MultitenancyConfigWithAi } from '../../../../src/config/define_config.js'

/**
 * The two halves of "is this governor actually governing anything": the read surface a
 * tenant and an operator can inspect, and the posture check that refuses to let a wired
 * governor run against no budget at all.
 *
 * The second one exists because the failure is completely silent otherwise. With
 * `config.ai.cost` configured but `aiCostMicros` unbudgeted, the kernel's reserve returns
 * an inert no-op handle: every request is priced, every price is recorded, every audit row
 * carries a cost, and none of it is enforced against anything. Everything looks right.
 */

const tenant = { id: 't1' } as unknown as TenantModelContract

const COST = { priceBook: () => null, currency: 'TEST' }

/** A quota read seam with a fixed limit and usage. */
function quotaWith(limit: number, usage: number): CostBudgetQuota {
  return {
    async getLimit(_t, quota) {
      if (quota !== AI_COST_QUOTA) return { kind: 'unlimited' }
      // MTR-06 keeps the two answers apart, and a double has to pick: a finite number is a
      // declared ceiling, and the infinity these cases pass is the host declaring no ceiling for
      // a name it knows about. Neither is `unknown-quota`, which is a name no plan mentions.
      return Number.isFinite(limit) ? { kind: 'limited', value: limit } : { kind: 'unlimited' }
    },
    async getUsage(_t, quota) {
      return { kind: 'read', value: quota === AI_COST_QUOTA ? usage : 0 }
    },
  }
}

const config = (over: Partial<MultitenancyConfigWithAi> = {}): MultitenancyConfigWithAi =>
  ({ ai: { allowedProviders: ['claude'], cost: COST }, ...over }) as MultitenancyConfigWithAi

test.group('behavior: the currency budget read surface', () => {
  test('reports limit, spend and remaining in micros', async ({ assert }) => {
    const snapshot = await readCostBudget(
      quotaWith(1_000_000, 250_000),
      tenant,
      resolveCostSettings(COST)
    )
    assert.deepEqual(snapshot, {
      limit: 1_000_000,
      spent: 250_000,
      remaining: 750_000,
      currency: 'TEST',
      softThreshold: 800_000,
      warned: false,
    })
  })

  test('an unbudgeted quota reads as null, never as a huge number', async ({ assert }) => {
    // `getLimit` answers Infinity for an undeclared quota. Passing that through would let a
    // client read "no budget configured" as "an enormous budget", which is the opposite
    // conclusion from the same fact.
    const snapshot = await readCostBudget(
      quotaWith(Number.POSITIVE_INFINITY, 500),
      tenant,
      resolveCostSettings(COST)
    )
    assert.isNull(snapshot!.limit)
    assert.isNull(snapshot!.remaining)
    assert.isNull(snapshot!.softThreshold)
    assert.isFalse(snapshot!.warned, 'there is no threshold to cross')
  })

  test('remaining floors at zero rather than going negative', async ({ assert }) => {
    // Spend can exceed the limit: the last reservation before the wall settles afterwards.
    const snapshot = await readCostBudget(
      quotaWith(1_000, 1_500),
      tenant,
      resolveCostSettings(COST)
    )
    assert.equal(snapshot!.remaining, 0)
    assert.isTrue(snapshot!.warned)
  })

  test('the soft threshold flips at the configured ratio', async ({ assert }) => {
    const settings = resolveCostSettings({ ...COST, softThresholdRatio: 0.5 })
    const under = await readCostBudget(quotaWith(1_000, 499), tenant, settings)
    const at = await readCostBudget(quotaWith(1_000, 500), tenant, settings)
    assert.isFalse(under!.warned)
    assert.isTrue(at!.warned, 'at the threshold counts as crossed')
  })

  test('a quota-backend failure degrades to no snapshot, never to a refusal', async ({
    assert,
  }) => {
    // This feeds a courtesy header and a read endpoint. Letting a Redis blip on an
    // informational read break a chat request would trade a capability for a nicety.
    const snapshot = await readCostBudget(
      {
        async getLimit() {
          throw new Error('redis is down')
        },
        async getUsage(): Promise<UsageOutcome> {
          return { kind: 'read', value: 0 }
        },
      },
      tenant,
      resolveCostSettings(COST)
    )
    assert.isNull(snapshot)
  })

  test('a usage read that could not reach the store is no snapshot, never a spend of zero', async ({
    assert,
  }) => {
    // MTR-07, AND THIS IS THE ONE BEHAVIOUR CHANGE THE KERNEL CONTRACT MAKES TO THIS FUNCTION.
    // `getUsage` used to answer a bare number and an unreachable store answered `0`, so this
    // snapshot reported the tenant as having spent nothing and a header told them so. The `try`
    // around the read was care that could not fire, because that call never threw. The posture
    // is unchanged and that is the point: the request is not failed, and no zero is recorded.
    const snapshot = await readCostBudget(
      {
        async getLimit() {
          return { kind: 'limited' as const, value: 1_000 }
        },
        async getUsage(): Promise<UsageOutcome> {
          return { kind: 'unavailable', dependency: 'redis' }
        },
      },
      tenant,
      resolveCostSettings(COST)
    )
    assert.isNull(snapshot)
  })

  test('a quota name no plan declares is no snapshot either', async ({ assert }) => {
    // MTR-06 on the read path. A budget for a name this host does not define is not a budget of
    // zero and not an unlimited one; there is simply no position to report.
    const snapshot = await readCostBudget(
      {
        async getLimit() {
          return { kind: 'unknown-quota' as const }
        },
        async getUsage(): Promise<UsageOutcome> {
          return { kind: 'read', value: 0 }
        },
      },
      tenant,
      resolveCostSettings(COST)
    )
    assert.isNull(snapshot)
  })

  test('an inert governor has no snapshot at all', async ({ assert }) => {
    const snapshot = await readCostBudget(
      quotaWith(1_000, 0),
      tenant,
      resolveCostSettings(undefined)
    )
    assert.isNull(snapshot)
  })
})

test.group('behavior: the currency budget posture and its boot abort', () => {
  test('an operator ceiling is a healthy posture', ({ assert }) => {
    const posture = aiCostBudgetPosture(
      config({ plans: { operatorCeiling: { [AI_COST_QUOTA]: 10_000_000 } } } as never)
    )
    assert.isNull(posture)
  })

  test('a wired governor with NO budget anywhere is a warn, and aborts boot', ({ assert }) => {
    const posture = aiCostBudgetPosture(config())
    assert.equal(posture?.severity, 'warn')
    assert.equal(posture?.code, 'ai_cost_unbudgeted')
    assert.throws(() => assertAiCostBudgetOrAbort(config()), /enforced against nothing/)
  })

  test('acknowledging it in writing downgrades to info and lets boot proceed', ({ assert }) => {
    const acknowledged = config({
      ai: {
        allowedProviders: ['claude'],
        cost: { ...COST, acknowledgeUnbudgeted: true },
      },
    } as never)
    assert.equal(aiCostBudgetPosture(acknowledged)?.severity, 'info')
    assert.doesNotThrow(() => assertAiCostBudgetOrAbort(acknowledged))
  })

  test('a dynamic plan store is info, never a false abort', ({ assert }) => {
    // A static read cannot see through `getPlan` or a `tenant_plans` row, so treating its
    // blindness as evidence of an unbudgeted quota would refuse to boot a correct app.
    const dynamic = config({ plans: { getPlan: () => undefined } } as never)
    assert.equal(aiCostBudgetPosture(dynamic)?.code, 'ai_cost_dynamic_plans')
    assert.doesNotThrow(() => assertAiCostBudgetOrAbort(dynamic))
  })

  test('per-plan budgets with no operator ceiling are info: a plan may still omit the limit', ({
    assert,
  }) => {
    const perPlan = config({
      plans: {
        defaultPlan: 'free',
        definitions: {
          free: { limits: {} },
          pro: { limits: { [AI_COST_QUOTA]: 1_000_000 } },
        },
      },
    } as never)
    assert.equal(aiCostBudgetPosture(perPlan)?.code, 'ai_cost_no_operator_ceiling')
    assert.equal(aiCostBudgetPosture(perPlan)?.severity, 'info')
  })

  test('no cost block at all means there is nothing to say', ({ assert }) => {
    assert.isNull(aiCostBudgetPosture({ ai: { allowedProviders: ['claude'] } } as never))
    assert.isNull(aiCostBudgetPosture(undefined))
  })

  test('the doctor check reports the missing per-request cap as its own line', async ({
    assert,
  }) => {
    // The cap is the one spend control that keeps working when the quota is unbudgeted, so
    // an operator reading the report needs to know whether they have one.
    const check = aiCostBudgetCheck(() =>
      config({ plans: { operatorCeiling: { [AI_COST_QUOTA]: 10_000_000 } } } as never)
    )
    // `DoctorContext` is unused by a config-only check; the real runner supplies one.
    const issues = await check.run({} as never)
    assert.deepEqual(
      issues.map((issue) => issue.code),
      ['ai_cost_no_request_cap']
    )
  })

  test('the doctor check is silent when the governor is not configured', async ({ assert }) => {
    const check = aiCostBudgetCheck(() => ({ ai: { allowedProviders: ['claude'] } }) as never)
    assert.deepEqual(await check.run({} as never), [])
  })
})
