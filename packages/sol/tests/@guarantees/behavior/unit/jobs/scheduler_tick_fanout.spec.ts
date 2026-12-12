import { test } from '@japa/runner'
import TenantSchedulerService from '../../../../../src/jobs/unpublished/tenant_scheduler_service.js'
import PluginBootException from '../../../../../src/plugin/plugin_boot_exception.js'
import SchedulerTickException from '../../../../../src/plugin/scheduler_tick_exception.js'
import { scheduleName } from '../../../../../src/sdk/brands.js'
import { MockTenantRepository } from '../../../../../src/testing/mock_repository.js'
import { buildTestTenant } from '../../../../../src/testing/builders.js'
import type { TenantSchedule } from '../../../../../src/plugin/schedule.js'
import type { TenantJobOptions, TenantQueue } from '../../../../../src/contracts/queue.js'
import type { TenantRepositoryContract } from '../../../../../src/types/contracts.js'

/**
 * What the tenant scheduler DOES when a tick fires, which nothing in this repository had ever run.
 *
 * ## WHY IT IS A `behavior` SPEC AND NOT AN `isolation` ONE
 *
 * The guarantee is picked by what the spec HOLDS and not by the directory the subject lives in.
 * Nothing here is about a tenant reading another tenant's rows: the fan-out is handed a repository
 * and a queue through its own seams and never opens a connection, so there is no boundary to cross.
 * What it holds is a runner's contract, which is `behavior`: an unregistered name is a no-op rather
 * than a zero, one tenant's failure does not starve the rest, the dedup id is a deterministic
 * function of three inputs, and a schedule the host declared wrong aborts the boot instead of never
 * firing.
 *
 * ## THE SEAMS ARE THE SUBJECT'S OWN AND THAT IS WHY THIS NEEDS NO APP AT ALL
 *
 * `tenant_scheduler_service.ts` has six protected seams and zero static `@adonisjs/*` value imports;
 * its `lazyLogger` ends in `.catch(() => null)` and every call site reads through `?.`, so the module
 * is importable AND callable in a process that booted nothing. Its own `resolveQueue` docblock says
 * in writing that the claim "a unit test can subclass and assert arming" was an R4 shape because
 * nothing under `tests/` did it, "left for the wave that gives the scheduler a case rather than
 * deleted on the way past". This is that case, so the claim is now true and the subclass below is
 * the thing the seams were cut for.
 *
 * ## THE ONE PLACE A REAL SEAM IS LEFT ALONE, ON PURPOSE
 *
 * `start()`'s fail-closed group runs the REAL `armSchedule`, which reaches `@adonisjs/queue`'s
 * schedule builder and fails for a real reason in a tier with no queue backend. That is the same
 * asymmetry `commands/create_tenant.spec.ts` argues for: the arm that aborts a deploy is the arm
 * that must be watched with no help, because a spec that stubbed the failure everywhere would have
 * been green against an arm that never failed closed at all.
 */

/** One recorded dispatch, which is everything the fan-out hands the queue. */
interface RecordedDispatch {
  readonly tenantId: string
  readonly job: string
  readonly payload: Record<string, unknown>
  readonly opts: TenantJobOptions | undefined
}

/**
 * A queue that records what reached it and refuses the tenants it was told to refuse.
 *
 * `attempted` is kept BESIDE `recorded` and the difference is the whole point of the fail-open case:
 * a catch that moved out of the per-tenant callback leaves `each` aborted, so the tenants after the
 * refused one are never even attempted, and a spec that only counted successes could not tell that
 * from a queue that happened to refuse two.
 *
 * It implements one member of `TenantQueue` and is cast at the seam. The contract has eleven and the
 * fan-out reads `dispatch` alone, so writing the other ten here would be a second spelling of
 * `contracts/queue.ts` with no reader, which is the shape this package removes rather than adds.
 */
class RecordingQueue {
  readonly attempted: string[] = []
  readonly recorded: RecordedDispatch[] = []
  readonly #refuse: ReadonlySet<string>

  constructor(refuse: readonly string[] = []) {
    this.#refuse = new Set(refuse)
  }

  async dispatch(
    tenantId: string,
    job: string,
    payload: Record<string, unknown>,
    opts?: TenantJobOptions
  ): Promise<void> {
    this.attempted.push(tenantId)
    if (this.#refuse.has(tenantId)) throw new Error(`the queue refused ${tenantId}`)
    this.recorded.push({ tenantId, job, payload, opts })
  }

  asContract(): TenantQueue {
    return this as unknown as TenantQueue
  }
}

/** What one case declares about the world the scheduler runs in. */
interface SchedulerSeams {
  readonly repo?: TenantRepositoryContract
  readonly repoError?: Error
  readonly queue?: RecordingQueue
  readonly nowMs?: number
  readonly jitterMs?: number
}

/**
 * The scheduler with its six seams answered by the case.
 *
 * An unanswered seam THROWS a sentence rather than returning an empty double, which is what makes
 * the unregistered-schedule case worth anything: `found: false` has to be decided before either
 * resolution happens, so a case that declares no repository and no queue is one where reaching
 * either of them is a visible failure instead of a silent zero.
 */
class SeamedScheduler extends TenantSchedulerService {
  readonly armed: TenantSchedule[] = []
  readonly #seams: SchedulerSeams

  constructor(seams: SchedulerSeams = {}) {
    super()
    this.#seams = seams
  }

  protected override async resolveRepo(): Promise<TenantRepositoryContract> {
    if (this.#seams.repoError !== undefined) throw this.#seams.repoError
    if (this.#seams.repo === undefined) {
      throw new Error('resolveRepo was reached and this case declared no repository')
    }
    return this.#seams.repo
  }

  protected override async resolveQueue(): Promise<TenantQueue> {
    if (this.#seams.queue === undefined) {
      throw new Error('resolveQueue was reached and this case declared no queue')
    }
    return this.#seams.queue.asContract()
  }

  protected override now(): number {
    return this.#seams.nowMs ?? 0
  }

  protected override jitterDelay(): number {
    return this.#seams.jitterMs ?? 0
  }

  protected override async armSchedule(entry: TenantSchedule): Promise<void> {
    this.armed.push(entry)
  }
}

/** The two protected pure functions, reachable from a case without being published. */
class ExposedScheduler extends TenantSchedulerService {
  readonly #nowMs: number

  constructor(nowMs: number) {
    super()
    this.#nowMs = nowMs
  }

  protected override now(): number {
    return this.#nowMs
  }

  jitterFor(maxMs: number): number {
    return this.jitterDelay(maxMs)
  }

  bucketFor(entry: TenantSchedule): number {
    return this.periodBucket(entry)
  }
}

/**
 * A schedule, with the two mutually exclusive cadence fields left to the caller.
 *
 * `name` is taken as a plain string and minted here, which is `name` being OMITTED from the
 * overrides rather than widened: `TenantSchedule.name` is a branded `ScheduleName` and a helper that
 * accepted both spellings for one key would need a cast at every call instead of one here. The cast
 * on the way out is for the cadence pair, which the interface declares as two optional fields and
 * which `register` is the thing that refuses.
 */
function schedule(
  overrides: { name: string } & Omit<Partial<TenantSchedule>, 'name'>
): TenantSchedule {
  const { name, ...rest } = overrides
  return {
    kind: 'schedule',
    name: scheduleName(name),
    job: 'app.Digest',
    ...rest,
  } as TenantSchedule
}

const THREE_TENANTS = ['ten-a', 'ten-b', 'ten-c']

function activeRepo(ids: readonly string[] = THREE_TENANTS): MockTenantRepository {
  return new MockTenantRepository(ids.map((id) => buildTestTenant({ id, status: 'active' })))
}

test.group('the scheduler tick over an unregistered schedule', () => {
  test('an absent schedule answers found:false and is NOT a fan-out of zero tenants', async ({
    assert,
  }) => {
    // THE R6 CASE, SAID IN ONE ASSERTION. `dispatched: 0` is what a tick over a registered schedule
    // with no active tenants answers, and it is a real measurement; `found: false` says the question
    // was never asked. Folding the second into the first is the absence-as-value shape this package
    // exists to remove, so the whole record is compared rather than its counters.
    const service = new SeamedScheduler()

    const result = await service.runTick('never-registered')

    assert.deepEqual(result, {
      schedule: 'never-registered',
      dispatched: 0,
      failed: 0,
      found: false,
    })
  })

  test('and it decides that before resolving either seam, so a missing registration costs nothing', async ({
    assert,
  }) => {
    // The seams of this instance throw by construction, which is what makes the previous case an
    // assertion about ORDER as well as about the record: a tick that fell through to the resolution
    // would reach a sentence naming the seam it touched instead of answering.
    const service = new SeamedScheduler()

    await service.runTick('never-registered')

    // And the same instance proves the seams really do throw, so the case above is not green
    // because the doubles are permissive. The sentence arrives as the CAUSE rather than as the
    // message, because the resolution sits inside the fan-out's try and a seam that cannot be
    // resolved is an enumeration failure by construction.
    service.register(schedule({ name: 'armed-but-unserviceable', everyMs: 1000 }))
    const reached = await service.runTick('armed-but-unserviceable').then(
      () => undefined,
      (error: unknown) => error
    )
    assert.instanceOf(reached, SchedulerTickException)
    assert.match(
      String((reached as SchedulerTickException).cause),
      /declared no repository|declared no queue/
    )
  })
})

test.group('the scheduler tick fans one dispatch out per matching tenant', () => {
  test('every active tenant is dispatched to, with the schedule payload merged in', async ({
    assert,
  }) => {
    const queue = new RecordingQueue()
    const service = new SeamedScheduler({ repo: activeRepo(), queue })
    service.register(
      schedule({ name: 'digest', everyMs: 60_000, payload: { reason: 'scheduled' } })
    )

    const result = await service.runTick('digest')

    assert.deepEqual(result, { schedule: 'digest', dispatched: 3, failed: 0, found: true })
    assert.deepEqual(
      queue.recorded.map((d) => d.tenantId),
      THREE_TENANTS
    )
    assert.deepEqual(
      queue.recorded.map((d) => d.job),
      ['app.Digest', 'app.Digest', 'app.Digest']
    )
    // A COPY AND NOT THE SCHEDULE'S OWN OBJECT, which is what `{ ...schedule.payload }` buys: a job
    // handler that mutates its payload must not be able to rewrite what every later tenant gets.
    assert.deepEqual(queue.recorded[0]?.payload, { reason: 'scheduled' })
    assert.notStrictEqual(queue.recorded[0]?.payload, queue.recorded[1]?.payload)
  })

  test('the dedup id is a deterministic function of the schedule, the tenant and the period', async ({
    assert,
  }) => {
    // The id is what makes a RETRIED tick idempotent within one bucket, so it has to be a function
    // of the period and not of the instant. With the clock pinned the whole string is predictable,
    // which is the only form of this assertion that can see a bucket replaced by a timestamp.
    const queue = new RecordingQueue()
    const service = new SeamedScheduler({
      repo: activeRepo(),
      queue,
      nowMs: 1_000_000,
      jitterMs: 0,
    })
    service.register(schedule({ name: 'digest', everyMs: 60_000, jitterMs: 5_000 }))

    await service.runTick('digest')

    assert.deepEqual(
      queue.recorded.map((d) => d.opts?.jobId),
      ['digest:ten-a:16', 'digest:ten-b:16', 'digest:ten-c:16']
    )
    // The jitter is a seam precisely so this is a number and not a range.
    assert.deepEqual(
      queue.recorded.map((d) => d.opts?.delay),
      [0, 0, 0]
    )
  })

  test('the default status filter reaches ACTIVE tenants and nothing else', async ({ assert }) => {
    const queue = new RecordingQueue()
    const repo = new MockTenantRepository([
      buildTestTenant({ id: 'ten-active', status: 'active' }),
      buildTestTenant({ id: 'ten-suspended', status: 'suspended' }),
      buildTestTenant({ id: 'ten-provisioning', status: 'provisioning' }),
    ])
    const service = new SeamedScheduler({ repo, queue })
    service.register(schedule({ name: 'digest', everyMs: 60_000 }))

    const result = await service.runTick('digest')

    assert.equal(result.dispatched, 1)
    assert.deepEqual(queue.attempted, ['ten-active'])
  })

  test('and a schedule that declares a wider set reaches exactly the states it names', async ({
    assert,
  }) => {
    const queue = new RecordingQueue()
    const repo = new MockTenantRepository([
      buildTestTenant({ id: 'ten-active', status: 'active' }),
      buildTestTenant({ id: 'ten-suspended', status: 'suspended' }),
      buildTestTenant({ id: 'ten-provisioning', status: 'provisioning' }),
    ])
    const service = new SeamedScheduler({ repo, queue })
    service.register(
      schedule({ name: 'sweep', everyMs: 60_000, statuses: ['active', 'provisioning'] })
    )

    await service.runTick('sweep')

    assert.deepEqual(queue.attempted, ['ten-active', 'ten-provisioning'])
  })
})

test.group(
  'the scheduler tick is fail-open per tenant and fail-closed over the enumeration',
  () => {
    test('one tenant whose dispatch throws does not starve the tenants after it', async ({
      assert,
    }) => {
      // THE DEFECT THIS HOLDS AGAINST IS THE CATCH MOVING OUT OF THE CALLBACK, which the subject's own
      // comment names: `TenantRepositoryContract.each` aborts its cursor on a thrown callback, so a
      // catch one level out turns one bad tenant into every later tenant being skipped. The counters
      // alone cannot see that, because `{ dispatched: 1, failed: 1 }` and an aborted cursor look the
      // same from outside. What distinguishes them is that the THIRD tenant was attempted at all.
      const queue = new RecordingQueue(['ten-b'])
      const service = new SeamedScheduler({ repo: activeRepo(), queue })
      service.register(schedule({ name: 'digest', everyMs: 60_000 }))

      const result = await service.runTick('digest')

      assert.deepEqual(result, { schedule: 'digest', dispatched: 2, failed: 1, found: true })
      assert.deepEqual(queue.attempted, THREE_TENANTS)
      assert.deepEqual(
        queue.recorded.map((d) => d.tenantId),
        ['ten-a', 'ten-c']
      )
    })

    test('the enumeration failing is the fail-CLOSED half and carries its cause', async ({
      assert,
    }) => {
      // The distinction the two postures rest on: a tenant's dispatch is recoverable and the tick is
      // worth finishing, while an enumeration that cannot run has dispatched nothing and must come
      // back to the worker. A refusal that lost the cause would leave an operator with the wrapper's
      // sentence and nothing to act on, which is the shape `install_tenant.ts` carries a whole
      // paragraph about.
      const cause = new Error('the backoffice plane is unreachable')
      const service = new SeamedScheduler({ repoError: cause, queue: new RecordingQueue() })
      service.register(schedule({ name: 'digest', everyMs: 60_000 }))

      try {
        await service.runTick('digest')
        assert.fail('an enumeration that throws must not be reported as a completed tick')
      } catch (error) {
        assert.instanceOf(error, SchedulerTickException)
        const tick = error as SchedulerTickException
        assert.equal(tick.schedule, 'digest')
        assert.strictEqual(tick.cause, cause)
      }
    })
  }
)

test.group('the scheduler refuses a schedule a host declared wrong', () => {
  test('a duplicate name aborts the boot rather than shadowing the first registration', ({
    assert,
  }) => {
    const service = new SeamedScheduler()
    service.register(schedule({ name: 'digest', everyMs: 1000 }))

    try {
      service.register(schedule({ name: 'digest', cron: '0 * * * *' }))
      assert.fail('a second schedule under a registered name must abort the boot')
    } catch (error) {
      assert.instanceOf(error, PluginBootException)
      assert.equal((error as PluginBootException).phase, 'schedules')
      assert.match((error as Error).message, /already registered/)
    }
    // And the FIRST registration is what survives, which is the half a shadowing bug would hide.
    assert.equal(service.get(scheduleName('digest'))?.everyMs, 1000)
  })

  test('neither cadence and both cadences are refused by the same comparison', ({ assert }) => {
    const service = new SeamedScheduler()

    // A schedule with neither would never fire, and one with both is ambiguous: the two states are
    // one predicate because `hasCron === hasEvery` is true of each, which is worth an assertion
    // from both sides since a rule written as "cron or everyMs" admits one of them.
    assert.throws(
      () => service.register(schedule({ name: 'neither' })),
      /must set exactly one of "cron" or "everyMs"/
    )
    assert.throws(
      () => service.register(schedule({ name: 'both', cron: '0 * * * *', everyMs: 1000 })),
      /must set exactly one of "cron" or "everyMs"/
    )
    // An empty cron string is not a cron, so it falls into the same refusal rather than arming a
    // schedule whose expression the backend would reject at run time.
    assert.throws(
      () => service.register(schedule({ name: 'empty-cron', cron: '' })),
      /must set exactly one of "cron" or "everyMs"/
    )
    assert.deepEqual(service.list(), [])
  })

  test('an interval below one millisecond or not a number at all is refused', ({ assert }) => {
    const service = new SeamedScheduler()

    assert.throws(
      () => service.register(schedule({ name: 'zero', everyMs: 0 })),
      /everyMs must be a finite integer >= 1/
    )
    assert.throws(
      () => service.register(schedule({ name: 'negative', everyMs: -1 })),
      /everyMs must be a finite integer >= 1/
    )
    assert.throws(
      () => service.register(schedule({ name: 'infinite', everyMs: Number.POSITIVE_INFINITY })),
      /everyMs must be a finite integer >= 1/
    )
    assert.throws(
      () => service.register(schedule({ name: 'nan', everyMs: Number.NaN })),
      /everyMs must be a finite integer >= 1/
    )
    assert.deepEqual(service.list(), [])
  })

  test('a well formed schedule registers and the map answers for it in both directions', ({
    assert,
  }) => {
    const service = new SeamedScheduler()
    const digest = schedule({ name: 'digest', cron: '0 * * * *' })

    assert.strictEqual(service.register(digest), service)
    assert.isTrue(service.has(scheduleName('digest')))
    assert.strictEqual(service.get(scheduleName('digest')), digest)
    assert.deepEqual(service.list(), [scheduleName('digest')])
    assert.isUndefined(service.get(scheduleName('absent')))
    assert.isFalse(service.has(scheduleName('absent')))
    assert.isTrue(service.unregister(scheduleName('digest')))
    assert.isFalse(service.unregister(scheduleName('digest')))
    assert.deepEqual(service.list(), [])
  })
})

test.group('arming is what a deploy is gated on', () => {
  test('start arms every registered schedule and nothing when none is registered', async ({
    assert,
  }) => {
    const empty = new SeamedScheduler()
    await empty.start()
    assert.deepEqual(empty.armed, [])

    const service = new SeamedScheduler()
    service.register(schedule({ name: 'digest', everyMs: 1000 }))
    service.register(schedule({ name: 'sweep', cron: '0 * * * *' }))

    await service.start()

    assert.deepEqual(
      service.armed.map((s) => String(s.name)),
      ['digest', 'sweep']
    )
  })

  test('an arm that fails ABORTS the boot by default, naming the schedule', async ({ assert }) => {
    // The REAL `armSchedule` runs here. There is no queue backend in this tier, so it fails for the
    // reason a misconfigured deploy fails, and that is deliberate: a double that threw on command
    // would have been green against an arm that never failed closed at all.
    const service = new TenantSchedulerService()
    service.register(schedule({ name: 'digest', everyMs: 1000 }))

    try {
      await service.start()
      assert.fail('a schedule that cannot be armed must abort the deploy rather than never firing')
    } catch (error) {
      assert.instanceOf(error, PluginBootException)
      assert.equal((error as PluginBootException).phase, 'schedules')
      assert.match((error as Error).message, /Failed to arm tenant schedule "digest"/)
    }
  })

  test('and the web process is told to keep booting instead', async ({ assert }) => {
    // `failClosed: false` is what the provider passes in the `web` process, on the argument that the
    // schedule row lives in the shared backend and the worker's fail-closed arm is the real gate, so
    // a queue-backend blip must not take the API down for requests that never touch a queue. What is
    // asserted is exactly that: the call resolves. See this spec's report for what the loop does to
    // the schedules AFTER the failing one, which is not asserted here because it is not what the
    // posture promises.
    const service = new TenantSchedulerService()
    service.register(schedule({ name: 'digest', everyMs: 1000 }))

    await service.start({ failClosed: false })
    assert.isTrue(true, 'start resolved rather than throwing')
  })
})

test.group('the period bucket and the jitter are the two pure seams', () => {
  test('an interval schedule buckets by its own cadence and a cron schedule by one minute', ({
    assert,
  }) => {
    const service = new ExposedScheduler(1_000_000)

    assert.equal(service.bucketFor(schedule({ name: 'every-10s', everyMs: 10_000 })), 100)
    assert.equal(service.bucketFor(schedule({ name: 'hourly', cron: '0 * * * *' })), 16)
    // A cadence of zero cannot divide, so it falls back to the cron bucket rather than producing
    // `Infinity` as a job-id component. `register` refuses such a schedule, which is why this is
    // asserted on the function and not through a tick.
    assert.equal(service.bucketFor(schedule({ name: 'zero', everyMs: 0 })), 16)
  })

  test('the jitter is zero for a non-positive bound and inside the bound otherwise', ({
    assert,
  }) => {
    const service = new ExposedScheduler(0)

    assert.equal(service.jitterFor(0), 0)
    assert.equal(service.jitterFor(-5), 0)
    for (let i = 0; i < 50; i++) {
      const delay = service.jitterFor(1000)
      assert.isAtLeast(delay, 0)
      assert.isBelow(delay, 1000, 'the bound is exclusive, so a delay never equals it')
      assert.equal(delay, Math.floor(delay))
    }
  })
})
