import { test } from '@japa/runner'
import HealthService from '../../../../src/health/health_service.js'
import { CHECK_STATUSES, CHECK_STATUS_ROLE } from '../../../../src/health/health_service.js'
import DoctorService from '../../../../src/health/doctor_service.js'
import {
  HEALTH_EXIT_CODE,
  HEALTH_HTTP_STATUS,
  HEALTH_STATUSES,
  type DoctorCheck,
  type HealthStatus,
} from '../../../../src/health/types.js'

/**
 * HLT-01 and HLT-03: a readiness report distinguishes "everything passed" from "nothing ran".
 *
 * ## THERE WAS NO SPEC TO DELETE, AND THAT IS THE FIRST MEASUREMENT
 *
 * HLT-01's verdict says in bold that it is "breaking, and it requires deleting a passing spec",
 * that the deletion "is the deliverable", and that it lands in its own commit so it is visible in
 * history. The spec it means is real: `behavior_health_service.spec.ts` in the frozen monorepo
 * contains a group named "HealthService: readiness with no checks" asserting `report.status === 'ok'`
 * against an empty map. **It was never carried.** Wave 2's carry subject was `src`, `configure.ts`
 * and `stubs/`, so no test file of that package is in this tree and `CARRY-MANIFEST.md` has no row
 * for one. So the hardest part of this invariant, getting a deletion through review, costs nothing
 * here, and what is owed instead is this file: the defect had no witness in either direction.
 *
 * ## THE SAME DEFECT WAS IN THE DOCTOR, which no document says
 *
 * `DoctorService.run` derived `platformError > 0 ? 'fail' : tenantError > 0 ? 'degraded' : 'ok'`,
 * which answers `ok` over ZERO executed checks, on the surface whose own spec calls that shape
 * false-green and closed it once already. `--check=` naming a filter that matches no registered
 * check is how an operator reaches it without touching the registry at all.
 *
 * ## WHAT IS NOT HERE, said rather than left to be noticed
 *
 * The controller's one line, `response.status(HEALTH_HTTP_STATUS[report.status])`, is not driven by
 * a case: it resolves `HealthService` from `app.container`, which needs a booted application, and
 * this tier has none. What holds it is the `Record`'s totality, which is a compile error at that
 * line for a status with no row, plus the mapping cases below. HLT-01's guard field says exactly
 * that: "the compiler for the mapping, plus the spec below".
 */

const passing = () => ({ status: 'pass' as const, durationMs: 0 })
const failing = () => ({ status: 'fail' as const, durationMs: 0 })

test.group('HLT-01: readiness says when nothing ran', () => {
  test('an EMPTY registry is unconfigured and never ok', async ({ assert }) => {
    // THE DEFECT, in one case. `total === 0 ||` used to sit in the arm that answers `ok`, so an
    // application that registered no checks, or whose registration failed at boot, served 200 from
    // `/readyz` and a load balancer routed traffic to it.
    const report = await new HealthService().readiness()
    assert.equal(report.status, 'unconfigured')
    assert.notEqual(report.status, 'ok')
    assert.deepEqual(report.checks, {})
  })

  test('the probe answers 503 for it, which is the fail-closed direction', ({ assert }) => {
    assert.equal(HEALTH_HTTP_STATUS.unconfigured, 503)
    assert.equal(HEALTH_HTTP_STATUS.ok, 200)
  })

  test('a registry that passes is still ok, so this is not a refusal of everything', async ({
    assert,
  }) => {
    // The null arm. Without it, a derivation that answered `unconfigured` for every shape would
    // read exactly like a working one.
    const svc = new HealthService().addCheck('db', passing)
    const report = await svc.readiness()
    assert.equal(report.status, 'ok')
    assert.equal(HEALTH_HTTP_STATUS[report.status], 200)
  })

  test('a failing critical check is still fail, and a non-critical one still degrades', async ({
    assert,
  }) => {
    // The two arms that were already right, pinned so the repair is watched not to have moved them:
    // one tenant's problem is not an unready pod, and that distinction is what `degraded` carries.
    const critical = new HealthService()
      .addCheck('db', failing, { critical: true })
      .addCheck('cache', passing)
    assert.equal((await critical.readiness()).status, 'fail')

    const soft = new HealthService().addCheck('db', passing).addCheck('cache', failing)
    const report = await soft.readiness()
    assert.equal(report.status, 'degraded')
    assert.equal(HEALTH_HTTP_STATUS[report.status], 200)
  })

  test('REMOVING the last check reaches unconfigured, which is the route a host has', async ({
    assert,
  }) => {
    // The reachability measurement, and it is why this invariant is not an ISO-04 shape:
    // `registerDefaultChecks` registers three checks unconditionally at boot, so an empty map is
    // NOT the default state. The two routes to it are `removeCheck` down to zero, which is this
    // case, and a host constructing `HealthService` itself, which is the case above. A spec that
    // only drove the constructor would have been testing a state no host reaches.
    const svc = new HealthService().addCheck('db', passing)
    assert.equal((await svc.readiness()).status, 'ok')
    svc.removeCheck('db')
    assert.equal((await svc.readiness()).status, 'unconfigured')
  })
})

test.group('HLT-02: a check that abstained is out of the readiness arithmetic', () => {
  // HLT-01's hole one level down, found by HLT-02's widening. `readReplicasCheck` reused the
  // `replica_lag` doctor check, whose comment said "No replicas configured, nothing to check" above
  // a `return []`, so `/readyz` answered `read_replicas: pass` on a host with no read replicas.
  test('a not-applicable check cannot manufacture an ok', async ({ assert }) => {
    const svc = new HealthService()
    svc.addCheck('absent', () => ({ status: 'not-applicable', durationMs: 0 }))
    const report = await svc.readiness()
    // Nothing applicable ran, so the denominator is zero and HLT-01's first arm answers.
    assert.equal(report.status, 'unconfigured')
    assert.notEqual(report.status, 'ok')
  })

  test('it is excluded from BOTH sides, so it neither passes nor degrades a run', async ({
    assert,
  }) => {
    // The direction nobody would check: counted as registered-but-not-passed, every single-node
    // host would read `degraded` for ever over a replica it deliberately does not have.
    const svc = new HealthService()
    svc.addCheck('real', () => ({ status: 'pass', durationMs: 0 }))
    svc.addCheck('absent', () => ({ status: 'not-applicable', durationMs: 0 }))
    const report = await svc.readiness()
    assert.equal(report.status, 'ok')
  })

  test('every per-check status has a declared ROLE in the arithmetic', ({ assert }) => {
    // The aggregation compared the status directly, which is correct today and silent tomorrow: a
    // fourth member would land in "applicable and not passed" with nobody having chosen that. The
    // compiler holds the Record total; this holds that it is the thing the arithmetic reads, and
    // that no row was given a role outside the three.
    for (const status of CHECK_STATUSES) {
      assert.oneOf(CHECK_STATUS_ROLE[status], ['passes', 'fails', 'abstains'], status)
    }
    assert.deepEqual(Object.keys(CHECK_STATUS_ROLE).sort(), [...CHECK_STATUSES].sort())
  })

  test('and it does not hide a real failure beside it', async ({ assert }) => {
    const svc = new HealthService()
    svc.addCheck('absent', () => ({ status: 'not-applicable', durationMs: 0 }))
    svc.addCheck('broken', () => ({ status: 'fail', durationMs: 0 }))
    const report = await svc.readiness()
    assert.equal(report.status, 'fail')
  })
})

test.group('HLT-01: the same defect in the doctor', () => {
  const check = (name: string, issues: unknown[]) =>
    ({
      name,
      description: name,
      run: () => issues,
    }) as unknown as DoctorCheck

  /**
   * The repository `run` would otherwise resolve from the container.
   *
   * `DoctorService.run` takes a `repoOverride` as its second argument precisely so a caller can
   * drive it with no application, and without it the first line reaches `app.container`, which in
   * this tier is undefined. Passing an empty repository is also what makes these cases about the
   * AGGREGATE rather than about any tenant: the subject is what a run concludes when nothing ran.
   */
  const emptyRepo = {
    async each(_fn: unknown, _options?: unknown) {},
  } as unknown as Parameters<DoctorService['run']>[1]

  test('a doctor run that executed NOTHING is unconfigured', async ({ assert }) => {
    const result = await new DoctorService().run({ tenants: [] }, emptyRepo)
    assert.equal(result.status, 'unconfigured')
    assert.lengthOf(result.reports, 0)
  })

  test('a run with a check that found nothing is ok, which is the null arm', async ({ assert }) => {
    const svc = new DoctorService()
    svc.register(check('quiet', []))
    const result = await svc.run({}, emptyRepo)
    assert.equal(result.status, 'ok')
  })

  test('a platform error still fails and a tenant error still degrades', async ({ assert }) => {
    const platform = new DoctorService()
    platform.register(
      check('broken', [{ code: 'x', severity: 'error', message: 'm', scope: 'platform' }])
    )
    assert.equal((await platform.run({}, emptyRepo)).status, 'fail')

    const tenant = new DoctorService()
    tenant.register(
      check('one_tenant', [
        { code: 'x', severity: 'error', message: 'm', scope: 'tenant', tenantId: 't1' },
      ])
    )
    assert.equal((await tenant.run({}, emptyRepo)).status, 'degraded')
  })
})

test.group('HLT-03: one derivation, two consumers', () => {
  test('both maps are total over the vocabulary, which is what the compiler holds', ({
    assert,
  }) => {
    // The mechanism, asserted from the outside. A status added to the array is a compile error at
    // the probe and at every command; what this case adds is that neither map has a row the
    // vocabulary does not name, which the compiler does not refuse.
    for (const status of HEALTH_STATUSES) {
      assert.isNumber(HEALTH_HTTP_STATUS[status], `${status} has no HTTP status`)
      assert.isNumber(HEALTH_EXIT_CODE[status], `${status} has no exit code`)
    }
    assert.deepEqual(Object.keys(HEALTH_HTTP_STATUS).sort(), [...HEALTH_STATUSES].sort())
    assert.deepEqual(Object.keys(HEALTH_EXIT_CODE).sort(), [...HEALTH_STATUSES].sort())
  })

  test('a run that could not measure exits NON-ZERO, which is HLT-03 in one line', ({ assert }) => {
    assert.notEqual(HEALTH_EXIT_CODE.unconfigured, 0)
    assert.equal(HEALTH_EXIT_CODE.ok, 0)
  })

  test('the exit codes the seven hand-written ternaries produced are unchanged', ({ assert }) => {
    // `totals.error > 0 ? 1 : 0` is what those sites said, which for a tenant-scoped error means
    // `degraded` exits 1. Asserted so the unification is watched not to have changed what a host's
    // CI already means by this command.
    assert.equal(HEALTH_EXIT_CODE.degraded, 1)
    assert.equal(HEALTH_EXIT_CODE.fail, 1)
  })

  test('the doctor verdict and the readiness status are ONE vocabulary', ({ assert }) => {
    // `DoctorRunStatus` was its own union under a docblock saying it mirrors `/readyz`, and
    // "mirrors" is the word that made it a second vocabulary. It is `HealthStatus` now, so this
    // assignment is the assertion: if they parted again, this line would not compile.
    const fromDoctor: HealthStatus = 'degraded'
    assert.include(HEALTH_STATUSES as readonly string[], fromDoctor)
    assert.lengthOf(HEALTH_STATUSES, 4)
  })
})
