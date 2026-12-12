import { test } from '@japa/runner'
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type Configure from '@adonisjs/core/commands/configure'
import configure from '../../../../src/configure.js'
import { buildMigrationAliasMap, publishSatellite } from '../../../../src/sdk/configure_kit.js'
import { readSatelliteManifest } from '../../../../src/sdk/manifest.js'
import type { DiscoveredSatellite } from '../../../../src/sdk/manifest.js'
import { SATELLITE_API_VERSION } from '../../../../src/sdk/api_version.js'

/**
 * THE THREE BOUNDARIES `node ace configure` HOLDS AROUND A THIRD PARTY'S PACKAGE, which is where it
 * stops being an installer and becomes a security surface.
 *
 * WHAT MAKES THIS SECURITY AND NOT BEHAVIOUR. `configure` takes a package the host happened to
 * install, reads its manifest, writes its provider into `adonisrc.ts` and runs its migrations
 * against the host's database. Every one of those is the satellite author's code reaching the host's
 * own repository, so the three refusals below are the whole of what a host is protected by: a
 * capability the operator did not grant is never wired, a native addon that evades the worker
 * Permission Model is never installed unacknowledged, and a `migrations` path that points outside
 * the satellite's own package root is refused rather than followed.
 *
 * WHY THE CONSENT CASES ARE HERE AND NOT BESIDE THE GATE. The two gates themselves,
 * `permissionsGranted` and `nativeAddonsAcknowledged`, are held in
 * `security/unit/satellite_manifest_paths.spec.ts`, which asserts what they ANSWER. What is held
 * here is what the installer DOES with a no, and that is a different claim: a gate that refuses
 * correctly in front of a caller that publishes anyway is a gate with no subject. The assertions
 * are therefore on the calls the installer did not make, through a recording codemods double,
 * because "the host's tree is unchanged" is true whichever layer declined to write and a plant that
 * deletes the refusal walks straight through it.
 *
 * WHY THE CODEMODS SEAM IS A DOUBLE. `stubsRoot` is derived from `import.meta.url` at
 * `configure.ts:38`, which resolves correctly only for the built `build/src/configure.js`; imported
 * from source it names a `packages/stubs` that does not exist, so the real
 * `Codemods.makeUsingStub` would fail with ENOENT before any refusal could be observed. Nothing
 * here asserts anything about `stubsRoot` itself.
 */

/** A throwaway directory, removed in a `finally`. */
async function withTempDir(body: (dir: string) => Promise<void>): Promise<void> {
  const root = mkdtempSync(join(tmpdir(), 'sol-boundary-'))
  try {
    await body(root)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

/**
 * A throwaway host carrying one satellite, and the recording command the installer is handed.
 *
 * `process.stdout.isTTY` is pinned FALSE and both consent environment variables are cleared for the
 * duration, because that is the piped, non-interactive install every CI pipeline runs and the one
 * posture in which a fail-closed gate has to answer no with nobody to ask. Pinning is not optional:
 * japa run from a terminal has `isTTY` true, and then `configure` would reach `prompt.confirm` on
 * the live enquirer prompt and BLOCK the suite with no test name attached.
 */
async function withRefusedInstall(
  manifest: Record<string, unknown>,
  body: (seen: {
    stubs: string[]
    rc: Array<{ providers: string[]; commands: string[] }>
    logged: Array<{ channel: string; message: string }>
    confirms: string[]
    exitCode: number | undefined
    migrations: string[]
  }) => void,
  flags: Record<string, unknown> = {}
): Promise<void> {
  const stdout = process.stdout as { isTTY?: boolean | undefined }
  const hadTty = Object.prototype.hasOwnProperty.call(stdout, 'isTTY')
  const priorTty = stdout.isTTY
  const priorAccept = process.env.LASAGNA_ACCEPT_PERMISSIONS
  const priorNative = process.env.LASAGNA_ALLOW_NATIVE_ADDONS
  stdout.isTTY = false
  delete process.env.LASAGNA_ACCEPT_PERMISSIONS
  delete process.env.LASAGNA_ALLOW_NATIVE_ADDONS

  const hostRoot = mkdtempSync(join(tmpdir(), 'sol-refused-'))
  const migrationsDir = join(hostRoot, 'database', 'migrations')
  mkdirSync(migrationsDir, { recursive: true })
  const dep = '@lasagna-boundary/applicant'
  const packageDir = join(hostRoot, 'node_modules', dep)
  mkdirSync(join(packageDir, 'stubs'), { recursive: true })
  writeFileSync(join(packageDir, 'stubs', '0001_create_applicant.stub'), '{{{ }}}\n', 'utf8')
  writeFileSync(
    join(packageDir, 'package.json'),
    JSON.stringify({
      name: dep,
      version: '1.0.0',
      lasagnaSatellite: {
        name: 'applicant',
        satelliteApi: SATELLITE_API_VERSION,
        migrations: 'stubs',
        provider: `${dep}/provider`,
        commands: `${dep}/commands`,
        ...manifest,
      },
    }),
    'utf8'
  )
  writeFileSync(
    join(hostRoot, 'package.json'),
    JSON.stringify({ name: 'host', type: 'module', dependencies: { [dep]: '1.0.0' } }),
    'utf8'
  )

  const stubs: string[] = []
  const rc: Array<{ providers: string[]; commands: string[] }> = []
  const logged: Array<{ channel: string; message: string }> = []
  const confirms: string[] = []
  const command = {
    parsed: { flags: { with: dep, ...flags } },
    app: {
      makePath: (...p: string[]) => join(hostRoot, ...p),
      migrationsPath: (...p: string[]) => join(migrationsDir, ...p),
    },
    logger: {
      warning: (message: string) => logged.push({ channel: 'warning', message }),
      info: (message: string) => logged.push({ channel: 'info', message }),
      error: (message: string) => logged.push({ channel: 'error', message }),
      log: (message: string) => logged.push({ channel: 'log', message }),
    },
    prompt: {
      multiple: async () => [],
      confirm: async (message: string) => {
        confirms.push(message)
        return true
      },
    },
    createCodemods: async () => ({
      makeUsingStub: async (_root: string, stubPath: string) => {
        stubs.push(stubPath.replace(/\\/g, '/'))
        return undefined
      },
      updateRcFile: async (
        callback: (rcFile: {
          addProvider(p: string): unknown
          addCommand(c: string): unknown
        }) => void
      ) => {
        const edit: { providers: string[]; commands: string[] } = { providers: [], commands: [] }
        callback({
          addProvider: (p: string) => edit.providers.push(p),
          addCommand: (c: string) => edit.commands.push(c),
        })
        rc.push(edit)
        return undefined
      },
      defineEnvValidations: async () => undefined,
    }),
    exitCode: undefined as number | undefined,
  }

  try {
    await configure(command as unknown as Configure)
    body({
      stubs,
      rc,
      logged,
      confirms,
      exitCode: command.exitCode,
      migrations: readdirSync(migrationsDir).sort(),
    })
  } finally {
    rmSync(hostRoot, { recursive: true, force: true })
    if (hadTty) stdout.isTTY = priorTty
    else delete stdout.isTTY
    if (priorAccept === undefined) delete process.env.LASAGNA_ACCEPT_PERMISSIONS
    else process.env.LASAGNA_ACCEPT_PERMISSIONS = priorAccept
    if (priorNative === undefined) delete process.env.LASAGNA_ALLOW_NATIVE_ADDONS
    else process.env.LASAGNA_ALLOW_NATIVE_ADDONS = priorNative
  }
}

/** A satellite whose manifest is hand-built, which is what a mis-packaged third party produces. */
const satelliteAt = (root: string, migrations: string | undefined): DiscoveredSatellite => ({
  packageName: '@lasagna-boundary/escapee',
  root,
  manifest: {
    name: 'escapee',
    ...(migrations === undefined ? {} : { migrations }),
  },
})

test.group('configure consent | a capability the operator did not grant is never wired', () => {
  test('A PIPED INSTALL PUBLISHES NONE OF A PERMISSION-REQUESTING SATELLITE AND EXITS NON-ZERO', async ({
    assert,
  }) => {
    // Four separate things the installer must not have done, and each one is a different way the
    // refusal could be decoration. It must not have asked for the satellite's stub, because that is
    // the satellite's DDL reaching the host's database. It must not have written the provider into
    // `adonisrc.ts`, because that is the satellite's code running on every boot, and a provider
    // registered for a package whose tables were never created is a crash rather than an absence.
    // It must not have printed the install reminder, which reads as a successful install. And the
    // exit code is the only channel a pipeline can read, so a refusal that leaves it clean is a
    // refusal nothing downstream can act on.
    await withRefusedInstall({ permissions: ['db:write', 'scheduler'] }, (seen) => {
      assert.strictEqual(seen.exitCode, 1, 'an unconsented satellite exited clean')
      assert.isEmpty(
        seen.stubs.filter((s) => s.includes('applicant')),
        'an unconsented satellite published a migration'
      )
      assert.lengthOf(seen.rc, 1, 'an unconsented satellite reached adonisrc.ts')
      assert.deepEqual(seen.rc[0]!.providers, [
        '#providers/tenancy_provider',
        '@adonisjs-lasagna/sol/providers/sol_provider',
      ])
      assert.isEmpty(seen.confirms, 'a piped install opened a prompt nobody could answer')
      const warning = seen.logged.find(
        (l) => l.channel === 'warning' && l.message.includes('skipping')
      )
      assert.isString(warning?.message, 'the refusal was silent')
      assert.include(warning!.message, 'permissions that were not granted')
      assert.include(warning!.message, '--accept-permissions')
      assert.include(warning!.message, 'LASAGNA_ACCEPT_PERMISSIONS=1')
      assert.isFalse(
        seen.logged.some((l) => l.message.includes('published satellite')),
        'a refused satellite was reported as published'
      )
    })
  })

  test('THE EXPLICIT FLAG IS WHAT GRANTS, and then the satellite IS wired', async ({ assert }) => {
    // The anti-inert half, and it is the half that makes the case above mean something: an
    // installer that refused every satellite would satisfy all four assertions and would be useless.
    // Same manifest, same piped posture, one flag.
    await withRefusedInstall(
      { permissions: ['db:write'] },
      (seen) => {
        assert.isUndefined(seen.exitCode, 'a granted install still failed')
        assert.include(seen.stubs.join(','), '0001_create_applicant.stub')
        assert.deepEqual(seen.rc[1]!.providers, ['@lasagna-boundary/applicant/provider'])
        assert.isTrue(seen.logged.some((l) => l.message.includes('published satellite')))
      },
      { 'accept-permissions': true }
    )
  })

  test('ONLY THE BOOLEAN `true` GRANTS, so a flag that arrived as a string still refuses', async ({
    assert,
  }) => {
    // `flags` is `Record<string, unknown>` all the way down, and the one spelling that matters is
    // the literal text of a refusal: `'false'` is truthy. A truthiness test here would grant every
    // sensitive capability to an operator who typed `--accept-permissions=false`.
    for (const value of ['true', 'false', 1, {}]) {
      await withRefusedInstall(
        { permissions: ['db:write'] },
        (seen) => {
          assert.strictEqual(
            seen.exitCode,
            1,
            `--accept-permissions=${JSON.stringify(value)} granted the capability`
          )
          assert.isEmpty(seen.stubs.filter((s) => s.includes('applicant')))
        },
        { 'accept-permissions': value }
      )
    }
  })

  test('A SATELLITE SHIPPING NATIVE ADDONS IS NOT INSTALLED UNACKNOWLEDGED', async ({ assert }) => {
    // A native addon evades the worker Permission Model entirely, so such a satellite runs fully
    // trusted and its containment rests on the database role and the network policy instead. That
    // is a decision an operator takes, not one an installer takes for them, and a piped install has
    // nobody to take it.
    await withRefusedInstall({ nativeAddons: true }, (seen) => {
      assert.strictEqual(seen.exitCode, 1, 'an unacknowledged native satellite exited clean')
      assert.isEmpty(seen.stubs.filter((s) => s.includes('applicant')))
      assert.lengthOf(seen.rc, 1, 'an unacknowledged native satellite reached adonisrc.ts')
      const warning = seen.logged.find((l) => l.message.includes('native addons'))
      assert.isString(warning?.message, 'the native-addon refusal was silent')
      assert.include(warning!.message, 'cannot be sandboxed')
      assert.include(warning!.message, '--allow-native')
    })
  })

  test('the native acknowledgement flag grants, which is the arm that keeps the refusal honest', async ({
    assert,
  }) => {
    await withRefusedInstall(
      { nativeAddons: true },
      (seen) => {
        assert.isUndefined(seen.exitCode)
        assert.include(seen.stubs.join(','), '0001_create_applicant.stub')
      },
      { 'allow-native': true }
    )
  })

  test('BOTH GATES APPLY TO THE SAME SATELLITE, and the permission one is reached first', async ({
    assert,
  }) => {
    // A satellite that requests capabilities AND ships native addons has to clear both, and the
    // order is asserted because the `continue` in the permission arm is what stops the second gate
    // from being the only message the operator reads. Granting only the native half must still
    // refuse, which is the direction a reader checking "is there a flag for this" gets wrong.
    await withRefusedInstall(
      { permissions: ['scheduler'], nativeAddons: true },
      (seen) => {
        assert.strictEqual(seen.exitCode, 1)
        assert.isEmpty(seen.stubs.filter((s) => s.includes('applicant')))
        assert.isTrue(
          seen.logged.some((l) => l.message.includes('permissions that were not granted')),
          'the permission gate did not report'
        )
        assert.isFalse(
          seen.logged.some((l) => l.message.includes('native addons')),
          'the native gate ran after the permission gate had already skipped the satellite'
        )
      },
      { 'allow-native': true }
    )
  })

  test('AN EMPTY `permissions` ARRAY IS AN ABSENCE AND NOT A REQUEST', async ({ assert }) => {
    // A generator that emits `permissions: []` for a satellite requesting nothing must not have it
    // refused on a piped install, because a fail-closed gate in front of an empty request refuses
    // for no reason at all and the operator has no flag that would read as consent to nothing.
    //
    // WHICH LAYER NORMALISES IT IS MEASURED AND IS NOT THE ONE THE INSTALLER READS.
    // `configure.ts:325` tests `permissions.length > 0`, which looks like the control, and planting
    // it away (`permissions !== undefined`) leaves this case green. The reason is
    // `readSatelliteManifest`, which at `sdk/manifest.ts:462` only assigns the field when the parsed
    // list is non-empty, so a DISCOVERED satellite never carries an empty one and the installer's
    // length test cannot be reached as false from this call path at all. So the direct assertion
    // below is on the reader, which is the layer that decides, and the install assertions are the
    // end-to-end consequence.
    assert.notProperty(
      readSatelliteManifest({ lasagnaSatellite: { name: 'x', permissions: [] } }, () => {}) ?? {},
      'permissions',
      'an empty declaration survived the manifest reader'
    )
    assert.property(
      readSatelliteManifest(
        { lasagnaSatellite: { name: 'x', permissions: ['scheduler'] } },
        () => {}
      ) ?? {},
      'permissions'
    )
    await withRefusedInstall({ permissions: [] }, (seen) => {
      assert.isUndefined(seen.exitCode, 'a satellite requesting nothing was refused')
      assert.include(seen.stubs.join(','), '0001_create_applicant.stub')
      assert.isEmpty(seen.confirms)
    })
  })
})

test.group('configure kit | a satellite cannot publish from outside its own package root', () => {
  test('A MIGRATIONS PATH THAT ESCAPES THE PACKAGE ROOT IS REFUSED, not followed', async ({
    assert,
  }) => {
    // `stubsRoot` for a satellite is its own package root and the stub path is joined onto it, so a
    // `migrations` value carrying `..` would hand the framework's stub renderer a file from
    // anywhere the install user can read: the host's own source, or another dependency. The refusal
    // is a throw rather than an empty result, which is the right posture here and the opposite of
    // the missing-directory arm: a path that resolves outside the package is a statement about the
    // package, not a gap in it.
    await withTempDir(async (root) => {
      const hostDir = join(root, 'migrations')
      mkdirSync(hostDir, { recursive: true })
      const packageRoot = join(root, 'node_modules', 'escapee')
      mkdirSync(packageRoot, { recursive: true })
      // The target exists and holds a stub, so the refusal cannot be mistaken for the readdir
      // catch: without the check this call would publish the file below.
      mkdirSync(join(root, 'outside'), { recursive: true })
      writeFileSync(join(root, 'outside', '0001_reach.stub'), '{{{ }}}\n', 'utf8')

      const asked: string[] = []
      const codemods = {
        makeUsingStub: async (_root: string, stubPath: string) => {
          asked.push(stubPath)
          return undefined
        },
        updateRcFile: async () => undefined,
      }
      for (const escape of ['../outside', 'stubs/../../outside']) {
        let message = 'no refusal'
        try {
          await publishSatellite(codemods, satelliteAt(packageRoot, escape), hostDir)
        } catch (error) {
          message = (error as Error).message
        }
        assert.include(message, 'escapes the package root', `${escape} was followed`)
        assert.include(message, '@lasagna-boundary/escapee')
      }
      assert.isEmpty(asked, 'an escaping satellite reached the stub renderer')
      assert.isEmpty(readdirSync(hostDir), 'an escaping satellite published a migration')
    })
  })

  test('A PATH INSIDE THE PACKAGE IS NOT REFUSED, which is what keeps the check from being a ban', async ({
    assert,
  }) => {
    // The null arm. A check that refused every path would satisfy the case above and would stop
    // every satellite in existence from publishing anything, so the two live together.
    await withTempDir(async (root) => {
      const hostDir = join(root, 'migrations')
      mkdirSync(hostDir, { recursive: true })
      const packageRoot = join(root, 'node_modules', 'inside')
      mkdirSync(join(packageRoot, 'deep', 'stubs'), { recursive: true })
      writeFileSync(join(packageRoot, 'deep', 'stubs', '0001_create_ok.stub'), '{{{ }}}\n', 'utf8')
      const asked: string[] = []
      const codemods = {
        makeUsingStub: async (_root: string, stubPath: string) => {
          asked.push(stubPath.replace(/\\/g, '/'))
          return undefined
        },
        updateRcFile: async () => undefined,
      }
      const result = await publishSatellite(
        codemods,
        satelliteAt(packageRoot, 'deep/stubs'),
        hostDir
      )
      assert.deepEqual(result.published, ['create_ok'])
      assert.deepEqual(asked, ['deep/stubs/0001_create_ok.stub'])
    })
  })
})

test.group('configure kit | the migration alias map is fail-closed fleet-wide', () => {
  test('AN ALIAS CAN ONLY POINT INTO THE DECLARING SATELLITE`S OWN DIRECTORY', async ({
    assert,
  }) => {
    // Ownership by construction, which is the whole security content of this function. The `to` is
    // BUILT from the declaring satellite's own `perTenantMigrations` dir rather than read off the
    // manifest, so a satellite cannot declare a relocation into a migration somebody else ships.
    // The shape of `to` is asserted exactly, because it has to equal the `adonis_schema.name` Lucid
    // records byte for byte: relative to the host root and forward-slashed, which is what keeps the
    // ledger name stable across platforms.
    await withTempDir(async (root) => {
      const owner: DiscoveredSatellite = {
        packageName: '@lasagna-boundary/owner',
        root: join(root, 'node_modules', '@lasagna-boundary', 'owner'),
        manifest: {
          name: 'owner',
          perTenantMigrations: 'db/migrations',
          migrationAliases: [{ from: 'legacy_inlined_copy', migration: '0001_create_thing' }],
        },
      }
      const warns: string[] = []
      const map = buildMigrationAliasMap(root, [owner], (m) => warns.push(m))
      const to = 'node_modules/@lasagna-boundary/owner/db/migrations/0001_create_thing'
      assert.deepEqual([...map.keys()], [to])
      assert.deepEqual(map.get(to), {
        from: 'legacy_inlined_copy',
        to,
        ownerPackage: '@lasagna-boundary/owner',
        ownerSlug: 'owner',
      })
      assert.isEmpty(warns)
    })
  })

  test('A SATELLITE WITH ALIASES AND NO per-tenant DIRECTORY OWNS NO TARGET, so they are dropped', async ({
    assert,
  }) => {
    // Dropped WITH a message, because the alternative readings are both worse: resolving the target
    // against the host root would let the satellite relocate into a migration the host wrote, and
    // dropping in silence leaves an author who mis-declared one with no way to find out.
    await withTempDir(async (root) => {
      const warns: string[] = []
      const map = buildMigrationAliasMap(
        root,
        [
          {
            packageName: '@lasagna-boundary/no-dir',
            root: join(root, 'node_modules', 'no-dir'),
            manifest: {
              name: 'no-dir',
              migrationAliases: [{ from: 'anything', migration: 'target' }],
            },
          },
        ],
        (m) => warns.push(m)
      )
      assert.isEmpty([...map.keys()])
      assert.lengthOf(warns, 1)
      assert.include(warns[0]!, 'declares migrationAliases but no perTenantMigrations')
      assert.include(warns[0]!, 'owns no target to relocate into')
    })
  })

  test('A COLLISION ANYWHERE IN THE FLEET DROPS THE ENTIRE MAP, including the innocent rows', async ({
    assert,
  }) => {
    // Fail-closed, and the sharp part is "including the innocent rows". A single malformed or
    // malicious manifest cannot be allowed to drive a reconcile for anybody, so the map is dropped
    // whole rather than pruned: pruning would let one satellite choose which of another's aliases
    // survive by colliding with the rest. Both collision directions are exercised, a duplicate
    // `from` and a duplicate `to`, and the innocent third satellite's row is asserted GONE.
    await withTempDir(async (root) => {
      const sat = (
        pkg: string,
        dir: string,
        aliases: Array<{ from: string; migration: string }>
      ): DiscoveredSatellite => ({
        packageName: pkg,
        root: join(root, 'node_modules', pkg),
        manifest: { name: pkg, perTenantMigrations: dir, migrationAliases: aliases },
      })
      const innocent = sat('innocent', 'db', [{ from: 'innocent_legacy', migration: 'mine' }])

      const sharedFrom: string[] = []
      const byFrom = buildMigrationAliasMap(
        root,
        [
          innocent,
          sat('a', 'db', [{ from: 'same_legacy', migration: 'one' }]),
          sat('b', 'db', [{ from: 'same_legacy', migration: 'two' }]),
        ],
        (m) => sharedFrom.push(m)
      )
      assert.isEmpty([...byFrom.keys()], 'a duplicate `from` left rows in the map')
      assert.isTrue(sharedFrom.some((m) => m.includes('fail-closed')))
      assert.isTrue(sharedFrom.some((m) => m.includes('from "same_legacy"')))

      // The same package directory and the same migration basename, declared twice, is one `to`
      // reached from two `from`s, which is the second collision direction.
      const sharedTo: string[] = []
      const byTo = buildMigrationAliasMap(
        root,
        [
          innocent,
          sat('c', 'db', [
            { from: 'first_legacy', migration: 'one' },
            { from: 'second_legacy', migration: 'one' },
          ]),
        ],
        (m) => sharedTo.push(m)
      )
      assert.isEmpty([...byTo.keys()], 'a duplicate `to` left rows in the map')
      assert.isTrue(sharedTo.some((m) => m.includes('fail-closed')))
    })
  })

  test('A CHAIN IS REFUSED: a relocation target must never also be a relocation source', async ({
    assert,
  }) => {
    // A chain would make the reconcile's result depend on the order the rows happened to be applied
    // in, so it is refused outright. Reached by one satellite declaring a `from` that is exactly
    // another's computed `to`, which is the only way a chain can form given that every `to` is
    // built from its own package root.
    await withTempDir(async (root) => {
      const sat = (
        pkg: string,
        aliases: Array<{ from: string; migration: string }>
      ): DiscoveredSatellite => ({
        packageName: pkg,
        root: join(root, 'node_modules', pkg),
        manifest: { name: pkg, perTenantMigrations: 'db', migrationAliases: aliases },
      })
      const warns: string[] = []
      const map = buildMigrationAliasMap(
        root,
        [
          sat('upstream', [{ from: 'oldest', migration: 'middle' }]),
          sat('downstream', [{ from: 'node_modules/upstream/db/middle', migration: 'newest' }]),
        ],
        (m) => warns.push(m)
      )
      assert.isEmpty([...map.keys()], 'a chained alias map survived')
      assert.isTrue(warns.some((m) => m.includes('chain detected')))
      assert.isTrue(warns.some((m) => m.includes('fail-closed')))
    })
  })

  test('AN ALIAS POINTING AT ITSELF IS DROPPED ALONE, and never drops the fleet', async ({
    assert,
  }) => {
    // The one malformed row that is NOT fail-closed fleet-wide, and the distinction is worth the
    // case: `from === to` is a no-op rather than an ambiguity, so dropping the row is enough and
    // dropping the fleet would let one satellite disable everybody else's reconcile by declaring a
    // self-alias. Asserted in both directions: the self row is gone and the sibling row survives.
    await withTempDir(async (root) => {
      const owner: DiscoveredSatellite = {
        packageName: 'selfish',
        root: join(root, 'node_modules', 'selfish'),
        manifest: {
          name: 'selfish',
          perTenantMigrations: 'db',
          migrationAliases: [
            { from: 'node_modules/selfish/db/same', migration: 'same' },
            { from: 'a_real_legacy_name', migration: 'other' },
          ],
        },
      }
      const warns: string[] = []
      const map = buildMigrationAliasMap(root, [owner], (m) => warns.push(m))
      assert.deepEqual([...map.keys()], ['node_modules/selfish/db/other'])
      assert.lengthOf(warns, 1)
      assert.include(warns[0]!, 'migration alias from === to')
    })
  })

  test('BOTH SIDES ARE UNICODE-NORMALISED, so two spellings of one name cannot both be rows', async ({
    assert,
  }) => {
    // A ledger name is a path a host typed, so a composed and a decomposed spelling of the same
    // accented directory are the same migration on disk and different strings in JavaScript. Left
    // un-normalised, the self-alias check and the collision check both miss, and the reconcile sees
    // two rows for one file. Reached here through a `from` written decomposed against a `to` the
    // function composes.
    await withTempDir(async (root) => {
      const decomposed = 'café_migration'
      const composed = 'café_migration'
      assert.notStrictEqual(decomposed, composed, 'the two spellings are already equal')
      const owner: DiscoveredSatellite = {
        packageName: 'accented',
        root: join(root, 'node_modules', 'accented'),
        manifest: {
          name: 'accented',
          perTenantMigrations: 'db',
          migrationAliases: [
            { from: `node_modules/accented/db/${decomposed}`, migration: composed },
          ],
        },
      }
      const warns: string[] = []
      const map = buildMigrationAliasMap(root, [owner], (m) => warns.push(m))
      assert.isEmpty([...map.keys()], 'two spellings of one name were both kept')
      assert.lengthOf(warns, 1)
      assert.include(warns[0]!, 'from === to')
    })
  })

  test('a fleet with no aliases at all is an empty map and says nothing', async ({ assert }) => {
    await withTempDir(async (root) => {
      const warns: string[] = []
      const map = buildMigrationAliasMap(
        root,
        [
          {
            packageName: 'quiet',
            root: join(root, 'node_modules', 'quiet'),
            manifest: { name: 'quiet', perTenantMigrations: 'db' },
          },
        ],
        (m) => warns.push(m)
      )
      assert.isEmpty([...map.keys()])
      assert.isEmpty(warns)
      assert.isEmpty([...buildMigrationAliasMap(root, []).keys()])
    })
  })
})
