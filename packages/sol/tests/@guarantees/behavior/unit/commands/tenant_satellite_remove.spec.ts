import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from '@japa/runner'
import TenantSatelliteRemove from '../../../../../src/commands/tenant_satellite_remove.js'
import {
  disposeAceKernels,
  logged,
  makeAceKernel,
  readLogs,
} from '../../../../helpers/ace_harness.js'
import type { Kernel } from '@adonisjs/core/ace'

/**
 * `tenant:satellite:remove`, which touches no database and changes nothing, and is therefore the
 * cheapest command in this package to witness and the one whose whole output IS its behaviour.
 *
 * WHAT IT IS, in its own words: it never mutates the app, because `configure` writes lines into
 * `adonisrc.ts` that have no sanctioned removal and migrations that have run own real tenant data.
 * So it computes a checklist and prints it. That makes every assertion below an assertion about
 * text, which is usually a weak shape and is the correct one here: the text is the deliverable, and
 * an operator who follows it is doing the removal by hand.
 *
 * WHY THESE CASES DRIVE THE KERNEL DIRECTLY instead of `runCommand`. Discovery reads the HOST ROOT,
 * which the harness creates as a temp directory per kernel, so a case that wants a satellite to
 * exist has to write one into that root, and the root is only knowable from the kernel. So the two
 * halves of the harness are used by hand and the planting happens in between. It is the same shape
 * `tenant_migrate_fresh.spec.ts` needs for a prompt.
 *
 * WHAT A PLANTED SATELLITE HAS TO BE, measured against `discoverSatellites` rather than guessed: a
 * `package.json` at the host root naming the package in `dependencies`, and a resolvable package
 * directory whose own `package.json` carries a `lasagnaSatellite` object with a `name`. Discovery
 * reads JSON and never imports, which is what makes a fixture of two files sufficient.
 */
interface PlantedManifest {
  readonly name: string
  readonly provider?: string
  readonly commands?: string
  readonly migrations?: string
  readonly configSnippet?: string
  readonly aliases?: string[]
}

/** Write a host `package.json` that depends on `pkg`, and the satellite package itself. */
function plantSatellite(
  root: string,
  pkg: string,
  manifest: PlantedManifest | undefined,
  extra: { scripts?: Record<string, string> } = {}
): string {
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
      ...(extra.scripts === undefined ? {} : { scripts: extra.scripts }),
    })
  )
  return pkgRoot
}

/** Build the command against a kernel whose root has already been planted into. */
async function runPlanted(
  argv: string[],
  plant: (root: string, kernel: Kernel) => void
): Promise<{ exitCode: number | undefined; logs: readonly string[] }> {
  const kernel = await makeAceKernel()
  plant(kernel.app.makePath(), kernel)
  const command = (await kernel.create(TenantSatelliteRemove as never, argv)) as {
    exec(): Promise<unknown>
    exitCode?: number
  }
  await command.exec()
  return { exitCode: command.exitCode, logs: readLogs(kernel) }
}

test.group('tenant:satellite:remove', (group) => {
  group.teardown(() => disposeAceKernels())

  test('a name that matches no installed satellite is refused with exit 1', async ({ assert }) => {
    const run = await runPlanted(['@acme/nope'], () => {})

    assert.equal(run.exitCode, 1)
    assert.isTrue(logged(run.logs, 'No installed satellite matches "@acme/nope"'))
  })

  test('the refusal LISTS what is installed, and says so explicitly when nothing is', async ({
    assert,
  }) => {
    // The half that makes the refusal usable rather than merely correct: an operator who mistyped a
    // scope needs the real names, and the empty case has to say "(none found)" instead of printing
    // "Installed satellites: ." which is how a join of an empty list reads.
    const empty = await runPlanted(['@acme/nope'], () => {})
    assert.isTrue(logged(empty.logs, '(none found)'))

    const populated = await runPlanted(['@acme/nope'], (root) => {
      plantSatellite(root, '@acme/billing', { name: 'billing' })
    })
    assert.isTrue(logged(populated.logs, 'Installed satellites: @acme/billing'))
    assert.equal(populated.exitCode, 1)
  })

  test('an ALIAS resolves to the satellite, which is the only reason the index exists', async ({
    assert,
  }) => {
    const run = await runPlanted(['billing-alias'], (root) => {
      plantSatellite(root, '@acme/billing', { name: 'billing', aliases: ['billing-alias'] })
    })

    assert.notEqual(run.exitCode, 1, 'it was found')
    assert.isTrue(logged(run.logs, 'Removing the "billing" satellite (@acme/billing)'))
  })

  test('a package with no lasagnaSatellite manifest is NOT a satellite', async ({ assert }) => {
    // The null arm of the fixture. Without it, every case above would pass over a discovery that
    // returned anything it could resolve, and the manifest is what makes a dependency a satellite.
    const run = await runPlanted(['@acme/billing'], (root) => {
      plantSatellite(root, '@acme/billing', undefined)
    })

    assert.equal(run.exitCode, 1)
    assert.isTrue(logged(run.logs, '(none found)'))
  })

  test('it prints the adonisrc lines to remove, quoting the manifest verbatim', async ({
    assert,
  }) => {
    // These two lines are what `configure` wrote in, and nothing removes them, so the command's
    // value is that the operator does not have to work out what to delete.
    const run = await runPlanted(['@acme/billing'], (root) => {
      plantSatellite(root, '@acme/billing', {
        name: 'billing',
        provider: '@acme/billing/provider',
        commands: '@acme/billing/commands',
      })
    })

    assert.isTrue(logged(run.logs, '1. Remove these line(s) from adonisrc.ts:'))
    assert.isTrue(logged(run.logs, "providers:  () => import('@acme/billing/provider')"))
    assert.isTrue(logged(run.logs, "commands:   () => import('@acme/billing/commands')"))
  })

  test('a satellite that registered neither says there is nothing to remove there', async ({
    assert,
  }) => {
    const run = await runPlanted(['@acme/billing'], (root) => {
      plantSatellite(root, '@acme/billing', { name: 'billing' })
    })

    assert.isTrue(logged(run.logs, 'No provider/commands were registered in adonisrc.ts'))
  })

  test('with no published migrations found it says so rather than printing an empty list', async ({
    assert,
  }) => {
    const run = await runPlanted(['@acme/billing'], (root) => {
      plantSatellite(root, '@acme/billing', { name: 'billing', migrations: 'build/migrations' })
    })

    assert.isTrue(
      logged(run.logs, '2. No published migrations from this satellite were found'),
      'the absence is stated and not represented by a blank section'
    )
  })

  test('the config step distinguishes "remove your block" from "there is no block"', async ({
    assert,
  }) => {
    const withBlock = await runPlanted(['@acme/billing'], (root) => {
      plantSatellite(root, '@acme/billing', { name: 'billing', configSnippet: 'billing: {}' })
    })
    assert.isTrue(logged(withBlock.logs, "3. Remove this satellite's block from"))

    const without = await runPlanted(['@acme/billing'], (root) => {
      plantSatellite(root, '@acme/billing', { name: 'billing' })
    })
    assert.isTrue(logged(without.logs, '3. This satellite has no config block to remove.'))
  })

  test('it closes by naming the uninstall and the policy, and never claims to have acted', async ({
    assert,
  }) => {
    // The last line is the one that matters most for a command whose whole output is instructions:
    // an operator must not read a printed checklist as a report of work done.
    const run = await runPlanted(['@acme/billing'], (root) => {
      plantSatellite(root, '@acme/billing', { name: 'billing' })
    })

    assert.isTrue(logged(run.logs, '4. Uninstall the package:  npm uninstall @acme/billing'))
    assert.isTrue(
      logged(run.logs, 'Lasagna does not edit adonisrc.ts or drop tables automatically, by design.')
    )
    assert.notEqual(run.exitCode, 1, 'and a successful checklist is not a failure')
  })
})
