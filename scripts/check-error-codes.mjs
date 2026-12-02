/**
 * CTR-07's scan: every code sol raises is a member of one closed array, and the array has no member
 * nobody raises.
 *
 * IT IS A BOUNDARY HERE AND NOT THE COUNT RATCHET CTR-07 PREDICTED, which is a divergence in the
 * invariant's favour and is worth stating before the rules. That block describes this scan as
 * "counts string literals matching the code shape that are not imports from the array" and calls it
 * "honestly weak on its own, in the way `06-isolation.md`'s ISO-03 is weak: it is a ratchet on a
 * count rather than a boundary, and it fails on an unrecorded increase rather than on the defect
 * itself". Measured on 2026-11-11, the tree admits something stronger: every code declaration is a
 * member of the array, and the only code-shaped literals outside it are the ones sol CATCHES rather
 * than raises, which `FOREIGN_CODES` holds out by name. So the floor is zero rather than a count of
 * declarations, and a stray literal is a violation naming the file rather than a number that went
 * up. The count is still printed, because the day a satellite carries in with retyped literals the
 * first thing a reader will want is how many.
 *
 * THE SENTENCE ABOVE USED TO CARRY TWO EXACT NUMBERS AND BOTH WENT STALE, which is worth the
 * correction rather than a re-count. It read "exactly 39 code declarations and exactly four stray
 * literals" and on 2026-12-02 the tree held 41 declarations and zero stray literals, because every
 * invariant that lands an exception adds a member and the four strays were resolved into
 * `FOREIGN_CODES`. Nothing was wrong with the gate: rule 1 and rule 2 held both directions
 * throughout, which is exactly why the numbers could drift unnoticed. They are gone and the
 * mechanism is named instead.
 *
 * WHAT THE FOUR RULES ARE.
 *   1. EVERY DECLARED CODE IS A MEMBER. A `code` property initialised with a code-shaped literal,
 *      static or instance, must name a member of `SOL_ERROR_CODES`. This is the half CTR-07 assigns
 *      to the compiler through `static readonly code: SolErrorCode`, which this wave did NOT take:
 *      29 of the 37 declaring modules are carry landing rows, so the one-token edit would owe 28
 *      `wave-edits.json` declarations carrying one sentence 28 times. The annotation is additive and
 *      costs no golden to add later, since `satisfies` preserves the literal type, and until then
 *      this rule is what holds the direction.
 *   2. EVERY MEMBER IS DECLARED, which the annotation could never have held and which is the reason
 *      this gate is worth more than the compiler half alone. An array member no class raises is a
 *      published promise about a failure that cannot happen, and deleting a class without its code
 *      leaves exactly that.
 *   3. NO CODE-SHAPED LITERAL OUTSIDE ITS OWN MODULE. The vocabulary is importable, so a comparison
 *      or a payload elsewhere has no reason to spell it. A module may repeat a code it declares
 *      itself, which is what `dependency_unavailable_exception.ts` does when it passes the code to
 *      its own `super`, and that is allowed rather than special-cased by line number.
 *   4. THE FOREIGN CODES ARE HELD BOTH WAYS. Three codes sol names belong to Lucid, and sol only
 *      ever CATCHES them. They must not be members, because publishing another package's code as
 *      sol's own is a promise about somebody else's failure that would go stale silently the day it
 *      is renamed. Declared below with the reason, and a declaration that stops matching anything is
 *      as red as a missing one, so the list only shrinks.
 *
 * THE SUBJECT IS `src/` UNDER EVERY PACKAGE, and tests are out of it on purpose: a case asserting
 * that a thrown failure carries a given code has to write the code, and that assertion is what makes
 * rule 1 worth anything. The design documents quote codes throughout for the same reason
 * `check-closed-record-keys.mjs` excludes them.
 *
 * EVERYTHING IS READ OFF THE PARSE TREE. This file's own docblock names three forbidden codes and the
 * two source modules that catch them explain them in prose, so a grep would report every explanation
 * and the cheap repair a reader reaches for is deleting the explanation. That lesson is
 * `check-departed-relations.mjs`'s, learned on 2026-11-06.
 *
 * WHAT IT CANNOT DO. It cannot see a code assembled at runtime, and it does not claim to. It also
 * cannot tell whether the code a class carries is the RIGHT code for that failure, which is a
 * judgement no scan makes.
 *
 * Run:   node scripts/check-error-codes.mjs
 * Suite: node scripts/check-error-codes.mjs --self-test
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import process from 'node:process'
import ts from 'typescript'

const ROOT = join(import.meta.dirname, '..')
const PACKAGES = 'packages'

/** Where the array lives. Rules 1, 2 and 3 all derive their subject from it rather than listing one. */
const VOCABULARY = 'packages/sol/src/exceptions/error_codes.ts'

/** The shape of a code, which is what makes a stray literal findable at all. */
const SHAPE = /^E_[A-Z][A-Z0-9_]*$/

/**
 * The fewest members `SOL_ERROR_CODES` can hold before this gate's own self-test stops believing it
 * read the array at all.
 *
 * IT IS A FLOOR AND DELIBERATELY NOT THE COUNT. The real-tree case used to assert the exact number
 * and was red at `f64dc91` over a count that had moved twice, because every invariant that lands an
 * exception adds a member and nothing in the per-item cadence runs a guard's `--self-test`. The
 * failure this case exists to catch is `readCodes` silently stopping to match, which yields nothing,
 * so a generous floor catches it and an equality only generates work. Rule 2 holds the other
 * direction by requiring every member to be raised by a class, which is what keeps the list from
 * growing with members nothing uses.
 */
const VOCABULARY_FLOOR = 30

/**
 * Codes sol names and does not raise, each with the reason there is nothing for the array to say.
 *
 * All three are Lucid's. Sol compares against them so that a lock contention does not quarantine a
 * healthy tenant and so that a vanished connection is classified as an outage rather than a bug.
 * Held in both directions by rule 4, so this list only shrinks.
 */
const FOREIGN_CODES = {
  E_UNABLE_ACQUIRE_LOCK:
    "Lucid's migration lock code. `lifecycle/tenant_healer.ts` treats it as benign contention, because the lock is what stops concurrent migrations corrupting the ledger, so a tenant that merely lost a race must not be quarantined",
  E_UNABLE_RELEASE_LOCK:
    "Lucid's, and the other half of the same comparison in `lifecycle/tenant_healer.ts`",
  E_UNMANAGED_DB_CONNECTION:
    "Lucid raises it when a connection name is not registered, which is what surfaces when a tenant's `connect()` failed or never ran. `observability/dependency_outage.ts` lists it among the signatures that mean the connection is gone, and its own docblock says Lucid tags it with a 500 even though it is infrastructure",
}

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

/**
 * The members of `SOL_ERROR_CODES`, read out of the array.
 *
 * Returns undefined when the array is not readable, which `main` turns into a refusal: a gate whose
 * vocabulary has moved must say so rather than report every code as a stray.
 */
export function readCodes(source) {
  const file = parse(VOCABULARY, source)
  let found
  const visit = (node) => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === 'SOL_ERROR_CODES'
    ) {
      let init = node.initializer
      if (init && ts.isAsExpression(init)) init = init.expression
      if (init && ts.isArrayLiteralExpression(init)) {
        const members = init.elements.filter(ts.isStringLiteral).map((x) => x.text)
        if (members.length === init.elements.length && members.length > 0) found = members
      }
      return
    }
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(file, visit)
  return found
}

/**
 * Every code-shaped literal in one source, split into the ones that DECLARE a code and the rest.
 *
 * A declaration is a `code` property initialised with the literal, static or instance both, because
 * `audit/worm_ledger_writer.ts` declares two of them on instances and a reader that looked only for
 * `static` would have reported both as strays and left two real codes out of the array.
 */
export function readSource(path, source) {
  const file = parse(path, source)
  const lineOf = (node) => file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1
  const declared = []
  const strays = []
  const visit = (node) => {
    if (ts.isStringLiteral(node) && SHAPE.test(node.text)) {
      const parent = node.parent
      const isCode =
        parent !== undefined &&
        ts.isPropertyDeclaration(parent) &&
        parent.name !== undefined &&
        ts.isIdentifier(parent.name) &&
        parent.name.text === 'code' &&
        parent.initializer === node
      ;(isCode ? declared : strays).push({ code: node.text, line: lineOf(node) })
    }
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(file, visit)
  return { declared, strays }
}

/** Whether a walked path is production source of some package, which is this gate's whole subject. */
const isSubject = (rel) => /^packages\/[^/]+\/src\//.test(rel)

/** The four rules over a map of path to source. */
export function check(files, codes, foreign = FOREIGN_CODES) {
  const violations = []
  const members = new Set(codes)
  const declaredBy = new Map()
  const foreignSeen = new Set()
  let strayCount = 0
  let judged = 0

  for (const [rel, source] of files) {
    if (!isSubject(rel)) continue
    // The vocabulary module IS where the codes are spelt, so every member is a literal in it and
    // rule 3 would report all 39 on the commit that creates them. Skipped entirely rather than
    // filtered, because it declares no `code` property either: it is the array and nothing else.
    if (rel === VOCABULARY) continue
    judged++
    const { declared, strays } = readSource(rel, source)
    const ownCodes = new Set(declared.map((d) => d.code))

    for (const d of declared) {
      if (Object.hasOwn(foreign, d.code)) {
        foreignSeen.add(d.code)
        violations.push(
          `rule 4  ${rel}:${d.line}  \`${d.code}\` is declared as a code sol RAISES and it is in FOREIGN_CODES as a code sol only catches. One of the two is wrong`
        )
        continue
      }
      if (!members.has(d.code)) {
        violations.push(
          `rule 1  ${rel}:${d.line}  the class declares \`${d.code}\`, which is not a member of SOL_ERROR_CODES. Add it to ${VOCABULARY}, in alphabetical order`
        )
        continue
      }
      if (!declaredBy.has(d.code)) declaredBy.set(d.code, [])
      declaredBy.get(d.code).push(`${rel}:${d.line}`)
    }

    for (const s of strays) {
      if (Object.hasOwn(foreign, s.code)) {
        foreignSeen.add(s.code)
        continue
      }
      if (ownCodes.has(s.code)) continue
      strayCount++
      violations.push(
        `rule 3  ${rel}:${s.line}  the literal \`${s.code}\` is spelt here and declared somewhere else. Import it from ${VOCABULARY} instead, which is the whole reason that module imports nothing`
      )
    }
  }

  for (const code of codes) {
    if (!declaredBy.has(code)) {
      violations.push(
        `rule 2  ${VOCABULARY}  \`${code}\` is a member that no class declares, so the array promises a failure sol cannot raise`
      )
    }
  }

  for (const code of Object.keys(foreign)) {
    if (members.has(code)) {
      violations.push(
        `rule 4  ${VOCABULARY}  \`${code}\` is declared in FOREIGN_CODES as another package's code and is also a member, so sol publishes a promise about somebody else's failure`
      )
    }
    if (!foreignSeen.has(code)) {
      violations.push(
        `rule 4  \`${code}\` is declared in FOREIGN_CODES and nothing under ${PACKAGES}/*/src names it any more, so the declaration answers for nothing and must go`
      )
    }
  }

  return { violations, judged, declared: declaredBy.size, strays: strayCount }
}

function main() {
  const base = join(ROOT, PACKAGES)
  if (!existsSync(base)) {
    console.error(`check-error-codes: ${PACKAGES}/ is not there, so there is nothing to judge`)
    process.exit(2)
  }
  const files = new Map(
    walk(base).map((rel) => [`${PACKAGES}/${rel}`, readFileSync(join(base, rel), 'utf8')])
  )
  const vocabulary = files.get(VOCABULARY)
  const codes = vocabulary === undefined ? undefined : readCodes(vocabulary)
  if (codes === undefined) {
    console.error(
      `check-error-codes: refusing, SOL_ERROR_CODES could not be read from ${VOCABULARY}. ` +
        'Reporting every code in the tree as a stray would be worse than saying so.'
    )
    process.exit(2)
  }
  const result = check(files, codes)
  console.log(
    `${PACKAGES}: ${result.judged} production file(s) judged, ${codes.length} code(s) in the array, ` +
      `${result.declared} declared by a class, ${result.strays} stray literal(s), ` +
      `${Object.keys(FOREIGN_CODES).length} foreign code(s) held out`
  )
  for (const line of result.violations) console.log(`VIOLACION  ${line}`)
  if (result.violations.length > 0) {
    console.log(`check-error-codes: ${result.violations.length} violation(s)`)
    process.exit(1)
  }
  console.log(
    'check-error-codes: every code sol raises is in the array and every member is raised by a class'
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
  const vocab = (codes) =>
    `export const SOL_ERROR_CODES = [${codes.map((c) => `'${c}'`).join(', ')}] as const`

  /** A world whose vocabulary and declarations agree, with no foreign codes in play. */
  const world = (entries, codes = ['E_ONE'], foreign = {}) =>
    check(
      new Map([[VOCABULARY, vocab(codes)], ...entries]),
      codes,
      foreign
    )

  // --- readCodes ------------------------------------------------------------------------------
  ok('readCodes: the members come off the array', readCodes(vocab(['E_A', 'E_B']))?.length === 2)
  ok('readCodes: a renamed array is unreadable rather than guessed', readCodes("export const X = ['E_A'] as const") === undefined)
  ok('readCodes: an array with a computed member is not read', readCodes('export const SOL_ERROR_CODES = [X] as const') === undefined)
  ok('readCodes: an empty array is not a vocabulary', readCodes('export const SOL_ERROR_CODES = [] as const') === undefined)

  // --- readSource -----------------------------------------------------------------------------
  const r = (src) => readSource(SRC, src)
  ok(
    'readSource: a STATIC code property is a declaration',
    r("class X { static readonly code = 'E_ONE' }").declared[0]?.code === 'E_ONE'
  )
  ok(
    'readSource: an INSTANCE code property is one too, which the WORM errors need',
    r("class X { readonly code = 'E_ONE' }").declared[0]?.code === 'E_ONE'
  )
  ok(
    'readSource: a code-shaped literal elsewhere is a stray',
    r("const x = 'E_ONE'").strays[0]?.code === 'E_ONE'
  )
  ok(
    'readSource: a literal in a COMPARISON is a stray',
    r("if (e.code === 'E_ONE') {}").strays[0]?.code === 'E_ONE'
  )
  ok(
    'readSource: an object property named code is a stray and not a declaration',
    r("throw new X({ code: 'E_ONE' })").strays.length === 1
  )
  ok(
    'readSource: a code in a COMMENT is invisible',
    r("// the code is 'E_ONE'\nconst a = 1").strays.length === 0 &&
      r("// the code is 'E_ONE'\nconst a = 1").declared.length === 0
  )
  ok(
    'readSource: a non-code-shaped literal is neither',
    r("class X { static readonly code = 'tenant_not_found' }").declared.length === 0
  )
  ok('readSource: a lowercase e_ prefix is not the shape', r("const x = 'e_one'").strays.length === 0)
  ok(
    'readSource: a code property whose literal is not its initializer is a stray',
    r("class X { static readonly code = pick('E_ONE') }").strays.length === 1
  )
  ok('readSource: the line number comes back', r("\n\nconst x = 'E_ONE'").strays[0]?.line === 3)

  // --- the coherent world ----------------------------------------------------------------------
  ok(
    'null mutant: one class declaring the one member is clean',
    world([[SRC, "class X { static readonly code = 'E_ONE' }"]]).violations.length === 0
  )

  // --- rule 1 ---------------------------------------------------------------------------------
  ok(
    'rule 1: a class declaring a code the array lacks fires',
    fires(world([[SRC, "class X { static readonly code = 'E_TWO' }"]]), 'rule 1')
  )
  ok(
    'rule 1: a test file is not subject',
    !fires(
      world([
        [SRC, "class X { static readonly code = 'E_ONE' }"],
        ['packages/sol/tests/x.spec.ts', "assert.equal(e.code, 'E_NOPE')"],
      ]),
      'rule 1'
    )
  )

  // --- rule 2 ---------------------------------------------------------------------------------
  ok(
    'rule 2: THE REVERSE ARM FIRES for a member no class declares',
    fires(world([[SRC, 'const a = 1']]), 'rule 2')
  )
  ok(
    'rule 2: two members and one declaration fires once',
    world([[SRC, "class X { static readonly code = 'E_ONE' }"]], ['E_ONE', 'E_TWO']).violations.filter(
      (v) => v.startsWith('rule 2')
    ).length === 1
  )

  // --- rule 3 ---------------------------------------------------------------------------------
  ok(
    'rule 3: a stray in another module fires',
    fires(
      world([
        [SRC, "class X { static readonly code = 'E_ONE' }"],
        ['packages/sol/src/other.ts', "if (e.code === 'E_ONE') {}"],
      ]),
      'rule 3'
    )
  )
  ok(
    'rule 3: a module may repeat a code it declares ITSELF, which is the super() case',
    !fires(
      world([
        [SRC, "class X { static readonly code = 'E_ONE'\n  constructor() { super({ code: 'E_ONE' }) } }"],
      ]),
      'rule 3'
    )
  )
  ok(
    'rule 3: the vocabulary module itself is never a stray',
    world([[SRC, "class X { static readonly code = 'E_ONE' }"]]).violations.length === 0
  )

  // --- rule 4 ---------------------------------------------------------------------------------
  const FOREIGN = { E_FOREIGN: 'because another package raises it' }
  ok(
    'rule 4: a foreign code compared against is NOT a stray',
    !fires(
      world(
        [
          [SRC, "class X { static readonly code = 'E_ONE' }"],
          ['packages/sol/src/other.ts', "if (e.code === 'E_FOREIGN') {}"],
        ],
        ['E_ONE'],
        FOREIGN
      ),
      'rule 3'
    )
  )
  ok(
    'rule 4: a foreign code that is ALSO a member fires',
    fires(
      world(
        [
          [SRC, "class X { static readonly code = 'E_ONE' }"],
          ['packages/sol/src/other.ts', "if (e.code === 'E_FOREIGN') {}"],
        ],
        ['E_ONE', 'E_FOREIGN'],
        FOREIGN
      ),
      'rule 4'
    )
  )
  ok(
    'rule 4: a foreign code a CLASS declares fires, because sol would then raise it',
    fires(
      world(
        [[SRC, "class X { static readonly code = 'E_FOREIGN' }\nclass Y { static readonly code = 'E_ONE' }"]],
        ['E_ONE'],
        FOREIGN
      ),
      'rule 4'
    )
  )
  ok(
    'rule 4: THE REVERSE ARM FIRES when a declared foreign code is named nowhere',
    fires(
      world([[SRC, "class X { static readonly code = 'E_ONE' }"]], ['E_ONE'], FOREIGN),
      'rule 4'
    )
  )

  // --- the walk -------------------------------------------------------------------------------
  ok('walk: build output is never entered', SKIP_DIRS.has('build'))
  ok('walk: the emitted goldens are never entered', SKIP_DIRS.has('etc'))
  ok('isSubject: a package src file is subject', isSubject('packages/sol/src/a.ts'))
  ok(
    'isSubject: tests and the package root are not',
    !isSubject('packages/sol/tests/a.spec.ts') && !isSubject('packages/sol/configure.ts')
  )

  // --- the real tree, which is the case that finds things ---------------------------------------
  const base = join(ROOT, PACKAGES)
  if (existsSync(base)) {
    const files = new Map(
      walk(base).map((rel) => [`${PACKAGES}/${rel}`, readFileSync(join(base, rel), 'utf8')])
    )
    const real = readCodes(files.get(VOCABULARY) ?? '')
    ok('the real tree: the array is readable where this gate expects it', real !== undefined)
    // A FLOOR AND NOT AN EQUALITY, AND THE EQUALITY IS WHAT BROKE. This case read
    // `real?.length === 39` and was RED at `f64dc91` over an array of 41, having drifted twice
    // without anybody noticing, because nothing in the per-item cadence runs a guard's own
    // `--self-test`. The number was never the property: what this case protects is that `readCodes`
    // still matches the array at all, so a reader that silently stopped would yield nothing and
    // leave rules 1 and 2 green over an empty vocabulary. An equality over a list that legitimately
    // grows with every exception sol declares is a line each invariant has to move for no
    // protection, and the other direction is already held by rule 2, which requires every MEMBER to
    // be raised by a class and so refuses a member nothing uses. Floor plus rule 2 is the
    // both-directions pair this repository asks for; the equality was the fragile half of it.
    ok(
      `the real tree: it carries at least ${VOCABULARY_FLOOR} codes, so the reader still matches`,
      (real?.length ?? 0) >= VOCABULARY_FLOOR
    )
    ok(
      'the real tree: the array is alphabetical, so a new member has one correct position',
      JSON.stringify(real) === JSON.stringify([...(real ?? [])].sort())
    )
    ok(
      'the real tree: the three Lucid codes are held OUT of the array',
      Object.keys(FOREIGN_CODES).every((c) => !(real ?? []).includes(c))
    )
    const result = check(files, real ?? [])
    ok('the real tree: it judges more than one production file', result.judged > 1)
    ok('the real tree: every member is declared by a class', result.declared === (real ?? []).length)
    ok(
      `the real tree: clean (${result.violations.join(' | ') || 'no violations'})`,
      result.violations.length === 0
    )
  }

  console.log(
    `check-error-codes --self-test: ${passed + failed} case(s), ${passed} passed, ${failed} failed`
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
