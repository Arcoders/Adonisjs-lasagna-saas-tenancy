import { test } from '@japa/runner'
import {
  AI_GATE_FIXED_STAGES,
  AI_GATE_ORDER,
  runAiGateChain,
  type AiGateStage,
} from '../../../../src/access/gate_chain.js'
import TenantLivenessWatcher from '../../../../src/access/tenant_liveness_watcher.js'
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
    /** R7: how many intent rows the stage writes. One, like every operation but embed. */
    intentRows?: number
    /** R7: throw from the intent stage after this many rows have been opened. */
    intentThrowsAfter?: number
    /**
     * R7: append a row at this index and DO NOT mint a receipt for it, which is the invariant's
     * own declared residue. A guard cannot plant what a type closes, so this plants what it does
     * not.
     */
    intentSkipsMintAt?: number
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
  /** R7: the source of each intent the failure path was addressed to, in order. */
  const openedAtFailure: (string | null)[] = []
  /** R7: every row the intent stage appended, mint or no mint. */
  const appended: string[] = []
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
        intent: async ({ open }) => {
          trace.push('intent')
          // R7 (D13-I7): the stage APPENDS a row and MINTS a receipt for it, as two statements,
          // which is what lets a case plant the invariant's declared residue by skipping one mint.
          const rows = overrides.intentRows ?? 1
          for (let i = 0; i < rows; i++) {
            if (overrides.intentThrowsAfter === i) throw new Error('the intent store died')
            appended.push(`doc-${i}`)
            if (overrides.intentSkipsMintAt !== i) open(`doc-${i}`)
          }
        },
        perform: async () => {
          trace.push('perform')
          if (overrides.performThrows) throw overrides.performThrows
        },
      },
      auditFailureFor: async (_run, opened, error) => {
        failures.push(error)
        openedAtFailure.push(opened === null ? null : opened.source)
      },
    })

  return { run, responseFacade, failures, openedAtFailure, appended, liveness }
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

  /**
   * R7 (D13-I7). A refusal BEFORE the intent stage writes ONE failure row addressed to nothing,
   * not N addressed to documents that have no intent row.
   *
   * The defect: `auditFailure` was handed the request's base and nothing else, so an operation
   * that writes N intent rows reconstructed the fan-out from whatever data it had. The embed
   * controller reconstructed it from `batchSources`, a DATA variable that says nothing about how
   * many rows were written, and its own docblock promised "one failure row per document that got
   * an intent row" with no mechanism behind the sentence.
   */
  test('R7: a refusal before the intent stage writes ONE failure row, addressed to null', async ({
    assert,
  }) => {
    const trace: string[] = []
    const refusal = new AIException('rate_limited', 'the tenant is over its per-minute policy')
    const { run, failures, openedAtFailure } = recordingChain(trace, { validateThrows: refusal })

    await run()

    assert.notInclude(trace, 'intent', 'the intent stage never ran')
    assert.deepEqual(failures, [refusal])
    assert.deepEqual(
      openedAtFailure,
      [null],
      'one row and it names no document, because no document has an intent row to close'
    )
  })

  /**
   * R7's exact half: the fan-out is the set of rows that EXIST, whatever stage threw and wherever
   * inside a loop it threw. The first design answered this with a stage ORDINAL, which is deleted
   * rather than repaired: an ordinal names the last COMPLETED stage, so it cannot tell a throw
   * after twelve rows from a throw after none.
   */
  test('R7: a throw PART WAY through the intent loop closes exactly the rows it opened', async ({
    assert,
  }) => {
    const trace: string[] = []
    const { run, failures, openedAtFailure } = recordingChain(trace, {
      intentRows: 25,
      intentThrowsAfter: 12,
    })

    await assert.rejects(() => run(), /the intent store died/)

    assert.lengthOf(failures, 12, 'twelve rows were written, so twelve are closed')
    assert.deepEqual(
      openedAtFailure,
      Array.from({ length: 12 }, (_unused, i) => `doc-${i}`),
      'and each one names the document it was opened for, in the order it was opened'
    )
  })

  /**
   * R7's declared residue, planted. The type does not force the intent stage to call `open()` for
   * every row it appends, so an author can append a row without minting a handle. Closing it
   * properly would mean handing the stage an appender that mints as a side effect of appending,
   * which merges two seams this chain deliberately keeps apart.
   */
  test('R7: a row appended with no mint is invisible to the fan-out, which is the known residue', async ({
    assert,
  }) => {
    const trace: string[] = []
    // TWELVE ROWS APPENDED AND ELEVEN MINTED, which is the residue and not a mid-loop throw: the
    // first version of this case used `intentThrowsAfter: 11`, which reproduces the case above and
    // asserts nothing about a missing mint. A case whose name says it watches the residue while it
    // watches the previous property is the inert witness this bundle keeps measuring.
    const { run, openedAtFailure, appended } = recordingChain(trace, {
      intentRows: 12,
      intentSkipsMintAt: 5,
      performThrows: new Error('the provider died'),
    })

    await assert.rejects(() => run())

    assert.lengthOf(appended, 12, 'twelve rows exist')
    assert.lengthOf(
      openedAtFailure,
      11,
      'the fan-out is the set of MINTS, so a row appended without one leaves an intent nothing ' +
        'closes. That is stated in the invariant and in `gate_chain.ts`, and it is one line in ' +
        'one stage rather than something a type here reaches.'
    )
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
