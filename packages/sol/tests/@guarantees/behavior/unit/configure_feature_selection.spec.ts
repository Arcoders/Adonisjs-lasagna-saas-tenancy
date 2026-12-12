import { test } from '@japa/runner'
import {
  ALL_FEATURES,
  KNOWN_FEATURES,
  OPT_IN_BUNDLES,
  SATELLITE_BUNDLES,
  filterUnknown,
  parseWithFlag,
  partitionSatellitesByApiCompat,
  resolveMigrationStubs,
} from '../../../../src/boot/configure_support.js'
import { SATELLITE_API_VERSION } from '../../../../src/sdk/api_version.js'
import type { DiscoveredSatellite, SatelliteDependency } from '../../../../src/sdk/manifest.js'

/**
 * The four pure decisions `configure` makes before it writes anything: what the operator asked for,
 * which of it this core publishes itself, which migration stubs that comes to, and which of the
 * installed satellites are allowed to be wired at all.
 *
 * WHY `parseWithFlag` RETURNING `null` IS THE SHARPEST THING IN THIS FILE. `configure.ts:155` reads
 * `if (fromFlag)` and its `else` branch opens the INTERACTIVE PROMPT. So `null` and `[]` are not two
 * spellings of "nothing selected": `null` means the operator did not answer and will be asked, and
 * `[]` means they answered with nothing and will not be. That is a decision about whether a terminal
 * blocks, derived entirely from which of two empty things this function returns, and no type in the
 * language distinguishes them once a reader has written `?? []`.
 *
 * The second thing worth the space is that `ALL_FEATURES` and `KNOWN_FEATURES` are two different
 * vocabularies on purpose and the interactive prompt is built from the smaller one. A bundle that
 * moved from `OPT_IN_BUNDLES` into `SATELLITE_BUNDLES` would be offered by default, and two of the
 * four opt-in bundles publish a migration that is documented to FAIL `migration:run` until a human
 * has edited it. So the split is held in both directions below rather than assumed.
 */

test.group('configure flag | not asked is not the same as asked for nothing', () => {
  test('NO FLAG IS `null`, which is what sends the operator to the prompt', ({ assert }) => {
    assert.isNull(parseWithFlag(undefined))
    assert.isNull(parseWithFlag(null))
  })

  test('AN EMPTY FLAG IS AN EMPTY LIST, which is an answer and must not re-open the prompt', ({
    assert,
  }) => {
    // `configure --with=` and `configure --with=,` are a non-interactive install asking for the core
    // config and nothing else, which is a thing scripts do. Returning `null` for them would put a
    // blocking prompt in the middle of a piped install on a TTY, and `[]` is truthy, so the
    // distinction survives the caller's truthiness test. This is the one case where `[]` being
    // truthy is load-bearing rather than a hazard.
    for (const raw of ['', ',', ' , ', '  ']) {
      assert.deepEqual(parseWithFlag(raw), [], `${JSON.stringify(raw)} was not an empty answer`)
      assert.isNotNull(parseWithFlag(raw), `${JSON.stringify(raw)} read as "not asked"`)
    }
  })

  test('a CSV is split, trimmed and compacted, in the string and the array form alike', ({
    assert,
  }) => {
    // Ace hands a repeated flag over as an array and a single one as a string, so both shapes are
    // the same operator typing the same thing, and the array form has to split on commas too
    // because `--with=a,b --with=c` is legal.
    assert.deepEqual(parseWithFlag('audit, rls ,,maintenance'), ['audit', 'rls', 'maintenance'])
    assert.deepEqual(parseWithFlag(['audit, rls', ' maintenance ', '']), [
      'audit',
      'rls',
      'maintenance',
    ])
  })

  test('A VALUE IT CANNOT READ IS REPORTED AS "NOT ASKED", which is a measured conflation', ({
    assert,
  }) => {
    // Recorded rather than repaired. A flag value that is neither a string nor an array returns
    // `null`, which the caller cannot tell from the flag being absent, so on a TTY the operator is
    // prompted and off one the run publishes nothing, in both cases without a word about the value
    // they passed. It is bounded by ace parsing `--with=` into a string or an array of strings, so
    // the only way to reach it is a programmatic caller, which is why it is a note and not a defect.
    assert.isNull(parseWithFlag(7))
    assert.isNull(parseWithFlag(true))
    assert.isNull(parseWithFlag({ with: 'audit' }))
  })
})

test.group('configure features | the two vocabularies and the gap between them', () => {
  test('THE OPT-IN BUNDLES ARE KNOWN BUT NOT OFFERED, held in both directions', ({ assert }) => {
    // `ALL_FEATURES` is what the interactive prompt lists and what a bare run could publish;
    // `KNOWN_FEATURES` is what `--with=` accepts. An opt-in bundle appearing in the first would be
    // offered to an operator pressing space through a prompt, and `enable_rls_tenant_isolation` is
    // documented to fail `migration:run` until its `rowScopeTables` have been edited by hand. The
    // assertion is in both directions, so moving a key between the two records breaks it whichever
    // way it is moved.
    assert.deepEqual(ALL_FEATURES, Object.keys(SATELLITE_BUNDLES))
    assert.deepEqual(KNOWN_FEATURES, [
      ...Object.keys(SATELLITE_BUNDLES),
      ...Object.keys(OPT_IN_BUNDLES),
    ])
    for (const optIn of Object.keys(OPT_IN_BUNDLES)) {
      assert.notInclude(ALL_FEATURES, optIn, `${optIn} is offered by default`)
      assert.include(KNOWN_FEATURES, optIn, `${optIn} cannot be requested at all`)
    }
    assert.isAbove(Object.keys(OPT_IN_BUNDLES).length, 2, 'the opt-in corpus is trivial')
    assert.isNotEmpty(ALL_FEATURES)
  })

  test('a feature this core publishes is known and anything else is not', ({ assert }) => {
    const { known, unknown } = filterUnknown(['audit', 'rls', '@me/external', 'billing', 'audit'])
    assert.deepEqual(known, ['audit', 'rls', 'audit'])
    assert.deepEqual(unknown, ['@me/external', 'billing'])
  })

  test('the unknown half keeps its order and its duplicates, because the caller routes it', ({
    assert,
  }) => {
    // The caller walks `unknown` looking each token up in the satellite index and then in the legacy
    // alias table, and reports whatever is left by name. Deduplicating or sorting here would change
    // the message the operator reads and lose the correspondence with what they typed.
    assert.deepEqual(filterUnknown(['z', 'a', 'z']).unknown, ['z', 'a', 'z'])
    assert.deepEqual(filterUnknown([]), { known: [], unknown: [] })
  })
})

test.group('configure stubs | every feature resolves, and only through its own bundle', () => {
  test('EVERY KNOWN FEATURE RESOLVES TO AT LEAST ONE STUB, and every stub to a feature', ({
    assert,
  }) => {
    // Both directions, which is what makes this more than a loop. A feature key added to either
    // record with an empty list is a `--with=` token that reports success and publishes nothing,
    // and a stub that no feature reaches is a migration file in this package that no host can ever
    // install. The corpus is asserted to be non-trivial as well, because both loops pass over an
    // empty record.
    const resolved = resolveMigrationStubs(KNOWN_FEATURES)
    const declared = [...Object.values(SATELLITE_BUNDLES), ...Object.values(OPT_IN_BUNDLES)].flat()
    assert.isNotEmpty(declared)
    assert.isAbove(KNOWN_FEATURES.length, 3, 'the feature corpus is trivial')
    for (const feature of KNOWN_FEATURES) {
      assert.isNotEmpty(
        resolveMigrationStubs([feature]),
        `${feature} is a known feature that publishes nothing`
      )
    }
    assert.deepEqual([...resolved].sort(), [...new Set(declared)].sort())
  })

  test('the order is the selection order and then the bundle order', ({ assert }) => {
    // The stubs are stamped with a timestamp prefix in the order they are published, and the
    // `tenants` migration before them is load-bearing, so the order here becomes the order the
    // host's migrations run in for ever.
    assert.deepEqual(resolveMigrationStubs(['rls', 'audit']), [
      'enable_rls_tenant_isolation',
      'create_tenant_audit_logs_table',
    ])
    assert.deepEqual(resolveMigrationStubs(['audit', 'rls']), [
      'create_tenant_audit_logs_table',
      'enable_rls_tenant_isolation',
    ])
  })

  test('a stub reached twice is published once, by FIRST appearance', ({ assert }) => {
    // Two features sharing a stub is the shape this dedup is for, and nothing in the two records
    // shares one today, so the reachable spelling of it is a repeated selection, which
    // `filterUnknown` happily produces from `--with=audit,audit`. Publishing it twice would write
    // two migrations creating the same table and the second would fail on `migration:run`.
    assert.deepEqual(resolveMigrationStubs(['audit', 'audit']), ['create_tenant_audit_logs_table'])
    assert.deepEqual(resolveMigrationStubs(['rls', 'audit', 'rls']), [
      'enable_rls_tenant_isolation',
      'create_tenant_audit_logs_table',
    ])
  })

  test('a feature with no bundle is skipped and never guessed at', ({ assert }) => {
    assert.deepEqual(resolveMigrationStubs(['@me/external', 'nope']), [])
    assert.deepEqual(resolveMigrationStubs([]), [])
  })

  test('A PROTOTYPE KEY NEVER RESOLVES TO A MIGRATION, however it is handled', ({ assert }) => {
    // Both bundle records are plain object literals, so they answer for every key
    // `Object.prototype` has, and the lookup tests the result for TRUTH. `--with=toString` finds
    // `Object.prototype.toString`, a function, which is truthy, so the `if (!bundle) continue` that
    // the docblock describes as skipping an unknown feature does not skip it, and the loop below
    // throws `bundle is not iterable`. Measured, not reasoned: `nope` returns `[]` and `toString`,
    // `constructor` and `valueOf` all throw.
    //
    // This assertion is written to survive the repair rather than to pin the throw, because the
    // thing that MUST hold is only that a key nobody declared cannot become a published migration.
    // An `Object.hasOwn` guard or a `Map` would make these return `[]` and this case stays green.
    //
    // It is not reachable from `configure` today, which is why it is recorded here and reported
    // rather than repaired: `selectedCore` is filled from `filterUnknown`, whose `known` half is
    // `KNOWN_FEATURES.includes(f)`, and an inherited key is not a member. What IS reachable is the
    // same mistake one table along: `OFFICIAL_SATELLITE_ALIASES[token]` is read the same way at
    // `configure.ts:166`, so `--with=toString` prints "now ships as function toString() { [native
    // code] }. Install it (npm install function toString()...)" at the operator instead of saying
    // the feature is unknown, and the value is typed `string` while holding a function.
    for (const key of ['toString', 'constructor', 'valueOf', '__proto__']) {
      let outcome: string[] | 'refused'
      try {
        outcome = resolveMigrationStubs([key])
      } catch {
        outcome = 'refused'
      }
      if (outcome !== 'refused') {
        assert.isEmpty(outcome, `${key} resolved to a migration stub`)
      }
      assert.notInclude(KNOWN_FEATURES, key, `${key} became a declared feature`)
    }
  })
})

/** A satellite as discovery hands it over, carrying only what the ABI gate reads. */
const sat = (
  packageName: string,
  options: { satelliteApi?: number; dependsOn?: SatelliteDependency[] } = {}
): DiscoveredSatellite => ({
  packageName,
  root: `/node_modules/${packageName}`,
  manifest: {
    name: packageName.replace(/^@[^/]+\//, ''),
    ...(options.satelliteApi === undefined ? {} : { satelliteApi: options.satelliteApi }),
    ...(options.dependsOn === undefined ? {} : { dependsOn: options.dependsOn }),
  },
})

const indexOf = (
  entries: Array<[string, DiscoveredSatellite] | DiscoveredSatellite>
): Map<string, DiscoveredSatellite> =>
  new Map(entries.map((e) => (Array.isArray(e) ? e : [e.packageName, e])))

test.group('configure ABI | a satellite that needs a newer core is not wired', () => {
  test('the three levels partition into exactly two outcomes, and every level is exercised', ({
    assert,
  }) => {
    // The closed vocabulary is `ok`, `warn` and `fail`, and this gate maps it onto two lists plus a
    // warning channel. The case holds all three arms in one run so that a fourth level, or an arm
    // that stopped being reachable, cannot hide behind a passing neighbour: one accepted silently,
    // two accepted loudly, one refused.
    const equal = sat('@me/equal', { satelliteApi: 2 })
    const older = sat('@me/older', { satelliteApi: 1 })
    const undeclared = sat('@me/undeclared')
    const newer = sat('@me/newer', { satelliteApi: 3 })
    const ordered = [equal, older, undeclared, newer]
    const result = partitionSatellitesByApiCompat(ordered, indexOf(ordered), 2)

    assert.deepEqual(
      result.accepted.map((s) => s.packageName),
      ['@me/equal', '@me/older', '@me/undeclared']
    )
    assert.deepEqual(
      result.refused.map((r) => r.packageName),
      ['@me/newer']
    )
    assert.lengthOf(result.warnings, 2)
    assert.include(result.refused[0]!.reason, 'requires Satellite ABI v3')
    assert.include(result.refused[0]!.reason, 'this core provides')
  })

  test('an exactly-matching satellite is accepted with NOTHING to say about it', ({ assert }) => {
    // The silent arm, and the reason it is its own case: a gate that warned about every satellite
    // would satisfy the warning assertions above and would train the operator to ignore the
    // channel that carries the real ones.
    const only = sat('@me/only', { satelliteApi: 2 })
    const result = partitionSatellitesByApiCompat([only], indexOf([only]), 2)
    assert.deepEqual(result, { accepted: [only], refused: [], warnings: [] })
  })

  test('A REFUSED SATELLITE TAKES ITS DEPENDENTS WITH IT, transitively', ({ assert }) => {
    // The input is dependency-first, which is what makes one pass enough: `b` is refused when its
    // dependency `a` is, and `c` is refused when `b` is, so the chain unwinds without a second
    // traversal. Wiring `c` would boot it against a satellite that is not there, which is a crash
    // on the host's first request rather than a line on the installer's terminal.
    const a = sat('@me/a', { satelliteApi: 99 })
    const b = sat('@me/b', { dependsOn: [{ pkg: '@me/a' }] })
    const c = sat('@me/c', { dependsOn: [{ pkg: '@me/b' }] })
    const result = partitionSatellitesByApiCompat([a, b, c], indexOf([a, b, c]), 2)
    assert.isEmpty(result.accepted)
    assert.deepEqual(
      result.refused.map((r) => r.packageName),
      ['@me/a', '@me/b', '@me/c']
    )
    assert.include(result.refused[1]!.reason, 'depends on "@me/a"')
    assert.include(result.refused[2]!.reason, 'depends on "@me/b"')
  })

  test('A DEPENDENCY DECLARED BY ALIAS IS STILL RECOGNISED AS THE REFUSED PACKAGE', ({
    assert,
  }) => {
    // `dependsOn` may name an alias, and the refusal set is keyed on package names, so the declared
    // name has to go through the index before it is compared. Compared raw, the dependent is
    // ACCEPTED and wired against a satellite this very function refused one line earlier, which is
    // the worst outcome available here: a partition that contradicts itself inside one run.
    const dep = sat('@me/dep', { satelliteApi: 99 })
    const app = sat('@me/app', { dependsOn: [{ pkg: 'short' }] })
    const index = indexOf([
      ['@me/dep', dep],
      ['short', dep],
      ['@me/app', app],
    ])
    const result = partitionSatellitesByApiCompat([dep, app], index, 2)
    assert.isEmpty(result.accepted, 'a dependent of a refused satellite was accepted')
    assert.deepEqual(
      result.refused.map((r) => r.packageName),
      ['@me/dep', '@me/app']
    )
  })

  test('a dependency on something not installed at all is not a refusal HERE', ({ assert }) => {
    // The division of labour, asserted so that neither gate grows the other one. A missing
    // dependency is `resolveSatelliteDependencies`'s finding and it refuses the batch before this
    // function runs; a dependency name this gate cannot resolve and has not refused is simply not
    // its business, and treating it as a refusal would report the same defect twice with two
    // different remedies.
    const app = sat('@me/app', { dependsOn: [{ pkg: '@me/absent' }] })
    const result = partitionSatellitesByApiCompat([app], indexOf([app]), 2)
    assert.deepEqual(result.accepted, [app])
    assert.isEmpty(result.refused)
  })

  test('the accepted list keeps the dependency-first order it was given', ({ assert }) => {
    // The caller replaces its selection with this list and then wires it in order, so a sort here
    // would undo the topological order the resolver computed.
    const a = sat('@me/a', { satelliteApi: 2 })
    const b = sat('@me/b', { satelliteApi: 2, dependsOn: [{ pkg: '@me/a' }] })
    const result = partitionSatellitesByApiCompat([a, b], indexOf([a, b]), 2)
    assert.deepEqual(
      result.accepted.map((s) => s.packageName),
      ['@me/a', '@me/b']
    )
  })

  test('THE DEFAULT CORE VERSION IS THE PACKAGE CONSTANT, not a number written here', ({
    assert,
  }) => {
    // The third argument has a default, and `configure.ts` passes `SATELLITE_API_VERSION`
    // explicitly, so the default is the path every other caller takes: a satellite's own configure
    // hook, and this spec. A default that drifted from the constant would let a satellite built for
    // a newer ABI through on exactly the path that has no second reader.
    const newer = sat('@me/newer', { satelliteApi: SATELLITE_API_VERSION + 1 })
    const same = sat('@me/same', { satelliteApi: SATELLITE_API_VERSION })
    const result = partitionSatellitesByApiCompat([newer, same], indexOf([newer, same]))
    assert.deepEqual(
      result.refused.map((r) => r.packageName),
      ['@me/newer']
    )
    assert.deepEqual(
      result.accepted.map((s) => s.packageName),
      ['@me/same']
    )
    assert.isEmpty(result.warnings)
  })

  test('an empty selection partitions into three empty things', ({ assert }) => {
    assert.deepEqual(partitionSatellitesByApiCompat([], indexOf([])), {
      accepted: [],
      refused: [],
      warnings: [],
    })
  })
})
