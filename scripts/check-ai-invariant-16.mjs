#!/usr/bin/env node
// check-ai-invariant-16: D4-I9's one scannable half, which is a number having its own reason.
//
// D4-I9 (T9): "The confirmation header is a per-conversation accumulator, and no drop is silent."
//
// WHAT THIS IS NOT. T9's sizing is an HONEST WEAK MECHANISM and the invariant says so in those
// words: no type knows how many live confirmation tokens a conversation accumulates against a 300
// second TTL, and this guard does not pretend to. What it holds is the thing that WAS a defect,
// which is not the value.
//
// THE DEFECT WAS A NUMBER BORROWED FROM ANOTHER DOMAIN. The budget read
// `MAX_TOOL_CONFIRMATIONS_PER_REQUEST = MAX_TOOLS_PER_ROUND`, and argued in its own docblock that
// "a round can never need more confirmations than it is allowed tool calls". That is true of a
// ROUND and false of the thing the header is: a client accumulates tokens across a whole
// conversation and presents what it holds, which the module's own header docblock calls normal
// behaviour. So a per-round tool cap was being spent as a per-conversation authorization budget,
// and lowering the tool cap for a reason that had nothing to do with confirmations would have
// silently tightened it. A literal makes that edit visible; an identifier makes it invisible.
//
// Three rules, and the second and third are the halves that stop the first from being decoration:
//
//   1. THE INITIALIZER IS A NUMERIC LITERAL. Not an identifier, not an expression over one.
//   2. IT HAS READERS. A budget nothing reads is a number nothing enforces, and the rule above
//      would pass over it happily.
//   3. NOTHING ELSE IS DERIVED FROM IT. The re-derivation runs both ways: a tool cap defined as
//      the confirmation budget is the same mistake with the arrow reversed.
//
// `constants.ts` carries NUL bytes, so grep calls it binary and `grep -c` answers while printing
// no lines. This reads it through `readFileSync`, for which a NUL is an ordinary code point.
//
// Pure auditors exported for the self-test and the mutant corpus.

import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { trackedFiles } from './lib/tracked-files.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** The constant D4-I9 renamed, and the file that owns it. */
export const BUDGET = 'MAX_LIVE_TOOL_CONFIRMATIONS'
export const CONSTANTS_MODULE = 'packages/ai/src/config/constants.ts'

/** Strip block and line comments, so a mention in prose is never a finding. */
export function stripComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, '')
}

/** Rule 1: the budget is a numeric literal, declared exactly once. */
export function checkBudgetIsLiteral(files) {
  const problems = []
  const owner = files.find((file) => file.path === CONSTANTS_MODULE)
  if (owner === undefined) {
    problems.push(
      `${CONSTANTS_MODULE} is not in the scanned set, so this guard would report OK having ` +
        'examined nothing. That file carries NUL bytes and grep calls it binary: read it with ' +
        '`readFileSync`, never with a shell grep.'
    )
    return problems
  }
  const bare = stripComments(owner.source)
  const found = [...bare.matchAll(new RegExp(`export const ${BUDGET}\\s*=\\s*([^\\n]+)`, 'g'))]
  if (found.length === 0) {
    problems.push(
      `${CONSTANTS_MODULE}: no \`export const ${BUDGET} =\`. D4-I9 renamed the per-request cap to ` +
        'this name precisely so the rename would force every reader to be revisited; if the name ' +
        'moved again, move this guard with it rather than leaving it green over nothing.'
    )
    return problems
  }
  for (const hit of found) {
    const line = bare.slice(0, hit.index).split('\n').length
    const init = hit[1].trim().replace(/[;,]$/, '')
    if (!/^\d[\d_]*$/.test(init)) {
      problems.push(
        `${CONSTANTS_MODULE}:${line}: ${BUDGET} is initialized with \`${init}\` and D4-I9 requires ` +
          'a numeric literal. It read `MAX_TOOLS_PER_ROUND`, so a per-round tool cap was spent as ' +
          'a per-conversation authorization budget and lowering one would have silently tightened ' +
          'the other. A number with its own reason is the mechanism; the value is not.'
      )
    }
  }
  return problems
}

/** Rule 2, anti-inert: something reads the budget. */
export function checkBudgetHasReaders(files) {
  const readers = new Set()
  for (const { path, source } of files) {
    if (path === CONSTANTS_MODULE) continue
    if (stripComments(source).includes(BUDGET)) readers.add(path)
  }
  if (readers.size > 0) return []
  return [
    `${BUDGET} has no reader in packages/ai/src, so the budget is a number nothing enforces and ` +
      'rule 1 would pass over a constant with no effect at all.',
  ]
}

/** Rule 3: nothing is derived FROM the budget, which is the same re-derivation reversed. */
export function checkNothingDerivesFromBudget(files) {
  const problems = []
  for (const { path, source } of files) {
    const bare = stripComments(source)
    for (const hit of bare.matchAll(
      new RegExp(`const\\s+(\\w+)\\s*(?::[^=]+)?=\\s*${BUDGET}\\s*$`, 'gm')
    )) {
      const line = bare.slice(0, hit.index).split('\n').length
      problems.push(
        `${path}:${line}: \`${hit[1]}\` is defined as ${BUDGET}. That is the defect D4-I9 removed ` +
          'with the arrow reversed: two quantities in different domains sharing one number, with ' +
          'only a name between them, so a change made for one silently moves the other.'
      )
    }
  }
  return problems
}

/** All three over one file set. */
export function auditConfirmationBudget(files) {
  return [
    ...checkBudgetIsLiteral(files),
    ...checkBudgetHasReaders(files),
    ...checkNothingDerivesFromBudget(files),
  ]
}

function run() {
  const files = trackedFiles(repoRoot, {
    subject: 'ai src (D4-I9)',
    dirs: ['packages/ai/src'],
  }).map((rel) => ({ path: rel, source: readFileSync(join(repoRoot, rel), 'utf8') }))

  const problems = auditConfirmationBudget(files)
  if (problems.length > 0) {
    console.error(
      `check-ai-invariant-16: ${problems.length} D4-I9 violation(s):\n  ` + problems.join('\n  ')
    )
    process.exit(1)
  }
  console.log(
    `check-ai-invariant-16: OK (${files.length} AI source file(s); ${BUDGET} is a numeric ` +
      'literal, is read, and nothing is derived from it).'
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

  const owner = (init) => ({
    path: CONSTANTS_MODULE,
    source: `export const MAX_TOOLS_PER_ROUND = 8\nexport const ${BUDGET} = ${init}\n`,
  })
  const reader = {
    path: 'packages/ai/src/tools/tool_confirmation.ts',
    source: `import { ${BUDGET} } from '../config/constants.js'\nif (n > ${BUDGET}) {}\n`,
  }
  const clean = [owner('32'), reader]

  check('1 a numeric literal passes', checkBudgetIsLiteral(clean).length === 0)
  check(
    '1 an underscored literal passes',
    checkBudgetIsLiteral([owner('1_000'), reader]).length === 0
  )
  check(
    '1 an identifier fails, and the message names it',
    checkBudgetIsLiteral([owner('MAX_TOOLS_PER_ROUND'), reader])[0].includes('MAX_TOOLS_PER_ROUND')
  )
  check(
    '1 an expression over an identifier fails',
    checkBudgetIsLiteral([owner('MAX_TOOLS_PER_ROUND * 4'), reader]).length === 1
  )
  check(
    '1 the constant missing entirely fails rather than passing over nothing',
    checkBudgetIsLiteral([
      { path: CONSTANTS_MODULE, source: 'export const OTHER = 1\n' },
      reader,
    ]).some((p) => p.includes('no `export const'))
  )
  check(
    '1 the OWNER missing from the set fails, which is the binary-file trap',
    checkBudgetIsLiteral([reader]).some((p) => p.includes('examined nothing'))
  )
  check(
    '1 a declaration in a COMMENT is not a declaration',
    checkBudgetIsLiteral([
      {
        path: CONSTANTS_MODULE,
        source: `// export const ${BUDGET} = MAX_TOOLS_PER_ROUND\nexport const ${BUDGET} = 32\n`,
      },
      reader,
    ]).length === 0
  )

  check('2 a reader passes', checkBudgetHasReaders(clean).length === 0)
  check('2 ANTI-INERT: no reader fails', checkBudgetHasReaders([owner('32')]).length === 1)
  check(
    '2 a mention in a COMMENT is not a reader',
    checkBudgetHasReaders([
      owner('32'),
      { path: 'packages/ai/src/a.ts', source: `// ${BUDGET} used to live here\n` },
    ]).length === 1
  )

  check('3 nothing derived passes', checkNothingDerivesFromBudget(clean).length === 0)
  check(
    '3 a constant defined AS the budget fails',
    checkNothingDerivesFromBudget([
      owner('32'),
      { path: 'packages/ai/src/a.ts', source: `const MAX_TOOLS_PER_ROUND = ${BUDGET}\n` },
    ]).some((p) => p.includes('MAX_TOOLS_PER_ROUND'))
  )
  check(
    '3 merely READING it is not deriving from it',
    checkNothingDerivesFromBudget([owner('32'), reader]).length === 0
  )

  check('all pass over the clean set', auditConfirmationBudget(clean).length === 0)
  check(
    'the rules report together',
    // TWO: the identifier initializer, and the absent reader. Rule 3 is not exercised,
    // which is said out loud so the count is derived rather than guessed.
    auditConfirmationBudget([owner('MAX_TOOLS_PER_ROUND')]).length === 2
  )

  console.log(`check-ai-invariant-16 self-test: ${pass}/${pass + fail} cases passed`)
  if (fail > 0) process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--self-test')) selfTest()
  else run()
}
