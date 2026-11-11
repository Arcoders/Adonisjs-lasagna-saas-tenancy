import { test } from '@japa/runner'
import {
  AI_GATE_FIXED_STAGES,
  AI_GATE_ORDER,
  runAiGateChain,
  type AiGateStage,
} from '../../../../src/gateway/gate_chain.js'
import TenantLivenessWatcher from '../../../../src/services/tenant_liveness_watcher.js'
import AIException from '../../../../src/runtime/ai_exception.js'
import { fakeHttpContext } from '../../../helpers/fake_http_context.js'
import { fakeTenant } from '../../../helpers/stream_doubles.js'
import type AiPolicyEngine from '../../../../src/compliance/policy_engine.js'
import type { AiConfig } from '../../../../src/config/define_config.js'

/**
 * The gate chain runs the order it publishes.
 *
 * {@link AI_GATE_ORDER} is the whole security ordering of a priced AI operation, and
 * a constant nobody checks is a comment. So this drives a chain with every stage
 * wired, records what actually ran, and compares the recording against the constant
 * ITSELF rather than a second list written here: a stage reordered in the composer
 * and a stage reordered in the constant are two different mistakes, and only
 * comparing against the published order catches the first one.
 *
 * The anti-inert half is the count. An assertion that a recording is a prefix of the
 * order passes just as well when nothing ran at all, so the number of stages
 * observed is asserted too.
 */

/** Every stage of the order an operation supplies, in order. */
const OP_STAGES: readonly AiGateStage[] = AI_GATE_ORDER.filter(
  (stage) => !(AI_GATE_FIXED_STAGES as readonly AiGateStage[]).includes(stage)
)

/** A policy engine double that answers one resolution and records that it was asked. */
function policyEngineDouble(trace: string[]): AiPolicyEngine {
  return {
    forRequest: async () => {
      trace.push('policy')
      return { profiles: [], digest: null, obligations: {} }
    },
  } as unknown as AiPolicyEngine
}

/** A config whose membership hook records the access gate and passes. */
function configThatRecords(trace: string[]): AiConfig {
  return {
    allowedProviders: ['claude'],
    authorizeAIAccess: () => {
      trace.push('access')
      return true
    },
  } as unknown as AiConfig
}

/** A chain with every op stage wired to a recorder, over a real liveness watcher. */
function recordingChain(
  trace: string[],
  overrides: {
    replayServes?: boolean
    performThrows?: unknown
    validateThrows?: unknown
  } = {}
) {
  const { ctx, responseFacade } = fakeHttpContext({
    tenant: fakeTenant,
    body: { ask: 'anything' },
    auth: { user: { id: 'u1' } },
  })
  // The tenant resolve is a stage too, and the only way to observe it is the macro
  // it calls, so the double is wrapped rather than replaced.
  const request = ctx.request as unknown as { tenant: () => Promise<unknown> }
  const resolveTenant = request.tenant.bind(request)
  request.tenant = async () => {
    trace.push('tenant')
    return resolveTenant()
  }
  const failures: unknown[] = []
  const liveness = new TenantLivenessWatcher()

  const run = () =>
    runAiGateChain<'auth', 'body', 'selection', 'cost'>({
      op: 'extract',
      ctx,
      config: configThatRecords(trace),
      policyEngine: policyEngineDouble(trace),
      liveness,
      stages: {
        authorize: async () => {
          trace.push('authorize')
          return 'auth'
        },
        validate: () => {
          trace.push('validate')
          if (overrides.validateThrows) throw overrides.validateThrows
          return 'body'
        },
        replay: async () => {
          trace.push('replay')
          return overrides.replayServes === true
        },
        select: async () => {
          trace.push('select')
          return 'selection'
        },
        residency: async () => {
          trace.push('residency')
        },
        rateLimit: async () => {
          trace.push('rateLimit')
        },
        cost: async ({ signal }) => {
          trace.push(signal instanceof AbortSignal ? 'liveness' : 'no-signal')
          trace.push('cost')
          return 'cost'
        },
        intent: async () => {
          trace.push('intent')
        },
        perform: async () => {
          trace.push('perform')
          if (overrides.performThrows) throw overrides.performThrows
        },
      },
      auditFailure: async (_run, error) => {
        failures.push(error)
      },
    })

  return { run, responseFacade, failures, liveness }
}

test.group('the AI gate chain runs the order it publishes', () => {
  test('every stage runs exactly once, in AI_GATE_ORDER', async ({ assert }) => {
    const trace: string[] = []
    const { run } = recordingChain(trace)
    await run()

    assert.deepEqual(trace, [...AI_GATE_ORDER])
    // The count, so a chain that quietly stopped early cannot pass the comparison
    // above by being a prefix of nothing.
    assert.lengthOf(trace, AI_GATE_ORDER.length)
    assert.isAbove(OP_STAGES.length, 0)
  })

  test('a served replay stops the chain before anything is reserved or spent', async ({
    assert,
  }) => {
    const trace: string[] = []
    const { run, responseFacade } = recordingChain(trace, { replayServes: true })
    await run()

    assert.deepEqual(trace, ['tenant', 'access', 'policy', 'authorize', 'validate', 'replay'])
    for (const after of [
      'select',
      'residency',
      'rateLimit',
      'liveness',
      'cost',
      'intent',
      'perform',
    ]) {
      assert.notInclude(trace, after, `${after} ran after a cache hit served the answer`)
    }
    // The replay wrote its own response; the chain added nothing to it.
    assert.isUndefined(responseFacade.sentStatus)
  })

  test('a typed refusal answers with its pinned status, its code, and one audit call', async ({
    assert,
  }) => {
    const trace: string[] = []
    const refusal = new AIException('over_budget', 'the cost governor refused the reservation')
    const { run, responseFacade, failures } = recordingChain(trace, { performThrows: refusal })
    await run()

    assert.equal(responseFacade.sentStatus, 402)
    assert.deepEqual(responseFacade.sentBody, { error: 'over_budget' })
    assert.deepEqual(failures, [refusal])
  })

  test('a refusal that knows when it will stop refusing sends Retry-After', async ({ assert }) => {
    const trace: string[] = []
    const refusal = new AIException('provider_circuit_open', 'the provider circuit is open', {
      retryAfterSeconds: 30,
    })
    const { run, responseFacade } = recordingChain(trace, { performThrows: refusal })
    await run()

    assert.equal(responseFacade.sentStatus, 503)
    assert.equal(responseFacade.sentHeaders['retry-after'], '30')
  })

  test('a bug is re-thrown rather than dressed up as a refusal, and is still attributed', async ({
    assert,
  }) => {
    const trace: string[] = []
    const bug = new TypeError('cannot read properties of undefined')
    const { run, responseFacade, failures } = recordingChain(trace, { performThrows: bug })

    await assert.rejects(() => run(), /cannot read properties of undefined/)
    assert.deepEqual(failures, [bug])
    assert.isUndefined(responseFacade.sentStatus, 'a bug never becomes a tidy JSON error')
  })

  test('the liveness handle is released whatever happened', async ({ assert }) => {
    const trace: string[] = []
    const { run, liveness } = recordingChain(trace, { performThrows: new Error('boom') })
    await assert.rejects(() => run())
    assert.equal(liveness.watchedTenantCount(), 0, 'a throw past the acquire leaked a handle')

    const clean: string[] = []
    const second = recordingChain(clean)
    await second.run()
    assert.equal(second.liveness.watchedTenantCount(), 0)
  })

  test('a refusal before the liveness acquire never takes a handle at all', async ({ assert }) => {
    const trace: string[] = []
    const refusal = new AIException('invalid_request', 'the body must be a JSON object')
    const { run, responseFacade, liveness } = recordingChain(trace, { validateThrows: refusal })
    await run()

    assert.equal(responseFacade.sentStatus, 400)
    assert.notInclude(trace, 'liveness')
    assert.equal(liveness.watchedTenantCount(), 0)
  })
})
