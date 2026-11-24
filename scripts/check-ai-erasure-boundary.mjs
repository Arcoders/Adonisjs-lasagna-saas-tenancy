#!/usr/bin/env node
// check-ai-erasure-boundary: one module decides whether an erasure mark blocks a write.
//
// D13-I10 (R10) of `17-chat-retrieval.md`: "no file outside `erasure_boundary.ts` compares a value
// read from a key containing `AI_MEMORY_TOMBSTONE_INFIX` or built by `companionTombstoneKey`",
// which is grep-decidable because both key builders are named.
//
// ## WHAT THE TYPE ALREADY DOES, so this guard does not claim it
//
// `ErasureMarks` is nominal through a private field on an unexported class, so a pair of strings
// read at a call site is not assignable to `blocksWrite` and `blocksWrite` is the only comparison
// in the package. That is a real compile force. What it cannot see is a reader that compares the
// raw stored value itself and never calls `blocksWrite` at all, which is exactly what both shipped
// sites did, in opposite directions: the memory site compared `stamp > turnStartedAt`, so a tie
// WROTE, and the companion site compared `record.openedAt <= at`, so a tie DROPPED, with the
// argument for dropping written above the correct one.
//
// ## THE RULES
//
//   1. NO COMPARISON OPERATOR IN A FILE THAT NAMES A TOMBSTONE KEY BUILDER, outside the boundary
//      module and the two admitted consumers. The subject is the files that can reach a mark, and
//      what is forbidden is the comparison, read from source with comments and strings blanked.
//      Both key builders are named rather than guessed: `AI_MEMORY_TOMBSTONE_INFIX` for memory and
//      `companionTombstoneKey` for the companion, which is what makes the rule decidable.
//   2. THE TWO ADMITTED CONSUMERS CALL `blocksWrite(`, in both directions. A consumer that stops
//      calling it is either comparing by hand again or not deciding at all, and rule 1 is silent
//      on the second. This is the half that makes rule 1 worth running: an erasure boundary that
//      decides nothing is green under a rule that only forbids.
//   3. THE BOUNDARY MODULE IS THE ONLY MINT. `erasureMarksOf(` and `readErasureMarks(` are
//      declared there and the parse is not re-implemented elsewhere: no file outside it may
//      declare a function whose name contains `toMillis`, which is the exact helper both sites
//      used to fold `absent` and `unreadable` into one zero. The name is pinned rather than the
//      shape, and that is declared as a weakness rather than claimed as a rule.
//   4. ANTI-INERT. The boundary module and both consumers are in the scanned set, the boundary
//      module carries all three parse members by name, and the admitted set is asserted ABSENT
//      from rule 1's corpus rather than assumed absent, which is D10's lesson stated as a rule.
//
// ## WHAT IT CANNOT DO, in those words, and R10 labels it an honest weak mechanism
//
// It matches two named key builders. A THIRD erasure family with its own key name is invisible to
// it, which is R10's own known-uncaught row. Rule 3 pins a helper's NAME, so a re-implementation
// called something else passes; what it buys is that the cheap route back, copying the helper that
// was there, is a red build.
//
// Pure auditors exported for the self-test and the mutant corpus.

import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { trackedFiles } from './lib/tracked-files.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** The one module that parses an erasure mark and decides. */
export const BOUNDARY = 'packages/ai/src/compliance/erasure_boundary.ts'

/** The two consumers, which read their own marks and hand them over. */
export const CONSUMERS = Object.freeze([
  'packages/ai/src/chat/conversation_memory_service.ts',
  'packages/ai/src/companion/companion_session.ts',
])

/** The two key builders that make this rule decidable. */
export const KEY_BUILDERS = Object.freeze([
  'AI_MEMORY_TOMBSTONE_INFIX',
  'companionTombstoneKey',
])

/** The decision. */
export const DECIDER = 'blocksWrite('

/** The helper both sites used to fold absence and corruption into one zero. */
export const FOLDED = 'toMillis'

/** The three parse members, which the boundary module must name. */
export const MARK_KINDS = Object.freeze(["'absent'", "'at'", "'unreadable'"])

/** Blank comments and string literals, preserving length so a reported line is the real one. */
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
    if (ch === "'" || ch === '"' || ch === '`') {
      let j = i + 1
      while (j < source.length && source[j] !== ch) {
        if (source[j] === '\\') j++
        else if (source[j] === '\n' && ch !== '`') break
        j++
      }
      blank(i, j + 1)
      i = j + 1
      continue
    }
    i++
  }
  return out.join('')
}

/** Whether a file can reach an erasure mark at all: it names a key builder. */
export function namesAKeyBuilder(source) {
  const code = strip(source)
  return KEY_BUILDERS.some((name) => code.includes(name))
}

/** The corpus rule 1 runs over: files that reach a mark, minus the boundary and its two consumers. */
export function rule1Corpus(files) {
  const admitted = [BOUNDARY, ...CONSUMERS]
  return files.filter((file) => !admitted.includes(file.path) && namesAKeyBuilder(file.source))
}

/** Lines of a file carrying a numeric comparison, in code. */
export function comparisonLines(source) {
  // WHITESPACE ON BOTH SIDES, which is what tells a comparison from the two things that look like
  // one. `() => 1` carries a `>` with `=` before it and no space after the arrow's own operand,
  // and `Array<string>` carries both brackets with no space at all, so a bare `[<>]` rule reports
  // every arrow and every generic in the package: the first version did, on six of its own
  // fixtures. Prettier formats every real comparison in this tree with spaces, which is what makes
  // the narrower pattern exact rather than lucky, and the self-test pins both of the shapes it
  // must not report.
  return strip(source)
    .split('\n')
    .flatMap((line, index) => (/\s(?:<=|>=|<|>)\s/.test(line) ? [index + 1] : []))
}

/** Rule 1: a file that can reach a mark does not compare one. */
export function checkNoForeignComparison(files) {
  const problems = []
  for (const file of rule1Corpus(files)) {
    for (const line of comparisonLines(file.source)) {
      problems.push(
        `${file.path}:${line} compares a value in a module that names an erasure key builder, ` +
          `and the one comparison an erasure mark may reach is \`${DECIDER}\` in ${BOUNDARY}. ` +
          'The two shipped sites compared by hand in OPPOSITE directions, twenty files apart: a ' +
          'tie wrote at one and dropped at the other, with the argument for dropping written ' +
          'above the correct one. Hand the marks to `blocksWrite` and read its answer.'
      )
    }
  }
  return problems
}

/** Rule 2: both consumers decide through the boundary. The direction that forbids nothing. */
export function checkConsumersDecideThere(files) {
  const problems = []
  for (const path of CONSUMERS) {
    const file = files.find((entry) => entry.path === path)
    if (file === undefined) continue
    if (strip(file.source).includes(DECIDER)) continue
    problems.push(
      `${path} never calls \`${DECIDER}\`, so it either compares a mark by hand again or decides ` +
        'nothing at all. Rule 1 is silent on the second, which is why this direction exists: an ' +
        'erasure boundary that decides nothing lets every write through and reports no error.'
    )
  }
  return problems
}

/** Rule 3: the fold is not re-implemented. */
export function checkFoldIsNotReimplemented(files) {
  const problems = []
  for (const file of files) {
    if (file.path === BOUNDARY) continue
    const code = strip(file.source)
    if (!code.includes(`function ${FOLDED}`) && !code.includes(`const ${FOLDED}`)) continue
    problems.push(
      `${file.path} declares \`${FOLDED}\`, the helper that answered 0 for a mark that is PRESENT ` +
        'and unparseable as well as for one that is absent. That is the fail-open the ' +
        'three-member parse closed: a corrupted erasure mark read as "no erasure" and the write ' +
        `proceeded. The parse lives in ${BOUNDARY}.`
    )
  }
  return problems
}

/** Rule 4: anti-inert, four arms. */
export function checkCorpusIsReal(files) {
  const problems = []
  for (const path of [BOUNDARY, ...CONSUMERS]) {
    if (files.some((file) => file.path === path)) continue
    problems.push(
      `${path} is not in the scanned set, so the rule that names it judges nothing. Either the ` +
        'module moved, in which case the constant here moves with it in the same commit, or it ' +
        'is new and unstaged: every gate here reads `git ls-files`.'
    )
  }
  const boundary = files.find((file) => file.path === BOUNDARY)
  if (boundary !== undefined) {
    // THE RAW SOURCE AND NOT THE STRIPPED ONE, which is the correction this arm needed. A
    // discriminant member IS a string literal in TypeScript, so the strip that keeps rule 1 honest
    // blanks the very thing rule 4 looks for: read against the strip it reported all three members
    // missing from the file that declares them.
    const code = boundary.source
    for (const kind of MARK_KINDS) {
      if (code.includes(kind)) continue
      problems.push(
        `${BOUNDARY} does not name the mark member ${kind}. The three are the mechanism: folding ` +
          '`absent` and `unreadable` into one encoding is what made a corrupted mark read as no ' +
          'erasure, and a parse with two members cannot tell them apart.'
      )
    }
  }
  for (const path of [BOUNDARY, ...CONSUMERS]) {
    if (!rule1Corpus(files).some((file) => file.path === path)) continue
    problems.push(
      `${path} is inside rule 1's own corpus, so a module admitted to reach a mark would be ` +
        'reported as the violation. That is the shape where somebody adds an exemption and the ' +
        'rule stops meaning anything, and it is held here rather than assumed.'
    )
  }
  return problems
}

/** All four rules. */
export function auditErasureBoundary(files) {
  return [
    ...checkCorpusIsReal(files),
    ...checkConsumersDecideThere(files),
    ...checkNoForeignComparison(files),
    ...checkFoldIsNotReimplemented(files),
  ]
}

function run() {
  const files = trackedFiles(repoRoot, {
    subject: 'ai src (D13-I10)',
    dirs: ['packages/ai/src'],
  }).map((rel) => ({ path: rel, source: readFileSync(join(repoRoot, rel), 'utf8') }))

  const problems = auditErasureBoundary(files)
  if (problems.length > 0) {
    console.error(
      `check-ai-erasure-boundary: ${problems.length} D13-I10 violation(s):\n  ` +
        problems.join('\n  ')
    )
    process.exit(1)
  }
  // RULE 1'S CORPUS IS EMPTY TODAY AND THE LINE SAYS SO RATHER THAN COUNTING IT AS COVERAGE. Only
  // the two admitted consumers name a key builder, so rule 1 is PROSPECTIVE: it fires the day a
  // third module reaches a mark, which a self-test case pins. What carries live subjects today is
  // rule 2, over both consumers, rule 3 over the whole package and rule 4 over the parse.
  const reach = rule1Corpus(files).length
  console.log(
    `check-ai-erasure-boundary: OK (${files.length} file(s); rule 1 over ${reach} unadmitted ` +
      `file(s) naming a tombstone key builder${reach === 0 ? ', which is prospective today' : ''}; ` +
      `both consumers decide through ${DECIDER} in ${BOUNDARY}).`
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
  const goodBoundary = f(
    BOUNDARY,
    "export type ErasureMark = { kind: 'absent' } | { kind: 'at'; ms: number } | " +
      "{ kind: 'unreadable' }\n" +
      'export function blocksWrite(m, startedAt) {\n' +
      "  return m.marks.some((x) => x.kind === 'unreadable' || (x.kind === 'at' && x.ms >= startedAt))\n" +
      '}\n'
  )
  const goodMemory = f(
    CONSUMERS[0],
    `const key = \`\${P}:\${AI_MEMORY_TOMBSTONE_INFIX}:\${t}\`\nreturn ${DECIDER}marks, startedAt)\n`
  )
  const goodCompanion = f(
    CONSUMERS[1],
    `redis.get(companionTombstoneKey(tenantId))\nreturn ${DECIDER}marks, record.openedAt)\n`
  )
  const clean = [goodBoundary, goodMemory, goodCompanion]

  check('the clean corpus passes', auditErasureBoundary(clean).length === 0)

  // Rule 1, the shipped defect in a third module.
  check(
    'A THIRD READER COMPARING A MARK BY HAND FAILS',
    auditErasureBoundary([
      ...clean,
      f(
        'packages/ai/src/compliance/ai_compliance_service.ts',
        'const at = Number(await redis.get(companionTombstoneKey(t)))\nif (at > startedAt) return\n'
      ),
    ]).some((p) => p.includes('ai_compliance_service.ts:2') && p.includes('compares a value'))
  )
  check(
    'a third module that names NO key builder is out of range by construction',
    auditErasureBoundary([
      ...clean,
      f('packages/ai/src/cost/cost_gate.ts', 'if (micros > held) return\n'),
    ]).length === 0
  )
  check(
    'NO FALSE POSITIVE: a comparison quoted in a COMMENT is not one',
    auditErasureBoundary([
      ...clean,
      f(
        'packages/ai/src/compliance/attest.ts',
        '// companionTombstoneKey marks used to be read with at > startedAt\nconst x = 1\n'
      ),
    ]).length === 0
  )
  check(
    'NO FALSE POSITIVE: a comparison inside a STRING is not one',
    auditErasureBoundary([
      ...clean,
      f(
        'packages/ai/src/compliance/attest.ts',
        "const why = 'companionTombstoneKey: at > startedAt'\nconst x = 1\n"
      ),
    ]).length === 0
  )

  // Rule 2, the direction that forbids nothing.
  check(
    'BOTH DIRECTIONS: a consumer that stops deciding fails',
    auditErasureBoundary([
      goodBoundary,
      f(CONSUMERS[0], 'const key = `${AI_MEMORY_TOMBSTONE_INFIX}`\nreturn false\n'),
      goodCompanion,
    ]).some((p) => p.includes('never calls'))
  )
  check(
    'and so does the other one, which is why both are named',
    auditErasureBoundary([
      goodBoundary,
      goodMemory,
      f(CONSUMERS[1], 'redis.get(companionTombstoneKey(t))\nreturn false\n'),
    ]).some((p) => p.includes(CONSUMERS[1]))
  )

  // Rule 3, the fold.
  check(
    'THE FOLDED HELPER COMING BACK IS A VIOLATION',
    auditErasureBoundary([
      ...clean,
      f(
        'packages/ai/src/compliance/attest.ts',
        `function ${FOLDED}(v) {\n  return Number(v) || 0\n}\n`
      ),
    ]).some((p) => p.includes('answered 0 for a mark'))
  )
  check(
    'the boundary module may name it, which is where the parse lives',
    auditErasureBoundary([
      f(BOUNDARY, `${goodBoundary.source}function ${FOLDED}(v) {\n  return 0\n}\n`),
      goodMemory,
      goodCompanion,
    ]).length === 0
  )

  // Rule 4, anti-inert.
  check(
    'ANTI-INERT: the boundary missing from the set fails',
    auditErasureBoundary([goodMemory, goodCompanion]).some((p) =>
      p.includes(`${BOUNDARY} is not in the scanned set`)
    )
  )
  check(
    'ANTI-INERT: a boundary with only TWO mark members fails',
    auditErasureBoundary([
      f(
        BOUNDARY,
        "export type ErasureMark = { kind: 'absent' } | { kind: 'at'; ms: number }\n" +
          'export function blocksWrite() {}\n'
      ),
      goodMemory,
      goodCompanion,
    ]).some((p) => p.includes("'unreadable'"))
  )
  check(
    'ANTI-INERT: the admitted set is never inside rule 1\'s corpus, held not assumed',
    rule1Corpus(clean).length === 0
  )

  // The strip.
  check(
    'the strip PRESERVES LENGTH, so a reported line is the real one',
    strip("const a = 'x > y' // z\n").length === "const a = 'x > y' // z\n".length
  )
  check('an arrow function is not a comparison', comparisonLines('const f = () => 1\n').length === 0)

  console.log(`check-ai-erasure-boundary self-test: ${pass}/${pass + fail} cases passed`)
  if (fail > 0) process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--self-test')) selfTest()
  else run()
}
