#!/usr/bin/env node
// check-ai-round-admission-mint: the dial cannot turn before the round is admitted.
//
// D2-I2 (C2): "The dial cannot be turned before the round is admitted, and what a re-sent turn
// costs is decided field by field."
//
// ## WHAT THE COMPILER DOES, AND IT IS MOST OF THIS INVARIANT
//
// `deps.usage.calls += 1` above the gate fails three ways at once and all three are the compiler's:
// the TYPE is gone (`ToolLoopUsage` no longer exists), the property is a getter with no setter, and
// `record` demands a `RoundAdmission` that does not exist until `admitRound` has returned. A
// structurally identical `{ calls: 0, extraPromptChars: 0 }` is not assignable to a class with `#`
// private fields either. None of that needs a scan.
//
// ## WHAT IT DOES NOT, which is this file's subject
//
//   1. A CAST. `as RoundAdmission` compiles anywhere, and a forged token turns the interlock back
//      into a comment. Same hole as every nominal type in this package, measured in D12 against a
//      claim of mine that a private field closes it.
//   2. THE ORDER ITSELF. The token makes it impossible to record before the gate has RETURNED, and
//      it says nothing about whether the gate is still the gate: an `admitRound` that stopped
//      consulting `onBeforeRound` would mint a token over nothing, and every call site would still
//      typecheck and still read as interlocked. Rule 2.
//   3. THE SECOND GATE'S TIE TO THE FIRST. `admitRoundCalls` takes the token so a call admission
//      for an unadmitted round has no value to pass, and nothing in the type system requires that
//      parameter to exist. Rule 3.
//
// WHY RULE 2 IS A TEXT RULE AND NOT A SPEC. There IS a spec: a round the limiter denies is not
// billed as a dial. What the spec cannot see is the round-one case, where the gate deliberately
// does not consult the limiter, so a body that consulted it for NO round would pass a spec driven
// by a denial on round two and would pass this rule's count only if the `>= 2` guard were read as
// well. Both are held.
//
// Pure auditors exported for the self-test and the mutant corpus.

import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { trackedFiles } from './lib/tracked-files.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** The one module allowed to mint a round admission. */
export const LOOP_MODULE = 'packages/ai/src/tools/tool_loop.ts'

export const BRAND = 'ROUND_ADMITTED'
export const TYPE = 'RoundAdmission'
export const GATE = 'admitRound'
export const CALL_GATE = 'admitRoundCalls'

/** Blank comments and string literals, so neither carries a finding nor hides one. */
export function stripCommentsAndStrings(text) {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/\/\*[\s\S]*?\*\//g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, '')
    .replace(/'(?:[^'\\\n]|\\.)*'/g, (hit) => `'${' '.repeat(Math.max(0, hit.length - 2))}'`)
    .replace(/"(?:[^"\\\n]|\\.)*"/g, (hit) => `"${' '.repeat(Math.max(0, hit.length - 2))}"`)
    .replace(/`(?:[^`\\]|\\.)*`/g, (hit) => '`' + ' '.repeat(Math.max(0, hit.length - 2)) + '`')
}

/** Rule 1: the brand and the cast belong to the loop, and the loop casts exactly once. */
export function checkTheTokenHasOneMint(files) {
  const problems = []
  const loop = files.find((file) => file.path === LOOP_MODULE)
  if (loop === undefined) {
    problems.push(
      `${LOOP_MODULE} is not in the scanned set, so this guard would report OK having examined ` +
        'nothing. It owns the token, the gate and the dial.'
    )
    return problems
  }
  for (const file of files) {
    const bare = stripCommentsAndStrings(file.source)
    const casts = [...bare.matchAll(new RegExp(`as ${TYPE}\\b`, 'g'))]
    if (file.path === LOOP_MODULE) {
      if (casts.length !== 1) {
        problems.push(
          `${LOOP_MODULE}: ${casts.length} cast(s) to \`${TYPE}\` and there must be exactly ONE, ` +
            `the mint inside \`${GATE}\`. Zero means the gate stopped minting and every ` +
            'recording site is dead code; two means there is a second route to a token, which is ' +
            'the interlock turned back into a comment.'
        )
      }
      continue
    }
    if (casts.length > 0) {
      problems.push(
        `${file.path}: casts to \`${TYPE}\`. The token's whole job is to be unobtainable before ` +
          `the gate has returned, so a forged one puts the dial back above the limiter: a round ` +
          'the limiter DENIED would be billed as a provider call that never happened.'
      )
    }
    if (new RegExp(`\\b${BRAND}\\b`).test(bare)) {
      problems.push(
        `${file.path}: names the brand symbol \`${BRAND}\`, declared non-exported in ` +
          `${LOOP_MODULE} precisely so the token cannot be written by hand.`
      )
    }
  }
  return problems
}

/** Rule 2: the gate is still a gate, and the dial's mutator still demands its token. */
export function checkTheGateStillGates(files) {
  const problems = []
  const loop = files.find((file) => file.path === LOOP_MODULE)
  if (loop === undefined) return problems
  const bare = stripCommentsAndStrings(loop.source)

  const gate = new RegExp(
    `async function ${GATE}\\([^)]*\\): Promise<${TYPE}> \\{([\\s\\S]*?)\\n\\}`
  ).exec(bare)
  if (gate === null) {
    problems.push(
      `${LOOP_MODULE}: no \`async function ${GATE}(...): Promise<${TYPE}> {\`. It is the sole ` +
        'producer of an admission; if it moved, move this guard with it rather than leaving the ' +
        'rule green over nothing.'
    )
    return problems
  }
  const body = gate[1] ?? ''
  if (!body.includes('deps.onBeforeRound')) {
    problems.push(
      `${LOOP_MODULE}: \`${GATE}\` does not consult \`deps.onBeforeRound\`. A gate that stopped ` +
        'asking mints a token over nothing, and every call site still typechecks and still reads ' +
        'as interlocked: the denial-of-wallet rail would simply stop counting upstream calls.'
    )
  }
  if (!/round >= 2/.test(body)) {
    problems.push(
      `${LOOP_MODULE}: \`${GATE}\` does not carry the \`round >= 2\` condition. Round one is ` +
        'admitted without asking, deliberately, because the request-level limit has already run ' +
        'by the time this producer is built; a body that asked for every round would make every ' +
        'chat request pay two limiter round trips, and one that asked for none would pass a spec ' +
        'driven by a round-two denial.'
    )
  }
  if (!new RegExp(`record\\(admission: ${TYPE}, appendedChars: number\\): void`).test(bare)) {
    problems.push(
      `${LOOP_MODULE}: the dial's mutator is not \`record(admission: ${TYPE}, appendedChars: ` +
        'number)`. The token parameter IS the interlock: drop it and recording above the gate ' +
        'becomes writable again, with nothing in the build to say so.'
    )
  }
  return problems
}

/** Rule 3: the second gate takes the first one's token. */
export function checkTheCallGateTakesTheToken(files) {
  const problems = []
  const loop = files.find((file) => file.path === LOOP_MODULE)
  if (loop === undefined) return problems
  const bare = stripCommentsAndStrings(loop.source)

  if (!new RegExp(`function ${CALL_GATE}\\(\\s*admission: ${TYPE},`).test(bare)) {
    problems.push(
      `${LOOP_MODULE}: \`${CALL_GATE}\` does not take an \`admission: ${TYPE}\` first. The two ` +
        'gates sit on opposite sides of the pump, because the limiter must answer before the ' +
        'provider is dialed and the call count does not exist until the round has streamed, so ' +
        'the analysis’s single function is not writable. The token is what ties them: a call ' +
        'admission for a round the limiter never let through has no value to pass.'
    )
  }
  // ANTI-INERT, and it is a rule rather than a remark: the ceiling has to be gone from the run
  // loop, because that is the line that made a round half-appliable. A `totalToolCalls` compared
  // inside the execution loop is the shipped defect whatever else is true.
  const runLoop = /for \(const plan of planned\) \{([\s\S]*?)\n      \}/.exec(bare)
  if (runLoop !== null && /maxToolCallsPerRequest/.test(runLoop[1] ?? '')) {
    problems.push(
      `${LOOP_MODULE}: the run loop still compares against \`maxToolCallsPerRequest\`. That is ` +
        'the line that half-applied a round: by the time it threw, every earlier `plan.run()` of ' +
        'the same round had already run its effect. The decision belongs above the whole-round ' +
        'scan, in `' +
        CALL_GATE +
        '`.'
    )
  }
  return problems
}

/** All three rules over one corpus. */
export function auditRoundAdmission(files) {
  return [
    ...checkTheTokenHasOneMint(files),
    ...checkTheGateStillGates(files),
    ...checkTheCallGateTakesTheToken(files),
  ]
}

function run() {
  const files = trackedFiles(repoRoot, {
    subject: 'ai src and tests (D2-I2)',
    dirs: ['packages/ai/src', 'packages/ai/tests'],
  }).map((rel) => ({ path: rel, source: readFileSync(join(repoRoot, rel), 'utf8') }))

  const problems = auditRoundAdmission(files)
  if (problems.length > 0) {
    console.error(
      `check-ai-round-admission-mint: ${problems.length} D2-I2 violation(s):\n  ` +
        problems.join('\n  ')
    )
    process.exit(1)
  }
  console.log(
    `check-ai-round-admission-mint: OK (${files.length} AI file(s); one mint inside \`${GATE}\`, ` +
      `which still consults the limiter, and \`${CALL_GATE}\` takes its token).`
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

  const loopSource =
    `declare const ${BRAND}: unique symbol\n` +
    `export type ${TYPE} = { readonly [${BRAND}]: 'round' }\n` +
    'export class ToolLoopDial {\n  #calls = 0\n' +
    `  record(admission: ${TYPE}, appendedChars: number): void {\n` +
    '    void admission\n    this.#calls += 1\n    void appendedChars\n  }\n}\n' +
    `async function ${GATE}(round: number, deps: ToolLoopDeps): Promise<${TYPE}> {\n` +
    '  if (round >= 2 && deps.onBeforeRound) {\n    await deps.onBeforeRound(round)\n  }\n' +
    `  return {} as ${TYPE}\n}\n` +
    `function ${CALL_GATE}(\n  admission: ${TYPE},\n  options: Options\n): AIToolCall[] {\n` +
    '  void admission\n  return [...options.calls]\n}\n' +
    'async function run() {\n      for (const plan of planned) {\n' +
    '        const result = await plan.run()\n        void result\n      }\n}\n'
  const corpus = (overrides = {}) => [
    { path: LOOP_MODULE, source: overrides.loop ?? loopSource },
    {
      path: 'packages/ai/src/chat/ai_chat_controller.ts',
      source: overrides.caller ?? 'toolDial = new ToolLoopDial()\n',
    },
  ]

  check('the clean corpus passes', auditRoundAdmission(corpus()).length === 0)

  check(
    '1 A FORGED TOKEN OUTSIDE THE LOOP FAILS, which is the interlock turned into a comment',
    checkTheTokenHasOneMint(corpus({ caller: `dial.record({} as ${TYPE}, 0)\n` })).some((p) =>
      p.includes('billed as a provider call that never happened')
    )
  )
  check(
    '1 the brand symbol named elsewhere fails',
    checkTheTokenHasOneMint(corpus({ caller: `type Mine = { [${BRAND}]: 'round' }\n` })).some((p) =>
      p.includes('names the brand symbol')
    )
  )
  check(
    '1 A SECOND MINT INSIDE THE LOOP FAILS, because the token stops being the gate’s',
    checkTheTokenHasOneMint(
      corpus({ loop: loopSource + `const spare = {} as ${TYPE}\n` })
    ).some((p) => p.includes('2 cast(s)'))
  )
  check(
    '1 ZERO mints fails, because then every recording site is dead code',
    checkTheTokenHasOneMint(
      corpus({ loop: loopSource.replace(`  return {} as ${TYPE}\n`, '  return NOTHING\n') })
    ).some((p) => p.includes('0 cast(s)'))
  )
  check(
    '1 A CAST INSIDE A STRING IS NOT A CAST, which the mutant corpus writes out',
    checkTheTokenHasOneMint(
      corpus({ caller: `const row = { replacement: 'return {} as ${TYPE}' }\n` })
    ).length === 0
  )
  check(
    '1 the loop missing from the set fails',
    auditRoundAdmission([
      { path: 'packages/ai/src/chat/ai_chat_controller.ts', source: 'const x = 1\n' },
    ]).some((p) => p.includes('examined nothing'))
  )

  check(
    '2 A GATE THAT STOPPED ASKING FAILS, which no type and no call site would notice',
    checkTheGateStillGates(
      corpus({
        loop: loopSource.replace(
          '  if (round >= 2 && deps.onBeforeRound) {\n    await deps.onBeforeRound(round)\n  }\n',
          ''
        ),
      })
    ).some((p) => p.includes('does not consult `deps.onBeforeRound`'))
  )
  check(
    '2 a gate that asks for EVERY round fails, because round one is deliberate',
    checkTheGateStillGates(
      corpus({
        loop: loopSource.replace('  if (round >= 2 && deps.onBeforeRound) {', '  if (deps.onBeforeRound) {'),
      })
    ).some((p) => p.includes('`round >= 2` condition'))
  )
  check(
    '2 THE MUTATOR LOSING ITS TOKEN PARAMETER FAILS, which is the interlock itself',
    checkTheGateStillGates(
      corpus({
        loop: loopSource.replace(
          `  record(admission: ${TYPE}, appendedChars: number): void {`,
          '  record(appendedChars: number): void {'
        ),
      })
    ).some((p) => p.includes('token parameter IS the interlock'))
  )
  check(
    '2 the gate missing entirely fails rather than passing over nothing',
    checkTheGateStillGates(
      corpus({ loop: loopSource.replace(`async function ${GATE}(`, 'async function other(') })
    ).some((p) => p.includes(`no \`async function ${GATE}`))
  )

  check(
    '3 THE CALL GATE WITHOUT THE TOKEN FAILS, which is the tie the analysis folded away',
    checkTheCallGateTakesTheToken(
      corpus({
        loop: loopSource.replace(
          `function ${CALL_GATE}(\n  admission: ${TYPE},\n  options: Options\n)`,
          `function ${CALL_GATE}(\n  options: Options\n)`
        ),
      })
    ).some((p) => p.includes('has no value to pass'))
  )
  check(
    '3 ANTI-INERT: the ceiling back in the run loop fails, which is the half-apply',
    checkTheCallGateTakesTheToken(
      corpus({
        loop: loopSource.replace(
          '        const result = await plan.run()\n',
          '        if (total > maxToolCallsPerRequest) throw new AIException()\n        const result = await plan.run()\n'
        ),
      })
    ).some((p) => p.includes('half-applied a round'))
  )
  check(
    '3 a ceiling mentioned OUTSIDE the run loop is not a finding',
    checkTheCallGateTakesTheToken(
      corpus({ loop: loopSource + 'const cap = maxToolCallsPerRequest\n' })
    ).length === 0
  )

  console.log(`check-ai-round-admission-mint self-test: ${pass}/${pass + fail} cases passed`)
  if (fail > 0) process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--self-test')) selfTest()
  else run()
}
