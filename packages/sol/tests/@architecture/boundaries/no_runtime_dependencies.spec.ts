import { test } from '@japa/runner'
import { readFileSync } from 'node:fs'

/**
 * CTR-01: sol declares no runtime dependencies, read off the manifest rather than off a list.
 *
 * This is the spec half of CTR-01's mechanism and `anchor-debt.json` has carried it as debt since
 * the bundle was written; `scripts/check-peer-ranges.mjs` is the other half and lands with it. The
 * two are not redundant and the split is deliberate. The scan reads the manifest AND the source and
 * runs inside `npm run check`; this spec reads the manifest alone and runs inside `npm test`. What
 * that buys is the thing CTR-01's own `Why the pattern becomes inexpressible` field asks for: adding
 * a runtime dependency fails a spec, and a developer who adds one and runs the suite finds out
 * without reaching for the guard register.
 *
 * WHY IT READS `package.json` AND NOT A LIST OF FORBIDDEN NAMES. A list covers the libraries
 * somebody thought of. The object covers the library nobody thought of, which is the one that gets
 * added. That sentence is CTR-01's and this file is its subject.
 *
 * WHAT IT DOES NOT DO: it does not look at the source, so it cannot see an import of a package the
 * manifest does not declare, and it cannot see a static import of an optional peer. Those are rules
 * 4 and 6 of the scan, and rule 6 in particular is the one that closed a real gap on 2026-11-10,
 * because a static `import('opossum')` turned static leaves the typecheck, this suite and all
 * nineteen goldens identical.
 */

const MANIFEST = new URL('../../../package.json', import.meta.url)

function manifest(): Record<string, any> {
  return JSON.parse(readFileSync(MANIFEST, 'utf8'))
}

// @sol-invariant CTR-01 spec
// CTR-01's spec. The span is the whole group, because what the invariant asks a case to witness is
// the manifest's shape and not one field of it: an empty `dependencies` with luxon quietly optional
// would satisfy a narrower assertion and break CTR-03, and an empty `dependencies` with a peer
// nothing installs would leave one posture of every contract unrun.
test.group('CTR-01: sol declares no runtime dependencies', () => {
  test('the dependencies object is empty', ({ assert }) => {
    const deps = manifest().dependencies ?? {}
    assert.deepEqual(
      Object.keys(deps),
      [],
      'a runtime dependency is a package every host installs whether it uses that feature or not'
    )
  })

  test('the four libraries that had to move are optional peers', ({ assert }) => {
    const { peerDependencies: peers, peerDependenciesMeta: meta } = manifest()
    for (const name of ['opossum', 'bentocache', 'bullmq']) {
      assert.property(peers, name, `${name} is declared as a peer`)
      assert.isTrue(
        meta?.[name]?.optional === true,
        `${name} is an OPTIONAL peer, because a host that uses none of its feature should not install it`
      )
    }
  })

  test('luxon is a peer and is NOT optional, which is CTR-03', ({ assert }) => {
    const { peerDependencies: peers, peerDependenciesMeta: meta } = manifest()
    assert.property(peers, 'luxon')
    assert.notEqual(
      meta?.luxon?.optional,
      true,
      'CTR-03: `types/contracts.ts` declares `createdAt: DateTime`, so the compiler enforces this ' +
        'dependency whatever the manifest says, and `@adonisjs/lucid` declares luxon a required peer too'
    )
  })

  test('every declared peer is installed here, so both postures of a contract can be run', ({
    assert,
  }) => {
    const { peerDependencies: peers, devDependencies: dev } = manifest()
    for (const name of Object.keys(peers)) {
      assert.property(
        dev,
        name,
        `${name} is a devDependency as well, or nothing in this repository exercises the path that uses it`
      )
    }
  })

  test('no library this wave put behind a contract is a runtime dependency any more', ({
    assert,
  }) => {
    // The named check beside the structural one. These four were in `dependencies` before wave 6:
    // the tracer's library left entirely, and the other three went behind CTR-02's contracts.
    const deps = manifest().dependencies ?? {}
    for (const name of ['opossum', 'bentocache', 'bullmq', 'luxon', '@types/luxon']) {
      assert.notProperty(deps, name)
    }
    assert.notProperty(
      { ...deps, ...manifest().peerDependencies },
      '@opentelemetry/api',
      'CTR-02: sol publishes on `node:diagnostics_channel` and names this package nowhere, not even as a peer'
    )
  })
})
// @sol-invariant-end CTR-01
