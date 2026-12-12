import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from '@japa/runner'
import HealthCheck from '../../../../../src/commands/health_check.js'
import {
  disposeAceKernels,
  logged,
  makeAceKernel,
  readLogs,
} from '../../../../helpers/ace_harness.js'

/**
 * `lasagna:health-check`, the supply-chain check, and the one command in this package whose body
 * shells out to another program with no seam in the way.
 *
 * THE COST OF THESE CASES WAS MEASURED BEFORE THEY WERE WRITTEN, which is the reason there are few
 * of them. `#runAudit` calls `execFileSync('npm', ['audit', '--json'])` against the host root on
 * EVERY run, with no option or seam to skip it, so every case below pays for one real `npm` process.
 * Measured in a fresh temp root: 1453 ms, exit 1, failing locally with `ENOLOCK` because there is no
 * lockfile, and printing a JSON body carrying only an `error` key. So the shell-out is slow but
 * OFFLINE and DETERMINISTIC, which is what makes it admissible at the unit tier at all: it reaches
 * no registry and cannot flake on a network. Four cases is the whole budget this earns, and the
 * cases are chosen so that each one buys an arm no other covers.
 *
 * WHAT HAS NO WITNESS HERE AND WHY. The blocking arm, where a high or critical advisory sets
 * `exitCode` 1, cannot be reached without a real audit report, and manufacturing one would mean
 * giving `#runAudit` a seam, which is a change to a `carried` body and therefore the user's
 * decision. Naming it is the honest option; a stub proving a double agrees with itself is not.
 *
 * AND THE FIRST VERSION OF THIS PARAGRAPH CLAIMED THAT `parseNpmAudit` AND `countAtOrAbove` HAVE A
 * SPEC OF THEIR OWN, WHICH IS FALSE. Measured rather than left: the only file in `tests/` that names
 * `health/unpublished/supply_chain_audit.ts` is this one, and it names it in prose, so that module
 * had NO spec and `parseNpmAudit` had exactly one caller, `health_check.ts:93`. These cases are the
 * first thing that has ever executed it. The claim is left here, corrected, because writing a
 * confident sentence about a control that does not exist is the defect this package is named after
 * and a docblock of mine had just committed it.
 *
 * WHAT THE SATELLITE HALF IS, and it is the half worth the cases. For each discovered satellite the
 * command flags two risks a worker Permission Model cannot sandbox away: a declared native addon and
 * an install lifecycle script. The first is read off the MANIFEST, so a satellite decides it about
 * itself, and the second is read off the package's own `scripts`, so a satellite cannot deny it.
 * That asymmetry is deliberate and is pinned below, because it means a dishonest manifest hides one
 * risk and not the other.
 */
interface PlantOptions {
  readonly nativeAddons?: boolean
  readonly scripts?: Record<string, string>
}

/** A host root depending on `pkg`, plus the satellite package with its manifest and scripts. */
function plantSatellite(root: string, pkg: string, options: PlantOptions = {}): void {
  writeFileSync(
    join(root, 'package.json'),
    JSON.stringify({ type: 'module', dependencies: { [pkg]: '^1.0.0' } })
  )
  const pkgRoot = join(root, 'node_modules', ...pkg.split('/'))
  mkdirSync(pkgRoot, { recursive: true })
  writeFileSync(
    join(pkgRoot, 'package.json'),
    JSON.stringify({
      name: pkg,
      version: '1.0.0',
      lasagnaSatellite: {
        name: pkg.split('/').pop(),
        ...(options.nativeAddons === undefined ? {} : { nativeAddons: options.nativeAddons }),
      },
      ...(options.scripts === undefined ? {} : { scripts: options.scripts }),
    })
  )
}

async function runPlanted(
  plant: (root: string) => void
): Promise<{ exitCode: number | undefined; logs: readonly string[] }> {
  const kernel = await makeAceKernel()
  plant(kernel.app.makePath())
  const command = (await kernel.create(HealthCheck as never, [])) as {
    exec(): Promise<unknown>
    exitCode?: number
  }
  await command.exec()
  return { exitCode: command.exitCode, logs: readLogs(kernel) }
}

/**
 * EVERY CASE BELOW CARRIES AN EXPLICIT TIMEOUT AND THAT IS A MEASUREMENT, NOT CAUTION.
 *
 * `#runAudit` spawns a real `npm` on every run with no seam in the way, measured at 1453 ms in a
 * fresh temp root, and japa's default is 2000. Under `npm run test:coverage` the child inherits c8's
 * instrumentation and crosses it: the first case TIMED OUT there while passing under `npm test`, so
 * the suite reported SIX failures where its declared floor is five. A floor that moves between two
 * entry points is the shape `check-sol-test-floor.mjs` exists to refuse, and the cause was this
 * file's cases sitting just under a default.
 *
 * The number is deliberately far above the measurement rather than just above it, because what is
 * being bounded is a child process whose cost depends on the npm cache and on whether coverage is
 * instrumenting it, and a bound set close to the observed value is the same flake again.
 */
test.group('lasagna:health-check', (group) => {
  group.teardown(() => disposeAceKernels())

  test('A ROOT WITH NO LOCKFILE IS TOLD THE AUDIT DID NOT RUN, repaired on 2026-12-11', async ({
    assert,
  }) => {
    // THE FINDING, AND IT IS R6 IN A SUPPLY-CHAIN CHECK THAT DOUBLES AS A CI GATE. npm REFUSES to
    // audit a project with no lockfile: it exits non-zero with `ENOLOCK` and prints a JSON body
    // whose only key is `error`. `#runAudit` catches the non-zero exit, finds JSON on `.stdout`, and
    // hands it to `parseNpmAudit`, which reads `metadata.vulnerabilities` off a body that has none
    // and returns a perfectly well formed report of ZERO advisories at every severity. So the one
    // line a host without a lockfile sees is
    // `npm audit: 0 advisory(ies) - 0 critical, 0 high, 0 moderate, 0 low`, which is "I looked and
    // found nothing" standing in for "npm declined to look".
    //
    // THE COMMAND ALREADY HAS THE RIGHT ARM AND CANNOT REACH IT. `run` warns "npm audit could not be
    // run (is npm on PATH?); skipping the advisory scan" when `#runAudit` answers null, which is
    // exactly the honest report, and `parseNpmAudit` returns `AuditReport` rather than
    // `AuditReport | null`, so the absence has no representation to travel in. That is this
    // package's R6 named precisely: the fold is in the return TYPE, and no amount of care at the
    // call site can undo it.
    //
    // REPAIRED BY THE USER'S DECISION OF 2026-12-11, which took BOTH halves: `parseNpmAudit`
    // answers `AuditReport | null` and refuses an `error` body explicitly, so the fold is gone from
    // the type rather than worked around at the call site. The warning also names three causes now
    // instead of blaming the PATH alone, since the cause this arm actually meets is the lockfile.
    // What holds the parser directly is `health_supply_chain_audit.spec.ts`, which is the first spec
    // that module has ever had.
    const run = await runPlanted((root) => {
      writeFileSync(join(root, 'package.json'), JSON.stringify({ type: 'module' }))
    })

    assert.isTrue(
      logged(run.logs, 'npm audit produced no report'),
      'the arm written for exactly this case is reached now'
    )
    assert.isFalse(
      logged(run.logs, 'npm audit: 0 advisory(ies)'),
      'and a clean bill of health is no longer printed over an audit that never ran'
    )
    assert.notEqual(run.exitCode, 1, 'an unrunnable audit is still not a failing audit')
  }).timeout(60_000)

  test('a satellite declaring native addons is flagged, from its MANIFEST', async ({ assert }) => {
    const run = await runPlanted((root) => {
      plantSatellite(root, '@acme/vectors', { nativeAddons: true })
    })

    assert.isTrue(logged(run.logs, '@acme/vectors: ships native addons'))
    assert.isFalse(logged(run.logs, 'no install-script or native-addon risk flagged'))
  }).timeout(60_000)

  test('a satellite with an install script is flagged from its SCRIPTS, which it cannot deny', async ({
    assert,
  }) => {
    // The asymmetry worth pinning. A manifest that omits `nativeAddons` hides that risk, because the
    // command believes the satellite about itself; a `postinstall` is read off the real
    // `package.json`, so the same satellite cannot hide this one. Both are in the same warning line
    // and only one is self-reported.
    const run = await runPlanted((root) => {
      plantSatellite(root, '@acme/webhooks', { scripts: { postinstall: 'node build.js' } })
    })

    assert.isTrue(logged(run.logs, '@acme/webhooks: has an install lifecycle script'))
  }).timeout(60_000)

  test('satellites with neither risk are counted, so silence is not the answer', async ({
    assert,
  }) => {
    // A command that printed nothing when it found nothing would be indistinguishable from one that
    // never discovered a satellite at all, which is the same absence-as-value shape one surface up.
    const run = await runPlanted((root) => {
      plantSatellite(root, '@acme/metrics', {})
    })

    assert.isTrue(logged(run.logs, '1 satellite(s)'))
    assert.isTrue(logged(run.logs, 'no install-script or native-addon risk flagged'))
    assert.notEqual(run.exitCode, 1)
  }).timeout(60_000)
})
