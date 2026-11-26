#!/usr/bin/env node
// check-ai-companion-ending-reachable: every companion stream ending is one some branch produces,
// and every signal composed into the wait has a decision about what its firing means.
//
// D2-I3 (C8): "A companion stream's ending is unobserved until something observes it, and every
// abort source says which ending it is."
//
// THE REACHABILITY DIRECTION HAS NO TYPE FORM AND THE INVARIANT SAYS SO, in those words: a total
// `Record` over the vocabulary merely restates the compiler, so "a declared ending that no branch
// can produce" is a source scan or it is nothing. That is rule 2, and it is the half the design
// named. The other three rules are holes the design did NOT name, and two of them are claims it
// makes which this file measured false.
//
// ## RULE 4 EXISTS BECAUSE THE INVARIANT'S COMPILE CLAIM IS FALSE, PLANTED AND WATCHED
//
// `04-carrier.md` says "A fourth abort source composed at `:153` without a decision is a compile
// error in `ATTRIBUTION_BY_SOURCE`". It is not. `composeSignals` takes an array, so a fourth element
// added to the call changes nothing about the arity of a `Record` keyed on a separate `as const`
// array: plantedy on 2026-11-26 against `tsc --noEmit --strict`, a four-element `composeSignals` call
// beside a three-member `ATTRIBUTION_BY_SOURCE` compiled CLEAN. The compiler cannot count the
// arguments of a call, which is exactly the shape section 7 of that document warns about: "every
// 'this spec goes red' claim here was read from spec source during the design pass, none was
// verified by planting the mutant and observing". So the arity tie is a SCAN, and it is named as
// one. A fourth signal composed with no row is this guard going red, not the build.
//
// ## RULE 1 EXISTS BECAUSE `Extract` FAILS SILENTLY
//
// `CompanionStreamEnding` is `Extract<AiCompanionSessionOutcome, 'delivered' | ...>`. A typo in one
// of those literals does not fail: `Extract` of a non-member is `never`, so the union silently
// LOSES a member and every total `Record` over it silently loses a row with it. The defect this
// invariant repairs was an ending nothing could say; a misspelt `Extract` arm is the same defect
// arriving through the repair's own type. Rule 1 holds every literal in the `Extract` against
// `AI_COMPANION_SESSION_OUTCOMES` as `constants.ts` spells it.
//
// ## RULE 3 IS THE SOLE-MUTATOR HALF
//
// The repair's force is that an ending is OBSERVED through one function and RESOLVED once in the
// `finally`. A branch assigning `state.observed` directly is the pre-fix shape with a new field
// name, and nothing in the type stops it: the field is a property of a local object literal, so it
// has no privacy to borrow. One assignment, inside `observe`.
//
// WHAT THIS CANNOT DO. It reads text, so an ending produced by a computed string is invisible to
// rule 2, and a `Record` built by `Object.fromEntries` would be invisible to rule 4. Both are
// refused by the file being the one place these three tables live rather than by a rule. And none
// of it makes a single MAPPING correct: a resolver sending a revocation to `expired` passes every
// rule here, which is the invariant's own first honest limit and is the four specs' job.
//
// Pure auditors exported for the self-test and the mutant corpus.

import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** The module that owns the ending type, the abort-source vocabulary and both tables. */
export const RUNNER = 'packages/ai/src/companion/companion_stream.ts'

/** Where the shared session vocabulary is declared. */
export const VOCABULARY = 'packages/ai/src/config/constants.ts'

/** Strip block and line comments, so prose naming an ending is never a production site. */
export function stripComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, '')
}

/** The members of an `as const` string array, by its declared name. */
export function constArrayMembers(source, name) {
  const open = new RegExp(`const ${name} = \\[`).exec(source)
  if (open === null) return null
  const rest = source.slice(open.index + open[0].length)
  const close = rest.indexOf(']')
  if (close < 0) return null
  return [...rest.slice(0, close).matchAll(/'([a-z_]+)'/g)].map((hit) => hit[1])
}

/** The literals `CompanionStreamEnding`'s `Extract` names, in declaration order. */
export function endingMembers(source) {
  const open = /export type CompanionStreamEnding = Extract</.exec(source)
  if (open === null) return null
  const rest = source.slice(open.index + open[0].length)
  const close = rest.indexOf('>')
  if (close < 0) return null
  return [...rest.slice(0, close).matchAll(/'([a-z_]+)'/g)].map((hit) => hit[1])
}

/** Rule 1: every `Extract` arm is a real member, because `Extract` of a typo is `never`. */
export function checkEndingArmsAreMembers(files) {
  const problems = []
  const runner = files.find((file) => file.path === RUNNER)
  const vocabulary = files.find((file) => file.path === VOCABULARY)
  if (runner === undefined || vocabulary === undefined) {
    problems.push(
      `${RUNNER} and ${VOCABULARY} must both be in the scanned set, or this guard reports OK ` +
        'having examined nothing. They are the ending type and the vocabulary it extracts from.'
    )
    return problems
  }
  const arms = endingMembers(stripComments(runner.source))
  if (arms === null) {
    problems.push(
      `${RUNNER}: no \`export type CompanionStreamEnding = Extract<\`. It is D2-I3's type; if it ` +
        'moved, move this guard with it rather than leaving it green over nothing.'
    )
    return problems
  }
  const declared = constArrayMembers(stripComments(vocabulary.source), 'AI_COMPANION_SESSION_OUTCOMES')
  if (declared === null) {
    problems.push(`${VOCABULARY}: no \`AI_COMPANION_SESSION_OUTCOMES\` array to hold the arms against.`)
    return problems
  }
  for (const arm of arms) {
    if (!declared.includes(arm)) {
      problems.push(
        `${RUNNER}: \`CompanionStreamEnding\` extracts '${arm}', which is not a member of ` +
          `AI_COMPANION_SESSION_OUTCOMES (${declared.join(', ')}). \`Extract\` of a non-member is ` +
          '`never`, so this does not fail to compile: the union silently loses the arm and every ' +
          'total `Record` over it loses a row with it.'
      )
    }
  }
  if (arms.length < 4) {
    problems.push(
      `${RUNNER}: \`CompanionStreamEnding\` extracts ${arms.length} arm(s). Four is the shipped ` +
        'floor (delivered, expired, disconnected, unavailable) before D2-I3 added two, so fewer ' +
        'means the type has been narrowed rather than that this rule has nothing to do.'
    )
  }
  return problems
}

/**
 * Rule 2: every ending is produced somewhere.
 *
 * A production site is an `observe('x')` call, a value in `ATTRIBUTION_BY_SOURCE`, or a bare
 * `return 'x'` in the attribution fallback. Keys are deliberately not sites: `EMISSION_BY_ENDING`
 * is keyed on the whole union by the compiler, so counting its keys would make every ending
 * reachable by construction, which is the restatement this rule exists instead of.
 */
export function checkEveryEndingIsProduced(files) {
  const problems = []
  const runner = files.find((file) => file.path === RUNNER)
  if (runner === undefined) {
    problems.push(`${RUNNER} is not in the scanned set, so this guard would report OK over nothing.`)
    return problems
  }
  const bare = stripComments(runner.source)
  const arms = endingMembers(bare)
  if (arms === null) return problems // rule 1 has already reported it

  const produced = new Set()
  for (const hit of bare.matchAll(/observe\('([a-z_]+)'\)/g)) produced.add(hit[1])
  for (const hit of bare.matchAll(/^ {2}[a-z]+: '([a-z_]+)',$/gm)) produced.add(hit[1])
  for (const hit of bare.matchAll(/return '([a-z_]+)'$/gm)) produced.add(hit[1])

  for (const arm of arms) {
    if (!produced.has(arm)) {
      problems.push(
        `${RUNNER}: '${arm}' is a \`CompanionStreamEnding\` and no branch produces it. A declared ` +
          'ending no branch can reach is a label on a dashboard that is always zero, and the ' +
          'reachability direction has no type form: a total `Record` over the union restates the ' +
          'compiler. Produce it through `observe(...)`, a row of `ATTRIBUTION_BY_SOURCE`, or the ' +
          'attribution fallback.'
      )
    }
  }
  return problems
}

/** Rule 3: `state.observed` has exactly one writer, and it is `observe`. */
export function checkObserveIsTheSoleMutator(files) {
  const problems = []
  const runner = files.find((file) => file.path === RUNNER)
  if (runner === undefined) return problems
  const bare = stripComments(runner.source)
  const writes = [...bare.matchAll(/state\.observed\s*=/g)]
  if (writes.length !== 1) {
    problems.push(
      `${RUNNER}: \`state.observed\` is assigned ${writes.length} time(s) and must be assigned ` +
        'exactly once, inside `observe`. The field is a property of a local object literal and so ' +
        'has no privacy to borrow: a branch writing it directly is the pre-fix shape under a new ' +
        'name, with the ending decided where the branch happened to be rather than once at the end.'
    )
    return problems
  }
  const observe = /const observe = \([a-z]+: CompanionStreamEnding\): void => \{\s*state\.observed =/
  if (!observe.test(bare)) {
    problems.push(
      `${RUNNER}: the one assignment to \`state.observed\` is not the body of \`observe\`. The ` +
        'seam is what makes the three observation sites one decision; an assignment somewhere ' +
        'else satisfies the count and defeats the point.'
    )
  }
  return problems
}

/**
 * Rule 4: the composed signals and the abort-source vocabulary have the same arity.
 *
 * THE RULE THE DOCUMENT THOUGHT WAS THE COMPILER'S. Measured false by planting: a fourth element in
 * the `composeSignals` array beside a three-member `ATTRIBUTION_BY_SOURCE` compiles clean, because
 * no type relates the arguments of a call to the keys of a `Record`.
 */
export function checkComposedSignalsAreAllAttributed(files) {
  const problems = []
  const runner = files.find((file) => file.path === RUNNER)
  if (runner === undefined) return problems
  const bare = stripComments(runner.source)

  const sources = constArrayMembers(bare, 'AI_COMPANION_ABORT_SOURCES')
  if (sources === null) {
    problems.push(`${RUNNER}: no \`AI_COMPANION_ABORT_SOURCES\` array. It is the vocabulary rule 4 counts against.`)
    return problems
  }
  const call = /composeSignals\(\[([^\]]*)\]\)/.exec(bare)
  if (call === null) {
    problems.push(
      `${RUNNER}: no \`composeSignals([...])\` call. The composed wait is what the abort sources ` +
        'describe; without it this rule would pass over nothing.'
    )
    return problems
  }
  const composed = call[1]
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
  if (composed.length !== sources.length) {
    problems.push(
      `${RUNNER}: \`composeSignals\` composes ${composed.length} signal(s) ` +
        `(${composed.join(', ')}) and AI_COMPANION_ABORT_SOURCES names ${sources.length} ` +
        `(${sources.join(', ')}). A signal composed into the wait with no row in ` +
        'ATTRIBUTION_BY_SOURCE is a way for a stream to end that nothing can name, which is the ' +
        'defect D2-I3 repairs: the liveness signal was composed and read by nobody for the whole ' +
        'life of this file. This is NOT a compile error, despite `04-carrier.md` saying so.'
    )
  }

  const table = /const ATTRIBUTION_BY_SOURCE: Record<AiCompanionAbortSource, CompanionStreamEnding> = \{([^}]*)\}/.exec(
    bare
  )
  if (table === null) {
    problems.push(
      `${RUNNER}: no \`ATTRIBUTION_BY_SOURCE: Record<AiCompanionAbortSource, CompanionStreamEnding>\`. ` +
        'The annotation is what makes the table total over the vocabulary; a bare object literal is ' +
        'a map that happens to have three keys.'
    )
  }
  return problems
}

/** All four rules over one corpus. */
export function auditCompanionEndings(files) {
  return [
    ...checkEndingArmsAreMembers(files),
    ...checkEveryEndingIsProduced(files),
    ...checkObserveIsTheSoleMutator(files),
    ...checkComposedSignalsAreAllAttributed(files),
  ]
}

function run() {
  const files = [RUNNER, VOCABULARY].map((rel) => ({
    path: rel,
    source: readFileSync(join(repoRoot, rel), 'utf8'),
  }))
  const problems = auditCompanionEndings(files)
  if (problems.length > 0) {
    console.error(
      `check-ai-companion-ending-reachable: ${problems.length} D2-I3 violation(s):\n  ` +
        problems.join('\n  ')
    )
    process.exit(1)
  }
  const arms = endingMembers(stripComments(files[0].source)) ?? []
  console.log(
    `check-ai-companion-ending-reachable: OK (${arms.length} ending(s) [${arms.join(', ')}], each ` +
      'produced by a branch, one writer, every composed signal attributed).'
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

  const vocabulary = (members = ALL) => ({
    path: VOCABULARY,
    source: `export const AI_COMPANION_SESSION_OUTCOMES = [\n${members
      .map((m) => `  '${m}',`)
      .join('\n')}\n] as const\n`,
  })
  const ALL = [
    'opened',
    'resumed',
    'delivered',
    'expired',
    'disconnected',
    'unavailable',
    'refused',
    'revoked',
    'unreadable',
  ]

  const runnerSource = (overrides = {}) => {
    const {
      extract = "'delivered' | 'expired' | 'disconnected' | 'unavailable' | 'revoked' | 'unreadable'",
      sources = "['liveness', 'deadline', 'disconnect']",
      composed = '[disconnect.signal, deadline.signal, options.livenessSignal]',
      attribution =
        'const ATTRIBUTION_BY_SOURCE: Record<AiCompanionAbortSource, CompanionStreamEnding> = {\n' +
        "  liveness: 'revoked',\n  deadline: 'expired',\n  disconnect: 'disconnected',\n}\n",
      observeBody = 'const observe = (seen: CompanionStreamEnding): void => {\n      state.observed = seen\n    }\n',
      body =
        "      observe('delivered')\n      observe('unreadable')\n      observe('unavailable')\n" +
        "      return 'unavailable'\n",
    } = overrides
    return (
      `export type CompanionStreamEnding = Extract<\n  AiCompanionSessionOutcome,\n  ${extract}\n>\n` +
      `export const AI_COMPANION_ABORT_SOURCES = ${sources} as const\n` +
      attribution +
      `function run() {\n    const signal = composeSignals(${composed})\n` +
      `    ${observeBody}` +
      body +
      '}\n'
    )
  }
  const corpus = (overrides) => [{ path: RUNNER, source: runnerSource(overrides) }, vocabulary()]

  check('the clean corpus passes', auditCompanionEndings(corpus()).length === 0)

  check(
    '1 AN EXTRACT ARM THAT IS NOT A MEMBER FAILS, which the compiler reports as `never`',
    checkEndingArmsAreMembers(
      corpus({ extract: "'delivered' | 'expired' | 'disconnected' | 'unavailble'" })
    ).some((p) => p.includes("extracts 'unavailble'"))
  )
  check(
    '1 a narrowed type fails rather than passing with less to check',
    checkEndingArmsAreMembers(corpus({ extract: "'delivered' | 'expired'" })).some((p) =>
      p.includes('2 arm(s)')
    )
  )
  check(
    '1 the type missing entirely fails',
    checkEndingArmsAreMembers([
      { path: RUNNER, source: 'const x = 1\n' },
      vocabulary(),
    ]).some((p) => p.includes('no `export type CompanionStreamEnding'))
  )
  check(
    '1 the vocabulary missing from the set fails',
    auditCompanionEndings([{ path: RUNNER, source: runnerSource() }]).some((p) =>
      p.includes('examined nothing')
    )
  )
  check(
    '1 the vocabulary array missing fails',
    checkEndingArmsAreMembers([
      { path: RUNNER, source: runnerSource() },
      { path: VOCABULARY, source: 'export const OTHER = 1\n' },
    ]).some((p) => p.includes('no `AI_COMPANION_SESSION_OUTCOMES`'))
  )

  check(
    '2 AN ENDING NO BRANCH PRODUCES FAILS, which is the reachability half',
    checkEveryEndingIsProduced(
      corpus({ body: "      observe('delivered')\n      return 'unavailable'\n" })
    ).some((p) => p.includes("'unreadable' is a `CompanionStreamEnding` and no branch produces it"))
  )
  check(
    '2 an ending named only in a COMMENT is not produced (the null mutant)',
    checkEveryEndingIsProduced(
      corpus({
        body:
          "      observe('delivered')\n      // the stream used to report 'unreadable' here\n" +
          "      observe('unavailable')\n      return 'unavailable'\n",
      })
    ).some((p) => p.includes("'unreadable'"))
  )
  check(
    '2 REORDERING the abort sources keeps every ending produced (the null mutant)',
    checkEveryEndingIsProduced(
      corpus({
        sources: "['disconnect', 'liveness', 'deadline']",
        attribution:
          'const ATTRIBUTION_BY_SOURCE: Record<AiCompanionAbortSource, CompanionStreamEnding> = {\n' +
          "  disconnect: 'disconnected',\n  liveness: 'revoked',\n  deadline: 'expired',\n}\n",
      })
    ).length === 0
  )
  check(
    '2 a table row IS a production site, so an attributed ending needs no observe',
    checkEveryEndingIsProduced(
      corpus({
        body: "      observe('delivered')\n      observe('unreadable')\n      return 'unavailable'\n",
      })
    ).length === 0
  )

  check(
    '3 A SECOND WRITER OF state.observed FAILS, which is the pre-fix shape renamed',
    checkObserveIsTheSoleMutator(
      corpus({ body: "      state.observed = 'disconnected'\n      observe('delivered')\n" })
    ).some((p) => p.includes('assigned 2 time(s)'))
  )
  check(
    '3 ZERO writers fails too, because then the resolver can only ever attribute',
    checkObserveIsTheSoleMutator(
      corpus({ observeBody: 'const observe = (seen: CompanionStreamEnding): void => {}\n' })
    ).some((p) => p.includes('assigned 0 time(s)'))
  )
  check(
    '3 the one writer sitting OUTSIDE `observe` fails',
    checkObserveIsTheSoleMutator(
      corpus({
        observeBody: 'const observe = (seen: CompanionStreamEnding): void => {\n      note(seen)\n    }\n',
        body: "      state.observed = 'delivered'\n",
      })
    ).some((p) => p.includes('not the body of `observe`'))
  )

  check(
    '4 A FOURTH COMPOSED SIGNAL WITH NO ROW FAILS, which the document says is a compile error',
    checkComposedSignalsAreAllAttributed(
      corpus({ composed: '[disconnect.signal, deadline.signal, options.livenessSignal, other.signal]' })
    ).some((p) => p.includes('composes 4 signal(s)'))
  )
  check(
    '4 a source vocabulary longer than the composed call fails too, in the other direction',
    checkComposedSignalsAreAllAttributed(
      corpus({
        sources: "['liveness', 'deadline', 'disconnect', 'ghost']",
        attribution:
          'const ATTRIBUTION_BY_SOURCE: Record<AiCompanionAbortSource, CompanionStreamEnding> = {\n' +
          "  liveness: 'revoked',\n  deadline: 'expired',\n  disconnect: 'disconnected',\n  ghost: 'expired',\n}\n",
      })
    ).some((p) => p.includes('names 4'))
  )
  check(
    '4 the `composeSignals` call missing fails rather than passing over nothing',
    checkComposedSignalsAreAllAttributed(
      corpus({ composed: '' }).map((file) =>
        file.path === RUNNER
          ? { ...file, source: file.source.replace(/composeSignals\(\[\]\)/, 'waitForever()') }
          : file
      )
    ).some((p) => p.includes('no `composeSignals([...])` call'))
  )
  check(
    '4 the table without its Record annotation fails',
    checkComposedSignalsAreAllAttributed(
      corpus({
        attribution:
          "const ATTRIBUTION_BY_SOURCE = {\n  liveness: 'revoked',\n  deadline: 'expired',\n" +
          "  disconnect: 'disconnected',\n}\n",
      })
    ).some((p) => p.includes('no `ATTRIBUTION_BY_SOURCE: Record<'))
  )
  check(
    '4 the source vocabulary missing fails',
    checkComposedSignalsAreAllAttributed([
      { path: RUNNER, source: runnerSource().replace('AI_COMPANION_ABORT_SOURCES', 'RENAMED') },
      vocabulary(),
    ]).some((p) => p.includes('no `AI_COMPANION_ABORT_SOURCES` array'))
  )

  check(
    'ANTI-INERT: the runner missing from the set fails every rule that can report it',
    auditCompanionEndings([vocabulary()]).some((p) => p.includes('examined nothing'))
  )

  console.log(`check-ai-companion-ending-reachable self-test: ${pass}/${pass + fail} cases passed`)
  if (fail > 0) process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--self-test')) selfTest()
  else run()
}
