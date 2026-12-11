import { test } from '@japa/runner'
import TenantDoctor from '../../../../../src/commands/tenant_doctor.js'
import DoctorService from '../../../../../src/health/doctor_service.js'
import { HEALTH_EXIT_CODE } from '../../../../../src/health/types.js'
import type { DoctorRunResult, DoctorRunStatus } from '../../../../../src/health/types.js'
import { disposeAceKernels, logged, runCommand } from '../../../../helpers/ace_harness.js'

/**
 * `tenant:doctor`, the largest command in the package at 504 lines, and the one whose verdict line
 * and exit code have already disagreed once in production.
 *
 * ## WHAT THESE CASES ARE FOR, AND IT IS HLT-03's ONE DERIVATION
 *
 * `health/types.ts` records the defect in its own docblock: the exit code was
 * `totals.error > 0 ? 1 : 0` at five sites in this file and two in `plugin_doctor.ts`, none of
 * which read the status the run had just computed, so a run concluding `degraded` and a command
 * exiting 1 agreed by COINCIDENCE. `HEALTH_EXIT_CODE` is the single derivation now, and
 * `unconfigured` is why it matters: a run that executed nothing used to answer `ok` and exit 0.
 *
 * So the cases below drive the service's verdict through all four statuses and assert the exit code
 * the command writes. That is the only assertion that can tell a derivation from a coincidence: a
 * body reading `totals.error` would pass the `fail` case and the `ok` case and fail exactly on
 * `unconfigured`, which carries no errors at all and must still exit non-zero.
 *
 * ## THE SEAM IS THE SERVICE AND THE RENDERER IS THE SUBJECT
 *
 * `run()` resolves `DoctorService` from the container and everything after that is this command's
 * own: seven arms, four of them reached by flag combinations rather than by data. A fake service
 * returning a crafted `DoctorRunResult` puts every one of them under control, which is the right
 * split, because the service has its own specs and what has never been run is the command.
 *
 * ## WHAT IS DELIBERATELY NOT COVERED
 *
 * `--watch` loops with an interval and a cancellation, and `--interactive --fix` prompts. Both are
 * reachable in principle and neither is witnessed here: a watch case would pin a timing, and an
 * interactive case would pin a prompt sequence, and both belong with a decision about how this
 * command should behave under a signal rather than with a first pass at its verdict path. Named
 * rather than left as a silent gap.
 */
function fakeResult(status: DoctorRunStatus, overrides: Partial<DoctorRunResult> = {}) {
  return {
    reports: [],
    status,
    totals: {
      info: 0,
      warn: 0,
      error: status === 'fail' ? 1 : 0,
      fixable: 0,
      platformError: status === 'fail' ? 1 : 0,
      tenantError: status === 'degraded' ? 1 : 0,
      couldNotCheck: status === 'unconfigured' ? 1 : 0,
      notApplicable: 0,
    },
    neverRan: [],
    acknowledgements: [],
    ...overrides,
  } satisfies DoctorRunResult
}

/** The seam: a doctor whose verdict the case chooses, and which records what it was asked for. */
function fakeDoctor(status: DoctorRunStatus, checks: { name: string; description: string }[] = []) {
  const asked: Record<string, unknown>[] = []
  const service = {
    list: () => checks,
    run: async (options: Record<string, unknown>) => {
      asked.push(options)
      return fakeResult(status)
    },
  }
  return {
    asked,
    binding: {
      bind: (kernel: { app: { container: { bindValue(key: unknown, value: unknown): void } } }) => {
        kernel.app.container.bindValue(DoctorService, service)
      },
    },
  }
}

test.group('tenant:doctor, the exit code is HLT-03s one derivation', (group) => {
  group.teardown(() => disposeAceKernels())

  test('an ok run exits 0', async ({ assert }) => {
    const doctor = fakeDoctor('ok')
    const run = await runCommand(TenantDoctor, ['--json'], doctor.binding)

    assert.equal(run.exitCode, HEALTH_EXIT_CODE.ok)
    assert.equal(run.exitCode, 0)
  })

  test('a degraded run exits 1', async ({ assert }) => {
    const doctor = fakeDoctor('degraded')
    const run = await runCommand(TenantDoctor, ['--json'], doctor.binding)

    assert.equal(run.exitCode, 1)
  })

  test('a failing run exits 1', async ({ assert }) => {
    const doctor = fakeDoctor('fail')
    const run = await runCommand(TenantDoctor, ['--json'], doctor.binding)

    assert.equal(run.exitCode, 1)
  })

  test('an UNCONFIGURED run exits 1 with zero errors, which a totals.error reader gets wrong', async ({
    assert,
  }) => {
    // The case that separates a derivation from a coincidence. `unconfigured` carries no errors at
    // all, so the body this replaced would have exited 0 here while the run said nothing could be
    // checked.
    const doctor = fakeDoctor('unconfigured')
    const run = await runCommand(TenantDoctor, ['--json'], doctor.binding)

    assert.equal(run.exitCode, 1)
  })

  test('the same derivation governs the human render path, not only --json', async ({ assert }) => {
    const doctor = fakeDoctor('degraded')
    const run = await runCommand(TenantDoctor, [], doctor.binding)

    assert.equal(run.exitCode, 1)
  })
})

test.group('tenant:doctor, what it asks the service for', (group) => {
  group.teardown(() => disposeAceKernels())

  test('allowNetworkProbes is ALWAYS true, which is the difference from GET /health/report', async ({
    assert,
  }) => {
    // The body carries that reason as a comment. This assertion is what makes it a control.
    const doctor = fakeDoctor('ok')
    await runCommand(TenantDoctor, ['--json'], doctor.binding)

    assert.lengthOf(doctor.asked, 1)
    assert.isTrue(doctor.asked[0]?.allowNetworkProbes)
  })

  test('--tenant and --check are forwarded as the filters the service reads', async ({
    assert,
  }) => {
    const doctor = fakeDoctor('ok')
    await runCommand(
      TenantDoctor,
      ['--json', '--tenant=t1', '--tenant=t2', '--check=schema'],
      doctor.binding
    )

    assert.deepEqual(doctor.asked[0]?.tenants, ['t1', 't2'])
    assert.deepEqual(doctor.asked[0]?.checks, ['schema'])
  })

  test('a COMMA list in --tenant is split, which it was not until 2026-12-11', async ({
    assert,
  }) => {
    // The repaired half of a defect whose first pass MISSED this command. The census behind that
    // pass keyed on the field name `tenantsIds`, and this command calls its field `tenant`, so eight
    // commands were measured where ELEVEN carry the flag. `@flags.array` does not split on commas,
    // so `--tenant=t1,t2` arrived as the single string `t1,t2` and the doctor was asked about an id
    // that cannot exist, which reads as a fleet with no match rather than as an unparsed filter.
    // This command reads the field in four places under four different checks, so the list is
    // normalised once at the entry of `run` instead of at each use.
    const doctor = fakeDoctor('ok')
    await runCommand(TenantDoctor, ['--json', '--tenant=t1,t2'], doctor.binding)

    assert.deepEqual(doctor.asked[0]?.tenants, ['t1', 't2'])
  })

  test('and a trailing separator drops the empty id rather than asking about one', async ({
    assert,
  }) => {
    const doctor = fakeDoctor('ok')
    await runCommand(TenantDoctor, ['--json', '--tenant=t1,'], doctor.binding)

    assert.deepEqual(doctor.asked[0]?.tenants, ['t1'])
  })

  test('--fix and --reconcile-ledger are forwarded, and default to false', async ({ assert }) => {
    const off = fakeDoctor('ok')
    await runCommand(TenantDoctor, ['--json'], off.binding)
    assert.isFalse(Boolean(off.asked[0]?.fix))
    assert.isFalse(Boolean(off.asked[0]?.reconcileLedger))

    const on = fakeDoctor('ok')
    await runCommand(TenantDoctor, ['--json', '--fix', '--reconcile-ledger'], on.binding)
    assert.isTrue(Boolean(on.asked[0]?.fix))
    assert.isTrue(Boolean(on.asked[0]?.reconcileLedger))
  })
})

test.group('tenant:doctor, the arms reached by flags rather than by data', (group) => {
  group.teardown(() => disposeAceKernels())

  test('--check list prints the registry and never runs the doctor', async ({ assert }) => {
    const doctor = fakeDoctor('fail', [
      { name: 'schema', description: 'every tenant schema exists' },
    ])
    const run = await runCommand(TenantDoctor, ['--check=list'], doctor.binding)

    assert.lengthOf(doctor.asked, 0)
    // The verdict is never computed, so no exit code is written even though the fake would fail.
    assert.notEqual(run.exitCode, 1)
  })

  test('--interactive with --json warns that the prompts cannot render', async ({ assert }) => {
    const doctor = fakeDoctor('ok')
    const run = await runCommand(TenantDoctor, ['--json', '--interactive', '--fix'], doctor.binding)

    assert.isTrue(logged(run.logs, '--interactive is ignored with --json'))
    // And it still runs, rather than refusing: the warning is advice, not a gate.
    assert.lengthOf(doctor.asked, 1)
  })

  test('--interactive without --fix warns that it has no effect', async ({ assert }) => {
    const doctor = fakeDoctor('ok')
    const run = await runCommand(TenantDoctor, ['--json', '--interactive'], doctor.binding)

    assert.isTrue(logged(run.logs, '--interactive has no effect without --fix'))
  })

  test('the declared name and options are what the manifest and the kernel rely on', async ({
    assert,
  }) => {
    assert.equal(TenantDoctor.commandName, 'tenant:doctor')
    assert.isTrue(TenantDoctor.options.startApp)
  })
})
