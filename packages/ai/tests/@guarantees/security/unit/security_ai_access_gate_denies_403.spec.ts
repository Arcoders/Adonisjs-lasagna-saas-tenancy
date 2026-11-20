import { test } from '@japa/runner'
import type { HttpContext } from '@adonisjs/core/http'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'
import type { IsthmusGuardTrippedPayload } from '@adonisjs-lasagna/sol/types'
import { TenantAccessForbiddenException } from '@adonisjs-lasagna/sol/exceptions'
import { authorizeAiAccess } from '../../../../src/access/access_gate.js'
import { seamReadableCtx } from '../../../helpers/host_seam_scope.js'
import {
  __resetAiGuardCounters,
  __resetAiGuardRateLimit,
  __setAiGuardDispatcherForTests,
} from '../../../../src/guards/ai_guard_audit.js'
import type { AiConfig } from '../../../../src/config/define_config.js'

/**
 * The per-request AI membership gate. Every denial is a 403
 * `TenantAccessForbiddenException` plus a `guard.ai_access` emission whose
 * metadata names WHY (denied, hook_error, no_gate), and a throwing hook is a
 * denial (fail-closed), never a 500.
 */

const tenant = { id: 'tenant-1' } as unknown as TenantModelContract
/**
 * A context the W4 seam scope can read its disconnect off, FRESH PER CASE.
 *
 * It used to be one module-level `{} as never`, which stopped being a context the day every
 * host callback started running under the request's own signal. Sharing one across the group
 * then broke in the more interesting way: the seam memo is keyed on the context, so one shared
 * object is one request, and every case after the first was handed the first case's answer. A
 * context is a request, and each case here is a different one.
 */
const ctx = (): HttpContext => seamReadableCtx()
const settle = () => new Promise<void>((resolve) => setImmediate(resolve))

function aiWith(overrides: Partial<AiConfig>): AiConfig {
  return { allowedProviders: ['claude'], ...overrides } as AiConfig
}

test.group('AI access gate', (group) => {
  let captured: IsthmusGuardTrippedPayload[] = []

  group.each.setup(() => {
    captured = []
    __resetAiGuardCounters()
    __resetAiGuardRateLimit()
    __setAiGuardDispatcherForTests(async (payload) => {
      captured.push(payload)
    })
  })

  group.each.teardown(() => {
    __setAiGuardDispatcherForTests(undefined)
    __resetAiGuardCounters()
    __resetAiGuardRateLimit()
  })

  test('a hook returning false denies with 403 and reason "denied"', async ({ assert }) => {
    let threw: unknown
    try {
      await authorizeAiAccess(ctx(), tenant, aiWith({ authorizeAIAccess: () => false }))
    } catch (err) {
      threw = err
    }
    await settle()

    assert.instanceOf(threw, TenantAccessForbiddenException)
    assert.equal((threw as TenantAccessForbiddenException).status, 403)
    assert.lengthOf(captured, 1)
    assert.equal(captured[0]!.id, 'guard.ai_access')
    assert.equal(captured[0]!.tenantId, 'tenant-1')
    assert.equal(captured[0]!.metadata.reason, 'denied')
  })

  test('an async hook resolving false denies the same way', async ({ assert }) => {
    let threw: unknown
    try {
      await authorizeAiAccess(ctx(), tenant, aiWith({ authorizeAIAccess: async () => false }))
    } catch (err) {
      threw = err
    }
    assert.instanceOf(threw, TenantAccessForbiddenException)
  })

  test('a THROWING hook is a fail-closed denial (403 with cause), never a 500', async ({
    assert,
  }) => {
    const backendDown = new Error('membership backend unreachable')
    let threw: unknown
    try {
      await authorizeAiAccess(
        ctx(),
        tenant,
        aiWith({
          authorizeAIAccess: () => {
            throw backendDown
          },
        })
      )
    } catch (err) {
      threw = err
    }
    await settle()

    assert.instanceOf(threw, TenantAccessForbiddenException)
    assert.equal((threw as TenantAccessForbiddenException).status, 403)
    assert.equal((threw as Error).cause, backendDown)
    assert.lengthOf(captured, 1)
    assert.equal(captured[0]!.metadata.reason, 'hook_error')
  })

  test('a hook returning true passes without emitting', async ({ assert }) => {
    await authorizeAiAccess(ctx(), tenant, aiWith({ authorizeAIAccess: () => true }))
    await settle()
    assert.lengthOf(captured, 0)
  })

  test('no hook + explicit acknowledgement passes without emitting', async ({ assert }) => {
    await authorizeAiAccess(ctx(), tenant, aiWith({ acknowledgeNoMembershipGate: true }))
    await settle()
    assert.lengthOf(captured, 0)
  })

  test('no hook and no acknowledgement denies (the mount-gate runtime backstop)', async ({
    assert,
  }) => {
    let threw: unknown
    try {
      await authorizeAiAccess(ctx(), tenant, aiWith({}))
    } catch (err) {
      threw = err
    }
    await settle()

    assert.instanceOf(threw, TenantAccessForbiddenException)
    assert.lengthOf(captured, 1)
    assert.equal(captured[0]!.metadata.reason, 'no_gate')
  })

  test('an absent ai block denies (nothing to authorize against)', async ({ assert }) => {
    let threw: unknown
    try {
      await authorizeAiAccess(ctx(), tenant, undefined)
    } catch (err) {
      threw = err
    }
    assert.instanceOf(threw, TenantAccessForbiddenException)
  })
})
