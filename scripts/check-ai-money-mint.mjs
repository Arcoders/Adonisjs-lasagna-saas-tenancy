#!/usr/bin/env node
// check-ai-money-mint: Q1's residue, which is the hole every brand has.
//
// Q1 of `08-cost-quota.md` (D5-I1): "Every micros and token figure this package produces is a
// whole number BY TYPE, and the only exit from micros arithmetic is a mint whose body rounds up."
//
// THE INVARIANT IS A TYPE AND THIS IS NOT IT. `estimateWorstCaseMicros`, `perThousand`,
// `estimateInputTokens`, `estimateImageTokens`, `CostPlan.worstCaseMicros`, `CostPlan.meter` and
// `CostPlan.meterInput` return `WholeMicros` or `WholeTokens`, so `return perCall * calls + ...`
// does not compile: the product of two `number`s is a `number`. Verified by planting it, which
// gives `TS2322`. The only expression that yields a brand is a call to `wholeMicros` or
// `wholeTokens`, and both bodies are one `Math.ceil` behind a finiteness check.
//
// WHAT IS LEFT IS THE CAST. A brand is a claim the compiler accepts from anybody who asserts it,
// so `(perCall * calls) as WholeMicros` type-checks and reintroduces the exact defect with the
// type's blessing. That is not hypothetical here: it is the shape this rail's own second mutant
// takes, and the shape the fix-order table warns about one invariant along, where branding a
// payload field while its parser still returns a boolean turns the cast at the call site into "the
// same defect under a new name".
//
//   1. NO CAST TO EITHER BRAND OUTSIDE `packages/ai/src/cost/money.ts`. `as WholeMicros`,
//      `as unknown as WholeMicros` and the angle-bracket form, in source, comments stripped.
//      Inside the mint module the two casts ARE the mints and are the point.
//   2. THE MINTS ARE REACHED, AND THE BRANDS ARE DECLARED, IN BOTH DIRECTIONS. A mint with no
//      caller means nothing produces the brand, so every return type naming it is unreachable; a
//      brand minted but declared by no return type means the mint's answer is thrown away, which
//      is the R4 shape this bundle is named after applied to a type. The floor is one declaring
//      module and not two, because `cost_gate.ts` is the whole arithmetic surface by invariant
//      I10 and a second one would be the drift I10 exists to prevent.
//   3. THE MINT MODULE DOES NOT ROUND DOWN. `Math.floor` and `Math.trunc` have no business in the
//      one file whose subject is rounding up, and a `Math.floor` written inside a mint's body is
//      the direction half of Q1's honest weak mechanism, which no type can see. This is a
//      SPELLING rule and it is declared as one: it is the weakest of the three, it is defeated by
//      `| 0` or by `~~x`, and the thing that actually holds the direction is a unit spec that
//      asserts `wholeMicros(0.4) === 1`. It is here because the file is two functions long, so a
//      rule over it has no room to be crude, and because a guard that reads the comment
//      explaining a defect and reports OK over the defect is a mistake this repo has already
//      made: rule 3 strips comments before it looks.
//
// WHAT THIS CANNOT DO, in those words. It cannot see `wholeMicros(Math.floor(x))` at a call site,
// which type-checks, passes rule 1 and passes rule 3, because `Math.floor` is legitimate in a
// request-path module that floors token counts at four other boundaries. Q1 carries that as its
// honest weak mechanism and so does this. What the three rules together buy is that the shaving
// has one file left to hide in instead of five arithmetic expressions spread across 800 lines.
//
// Pure auditors exported for the self-test and the mutant corpus; the runner scans via git
// ls-files.

import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { trackedFiles } from './lib/tracked-files.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** The module that owns both brands. Its own casts are the mints. */
export const MINT_MODULE = 'packages/ai/src/cost/money.ts'

/** The two brands and their mints, paired, because a rule that knows one half is half a rule. */
export const BRANDS = Object.freeze([
  { brand: 'WholeMicros', mint: 'wholeMicros' },
  { brand: 'WholeTokens', mint: 'wholeTokens' },
])

/** How many modules must declare each brand as a return type. */
export const DECLARING_FLOOR = 1

/** Strip block and line comments, so a mention in prose is never a finding. */
export function stripComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, '')
}

/**
 * Rule 1: no cast to either brand outside the module that owns them.
 *
 * Three spellings, because TypeScript has three and a rule knowing one is a rule somebody walks
 * around on their first attempt: `as WholeMicros`, `as unknown as WholeMicros` (which the first
 * covers) and `<WholeMicros>value`. A `satisfies` is deliberately NOT a finding: it checks rather
 * than asserts, so it cannot manufacture the claim.
 */
export function checkNoForeignCast(files) {
  const problems = []
  for (const { path, source } of files) {
    if (path === MINT_MODULE) continue
    const bare = stripComments(source)
    for (const { brand, mint } of BRANDS) {
      const pattern = new RegExp(`\\bas\\s+${brand}\\b|<\\s*${brand}\\s*>`, 'g')
      for (const hit of bare.matchAll(pattern)) {
        const line = bare.slice(0, hit.index).split('\n').length
        problems.push(
          `${path}:${line}: a cast to \`${brand}\` outside \`${MINT_MODULE}\`. The brand's whole ` +
            'claim is that the figure was rounded UP to a whole number, and a cast makes that ' +
            `claim without doing it. Call \`${mint}()\`, whose body is the rounding.`
        )
      }
    }
  }
  return problems
}

/**
 * Rule 2: each mint is reached and each brand is declared, in both directions.
 *
 * Either half alone passes over a dead invariant, and this one has a third half the brand scan it
 * was modelled on does not need: the mint module must contain both mints, because a brand whose
 * mint was deleted leaves every cast in that file reading as the mint it no longer is.
 */
export function checkMintsAreReached(files) {
  const problems = []
  const owner = files.find((file) => file.path === MINT_MODULE)
  if (owner === undefined) {
    problems.push(
      `${MINT_MODULE} is not in the scanned set, so every rule here would report OK having ` +
        'examined nothing'
    )
    return problems
  }
  const ownerBare = stripComments(owner.source)

  for (const { brand, mint } of BRANDS) {
    if (!new RegExp(`export function ${mint}\\(`).test(ownerBare)) {
      problems.push(
        `${MINT_MODULE}: no \`export function ${mint}(\`; Q1's \`${brand}\` has no mint, so ` +
          'nothing rounds and rule 1 forbids the only other way to produce the brand'
      )
      continue
    }
    const callers = new Set()
    const declarers = new Set()
    for (const { path, source } of files) {
      if (path === MINT_MODULE) continue
      const bare = stripComments(source)
      if (bare.includes(`${mint}(`)) callers.add(path)
      if (new RegExp(`[):]\\s*${brand}\\b`).test(bare)) declarers.add(path)
    }
    if (callers.size === 0) {
      problems.push(
        `${mint} has no caller in packages/ai/src, so nothing produces \`${brand}\` and every ` +
          'type naming it is unreachable'
      )
    }
    if (declarers.size < DECLARING_FLOOR) {
      problems.push(
        `${declarers.size} module(s) name \`${brand}\` in a type position and Q1 needs at least ` +
          `${DECLARING_FLOOR}: a figure that stopped being branded is a figure that went back to ` +
          'being a `number`, which is where the fraction lived'
      )
    }
  }
  return problems
}

/**
 * Rule 3: the mint module rounds UP and nothing else.
 *
 * Declared weak above. It reads the comment-stripped source, so the paragraph in that file
 * explaining why rounding down is the unrecoverable direction is not a finding, which is the exact
 * failure a guard of mine shipped in D4: it read the comment describing a defect and reported OK
 * over the defect.
 */
export function checkMintRoundsUp(files) {
  const problems = []
  const owner = files.find((file) => file.path === MINT_MODULE)
  if (owner === undefined) return problems
  const bare = stripComments(owner.source)
  for (const hit of bare.matchAll(/\bMath\.(floor|trunc)\s*\(/g)) {
    const line = bare.slice(0, hit.index).split('\n').length
    problems.push(
      `${MINT_MODULE}:${line}: \`Math.${hit[1]}\` in the module whose subject is rounding UP. ` +
        'Down is the one direction nothing can correct later, because `settle` clamps to the ' +
        'reservation, so a shaved fraction stops being RECORDED rather than being refused.'
    )
  }
  if (!/Math\.ceil\s*\(/.test(bare)) {
    problems.push(
      `${MINT_MODULE}: no \`Math.ceil(\` anywhere in the mint module, so nothing in it rounds up ` +
        'and rule 3 above would pass over a file that had stopped doing its one job'
    )
  }
  return problems
}

/** All three rules over one file set. */
export function auditMoneyMint(files) {
  return [
    ...checkNoForeignCast(files),
    ...checkMintsAreReached(files),
    ...checkMintRoundsUp(files),
  ]
}

function run() {
  const files = trackedFiles(repoRoot, {
    subject: 'ai src (Q1, the whole-money mint)',
    dirs: ['packages/ai/src'],
  }).map((rel) => ({ path: rel, source: readFileSync(join(repoRoot, rel), 'utf8') }))

  const problems = auditMoneyMint(files)
  if (problems.length > 0) {
    console.error(
      `check-ai-money-mint: ${problems.length} Q1 violation(s):\n  ` + problems.join('\n  ')
    )
    process.exit(1)
  }
  console.log(
    `check-ai-money-mint: OK (${files.length} AI source file(s); no cast to WholeMicros or ` +
      'WholeTokens outside the mint module, both mints are reached, and the module rounds up).'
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
    path: MINT_MODULE,
    source:
      'export function wholeMicros(value) {\n  return Math.ceil(value) as WholeMicros\n}\n' +
      'export function wholeTokens(value) {\n  return Math.ceil(value) as WholeTokens\n}\n',
  }
  const gate = {
    path: 'packages/ai/src/cost/cost_gate.ts',
    source:
      'function perThousand(t: WholeTokens, r: number): WholeMicros {\n' +
      '  return wholeMicros((t * r) / 1000)\n}\n' +
      'export function estimateInputTokens(c: number): WholeTokens {\n' +
      '  return wholeTokens(c / 4)\n}\n',
  }
  const clean = [mint, gate]
  const one = (problems) => problems.length === 1

  // Rule 1.
  check('1 the clean tree passes', checkNoForeignCast(clean).length === 0)
  check("1 the mint's OWN casts are not findings", checkNoForeignCast([mint]).length === 0)
  check(
    '1 a foreign `as WholeMicros` is a finding',
    one(
      checkNoForeignCast([{ path: 'packages/ai/src/a.ts', source: 'const x = y as WholeMicros' }])
    )
  )
  check(
    '1 a foreign `as WholeTokens` is a finding',
    one(
      checkNoForeignCast([{ path: 'packages/ai/src/a.ts', source: 'const x = y as WholeTokens' }])
    )
  )
  check(
    '1 a double cast is a finding',
    one(
      checkNoForeignCast([
        { path: 'packages/ai/src/a.ts', source: 'const x = y as unknown as WholeMicros' },
      ])
    )
  )
  check(
    '1 the angle-bracket form is a finding',
    one(checkNoForeignCast([{ path: 'packages/ai/src/a.ts', source: 'const x = <WholeMicros>y' }]))
  )
  check(
    '1 a cast in a LINE comment is not a finding',
    checkNoForeignCast([
      { path: 'packages/ai/src/a.ts', source: '// never write y as WholeMicros here' },
    ]).length === 0
  )
  check(
    '1 a cast in a BLOCK comment is not a finding',
    checkNoForeignCast([
      { path: 'packages/ai/src/a.ts', source: '/**\n * never y as WholeTokens\n */\nconst a = 1' },
    ]).length === 0
  )
  check(
    '1 a `satisfies` is not a finding, because it checks rather than asserts',
    checkNoForeignCast([
      { path: 'packages/ai/src/a.ts', source: 'const x = y satisfies WholeMicros' },
    ]).length === 0
  )
  check(
    '1 a return TYPE is not a cast',
    checkNoForeignCast([
      { path: 'packages/ai/src/a.ts', source: 'function f(): WholeMicros { return g() }' },
    ]).length === 0
  )
  check(
    '1 the message names the line and the brand',
    (() => {
      const [first] = checkNoForeignCast([
        { path: 'packages/ai/src/a.ts', source: 'a\nb\nconst x = y as WholeTokens' },
      ])
      return first.includes(':3:') && first.includes('WholeTokens')
    })()
  )
  check(
    '1 both brands in one file are two findings',
    checkNoForeignCast([
      { path: 'packages/ai/src/a.ts', source: 'const x = y as WholeMicros\nconst z = w as WholeTokens' },
    ]).length === 2
  )
  check(
    '1 a name the brand is a PREFIX of is not a finding',
    checkNoForeignCast([
      { path: 'packages/ai/src/a.ts', source: 'const x = y as WholeMicrosSnapshot' },
    ]).length === 0
  )

  // Rule 2.
  check('2 the clean tree passes', checkMintsAreReached(clean).length === 0)
  check(
    '2 a missing mint module is one finding and stops there',
    one(checkMintsAreReached([gate]))
  )
  check(
    '2 the missing-module message names the module',
    checkMintsAreReached([gate])[0].includes(MINT_MODULE)
  )
  check(
    '2 a deleted mint is a finding naming its brand',
    (() => {
      const half = {
        path: MINT_MODULE,
        source: 'export function wholeMicros(v) {\n  return Math.ceil(v) as WholeMicros\n}\n',
      }
      const problems = checkMintsAreReached([half, gate])
      return problems.length === 1 && problems[0].includes('wholeTokens')
    })()
  )
  check(
    '2 a mint with no caller is a finding',
    (() => {
      const unused = {
        path: 'packages/ai/src/cost/cost_gate.ts',
        source:
          'function perThousand(t: WholeTokens): WholeMicros {\n  return wholeMicros(t)\n}\n' +
          'function f(): WholeTokens { return x }\n',
      }
      const problems = checkMintsAreReached([mint, unused])
      return problems.length === 1 && problems[0].includes('wholeTokens has no caller')
    })()
  )
  check(
    '2 a brand nothing names in a type position is a finding',
    (() => {
      const casty = {
        path: 'packages/ai/src/cost/cost_gate.ts',
        source: 'const a = wholeMicros(1)\nconst b = wholeTokens(2)\n',
      }
      return checkMintsAreReached([mint, casty]).length === 2
    })()
  )
  check(
    '2 a declaration in a COMMENT does not count',
    (() => {
      const commented = {
        path: 'packages/ai/src/cost/cost_gate.ts',
        source: 'const a = wholeMicros(1)\nconst b = wholeTokens(2)\n// function f(): WholeMicros\n',
      }
      return checkMintsAreReached([mint, commented]).length === 2
    })()
  )
  check(
    '2 a PARAMETER position counts as naming the brand',
    (() => {
      const param = {
        path: 'packages/ai/src/cost/cost_gate.ts',
        source:
          'function f(t: WholeTokens) { return wholeTokens(t) }\n' +
          'function g(m: WholeMicros) { return wholeMicros(m) }\n',
      }
      return checkMintsAreReached([mint, param]).length === 0
    })()
  )

  // Rule 3.
  check('3 the clean tree passes', checkMintRoundsUp(clean).length === 0)
  check(
    '3 a `Math.floor` inside the mint module is a finding',
    (() => {
      const down = {
        path: MINT_MODULE,
        source:
          'export function wholeMicros(v) {\n  return Math.floor(v) as WholeMicros\n}\n' +
          'export function wholeTokens(v) {\n  return Math.ceil(v) as WholeTokens\n}\n',
      }
      const problems = checkMintRoundsUp([down])
      return problems.length === 1 && problems[0].includes('Math.floor')
    })()
  )
  check(
    '3 a `Math.trunc` is a finding too',
    one(
      checkMintRoundsUp([
        { path: MINT_MODULE, source: 'const a = Math.trunc(v)\nconst b = Math.ceil(v)\n' },
      ])
    )
  )
  check(
    '3 `Math.floor` NAMED IN A COMMENT is not a finding',
    checkMintRoundsUp([
      {
        path: MINT_MODULE,
        source: '// a Math.floor here would shave\nconst a = Math.ceil(v)\n',
      },
    ]).length === 0
  )
  check(
    '3 a mint module with no `Math.ceil` at all is a finding',
    one(checkMintRoundsUp([{ path: MINT_MODULE, source: 'export const x = 1\n' }]))
  )
  check(
    '3 a `Math.floor` in ANOTHER file is not rule 3’s business',
    checkMintRoundsUp([
      mint,
      { path: 'packages/ai/src/cost/cost_gate.ts', source: 'const a = Math.floor(x)' },
    ]).length === 0
  )
  check(
    '3 the message names the line',
    checkMintRoundsUp([
      { path: MINT_MODULE, source: 'const a = Math.ceil(v)\n\nconst b = Math.floor(v)\n' },
    ])[0].includes(':3:')
  )

  // All three.
  check('all pass over the clean tree', auditMoneyMint(clean).length === 0)
  check(
    'the three rules report together',
    auditMoneyMint([
      { path: MINT_MODULE, source: 'export const nothing = 1\n' },
      { path: 'packages/ai/src/a.ts', source: 'const x = y as WholeMicros' },
    ]).length === 4
  )

  console.log(`check-ai-money-mint self-test: ${pass}/${pass + fail} cases passed`)
  if (fail > 0) process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--self-test')) selfTest()
  else run()
}
