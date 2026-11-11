/**
 * CTR-05's scan: a seam that takes an extension body is spelt `RunExtension`, and only sol's mint
 * asserts an `ExtensionResult`.
 *
 * WHAT THE COMPILER ALREADY DOES, so that this gate's subject is not overstated. After CTR-05 the
 * published invoker takes `(run: ExtensionRun) => Promise<ExtensionResult<T>>`, so a seam field whose
 * body returns `Promise<T>` cannot be FILLED with `executeExtension`: neither direction of the
 * parameter comparison succeeds. That was compiled against the real package on 2026-11-11, TS2328
 * for the ledger's own spelling and TS2322 for the one that drops the parameter outright, with the
 * same fill compiling when the field is spelt `RunExtension`. This gate is for what the compiler
 * cannot reach, and CTR-05 is explicit that it carries less than an earlier reading claimed.
 *
 * THE TWO PREDICATES, exactly the two CTR-05 names, both decidable from source without knowing what
 * a body does.
 *   1. A HAND-WRITTEN CALLBACK SEAM. An object-type member whose annotation is a function type whose
 *      FIRST parameter is itself a function type, rather than a reference to `RunExtension`. The
 *      predicate is structural and not keyed on a member name, because CTR-05 says so in those
 *      words: a member called `runner` or `withDeadline` is the same defect as one called
 *      `runExtension`. What it catches is the declaration the compiler cannot judge, because a
 *      declaration on its own names no sol type and nothing is assigned to it yet.
 *   2. AN ASSERTION TO `ExtensionResult`. The brands are type-level `unique symbol`s with no runtime
 *      existence, so `({ value: 1 }) as ExtensionResult<number>` compiles, which step 0c of the
 *      audit observed on 2026-09-15 and which corrected an earlier revision that named only the
 *      DOUBLE cast. The subject is any assertion whose target names `ExtensionResult`, single or
 *      double, which is as wide as the residue.
 *
 * WHERE PREDICATE 2'S SUBJECT IS, and this is a narrowing of CTR-05's wording with a reason. The
 * block says "a type assertion anywhere outside sol's own source". In a repository holding one
 * package that subject is empty, and a rule with no subject is the shape this bundle is named after.
 * So the subject here is every `src/` module EXCEPT the one that mints, which is live today, means
 * exactly the same thing once satellites arrive, and additionally refuses a second mint growing
 * inside sol. The minting module is named below rather than discovered, so moving the mint is a
 * declaration a reviewer reads.
 *
 * WHAT NEITHER PREDICATE REACHES, and CTR-05 says it first: a body that keeps the precise
 * annotation, receives its run, ignores it, and completes with a run captured from an enclosing
 * invocation. It compiles, it names `RunExtension`, it carries no assertion, and the extension is
 * then cancelled by a different invocation's signal. There is no control against it and no mutant
 * for it. `fn: () => Promise<any>` is reached only in that `any` is already covered by
 * `no-explicit-any` over the files `00-foundation.md` section 5 measures.
 *
 * Run:   node scripts/check-seam-redeclaration.mjs
 * Suite: node scripts/check-seam-redeclaration.mjs --self-test
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import process from 'node:process'
import ts from 'typescript'

const ROOT = join(import.meta.dirname, '..')
const PACKAGES = 'packages'

/** The published type a seam must be spelt with. */
const SEAM_TYPE = 'RunExtension'

/** The branded result, and the module allowed to assert one. */
const RESULT_TYPE = 'ExtensionResult'
const MINT = 'packages/sol/src/sdk/execute_extension.ts'

const SKIP_DIRS = new Set(['node_modules', 'build', 'coverage', 'etc', 'stubs'])

/** Every `.ts` file under a directory, recursively, as paths relative to it. */
export function walk(dir, root = dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory() && (SKIP_DIRS.has(entry.name) || entry.name.startsWith('.'))) continue
    const full = join(dir, entry.name)
    if (entry.isDirectory()) walk(full, root, out)
    else if (entry.name.endsWith('.ts')) out.push(relative(root, full).split(sep).join('/'))
  }
  return out
}

const parse = (path, source) =>
  ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)

/** Whether a type node is, or resolves through parentheses to, a reference to `name`. */
const namesType = (type, name) => {
  if (type === undefined) return false
  if (ts.isParenthesizedTypeNode(type)) return namesType(type.type, name)
  if (ts.isTypeReferenceNode(type) && ts.isIdentifier(type.typeName)) return type.typeName.text === name
  return false
}

/** Whether a type node is a function type, through parentheses. */
const asFunctionType = (type) => {
  if (type === undefined) return undefined
  if (ts.isParenthesizedTypeNode(type)) return asFunctionType(type.type)
  return ts.isFunctionTypeNode(type) ? type : undefined
}

/** Whether a type mentions `name` anywhere inside it, which is how an assertion target is judged. */
const mentionsType = (type, name) => {
  let found = false
  const visit = (node) => {
    if (ts.isIdentifier(node) && node.text === name) found = true
    ts.forEachChild(node, visit)
  }
  visit(type)
  return found
}

/**
 * The two predicates over one source.
 *
 * Both read the parse tree. A grep would report this file's own docblock and the three source
 * docblocks that name the forbidden spellings in order to explain them, and the cheap repair a
 * reader reaches for is deleting the explanation.
 */
export function readSource(path, source) {
  const file = parse(path, source)
  const lineOf = (node) => file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1
  const seams = []
  const assertions = []

  const visit = (node) => {
    // Predicate 1: a member of an object type whose annotation is a function type taking a callback.
    if ((ts.isPropertySignature(node) || ts.isPropertyDeclaration(node)) && node.type !== undefined) {
      const fn = asFunctionType(node.type)
      if (fn !== undefined && fn.parameters.length > 0) {
        const first = asFunctionType(fn.parameters[0]?.type)
        if (first !== undefined && !namesType(node.type, SEAM_TYPE)) {
          const name =
            node.name !== undefined && (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name))
              ? node.name.text
              : '<computed>'
          seams.push({ member: name, line: lineOf(node) })
        }
      }
    }
    // Predicate 2: an assertion whose target type names the branded result.
    if (
      (ts.isAsExpression(node) || ts.isTypeAssertionExpression(node)) &&
      mentionsType(node.type, RESULT_TYPE)
    ) {
      assertions.push({ line: lineOf(node) })
    }
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(file, visit)
  return { seams, assertions }
}

/** Whether a walked path is production source of some package, which is this gate's whole subject. */
const isSubject = (rel) => /^packages\/[^/]+\/src\//.test(rel)

export function check(files, mint = MINT) {
  const violations = []
  let judged = 0
  let mintSeen = false

  for (const [rel, source] of files) {
    if (!isSubject(rel)) continue
    judged++
    const { seams, assertions } = readSource(rel, source)
    for (const seam of seams) {
      violations.push(
        `predicate 1  ${rel}:${seam.line}  the member \`${seam.member}\` is a hand-written function type taking a callback. A seam that takes an extension body is spelt \`${SEAM_TYPE}\`, so that sol's invoker can fill it and a narrower body cannot`
      )
    }
    if (rel === mint) {
      mintSeen = true
      continue
    }
    for (const assertion of assertions) {
      violations.push(
        `predicate 2  ${rel}:${assertion.line}  an assertion whose target names \`${RESULT_TYPE}\`. Only ${mint} may mint one, because the brand is a type-level symbol with nothing for a runtime check to look at`
      )
    }
  }

  if (!mintSeen) {
    violations.push(
      `predicate 2  ${mint} was not among the judged files, so the one module allowed to assert an \`${RESULT_TYPE}\` is not where this gate expects it and every other module is being judged against a mint that moved`
    )
  }

  return { violations, judged }
}

function main() {
  const base = join(ROOT, PACKAGES)
  if (!existsSync(base)) {
    console.error(`check-seam-redeclaration: ${PACKAGES}/ is not there, so there is nothing to judge`)
    process.exit(2)
  }
  const files = new Map(
    walk(base).map((rel) => [`${PACKAGES}/${rel}`, readFileSync(join(base, rel), 'utf8')])
  )
  const { violations, judged } = check(files)
  console.log(
    `${PACKAGES}: ${judged} production file(s) judged, seams held against \`${SEAM_TYPE}\`, ` +
      `\`${RESULT_TYPE}\` assertions allowed only in ${MINT}`
  )
  for (const line of violations) console.log(`VIOLACION  ${line}`)
  if (violations.length > 0) {
    console.log(`check-seam-redeclaration: ${violations.length} violation(s)`)
    process.exit(1)
  }
  console.log(
    "check-seam-redeclaration: every callback seam is spelt `RunExtension` and only sol's mint asserts a result"
  )
}

// ---------------------------------------------------------------------------------------------
// The suite.
// ---------------------------------------------------------------------------------------------

function selfTest() {
  let passed = 0
  let failed = 0
  const ok = (name, condition) => {
    if (condition) passed++
    else {
      failed++
      console.log(`FALLO  ${name}`)
    }
  }
  const fires = (result, rule) => result.violations.some((x) => x.startsWith(rule))
  const SRC = 'packages/sol/src/x.ts'
  /** Every run needs the mint present, or its absence arm fires over the case under test. */
  const withMint = (entries) => new Map([[MINT, 'const a = 1'], ...entries])
  const run = (entries) => check(withMint(entries))

  // --- predicate 1 ----------------------------------------------------------------------------
  const r = (src) => readSource(SRC, src)
  ok(
    'predicate 1: a hand-written callback seam is a hit',
    r('interface S { runExtension?: <T>(fn: () => Promise<T>) => Promise<T> }').seams.length === 1
  )
  ok(
    'predicate 1: the member NAME does not matter, which CTR-05 asks for in those words',
    r('interface S { withDeadline?: <T>(fn: () => Promise<T>) => Promise<T> }').seams.length === 1
  )
  ok(
    'predicate 1: a member spelt `RunExtension` is not a hit',
    r('interface S { runExtension?: RunExtension }').seams.length === 0
  )
  ok(
    'predicate 1: the same spelling in parentheses is not a hit either',
    r('interface S { runExtension?: (RunExtension) }').seams.length === 0
  )
  ok(
    'predicate 1: a function member whose first parameter is NOT a callback is not a hit',
    r('interface S { announce?: (message: string) => void }').seams.length === 0
  )
  ok(
    'predicate 1: a nullary function member is not a hit',
    r('interface S { getRedis?: () => Promise<unknown> }').seams.length === 0
  )
  ok(
    'predicate 1: a non-function member is not a hit',
    r('interface S { label?: string }').seams.length === 0
  )
  ok(
    'predicate 1: a class property carrying the shape is a hit too',
    r('class S { seam?: (fn: () => void) => void }').seams.length === 1
  )
  ok(
    'predicate 1: a METHOD signature is out of subject, because it is not a field anything fills',
    r('interface S { run<T>(fn: () => Promise<T>): Promise<T> }').seams.length === 0
  )
  ok(
    'predicate 1: the forbidden spelling in a comment is invisible',
    r('// runExtension?: <T>(fn: () => Promise<T>) => Promise<T>\ninterface S { a?: string }').seams
      .length === 0
  )
  ok('predicate 1: the member name comes back', r('interface S { seam?: (fn: () => void) => void }').seams[0]?.member === 'seam')
  ok('predicate 1: it fires through check()', fires(run([[SRC, 'interface S { seam?: (fn: () => void) => void }']]), 'predicate 1'))

  // --- predicate 2 ----------------------------------------------------------------------------
  ok(
    'predicate 2: a single assertion to the result is a hit, which the audit corrected the mutant to',
    r('const x = ({ value: 1 }) as ExtensionResult<number>').assertions.length === 1
  )
  ok(
    'predicate 2: the double cast is the same hit',
    r('const x = undefined as unknown as ExtensionResult<number>').assertions.length === 1
  )
  ok(
    'predicate 2: an angle-bracket assertion is a hit',
    r('const x = <ExtensionResult<number>>y').assertions.length === 1
  )
  ok(
    'predicate 2: an assertion to something else is not a hit',
    r('const x = y as ExtensionRun').assertions.length === 0
  )
  ok(
    'predicate 2: a mention that is not an assertion is not a hit',
    r('function f(): ExtensionResult<number> { return g() }').assertions.length === 0
  )
  ok(
    'predicate 2: the MINT may assert, which is the one exemption',
    !fires(check(new Map([[MINT, 'const x = r as ExtensionResult<number>']])), 'predicate 2')
  )
  ok(
    'predicate 2: any other module may not',
    fires(run([[SRC, 'const x = r as ExtensionResult<number>']]), 'predicate 2')
  )
  ok(
    'predicate 2: THE MINT GOING MISSING is a violation and not a pass',
    fires(check(new Map([[SRC, 'const a = 1']])), 'predicate 2')
  )
  ok(
    'predicate 2: a test file is out of subject',
    !fires(
      check(new Map([[MINT, 'const a = 1'], ['packages/sol/tests/x.spec.ts', 'const x = y as ExtensionResult<number>']])),
      'predicate 2'
    )
  )

  // --- the walk -------------------------------------------------------------------------------
  ok('walk: build output is never entered', SKIP_DIRS.has('build'))
  ok('isSubject: a package src file is subject', isSubject('packages/sol/src/a.ts'))
  ok('isSubject: tests are not', !isSubject('packages/sol/tests/a.spec.ts'))

  // --- the real tree, which is the case that finds things ---------------------------------------
  const base = join(ROOT, PACKAGES)
  if (existsSync(base)) {
    const files = new Map(
      walk(base).map((rel) => [`${PACKAGES}/${rel}`, readFileSync(join(base, rel), 'utf8')])
    )
    const real = check(files)
    ok('the real tree: it judges more than one production file', real.judged > 1)
    ok('the real tree: the mint is where this gate expects it', files.has(MINT))
    ok(
      `the real tree: clean (${real.violations.join(' | ') || 'no violations'})`,
      real.violations.length === 0
    )
  }

  console.log(
    `check-seam-redeclaration --self-test: ${passed + failed} case(s), ${passed} passed, ${failed} failed`
  )
  return failed === 0
}

// Guarded: importing this module must not run a scan. Node 24.2.0 is where `import.meta.main`
// begins to exist; below it the global is `undefined` and the script would exit 0 having examined
// nothing, which is how 33 guards here were silent no-ops.
if (import.meta.main === undefined) {
  console.error(
    `this script needs Node >= 24.2.0, where import.meta.main exists. This is ${process.version}.`
  )
  process.exit(2)
}
if (import.meta.main) {
  if (process.argv.includes('--self-test')) process.exit(selfTest() ? 0 : 1)
  else main()
}
