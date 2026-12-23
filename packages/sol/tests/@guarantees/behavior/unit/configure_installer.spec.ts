import { test } from '@japa/runner'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import type Configure from '@adonisjs/core/commands/configure'
import configure from '../../../../src/configure.js'
import { stubMigrationName } from '../../../../src/sdk/configure_kit.js'
import { deriveDefaultMigrationPlan } from '../../../../src/isolation/unpublished/default_migration_plan.js'
import {
  ALL_FEATURES,
  CORE_SCAFFOLD,
  ENV_VALIDATIONS,
  KNOWN_FEATURES,
  OPT_IN_BUNDLES,
  SATELLITE_BUNDLES,
  resolveMigrationStubs,
} from '../../../../src/boot/configure_support.js'
import { SATELLITE_API_VERSION } from '../../../../src/sdk/api_version.js'

/**
 * `node ace configure @adonisjs-lasagna/sol`, END TO END, against a recording command.
 *
 * WHY THIS FILE EXISTS. `src/configure.ts` is the one path every consumer of this package runs,
 * exactly once, and until this spec it was read by nothing: 455 lines at zero covered. It is also
 * the one path whose mistakes are permanent, because what it writes is the host's own repository and
 * the timestamps it stamps into migration filenames are the order `migration:run` will use for ever.
 *
 * WHY THE COMMAND IS A HAND-MADE OBJECT AND NOT AN ACE KERNEL, measured rather than chosen.
 * `configure` is not an ace command: it is a hook the framework's own `Configure` command imports
 * through `this.app.import(...)` and calls with itself as the argument, and the harness in
 * `tests/helpers/ace_harness.ts` registers no module importer, so `Application.import()` throws
 * before any hook could run. Even with an importer, the package specifier resolves through the
 * workspace symlink to `build/`, so the run would measure the compiled copy. Everything this
 * function touches is reached off the `command` argument, so an object literal carrying the right
 * members reaches all of it and is the only route that reads the source.
 *
 * WHY THE CODEMODS SEAM MUST BE FAKED AND NOT MERELY MAY BE. `stubsRoot` is computed at
 * `configure.ts:38` from `import.meta.url`, which is correct for `build/src/configure.js` and lands
 * on `<workspace>/packages/stubs` when the importer is this source file: a directory that does not
 * exist. So the real `Codemods.makeUsingStub` would die with ENOENT on the first publish. Nothing
 * below asserts anything about `stubsRoot` beyond the RELATIVE stub path the installer asks for,
 * which is the part that is the installer's decision.
 *
 * WHAT THE FAKE DOES AND DOES NOT PROVE. It records every call and it emits a migration file for
 * every migration stub, under the same naming rule the real stubs carry in their own
 * `exports({ to })` header: a fixed `0000000000000_` prefix for `create_tenants_table` and
 * `${Date.now()}_<name>.ts` for every other one. That matters twice. Without the emission
 * `finalizeNewMigrations` returns at its `emitted.size === 0` guard and the publish-order guarantee
 * is unobservable. And because the clock is the real one, the FILENAMES the default plan leaves
 * behind are not evidence about the installer, so the assertions about the default plan are on the
 * CALL SEQUENCE, which is the installer's own decision. See the note on the default plan below for
 * what that distinction is hiding, which is a measured defect and not a gap in this spec.
 */

/** Everything the installer did, in the order it did it. */
interface Recorder {
  stubs: Array<{ stubsRoot: string; stubPath: string; data: Record<string, unknown> }>
  rc: Array<{ providers: string[]; commands: string[] }>
  env: Array<{ variables: Record<string, string>; leadingComment: string }>
  codemodsCreated: number
  prompts: Array<{ message: string; choices: string[]; options: unknown }>
  confirms: string[]
  logged: Array<{ channel: string; message: string }>
}

/** A satellite to install into the throwaway host's `node_modules`. */
interface SatelliteFixture {
  dep: string
  manifest: Record<string, unknown>
  stubs?: string[]
  version?: string
}

interface InstallerOptions {
  flags?: Record<string, unknown> | undefined
  /** Omit `parsed` entirely, which is what a programmatic caller hands over. */
  noParsed?: boolean
  /** Omit `app.migrationsPath`, which is the only way to reach the `makePath` fallback. */
  noMigrationsPath?: boolean
  /** Point `app.migrationsPath` somewhere other than `database/migrations`. */
  migrationsPathAt?: string
  /** Make the `defineEnvValidations` seam throw, which is what a host with no `start/env.ts` does. */
  envValidationsThrow?: string
  satellites?: SatelliteFixture[]
  /** What `prompt.multiple` answers. */
  picks?: string[]
  /** What `prompt.confirm` answers. */
  confirm?: boolean
  /** Migration filenames the host already carries, which is what a re-install starts from. */
  existingMigrations?: string[]
  /**
   * What the stub renderer reads for its `${Date.now()}` prefix. The default is the real clock.
   *
   * IT EXISTS BECAUSE A PLANT SURVIVED, and the reasoning it refuted is worth more than the option.
   * The publish-order cases first asserted that the sealed batch carries CONSECUTIVE stamps, on the
   * argument that a real clock cannot deliver exactly one millisecond between every adjacent pair of
   * a four-step plan. Measured on Windows, that is false and in the common direction: writing a file
   * costs about a millisecond, so the UNSEALED loop produces consecutive stamps in publish order
   * most of the time, and the whole witness went green over the defect it was written for. The
   * guarantee is not that the stamps look a certain way. It is that **the order on disk does not
   * depend on the clock**, and the only way to assert that is to control the clock.
   *
   * A frozen clock is the physical case rather than an invented one: it is what the real stubs
   * produce whenever a batch renders inside one millisecond, which is what the 32 of 40 measured
   * installs did. Under it, an unsealed batch ties on every file and Lucid breaks the tie
   * alphabetically.
   */
  clock?: () => number
}

/** A throwaway host app, plus the recording command the installer is handed. */
function makeInstaller(options: InstallerOptions = {}) {
  const hostRoot = mkdtempSync(join(tmpdir(), 'sol-configure-'))
  const migrationsDir = join(hostRoot, options.migrationsPathAt ?? 'database/migrations')
  mkdirSync(migrationsDir, { recursive: true })
  for (const file of options.existingMigrations ?? []) {
    writeFileSync(join(migrationsDir, file), '// the host already ran this\n', 'utf8')
  }

  const dependencies: Record<string, string> = {}
  for (const sat of options.satellites ?? []) {
    dependencies[sat.dep] = sat.version ?? '1.0.0'
    const packageDir = join(hostRoot, 'node_modules', sat.dep)
    mkdirSync(packageDir, { recursive: true })
    writeFileSync(
      join(packageDir, 'package.json'),
      JSON.stringify(
        { name: sat.dep, version: sat.version ?? '1.0.0', lasagnaSatellite: sat.manifest },
        null,
        2
      ),
      'utf8'
    )
    const stubsDir = join(packageDir, String(sat.manifest.migrations ?? 'stubs/migrations'))
    mkdirSync(stubsDir, { recursive: true })
    for (const file of sat.stubs ?? []) writeFileSync(join(stubsDir, file), '{{{ }}}\n', 'utf8')
  }
  writeFileSync(
    join(hostRoot, 'package.json'),
    JSON.stringify({ name: 'throwaway-host', type: 'module', dependencies }, null, 2),
    'utf8'
  )

  const rec: Recorder = {
    stubs: [],
    rc: [],
    env: [],
    codemodsCreated: 0,
    prompts: [],
    confirms: [],
    logged: [],
  }

  const codemods = {
    makeUsingStub: async (
      stubsRoot: string,
      stubPath: string,
      data: Record<string, unknown>
    ): Promise<unknown> => {
      rec.stubs.push({ stubsRoot, stubPath, data })
      if (!stubPath.endsWith('.stub') || !/migrations/.test(stubPath)) return undefined
      const name = stubMigrationName(basename(stubPath))
      const now = options.clock ?? Date.now
      const stamp = name === 'create_tenants_table' ? '0000000000000' : String(now())
      const target = join(migrationsDir, `${stamp}_${name}.ts`)
      // The real codemod runs with `overwriteExisting = false`, so a destination that is already
      // there comes back `status: 'skipped'` and nothing is written. Modelled, because the
      // installer discards that result at every one of its call sites.
      if (existsSync(target)) return undefined
      mkdirSync(migrationsDir, { recursive: true })
      writeFileSync(target, `// ${name}\n`, 'utf8')
      return undefined
    },
    updateRcFile: async (
      callback: (rcFile: {
        addProvider(p: string): unknown
        addCommand(c: string): unknown
      }) => void
    ): Promise<unknown> => {
      const edit: { providers: string[]; commands: string[] } = { providers: [], commands: [] }
      callback({
        addProvider: (p: string) => edit.providers.push(p),
        addCommand: (c: string) => edit.commands.push(c),
      })
      rec.rc.push(edit)
      return undefined
    },
    defineEnvValidations: async (payload: {
      variables: Record<string, string>
      leadingComment: string
    }): Promise<unknown> => {
      rec.env.push(payload)
      if (options.envValidationsThrow !== undefined) {
        throw new Error(options.envValidationsThrow)
      }
      return undefined
    },
  }

  const app: Record<string, unknown> = {
    makePath: (...paths: string[]) => join(hostRoot, ...paths),
  }
  if (options.noMigrationsPath !== true) {
    app.migrationsPath = (...paths: string[]) => join(migrationsDir, ...paths)
  }

  const command = {
    ...(options.noParsed === true ? {} : { parsed: { flags: options.flags ?? {} } }),
    app,
    logger: {
      warning: (message: string) => rec.logged.push({ channel: 'warning', message }),
      info: (message: string) => rec.logged.push({ channel: 'info', message }),
      error: (message: string) => rec.logged.push({ channel: 'error', message }),
      log: (message: string) => rec.logged.push({ channel: 'log', message }),
    },
    prompt: {
      multiple: async (message: string, choices: string[], promptOptions: unknown) => {
        rec.prompts.push({ message, choices, options: promptOptions })
        return options.picks ?? []
      },
      confirm: async (message: string) => {
        rec.confirms.push(message)
        return options.confirm ?? false
      },
    },
    createCodemods: async () => {
      rec.codemodsCreated++
      return codemods
    },
    exitCode: undefined as number | undefined,
  }

  return {
    command: command as unknown as Configure,
    exitCodeOf: () => command.exitCode,
    rec,
    hostRoot,
    migrationsDir,
    migrations: () => (existsSync(migrationsDir) ? readdirSync(migrationsDir).sort() : []),
    stubPaths: () => rec.stubs.map((s) => s.stubPath),
    messages: (channel?: string) =>
      rec.logged
        .filter((l) => channel === undefined || l.channel === channel)
        .map((l) => l.message),
    cleanup: () => rmSync(hostRoot, { recursive: true, force: true }),
  }
}

/**
 * Run `body` with `process.stdout.isTTY` pinned and the two consent environment variables cleared,
 * restoring all three whatever happens.
 *
 * EVERY CASE IN THIS FILE GOES THROUGH IT, and the reason is `configure.ts:183`: the branch that
 * opens the interactive prompt is guarded on `process.stdout.isTTY`, which is TRUE when japa is run
 * from a terminal and FALSE when its output is piped. So without pinning, half this file would
 * exercise a different branch depending on how the suite was invoked, and a bare run on a real
 * terminal would reach the live enquirer prompt and BLOCK the suite with no test name attached.
 */
async function withTerminal(isTty: boolean, body: () => Promise<void>): Promise<void> {
  const stdout = process.stdout as { isTTY?: boolean | undefined }
  const hadTty = Object.prototype.hasOwnProperty.call(stdout, 'isTTY')
  const priorTty = stdout.isTTY
  const priorAccept = process.env.LASAGNA_ACCEPT_PERMISSIONS
  const priorNative = process.env.LASAGNA_ALLOW_NATIVE_ADDONS
  stdout.isTTY = isTty
  delete process.env.LASAGNA_ACCEPT_PERMISSIONS
  delete process.env.LASAGNA_ALLOW_NATIVE_ADDONS
  try {
    await body()
  } finally {
    if (hadTty) stdout.isTTY = priorTty
    else delete stdout.isTTY
    if (priorAccept === undefined) delete process.env.LASAGNA_ACCEPT_PERMISSIONS
    else process.env.LASAGNA_ACCEPT_PERMISSIONS = priorAccept
    if (priorNative === undefined) delete process.env.LASAGNA_ALLOW_NATIVE_ADDONS
    else process.env.LASAGNA_ALLOW_NATIVE_ADDONS = priorNative
  }
}

/** One install against a throwaway host, cleaned up in a `finally`. */
async function install(
  options: InstallerOptions,
  assertions: (installer: ReturnType<typeof makeInstaller>) => void | Promise<void>,
  isTty = false
): Promise<void> {
  await withTerminal(isTty, async () => {
    const installer = makeInstaller(options)
    try {
      await configure(installer.command)
      // Awaited INSIDE the try, so the host tree is still on disk while the assertions read it.
      await assertions(installer)
    } finally {
      installer.cleanup()
    }
  })
}

/** The migration name a published filename carries, which is what Lucid's ledger records. */
const nameOf = (file: string) => file.replace(/^\d+_/, '').replace(/\.ts$/, '')

/** Only the migration stub paths, as the relative stub names the installer asked for. */
const migrationStubsAsked = (paths: string[]) =>
  paths.filter((p) => p.startsWith('migrations/')).map((p) => stubMigrationName(basename(p)))

// Widened to `string[]` deliberately. `deriveDefaultMigrationPlan` returns a union of the migration
// ids it knows, and this file compares it against stub names that arrive as plain strings from the
// bundle records and from the stub paths the installer asked for. Narrowing those to the union
// instead would make a name the plan has never carried a COMPILE error here rather than an
// assertion failure, which is the opposite of what these cases are for.
const DEFAULT_PLAN: string[] = [...deriveDefaultMigrationPlan()]

/** A satellite whose ABI matches this core exactly, so no gate has anything to say about it. */
const satelliteFixture = (
  dep: string,
  manifest: Record<string, unknown> = {},
  stubs: string[] = []
): SatelliteFixture => ({
  dep,
  manifest: {
    name: dep.replace(/^@[^/]+\//, ''),
    satelliteApi: SATELLITE_API_VERSION,
    migrations: 'stubs/migrations',
    ...manifest,
  },
  stubs,
})

test.group(
  'configure --list-satellites | a read-only flag, proved by the call that never happened',
  () => {
    test('IT NEVER EVEN CREATES A CODEMODS OBJECT, which is what makes "no write" a measurement', async ({
      assert,
    }) => {
      // `--list-satellites` returns at `configure.ts:49`, BEFORE `createCodemods()` at `:52`. Asserting
      // that the host tree is unchanged would be the weaker claim and the one a plant walks through,
      // because "nothing was written" is true whichever layer declined to write: a fake codemods that
      // records and writes nothing satisfies it with the real decision deleted. What is asserted here
      // is that the installer never obtained the object it would have had to write THROUGH, so every
      // one of the three codemod methods is unreachable for this run by construction.
      await install(
        {
          flags: { 'list-satellites': true },
          satellites: [satelliteFixture('@lasagna-probe/listed')],
        },
        ({ rec, migrations }) => {
          assert.strictEqual(rec.codemodsCreated, 0, 'the read-only flag created a codemods object')
          assert.isEmpty(rec.stubs)
          assert.isEmpty(rec.rc)
          assert.isEmpty(rec.env)
          assert.isEmpty(migrations())
        }
      )
    })

    test('the listing offers every core bundle and every opt-in bundle, and nothing else', async ({
      assert,
    }) => {
      // Both directions. A bundle missing from the listing is a feature no operator can discover, and
      // a line naming something that is in neither record is a `--with=` token that would be reported
      // as unknown by the very next run.
      await install({ flags: { 'list-satellites': true } }, ({ messages }) => {
        const lines = messages('log')
        const offered = lines.filter((l) => /^ {2}\S/.test(l)).map((l) => l.trim())
        for (const name of KNOWN_FEATURES) {
          assert.include(offered, name, `${name} is not offered by --list-satellites`)
        }
        assert.deepEqual(
          offered.filter((o) => !o.includes(' ')),
          [...Object.keys(SATELLITE_BUNDLES), ...Object.keys(OPT_IN_BUNDLES)]
        )
        assert.isAbove(KNOWN_FEATURES.length, 3, 'the feature corpus is trivial')
      })
    })

    test('a host with nothing installed is told so and given the recipe', async ({ assert }) => {
      await install({ flags: { 'list-satellites': true } }, ({ messages }) => {
        const lines = messages('log')
        assert.include(lines, 'Installed external satellites: none found.')
        assert.isTrue(
          lines.some((l) => l.includes('node ace configure @adonisjs-lasagna/sol --with=')),
          'the empty listing gave no way to install one'
        )
      })
    })

    test('an installed satellite is listed by PACKAGE name, slug and prerequisites', async ({
      assert,
    }) => {
      // The package name is what `--with=` takes and the slug is what the manifest calls itself; a
      // listing that printed only one of them would be a listing the operator cannot act on.
      await install(
        {
          flags: { 'list-satellites': true },
          satellites: [
            satelliteFixture('@lasagna-probe/crm', { name: 'crm', requires: ['audit'] }),
          ],
        },
        ({ messages }) => {
          const line = messages('log').find((l) => l.includes('@lasagna-probe/crm'))
          assert.isString(line, 'the installed satellite was not listed at all')
          assert.include(line!, '(crm)')
          assert.include(line!, 'requires: audit')
        }
      )
    })
  }
)

test.group('configure | the core install, which is what a host gets with no flag at all', () => {
  test('THE TENANCY PROVIDER IS REGISTERED BEFORE THE CORE PROVIDER, which is a boot order', async ({
    assert,
  }) => {
    // `#providers/tenancy_provider` is the file this same run publishes and it binds
    // TENANT_REPOSITORY; the core provider resolves that symbol when it boots. AdonisJS boots
    // providers in the order `adonisrc.ts` lists them, so this array IS the boot order and swapping
    // the two lines gives every host a container resolution error on its first boot. One rc edit,
    // because `addProvider` is called twice inside a single `updateRcFile` callback and a second
    // call would re-parse and rewrite the host's file.
    await install({ flags: { with: '' } }, ({ rec }) => {
      assert.lengthOf(rec.rc, 1)
      assert.deepEqual(rec.rc[0]!.providers, [
        '#providers/tenancy_provider',
        '@adonisjs-lasagna/sol/providers/sol_provider',
      ])
      assert.deepEqual(rec.rc[0]!.commands, ['@adonisjs-lasagna/sol/commands'])
    })
  })

  test('THE ENV KEYS ARE DECLARED BEFORE THE CONFIG FILE THAT READS THEM IS WRITTEN', async ({
    assert,
  }) => {
    // Ordering, and it is the whole content of `configure.ts:63-78`. AdonisJS types `env.get()` off
    // the host's `start/env.ts`, so a key that is not declared there is a COMPILE ERROR in the very
    // file the next call publishes. Declared after, the host's first `tsc` fails on a file it did
    // not write. The two indices are compared rather than the presence of both calls, because
    // presence is what a reordering keeps.
    await install({ flags: { with: '' } }, ({ rec, stubPaths }) => {
      assert.lengthOf(rec.env, 1)
      assert.deepEqual(rec.env[0]!.variables, ENV_VALIDATIONS)
      assert.include(rec.env[0]!.leadingComment, '@adonisjs-lasagna/sol')
      const configAt = stubPaths().indexOf('config/multitenancy.stub')
      assert.isAbove(configAt, -1, 'the config file was never published')
      // The env call is recorded before any stub at all, which is the strongest reading available:
      // the config stub is the FIRST stub the installer asks for.
      assert.strictEqual(configAt, 0, 'the config file is not the first thing published')
    })
  })

  test('A HOST WITH NO start/env.ts GETS A HINT NAMING EVERY KEY AND STILL GETS ITS INSTALL', async ({
    assert,
  }) => {
    // The seam at `configure.ts:68` is reached through a cast and is wrapped in a try/catch, so the
    // failure mode is a best-effort one by design. What must hold is that the hint is actionable:
    // every key the published config reads has to appear in it, because the operator's only way out
    // is to declare them by hand. And the install must CONTINUE: a host with a non-standard
    // `start/env.ts` gets a working install with a warning, not a half-written one.
    await install(
      { flags: { with: '' }, envValidationsThrow: 'no env file here' },
      ({ messages, stubPaths, migrations }) => {
        const warning = messages('warning').find((m) => m.includes('could not add env validations'))
        assert.isString(warning, 'a failing env seam said nothing')
        assert.include(warning!, 'no env file here')
        for (const key of Object.keys(ENV_VALIDATIONS)) {
          assert.include(warning!, key, `${key} is read by the config and not in the hint`)
        }
        assert.include(stubPaths(), 'config/multitenancy.stub')
        assert.include(migrations(), '0000000000000_create_tenants_table.ts')
      }
    )
  })

  test('the three scaffold files are published when absent, each from its own stub', async ({
    assert,
  }) => {
    await install({ flags: { with: '' } }, ({ stubPaths }) => {
      assert.isNotEmpty(CORE_SCAFFOLD)
      for (const scaffold of CORE_SCAFFOLD) {
        assert.include(stubPaths(), scaffold.stub, `${scaffold.path} was not scaffolded`)
      }
    })
  })

  test('A FILE THE HOST ALREADY HAS IS SKIPPED BY NAME AND NEVER REPUBLISHED', async ({
    assert,
  }) => {
    // The re-run promise for the three files a host EDITS. The real codemod would skip them anyway,
    // since it runs with `overwriteExisting = false`, so what this holds is the installer's own
    // decision rather than the framework's: it asks `fileExists` first and never requests the stub,
    // and it says which path it skipped. The weaker assertion, that the host's file still has its
    // contents, is true whichever layer declined to overwrite it.
    await withTerminal(false, async () => {
      const installer = makeInstaller({ flags: { with: '' } })
      try {
        const kept = CORE_SCAFFOLD[0]!
        const target = join(installer.hostRoot, kept.path)
        mkdirSync(join(target, '..'), { recursive: true })
        writeFileSync(target, '// the host edited this\n', 'utf8')
        await configure(installer.command)
        assert.notInclude(installer.stubPaths(), kept.stub, `${kept.path} was republished`)
        const skip = installer.messages('info').find((m) => m.includes(kept.path))
        assert.isString(skip, 'the skip was silent')
        assert.include(skip!, 'already exists')
        for (const other of CORE_SCAFFOLD.slice(1)) {
          assert.include(installer.stubPaths(), other.stub, `${other.path} was skipped too`)
        }
      } finally {
        installer.cleanup()
      }
    })
  })

  test('THE TENANTS MIGRATION IS PUBLISHED FIRST, AT A FIXED PREFIX, AND BEFORE ANY FEATURE GATE', async ({
    assert,
  }) => {
    // `create_tenants_table` is not a feature: it is the table `request.tenant()` and every command
    // pivot on, and its stub names its own output `0000000000000_create_tenants_table.ts` rather
    // than a timestamp. The fixed prefix is load-bearing in both directions. It must sort FIRST,
    // because `--with=maintenance` publishes a migration that ALTERs that table, and it must be
    // STABLE, because `filterAlreadyPublished` is what makes a second run skip it.
    await install({ flags: { with: 'maintenance' } }, ({ migrations, stubPaths }) => {
      const files = migrations()
      assert.strictEqual(files[0], '0000000000000_create_tenants_table.ts')
      assert.strictEqual(
        migrationStubsAsked(stubPaths())[0],
        'create_tenants_table',
        'the tenants table is not the first migration asked for'
      )
      assert.include(files.map(nameOf), 'add_maintenance_to_tenants_table')
    })
  })

  test('THE DEFAULT PLAN IS PUBLISHED WHOLE AND IN THE ORDER THE PLAN DECLARES', async ({
    assert,
  }) => {
    // ISO-09's default install: the shared plane's backstop, SCP-05's ledger and ISO-13's functions
    // go out with no `--with` asked for, because a satellite's first backoffice migration is written
    // either against a backstop it can assume or against one it must not. The order is a DEPENDENCY
    // order and `default_migration_plan.ts:74` says so in those words: the policies name functions
    // an earlier step creates, and the append route's grants name a table the first step creates.
    //
    // THIS CASE USED TO SORT BOTH SIDES AND SAY WHY IT HAD TO, and that comment is the defect's own
    // description: the installer published this plan with no `snapshotMigrationDir` /
    // `finalizeNewMigrations` pair around it, unlike the feature batch at `configure.ts:305-309`, so
    // every file carried whatever `${Date.now()}` its stub rendered with, the steps tied inside one
    // millisecond, and Lucid broke the tie alphabetically. Measured over forty bare installs, 32
    // left a directory whose sorted order is NOT the plan's. It was reported as a defect rather than
    // asserted, because the assertion below would have been red on the shipped tree.
    //
    // The installer seals the plan now, so the two sides compare IN ORDER. What that is worth is
    // readable off the alphabet: sorted by name the plan becomes `create_platform_plane_functions`,
    // `create_platform_session_ledger`, `create_tenant_audit_logs_table`, `create_worm_ledger_table`,
    // which runs ISO-13's functions FIRST, ahead of the two chain relations whose policies name them
    // and ahead of the session ledger. `default_migration_plan.ts:85-90` says what that costs in the
    // engine's own error codes: `42883` for a policy whose `USING` names a function that does not
    // exist yet, and `42P01` on the first `ALTER TABLE` of a relation nobody has created. So the
    // repair makes a claim in that module's docblock TRUE rather than adding a new one: it already
    // said this array IS the execution order because `finalizeNewMigrations` seals it, and nothing
    // sealed it.
    // THE CLOCK IS FROZEN AND THAT IS THE WHOLE WITNESS. With it frozen the unsealed loop gives
    // every plan file the same prefix, so the directory sorts by NAME, which is the state the 32
    // installs were in. With the seal the order is the plan's whatever the clock says, and that
    // independence is the guarantee. A first version of this case read the real clock and watched
    // the stamps instead, and it passed with the seal deleted; see `InstallerOptions.clock`.
    const FROZEN = 1_700_000_000_000
    await install({ flags: { with: '' }, clock: () => FROZEN }, ({ stubPaths, migrations }) => {
      assert.isNotEmpty(DEFAULT_PLAN, 'the derived plan is empty, so this case tests nothing')
      assert.isAbove(DEFAULT_PLAN.length, 1, 'a one-step plan has no order to get wrong')
      assert.deepEqual(migrationStubsAsked(stubPaths()), ['create_tenants_table', ...DEFAULT_PLAN])
      assert.deepEqual(
        migrations().map(nameOf),
        ['create_tenants_table', ...DEFAULT_PLAN],
        'the order on disk, which is the only order `migration:run` reads, is not the plan order'
      )
      // And the alphabet is what it would have been, stated so the case carries its own control: if
      // the plan ever becomes alphabetical this assertion fails and the one above stops meaning
      // anything, which is a stale witness telling the truth about itself.
      assert.notDeepEqual(
        [...DEFAULT_PLAN],
        [...DEFAULT_PLAN].sort(),
        'the plan is in alphabetical order, so a tie would produce the right order by accident'
      )
    })
  })

  test('THE TENANTS PREFIX SURVIVES THE SEAL, WHICH IS WHY THE SNAPSHOT IS TAKEN WHERE IT IS', async ({
    assert,
  }) => {
    // The other half of the same edit, and the one a snapshot taken one line too early breaks.
    // `create_tenants_table` renders its own `0000000000000_` prefix and `--with=maintenance`
    // publishes an ALTER against that table, so it must sort first for ever. `finalizeNewMigrations`
    // re-stamps everything the batch emitted that is NOT in `before`, so the snapshot has to be
    // taken AFTER the tenants publish. Taken before it, the tenants file joins the batch, gets
    // `base + 0` like any other member, and the fixed prefix is gone.
    const FROZEN = 1_700_000_000_000
    await install({ flags: { with: '' }, clock: () => FROZEN }, ({ migrations }) => {
      const files = migrations()
      assert.strictEqual(
        files[0],
        '0000000000000_create_tenants_table.ts',
        'the tenants migration lost its fixed zero prefix, so the seal re-stamped the snapshot'
      )
      const stamps = files.slice(1).map((f) => Number(f.replace(/_.*$/, '')))
      assert.strictEqual(
        new Set(stamps).size,
        stamps.length,
        'two plan migrations carry the same timestamp, which is the tie Lucid breaks alphabetically'
      )
      assert.isTrue(
        stamps.every((s) => s > FROZEN - 1),
        'the batch was stamped below the clock, so `base` did not clear the directory'
      )
    })
  })

  test('A BARE NON-INTERACTIVE RUN PUBLISHES NO FEATURE AND REPORTS EXACTLY THAT', async ({
    assert,
  }) => {
    // The CI posture. Every core satellite bundle is experimental and its migrations create
    // backoffice tables, so a piped install must scaffold nothing the operator did not ask for. The
    // report is asserted on the `info` channel and the exit code is asserted ABSENT, because this is
    // the one "nothing happened" that is a success.
    await install({ flags: { with: '' } }, ({ messages, exitCodeOf, stubPaths }) => {
      assert.isUndefined(exitCodeOf(), 'a clean bare install set a failing exit code')
      assert.isTrue(
        messages('info').some((m) => m.includes('no features selected')),
        'the installer did not say it published no features'
      )
      // The comparison is against the default plan rather than against nothing, because two of the
      // bundle stubs ARE in the plan: `create_tenant_audit_logs_table` is sol's own chain relation
      // and `enable_rls_backoffice_isolation` is the shared plane's policy migration. What must
      // hold is that nothing OUTSIDE the plan is published, which is the operator's promise.
      const beyondThePlan = migrationStubsAsked(stubPaths()).filter(
        (n) => n !== 'create_tenants_table' && !DEFAULT_PLAN.includes(n)
      )
      assert.isEmpty(beyondThePlan, `a bare run published ${beyondThePlan.join(', ')}`)
      for (const stub of [...Object.values(SATELLITE_BUNDLES), ...Object.values(OPT_IN_BUNDLES)]
        .flat()
        .filter((s) => !DEFAULT_PLAN.includes(s))) {
        assert.notInclude(
          migrationStubsAsked(stubPaths()),
          stub,
          `${stub} was published without being asked for`
        )
      }
    })
  })

  test('TWO SATELLITES WHOSE SLUGS COLLIDE ARE BOTH REFUSED, BY NAME, AND NEITHER IS PUBLISHED', async ({
    assert,
  }) => {
    // `migrationSlug` folds every run of non-alphanumerics to one underscore, so `@acme/data-sync`
    // and `@acme/data_sync` are both `acme_data_sync`. That slug is what namespaces an emitted
    // migration as `<ts>_<slug>__<stub>.ts` AND what `isStubPublished` matches, so the second of the
    // two publishes into a namespace the first already occupies: its stub is read as already
    // published, reported as skipped on the info channel, and its table is never created. From the
    // inside the install looks exactly like a re-run, which is why nothing could notice.
    //
    // BOTH are refused rather than the second, because picking a winner by iteration order is a
    // decision no operator asked for, and the message names both packages and the namespace. The
    // refusal lives in the loop rather than in the slug for a measured reason carried where the code
    // is: an injective slug would change the filename every existing install already carries, so the
    // next `configure` would recognize none of them and republish every satellite migration on every
    // host. The collision only matters when both packages are selected into one host, which is a
    // question this loop can answer for free.
    await install(
      {
        flags: { with: '@acme/data-sync,@acme/data_sync' },
        satellites: [
          satelliteFixture('@acme/data-sync', {}, ['create_sync_state_table.stub']),
          satelliteFixture('@acme/data_sync', {}, ['create_sync_state_table.stub']),
        ],
      },
      ({ messages, exitCodeOf, migrations, rec }) => {
        const error = messages('error').find((m) => m.includes('acme_data_sync'))
        assert.isString(error, 'the collision was not reported at all')
        assert.include(error!, '@acme/data-sync')
        assert.include(error!, '@acme/data_sync')
        assert.strictEqual(exitCodeOf(), 1, 'a refused pair reported a successful install')
        // The strongest half: NEITHER satellite reached the host. Asserting only that one migration
        // is absent would be true of the shipped behaviour too, where the second was skipped.
        assert.isEmpty(
          migrations().filter((f) => f.includes('acme_data_sync')),
          'a colliding satellite published a migration anyway'
        )
        assert.isEmpty(
          rec.rc.filter((entry) => entry.providers.some((p) => p.includes('data'))),
          'a refused satellite was still registered in adonisrc.ts'
        )
      }
    )
  })

  test('TWO SATELLITES WHOSE SLUGS DIFFER ARE BOTH PUBLISHED, which is what makes the refusal narrow', async ({
    assert,
  }) => {
    // The control beside the case above. Without it the refusal could be "refuse whenever two
    // satellites are selected" and the assertions up there would all still hold.
    await install(
      {
        flags: { with: '@acme/data-sync,@acme/other-thing' },
        satellites: [
          satelliteFixture('@acme/data-sync', {}, ['create_sync_state_table.stub']),
          satelliteFixture('@acme/other-thing', {}, ['create_other_table.stub']),
        ],
      },
      ({ exitCodeOf, migrations }) => {
        assert.isUndefined(exitCodeOf(), 'two distinct satellites were refused')
        assert.lengthOf(
          migrations().filter((f) => f.includes('acme_data_sync')),
          1
        )
        assert.lengthOf(
          migrations().filter((f) => f.includes('acme_other_thing')),
          1
        )
      }
    )
  })

  test('TWO BUNDLE STUBS ARE IN THE DEFAULT PLAN, so asking for them publishes nothing new', async ({
    assert,
  }) => {
    // Measured rather than reasoned about, and it corrects a docblock. `OPT_IN_BUNDLES`'s own
    // comment at `boot/configure_support.ts:79-84` says `rls-backoffice` is NEVER published by
    // default and must be requested, and `deriveDefaultMigrationPlan` pushes
    // `enable_rls_backoffice_isolation` on every PostgreSQL host as the armed shared plane's policy
    // migration, so a bare install already has it. `create_tenant_audit_logs_table` is the same
    // story from the `audit` side, which `default_migration_plan.ts:98` does say out loud.
    //
    // The assertion is the one that matters either way: whichever of the two publishes it, it is
    // published EXACTLY ONCE, and the operator who asks for it a second time is told it was already
    // there rather than being handed a duplicate `CREATE TABLE` that fails `migration:run`.
    for (const feature of ['audit', 'rls-backoffice']) {
      await install({ flags: { with: feature } }, ({ migrations, messages }) => {
        const stub = resolveMigrationStubs([feature])[0]!
        assert.include(DEFAULT_PLAN, stub, `${stub} left the default plan, so this case is stale`)
        assert.lengthOf(
          migrations().filter((f) => nameOf(f) === stub),
          1,
          `${stub} was published twice`
        )
        assert.isTrue(
          messages('info').some((m) => m.includes('skipped already-published') && m.includes(stub)),
          `--with=${feature} did not report ${stub} as already published`
        )
      })
    }
  })

  test('A SECOND RUN PUBLISHES NO MIGRATION AT ALL AND NAMES EVERY ONE IT SKIPPED', async ({
    assert,
  }) => {
    // Idempotence, which is the installer's central promise: every migration stub emits
    // `${Date.now()}_<name>.ts`, so the codemod's own "file exists" skip can never fire and a second
    // run would write a duplicate of every table-creating migration. `migration:run` then fails on
    // the second copy. Asserted through the recording seam rather than by counting files, because a
    // directory with the same number of files in it is also what a run that overwrote them leaves.
    await withTerminal(false, async () => {
      const first = makeInstaller({ flags: { with: 'audit,rls' } })
      try {
        await configure(first.command)
        const after = first.migrations()
        assert.isAbove(after.length, DEFAULT_PLAN.length, 'the first run published too little')

        // The re-run is a fresh command over a host that already carries the first run's
        // migrations, which is what `node ace configure` twice looks like. A second throwaway host
        // seeded with the first run's filenames is used rather than the first host itself, so the
        // case cannot pass because two commands happened to share a mutable recorder.
        const again = makeInstaller({ flags: { with: 'audit,rls' } })
        try {
          rmSync(again.migrationsDir, { recursive: true, force: true })
          mkdirSync(again.migrationsDir, { recursive: true })
          for (const file of after) writeFileSync(join(again.migrationsDir, file), '//\n', 'utf8')
          await configure(again.command)
          assert.isEmpty(
            migrationStubsAsked(again.stubPaths()),
            'a re-run asked for a migration stub again'
          )
          assert.deepEqual(again.migrations(), after, 'a re-run changed the migrations directory')
          const skipped = again.messages('info').join('\n')
          for (const name of DEFAULT_PLAN) {
            assert.include(skipped, `skipped already-published migration: ${name}`)
          }
          assert.include(skipped, 'skipped already-published migrations (re-run safe)')
        } finally {
          again.cleanup()
        }
      } finally {
        first.cleanup()
      }
    })
  })

  test('the migrations directory is the app`s own, and `database/migrations` only as a fallback', async ({
    assert,
  }) => {
    // A real `Application` has `migrationsPath`, so the `makePath('database', 'migrations')` arm at
    // `configure.ts:410` is only reachable with an app that omits it. Both arms are exercised,
    // because a fallback that disagreed with the real accessor would publish into a directory
    // `migration:run` does not read: the install would report success and create no table.
    await install(
      { flags: { with: '' }, migrationsPathAt: 'db/own_migrations' },
      ({ hostRoot }) => {
        assert.isTrue(existsSync(join(hostRoot, 'db/own_migrations')))
        const files = readdirSync(join(hostRoot, 'db/own_migrations'))
        assert.isNotEmpty(files, 'nothing was published into the app`s own migrations path')
      }
    )
    await install({ flags: { with: '' }, noMigrationsPath: true }, ({ hostRoot }) => {
      const files = readdirSync(join(hostRoot, 'database', 'migrations'))
      assert.isNotEmpty(files, 'the fallback published nothing')
      assert.include(files.map(nameOf), 'create_tenants_table')
    })
  })

  test('a command with no `parsed` at all reads as "no flags" and still installs the core', async ({
    assert,
  }) => {
    // `configure.ts:41` reads `(command as any).parsed?.flags ?? {}`, so the absence is handled. Off
    // a TTY that lands in the bare arm, which is the posture a programmatic caller should get.
    await install({ noParsed: true }, ({ migrations, rec, exitCodeOf }) => {
      assert.include(migrations(), '0000000000000_create_tenants_table.ts')
      assert.isEmpty(rec.prompts, 'a non-interactive caller was prompted')
      assert.isUndefined(exitCodeOf())
    })
  })
})

test.group('configure --with | what the operator asked for, and what they are told back', () => {
  test('AN UNKNOWN FEATURE IS REPORTED BY NAME WITH THE KNOWN LIST, and publishes nothing', async ({
    assert,
  }) => {
    // A typo is the commonest way this flag is wrong, and the operator's only clue is this line. The
    // known list is asserted to be IN it, because a message that says a name is unknown without
    // saying what is known leaves the reader to guess.
    //
    // AND THE EXIT CODE IS ASSERTED NOW, which it was not: this case carried a paragraph measuring
    // that a run whose every requested feature was unknown exited ZERO, because nothing between
    // `configure.ts:176` and the return at `:290` wrote `exitCode` while the four external-satellite
    // refusals did. `configure --with=audt` was a successful install that published nothing the
    // operator asked for, and a CI pipeline reading the exit code could not tell it from
    // `--with=audit`. The warning is still a warning and the recognized features are still
    // published, which is what a non-zero code beside published output means: a partial run.
    await install({ flags: { with: 'audt,alsonope' } }, ({ messages, stubPaths, exitCodeOf }) => {
      const warning = messages('warning').find((m) => m.includes('unknown feature'))
      assert.isString(warning, 'an unknown feature was skipped in silence')
      assert.include(warning!, 'audt')
      assert.include(warning!, 'alsonope')
      for (const known of KNOWN_FEATURES) assert.include(warning!, known)
      assert.deepEqual(migrationStubsAsked(stubPaths()), ['create_tenants_table', ...DEFAULT_PLAN])
      assert.strictEqual(
        exitCodeOf(),
        1,
        'a run that published none of the features it was asked for reported success'
      )
    })
  })

  test('the unknown report names the satellites that ARE installed, so the operator can see the gap', async ({
    assert,
  }) => {
    await install(
      {
        flags: { with: 'nope' },
        satellites: [satelliteFixture('@lasagna-probe/here')],
      },
      ({ messages }) => {
        const warning = messages('warning').find((m) => m.includes('unknown feature'))
        assert.isString(warning)
        assert.include(warning!, 'Installed satellites: @lasagna-probe/here')
      }
    )
  })

  test('A LEGACY SHORT NAME GETS AN INSTALL RECIPE RATHER THAN AN "unknown feature"', async ({
    assert,
  }) => {
    // `--with=billing` was a core feature before billing left for its own package, so the token is a
    // thing hosts have in their scripts. Reported as unknown it reads as a removed feature; reported
    // this way it reads as a package to install, which is what it is.
    await install({ flags: { with: 'billing' } }, ({ messages, exitCodeOf }) => {
      const warning = messages('warning').find((m) => m.includes('billing'))
      assert.isString(warning, 'a legacy alias was reported as nothing at all')
      assert.include(warning!, '@adonisjs-lasagna/billing')
      assert.include(warning!, 'npm install @adonisjs-lasagna/billing')
      assert.notInclude(
        messages('warning').join('\n'),
        'unknown feature',
        'a known legacy alias was also reported as unknown'
      )
      // The recipe is friendlier than "unknown feature" and the RUN is still one that published
      // nothing the operator asked for, so it reports the same failure. The two arms were split in
      // the message and shared an exit code of zero, which made the friendlier one the quieter one.
      assert.strictEqual(
        exitCodeOf(),
        1,
        'a feature that now ships as a package nobody installed reported a successful install'
      )
    })
  })

  test('A PROTOTYPE KEY PUBLISHES NOTHING AND DOES NOT CRASH THE INSTALL', async ({ assert }) => {
    // `OFFICIAL_SATELLITE_ALIASES` is a plain object literal read with `[token]` at
    // `configure.ts:166` and tested for TRUTH, so `--with=toString` finds
    // `Object.prototype.toString`, a function, and the branch for "this feature moved to a package"
    // is taken for a token that moved nowhere. Measured: the operator is told
    // `"toString" now ships as function toString() { [native code] }. Install it (npm install
    // function toString() { ... })`, and the field is typed `string` while holding a function.
    //
    // The assertion is written to survive the repair rather than to pin that text, which is the same
    // footing `configure_feature_selection.spec.ts` puts the sibling table on: what MUST hold is
    // that a key nobody declared cannot become a published migration and cannot abort the install
    // half-done. An `Object.hasOwn` guard moves these tokens to the "unknown feature" line and both
    // assertions stay green.
    for (const token of ['toString', 'constructor', 'valueOf']) {
      await install({ flags: { with: token } }, ({ stubPaths, messages, migrations }) => {
        assert.deepEqual(
          migrationStubsAsked(stubPaths()),
          ['create_tenants_table', ...DEFAULT_PLAN],
          `--with=${token} published something`
        )
        assert.include(
          messages().join('\n'),
          token,
          `--with=${token} was neither published nor reported`
        )
        assert.include(migrations(), '0000000000000_create_tenants_table.ts')
      })
    }
  })

  test('AN EMPTY --with= IS AN ANSWER: ON A TTY THE PROMPT IS STILL NOT OPENED', async ({
    assert,
  }) => {
    // `parseWithFlag('')` returns `[]`, which is TRUTHY, so the flag branch is taken and the prompt
    // at `configure.ts:183` is skipped. That is what lets a script run `configure --with=` on a
    // terminal without blocking. Run with the TTY pinned TRUE, because off one the prompt is
    // unreachable anyway and the case would pass for the wrong reason.
    await install(
      { flags: { with: '' } },
      ({ rec, messages }) => {
        assert.isEmpty(rec.prompts, 'an empty --with= opened the interactive prompt')
        assert.isTrue(messages('info').some((m) => m.includes('no features selected')))
      },
      true
    )
  })

  test('A MISSING FLAG IS WHAT OPENS THE PROMPT, AND ONLY ON A TTY', async ({ assert }) => {
    // Both arms in one case, because the distinction is the whole mechanism: `null` from
    // `parseWithFlag` means the operator has not answered, and whether they are ASKED depends on
    // whether anybody is watching. Off a TTY the same input must publish nothing and ask nothing,
    // which is what keeps a piped install from hanging on a prompt nobody can see.
    await install(
      { flags: {}, satellites: [satelliteFixture('@lasagna-probe/offered')] },
      ({ rec }) => {
        assert.lengthOf(rec.prompts, 1)
        assert.deepEqual(rec.prompts[0]!.choices, [...ALL_FEATURES, '@lasagna-probe/offered'])
        assert.deepEqual(rec.prompts[0]!.options, { default: [] })
        assert.include(rec.prompts[0]!.message, 'Select features')
      },
      true
    )
    await install(
      { flags: {}, satellites: [satelliteFixture('@lasagna-probe/offered')] },
      ({ rec, messages }) => {
        assert.isEmpty(rec.prompts, 'a piped install was prompted')
        assert.isTrue(messages('info').some((m) => m.includes('no features selected')))
      },
      false
    )
  })

  test('NOTHING IS PRESELECTED AT THE PROMPT, because publishing a satellite is an opt-in', async ({
    assert,
  }) => {
    // The default is asserted as the empty array rather than merely as falsy. An operator holding
    // enter through an install is the commonest way a multi-select is answered, and a preselected
    // bundle would create backoffice tables nobody chose.
    await install(
      { flags: {} },
      ({ rec }) => {
        assert.deepEqual(rec.prompts[0]!.options, { default: [] })
      },
      true
    )
  })

  test('what is PICKED at the prompt is what is published, core and external alike', async ({
    assert,
  }) => {
    await install(
      {
        flags: {},
        picks: ['audit', '@lasagna-probe/picked'],
        satellites: [
          satelliteFixture('@lasagna-probe/picked', { provider: '@lasagna-probe/picked/p' }, [
            '0001_create_picked.stub',
          ]),
        ],
      },
      ({ rec, messages, migrations }) => {
        assert.include(
          migrationStubsAsked(rec.stubs.map((s) => s.stubPath)),
          'create_tenant_audit_logs_table'
        )
        assert.include(migrations().map(nameOf), 'lasagna_probe_picked__create_picked')
        assert.deepEqual(rec.rc[1]!.providers, ['@lasagna-probe/picked/p'])
        assert.isTrue(
          messages('info').some((m) => m.includes('published satellite: @lasagna-probe/picked'))
        )
      },
      true
    )
  })

  test('a pick that is neither a core feature nor an installed satellite is dropped', async ({
    assert,
  }) => {
    // The prompt's own choices come from this installer, so a token that is in neither vocabulary
    // can only arrive from a caller, and the loop at `configure.ts:190-200` has to be total over
    // what it is given. Asserted because the else-arm's `satIndex.get(p)` returns `undefined` and
    // the code reads it rather than asserting it.
    await install(
      { flags: {}, picks: ['audit', 'not-a-thing'] },
      ({ messages, exitCodeOf }) => {
        assert.isTrue(messages('info').some((m) => m.includes('published core migrations: audit')))
        assert.isUndefined(exitCodeOf())
      },
      true
    )
  })

  test('THE EXPERIMENTAL NOTICE FIRES FOR A SATELLITE BUNDLE AND NOT FOR A HARDENING BUNDLE', async ({
    assert,
  }) => {
    // Both directions, and the split is the one `SATELLITE_BUNDLES` versus `OPT_IN_BUNDLES` carries:
    // an experimental bundle may change in a minor release and the operator has to be told, while
    // `rls` is a hardening migration the operator asked for by name and warning about its stability
    // would train them to ignore the channel.
    await install({ flags: { with: 'audit' } }, ({ messages }) => {
      assert.isTrue(
        messages('warning').some((m) => m.includes('experimental satellites: audit')),
        'an experimental bundle was published without the notice'
      )
      assert.isTrue(messages('log').some((m) => m.includes('reference/stability')))
    })
    await install({ flags: { with: 'rls' } }, ({ messages }) => {
      assert.isFalse(
        messages('warning').some((m) => m.includes('experimental satellites')),
        'an opt-in hardening bundle was reported as experimental'
      )
    })
  })

  test('the two bundles that touch host-owned schema print their required follow-up', async ({
    assert,
  }) => {
    // `enable_rls_tenant_isolation` ships with placeholder table names and FAILS `migration:run`
    // as published, and `add_maintenance_to_tenants_table` ALTERs the host's own `tenants` table.
    // Both of those are things the operator has to act on before running the migration, so the
    // reminder is part of the publish rather than documentation.
    await install({ flags: { with: 'rls,maintenance' } }, ({ messages }) => {
      const log = messages('log').join('\n')
      assert.include(log, 'Row-Level Security hardening')
      assert.include(log, '_enable_rls_tenant_isolation.ts')
      assert.include(log, 'Maintenance mode')
      assert.include(log, 'ALTERS your central `tenants` table')
    })
  })

  test('THE FEATURE BATCH IS RE-STAMPED TO RUN AFTER EVERYTHING ALREADY PUBLISHED', async ({
    assert,
  }) => {
    // This is the one ordering guarantee the installer DOES seal, and it is sealed by
    // `finalizeNewMigrations`, which re-stamps the batch from `max(Date.now(), highest + 1)`. Two
    // things have to hold and both are asserted. The batch sorts after the whole default plan,
    // because `add_maintenance_to_tenants_table` ALTERs a table the plan's `create_tenants_table`
    // made. And within the batch, the order is `resolveMigrationStubs`'s order, which is the
    // selection order: a bundle whose `alter` ran before its `create` is a failed install.
    await install({ flags: { with: 'maintenance,rls,audit-chain' } }, ({ migrations }) => {
      const requested = resolveMigrationStubs(['maintenance', 'rls', 'audit-chain'])
      assert.lengthOf(requested, 3, 'the batch is too small to have an order')
      const sorted = migrations().map(nameOf)
      const batchAt = requested.map((name) => sorted.indexOf(name))
      for (const [i, at] of batchAt.entries()) {
        assert.isAbove(at, -1, `${requested[i]} was not published`)
      }
      assert.deepEqual(
        [...batchAt].sort((a, b) => a - b),
        batchAt,
        'the batch does not run in the order it was requested'
      )
      const planAt = ['create_tenants_table', ...DEFAULT_PLAN].map((n) => sorted.indexOf(n))
      assert.isAbove(
        Math.min(...batchAt),
        Math.max(...planAt),
        'a requested feature migration sorts before the default plan it depends on'
      )
    })
  })
})

test.group('configure | a refusal is never reported as a clean no-op', () => {
  test('A MISSING SATELLITE DEPENDENCY REFUSES THE BATCH, SETS THE EXIT CODE AND SAYS SO', async ({
    assert,
  }) => {
    // Three channels and all three are asserted, because they answer three different readers. The
    // error names the package and the command that fixes it, for the operator. The exit code is the
    // only thing a CI pipeline reads. And the closing line has to be the ERROR rather than the clean
    // `no features selected` info, which is the whole purpose of the `externalBatchFailed` flag at
    // `configure.ts:210`: without it a refused batch reports the same sentence as a deliberate
    // feature-free install.
    await install(
      {
        flags: { with: '@lasagna-probe/needy' },
        satellites: [
          satelliteFixture('@lasagna-probe/needy', { dependsOn: ['@lasagna-probe/absent'] }, [
            '0001_create_needy.stub',
          ]),
        ],
      },
      ({ messages, exitCodeOf, rec, migrations }) => {
        assert.strictEqual(exitCodeOf(), 1, 'a refused batch reported a successful exit')
        const errors = messages('error')
        assert.isTrue(errors.some((m) => m.includes('@lasagna-probe/absent')))
        assert.isTrue(errors.some((m) => m.includes('npm install @lasagna-probe/absent')))
        assert.isTrue(errors.some((m) => m.includes('refusing to configure external satellites')))
        assert.isTrue(errors.some((m) => m.includes('no external satellites were configured')))
        assert.isFalse(
          messages('info').some((m) => m.includes('no features selected')),
          'a refused batch reported the clean no-op sentence'
        )
        assert.lengthOf(rec.rc, 1, 'a refused satellite reached adonisrc.ts')
        assert.notInclude(migrations().map(nameOf).join(','), 'needy')
      }
    )
  })

  test('A DEPENDENCY CYCLE IS REPORTED AS A CYCLE, with the packages in it', async ({ assert }) => {
    await install(
      {
        flags: { with: '@lasagna-probe/a' },
        satellites: [
          satelliteFixture('@lasagna-probe/a', { dependsOn: ['@lasagna-probe/b'] }, [
            '0001_a.stub',
          ]),
          satelliteFixture('@lasagna-probe/b', { dependsOn: ['@lasagna-probe/a'] }, [
            '0001_b.stub',
          ]),
        ],
      },
      ({ messages, exitCodeOf }) => {
        assert.strictEqual(exitCodeOf(), 1)
        const cycle = messages('error').find((m) => m.includes('cycle'))
        assert.isString(cycle, 'a dependency cycle was not reported as one')
        assert.include(cycle!, '@lasagna-probe/a')
        assert.include(cycle!, '@lasagna-probe/b')
      }
    )
  })

  test('A SATELLITE THAT NEEDS A NEWER CORE IS NEVER WIRED, and the reason is an error', async ({
    assert,
  }) => {
    // The ABI gate runs BEFORE any of the satellite's code is wired, so what must hold is that no
    // stub of its own was published and no provider of its own reached `adonisrc.ts`. Asserted on
    // the recorded calls rather than on the host tree, because a satellite with no migrations leaves
    // an empty directory either way.
    await install(
      {
        flags: { with: '@lasagna-probe/future' },
        satellites: [
          satelliteFixture(
            '@lasagna-probe/future',
            { satelliteApi: SATELLITE_API_VERSION + 1, provider: '@lasagna-probe/future/p' },
            ['0001_create_future.stub']
          ),
        ],
      },
      ({ messages, exitCodeOf, rec }) => {
        assert.strictEqual(exitCodeOf(), 1)
        const error = messages('error').find((m) => m.includes('Satellite ABI'))
        assert.isString(error, 'an incompatible satellite was refused in silence')
        assert.include(error!, `v${SATELLITE_API_VERSION + 1}`)
        assert.include(error!, `this core provides v${SATELLITE_API_VERSION}`)
        assert.lengthOf(rec.rc, 1, 'a refused satellite was registered in adonisrc.ts')
        assert.isEmpty(
          rec.stubs.filter((s) => s.stubPath.includes('future')),
          'a refused satellite published a migration'
        )
      }
    )
  })

  test('A VERSION RANGE MISMATCH IS ADVISORY: it warns and the satellite is still wired', async ({
    assert,
  }) => {
    // The division asserted from the other side. A range check against an installed version is
    // best-effort, so treating it as a refusal would refuse installs that work; treating it as
    // silence would hide the one clue available when they do not. Warning plus wiring is the
    // posture, and the exit code must stay clean or CI cannot tell it from a real refusal.
    await install(
      {
        flags: { with: '@lasagna-probe/top' },
        satellites: [
          satelliteFixture('@lasagna-probe/base', { provider: '@lasagna-probe/base/p' }, [
            '0001_create_base.stub',
          ]),
          satelliteFixture(
            '@lasagna-probe/top',
            {
              dependsOn: [{ pkg: '@lasagna-probe/base', range: '^9.0.0' }],
              provider: '@lasagna-probe/top/p',
            },
            ['0001_create_top.stub']
          ),
        ],
      },
      ({ messages, exitCodeOf, rec, migrations }) => {
        assert.isUndefined(exitCodeOf(), 'an advisory range mismatch failed the install')
        const warning = messages('warning').find((m) => m.includes('^9.0.0'))
        assert.isString(warning, 'a range mismatch was silent')
        assert.include(warning!, '1.0.0 is installed')
        // The dependency is pulled into the selection and ordered FIRST, so its provider boots
        // before the satellite that needs it.
        assert.deepEqual(
          rec.rc.slice(1).map((e) => e.providers),
          [['@lasagna-probe/base/p'], ['@lasagna-probe/top/p']]
        )
        const names = migrations().map(nameOf)
        assert.isBelow(
          names.indexOf('lasagna_probe_base__create_base'),
          names.indexOf('lasagna_probe_top__create_top'),
          'a dependent satellite`s migration sorts before its dependency`s'
        )
      }
    )
  })

  test('A SATELLITE`S `requires` PULLS ITS CORE BUNDLE IN, and an unknown one is reported', async ({
    assert,
  }) => {
    // Both halves, because they are the same read of `KNOWN_FEATURES` with opposite answers. A
    // satellite that needs `audit` gets the shared table published first; a satellite that names a
    // core feature this core does not have gets its prerequisite skipped WITH a warning, rather
    // than silently, because the satellite will then boot against a table nobody created.
    await install(
      {
        flags: { with: '@lasagna-probe/wants' },
        satellites: [
          satelliteFixture('@lasagna-probe/wants', { requires: ['audit', 'not-a-feature'] }, [
            '0001_create_wants.stub',
          ]),
        ],
      },
      ({ messages, exitCodeOf }) => {
        assert.isUndefined(exitCodeOf())
        assert.isTrue(
          messages('info').some((m) => m.includes('published core migrations: audit')),
          'a declared prerequisite was not pulled into the selection'
        )
        const warning = messages('warning').find((m) => m.includes('unknown core feature'))
        assert.isString(warning, 'an unresolvable prerequisite was skipped in silence')
        assert.include(warning!, 'not-a-feature')
        assert.include(warning!, '@lasagna-probe/wants')
      }
    )
  })

  test('A SATELLITE IS WIRED EXACTLY ONCE, by package name or by alias, never twice', async ({
    assert,
  }) => {
    // `--with=@pkg,its-alias` is one satellite named twice, and wiring it twice would patch
    // `adonisrc.ts` twice and print the install reminder twice, which reads to an operator as two
    // packages installed. The assertions are on the calls and not on the host tree, because the
    // second publish would be absorbed by `publishSatellite`'s own already-published read and the
    // directory would look correct either way.
    //
    // WHERE THE DEDUP ACTUALLY LIVES, MEASURED AND NOT READ OFF THE CODE. `externalSeen` at
    // `configure.ts:150` looks like the control, and planting it away (`if (true)` in place of
    // `if (!externalSeen.has(...))`) leaves this case GREEN. The reason is one layer down:
    // `resolveSatelliteDependencies` builds its graph keyed by package name and its `enqueue`
    // returns early on a key it already holds, so `dep.ordered` carries one entry and
    // `selectedExternal` is replaced by it. Since the resolver runs for every non-empty selection,
    // `externalSeen` is a second, weaker reader beside a choke that already enforces the same
    // thing. The case is kept pointed at the end-to-end guarantee, which is the one that matters to
    // a host, and the plant that kills it is the resolver's own early return.
    await install(
      {
        flags: { with: '@lasagna-probe/twice,short-name' },
        satellites: [
          satelliteFixture(
            '@lasagna-probe/twice',
            { aliases: ['short-name'], provider: '@lasagna-probe/twice/p' },
            ['0001_create_twice.stub']
          ),
        ],
      },
      ({ rec, migrations, messages }) => {
        assert.lengthOf(rec.rc, 2, 'the satellite was registered more than once')
        assert.lengthOf(
          migrations().filter((f) => f.includes('create_twice')),
          1,
          'the satellite`s migration was published twice'
        )
        assert.lengthOf(
          messages('info').filter((m) => m.includes('published satellite:')),
          1
        )
      }
    )
  })

  test('RE-INSTALLING A SATELLITE NAMES WHAT IT ALREADY HAS AND WRITES NO SECOND COPY', async ({
    assert,
  }) => {
    // The satellite half of the re-run promise, and it is reported on its own line because a
    // satellite's migrations are namespaced and a host reading `published satellite: @pkg (1
    // migration(s))` has no way to tell a first install from a second. The host is seeded with the
    // namespaced filename a previous install wrote, which is the only state a re-install starts
    // from, and the count in the message must then be the number actually written.
    await install(
      {
        flags: { with: '@lasagna-probe/returning' },
        existingMigrations: ['1700000000000_lasagna_probe_returning__create_old.ts'],
        satellites: [
          satelliteFixture('@lasagna-probe/returning', { provider: '@lasagna-probe/returning/p' }, [
            '0001_create_old.stub',
            '0002_create_new.stub',
          ]),
        ],
      },
      ({ messages, migrations, exitCodeOf }) => {
        assert.isUndefined(exitCodeOf())
        const skip = messages('info').find((m) =>
          m.includes('skipped already-published migrations')
        )
        assert.isString(skip, 'a re-install did not say what it skipped')
        assert.include(skip!, '@lasagna-probe/returning')
        assert.include(skip!, 'create_old')
        assert.notInclude(skip!, 'create_new')
        assert.isTrue(
          messages('info').some((m) => m.includes('@lasagna-probe/returning (1 migration(s))')),
          'the count did not match what was actually published'
        )
        const theirs = migrations().filter((f) => f.includes('lasagna_probe_returning__'))
        assert.lengthOf(theirs, 2, 'a re-install duplicated a satellite migration')
        assert.include(theirs, '1700000000000_lasagna_probe_returning__create_old.ts')
      }
    )
  })

  test('A SATELLITE`S INSTALL REMINDER CARRIES EVERY FIELD ITS MANIFEST DECLARES', async ({
    assert,
  }) => {
    // The reminder is the only thing standing between a published satellite and a host that boots
    // without the env var, the peer install or the config block it needs, because `configure` never
    // patches `config/multitenancy.ts`. Every declared field is asserted present: a reminder that
    // silently dropped one is the shape this repository is named after.
    await install(
      {
        flags: { with: '@lasagna-probe/loud' },
        satellites: [
          satelliteFixture(
            '@lasagna-probe/loud',
            {
              name: 'loud',
              provider: '@lasagna-probe/loud/p',
              commands: '@lasagna-probe/loud/commands',
              env: ['LOUD_KEY'],
              install: ['npm i loud-peer'],
              configSnippet: 'loud: { on: true },',
              docs: 'https://example.invalid/loud',
            },
            ['0001_create_loud.stub']
          ),
        ],
      },
      ({ messages, rec }) => {
        const log = messages('log').join('\n')
        assert.include(log, 'loud satellite')
        assert.include(log, 'LOUD_KEY')
        assert.include(log, 'npm i loud-peer')
        assert.include(log, 'loud: { on: true },')
        assert.include(log, 'https://example.invalid/loud')
        assert.deepEqual(rec.rc[1], {
          providers: ['@lasagna-probe/loud/p'],
          commands: ['@lasagna-probe/loud/commands'],
        })
      }
    )
  })
})
