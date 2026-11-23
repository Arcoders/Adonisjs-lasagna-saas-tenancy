#!/usr/bin/env node
// check-ai-one-shot-disconnect: a request path never asks for a signal that cannot fire.
//
// D3-I7 (X7), clause (b): "`runOneShot`'s `target` and `oneShotStreamTarget`'s parameter both
// become required, which is the correction that matters: the first design closed the factory and
// left `options.target ?? oneShotStreamTarget()` at `one_shot.ts:217` as an escape one level up."
//
// WHAT SHIPPED, AND WHY ONE REQUIRED PARAMETER WOULD NOT HAVE CLOSED IT. Three absences agreed.
// `runOneShot` read `options.target ?? oneShotStreamTarget()`, so a caller could omit the target.
// `oneShotStreamTarget(disconnect?)` was optional, so a caller could omit the wiring. And the
// default behind it was `() => ({ signal: new AbortController().signal, dispose: () => {} })`, a
// controller nothing holds, so the signal could never fire. The extract controller took all three
// and a client who navigated away mid-extraction stopped the provider call in exactly no
// deployment, while the factory's own docblock said: "The disconnect wiring is real, and
// deliberately so."
//
// WHAT THE TYPE CAN AND CANNOT DO. `OneShotDisconnect` is now required and total, with a `request`
// arm carrying the scope and a `nothing` arm carrying a reason. That forces the choice to be
// WRITTEN, which is most of the value, and it cannot keep a request path out of the inert arm:
// both arms are constructible anywhere, and `from: 'nothing', reason: 'the extract controller has
// no request'` would compile and be false. This scan is the third part, and the part that only a
// scan can be: everything under `packages/ai/src` is a request path, so the `nothing` arm has no
// business there at all.
//
// WHY IT IS A RULE AND NOT A SPELLING, which is the trap this rail sprang three times on its own
// guards. It does not require the parameter to be called `disconnect`, nor the call to be written
// on one line, nor the factory to live in a particular module. It requires that no production
// module name the inert arm, and that every production call site make its choice VISIBLE at the
// call: `oneShotStreamTarget(source)` with the arm hidden behind a variable is reported, because a
// choice a reader has to go and look up is the state this invariant is about. Renaming anything is
// free.
//
// Pure auditors exported for a focused unit test; the runner scans the real files via git ls-files.

import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { trackedFiles } from './lib/tracked-files.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** Where the vocabulary and the factory live. A move has to be loud, never silent. */
const FACTORY_MODULE = 'packages/ai/src/stream/one_shot.ts'
/** The factory every one-shot target comes from. */
const FACTORY = 'oneShotStreamTarget'
/** The arm that exists for a caller with no request, and therefore for no production module. */
const INERT_ARM = 'nothing'
/** The arm a request path must pick. */
const REQUEST_ARM = 'request'

/**
 * Blank comments and string contents.
 *
 * STRINGS TOO, and that is D9's lesson applied before it could cost a run: this rule's own words
 * are words its header writes out, and the mutant corpus quotes a forbidden spelling as TEXT. A
 * `from: 'nothing'` inside a string literal is not a choice anywhere, because the compiler reads
 * six words of text. Quote marks are kept so the discriminant's own quotes still parse.
 */
export function stripComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, '')
}

/**
 * The spans every string literal occupies, so a match can be asked whether it is code.
 *
 * BLANKING STRINGS WAS THE FIRST VERSION AND ITS OWN SUITE REFUTED IT IN TWO CASES. The arm this
 * guard looks for IS a string literal, `from: 'nothing'`, so blanking string contents blanked the
 * discriminant and rule 2 went silent over the exact defect it exists to catch. Strings still have
 * to be excluded, because this file's header and the mutant corpus both write the forbidden arm
 * out as prose, and a sentence about a rule is not a breach of it. So the exclusion is positional:
 * the discriminant's own quotes are code, and a quote INSIDE another quote is not.
 *
 * Fed the comment-stripped source, so a `'` in a comment cannot open a span.
 */
export function stringSpans(text) {
  const spans = []
  let quote = null
  let start = 0
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]
    if (quote === null) {
      if (ch === "'" || ch === '"' || ch === '`') {
        quote = ch
        start = i
      }
      continue
    }
    if (ch === '\\') {
      i += 1
      continue
    }
    if (ch === '\n' && quote !== '`') {
      quote = null
      continue
    }
    if (ch === quote) {
      spans.push([start, i])
      quote = null
    }
  }
  return spans
}

/** Whether `index` sits strictly inside one of `spans`, which is where prose lives. */
function insideString(spans, index) {
  return spans.some(([from, to]) => index > from && index < to)
}

/**
 * Rule 1: the factory takes a required parameter, and the target is required too.
 *
 * Held on the factory module alone, and by the SHAPE of the declaration rather than by a name: a
 * `?` on the parameter, or a `??` folding a missing one into a default, are the two spellings the
 * shipped escape had, and both are the same defect regardless of what anything is called. The
 * absence of the factory is itself a violation, because a guard whose subject quietly left reads
 * as a review that happened.
 */
export function checkParameterIsRequired(files) {
  const problems = []
  const factory = files.find((file) => file.path.replace(/\\/g, '/') === FACTORY_MODULE)
  if (factory === undefined) {
    problems.push(
      `${FACTORY_MODULE} is not in the scanned set, so rule 1 examined nothing and this guard ` +
        `would report OK. It is where ${FACTORY} and its vocabulary live; if they moved, move ` +
        'this rule with them rather than dropping it.'
    )
    return problems
  }
  const bare = stripComments(factory.source)

  const declaration = new RegExp(`function\\s+${FACTORY}\\s*\\(([^)]*)\\)`).exec(bare)
  if (declaration === null) {
    problems.push(
      `${FACTORY_MODULE}: no \`function ${FACTORY}(…)\` declaration, so rule 1 has no subject.`
    )
    return problems
  }
  const parameters = declaration[1].trim()
  if (parameters.length === 0) {
    problems.push(
      `${FACTORY_MODULE}: ${FACTORY} takes no parameter at all, so every caller gets whatever ` +
        'wiring it decided on. The point of the parameter is that the choice is the caller’s ' +
        'and is written down.'
    )
  } else if (/^[A-Za-z_$][\w$]*\s*\?/.test(parameters)) {
    problems.push(
      `${FACTORY_MODULE}: ${FACTORY}’s parameter is OPTIONAL, which is the shipped defect ` +
        'verbatim. A caller that says nothing got a controller nothing holds, so the signal could ' +
        'never fire, and the one production caller said nothing.'
    )
  }

  const factorySpans = stringSpans(bare)
  for (const hit of bare.matchAll(/\.target\s*\?\?/g)) {
    if (insideString(factorySpans, hit.index)) continue
    problems.push(
      `${FACTORY_MODULE}:${bare.slice(0, hit.index).split('\n').length}: a \`??\` default behind ` +
        'the target, which is the escape ONE LEVEL UP from the factory. Requiring the parameter ' +
        'and then defaulting the whole target restores the defect with an extra step.'
    )
  }
  return problems
}

/**
 * Rule 2: no production module names the inert arm.
 *
 * The whole subject is a request path, so there is no admitted-file list and no exemption. A
 * module that genuinely has no request does not exist under `packages/ai/src`; if one ever does,
 * that is a decision somebody writes down, not a row added here.
 */
export function checkNoInertArmInProduction(files) {
  const problems = []
  const arm = new RegExp(`from\\s*:\\s*'${INERT_ARM}'`, 'g')
  for (const file of files) {
    const normalized = file.path.replace(/\\/g, '/')
    // THE DECLARING MODULE IS NOT A SUBJECT, and its own suite is what said so. The
    // union's second member IS `from: 'nothing'` and the factory's switch has to carry
    // a `case` for it, so a rule applied here forbids the vocabulary it exists to
    // enforce: the clean corpus went red over the arm being declared at all. That is
    // the same mistake `check-ai-entrykey-no-joiner` made from the other side, a
    // subject widened until the repair is a violation. What it costs is that a CALL
    // inside this module would escape rule 2, which is why rule 3 judges this module
    // too and skips only the declaration.
    if (normalized === FACTORY_MODULE) continue
    const bare = stripComments(file.source)
    const spans = stringSpans(bare)
    for (const hit of bare.matchAll(arm)) {
      // The match STARTS at `from`, which is outside the arm's own quotes, so a match
      // whose start is inside a span is a mention in prose rather than a choice.
      if (insideString(spans, hit.index)) continue
      problems.push(
        `${normalized}:${bare.slice(0, hit.index).split('\n').length}: picks the \`${INERT_ARM}\` ` +
          'disconnect arm. Every module here is on a request path, and that arm hands back a ' +
          'signal from a controller nothing holds: a client who goes away stops nothing. The ' +
          `request’s own latch is the \`${REQUEST_ARM}\` arm.`
      )
    }
  }
  return problems
}

/**
 * Rule 3: every production call site makes its choice visible at the call.
 *
 * `oneShotStreamTarget(source)` is reported even when `source` is correct, and that is deliberate
 * rather than strict: this invariant is about a choice nobody could see being made, so a choice a
 * reader has to resolve through a variable is the same state one step removed.
 *
 * IT JUDGES THE DECLARING MODULE TOO, and skips only the declaration itself. Rule 2 cannot cover
 * that module, since the vocabulary and both switch arms live there, so without this a call
 * written inside `one_shot.ts` would be the one place in the package that could pick the inert arm
 * with every rule green. The skip is `function <name>(`, which is the declaration and not a call.
 */
export function checkCallSitesAreExplicit(files) {
  const problems = []
  const call = new RegExp(`(function\\s+)?${FACTORY}\\s*\\(`, 'g')
  for (const file of files) {
    const normalized = file.path.replace(/\\/g, '/')
    const bare = stripComments(file.source)
    for (const hit of bare.matchAll(call)) {
      if (hit[1] !== undefined) continue
      const after = bare.slice(hit.index + hit[0].length, hit.index + hit[0].length + 200)
      const line = bare.slice(0, hit.index).split('\n').length
      if (new RegExp(`^\\s*\\{[^}]*from\\s*:\\s*'${REQUEST_ARM}'`).test(after)) continue
      problems.push(
        `${normalized}:${line}: calls ${FACTORY} without writing \`from: '${REQUEST_ARM}'\` at ` +
          'the call. Either it picked another arm, or the choice is behind a variable and a ' +
          'reader has to go and find it, which is the state this invariant is about one step ' +
          'removed.'
      )
    }
  }
  return problems
}

/**
 * Rule 4, the anti-inert half. Rules 2 and 3 only forbid, so a subject that walked away leaves
 * them silent and the run reads as a review. There has to be at least one production caller.
 */
export function checkSubjectExists(files) {
  const callers = files.filter(
    (file) =>
      file.path.replace(/\\/g, '/') !== FACTORY_MODULE &&
      new RegExp(`${FACTORY}\\s*\\(`).test(stripComments(file.source))
  )
  if (callers.length > 0) return []
  return [
    `no module under the scanned set calls ${FACTORY}, so rules 2 and 3 forbid nothing and this ` +
      'guard reports OK over a package with no one-shot path in it. If the extract path stopped ' +
      'using it, this rule moves to whatever replaced it.',
  ]
}

/** The four rules over one corpus. */
export function auditOneShotDisconnect(files) {
  return [
    ...checkParameterIsRequired(files),
    ...checkNoInertArmInProduction(files),
    ...checkCallSitesAreExplicit(files),
    ...checkSubjectExists(files),
  ]
}

function run() {
  const paths = trackedFiles(repoRoot, {
    subject: 'ai src (D3-I7 clause b)',
    dirs: ['packages/ai/src'],
  })
  const files = paths.map((rel) => ({
    path: rel,
    source: readFileSync(join(repoRoot, rel), 'utf8'),
  }))
  const problems = auditOneShotDisconnect(files)

  if (problems.length > 0) {
    console.error(
      `check-ai-one-shot-disconnect: ${problems.length} D3-I7 violation(s):\n  ` +
        problems.join('\n  ')
    )
    process.exit(1)
  }
  const callers = files.filter(
    (file) =>
      file.path.replace(/\\/g, '/') !== FACTORY_MODULE &&
      new RegExp(`${FACTORY}\\s*\\(`).test(stripComments(file.source))
  ).length
  console.log(
    `check-ai-one-shot-disconnect: OK (${files.length} AI source file(s); ${FACTORY}'s parameter ` +
      `is required, ${callers} production call site(s) write \`from: '${REQUEST_ARM}'\` at the ` +
      `call, and no module picks \`${INERT_ARM}\`).`
  )
}

const FACTORY_OK = [
  'export type OneShotDisconnect =',
  "  | { readonly from: 'request'; readonly scope: { readonly signal: AbortSignal } }",
  "  | { readonly from: 'nothing'; readonly reason: string }",
  '',
  'export function oneShotStreamTarget(disconnect: OneShotDisconnect): StreamTarget {',
  "  switch (disconnect.from) { case 'request': return a(disconnect.scope); case 'nothing': return b() }",
  '}',
  '',
  'export async function runOneShot(options: { readonly target: StreamTarget }) {',
  '  return options.spine.stream(options.target)',
  '}',
].join('\n')

const CALLER_OK = [
  "import { oneShotStreamTarget } from '../stream/one_shot.js'",
  'const outcome = await runOneShot({',
  "  target: oneShotStreamTarget({ from: 'request', scope }),",
  '})',
].join('\n')

const factory = (source) => ({ path: FACTORY_MODULE, source })
const caller = (source) => ({ path: 'packages/ai/src/extraction/ai_extract_controller.ts', source })
const clean = () => [factory(FACTORY_OK), caller(CALLER_OK)]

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

  check('the clean corpus passes', auditOneShotDisconnect(clean()).length === 0)

  // Rule 1.
  check(
    'THE SHIPPED OPTIONAL PARAMETER FAILS, which is the defect verbatim',
    auditOneShotDisconnect([
      factory(
        FACTORY_OK.replace(
          'oneShotStreamTarget(disconnect: OneShotDisconnect)',
          'oneShotStreamTarget(disconnect?: () => Wiring)'
        )
      ),
      caller(CALLER_OK),
    ]).some((p) => p.includes('OPTIONAL'))
  )
  check(
    'a factory with NO parameter fails too, since the choice stops being the caller’s',
    auditOneShotDisconnect([
      factory(FACTORY_OK.replace('disconnect: OneShotDisconnect', '')),
      caller(CALLER_OK),
    ]).some((p) => p.includes('no parameter at all'))
  )
  check(
    'THE ESCAPE ONE LEVEL UP FAILS: a `??` default behind the target',
    auditOneShotDisconnect([
      factory(FACTORY_OK.replace('options.target)', 'options.target ?? fallback())')),
      caller(CALLER_OK),
    ]).some((p) => p.includes('ONE LEVEL UP'))
  )
  check(
    'the factory module missing entirely fails rather than passing',
    auditOneShotDisconnect([caller(CALLER_OK)]).some((p) => p.includes('examined nothing'))
  )
  check(
    'a RENAMED parameter is fine, because the rule is not the spelling',
    auditOneShotDisconnect([
      factory(FACTORY_OK.replace('disconnect: OneShotDisconnect', 'where: OneShotDisconnect')),
      caller(CALLER_OK),
    ]).length === 0
  )

  // Rule 2.
  check(
    'A PRODUCTION MODULE PICKING THE INERT ARM FAILS',
    auditOneShotDisconnect([
      factory(FACTORY_OK),
      caller(
        CALLER_OK.replace(
          "{ from: 'request', scope }",
          "{ from: 'nothing', reason: 'no request here' }"
        )
      ),
    ]).some((p) => p.includes('disconnect arm'))
  )
  check(
    'and it is reported at its LINE, so a big module says where',
    auditOneShotDisconnect([
      factory(FACTORY_OK),
      caller(`const a = 1\nconst b = 2\nconst c = { from: 'nothing', reason: 'x' }\n`),
    ]).some((p) => p.includes(':3:'))
  )
  check(
    'THE ARM INSIDE A STRING IS NOT A CHOICE, which is D9’s lesson paid forward',
    auditOneShotDisconnect([
      factory(FACTORY_OK),
      caller(`${CALLER_OK}\nconst why = "never write from: 'nothing' in a request path"\n`),
    ]).length === 0
  )
  check(
    'and neither is the arm inside a comment',
    auditOneShotDisconnect([
      factory(FACTORY_OK),
      caller(`${CALLER_OK}\n// never pick from: 'nothing' here\n`),
    ]).length === 0
  )

  // Rule 3.
  check(
    'A CALL WHOSE ARM IS BEHIND A VARIABLE FAILS, even when the variable is right',
    auditOneShotDisconnect([
      factory(FACTORY_OK),
      caller(
        "import { oneShotStreamTarget } from '../stream/one_shot.js'\n" +
          "const source = { from: 'request', scope }\n" +
          'const t = oneShotStreamTarget(source)\n'
      ),
    ]).some((p) => p.includes('behind a variable'))
  )
  check(
    'a call written across several lines passes, since the shape is not the formatting',
    auditOneShotDisconnect([
      factory(FACTORY_OK),
      caller(
        "import { oneShotStreamTarget } from '../stream/one_shot.js'\n" +
          'const t = oneShotStreamTarget({\n' +
          "  from: 'request',\n" +
          '  scope,\n' +
          '})\n'
      ),
    ]).length === 0
  )
  check(
    'the factory module is not judged as a call site, since a declaration is not a call',
    checkCallSitesAreExplicit([factory(FACTORY_OK)]).length === 0
  )
  // The two halves of the exemption rule 2 needs, pinned from both sides. Rule 2's own
  // suite is what found that the first version reddened the vocabulary's declaration.
  check(
    'THE VOCABULARY MAY DECLARE THE INERT ARM, which rule 2 forbade until its suite said so',
    checkNoInertArmInProduction([factory(FACTORY_OK)]).length === 0
  )
  check(
    'AND A CALL INSIDE THE DECLARING MODULE IS STILL JUDGED, which is the hole that opens',
    auditOneShotDisconnect([
      factory(
        `${FACTORY_OK}\nconst local = oneShotStreamTarget({ from: 'nothing', reason: 'x' })\n`
      ),
      caller(CALLER_OK),
    ]).some((p) => p.includes('one_shot.ts') && p.includes('without writing'))
  )
  check(
    'a template literal spanning lines does not swallow the code after it',
    stringSpans('const a = `one\ntwo`\nconst b = 1\n').length === 1
  )

  // Rule 4.
  check(
    'ANTI-INERT: a corpus with the factory and no caller fails',
    auditOneShotDisconnect([factory(FACTORY_OK)]).some((p) => p.includes('forbid nothing'))
  )
  check(
    'and a caller mentioning it only in a COMMENT does not count as one',
    auditOneShotDisconnect([
      factory(FACTORY_OK),
      caller('// oneShotStreamTarget() used to be called here\n'),
    ]).some((p) => p.includes('forbid nothing'))
  )

  console.log(`check-ai-one-shot-disconnect self-test: ${pass}/${pass + fail} cases passed`)
  if (fail > 0) process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--self-test')) selfTest()
  else run()
}
