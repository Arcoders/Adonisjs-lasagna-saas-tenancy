import { test } from '@japa/runner'
import app, { setApp } from '@adonisjs/core/services/app'
import type { ApplicationService } from '@adonisjs/core/types'
import type { Kernel } from '@adonisjs/core/ace'
import InstallTenant from '../../../../../src/jobs/install_tenant.js'
import UninstallTenant from '../../../../../src/jobs/uninstall_tenant.js'
import TenantSchedulerTickJob from '../../../../../src/jobs/unpublished/tenant_scheduler_tick_job.js'
import TenantSchedulerService from '../../../../../src/jobs/unpublished/tenant_scheduler_service.js'
import HookRegistry from '../../../../../src/sdk/hook_registry.js'
import TenantLifecycleRefusedException from '../../../../../src/exceptions/tenant_lifecycle_refused_exception.js'
import { TENANT_REPOSITORY } from '../../../../../src/types/contracts.js'
import { MockTenantRepository } from '../../../../../src/testing/mock_repository.js'
import { buildTestTenant } from '../../../../../src/testing/builders.js'
import { scheduleName } from '../../../../../src/sdk/brands.js'
import { SCHEDULER_TICK_JOB_NAME } from '../../../../../src/jobs/unpublished/plugin_keys.js'
import { __setIsthmusDispatcherForTests } from '../../../../../src/isthmus/audit.js'
import { disposeAceKernels, makeAceKernel } from '../../../../helpers/ace_harness.js'
import type { TenantSchedule } from '../../../../../src/plugin/schedule.js'

/**
 * What the three queue jobs that are NOT `TenantJob` subclasses do when a worker runs them, which
 * nothing in this repository had ever done: `install_tenant.ts`, `uninstall_tenant.ts` and
 * `tenant_scheduler_tick_job.ts` had no case over `execute()` or `failed()` at all.
 *
 * ## WHY IT IS `behavior` AND NOT `isolation`
 *
 * The guarantee is what the spec HOLDS. Nothing here reads a tenant's rows: each job is either
 * stopped at its lifecycle door or let through it, and the only observable is which gate answered.
 * That is a runner's contract. `isolation` is about a boundary between tenants, while the door these
 * jobs declare is about ONE tenant's state, which is LIF-02's subject, and the existing
 * `behavior_lifecycle_door.spec.ts` already sits under `behavior` for that reason.
 *
 * ## WHAT THIS IS THE COMPLEMENT OF, SAID SO IT CANNOT BE READ AS A DUPLICATE
 *
 * `tests/@architecture/contracts/scope_admission_declared.spec.ts` reads the SOURCE TEXT of these
 * two modules and pins the `accepts` sets they DECLARE. `behavior_lifecycle_door.spec.ts` drives the
 * classifier and `JOB_REFUSAL` as data. So the declaration is held and the map is held, and nothing
 * held that a RUNNER routes through either. Every title here says what the runner does, never what
 * the file declares, and the pair at the top is the one assertion neither of the other two can make:
 * the same tenant, from the same repository, refused by one job and admitted by the other.
 *
 * ## THE KEY THAT MAKES THIS A UNIT TIER AT ALL, WHICH IS WRITTEN NOWHERE ELSE HERE
 *
 * `Job`'s constructor takes no arguments and `payload` is a getter over a private field, so
 * `new InstallTenant().execute()` dies reading `this.payload`. The base publishes
 * `$hydrate(payload, context, signal?)`, which is what the worker calls after instantiation, so a
 * spec can hydrate an instance and call the real `execute()`. With a booted ace kernel for the three
 * container reads there is no queue, no Redis and no PostgreSQL in this file.
 *
 * ## THE LOGGER IS A BINDING LIKE THE OTHER THREE, and it was the obstacle until 2026-12-23
 *
 * All three `execute()` bodies open with `await jobLogger()`, whose whole content used to be
 * `await import('@adonisjs/core/services/logger')`. An ES module that throws while evaluating keeps
 * throwing for the life of the process, so a spec that touched it with no application made these
 * three jobs unreachable in a full suite and reachable alone. `jobLogger` asks the container now, so
 * each case binds the capture beside the repository and the hooks, and `job_logger.spec.ts` holds
 * the states that import had.
 *
 * ## ONE LINE OF THE OLD ARRANGEMENT STAYS, AND IT IS FOR OTHER FILES
 *
 * Other modules still import that service, and what it answers is fixed for the process by whoever
 * imports it first. `HookRegistry.#logAfterFailure` falls back to `console.error` when the logger is
 * nullish, and `lifecycle_hook_bound.spec.ts`'s three F26 cases read that fallback, so a booted kernel
 * here must not be the first importer: it would leave a working logger behind and take those three
 * down. The warm-up below imports it against an application that never boots, which leaves it
 * `undefined`. Japa imports every spec file before it runs any test, so this lands first.
 */

/** One line a job asked the logger to write, in the order pino takes its arguments. */
interface LoggedLine {
  readonly level: 'trace' | 'debug' | 'info' | 'warn' | 'error' | 'fatal'
  readonly fields: Record<string, unknown>
  readonly message: string
}

const lines: LoggedLine[] = []

/**
 * Normalise the two shapes a pino call takes.
 *
 * `logger.warn('text')` and `logger.error({ ...fields }, 'text')` are both legal and this corpus
 * uses both: the jobs here use the second and `observability/unpublished/lazy_logger.ts` uses the
 * first. A recorder that assumed one shape would file a message as a field and make every assertion
 * below read `undefined`.
 */
function record(
  level: LoggedLine['level'],
  fields: Record<string, unknown> | string,
  message?: string
): void {
  if (typeof fields === 'string') {
    lines.push({ level, fields: {}, message: fields })
    return
  }
  lines.push({ level, fields, message: message ?? '' })
}

/**
 * The logger the jobs write into while a case is running. It records and never throws.
 *
 * `child` answers itself because `TenantLogContext.getLogger` wraps whatever it is given, and a
 * child that was a new empty object would drop the lines a job wrote inside a bound scope.
 */
const capture = {
  trace: (f: Record<string, unknown> | string, m?: string) => record('trace', f, m),
  debug: (f: Record<string, unknown> | string, m?: string) => record('debug', f, m),
  info: (f: Record<string, unknown> | string, m?: string) => record('info', f, m),
  warn: (f: Record<string, unknown> | string, m?: string) => record('warn', f, m),
  error: (f: Record<string, unknown> | string, m?: string) => record('error', f, m),
  fatal: (f: Record<string, unknown> | string, m?: string) => record('fatal', f, m),
  child: () => capture,
}

const appBeforeWarmUp = app as ApplicationService | undefined
setApp({ booted: async () => {} } as unknown as ApplicationService)
const loggerService = await import('@adonisjs/core/services/logger')
setApp(appBeforeWarmUp as ApplicationService)

/** What a spec binds for one case: the repository the job resolves and the hooks it runs. */
interface JobWorld {
  readonly repo: MockTenantRepository
  readonly hooks: HookRegistry
  readonly scheduler?: TenantSchedulerService
}

async function bootFor(world: JobWorld): Promise<Kernel> {
  return makeAceKernel({
    bind: (kernel) => {
      kernel.app.container.bindValue('logger', capture as never)
      kernel.app.container.bindValue(TENANT_REPOSITORY, world.repo)
      kernel.app.container.bindValue(HookRegistry, world.hooks)
      if (world.scheduler !== undefined) {
        kernel.app.container.bindValue(TenantSchedulerService, world.scheduler)
      }
    },
  })
}

/**
 * A hook registry that records which lifecycle hook ran, and optionally refuses.
 *
 * THE RECORDING IS THE WHOLE WITNESS AND THAT IS DELIBERATE. "Nothing happened" is true of a tenant
 * the door refused, of a tenant the repository could not find and of a hook that threw, so a case
 * asserting only that the job failed cannot say which gate answered. The counter says the control
 * flow reached PAST the door, and the sentinel says exactly how far.
 */
function recordingHooks(options: { refuseDestroyWith?: Error } = {}): {
  hooks: HookRegistry
  ran: string[]
} {
  const ran: string[] = []
  const hooks = new HookRegistry()
  hooks.before('provision', () => {
    ran.push('before:provision')
  })
  hooks.after('provision', () => {
    ran.push('after:provision')
  })
  hooks.before('destroy', () => {
    ran.push('before:destroy')
    if (options.refuseDestroyWith !== undefined) throw options.refuseDestroyWith
  })
  hooks.after('destroy', () => {
    ran.push('after:destroy')
  })
  return { hooks, ran }
}

/** A hydrated job, which is the one thing the queue's own types mark `@internal` and nothing says. */
function hydrate<TPayload, TJob extends { $hydrate(p: TPayload, c: never, s?: AbortSignal): void }>(
  job: TJob,
  payload: TPayload,
  jobName: string
): TJob {
  job.$hydrate(
    payload,
    {
      jobId: `spec:${jobName}`,
      name: jobName,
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

const logged = (text: string): boolean => lines.some((line) => line.message.includes(text))

const errorOf = async (run: Promise<unknown>): Promise<unknown> =>
  run.then(
    () => undefined,
    (error: unknown) => error
  )

/** Forget the previous case's lines, or a case could find one it did not write. */
function forgetLines(): void {
  lines.length = 0
}

/**
 * THE TENANT BOTH JOBS CAN FIND, which is what makes the pair below an assertion about the DOOR.
 *
 * `status: 'deleted'` with `deletedAt: null` classifies as `deleted-status`, and the two finders
 * differ: the install job calls `findByIdOrFail(id)` and the uninstall job calls
 * `findByIdOrFail(id, true)`. A SOFT-deleted tenant would therefore be invisible to the first finder
 * and the install job would fail with the repository's "not found" rather than at its door, which is
 * exactly the conflation this spec exists to avoid. With `deletedAt` left null both finders return
 * the row and the only thing that differs is the admission set.
 */
const doorTenantId = 'ten-at-the-door'
const doorTenant = () => buildTestTenant({ id: doorTenantId, status: 'deleted' })

test.group('the two provisioning jobs route through DIFFERENT lifecycle doors', (group) => {
  let appBeforeGroup: ApplicationService | undefined
  group.setup(() => {
    appBeforeGroup = app as ApplicationService | undefined
    // The refusal emits LIF-04's row before throwing; the dispatcher is replaced so the emission
    // reaches nothing real, which is what `behavior_lifecycle_door.spec.ts` does for the same reason.
    __setIsthmusDispatcherForTests(async () => {})
    return () => {
      __setIsthmusDispatcherForTests(undefined)
      setApp(appBeforeGroup as ApplicationService)
    }
  })
  group.each.setup(() => forgetLines())
  group.teardown(() => disposeAceKernels())

  test('the SAME tenant is refused by the install runner and admitted by the uninstall runner', async ({
    assert,
  }) => {
    // The two admission sets are shown to differ by DRIVING them, which is the one thing neither the
    // source-text contract spec nor the classifier spec can do. One repository, one row, two runners.
    const repo = new MockTenantRepository([doorTenant()])
    const sentinel = new Error('the destroy hook was reached')
    const { hooks, ran } = recordingHooks({ refuseDestroyWith: sentinel })
    await bootFor({ repo, hooks })

    const install = await errorOf(
      hydrate(new InstallTenant(), { tenantId: doorTenantId }, 'lasagna.InstallTenant').execute()
    )
    const uninstall = await errorOf(
      hydrate(
        new UninstallTenant(),
        { tenantId: doorTenantId },
        'lasagna.UninstallTenant'
      ).execute()
    )

    // The install was stopped BY THE DOOR, and the identity of the refusal is what says so: the
    // repository's own miss is a plain Error carrying "not found", and a hook refusal would have put
    // `before:provision` in `ran`.
    assert.instanceOf(install, TenantLifecycleRefusedException)
    // The uninstall got past its door and died in the hook, which is the furthest a tier with no
    // isolation driver can take it. `strictEqual` rather than an instance check, because any other
    // failure between the door and the hook would also be an Error.
    assert.strictEqual(uninstall, sentinel)
    assert.deepEqual(ran, ['before:destroy'])
  })

  test('the install runner names the state it refused and the permanence a transport needs', async ({
    assert,
  }) => {
    const repo = new MockTenantRepository([doorTenant()])
    const { hooks, ran } = recordingHooks()
    await bootFor({ repo, hooks })

    const refusal = (await errorOf(
      hydrate(new InstallTenant(), { tenantId: doorTenantId }, 'lasagna.InstallTenant').execute()
    )) as TenantLifecycleRefusedException

    assert.instanceOf(refusal, TenantLifecycleRefusedException)
    assert.equal(refusal.reason, 'deleted-status')
    assert.equal(refusal.permanence, 'permanent')
    assert.equal(refusal.entry, 'job')
    assert.equal(refusal.tenantId, doorTenantId)
    // NOTHING HAPPENED, AND THE RECORDING IS HOW THAT IS SEPARATED FROM A LATER FAILURE: the host's
    // hook never ran, and the one line the job writes before touching a driver was never written
    // either, so the refusal landed before any provisioning work at all.
    assert.deepEqual(ran, [])
    assert.isFalse(logged('Provisioning tenant schema'))
  })

  test('the install runner admits a tenant that IS in its declared set and reaches the host hook', async ({
    assert,
  }) => {
    // The refusal above would also be green against an install door that refused everything, which
    // is the shape this case removes. A `provisioning` tenant is in the declared set, so the runner
    // has to get as far as the host's `before:provision` hook, and the sentinel says it did.
    const sentinel = new Error('the provision hook was reached')
    const repo = new MockTenantRepository([
      buildTestTenant({ id: 'ten-admitted', status: 'provisioning' }),
    ])
    const ran: string[] = []
    const hooks = new HookRegistry()
    hooks.before('provision', () => {
      ran.push('before:provision')
      throw sentinel
    })
    await bootFor({ repo, hooks })

    const outcome = await errorOf(
      hydrate(new InstallTenant(), { tenantId: 'ten-admitted' }, 'lasagna.InstallTenant').execute()
    )

    assert.strictEqual(outcome, sentinel)
    assert.deepEqual(ran, ['before:provision'])
    assert.isTrue(logged('Provisioning tenant schema'))
  })

  test('the uninstall runner is admitted on a SUSPENDED tenant, which nothing else will serve', async ({
    assert,
  }) => {
    // LIF-03's case from the second direction. The pair above uses a `deleted` status; this one uses
    // `suspended`, which the install set also refuses, so two of the states the operational set
    // admits beyond `serve` are each driven rather than one standing in for the other. What is NOT
    // asserted is a refusal for this door, and the reason is measured rather than skipped:
    // `OPERATIONAL_ADMITS` names every member of the refusal vocabulary, so the only way to refuse
    // it is to narrow the declared set, which is a plant and not a case.
    const sentinel = new Error('the destroy hook was reached')
    const { hooks, ran } = recordingHooks({ refuseDestroyWith: sentinel })
    const repo = new MockTenantRepository([
      buildTestTenant({ id: 'ten-suspended', status: 'suspended' }),
    ])
    await bootFor({ repo, hooks })

    const outcome = await errorOf(
      hydrate(
        new UninstallTenant(),
        { tenantId: 'ten-suspended' },
        'lasagna.UninstallTenant'
      ).execute()
    )

    assert.strictEqual(outcome, sentinel)
    assert.deepEqual(ran, ['before:destroy'])
    assert.isTrue(logged('Uninstalling tenant schema'))
  })

  test('a tenant the repository cannot find fails as a MISS and not as a refusal', async ({
    assert,
  }) => {
    // The third gate, named so the two above cannot be read as covering it. "The job threw" is true
    // of a refused tenant, of an absent one and of a failing hook, and an operator reading a dead
    // letter needs to know which. A miss is not a `TenantLifecycleRefusedException`, so a transport
    // routing on that type does not dead-letter a tenant that simply has not been created yet.
    const { hooks, ran } = recordingHooks()
    await bootFor({ repo: new MockTenantRepository(), hooks })

    const outcome = await errorOf(
      hydrate(new InstallTenant(), { tenantId: 'ten-absent' }, 'lasagna.InstallTenant').execute()
    )

    assert.notInstanceOf(outcome, TenantLifecycleRefusedException)
    assert.match(String(outcome), /tenant "ten-absent" not found/)
    assert.deepEqual(ran, [])
  })
})

test.group('the failure arm of each job reports the tenant it was carrying', (group) => {
  let appBeforeGroup: ApplicationService | undefined
  group.setup(() => {
    appBeforeGroup = app as ApplicationService | undefined
    return () => setApp(appBeforeGroup as ApplicationService)
  })
  group.each.setup(() => forgetLines())
  group.teardown(() => disposeAceKernels())

  test('install reports the payload tenant and the error message, and does not throw', async ({
    assert,
  }) => {
    // `failed()` runs after the retries are exhausted and is the LAST thing a worker calls, so a
    // failure arm that threw would lose the diagnostic entirely. What makes this more than a "did
    // not throw" case is that the tenant id is read off the payload: an arm that logged a constant
    // would be just as quiet and just as useless.
    await bootFor({ repo: new MockTenantRepository(), hooks: new HookRegistry() })
    const job = hydrate(new InstallTenant(), { tenantId: 'ten-failed' }, 'lasagna.InstallTenant')

    await job.failed(new Error('the driver refused'))

    const line = lines.find((l) => l.message === 'Failed to install tenant')
    assert.isDefined(line, 'the failure arm wrote no line at all')
    assert.equal(line?.level, 'error')
    assert.deepEqual(line?.fields, { tenantId: 'ten-failed', error: 'the driver refused' })
  })

  test('uninstall reports the payload tenant and the error message, and does not throw', async ({
    assert,
  }) => {
    await bootFor({ repo: new MockTenantRepository(), hooks: new HookRegistry() })
    const job = hydrate(
      new UninstallTenant(),
      { tenantId: 'ten-failed-destroy' },
      'lasagna.UninstallTenant'
    )

    await job.failed(new Error('the schema drop refused'))

    const line = lines.find((l) => l.message === 'Failed to uninstall tenant')
    assert.isDefined(line, 'the failure arm wrote no line at all')
    assert.equal(line?.level, 'error')
    assert.deepEqual(line?.fields, {
      tenantId: 'ten-failed-destroy',
      error: 'the schema drop refused',
    })
  })
})

/** A scheduler whose fan-out is recorded, so the tick job's own routing is what is observed. */
class RecordedScheduler extends TenantSchedulerService {
  readonly ticked: string[] = []
  readonly #dispatchPerTick: number

  constructor(dispatchPerTick: number) {
    super()
    this.#dispatchPerTick = dispatchPerTick
  }

  override async runTick(name: string): Promise<{
    schedule: string
    dispatched: number
    failed: number
    found: boolean
  }> {
    this.ticked.push(name)
    if (!this.has(scheduleName(name))) {
      return { schedule: name, dispatched: 0, failed: 0, found: false }
    }
    return { schedule: name, dispatched: this.#dispatchPerTick, failed: 0, found: true }
  }
}

function tickSchedule(name: string): TenantSchedule {
  return {
    kind: 'schedule',
    name: scheduleName(name),
    job: 'app.Digest',
    everyMs: 60_000,
  } as TenantSchedule
}

test.group(
  'the global tick job hands its payload to the scheduler and reports only a real tick',
  (group) => {
    let appBeforeGroup: ApplicationService | undefined
    group.setup(() => {
      appBeforeGroup = app as ApplicationService | undefined
      return () => setApp(appBeforeGroup as ApplicationService)
    })
    group.each.setup(() => forgetLines())
    group.teardown(() => disposeAceKernels())

    test('a registered schedule is ticked and the counts are reported', async ({ assert }) => {
      const scheduler = new RecordedScheduler(4)
      scheduler.register(tickSchedule('digest'))
      await bootFor({ repo: new MockTenantRepository(), hooks: new HookRegistry(), scheduler })

      await hydrate(
        new TenantSchedulerTickJob(),
        { scheduleName: 'digest' },
        SCHEDULER_TICK_JOB_NAME
      ).execute()

      assert.deepEqual(scheduler.ticked, ['digest'])
      const line = lines.find((l) => l.message === 'Tenant scheduler tick dispatched')
      assert.isDefined(line, 'a real tick reported nothing')
      assert.deepEqual(line?.fields, { schedule: 'digest', dispatched: 4, failed: 0 })
    })

    test('an UNREGISTERED schedule is a silent no-op and reports no dispatch at all', async ({
      assert,
    }) => {
      // THE R6 CASE ONE LAYER UP. `found: false` and `dispatched: 0` are different answers, and this
      // runner is the only thing that reads the difference: without its early return it would write
      // "Tenant scheduler tick dispatched" with a zero for a schedule that does not exist, which is
      // an operator reading a fan-out that never happened. So the assertion is the ABSENCE of the
      // line, and the tick having been attempted is what stops that absence from being vacuous.
      const scheduler = new RecordedScheduler(0)
      await bootFor({ repo: new MockTenantRepository(), hooks: new HookRegistry(), scheduler })

      await hydrate(
        new TenantSchedulerTickJob(),
        { scheduleName: 'never-registered' },
        SCHEDULER_TICK_JOB_NAME
      ).execute()

      assert.deepEqual(scheduler.ticked, ['never-registered'])
      assert.isFalse(logged('Tenant scheduler tick dispatched'))
    })

    test('the tick failure arm names the schedule it was carrying', async ({ assert }) => {
      await bootFor({ repo: new MockTenantRepository(), hooks: new HookRegistry() })
      const job = hydrate(
        new TenantSchedulerTickJob(),
        { scheduleName: 'digest' },
        SCHEDULER_TICK_JOB_NAME
      )

      await job.failed(new Error('the enumeration refused'))

      const line = lines.find((l) => l.message === 'Tenant scheduler tick failed')
      assert.isDefined(line, 'the failure arm wrote no line at all')
      assert.deepEqual(line?.fields, { schedule: 'digest', error: 'the enumeration refused' })
    })
  }
)

test.group('and nothing here leaves a working logger behind for another file', (group) => {
  group.teardown(() => disposeAceKernels())

  test('the framework service is still undefined after a job ran under a booted kernel', async ({
    assert,
  }) => {
    // The one line of module state this file is responsible for. It is asserted after a job has run,
    // with a kernel booted and a logger bound, which is when a first import would have latched it.
    const before = app as ApplicationService | undefined
    try {
      await bootFor({ repo: new MockTenantRepository(), hooks: new HookRegistry() })
      await hydrate(new InstallTenant(), { tenantId: 't' }, 'lasagna.InstallTenant').failed(
        new Error('any')
      )
      assert.isTrue(logged('Failed to install tenant'), 'the job never reached its logger')
      assert.isUndefined(loggerService.default as unknown)
    } finally {
      setApp(before as ApplicationService)
    }
  })
})
