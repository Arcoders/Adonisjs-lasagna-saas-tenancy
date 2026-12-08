import { test } from '@japa/runner'
import { setConfig } from '@adonisjs-lasagna/sol'
import { buildTestTenant } from '@adonisjs-lasagna/sol/testing'
import type { ActiveTenantScope, TenantModelContract } from '@adonisjs-lasagna/sol/types'
import { QuotaService } from '../../../../src/quota_service.js'
import { claimForAssignment, readAssignedPlan } from '../../../../src/plan_storage.js'
import type { PlansConfig, QuotaRedis, QuotaResilience } from '../../../../src/types.js'

/**
 * The witness for wave 10's `plan_storage` row, landed on 2026-12-08 as `reimplemented`.
 *
 * WHAT THE ROW IS, because the census says `dropped` three times and `kept` nothing. The frozen
 * module answered a `storage` MODE out of `'config-only'`, `'tenant_plans'` and an `'auto'` that
 * probed `to_regclass` and memoised the answer. Sol deleted that config field in `044cf63` because a
 * host could select a mode that silently did nothing, this package refused to re-declare it, and the
 * user's decision of 2026-12-08 is that what lands is the READ the mode gated and not the mode. So
 * `PlanStorageMode`, `resolveStorageMode` and `__resetPlanStorageProbe` are gone and
 * `readAssignedPlan` is here, wired through a seam the provider fills.
 *
 * WHAT IS HELD HERE IS THE ORDER, which is the whole of the behaviour that replaced the mode: the
 * host's resolver, then the assignment table, then the declared default. Nothing in a type can see
 * it, because all three produce a `string` and the chain is two `??` operators.
 *
 * AND THE SECOND HALF IS THE CLAIM. The read is `forTenant(scope, bound)`, which filters by the
 * SCOPE's tenant and not by the argument it is handed, so a plan resolved for tenant B inside tenant
 * A's claim would answer with A's row and the caller would enforce A's limits on B. That is the one
 * way this seam can be wrong with nothing failing, so it is a refusal and it is witnessed.
 *
 * WHAT THESE CANNOT WITNESS. That the row comes back at all needs PostgreSQL with the policy
 * applied, which is ISO-13's subject and this package has no integration tier; and the frozen
 * probe's absence is a decision rather than a behaviour, argued on the row and in
 * `src/plan_storage.ts`.
 */
const REDIS: QuotaRedis = {
  async eval() {
    return [1, 0]
  },
  async get() {
    return null
  },
}

const RESILIENCE: QuotaResilience = { run: async (options) => options.run() }

const PLANS: PlansConfig = {
  defaultPlan: 'free',
  definitions: {
    free: { limits: { api_calls: 10 } },
    pro: { limits: { api_calls: 1000 } },
  },
}

function service(
  plans: PlansConfig,
  assignments?: (t: TenantModelContract) => Promise<string | undefined>
) {
  return new QuotaService({
    redis: async () => REDIS,
    resilience: RESILIENCE,
    plans: () => plans,
    ...(assignments ? { assignments } : {}),
  })
}

const TENANT = buildTestTenant({ id: 'tenant-a' }) as TenantModelContract

test.group('quotas | a plan is resolved in one order and there is no mode', () => {
  test('the declared default answers when the host declares nothing else', async ({ assert }) => {
    const { name } = await service(PLANS).getPlanFor(TENANT)
    assert.equal(name, 'free')
  })

  test('the assignment table beats the declared default', async ({ assert }) => {
    const { name, plan } = await service(PLANS, async () => 'pro').getPlanFor(TENANT)
    assert.equal(name, 'pro')
    assert.equal(plan.limits.api_calls, 1000)
  })

  test('a tenant with no assignment row falls through to the default', async ({ assert }) => {
    const { name } = await service(PLANS, async () => undefined).getPlanFor(TENANT)
    assert.equal(name, 'free')
  })

  test("the host's own resolver beats the table, which is then never read", async ({ assert }) => {
    let reads = 0
    const { name } = await service({ ...PLANS, getPlan: () => 'free' }, async () => {
      reads++
      return 'pro'
    }).getPlanFor(TENANT)

    assert.equal(name, 'free')
    assert.equal(reads, 0, 'the table was read although the host resolved the plan itself')
  })

  test('a name the table carries and the config does not is a refusal, not a default', async ({
    assert,
  }) => {
    await assert.rejects(
      () => service(PLANS, async () => 'enterprise').getPlanFor(TENANT),
      /plan "enterprise" is not declared in config.plans.definitions/
    )
  })
})

test.group('quotas | the assignment read is admitted under a claim or refused', (group) => {
  group.setup(() => {
    setConfig({ backofficeSchemaName: 'backoffice' } as never)
  })

  test('outside any claim it refuses rather than reading as unassigned', async ({ assert }) => {
    await assert.rejects(() => readAssignedPlan(TENANT), /outside any tenant claim/)
  })

  test("inside another tenant's claim it refuses rather than answering with that tenant's row", ({
    assert,
  }) => {
    // A FAKE SCOPE, and the cast is the measurement that forced the decision out of the read:
    // minting a real one reaches `app.container.make(BootstrapperRegistry)`, so a unit process
    // cannot produce a scope at all, and the mismatch is the refusal most worth watching fail.
    const claim = { tenantId: 'tenant-b' } as unknown as ActiveTenantScope

    assert.throws(
      () => claimForAssignment(TENANT, claim),
      /resolved for tenant tenant-a inside the claim of tenant tenant-b/
    )
  })

  test('inside its own claim it hands the read that claim', ({ assert }) => {
    const claim = { tenantId: 'tenant-a' } as unknown as ActiveTenantScope
    assert.strictEqual(claimForAssignment(TENANT, claim), claim)
  })

  test('the decision refuses an absent claim too, which is the half the read reaches first', ({
    assert,
  }) => {
    assert.throws(() => claimForAssignment(TENANT, undefined), /outside any tenant claim/)
  })
})
