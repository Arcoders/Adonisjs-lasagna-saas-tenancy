#!/usr/bin/env node
// check-ai-answer-minted: an extraction's answer is minted by the output gate, never captured
// beside it.
//
// D3-I1 (X1), the critical of this rail and the invariant ten of the thirteen hang from.
//
// WHAT THE DEFECT WAS. `ai_extract_controller.ts` read `calls.push(fragment.toolCall)` inside the
// `produce` generator, and a producer runs strictly UPSTREAM of every gate: the spine builds its
// pipeline and admits only what the producer already yielded. So the value that became the 200
// body, the idempotency entry and the review hold was the PROVIDER's string, not the one any
// control could have changed. On that path the output gate was a veto and nothing else: a stage
// returning `null` refused the answer, and a stage REWRITING a payload changed nothing at all.
// Three published statements said otherwise, including the config docblock that promises masked
// extractions and the `output.dlp` attestation sentence.
//
// WHAT THE TYPES ALREADY DO, so this guard does not claim it. `AdmittedPayload` is a branded
// string over a non-exported `unique symbol` and `AdmittedToolCall.arguments` carries it, so
// `{ kind: 'arguments', raw: call.arguments }` from a captured fragment is a compile error at the
// repair loop's `call` seam. The gate chain takes a `MeasuredFragment`, so a new gate has to
// confront which carrier the payload is on rather than reaching for `.data`. And `target` is
// required on `runOneShot`, which closes the `?? oneShotStreamTarget()` escape. None of that needs
// a scan.
//
// WHAT NO TYPE REACHES is the capture itself coming back, and the cast. A producer can read
// `fragment.toolCall` again tomorrow and push it into a local array, which compiles perfectly: the
// brand stops the value being USED as an answer, and nothing stops it being collected. And a brand
// is forgeable with one `as`, which is the hole every brand in this repository has. So, in the
// design's own words, the scan is half the mechanism and not decoration.
//
// Four rules:
//
//   1. `.toolCall` IS READ IN THREE MODULES AND NO OTHERS, each declared with a reason:
//      `fragment_pipeline.ts`, which is the sole place that decides which carrier a payload is on;
//      `one_shot.ts`, which mints; and `tool_loop.ts`, which is the honesty bound this invariant
//      states out loud and cannot close.
//   2. AND THE MINT ACTUALLY MINTS. `one_shot.ts` carries the one `as AdmittedPayload`, held in
//      both directions, because a rule that only forbids goes green the moment the brand stops
//      being produced, and then every payload in the package is whatever the compiler inferred.
//   3. NO FORGED BRAND. `as AdmittedPayload` appears nowhere else under `packages/ai/src`, and
//      neither does `as unknown as` anywhere in the three admitted modules, which is the laundered
//      form the direct rule would miss.
//   4. THE CAPTURE DOES NOT COME BACK. No `.push(` of a `.toolCall` anywhere in the subject, which
//      is the shipped defect's exact shape, and the one thing rules 1 to 3 do not cover on their
//      own: the tool loop is admitted by rule 1 and legitimately pushes, so this rule is held
//      everywhere EXCEPT there and says so.
//
// WHAT THIS CANNOT DO. The chat and tool path keeps the same shape and this rail cannot close it:
// `tool_loop.ts` captures calls beside the gate exactly as the extract path did, because
// `buildToolLoopProducer` consumes them inside the producer to drive the next round and there is no
// collector to mint from. Its exit condition is a per-round gate whose output the loop reads, which
// is `07-tools-hitl.md`'s boundary. Recorded as known-uncaught, not covered, which is the
// invariant's own wording. And rule 3 reads text, so a cast spelled through an alias escapes it;
// what that buys an author is a line that reads as a lie in any diff.
//
// Pure auditors exported for the self-test and the mutant corpus.

import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { trackedFiles } from './lib/tracked-files.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** The module that owns the brand and the one assertion that produces it. */
export const MINT_MODULE = 'packages/ai/src/stream/one_shot.ts'

/** The assertion this guard is about. */
export const CAST = 'as AdmittedPayload'

/**
 * The three modules allowed to read `.toolCall`, each with its reason.
 *
 * Held in BOTH directions by rule 1: a read outside them is a violation, and a row whose module
 * stopped reading is a violation too, because an exemption that describes nothing is one the next
 * module to take that path inherits.
 */
export const TOOL_CALL_READERS = [
  {
    path: 'packages/ai/src/stream/fragment_pipeline.ts',
    why: 'the SOLE place that decides which carrier a payload travels on. `measure` reads `toolCall.arguments` for a tool-call frame and `data` for everything else, and `applyPayload` writes a rewritten payload back onto the carrier it came from, which is the half that makes a host hook reach the client at all. Every gate downstream is handed the answer and never has to ask where it lives, which is exactly what stops the next gate measuring `data`.',
  },
  {
    path: MINT_MODULE,
    why: "the mint. `createOneShotCollector` reads the frame's `toolCall` for its NAME only, and takes the arguments from `admitted.payload`, which is what the gate RETURNED. That distinction is the whole invariant: the name is routing and the arguments are the answer.",
  },
  {
    path: 'packages/ai/src/tools/tool_loop.ts',
    why: "THE HONESTY BOUND, recorded as known-uncaught rather than covered, in the invariant's own words. The chat and tool path captures calls beside the gate exactly as the extract path did, because `buildToolLoopProducer` consumes them INSIDE the producer to drive the next round and there is no collector to mint from. Its exit condition is a per-round gate whose output the loop reads, which is `07-tools-hitl.md`'s boundary and not this rail's. The exemption is named here so the next reader finds the bound rather than concluding the rule is leaky.",
  },
  {
    path: 'packages/ai/src/config/fragment_chars.ts',
    why: "D2-I1's carrier table, and it is the NARROWEST row here rather than another as-wide-as-the-others exemption. This rule's subject is a module that can CAPTURE the answer beside the gate, and `FRAGMENT_CARRIERS.toolCall` is typed `chars: (fragment) => number`: it reads the carrier to measure it and returns a count, so no answer string ever leaves this module and there is nothing here for a producer to capture. It went red on its first register run with the rule returning the arguments STRING, which is what made the type the fix rather than this row. What it earns in exchange is the direction `measure` alone could not have: the decision is total over `keyof StreamFragment` and over the reserved frame vocabulary, so the eighth carrier added the way `toolCall` was added does not compile until somebody says whether it holds the answer.",
  },
]

/** The one reader that legitimately pushes a captured call. See its row above. */
export const PUSH_EXEMPT = 'packages/ai/src/tools/tool_loop.ts'

/** Strip comments AND string contents, so a mention is never a read. */
export function stripComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, '')
    .replace(/'(?:[^'\\\n]|\\.)*'/g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/"(?:[^"\\\n]|\\.)*"/g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/`(?:[^`\\]|\\.)*`/g, (hit) => hit.replace(/[^\n]/g, ' '))
}

/** `.toolCall` as a property read, and NOT `toolCalls` or `toolCallId`, which are other things. */
const TOOL_CALL = /\.toolCall(?![A-Za-z0-9_])/g

/** Rule 1: the readers are exactly the declared three. */
export function checkToolCallReaders(files) {
  const problems = []
  const declared = new Map(TOOL_CALL_READERS.map((entry) => [entry.path, entry.why]))
  const seen = new Set()

  for (const file of files) {
    const normalized = file.path.replace(/\\/g, '/')
    const hits = [...stripComments(file.source).matchAll(TOOL_CALL)]
    if (hits.length === 0) continue
    if (declared.has(normalized)) {
      seen.add(normalized)
      continue
    }
    problems.push(
      `${normalized}: reads \`.toolCall\` ${hits.length} time(s), and the three modules allowed ` +
        `to are ${[...declared.keys()].join(', ')}. An extraction's answer travels on that ` +
        'carrier, so a module reading it outside the measure, the mint and the declared tool-loop ' +
        'bound is a module that can capture the answer BESIDE the gate, which is the defect X1 ' +
        'closes: a producer runs upstream of every control, so what it captures is the ' +
        "provider's string and not the one any gate could have changed."
    )
  }

  for (const { path } of TOOL_CALL_READERS) {
    if (!seen.has(path)) {
      problems.push(
        `${path}: declared a \`.toolCall\` reader by this scan and it no longer reads one. ` +
          'Delete the row: an exemption that describes nothing is one the next module to take ' +
          'that path inherits without anybody granting it.'
      )
    }
  }
  return problems
}

/** Rules 2 and 3: the brand is minted in one place and forged in none. */
export function checkBrandIsSoleMinted(files) {
  const problems = []
  const mint = files.find((file) => file.path.replace(/\\/g, '/') === MINT_MODULE)
  if (mint === undefined) {
    problems.push(
      `${MINT_MODULE} is not in the scanned set, so rules 2 and 3 examined nothing and this ` +
        'guard would report OK. It is the module that owns the brand and the one assertion.'
    )
    return problems
  }

  const cast = new RegExp(CAST.replace(/\s+/g, '\\s+'), 'g')
  for (const file of files) {
    const normalized = file.path.replace(/\\/g, '/')
    const bare = stripComments(file.source)
    if (normalized !== MINT_MODULE) {
      const hits = [...bare.matchAll(cast)]
      if (hits.length > 0) {
        problems.push(
          `${normalized}: asserts \`${CAST}\` ${hits.length} time(s), and the one sanctioned ` +
            `assertion site is ${MINT_MODULE}. A payload that passed no gate and no bound, ` +
            'wearing the type that says it did, is the route back into an answer the output ' +
            'controls never saw.'
        )
      }
    }
    // The laundered form, in the three modules that handle the carrier. Elsewhere an
    // `as unknown as` has nothing to do with this invariant and is somebody else's rule.
    if (TOOL_CALL_READERS.some((entry) => entry.path === normalized)) {
      if (/as\s+unknown\s+as/.test(bare)) {
        problems.push(
          `${normalized}: carries an \`as unknown as\`, which is the laundered form of the cast ` +
            'rule 3 forbids and the one shape a direct match misses. In a module that handles ' +
            'the answer carrier there is no legitimate use for it.'
        )
      }
    }
  }

  if (!cast.test(stripComments(mint.source))) {
    problems.push(
      `${MINT_MODULE} carries no \`${CAST}\` at all. Either the brand is no longer minted here, ` +
        'in which case it is unreachable and every payload in the package is whatever the ' +
        'compiler inferred, or the mint moved and this rule moves with it. A rule that only ' +
        'forbids goes green the moment its subject leaves.'
    )
  }
  return problems
}

/** Rule 4: the capture does not come back. */
export function checkCaptureIsGone(files) {
  const problems = []
  for (const file of files) {
    const normalized = file.path.replace(/\\/g, '/')
    if (normalized === PUSH_EXEMPT) continue
    const bare = stripComments(file.source)
    for (const hit of bare.matchAll(/\.push\(\s*[A-Za-z0-9_.]*\.toolCall(?![A-Za-z0-9_])/g)) {
      const line = bare.slice(0, hit.index).split('\n').length
      problems.push(
        `${normalized}:${line}: pushes a \`.toolCall\` into a collection, which is the shipped ` +
          'defect verbatim: `calls.push(fragment.toolCall)` inside the producer, upstream of ' +
          'every gate. The answer is minted by the collector from what the gate returned. The ' +
          `tool loop is the one admitted pusher and is excluded here by name, with its reason in ` +
          'TOOL_CALL_READERS.'
      )
    }
  }
  return problems
}

/** The four rules over one corpus. */
export function auditAnswerMinted(files) {
  return [
    ...checkToolCallReaders(files),
    ...checkBrandIsSoleMinted(files),
    ...checkCaptureIsGone(files),
  ]
}

function run() {
  const files = trackedFiles(repoRoot, {
    subject: 'ai src (D3-I1)',
    dirs: ['packages/ai/src'],
  }).map((rel) => ({ path: rel, source: readFileSync(join(repoRoot, rel), 'utf8') }))

  const problems = auditAnswerMinted(files)
  if (problems.length > 0) {
    console.error(
      `check-ai-answer-minted: ${problems.length} D3-I1 violation(s):\n  ` + problems.join('\n  ')
    )
    process.exit(1)
  }
  console.log(
    `check-ai-answer-minted: OK (${files.length} file(s); ${TOOL_CALL_READERS.length} declared ` +
      `\`.toolCall\` reader(s) held both ways, \`${CAST}\` only in ${MINT_MODULE} and present ` +
      'there, and no captured call pushed outside the tool loop).'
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

  // Every declared reader has to be PRESENT in a clean corpus, because rule 1 is held both
  // ways, so the fixtures are derived from the real list rather than from one hand-written
  // path: a fixture that names one module drifts the moment the list changes.
  const readers = (body = 'const c = fragment.toolCall\n') =>
    TOOL_CALL_READERS.map((entry) => ({
      path: entry.path,
      source: entry.path === MINT_MODULE ? body + '  return x as AdmittedPayload\n' : body,
    }))
  const other = (body) => ({
    path: 'packages/ai/src/extraction/ai_extract_controller.ts',
    source: body,
  })
  const clean = () => [
    ...readers(),
    other('const call = outcome.calls.find((c) => c.name === n)\n'),
  ]

  check('the clean corpus passes', auditAnswerMinted(clean()).length === 0)

  // Rule 1, both directions.
  check(
    'A `.toolCall` READ OUTSIDE THE THREE FAILS',
    auditAnswerMinted([...readers(), other('const c = fragment.toolCall\n')]).some((p) =>
      p.includes('ai_extract_controller.ts')
    )
  )
  check(
    'BOTH DIRECTIONS: a declared reader that stops reading fails',
    auditAnswerMinted([
      ...readers().map((f) =>
        f.path === PUSH_EXEMPT ? { path: f.path, source: 'const x = 1\n' } : f
      ),
      other('const x = 1\n'),
    ]).some((p) => p.includes('Delete the row'))
  )
  check(
    '`toolCalls` is a different thing and is not a read',
    auditAnswerMinted([...readers(), other('for (const c of message.toolCalls) use(c)\n')])
      .length === 0
  )
  check(
    '`toolCallId` is a different thing too',
    auditAnswerMinted([...readers(), other('const id = message.toolCallId\n')]).length === 0
  )

  // Rules 2 and 3.
  check(
    'A FORGED BRAND OUTSIDE THE MINT FAILS',
    auditAnswerMinted([...readers(), other('const a = raw as AdmittedPayload\n')]).some((p) =>
      p.includes('sanctioned assertion site')
    )
  )
  check(
    'BOTH DIRECTIONS: a mint that stops asserting fails',
    auditAnswerMinted(
      readers().map((f) =>
        f.path === MINT_MODULE ? { path: f.path, source: 'const c = fragment.toolCall\n' } : f
      )
    ).some((p) => p.includes('carries no'))
  )
  check(
    'THE LAUNDERED CAST in a carrier module fails, which a direct match misses',
    auditAnswerMinted(readers('const c = fragment.toolCall\nconst b = x as unknown as Y\n')).some(
      (p) => p.includes('laundered form')
    )
  )
  check(
    'an `as unknown as` OUTSIDE the carrier modules is somebody else’s rule',
    auditAnswerMinted([...readers(), other('const b = x as unknown as Y\n')]).length === 0
  )
  check(
    'ANTI-INERT: the mint missing from the set fails rather than passing over nothing',
    auditAnswerMinted([other('const x = 1\n')]).some((p) => p.includes('examined nothing'))
  )

  // Rule 4.
  check(
    'THE CAPTURE COMING BACK FAILS, and this is the shipped line',
    auditAnswerMinted([
      ...readers(),
      other('if (fragment.event === 1) calls.push(fragment.toolCall)\n'),
    ]).some((p) => p.includes('shipped defect verbatim'))
  )
  check(
    'the tool loop may push, which is the declared bound',
    auditAnswerMinted(
      readers('const c = fragment.toolCall\n').map((f) =>
        f.path === PUSH_EXEMPT
          ? { path: f.path, source: 'if (fragment.toolCall) calls.push(fragment.toolCall)\n' }
          : f
      )
    ).length === 0
  )

  // Comments and strings, which this guard's own header needs.
  check(
    'a `.toolCall` in a COMMENT is not a read',
    auditAnswerMinted([...readers(), other('// calls.push(fragment.toolCall)\n')]).length === 0
  )
  check(
    'a `.toolCall` in a STRING is not a read, which the mutant corpus writes out',
    auditAnswerMinted([
      ...readers(),
      {
        path: 'packages/ai/src/extraction/notes.ts',
        source: "const row = 'calls.push(fragment.toolCall)'\n",
      },
    ]).length === 0
  )

  console.log(`check-ai-answer-minted self-test: ${pass}/${pass + fail} cases passed`)
  if (fail > 0) process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--self-test')) selfTest()
  else run()
}
