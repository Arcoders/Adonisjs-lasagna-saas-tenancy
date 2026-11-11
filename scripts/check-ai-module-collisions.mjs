#!/usr/bin/env node
/**
 * The two name collisions `02-module-map.md` section 4 asks for guards over, held from outside the
 * test suite so the cadence pays for them on every run.
 *
 * RULE 1: NO DIRECTORY NAMED `providers` OUTSIDE `egress/`. Section 2 measured the collision and it
 * is the sharpest thing in that section: "Providers means two opposite things one directory apart.
 * `src/providers/` holds LLM egress adapters. `packages/ai/providers/ai_provider.ts` is the
 * 1,325-line AdonisJS service provider." Wave 1 resolved it by moving the adapters to
 * `egress/providers/` and the service provider into `src/boot/`, and this rule is what stops the
 * word being re-overloaded. It is checked over the whole package rather than over `src/`, because
 * the half that hurt was the one at the package root.
 *
 * RULE 2: EVERY FILE IN `diagnostics/` IS IMPORTED BY `boot/` AND BY NOTHING ELSE. Section 4 gives
 * the reason and it is a measurement: the fourteen doctor checks "have zero consumers in `src/`
 * today and nothing would notice a fifteenth that was written and never wired". The upper half of
 * that, that nothing outside `boot/` imports them, is a layering rule and the layering spec holds
 * it. The lower half is not a layering rule at all: a file nobody imports breaks no boundary, and
 * no module graph can see it. That is what this rule is for.
 *
 * WHY A GUARD AND NOT A SPEC, for rule 2 in particular. The layering spec reads edges and asks
 * whether each one is allowed. "This file has no edge INTO it" is the absence of an edge, and a
 * spec written over an edge list answers it only by accident. A scan that walks `boot/`'s imports
 * and compares the set to the directory listing answers it directly, and reports the file by name.
 *
 * WHAT THIS CANNOT DO. It sees static imports only, which is the same bound the layering spec
 * declares: a check reached through a container resolution or a computed `import()` reads as
 * unwired here. `boot/ai_provider.ts` registers the checks with AdonisJS's doctor by importing them,
 * which is why the static reading is the right one today, and a future wiring that resolved them
 * dynamically would make this rule report a false absence rather than a false presence.
 *
 * Run:  node scripts/check-ai-module-collisions.mjs
 *       node scripts/check-ai-module-collisions.mjs --self-test
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')
const PKG = join(ROOT, 'packages', 'ai')

/** The one module allowed to contain a directory called `providers`. */
export const PROVIDERS_HOME = 'egress'

/** The module whose files must be imported by `boot/` and by nothing else. */
export const WIRED_BY_BOOT = 'diagnostics'

/** Every directory under a tree, as paths relative to it, with forward slashes. */
export function directoriesOf(tree, read = readdirSync, isDir = (p) => statSync(p).isDirectory()) {
  const out = []
  const walk = (at, prefix) => {
    for (const name of read(at)) {
      if (name === 'node_modules' || name === 'build' || name === 'temp') continue
      const full = join(at, name)
      if (!isDir(full)) continue
      const rel = prefix === '' ? name : `${prefix}/${name}`
      out.push(rel)
      walk(full, rel)
    }
  }
  walk(tree, '')
  return out.sort()
}

/**
 * Rule 1: a directory called `providers` may only sit directly inside the egress module.
 *
 * The test is on the PARENT, not on a prefix: `src/egress/providers` is admitted and
 * `src/egress/wire/providers` would not be, because the rule is about one home rather than about
 * being somewhere under `egress/`.
 */
export function checkProvidersHome(directories) {
  const violations = []
  for (const dir of directories) {
    const parts = dir.split('/')
    if (parts[parts.length - 1] !== 'providers') continue
    const parent = parts.slice(0, -1).join('/')
    if (parent === `src/${PROVIDERS_HOME}`) continue
    violations.push(
      `${dir}: a directory named \`providers\` outside \`src/${PROVIDERS_HOME}/\`. That word means ` +
        'the LLM egress adapters in this package and the AdonisJS service provider everywhere else, ' +
        'and keeping one home for it is what stops the two being confused again'
    )
  }
  return violations
}

/**
 * Rule 2: `boot/` imports every file of the wired module, and nothing outside it imports any.
 *
 * `bootImports` is the set of package-relative paths `boot/` reaches directly, and `otherImports`
 * the set anything else reaches. Both are injected so the self-test drives this with no disk.
 */
export function checkWiredByBoot(members, bootImports, otherImports) {
  const violations = []
  for (const member of members) {
    if (!bootImports.has(member)) {
      violations.push(
        `${member}: nothing in \`boot/\` imports it, so it is a check that was written and never ` +
          'wired. Register it in the service provider, or delete it'
      )
    }
  }
  for (const member of otherImports) {
    if (members.includes(member)) {
      violations.push(`${member}: imported from outside \`boot/\`, and only \`boot/\` may reach a doctor check`)
    }
  }
  return violations
}

/** Every `.ts` file under a directory, as paths relative to `packages/ai`. */
function filesUnder(relative) {
  const out = []
  const walk = (at, prefix) => {
    for (const name of readdirSync(at)) {
      const full = join(at, name)
      if (statSync(full).isDirectory()) {
        walk(full, `${prefix}/${name}`)
        continue
      }
      if (name.endsWith('.ts')) out.push(`${prefix}/${name}`)
    }
  }
  walk(join(PKG, relative), relative)
  return out.sort()
}

/** The relative specifiers a file imports, resolved to `packages/ai`-relative paths. */
function importsOf(relative) {
  const source = readFileSync(join(PKG, relative), 'utf8')
  const found = new Set()
  const dir = relative.slice(0, relative.lastIndexOf('/'))
  for (const match of source.matchAll(/from\s*['"](\.[^'"]+)['"]|import\s*\(\s*['"](\.[^'"]+)['"]/g)) {
    const specifier = match[1] ?? match[2]
    if (!specifier) continue
    const parts = `${dir}/${specifier}`.split('/')
    const stack = []
    for (const part of parts) {
      if (part === '.' || part === '') continue
      if (part === '..') stack.pop()
      else stack.push(part)
    }
    found.add(stack.join('/').replace(/\.js$/, '.ts'))
  }
  return found
}

function main(argv) {
  if (argv.includes('--self-test')) return selfTest()

  const directories = directoriesOf(PKG)
  const r1 = checkProvidersHome(directories)

  const members = filesUnder(`src/${WIRED_BY_BOOT}`)
  const bootImports = new Set()
  for (const file of filesUnder('src/boot')) for (const target of importsOf(file)) bootImports.add(target)
  const otherImports = new Set()
  for (const file of filesUnder('src')) {
    if (file.startsWith('src/boot/') || file.startsWith(`src/${WIRED_BY_BOOT}/`)) continue
    for (const target of importsOf(file)) otherImports.add(target)
  }
  const r2 = checkWiredByBoot(members, bootImports, otherImports)

  console.log(
    `check-ai-module-collisions: ${directories.length} directory(ies), ${members.length} doctor check(s), ` +
      `${bootImports.size} module(s) reached from boot/`
  )
  if (members.length === 0) {
    console.error(
      `check-ai-module-collisions: found ZERO files under src/${WIRED_BY_BOOT}/. Rule 2 has no subject ` +
        'and would pass over nothing; the module was probably renamed.'
    )
    return 1
  }

  const failures = [...r1, ...r2]
  if (failures.length > 0) {
    console.error(`check-ai-module-collisions: ${failures.length} violation(s)`)
    for (const failure of failures) console.error(`  - ${failure}`)
    return 1
  }
  console.log('check-ai-module-collisions: OK, one home for `providers` and every doctor check wired by boot/')
  return 0
}

/* ------------------------------------------------------------------ self-test */

function selfTest() {
  let ran = 0
  let failed = 0
  const ok = (name, condition) => {
    ran += 1
    if (!condition) {
      failed += 1
      console.error(`  FAIL ${name}`)
    }
  }
  const red = (name, violations, needle) => {
    ran += 1
    if (!violations.some((v) => v.includes(needle))) {
      failed += 1
      console.error(`  FAIL ${name} (expected one naming ${JSON.stringify(needle)}, got ${JSON.stringify(violations)})`)
    }
  }

  ok('rule 1 admits the one home', checkProvidersHome(['src/egress', 'src/egress/providers', 'src/egress/wire']).length === 0)
  red('rule 1 refuses one at the package root', checkProvidersHome(['providers']), 'outside')
  red('rule 1 refuses one under src/', checkProvidersHome(['src/providers']), 'outside')
  red('rule 1 refuses one nested deeper inside egress', checkProvidersHome(['src/egress/wire/providers']), 'outside')
  ok('rule 1 ignores a directory with another name', checkProvidersHome(['src/egress/wire', 'src/boot']).length === 0)
  ok(
    'rule 1 ignores a path that merely CONTAINS the word',
    checkProvidersHome(['src/egress/provider_support', 'src/egress/providers']).length === 0
  )

  const members = ['src/diagnostics/a.ts', 'src/diagnostics/b.ts']
  ok(
    'rule 2 is clean when boot imports every check and nothing else does',
    checkWiredByBoot(members, new Set(members), new Set(['src/config/constants.ts'])).length === 0
  )
  red(
    'rule 2 refuses a check nobody wired, which no module graph can see',
    checkWiredByBoot(members, new Set(['src/diagnostics/a.ts']), new Set()),
    'never wired'
  )
  red(
    'rule 2 refuses a check reached from outside boot/',
    checkWiredByBoot(members, new Set(members), new Set(['src/diagnostics/a.ts'])),
    'only `boot/` may reach'
  )

  // The directory reader, driven with a fixture tree and no disk.
  const tree = {
    'C:/pkg': ['src', 'etc'],
    'C:/pkg/src': ['egress', 'boot'],
    'C:/pkg/src/egress': ['providers'],
    'C:/pkg/src/egress/providers': [],
    'C:/pkg/src/boot': [],
    'C:/pkg/etc': [],
  }
  const read = (at) => tree[at.replace(/\\/g, '/')] ?? []
  const isDir = (at) => tree[at.replace(/\\/g, '/')] !== undefined
  ok(
    'the directory reader walks depth first and returns package-relative paths',
    JSON.stringify(directoriesOf('C:/pkg', read, isDir)) ===
      JSON.stringify(['etc', 'src', 'src/boot', 'src/egress', 'src/egress/providers'])
  )

  console.log(`check-ai-module-collisions --self-test: ${ran} case(s), ${failed} failure(s)`)
  return failed === 0 ? 0 : 1
}

if (import.meta.main) process.exit(main(process.argv.slice(2)))
