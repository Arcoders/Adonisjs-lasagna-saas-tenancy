#!/usr/bin/env node
// check-ai-conformance-mints-problems: a conformance problem comes from a production admission.
//
// K1 (D12-I1) of `design/ai-rebuild/12-conformance-and-guards.md`: "Every problem a conformance
// helper reports is minted by a production admission or by a named escape hatch, and the helper
// admits against the deployment's own bounds."
//
// ## WHAT THE COMPILER ALREADY DOES, so this scan does not claim it
//
// `SeamProblem` is the instance type of a class `testing/seam_problem.ts` does not export, carrying
// a `#private` field. A private field is NOMINAL in TypeScript, so a hand-written string is not
// assignable to a `SeamProblem[]` accumulator and no object literal has a spelling for it. That
// half needs no scan, and it is the whole of K1's inexpressibility claim: a second copy of an
// admission rule cannot reach the output whatever its function is called.
//
// WHAT THE FIRST DRAFT OF THIS COMMENT CLAIMED AND THE COMPILER REFUTED: that
// `{ label, message } as SeamProblem` "does not even compile, because a cast needs sufficient
// overlap and a private field has none". It compiles. Planted inside `conformance.ts` and watched:
// `tsc --noEmit` over the package is clean, because `as` asks only for sufficient overlap and the
// two public members supply it. So this carrier has the same single hole every brand in this
// package has, and rule 3 below is load-bearing rather than belt-and-braces.
//
// ## WHY THE SCAN EXISTS AT ALL, and the first draft is why
//
// K1's negative half was a REGEX OVER FUNCTION NAMES forbidding `conformance.ts` to declare a local
// matching `(check|admit)[A-Za-z]*(Shape|Return|Page|Prepared)`, and the adversarial review
// defeated it three ways in one line each: rename the function, write it as a `const`-arrow the
// `^function` anchor does not match, or inline its body into the caller. Section 4 of that document
// records it as one of four mechanisms enforced by a NAME, all four deleted rather than reworded.
// What a scan can still hold is the two things no type reaches.
//
// ## THE THREE RULES
//
//   1. THE SEAM SET IS DERIVED AND EVERY SEAM IS ACCOUNTED FOR. Every `*_CONTRACT_VERSION` export
//      under `packages/ai/src/config` is a host seam this package versions, and
//      `packages/ai/conformance-seams.json` says what the harness does about each one. A covered
//      row needs its conformance function, its behavioural function, and an IMPORT of every
//      production entry point it names: deleting
//      `import { paginateDocument }` is then a red check rather than a harness that has gone back
//      to judging by a copy of its own. A deferred row needs a ticket and must have NO conformance
//      function, so a seam cannot be declared uncovered while a suite quietly judges it. Held in
//      both directions, so a seam with no row and a row with no export are both findings.
//   2. THE HARNESS-ONLY MINTS ARE A PINNED LIST, per function. `harnessProblem(` is the escape
//      hatch, and the population it exists for is real but small; what the list refuses is a NEW
//      paraphrase appearing beside a production rule. PER FUNCTION and not a total, because D4
//      measured that a counter is not a locator.
//   3. NOTHING FORGES A `SeamProblem`. `as SeamProblem` and `as unknown as SeamProblem` appear
//      nowhere, including the tests, and the minting class is not exported. Watched catching the
//      plant the comment above describes. The export half is the second door: with the class
//      exported a `new` is available everywhere and the cast rule would be judging the wrong
//      spelling, so both are held.
//
// ## WHAT THIS CANNOT DO, in those words
//
// **It cannot tell whether a production rule is STRONG ENOUGH.** K1 says this in its own residues:
// the carrier makes divergence inexpressible and not inadequacy, so `admitParserReturn`'s rule
// being weak means both halves are weak in the same way. Nothing here notices that.
//
// **And it cannot see a checker that calls the right entry point and ignores the answer.** The
// import is the thing a scan can read; that the outcome is folded rather than discarded is K2's
// compile error at `foldOutcome`, which is a different mechanism in a different place.
//
// Pure auditors exported for the self-test and the mutant corpus.

import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import ts from 'typescript'

import { trackedFiles } from './lib/tracked-files.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** The harness, which is the one module rules 1 and 2 judge. */
export const HARNESS = 'packages/ai/src/testing/conformance.ts'

/** The module that owns the carrier and the only mints. */
export const CARRIER = 'packages/ai/src/testing/seam_problem.ts'

/**
 * Where the derivation looks for a seam's contract version.
 *
 * `packages/ai/src` AND NOT `packages/ai/src/config`, which is the correction a plant forced. The
 * first version scanned the config directory, because that is where the five host seams declare
 * theirs, and the PROVIDER seam declares `AI_CONTRACT_VERSION` in `src/runtime/contract_version.ts`.
 * So the one seam whose location this rail actually files, `conformance.ts:44`, was the one seam
 * the derived rule could not see, and the plant that puts the harness's paraphrase of the
 * streaming gate back where `admitAIProvider` is called passed the whole scan.
 */
export const SRC_DIR = 'packages/ai/src'

/** The data file rule 1 reads. Named, because its three deferred rows are the point of it. */
export const SEAMS_FILE = 'packages/ai/conformance-seams.json'

/**
 * Floors, so a three-row fixture cannot retire a rule it is testing.
 *
 * MEASURED AT THE COMMIT THAT LANDS THIS: seven `*_CONTRACT_VERSION` exports, four of them
 * covered and three deferred, and 25 harness mints over thirteen functions.
 */
export const FLOORS = Object.freeze({ seams: 5, covered: 3, deferred: 1, mints: 12 })

/** Every `*_CONTRACT_VERSION` a module under `src/config` exports, with its module. */
export function declaredSeams(files) {
  const seams = []
  for (const file of files) {
    const path = file.path.replace(/\\/g, '/')
    if (!path.startsWith(`${SRC_DIR}/`) || !path.endsWith('.ts')) continue
    const source = ts.createSourceFile(path, file.source, ts.ScriptTarget.Latest, true)
    source.forEachChild((node) => {
      if (!ts.isVariableStatement(node)) return
      const exported = node.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword) === true
      if (!exported) return
      for (const declaration of node.declarationList.declarations) {
        const name = ts.isIdentifier(declaration.name) ? declaration.name.text : ''
        if (/^[A-Z0-9_]+_CONTRACT_VERSION$/.test(name)) seams.push({ name, module: path })
      }
    })
  }
  return seams
}

/** Every name the harness imports, from anywhere. The set rule 1's `entries` are held against. */
export function importedNames(source) {
  const file = ts.createSourceFile(HARNESS, source, ts.ScriptTarget.Latest, true)
  const names = new Set()
  file.forEachChild((node) => {
    if (!ts.isImportDeclaration(node)) return
    const bindings = node.importClause?.namedBindings
    if (bindings === undefined || !ts.isNamedImports(bindings)) return
    for (const element of bindings.elements) names.add(element.name.text)
  })
  return names
}

/**
 * Every identifier the harness CALLS. The half rule 1 was missing.
 *
 * An import is a declared edge and a call is a use, and the plant that separated them is the one
 * this rule exists for: putting the harness's paraphrase of the streaming gate back where
 * `admitAIProvider(provider)` is called leaves the import standing, leaves the per-function mint
 * COUNT unchanged, because a paraphrase replaces an admission one for one, and leaves every rule
 * green. `feedback_verify_symbol_is_used_not_just_present` is the house name for this: a grep that
 * finds the symbol proves it EXISTS, not that it is used.
 */
export function calledNames(source) {
  const file = ts.createSourceFile(HARNESS, source, ts.ScriptTarget.Latest, true)
  const called = new Set()
  const visit = (node) => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      called.add(node.expression.text)
    }
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(file, visit)
  return called
}

/** Every top-level function the harness declares. */
export function declaredFunctions(source) {
  const file = ts.createSourceFile(HARNESS, source, ts.ScriptTarget.Latest, true)
  const names = new Set()
  file.forEachChild((node) => {
    if (ts.isFunctionDeclaration(node) && node.name !== undefined) names.add(node.name.text)
  })
  return names
}

/**
 * How many `harnessProblem(` calls each top-level function of the harness makes.
 *
 * Read from the AST and attributed to the ENCLOSING declaration, so reflowing a call across lines
 * or renaming its argument changes nothing, and moving one into another checker is a finding at
 * both ends.
 */
export function mintsByFunction(source) {
  const file = ts.createSourceFile(HARNESS, source, ts.ScriptTarget.Latest, true)
  const counts = {}
  const walk = (node, enclosing) => {
    const here =
      ts.isFunctionDeclaration(node) && node.name !== undefined ? node.name.text : enclosing
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'harnessProblem'
    ) {
      const key = here ?? '(top level)'
      counts[key] = (counts[key] ?? 0) + 1
    }
    ts.forEachChild(node, (child) => walk(child, here))
  }
  ts.forEachChild(file, (child) => walk(child, undefined))
  return counts
}

/** Rule 1: the derived seam set and the data file agree, and a covered row is really covered. */
export function checkSeamsAreAccountedFor(input) {
  const { files, seams, harness } = input
  const problems = []
  const declared = declaredSeams(files)
  const rows = new Map((seams.seams ?? []).map((row) => [row.contractVersion, row]))

  for (const seam of declared) {
    const row = rows.get(seam.name)
    if (row === undefined) {
      problems.push(
        `${SEAMS_FILE}: \`${seam.name}\` is exported by ${seam.module} and no row says what the ` +
          'conformance harness does about it. A seam this package versions is a seam a host can ' +
          'implement, so it is covered or it is a deferral naming a ticket, and never absent.'
      )
      continue
    }
    if (row.module !== seam.module) {
      problems.push(
        `${SEAMS_FILE}: \`${seam.name}\`'s row names ${row.module} and the export is in ` +
          `${seam.module}. The declaration moved and the row did not.`
      )
    }
  }
  const names = new Set(declared.map((seam) => seam.name))
  for (const name of rows.keys()) {
    if (!names.has(name)) {
      problems.push(
        `${SEAMS_FILE}: the row for \`${name}\` names no \`*_CONTRACT_VERSION\` export under ` +
          `${SRC_DIR}. Either the seam is gone and the row goes with it, or the derivation ` +
          'stopped seeing it, which would make every other row read as covered over nothing.'
      )
    }
  }

  if (harness === undefined) {
    problems.push(`${HARNESS} is not in the scanned set, so rule 1 would judge no checker at all.`)
    return problems
  }
  const functions = declaredFunctions(harness)
  const imported = importedNames(harness)
  const called = calledNames(harness)

  for (const row of rows.values()) {
    if (typeof row.deferred === 'string') {
      if (row.deferred.trim().length < 40) {
        problems.push(
          `${SEAMS_FILE}: \`${row.contractVersion}\` is deferred with no reason worth reading. A ` +
            'deferral is loud or it is an allowlist.'
        )
      }
      if (typeof row.conformance === 'string' && functions.has(row.conformance)) {
        problems.push(
          `${SEAMS_FILE}: \`${row.contractVersion}\` is DEFERRED and ${HARNESS} declares ` +
            `\`${row.conformance}\`. A seam cannot be declared uncovered while a suite judges it: ` +
            'cover the row or delete the function.'
        )
      }
      continue
    }
    for (const key of ['conformance', 'behavior']) {
      const fn = row[key]
      if (typeof fn !== 'string' || !functions.has(fn)) {
        problems.push(
          `${HARNESS}: \`${row.contractVersion}\` is covered and declares \`${key}: ${String(fn)}\`, ` +
            'which this module does not declare. The checker was renamed, deleted, or written as ' +
            'something a declaration scan cannot see.'
        )
      }
    }
    for (const entry of row.entries ?? []) {
      if (!imported.has(entry)) {
        problems.push(
          `${HARNESS}: \`${row.contractVersion}\` names \`${entry}\` as a production entry point ` +
            'and this module does not import it. That is the whole of K1: a conformance checker ' +
            'that does not call the production rule is not a contract, it is a second opinion.'
        )
        continue
      }
      if (!called.has(entry)) {
        problems.push(
          `${HARNESS}: \`${row.contractVersion}\` names \`${entry}\` as a production entry point, ` +
            'this module imports it and CALLS IT NOWHERE. An import is a declared edge and a call ' +
            'is a use: the plant this half exists for puts the harness\'s own paraphrase back ' +
            'where the admission was called and leaves the import standing, which every other ' +
            'rule here passes over.'
        )
      }
    }
    if ((row.entries ?? []).length === 0) {
      problems.push(
        `${SEAMS_FILE}: \`${row.contractVersion}\` is covered and names no production entry ` +
          'point, so its row asserts nothing about what the checker calls.'
      )
    }
  }
  return problems
}

/** Rule 2: the harness-only mints are the pinned list, per function, in both directions. */
export function checkHarnessMintsArePinned(input) {
  const { seams, harness } = input
  if (harness === undefined) {
    return [`${HARNESS} is not in the scanned set, so rule 2 would judge no mint at all.`]
  }
  const problems = []
  const pinned = { ...(seams.harnessProblemSites ?? {}) }
  delete pinned._
  const found = mintsByFunction(harness)

  for (const [fn, count] of Object.entries(found)) {
    const allowed = pinned[fn]
    if (allowed === undefined) {
      problems.push(
        `${HARNESS}: \`${fn}\` mints ${count} harness problem(s) and is not in the pinned list. ` +
          'A problem the harness decided on its own, beside a production rule it could have ' +
          'called, is the state this rail closed: add the row with its reason, or call the ' +
          'admission.'
      )
      continue
    }
    if (allowed !== count) {
      problems.push(
        `${HARNESS}: \`${fn}\` mints ${count} harness problem(s) and the pinned list says ` +
          `${allowed}. The number is the ratchet inside the function the rule locates.`
      )
    }
  }
  for (const [fn, allowed] of Object.entries(pinned)) {
    if (found[fn] === undefined) {
      problems.push(
        `${SEAMS_FILE}: the pinned list allows \`${fn}\` ${allowed} harness problem(s) and ` +
          `${HARNESS} mints none there. This list only shrinks: delete the row.`
      )
    }
  }
  return problems
}

/** Rule 3: nothing forges a problem, and the minting class stays unexported. */
export function checkNothingForgesAProblem(input) {
  const { files } = input
  const problems = []
  let sawCarrier = false
  for (const file of files) {
    const path = file.path.replace(/\\/g, '/')
    if (!path.endsWith('.ts')) continue
    if (path === CARRIER) {
      sawCarrier = true
      if (/export\s+class\s+MintedSeamProblem/.test(file.source)) {
        problems.push(
          `${CARRIER}: the minting class is EXPORTED. Its private field is what makes a ` +
            '`SeamProblem` unforgeable and unassignable from an object literal, and exporting the ' +
            'class hands every module a `new`.'
        )
      }
      continue
    }
    for (const hit of stripForScan(file.source).matchAll(/as\s+(?:unknown\s+as\s+)?SeamProblem\b/g)) {
      problems.push(
        `${path}:${lineAt(file.source, hit.index)}: casts to \`SeamProblem\`. A cast is the one ` +
          'route back: an object literal is not assignable to the carrier, and `as` asks only for ' +
          'sufficient overlap, which its two public members supply. Mint the problem from the ' +
          'production refusal, or name the escape hatch.'
      )
    }
  }
  if (!sawCarrier) {
    problems.push(`${CARRIER} is not in the scanned set, so rule 3 judged no carrier at all.`)
  }
  return problems
}

/**
 * Blank comments and all three string forms, preserving length.
 *
 * A cast inside a string literal is not a cast anywhere, which D9 measured in
 * `check-ai-no-count-cast.mjs` and D10 again in `check-ai-guard-metadata-bound.mjs`: the mutant
 * corpus writes a defect out as TEXT, so a row quoting the forbidden spelling turned the guard red
 * over the row that exists to prove it works. Length is preserved because the line number is read
 * off the original.
 */
export function stripForScan(source) {
  const blank = (hit) => hit.replace(/[^\n]/g, ' ')
  return source
    .replace(/\/\*[\s\S]*?\*\//g, blank)
    .replace(/\/\/[^\n]*/g, blank)
    .replace(/`(?:\\.|[^`\\])*`/g, blank)
    .replace(/'(?:\\.|[^'\\\n])*'/g, blank)
    .replace(/"(?:\\.|[^"\\\n])*"/g, blank)
}

function lineAt(text, index) {
  return text.slice(0, index).split('\n').length
}

/** Rule 4, the anti-inert arm: every rule above has a subject, and the floors are production's. */
export function checkSubjectsExist(input, floors = FLOORS) {
  const { files, seams } = input
  const problems = []
  const declared = declaredSeams(files)
  const rows = seams.seams ?? []
  const covered = rows.filter((row) => typeof row.deferred !== 'string')
  const deferred = rows.filter((row) => typeof row.deferred === 'string')
  if (declared.length < floors.seams) {
    problems.push(
      `rule 4: the derivation found ${declared.length} seam(s) and the floor is ${floors.seams}. ` +
        'Rule 1 passes trivially over a derivation that stopped matching, and every row would ' +
        'then read as a row about nothing.'
    )
  }
  if (covered.length < floors.covered) {
    problems.push(
      `rule 4: ${covered.length} row(s) are covered and the floor is ${floors.covered}. The ` +
        'direction that checks an import is unexercised below it.'
    )
  }
  if (deferred.length < floors.deferred) {
    problems.push(
      `rule 4: ${deferred.length} row(s) are deferred and the floor is ${floors.deferred}. The ` +
        'deferral arm is what keeps this scan loudly incomplete rather than quietly complete, ' +
        'and a file with no deferral has lost it.'
    )
  }
  const harness = input.harness
  if (harness !== undefined) {
    const total = Object.values(mintsByFunction(harness)).reduce((sum, n) => sum + n, 0)
    if (total < floors.mints) {
      problems.push(
        `rule 4: the harness mints ${total} problem(s) of its own and the floor is ` +
          `${floors.mints}. Rule 2 holds a list against a parse that found almost nothing.`
      )
    }
  }
  return problems
}

/** All four rules over one corpus. */
export function auditConformanceMints(input) {
  return [
    ...checkSeamsAreAccountedFor(input),
    ...checkHarnessMintsArePinned(input),
    ...checkNothingForgesAProblem(input),
    ...checkSubjectsExist(input),
  ]
}

function corpus() {
  const paths = trackedFiles(repoRoot, {
    subject: 'ai conformance harness (K1)',
    dirs: ['packages/ai/src', 'packages/ai/tests'],
  })
  const files = paths
    .filter((rel) => rel.endsWith('.ts'))
    .map((rel) => ({ path: rel, source: readFileSync(join(repoRoot, rel), 'utf8') }))
  const seams = JSON.parse(readFileSync(join(repoRoot, SEAMS_FILE), 'utf8'))
  const harness = files.find((file) => file.path.replace(/\\/g, '/') === HARNESS)?.source
  return { files, seams, harness }
}

function run() {
  const problems = auditConformanceMints(corpus())
  if (problems.length > 0) {
    console.error(`check-ai-conformance-mints-problems: ${problems.length} violation(s):`)
    for (const problem of problems) console.error(`  ${problem}`)
    process.exit(1)
  }
  const input = corpus()
  const rows = input.seams.seams ?? []
  const deferred = rows.filter((row) => typeof row.deferred === 'string').length
  console.log(
    `check-ai-conformance-mints-problems: OK (${rows.length} seam(s), ${rows.length - deferred} ` +
      `covered, ${deferred} deferred with a ticket; every harness mint is pinned).`
  )
}

function selfTest() {
  let pass = 0
  let fail = 0
  const check = (name, ok) => {
    if (ok) pass += 1
    else {
      fail += 1
      console.error(`  FAIL: ${name}`)
    }
  }

  const f = (path, source) => ({ path, source })
  const configFile = f(
    `${SRC_DIR}/config/widget.ts`,
    "export const WIDGET_CONTRACT_VERSION = 1\nexport const NOT_A_SEAM = 2\n"
  )
  const secondConfig = f(`${SRC_DIR}/config/gadget.ts`, 'export const GADGET_CONTRACT_VERSION = 1\n')
  const carrier = f(CARRIER, 'class MintedSeamProblem {}\nexport type SeamProblem = MintedSeamProblem\n')
  const harnessSource =
    "import { admitWidget } from '../widgets/admit.js'\n" +
    "import { harnessProblem } from './seam_problem.js'\n" +
    'export function checkWidgetConformance() {\n' +
    "  return [harnessProblem('', 'widget must be an object')]\n" +
    '}\n' +
    'export async function checkWidgetBehavior() {\n' +
    '  return admitWidget()\n' +
    '}\n'
  const harnessFile = f(HARNESS, harnessSource)
  const seams = {
    seams: [
      {
        contractVersion: 'WIDGET_CONTRACT_VERSION',
        module: `${SRC_DIR}/config/widget.ts`,
        conformance: 'checkWidgetConformance',
        behavior: 'checkWidgetBehavior',
        entries: ['admitWidget'],
      },
      {
        contractVersion: 'GADGET_CONTRACT_VERSION',
        module: `${SRC_DIR}/config/gadget.ts`,
        deferred:
          'No conformance suite at all, and a host implementing this seam has nothing to run.',
      },
    ],
    harnessProblemSites: { checkWidgetConformance: 1 },
  }
  const clean = {
    files: [configFile, secondConfig, carrier, harnessFile],
    seams,
    harness: harnessSource,
  }
  const low = { seams: 1, covered: 1, deferred: 1, mints: 1 }

  check('the clean corpus passes rules 1 to 3', auditConformanceMints(clean).length - checkSubjectsExist(clean).length === 0)
  check('the clean corpus passes rule 4 at its own floors', checkSubjectsExist(clean, low).length === 0)

  check(
    'the derivation reads a contract-version export and ignores its neighbour',
    declaredSeams([configFile]).length === 1
  )
  check(
    'the derivation reads a contract version ANYWHERE under src, which a plant forced',
    declaredSeams([f('packages/ai/src/runtime/x.ts', 'export const X_CONTRACT_VERSION = 1\n')])
      .length === 1
  )
  check(
    'and ignores one outside the package',
    declaredSeams([f('packages/sol/src/x.ts', 'export const X_CONTRACT_VERSION = 1\n')]).length ===
      0
  )
  check(
    'THE MUTANT FAILS: an entry point imported and called NOWHERE',
    checkSeamsAreAccountedFor({
      ...clean,
      harness: harnessSource.replace('  return admitWidget()\n', '  return []\n'),
    }).some((p) => p.includes('CALLS IT NOWHERE'))
  )
  check(
    'A SEAM WITH NO ROW FAILS',
    checkSeamsAreAccountedFor({
      ...clean,
      seams: { ...seams, seams: [seams.seams[1]] },
    }).some((p) => p.includes('WIDGET_CONTRACT_VERSION'))
  )
  check(
    'A ROW NAMING NO EXPORT FAILS',
    checkSeamsAreAccountedFor({ ...clean, files: [secondConfig, carrier, harnessFile] }).some((p) =>
      p.includes('names no `*_CONTRACT_VERSION` export')
    )
  )
  check(
    'THE MUTANT FAILS: the harness stops importing a production entry point',
    checkSeamsAreAccountedFor({
      ...clean,
      harness: harnessSource.replace("import { admitWidget } from '../widgets/admit.js'\n", ''),
    }).some((p) => p.includes('does not import it'))
  )
  check(
    'a covered row whose checker was renamed fails',
    checkSeamsAreAccountedFor({
      ...clean,
      harness: harnessSource.replace('checkWidgetBehavior', 'verifyWidget'),
    }).some((p) => p.includes('checkWidgetBehavior'))
  )
  check(
    'a DEFERRED row with a suite fails, which is the direction that stops a quiet allowlist',
    checkSeamsAreAccountedFor({
      ...clean,
      seams: {
        ...seams,
        seams: [
          seams.seams[0],
          { ...seams.seams[1], conformance: 'checkWidgetConformance' },
        ],
      },
    }).some((p) => p.includes('DEFERRED'))
  )
  check(
    'a deferral with no reason worth reading fails',
    checkSeamsAreAccountedFor({
      ...clean,
      seams: { ...seams, seams: [seams.seams[0], { ...seams.seams[1], deferred: 'later' }] },
    }).some((p) => p.includes('no reason worth reading'))
  )

  check(
    'the mint reader attributes a call to its enclosing function',
    mintsByFunction(harnessSource).checkWidgetConformance === 1
  )
  check(
    'A NEW HARNESS MINT IN AN UNPINNED FUNCTION FAILS',
    checkHarnessMintsArePinned({
      ...clean,
      harness: harnessSource.replace(
        '  return admitWidget()\n',
        "  return [harnessProblem('', 'a second opinion')]\n"
      ),
    }).some((p) => p.includes('checkWidgetBehavior'))
  )
  check(
    'A SECOND MINT INSIDE A PINNED FUNCTION FAILS, which is the ratchet',
    checkHarnessMintsArePinned({
      ...clean,
      harness: harnessSource.replace(
        "  return [harnessProblem('', 'widget must be an object')]\n",
        "  return [harnessProblem('', 'one'), harnessProblem('', 'two')]\n"
      ),
    }).some((p) => p.includes('says 1'))
  )
  check(
    'a pinned function that mints nothing fails, so the list only shrinks',
    checkHarnessMintsArePinned({
      ...clean,
      seams: { ...seams, harnessProblemSites: { ...seams.harnessProblemSites, gone: 2 } },
    }).some((p) => p.includes('only shrinks'))
  )
  check(
    'the `_` key of the pinned list is documentation and not a function',
    checkHarnessMintsArePinned({
      ...clean,
      seams: { ...seams, harnessProblemSites: { ...seams.harnessProblemSites, _: ['a note'] } },
    }).length === 0
  )

  check(
    'A CAST TO SeamProblem OUTSIDE THE CARRIER FAILS',
    checkNothingForgesAProblem({
      ...clean,
      files: [...clean.files, f('packages/ai/src/x.ts', 'const p = {} as SeamProblem\n')],
    }).some((p) => p.includes('casts to'))
  )
  check(
    'and so does the double-cast spelling',
    checkNothingForgesAProblem({
      ...clean,
      files: [...clean.files, f('packages/ai/src/x.ts', 'const p = {} as unknown as SeamProblem\n')],
    }).some((p) => p.includes('casts to'))
  )
  check(
    'a cast inside a string literal is not a cast anywhere',
    checkNothingForgesAProblem({
      ...clean,
      files: [
        ...clean.files,
        f('packages/ai/tests/m.ts', "const row = { replacement: 'x as SeamProblem' }\n"),
      ],
    }).length === 0
  )
  check(
    'EXPORTING THE MINTING CLASS FAILS',
    checkNothingForgesAProblem({
      ...clean,
      files: [
        f(CARRIER, 'export class MintedSeamProblem {}\n'),
        configFile,
        secondConfig,
        harnessFile,
      ],
    }).some((p) => p.includes('is EXPORTED'))
  )
  check(
    'a missing carrier is a finding and not a pass',
    checkNothingForgesAProblem({ ...clean, files: [configFile, harnessFile] }).some((p) =>
      p.includes('judged no carrier')
    )
  )

  check(
    'rule 4 fails when the derivation finds nothing',
    checkSubjectsExist({ ...clean, files: [carrier, harnessFile] }, low).some((p) =>
      p.includes('the floor is 1')
    )
  )
  check(
    'rule 4 fails when nothing is deferred',
    checkSubjectsExist({ ...clean, seams: { ...seams, seams: [seams.seams[0]] } }, low).some((p) =>
      p.includes('deferred')
    )
  )
  check(
    'rule 4 fails when the mint parse found almost nothing',
    checkSubjectsExist({ ...clean }, { ...low, mints: 9 }).some((p) => p.includes('mints 1'))
  )

  // The real package is the last case, which is the one that finds things.
  check('the real tree passes every rule', auditConformanceMints(corpus()).length === 0)

  console.log(
    `check-ai-conformance-mints-problems self-test: ${pass}/${pass + fail} cases passed`
  )
  if (fail > 0) process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--self-test')) selfTest()
  else run()
}
