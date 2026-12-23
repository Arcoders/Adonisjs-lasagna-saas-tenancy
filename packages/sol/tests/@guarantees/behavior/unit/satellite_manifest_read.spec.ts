import { test } from '@japa/runner'
import { readSatelliteManifest } from '../../../../src/sdk/manifest.js'

/**
 * Reading the `lasagnaSatellite` key of somebody else's `package.json`, where every field starts as
 * `unknown`.
 *
 * TWO ANSWERS LOOK THE SAME AND MEAN OPPOSITE THINGS, which is what this file is about. `null` from
 * this reader means "this package is not a satellite", and `configure` walks the whole dependency
 * tree, so the overwhelming majority of the packages it reads answer `null` and that answer must be
 * SILENT. A satellite that declared the key and got it wrong also answers `null`, and that one must
 * warn, because somebody meant something by it. Getting those two the same way round is the whole
 * difference between a configure run that prints one actionable line and one that prints forty lines
 * about `lodash`.
 *
 * The rest of the file is the optional fields, where the contract is drop-the-field-and-keep-going
 * for every one except the two an install asks consent about, which refuse the manifest.
 * The assertion that carries most of the weight is the one about ABSENCE: a dropped field leaves no
 * key at all, which `exactOptionalPropertyTypes` makes a different state from a key holding
 * `undefined`, and it is the state every reader downstream tests with a truthiness check or a
 * `!== undefined`. The escaping-path and consent fields are held in
 * `tests/@guarantees/security/unit/satellite_manifest_paths.spec.ts`; what is here is the rest.
 */

const read = (pkgJson: unknown) => {
  const warns: string[] = []
  const manifest = readSatelliteManifest(pkgJson, (m) => warns.push(m))
  return { manifest, warns }
}

const sat = (lasagnaSatellite: unknown, name = '@me/sat') => read({ name, lasagnaSatellite })

/** Every optional field the manifest interface declares, which is the absence vocabulary. */
const OPTIONAL_FIELDS = [
  'satelliteApi',
  'pluginApiVersion',
  'minMergedCoverage',
  'aliases',
  'migrations',
  'perTenantMigrations',
  'migrationAliases',
  'requires',
  'dependsOn',
  'provider',
  'commands',
  'env',
  'install',
  'configSnippet',
  'docs',
  'permissions',
  'nativeAddons',
] as const

test.group('manifest read | not a satellite is not a complaint', () => {
  test('a package with no manifest key answers null and says NOTHING', ({ assert }) => {
    // The corpus is every shape a `package.json` can be by the time it reaches here, including the
    // ones that are not objects at all, because the file is read and `JSON.parse`d by the caller and
    // a `package.json` holding `null` or a bare string parses fine.
    const notSatellites: unknown[] = [
      undefined,
      null,
      'a string',
      7,
      [],
      {},
      { name: '@me/x' },
      { name: '@me/x', lasagnaSatellite: null },
      { name: '@me/x', lasagnaSatellite: 'audit' },
      { name: '@me/x', lasagnaSatellite: [] },
      { name: '@me/x', lasagnaSatellite: 7 },
    ]
    assert.isAbove(notSatellites.length, 8, 'the non-satellite corpus is trivial')
    for (const pkgJson of notSatellites) {
      const { manifest, warns } = read(pkgJson)
      assert.isNull(manifest, `${JSON.stringify(pkgJson)} read as a satellite`)
      assert.isEmpty(warns, `${JSON.stringify(pkgJson)} warned about not being a satellite`)
    }
  })

  test('A DECLARED MANIFEST WITH NO USABLE NAME ANSWERS null AND WARNS, which is the other half', ({
    assert,
  }) => {
    // Same return value, opposite situation. The key is present, so this is a satellite whose author
    // made a mistake, and the only way they find out is this line. An array is in the corpus because
    // `typeof [] === 'object'` and a reader checking the type rather than the value would take it.
    for (const name of [undefined, '', 7, null, [], {}]) {
      const { manifest, warns } = sat(name === undefined ? {} : { name })
      assert.isNull(manifest)
      assert.lengthOf(warns, 1)
      assert.include(warns[0]!, '"lasagnaSatellite.name" is required')
    }
  })

  test('CALLED WITH NO WARN CALLBACK IT IS SILENT RATHER THAN BROKEN', ({ assert }) => {
    // The default parameter exists so that a satellite's own configure hook, and any caller that
    // just wants the parsed manifest, can read one without supplying a logger. A default of
    // `undefined` with an unguarded call would turn every dropped field into a TypeError thrown out
    // of a `package.json` read, so the path that drops the most fields at once is the one driven
    // here, and the assertion is that it both survives and still drops. The two consent fields have
    // their own route out, a refusal, and it warns too, so each is driven on its own below.
    const manifest = readSatelliteManifest({
      name: '@me/sat',
      lasagnaSatellite: {
        name: 'sat',
        migrations: '../../escape',
        satelliteApi: 'one',
        dependsOn: 'nope',
        minMergedCoverage: { lines: 'high' },
      },
    })
    assert.deepEqual(manifest, { name: 'sat' })
    for (const refused of [
      { name: '' },
      { name: 'sat', nativeAddons: 'true' },
      { name: 'sat', permissions: ['not-a-permission'] },
      { name: 'sat', permissions: 'scheduler' },
      { name: 'sat', permissions: [42] },
    ]) {
      assert.isNull(readSatelliteManifest({ name: '@me/sat', lasagnaSatellite: refused }))
    }
  })

  test('the warning names the PACKAGE, and says so even when the package has no name', ({
    assert,
  }) => {
    // The operator reads this on a terminal with no other context, so a message that names the
    // manifest field and not the package sends them grepping their own `node_modules`.
    assert.include(sat({}, '@me/real').warns[0]!, '@me/real')
    assert.include(read({ lasagnaSatellite: {} }).warns[0]!, '<unknown package>')
  })

  test('a name is all it takes, and then every other key is ABSENT rather than undefined', ({
    assert,
  }) => {
    // The total assertion over the optional vocabulary. `exactOptionalPropertyTypes` is on, so a
    // field that was never declared has no key, and that is what makes `if (manifest.provider)`,
    // `manifest.migrations !== undefined` and a `JSON.stringify` of this object all agree about the
    // same satellite. A reader that initialised its result with seventeen `undefined` fields would
    // typecheck, read correctly everywhere in this package, and serialise into a manifest that
    // declares every field it does not have.
    const { manifest, warns } = sat({ name: 'minimal' })
    assert.deepEqual(manifest, { name: 'minimal' })
    assert.isEmpty(warns)
    assert.isAbove(OPTIONAL_FIELDS.length, 15, 'the optional-field vocabulary is trivial')
    for (const field of OPTIONAL_FIELDS) assert.notProperty(manifest, field)
    assert.deepEqual(Object.keys(manifest ?? {}), ['name'])
  })

  test('a fully declared manifest keeps every field, which is the anti-inert half of all of it', ({
    assert,
  }) => {
    // Without this case a reader that dropped everything unconditionally would pass every drop
    // assertion in this file and in its security sibling, and no satellite would ever be wired.
    const { manifest, warns } = sat({
      name: 'everything',
      satelliteApi: 1,
      pluginApiVersion: 2,
      minMergedCoverage: { lines: 80, branches: 70 },
      aliases: ['short'],
      migrations: 'migrations',
      perTenantMigrations: 'build/tenant_migrations',
      migrationAliases: [{ from: 'legacy', migration: 'mine' }],
      requires: ['audit'],
      dependsOn: ['@me/dep'],
      provider: 'build/provider.js',
      commands: 'build/commands.js',
      env: ['MY_KEY'],
      install: ['npm i x'],
      configSnippet: 'snippet',
      docs: 'https://example.test',
      permissions: ['scheduler'],
      nativeAddons: false,
    })
    assert.isEmpty(warns)
    for (const field of OPTIONAL_FIELDS) {
      assert.property(manifest, field, `${field} was dropped from a valid manifest`)
    }
  })
})

test.group('manifest read | dependsOn accepts two spellings and refuses the rest', () => {
  test('a bare package name is shorthand for an object with no range', ({ assert }) => {
    // And the object it becomes carries NO `range` key, which is what the resolver reads with
    // `if (dep.range && resolved.version)`. A shorthand that produced `{ pkg, range: undefined }`
    // would behave identically there and differently in a `JSON.stringify`, which is how a declared
    // range of `undefined` ends up in somebody's lockfile-adjacent tooling.
    const { manifest, warns } = sat({ name: 'sat', dependsOn: ['@me/a', { pkg: '@me/b' }] })
    assert.deepEqual(manifest?.dependsOn, [{ pkg: '@me/a' }, { pkg: '@me/b' }])
    assert.notProperty(manifest?.dependsOn?.[0], 'range')
    assert.isEmpty(warns)
  })

  test('A DECLARED RANGE OF EMPTY STRING LEAVES NO RANGE KEY, not an empty one', ({ assert }) => {
    // The resolver treats a falsy range as "no range declared", so an empty string already behaves
    // as absent there. Keeping the two spellings apart at the boundary is what stops the next reader
    // of this field from having to know that.
    const { manifest } = sat({ name: 'sat', dependsOn: [{ pkg: '@me/a', range: '' }] })
    assert.deepEqual(manifest?.dependsOn, [{ pkg: '@me/a' }])
    assert.notProperty(manifest?.dependsOn?.[0], 'range')
  })

  test('a declared range is kept verbatim, because evaluating it belongs to the resolver', ({
    assert,
  }) => {
    const { manifest } = sat({ name: 'sat', dependsOn: [{ pkg: '@me/a', range: '>=1 <2' }] })
    assert.deepEqual(manifest?.dependsOn, [{ pkg: '@me/a', range: '>=1 <2' }])
  })

  test('an entry that is neither spelling is dropped, named in the warning, and loses nobody else', ({
    assert,
  }) => {
    // The warning quotes the entry as JSON because the author has to find it in their own file, and
    // the surviving entries are asserted so that one bad entry is not a dropped dependency graph.
    const { manifest, warns } = sat({
      name: 'sat',
      dependsOn: ['@me/good', '', { range: '^1.0.0' }, { pkg: '' }, 7, null],
    })
    assert.deepEqual(manifest?.dependsOn, [{ pkg: '@me/good' }])
    assert.lengthOf(warns, 5)
    for (const w of warns) assert.include(w, 'must be a package name')
  })

  test('a dependsOn that is not an array is dropped with a warning and no key', ({ assert }) => {
    const { manifest, warns } = sat({ name: 'sat', dependsOn: { pkg: '@me/a' } })
    assert.notProperty(manifest, 'dependsOn')
    assert.lengthOf(warns, 1)
    assert.include(warns[0]!, 'must be an array')
  })

  test('an array whose every entry was dropped leaves no key, not an empty list', ({ assert }) => {
    // An empty `dependsOn: []` and an absent one are the same fact about the satellite, and the
    // resolver loops over `sat.manifest.dependsOn ?? []` either way. The key's absence is what keeps
    // a reader from drawing a distinction that does not exist.
    const { manifest } = sat({ name: 'sat', dependsOn: [] })
    assert.notProperty(manifest, 'dependsOn')
    assert.notProperty(sat({ name: 'sat', dependsOn: [7] }).manifest, 'dependsOn')
  })
})

test.group('manifest read | the two version integers are integers', () => {
  for (const field of ['satelliteApi', 'pluginApiVersion'] as const) {
    test(`a positive integer "${field}" is kept and anything else is dropped with a warning`, ({
      assert,
    }) => {
      // Both fields gate a compatibility decision: `satelliteApi` can refuse the install outright
      // and `pluginApiVersion` is mirrored against a code literal by a guard. A string `"1"` is the
      // shape to watch, because it compares against a number with `>` perfectly happily in
      // JavaScript and would have made the ABI gate work by coincidence. Zero and the negatives are
      // refused because a version counts from one, and `Infinity` because it is not an integer.
      assert.deepEqual(sat({ name: 'sat', [field]: 3 }).manifest, { name: 'sat', [field]: 3 })
      for (const bad of [0, -1, 1.5, '1', Number.NaN, Number.POSITIVE_INFINITY, true, null]) {
        const { manifest, warns } = sat({ name: 'sat', [field]: bad })
        assert.notProperty(manifest, field, `${String(bad)} was kept as ${field}`)
        assert.lengthOf(warns, 1)
        assert.include(warns[0]!, 'must be a positive integer')
      }
    })
  }
})

test.group('manifest read | coverage floors, where zero is a value', () => {
  test('the four known metrics are kept and ZERO is one of them', ({ assert }) => {
    // The R6 trap in this field. A floor of zero is a satellite declaring that it has no floor yet,
    // which is a real thing to declare and a different thing from declaring nothing: read with
    // `if (v)` or `v || undefined`, zero becomes absent, and whatever the merged-coverage gate does
    // about a satellite with no declared floor it now does about one that declared the lowest.
    const { manifest, warns } = sat({
      name: 'sat',
      minMergedCoverage: { lines: 0, functions: 100, branches: 70.5, statements: 1 },
    })
    assert.deepEqual(manifest?.minMergedCoverage, {
      lines: 0,
      functions: 100,
      branches: 70.5,
      statements: 1,
    })
    assert.isEmpty(warns)
  })

  test('a percentage outside [0, 100] and a non-number are each ignored, key by key', ({
    assert,
  }) => {
    // Per key rather than per object, so one nonsense metric does not cost the three good ones.
    const { manifest } = sat({
      name: 'sat',
      minMergedCoverage: { lines: 101, functions: -1, branches: '70', statements: 80 },
    })
    assert.deepEqual(manifest?.minMergedCoverage, { statements: 80 })
  })

  test('an unknown metric is ignored rather than carried', ({ assert }) => {
    const { manifest } = sat({
      name: 'sat',
      minMergedCoverage: { lines: 90, mutationScore: 60 },
    })
    assert.deepEqual(manifest?.minMergedCoverage, { lines: 90 })
  })

  test('an object with nothing usable in it is dropped WITH a warning, and so is a non-object', ({
    assert,
  }) => {
    // The author declared a floor and will believe it is enforced, so silence here is the worst
    // outcome of the three: the gate reads no floor, the package publishes, and nobody is wrong on
    // the record.
    for (const bad of [{}, { lines: 'high' }, 90, 'lines:90', [], null]) {
      const { manifest, warns } = sat({ name: 'sat', minMergedCoverage: bad })
      assert.notProperty(manifest, 'minMergedCoverage', `${JSON.stringify(bad)} was kept`)
      assert.lengthOf(warns, 1)
      assert.include(warns[0]!, 'percentage numbers')
    }
  })
})

test.group('manifest read | the four string lists', () => {
  test('non-strings and empty strings are filtered out of a list that has something in it', ({
    assert,
  }) => {
    const { manifest } = sat({
      name: 'sat',
      aliases: ['short', '', 7, null, 'other'],
      requires: ['audit'],
      env: ['A_KEY'],
      install: ['npm i x'],
    })
    assert.deepEqual(manifest?.aliases, ['short', 'other'])
  })

  test('A LIST THAT IS NOT A LIST IS DROPPED IN SILENCE, which is a measured gap', ({ assert }) => {
    // Recorded rather than repaired, and it is the commonest manifest typo there is: `aliases` and
    // `requires` are singular in the author's head, so `"aliases": "billing"` is what gets written.
    // `cleanStringArray` returns `undefined` for a non-array with no `onWarn` call anywhere on that
    // path, so the author gets no line at all, and what the operator sees later is
    // `configure --with=billing` reporting an unknown feature while the installed package sits
    // there declaring that very alias. Every other field in this reader warns on a type it refuses.
    //
    // It is left alone because this body is carried and the repair owes a ledger row that only the
    // main session may write.
    for (const field of ['aliases', 'requires', 'env', 'install'] as const) {
      const { manifest, warns } = sat({ name: 'sat', [field]: 'one-thing' })
      assert.notProperty(manifest, field)
      assert.isEmpty(warns, `${field} warned, so this recorded gap has been repaired`)
    }
  })

  test('a list of nothing usable leaves no key', ({ assert }) => {
    const { manifest } = sat({ name: 'sat', aliases: ['', 7], requires: [] })
    assert.notProperty(manifest, 'aliases')
    assert.notProperty(manifest, 'requires')
  })

  test('configSnippet and docs take any string and nothing else, silently', ({ assert }) => {
    assert.deepEqual(sat({ name: 'sat', configSnippet: '', docs: 'x' }).manifest, {
      name: 'sat',
      configSnippet: '',
      docs: 'x',
    })
    const { manifest, warns } = sat({ name: 'sat', configSnippet: 7, docs: ['x'] })
    assert.deepEqual(manifest, { name: 'sat' })
    assert.isEmpty(warns)
  })
})
