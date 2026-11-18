import { test } from '@japa/runner'
import { leaseAlwaysAcquires, leaseAlwaysHeld } from '../../../helpers/purge_lease_doubles.js'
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

function build(over: Partial<AiComplianceDeps> = {}) {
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
    ...over,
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

  test('a HELD lease does not stop either path from erasing', async ({ assert }) => {
    // G7's property, and the one the shipped code got wrong in the most expensive place.
    // A lease that is held used to return early and purge nothing, so a concurrent purge
    // abandoned the backoffice rows: on the lifecycle path permanently, because the tenant
    // schema is already dropped by then and a re-run has nothing left to run against.
    //
    // The lease is off the path to every delete now. It decides one thing, whether THIS
    // run records the erasure, so a held lease costs an audit row and never a delete.
    const operator = build({ purgeLease: leaseAlwaysHeld() })
    const summary = await operator.svc.purge(tenant, tenantIntent())
    assert.deepEqual(operator.feedback.calls, ['tenant-c'])
    assert.deepEqual(operator.actionLedger.calls, ['tenant-c'])
    assert.equal(summary.emission, 'deduped')
    // NOT `ok`, and that is this fixture rather than the lease: the whole group runs with
    // the idempotency store failing, so the epoch step fails by design and the summary is
    // honestly not ok. What matters here is that the two backoffice deletes HAPPENED under
    // a held lease, which the assertions above state. The held-lease-does-not-fail-the-run
    // property is asserted where the fixture is healthy, in
    // `behavior_ai_compliance_service.spec.ts`.
    assert.notInclude(
      summary.steps.map((step) => step.code),
      'purge_in_progress'
    )

    // And the lifecycle path, which never consulted the lease and must stay that way.
    const lifecycle = build({ purgeLease: leaseAlwaysHeld() })
    await lifecycle.svc.autoPurge(tenant, 'tenant_deleted')
    assert.deepEqual(lifecycle.feedback.calls, ['tenant-c'])
    assert.deepEqual(lifecycle.actionLedger.calls, ['tenant-c'])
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
