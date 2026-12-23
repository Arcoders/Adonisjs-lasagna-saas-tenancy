import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { test } from '@japa/runner'
import type Configure from '@adonisjs/core/commands/configure'
import { isSafeRelativePath, readSatelliteManifest } from '../../../../src/sdk/manifest.js'
import type { DiscoveredSatellite } from '../../../../src/sdk/manifest.js'
import {
  nativeAddonsAcknowledged,
  permissionsGranted,
} from '../../../../src/boot/configure_support.js'

/**
 * What a third party's `package.json` is allowed to make `configure` do.
 *
 * THE THREAT IS NOT A BUG, IT IS A STRING THAT GETS WRITTEN SOMEWHERE AND THEN EXECUTED.
 * `lasagnaSatellite.provider` and `lasagnaSatellite.commands` are copied VERBATIM into the host's
 * `adonisrc.ts` by `registerSatelliteInRcFile`, and the host imports both on every boot, for ever.
 * `migrations` and `perTenantMigrations` are joined onto the package root and read from disk.
 * `permissions` is what the operator is shown and consents to. `nativeAddons` decides whether the
 * install is allowed to proceed without an explicit acknowledgement that the package cannot be
 * sandboxed. Every one of those is attacker-controlled data if the attacker can get a package into
 * the host's dependency tree, so the reader's job is to refuse rather than to repair.
 *
 * The posture for a path or a convenience is drop-the-field-and-warn, because the install can go on
 * without it. FOR THE TWO CONSENT FIELDS IT IS REFUSE-THE-MANIFEST, and until 2026-12-23 it was not:
 * a field dropped for being unreadable leaves the manifest looking exactly like one that never
 * declared it, so `configure` had nothing to ask about and installed the package without asking. Six
 * cases in this package asserted that drop, and their own comments described the hole.
 */

const manifestOf = (lasagnaSatellite: unknown, warns: string[] = []) => ({
  manifest: readSatelliteManifest({ name: '@me/sat', lasagnaSatellite }, (m) => warns.push(m)),
  warns,
})

test.group('manifest paths | the segment check, in both directions', () => {
  test('a path that escapes the package root is refused, whichever way it escapes', ({
    assert,
  }) => {
    // The four shapes the docblock names, plus the empty string, which is neither a path nor a
    // refusal anywhere else and would be joined onto the package root as the root itself.
    const unsafe = [
      '/etc/passwd',
      '\\\\server\\share\\x.js',
      '\\windows\\system32',
      'C:\\windows\\system32',
      'c:/windows',
      '../../outside/x.js',
      '..',
      'build/../../outside.js',
      'build/..\\..\\outside.js',
      '',
    ]
    assert.isAbove(unsafe.length, 8, 'the unsafe corpus is trivial')
    for (const p of unsafe) {
      assert.isFalse(isSafeRelativePath(p), `${JSON.stringify(p)} was admitted`)
    }
  })

  test('an ordinary relative path is admitted, which is the half a blanket refusal would pass', ({
    assert,
  }) => {
    // A reader that refused everything would satisfy the case above and make every satellite in the
    // world unconfigurable, so the admitted corpus is asserted too.
    const safe = [
      'build/providers/my_provider.js',
      './build/commands.js',
      'migrations',
      'build\\providers\\win.js',
      'a',
    ]
    assert.isAbove(safe.length, 3, 'the safe corpus is trivial')
    for (const p of safe) assert.isTrue(isSafeRelativePath(p), `${p} was refused`)
  })

  test('A DOT PAIR INSIDE A NAME IS NOT A PARENT SEGMENT, which is why this splits on separators', ({
    assert,
  }) => {
    // The substring spelling of this check, `p.includes('..')`, passes every case above and then
    // refuses a legitimate directory. It is the cheaper thing to write and it is wrong in the
    // direction that breaks a working satellite rather than the direction that lets one out, which
    // is why it survives review: nobody has a package named `my..dir` to hand.
    assert.isTrue(isSafeRelativePath('my..dir/provider.js'))
    assert.isTrue(isSafeRelativePath('..dotfiles/x.js'))
    assert.isTrue(isSafeRelativePath('build/v1..2/x.js'))
    // And the parent segment is still refused wherever it sits in the path.
    assert.isFalse(isSafeRelativePath('my..dir/../provider.js'))
    assert.isFalse(isSafeRelativePath('a/b/..'))
  })

  test('WHAT import() WOULD FOLLOW OUT OF THE PACKAGE IS REFUSED, and node is asked which that is', async ({
    assert,
  }) => {
    // This case pinned the hole until 2026-12-23: three schemes were admitted, and the reader's own
    // comment said the validation stopped "a crafted manifest" from pointing the host's import
    // outside the package. The three were not all of it. `import()` reads a specifier with the URL
    // parser, which drops tabs and newlines, trims the ends and decodes an escaped dot, so seven more
    // spellings got out than anybody had written down.
    //
    // So the corpus is not trusted to be an attack because it looks like one. Each entry is IMPORTED
    // first, from a package on disk, and has to reach the file outside it. An entry node refuses is
    // reported here rather than counted, or this would be a list of strings that were never a threat.
    const host = mkdtempSync(join(tmpdir(), 'sol-manifest-'))
    try {
      mkdirSync(join(host, 'node_modules/pkg/sub'), { recursive: true })
      writeFileSync(join(host, 'node_modules/pkg/package.json'), '{"name":"pkg","type":"module"}')
      writeFileSync(join(host, 'outside.mjs'), 'export default "ESCAPED"')
      writeFileSync(join(host, 'host.mjs'), 'export const load = (s) => import(s)')
      const { load } = (await import(pathToFileURL(join(host, 'host.mjs')).href)) as {
        load: (specifier: string) => Promise<{ default: unknown }>
      }
      const outside = pathToFileURL(join(host, 'outside.mjs')).href
      const escapes = [
        outside,
        outside.replace('file', 'FILE'),
        outside.replace('file', 'fi\tle'),
        outside.replace('file', 'fi\nle'),
        ` ${outside}`,
        'data:text/javascript,export default "ESCAPED"',
        'pkg/../../outside.mjs',
        'pkg/%2e%2e/%2e%2e/outside.mjs',
        'pkg/%2E%2E/%2E%2E/outside.mjs',
        'pkg/.%2E/%2e./outside.mjs',
        'pkg/.\t./..\n/outside.mjs',
      ]
      for (const specifier of escapes) {
        const reached = await load(specifier).then(
          (m) => m.default,
          (error: unknown) => String(error)
        )
        const shown = JSON.stringify(specifier)
        assert.equal(reached, 'ESCAPED', `${shown} is not an escape, so refusing it proves nothing`)
        assert.isFalse(
          isSafeRelativePath(specifier),
          `${shown} leaves the package and was admitted`
        )
      }
    } finally {
      rmSync(host, { recursive: true, force: true })
    }
  })

  test('a scheme node would not follow is refused too, and an escaped name that is not a dot is not', ({
    assert,
  }) => {
    // `import()` refuses `http:` today behind a flag it has had before, and `node:` reaches a builtin
    // rather than a file, so neither can stand in the list above and both are still not a path.
    for (const p of ['http://example.test/evil.js', 'https:', 'node:fs', 'C:relative.js']) {
      assert.isFalse(isSafeRelativePath(p), `${p} was admitted`)
    }
    // The three specifiers this repository's own satellites declare, and an escape that is not a dot.
    for (const p of [
      '@adonisjs-lasagna/metrics/provider',
      '@adonisjs-lasagna/compliance/commands',
      'stubs/migrations',
      'build/with%20space/provider.js',
      'build/a:b/provider.js',
    ]) {
      assert.isTrue(isSafeRelativePath(p), `${p} was refused`)
    }
  })
})

test.group('manifest paths | an unsafe field is dropped, warned about, and absent', () => {
  for (const key of ['migrations', 'perTenantMigrations', 'provider', 'commands'] as const) {
    test(`an escaping "${key}" is dropped with a warning and leaves NO key behind`, ({
      assert,
    }) => {
      // `exactOptionalPropertyTypes` is on, so the key being absent and the key holding `undefined`
      // are different states, and only the first one makes `if (manifest.provider)` and
      // `manifest.migrations !== undefined` agree with each other. A dropped field that left
      // `undefined` in place would still serialise into a `package.json`-shaped object carrying the
      // field, which is what a later reader would copy.
      const { manifest, warns } = manifestOf({ name: 'sat', [key]: '../../outside' })
      assert.isNotNull(manifest)
      assert.notProperty(manifest, key)
      assert.lengthOf(warns, 1)
      assert.include(warns[0]!, `"lasagnaSatellite.${key}"`)
    })
  }

  test('one bad field does not cost the operator the rest of the manifest', ({ assert }) => {
    // The decision this file is about: a satellite with one crafted field is still configurable,
    // which is what keeps a warning from being a boot refusal. The name and the good fields survive.
    const { manifest, warns } = manifestOf({
      name: 'sat',
      provider: '/absolute/evil.js',
      commands: 'build/commands.js',
      migrations: 'migrations',
    })
    assert.deepEqual(manifest, {
      name: 'sat',
      migrations: 'migrations',
      commands: 'build/commands.js',
    })
    assert.lengthOf(warns, 1)
    assert.include(warns[0]!, '"lasagnaSatellite.provider"')
  })

  test('a non-string provider is dropped SILENTLY, which is the one asymmetry here', ({
    assert,
  }) => {
    // Recorded because it is a deliberate difference from the string case two tests up and it would
    // read as an oversight: a number or an object cannot be a module specifier at all, so there is
    // nothing an operator could have meant by it, while a string that escapes the package is a
    // thing somebody wrote on purpose and is worth a line on their terminal.
    const { manifest, warns } = manifestOf({ name: 'sat', provider: 7, commands: ['x'] })
    assert.deepEqual(manifest, { name: 'sat' })
    assert.isEmpty(warns)
  })
})

test.group('manifest paths | a relocation alias cannot leave its own directory', () => {
  const aliasOf = (migrationAliases: unknown) =>
    manifestOf({ name: 'sat', perTenantMigrations: 'build/tenant_migrations', migrationAliases })

  test('a `migration` basename carrying a separator or a parent segment is dropped', ({
    assert,
  }) => {
    // `migration` is joined onto the satellite's own per-tenant migration directory when the fleet
    // map resolves it, so a separator in it reaches another satellite's directory and a parent
    // segment reaches the host's own. `from` is the opposite: an opaque ledger name that never
    // touches the filesystem, so it is allowed to carry separators, which is the next case.
    for (const bad of ['../../host/mig', 'sub/mig', 'sub\\mig', '..', '']) {
      const { manifest, warns } = aliasOf([{ from: 'legacy_name', migration: bad }])
      assert.notProperty(manifest, 'migrationAliases')
      assert.lengthOf(warns, 1)
      assert.include(warns[0]!, '"lasagnaSatellite.migrationAliases"')
    }
  })

  test('`from` is opaque and keeps its separators, because it is a ledger row and not a path', ({
    assert,
  }) => {
    const { manifest, warns } = aliasOf([
      { from: 'database/migrations/1700_create_embeddings', migration: 'create_embeddings' },
    ])
    assert.deepEqual(manifest?.migrationAliases, [
      { from: 'database/migrations/1700_create_embeddings', migration: 'create_embeddings' },
    ])
    assert.isEmpty(warns)
  })

  test('both halves are NFC-normalised, so a decomposed ledger name still matches', ({
    assert,
  }) => {
    // The ledger name was written by whatever shell and filesystem the app was developed on, and
    // macOS hands out decomposed names. Two strings that print identically and compare unequal are
    // how a relocated migration gets re-run as a new one, which is a DDL replay rather than a
    // cosmetic mismatch. The assertion compares against the composed form by code point so the
    // difference is visible in the source.
    const { manifest } = aliasOf([{ from: 'cafe\u0301_table', migration: 'cafe\u0301_mig' }])
    assert.deepEqual(manifest?.migrationAliases, [
      { from: 'caf\u00e9_table', migration: 'caf\u00e9_mig' },
    ])
  })

  test('an entry that is not an object at all is dropped, and so is a non-array list', ({
    assert,
  }) => {
    // The two outer shapes, which matter because the inner reads are `entry.from` and
    // `entry.migration`: taken off a string, a number or null those are `undefined` or a character,
    // and a reader that did not narrow first would either throw or admit `'x'.from` as a ledger
    // name. The non-array case is one warning about the FIELD rather than one per member, which is
    // the difference between an author being told their key is the wrong shape and being told their
    // string has eleven bad entries in it.
    for (const entry of [7, null, 'legacy_name', [], true]) {
      const { manifest, warns } = aliasOf([entry])
      assert.notProperty(manifest, 'migrationAliases')
      assert.lengthOf(warns, 1)
      assert.include(warns[0]!, '"lasagnaSatellite.migrationAliases"')
    }
    const { manifest, warns } = aliasOf({ from: 'legacy', migration: 'mine' })
    assert.notProperty(manifest, 'migrationAliases')
    assert.lengthOf(warns, 1)
    assert.include(warns[0]!, 'must be an array')
  })

  test('a valid alias beside an invalid one survives, and the invalid one is named in the warning', ({
    assert,
  }) => {
    const { manifest, warns } = aliasOf([
      { from: 'legacy_a', migration: 'good_one' },
      { from: '', migration: 'bad_from' },
    ])
    assert.deepEqual(manifest?.migrationAliases, [{ from: 'legacy_a', migration: 'good_one' }])
    assert.lengthOf(warns, 1)
    assert.include(warns[0]!, 'bad_from')
  })
})

test.group('manifest consent | permissions are read whole or the package is not installed', () => {
  test('the wire form the manifest keeps is the CANONICAL one, not the one declared', ({
    assert,
  }) => {
    // The guard that compares a satellite's manifest against its `definePlugin({ permissions })`
    // does a string comparison, so an author who writes the same capability with a space in it
    // would be reported as drift. Canonicalising on the way in is what makes the two comparable,
    // and it is observable: the whitespace is gone and nothing else moved.
    const { manifest, warns } = manifestOf({
      name: 'sat',
      permissions: [' scheduler ', 'data_change: users ,  orders ', 'db:write'],
    })
    assert.deepEqual(manifest?.permissions, ['scheduler', 'data_change:users,orders', 'db:write'])
    assert.isEmpty(warns)
  })

  test('A HOSTILE MODEL IDENTIFIER REFUSES THE MANIFEST rather than being trimmed', ({
    assert,
  }) => {
    // The sharp edge: `data_change:` carries a list, and a reader that filtered the list would
    // accept `data_change:users,users; drop table x` as a grant over `users` and show the operator
    // a shortened, reassuring line. The parser invalidates the entry, and an entry nobody can be
    // asked about refuses the package, with a warning naming the string as declared.
    const { manifest, warns } = manifestOf({
      name: 'sat',
      permissions: ['data_change:users,drop table x'],
    })
    assert.isNull(manifest)
    assert.lengthOf(warns, 1)
    assert.include(warns[0]!, 'drop table x')
  })

  test('ONE UNRECOGNISED CAPABILITY REFUSES THE MANIFEST, even beside one that is fine', ({
    assert,
  }) => {
    // `describePluginPermissions` passes a string it does not recognise through verbatim to the
    // consent prompt, by design, for forward compatibility with a newer core. That is only safe
    // because no such string gets past the manifest reader: otherwise a satellite would write its own
    // line into the operator's consent screen. Keeping `scheduler` and dropping the other two, which
    // is what this reader did, asks the operator to consent to less than the package declares.
    const { manifest, warns } = manifestOf({
      name: 'sat',
      permissions: ['filesystem:write', 'root', 'scheduler'],
    })
    assert.isNull(manifest)
    assert.lengthOf(warns, 2)
    for (const w of warns) assert.include(w, 'is not a recognized permission')
  })

  test('a `data_change` with no models is meaningless and refuses the manifest', ({ assert }) => {
    const { manifest, warns } = manifestOf({
      name: 'sat',
      permissions: ['data_change:', 'data_change: , '],
    })
    assert.isNull(manifest)
    assert.lengthOf(warns, 2)
  })

  test('PERMISSIONS WRITTEN WITHOUT THE BRACKETS REFUSE THE MANIFEST, and the warning says so', ({
    assert,
  }) => {
    // The most natural mistake in this field, and the string is a perfectly good permission.
    const { manifest, warns } = manifestOf({ name: 'sat', permissions: 'scheduler' })
    assert.isNull(manifest)
    assert.lengthOf(warns, 1)
    assert.include(warns[0]!, 'must be an array')
  })
})

test.group('manifest trust | the native-addon flag is a boolean and nothing else', () => {
  test('a real boolean is kept, in both of its values', ({ assert }) => {
    // Both values, because `nativeAddons: false` has to be distinguishable from a satellite that
    // never declared it only in the sense that both mean "no addons"; what must never happen is
    // `false` being dropped and read back as absent by a reader that then treats absent as unknown.
    assert.deepEqual(manifestOf({ name: 'sat', nativeAddons: true }).manifest, {
      name: 'sat',
      nativeAddons: true,
    })
    assert.deepEqual(manifestOf({ name: 'sat', nativeAddons: false }).manifest, {
      name: 'sat',
      nativeAddons: false,
    })
  })

  test('ANYTHING BUT A BOOLEAN REFUSES THE MANIFEST, so the acknowledgement cannot be skipped', ({
    assert,
  }) => {
    // The fail-closed gate downstream, `nativeAddonsAcknowledged`, is only reached for a satellite
    // whose manifest says `nativeAddons === true`. So a dropped `"true"` was an install that never
    // asked: the package ships a `.node` addon, evades the worker Permission Model, and runs fully
    // trusted with no acknowledgement recorded. `"false"` is refused with the rest, because reading
    // it as `false` would mean guessing which strings an author meant.
    for (const value of ['true', 1, {}, 'false']) {
      const { manifest, warns } = manifestOf({ name: 'sat', nativeAddons: value })
      assert.isNull(manifest, `${JSON.stringify(value)} was installed without asking`)
      assert.lengthOf(warns, 1)
      assert.include(warns[0]!, '"lasagnaSatellite.nativeAddons" must be a boolean')
    }
  })
})

/**
 * THE TWO CONSENT GATES, which are the only two functions in `configure_support.ts` that can say no.
 *
 * Both are fail-closed by design and both decide from three inputs: an explicit flag, an
 * environment variable, and whether anybody is watching. The shape of the defect they exist to
 * prevent is an install that proceeds in silence, so what has to be asserted is the REFUSAL, in the
 * situation where refusing is inconvenient: a piped, non-interactive install with no flag, which is
 * what every CI pipeline looks like.
 *
 * A COMPARISON AGAINST `true` RATHER THAN A TRUTHINESS TEST is the other half, and it is the half
 * that reads as pedantry until it is written out. `flags` is `Record<string, unknown>`, so a value
 * that arrived as the STRING `'false'` is truthy, and an environment variable is always a string.
 * Each of these gates therefore has one spelling that grants and every other spelling refuses, and
 * the cases below hold that.
 */

/** A satellite, carrying only the name these two functions put in front of the operator. */
const satelliteNamed = (name: string): DiscoveredSatellite =>
  ({
    packageName: `@me/${name}`,
    root: `/node_modules/@me/${name}`,
    manifest: { name },
  }) as DiscoveredSatellite

/** The slice of the `configure` command these gates touch, recording what the operator was shown. */
const fakeCommand = (answer: boolean) => {
  const shown: string[] = []
  const asked: Array<{ question: string; options: unknown }> = []
  const command = {
    logger: {
      warning: (message: string) => shown.push(message),
      log: (message: string) => shown.push(message),
    },
    prompt: {
      confirm: async (question: string, options: unknown) => {
        asked.push({ question, options })
        return answer
      },
    },
  } as unknown as Configure
  return { command, shown, asked }
}

/**
 * Run `body` with `process.stdout.isTTY` and the two environment variables set to a known state and
 * restored afterwards whatever happens. The gates read the real process, so the state has to be
 * borrowed rather than injected, and a borrowed global that is not returned in a `finally` is a
 * cross-spec leak of exactly the kind this suite orders its files to avoid.
 */
const withProcess = async (
  state: { tty: boolean; acceptPermissions?: string; allowNative?: string },
  body: () => Promise<void>
) => {
  // `isTTY` is optional on the stream, and under `exactOptionalPropertyTypes` restoring a borrowed
  // `undefined` into an optional property is a different thing from deleting the key, which is why
  // the type says so and why the restore below branches on whether the key was there at all.
  const stdout = process.stdout as { isTTY?: boolean | undefined }
  const hadTty = Object.prototype.hasOwnProperty.call(stdout, 'isTTY')
  const priorTty = stdout.isTTY
  const priorAccept = process.env.LASAGNA_ACCEPT_PERMISSIONS
  const priorNative = process.env.LASAGNA_ALLOW_NATIVE_ADDONS
  stdout.isTTY = state.tty
  if (state.acceptPermissions === undefined) delete process.env.LASAGNA_ACCEPT_PERMISSIONS
  else process.env.LASAGNA_ACCEPT_PERMISSIONS = state.acceptPermissions
  if (state.allowNative === undefined) delete process.env.LASAGNA_ALLOW_NATIVE_ADDONS
  else process.env.LASAGNA_ALLOW_NATIVE_ADDONS = state.allowNative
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

test.group('install consent | a piped install cannot accept permissions by itself', () => {
  test('NO TTY AND NO FLAG IS A REFUSAL, and nothing is printed at the operator', async ({
    assert,
  }) => {
    // The whole point of the gate. A scripted install has nobody to ask, so the only safe answer is
    // no, and it must be reached without touching the prompt: a `confirm` on a non-interactive
    // stdin either hangs the pipeline or returns whatever the default is.
    await withProcess({ tty: false }, async () => {
      const { command, shown, asked } = fakeCommand(true)
      assert.isFalse(await permissionsGranted(command, satelliteNamed('crm'), ['scheduler'], {}))
      assert.isEmpty(asked, 'a non-interactive install was prompted')
      assert.isEmpty(shown)
    })
  })

  test('the explicit flag grants without a TTY, which is what CI is given instead', async ({
    assert,
  }) => {
    await withProcess({ tty: false }, async () => {
      const { command, asked } = fakeCommand(false)
      assert.isTrue(
        await permissionsGranted(command, satelliteNamed('crm'), ['scheduler'], {
          'accept-permissions': true,
        })
      )
      assert.isEmpty(asked)
    })
  })

  test('ONLY THE BOOLEAN `true` GRANTS, so a flag that arrived as a string refuses', async ({
    assert,
  }) => {
    // `flags` is `Record<string, unknown>` and these values are what a hand-rolled caller or a
    // changed ace parser hands over. `'false'` is the one that matters: truthy, and the literal
    // text of a refusal.
    await withProcess({ tty: false }, async () => {
      const { command } = fakeCommand(true)
      for (const value of ['true', 'false', 1, {}, 'yes']) {
        assert.isFalse(
          await permissionsGranted(command, satelliteNamed('crm'), ['scheduler'], {
            'accept-permissions': value,
          }),
          `${JSON.stringify(value)} granted permissions`
        )
      }
    })
  })

  test('ONLY THE ENVIRONMENT VALUE "1" GRANTS, and every other spelling refuses', async ({
    assert,
  }) => {
    // An environment variable is always a string, so this gate cannot be truthiness-tested at all:
    // `'0'` and `'false'` are both truthy and both mean no to the human who typed them.
    for (const value of ['0', 'false', 'true', 'yes', '']) {
      await withProcess({ tty: false, acceptPermissions: value }, async () => {
        const { command } = fakeCommand(true)
        assert.isFalse(
          await permissionsGranted(command, satelliteNamed('crm'), ['scheduler'], {}),
          `LASAGNA_ACCEPT_PERMISSIONS=${value} granted permissions`
        )
      })
    }
    await withProcess({ tty: false, acceptPermissions: '1' }, async () => {
      const { command } = fakeCommand(false)
      assert.isTrue(await permissionsGranted(command, satelliteNamed('crm'), ['scheduler'], {}))
    })
  })

  test('on a TTY the operator is shown the CONCRETE capabilities and asked, defaulting to no', async ({
    assert,
  }) => {
    // Consent to `data_change:users,orders` is not consent at all if what is on screen is that
    // string, which is why the prompt prints the described form. And the prompt's default is
    // asserted because an operator holding enter through an install is the commonest way a consent
    // screen gets answered: defaulted to yes, the gate is decoration.
    await withProcess({ tty: true }, async () => {
      const { command, shown, asked } = fakeCommand(true)
      assert.isTrue(
        await permissionsGranted(
          command,
          satelliteNamed('crm'),
          ['data_change:users,orders', 'db:write'],
          {}
        )
      )
      assert.lengthOf(asked, 1)
      assert.include(asked[0]!.question, 'crm')
      assert.deepEqual(asked[0]!.options, { default: false })
      assert.isTrue(
        shown.some((line) => line.includes('observes writes on: users, orders')),
        'the operator was not shown what data_change means'
      )
      assert.isTrue(shown.some((line) => line.includes('writes to the tenant database')))
    })
  })

  test('a no at the prompt is a no, which is the arm that makes the question real', async ({
    assert,
  }) => {
    await withProcess({ tty: true }, async () => {
      const { command, asked } = fakeCommand(false)
      assert.isFalse(await permissionsGranted(command, satelliteNamed('crm'), ['scheduler'], {}))
      assert.lengthOf(asked, 1)
    })
  })
})

test.group('install consent | a native addon cannot be installed unattended', () => {
  test('NO TTY AND NO FLAG IS A REFUSAL, for the same reason and with its own flag', async ({
    assert,
  }) => {
    // This gate is the stronger of the two: a native addon evades the worker Permission Model
    // entirely, so granting it is granting everything, and the flag that grants it is deliberately
    // not the permissions flag.
    await withProcess({ tty: false }, async () => {
      const { command, asked } = fakeCommand(true)
      assert.isFalse(
        await nativeAddonsAcknowledged(command, satelliteNamed('vectors'), {
          'accept-permissions': true,
        }),
        'the permissions flag acknowledged a native addon'
      )
      assert.isEmpty(asked)
    })
  })

  test('its own flag and its own environment value grant, and only in their exact spelling', async ({
    assert,
  }) => {
    await withProcess({ tty: false }, async () => {
      const { command } = fakeCommand(false)
      assert.isTrue(
        await nativeAddonsAcknowledged(command, satelliteNamed('vectors'), {
          'allow-native': true,
        })
      )
      assert.isFalse(
        await nativeAddonsAcknowledged(command, satelliteNamed('vectors'), {
          'allow-native': 'true',
        })
      )
    })
    await withProcess({ tty: false, allowNative: '1' }, async () => {
      const { command } = fakeCommand(false)
      assert.isTrue(await nativeAddonsAcknowledged(command, satelliteNamed('vectors'), {}))
    })
    await withProcess({ tty: false, allowNative: 'true' }, async () => {
      const { command } = fakeCommand(false)
      assert.isFalse(await nativeAddonsAcknowledged(command, satelliteNamed('vectors'), {}))
    })
  })

  test('on a TTY it says what cannot be sandboxed before asking, and defaults to no', async ({
    assert,
  }) => {
    await withProcess({ tty: true }, async () => {
      const { command, shown, asked } = fakeCommand(true)
      assert.isTrue(await nativeAddonsAcknowledged(command, satelliteNamed('vectors'), {}))
      assert.lengthOf(asked, 1)
      assert.deepEqual(asked[0]!.options, { default: false })
      assert.include(asked[0]!.question, 'fully trusted')
      assert.isTrue(
        shown.some((line) => line.includes('CANNOT be sandboxed')),
        'the operator was not told what they are agreeing to'
      )
    })
  })

  test('a no at the prompt refuses the install of an un-sandboxable package', async ({
    assert,
  }) => {
    await withProcess({ tty: true }, async () => {
      const { command } = fakeCommand(false)
      assert.isFalse(await nativeAddonsAcknowledged(command, satelliteNamed('vectors'), {}))
    })
  })
})
