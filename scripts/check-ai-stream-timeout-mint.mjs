#!/usr/bin/env node
// check-ai-stream-timeout-mint: the streamed deadline has one mint, and no site forges one.
//
// D2-I4 (C4): "A streamed call's deadline is a minted positive number, and every Redis command in
// the companion tick is bounded."
//
// ## WHAT THE COMPILER DOES AND WHAT IT DOES NOT, so this file does not claim either
//
// The compiler closes the shape: `StreamExtensionOptions.timeoutMs` is required and branded, so the
// conditional spread the defect wore (`...(options.timeoutMs !== undefined ? { timeoutMs } : {})`)
// has nothing to be, a `number` is not assignable, and `0` is not assignable. Every call site is
// named by `tsc`, which is how the two production ones and fifteen spec files were found.
//
// What it does not close is a CAST. `as StreamTimeoutMs` asks only for sufficient overlap and a
// brand on a primitive gives it, so the cast compiles anywhere, which is the same hole
// `AdmittedPayload`, `SeamProblem`, `FenceCrossed` and `AiIdempotencyScope` all have. D12 measured
// that one of mine in the other direction and found a claim that a private field makes a cast
// impossible: it does not, it only makes a literal unassignable. So rule 1 is load-bearing rather
// than decoration, and this header does not say the type closes the class.
//
// Three rules:
//
//   1. THE BRAND AND THE CAST LIVE IN THE MINTING MODULE ONLY. `as StreamTimeoutMs`, the brand
//      symbol and a `StreamTimeoutMs` type assertion anywhere else is the forged deadline. A string
//      literal cannot launder it, because the strip blanks quotes as well as comments: D9 measured
//      a guard going red over the mutant corpus quoting the spelling it forbids, and the answer
//      there was that a cast inside a string is not a cast anywhere.
//   2. ANTI-INERT, AND IT IS A RULE RATHER THAN A REMARK. The mint exists, it is the only function
//      returning a `StreamTimeoutMs`, and it carries both a floor and a ceiling. A mint that
//      stopped clamping satisfies rule 1 vacuously while handing back whatever a host wrote, and
//      the whole point is that `0` and `NaN` are unobtainable, because core reads `if (!timeoutMs)`
//      and takes the identical untimed path for either.
//   3. THE SPINE'S OPTION IS REQUIRED AND UNCONDITIONAL. `timeoutMs` on `StreamExtensionOptions`
//      carries no `?`, and the `runExtension` call passes it without a spread. This is the rule the
//      compiler already enforces, held here for ONE reason that is not redundancy: a later wave
//      restoring the `?` makes `tsc` clean again at every call site, since every site now passes a
//      value, so the compiler would say nothing at all about the field going optional. The guard
//      is red the moment the `?` comes back.
//
// WHAT THIS CANNOT DO. It reads text, so a deadline assembled through a helper that itself casts
// inside the minting module is invisible, which is why the module is one function long. And it says
// nothing about whether the DEFAULT is a good number: ten minutes is this package's own figure for
// "a leaked connection whatever it is waiting for", and no scan can judge that.
//
// Pure auditors exported for the self-test and the mutant corpus.

import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { trackedFiles } from './lib/tracked-files.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** The one module allowed to produce a `StreamTimeoutMs`. */
export const MINT_MODULE = 'packages/ai/src/config/stream_timeout.ts'

/** The module declaring the spine's options bag. */
export const SPINE_MODULE = 'packages/ai/src/stream/stream_extension.ts'

export const BRAND = 'STREAM_TIMEOUT'
export const TYPE = 'StreamTimeoutMs'
export const MINT = 'resolveStreamTimeoutMs'

/**
 * Blank comments AND string literals, so neither can carry a finding or hide one.
 *
 * The string half is D9-I8's lesson applied before it costs a run: the mutant corpus writes a
 * defect out as TEXT, so a rule reading for `as StreamTimeoutMs` would go red over the row that
 * exists to prove it works. A cast inside a string literal is not a cast anywhere, because the
 * compiler reads six words of text.
 */
export function stripCommentsAndStrings(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, '')
    .replace(/'(?:[^'\\\n]|\\.)*'/g, (hit) => `'${' '.repeat(Math.max(0, hit.length - 2))}'`)
    .replace(/"(?:[^"\\\n]|\\.)*"/g, (hit) => `"${' '.repeat(Math.max(0, hit.length - 2))}"`)
    .replace(/`(?:[^`\\]|\\.)*`/g, (hit) => '`' + ' '.repeat(Math.max(0, hit.length - 2)) + '`')
}

/** Rule 1: the brand and the cast are the minting module's and nobody else's. */
export function checkTheBrandDoesNotTravel(files) {
  const problems = []
  for (const file of files) {
    if (file.path === MINT_MODULE) continue
    const bare = stripCommentsAndStrings(file.source)
    if (new RegExp(`as ${TYPE}\\b`).test(bare)) {
      problems.push(
        `${file.path}: casts to \`${TYPE}\`. The brand is nominal and an \`as\` only asks for ` +
          `sufficient overlap, so this is a forged deadline: the point of the type is that \`0\` ` +
          `and \`NaN\` are unobtainable, and a cast makes both obtainable again. Call ` +
          `\`${MINT}\` from ${MINT_MODULE}.`
      )
    }
    if (new RegExp(`\\b${BRAND}\\b`).test(bare)) {
      problems.push(
        `${file.path}: names the brand symbol \`${BRAND}\`. It is declared non-exported in ` +
          `${MINT_MODULE} precisely so that no other module can write the shape by hand.`
      )
    }
    if (new RegExp(`<${TYPE}>`).test(bare)) {
      problems.push(
        `${file.path}: uses a \`<${TYPE}>\` type assertion, which is the cast respelled.`
      )
    }
  }
  return problems
}

/** Rule 2: the mint exists, is sole, and clamps in both directions. */
export function checkTheMintIsSoleAndClamps(files) {
  const problems = []
  const mint = files.find((file) => file.path === MINT_MODULE)
  if (mint === undefined) {
    problems.push(
      `${MINT_MODULE} is not in the scanned set, so this guard would report OK having examined ` +
        'nothing. It is the only module allowed to produce a deadline.'
    )
    return problems
  }
  const bare = stripCommentsAndStrings(mint.source)

  const signature = new RegExp(`export function ${MINT}\\([^)]*\\): ${TYPE} \\{`)
  if (!signature.test(bare)) {
    problems.push(
      `${MINT_MODULE}: no \`export function ${MINT}(...): ${TYPE} {\`. It is the sole mint; if it ` +
        'moved, move this guard with it rather than leaving the rule green over nothing.'
    )
    return problems
  }
  const returners = [...bare.matchAll(new RegExp(`\\): ${TYPE}\\b`, 'g'))]
  if (returners.length !== 1) {
    problems.push(
      `${MINT_MODULE}: ${returners.length} function(s) declare they return \`${TYPE}\` and the ` +
        'mint must be sole. A second producer is a second set of rules about what a deadline may ' +
        'be, which is how the config validator and the conformance harness came to disagree ' +
        'about a version number.'
    )
  }
  for (const [guard, why] of [
    [
      'Math.max',
      'a FLOOR, so the value can never be falsy. Without it core’s `if (!timeoutMs)` takes ' +
        'the untimed path and the brand promises a deadline the kernel ignores',
    ],
    [
      'Math.min',
      'a CEILING, so a host cannot configure a wait past the one this package already calls a ' +
        'leaked connection',
    ],
  ]) {
    if (!bare.includes(guard)) {
      problems.push(
        `${MINT_MODULE}: the mint has no \`${guard}\`. It must apply ${why}. A mint that stopped ` +
          'clamping satisfies rule 1 vacuously while handing back whatever a host wrote.'
      )
    }
  }
  return problems
}

/** Rule 3: the spine's option stays required, and the kernel call stays unconditional. */
export function checkTheSpineOptionIsRequired(files) {
  const problems = []
  const spine = files.find((file) => file.path === SPINE_MODULE)
  if (spine === undefined) {
    problems.push(`${SPINE_MODULE} is not in the scanned set, so rule 3 would pass over nothing.`)
    return problems
  }
  const bare = stripCommentsAndStrings(spine.source)

  if (!new RegExp(`\\n  timeoutMs: ${TYPE}\\n`).test(bare)) {
    problems.push(
      `${SPINE_MODULE}: \`StreamExtensionOptions.timeoutMs\` is not declared \`timeoutMs: ${TYPE}\`. ` +
        'THE COMPILER WILL NOT SAY SO IF THE `?` COMES BACK, which is this rule’s only reason ' +
        'to exist: every call site now passes a value, so making the field optional again leaves ' +
        '`tsc` clean everywhere and the conditional spread reachable again.'
    )
  }
  if (/\.\.\.\(options\.timeoutMs/.test(bare)) {
    problems.push(
      `${SPINE_MODULE}: the deadline is spread in conditionally. That spread IS the defect: it ` +
        'asked whether a deadline existed, and on every deployment that had not configured one ' +
        'the answer was no, so the call had no stop but a client hanging up while it held a token ' +
        'reservation and a currency hold.'
    )
  }
  if (!/timeoutMs: options\.timeoutMs,/.test(bare)) {
    problems.push(
      `${SPINE_MODULE}: the \`runExtension\` options do not pass \`timeoutMs: options.timeoutMs\`. ` +
        'A required field the spine never forwards is a deadline resolved, validated, branded and ' +
        'read by nobody, which is this corpus’s commonest defect shape.'
    )
  }
  return problems
}

/** All three rules over one corpus. */
export function auditStreamTimeoutMint(files) {
  return [
    ...checkTheBrandDoesNotTravel(files),
    ...checkTheMintIsSoleAndClamps(files),
    ...checkTheSpineOptionIsRequired(files),
  ]
}

function run() {
  const files = trackedFiles(repoRoot, {
    subject: 'ai src and tests (D2-I4)',
    dirs: ['packages/ai/src', 'packages/ai/tests'],
  }).map((rel) => ({ path: rel, source: readFileSync(join(repoRoot, rel), 'utf8') }))

  const problems = auditStreamTimeoutMint(files)
  if (problems.length > 0) {
    console.error(
      `check-ai-stream-timeout-mint: ${problems.length} D2-I4 violation(s):\n  ` +
        problems.join('\n  ')
    )
    process.exit(1)
  }
  console.log(
    `check-ai-stream-timeout-mint: OK (${files.length} AI file(s); \`${TYPE}\` is minted only by ` +
      `\`${MINT}\`, which clamps both ways, and the spine's option is required and forwarded).`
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

  const mintSource =
    `declare const ${BRAND}: unique symbol\n` +
    `export type ${TYPE} = number & { readonly [${BRAND}]: 'ms' }\n` +
    `export function ${MINT}(configured: number | undefined): ${TYPE} {\n` +
    `  if (typeof configured !== 'number') return DEFAULT as ${TYPE}\n` +
    `  return Math.min(Math.max(configured, MIN), MAX) as ${TYPE}\n}\n`
  const spineSource =
    'export interface StreamExtensionOptions {\n' +
    '  label: string\n' +
    `  timeoutMs: ${TYPE}\n` +
    '}\n' +
    'async function go(options: StreamExtensionOptions) {\n' +
    '  await this.#runExtension(fn, {\n    label: options.label,\n' +
    '    timeoutMs: options.timeoutMs,\n  })\n}\n'
  const corpus = (overrides = {}) => [
    { path: MINT_MODULE, source: overrides.mint ?? mintSource },
    { path: SPINE_MODULE, source: overrides.spine ?? spineSource },
    { path: 'packages/ai/src/chat/ai_chat_controller.ts', source: overrides.caller ?? `${MINT}(ai?.timeoutMs)\n` },
  ]

  check('the clean corpus passes', auditStreamTimeoutMint(corpus()).length === 0)

  check(
    '1 A CAST OUTSIDE THE MINT FAILS, which is the one route back the type cannot close',
    checkTheBrandDoesNotTravel(
      corpus({ caller: `const t = (ai?.timeoutMs ?? 0) as ${TYPE}\n` })
    ).some((p) => p.includes('forged deadline'))
  )
  check(
    '1 the brand symbol named elsewhere fails',
    checkTheBrandDoesNotTravel(
      corpus({ caller: `type Mine = number & { [${BRAND}]: 'ms' }\n` })
    ).some((p) => p.includes('names the brand symbol'))
  )
  check(
    '1 the angle-bracket assertion fails too, because it is the cast respelled',
    checkTheBrandDoesNotTravel(corpus({ caller: `const t = <${TYPE}>raw\n` })).some((p) =>
      p.includes('type assertion')
    )
  )
  check(
    '1 A CAST INSIDE A STRING IS NOT A CAST, which is what the mutant corpus writes',
    checkTheBrandDoesNotTravel(
      corpus({ caller: `const row = { replacement: 'const t = raw as ${TYPE}' }\n` })
    ).length === 0
  )
  check(
    '1 a cast in a COMMENT is not a cast either',
    checkTheBrandDoesNotTravel(
      corpus({ caller: `// this used to be \`raw as ${TYPE}\`\nconst t = ${MINT}(raw)\n` })
    ).length === 0
  )
  check(
    '1 the minting module may cast, which is the whole arrangement',
    checkTheBrandDoesNotTravel(corpus()).length === 0
  )

  check(
    '2 A MINT WITHOUT A FLOOR FAILS, because then 0 survives it',
    checkTheMintIsSoleAndClamps(
      corpus({
        mint:
          `declare const ${BRAND}: unique symbol\nexport type ${TYPE} = number\n` +
          `export function ${MINT}(c: number | undefined): ${TYPE} {\n  return Math.min(c ?? D, MAX) as ${TYPE}\n}\n`,
      })
    ).some((p) => p.includes('`Math.max`'))
  )
  check(
    '2 a mint without a ceiling fails',
    checkTheMintIsSoleAndClamps(
      corpus({
        mint:
          `declare const ${BRAND}: unique symbol\nexport type ${TYPE} = number\n` +
          `export function ${MINT}(c: number | undefined): ${TYPE} {\n  return Math.max(c ?? D, MIN) as ${TYPE}\n}\n`,
      })
    ).some((p) => p.includes('`Math.min`'))
  )
  check(
    '2 A SECOND PRODUCER FAILS, which is the two-vocabularies shape',
    checkTheMintIsSoleAndClamps(
      corpus({
        mint:
          mintSource +
          `export function alsoResolve(c: number): ${TYPE} {\n  return c as ${TYPE}\n}\n`,
      })
    ).some((p) => p.includes('2 function(s) declare'))
  )
  check(
    '2 the mint missing entirely fails rather than passing over nothing',
    checkTheMintIsSoleAndClamps(
      corpus({ mint: 'export const nothing = 1\n' })
    ).some((p) => p.includes(`no \`export function ${MINT}`))
  )
  check(
    '2 the minting module missing from the set fails',
    auditStreamTimeoutMint([{ path: SPINE_MODULE, source: spineSource }]).some((p) =>
      p.includes('examined nothing')
    )
  )

  check(
    '3 AN OPTIONAL `timeoutMs` FAILS, and the compiler would NOT say so',
    checkTheSpineOptionIsRequired(
      corpus({ spine: spineSource.replace(`timeoutMs: ${TYPE}`, `timeoutMs?: ${TYPE}`) })
    ).some((p) => p.includes('WILL NOT SAY SO'))
  )
  check(
    '3 THE CONDITIONAL SPREAD FAILS, which is the shipped defect',
    checkTheSpineOptionIsRequired(
      corpus({
        spine:
          spineSource.replace(
            '    timeoutMs: options.timeoutMs,\n',
            '    ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),\n'
          ),
      })
    ).some((p) => p.includes('spread IS the defect'))
  )
  check(
    '3 a required field the spine never forwards fails, which is the R4 shape',
    checkTheSpineOptionIsRequired(
      corpus({ spine: spineSource.replace('    timeoutMs: options.timeoutMs,\n', '') })
    ).some((p) => p.includes('read by nobody'))
  )
  check(
    '3 the spine missing from the set fails',
    checkTheSpineOptionIsRequired([{ path: MINT_MODULE, source: mintSource }]).some((p) =>
      p.includes('pass over nothing')
    )
  )

  console.log(`check-ai-stream-timeout-mint self-test: ${pass}/${pass + fail} cases passed`)
  if (fail > 0) process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--self-test')) selfTest()
  else run()
}
