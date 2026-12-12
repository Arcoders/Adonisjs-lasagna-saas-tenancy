#!/usr/bin/env node
/**
 * The coverage DENOMINATOR is derived from the compiler's own emit, and never from a glob.
 *
 * ## WHY THIS EXISTS, MEASURED ON 2026-12-12 AND NOT PREDICTED BY ANY DOCUMENT
 *
 * `packages/sol/.c8rc.json` declares lines 100, functions 100, statements 100 and branches 94 with
 * `all: true` over `src/**\/*.ts`, which the user decided on 2026-12-11 does not move: the coverage
 * rises to meet it. Pointing the lcov at that decision found that part of the floor is unreachable
 * by construction rather than by effort. 2596 of the 14687 uncovered lines, 17.7 per cent of the
 * whole gap, sat in 18 modules that TypeScript compiles to no runtime statement at all:
 * `src/types/config.ts` is 978 source lines and 45 bytes of output, which is `export {}` and a
 * sourcemap comment. There is no statement in them to execute, so no spec can ever cover them, and
 * with those lines in the denominator the ceiling was 95.81 statements and 99.06 functions. A floor
 * of 100 over a ceiling of 95.81 is a gate nobody can satisfy, which is the absence conflated with
 * an answer that this repository is named after, pointing at the test suite this time.
 *
 * So the 18 modules leave the denominator, the floor stays at 100, and this holds the list.
 *
 * ## WHY THE SUBJECT IS DERIVED AND A PATH RULE IS WRONG IN BOTH DIRECTIONS
 *
 * `src/types/**` was the obvious glob and it is measurably wrong. SEVEN of the 18 files in
 * `src/types/` do emit runtime code (`contracts`, `index`, `isolation_kind`, `lifecycle`,
 * `migration_id`, `scope`, `tenant_null`), so that glob would have hidden real code from the
 * measurement. And SIX of the modules that emit nothing live outside that directory
 * (`isolation/protected_relation`, `isolation/shared_plane_relation`, `isolation/row_scope_runner`,
 * `models/scoped_model_query`, `plugin/capabilities`, `sdk/contract`), so the glob would have left
 * them in. The only honest subject is the compiler's answer, which is what this computes.
 *
 * ## WHAT IT HOLDS, IN BOTH DIRECTIONS, OVER EVERY PACKAGE THAT HAS A COVERAGE CONFIG
 *
 *   1. Every module the compiler emits with no runtime statement is excluded by its exact path.
 *      The direction that matters is this one's mirror: a type-only module that STARTS carrying
 *      runtime code while staying excluded would leave that code outside the measurement for ever,
 *      with every gate green, so rule 2 is the one to read.
 *   2. Every exact-path exclusion names a module that emits nothing. A module that gained a `const`
 *      is red here until somebody takes it out of the list.
 *   3. Any exclusion carrying a glob is one of four STRUCTURAL rows, held as an exact set. This is
 *      the rule that makes the other two worth something: without it a later `src/health/**` would
 *      take 2484 lines out of the denominator and rules 1 and 2 would never look at it, because
 *      neither one reads a pattern.
 *
 * The package set is DERIVED too, from `packages/*\/.c8rc.json`, because the first satellite to
 * acquire a coverage config has to be judged by the same rule on the day it does. Today sol is the
 * only one and the run says so by counting rather than by naming it.
 *
 * ## WHAT WENT WRONG FIRST, AND IT IS THE REASON THIS READS A PROGRAM
 *
 * The first derivation used `ts.transpileModule` per file and answered ZERO. A single-file
 * transpile has no type information, so it cannot elide `import { Foo } from './x.js'` where `Foo`
 * is only a type, and every type-only module therefore keeps an import line and reads as live. The
 * second derivation read `build/` instead, which is the compiler's real answer but is only as fresh
 * as the last `npm run build:all`, and a guard whose verdict depends on whether somebody ran a build
 * is a guard that can be stale and silent. This one builds a real program and emits to memory, so
 * it needs no build and costs about ten seconds.
 *
 * The two readings DISAGREED on two rows and that is how the set came out right. `types/isthmus.ts`
 * read live under the program because its docblock survived the emit and my filter counted comment
 * lines as statements, and `http_augmentations.ts` read live under the `build/` pass because it has
 * zero uncovered lines and the report skipped it. Both emit `export {}` and nothing else. The emit
 * here therefore sets `removeComments`, so a comment can never be mistaken for code again.
 *
 * ## WHAT IT CANNOT DO
 *
 * It says nothing about whether the coverage that remains is worth anything: a module can be in the
 * denominator, fully covered, and asserted about by nobody. It does not read the lcov, so it cannot
 * tell what the exclusions buy. And it cannot see a line excluded by a c8 comment pragma inside a
 * source file, which is a second door into the denominator that nothing here holds.
 *
 * Run:  node scripts/check-coverage-denominator.mjs
 * Test: node scripts/check-coverage-denominator.mjs --self-test
 */
import { readFileSync, existsSync, readdirSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import process from 'node:process'
import ts from 'typescript'

if (import.meta.main === undefined) {
  console.error(
    `this script needs Node >= 24.2.0, where import.meta.main exists. This is ${process.version}.`
  )
  process.exit(2)
}

const ROOT = resolve(import.meta.dirname, '..')

/**
 * The four exclusions that are not modules. They are held as an exact set because a glob is the one
 * shape the derivation cannot judge: `src/**\/*.d.ts` is a declaration file, which has no runtime
 * form at all, and the other three are not source.
 */
const STRUCTURAL = ['src/**/*.d.ts', 'build/**', 'bin/**', 'tests/**']

const toPosix = (p) => p.split(sep).join('/')
const hasGlob = (p) => p.includes('*') || p.includes('?') || p.includes('[')

/**
 * A module with nothing but `export {}` and comments has no statement to execute.
 *
 * It strips comments itself rather than trusting `removeComments` in the emit below, because the
 * one case this predicate got wrong was a docblock surviving the emit and being counted as code,
 * and a claim that rests on an option set eighty lines away is a claim nobody checks. A comment
 * cannot hide a statement here: the first line of any statement does not begin with a comment
 * marker, so a module whose whole emit strips away had nothing in it.
 */
export function emitIsEmpty(text) {
  return (
    text
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .split('\n')
      .map((l) => l.trim())
      .filter(
        (l) =>
          l.length > 0 && l !== 'export {};' && l !== 'export {}' && !l.startsWith('//')
      ).length === 0
  )
}

/**
 * The compiler's own answer: a real program over the package's build config, emitted to memory with
 * comments removed. Returns the posix-relative paths, sorted, of every `src` module that emits no
 * runtime statement.
 */
export function deriveNoEmit(pkgDir) {
  const configPath = join(pkgDir, 'tsconfig.build.json')
  const read = ts.readConfigFile(configPath, (p) => readFileSync(p, 'utf8'))
  if (read.error) {
    throw new Error(`cannot read ${toPosix(configPath)}: ${read.error.messageText}`)
  }
  const parsed = ts.parseJsonConfigFileContent(read.config, ts.sys, pkgDir)
  const outDir = join(pkgDir, '.coverage-denominator-emit')
  const program = ts.createProgram(parsed.fileNames, {
    ...parsed.options,
    declaration: false,
    declarationMap: false,
    sourceMap: false,
    inlineSources: false,
    removeComments: true,
    noEmit: false,
    outDir,
  })

  const emitted = new Map()
  program.emit(undefined, (fileName, text) => emitted.set(toPosix(fileName), text))

  const base = toPosix(pkgDir)
  const outBase = toPosix(outDir)
  const dead = []
  let modules = 0
  for (const sf of program.getSourceFiles()) {
    const rel = toPosix(sf.fileName).replace(`${base}/`, '')
    if (!rel.startsWith('src/') || rel.endsWith('.d.ts')) continue
    modules += 1
    const js = emitted.get(`${outBase}/${rel.replace(/\.ts$/, '.js')}`)
    if (js === undefined) {
      throw new Error(
        `the program emitted no javascript for ${rel}, so this gate cannot say whether it carries a statement. Read the emit above rather than trusting the set`
      )
    }
    if (emitIsEmpty(js)) dead.push(rel)
  }
  return { modules, dead: dead.sort() }
}

/** The three rules, over data, so the self-test can plant each one without a tree. */
export function judge(pkg, derived, exclude) {
  const violations = []
  const exact = exclude.filter((p) => !hasGlob(p))
  const globs = exclude.filter(hasGlob)

  for (const mod of derived)
    if (!exact.includes(mod))
      violations.push(
        `${pkg}: ${mod} compiles to no runtime statement, so no spec can ever cover it, and it is still in the denominator. Add it to the \`exclude\` list of ${pkg}/.c8rc.json`
      )

  for (const row of exact)
    if (!derived.includes(row))
      violations.push(
        `${pkg}/.c8rc.json excludes ${row} from coverage and that module DOES emit runtime code, so its statements are outside the measurement. Either it gained code and the row goes, or the row never belonged`
      )

  for (const row of globs)
    if (!STRUCTURAL.includes(row))
      violations.push(
        `${pkg}/.c8rc.json excludes the pattern ${row}, and a pattern is the one shape this gate cannot derive. A module leaves the denominator by its exact path or not at all; a structural row joins ${'`STRUCTURAL`'} in this gate in the same commit`
      )

  for (const row of STRUCTURAL)
    if (!exclude.includes(row))
      violations.push(
        `${pkg}/.c8rc.json no longer excludes ${row}, which this gate declares structural. Removing it changes what the floor is measured over, which is a decision rather than a tidy-up`
      )

  return violations
}

function coveragePackages() {
  const dir = join(ROOT, 'packages')
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && existsSync(join(dir, e.name, '.c8rc.json')))
    .map((e) => `packages/${e.name}`)
    .sort()
}

function main() {
  const packages = coveragePackages()
  if (packages.length === 0) {
    console.error(
      'check-coverage-denominator: REFUSING, no package carries a .c8rc.json, so there is no denominator to hold. A run with nothing to judge is not a clean run'
    )
    process.exit(2)
  }

  const violations = []
  for (const pkg of packages) {
    const pkgDir = join(ROOT, pkg)
    const config = JSON.parse(readFileSync(join(pkgDir, '.c8rc.json'), 'utf8'))
    const exclude = config.exclude ?? []
    const { modules, dead } = deriveNoEmit(pkgDir)
    if (modules === 0) {
      console.error(
        `check-coverage-denominator: REFUSING, the program for ${pkg} holds no src module, so the derivation answered over nothing`
      )
      process.exit(2)
    }
    violations.push(...judge(pkg, dead, exclude))
    console.log(
      `${pkg}: ${modules} src module(s), ${dead.length} emitting no runtime statement and excluded by name, ${exclude.filter(hasGlob).length} structural pattern(s)`
    )
  }

  if (violations.length > 0) {
    for (const v of violations) console.error(`  - ${v}`)
    console.error(`check-coverage-denominator: FAIL (${violations.length})`)
    process.exit(1)
  }

  console.log(
    `check-coverage-denominator: the denominator is the compiler's answer over ${packages.length} package(s), held in both directions`
  )
}

function selfTest() {
  let cases = 0
  let failures = 0
  const check = (label, got, expected) => {
    cases += 1
    const ok = got === expected
    if (!ok) {
      failures += 1
      console.error(`  FAIL  ${label}: expected ${expected}, got ${got}`)
    } else console.log(`  ok    ${label}`)
  }

  const clean = [...STRUCTURAL, 'src/types/config.ts', 'src/sdk/contract.ts']
  const derived = ['src/sdk/contract.ts', 'src/types/config.ts']

  check('the clean shape passes', judge('p', derived, clean).length, 0)
  check(
    'a module that emits nothing and is not excluded is red',
    judge('p', [...derived, 'src/types/hooks.ts'], clean).length,
    1
  )
  check(
    'an excluded module that DOES emit code is red, which is the direction a count cannot see',
    judge('p', ['src/sdk/contract.ts'], clean).length,
    1
  )
  check(
    'both directions at once report both',
    judge('p', ['src/types/config.ts', 'src/types/hooks.ts'], clean).length,
    2
  )
  check(
    'an undeclared glob is red, because no derivation can judge a pattern',
    judge('p', derived, [...clean, 'src/health/**']).length,
    1
  )
  check(
    'a structural row that left is red',
    judge('p', derived, clean.filter((r) => r !== 'tests/**')).length,
    1
  )
  check(
    'every structural row is admitted and none of them is read as a module',
    judge('p', [], [...STRUCTURAL]).length,
    0
  )
  check('an empty exclude list reports every derived module', judge('p', derived, []).length, 6)

  check('`export {};` alone is an empty emit', emitIsEmpty('export {};\n'), true)
  check(
    'a sourcemap comment does not make an emit non-empty',
    emitIsEmpty('export {};\n//# sourceMappingURL=x.js.map'),
    true
  )
  check('nothing at all is an empty emit', emitIsEmpty(''), true)
  check('a const is a statement', emitIsEmpty('export const x = 1;\n'), false)
  check(
    'a surviving docblock is NOT read as a statement, which is the bug that moved one row',
    emitIsEmpty('/**\n * a comment\n */\nexport {};\n'),
    true
  )
  check('a bare import is a statement, since it runs another module', emitIsEmpty("import './x.js';\n"), false)
  check('a re-export is a statement', emitIsEmpty("export * from './x.js';\n"), false)

  // The last case is the REAL tree, because a self-test proves the predicate and only the subject
  // proves the gate. It asserts the shape of the answer rather than a number, so a wave that adds
  // a type-only module does not make this red.
  cases += 1
  const real = deriveNoEmit(join(ROOT, 'packages/sol'))
  if (real.modules > 400 && real.dead.length > 0 && real.dead.every((p) => p.startsWith('src/'))) {
    console.log(
      `  ok    the real derivation over packages/sol answers ${real.modules} module(s) with ${real.dead.length} emitting nothing`
    )
  } else {
    failures += 1
    console.error(
      `  FAIL  the real derivation over packages/sol: ${real.modules} module(s), ${real.dead.length} dead`
    )
  }

  console.log(
    `check-coverage-denominator self-test: ${cases - failures}/${cases} cases passed`
  )
  return failures === 0
}

if (import.meta.main) {
  if (process.argv.includes('--self-test')) process.exit(selfTest() ? 0 : 1)
  main()
}
