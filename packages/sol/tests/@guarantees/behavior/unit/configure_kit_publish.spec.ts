import { test } from '@japa/runner'
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  buildMigrationAliasMap,
  discoverSatellites,
  filterAlreadyPublished,
  finalizeNewMigrations,
  listExistingMigrations,
  migrationSlug,
  printSatelliteManifest,
  publishSatellite,
  registerSatelliteInRcFile,
  snapshotMigrationDir,
  stubMigrationName,
} from '../../../../src/sdk/configure_kit.js'
import type { DiscoveredSatellite, SatelliteManifest } from '../../../../src/sdk/manifest.js'

/**
 * THE PUBLISH MECHANICS OF THE CONFIGURE TOOLKIT, which is the half of `node ace configure` that
 * decides what a host's migrations directory looks like afterwards.
 *
 * WHY THESE FUNCTIONS AND NOT THE INSTALLER THAT CALLS THEM. Every filesystem call in this module
 * takes its directory as an argument, so a temp directory reaches all of it with no fake in the way;
 * `configure_installer.spec.ts` drives the orchestration above it. What is held here is the part
 * whose mistakes are silent: a migration that sorts before the table it alters, a re-run that writes
 * a second copy of a `CREATE TABLE`, and two satellites whose stub basenames collide. All three were
 * shipped defects in the package this toolkit was extracted from, and all three are invisible at
 * install time: they surface on the host's next `migration:run`, which is a different machine on a
 * different day.
 *
 * WHY THE ORDERING CASES SEED THEIR OWN FILENAMES. `finalizeNewMigrations` identifies the batch as
 * the difference between two directory listings and re-stamps it. So a case writes the filenames a
 * publish WOULD have emitted, in one millisecond, which is the condition the re-stamp exists for and
 * the one a real publish reaches only sometimes. Writing them by hand is what makes the case
 * deterministic rather than a coin toss about how fast the disk was.
 */

/** A throwaway directory, removed in a `finally`. */
async function withTempDir(body: (dir: string) => Promise<void>): Promise<void> {
  const root = mkdtempSync(join(tmpdir(), 'sol-kit-'))
  try {
    await body(root)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

/** A migrations directory holding exactly `files`, each with a body nothing reads. */
function seed(root: string, files: string[], name = 'migrations'): string {
  const dir = join(root, name)
  mkdirSync(dir, { recursive: true })
  for (const file of files) writeFileSync(join(dir, file), '// seeded\n', 'utf8')
  return dir
}

/** The migration names a directory holds, in the order Lucid will run them. */
const runOrder = (dir: string) =>
  readdirSync(dir)
    .sort()
    .map((f) => f.replace(/^\d+_/, '').replace(/\.ts$/, ''))

/** A satellite package on disk, with a stubs directory holding `stubs`. */
function installSatellite(
  root: string,
  packageName: string,
  manifest: Partial<SatelliteManifest>,
  stubs: string[] = []
): DiscoveredSatellite {
  const packageRoot = join(root, 'node_modules', packageName)
  mkdirSync(packageRoot, { recursive: true })
  const full = { name: packageName.replace(/^@[^/]+\//, ''), ...manifest } as SatelliteManifest
  if (full.migrations !== undefined) {
    const stubsDir = join(packageRoot, full.migrations)
    mkdirSync(stubsDir, { recursive: true })
    for (const stub of stubs) writeFileSync(join(stubsDir, stub), '{{{ }}}\n', 'utf8')
  }
  return { packageName, root: packageRoot, manifest: full }
}

/**
 * A codemods double that emits what a migration stub emits: `${Date.now()}_<name>.ts` into the host
 * migrations directory, skipping a destination that is already there the way the real one does with
 * `overwriteExisting = false`. It records every call, because for an installer the question is never
 * only what the tree looks like afterwards: "nothing was written" is true whichever layer declined,
 * so the layer has to be named.
 */
function recordingCodemods(hostMigrationsDir: string) {
  const asked: string[] = []
  const written: string[] = []
  const rc: Array<{ providers: string[]; commands: string[] }> = []
  return {
    asked,
    written,
    rc,
    codemods: {
      makeUsingStub: async (stubsRoot: string, stubPath: string): Promise<unknown> => {
        asked.push(stubPath.replace(/\\/g, '/'))
        const file = stubPath.replace(/\\/g, '/').split('/').pop() ?? stubPath
        const emitted = `${Date.now()}_${stubMigrationName(file)}.ts`
        mkdirSync(hostMigrationsDir, { recursive: true })
        // The real codemod runs with `overwriteExisting = false`, so a destination already on disk
        // comes back `status: 'skipped'` and nothing is written.
        if (readdirSync(hostMigrationsDir).includes(emitted)) return undefined
        writeFileSync(join(hostMigrationsDir, emitted), `// ${stubsRoot}\n`, 'utf8')
        written.push(emitted)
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
        rc.push(edit)
        return undefined
      },
    },
  }
}

test.group('configure kit | already published, which is what makes a re-run safe', () => {
  test('A TIMESTAMPED FILE COUNTS AND A BARE ONE DOES NOT, which is the re-run key', async ({
    assert,
  }) => {
    // Every migration stub names its own output `${Date.now()}_<name>.ts`, so the destination is
    // new on every run and the codemod's own "file exists" skip can never fire. This predicate is
    // the whole of the idempotence, and it reads the TIMESTAMP as part of the key: a host that
    // hand-wrote `create_tenants_table.ts` with no prefix is reported as not having it, which is
    // correct, because Lucid would never have run a file with no timestamp in a sortable position.
    assert.deepEqual(
      filterAlreadyPublished(
        ['create_tenants_table', 'create_worm_ledger_table'],
        ['0000000000000_create_tenants_table.ts', 'create_worm_ledger_table.ts']
      ),
      { toPublish: ['create_worm_ledger_table'], skipped: ['create_tenants_table'] }
    )
  })

  test('THE MATCH IS ANCHORED AT BOTH ENDS, so a longer name is a different migration', async ({
    assert,
  }) => {
    // Unanchored, `create_tenants` would match `1_create_tenants_table.ts` and a host asking for the
    // first would silently never get it. Both directions of the containment are asserted, prefix and
    // suffix, because an anchor is easy to lose at one end only.
    const { toPublish, skipped } = filterAlreadyPublished(
      ['audit'],
      ['1_audit_trail.ts', '1_tenant_audit.ts', '1_audit.tsx', 'audit.ts']
    )
    assert.deepEqual(toPublish, ['audit'])
    assert.isEmpty(skipped)
    assert.deepEqual(filterAlreadyPublished(['audit'], ['1_audit.ts']), {
      toPublish: [],
      skipped: ['audit'],
    })
  })

  test('A STUB NAME IS MATCHED LITERALLY AND NEVER AS A PATTERN', async ({ assert }) => {
    // The name goes into a `RegExp`, so a stub whose name carried a regex metacharacter would match
    // files it has nothing to do with. `.` is the one that is reachable today if a stub is ever
    // named after a version, and it is the one where the failure is silent: matched as a pattern,
    // `a.b` reports `1_axb.ts` as already published and the host never gets the migration.
    assert.deepEqual(filterAlreadyPublished(['a.b'], ['1_axb.ts']), {
      toPublish: ['a.b'],
      skipped: [],
    })
    assert.deepEqual(filterAlreadyPublished(['a.b'], ['1_a.b.ts']), {
      toPublish: [],
      skipped: ['a.b'],
    })
    assert.deepEqual(filterAlreadyPublished(['a+b'], ['1_aab.ts']).toPublish, ['a+b'])
  })

  test('the order and the duplicates of the request survive, because the caller publishes from it', ({
    assert,
  }) => {
    // `toPublish` IS the publish order handed to `finalizeNewMigrations`, which seals it into the
    // timestamps, so a sort here would silently reorder a host's migrations.
    assert.deepEqual(filterAlreadyPublished(['z', 'a', 'm'], []).toPublish, ['z', 'a', 'm'])
    assert.deepEqual(filterAlreadyPublished([], ['1_a.ts']), { toPublish: [], skipped: [] })
  })

  test('A HOST WHO FILED ITS MIGRATIONS INTO SUBFOLDERS IS STILL COVERED', async ({ assert }) => {
    // The listing is recursive and returns BASENAMES, which is the only reading that makes the
    // already-published key work for a host that organises its migrations. Read non-recursively,
    // every filed-away migration reads as absent and a re-run writes a second copy of each.
    await withTempDir(async (root) => {
      const dir = seed(root, ['1_top.ts'])
      mkdirSync(join(dir, 'backoffice'), { recursive: true })
      writeFileSync(join(dir, 'backoffice', '2_filed_away.ts'), '//\n', 'utf8')
      const found = await listExistingMigrations(dir)
      assert.includeMembers(found, ['1_top.ts', '2_filed_away.ts'])
      assert.deepEqual(filterAlreadyPublished(['filed_away'], found), {
        toPublish: [],
        skipped: ['filed_away'],
      })
    })
  })

  test('A DIRECTORY THAT IS NOT THERE IS AN EMPTY LIST AND NOT A FAILED INSTALL', async ({
    assert,
  }) => {
    // A host that has not created `database/migrations` yet is the first install, which is the
    // commonest case of all, so this swallow is the right posture rather than a hidden error.
    await withTempDir(async (root) => {
      assert.deepEqual(await listExistingMigrations(join(root, 'never-made')), [])
      assert.deepEqual([...(await snapshotMigrationDir(join(root, 'never-made')))], [])
    })
  })

  test('the snapshot is the directory`s OWN entries and not its descendants', async ({
    assert,
  }) => {
    // `snapshotMigrationDir` feeds the re-stamp, which renames inside one directory, so a recursive
    // snapshot would put a nested path in the `before` set and the re-stamp would then treat a
    // freshly emitted sibling as pre-existing. The asymmetry with `listExistingMigrations` above is
    // deliberate and this pair is where it is written down.
    await withTempDir(async (root) => {
      const dir = seed(root, ['1_top.ts'])
      mkdirSync(join(dir, 'nested'), { recursive: true })
      writeFileSync(join(dir, 'nested', '2_deep.ts'), '//\n', 'utf8')
      const snapshot = await snapshotMigrationDir(dir)
      assert.isTrue(snapshot.has('1_top.ts'))
      assert.isFalse(snapshot.has('2_deep.ts'), 'the snapshot reached into a subdirectory')
    })
  })
})

test.group('configure kit | the publish-order prefix, held to the width the code reads', () => {
  test('A FOUR-DIGIT PREFIX IS THE CONTRACT, in both directions', async ({ assert }) => {
    // The `NNNN_` prefix exists only so that `readdir().sort()` INSIDE a satellite package yields
    // the order the migrations must RUN in, and it is stripped so it never becomes part of the
    // migration's identity: adding one to an existing stub must not republish a migration the host
    // already ran. The width is exactly four, and both directions matter.
    //
    // THE DOCBLOCK ON `publishSatellite` SAYS `NNN_` AND THE CODE READS `/^\d{4}_/`, which is
    // measured here and reported rather than repaired. A satellite author who follows the three-N
    // advice gets `001_create_x` as the migration's identity, so the prefix is baked into the
    // host's `adonis_schema.name`, and renaming `001_` to `0001_` later republishes the migration
    // and fails `migration:run` on a table that already exists. The case pins four digits in both
    // directions, so the repair of either the prose or the pattern has to come through here.
    assert.strictEqual(stubMigrationName('create_x.stub'), 'create_x')
    assert.strictEqual(stubMigrationName('0001_create_x.stub'), 'create_x')
    assert.strictEqual(stubMigrationName('001_create_x.stub'), '001_create_x')
    assert.strictEqual(stubMigrationName('00001_create_x.stub'), '00001_create_x')
  })

  test('only ONE prefix is stripped, and only the leading one', async ({ assert }) => {
    assert.strictEqual(stubMigrationName('0001_0002_create_x.stub'), '0002_create_x')
    assert.strictEqual(stubMigrationName('create_0001_x.stub'), 'create_0001_x')
  })

  test('only a `.stub` suffix is stripped, so a stray file keeps its extension', async ({
    assert,
  }) => {
    // `publishSatellite` filters on `.stub` before it ever calls this, so the `.ts` answer below is
    // not reachable from there. It is asserted anyway because the function is exported and the
    // suffix is anchored: a greedy strip would turn `create_x.stub.ts` into a different name than
    // the one the host already ran.
    assert.strictEqual(stubMigrationName('create_x.ts'), 'create_x.ts')
    assert.strictEqual(stubMigrationName('create_x.stub.ts'), 'create_x.stub.ts')
  })

  test('A SLUG IS FILESYSTEM SAFE, and two names that differ only in punctuation COLLIDE', async ({
    assert,
  }) => {
    // The slug namespaces a satellite's migrations so two packages shipping the same stub basename
    // no longer collide. Measured: every run of non-alphanumerics becomes one underscore, so
    // `@me/a-b`, `@me/a_b` and `@me/a.b` are all `me_a_b` and the collision the namespace exists to
    // prevent is available again to any two packages whose names differ only in a separator.
    //
    // Recorded rather than repaired, and the assertion is written to survive the repair: what MUST
    // hold is that the slug is a safe filename fragment and that the common scoped form is stable,
    // because it is part of filenames already written into hosts' repositories and changing it
    // would republish every satellite migration ever published. The collision is reported.
    assert.strictEqual(migrationSlug('@adonisjs-lasagna/billing'), 'adonisjs_lasagna_billing')
    assert.strictEqual(migrationSlug('UPPER'), 'upper')
    assert.strictEqual(migrationSlug('---x---'), 'x')
    for (const name of ['@me/a-b', '@me/a_b', '@me/a.b']) {
      assert.match(migrationSlug(name), /^[a-z0-9_]+$/, `${name} produced an unsafe slug`)
    }
    assert.strictEqual(
      migrationSlug('@me/a-b'),
      migrationSlug('@me/a.b'),
      'the measured slug collision has gone, so this note is stale'
    )
  })
})

test.group('configure kit | the re-stamp, which is the only thing migration:run reads', () => {
  test('THE REQUESTED ORDER IS SEALED INTO THE TIMESTAMPS, ties and all', async ({ assert }) => {
    // The defect this function exists for, reproduced exactly. Three stubs rendered in the same
    // millisecond tie, and Lucid breaks a tie alphabetically, which is the order the CHARACTERS of
    // the table names fall in and not the order the tables depend on each other:
    // `tenant_webhook_deliveries` sorted ahead of the `tenant_webhooks` its foreign key points at.
    // So the batch is re-stamped `base + i` in the order the caller asked for, and ties become
    // impossible rather than unlikely.
    await withTempDir(async (root) => {
      const dir = seed(root, [
        '1700000000000_create_webhook_deliveries.ts',
        '1700000000000_create_webhooks.ts',
      ])
      assert.deepEqual(
        runOrder(dir),
        ['create_webhook_deliveries', 'create_webhooks'],
        'the tie did not reproduce, so this case is testing nothing'
      )
      await finalizeNewMigrations(dir, new Set(), ['create_webhooks', 'create_webhook_deliveries'])
      assert.deepEqual(runOrder(dir), ['create_webhooks', 'create_webhook_deliveries'])
    })
  })

  test('THE BATCH CLEARS EVERY TIMESTAMP ALREADY IN THE DIRECTORY', async ({ assert }) => {
    // `base` is `max(Date.now(), highest + 1)`, so a batch published into a directory whose newest
    // migration was stamped in the future still sorts after it. That is what keeps `--with=rls`
    // behind the `create_tenants_table` that the same install published with a fixed zero prefix,
    // and behind the whole default plan.
    await withTempDir(async (root) => {
      const dir = seed(root, ['0000000000000_create_tenants_table.ts', '1999999999999_future.ts'])
      const before = await snapshotMigrationDir(dir)
      writeFileSync(join(dir, '1700000000000_add_maintenance.ts'), '//\n', 'utf8')
      await finalizeNewMigrations(dir, before, ['add_maintenance'])
      assert.deepEqual(runOrder(dir), ['create_tenants_table', 'future', 'add_maintenance'])
    })
  })

  test('A FILE THE BATCH DID NOT REQUEST KEEPS ITS ORDER AND LANDS AFTER THE REQUESTED ONES', async ({
    assert,
  }) => {
    // A satellite can emit a file the caller's `order` does not name, and the rule is that it never
    // overtakes a requested one. Two unrequested files are used, because with one the claim about
    // their relative order is unfalsifiable.
    await withTempDir(async (root) => {
      const dir = seed(root, [])
      const before = await snapshotMigrationDir(dir)
      for (const name of ['z_extra', 'a_extra', 'asked_second', 'asked_first']) {
        writeFileSync(join(dir, `1700000000000_${name}.ts`), '//\n', 'utf8')
      }
      await finalizeNewMigrations(dir, before, ['asked_first', 'asked_second'])
      assert.deepEqual(runOrder(dir), ['asked_first', 'asked_second', 'a_extra', 'z_extra'])
    })
  })

  test('A BATCH THAT EMITTED NOTHING RENAMES NOTHING, which is the already-published re-run', async ({
    assert,
  }) => {
    // The `emitted.size === 0` guard. On a second `configure` every stub is skipped, so the diff is
    // empty and the directory must be left exactly as it was: re-stamping on a re-run would rename
    // migrations the host has already RUN, and Lucid identifies a migration by its filename, so
    // every renamed one would run a second time.
    await withTempDir(async (root) => {
      const files = ['1700000000000_one.ts', '1700000000001_two.ts']
      const dir = seed(root, files)
      const before = await snapshotMigrationDir(dir)
      await finalizeNewMigrations(dir, before, ['one', 'two'])
      assert.deepEqual(readdirSync(dir).sort(), files)
    })
  })

  test('A NAME IN `order` THAT THE BATCH NEVER EMITTED IS SKIPPED, not asserted', async ({
    assert,
  }) => {
    // The caller's `order` is the list it ASKED to publish, and a stub the codemod skipped is not in
    // the diff, so the lookup has to be total over the absence. The frozen body wrote
    // `emitted.get(name)!`, which was true only because both lists came from the same map.
    await withTempDir(async (root) => {
      const dir = seed(root, [])
      const before = await snapshotMigrationDir(dir)
      writeFileSync(join(dir, '1700000000000_landed.ts'), '//\n', 'utf8')
      await finalizeNewMigrations(dir, before, ['never_emitted', 'landed'])
      assert.deepEqual(runOrder(dir), ['landed'])
    })
  })

  test('A SLUG NAMESPACES THE TARGET, AND A NAME THAT ALREADY CARRIES IT IS MATCHED ANYWAY', async ({
    assert,
  }) => {
    // Two reads in one pass and the second is the subtle one. Every target gets the slug, which is
    // what stops two satellites shipping a stub with the same basename from colliding; before
    // namespacing the second was silently skipped and its table was never created. And the name the
    // requested position is looked up by has the slug taken OFF first, so a stub that already named
    // its own output with the package prefix is still recognised as the name the caller asked for.
    // Matched with the prefix still on, that file falls into the unrequested half, where the order
    // is alphabetical rather than the dependency order, and its target is prefixed twice.
    await withTempDir(async (root) => {
      const dir = seed(root, [])
      const before = await snapshotMigrationDir(dir)
      writeFileSync(join(dir, '1700000000000_my_sat__b_second.ts'), '//\n', 'utf8')
      writeFileSync(join(dir, '1700000000000_a_first.ts'), '//\n', 'utf8')
      await finalizeNewMigrations(dir, before, ['b_second', 'a_first'], 'my_sat')
      assert.deepEqual(runOrder(dir), ['my_sat__b_second', 'my_sat__a_first'])
    })
  })

  test('THE RE-STAMP NEVER LOSES A FILE AND NEVER WRITES ONE IT DID NOT RENAME', async ({
    assert,
  }) => {
    // The destructive direction, asserted by count as well as by name, because `rename` over an
    // existing path REPLACES it on every platform this package supports and a lost migration is a
    // table the host never creates.
    //
    // THE `taken.has(target)` GUARD IS NOT REACHABLE FROM HERE AND THAT IS MEASURED, not an
    // omission. `base` is `max(Date.now(), highest + 1)`, so every target's timestamp is at least
    // `Date.now()`, while every file already on disk was stamped by an earlier `Date.now()`. A
    // target can therefore only collide with a file of the SAME batch stamped in the same
    // millisecond, and for those the name is identical, so the `target === file` arm beside it is
    // the one that fires. The guard is defence against an input this call path cannot produce,
    // which is why no case here claims to witness it.
    await withTempDir(async (root) => {
      const kept = ['1999999999999_pinned.ts', '0000000000000_create_tenants_table.ts']
      const dir = seed(root, kept)
      const before = await snapshotMigrationDir(dir)
      writeFileSync(join(dir, '1700000000000_arriving.ts'), '//\n', 'utf8')
      writeFileSync(join(dir, '1700000000000_also_arriving.ts'), '//\n', 'utf8')
      await finalizeNewMigrations(dir, before, ['arriving', 'also_arriving'])
      const files = readdirSync(dir)
      assert.lengthOf(files, 4, 'the re-stamp lost or invented a migration')
      for (const file of kept) assert.include(files, file, `${file} was renamed or clobbered`)
      assert.deepEqual(runOrder(dir), [
        'create_tenants_table',
        'pinned',
        'arriving',
        'also_arriving',
      ])
    })
  })
})

test.group('configure kit | publishing a satellite`s own migrations', () => {
  test('A SATELLITE THAT DECLARES NO MIGRATIONS IS TOTAL OVER THE ABSENCE', async ({ assert }) => {
    await withTempDir(async (root) => {
      const hostDir = seed(root, [])
      const sat = installSatellite(root, '@me/config-only', {})
      const { codemods, asked } = recordingCodemods(hostDir)
      assert.deepEqual(await publishSatellite(codemods, sat, hostDir), {
        published: [],
        skipped: [],
      })
      assert.isEmpty(asked, 'a satellite with no migrations asked for a stub')
    })
  })

  test('ONLY `.stub` FILES ARE PUBLISHED, in readdir sort order, which IS the dependency order', async ({
    assert,
  }) => {
    // A satellite's stubs directory is its own, so it can hold a README, a `.d.ts` or a partial.
    // Publishing one of those would write a non-migration into the host's migrations directory,
    // where Lucid would try to run it. And the sort is load-bearing: the `NNNN_` prefix exists so
    // that this order is the order a `create` precedes the `alter` that widens it.
    await withTempDir(async (root) => {
      const hostDir = seed(root, [])
      const sat = installSatellite(root, '@me/ordered', { migrations: 'stubs/migrations' }, [
        '0002_alter_thing.stub',
        '0001_create_thing.stub',
        'README.md',
        'helper.ts',
      ])
      const { codemods, asked } = recordingCodemods(hostDir)
      const result = await publishSatellite(codemods, sat, hostDir)
      assert.deepEqual(result.published, ['create_thing', 'alter_thing'])
      assert.deepEqual(asked, [
        'stubs/migrations/0001_create_thing.stub',
        'stubs/migrations/0002_alter_thing.stub',
      ])
      assert.deepEqual(runOrder(hostDir), ['me_ordered__create_thing', 'me_ordered__alter_thing'])
    })
  })

  test('A RE-RUN SKIPS WHAT IS THERE, UNDER EITHER FORM, AND NEVER ANOTHER PACKAGE`S FILE', async ({
    assert,
  }) => {
    // Three readings of "already published" in one case, because the one that is wrong in the
    // dangerous direction is the third. The namespaced form is unambiguously this satellite's. The
    // legacy un-namespaced form is matched best-effort, which is what keeps an upgrade from
    // duplicating a migration a pre-namespacing install wrote. And ANOTHER satellite's namespaced
    // file with the same basename must NOT count: read as a match, the newcomer's table is never
    // created and the install reports success.
    await withTempDir(async (root) => {
      const hostDir = seed(root, [
        '1700000000000_me_mine__create_shared.ts',
        '1700000000001_legacy_only.ts',
        '1700000000002_someone_else__create_collide.ts',
      ])
      const sat = installSatellite(root, '@me/mine', { migrations: 'stubs' }, [
        '0001_create_shared.stub',
        '0002_legacy_only.stub',
        '0003_create_collide.stub',
      ])
      const { codemods } = recordingCodemods(hostDir)
      const result = await publishSatellite(codemods, sat, hostDir)
      assert.deepEqual(result.skipped, ['create_shared', 'legacy_only'])
      assert.deepEqual(
        result.published,
        ['create_collide'],
        'another package`s namespaced file was read as this one`s'
      )
      assert.include(runOrder(hostDir), 'me_mine__create_collide')
      assert.include(runOrder(hostDir), 'someone_else__create_collide')
    })
  })

  test('THE ALREADY-PUBLISHED SET IS READ FROM THE HOST, so a caller cannot pass a stale one', async ({
    assert,
  }) => {
    // Called twice in a row with no state in between, which is the shape of two satellites in one
    // `configure` loop: the second must see the files the first just wrote. The signature has no
    // list to pass, so this is held by construction, and the second call proves the read happens
    // per call rather than once.
    await withTempDir(async (root) => {
      const hostDir = seed(root, [])
      const sat = installSatellite(root, '@me/twice', { migrations: 'stubs' }, [
        '0001_create_x.stub',
      ])
      const { codemods } = recordingCodemods(hostDir)
      const first = await publishSatellite(codemods, sat, hostDir)
      assert.deepEqual(first, { published: ['create_x'], skipped: [] })
      const second = await publishSatellite(codemods, sat, hostDir)
      assert.deepEqual(second, { published: [], skipped: ['create_x'] })
      assert.lengthOf(readdirSync(hostDir), 1, 'a second publish wrote a duplicate migration')
    })
  })

  test('A DECLARED MIGRATIONS DIRECTORY THAT IS NOT ON DISK REFUSES, AND DECLARING NONE DOES NOT', async ({
    assert,
  }) => {
    // THIS CASE USED TO ASSERT THE DEFECT AND ITS OLD COMMENT SAID SO: the `readdir` catch returned
    // the very same `{ published: [], skipped: [] }` as the satellite that declares no migrations at
    // all, so a package whose `files` field forgot its stubs directory was reported as published,
    // got its provider patched into `adonisrc.ts`, got its install reminder printed, and exited zero
    // having created none of its tables. The host then boots it on every request and fails on the
    // first query. The two situations are now told apart, which is the whole repair, and the case
    // asserts BOTH arms because one arm alone cannot show that a distinction was drawn.
    await withTempDir(async (root) => {
      const hostDir = seed(root, [])
      const sat = installSatellite(root, '@me/shipped-wrong', { migrations: 'stubs/migrations' })
      rmSync(join(sat.root, 'stubs'), { recursive: true, force: true })
      const { codemods, asked } = recordingCodemods(hostDir)
      await assert.rejects(
        () => publishSatellite(codemods, sat, hostDir),
        /@me\/shipped-wrong.*stubs\/migrations.*cannot read/s
      )
      // The refusal happens before anything is asked for, so the host tree is untouched: a refusal
      // that had already published half a batch would be worse than the silence it replaces.
      assert.isEmpty(asked, 'the refusal came after a stub had already been asked for')
      assert.isEmpty(readdirSync(hostDir))
    })
  })

  test('A SATELLITE THAT DECLARES NO MIGRATIONS IS NOT THE SAME SITUATION AND IS NOT REFUSED', async ({
    assert,
  }) => {
    // The other arm of the distinction above, and the reason the repair is a throw in one branch and
    // not in both: shipping no migrations is an ordinary and correct thing for a satellite to be,
    // and it is what the `!manifest.migrations` arm answers. Without this case the repair could have
    // been "throw on an empty result" and nothing here would have noticed.
    await withTempDir(async (root) => {
      const hostDir = seed(root, [])
      const sat = installSatellite(root, '@me/no-migrations', {})
      const { codemods, asked } = recordingCodemods(hostDir)
      assert.deepEqual(await publishSatellite(codemods, sat, hostDir), {
        published: [],
        skipped: [],
      })
      assert.isEmpty(asked)
      assert.isEmpty(readdirSync(hostDir))
    })
  })

  test('a stubs directory holding no stubs publishes nothing and reports nothing skipped', async ({
    assert,
  }) => {
    await withTempDir(async (root) => {
      const hostDir = seed(root, [])
      const sat = installSatellite(root, '@me/empty', { migrations: 'stubs' }, ['README.md'])
      const { codemods, asked } = recordingCodemods(hostDir)
      assert.deepEqual(await publishSatellite(codemods, sat, hostDir), {
        published: [],
        skipped: [],
      })
      assert.isEmpty(asked)
    })
  })
})

test.group('configure kit | discovery is total over a host`s broken dependencies', () => {
  test('A HOST WHOSE package.json CANNOT BE READ DISCOVERS NOTHING RATHER THAN THROWING', async ({
    assert,
  }) => {
    // `configure` calls this before it does anything else, so a throw here would abort the install
    // of the core itself. A directory that is not an app at all is the reachable spelling of it:
    // a satellite's own `configure` hook runs with whatever root the framework hands it.
    await withTempDir(async (root) => {
      assert.deepEqual(await discoverSatellites(join(root, 'not-an-app')), [])
      mkdirSync(join(root, 'no-manifest'), { recursive: true })
      assert.deepEqual(await discoverSatellites(join(root, 'no-manifest')), [])
    })
  })

  test('ONE DEPENDENCY WITH AN UNPARSEABLE package.json DOES NOT HIDE THE OTHERS', async ({
    assert,
  }) => {
    // A host has hundreds of dependencies and `configure` reads every one of their manifests. A
    // single unreadable file must cost that one package and nothing else, which is what the
    // `continue` buys: aborting the scan would make one broken dependency anywhere in the tree
    // silently remove every satellite from `plugin:doctor`, from `health:check` and from the
    // per-tenant migration directories `tenant:migrate` folds in.
    await withTempDir(async (root) => {
      // `installSatellite` builds the in-memory `DiscoveredSatellite` the publish cases take
      // directly; discovery reads the disk, so the manifest has to be a real `package.json` here.
      const goodDir = join(root, 'node_modules', 'good-satellite')
      mkdirSync(goodDir, { recursive: true })
      writeFileSync(
        join(goodDir, 'package.json'),
        JSON.stringify({
          name: 'good-satellite',
          version: '1.0.0',
          lasagnaSatellite: { name: 'good' },
        }),
        'utf8'
      )
      const brokenDir = join(root, 'node_modules', 'broken-satellite')
      mkdirSync(brokenDir, { recursive: true })
      writeFileSync(join(brokenDir, 'package.json'), '{ this is not json', 'utf8')
      writeFileSync(
        join(root, 'package.json'),
        JSON.stringify({
          name: 'host',
          type: 'module',
          dependencies: { 'good-satellite': '1.0.0', 'broken-satellite': '1.0.0' },
        }),
        'utf8'
      )
      const found = await discoverSatellites(root)
      assert.deepEqual(
        found.map((s) => s.packageName),
        ['good-satellite']
      )
      assert.strictEqual(found[0]!.manifest.name, 'good')
      assert.strictEqual(found[0]!.version, '1.0.0')
    })
  })

  test('A CONVENIENCE FIELD THE READER REFUSES IS DROPPED, and the satellite is still discovered', async ({
    assert,
  }) => {
    // Two things at once, and the second is why the call passes no warn channel. A manifest field of
    // the wrong type is dropped rather than taken, so a satellite that declares `migrations: 42`
    // does not arrive carrying a path it never meant; and the drop is reported through `onWarn`,
    // whose DEFAULT swallows, so a caller that wants no channel still gets the satellite. The
    // default is only invoked when something actually warns, which is what this case supplies.
    //
    // THE FIELD IN THIS CASE USED TO BE `nativeAddons` AND THAT IS THE WHOLE POINT OF THE SPLIT: the
    // drop policy is right for a convenience and wrong for a consent gate, and the case below is the
    // other half.
    await withTempDir(async (root) => {
      const packageDir = join(root, 'node_modules', 'sloppy')
      mkdirSync(packageDir, { recursive: true })
      writeFileSync(
        join(packageDir, 'package.json'),
        JSON.stringify({
          name: 'sloppy',
          version: '2.0.0',
          lasagnaSatellite: { name: 'sloppy', migrations: 42 },
        }),
        'utf8'
      )
      writeFileSync(
        join(root, 'package.json'),
        JSON.stringify({ name: 'host', type: 'module', dependencies: { sloppy: '2.0.0' } }),
        'utf8'
      )
      const found = await discoverSatellites(root)
      assert.lengthOf(found, 1, 'a satellite with one bad convenience field was dropped entirely')
      assert.notProperty(found[0]!.manifest, 'migrations')
      assert.strictEqual(found[0]!.manifest.name, 'sloppy')
    })
  })

  test('A MALFORMED CONSENT FIELD REFUSES THE WHOLE MANIFEST, so the gate cannot be skipped', async ({
    assert,
  }) => {
    // THE FAIL-OPEN THIS REPLACES WAS REACHED BY THE MOST NATURAL MISTAKE IN THAT FILE. `configure`
    // gates on `if (permissions && permissions.length > 0)` and `if (sat.manifest.nativeAddons &&
    // ...)`, so a declaration the reader dropped leaves the gate reading `undefined` and the gate
    // never fires. A package writing `"permissions": "data_change:tenants"` without the brackets, or
    // `"nativeAddons": "true"` with quotes, was installed with nobody asked about either, on exit 0.
    //
    // Each field is asserted on its own and with the OTHER one absent, because a case that sets both
    // cannot tell which refusal fired, and "the satellite is gone" is true of each.
    for (const bad of [
      { nativeAddons: 'true' },
      { permissions: 'data_change:tenants' },
      { permissions: ['data_change:tenants', 'not_a_real_permission'] },
      { permissions: [42] },
    ]) {
      await withTempDir(async (root) => {
        const packageDir = join(root, 'node_modules', 'sloppy')
        mkdirSync(packageDir, { recursive: true })
        writeFileSync(
          join(packageDir, 'package.json'),
          JSON.stringify({
            name: 'sloppy',
            version: '2.0.0',
            lasagnaSatellite: { name: 'sloppy', ...bad },
          }),
          'utf8'
        )
        writeFileSync(
          join(root, 'package.json'),
          JSON.stringify({ name: 'host', type: 'module', dependencies: { sloppy: '2.0.0' } }),
          'utf8'
        )
        assert.isEmpty(
          await discoverSatellites(root),
          `${JSON.stringify(bad)} left the satellite discoverable, so its consent gate is skippable`
        )
      })
    }
  })

  test('AN EXPLICITLY EMPTY PERMISSIONS LIST DECLARES NONE AND IS HONOURED', async ({ assert }) => {
    // The boundary the refusal above must not swallow. `permissions: []` parses to nothing, drops
    // nothing, and means the package asks for no permission at all, which is a declaration and not a
    // failure to read one. Without this case the repair could have been "refuse unless something
    // parsed", which would have refused every well-behaved package that declares an empty list.
    await withTempDir(async (root) => {
      const packageDir = join(root, 'node_modules', 'modest')
      mkdirSync(packageDir, { recursive: true })
      writeFileSync(
        join(packageDir, 'package.json'),
        JSON.stringify({
          name: 'modest',
          version: '1.0.0',
          lasagnaSatellite: { name: 'modest', permissions: [] },
        }),
        'utf8'
      )
      writeFileSync(
        join(root, 'package.json'),
        JSON.stringify({ name: 'host', type: 'module', dependencies: { modest: '1.0.0' } }),
        'utf8'
      )
      const found = await discoverSatellites(root)
      assert.lengthOf(found, 1, 'an empty permission list was read as an unreadable one')
      assert.notProperty(found[0]!.manifest, 'permissions')
    })
  })

  test('A NON-STRING `version` IS AN ABSENCE AND NEVER A VALUE', async ({ assert }) => {
    // `DiscoveredSatellite.version` is `string | undefined` and it feeds the semver range check a
    // `dependsOn` row declares. Read without the type test, a numeric `version: 1` would reach
    // `satisfiesRange` as a number, and a range check that cannot parse its input is the kind of
    // best-effort that reports a mismatch nobody can act on.
    await withTempDir(async (root) => {
      const packageDir = join(root, 'node_modules', 'odd-version')
      mkdirSync(packageDir, { recursive: true })
      writeFileSync(
        join(packageDir, 'package.json'),
        JSON.stringify({ name: 'odd-version', version: 1, lasagnaSatellite: { name: 'odd' } }),
        'utf8'
      )
      writeFileSync(
        join(root, 'package.json'),
        JSON.stringify({ name: 'host', type: 'module', dependencies: { 'odd-version': '1.0.0' } }),
        'utf8'
      )
      const found = await discoverSatellites(root)
      assert.lengthOf(found, 1)
      assert.isUndefined(found[0]!.version, 'a numeric version was carried through as a value')
    })
  })
})

test.group('configure kit | the rc file and the reminder, which are the other two writes', () => {
  test('A MANIFEST WITH NEITHER PROVIDER NOR COMMANDS NEVER OPENS THE RC FILE', async ({
    assert,
  }) => {
    // The absence is the assertion, and it is asserted on the CALL and not on the file. Every
    // `updateRcFile` is an AST rewrite of the host's `adonisrc.ts`, so calling it with a callback
    // that adds nothing still reformats a file the host owns. A satellite that ships only a service
    // has nothing to register and must leave it alone.
    await withTempDir(async (root) => {
      const { codemods, rc } = recordingCodemods(seed(root, []))
      await registerSatelliteInRcFile(codemods, { name: 'service-only' })
      assert.isEmpty(rc, 'a satellite with nothing to register rewrote adonisrc.ts')
    })
  })

  test('each of the three declarations registers exactly what it declares and nothing else', async ({
    assert,
  }) => {
    await withTempDir(async (root) => {
      const { codemods, rc } = recordingCodemods(seed(root, []))
      await registerSatelliteInRcFile(codemods, { name: 'p', provider: '@me/p/provider' })
      await registerSatelliteInRcFile(codemods, { name: 'c', commands: '@me/c/commands' })
      await registerSatelliteInRcFile(codemods, {
        name: 'both',
        provider: '@me/b/provider',
        commands: '@me/b/commands',
      })
      assert.deepEqual(rc, [
        { providers: ['@me/p/provider'], commands: [] },
        { providers: [], commands: ['@me/c/commands'] },
        { providers: ['@me/b/provider'], commands: ['@me/b/commands'] },
      ])
    })
  })

  test('A MANIFEST THAT DECLARES NOTHING PRINTS ITS HEADER AND NO EMPTY SECTIONS', async ({
    assert,
  }) => {
    // Every section is guarded on a non-empty declaration, which is what keeps the reminder worth
    // reading. A satellite with no env and no config block printing `Required environment
    // variables: ` is the shape that teaches an operator to scroll past the whole block.
    const lines: string[] = []
    const logger = { log: (m: string) => lines.push(m), info: () => {}, warning: () => {} }
    printSatelliteManifest(logger, { name: 'bare' })
    assert.deepEqual(lines, ['', '— bare satellite — additional setup —'])
  })

  test('AN EMPTY ARRAY IS TREATED AS AN ABSENCE AND NOT AS A DECLARATION', async ({ assert }) => {
    // `permissions: []`, `requires: []`, `install: []` and `env: []` are what a generator emits for
    // a satellite that declares the field and has nothing to put in it. Each section tests the
    // LENGTH and not the presence, so all four stay silent, and this case holds all four at once
    // because the four reads are four separate chances to get it wrong.
    const lines: string[] = []
    const logger = { log: (m: string) => lines.push(m), info: () => {}, warning: () => {} }
    printSatelliteManifest(logger, {
      name: 'declared-empty',
      permissions: [],
      requires: [],
      install: [],
      env: [],
    })
    assert.lengthOf(lines, 2, `an empty declaration printed a section: ${lines.join(' | ')}`)
  })

  test('PERMISSIONS REACH THE OPERATOR IN DESCRIBED FORM, never as the wire string alone', async ({
    assert,
  }) => {
    // Consent to `data_change:users,orders` is not consent at all if what is on screen is that
    // string. The unknown wire form passes through verbatim, which is the forward-compatible arm: an
    // older core must not hide a capability it does not recognise.
    const lines: string[] = []
    const logger = { log: (m: string) => lines.push(m), info: () => {}, warning: () => {} }
    printSatelliteManifest(logger, {
      name: 'nosy',
      permissions: ['data_change:users,orders', 'network:external', 'from-the-future'],
    })
    const printed = lines.join('\n')
    assert.include(printed, 'observes writes on: users, orders')
    assert.include(printed, 'outbound calls to hosts outside the cluster')
    assert.include(printed, 'from-the-future')
    assert.notInclude(printed, 'data_change:users,orders')
  })

  test('a config snippet is printed LINE BY LINE, so a multi-line block stays pasteable', async ({
    assert,
  }) => {
    // The snippet goes through the logger, which prefixes each call; handed over whole it would
    // arrive as one line with escapes in it and the operator could not paste it.
    const lines: string[] = []
    const logger = { log: (m: string) => lines.push(m), info: () => {}, warning: () => {} }
    printSatelliteManifest(logger, {
      name: 'blocky',
      configSnippet: 'blocky: {\n  on: true,\n},',
      docs: 'https://example.invalid/blocky',
    })
    assert.include(lines, '  blocky: {')
    assert.include(lines, '    on: true,')
    assert.include(lines, '  },')
    assert.include(lines, 'Docs: https://example.invalid/blocky')
  })

  test('A DEFAULT `onWarn` SWALLOWS, so a caller that does not want the channel is not forced to pass one', async ({
    assert,
  }) => {
    // The default parameter is a real arm rather than decoration: `buildMigrationAliasMap` is called
    // from readers that have no logger, and a default that threw or wrote to the console would turn
    // a malformed third-party manifest into noise on a path nobody asked to be told about. Reached
    // by handing it an input that DOES warn and no third argument, which is the only call that
    // invokes the default at all.
    await withTempDir(async (root) => {
      const map = buildMigrationAliasMap(root, [
        {
          packageName: 'quiet-warner',
          root: join(root, 'node_modules', 'quiet-warner'),
          manifest: {
            name: 'quiet-warner',
            migrationAliases: [{ from: 'legacy', migration: 'target' }],
          },
        },
      ])
      assert.isEmpty([...map.keys()], 'an unowned alias survived')
    })
  })

  test('the prerequisite section prints the command that publishes it', async ({ assert }) => {
    const lines: string[] = []
    const logger = { log: (m: string) => lines.push(m), info: () => {}, warning: () => {} }
    printSatelliteManifest(logger, { name: 'needs', requires: ['audit', 'rls'] })
    assert.include(lines.join('\n'), 'node ace configure @adonisjs-lasagna/sol --with=audit,rls')
  })
})
