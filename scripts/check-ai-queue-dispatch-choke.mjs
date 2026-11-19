#!/usr/bin/env node
// check-ai-queue-dispatch-choke: Q7's single mint, held by FILE rather than by property name.
//
// Q7 of `08-cost-quota.md` (D5-I7): "No payload reaches Redis without passing one serialized-size
// ceiling, applied at the dispatch site, for every payload shape."
//
// THE DEFECT WAS THE CEILING'S ADDRESS. `AI_BATCH_PAYLOAD_MAX_BYTES` was attached to one payload
// SHAPE and applied from the controller, so `AiIngestionQueue.submit` beside it dispatched whatever
// it was handed with no size check at all: `sourceUrl` has no length bound, the payload carries two
// reservations and the metadata, and Redis accepts a multi-megabyte entry without complaining once.
// A field-level bound closes only the field somebody thought of, and the next unbounded field
// arrives with the next payload version, so the ceiling belongs to the ACT of writing to a shared
// Redis.
//
// WHY IT IS FILE-BOUND, WHICH IS THE REVIEW'S OWN CORRECTION. The obvious rule is a pattern like
// `\.queue\.dispatch\s*\(`, and it is evaded by `this.#queue` or `deps.rail` on the first attempt.
// So the rule is about WHERE rather than about spelling:
//
//   1. A CALL TO THE QUEUE RAIL'S `dispatch` APPEARS ONLY IN `ingestion_queue.ts`. Anywhere else is
//      a second place a payload can reach Redis, which is the defect.
//   2. INSIDE THAT FILE IT APPEARS ONLY WITHIN `#dispatchBounded`, held by brace span and not by a
//      count, because a count is not a locator: moving the call to another method in the same file
//      keeps every count the same. That is the lesson `check-ai-invariant-18.mjs` paid for in D4.
//   3. THE MINT HAS CALLERS, which is the anti-inert half. Zero callers of `#dispatchBounded` means
//      the choke forbids a shape nothing produces, and a guard that only forbids can be satisfied
//      by deleting the feature.
//   4. THE CEILING IS READ WHERE IT IS ENFORCED. `AI_QUEUE_PAYLOAD_MAX_BYTES` must be compared
//      inside the mint's span, because rules 1 to 3 are all true of a `#dispatchBounded` that
//      bounds nothing, which is the shape the defect had under a different name.
//
// WHAT THIS CANNOT DO, in Q7's own words: the file-level scan does not stop a third method inside
// `ingestion_queue.ts` being written around `#dispatchBounded`. Rule 2 reduces that residue to one
// small class, a method that calls `dispatch` from inside the file and outside the mint, which rule
// 2 catches; what is left is a method that calls the MINT and then does something unbounded of its
// own, and no source rule sees that. It also says nothing about a host's own queue
// implementation, which is the host's.
//
// Pure auditors exported for the self-test and the mutant corpus; the runner scans via git
// ls-files.

import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { trackedFiles } from './lib/tracked-files.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** The one module that may write to the queue rail. */
export const QUEUE_MODULE = 'packages/ai/src/async/ingestion_queue.ts'

/** The one method inside it that may do the writing. */
export const DISPATCH_MINT = '#dispatchBounded'

/** The ceiling the mint must compare against, by name. */
export const CEILING = 'AI_QUEUE_PAYLOAD_MAX_BYTES'

/** Strip block and line comments, so a mention in prose is never a finding. */
export function stripComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, '')
}

/** Every 1-indexed line of `source` carrying `needle`, comments stripped. */
function linesOf(source, needle) {
  const found = []
  stripComments(source)
    .split('\n')
    .forEach((text, index) => {
      if (text.includes(needle)) found.push(index + 1)
    })
  return found
}

/**
 * The 1-indexed span of a class METHOD, by brace column.
 *
 * A method body closes with `  }` at two spaces, which is what prettier guarantees inside a class
 * in this package. Crude, and it only has to be right about one method in one file, which is the
 * same bound `check-ai-reserve-choke.mjs`'s span reader declares for a top-level function.
 */
export function spanOfMethod(source, name) {
  const lines = stripComments(source).split('\n')
  const open = lines.findIndex((text) => text.includes(`${name}(`) && /^ {2}(async )?#?\w/.test(text))
  if (open === -1) return null
  for (let at = open + 1; at < lines.length; at += 1) {
    if (lines[at] === '  }') return { from: open + 1, to: at + 1 }
  }
  return { from: open + 1, to: lines.length }
}

/** Rules 1 and 2: who dispatches, and from where inside the owner. */
export function checkDispatchIsCornered(files) {
  const problems = []
  const owner = files.find((file) => file.path === QUEUE_MODULE)

  for (const { path, source } of files) {
    if (path === QUEUE_MODULE) continue
    for (const line of linesOf(source, '.dispatch(')) {
      problems.push(
        `${path}:${line}: a call to the queue rail's \`dispatch\` outside \`${QUEUE_MODULE}\`. The ` +
          'serialized-size ceiling is applied at the one dispatch site, so a second site is a ' +
          'payload shape that reaches Redis unexamined, which is the defect Q7 closes.'
      )
    }
  }

  if (owner === undefined) {
    problems.push(
      `${QUEUE_MODULE} is not in the scanned set, so every rule here would report OK having ` +
        'examined nothing.'
    )
    return problems
  }

  const span = spanOfMethod(owner.source, DISPATCH_MINT)
  if (span === null) {
    problems.push(
      `${QUEUE_MODULE}: no \`${DISPATCH_MINT}(\` method, so Q7's single mint does not exist and ` +
        'the rules above are watching a file with no choke in it.'
    )
    return problems
  }
  const inside = []
  for (const line of linesOf(owner.source, '.dispatch(')) {
    if (line < span.from || line > span.to) {
      problems.push(
        `${QUEUE_MODULE}:${line}: a \`dispatch(\` outside \`${DISPATCH_MINT}\`'s body (lines ` +
          `${span.from} to ${span.to}). A count is not a locator: moving the call to another ` +
          'method in this file keeps every count the same.'
      )
    } else {
      inside.push(line)
    }
  }
  // A FLOOR, AND A PLANT IS WHAT ASKED FOR IT. Moving the dispatch out of the mint and into a
  // private helper was planted to make rule 2 go red, and the plant SURVIVED: the edit left the
  // tree with no `dispatch(` anywhere at all, and every rule here was true of that. Rule 3 holds
  // that the mint has callers, rule 4 that it names the ceiling and measures bytes, and all three
  // are true of a queue that never dispatches. An empty subject is a finding, not a pass.
  if (inside.length === 0) {
    problems.push(
      `${QUEUE_MODULE}: \`${DISPATCH_MINT}\` contains no \`dispatch(\` call, so this module ` +
        'writes to the queue rail nowhere and every rule here would be judging a choke with no ' +
        'subject. Either the dispatch moved, in which case these rules are watching the wrong ' +
        'file, or it is gone, in which case so is the feature.'
    )
  }
  return problems
}

/** Rule 3: the mint is reached. */
export function checkMintIsReached(files) {
  const problems = []
  const owner = files.find((file) => file.path === QUEUE_MODULE)
  if (owner === undefined) return problems
  const bare = stripComments(owner.source)
  const span = spanOfMethod(owner.source, DISPATCH_MINT)
  if (span === null) return problems
  const callers = bare
    .split('\n')
    .map((text, index) => ({ text, line: index + 1 }))
    .filter(
      (row) =>
        row.text.includes(`this.${DISPATCH_MINT}(`) && (row.line < span.from || row.line > span.to)
    )
  if (callers.length === 0) {
    problems.push(
      `${QUEUE_MODULE}: nothing calls \`this.${DISPATCH_MINT}(\`, so the choke is inert and the ` +
        'rules above forbid a shape nothing produces. Q7 has two callers, `submit` and ' +
        '`submitBatch`, and a guard that only forbids can otherwise be satisfied by deleting the ' +
        'feature.'
    )
  }
  return problems
}

/** Rule 4: the mint bounds something. */
export function checkMintBounds(files) {
  const problems = []
  const owner = files.find((file) => file.path === QUEUE_MODULE)
  if (owner === undefined) return problems
  const span = spanOfMethod(owner.source, DISPATCH_MINT)
  if (span === null) return problems
  const lines = stripComments(owner.source).split('\n')
  const body = lines.slice(span.from - 1, span.to).join('\n')
  // A COMPARISON AND NOT A MENTION, WHICH IS THE SECOND THING A SURVIVING PLANT TAUGHT THIS FILE.
  // Changing the comparison to `bytes > Number.POSITIVE_INFINITY` was planted to make this rule go
  // red and it did not, because the ceiling's NAME still appeared in the refusal message two lines
  // down: `queue ceiling is ${AI_QUEUE_PAYLOAD_MAX_BYTES}`. That is "a counter is not a locator"
  // one more time, in a rule of mine, so the name has to sit in a relational expression.
  const compared = new RegExp(`[<>]=?\\s*${CEILING}\\b|\\b${CEILING}\\s*[<>]=?`)
  if (!compared.test(body)) {
    problems.push(
      `${QUEUE_MODULE}: \`${DISPATCH_MINT}\` never COMPARES anything against \`${CEILING}\`, so ` +
        'it is a sole dispatch that bounds nothing. Rules 1 to 3 are all true of that, and so is ' +
        "naming the ceiling in a message, which is the defect wearing the choke's name."
    )
  }
  if (!/Buffer\.byteLength\s*\(/.test(body)) {
    problems.push(
      `${QUEUE_MODULE}: \`${DISPATCH_MINT}\` never measures the payload with ` +
        '`Buffer.byteLength(`, so whatever it compares is not the serialized size that reaches ' +
        'Redis.'
    )
  }
  return problems
}

/** Every rule over one file set. */
export function auditDispatchChoke(files) {
  return [
    ...checkDispatchIsCornered(files),
    ...checkMintIsReached(files),
    ...checkMintBounds(files),
  ]
}

function run() {
  const files = trackedFiles(repoRoot, {
    subject: 'ai src (Q7, the queue dispatch choke)',
    dirs: ['packages/ai/src'],
  }).map((rel) => ({ path: rel, source: readFileSync(join(repoRoot, rel), 'utf8') }))

  const problems = auditDispatchChoke(files)
  const sites = files.reduce((total, file) => total + linesOf(file.source, '.dispatch(').length, 0)
  console.log(
    `check-ai-queue-dispatch-choke: ${files.length} AI source file(s), ${sites} dispatch site(s).`
  )
  if (problems.length > 0) {
    console.error(
      `check-ai-queue-dispatch-choke: ${problems.length} Q7 violation(s):\n  ` +
        problems.join('\n  ')
    )
    process.exit(1)
  }
  console.log(
    'check-ai-queue-dispatch-choke: OK (one bounded dispatch, inside its own module, reached by ' +
      'both submits and measuring what it sends).'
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

  const owner = (body) => ({
    path: QUEUE_MODULE,
    source:
      'export default class AiIngestionQueue {\n' +
      '  async submit(payload, jobId) {\n' +
      '    await this.#dispatchBounded(payload.tenantId, NAME, payload, jobId, MSG)\n' +
      '  }\n' +
      body +
      '}\n',
  })
  const mint =
    '  async #dispatchBounded(tenantId, jobName, payload, jobId, outageMessage) {\n' +
    '    const bytes = Buffer.byteLength(JSON.stringify(payload), "utf8")\n' +
    '    if (bytes > AI_QUEUE_PAYLOAD_MAX_BYTES) throw new AIException("invalid_request", "x")\n' +
    '    await this.deps.queue.dispatch(tenantId, jobName, payload, { jobId })\n' +
    '  }\n'
  const clean = [owner(mint)]
  const one = (problems) => problems.length === 1

  // Rule 1.
  check('1 the clean tree passes', checkDispatchIsCornered(clean).length === 0)
  check(
    '1 a dispatch in another file is a finding',
    one(
      checkDispatchIsCornered([
        ...clean,
        { path: 'packages/ai/src/a.ts', source: 'await q.dispatch(t, n, p, o)' },
      ])
    )
  )
  check(
    '1 the receiver spelling does not matter, which is the review\\u2019s correction',
    one(
      checkDispatchIsCornered([
        ...clean,
        { path: 'packages/ai/src/a.ts', source: 'await this.#rail.dispatch(t, n, p, o)' },
      ])
    )
  )
  check(
    '1 a dispatch in a COMMENT is not a finding',
    checkDispatchIsCornered([
      ...clean,
      { path: 'packages/ai/src/a.ts', source: '// never call .dispatch( here' },
    ]).length === 0
  )
  check(
    '1 a missing owner module is a finding',
    one(checkDispatchIsCornered([{ path: 'packages/ai/src/a.ts', source: 'const x = 1' }]))
  )
  check(
    '1 a deleted mint is a finding naming it',
    (() => {
      const problems = checkDispatchIsCornered([
        owner('  async other() {\n    await this.deps.queue.dispatch(a, b, c, d)\n  }\n'),
      ])
      return problems.length === 1 && problems[0].includes('#dispatchBounded(')
    })()
  )

  // Rule 2.
  check(
    '2 a dispatch in ANOTHER method of the owner is a finding, with the count unchanged',
    (() => {
      const moved = owner(
        '  async #dispatchBounded(a, b, c, d, e) {\n' +
          '    const bytes = Buffer.byteLength(JSON.stringify(c), "utf8")\n' +
          '    if (bytes > AI_QUEUE_PAYLOAD_MAX_BYTES) throw new Error("x")\n' +
          '    await this.#reallySend(a, b, c, d)\n' +
          '  }\n' +
          '  async #reallySend(a, b, c, d) {\n' +
          '    await this.deps.queue.dispatch(a, b, c, { jobId: d })\n' +
          '  }\n'
      )
      // TWO findings and both are true, which the case says out loud rather than relaxing to an
      // "at least one": the dispatch is outside the mint AND the mint now contains none. Asserting
      // one would have hidden the floor the surviving plant asked for.
      const problems = checkDispatchIsCornered([moved])
      return (
        problems.length === 2 &&
        problems.some((problem) => problem.includes("outside `#dispatchBounded`'s body")) &&
        problems.some((problem) => problem.includes('contains no `dispatch(` call'))
      )
    })()
  )

  // Rule 3.
  check('3 the clean tree passes', checkMintIsReached(clean).length === 0)
  check(
    '3 a mint nothing calls is a finding',
    (() => {
      const inert = {
        path: QUEUE_MODULE,
        source: 'export default class AiIngestionQueue {\n' + mint + '}\n',
      }
      return one(checkMintIsReached([inert]))
    })()
  )
  check(
    '3 a call from INSIDE the mint does not count as a caller',
    (() => {
      const recursive = {
        path: QUEUE_MODULE,
        source:
          'export default class AiIngestionQueue {\n' +
          '  async #dispatchBounded(a, b, c, d, e) {\n' +
          '    const bytes = Buffer.byteLength(JSON.stringify(c), "utf8")\n' +
          '    if (bytes > AI_QUEUE_PAYLOAD_MAX_BYTES) await this.#dispatchBounded(a, b, c, d, e)\n' +
          '    await this.deps.queue.dispatch(a, b, c, { jobId: d })\n' +
          '  }\n}\n',
      }
      return one(checkMintIsReached([recursive]))
    })()
  )

  // Rule 4.
  check('4 the clean tree passes', checkMintBounds(clean).length === 0)
  check(
    '4 a mint that names no ceiling is a finding',
    (() => {
      const unbounded = owner(
        '  async #dispatchBounded(a, b, c, d, e) {\n' +
          '    const bytes = Buffer.byteLength(JSON.stringify(c), "utf8")\n' +
          '    await this.deps.queue.dispatch(a, b, c, { jobId: d })\n' +
          '  }\n'
      )
      const problems = checkMintBounds([unbounded])
      return problems.length === 1 && problems[0].includes(CEILING)
    })()
  )
  check(
    '4 a mint that compares the ceiling without measuring is a finding',
    (() => {
      const unmeasured = owner(
        '  async #dispatchBounded(a, b, c, d, e) {\n' +
          '    if (c.length > AI_QUEUE_PAYLOAD_MAX_BYTES) throw new Error("x")\n' +
          '    await this.deps.queue.dispatch(a, b, c, { jobId: d })\n' +
          '  }\n'
      )
      const problems = checkMintBounds([unmeasured])
      return problems.length === 1 && problems[0].includes('Buffer.byteLength')
    })()
  )
  check(
    '4 the ceiling named only in a COMMENT inside the mint is a finding',
    (() => {
      const commented = owner(
        '  async #dispatchBounded(a, b, c, d, e) {\n' +
          '    // AI_QUEUE_PAYLOAD_MAX_BYTES is checked elsewhere\n' +
          '    const bytes = Buffer.byteLength(JSON.stringify(c), "utf8")\n' +
          '    await this.deps.queue.dispatch(a, b, c, { jobId: d })\n' +
          '  }\n'
      )
      return checkMintBounds([commented]).length === 1
    })()
  )

  // The span reader.
  check(
    'span reads a class method',
    (() => {
      const got = spanOfMethod(
        'class X {\n  async #m(a) {\n    body()\n  }\n  other() {}\n}\n',
        '#m'
      )
      return got?.from === 2 && got?.to === 4
    })()
  )
  check('span is null for an absent method', spanOfMethod('class X {}\n', '#m') === null)

  check(
    '2 a mint with NO dispatch in it at all is a finding, which a surviving plant asked for',
    (() => {
      const empty = owner(
        '  async #dispatchBounded(a, b, c, d, e) {\n' +
          '    const bytes = Buffer.byteLength(JSON.stringify(c), "utf8")\n' +
          '    if (bytes > AI_QUEUE_PAYLOAD_MAX_BYTES) throw new Error("x")\n' +
          '  }\n'
      )
      const problems = checkDispatchIsCornered([empty])
      return problems.length === 1 && problems[0].includes('contains no `dispatch(` call')
    })()
  )
  check(
    '4 the ceiling named in a MESSAGE but never compared is a finding',
    (() => {
      const messaged = owner(
        '  async #dispatchBounded(a, b, c, d, e) {\n' +
          '    const bytes = Buffer.byteLength(JSON.stringify(c), "utf8")\n' +
          '    if (bytes > Number.POSITIVE_INFINITY) {\n' +
          '      throw new Error(`ceiling is ${AI_QUEUE_PAYLOAD_MAX_BYTES}`)\n' +
          '    }\n' +
          '    await this.deps.queue.dispatch(a, b, c, { jobId: d })\n' +
          '  }\n'
      )
      const problems = checkMintBounds([messaged])
      return problems.length === 1 && problems[0].includes('never COMPARES')
    })()
  )
  check(
    '4 the comparison written the other way round is admitted',
    checkMintBounds([
      owner(
        '  async #dispatchBounded(a, b, c, d, e) {\n' +
          '    const bytes = Buffer.byteLength(JSON.stringify(c), "utf8")\n' +
          '    if (AI_QUEUE_PAYLOAD_MAX_BYTES < bytes) throw new Error("x")\n' +
          '    await this.deps.queue.dispatch(a, b, c, { jobId: d })\n' +
          '  }\n'
      ),
    ]).length === 0
  )

  // All rules.
  check('all pass over the clean tree', auditDispatchChoke(clean).length === 0)

  console.log(`check-ai-queue-dispatch-choke self-test: ${pass}/${pass + fail} cases passed`)
  if (fail > 0) process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--self-test')) selfTest()
  else run()
}
