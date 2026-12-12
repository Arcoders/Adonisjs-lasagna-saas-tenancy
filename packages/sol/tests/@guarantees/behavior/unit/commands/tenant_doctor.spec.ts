import { test } from '@japa/runner'
import TenantDoctor from '../../../../../src/commands/tenant_doctor.js'
import DoctorService from '../../../../../src/health/doctor_service.js'
import { HEALTH_EXIT_CODE } from '../../../../../src/health/types.js'
import type {
  DiagnosisIssue,
  DiagnosisReport,
  DoctorRunOptions,
  DoctorRunResult,
  DoctorRunStatus,
} from '../../../../../src/health/types.js'
import {
  disposeAceKernels,
  logged,
  makeAceKernel,
  readLogs,
  runCommand,
} from '../../../../helpers/ace_harness.js'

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
 * ## THE TWO ARMS THIS SPEC ONCE DECLINED, AND WHY THE SIGNAL QUESTION DISSOLVED
 *
 * This docblock said `--watch` and `--interactive --fix` were out of reach until somebody decided
 * "how this command should behave under a signal". The decision was not needed, because a spec does
 * not have to send a signal to exercise a signal handler. `#runWatch` registers its own listener
 * with `process.on('SIGINT', ...)`, so a case reads it back out of `process.listeners('SIGINT')`,
 * which is itself the proof that it was registered on that event, and calls it. Nothing is emitted
 * into the suite's process, so no other listener in it is reached, and the assertion is stronger
 * than an emit: it names the listener the command added, and the teardown of the loop is observed
 * by that listener being GONE afterwards.
 *
 * The loop is then driven from the seam rather than from the clock. The fake doctor acts on each
 * call, so one case cancels from a timer and lands the cancellation inside `#sleep`, which polls
 * every 100ms, and the other cancels synchronously and lands it on the `if (stop) break` before the
 * render. Both arms run in about a tenth of a second and neither pins a timing.
 *
 * `#renderWatch` writes the clear-screen sequence straight to `process.stdout`, past the logger, so
 * these cases capture `process.stdout.write` for the length of the run. That is not tidiness: the
 * escape would otherwise clear the terminal mid-suite and take the harness tally with it, and
 * capturing it turns the side effect into an assertion.
 *
 * ## WHAT THE PLANTS MEASURED, AND ONE OF IT IS A FACT ABOUT THE COMMAND NOBODY HAD WRITTEN DOWN
 *
 * Six defects were planted in `tenant_doctor.ts` and all six went red by the case that names them.
 * The seventh never ran, because it HUNG: deleting the floor in
 * `Math.max(MIN_WATCH_INTERVAL_MS, ...)` makes `remaining` negative, `#sleep` is skipped, and a loop
 * of nothing but awaited promises never yields to the macrotask queue, so a timer can never fire.
 * `MIN_WATCH_INTERVAL_MS` is therefore not a politeness about polling frequency: it is what keeps
 * the loop INTERRUPTIBLE, because the only thing that lets a signal be delivered is the sleep. A
 * sub-second interval would starve the handler that stops it. The plant that stands in its place
 * triples the floor, which breaks the same derivation and leaves the loop cancellable.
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

/** The clear-screen sequence `#renderWatch` writes past the logger, as that module spells it. */
const ANSI_CLEAR = '\x1b[2J\x1b[H'

/** A report carrying `fixable` fixable issues and `errors` error-severity ones. */
function diagnosis(check: string, fixable: number, errors = 0): DiagnosisReport {
  const issues: DiagnosisIssue[] = []
  for (let i = 0; i < fixable; i += 1)
    issues.push({ code: `fixable_${i}`, severity: 'warn', message: `fixable ${i}`, fixable: true })
  for (let i = 0; i < errors; i += 1)
    issues.push({ code: `error_${i}`, severity: 'error', message: `error ${i}` })
  return { check, description: `what ${check} looks at`, durationMs: 1, issues, outcome: 'ran' }
}

/**
 * A doctor that answers a SCRIPTED sequence and can act on each call.
 *
 * `onRun` is how the watch cases drive the loop: the listener is installed before the first run, so
 * the hook can read it back and call it, from a timer or at once.
 */
function scriptedDoctor(results: DoctorRunResult[], onRun?: (runs: number) => void) {
  const asked: DoctorRunOptions[] = []
  let runs = 0
  const service = {
    list: () => [],
    run: async (options: DoctorRunOptions) => {
      runs += 1
      asked.push(options)
      onRun?.(runs)
      return results[runs - 1] ?? results[results.length - 1] ?? fakeResult('ok')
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

/** The SIGINT listeners that appeared since `before`, which is the handle the loop is stopped by. */
function addedSigintListeners(before: readonly unknown[]) {
  return process.listeners('SIGINT').filter((listener) => !before.includes(listener)) as ((
    signal: NodeJS.Signals
  ) => void)[]
}

/**
 * The ONE listener the running loop installed, or a throw, and the throw is the load-bearing half.
 *
 * A plant that deleted `process.off` taught this the hard way. The leaked listener meant a later
 * case saw two, took the first, and stopped a loop that had already finished, so the loop under test
 * could never be cancelled: `#sleep` reschedules itself for ever, the process never empties its
 * timer queue, and the run HUNG instead of failing. A watch loop with no way out keeps a process
 * alive, so a case that cannot find exactly one listener has to fail rather than guess. Resolving it
 * here, synchronously inside the fake's own call, is also what keeps the throw inside the promise a
 * case awaits instead of inside a timer, where it would take the process down.
 */
function soleWatchListener(before: readonly unknown[]): (signal: NodeJS.Signals) => void {
  const added = addedSigintListeners(before)
  if (added.length !== 1)
    throw new Error(
      `the watch loop should have installed exactly one SIGINT listener and ${added.length} appeared. A leaked listener from an earlier loop cannot stop this one`
    )
  return added[0] as (signal: NodeJS.Signals) => void
}

/** Stop the loop from a timer, so the cancellation lands inside `#sleep` rather than before it. */
function cancelDuringTheWait(before: readonly unknown[]): void {
  const handler = soleWatchListener(before)
  setTimeout(() => handler('SIGINT'), 5)
}

/** `process.stdout.write` captured, so a clear-screen escape cannot reach the terminal. */
function captureStdout() {
  const writes: string[] = []
  const original = process.stdout.write.bind(process.stdout)
  process.stdout.write = ((chunk: unknown) => {
    writes.push(String(chunk))
    return true
  }) as typeof process.stdout.write
  return {
    writes,
    restore: () => {
      process.stdout.write = original
    },
  }
}

test.group('tenant:doctor --watch, the loop and the listener that ends it', (group) => {
  group.teardown(() => disposeAceKernels())

  test('a tick renders, and SIGINT during the WAIT ends the loop and unhooks the listener', async ({
    assert,
  }) => {
    const before = process.listeners('SIGINT')
    let installed = -1
    const doctor = scriptedDoctor(
      [fakeResult('ok', { reports: [diagnosis('schema', 0)] })],
      (runs) => {
        if (runs !== 1) return
        installed = addedSigintListeners(before).length
        cancelDuringTheWait(before)
      }
    )

    const stdout = captureStdout()
    try {
      const run = await runCommand(TenantDoctor, ['--watch', '--interval=10'], doctor.binding)

      assert.equal(
        installed,
        1,
        'the loop installs exactly one SIGINT listener, before its first run'
      )
      assert.lengthOf(doctor.asked, 1, 'and the cancellation stops it after the first tick')
      assert.isTrue(logged(run.logs, 'tenant:doctor --watch'), 'the tick rendered')
      assert.isTrue(logged(run.logs, 'Stopped watch mode.'))
      assert.isTrue(
        stdout.writes.includes(ANSI_CLEAR),
        'the render clears the screen past the logger'
      )
      assert.lengthOf(
        addedSigintListeners(before),
        0,
        'and the `finally` removes it, so a second run cannot stack a second handler'
      )
    } finally {
      stdout.restore()
    }
  })

  test('SIGINT during the RUN breaks before the render, so a cancelled tick prints nothing', async ({
    assert,
  }) => {
    const before = process.listeners('SIGINT')
    const doctor = scriptedDoctor([fakeResult('ok')], (runs) => {
      if (runs === 1) soleWatchListener(before)('SIGINT')
    })

    const stdout = captureStdout()
    try {
      const run = await runCommand(TenantDoctor, ['--watch', '--interval=10'], doctor.binding)

      assert.isFalse(logged(run.logs, 'tenant:doctor --watch'), 'the `if (stop) break` arm')
      assert.isFalse(stdout.writes.includes(ANSI_CLEAR))
      assert.isTrue(logged(run.logs, 'Stopped watch mode.'), 'and it still says it stopped')
    } finally {
      stdout.restore()
    }
  })

  test('watch grants NO network probe and never fixes, which is the amplifier decision', async ({
    assert,
  }) => {
    // The body carries that reason as a comment: a probe every tick is repeated polling with a
    // human in front of it, which is the shape `allowNetworkProbes` exists to keep away from a
    // third party. These two assertions are what make it a control rather than a paragraph.
    const before = process.listeners('SIGINT')
    const doctor = scriptedDoctor([fakeResult('ok')], (runs) => {
      if (runs === 1) soleWatchListener(before)('SIGINT')
    })

    const stdout = captureStdout()
    try {
      await runCommand(TenantDoctor, ['--watch', '--interval=10', '--fix'], doctor.binding)

      assert.isUndefined(doctor.asked[0]?.allowNetworkProbes)
      assert.isFalse(Boolean(doctor.asked[0]?.fix), '--fix is dropped rather than forwarded')
    } finally {
      stdout.restore()
    }
  })

  test('the four flags watch ignores each say so, rather than failing quietly', async ({
    assert,
  }) => {
    const before = process.listeners('SIGINT')
    const doctor = scriptedDoctor([fakeResult('ok')], (runs) => {
      if (runs === 1) soleWatchListener(before)('SIGINT')
    })

    const stdout = captureStdout()
    try {
      const run = await runCommand(
        TenantDoctor,
        ['--watch', '--interval=10', '--fix', '--reconcile-ledger', '--interactive', '--json'],
        doctor.binding
      )

      assert.isTrue(logged(run.logs, '--fix is ignored in --watch mode'))
      assert.isTrue(logged(run.logs, '--reconcile-ledger is ignored in --watch mode'))
      assert.isTrue(logged(run.logs, '--interactive is ignored in --watch mode'))
      assert.isTrue(logged(run.logs, '--json is ignored in --watch mode'))
    } finally {
      stdout.restore()
    }
  })

  test('the interval is clamped to the floor, and a legal one is kept', async ({ assert }) => {
    const before = process.listeners('SIGINT')
    const cancelOnFirst = (runs: number) => {
      if (runs === 1) cancelDuringTheWait(before)
    }

    const stdout = captureStdout()
    try {
      const clamped = await runCommand(
        TenantDoctor,
        ['--watch', '--interval=10'],
        scriptedDoctor([fakeResult('ok')], cancelOnFirst).binding
      )
      assert.isTrue(logged(clamped.logs, 'every 1000ms'), 'ten is below the floor of a second')

      const kept = await runCommand(
        TenantDoctor,
        ['--watch', '--interval=2500'],
        scriptedDoctor([fakeResult('ok')], cancelOnFirst).binding
      )
      assert.isTrue(logged(kept.logs, 'every 2500ms'))
    } finally {
      stdout.restore()
    }
  })
})

test.group('tenant:doctor --fix --interactive, the prompt and the residual', (group) => {
  group.teardown(() => disposeAceKernels())

  test('nothing fixable says so, asks nothing, and exits on the diagnosis verdict', async ({
    assert,
  }) => {
    const doctor = scriptedDoctor([
      fakeResult('degraded', { reports: [diagnosis('schema', 0, 1)] }),
    ])
    const run = await runCommand(TenantDoctor, ['--fix', '--interactive'], doctor.binding)

    assert.isTrue(logged(run.logs, 'Nothing fixable.'))
    assert.lengthOf(doctor.asked, 1, 'and no second run was made')
    assert.equal(run.exitCode, 1)
  })

  test('the question is asked once per fixable check, and refusing every one applies nothing', async ({
    assert,
  }) => {
    const doctor = scriptedDoctor([
      fakeResult('degraded', { reports: [diagnosis('schema', 2), diagnosis('vectors', 1)] }),
    ])
    const kernel = await makeAceKernel(doctor.binding)
    const command = (await kernel.create(TenantDoctor as never, [
      '--fix',
      '--interactive',
    ])) as TenantDoctor
    command.prompt.trap('Fix 2 fixable issue(s) in "schema"?').reject()
    command.prompt.trap('Fix 1 fixable issue(s) in "vectors"?').reject()

    await command.exec()

    assert.isTrue(logged(readLogs(kernel), 'No fixes applied.'))
    assert.lengthOf(doctor.asked, 1, 'a refusal reaches no second run at all')
    assert.equal(command.exitCode, 1, 'and the exit code is still the diagnosis verdict')
  })

  test('a confirmed check is re-run with fix true and is the ONLY check re-run', async ({
    assert,
  }) => {
    const doctor = scriptedDoctor([
      fakeResult('degraded', { reports: [diagnosis('schema', 2), diagnosis('vectors', 1)] }),
      fakeResult('ok', { reports: [diagnosis('schema', 0)] }),
    ])
    const kernel = await makeAceKernel(doctor.binding)
    const command = (await kernel.create(TenantDoctor as never, [
      '--fix',
      '--interactive',
      '--reconcile-ledger',
    ])) as TenantDoctor
    command.prompt.trap('Fix 2 fixable issue(s) in "schema"?').accept()
    command.prompt.trap('Fix 1 fixable issue(s) in "vectors"?').reject()

    await command.exec()

    assert.lengthOf(doctor.asked, 2)
    assert.isFalse(Boolean(doctor.asked[0]?.fix), 'the diagnosis pass never fixes anything')
    assert.isTrue(Boolean(doctor.asked[1]?.fix))
    assert.deepEqual(doctor.asked[1]?.checks, ['schema'], 'the refused check is not touched')
    assert.isTrue(Boolean(doctor.asked[1]?.reconcileLedger), 'and the ledger flag is carried over')
    assert.equal(command.exitCode, 0, 'a clean residual exits 0')
  })

  test('the residual counts the errors of checks NOBODY confirmed, so a clean re-run still exits 1', async ({
    assert,
  }) => {
    // The one exit code in this command whose predicate is not a run's status. It measures what is
    // LEFT after the pass: errors from checks nobody confirmed plus whatever the re-run still
    // found. A body reading only the second run's verdict would exit 0 here while an error nobody
    // looked at is still in the fleet.
    const doctor = scriptedDoctor([
      fakeResult('degraded', { reports: [diagnosis('schema', 1), diagnosis('vectors', 1, 1)] }),
      fakeResult('ok', { reports: [diagnosis('schema', 0)] }),
    ])
    const kernel = await makeAceKernel(doctor.binding)
    const command = (await kernel.create(TenantDoctor as never, [
      '--fix',
      '--interactive',
    ])) as TenantDoctor
    command.prompt.trap('Fix 1 fixable issue(s) in "schema"?').accept()
    command.prompt.trap('Fix 1 fixable issue(s) in "vectors"?').reject()

    await command.exec()

    assert.lengthOf(doctor.asked, 2)
    assert.equal(command.exitCode, 1)
  })
})
