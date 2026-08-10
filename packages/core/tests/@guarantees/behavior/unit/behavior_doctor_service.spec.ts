import { test } from '@japa/runner'
import DoctorService from '../../../../src/services/doctor/doctor_service.js'
import type { DoctorCheck } from '../../../../src/services/doctor/types.js'
import { mockTenantRepository } from '../../../../src/testing/mock_repository.js'
import { buildTestTenant } from '../../../../src/testing/builders.js'
import { setupTestConfig } from '../../../helpers/config.js'

function passing(name: string): DoctorCheck {
  return {
    name,
    description: `passing ${name}`,
    run: () => [],
  }
}

function failing(name: string, code: string): DoctorCheck {
  return {
    name,
    description: `failing ${name}`,
    run: () => [
      {
        code,
        severity: 'error' as const,
        message: `${code} fired`,
        fixable: false,
      },
    ],
  }
}

test.group('DoctorService — registry', (group) => {
  group.each.setup(() => setupTestConfig())

  test('register/unregister/has/list reflect the current state', ({ assert }) => {
    const svc = new DoctorService()
    assert.lengthOf(svc.list(), 0)

    svc.register(passing('a'))
    svc.register(passing('b'))
    assert.lengthOf(svc.list(), 2)
    assert.isTrue(svc.has('a'))
    assert.isTrue(svc.has('b'))

    svc.unregister('a')
    assert.isFalse(svc.has('a'))
    assert.lengthOf(svc.list(), 1)
  })

  test('register overwrites a check with the same name', ({ assert }) => {
    const svc = new DoctorService()
    svc.register(passing('x'))
    svc.register(failing('x', 'fail_x'))
    assert.lengthOf(svc.list(), 1)
  })
})

test.group('DoctorService — run() orchestration', (group) => {
  group.each.setup(() => setupTestConfig())

  test('runs every registered check by default', async ({ assert }) => {
    const svc = new DoctorService()
    svc.register(passing('a'))
    svc.register(passing('b'))
    const result = await svc.run({}, mockTenantRepository())
    assert.deepEqual(
      result.reports.map((r) => r.check),
      ['a', 'b']
    )
  })

  test('filters by --check names', async ({ assert }) => {
    const svc = new DoctorService()
    svc.register(passing('a'))
    svc.register(passing('b'))
    svc.register(passing('c'))
    const result = await svc.run({ checks: ['a', 'c'] }, mockTenantRepository())
    assert.deepEqual(result.reports.map((r) => r.check).sort(), ['a', 'c'])
  })

  test('filters tenants by --tenant', async ({ assert }) => {
    const repo = mockTenantRepository()
    const t1 = buildTestTenant()
    const t2 = buildTestTenant()
    repo.add(t1).add(t2)

    let observedIds: string[] = []
    const svc = new DoctorService()
    svc.register({
      name: 'spy',
      description: 'spy',
      run: (ctx) => {
        observedIds = ctx.tenants.map((t) => t.id)
        return []
      },
    })

    await svc.run({ tenants: [t2.id] }, repo)
    assert.deepEqual(observedIds, [t2.id])
  })

  test('aggregates totals across reports', async ({ assert }) => {
    const svc = new DoctorService()
    svc.register({
      name: 'mix',
      description: '',
      run: () => [
        { code: 'i', severity: 'info', message: 'i' },
        { code: 'w', severity: 'warn', message: 'w', fixable: true },
        { code: 'e', severity: 'error', message: 'e', fixable: true },
      ],
    })
    const r = await svc.run({}, mockTenantRepository())
    assert.equal(r.totals.info, 1)
    assert.equal(r.totals.warn, 1)
    assert.equal(r.totals.error, 1)
    assert.equal(r.totals.fixable, 2)
  })

  test('a throwing check does not abort the run; error is recorded', async ({ assert }) => {
    const svc = new DoctorService()
    svc.register({
      name: 'kaboom',
      description: '',
      run: () => {
        throw new Error('oops')
      },
    })
    svc.register(passing('after'))
    const r = await svc.run({}, mockTenantRepository())
    assert.equal(r.reports[0]!.check, 'kaboom')
    assert.match(r.reports[0]!.error ?? '', /oops/)
    assert.lengthOf(r.reports[0]!.issues, 0)
    assert.equal(r.reports[1]!.check, 'after')
  })

  test('passes attemptFix flag to ctx', async ({ assert }) => {
    const svc = new DoctorService()
    let observed = false
    svc.register({
      name: 'flag',
      description: '',
      run: (ctx) => {
        observed = ctx.attemptFix
        return []
      },
    })
    await svc.run({ fix: true }, mockTenantRepository())
    assert.isTrue(observed)
  })
})

test.group('DoctorService — an unknown check name is loud, not empty', (group) => {
  group.each.setup(() => setupTestConfig())

  /**
   * `checks` is an allow-list, and a name matching nothing used to select nothing:
   * zero checks run, zero errors counted, `status: 'ok'`, exit 0. That is the
   * false-green shape, and it is worst where it is most likely, a CI gate whose
   * check name went stale after a rename. In `--json` mode nothing in the payload
   * even hints that the run executed nothing.
   */
  function noop(name: string): DoctorCheck {
    return { name, description: name, run: () => [] }
  }

  test('a name no registered check answers to fails the run', async ({ assert }) => {
    const svc = new DoctorService().register(noop('schema_drift'))

    await assert.rejects(
      () => svc.run({ checks: ['ai_model_endpont'] }, mockTenantRepository([buildTestTenant()])),
      /no registered check named "ai_model_endpont"/
    )
  })

  test('and says what IS registered, because the typo is the likely cause', async ({ assert }) => {
    const svc = new DoctorService().register(noop('schema_drift')).register(noop('queue_health'))

    try {
      await svc.run({ checks: ['queue_helth'] }, mockTenantRepository([buildTestTenant()]))
      assert.fail('expected a throw')
    } catch (error) {
      assert.include((error as Error).message, 'queue_health')
      assert.include((error as Error).message, 'schema_drift')
    }
  })

  test('a name that does match still runs exactly that check', async ({ assert }) => {
    // The other direction, so the guard above cannot be satisfied by refusing
    // everything.
    let ran = 0
    const svc = new DoctorService()
      .register({ name: 'a', description: 'a', run: () => (ran++, []) })
      .register(noop('b'))

    const result = await svc.run({ checks: ['a'] }, mockTenantRepository([buildTestTenant()]))

    assert.equal(ran, 1)
    assert.lengthOf(result.reports, 1)
    assert.equal(result.reports[0]!.check, 'a')
  })
})

test.group('DoctorService — reaching the network is granted, not assumed', (group) => {
  group.each.setup(() => setupTestConfig())

  /**
   * The check registry is not only a CLI. `GET /health/report` on the admin surface
   * runs EVERY registered check on every request, so a check that dials a third
   * party turns one poll from a monitoring system into one outbound call per poll,
   * forever, with nothing rate-limiting it. A satellite author cannot see that from
   * inside their own check, so the run grants the permission rather than the check
   * assuming it.
   */
  function recorder(seen: Array<boolean | undefined>): DoctorCheck {
    return {
      name: 'recorder',
      description: 'records what the run granted',
      run: (ctx) => {
        seen.push(ctx.allowNetworkProbes)
        return []
      },
    }
  }

  test('a run that says nothing grants nothing', async ({ assert }) => {
    const seen: Array<boolean | undefined> = []
    const svc = new DoctorService().register(recorder(seen))
    await svc.run({}, mockTenantRepository([buildTestTenant()]))

    assert.deepEqual(seen, [false], 'the default must be the safe answer, not the convenient one')
  })

  test('a run that grants it says so', async ({ assert }) => {
    const seen: Array<boolean | undefined> = []
    const svc = new DoctorService().register(recorder(seen))
    await svc.run({ allowNetworkProbes: true }, mockTenantRepository([buildTestTenant()]))

    assert.deepEqual(seen, [true])
  })

  test('the grant is strict, so a truthy accident never opens the network', async ({ assert }) => {
    // The shape that would quietly reopen this: a caller threading a string flag
    // through from a CLI parser or a query string.
    for (const granted of ['false', 'yes', 1, {}]) {
      const seen: Array<boolean | undefined> = []
      const svc = new DoctorService().register(recorder(seen))
      await svc.run(
        { allowNetworkProbes: granted } as never,
        mockTenantRepository([buildTestTenant()])
      )
      assert.deepEqual(seen, [false], `granted=${String(granted)}`)
    }
  })
})
