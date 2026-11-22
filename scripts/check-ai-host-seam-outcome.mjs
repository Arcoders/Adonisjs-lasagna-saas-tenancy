#!/usr/bin/env node
// check-ai-host-seam-outcome: a host callback's outcome reaches its caller as one total union.
//
// D3-I2 (X2): "A host callback's outcome is one total union, and a rule's answer is a domain no
// boolean can be assigned to."
//
// WHAT THE COMPILER ALREADY DOES, so this guard does not claim it. `HostCallOutcome` is a
// discriminated union, so a caller cannot read `value` off a failure; `HostCallFailure` is a
// three-member union and every consumer keys a `Record` on it, so a fourth cause breaks the build
// at each of them; and `PredicateOutcome.verdict` is a renamed field, so every read of the old
// `held` fails to resolve. Those are the mechanisms. A scan re-asserting them would be the
// redundant device this bundle punishes.
//
// WHAT NO TYPE REACHES is a caller going back to assembling its own deadline, and the answer is the
// one `host_deadline.ts` now takes: the two halves are module-private, so a new seam has to come
// through `runHostCallback` or write its own race. Rule 1 holds that privacy, because re-exporting
// either half is a one-word edit that compiles and restores the shape seven of the eleven call
// sites had.
//
// Four rules:
//
//   1. THE TWO HALVES STAY PRIVATE. `host_deadline.ts` exports neither `composeDeadlineSignal` nor
//      `raceDeadline`. Exporting one is how the collapse comes back: the three lines a caller used
//      to assemble are the three lines that let it decline to ask which cause it had.
//   2. AND THE SEAM IS STILL THERE. `runHostCallback` is exported, and the module composes and
//      races internally. A rule that only forbids goes green the moment its subject leaves, and
//      here "leaves" would mean the deadline stopped being raced at all.
//   3. NOBODY ROLLS THEIR OWN. No module outside `host_deadline.ts` calls `new AbortController()`
//      AND `setTimeout` in the same function, which is what composing a deadline by hand looks
//      like. Declared the weak rule of the four and held against a declared exception list, since
//      a bare `new AbortController()` is ordinary (every spec makes one, and three production
//      sites legitimately mint a signal that never fires).
//   4. NO `catch` INVENTS AN `unavailable`. A `catch` block that returns or throws a literal
//      `'unavailable'`, `'unknown'` or `'failed'` rejection with no cause in scope is the shape
//      every one of the seven collapsed call sites had. Held over the AI source, with the causes
//      this package actually names counting as "a cause in scope".
//
// WHAT THIS CANNOT DO, and it is the honest bound the invariant itself states: nothing forbids a
// deliberate mapping of all three causes to one code, and two sites in this package do exactly
// that on purpose (the price-book probe and the reroute consent read). What changed is that the
// collapse is a written line a reviewer can object to instead of an implication of a `catch`, and
// no scan can tell a considered collapse from a lazy one. Rule 4 catches the LAZY shape only,
// which is the one where no cause was ever in scope to collapse.
//
// Pure auditors exported for the self-test and the mutant corpus.

import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { trackedFiles } from './lib/tracked-files.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** The module that owns the deadline, the race and the three-member cause. */
export const SEAM_MODULE = 'packages/ai/src/runtime/host_deadline.ts'

/** The two halves that must not be exported again. */
export const PRIVATE_HALVES = ['composeDeadlineSignal', 'raceDeadline']

/** The one door. */
export const SEAM_ENTRY = 'runHostCallback'

/**
 * Modules allowed to mint an `AbortController` beside a timer.
 *
 * Each is a signal that is deliberately not a seam deadline, and each needs a reason: a scan whose
 * exception list is a bare list of paths is a scan whose exceptions nobody re-reads.
 */
export const OWN_DEADLINE_ALLOWED = [
  {
    path: 'packages/ai/src/companion/companion_stream.ts',
    why: "Not a host callback's deadline at all: no host code runs under it. The timer is the SESSION's remaining life, computed from the record's absolute expiry so a stream cannot outlive the record it is watching, and it is composed with the socket disconnect and the liveness signal through `composeSignals`. `runHostCallback` would be the wrong shape twice over, since there is no callback to race and the bound is not a duration this package chose.",
  },
  {
    path: 'packages/ai/src/tools/tool_executor.ts',
    why: "A SECOND COPY of the composition, and it is admitted rather than merged because it does something the shared one cannot: every abort site records its own CAUSE, which is D4-I5's half that is not a type, and it reports `alreadyAborted` separately so a handler that never ran is a durable `failed` rather than an `indeterminate` that declines to claim anything. Routing it through `runHostCallback` would have to carry both of those through the union and is tool-rail work rather than this rail's. THE COPY WAS ALREADY SUBTLY WEAKER WHEN THIS ROW WAS WRITTEN, which is exactly what `host_deadline.ts`'s first sentence predicts about second copies: its `dispose` cleared the timer and detached the parent listener without aborting, leaving the signal permanently defused while `#runHandler`'s own comment says the handler is still running detached. X2 added the missing abort. This row is what makes the duplication visible to the next reader instead of leaving it to be rediscovered.",
  },
]

/** Rejection words a `catch` must not invent without a cause to name. */
export const INVENTED_REJECTIONS = ['unavailable', 'unknown', 'failed']

/** The causes this package names. Any of them in scope means the `catch` had something to map. */
export const CAUSE_WORDS = [
  'cause',
  'HostCallFailure',
  'caller_aborted',
  'seam_deadline',
  'seam_threw',
]

/** Strip comments AND string contents, so a mention is never a call. */
export function stripComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, '')
    .replace(/'(?:[^'\\\n]|\\.)*'/g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/"(?:[^"\\\n]|\\.)*"/g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/`(?:[^`\\]|\\.)*`/g, (hit) => hit.replace(/[^\n]/g, ' '))
}

/** Rules 1 and 2: the halves are private, the door is open, and the module still races. */
export function checkSeamIsTheOnlyDoor(files) {
  const problems = []
  const seam = files.find((file) => file.path.replace(/\\/g, '/') === SEAM_MODULE)
  if (seam === undefined) {
    problems.push(
      `${SEAM_MODULE} is not in the scanned set, so rules 1 and 2 examined nothing and this ` +
        'guard would report OK. It is the module that owns the deadline, the race and the cause.'
    )
    return problems
  }
  const bare = stripComments(seam.source)

  for (const half of PRIVATE_HALVES) {
    if (new RegExp(`export\\s+(?:async\\s+)?function\\s+${half}\\b`).test(bare)) {
      problems.push(
        `${SEAM_MODULE}: exports \`${half}\`, which must stay module-private. Exporting it is ` +
          'how the collapse comes back: the three lines a caller assembles around it are the ' +
          'three that let seven of the eleven call sites decline to ask which cause they had.'
      )
    }
    // Rule 2's half for each: the function must still exist and be called here.
    if (!new RegExp(`function\\s+${half}\\b`).test(bare)) {
      problems.push(
        `${SEAM_MODULE}: has no \`${half}\` at all, so the deadline is no longer composed or no ` +
          'longer raced. A deadline that only cancels is not a deadline, which is the sentence ' +
          'that module opens with.'
      )
    }
  }

  if (!new RegExp(`export\\s+async\\s+function\\s+${SEAM_ENTRY}\\b`).test(bare)) {
    problems.push(
      `${SEAM_MODULE}: does not export \`${SEAM_ENTRY}\`. It is the one door, and with it gone ` +
        'every consumer either rolls its own race or stops bounding the host at all.'
    )
  }
  return problems
}

/** Rule 3: nobody composes a deadline by hand. The weak rule of the four. */
export function checkNobodyRollsTheirOwn(files) {
  const problems = []
  const allowed = new Map(OWN_DEADLINE_ALLOWED.map((entry) => [entry.path, entry.why]))
  const seen = new Set()

  for (const file of files) {
    const normalized = file.path.replace(/\\/g, '/')
    if (normalized === SEAM_MODULE) continue
    const bare = stripComments(file.source)
    if (!/new\s+AbortController\s*\(/.test(bare)) continue
    if (!/\bsetTimeout\s*\(/.test(bare)) continue
    if (allowed.has(normalized)) {
      seen.add(normalized)
      continue
    }
    problems.push(
      `${normalized}: mints an \`AbortController\` and arms a \`setTimeout\`, which is a seam ` +
        `deadline composed by hand. Call \`${SEAM_ENTRY}\` instead, or add the file to ` +
        'OWN_DEADLINE_ALLOWED in this scan with the reason its signal is not a seam deadline.'
    )
  }

  // Held in the other direction, like every other allowlist in this bundle: a row that stops
  // describing anything is an exemption nobody granted, waiting for the next module to take it.
  for (const { path } of OWN_DEADLINE_ALLOWED) {
    if (!seen.has(path)) {
      problems.push(
        `${path}: allowlisted by this scan and it no longer composes a deadline by hand. ` +
          'Delete the row.'
      )
    }
  }
  return problems
}

/** Rule 4: a `catch` does not invent a rejection with no cause to name. */
export function checkNoCauselessRejection(files) {
  const problems = []
  for (const file of files) {
    const normalized = file.path.replace(/\\/g, '/')
    const bare = stripComments(file.source)
    for (const block of catchBlocks(bare)) {
      const says = INVENTED_REJECTIONS.find((word) =>
        new RegExp(`\\b(?:reason|rejection|cause)\\s*:\\s*${word}\\b`).test(block.text)
      )
      if (says === undefined) continue
      if (CAUSE_WORDS.some((word) => new RegExp(`\\b${word}\\b`).test(block.text))) continue
      problems.push(
        `${normalized}: a \`catch\` answers \`${says}\` with no cause in scope. That is the ` +
          'shape all seven collapsed call sites had: a client hanging up, a deadline firing and ' +
          `the host throwing arrive as one rejection. Run the seam through \`${SEAM_ENTRY}\` and ` +
          'map its `cause` through a `Record`.'
      )
    }
  }
  return problems
}

/**
 * Every `catch` block in a source, by brace matching.
 *
 * The identifiers the strip blanked are gone, so a rejection word quoted in a message or named in
 * a comment is not a rejection this rule sees, which the guard's own header needs.
 */
export function catchBlocks(bare) {
  const blocks = []
  for (const hit of bare.matchAll(/\bcatch\s*(?:\([^)]*\))?\s*\{/g)) {
    const open = bare.indexOf('{', hit.index + hit[0].length - 1)
    if (open === -1) continue
    let depth = 0
    for (let i = open; i < bare.length; i++) {
      if (bare[i] === '{') depth++
      else if (bare[i] === '}') {
        depth--
        if (depth === 0) {
          blocks.push({ at: open, text: bare.slice(open, i + 1) })
          break
        }
      }
    }
  }
  return blocks
}

/** The four rules over one corpus. */
export function auditHostSeamOutcome(files) {
  return [
    ...checkSeamIsTheOnlyDoor(files),
    ...checkNobodyRollsTheirOwn(files),
    ...checkNoCauselessRejection(files),
  ]
}

function run() {
  const files = trackedFiles(repoRoot, {
    subject: 'ai src (D3-I2)',
    dirs: ['packages/ai/src'],
  }).map((rel) => ({ path: rel, source: readFileSync(join(repoRoot, rel), 'utf8') }))

  const problems = auditHostSeamOutcome(files)
  if (problems.length > 0) {
    console.error(
      `check-ai-host-seam-outcome: ${problems.length} D3-I2 violation(s):\n  ` +
        problems.join('\n  ')
    )
    process.exit(1)
  }
  console.log(
    `check-ai-host-seam-outcome: OK (${files.length} file(s); the deadline and the race are ` +
      `private to ${SEAM_MODULE}, ${SEAM_ENTRY} is the one door, ` +
      `${OWN_DEADLINE_ALLOWED.length} declared own-signal module(s), and no causeless rejection).`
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

  const SEAM = [
    'function raceDeadline(work, signal, label) { return work() }',
    'function composeDeadlineSignal(parent, ms) { return { signal: parent, dispose: () => {} } }',
    'export async function runHostCallback(options) { return { ok: true, value: 1 } }',
  ].join('\n')
  const seam = (body) => ({ path: SEAM_MODULE, source: body })
  const other = (body) => ({ path: 'packages/ai/src/extraction/reference_gate.ts', source: body })
  // EVERY DECLARED ROW HAS TO BE PRESENT IN A CLEAN CORPUS, because rule 3 is held in both
  // directions, so the fixtures are DERIVED from the real list rather than from one hand-written
  // path. The first version of this suite named a single module and went red the moment the list
  // changed, which is the fixture drifting from its subject, and that is the mistake X3's own
  // guard had already made once in this rail.
  const owners = (body = 'const c = new AbortController()\nsetTimeout(() => c.abort(), 5)\n') =>
    OWN_DEADLINE_ALLOWED.map((entry) => ({ path: entry.path, source: body }))
  const clean = () => [seam(SEAM), ...owners(), other('const call = await runHostCallback({})\n')]

  check('the clean corpus passes', auditHostSeamOutcome(clean()).length === 0)

  // Rule 1, both halves.
  check(
    'EXPORTING `raceDeadline` AGAIN FAILS, which is the one-word edit that restores the collapse',
    auditHostSeamOutcome([
      seam(SEAM.replace('function raceDeadline', 'export function raceDeadline')),
      ...owners(),
    ]).some((p) => p.includes('exports `raceDeadline`'))
  )
  check(
    'exporting `composeDeadlineSignal` again fails too',
    auditHostSeamOutcome([
      seam(SEAM.replace('function composeDeadlineSignal', 'export function composeDeadlineSignal')),
      ...owners(),
    ]).some((p) => p.includes('exports `composeDeadlineSignal`'))
  )

  // Rule 2, three ways the subject can leave.
  check(
    'BOTH DIRECTIONS: a module that no longer races fails',
    auditHostSeamOutcome([
      seam(SEAM.replace('function raceDeadline(work, signal, label) { return work() }', '')),
      ...owners(),
    ]).some((p) => p.includes('no longer raced'))
  )
  check(
    'a module that stops exporting the one door fails',
    auditHostSeamOutcome([
      seam(SEAM.replace('export async function runHostCallback', 'async function runHostCallback')),
      ...owners(),
    ]).some((p) => p.includes('does not export'))
  )
  check(
    'ANTI-INERT: the seam module missing from the set fails rather than passing over nothing',
    auditHostSeamOutcome([other('const x = 1\n')]).some((p) => p.includes('examined nothing'))
  )

  // Rule 3, both directions.
  check(
    'A HAND-ROLLED DEADLINE FAILS',
    auditHostSeamOutcome([
      seam(SEAM),
      ...owners(),
      other('const c = new AbortController()\nsetTimeout(() => c.abort(), 5)\n'),
    ]).some((p) => p.includes('composed by hand'))
  )
  check(
    'a bare AbortController with no timer is ordinary and passes',
    auditHostSeamOutcome([
      seam(SEAM),
      ...owners(),
      other('const signal = new AbortController().signal\n'),
    ]).length === 0
  )
  check(
    'BOTH DIRECTIONS: an allowlist row that stops describing anything fails',
    auditHostSeamOutcome([seam(SEAM), ...owners('const x = 1\n')]).some((p) =>
      p.includes('Delete the row')
    )
  )

  // Rule 4.
  check(
    'A CAUSELESS `unavailable` IN A CATCH FAILS, which is the shipped shape',
    auditHostSeamOutcome([
      seam(SEAM),
      ...owners(),
      other('try { x() } catch (error) { return { ok: false, reason: unavailable } }\n'),
    ]).some((p) => p.includes('with no cause in scope'))
  )
  check(
    'the same `catch` with a cause in scope passes, since it had something to map',
    auditHostSeamOutcome([
      seam(SEAM),
      ...owners(),
      other('try { x() } catch (error) { return { ok: false, reason: unavailable, cause } }\n'),
    ]).length === 0
  )
  check(
    'a rejection word in a STRING is not a rejection, which the corpus writes out',
    auditHostSeamOutcome([
      seam(SEAM),
      ...owners(),
      other("try { x() } catch { log('reason: unavailable') }\n"),
    ]).length === 0
  )
  check(
    'a rejection word in a COMMENT inside a catch is not one either',
    auditHostSeamOutcome([
      seam(SEAM),
      ...owners(),
      other('try { x() } catch { // reason: unavailable\n  return null }\n'),
    ]).length === 0
  )
  check(
    'a `catch` with no braces at all is not read as a block',
    catchBlocks('try { x() } catch (e) { y() }\n').length === 1
  )
  check(
    'two catches in one file are both read',
    catchBlocks('try{a()}catch{b()}\ntry{c()}catch{d()}\n').length === 2
  )

  console.log(`check-ai-host-seam-outcome self-test: ${pass}/${pass + fail} cases passed`)
  if (fail > 0) process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--self-test')) selfTest()
  else run()
}
