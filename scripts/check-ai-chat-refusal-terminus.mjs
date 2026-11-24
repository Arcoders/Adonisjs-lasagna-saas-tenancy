#!/usr/bin/env node
// check-ai-chat-refusal-terminus: `/ai/chat` renders no refusal of its own.
//
// D13-I6 (R6) of `17-chat-retrieval.md`: "`gateway/ai_chat_controller.ts` contains ZERO occurrences
// of `ctx.response.status(`. Every refusal on `/ai/chat` is rendered by `renderAiRefusal`."
//
// ## WHAT THE COMPILER ALREADY DID, so this guard does not claim it
//
// Deleting `#failChatPreflight` made all ELEVEN of its call sites fail to resolve, which is why
// the count was load bearing rather than decorative: every one was revisited in the same change.
// That is the rename effect and it is spent. What it cannot do is stop a TWELFTH refusal being
// written from scratch next year, by somebody reaching for the two lines the other nine controllers
// in this package legitimately use.
//
// ## THE RULES
//
//   1. ZERO `ctx.response.status(` IN THE CHAT CONTROLLER. Comments AND string literals are
//      blanked first, because this file's own prose quotes the forbidden spelling while explaining
//      the rule, and a bound inside a string is not a bound anywhere (D9 and D10 each closed that
//      hole in a guard of this bundle). The length-preserving strip is what keeps the reported line
//      number the real one.
//   2. THE TERMINUS RENDERS, which is the direction that forbids nothing. Rule 1 is satisfied
//      perfectly by a package where nobody renders a refusal at all, and that state is reachable
//      in one edit: delete the three lines inside `renderAiRefusal` and every refusal on all four
//      operations becomes an unhandled exception while rule 1 goes green. So the terminus must
//      carry a `ctx.response.status(` of its own.
//   3. BOTH THE CHAT CONTROLLER AND THE GATE CHAIN REACH IT. A terminus nothing calls is the same
//      inert state from the other side, and the two callers are named rather than counted because
//      they are two different claims: chat is the rail's subject, and the gate chain is where the
//      renderer was extracted FROM, so a gate chain that stops using it means two renderers again.
//   4. ANTI-INERT ON THE CORPUS. All three modules must be in the scanned set, and the chat
//      controller must be the file this guard thinks it is: it carries `renderAiRefusal` and the
//      deleted method's name appears in no call position. The last arm is the one D10's lesson
//      asks for, held rather than assumed: a rule whose subject has moved is red here instead of
//      green over a file that no longer exists.
//
// ## WHAT IT CANNOT DO, in those words, and R6 labels this an honest weak mechanism
//
// It counts one spelling over source text. A future step calling `ctx.response.send({ error })`
// with no `.status(` renders a 200 with an error body and is invisible to it. Extending the scan
// to `ctx.response.send(` is not decidable in chat today, because the SSE path writes through the
// sink and a textual rule cannot separate the two without a parser. Known-uncaught, and it is the
// residue R6 names.
//
// Pure auditors exported for the self-test and the mutant corpus.

import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { trackedFiles } from './lib/tracked-files.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** The controller that may render nothing. */
export const CHAT = 'packages/ai/src/chat/ai_chat_controller.ts'

/** The one renderer. */
export const TERMINUS = 'packages/ai/src/runtime/refusal_terminus.ts'

/** The module the renderer was extracted from, and the other caller. */
export const GATE_CHAIN = 'packages/ai/src/access/gate_chain.ts'

/** The forbidden spelling, and the one the terminus must carry. */
export const RENDER = 'ctx.response.status('

/** The renderer's name, which both callers must reach. */
export const TERMINUS_FN = 'renderAiRefusal'

/** The deleted method. Its name may appear in prose and never in a call. */
export const DELETED = '#failChatPreflight('

/**
 * Blank comments and string literals, preserving length and newlines.
 *
 * LENGTH-PRESERVING, which is not a nicety: the line number this guard reports is computed from
 * the stripped text and read against the real file, so a strip that changes length reports a line
 * that is not the one with the defect. D10 measured the same requirement in
 * `check-ai-guard-metadata-bound.mjs`, where a strip that could not be mixed with a parse was the
 * first thing its campaign broke.
 *
 * A TEMPLATE SUBSTITUTION IS CODE AND ITS CHUNKS ARE NOT, which is the other half D10 paid for:
 * blanking a whole template hid a real bare bound inside `${...}`. So a backtick string is blanked
 * only outside its substitutions.
 */
export function strip(source) {
  const out = [...source]
  const blank = (from, to) => {
    for (let i = from; i < to && i < out.length; i++) {
      if (out[i] !== '\n') out[i] = ' '
    }
  }
  let i = 0
  while (i < source.length) {
    const two = source.slice(i, i + 2)
    if (two === '//') {
      const end = source.indexOf('\n', i)
      blank(i, end === -1 ? source.length : end)
      i = end === -1 ? source.length : end
      continue
    }
    if (two === '/*') {
      const end = source.indexOf('*/', i + 2)
      const stop = end === -1 ? source.length : end + 2
      blank(i, stop)
      i = stop
      continue
    }
    const ch = source[i]
    if (ch === "'" || ch === '"') {
      let j = i + 1
      while (j < source.length && source[j] !== ch) {
        if (source[j] === '\\') j++
        else if (source[j] === '\n') break
        j++
      }
      blank(i, j + 1)
      i = j + 1
      continue
    }
    if (ch === '`') {
      let j = i + 1
      let chunkFrom = i
      while (j < source.length && source[j] !== '`') {
        if (source[j] === '\\') {
          j += 2
          continue
        }
        if (source[j] === '$' && source[j + 1] === '{') {
          blank(chunkFrom, j)
          let depth = 1
          j += 2
          while (j < source.length && depth > 0) {
            if (source[j] === '{') depth++
            else if (source[j] === '}') depth--
            j++
          }
          chunkFrom = j
          continue
        }
        j++
      }
      blank(chunkFrom, j + 1)
      i = j + 1
      continue
    }
    i++
  }
  return out.join('')
}

/** Every line of a file carrying `needle` in code, 1-based. */
export function codeLines(source, needle) {
  return strip(source)
    .split('\n')
    .flatMap((line, index) => (line.includes(needle) ? [index + 1] : []))
}

/** Rule 1: the chat controller renders nothing. */
export function checkChatRendersNothing(files) {
  const problems = []
  const chat = files.find((file) => file.path === CHAT)
  if (chat === undefined) return problems
  for (const line of codeLines(chat.source, RENDER)) {
    problems.push(
      `${CHAT}:${line} renders a refusal with \`${RENDER}\`, and this controller renders none: ` +
        `every refusal on /ai/chat goes through \`${TERMINUS_FN}\` in ${TERMINUS}. There were ` +
        'ELEVEN hand-written refusal sites here, with three seams between them wrapped by ' +
        'nothing, so a body the parser refused, a malformed Idempotency-Key and a residency ' +
        'denial on a re-route candidate each left this controller as an exception, answering the ' +
        'framework default body shape and writing no attribution row at all.'
    )
  }
  return problems
}

/** Rule 2: the terminus renders. The direction that forbids nothing. */
export function checkTerminusRenders(files) {
  const problems = []
  const terminus = files.find((file) => file.path === TERMINUS)
  if (terminus === undefined) return problems
  if (codeLines(terminus.source, RENDER).length === 0) {
    problems.push(
      `${TERMINUS} contains no \`${RENDER}\`, so NOTHING in this package renders a refusal and ` +
        'rule 1 is green over a tree where every refusal on all four operations is an unhandled ' +
        'exception. That state is one edit away, which is why this direction exists.'
    )
  }
  return problems
}

/** Rule 3: both callers reach the terminus. */
export function checkCallersReachTerminus(files) {
  const problems = []
  for (const path of [CHAT, GATE_CHAIN]) {
    const file = files.find((entry) => entry.path === path)
    if (file === undefined) continue
    if (codeLines(file.source, `${TERMINUS_FN}(`).length > 0) continue
    problems.push(
      `${path} never calls \`${TERMINUS_FN}(\`, so it renders its refusals some other way or not ` +
        `at all. The renderer was extracted FROM ${GATE_CHAIN}'s catch and chat is the fourth ` +
        'operation to use it; a caller that stops means two renderers again, which is the state ' +
        'where two specs pinned contradictory renderings of two refusals a client cannot tell ' +
        'apart.'
    )
  }
  return problems
}

/** Rule 4: anti-inert. The three modules exist and the controller is the one this guard means. */
export function checkCorpusIsReal(files) {
  const problems = []
  for (const path of [CHAT, TERMINUS, GATE_CHAIN]) {
    if (files.some((file) => file.path === path)) continue
    problems.push(
      `${path} is not in the scanned set, so the rule that names it judges nothing. Either the ` +
        'module moved, in which case the constant here moves with it in the same commit, or it ' +
        'is new and unstaged: every gate here reads `git ls-files`.'
    )
  }
  const chat = files.find((file) => file.path === CHAT)
  if (chat !== undefined && codeLines(chat.source, DELETED).length > 0) {
    problems.push(
      `${CHAT} calls \`${DELETED}\`, the per-site renderer R6 deleted. Its eleven call sites were ` +
        'revisited because deleting it made the compiler name every one of them; a new one is a ' +
        'twelfth refusal written by hand, which is what this rail removed.'
    )
  }
  return problems
}

/** All four rules. */
export function auditChatRefusalTerminus(files) {
  return [
    ...checkCorpusIsReal(files),
    ...checkTerminusRenders(files),
    ...checkCallersReachTerminus(files),
    ...checkChatRendersNothing(files),
  ]
}

function run() {
  const files = trackedFiles(repoRoot, {
    subject: 'ai src (D13-I6)',
    dirs: ['packages/ai/src'],
  }).map((rel) => ({ path: rel, source: readFileSync(join(repoRoot, rel), 'utf8') }))

  const problems = auditChatRefusalTerminus(files)
  if (problems.length > 0) {
    console.error(
      `check-ai-chat-refusal-terminus: ${problems.length} D13-I6 violation(s):\n  ` +
        problems.join('\n  ')
    )
    process.exit(1)
  }
  console.log(
    `check-ai-chat-refusal-terminus: OK (${files.length} file(s); zero \`${RENDER}\` in ${CHAT}, ` +
      `one terminus in ${TERMINUS}, reached by the controller and by ${GATE_CHAIN}).`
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

  const f = (path, source) => ({ path, source })
  const goodChat = f(CHAT, `await ${TERMINUS_FN}(ctx, error, async () => {})\n`)
  const goodTerminus = f(TERMINUS, `  ${RENDER}error.httpStatus).send({ error: error.aiCode })\n`)
  const goodChain = f(GATE_CHAIN, `await ${TERMINUS_FN}(ctx, error, async () => {})\n`)
  const clean = [goodChat, goodTerminus, goodChain]

  check('the clean corpus passes', auditChatRefusalTerminus(clean).length === 0)

  // Rule 1, the mutant R6 names.
  check(
    'THE MUTANT FAILS: the step-7 arm rendered inline again',
    auditChatRefusalTerminus([
      f(
        CHAT,
        `await ${TERMINUS_FN}(ctx, e, async () => {})\n` +
          `        ${RENDER}httpStatusForAiCode(result.error)).send({ error: result.error })\n`
      ),
      goodTerminus,
      goodChain,
    ]).some((p) => p.includes(`${CHAT}:2`) && p.includes('renders a refusal'))
  )
  check(
    'two inline renders are two findings, each naming its own line',
    auditChatRefusalTerminus([
      f(
        CHAT,
        `await ${TERMINUS_FN}(ctx, e, async () => {})\n${RENDER}400).send({})\n${RENDER}403).send({})\n`
      ),
      goodTerminus,
      goodChain,
    ]).filter((p) => p.includes('renders a refusal')).length === 2
  )
  check(
    'NO FALSE POSITIVE: the spelling quoted in a COMMENT is not a render',
    auditChatRefusalTerminus([
      f(
        CHAT,
        `// the zero-occurrence rule on \`${RENDER}\` is for this\nawait ${TERMINUS_FN}(ctx, e, f)\n`
      ),
      goodTerminus,
      goodChain,
    ]).length === 0
  )
  check(
    'NO FALSE POSITIVE: the spelling inside a STRING is not a render',
    auditChatRefusalTerminus([
      f(CHAT, `const why = '${RENDER}'\nawait ${TERMINUS_FN}(ctx, e, f)\n`),
      goodTerminus,
      goodChain,
    ]).length === 0
  )
  check(
    'NO FALSE POSITIVE: a block comment quoting it is not a render',
    auditChatRefusalTerminus([
      f(CHAT, `/**\n * ${RENDER} used to be written here\n */\nawait ${TERMINUS_FN}(ctx, e, f)\n`),
      goodTerminus,
      goodChain,
    ]).length === 0
  )
  check(
    'the OTHER controllers may render: nine legitimate sites are not this rule',
    auditChatRefusalTerminus([
      ...clean,
      f('packages/ai/src/cost/ai_budget_controller.ts', `${RENDER}403).send({ error: 'x' })\n`),
    ]).length === 0
  )

  // Rule 2, the direction that forbids nothing.
  check(
    'BOTH DIRECTIONS: a gutted terminus fails even though rule 1 is green',
    auditChatRefusalTerminus([
      goodChat,
      f(TERMINUS, 'export async function renderAiRefusal() {}\n'),
      goodChain,
    ]).some((p) => p.includes('NOTHING in this package renders'))
  )

  // Rule 3, the two callers.
  check(
    'a chat controller that stops calling the terminus fails',
    auditChatRefusalTerminus([f(CHAT, 'const x = 1\n'), goodTerminus, goodChain]).some((p) =>
      p.includes(CHAT)
    )
  )
  check(
    'a GATE CHAIN that stops calling it fails too, which is two renderers again',
    auditChatRefusalTerminus([goodChat, goodTerminus, f(GATE_CHAIN, 'const x = 1\n')]).some((p) =>
      p.includes(GATE_CHAIN)
    )
  )
  check(
    'a call named only in a comment is not a call',
    auditChatRefusalTerminus([
      f(CHAT, `// ${TERMINUS_FN}( would go here\n`),
      goodTerminus,
      goodChain,
    ]).some((p) => p.includes('never calls'))
  )

  // Rule 4, anti-inert.
  check(
    'ANTI-INERT: the controller missing from the set fails rather than passing',
    auditChatRefusalTerminus([goodTerminus, goodChain]).some((p) =>
      p.includes(`${CHAT} is not in the scanned set`)
    )
  )
  check(
    'ANTI-INERT: the terminus missing from the set fails',
    auditChatRefusalTerminus([goodChat, goodChain]).some((p) =>
      p.includes(`${TERMINUS} is not in the scanned set`)
    )
  )
  check(
    'ANTI-INERT: the deleted per-site renderer coming back is a violation',
    auditChatRefusalTerminus([
      f(CHAT, `await ${TERMINUS_FN}(ctx, e, f)\nif (await this.${DELETED}ctx, base, e)) return\n`),
      goodTerminus,
      goodChain,
    ]).some((p) => p.includes('the per-site renderer R6 deleted'))
  )
  check(
    'the deleted name in PROSE is not a call, which this guard own header needs',
    auditChatRefusalTerminus([
      f(CHAT, `// ${DELETED}) is gone\nawait ${TERMINUS_FN}(ctx, e, f)\n`),
      goodTerminus,
      goodChain,
    ]).length === 0
  )

  // The strip, where the two D10 corrections live.
  check(
    'the strip PRESERVES LENGTH, so a reported line is the real one',
    strip("const a = 'xx' // yy\nconst b = 1\n").length ===
      "const a = 'xx' // yy\nconst b = 1\n".length
  )
  check(
    'a template SUBSTITUTION is code and survives the strip',
    strip('const s = `a ${RENDER} b`').includes('RENDER')
  )
  check(
    'a template CHUNK does not',
    strip(`const s = \`${RENDER}\``).includes(RENDER) === false
  )
  check(
    'newlines survive a multi-line comment, so line numbers hold',
    strip('/* a\nb */\nx\n').split('\n').length === '/* a\nb */\nx\n'.split('\n').length
  )

  console.log(`check-ai-chat-refusal-terminus self-test: ${pass}/${pass + fail} cases passed`)
  if (fail > 0) process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--self-test')) selfTest()
  else run()
}
