#!/usr/bin/env node
// check-ai-invariant-17: D4-I4's residue, which is narrow on purpose.
//
// D4-I4: "Text a human is shown in order to authorize an effect is whole or refused."
//
// THE INVARIANT IS A TYPE AND THIS IS NOT IT. `renderActionSummary` and the review gate's
// `renderSummary` return a branded `WholeHumanText`, so shortening the value and returning it
// does not compile. Verified by planting three spellings: `.slice(0, MAX)`, `.substring(0, MAX)`
// and even a template-literal re-wrap each give the same `TS2322: Type 'string' is not
// assignable to type 'WholeHumanText'`. The spelling genuinely does not matter, which is why
// the first draft of this invariant, a scan for any `slice(` on a value flowing to a summary
// field, was refused: that is dataflow a regex cannot compute, and it would have had to exclude
// seven unrelated `.slice(0, 64)` calls in the same file.
//
// WHAT IS LEFT IS THE HOLE EVERY BRAND HAS. A cast reaches the type from anywhere, so:
//
//   1. NO CAST TO `WholeHumanText` OUTSIDE ITS OWN MODULE. `as WholeHumanText`,
//      `as unknown as WholeHumanText` and the angle-bracket form, in source, comments stripped.
//      Inside `runtime/human_text.ts` the one cast IS the mint and is the point.
//   2. THE MINT HAS READERS, in both directions. A brand nobody mints is a type nobody checks,
//      and a brand minted but declared by no return type is a check nothing is behind. Two
//      renderers declare it today and that is the floor: `07-tools-hitl.md` states the two
//      refusal mappings separately precisely because there are two sites, so one is a site that
//      went away without anybody noticing.
//
// WHAT THIS CANNOT DO. It cannot see a host casting its own string, which nothing can, and the
// host is not the subject: the summary is host code over validated arguments either way. It says
// nothing about whether the text is HONEST, only that it is whole.
//
// Pure auditors exported for the self-test and the mutant corpus; the runner scans via
// git ls-files.

import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { trackedFiles } from './lib/tracked-files.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** The module that owns the brand. Its own cast is the mint. */
export const BRAND_MODULE = 'packages/ai/src/runtime/human_text.ts'

/** How many modules must declare `WholeHumanText` as a return type. */
export const DECLARING_FLOOR = 2

/** Strip block and line comments, so a mention in prose is never a finding. */
export function stripComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, '')
}

/**
 * Rule 1: no cast to the brand outside the module that owns it.
 *
 * Three spellings, because TypeScript has three and a rule knowing one is a rule somebody walks
 * around on their first attempt: `as WholeHumanText`, `as unknown as WholeHumanText` (which the
 * first covers) and `<WholeHumanText>value`. A `satisfies` is deliberately NOT a finding: it
 * checks rather than asserts, so it cannot manufacture the claim.
 */
export function checkNoForeignCast(files) {
  const problems = []
  const pattern = /\bas\s+WholeHumanText\b|<\s*WholeHumanText\s*>/g
  for (const { path, source } of files) {
    if (path === BRAND_MODULE) continue
    const bare = stripComments(source)
    for (const hit of bare.matchAll(pattern)) {
      const line = bare.slice(0, hit.index).split('\n').length
      problems.push(
        `${path}:${line}: a cast to \`WholeHumanText\` outside \`${BRAND_MODULE}\`. The brand's ` +
          'whole claim is that the text reached its reader entire, and a cast makes that claim ' +
          'without checking it. Call `boundedHumanText` and read its verdict.'
      )
    }
  }
  return problems
}

/**
 * Rule 2: the mint is reached, and the brand is declared, in both directions.
 *
 * Either half alone passes over a dead invariant. A mint with no caller means nothing produces
 * the brand, so every return type naming it is unreachable; a brand declared by no return type
 * means the mint's verdict is read and thrown away, which is the R4 shape this bundle is named
 * after applied to a type.
 */
export function checkMintIsReached(files) {
  const problems = []
  const callers = new Set()
  const declarers = new Set()
  let minted = false
  for (const { path, source } of files) {
    const bare = stripComments(source)
    if (path === BRAND_MODULE) {
      if (/export function boundedHumanText\(/.test(bare)) minted = true
      continue
    }
    if (bare.includes('boundedHumanText(')) callers.add(path)
    if (/\)\s*:\s*WholeHumanText\s*\{/.test(bare)) declarers.add(path)
  }
  if (!minted) {
    problems.push(
      `${BRAND_MODULE}: no \`export function boundedHumanText(\`; D4-I4's brand has no mint and ` +
        'every rule here would pass over nothing'
    )
    return problems
  }
  if (callers.size === 0) {
    problems.push(
      'boundedHumanText has no caller in packages/ai/src, so nothing produces `WholeHumanText` ' +
        'and every return type naming it is unreachable'
    )
  }
  if (declarers.size < DECLARING_FLOOR) {
    problems.push(
      `only ${declarers.size} module(s) declare \`WholeHumanText\` as a return type and D4-I4 ` +
        `needs at least ${DECLARING_FLOOR}: the tool summary and the review rule's sentence. ` +
        'A site that stopped declaring it is a site that went back to returning a plain string, ' +
        'which is where the truncation lived.'
    )
  }
  return problems
}

/** Both rules over one file set. */
export function auditHumanText(files) {
  return [...checkNoForeignCast(files), ...checkMintIsReached(files)]
}

function run() {
  const files = trackedFiles(repoRoot, {
    subject: 'ai src (D4-I4)',
    dirs: ['packages/ai/src'],
  }).map((rel) => ({ path: rel, source: readFileSync(join(repoRoot, rel), 'utf8') }))

  const problems = auditHumanText(files)
  if (problems.length > 0) {
    console.error(
      `check-ai-invariant-17: ${problems.length} D4-I4 violation(s):\n  ` + problems.join('\n  ')
    )
    process.exit(1)
  }
  console.log(
    `check-ai-invariant-17: OK (${files.length} AI source file(s); no cast to WholeHumanText ` +
      'outside its module, and the mint is reached by every site that declares the brand).'
  )
}

function selfTest() {
  let pass = 0
  let fail = 0
  const check = (name, ok) => {
    if (ok) pass += 1
    else {
      fail += 1
      console.error(`  FAIL ${name}`)
    }
  }

  const mint = {
    path: BRAND_MODULE,
    source:
      'export function boundedHumanText(v) {\n  return { kind: "whole", text: v as WholeHumanText }\n}\n',
  }
  const siteA = {
    path: 'packages/ai/src/tools/tool_gate.ts',
    source:
      'function renderActionSummary(t): WholeHumanText {\n  return boundedHumanText(t).text\n}\n',
  }
  const siteB = {
    path: 'packages/ai/src/extraction/review_gate.ts',
    source: 'function renderSummary(r): WholeHumanText {\n  return boundedHumanText(r).text\n}\n',
  }
  const clean = [mint, siteA, siteB]

  // Rule 1.
  check('1 the clean tree passes', checkNoForeignCast(clean).length === 0)
  check("1 the mint's OWN cast is not a finding", checkNoForeignCast([mint]).length === 0)
  check(
    '1 a foreign `as` cast is a finding',
    checkNoForeignCast([{ path: 'packages/ai/src/a.ts', source: 'const x = y as WholeHumanText' }])
      .length === 1
  )
  check(
    '1 a double cast is a finding',
    checkNoForeignCast([
      { path: 'packages/ai/src/a.ts', source: 'const x = y as unknown as WholeHumanText' },
    ]).length === 1
  )
  check(
    '1 the angle-bracket form is a finding',
    checkNoForeignCast([{ path: 'packages/ai/src/a.ts', source: 'const x = <WholeHumanText>y' }])
      .length === 1
  )
  check(
    '1 a cast in a COMMENT is not a finding',
    checkNoForeignCast([
      { path: 'packages/ai/src/a.ts', source: '// never write y as WholeHumanText' },
    ]).length === 0
  )
  check(
    '1 a `satisfies` is not a finding, because it checks rather than asserts',
    checkNoForeignCast([
      { path: 'packages/ai/src/a.ts', source: 'const x = y satisfies WholeHumanText' },
    ]).length === 0
  )
  check(
    '1 a return TYPE is not a cast',
    checkNoForeignCast([
      { path: 'packages/ai/src/a.ts', source: 'function f(): WholeHumanText { return g() }' },
    ]).length === 0
  )
  check(
    '1 the message names the line',
    checkNoForeignCast([
      { path: 'packages/ai/src/a.ts', source: 'a\nb\nconst x = y as WholeHumanText' },
    ])[0].includes(':3:')
  )

  // Rule 2.
  check('2 two declaring sites and a caller pass', checkMintIsReached(clean).length === 0)
  check('2 no mint at all fails', checkMintIsReached([siteA, siteB]).length === 1)
  check(
    '2 the no-mint message names the module',
    checkMintIsReached([siteA])[0].includes(BRAND_MODULE)
  )
  check('2 one declaring site is below the floor', checkMintIsReached([mint, siteA]).length === 1)
  check(
    '2 no caller at all fails',
    checkMintIsReached([
      mint,
      { path: 'packages/ai/src/a.ts', source: 'function f(): WholeHumanText { return x }' },
      { path: 'packages/ai/src/b.ts', source: 'function g(): WholeHumanText { return y }' },
    ]).length === 1
  )
  check(
    '2 a declaration in a COMMENT does not count toward the floor',
    checkMintIsReached([
      mint,
      siteA,
      { path: 'packages/ai/src/b.ts', source: '// function g(): WholeHumanText {\n' },
    ]).length === 1
  )

  // Both.
  check('all pass over the clean tree', auditHumanText(clean).length === 0)
  check(
    'both report together, and rule 2 reports BOTH of its halves',
    // Three and not two: the cast, plus no caller, plus no declaring site. Written out because
    // the obvious expectation is two and getting it wrong once is how a count stops being read.
    auditHumanText([
      mint,
      { path: 'packages/ai/src/a.ts', source: 'const x = y as WholeHumanText' },
    ]).length === 3
  )

  console.log(`check-ai-invariant-17 self-test: ${pass}/${pass + fail} cases passed`)
  if (fail > 0) process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--self-test')) selfTest()
  else run()
}
