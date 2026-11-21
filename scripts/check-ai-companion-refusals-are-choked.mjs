#!/usr/bin/env node
// check-ai-companion-refusals-are-choked: the exit half of P4, which no type can hold.
//
// P4 of `14-companion.md` (D8-I4): "Every companion refusal leaves through one exit, and what
// that exit does with it is a table entry, not a position in the file."
//
// WHAT THE COMPILER ALREADY DOES, so this guard does not claim it. `COMPANION_REFUSAL_DISPOSITION`
// is `Record<(typeof COMPANION_REFUSAL_CODES)[number], CompanionRefusalDisposition>`, so adding a
// code to the vocabulary without saying what the exit does with it is a compile error, and both
// exits `switch` over the disposition with `assertNever`, so adding a zone without handling it is
// one too. Neither of those needs a scan and neither is checked here.
//
// WHAT IS LEFT IS AN AUTHOR WRITING THE REFUSAL ANOTHER WAY, and that is three things:
//
//   1. A FIFTEENTH BARE THROW. `throw new AIException(` in the controller is a refusal that
//      carries no subject and whose disposition the exit therefore reads off a code with no
//      context. The invariant's own statement is that none of the fourteen remains loose, and the
//      shipped `no_silent_ai_guard.spec.ts` cannot do this job: it is a FILE-level rule, passing
//      as soon as the file is registered and contains one `emitAiGuardEvent(`, which is why all
//      fourteen were green under it.
//   2. A SUBJECTLESS REFUSAL WITH NO REASON. `{ kind: 'none' }` is an honest weak mechanism and is
//      labelled one in the invariant: what it buys is that an author has to type it deliberately
//      and write down why. The rule is the writing-down. It does not stop them, and P4 says so.
//   3. A REFUSAL MINTED PAST THE CHOKE. `new CompanionRefusal(` outside `companionRefusal` is the
//      subject argument made optional again by the back door, and a SOLE-CONSTRUCTOR rule in both
//      directions is what `check-ai-invariant-15.mjs` uses for the same shape one rail along: a
//      mint with no caller fails too, because a rule forbidding extra callers passes happily over
//      zero.
//
// A FOURTH RULE IS NOT ABOUT THE CONTROLLER AND IT IS WHY THE DISPOSITION LOOKUP CAN BE TOTAL.
// `companionRefusalDisposition` takes an `AIErrorCode` and the record is keyed on a subset, so the
// function needs a second arm for codes outside the vocabulary. That arm is unreachable only if no
// collaborator on this surface can raise such a code, which is a measurement and not a hope: rule 4
// reads every `new AIException('<code>'` in `src/companion/` and requires the code to be in
// `COMPANION_REFUSAL_CODES`. Without it the arm is a silent default standing in for an absent
// answer, which is the R6 shape this corpus is named after.
//
// EACH RULE NAMES ITS OWN SUBJECT, which is the lesson P6 paid for in this same rail. Two rules in
// one guard wanting two subjects produced a finding that could not name the file it was about,
// `check-ai-mutants.mjs` rule 5 filtered it, and the guard caught its mutant while the corpus
// recorded it as uncaught. Rules 1 to 3 are the controller; rule 4 is `src/companion/`. Both are
// stated in the row below rather than inferred from a glob.
//
// THE STRIP IS LOAD-BEARING AND NOT TIDINESS. Rules 1 to 3 read comments and string literals
// blanked, because the mutant corpus writes a defect out as TEXT and a row's `replacement` quotes
// the forbidden spelling: a guard reading raw source goes red over the row that exists to prove it
// works, which D9 measured one guard along. Rule 4 is the opposite and reads strings on purpose,
// since a code literal IS a string, so it blanks comments only. The two readings are different
// because the two subjects are.
//
// WHAT THIS CANNOT DO, in those words. It cannot see an author who constructs the exception
// through an alias (`const E = AIException; throw new E(...)`), nor one who supplies
// `{ kind: 'none' }` with a plausible sentence attached, which is rule 2's whole known price. It
// says nothing about whether a zone is the RIGHT zone for a code: that is the disposition table's
// own argument and it is read, not checked.
//
// Pure auditors exported for the self-test and the mutant corpus; the runner scans via git ls-files.

import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { trackedFiles } from './lib/tracked-files.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/**
 * The subjects, named rather than globbed.
 *
 * `CHOKE` is the module whose refusals are being choked, and `SURFACE` the directory whose code
 * literals rule 4 holds against the vocabulary the choke declares. A row rather than two
 * constants, because P1 and P3 land more of this rail and the next surface to acquire its own
 * refusal choke gets a row instead of a copy of this file.
 */
export const CHOKE = 'packages/ai/src/companion/ai_companion_controller.ts'
export const SURFACE = 'packages/ai/src/companion/'

/** The minimum a `kind: 'none'` justification has to say, at the floor the bundle uses elsewhere. */
export const JUSTIFICATION_FLOOR = 20

/** The marker a subjectless refusal carries. */
export const JUSTIFICATION = 'refusal-subjectless-ok:'

/**
 * Blank comments and string literals, preserving length so a line number stays a line number.
 */
export function stripCommentsAndStrings(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, (hit) => ' '.repeat(hit.length))
    .replace(/`(?:\\[\s\S]|[^\\`])*`/g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/'(?:\\.|[^\\'])*'/g, (hit) => ' '.repeat(hit.length))
    .replace(/"(?:\\.|[^\\"])*"/g, (hit) => ' '.repeat(hit.length))
}

/** Blank comments and keep strings, which is what a rule about code LITERALS needs. */
export function stripCommentsOnly(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, (hit) => ' '.repeat(hit.length))
}

/** The one file rules 1 to 3 are about, or `undefined` with the finding that says so. */
function chokeOf(files, rule) {
  const owner = files.find((file) => file.path === CHOKE)
  if (owner !== undefined) return { owner, missing: [] }
  return {
    owner: undefined,
    missing: [
      `${CHOKE} is not among the scanned files, so rule ${rule} has no subject and reports ` +
        `nothing rather than nothing being wrong. Either the module moved, in which case CHOKE ` +
        `moves with it in the same commit, or it is new and unstaged: every gate here reads ` +
        `git ls-files`,
    ],
  }
}

/** Rule 1: no bare `throw new AIException` in the choke. */
export function checkNoBareThrow(files) {
  const { owner, missing } = chokeOf(files, 1)
  if (owner === undefined) return missing
  const problems = []
  stripCommentsAndStrings(owner.source)
    .split('\n')
    .forEach((text, index) => {
      // `throw` and `new AIException(` on the same line is the shipped spelling at all fourteen
      // sites. The multi-line form is caught too: a `throw` whose expression continues onto the
      // next line still carries `new AIException` within the statement, so the subject is the
      // statement rather than the line.
      if (!/\bnew\s+AIException\s*\(/.test(text)) return
      problems.push(
        `${CHOKE}:${index + 1} constructs an AIException directly. Every refusal on this surface ` +
          `goes through companionRefusal(code, subject, message), because the exit reads a ` +
          `disposition off the code and a session off the subject, and a refusal raised this way ` +
          `carries no subject at all: it lands in the audit chain as belonging to no session`
      )
    })
  return problems
}

/**
 * Rule 2: every subjectless refusal in the choke carries a justification.
 *
 * ANCHORED ON THE CALL AND NOT ON THE SPELLING, which is the correction its own self-test forced
 * twice over. Reading the comment-and-string-stripped source for `kind: 'none'` finds nothing at
 * all, because the discriminant IS a single-quoted string and the strip had blanked the subject;
 * reading the raw source instead finds `RefusalSubject`'s own declaration, `{ readonly kind:
 * 'none' }`, which is a type and not a refusal, so the rule went red over the clean tree. Both are
 * the same mistake from opposite sides and both are the one P6 paid for in this rail: a subject
 * widened until the repair is a violation, and a subject narrowed until the violation is invisible.
 *
 * What it reads now is each `companionRefusal(` CALL, from its name to the matching paren, and asks
 * whether that argument text carries the discriminant. A type declaration is not a call, and a
 * `kind: 'none'` moved onto its own line inside a call still belongs to it.
 */
export function checkSubjectlessRefusalsAreJustified(files) {
  const { owner, missing } = chokeOf(files, 2)
  if (owner === undefined) return missing
  const problems = []
  const raw = owner.source.split('\n')
  const code = stripCommentsOnly(owner.source)
  const lineOf = (offset) => code.slice(0, offset).split('\n').length

  for (const hit of code.matchAll(/(?<![A-Za-z0-9_$])companionRefusal\(/g)) {
    const open = hit.index + hit[0].length - 1
    let parens = 0
    let close = code.length
    for (let i = open; i < code.length; i += 1) {
      if (code[i] === '(') parens += 1
      if (code[i] === ')') {
        parens -= 1
        if (parens === 0) {
          close = i
          break
        }
      }
    }
    if (!/kind:\s*'none'/.test(code.slice(open, close))) continue
    const index = lineOf(hit.index) - 1
    // The justification sits in the comment block immediately above the refusal, so the window
    // is the lines between this one and the nearest preceding line that is neither blank nor a
    // comment. Reading a fixed number of lines back was the first version and it is wrong in
    // both directions: a three-line justification above a two-line window fails over a correct
    // state, and a one-line window lets a justification belonging to the refusal above it count
    // for this one.
    let found = false
    for (let back = index - 1; back >= 0; back -= 1) {
      const line = raw[back].trim()
      if (line.length === 0) continue
      if (!line.startsWith('//') && !line.startsWith('*') && !line.startsWith('/*')) break
      const at = line.indexOf(JUSTIFICATION)
      if (at < 0) continue
      if (line.slice(at + JUSTIFICATION.length).trim().length >= JUSTIFICATION_FLOOR) found = true
      break
    }
    if (found) continue
    problems.push(
      `${CHOKE}:${index + 1} refuses with { kind: 'none' } and no ` +
        `\`// ${JUSTIFICATION} <at least ${JUSTIFICATION_FLOOR} characters>\` above it. A ` +
        `subjectless refusal is audited as belonging to no session, which is the truth for a ` +
        `handle that never verified and a lie for a session the caller named: the whole point of ` +
        `the discriminant is that the second one has to be typed deliberately and explained`
    )
  }
  return problems
}

/** Rule 3: the refusal class has one constructor site, and it has one. Both directions. */
export function checkRefusalHasOneMint(files) {
  const { owner, missing } = chokeOf(files, 3)
  if (owner === undefined) return missing
  const problems = []
  const source = stripCommentsAndStrings(owner.source)

  if (!/function\s+companionRefusal\s*\(/.test(source)) {
    problems.push(
      `${CHOKE} does not declare companionRefusal, so there is no choke and rules 1 and 2 are ` +
        `scanning for a construct that does not exist`
    )
    return problems
  }

  const mints = []
  source.split('\n').forEach((text, index) => {
    if (/\bnew\s+CompanionRefusal\s*\(/.test(text)) mints.push(index + 1)
  })
  if (mints.length === 0) {
    problems.push(
      `${CHOKE}: nothing constructs CompanionRefusal, so companionRefusal cannot be raising one ` +
        `and every refusal on this surface is reaching the exit without a subject`
    )
    return problems
  }

  // The mint's own body, read past the parameter list: `companionRefusal`'s parameters declare no
  // object type today, but reading the first `{` after the NAME is what broke the sibling rule in
  // `check-ai-companion-brands.mjs`, and the fix is cheap enough to carry here before somebody
  // widens the signature.
  const at = source.indexOf('function companionRefusal')
  const paramsOpen = source.indexOf('(', at)
  let parens = 0
  let paramsEnd = -1
  for (let i = paramsOpen; i < source.length; i += 1) {
    if (source[i] === '(') parens += 1
    if (source[i] === ')') {
      parens -= 1
      if (parens === 0) {
        paramsEnd = i
        break
      }
    }
  }
  const open = source.indexOf('{', paramsEnd < 0 ? at : paramsEnd)
  let depth = 0
  let end = source.length
  for (let i = open; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1
    if (source[i] === '}') {
      depth -= 1
      if (depth === 0) {
        end = i
        break
      }
    }
  }
  const firstLineOfBody = source.slice(0, open).split('\n').length
  const lastLineOfBody = source.slice(0, end).split('\n').length
  for (const line of mints) {
    if (line >= firstLineOfBody && line <= lastLineOfBody) continue
    problems.push(
      `${CHOKE}:${line} constructs CompanionRefusal outside companionRefusal's body (lines ` +
        `${firstLineOfBody} to ${lastLineOfBody}). That is the choke with a side door: the one ` +
        `thing companionRefusal buys over the constructor is that the subject cannot be omitted`
    )
  }
  return problems
}

/** Rule 4: every refusal code the surface raises is in the choke's vocabulary. */
export function checkEveryCodeIsClassified(files) {
  const { owner, missing } = chokeOf(files, 4)
  if (owner === undefined) return missing
  const problems = []

  // The vocabulary, read from the choke's own array rather than listed here, so this rule cannot
  // disagree with the code it is judging.
  const declaration = /const\s+COMPANION_REFUSAL_CODES\s*=\s*\[([\s\S]*?)\]\s*as const/.exec(
    stripCommentsOnly(owner.source)
  )
  if (declaration === null) {
    problems.push(
      `${CHOKE} does not declare COMPANION_REFUSAL_CODES as an \`as const\` array, so this rule ` +
        `has no vocabulary to hold anything against and the disposition lookup's second arm is ` +
        `an unmeasured default`
    )
    return problems
  }
  const vocabulary = new Set(
    [...declaration[1].matchAll(/'([a-z0-9_]+)'/g)].map((hit) => hit[1])
  )
  if (vocabulary.size === 0) {
    problems.push(`${CHOKE}: COMPANION_REFUSAL_CODES parsed to nothing, so rule 4 would pass over
 any code at all`.replace(/\s+/g, ' '))
    return problems
  }

  for (const file of files) {
    if (!file.path.startsWith(SURFACE)) continue
    stripCommentsOnly(file.source)
      .split('\n')
      .forEach((text, index) => {
        for (const hit of text.matchAll(
          /new\s+(?:AIException|CompanionRefusal)\s*\(\s*'([a-z0-9_]+)'/g
        )) {
          if (vocabulary.has(hit[1])) continue
          problems.push(
            `${file.path}:${index + 1} raises '${hit[1]}', which is not in ` +
              `COMPANION_REFUSAL_CODES. It reaches the companion's exit all the same, where the ` +
              `disposition lookup answers for it off its unclassified arm: nobody decided that ` +
              `this code should write an audit row, which is the absence-as-a-value shape this ` +
              `corpus is named after. Add it to the vocabulary and give it a zone`
          )
        }
        for (const hit of text.matchAll(/companionRefusal\(\s*'([a-z0-9_]+)'/g)) {
          if (vocabulary.has(hit[1])) continue
          problems.push(
            `${file.path}:${index + 1} refuses with '${hit[1]}', which is not in ` +
              `COMPANION_REFUSAL_CODES`
          )
        }
      })
  }
  return problems
}

/** All four rules. */
export function auditCompanionRefusals(files) {
  return [
    ...checkNoBareThrow(files),
    ...checkSubjectlessRefusalsAreJustified(files),
    ...checkRefusalHasOneMint(files),
    ...checkEveryCodeIsClassified(files),
  ]
}

function run() {
  const files = trackedFiles(repoRoot, {
    subject: 'ai companion src (P4, the refusal choke and its disposition table)',
    dirs: ['packages/ai/src/companion'],
  }).map((rel) => ({ path: rel, source: readFileSync(join(repoRoot, rel), 'utf8') }))

  const problems = auditCompanionRefusals(files)
  if (problems.length > 0) {
    console.error(
      `check-ai-companion-refusals-are-choked: ${problems.length} violation(s):\n  ` +
        problems.join('\n  ')
    )
    process.exit(1)
  }
  console.log(
    `check-ai-companion-refusals-are-choked: OK (${files.length} companion file(s); no bare ` +
      'AIException in the choke, every subjectless refusal justified, one mint for ' +
      "CompanionRefusal, and every code the surface raises classified)."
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
  const one = (problems) => problems.length === 1

  /** A choke with everything the four rules want, written out so each case can break one thing. */
  const cleanChoke = {
    path: CHOKE,
    source: [
      "const COMPANION_REFUSAL_CODES = [",
      "  'companion_denied',",
      "  'config_missing',",
      "] as const satisfies readonly AIErrorCode[]",
      '',
      'class CompanionRefusal extends AIException {',
      '  readonly subject: RefusalSubject',
      '}',
      '',
      'function companionRefusal(code, subject, message) {',
      '  throw new CompanionRefusal(code, subject, message)',
      '}',
      '',
      'function refuse() {',
      '  // refusal-subjectless-ok: nothing has been opened at this point, so there is no',
      '  // session this refusal could name.',
      "  companionRefusal('companion_denied', { kind: 'none' }, 'no')",
      '}',
      '',
      'function refuseWithSession(sessionId) {',
      "  companionRefusal('config_missing', { kind: 'session', sessionId }, 'no key')",
      '}',
      '',
    ].join('\n'),
  }
  const sibling = {
    path: 'packages/ai/src/companion/companion_session.ts',
    source: "throw new AIException('companion_unavailable', 'redis is not answering')\n",
  }
  const clean = [cleanChoke, { ...sibling, source: "throw new AIException('config_missing', 'x')\n" }]

  const broken = (replace, withText) => [
    { path: CHOKE, source: cleanChoke.source.replace(replace, withText) },
  ]

  // Rule 1.
  check('1 the clean choke has no bare throw', checkNoBareThrow([cleanChoke]).length === 0)
  check(
    '1 a bare throw new AIException is a finding',
    one(
      checkNoBareThrow(
        broken(
          "  companionRefusal('companion_denied', { kind: 'none' }, 'no')",
          "  throw new AIException('companion_denied', 'no')"
        )
      )
    )
  )
  check(
    '1 a bare throw split over two lines is still a finding',
    one(
      checkNoBareThrow(
        broken(
          "  companionRefusal('companion_denied', { kind: 'none' }, 'no')",
          "  throw new AIException(\n    'companion_denied',\n    'no'\n  )"
        )
      )
    )
  )
  check(
    '1 `new AIException` inside a COMMENT is not a finding',
    checkNoBareThrow(
      broken(
        "function refuse() {",
        "// this used to be a bare throw new AIException(\nfunction refuse() {"
      )
    ).length === 0
  )
  check(
    '1 `new AIException` inside a STRING is not a finding, which is what a mutant row quotes',
    checkNoBareThrow(
      broken(
        "    'no')",
        "    'replacement: throw new AIException(')"
      )
    ).length === 0
  )
  check(
    '1 `extends AIException` is not a construction',
    checkNoBareThrow([cleanChoke]).length === 0
  )
  check('1 a missing choke is a named finding', one(checkNoBareThrow([sibling])))

  // Rule 2.
  check(
    '2 the clean choke justifies its one subjectless refusal',
    checkSubjectlessRefusalsAreJustified([cleanChoke]).length === 0
  )
  check(
    '2 a kind: none with no justification at all is a finding',
    one(
      checkSubjectlessRefusalsAreJustified(
        broken(
          '  // refusal-subjectless-ok: nothing has been opened at this point, so there is no\n  // session this refusal could name.\n',
          ''
        )
      )
    )
  )
  check(
    '2 a justification below the floor is a finding',
    one(
      checkSubjectlessRefusalsAreJustified(
        broken(
          'refusal-subjectless-ok: nothing has been opened at this point, so there is no',
          'refusal-subjectless-ok: n/a'
        )
      )
    )
  )
  check(
    '2 a justification belonging to the refusal ABOVE does not count for this one',
    one(
      checkSubjectlessRefusalsAreJustified([
        {
          path: CHOKE,
          source: [
            'function companionRefusal(code, subject, message) {',
            '  throw new CompanionRefusal(code, subject, message)',
            '}',
            '  // refusal-subjectless-ok: this one is explained and the next one is not',
            "  companionRefusal('a', { kind: 'none' }, 'x')",
            '  const gap = 1',
            "  companionRefusal('b', { kind: 'none' }, 'y')",
          ].join('\n'),
        },
      ])
    )
  )
  check(
    '2 a kind: session needs no justification',
    checkSubjectlessRefusalsAreJustified([
      {
        path: CHOKE,
        source: "  companionRefusal('x', { kind: 'session', sessionId }, 'y')\n",
      },
    ]).length === 0
  )
  check(
    "2 RefusalSubject's own DECLARATION is a type and not a refusal",
    // The case that pins the second of this rule's two first-version bugs. Read on the raw
    // source, the discriminant's declaration matched and the rule was red over the clean tree.
    checkSubjectlessRefusalsAreJustified([
      {
        path: CHOKE,
        source: [
          'type RefusalSubject =',
          "  | { readonly kind: 'session'; readonly sessionId: string }",
          "  | { readonly kind: 'none' }",
          'function companionRefusal(code, subject, message) {',
          '  throw new CompanionRefusal(code, subject, message)',
          '}',
        ].join('\n'),
      },
    ]).length === 0
  )
  check(
    "2 a `kind: 'none'` in a docblock is not a refusal either",
    checkSubjectlessRefusalsAreJustified([
      { path: CHOKE, source: "// pass { kind: 'none' } deliberately and write down why\n" },
    ]).length === 0
  )
  check(
    "2 a `kind: 'none'` on its own LINE inside the call still belongs to it",
    one(
      checkSubjectlessRefusalsAreJustified([
        {
          path: CHOKE,
          source: [
            "          companionRefusal(",
            "            'companion_denied',",
            "            { kind: 'none' },",
            "            'no principal'",
            '          )',
          ].join('\n'),
        },
      ])
    )
  )

  // Rule 3.
  check('3 the clean choke has one mint', checkRefusalHasOneMint([cleanChoke]).length === 0)
  check(
    '3 a mint outside the choke function is a finding',
    one(
      checkRefusalHasOneMint(
        broken(
          "  companionRefusal('config_missing', { kind: 'session', sessionId }, 'no key')",
          "  throw new CompanionRefusal('config_missing', { kind: 'session', sessionId }, 'x')"
        )
      )
    )
  )
  check(
    '3 no mint at all is a finding, not silence',
    one(
      checkRefusalHasOneMint(
        broken('  throw new CompanionRefusal(code, subject, message)', '  return undefined')
      )
    )
  )
  check(
    '3 a choke with no companionRefusal declaration is a finding',
    one(
      checkRefusalHasOneMint([
        { path: CHOKE, source: 'class CompanionRefusal extends AIException {}\n' },
      ])
    )
  )
  check(
    '3 a parameter declaring an object type does not hide the body',
    checkRefusalHasOneMint([
      {
        path: CHOKE,
        source: [
          'function companionRefusal(args: { code: string }, subject, message) {',
          '  throw new CompanionRefusal(args, subject, message)',
          '}',
        ].join('\n'),
      },
    ]).length === 0
  )

  // Rule 4.
  check('4 the clean surface classifies every code', checkEveryCodeIsClassified(clean).length === 0)
  check(
    '4 a sibling raising an unclassified code is a finding',
    one(checkEveryCodeIsClassified([cleanChoke, sibling]))
  )
  check(
    '4 a companionRefusal call with an unclassified code is a finding',
    one(
      checkEveryCodeIsClassified(
        broken("companionRefusal('companion_denied'", "companionRefusal('companion_invented'")
      )
    )
  )
  check(
    '4 a code named only in a COMMENT is not a raise',
    checkEveryCodeIsClassified([
      cleanChoke,
      {
        path: 'packages/ai/src/companion/x.ts',
        source: "// new AIException('companion_unavailable', 'prose')\n",
      },
    ]).length === 0
  )
  check(
    '4 a file outside the surface is not rule 4’s subject',
    checkEveryCodeIsClassified([
      cleanChoke,
      { path: 'packages/ai/src/cost/x.ts', source: "throw new AIException('over_budget', 'x')\n" },
    ]).length === 0
  )
  check(
    '4 a missing vocabulary is a finding and not a pass',
    one(
      checkEveryCodeIsClassified([
        { path: CHOKE, source: 'const COMPANION_REFUSAL_CODES = someOtherThing\n' },
      ])
    )
  )

  // All four.
  check('all pass over the clean surface', auditCompanionRefusals(clean).length === 0)
  check(
    'the rules report together',
    auditCompanionRefusals([
      {
        path: CHOKE,
        source: [
          "const COMPANION_REFUSAL_CODES = ['companion_denied'] as const",
          'function companionRefusal(code, subject, message) {',
          '  throw new CompanionRefusal(code, subject, message)',
          '}',
          "  throw new AIException('companion_denied', 'x')",
          "  companionRefusal('companion_denied', { kind: 'none' }, 'y')",
          "  throw new CompanionRefusal('companion_denied', { kind: 'none' }, 'z')",
        ].join('\n'),
      },
    ]).length === 3
  )

  console.log(
    `check-ai-companion-refusals-are-choked self-test: ${pass}/${pass + fail} cases passed`
  )
  if (fail > 0) process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--self-test')) selfTest()
  else run()
}
