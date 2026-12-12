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
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')
const PKG = join(ROOT, 'packages', 'ai')

/** The one module allowed to contain a directory called `providers`. */
export const PROVIDERS_HOME = 'egress'

/** The module whose files must be imported by `boot/` and by nothing else. */
export const WIRED_BY_BOOT = 'diagnostics'

/**
 * The directories git IGNORES under a tree, derived rather than listed.
 *
 * WHY IT IS DERIVED, measured on 2026-12-12. The walk below skipped a hand-written
 * `node_modules`, `build` and `temp`, and `coverage` was not on it. Nobody had ever run this
 * package's own `test:coverage`, so `packages/ai/coverage/` did not exist; the first run of it wrote
 * an html report that MIRRORS the source tree, `coverage/lcov-report/src/egress/providers` included,
 * and rule 1 reported a `providers` directory outside the egress module. The guard was reading
 * generated output as source, and any developer running coverage locally turned it red.
 *
 * It asks git instead, which is the same question `.gitignore` already answers, and it asks for
 * IGNORED paths rather than tracked ones ON PURPOSE: an untracked directory that git does not ignore
 * is a module somebody has not added yet and belongs in the subject, which is the half the satellite
 * carry gate's mutant 3 measured from the other side when a tree walk and a `git ls-files` list
 * disagreed.
 */
export function ignoredDirectories(tree, run = defaultGit) {
  const out = run(tree, ['ls-files', '--others', '--ignored', '--exclude-standard', '--directory'])
  return new Set(
    out
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.endsWith('/'))
      .map((line) => line.slice(0, -1))
  )
}

function defaultGit(cwd, args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
}

/**
 * Every directory under a tree, as paths relative to it, with forward slashes.
 *
 * The three names below stay as a FLOOR rather than as the rule: they are skipped whatever git
 * says, so a caller that passes no ignored set never walks `node_modules`, and the derived set is
 * what makes the answer correct.
 */
export function directoriesOf(
  tree,
  read = readdirSync,
  isDir = (p) => statSync(p).isDirectory(),
  ignored = new Set()
) {
  const out = []
  const walk = (at, prefix) => {
    for (const name of read(at)) {
      if (name === 'node_modules' || name === 'build' || name === 'temp') continue
      const full = join(at, name)
      if (!isDir(full)) continue
      const rel = prefix === '' ? name : `${prefix}/${name}`
      if (ignored.has(rel)) continue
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

/**
 * Whether a module exports anything that EXISTS at runtime.
 *
 * `export type`, `export interface` and `export type { ... }` all erase, so a module carrying only
 * those cannot be a doctor check that nobody wired: there is no value for `boot/` to import. A
 * `const` used purely as a compile-time assertion does not count either, which is why the test is
 * on the export keyword rather than on the presence of a `const` anywhere in the file.
 */
export function hasRuntimeExport(relative, readSource = undefined) {
  const text = readSource ? readSource(relative) : readFileSync(join(PKG, relative)).toString('utf8')
  const clean = text
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/[^\n]*/g, ' ')
  if (/^\s*export\s+(async\s+)?function\s/m.test(clean)) return true
  if (/^\s*export\s+(const|let|var|class|enum)\s/m.test(clean)) return true
  if (/^\s*export\s+default\s/m.test(clean)) return true
  // `export { a, b }` is a value re-export unless it says `export type { ... }`.
  if (/^\s*export\s*\{/m.test(clean)) return true
  if (/^\s*export\s+\*/m.test(clean)) return true
  return false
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

  const directories = directoriesOf(
    PKG,
    readdirSync,
    (p) => statSync(p).isDirectory(),
    ignoredDirectories(PKG)
  )
  const r1 = checkProvidersHome(directories)

  // THE SUBJECT IS A DOCTOR CHECK AND THE DIRECTORY IS A PROXY FOR IT, which was exact until a
  // TYPE module landed in there on 2026-12-05 and this rule reported it as "a check that was
  // written and never wired". `diagnostics/ai_doctor_check.ts` declares `AiDoctorCheck`, the
  // narrowing the nineteen factories return, and nothing in `boot/` imports it because there is
  // nothing to import at runtime: it erases.
  //
  // The filter is DERIVED and not an allowlist, which is the difference that matters. A module
  // exporting no runtime value cannot be a check nobody wired, because there is no value to wire,
  // so the rule's own sentence is false of it. An allowlist would have admitted this one file and
  // left the next type module to be discovered the same way.
  const members = filesUnder(`src/${WIRED_BY_BOOT}`).filter((f) => hasRuntimeExport(f))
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

  // The subject filter, which is what keeps rule 2's sentence true of everything it judges. Added
  // 2026-12-05 after a type module in `diagnostics/` was reported as a check nobody wired.
  const source = (text) => () => text
  ok(
    'a factory is a runtime export, so it stays in the subject',
    hasRuntimeExport('x.ts', source('export function aiThingCheck(): DoctorCheck {\n  return x\n}\n'))
  )
  ok(
    'a const check is a runtime export too',
    hasRuntimeExport('x.ts', source("const c = {}\nexport const aiThingCheck = c\n"))
  )
  ok(
    'a default export is a runtime export',
    hasRuntimeExport('x.ts', source('const c = {}\nexport default c\n'))
  )
  ok(
    'a value re-export is a runtime export',
    hasRuntimeExport('x.ts', source("export { aiThingCheck } from './y.js'\n"))
  )
  ok(
    'a star re-export is a runtime export',
    hasRuntimeExport('x.ts', source("export * from './y.js'\n"))
  )
  ok(
    'a type-only module is NOT in the subject, which is the case that forced this filter',
    !hasRuntimeExport(
      'x.ts',
      source('export interface AiDoctorCheck {\n  run(): void\n}\nexport type X = string\n')
    )
  )
  ok(
    'a type-only module with a compile-time assertion const is still not in the subject',
    !hasRuntimeExport(
      'x.ts',
      source('export type X = string\ntype C = X extends string ? true : never\nconst _c: C = true\nvoid _c\n')
    )
  )
  ok(
    'an export keyword inside a COMMENT does not put a type module in the subject',
    !hasRuntimeExport(
      'x.ts',
      source('/**\n * export function looksLikeOne() {}\n */\nexport type X = string\n')
    )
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

  // The generated-output half, which is the repair of 2026-12-12. A `coverage/lcov-report/` tree
  // mirrors `src/`, so without the skip rule 1 reads an html report as a second `providers` home.
  const generated = {
    'C:/gen': ['src', 'coverage'],
    'C:/gen/src': ['egress'],
    'C:/gen/src/egress': ['providers'],
    'C:/gen/src/egress/providers': [],
    'C:/gen/coverage': ['lcov-report'],
    'C:/gen/coverage/lcov-report': ['src'],
    'C:/gen/coverage/lcov-report/src': ['egress'],
    'C:/gen/coverage/lcov-report/src/egress': ['providers'],
    'C:/gen/coverage/lcov-report/src/egress/providers': [],
  }
  const readGen = (at) => generated[at.replace(/\\/g, '/')] ?? []
  const isDirGen = (at) => generated[at.replace(/\\/g, '/')] !== undefined
  const withoutSkip = directoriesOf('C:/gen', readGen, isDirGen)
  ok(
    'without the skip, a coverage report reads as a second providers home',
    checkProvidersHome(withoutSkip).length === 1
  )
  const withSkip = directoriesOf('C:/gen', readGen, isDirGen, new Set(['coverage']))
  ok(
    'an ignored directory is skipped WHOLE, so nothing under it is judged',
    checkProvidersHome(withSkip).length === 0 && !withSkip.some((d) => d.startsWith('coverage'))
  )
  ok(
    'and an untracked directory git does NOT ignore stays in the subject',
    directoriesOf('C:/gen', readGen, isDirGen, new Set(['node_modules'])).includes('src/egress')
  )
  ok(
    'the ignored set is read from git as paths with their trailing slash dropped',
    JSON.stringify([
      ...ignoredDirectories('C:/gen', () => 'coverage/\nbuild/\nsome/file.txt\n\n'),
    ]) === JSON.stringify(['coverage', 'build'])
  )

  console.log(`check-ai-module-collisions --self-test: ${ran} case(s), ${failed} failure(s)`)
  return failed === 0 ? 0 : 1
}

if (import.meta.main) process.exit(main(process.argv.slice(2)))
