import { test } from '@japa/runner'
import { cpSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { discoverSatellites, satelliteMigrationDirs } from '../../../../src/sdk/configure_kit.js'

/**
 * SATELLITE DISCOVERY ACROSS PACKAGING SHAPES, against three committed fixtures whose only
 * difference is the `exports` map of their own `package.json`.
 *
 * WHY THIS EXISTS, MEASURED. The closing round of `WAVE-2-2026-10-31-the-carry.md` raised this as
 * finding 15. `resolvePackageRoot` had two routes and both resolve a module specifier, so both are
 * judged by the package's `exports` map under the `require` condition. A package whose map is the
 * conditional form `{ "types", "import" }` exports no `./package.json` and answers no `require`
 * condition, so both routes threw `ERR_PACKAGE_PATH_NOT_EXPORTED` and the package was skipped. That
 * is the shape `03-abi.md`'s ABI-01 permits and the shape sol publishes all nineteen of its own
 * entries under, so the first satellite packaged the way the kernel is packaged would have been
 * invisible to `plugin:doctor`, invisible to `health:check`, and absent from the per-tenant
 * migration directories `tenant:migrate` folds in, which means its tables were never created on any
 * tenant. It was invisible in silence, because a dependency that does not resolve is not an error:
 * most of a host's dependencies are not satellites.
 *
 * Run against the two frozen routes, three of these seven cases fail: the discovery case, the
 * migration case and the aliased install, each naming a package the host installed and discovery
 * did not return. That is the red this spec was watched going, and three further mutants were
 * watched too, each killed by a different case: the walk put first (the linked-store case alone),
 * the walk refusing to look in a parent, and the walk comparing the name it finds with the name the
 * host asked for.
 *
 * WHY A FIXTURE PER SHAPE AND NOT ONE ASSERTION. The resolution routes are the whole of what makes a
 * satellite visible, and which of them answers depends on a field of somebody else's package rather
 * than on anything sol controls. A single host with a single satellite in it proves one shape and
 * says nothing about the next one, which is exactly how the shape sol uses for itself went
 * unmeasured through a whole wave. So each shape is a committed package, and the comparison is
 * controlled: the third case below holds the three fixtures byte-identical apart from the map.
 */

const here = dirname(fileURLToPath(import.meta.url))
const packageRoot = resolve(here, '../../../..')
const fixturesRoot = join(packageRoot, 'tests/fixtures/satellite_exports')

/** The committed fixture directory for each shape, and the package name it is installed under. */
const STRING_SHAPE = { fixture: 'exports_string', dep: '@lasagna-fixture/exports-string' }
const DEFAULT_SHAPE = { fixture: 'exports_default', dep: '@lasagna-fixture/exports-default' }
const IMPORT_SHAPE = { fixture: 'exports_import', dep: '@lasagna-fixture/exports-import' }

/** The same package as IMPORT_SHAPE, installed under a name that is not its own. */
const ALIAS_DEP = 'aliased-satellite'

/** Declared by the host and installed nowhere. */
const ABSENT_DEP = '@lasagna-fixture/absent'

function readJsonObject(file: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'))
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error(`${file} does not hold a JSON object`)
  }
  return parsed as Record<string, unknown>
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  return value as Record<string, unknown>
}

/**
 * The condition names of a package's `exports["."]` entry, which is where both sol and the fixtures
 * put their conditional map. An `exports` field that is a bare string carries no conditions at all
 * and answers with an empty list.
 */
function dotConditions(pkgJson: Record<string, unknown>): string[] {
  const dot = asRecord(asRecord(pkgJson.exports)?.['.'])
  return dot === undefined ? [] : Object.keys(dot)
}

function install(nodeModules: string, fixture: string, asName: string): void {
  const target = join(nodeModules, asName)
  mkdirSync(dirname(target), { recursive: true })
  cpSync(join(fixturesRoot, fixture), target, { recursive: true })
}

/**
 * A throwaway host tree, built from the committed fixtures and removed in a `finally`.
 *
 * THE PLACEMENTS ARE PART OF THE FIXTURE. The host is `app/` inside a workspace root, so two
 * satellites sit in the host's own `node_modules` and two are hoisted to the parent's, which is what
 * npm does the moment a version conflicts and what every workspace does by default. Node's own
 * package resolution walks that chain, so the third route walks it too, and a fixture that put
 * everything in one directory would leave the walk's only reason untested.
 */
async function withFixtureHost<T>(run: (hostRoot: string) => T | Promise<T>): Promise<T> {
  const root = join(
    packageRoot,
    `.tmp-satellite-exports-${process.pid}-${Math.random().toString(36).slice(2)}`
  )
  const app = join(root, 'app')
  try {
    install(join(app, 'node_modules'), IMPORT_SHAPE.fixture, IMPORT_SHAPE.dep)
    install(join(app, 'node_modules'), STRING_SHAPE.fixture, STRING_SHAPE.dep)
    install(join(root, 'node_modules'), DEFAULT_SHAPE.fixture, DEFAULT_SHAPE.dep)
    install(join(root, 'node_modules'), IMPORT_SHAPE.fixture, ALIAS_DEP)
    writeFileSync(
      join(app, 'package.json'),
      JSON.stringify(
        {
          name: 'fixture-host',
          private: true,
          type: 'module',
          dependencies: {
            [STRING_SHAPE.dep]: '1.0.0',
            [DEFAULT_SHAPE.dep]: '1.0.0',
            [IMPORT_SHAPE.dep]: '1.0.0',
            [ALIAS_DEP]: `npm:${IMPORT_SHAPE.dep}@1.0.0`,
          },
          devDependencies: { [ABSENT_DEP]: '1.0.0' },
        },
        null,
        2
      ) + '\n',
      'utf8'
    )
    // Awaited INSIDE the try, not returned from it. A `return run(app)` hands the caller a pending
    // promise and runs the `finally` at once, so the tree would be removed while discovery was still
    // reading it, and the case would fail on a race rather than on the thing it asserts.
    return await run(app)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

/** The directory a content-addressed installer keeps the real package in. pnpm's own name for it. */
const STORE_DIR = '.pnpm'

/**
 * A throwaway host whose satellite is installed the way pnpm installs one: the real package under
 * `node_modules/<store>/<name>@<version>/node_modules/<name>`, and `node_modules/<name>` a link
 * pointing at it. The shape is the conditional-default fixture, because that is a shape the second
 * resolution route answers, which is what makes the three routes disagree about the path.
 */
async function withLinkedStore<T>(
  run: (hostRoot: string, dep: string) => T | Promise<T>
): Promise<T> {
  const root = join(
    packageRoot,
    `.tmp-satellite-linked-${process.pid}-${Math.random().toString(36).slice(2)}`
  )
  const dep = DEFAULT_SHAPE.dep
  try {
    const real = join(root, 'node_modules', STORE_DIR, `${dep}@1.0.0`, 'node_modules', dep)
    mkdirSync(dirname(real), { recursive: true })
    cpSync(join(fixturesRoot, DEFAULT_SHAPE.fixture), real, { recursive: true })

    const link = join(root, 'node_modules', dep)
    mkdirSync(dirname(link), { recursive: true })
    try {
      // A junction rather than a symlink, which is what Windows grants without elevation and what
      // every other platform treats as an ordinary directory link. A case that cannot build its own
      // layout refuses loudly: skipping it quietly would leave the one claim it exists for untested
      // while the file still read as covering it.
      symlinkSync(real, link, 'junction')
    } catch (error) {
      throw new Error(
        `this case needs a directory link at ${link} and could not create one: ` +
          `${error instanceof Error ? error.message : String(error)}`
      )
    }

    writeFileSync(
      join(root, 'package.json'),
      JSON.stringify(
        { name: 'linked-host', private: true, type: 'module', dependencies: { [dep]: '1.0.0' } },
        null,
        2
      ) + '\n',
      'utf8'
    )
    return await run(root, dep)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

test.group('behavior: satellite discovery across packaging shapes', () => {
  test('every exports shape is discovered, the one sol publishes itself included', async ({
    assert,
  }) => {
    // Finding 15's own measurement. The string form and the `{ types, default }` form were found by
    // the two frozen routes; `{ types, import }` was found by neither and reached nobody.
    const warnings: string[] = []
    const found = await withFixtureHost((hostRoot) =>
      discoverSatellites(hostRoot, (message) => warnings.push(message))
    )

    assert.deepEqual(
      found.map((satellite) => satellite.packageName).sort(),
      [ALIAS_DEP, DEFAULT_SHAPE.dep, IMPORT_SHAPE.dep, STRING_SHAPE.dep].sort(),
      'a satellite the host installed and declared must be discovered whatever its exports map says'
    )
    assert.deepEqual(warnings, [], 'a well-formed manifest warns about nothing')
  })

  test('the conditional fixture carries the conditions sol publishes under', ({ assert }) => {
    // The hold that keeps the fixture from drifting away from the thing it stands for. The fixture is
    // only a reproduction while its conditions are the ones sol's own package.json writes, so if a
    // later wave republishes sol under a different set this case goes red and the fixture follows it
    // rather than quietly testing a shape nobody ships.
    const solConditions = dotConditions(readJsonObject(join(packageRoot, 'package.json')))
    const fixtureConditions = dotConditions(
      readJsonObject(join(fixturesRoot, IMPORT_SHAPE.fixture, 'package.json'))
    )

    assert.deepEqual(
      solConditions,
      ['types', 'import'],
      "sol's own entries publish under exactly the two conditions ABI-01 names"
    )
    assert.deepEqual(
      fixtureConditions,
      solConditions,
      "the fixture stands for the shape sol publishes, so its conditions are sol's conditions"
    )
  })

  test('the three fixtures differ in nothing but their exports map', ({ assert }) => {
    // What makes the first case a comparison rather than three unrelated packages. Strip the three
    // fields that have to differ, the package name, the manifest's own slug and the map itself, and
    // what is left must be identical, or a passing discovery could be explained by a field this spec
    // never looked at.
    const strip = (shape: { fixture: string }): Record<string, unknown> => {
      const pkgJson = readJsonObject(join(fixturesRoot, shape.fixture, 'package.json'))
      const manifest = { ...asRecord(pkgJson.lasagnaSatellite) }
      delete manifest.name
      return { ...pkgJson, name: undefined, exports: undefined, lasagnaSatellite: manifest }
    }

    assert.deepEqual(
      strip(STRING_SHAPE),
      strip(DEFAULT_SHAPE),
      'the string and conditional-default fixtures'
    )
    assert.deepEqual(
      strip(DEFAULT_SHAPE),
      strip(IMPORT_SHAPE),
      'the conditional-default and conditional-import ones'
    )
  })

  test('a satellite only the node_modules walk reaches still contributes its migrations', async ({
    assert,
  }) => {
    // The consequence, and the reason the finding was blocking rather than cosmetic. Discovery is not
    // a listing: `tenant:migrate` folds these paths into `extraMigrationPaths`, so a satellite that
    // discovery cannot see ships tables that are never created on any tenant.
    const dirs = await withFixtureHost(async (hostRoot) =>
      satelliteMigrationDirs(hostRoot, await discoverSatellites(hostRoot))
    )

    assert.include(
      dirs,
      `node_modules/${IMPORT_SHAPE.dep}/db/migrations`,
      "the conditional-import satellite sits in the host's own node_modules and is reached there"
    )
    assert.include(
      dirs,
      `../node_modules/${DEFAULT_SHAPE.dep}/db/migrations`,
      'a hoisted satellite is reached in the parent of the host root, which is where npm put it'
    )
  })

  test('an aliased install is discovered under the name the host declares', async ({ assert }) => {
    // `"aliased-satellite": "npm:@lasagna-fixture/exports-import@1.0.0"` installs one package under
    // another name, so the directory and the manifest inside it disagree. The walk deliberately does
    // not compare them: the host's name is the one every other sol path uses as the key, and the
    // manifest's own slug travels inside. Comparing them would turn an alias install into an
    // undiscoverable satellite.
    const found = await withFixtureHost((hostRoot) => discoverSatellites(hostRoot))
    const aliased = found.find((satellite) => satellite.packageName === ALIAS_DEP)

    assert.isDefined(aliased, 'an aliased install is still an installed satellite')
    assert.equal(
      aliased?.manifest.name,
      'exports-import',
      'the slug comes from the manifest the package ships, not from the directory it was installed into'
    )
  })

  test('a satellite the resolving routes answer keeps the root they resolve', async ({
    assert,
  }) => {
    // THE ORDER OF THE ROUTES, which is the one claim in `resolvePackageRoot` that no other case
    // here can see, because it is only observable where the three routes disagree about the path.
    // They disagree under pnpm: `node_modules/<dep>` is a link and the two resolving routes return
    // the realpath behind it, which carries the version, while the walk returns the link. The walk is
    // last for that reason. `satelliteMigrationDirs` turns whichever root it is given into the
    // relative path Lucid stores as `adonis_schema.name`, so a satellite that moved from one to the
    // other would have every migration it has ever run renamed underneath it and run again.
    //
    // What this case pins is the order and not the merit of the realpath. The realpath carrying the
    // version is its own wart, inherited whole from the frozen package: it means a pnpm host's
    // migration ledger names move when the satellite's version moves. Repairing that is a decision
    // about the ledger and not about discovery, and it is disclosed rather than taken here.
    const { root, dep } = await withLinkedStore(async (hostRoot, dependency) => ({
      root: (await discoverSatellites(hostRoot)).find((s) => s.packageName === dependency)?.root,
      dep: dependency,
    }))

    assert.isDefined(root, `${dep} is installed and must be discovered`)
    assert.include(
      (root ?? '').split(sep).join('/'),
      `node_modules/${STORE_DIR}/${dep}@1.0.0/node_modules/${dep}`,
      'the entry resolves through the link to the store, and that is the root discovery keeps'
    )
  })

  test('a dependency the host declares and has not installed is skipped in silence', async ({
    assert,
  }) => {
    // The other half of the silence, and it is a decision rather than an oversight. This walk ends at
    // the filesystem root having found nothing, and the dependency is simply not there: a host that
    // installed with `--omit=dev` still lists every devDependency, so a line per unresolved one would
    // be noise on every configure run.
    const warnings: string[] = []
    const found = await withFixtureHost((hostRoot) =>
      discoverSatellites(hostRoot, (message) => warnings.push(message))
    )

    assert.notInclude(
      found.map((satellite) => satellite.packageName),
      ABSENT_DEP,
      'a declared dependency that is not installed is not a satellite'
    )
    assert.deepEqual(warnings, [], 'and it is not an error either')
  })
})
