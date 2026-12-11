import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from '@japa/runner'
import PluginDoctor from '../../../../../src/commands/plugin_doctor.js'
import { __resetConfigForTests } from '../../../../../src/testing/config_reset.js'
import { __resetActiveDriverCache } from '../../../../../src/isolation/unpublished/active_driver_seam.js'
import {
  disposeAceKernels,
  logged,
  makeAceKernel,
  readLogs,
} from '../../../../helpers/ace_harness.js'
import {
  bootedMigrationConfig,
  installMigrationDriver,
} from '../../../../helpers/migration_command_harness.js'

/**
 * `plugin:doctor`, a thin shell over `PluginDoctorService` whose three interesting properties are all
 * about where its inputs come from.
 *
 * THE FIREWALL LINE IS PROBED AND NOT READ, which its own body argues at length and nothing checked.
 * The line it replaced asked whether `plugins.readOnly` was set, so the operator's answer to "is
 * untrusted plugin code contained" was produced by setting a config key. It now passes two facts into
 * `probeTenantPlaneFirewall`, and the second of them, `driverOffersReadOnly`, is a
 * `typeof driver.ensureReadOnlyClient === 'function'` check against the ACTIVE driver. So the report
 * moves when the driver changes and no configuration can forge it, and a case below drives exactly
 * that by giving the double the method and taking it away.
 *
 * ITS EXIT CODE IS A MAPPING AND NOT A COUNT. `HEALTH_EXIT_CODE[report.status]` is assigned on both
 * paths, so unlike four of the migration commands this one always writes an exit code, and a healthy
 * run writes 0 explicitly rather than leaving the field for ace to fill. Two cases read it.
 *
 * AND ITS TWO RENDERINGS SHARE A STATUS AND NOTHING ELSE. `--json` prints the report and returns
 * before the table, so a script and a human see the same verdict through completely separate code,
 * and the only thing that ties them is the exit code both assign from the same map.
 */
function plantSatellite(
  root: string,
  pkg: string,
  manifest: Record<string, unknown> | undefined
): void {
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
      ...(manifest === undefined ? {} : { lasagnaSatellite: manifest }),
    })
  )
}

async function runPlanted(
  argv: string[],
  plant: (root: string) => void
): Promise<{ exitCode: number | undefined; logs: readonly string[] }> {
  const kernel = await makeAceKernel()
  plant(kernel.app.makePath())
  const command = (await kernel.create(PluginDoctor as never, argv)) as {
    exec(): Promise<unknown>
    exitCode?: number
  }
  await command.exec()
  return { exitCode: command.exitCode, logs: readLogs(kernel) }
}

const emptyRoot = (root: string) =>
  writeFileSync(join(root, 'package.json'), JSON.stringify({ type: 'module' }))

test.group('plugin:doctor', (group) => {
  group.each.setup(() => {
    __resetConfigForTests()
    bootedMigrationConfig()
    return () => {
      __resetActiveDriverCache()
      __resetConfigForTests()
    }
  })
  group.teardown(() => disposeAceKernels())

  test('a host with no satellites still reports, with a count and a summary', async ({
    assert,
  }) => {
    // A doctor that printed nothing when it found nothing would be indistinguishable from one that
    // did not run, so the count and the summary line are the report even when there is no satellite.
    installMigrationDriver()
    const run = await runPlanted([], emptyRoot)

    assert.isTrue(logged(run.logs, '0 installed satellite(s) discovered'))
    assert.isTrue(logged(run.logs, 'Summary'))
    assert.isNumber(run.exitCode, 'the exit code is always assigned, from the status map')
  })

  test('it DISCOVERS an installed satellite and says how many', async ({ assert }) => {
    installMigrationDriver()
    const run = await runPlanted([], (root) => {
      plantSatellite(root, '@acme/billing', { name: 'billing' })
    })

    assert.isTrue(logged(run.logs, '1 installed satellite(s) discovered'))
  })

  test('a dependency with no manifest is not a satellite, which is the null arm', async ({
    assert,
  }) => {
    installMigrationDriver()
    const run = await runPlanted([], (root) => {
      plantSatellite(root, '@acme/billing', undefined)
    })

    assert.isTrue(logged(run.logs, '0 installed satellite(s) discovered'))
  })

  test('--json emits a parseable report and returns BEFORE the table', async ({ assert }) => {
    installMigrationDriver()
    const run = await runPlanted(['--json'], (root) => {
      plantSatellite(root, '@acme/billing', { name: 'billing' })
    })

    const body = run.logs.find((line) => line.trim().startsWith('{'))
    assert.isDefined(body, 'a JSON body was printed')
    const report = JSON.parse(body ?? '{}') as {
      status?: string
      totals?: Record<string, number>
      issues?: unknown[]
    }
    assert.isString(report.status, 'the report carries a status')
    assert.isObject(report.totals, 'and the severity totals a script would read')
    assert.isArray(report.issues)
    assert.isFalse(logged(run.logs, 'installed satellite(s) discovered'), 'the table never ran')
    assert.isFalse(logged(run.logs, 'Summary'))
  })

  test('both renderings assign an exit code from the same status map', async ({ assert }) => {
    // The only thing the two paths share. A script reading `--json` and a human reading the table
    // must not disagree about whether the posture is acceptable, and the exit code is where that
    // agreement lives rather than in the text.
    installMigrationDriver()
    const plant = (root: string) => plantSatellite(root, '@acme/billing', { name: 'billing' })

    const table = await runPlanted([], plant)
    const json = await runPlanted(['--json'], plant)

    assert.equal(table.exitCode, json.exitCode)
  })

  test('THE FIREWALL FACT COMES FROM THE DRIVER, so the report moves when the driver does', async ({
    assert,
  }) => {
    // What PLT-03 bought, exercised rather than inferred. `driverOffersReadOnly` is a `typeof` check
    // on `ensureReadOnlyClient`, so a driver that offers a read-only client and one that does not
    // produce different reports from the same configuration, which is the whole point of replacing a
    // config read with a probe. The two runs differ in NOTHING but the driver double.
    const plant = (root: string) => plantSatellite(root, '@acme/billing', { name: 'billing' })

    installMigrationDriver()
    const without = await runPlanted(['--json'], plant)

    // THE CACHE RESET GOES AFTER THE SECOND INSTALL AND THAT COST A RUN. `getActiveDriver()`
    // memoises, and `__setActiveDriverRegistryForTests` replaces the REGISTRY without clearing what
    // was already resolved, so a first version of this case reset the cache before installing and
    // then compared two reports produced by the same cached driver, which were identical and said
    // nothing. The reset belongs between the swap and the run.
    const registry = await import('../../../../../src/isolation/unpublished/active_driver_seam.js')
    registry.__setActiveDriverRegistryForTests({
      active: () => ({ name: 'schema-pg', ensureReadOnlyClient: async () => ({}) }),
    } as never)
    registry.__resetActiveDriverCache()
    const withReadOnly = await runPlanted(['--json'], plant)

    // The observable is the REPORT and not the issue list, measured rather than assumed: the probe
    // passes `driverOffersReadOnly` straight into its result, and whether that becomes an ISSUE is
    // `PluginDoctorService`'s decision. A version of this case that compared issue MESSAGES found
    // them identical, which says where the fact lands and nothing about whether it was read.
    const bodyOf = (logs: readonly string[]) =>
      logs.find((line) => line.trim().startsWith('{')) ?? '{}'

    assert.include(bodyOf(without.logs), 'readOnly', 'the fact is in the report at all')
    assert.notEqual(
      bodyOf(without.logs),
      bodyOf(withReadOnly.logs),
      'and the report differs on the driver alone, with the same config and the same satellite'
    )
  })
})
