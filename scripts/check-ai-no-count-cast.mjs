#!/usr/bin/env node
// check-ai-no-count-cast: `as ReportedCount` appears only where the brand is minted.
//
// D9-I8 (N8): "Every count a status endpoint hands a client is a value only the narrowing
// constructor can produce, and that constructor requires a whole number."
//
// WHAT THE TYPE ALREADY DOES, so this guard does not claim it. `ReportedCount` is a branded `number`
// over a non-exported `unique symbol`, so `total: v.total` is a compile error and a fifth count
// added later cannot be filled from `v.<field>` directly. `ReportedCount` is assignable TO `number`,
// so every consumer and `JSON.stringify` are unaffected and a client's JSON is byte-identical.
// Neither half needs a scan.
//
// WHAT NO TYPE REACHES is the one route back: `v.total as ReportedCount`. An assertion is the hole
// every brand in this repository has, and the answer each of them takes is the same one the kernel's
// own `sdk/brands.ts` takes, a single sanctioned assertion site named by a scan. That is the whole
// of this file.
//
// Two rules:
//
//   1. THE ASSERTION LIVES IN ONE FILE. `as ReportedCount` appears only in
//      `packages/ai/src/async/reported_count.ts`, which is the module that owns the brand and the
//      predicate. Anywhere else it is a count that never passed the narrowing wearing the type that
//      says it did.
//   2. AND IT IS ACTUALLY THERE. A rule that only forbids goes green the moment its subject leaves:
//      if the mint stops asserting, the brand is unreachable and every count in the package is
//      whatever the compiler inferred. Held in both directions, like every other census in this
//      bundle.
//
// WHAT THIS CANNOT DO, and the second half is the sharper one. It constrains CONSTRUCTION and not
// behaviour, so a `Math.floor` reintroduced inside `countOf` itself is invisible to it: the brand
// forces provenance, that a value came from the mint, while integrality is a property of the mint's
// body, which is why the predicate was tightened in its own commit with its own cases BEFORE the
// type was allowed to mean it. And it reads text, so a cast spelled through an alias
// (`as unknown as Reported`) escapes it; what that buys an author is a line that reads as a lie in
// any diff, which is the honest bound this idiom has everywhere it is used.
//
// Pure auditors exported for the self-test and the mutant corpus.

import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { trackedFiles } from './lib/tracked-files.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** The module that owns the brand, the predicate and the one assertion. */
export const MINT_MODULE = 'packages/ai/src/async/reported_count.ts'

/** The assertion this guard is about. */
export const CAST = 'as ReportedCount'

/**
 * Strip comments AND string contents, so a mention is never an assertion.
 *
 * THE STRINGS HALF WAS ADDED BY ITS OWN SUBJECT and the sequence is worth the note. This rule's
 * subject deliberately includes `packages/ai/tests`, because a fixture can launder a count as well
 * as a reader can. The MUTANT CORPUS lives there, and a mutant is a defect written out as text: the
 * D9-I8 row's `replacement` quotes `as ReportedCount` because that spelling IS the defect it plants.
 * So the first version of this guard went red over the corpus row that exists to prove it works.
 *
 * The fix is not an exemption for that directory, which would be a hole a real cast could hide in,
 * and it is not narrower than the problem either. A cast inside a string literal is not a cast
 * ANYWHERE: the compiler reads it as six words of text, so a rule that counts it is reading prose.
 * That is the same judgement `check-rename-only.mjs` makes when it admits a change confined to a
 * quoted literal, and it needs no list of admitted files, which is what makes it hold for the next
 * fixture nobody has written yet.
 *
 * Quotes are blanked rather than deleted so every line number and every other hit on the line
 * survives, and the three quote forms are all handled because a corpus row may use any of them.
 */
export function stripComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, '')
    .replace(/'(?:[^'\\\n]|\\.)*'/g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/"(?:[^"\\\n]|\\.)*"/g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/`(?:[^`\\]|\\.)*`/g, (hit) => hit.replace(/[^\n]/g, ' '))
}

/** Rule 1: the cast appears nowhere but the mint. Rule 2: it appears there. */
export function checkCastIsSoleSited(files) {
  const problems = []
  const mint = files.find((file) => file.path === MINT_MODULE)
  if (mint === undefined) {
    problems.push(
      `${MINT_MODULE} is not in the scanned set, so this guard would report OK having examined ` +
        'nothing. It is the module that owns the brand, the predicate and the one assertion.'
    )
    return problems
  }

  for (const file of files) {
    if (file.path === MINT_MODULE) continue
    const bare = stripComments(file.source)
    const hits = [...bare.matchAll(new RegExp(CAST.replace(/\s+/g, '\\s+'), 'g'))]
    if (hits.length === 0) continue
    problems.push(
      `${file.path}: asserts \`${CAST}\` ${hits.length} time(s), and the one sanctioned assertion ` +
        `site is ${MINT_MODULE}. A count that never passed the narrowing, wearing the type that ` +
        'says it did, is the one route back into the defect D9-I8 closes: at least six fields across ' +
        'three readers in one file were the same omission, with the correct reader thirty lines away.'
    )
  }

  // Rule 2, the direction that forbids nothing.
  const mintBare = stripComments(mint.source)
  if (!new RegExp(CAST.replace(/\s+/g, '\\s+')).test(mintBare)) {
    problems.push(
      `${MINT_MODULE} carries no \`${CAST}\` at all. Either the brand is no longer minted here, in ` +
        'which case it is unreachable and every count in the package is whatever the compiler ' +
        'inferred, or the mint moved and this rule moves with it. A rule that only forbids goes ' +
        'green the moment its subject leaves.'
    )
  }
  return problems
}

/** The one rule over one corpus, named for symmetry with its siblings. */
export function auditNoCountCast(files) {
  return checkCastIsSoleSited(files)
}

function run() {
  const files = trackedFiles(repoRoot, {
    subject: 'ai src and tests (D9-I8)',
    dirs: ['packages/ai/src', 'packages/ai/tests'],
  }).map((rel) => ({ path: rel, source: readFileSync(join(repoRoot, rel), 'utf8') }))

  const problems = auditNoCountCast(files)
  if (problems.length > 0) {
    console.error(
      `check-ai-no-count-cast: ${problems.length} D9-I8 violation(s):\n  ` + problems.join('\n  ')
    )
    process.exit(1)
  }
  console.log(
    `check-ai-no-count-cast: OK (${files.length} file(s); \`${CAST}\` appears only in ` +
      `${MINT_MODULE}, and appears there).`
  )
}

function selfTest() {
  let pass = 0
  let fail = 0
  const check = (label, ok) => {
    if (ok) pass++
    else {
      fail++
      console.error(`  FAIL ${label}`)
    }
  }

  const mint = (body) => ({ path: MINT_MODULE, source: body })
  const goodMint = mint('  return whole as ReportedCount\n')
  const other = (body) => ({ path: 'packages/ai/src/async/ingestion_queue.ts', source: body })

  check('the clean corpus passes', auditNoCountCast([goodMint, other('total: countOf(v.total),\n')]).length === 0)
  check(
    'A CAST OUTSIDE THE MINT FAILS, which is the one route back',
    auditNoCountCast([goodMint, other('total: v.total as ReportedCount,\n')]).some((p) =>
      p.includes('ingestion_queue.ts')
    )
  )
  check(
    'a cast in a TEST file fails too, since a fixture can launder one just as well',
    auditNoCountCast([
      goodMint,
      { path: 'packages/ai/tests/x.spec.ts', source: 'const n = 1.5 as ReportedCount\n' },
    ]).some((p) => p.includes('x.spec.ts'))
  )
  check(
    'BOTH DIRECTIONS: a mint that stops asserting fails',
    auditNoCountCast([mint('  return whole\n')]).some((p) => p.includes('carries no'))
  )
  check(
    'ANTI-INERT: the mint missing from the set fails rather than passing over nothing',
    auditNoCountCast([other('total: countOf(v.total),\n')]).some((p) =>
      p.includes('examined nothing')
    )
  )
  check(
    'a cast inside a COMMENT is not a cast',
    auditNoCountCast([goodMint, other('// total: v.total as ReportedCount\n')]).length === 0
  )
  check(
    'a cast inside a DOCBLOCK is not a cast either, which this guard own header needs',
    auditNoCountCast([
      goodMint,
      other('/**\n * the only route back is `v.total as ReportedCount`\n */\nconst x = 1\n'),
    ]).length === 0
  )
  check(
    'the count is reported, so two casts in one file are not read as one',
    auditNoCountCast([
      goodMint,
      other('a: v.a as ReportedCount,\nb: v.b as ReportedCount,\n'),
    ]).some((p) => p.includes('2 time(s)'))
  )

  // THE STRINGS HALF, added by this rule's own subject. Each of these three is the shape the mutant
  // corpus actually has, and the fourth is the direction that keeps the blanking honest.
  check(
    'a cast inside a SINGLE-QUOTED string is not a cast, which is the mutant corpus row',
    auditNoCountCast([
      goodMint,
      {
        path: 'packages/ai/tests/@architecture/mutants/corpus/d9.mutants.ts',
        source: "      replacement: '    total: v.total as ReportedCount,',\n",
      },
    ]).length === 0
  )
  check(
    'a cast inside a DOUBLE-QUOTED string is not a cast',
    auditNoCountCast([goodMint, other('const s = "v.total as ReportedCount"\n')]).length === 0
  )
  check(
    'a cast inside a TEMPLATE LITERAL is not a cast',
    auditNoCountCast([goodMint, other('const s = `v.total as ReportedCount`\n')]).length === 0
  )
  check(
    'BOTH DIRECTIONS under the blanking: a mint whose only cast is inside a string still fails',
    auditNoCountCast([mint("  const hint = 'return whole as ReportedCount'\n  return whole\n")]).some(
      (p) => p.includes('carries no')
    )
  )
  check(
    'the blanking keeps line structure, so a real cast beside a quoted one is still found',
    auditNoCountCast([
      goodMint,
      other("const s = 'as ReportedCount'\nb: v.b as ReportedCount,\n"),
    ]).some((p) => p.includes('1 time(s)'))
  )

  console.log(`check-ai-no-count-cast self-test: ${pass}/${pass + fail} cases passed`)
  if (fail > 0) process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--self-test')) selfTest()
  else run()
}
