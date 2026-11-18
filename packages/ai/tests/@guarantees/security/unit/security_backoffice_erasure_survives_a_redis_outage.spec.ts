import { test } from '@japa/runner'
import { leaseAlwaysAcquires } from '../../../helpers/purge_lease_doubles.js'
import { tenantIntent } from '../../../helpers/purge_intents.js'
import AiComplianceService, {
  type AiComplianceDeps,
} from '../../../../src/compliance/ai_compliance_service.js'

/**
 * D7-I5's oracle: a Redis outage must not abandon the two `backoffice` stores.
 *
 * `backoffice` is SHARED, so unlike a tenant schema it is not carried away by
 * `tenant:purge-expired`: a row keyed by `tenant_id` there outlives the tenant exactly
 * the way a Redis key does, and forever, unless something deletes it by name. The
 * shipped code ran the cache-epoch rotation first and then one
 * `if (!gateOpen) return`, so the set of stores it protected was whichever ones were
 * written below that line, and both backoffice deletes were. One Redis blip during a
 * tenant deletion therefore left the extraction corrections and the whole action
 * ledger behind, with every summary reading `ok` on the steps it did report.
 *
 * On the LIFECYCLE path that loss is permanent, which is why this file asserts both
 * entry points: by the time `autoPurge` runs, the tenant schema is already dropped, so
 * the remedy a per-tenant re-run would give you is gone with it.
 *
 * This is deliberately an absolute per-row verdict and not an agreement between two
 * readers. Clearing `requires` on every descriptor would leave a "the two agree" shape
 * green while both were wrong.
 */

const tenant = { id: 'tenant-c' } as never

function build() {
  const calls: string[] = []
  const feedback = {
    calls: [] as string[],
    async purgeTenant(id: string) {
      feedback.calls.push(id)
      return 2
    },
  }
  const actionLedger = {
    calls: [] as string[],
    userCalls: [] as string[],
    async purgeTenant(id: string) {
      actionLedger.calls.push(id)
      return 3
    },
    async purgeUser(tenantId: string) {
      actionLedger.userCalls.push(tenantId)
      return 3
    },
  }
  const guards: string[] = []
  const deps: AiComplianceDeps = {
    // The outage: the cache-epoch rotation is the one thing that fails.
    idempotency: {
      async bumpEpoch() {
        throw new Error('redis unavailable')
      },
    } as never,
    memory: {
      async purgeTenant(id: string) {
        calls.push(`memory:${id}`)
        return 1
      },
    } as never,
    companion: {
      async purgeTenant(id: string) {
        calls.push(`companion:${id}`)
        return 1
      },
      async purgeUser() {
        return 0
      },
    },
    vectorStore: {
      async purgeTenant() {
        calls.push('embeddings')
        return 1
      },
    } as never,
    feedback,
    actionLedger,
    runScoped: (_t, fn) => fn(),
    embeddingsEnabled: true,
    getRedis: async () =>
      ({
        async set() {
          return 'OK'
        },
        async del() {},
      }) as never,
    warn: (message: string) => guards.push(message),
    purgeLease: leaseAlwaysAcquires(),
  }
  return { svc: new AiComplianceService(deps), feedback, actionLedger, calls }
}

test.group('D7-I5 a Redis outage does not abandon the backoffice stores', () => {
  test('purgeTenant still deletes the extraction corrections and the action ledger', async ({
    assert,
  }) => {
    const { svc, feedback, actionLedger, calls } = build()
    const summary = await svc.purge(tenant, tenantIntent())

    assert.deepEqual(feedback.calls, ['tenant-c'])
    assert.deepEqual(actionLedger.calls, ['tenant-c'])
    // And the three the epoch genuinely protects are NOT attempted: a cached answer
    // can still quote a remembered turn, a companion session or an embedding, so
    // deleting those while pre-purge responses stay reachable is the wrong trade.
    assert.deepEqual(calls, [])

    assert.isFalse(summary.ok)
    assert.deepEqual(
      summary.steps.map((s) => [s.step, s.status]),
      [
        ['epoch', 'failed'],
        ['memory', 'skipped'],
        ['companion', 'skipped'],
        ['feedback', 'ok'],
        ['action_ledger', 'ok'],
        ['embeddings', 'skipped'],
      ]
    )
  })

  test('autoPurge still deletes them, which is the path where the loss is permanent', async ({
    assert,
  }) => {
    const { svc, feedback, actionLedger, calls } = build()
    await svc.autoPurge(tenant, 'tenant_deleted')

    assert.deepEqual(feedback.calls, ['tenant-c'])
    assert.deepEqual(actionLedger.calls, ['tenant-c'])
    // No vector call on this path at all: the schema is already dropped, so the
    // lifecycle plan excludes the tenant-schema stores by residency rather than by
    // a call somebody left out of a hand-written list.
    assert.deepEqual(calls, [])
  })

  test('the counts the stores report reach the summary, so an `ok` is not assumed', async ({
    assert,
  }) => {
    // Anti-inert: without this, a step pushed as `ok` with no count would satisfy the
    // cases above while nothing had actually been deleted.
    const { svc } = build()
    const summary = await svc.purge(tenant, tenantIntent())
    const byStep = new Map(summary.steps.map((s) => [s.step, s.count]))
    assert.equal(byStep.get('feedback'), 2)
    assert.equal(byStep.get('action_ledger'), 3)
  })
})
