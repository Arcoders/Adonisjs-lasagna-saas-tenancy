import { test } from '@japa/runner'
import TenantJob, { type TenantJobPayload } from '../../../../../src/jobs/unpublished/tenant_job.js'
import { JOB_REFUSAL } from '../../../../../src/jobs/unpublished/job_refusal.js'
import { REFUSAL_PERMANENCE } from '../../../../../src/types/lifecycle.js'
import TenantLifecycleRefusedException from '../../../../../src/exceptions/tenant_lifecycle_refused_exception.js'
import TenantLogContext from '../../../../../src/observability/tenant_log_context.js'
import BootstrapperRegistry from '../../../../../src/scope/bootstrapper_registry.js'
import { __configureTenancyForTests } from '../../../../../src/boot/tenancy_seam.js'
import { __setIsthmusDispatcherForTests } from '../../../../../src/isthmus/audit.js'
import { tenancy } from '../../../../../src/tenancy.js'
import { buildTestTenant } from '../../../../../src/testing/builders.js'
import type { RefusalPermanence } from '../../../../../src/types/lifecycle.js'
import type { ActiveTenantScope } from '../../../../../src/types/scope.js'
import type { TenantModelContract, TenantStatus } from '../../../../../src/types/contracts.js'

/**
 * What `TenantJob.execute()` does with a refused tenant, which is the one thing LIF-02's own
 * paragraph in that file says is not watched anywhere.
 *
 * ## THE REASON ON FILE IS FALSE AND THAT IS WHY THIS SPEC EXISTS
 *
 * `tenant_job.ts` around line 97 says, in writing, that `@adonisjs/queue` "is an optional peer and
 * is not installed here, so this module cannot be imported by a unit spec at all: the `Job` base it
 * extends does not resolve", and concludes that the routing "is an integration spec against a real
 * queue". Measured on 2026-12-12: `@adonisjs/queue` is installed at 0.6.2 in this workspace, it
 * re-exports `@boringnode/queue`, and `install_tenant.ts` extends the same `Job` base and has been
 * loaded by the unit run since `commands/create_tenant.spec.ts` landed. So the module imports here,
 * and the routing needs no queue for a second reason the paragraph could not have known: the refusal
 * is thrown by `admitTenantScope`, which `tenancy.run` calls as its FIRST statement, before
 * `ensureTenantConnected`. A refused tenant never reaches a connection, so there is nothing for an
 * integration tier to supply.
 *
 * ## WHY IT IS `behavior` AND WHAT IT IS THE COMPLEMENT OF
 *
 * `behavior_lifecycle_door.spec.ts` drives `JOB_REFUSAL` as a MAP and asserts it answers both
 * permanences. That is the decision; this is the ACTION. Nothing held that the runner turns a
 * `dead-letter` verdict into a completed job and a `retry` verdict into a rethrow, which is the
 * difference between a suspended tenant's work stopping and a suspended tenant's work spinning in
 * the queue's backoff for ever. Every title here says what the runner does.
 *
 * ## IT NEEDS NO APPLICATION, AND THE TWO INJECTED SINGLETONS ARE THE SANCTIONED SEAM
 *
 * `bindTenantScope` memoizes a `TenantLogContext` and a `BootstrapperRegistry` out of the container,
 * so the admitted path would read the global `app`. `boot/tenancy_seam.ts` publishes
 * `__configureTenancyForTests` for exactly that, which `commands/tenant_exec.spec.ts` and
 * `@architecture/contracts/model_declarations.spec.ts` already use, and the cache is cleared in
 * teardown so no later spec inherits it. `ensureTenantConnected` and the F87 connection lease each
 * swallow a missing driver registry by design, so an admitted tenant runs its `perform()` here with
 * no driver, no connection and no database.
 */

interface ProbePayload extends TenantJobPayload {
  readonly marker?: string
}

/**
 * The host's job, written as a host writes one: it implements `perform()` and nothing else.
 *
 * `resolveTenant` THROWS when the case declared no tenant, which is what makes the global-payload
 * case an assertion about ORDER rather than a tautology: a runner that resolved first and checked
 * the payload afterwards would reach a sentence naming the mistake instead of running the work.
 */
class ProbeJob extends TenantJob<ProbePayload> {
  static options = { name: 'spec.ProbeJob' }

  readonly scopesSeen: Array<ActiveTenantScope | undefined> = []
  readonly resolveCalls: string[] = []
  readonly #tenant: TenantModelContract | undefined
  readonly #performThrows: Error | undefined

  constructor(tenant?: TenantModelContract, performThrows?: Error) {
    super()
    this.#tenant = tenant
    this.#performThrows = performThrows
  }

  protected override async resolveTenant(tenantId: string): Promise<TenantModelContract> {
    this.resolveCalls.push(tenantId)
    if (this.#tenant === undefined) {
      throw new Error('a payload with no tenantId must not resolve a tenant')
    }
    return this.#tenant
  }

  protected async perform(): Promise<void> {
    // The scope is read HERE and not after the run, because what the base class promises is that
    // `perform` executes INSIDE `tenancy.run`, and a read taken afterwards answers `undefined` for
    // both the global and the scoped job.
    this.scopesSeen.push(tenancy.currentScope())
    if (this.#performThrows !== undefined) throw this.#performThrows
  }
}

/** A hydrated job, which is the only way `payload` is ever populated outside a worker. */
function hydrate(job: ProbeJob, payload: ProbePayload): ProbeJob {
  job.$hydrate(
    payload,
    {
      jobId: 'spec:probe',
      name: 'spec.ProbeJob',
      attempt: 1,
      queue: 'default',
      priority: 0,
      acquiredAt: new Date(0),
      stalledCount: 0,
    } as never,
    undefined
  )
  return job
}

const errorOf = async (run: Promise<unknown>): Promise<unknown> =>
  run.then(
    () => undefined,
    (error: unknown) => error
  )

/**
 * One tenant state per permanence, as a total record over the vocabulary.
 *
 * A `Record<RefusalPermanence, ...>` is what makes the loop below total: a third permanence added to
 * `REFUSAL_PERMANENCE` is a COMPILE error here, so the routing cannot gain an unrouted member the
 * way `JOB_REFUSAL` itself cannot. The statuses are the classifier's own, not guesses: `suspended`
 * is permanent and `provisioning` is retryable.
 */
const STATUS_FOR_PERMANENCE: Record<RefusalPermanence, TenantStatus> = {
  permanent: 'suspended',
  retryable: 'provisioning',
}

const REASON_FOR_PERMANENCE: Record<RefusalPermanence, string> = {
  permanent: 'suspended',
  retryable: 'provisioning',
}

test.group('the tenant job runner routes a refusal the way its transport map says', (group) => {
  group.each.setup(() => {
    // The refusal emits LIF-04's row before it throws, and there is no booted app here to carry it,
    // so the dispatcher is replaced rather than left to find one. The emission is best effort by
    // contract, which is why this spec asserts on the routing and not on the counter.
    __setIsthmusDispatcherForTests(async () => {})
    __configureTenancyForTests({
      logCtx: new TenantLogContext(),
      registry: new BootstrapperRegistry(),
    })
    return () => {
      __configureTenancyForTests({})
      __setIsthmusDispatcherForTests(undefined)
    }
  })

  for (const permanence of REFUSAL_PERMANENCE) {
    const outcome = JOB_REFUSAL[permanence]
    const status = STATUS_FOR_PERMANENCE[permanence]

    test(`a ${permanence} refusal is ${outcome.disposal === 'retry' ? 'rethrown' : 'swallowed'}, and perform never runs`, async ({
      assert,
    }) => {
      const tenant = buildTestTenant({ id: `ten-${permanence}`, status })
      const job = hydrate(new ProbeJob(tenant), { tenantId: tenant.id })

      const thrown = await errorOf(job.execute())

      if (outcome.disposal === 'retry') {
        // RETHROWN, AND THE SAME OBJECT. The transport reads `permanence` off what it catches, so a
        // runner that wrapped the refusal would leave every queue adapter re-classifying a tenant it
        // no longer holds.
        assert.instanceOf(thrown, TenantLifecycleRefusedException)
        assert.equal((thrown as TenantLifecycleRefusedException).permanence, permanence)
        assert.equal(
          (thrown as TenantLifecycleRefusedException).reason,
          REASON_FOR_PERMANENCE[permanence]
        )
        assert.equal((thrown as TenantLifecycleRefusedException).entry, 'job')
      } else {
        // SWALLOWED MEANS COMPLETED. A dead letter must not run again without an operator, and in
        // both queues sol supports the way to say that is to finish the job, so the absence of a
        // throw IS the routing. The event was already emitted at the door, so this is not silence.
        assert.isUndefined(thrown, 'a dead-letter refusal must complete the job rather than throw')
      }
      // Either way the tenant WAS looked up and the work was NOT done, which is the pair that
      // separates a refusal at the door from a payload the runner ignored.
      assert.deepEqual(job.resolveCalls, [tenant.id])
      assert.deepEqual(job.scopesSeen, [])
    })
  }

  test('the two permanences are routed DIFFERENTLY, which is the whole content of the map', async ({
    assert,
  }) => {
    // Asserted together because each arm alone is green against a runner that always throws or
    // always swallows, and that pair of defects is what the map exists to prevent.
    const permanent = hydrate(new ProbeJob(buildTestTenant({ id: 'ten-p', status: 'suspended' })), {
      tenantId: 'ten-p',
    })
    const retryable = hydrate(
      new ProbeJob(buildTestTenant({ id: 'ten-r', status: 'provisioning' })),
      { tenantId: 'ten-r' }
    )

    assert.isUndefined(await errorOf(permanent.execute()))
    assert.instanceOf(await errorOf(retryable.execute()), TenantLifecycleRefusedException)
  })

  test('a failure that is NOT a lifecycle refusal is never swallowed by that catch', async ({
    assert,
  }) => {
    // The arm that reads `if (!(error instanceof TenantLifecycleRefusedException)) throw error`. A
    // catch written one word wider would turn every bug inside a host's `perform()` into a job that
    // reports success, which is the failure class this package counts 39 times under the name R6.
    const sentinel = new Error('the host job itself failed')
    const tenant = buildTestTenant({ id: 'ten-active', status: 'active' })
    const job = hydrate(new ProbeJob(tenant, sentinel), { tenantId: tenant.id })

    const thrown = await errorOf(job.execute())

    assert.strictEqual(thrown, sentinel)
    assert.lengthOf(job.scopesSeen, 1)
  })
})

test.group(
  'the tenant job runner binds a scope for a tenant payload and none for a global one',
  (group) => {
    group.each.setup(() => {
      __setIsthmusDispatcherForTests(async () => {})
      __configureTenancyForTests({
        logCtx: new TenantLogContext(),
        registry: new BootstrapperRegistry(),
      })
      return () => {
        __configureTenancyForTests({})
        __setIsthmusDispatcherForTests(undefined)
      }
    })

    test('an admitted tenant runs perform INSIDE the scope its own door minted', async ({
      assert,
    }) => {
      const tenant = buildTestTenant({ id: 'ten-scoped', status: 'active' })
      const job = hydrate(new ProbeJob(tenant), { tenantId: tenant.id, marker: 'scoped' })

      await job.execute()

      const scope = job.scopesSeen[0]
      assert.isDefined(scope, 'perform ran outside any scope, so the base class bound nothing')
      assert.equal(scope?.tenantId, 'ten-scoped')
      // The entry kind is what every downstream reader uses to say WHICH door opened: the refusal
      // event, the log bindings and the trace all carry it, and a base class that let a caller choose
      // it would make the four doors indistinguishable.
      assert.equal(scope?.entry, 'job')
      assert.deepEqual(scope?.admitted, { kind: 'serve' })
      assert.strictEqual(scope?.tenant, tenant)
    })

    test('a payload with NO tenantId runs globally: no scope, and no tenant lookup at all', async ({
      assert,
    }) => {
      // ABSENCE IS NOT A VALUE HERE EITHER. `tenantId` is optional on the payload, and the two states
      // are a global maintenance job and a tenant job, which must not be confused: the global arm is
      // the one that must not mint a scope, and the probe's `resolveTenant` throws so that reaching it
      // is a visible failure rather than a lookup of `undefined`.
      const job = hydrate(new ProbeJob(), { marker: 'global' })

      await job.execute()

      assert.deepEqual(job.resolveCalls, [])
      assert.deepEqual(job.scopesSeen, [undefined])
    })

    test('and an EXPLICIT undefined tenantId is the same state as an absent key', async ({
      assert,
    }) => {
      // `exactOptionalPropertyTypes` keeps an absent key and a present `undefined` apart in the TYPE
      // system, and this case is the reason that matters here rather than a pedantic flourish: a
      // payload arrives from a queue as parsed JSON, where the distinction is gone, so the runner has
      // to answer the same way for both. The cast is what lets the case exist at all, since the
      // payload type cannot spell the second state, and it is the only honest way to drive it.
      const job = hydrate(new ProbeJob(), { tenantId: undefined } as unknown as ProbePayload)

      await job.execute()

      assert.deepEqual(job.resolveCalls, [])
      assert.deepEqual(job.scopesSeen, [undefined])
    })
  }
)
