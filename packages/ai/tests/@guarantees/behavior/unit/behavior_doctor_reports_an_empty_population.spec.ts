import { test } from '@japa/runner'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'
import type { DoctorContext } from '@adonisjs-lasagna/sol/health'
import { aiEndpointCheck } from '../../../../src/diagnostics/ai_endpoint_check.js'
import { aiModelSunsetCheck } from '../../../../src/diagnostics/ai_model_sunset_check.js'
import type { AiConfig } from '../../../../src/config/define_config.js'

/**
 * W8 of `design/ai-rebuild/05-egress.md`: "nothing was looked at" is never spelled the same way as
 * "nothing was wrong".
 *
 * In a doctor report `[]` means the second one. Two checks answered it for the first:
 *
 *   - the endpoint probe iterated zero registered providers and returned `[]`, which is exactly
 *     what a host that allow-lists a provider name whose registration never ran gets, and the probe
 *     was the one check positioned to notice;
 *   - the sunset check reads a catalog PER TENANT, so a `--tenant` filter matching nothing reads
 *     nothing, which is when an operator is least able to tell an empty population from a clean one.
 *
 * **This is an honest weak mechanism and W8 says so.** It prevents nothing: a later check can
 * return `[]` for an empty population in a shape `check-ai-doctor-nonempty-verdict.mjs` does not
 * read. What these cases buy is that the two that did it no longer do, and that the codes exist for
 * an operator to alert on.
 */

const tenant = { id: 't-1', name: 'one', status: 'active', isDeleted: false } as TenantModelContract

function ctxWith(tenants: TenantModelContract[], allowNetworkProbes = true): DoctorContext {
  return { tenants, allowNetworkProbes, attemptFix: false } as unknown as DoctorContext
}

const ai = { allowedProviders: ['claude'] } as AiConfig

test.group('behavior: a doctor check that looked at nothing says so', () => {
  test('zero registered providers is reported, not an empty verdict', async ({ assert }) => {
    const check = aiEndpointCheck({
      getAiConfig: () => ai,
      getProviders: async () => [],
    })

    const issues = await check.run(ctxWith([tenant]))

    assert.lengthOf(issues, 1, 'an empty provider list used to come back as `[]`')
    assert.equal(issues[0]!.code, 'ai_endpoint_no_providers')
    assert.equal(issues[0]!.severity, 'warn')
  })

  test('a registered provider is still probed, so the guard is not inert', async ({ assert }) => {
    // The anti-inert half: a check that reported `ai_endpoint_no_providers` whatever the registry
    // held would pass the case above and report nothing useful ever after.
    const check = aiEndpointCheck({
      getAiConfig: () => ai,
      getProviders: async () => [{ name: 'claude', probe: undefined } as never],
    })

    const issues = await check.run(ctxWith([tenant]))

    assert.notEqual(issues[0]?.code, 'ai_endpoint_no_providers')
    assert.equal(issues[0]?.code, 'ai_endpoint_unprobed')
  })

  test('zero tenants in scope is reported by the sunset check', async ({ assert }) => {
    const check = aiModelSunsetCheck({
      getAiConfig: () =>
        ({
          ...ai,
          models: { catalog: { resolve: () => ({ models: [] }) } },
        }) as unknown as AiConfig,
      today: () => '2026-11-20',
    })

    const issues = await check.run(ctxWith([]))

    assert.lengthOf(issues, 1)
    assert.equal(issues[0]!.code, 'ai_model_sunset_unread')
  })

  test('a future-dated sunset is reported while the window is still open', async ({ assert }) => {
    // The state `effectiveStatus` hides on purpose: every filter and the comparator read this
    // entry as active, which is right, and nothing read the window until W8.
    const check = aiModelSunsetCheck({
      getAiConfig: () =>
        ({
          ...ai,
          models: {
            catalog: {
              resolve: () => ({
                models: [
                  {
                    id: 'going-away',
                    provider: 'claude',
                    capabilities: [],
                    status: 'sunset',
                    statusOn: '2027-01-01',
                  },
                  { id: 'staying', provider: 'claude', capabilities: [], status: 'active' },
                ],
              }),
            },
          },
        }) as unknown as AiConfig,
      today: () => '2026-11-20',
    })

    const issues = await check.run(ctxWith([tenant]))

    assert.lengthOf(issues, 1, 'the active model is not a finding')
    assert.equal(issues[0]!.code, 'ai_model_sunset_announced')
    assert.include(issues[0]!.message, '2027-01-01')
  })

  test('a sunset whose date has arrived is NOT this check, which the guard already covers', async ({
    assert,
  }) => {
    // The other direction, and it matters: an arrived sunset is a retired model, which the router
    // filters out and `guard.ai_model_deprecated` reports on the request path. Reporting it here
    // too would make the window signal mean two different things.
    const check = aiModelSunsetCheck({
      getAiConfig: () =>
        ({
          ...ai,
          models: {
            catalog: {
              resolve: () => ({
                models: [
                  {
                    id: 'already-gone',
                    provider: 'claude',
                    capabilities: [],
                    status: 'sunset',
                    statusOn: '2020-01-01',
                  },
                ],
              }),
            },
          },
        }) as unknown as AiConfig,
      today: () => '2026-11-20',
    })

    const issues = await check.run(ctxWith([tenant]))

    assert.deepEqual(
      issues.map((issue) => issue.code),
      []
    )
  })
})
