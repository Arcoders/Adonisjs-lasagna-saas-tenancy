import { test } from '@japa/runner'
import { createBreaker, type BreakerSeams } from '../../../../src/adapters/breaker_opossum.js'
import { CIRCUIT_STATES, type TenantBreaker } from '../../../../src/contracts/breaker.js'
import { breaker as publishedBreaker } from '../../../../src/observability/breaker.js'
import { setConfig } from '../../../../src/config.js'
import { __resetConfigForTests } from '../../../../src/testing/config_reset.js'
import type { MultitenancyConfig } from '../../../../src/types/config.js'
import {
  __resetActiveDriverCache,
  __setActiveDriverRegistryForTests,
} from '../../../../src/isolation/unpublished/active_driver_seam.js'
import type IsolationDriverRegistry from '../../../../src/isolation/registry.js'

/**
 * CTR-02'S BREAKER, WHICH HAD NO SPEC AT ALL BEFORE THIS FILE, AND THE SAFETY NET SECTION 5 ASKS FOR.
 *
 * `12-contracts.md` section 5 puts the breaker second and names its net in one sentence:
 * "`hardening/circuit_breaker*.spec.ts` and `satellite_db_down.spec.ts` must pass untouched".
 * MEASURED HERE BEFORE RELYING ON IT: neither file exists in this repository, and nothing under
 * `tests/` asserted anything about breaker behaviour. The two files that matched a search for
 * "circuit" matched a docblock and a `circuits: {}` literal inside a metrics-render case. So there
 * was nothing to pass untouched, and a 350-line service whose every path was unobserved was about to
 * be rewritten. This file is the net built in place of the one the document assumed, and it is
 * written against the CONTRACT rather than against the implementation, which is what lets it keep
 * its value when the library underneath changes again.
 *
 * WHY BOTH MODES ARE EXERCISED HERE AND WHY THAT NEEDED A SEAM. Section 4's `TenantBreaker` row says
 * that without the peer the protection survives on "the existing `markers`". Against the carried body
 * that was false: markers were only ever written by an opossum `'open'` event, so a host without the
 * library had a breaker that could not trip. The adapter now ships a degraded circuit that trips on
 * its own, and the cases below witness it. They reach it through the `loadLibrary` seam, because
 * `opossum` IS installed on this machine and a mode nobody can enter is a control nobody runs, which
 * is the reachability test `00-foundation.md` asks of every guard rather than only whether a spec
 * goes red when the code is deleted.
 *
 * WHAT THIS TIER CANNOT WITNESS, stated rather than left to be inferred. There is no integration or
 * fault-injection tier in this package: the runner selects `@guarantees/**\/unit` and
 * `@architecture/**` only, and `auditSuite` refuses a spec no run selects. So the probe here is
 * always a seam and never a real `SELECT 1` against a database that is actually down, which is what
 * `satellite_db_down.spec.ts` was. What is lost is the assertion that a real driver's connect error
 * is the error the breaker counts; what is kept is every transition, every count and every refusal
 * this contract promises, in both modes.
 */

/** A config whose breaker block the case controls. `setConfig` resolves the rest. */
function configWith(circuitBreaker: Record<string, number>): MultitenancyConfig {
  return {
    centralConnectionName: 'central_conn',
    centralSchemaName: 'central_schema',
    isolation: { driver: 'schema-pg' },
    circuitBreaker,
  } as unknown as MultitenancyConfig
}

/** A clock a case advances by hand, so a fast-fail window is crossed without sleeping. */
function fakeClock(start = 1_000_000) {
  let current = start
  return {
    now: () => current,
    advance(ms: number) {
      current += ms
    },
  }
}

/**
 * A probe whose outcome the case decides, recording how many times it was actually fired.
 *
 * The count is the assertion that matters for fast-fail: an open breaker must SKIP the probe, and
 * "it rejected" cannot tell a skipped probe from a failed one.
 */
function controllableProbe() {
  const state = { fires: 0, mode: 'fail' as 'fail' | 'ok' | 'hang' }
  return {
    state,
    build: () => async () => {
      state.fires++
      if (state.mode === 'ok') return
      if (state.mode === 'hang') await new Promise<never>(() => {})
      throw new Error('probe failed')
    },
  }
}

/** Seams that keep a case off Redis, off the logger and in whichever mode it asked for. */
function seamsFor(
  probe: () => () => Promise<void>,
  clock: { now: () => number },
  extra: Partial<BreakerSeams> = {}
): BreakerSeams {
  return {
    now: clock.now,
    buildProbe: probe,
    getRedis: async () => null,
    getLogger: async () => null,
    ...extra,
  }
}

/** Drive `run` and hand back the error it rejected with, or null when it resolved. */
async function runCatching(breaker: TenantBreaker, tenantId: string): Promise<unknown> {
  try {
    await breaker.run(tenantId)
    return null
  } catch (err) {
    return err
  }
}

test.group('CTR-02: the breaker contract, with the library underneath', (group) => {
  group.each.setup(() => {
    __resetConfigForTests()
    setConfig(configWith({ threshold: 50, volumeThreshold: 2, resetTimeout: 30_000 }))
    return () => __resetConfigForTests()
  })

  test('repeated probe failures trip the breaker and the next call fast-fails', async ({
    assert,
  }) => {
    const probe = controllableProbe()
    const clock = fakeClock()
    const breaker = createBreaker(seamsFor(probe.build, clock, { probeTimeoutMs: 50 }))

    // Two failures at a 50 per cent threshold and a volume of two is 100 per cent of the window.
    const first = await runCatching(breaker, 't1')
    const second = await runCatching(breaker, 't1')
    assert.isNotNull(first)
    assert.isNotNull(second)
    assert.isFalse(breaker.isOpenRejection(first), 'the first failure is the probe speaking')

    assert.isTrue(breaker.isOpen('t1'), 'the breaker is open after the threshold is crossed')

    const firesBefore = probe.state.fires
    const third = await runCatching(breaker, 't1')
    assert.isTrue(breaker.isOpenRejection(third), 'an open breaker rejects with its own code')
    assert.equal(probe.state.fires, firesBefore, 'and it SKIPS the probe rather than firing it')
  })

  test('a probe that succeeds leaves the breaker closed and counts the success', async ({
    assert,
  }) => {
    const probe = controllableProbe()
    probe.state.mode = 'ok'
    const clock = fakeClock()
    const breaker = createBreaker(seamsFor(probe.build, clock, { probeTimeoutMs: 50 }))

    await breaker.run('t1')
    assert.isFalse(breaker.isOpen('t1'))
    const metrics = breaker.getMetrics('t1')
    assert.equal(metrics?.state, 'CLOSED')
    assert.equal(metrics?.successes, 1)
    assert.equal(metrics?.tenantId, 't1')
  })

  test('reset closes an open breaker and clears its fast-fail marker', async ({ assert }) => {
    const probe = controllableProbe()
    const clock = fakeClock()
    const breaker = createBreaker(seamsFor(probe.build, clock, { probeTimeoutMs: 50 }))

    await runCatching(breaker, 't1')
    await runCatching(breaker, 't1')
    assert.isTrue(breaker.isOpen('t1'))

    breaker.reset('t1')
    assert.isFalse(breaker.isOpen('t1'), 'the doctor --fix path puts the tenant back in service')
  })

  test('destroy forgets the tenant entirely', async ({ assert }) => {
    const probe = controllableProbe()
    probe.state.mode = 'ok'
    const clock = fakeClock()
    const breaker = createBreaker(seamsFor(probe.build, clock, { probeTimeoutMs: 50 }))

    await breaker.run('t1')
    assert.isNotNull(breaker.getMetrics('t1'))

    await breaker.destroy('t1')
    assert.isNull(breaker.getMetrics('t1'), 'the uninstall job leaves nothing tracked')
  })

  test('an untracked tenant has no metrics and no state', ({ assert }) => {
    const probe = controllableProbe()
    const breaker = createBreaker(seamsFor(probe.build, fakeClock()))
    assert.isNull(breaker.getMetrics('never-seen'))
    assert.deepEqual(breaker.getAllMetrics(), {})
    assert.isFalse(breaker.isOpen('never-seen'))
  })
})

test.group('CTR-02: the breaker without its optional peer', (group) => {
  group.each.setup(() => {
    __resetConfigForTests()
    setConfig(configWith({ threshold: 50, volumeThreshold: 2, resetTimeout: 30_000 }))
    return () => __resetConfigForTests()
  })

  /** A breaker that cannot find the library, which is the state section 4's row describes. */
  function degraded(
    probe: { build: () => () => Promise<void> },
    clock: { now: () => number },
    extra: Partial<BreakerSeams> = {}
  ): TenantBreaker {
    return createBreaker(
      seamsFor(probe.build, clock, {
        loadLibrary: async () => null,
        probeTimeoutMs: 50,
        ...extra,
      })
    )
  }

  test('THE DEGRADED CIRCUIT TRIPS, which is what makes section 4 row two true', async ({
    assert,
  }) => {
    const probe = controllableProbe()
    const clock = fakeClock()
    const breaker = degraded(probe, clock)

    assert.isFalse(breaker.isOpen('t1'))
    await runCatching(breaker, 't1')
    assert.isFalse(breaker.isOpen('t1'), 'one failure is not a trip')

    await runCatching(breaker, 't1')
    assert.isTrue(breaker.isOpen('t1'), 'volumeThreshold consecutive failures open it')

    const firesBefore = probe.state.fires
    const rejection = await runCatching(breaker, 't1')
    assert.isTrue(breaker.isOpenRejection(rejection), 'and it fast-fails with the same code')
    assert.equal(probe.state.fires, firesBefore, 'skipping the probe, as the real circuit does')
  })

  test('a success between failures resets the count, so scattered failures do not trip it', async ({
    assert,
  }) => {
    const probe = controllableProbe()
    const clock = fakeClock()
    const breaker = degraded(probe, clock)

    await runCatching(breaker, 't1')
    probe.state.mode = 'ok'
    await breaker.run('t1')
    probe.state.mode = 'fail'
    await runCatching(breaker, 't1')

    assert.isFalse(breaker.isOpen('t1'), 'the run of failures was broken, so nothing tripped')
  })

  test('the window elapses into a half-open trial, and a good trial closes it', async ({
    assert,
  }) => {
    const probe = controllableProbe()
    const clock = fakeClock()
    const breaker = degraded(probe, clock)

    await runCatching(breaker, 't1')
    await runCatching(breaker, 't1')
    assert.isTrue(breaker.isOpen('t1'))

    clock.advance(30_001)
    assert.isFalse(breaker.isOpen('t1'), 'the fast-fail window has expired')

    probe.state.mode = 'ok'
    const firesBefore = probe.state.fires
    await breaker.run('t1')
    assert.equal(probe.state.fires, firesBefore + 1, 'the trial probe was actually fired')
    assert.isFalse(breaker.isOpen('t1'))
    assert.equal(breaker.getMetrics('t1')?.state, 'CLOSED')
  })

  test('a failed half-open trial re-opens it for another window', async ({ assert }) => {
    const probe = controllableProbe()
    const clock = fakeClock()
    const breaker = degraded(probe, clock)

    await runCatching(breaker, 't1')
    await runCatching(breaker, 't1')
    clock.advance(30_001)

    // One failed trial, with no run of failures behind it, is enough to re-open.
    const trial = await runCatching(breaker, 't1')
    assert.isNotNull(trial)
    assert.isFalse(breaker.isOpenRejection(trial), 'the trial failed on the probe, not fast-fail')
    assert.isTrue(breaker.isOpen('t1'), 'and the tenant goes back to failing fast')
  })

  test('the probe ceiling still bounds a hanging probe with no library to enforce it', async ({
    assert,
  }) => {
    const probe = controllableProbe()
    probe.state.mode = 'hang'
    const clock = fakeClock()
    const breaker = degraded(probe, clock, { probeTimeoutMs: 20 })

    const err = await runCatching(breaker, 't1')
    assert.isNotNull(err, 'a probe that never settles still rejects')
    assert.include(String((err as Error).message), 'timed out')
  })

  test('a configured volumeThreshold of zero behaves as one, which is what opossum does with it', async ({
    assert,
  }) => {
    __resetConfigForTests()
    // `numeric_config_fields.ts` enforces min 0 on this field, so zero is legal for a host to write.
    // This case was written to witness a clamp to at least one, and it could not: the trip test sits
    // in the `catch` after the increment, so zero and one are the same threshold and the clamp was
    // dead code holding a false reason. Its mutant surviving is what established that. What is
    // asserted now is the behaviour a host configuring zero actually gets, which is also opossum's:
    // one failure out of one call exceeds any threshold under a hundred, so the circuit opens.
    setConfig(configWith({ threshold: 50, volumeThreshold: 0, resetTimeout: 30_000 }))
    const probe = controllableProbe()
    const clock = fakeClock()
    const breaker = degraded(probe, clock)

    assert.isFalse(breaker.isOpen('t1'), 'nothing is open before a probe has run')
    await runCatching(breaker, 't1')
    assert.isTrue(breaker.isOpen('t1'), 'and the first failure is enough at this setting')
  })

  test('an EVICTED open tenant keeps failing fast, which is what the markers are for', async ({
    assert,
  }) => {
    __resetConfigForTests()
    // A cap of two, so the third tenant's circuit evicts the first.
    setConfig(
      configWith({ threshold: 50, volumeThreshold: 2, resetTimeout: 30_000, maxTrackedCircuits: 2 })
    )
    const probe = controllableProbe()
    const clock = fakeClock()
    const breaker = degraded(probe, clock)

    await runCatching(breaker, 't1')
    await runCatching(breaker, 't1')
    assert.isTrue(breaker.isOpen('t1'), 'the first tenant is open before anything is shed')

    probe.state.mode = 'ok'
    await breaker.run('t2')
    await breaker.run('t3')

    assert.isNull(
      breaker.getMetrics('t1'),
      'the heavy circuit was shed, which is the pressure a fleet-wide outage creates'
    )
    assert.isTrue(
      breaker.isOpen('t1'),
      'and the lightweight marker survived it, so the tenant still fails fast'
    )
    const rejection = await runCatching(breaker, 't1')
    assert.isTrue(breaker.isOpenRejection(rejection))
  })

  test('two probes racing for one tenant share one circuit, so failures accumulate', async ({
    assert,
  }) => {
    const probe = controllableProbe()
    const clock = fakeClock()
    const breaker = degraded(probe, clock)

    // Both calls check the map, find nothing, and then await the library loader. Without the guard
    // that re-reads the map after that await, each would build its own circuit and count one
    // failure of the two needed, so a tenant whose database died under concurrent traffic would
    // never trip. This is the case that makes that re-read load bearing.
    const [a, b] = await Promise.all([runCatching(breaker, 't1'), runCatching(breaker, 't1')])
    assert.isNotNull(a)
    assert.isNotNull(b)

    assert.isTrue(breaker.isOpen('t1'), 'two concurrent failures reached one circuit')
    assert.equal(breaker.getMetrics('t1')?.failures, 2)
  })

  test('the degraded circuit reports counters, so the scrape is not blank', async ({ assert }) => {
    const probe = controllableProbe()
    const clock = fakeClock()
    const breaker = degraded(probe, clock)

    await runCatching(breaker, 't1')
    await runCatching(breaker, 't1')
    const metrics = breaker.getMetrics('t1')
    assert.equal(metrics?.state, 'OPEN')
    assert.equal(metrics?.failures, 2)
    assert.deepEqual(Object.keys(breaker.getAllMetrics()), ['t1'])
  })
})

test.group('CTR-02: what the contract publishes', () => {
  test('the published binding satisfies the contract and names no library type', ({ assert }) => {
    // The annotation in `observability/breaker.ts` is the mechanism ABI-08 reads; this case is the
    // runtime half, that the shape a host imports really carries every member of the interface.
    const members: (keyof TenantBreaker)[] = [
      'run',
      'isOpen',
      'isOpenRejection',
      'getMetrics',
      'getAllMetrics',
      'reset',
      'destroy',
    ]
    for (const member of members) {
      assert.isFunction(publishedBreaker[member], `the published breaker carries ${member}`)
    }
  })

  test('the state vocabulary is closed and ordered by severity', ({ assert }) => {
    assert.deepEqual([...CIRCUIT_STATES], ['CLOSED', 'HALF_OPEN', 'OPEN'])
    assert.equal(
      new Set(CIRCUIT_STATES).size,
      CIRCUIT_STATES.length,
      'a repeated member would give the exporter two gauge values for one state'
    )
  })

  test('getCircuit is gone, which is the declaration CTR-02 names as its mutant', ({ assert }) => {
    // The carried service declared `getCircuit(tenantId: string): CircuitBreaker`, opossum's own
    // class, and nothing outside the service ever called it. This is the runtime witness that the
    // contract does not hand it back; the compile-time half is the golden.
    assert.notProperty(publishedBreaker, 'getCircuit')
  })
})

test.group('the probe sol builds itself, which every case above replaces', (group) => {
  group.each.setup(() => {
    __resetConfigForTests()
    setConfig(configWith({ threshold: 50, volumeThreshold: 2, resetTimeout: 30_000 }))
    __setActiveDriverRegistryForTests({
      active: () => ({ connectionName: (id: string) => `conn_${id}` }),
    } as unknown as IsolationDriverRegistry)
    return () => {
      __resetActiveDriverCache()
      __resetConfigForTests()
    }
  })

  type Db = Awaited<ReturnType<NonNullable<BreakerSeams['getDb']>>>
  const quiet = { getRedis: async () => null, getLogger: async () => null }

  test('A PROBE THAT COULD NOT LOOK IS A FAILURE, and enough of them open the circuit', async ({
    assert,
  }) => {
    // The probe used to RETURN when Lucid could not be imported, and a probe that returns is how a
    // circuit learns the database answered. So the counters below read successes over a database
    // nobody had contacted and the breaker could not trip. Both halves are asserted, because a probe
    // that merely rejected without being counted would still leave a circuit closed for ever.
    const breaker = createBreaker({ ...quiet, getDb: async () => null as unknown as Db })

    const first = await runCatching(breaker, 'acme')
    assert.match(String(first), /tenant "acme" could not be probed/)
    assert.isFalse(
      breaker.isOpenRejection(first),
      'the first failure is the probe, not a fast-fail'
    )
    assert.equal(breaker.getMetrics('acme')?.successes, 0)
    assert.equal(breaker.getMetrics('acme')?.failures, 1)

    await runCatching(breaker, 'acme')
    assert.isTrue(breaker.isOpen('acme'), 'two failures at a volume of two left the circuit closed')
    assert.isTrue(breaker.isOpenRejection(await runCatching(breaker, 'acme')))
  })

  test('and a probe that did look asks the active driver which connection is the tenant', async ({
    assert,
  }) => {
    // The complement, without which a probe that always threw would pass the case above.
    const asked: string[] = []
    const breaker = createBreaker({
      ...quiet,
      getDb: async () =>
        ({
          connection: (name: string) => ({
            rawQuery: async (sql: string) => void asked.push(`${name}: ${sql}`),
          }),
        }) as unknown as Db,
    })
    assert.isNull(await runCatching(breaker, 'acme'))
    assert.deepEqual(asked, ['conn_acme: SELECT 1'])
    assert.equal(breaker.getMetrics('acme')?.successes, 1)
    assert.isFalse(breaker.isOpen('acme'))
  })
})
