#!/usr/bin/env node
// check-ai-pump-single-exit: the pump has one way to set a reason, and leaving it cancels the
// provider call.
//
// D2-I7 (C6): "The pump has one way to set a reason, and leaving it cancels the provider call."
//
// ## WHAT THE COMPILER DOES, which is most of this invariant
//
// `StreamRun.reason` is a getter over `#reason`, so all eight of the assignments this repaired
// stop compiling and there is no third way to record a reason. That half needs no scan, and it is
// what named every site: `tsc` reported the eight.
//
// ## WHAT IT CANNOT SEE IS WHERE A METHOD IS CALLED FROM
//
// `noteReason` records without cancelling, which is right for the three sites outside the pump and
// wrong inside it. Nothing in a type says so. Inside the pump, recording without aborting
// `run.budget` leaves the provider call running: `break` stops CONSUMING a `for await`, and an
// HTTP stream nobody is consuming is an HTTP stream still arriving. The output gate had refused
// those bytes as a leak and the provider went on sending them, metered, to a socket that would
// never see them.
//
// So rule 1 is the invariant's own: no `noteReason(` inside `#pump`'s body.
//
// ## THE MUTANT IS CAUGHT TWICE AND THAT IS DELIBERATE
//
// C6 asks for the restored `noteReason` exit to redden a behavioural spec AND this scan. The spec
// is the one that says what goes wrong (a producer recording its own signal in a `finally`), and
// this says it in one line at build time. The spec's FIRST version was inert, recording after a
// loop a breaking pump never reaches and falling back with `??` onto a value that was true either
// way, and the plant survived it. A guard that is red in one line is what makes that kind of
// mistake cheap to find.
//
// ## WHAT THIS CANNOT DO
//
// It reads text over one method. A helper called from `#pump` that itself calls `noteReason` is
// outside its reach, and `#onStopFragment` is deliberately NOT such a case: it calls `endPump`,
// because a stop frame that aborts IS an exit from the pump, which is a divergence from the
// analysis's count of four outside sites and is written down where the call is.
//
// Pure auditors exported for the self-test and the mutant corpus.

import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** The module that owns the run, the pump and both mutators. */
export const SPINE = 'packages/ai/src/stream/stream_extension.ts'

export const PUMP = '#pump'
export const EXIT = 'endPump'
export const NOTE = 'noteReason'

/** Strip comments, so prose about `noteReason` is never a call. */
export function stripComments(text) {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/\/\*[\s\S]*?\*\//g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, '')
}

/**
 * One member's body, from its opener to the next member at the same indent.
 *
 * By member openers rather than by balancing braces, for the reason the sibling guards give: a
 * brace counter over a file with template literals and object literals in default arguments is a
 * parser, and a parser that is slightly wrong reports the wrong body.
 */
export function memberBody(source, name) {
  const open = new RegExp(`^ {2}(?:async )?${name}\\(`, 'm').exec(source)
  if (open === null) return null
  const rest = source.slice(open.index + open[0].length)
  const next = /^ {2}(?:async )?[#A-Za-z_][\w]*\s*\(/m.exec(rest)
  return next === null ? rest : rest.slice(0, next.index)
}

/** Rule 1: the pump never records without cancelling. */
export function checkThePumpNeverNotes(files) {
  const problems = []
  const spine = files.find((file) => file.path === SPINE)
  if (spine === undefined) {
    problems.push(
      `${SPINE} is not in the scanned set, so this guard would report OK having examined ` +
        'nothing. It owns the pump and both mutators.'
    )
    return problems
  }
  const bare = stripComments(spine.source)
  const pump = memberBody(bare, PUMP)
  if (pump === null) {
    problems.push(
      `${SPINE}: no \`async ${PUMP}(\` member. It is the subject; if it moved, move this guard ` +
        'with it rather than leaving the rule green over nothing.'
    )
    return problems
  }
  const notes = [...pump.matchAll(new RegExp(`\\b${NOTE}\\(`, 'g'))]
  if (notes.length > 0) {
    problems.push(
      `${SPINE}: \`${PUMP}\` calls \`${NOTE}(\` ${notes.length} time(s). Inside the pump, ` +
        'recording a reason without aborting `run.budget` leaves the provider call running: ' +
        '`break` stops CONSUMING a `for await`, and an HTTP stream nobody is consuming is an ' +
        `HTTP stream still arriving. Use \`${EXIT}(\`, which is the one way out.`
    )
  }
  return problems
}

/** Rule 2: anti-inert. The pump still exits through `endPump`, and the mutators still exist. */
export function checkTheExitsAreStillThere(files) {
  const problems = []
  const spine = files.find((file) => file.path === SPINE)
  if (spine === undefined) return problems
  const bare = stripComments(spine.source)
  const pump = memberBody(bare, PUMP)
  if (pump === null) return problems

  const exits = [...pump.matchAll(new RegExp(`\\b${EXIT}\\(`, 'g'))]
  if (exits.length < 4) {
    problems.push(
      `${SPINE}: \`${PUMP}\` has ${exits.length} \`${EXIT}(\` call(s) and the shipped pump has ` +
        'four exits: a rejected fragment, a failed preamble write, a broken socket write and an ' +
        'exhausted budget. Rule 1 only FORBIDS, so it is satisfied by a pump that records ' +
        'nothing at all, which is a stream that ends with no reason and reads as a clean answer.'
    )
  }
  for (const [mutator, shape] of [
    [EXIT, `${EXIT}(reason: StreamAbortReason): void {`],
    [NOTE, `${NOTE}(reason: StreamAbortReason): void {`],
  ]) {
    if (!bare.includes(`  ${shape}`)) {
      problems.push(
        `${SPINE}: no \`${shape}\` on the run. Both mutators have to exist for the split to mean ` +
          `anything: with only \`${NOTE}\` nothing cancels, and with only \`${EXIT}\` the three ` +
          'sites outside the pump would fire a signal at a provider call that has already ended.'
      )
    }
  }
  return problems
}

/** Rule 3: `endPump` aborts, and `reason` is a getter so nothing else can write one. */
export function checkTheExitCancels(files) {
  const problems = []
  const spine = files.find((file) => file.path === SPINE)
  if (spine === undefined) return problems
  const bare = stripComments(spine.source)

  const exit = memberBody(bare, EXIT)
  if (exit === null) return problems // rule 2 has already reported it
  if (!/this\.budget\.abort\(\)/.test(exit)) {
    problems.push(
      `${SPINE}: \`${EXIT}\` does not call \`this.budget.abort()\`. That abort IS the invariant: ` +
        '`run.budget` is the controller composed into the signal the producer is iterating, so ' +
        'aborting it is what tells the adapter to stop reading. Without it this mutator is ' +
        `\`${NOTE}\` with a longer name and the pump has no way out at all.`
    )
  }
  if (!/get reason\(\): StreamAbortReason \| undefined \{/.test(bare)) {
    problems.push(
      `${SPINE}: \`reason\` is not a getter on the run. The getter is what makes the eight ` +
        'shipped assignments stop compiling, so without it the two mutators are a convention ' +
        'and any line in the class can set a reason without cancelling anything.'
    )
  }
  return problems
}

/** All three rules over one corpus. */
export function auditPumpSingleExit(files) {
  return [
    ...checkThePumpNeverNotes(files),
    ...checkTheExitsAreStillThere(files),
    ...checkTheExitCancels(files),
  ]
}

function run() {
  const files = [{ path: SPINE, source: readFileSync(join(repoRoot, SPINE), 'utf8') }]
  const problems = auditPumpSingleExit(files)
  if (problems.length > 0) {
    console.error(
      `check-ai-pump-single-exit: ${problems.length} D2-I7 violation(s):\n  ` + problems.join('\n  ')
    )
    process.exit(1)
  }
  const pump = memberBody(stripComments(files[0].source), PUMP) ?? ''
  console.log(
    `check-ai-pump-single-exit: OK (${[...pump.matchAll(new RegExp(`\\b${EXIT}\\(`, 'g'))].length} ` +
      `pump exit(s), all through \`${EXIT}\`, which cancels; \`reason\` is a getter).`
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

  const RUN =
    'class StreamRun {\n' +
    '  get reason(): StreamAbortReason | undefined {\n    return this.#reason\n  }\n\n' +
    `  ${EXIT}(reason: StreamAbortReason): void {\n` +
    '    if (this.#reason !== undefined) return\n    this.#reason = reason\n' +
    '    this.budget.abort()\n  }\n\n' +
    `  ${NOTE}(reason: StreamAbortReason): void {\n` +
    '    if (this.#reason !== undefined) return\n    this.#reason = reason\n  }\n}\n'
  const PUMP_BODY =
    `      if (admitted === null) {\n        run.${EXIT}('fragment_rejected')\n        break\n      }\n` +
    `      if (!(await this.#writePreamble(run))) {\n        run.${EXIT}('client_disconnect')\n        break\n      }\n` +
    `      } catch {\n        run.${EXIT}('client_disconnect')\n        break\n      }\n` +
    `      if (run.pipeline.budgetExhausted) {\n        run.${EXIT}('budget')\n        break\n      }\n`
  const spine = (pumpBody = PUMP_BODY, runSource = RUN) => [
    {
      path: SPINE,
      source:
        runSource +
        'class S {\n' +
        `  async ${PUMP}(run: StreamRun): Promise<void> {\n` +
        pumpBody +
        '  }\n\n' +
        '  async #classifyCaught(run: StreamRun, error: unknown): Promise<void> {\n' +
        `    run.${NOTE}('timeout')\n  }\n}\n`,
    },
  ]

  check('the clean corpus passes', auditPumpSingleExit(spine()).length === 0)
  check(
    '1 `noteReason` INSIDE the pump fails, which is the invariant',
    checkThePumpNeverNotes(
      spine(PUMP_BODY.replace(`run.${EXIT}('fragment_rejected')`, `run.${NOTE}('fragment_rejected')`))
    ).some((p) => p.includes('still arriving'))
  )
  check(
    '1 `noteReason` in a COMMENT inside the pump is not a call',
    checkThePumpNeverNotes(
      spine(`      // this used to read run.${NOTE}('fragment_rejected')\n${PUMP_BODY}`)
    ).length === 0
  )
  check(
    '1 `noteReason` OUTSIDE the pump is fine, which is the three sites it is for',
    checkThePumpNeverNotes(spine()).length === 0
  )
  check(
    '1 the pump missing entirely fails rather than passing over nothing',
    checkThePumpNeverNotes([{ path: SPINE, source: `${RUN}class S {\n  async #other() {}\n}\n` }]).some(
      (p) => p.includes(`no \`async ${PUMP}(\``)
    )
  )
  check(
    '1 the spine missing from the set fails',
    auditPumpSingleExit([{ path: 'packages/ai/src/other.ts', source: 'const x = 1\n' }]).some((p) =>
      p.includes('examined nothing')
    )
  )

  check(
    '2 ANTI-INERT: a pump that records NOTHING fails, which rule 1 passes',
    checkThePumpNeverNotes(spine('      yield fragment\n')).length === 0 &&
      checkTheExitsAreStillThere(spine('      yield fragment\n')).some((p) =>
        p.includes('0 `endPump(` call(s)')
      )
  )
  check(
    '2 three exits fails, because the shipped pump has four',
    checkTheExitsAreStillThere(
      spine(PUMP_BODY.replace(`      if (run.pipeline.budgetExhausted) {\n        run.${EXIT}('budget')\n        break\n      }\n`, ''))
    ).some((p) => p.includes('3 `endPump(` call(s)'))
  )
  check(
    '2 the note mutator missing fails, because then the outside sites would cancel nothing',
    checkTheExitsAreStillThere(
      spine(PUMP_BODY, RUN.replace(`  ${NOTE}(reason: StreamAbortReason): void {`, '  other(): void {'))
    ).some((p) => p.includes(`no \`${NOTE}(reason`))
  )

  check(
    '3 AN EXIT THAT DOES NOT ABORT FAILS, which is the whole invariant',
    checkTheExitCancels(
      spine(PUMP_BODY, RUN.replace('    this.budget.abort()\n', ''))
    ).some((p) => p.includes('with a longer name'))
  )
  check(
    '3 a plain mutable `reason` field fails, because then the mutators are a convention',
    checkTheExitCancels(
      spine(
        PUMP_BODY,
        RUN.replace(
          '  get reason(): StreamAbortReason | undefined {\n    return this.#reason\n  }\n',
          '  reason: StreamAbortReason | undefined\n'
        )
      )
    ).some((p) => p.includes('not a getter'))
  )

  console.log(`check-ai-pump-single-exit self-test: ${pass}/${pass + fail} cases passed`)
  if (fail > 0) process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--self-test')) selfTest()
  else run()
}
