import { test } from '@japa/runner'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'
import {
  enforceEmbeddingResidency,
  resolveResidencyPosture,
} from '../../../../src/egress/residency_gate.js'
import { specHostSeamScope } from '../../../helpers/host_seam_scope.js'
import AIException from '../../../../src/runtime/ai_exception.js'
import {
  __resetAiGuardCounters,
  __resetAiGuardRateLimit,
  __setAiGuardDispatcherForTests,
} from '../../../../src/guards/ai_guard_audit.js'
import type { AiConfig } from '../../../../src/config/define_config.js'
import type { IsthmusGuardTrippedPayload } from '@adonisjs-lasagna/sol/types'

/**
 * W4 of `design/ai-rebuild/05-egress.md`: a host callback is not a callable value, and the two
 * things that follow from running it through one door.
 *
 * THIS FILE COULD NOT HAVE BEEN WRITTEN BEFORE THE RAIL, and the invariant says so in those words:
 * "today it hangs, which is itself the proof there is no such spec". A resolver that never settles
 * was awaited bare at three sites, so a case like the first one below would have held the runner
 * open until the suite timed out rather than failing. There was nothing to assert against.
 *
 * The three properties, one case each, plus the two the memo buys:
 *
 *   - a resolver that never answers is refused INSIDE its deadline, with `resolver_timeout` in the
 *     guard metadata rather than the `resolver_error` a thrown resolver produces;
 *   - the request going away is its own word, `resolver_abandoned`, because a seam abandoned by a
 *     client hanging up and a seam that ran out of time are the same event to the callback and two
 *     different incidents to whoever reads the log;
 *   - the host is asked ONCE per scope however many times the package asks, which is the half the
 *     fix-order table insists lands first: a deadline without the memo multiplies whatever the
 *     operator configured by the call count.
 */

const tenant = { id: 'tenant-w4' } as unknown as TenantModelContract

const cfg = (over: Partial<AiConfig>): AiConfig =>
  ({ allowedProviders: ['claude'], ...over }) as AiConfig

test.group('W4: the residency seam is raced and asked once', (group) => {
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

  test('a resolver that never settles is refused inside its own deadline', async ({ assert }) => {
    const { scope } = specHostSeamScope()
    const started = Date.now()
    let threw: unknown
    try {
      await resolveResidencyPosture(
        scope,
        tenant,
        cfg({
          residencyResolverTimeoutMs: 30,
          residency: () => new Promise(() => {}),
        })
      )
    } catch (error) {
      threw = error
    }

    assert.instanceOf(threw, AIException)
    assert.equal((threw as AIException).aiCode, 'residency_denied')
    // The deadline is what ended it, not the suite. A bare await here hangs for ever, which is
    // what this case exists to tell apart from a refusal.
    assert.isBelow(Date.now() - started, 5_000)
    assert.lengthOf(captured, 1)
    assert.equal(captured[0]!.metadata.reason, 'resolver_timeout')
  })

  test('a thrown resolver keeps its own word, which is how a slow rail is told from a broken one', async ({
    assert,
  }) => {
    const { scope } = specHostSeamScope()
    let threw: unknown
    try {
      await resolveResidencyPosture(
        scope,
        tenant,
        cfg({
          residency: () => {
            throw new Error('the residency database is down')
          },
        })
      )
    } catch (error) {
      threw = error
    }

    assert.instanceOf(threw, AIException)
    assert.lengthOf(captured, 1)
    assert.equal(captured[0]!.metadata.reason, 'resolver_error')
  })

  test('a request that goes away is `resolver_abandoned` and not a timeout', async ({ assert }) => {
    const { scope, controller } = specHostSeamScope()
    let threw: unknown
    const pending = resolveResidencyPosture(
      scope,
      tenant,
      cfg({
        residencyResolverTimeoutMs: 30_000,
        residency: () => new Promise(() => {}),
      })
    ).catch((error: unknown) => {
      threw = error
    })
    controller.abort()
    await pending

    assert.instanceOf(threw, AIException)
    assert.lengthOf(captured, 1)
    // Not `resolver_timeout`: the 30s deadline has not come close to firing. The parent went
    // first, which is a different incident and now a different word.
    assert.equal(captured[0]!.metadata.reason, 'resolver_abandoned')
  })

  test('the host is asked ONCE per scope however many times the package asks', async ({
    assert,
  }) => {
    const { scope } = specHostSeamScope()
    let asks = 0
    const ai = cfg({
      residency: () => {
        asks += 1
        return { mode: 'local-only' } as const
      },
      embedding: { apiKey: 'k', baseUrl: 'http://127.0.0.1:1234' },
    } as Partial<AiConfig>)

    // Three asks, which is exactly what the chat re-route path does: the stage, the re-route
    // candidate's own resolve, and the second gate on the candidate.
    const first = await resolveResidencyPosture(scope, tenant, ai)
    const second = await resolveResidencyPosture(scope, tenant, ai)
    await enforceEmbeddingResidency(scope, tenant, ai)

    assert.equal(asks, 1, 'the resolver ran once for the whole scope')
    assert.deepEqual(first, { mode: 'local-only' })
    assert.deepEqual(second, first, 'and the second ask is the first answer, not a second one')
  })

  test('two scopes are two requests, so the memo is not a process-wide cache', async ({
    assert,
  }) => {
    let asks = 0
    const ai = cfg({
      residency: () => {
        asks += 1
        return { mode: 'local-only' } as const
      },
    })

    await resolveResidencyPosture(specHostSeamScope().scope, tenant, ai)
    await resolveResidencyPosture(specHostSeamScope().scope, tenant, ai)

    assert.equal(asks, 2)
  })

  test('a refusal is memoized too, so one request cannot be judged against two postures', async ({
    assert,
  }) => {
    const { scope } = specHostSeamScope()
    let asks = 0
    const ai = cfg({
      residency: () => {
        asks += 1
        // A resolver that answers differently on a retry is the state the memo exists to make
        // unreachable: fail the first ask, succeed the second, and without the memo one request
        // gets refused and then permitted.
        if (asks === 1) throw new Error('transient')
        return { mode: 'local-only' } as const
      },
    })

    for (const _ of [1, 2]) {
      let threw: unknown
      try {
        await resolveResidencyPosture(scope, tenant, ai)
      } catch (error) {
        threw = error
      }
      assert.instanceOf(threw, AIException)
    }
    assert.equal(asks, 1)
  })
})
