import { test } from '@japa/runner'
import {
  admitTenantScope,
  HTTP_FLOOR_ADMITS,
  OPERATIONAL_ADMITS,
} from '../../../../src/scope/active_tenant_scope.js'
import TenantLifecycleRefusedException from '../../../../src/exceptions/tenant_lifecycle_refused_exception.js'
import { TENANT_REFUSAL_REASONS } from '../../../../src/types/lifecycle.js'
import { JOB_REFUSAL } from '../../../../src/jobs/unpublished/job_refusal.js'
import {
  __resetIsthmusCounters,
  __setIsthmusDispatcherForTests,
  snapshotIsthmusCounters,
} from '../../../../src/isthmus/audit.js'
import type { TenantModelContract } from '../../../../src/types/contracts.js'
import IsolationDriverRegistry from '../../../../src/isolation/registry.js'

/**
 * LIF-02 and LIF-04 at the door, which is the only place either can be watched without a database.
 *
 * The brand is a compile-time claim and the specs that hold it are the scan beside this one plus the
 * type-level mutants in `_evidence/round-2026-11-01/`. What is left to observe at runtime is the
 * behaviour the wave is FOR: a tenant outside the declared set is refused, the refusal carries the
 * permanence a transport needs, the registered event fires before the throw, and the job runner turns
 * a permanent refusal into a dead letter rather than a retry loop.
 *
 * THE FAKE TENANT IS TWO FIELDS, which is all the classifier reads: it takes
 * `Pick<TenantModelContract, 'status' | 'isDeleted'>` by design, because soft deletion is an
 * independent axis that outranks status. Booting a real model here would test Lucid.
 */
/**
 * The refusal counter for LIF-04's row.
 *
 * The snapshot is three arrays and not a map, so a spec that indexed it by id read `undefined`
 * every time and would have passed with the emission deleted. That is how this spec first failed,
 * and it is the reason the number is read through one named reader here.
 */
function refusals(): number {
  const row = snapshotIsthmusCounters().rejected.find((r) => r.id === REFUSAL_ID)
  return row?.value ?? 0
}

const REFUSAL_ID = 'guard.background_refused'

const ISOLATION_DRIVER_NAME = 'mutant-pg'

/**
 * A driver that satisfies every PRESENCE check and declares the version it was built against.
 *
 * It implements `tableLocation`, which is what the v2 gate looks for, and it answers `protection`
 * for all three planes, which is what the v4 gate looks for, so the only thing that can refuse it is
 * the version comparison. That is the point of this stub: a bump that a presence check can proxy and
 * a bump that it cannot are both refused by the comparison, and each of the two gates has to be
 * watched failing on its own subject rather than on this one.
 *
 * ISO-05 ADDED THE `protection` MEMBER HERE AND ISO-06 ADDED `catalog`, AND THE SPEC BELOW MOVED
 * WITH EACH. Before ISO-05 this object had neither and the version group pinned v3; `protection`
 * took the contract to v4 and `catalog` takes it to v5, so the refusal messages this group matches on
 * moved twice. That is the ordinary cost of a version this spec exists to hold, and the group grows
 * one case per bump: the version below the current floor is refused, and the current one registers.
 */
function driverAt(version: number | undefined): never {
  const driver = {
    name: ISOLATION_DRIVER_NAME,
    contractVersion: version,
    tableLocation: () => ({ kind: 'connection', connectionName: 'c' }),
    protection: {
      tenant: { backstop: 'none', reason: 'a stub with no engine behind it' },
      backoffice: { backstop: 'none', reason: 'a stub with no engine behind it' },
      central: { backstop: 'none', reason: 'a stub with no engine behind it' },
    },
    // ISO-06's member, and the `none` arm is the honest one for a stub: there is no engine behind it
    // to question, and its `protection` walls nothing, so the pair ISO-06 refuses cannot arise here.
    catalog: { catalog: 'none', reason: 'a stub with no engine behind it' },
  }
  return driver as never
}
function tenantAt(status: string, isDeleted = false): TenantModelContract {
  return { id: 'ten-1', name: 'Tenant One', status, isDeleted } as unknown as TenantModelContract
}

test.group('LIF-02 the lifecycle door', (group) => {
  group.each.setup(() => {
    __resetIsthmusCounters()
    // No booted app in a unit run, so the dispatcher is replaced rather than left to find one. The
    // emission is best effort by contract, which is exactly why the counter and not the broadcast is
    // what this spec asserts on.
    __setIsthmusDispatcherForTests(async () => {})
    return () => __setIsthmusDispatcherForTests(undefined)
  })

  test('an active tenant is admitted and the scope carries what admitted it', ({ assert }) => {
    const scope = admitTenantScope({
      tenant: tenantAt('active'),
      entry: 'job',
      accepts: ['serve'],
    })
    assert.equal(scope.tenantId, 'ten-1')
    assert.equal(scope.entry, 'job')
    assert.deepEqual(scope.admitted, { kind: 'serve' })
  })

  test('a suspended tenant is refused for a job that accepts only serve', ({ assert }) => {
    assert.throws(
      () => admitTenantScope({ tenant: tenantAt('suspended'), entry: 'job', accepts: ['serve'] }),
      /the tenant is suspended and the refusal is permanent/
    )
  })

  test('the refusal carries the permanence and the reason as fields', ({ assert }) => {
    try {
      admitTenantScope({ tenant: tenantAt('provisioning'), entry: 'job', accepts: ['serve'] })
      assert.fail('a provisioning tenant must be refused when only serve is accepted')
    } catch (error) {
      assert.instanceOf(error, TenantLifecycleRefusedException)
      const refusal = error as TenantLifecycleRefusedException
      // A transport must not have to parse a message or re-classify a tenant it no longer holds.
      assert.equal(refusal.permanence, 'retryable')
      assert.equal(refusal.reason, 'provisioning')
      assert.equal(refusal.entry, 'job')
      assert.equal(refusal.tenantId, 'ten-1')
    }
  })

  test('a HEALTHY tenant refused by a narrow door says it is serving, not that it is corrupt', ({
    assert,
  }) => {
    // FINDING 18 OF THE ROUND OF 2026-11-04, and the mint's own comment asserted this case was
    // unreachable. It argued that `serve` belongs to every set admitting anything, so only an empty
    // set could refuse a serving tenant, and LIF-03 made an empty set unconstructible. LIF-03 made
    // the set a NON-EMPTY TUPLE, which is a different thing: `['suspended']` is non-empty, legal and
    // refuses a healthy tenant.
    //
    // The branch then fabricated `reason: 'unrecognised-status'`, which is the one member this
    // vocabulary reserves for corrupt or version-skewed data, over an ACTIVE tenant. So a job was
    // dead-lettered with an alert, HTTP answered 403 and a command exited 3, and an operator paged by
    // it went looking at a tenant row that was perfectly fine while the defect sat in the call site's
    // `accepts`.
    try {
      admitTenantScope({ tenant: tenantAt('active'), entry: 'job', accepts: ['suspended'] })
      assert.fail('a door that does not accept serve must refuse a serving tenant')
    } catch (error) {
      assert.instanceOf(error, TenantLifecycleRefusedException)
      const refusal = error as TenantLifecycleRefusedException
      // THE REASON IS THE TRUTH AND NOT A DIAGNOSIS. `serve` is what the tenant is, and the event
      // beside this refusal carries the declared set, so the two name the state and the door.
      assert.equal(refusal.reason, 'serve')
      assert.notEqual(
        refusal.reason,
        'unrecognised-status',
        'a healthy tenant must never be reported with the corrupt-data reason'
      )
      // And permanence stays permanent, which was never the defect: retrying cannot help, because the
      // tenant is healthy and the door is narrow, so what has to change is the call site.
      assert.equal(refusal.permanence, 'permanent')
      assert.equal(refusal.entry, 'job')
    }
  })

  test('and a tenant whose status really is unrecognised still says so', ({ assert }) => {
    // The anti-inert half, and it is the one that keeps the repair from hiding the real thing: the
    // corrupt-data reason has to survive for the case it was written for, otherwise finding 18's fix
    // would have deleted a diagnostic instead of correcting one.
    try {
      admitTenantScope({ tenant: tenantAt('wat'), entry: 'job', accepts: ['serve'] })
      assert.fail('a status nothing recognises must be refused')
    } catch (error) {
      assert.equal(
        (error as TenantLifecycleRefusedException).reason,
        'unrecognised-status',
        'the reason reserved for corrupt data still reaches the case it is for'
      )
    }
  })

  test('a declared set admits the state it names', ({ assert }) => {
    const scope = admitTenantScope({
      tenant: tenantAt('suspended'),
      entry: 'command',
      accepts: OPERATIONAL_ADMITS,
    })
    assert.deepEqual(scope.admitted, {
      kind: 'refuse',
      permanence: 'permanent',
      reason: 'suspended',
    })
  })

  test('soft deletion outranks the status column', ({ assert }) => {
    // The frozen floor refused a soft-deleted tenant whatever its status said, and a status-only
    // classifier would stop refusing a soft-deleted-but-active one. This is that ordering, observed.
    try {
      admitTenantScope({ tenant: tenantAt('active', true), entry: 'job', accepts: ['serve'] })
      assert.fail('a soft-deleted tenant must be refused even while its status reads active')
    } catch (error) {
      assert.equal((error as TenantLifecycleRefusedException).reason, 'soft-deleted')
    }
  })

  test('the HTTP floor set admits exactly the retryable half plus serve', ({ assert }) => {
    // What `request.tenant()` served before LIF-02: it refused the permanent half before the
    // authorizer and served the retryable half so the guard middleware could gate it later. A
    // regression here is a tenant that starts or stops being served on the HTTP path.
    const admitted = ['serve', ...TENANT_REFUSAL_REASONS].filter((reason) =>
      HTTP_FLOOR_ADMITS.includes(reason as (typeof HTTP_FLOOR_ADMITS)[number])
    )
    assert.deepEqual(admitted, ['serve', 'provisioning', 'failed', 'unrecognised-status'])
  })
})

test.group('LIF-04 the refusal is observable', (group) => {
  group.each.setup(() => {
    __resetIsthmusCounters()
    __setIsthmusDispatcherForTests(async () => {})
    return () => __setIsthmusDispatcherForTests(undefined)
  })

  test('a refusal records on the registered guard counter', ({ assert }) => {
    const before = refusals()
    try {
      admitTenantScope({ tenant: tenantAt('suspended'), entry: 'job', accepts: ['serve'] })
    } catch {
      // The throw is LIF-02's; what this spec is about is that it was not silent.
    }
    const after = refusals()
    assert.equal(
      after - before,
      1,
      'a refusal that records nothing turns a data-corruption bug into a job that quietly does nothing'
    )
  })

  test('an admission records nothing', ({ assert }) => {
    const before = refusals()
    admitTenantScope({ tenant: tenantAt('active'), entry: 'job', accepts: ['serve'] })
    const after = refusals()
    assert.equal(after - before, 0, 'the event is a refusal signal and must not fire on admission')
  })

  test('the emission happens before the throw, so a catching caller cannot suppress it', ({
    assert,
  }) => {
    const before = refusals()
    try {
      admitTenantScope({ tenant: tenantAt('suspended'), entry: 'command', accepts: ['serve'] })
    } catch {
      // Exactly what a transport does. The counter is read INSIDE the catch on purpose: if the
      // emission sat after the throw it would never run, and the guard would be decoration.
      assert.equal(refusals(), before + 1)
      return
    }
    assert.fail('the tenant must have been refused')
  })

  test('the job transport map answers both permanences', ({ assert }) => {
    // The map is `job_refusal.ts`'s and the runner in `tenant_job.ts` is now its caller, which is
    // what LIF-01's own docblock said it was waiting for. A permanent refusal must not go back to
    // the queue: a suspended tenant will still be suspended on the next attempt.
    assert.deepEqual(JOB_REFUSAL.permanent, { disposal: 'dead-letter', alert: true })
    assert.deepEqual(JOB_REFUSAL.retryable, { disposal: 'retry', alert: false })
  })
})

test.group('LIF-02 an old contract is refused rather than warned about', () => {
  test('a driver declaring v2 is refused at registration', ({ assert }) => {
    // The claim this spec exists for was written into `registry.ts` and MEASURED FALSE first: the
    // base `assertContractCompat` only WARNS for an older declared version, so the refusal had to
    // be added. v3 changed four parameters and added no member, so a presence check cannot see it
    // and a v2 driver would read `scope.id` as `undefined` and build a connection name from it.
    const registry = new IsolationDriverRegistry()
    assert.throws(
      () => registry.register(driverAt(2)),
      /declares isolation contract v2 and this core requires v5/
    )
  })

  test('an unversioned driver is refused by the same comparison', ({ assert }) => {
    const registry = new IsolationDriverRegistry()
    assert.throws(() => registry.register(driverAt(undefined)), /requires v5/)
  })

  test('a driver declaring v3 is refused, which is ISO-05 moving the floor', ({ assert }) => {
    // This case did not exist before ISO-05 and it is the one that shows the bump is real rather
    // than cosmetic. A v3 driver answers every method the running core calls and still has no
    // `protection`, so it would register and then derive an EMPTY protected set at boot: the probe
    // would run over nothing, the boot would report protected, and the relations that needed a
    // policy would never have entered the subject. That is the vacuous-assertion shape this whole
    // cluster is an instance of, which is why the required member is a refusal and not a warning.
    const registry = new IsolationDriverRegistry()
    assert.throws(() => registry.register(driverAt(3)), /requires v5/)
  })

  test('a driver declaring v4 is refused, which is ISO-06 moving the floor again', ({ assert }) => {
    // The same shape as the v3 case one bump later, and the reason is the same one stated about a
    // different member. A v4 driver answers every method the running core calls and declares
    // `protection`, and it still has no `catalog`, so sol would have no way to know whether its
    // engine can be questioned about a row policy at all. Under the condition ISO-06 replaced, that
    // question was answered by comparing the driver's NAME at a call site, and for a `schema-pg`
    // host the probe never ran.
    const registry = new IsolationDriverRegistry()
    assert.throws(() => registry.register(driverAt(4)), /requires v5/)
  })

  test('a v5 driver registers', ({ assert }) => {
    const registry = new IsolationDriverRegistry()
    assert.doesNotThrow(() => registry.register(driverAt(5)))
    assert.isTrue(registry.has(ISOLATION_DRIVER_NAME))
  })
})
