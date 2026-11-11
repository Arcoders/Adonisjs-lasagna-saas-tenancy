/**
 * Checks that every satellite shipping a provider asserts the Satellite ABI at boot, and that the
 * integers it asserts with MIRROR the ones its `package.json` manifest declares.
 *
 * WHY THE MIRROR IS THE SUBJECT AND NOT THE ASSERTION. `src/sdk/api_version.ts` says in its own
 * docblock that this guard "pins the boot-time literals of these surfaces against the manifest so
 * they cannot drift", and drift is the live risk rather than omission, because `definePlugin` runs
 * both backstops at the head of its own `boot()` and a satellite using the facade cannot forget
 * them. What a satellite CAN do is declare `satelliteApi: 1` in code and `2` in the manifest, and
 * then the two readers disagree: `configure` gates the install from the manifest and the provider
 * gates the boot from the literal, so a satellite could be refused at install and admitted at
 * boot, or the reverse. Nothing before this guard compared them.
 *
 * ITS SUBJECT IS SATELLITES AND NOT THE KERNEL, which is what its register row has said since the
 * row was written: it discovers packages through the `lasagnaSatellite` manifest block, so sol's
 * own provider is out of scope and wave 1's refusal is watched by sol's own specs instead.
 *
 * THE COUNT IS HELD AGAINST A FLOOR, and that is not ceremony. The subject is DERIVED from the
 * presence of a manifest block, so a renamed key, a moved package or a typo would leave this guard
 * judging nothing and printing that everything was fine, which is the shape a gate written to
 * refuse R6 produced on its own first run in wave 6. A run that finds fewer satellites than the
 * floor is red.
 *
 * WHAT IT CANNOT TELL, in the words `00-foundation.md` asks for. It reads the literal out of the
 * `definePlugin` call by matching the call's own braces, so a satellite that computed its
 * `satelliteApi` from a variable would be reported as having no literal rather than as having a
 * wrong one. That is the honest outcome: an ABI integer that is not a literal cannot be mirrored
 * by a manifest a reader can parse, and the rule says so instead of guessing.
 */

import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')

/** The fewest satellites this repository has. It only rises. */
export const SATELLITE_FLOOR = 3

/** The facade whose own `boot()` runs the two backstops. */
const FACADE = 'definePlugin'
/** The explicit call a satellite may use instead of the facade. */
const EXPLICIT = 'assertSatelliteApiCompatAtBoot'
/** The entry either of them must come from. */
const PLUGIN_ENTRY = '@adonisjs-lasagna/sol/plugin'
/** The entry the explicit assertion is published from. */
const SDK_ENTRY = '@adonisjs-lasagna/sol/sdk'

/**
 * Take the `{...}` that opens at `from` and return its text, by counting braces. A regex cannot do
 * this: the spec object holds nested objects and template strings, and a lazy match would stop at
 * the first inner `}`.
 */
function braceBlock(source, from) {
  const open = source.indexOf('{', from)
  if (open === -1) return undefined
  let depth = 0
  for (let i = open; i < source.length; i++) {
    const ch = source[i]
    if (ch === '{') depth += 1
    else if (ch === '}') {
      depth -= 1
      if (depth === 0) return source.slice(open, i + 1)
    }
  }
  return undefined
}

/** The integer a key is assigned in a block, or undefined when it is not a bare integer literal. */
function intField(block, key) {
  const m = new RegExp(`\\b${key}\\s*:\\s*(-?\\d+)\\s*[,}]`).exec(block)
  return m ? Number(m[1]) : undefined
}

/** The string a key is assigned in a block, when it is a bare quoted literal. */
function stringField(block, key) {
  const m = new RegExp(`\\b${key}\\s*:\\s*['"\`]([^'"\`]*)['"\`]`).exec(block)
  return m ? m[1] : undefined
}

/**
 * Map a published subpath to the SOURCE file behind it, through the package's own exports map, so
 * this guard reads what a reviewer edits rather than a build that may be stale. A satellite's
 * provider is published from `build/` and written in `providers/`.
 */
function sourceOfSubpath(pkg, subpath) {
  const entry = pkg.exports?.[subpath]
  const target = typeof entry === 'string' ? entry : entry?.import
  if (typeof target !== 'string') return undefined
  const built = target.replace(/^\.\//, '')
  if (!built.startsWith('build/')) return undefined
  return `${built.slice('build/'.length).replace(/\.js$/, '')}.ts`
}

/**
 * Where a manifest's `provider` points, as a subpath of the package and a path to its source.
 *
 * Exported so the self-test can plant a manifest and an exports map against each other without
 * also planting a provider body. The first version left this inline, and the fixture then set the
 * resolved path by hand, so the three cases written to exercise this logic never reached it and
 * passed on the fixture's own answer.
 */
export function resolveProvider(pkg, manifest) {
  const named = manifest?.provider
  if (typeof named !== 'string') return { subpath: undefined, rel: undefined }
  const subpath =
    typeof pkg?.name === 'string' && named.startsWith(pkg.name)
      ? `.${named.slice(pkg.name.length)}`
      : named
  return { subpath, rel: sourceOfSubpath(pkg ?? {}, subpath) }
}

/** Every package carrying a `lasagnaSatellite` block, read off disk. */
export function readSatellites(root = ROOT) {
  const packagesDir = join(root, 'packages')
  if (!existsSync(packagesDir)) return []
  const out = []
  for (const name of readdirSync(packagesDir)) {
    const dir = join(packagesDir, name)
    const pkgPath = join(dir, 'package.json')
    if (!existsSync(pkgPath)) continue
    let pkg
    try {
      pkg = JSON.parse(readFileSync(pkgPath, 'utf8'))
    } catch (error) {
      out.push({ dir: `packages/${name}`, unreadable: error.message })
      continue
    }
    if (pkg.lasagnaSatellite === undefined) continue
    out.push({ dir: `packages/${name}`, pkg, manifest: pkg.lasagnaSatellite })
  }
  return out
}

/** Read each satellite's provider source, so `judge` is a pure function of text. */
export function readProviders(satellites, root = ROOT) {
  return satellites.map((sat) => {
    if (sat.unreadable !== undefined) return sat
    const { subpath, rel } = resolveProvider(sat.pkg, sat.manifest)
    if (subpath === undefined) return { ...sat, providerSubpath: undefined }
    if (rel === undefined) return { ...sat, providerSubpath: subpath, providerRel: undefined }
    const abs = join(root, sat.dir, rel)
    return {
      ...sat,
      providerSubpath: subpath,
      providerRel: rel,
      providerSource: existsSync(abs) ? readFileSync(abs, 'utf8') : undefined,
    }
  })
}

export function judge(satellites, floor = SATELLITE_FLOOR) {
  const violations = []
  let judged = 0
  let viaFacade = 0

  for (const sat of satellites) {
    if (sat.unreadable !== undefined) {
      violations.push(`${sat.dir}: its package.json could not be read (${sat.unreadable})`)
      continue
    }

    const label = sat.pkg.name ?? sat.dir

    if (sat.providerSubpath === undefined) {
      // A satellite with no provider is a config-only feature, which the manifest admits. There
      // is no boot to assert at, so there is nothing for this rule to hold.
      continue
    }

    if (sat.providerRel === undefined) {
      violations.push(
        `${label}: lasagnaSatellite.provider names ${sat.manifest.provider}, and the exports map ` +
          `gives that subpath no runtime target under build/, so no provider source can be found`
      )
      continue
    }
    if (sat.providerSource === undefined) {
      violations.push(
        `${label}: lasagnaSatellite.provider resolves to ${sat.providerRel}, which is not in the package`
      )
      continue
    }

    judged += 1
    const source = sat.providerSource

    const facadeAt = source.indexOf(`${FACADE}(`)
    const explicit = source.includes(EXPLICIT)

    if (facadeAt === -1 && !explicit) {
      violations.push(
        `${label}: ${sat.providerRel} neither builds its provider with ${FACADE} nor calls ` +
          `${EXPLICIT}, so nothing asserts the Satellite ABI at boot and a core too old for this ` +
          `satellite would run it anyway`
      )
      continue
    }

    if (facadeAt === -1) {
      // The explicit route. It has to come from the entry that publishes it, or it is some other
      // function wearing the name.
      if (!source.includes(SDK_ENTRY)) {
        violations.push(
          `${label}: ${sat.providerRel} calls ${EXPLICIT} without importing ${SDK_ENTRY}, so the ` +
            `name is not the kernel's assertion`
        )
      }
      continue
    }

    viaFacade += 1

    if (!source.includes(PLUGIN_ENTRY)) {
      violations.push(
        `${label}: ${sat.providerRel} calls ${FACADE} without importing ${PLUGIN_ENTRY}, so the ` +
          `name is not the kernel's facade and nothing says its boot runs the backstops`
      )
      continue
    }

    const spec = braceBlock(source, facadeAt)
    if (spec === undefined) {
      violations.push(`${label}: ${sat.providerRel} has a ${FACADE}( call whose spec object does not close`)
      continue
    }

    // The two mirrors. `satelliteApi` is required by the facade's own type; `pluginApiVersion` is
    // optional in both places and is held only when at least one side declares it.
    const codeApi = intField(spec, 'satelliteApi')
    const manifestApi = sat.manifest.satelliteApi
    if (codeApi === undefined) {
      violations.push(
        `${label}: ${sat.providerRel} passes no integer literal for satelliteApi, so the manifest ` +
          `has nothing to mirror. An ABI integer computed at runtime cannot be compared with a ` +
          `manifest a reader parses`
      )
    } else if (manifestApi === undefined) {
      violations.push(
        `${label}: ${sat.providerRel} asserts satelliteApi ${codeApi} and package.json's ` +
          `lasagnaSatellite declares none, so configure treats this satellite as unverified while ` +
          `its boot asserts a version`
      )
    } else if (manifestApi !== codeApi) {
      violations.push(
        `${label}: satelliteApi is ${codeApi} in ${sat.providerRel} and ${manifestApi} in ` +
          `package.json. configure gates the install from the manifest and the provider gates the ` +
          `boot from the literal, so the two readers disagree about the same satellite`
      )
    }

    const codePlugin = intField(spec, 'pluginApiVersion')
    const manifestPlugin = sat.manifest.pluginApiVersion
    if (codePlugin !== undefined || manifestPlugin !== undefined) {
      if (codePlugin !== manifestPlugin) {
        violations.push(
          `${label}: pluginApiVersion is ${codePlugin ?? 'absent'} in ${sat.providerRel} and ` +
            `${manifestPlugin ?? 'absent'} in package.json. The manifest field exists to MIRROR the ` +
            `code literal, so a mirror that disagrees is worse than no mirror`
        )
      }
    }

    const codeName = stringField(spec, 'packageName')
    if (codeName !== undefined && codeName !== sat.pkg.name) {
      violations.push(
        `${label}: ${sat.providerRel} declares packageName ${codeName}, which is not this ` +
          `package's name. Every ABI message a host reads names that string, so it would blame the ` +
          `wrong package`
      )
    }
  }

  if (satellites.length < floor) {
    violations.push(
      `found ${satellites.length} satellite(s) and the floor is ${floor}. The subject is DERIVED ` +
        `from a package.json key, so a renamed key or a moved package would leave this guard ` +
        `judging nothing and reporting that all is well`
    )
  }

  return { violations, judged, viaFacade, found: satellites.length }
}

async function main() {
  const satellites = readProviders(readSatellites())
  const result = judge(satellites)

  console.log(
    `packages: ${result.found} satellite manifest(s), ${result.judged} with a provider to judge, ` +
      `${result.viaFacade} through ${FACADE}, floor ${SATELLITE_FLOOR}`
  )
  for (const v of result.violations) console.log(`VIOLACION  ${v}`)

  if (result.violations.length > 0) {
    console.log(`check-abi-boot-assertion: ${result.violations.length} violation(s)`)
    process.exit(1)
  }
  console.log(
    'check-abi-boot-assertion: every satellite provider asserts the Satellite ABI at boot and its ' +
      'literals mirror its manifest'
  )
}

async function selfTest() {
  let cases = 0
  let failures = 0
  const say = (name, ok, detail = '') => {
    cases += 1
    if (!ok) {
      failures += 1
      console.log(`FAIL  ${name}  ${detail}`)
    } else console.log(`ok    ${name}`)
  }

  const facadeProvider = (api = 1, plugin = 1, pkgName = '@x/a') => `
import { definePlugin } from '${PLUGIN_ENTRY}'
export default definePlugin({
  name: 'a',
  satelliteApi: ${api},
  pluginApiVersion: ${plugin},
  packageName: '${pkgName}',
  bind: (app) => { void app },
})
`

  // The overrides REPLACE rather than merge. Merging was the first version and it cost three
  // cases: an override cannot remove a key from a spread default, so every case written to test an
  // ABSENT manifest field was judged against a manifest that still carried it.
  const sat = (over = {}) => ({
    dir: 'packages/a',
    pkg: over.pkg ?? {
      name: '@x/a',
      exports: { './provider': { import: './build/providers/a_provider.js' } },
    },
    manifest: over.manifest ?? {
      name: 'a',
      satelliteApi: 1,
      pluginApiVersion: 1,
      provider: '@x/a/provider',
    },
    providerSubpath: './provider',
    providerRel: 'providers/a_provider.ts',
    providerSource: 'providerSource' in over ? over.providerSource : facadeProvider(),
  })

  const three = (one) => [one, { ...sat(), dir: 'packages/b' }, { ...sat(), dir: 'packages/c' }]
  const judgeOne = (one) => judge(three(one))

  // ---- the facade route -------------------------------------------------------------------------
  say('null mutant: three facade providers whose literals mirror their manifests pass', judgeOne(sat()).violations.length === 0, JSON.stringify(judgeOne(sat()).violations))
  say('the facade count is reported', judgeOne(sat()).viaFacade === 3)
  say('judged counts only satellites with a provider', judgeOne(sat()).judged === 3)

  // ---- the mirrors ------------------------------------------------------------------------------
  say(
    'satelliteApi differing between code and manifest fails',
    judgeOne(sat({ providerSource: facadeProvider(2) })).violations.some((v) => v.includes('the two readers disagree'))
  )
  say(
    'pluginApiVersion differing fails',
    judgeOne(sat({ providerSource: facadeProvider(1, 2) })).violations.some((v) => v.includes('pluginApiVersion is 2'))
  )
  say(
    'a manifest with no satelliteApi beside a code literal fails',
    judgeOne(sat({ manifest: { name: 'a', provider: '@x/a/provider', pluginApiVersion: 1 } })).violations.some((v) =>
      v.includes('treats this satellite as unverified')
    )
  )
  say(
    'a code literal that is not an integer fails as unmirrorable',
    judgeOne(
      sat({
        providerSource: `
import { definePlugin } from '${PLUGIN_ENTRY}'
const api = 1
export default definePlugin({ name: 'a', satelliteApi: api, pluginApiVersion: 1, packageName: '@x/a' })
`,
      })
    ).violations.some((v) => v.includes('no integer literal for satelliteApi'))
  )
  say(
    'pluginApiVersion present in code and absent in the manifest fails',
    judgeOne(sat({ manifest: { name: 'a', satelliteApi: 1, provider: '@x/a/provider' } })).violations.some((v) =>
      v.includes('and absent in package.json')
    )
  )
  say(
    'pluginApiVersion absent from both is permitted, because the facade makes it optional',
    judgeOne(
      sat({
        manifest: { name: 'a', satelliteApi: 1, provider: '@x/a/provider' },
        providerSource: `
import { definePlugin } from '${PLUGIN_ENTRY}'
export default definePlugin({ name: 'a', satelliteApi: 1, packageName: '@x/a' })
`,
      })
    ).violations.length === 0
  )
  say(
    'a packageName naming another package fails',
    judgeOne(sat({ providerSource: facadeProvider(1, 1, '@x/other') })).violations.some((v) =>
      v.includes('blame the wrong package')
    )
  )

  // ---- neither route ----------------------------------------------------------------------------
  say(
    'a provider that neither uses the facade nor asserts explicitly fails',
    judgeOne(
      sat({ providerSource: `export default class P { async boot() {} }` })
    ).violations.some((v) => v.includes('nothing asserts the Satellite ABI at boot'))
  )
  say(
    'the facade imported from somewhere else fails',
    judgeOne(
      sat({ providerSource: `import { definePlugin } from './local.js'\nexport default definePlugin({ satelliteApi: 1 })` })
    ).violations.some((v) => v.includes('is not the kernel'))
  )
  say(
    'the explicit assertion is accepted when it comes from the sdk entry',
    judgeOne(
      sat({
        providerSource: `
import { ${EXPLICIT} } from '${SDK_ENTRY}'
export default class P { async boot() { ${EXPLICIT}({ satelliteApi: 1 }, '@x/a') } }
`,
      })
    ).violations.length === 0
  )
  say(
    'the explicit assertion from somewhere else fails',
    judgeOne(
      sat({ providerSource: `import { ${EXPLICIT} } from './mine.js'\nexport default class P {}` })
    ).violations.some((v) => v.includes('not the kernel'))
  )
  say(
    'a spec object that does not close fails rather than being read past',
    judgeOne(
      sat({ providerSource: `import { definePlugin } from '${PLUGIN_ENTRY}'\nexport default definePlugin({ satelliteApi: 1` })
    ).violations.some((v) => v.includes('does not close'))
  )

  // ---- resolution, judged through the function that does it --------------------------------------
  const exportsMap = { './provider': { import: './build/providers/a_provider.js' } }
  say(
    'resolveProvider maps a published specifier to its source path',
    resolveProvider({ name: '@x/a', exports: exportsMap }, { provider: '@x/a/provider' }).rel ===
      'providers/a_provider.ts'
  )
  say(
    'resolveProvider accepts a bare subpath as well as a full specifier',
    resolveProvider({ name: '@x/a', exports: exportsMap }, { provider: './provider' }).rel ===
      'providers/a_provider.ts'
  )
  say(
    'resolveProvider gives no source when the exports map does not publish the subpath',
    resolveProvider({ name: '@x/a', exports: {} }, { provider: '@x/a/provider' }).rel === undefined
  )
  say(
    'resolveProvider gives no source when the target is outside build/',
    resolveProvider(
      { name: '@x/a', exports: { './provider': { import: './src/p.js' } } },
      { provider: '@x/a/provider' }
    ).rel === undefined
  )
  say(
    'resolveProvider gives no subpath when the manifest names no provider',
    resolveProvider({ name: '@x/a', exports: exportsMap }, { name: 'a' }).subpath === undefined
  )
  say(
    'a manifest provider the exports map does not publish fails',
    judge(three({ ...sat(), providerRel: undefined })).violations.some((v) =>
      v.includes('no runtime target')
    )
  )
  say(
    'a provider file that is not on disk fails',
    judge(three({ ...sat(), providerSource: undefined })).violations.some((v) =>
      v.includes('is not in the package')
    )
  )
  say(
    'a satellite with no provider is skipped rather than failed',
    judge([
      { ...sat(), providerSubpath: undefined, manifest: { name: 'a', satelliteApi: 1 } },
      { ...sat(), dir: 'packages/b' },
      { ...sat(), dir: 'packages/c' },
    ]).violations.length === 0
  )
  say('a package.json that will not parse fails', judge(three({ dir: 'packages/a', unreadable: 'bad json' })).violations.some((v) => v.includes('could not be read')))

  // ---- the floor --------------------------------------------------------------------------------
  say(
    'fewer satellites than the floor is red even when every one of them is clean',
    judge([sat()]).violations.some((v) => v.includes('the floor is'))
  )
  say('no satellites at all is red rather than a pass over nothing', judge([]).violations.some((v) => v.includes('found 0 satellite')))

  // ---- the real tree, judged last and for real --------------------------------------------------
  const real = judge(readProviders(readSatellites()))
  say('real: the repository is judged clean', real.violations.length === 0, JSON.stringify(real.violations))
  say(`real: it found at least the floor of ${SATELLITE_FLOOR}`, real.found >= SATELLITE_FLOOR, `${real.found}`)
  say('real: every provider found goes through the facade', real.judged === real.viaFacade, `${real.judged} vs ${real.viaFacade}`)

  console.log(`check-abi-boot-assertion --self-test: ${cases} case(s), ${failures} failure(s)`)
  if (failures > 0) process.exitCode = 1
}

if (import.meta.main === undefined) {
  console.error(
    `check-abi-boot-assertion: Node ${process.versions.node} does not have import.meta.main, so ` +
      `this guard would exit 0 having examined nothing. Use >=24.2.0.`
  )
  process.exit(2)
}
if (import.meta.main) {
  if (process.argv.includes('--self-test')) await selfTest()
  else await main()
}
