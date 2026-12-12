import { test } from '@japa/runner'
import {
  resolveSatelliteDependencies,
  satisfiesRange,
} from '../../../../src/sdk/unpublished/dependencies.js'
import type { DiscoveredSatellite, SatelliteDependency } from '../../../../src/sdk/manifest.js'

/**
 * The inter-satellite dependency closure `configure` installs against, and the small semver subset
 * it checks declared ranges with.
 *
 * WHY THE THREE REPORTED FIELDS ARE THE SUBJECT AND NOT THE ORDERING. The ordering is the part that
 * reads as the hard problem, and it is the part a wrong answer makes loud: a provider boots before
 * its dependency and the host sees it. The three report fields are where a wrong answer is silent,
 * and each of them is a different shape of the absence this repository calls R6. `cycle` is `null`
 * when there is no cycle and `configure.ts:222` tests it for TRUTH, so an empty array there refuses
 * every healthy install while every type stays satisfied. `satisfiesRange` answers `null` for a
 * range it cannot evaluate, and the caller treats that as satisfied, so folding `null` into `false`
 * turns an unparseable range into a warning naming a version that is probably fine. And a
 * dependency whose installed version could not be read is not a mismatch, because nothing was
 * compared.
 *
 * So the assertions below are written against the contract rather than against the body: a range
 * the subset does not cover must answer "I cannot tell" and must not reach `rangeMismatches`, and a
 * graph with no cycle must answer `null` rather than an empty list.
 */

/** A satellite as discovery would hand it over, with only the fields this resolver reads. */
const sat = (
  packageName: string,
  options: { version?: string; dependsOn?: SatelliteDependency[] } = {}
): DiscoveredSatellite => ({
  packageName,
  root: `/node_modules/${packageName}`,
  ...(options.version === undefined ? {} : { version: options.version }),
  manifest: {
    name: packageName.replace(/^@[^/]+\//, ''),
    ...(options.dependsOn === undefined ? {} : { dependsOn: options.dependsOn }),
  },
})

/** The index `indexSatellites` produces: every installed satellite under its name and its aliases. */
const indexOf = (
  entries: Array<[string, DiscoveredSatellite]> | DiscoveredSatellite[]
): Map<string, DiscoveredSatellite> =>
  new Map(
    (entries as Array<[string, DiscoveredSatellite] | DiscoveredSatellite>).map((entry) =>
      Array.isArray(entry) ? entry : [entry.packageName, entry]
    )
  )

const names = (sats: DiscoveredSatellite[]) => sats.map((s) => s.packageName)

test.group('satellite ranges | a range it cannot evaluate is not a refusal', () => {
  test('every range outside the supported subset answers null, which the caller reads as satisfied', ({
    assert,
  }) => {
    // The corpus is asserted to be non-trivial as well as uniform, because a loop over an empty
    // list passes and says nothing. Each member is a shape npm accepts and this subset does not,
    // and the one that matters most is the last: a range with trailing junk must not match on its
    // leading prefix, which is what the end-anchored pattern in the source is for.
    const unevaluable = [
      '>=1.0.0 <2.0.0',
      '^1 || ^2',
      '1.2.3 - 1.4.0',
      'garbage',
      '1.2.3.4',
      '1.0beta',
      '1.2.x.y',
    ]
    assert.isAbove(unevaluable.length, 5, 'the unevaluable corpus is trivial')
    for (const range of unevaluable) {
      assert.isNull(satisfiesRange('1.2.3', range), `${range} was evaluated rather than declined`)
    }
  })

  test('a version it cannot parse declines too, rather than reporting a mismatch', ({ assert }) => {
    // The direction a caller gets wrong: the range is perfectly good and the installed version is
    // what could not be read, so there is nothing to compare. Answering `false` here would print
    // "wants ^1.0.0 but <whatever that string was> is installed" at an operator who can do nothing
    // about it, which is the R4 shape of a control nobody can act on.
    for (const version of ['', 'not-a-version', 'a.b.c', 'v', '..']) {
      assert.isNull(satisfiesRange(version, '^1.0.0'), `${version} was parsed as a version`)
    }
  })

  test('THE VERSION SIDE IS LENIENT WHERE THE RANGE SIDE IS STRICT, measured rather than argued', ({
    assert,
  }) => {
    // A limit recorded where a reader meets it, and the asymmetry is the point. A RANGE with a
    // fourth place is declined, because its pattern is end-anchored on purpose so that trailing
    // junk cannot match on a leading prefix. A VERSION with a fourth place is truncated to three
    // and compared, and an EMPTY place is read as zero, because `Number('')` is zero and the only
    // rejection is on a non-integer or a negative. So `1.` and `1..3` are both version 1.
    //
    // The consequence is bounded and that is why it is recorded rather than reported as a defect:
    // the version here comes from an installed `package.json`, which npm itself will not write a
    // malformed version into, and the whole comparison is advisory. What it would cost if the
    // leniency ever mattered is a warning that does not appear, never a refusal that does.
    assert.isTrue(satisfiesRange('1.', '^1.0.0'))
    assert.isTrue(satisfiesRange('1..3', '^1.0.0'))
    assert.isTrue(satisfiesRange('1.2.3.0', '^1.0.0'))
    assert.isNull(satisfiesRange('1.2.3', '1.2.3.0'), 'the range side stopped being end-anchored')
  })

  test('the ranges it DOES cover answer true or false and never null, which is the anti-inert half', ({
    assert,
  }) => {
    // Without this case a `satisfiesRange` that returned `null` for everything would pass every
    // assertion above and the mismatch report would be dead code on every host.
    const covered = [
      '*',
      'x',
      '',
      'latest',
      '1.2.3',
      '=1.2.3',
      '>=1.0.0',
      '<2.0.0',
      '^1.0.0',
      '~1.2',
    ]
    assert.isAbove(covered.length, 5, 'the covered corpus is trivial')
    for (const range of covered) {
      assert.isBoolean(satisfiesRange('1.2.3', range), `${range} declined a range it supports`)
    }
  })

  test('A CARET ON 0.0.x PINS THE PATCH, which is why four manifests moved off 0.0.0', ({
    assert,
  }) => {
    // The measured reason the four satellite versions went to 0.1.0 by hand rather than through a
    // changeset: `^0.0.0` is an exact pin for ever, so a satellite declaring it would refuse every
    // published core but the one it was written against. This spec is where that claim is a
    // measurement instead of a paragraph.
    assert.isTrue(satisfiesRange('0.0.0', '^0.0.0'))
    assert.isFalse(satisfiesRange('0.0.1', '^0.0.0'))
    assert.isFalse(satisfiesRange('0.1.0', '^0.0.0'))
    // A caret on a 0.x minor pins the minor, and on a 1.x major pins the major, which is the rest
    // of npm's own rule and the half a hand-rolled caret usually gets wrong.
    assert.isTrue(satisfiesRange('0.1.9', '^0.1.2'))
    assert.isFalse(satisfiesRange('0.2.0', '^0.1.2'))
    assert.isFalse(satisfiesRange('0.1.1', '^0.1.2'))
    assert.isTrue(satisfiesRange('1.9.9', '^1.2.3'))
    assert.isFalse(satisfiesRange('2.0.0', '^1.2.3'))
    assert.isFalse(satisfiesRange('1.2.2', '^1.2.3'))
  })

  test('tilde pins the minor when one is written and the major when one is not', ({ assert }) => {
    assert.isTrue(satisfiesRange('1.2.9', '~1.2.3'))
    assert.isFalse(satisfiesRange('1.3.0', '~1.2.3'))
    assert.isTrue(satisfiesRange('1.2.0', '~1.2'))
    assert.isFalse(satisfiesRange('1.3.0', '~1.2'))
    assert.isTrue(satisfiesRange('1.9.9', '~1'))
    assert.isFalse(satisfiesRange('2.0.0', '~1'))
  })

  test('an x-range compares only the places that are written, and a bare range is exact', ({
    assert,
  }) => {
    assert.isTrue(satisfiesRange('1.9.9', '1.x'))
    assert.isFalse(satisfiesRange('2.0.0', '1.x'))
    assert.isTrue(satisfiesRange('1.2.9', '1.2.x'))
    assert.isFalse(satisfiesRange('1.3.0', '1.2.x'))
    assert.isTrue(satisfiesRange('1.2.3', '1.2.3'))
    assert.isFalse(satisfiesRange('1.2.4', '1.2.3'))
    // The comparators, which are the only operators that can be satisfied by a version far from
    // the one written, so a comparator read as an exact match would pass the four lines above.
    assert.isTrue(satisfiesRange('9.9.9', '>=1.0.0'))
    assert.isFalse(satisfiesRange('0.9.9', '>=1.0.0'))
    assert.isTrue(satisfiesRange('0.9.9', '<1.0.0'))
    assert.isFalse(satisfiesRange('1.0.0', '>1.0.0'))
    assert.isTrue(satisfiesRange('1.0.0', '<=1.0.0'))
  })

  test('A PRE-RELEASE SATISFIES A STABLE RANGE HERE, which is a declared limit and not a claim', ({
    assert,
  }) => {
    // npm would refuse this: `^1.2.3` does not admit `1.2.3-beta.1`, because a pre-release is
    // ordered below its own release. This subset strips the pre-release and compares the core, and
    // the module says so in writing. It is recorded as a measurement rather than left in a docblock
    // because the consequence is real: a satellite installed from a pre-release tag is reported as
    // in range, and the range check is advisory anyway, so nothing downstream notices.
    assert.isTrue(satisfiesRange('1.2.3-beta.1', '^1.2.3'))
    assert.isTrue(satisfiesRange('1.2.3+build.9', '1.2.3'))
    assert.isTrue(satisfiesRange('v1.2.3', '1.2.3'))
  })
})

test.group('satellite closure | what it pulls in, and in what order', () => {
  test('a dependency is pulled into the closure and ordered BEFORE its dependent', ({ assert }) => {
    const dep = sat('@me/dep')
    const app = sat('@me/app', { dependsOn: [{ pkg: '@me/dep' }] })
    const result = resolveSatelliteDependencies([app], indexOf([dep, app]))
    assert.deepEqual(names(result.ordered), ['@me/dep', '@me/app'])
  })

  test('the pull is transitive and the order is still dependency-first through the chain', ({
    assert,
  }) => {
    // Only the last link is selected, so a resolver that pulled one level and stopped would return
    // a two-member closure. The order is asserted exactly rather than by membership, because the
    // whole product of this function is that a provider boots after what it depends on.
    const a = sat('@me/a')
    const b = sat('@me/b', { dependsOn: [{ pkg: '@me/a' }] })
    const c = sat('@me/c', { dependsOn: [{ pkg: '@me/b' }] })
    const result = resolveSatelliteDependencies([c], indexOf([a, b, c]))
    assert.deepEqual(names(result.ordered), ['@me/a', '@me/b', '@me/c'])
    assert.isNull(result.cycle)
    assert.isEmpty(result.missing)
  })

  test('A DEPENDENCY DECLARED BY ALIAS IS THE SAME NODE AS THE PACKAGE, not a second one', ({
    assert,
  }) => {
    // The index carries every alias a manifest declares, so `dependsOn: [{ pkg: 'short' }]` is a
    // legitimate declaration. The edge has to be recorded under the RESOLVED package name, because
    // that is the key the closure is built on: recorded under the alias, the dependent's in-edge is
    // never consumed, Kahn's sort leaves it unordered, and the function reports a dependency CYCLE
    // over a graph that is a straight line. The caller then refuses the whole install with a
    // message naming a cycle the operator cannot find.
    const dep = sat('@me/dep')
    const app = sat('@me/app', { dependsOn: [{ pkg: 'short' }] })
    const index = indexOf([
      ['@me/dep', dep],
      ['short', dep],
      ['@me/app', app],
    ])
    const result = resolveSatelliteDependencies([app], index)
    assert.deepEqual(names(result.ordered), ['@me/dep', '@me/app'])
    assert.isNull(result.cycle, 'the alias was read as a second, unresolvable node')
    assert.isEmpty(result.missing)
  })

  test('a satellite selected twice, or reachable twice, is in the closure once', ({ assert }) => {
    const shared = sat('@me/shared')
    const one = sat('@me/one', { dependsOn: [{ pkg: '@me/shared' }] })
    const two = sat('@me/two', { dependsOn: [{ pkg: '@me/shared' }] })
    const result = resolveSatelliteDependencies([one, two, one], indexOf([shared, one, two]))
    assert.deepEqual(names(result.ordered), ['@me/shared', '@me/one', '@me/two'])
  })

  test('independent satellites come back in one order whatever order they went in', ({
    assert,
  }) => {
    // Determinism is the property, and the only way to assert it is to vary the input: a function
    // that returned the input order would pass a single-order assertion for ever, and the configure
    // run that publishes migrations in a different order on two machines is the bug this prevents.
    const a = sat('@me/a')
    const b = sat('@me/b')
    const c = sat('@me/c')
    const index = indexOf([a, b, c])
    assert.deepEqual(names(resolveSatelliteDependencies([c, a, b], index).ordered), [
      '@me/a',
      '@me/b',
      '@me/c',
    ])
    assert.deepEqual(names(resolveSatelliteDependencies([b, c, a], index).ordered), [
      '@me/a',
      '@me/b',
      '@me/c',
    ])
  })
})

test.group('satellite closure | the three reports, and what each absence means', () => {
  test('NO CYCLE IS `null` AND NEVER AN EMPTY LIST, because the caller tests it for truth', ({
    assert,
  }) => {
    // `configure.ts:222` reads `if (dep.missing.length > 0 || dep.cycle)`, so an empty array here
    // is truthy and refuses every healthy install with "satellite dependency cycle: " and nothing
    // after the colon. The type `string[] | null` admits both spellings and no compiler can tell
    // them apart, which is why this is a spec and not a type.
    const a = sat('@me/a')
    const b = sat('@me/b', { dependsOn: [{ pkg: '@me/a' }] })
    const result = resolveSatelliteDependencies([b], indexOf([a, b]))
    assert.isNull(result.cycle)
    assert.notStrictEqual(result.cycle as unknown, [] as unknown)
  })

  test('a cycle is reported by name, and its members are NOT handed back as orderable', ({
    assert,
  }) => {
    // The second half is the one that matters: a resolver that reported the cycle and still
    // returned the members in some order would let a caller that logs the error and carries on wire
    // them anyway. Here there is nothing to wire, so the two controls agree.
    const a = sat('@me/a', { dependsOn: [{ pkg: '@me/b' }] })
    const b = sat('@me/b', { dependsOn: [{ pkg: '@me/a' }] })
    const result = resolveSatelliteDependencies([a, b], indexOf([a, b]))
    assert.deepEqual(result.cycle, ['@me/a', '@me/b'])
    assert.isEmpty(result.ordered)
  })

  test('a satellite outside the cycle is still ordered, so one bad pair is not a fleet refusal', ({
    assert,
  }) => {
    const a = sat('@me/a', { dependsOn: [{ pkg: '@me/b' }] })
    const b = sat('@me/b', { dependsOn: [{ pkg: '@me/a' }] })
    const free = sat('@me/free')
    const result = resolveSatelliteDependencies([a, b, free], indexOf([a, b, free]))
    assert.deepEqual(names(result.ordered), ['@me/free'])
    assert.deepEqual(result.cycle, ['@me/a', '@me/b'])
  })

  test('a dependency that is not installed is reported with BOTH names', ({ assert }) => {
    // Both names, because the operator's repair is `npm install <pkg>` and the reason they have to
    // do it is `<from>`. One name without the other is a message that sends them reading manifests.
    const app = sat('@me/app', { dependsOn: [{ pkg: '@me/absent' }] })
    const result = resolveSatelliteDependencies([app], indexOf([app]))
    assert.deepEqual(result.missing, [{ from: '@me/app', pkg: '@me/absent' }])
    assert.isNull(result.cycle, 'a missing dependency was reported as a cycle as well')
  })

  test('A RANGE MISMATCH IS ADVISORY AND A MISSING DEPENDENCY IS NOT, which is the whole split', ({
    assert,
  }) => {
    // The two fields are read differently by the caller: a mismatch is a warning and the closure is
    // still installed, a missing dependency refuses the batch. So a mismatch must leave `ordered`
    // and `missing` alone, and this is where that is held.
    const dep = sat('@me/dep', { version: '2.0.0' })
    const app = sat('@me/app', { dependsOn: [{ pkg: '@me/dep', range: '^1.0.0' }] })
    const result = resolveSatelliteDependencies([app], indexOf([dep, app]))
    assert.deepEqual(result.rangeMismatches, [
      { from: '@me/app', pkg: '@me/dep', range: '^1.0.0', actual: '2.0.0' },
    ])
    assert.deepEqual(names(result.ordered), ['@me/dep', '@me/app'])
    assert.isEmpty(result.missing)
    assert.isNull(result.cycle)
  })

  test('A RANGE THE SUBSET CANNOT EVALUATE IS NOT A MISMATCH, which is the R6 arm', ({
    assert,
  }) => {
    // `satisfiesRange` has three answers and the mismatch report has two, so the fold has to happen
    // somewhere and the source puts it at `ok === false`. Written `!ok`, every range npm accepts and
    // this subset does not becomes a warning telling the operator their perfectly good `>=1.0.0
    // <2.0.0` is unsatisfied by the version that satisfies it. The compound range below is the
    // commonest spelling in a real manifest.
    const dep = sat('@me/dep', { version: '1.5.0' })
    const app = sat('@me/app', { dependsOn: [{ pkg: '@me/dep', range: '>=1.0.0 <2.0.0' }] })
    const result = resolveSatelliteDependencies([app], indexOf([dep, app]))
    assert.isEmpty(result.rangeMismatches)
    assert.deepEqual(names(result.ordered), ['@me/dep', '@me/app'])
  })

  test('AN INSTALLED VERSION NOBODY COULD READ IS NOT A MISMATCH EITHER', ({ assert }) => {
    // `DiscoveredSatellite.version` is optional because the installed `package.json` may not be
    // readable, and `exactOptionalPropertyTypes` makes "the key is absent" its own state. Comparing
    // a declared range against a version that was never read is comparing against nothing, and the
    // answer it would produce is a refusal of whatever is actually installed.
    const dep = sat('@me/dep')
    const app = sat('@me/app', { dependsOn: [{ pkg: '@me/dep', range: '^9.0.0' }] })
    assert.notProperty(dep, 'version')
    const result = resolveSatelliteDependencies([app], indexOf([dep, app]))
    assert.isEmpty(result.rangeMismatches)
  })

  test('a mismatch names the RESOLVED package and not the alias the manifest wrote', ({
    assert,
  }) => {
    // The operator installs a package name, so the warning has to carry the one they can act on.
    const dep = sat('@me/dep', { version: '2.0.0' })
    const app = sat('@me/app', { dependsOn: [{ pkg: 'short', range: '^1.0.0' }] })
    const result = resolveSatelliteDependencies(
      [app],
      indexOf([
        ['@me/dep', dep],
        ['short', dep],
        ['@me/app', app],
      ])
    )
    assert.deepEqual(result.rangeMismatches, [
      { from: '@me/app', pkg: '@me/dep', range: '^1.0.0', actual: '2.0.0' },
    ])
  })

  test('an empty selection is an empty closure and three empty reports, not a cycle', ({
    assert,
  }) => {
    const result = resolveSatelliteDependencies([], indexOf([]))
    assert.deepEqual(result, { ordered: [], missing: [], cycle: null, rangeMismatches: [] })
  })
})
