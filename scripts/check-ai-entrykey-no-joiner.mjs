#!/usr/bin/env node
// check-ai-entrykey-no-joiner: what feeds the entry-key MAC is one positional encoder.
//
// D9-I3 (N3): "A MAC preimage comes from one JSON-safe positional encoder, and `entryKey`, the sole
// minter of a current address, contains no ad-hoc joiner."
//
// THIS IS THE SECONDARY GUARD AND THE INVARIANT SAYS SO. The primary is a property spec over a
// hostile corpus, because what the construct actually buys is a property of the ENCODER:
// `JSON.stringify` escapes newlines, quotes and backslashes inside every element and emits an
// unambiguous element boundary, so no value of any segment can shift a boundary, and a future
// segment appended to an array literal inherits that for free. A property spec stays red for any
// future ad-hoc joiner; this scan stays red for this one.
//
// AND N3 IS A BUILD-TIME CONSTRUCT, STATED IN THOSE WORDS, because the review was right that the
// first version delivered a property spec dressed as a type: nothing in TypeScript makes
// `macPreimage` the only preimage constructor. So this file is not pretending to close the class. It
// closes the one spelling the defect had.
//
// THE DEFECT. `entryKey` joined its five segments with a template literal and `\n` separators, and
// the enumeration above it misdescribed what they are: `principal` is `String(raw)` off the host's
// own hook, not a hash, and `sessionId` was omitted from the list entirely although it is the one
// segment a CLIENT writes, validated only for type and a 1-to-200 length. The panel narrowed the
// trigger and the narrowing is carried here: the collision needs the host's `resolvePrincipal` to
// return a newline-bearing value, because `PRINTABLE_KEY` fixes the final boundary. The existing
// anti-inert case put its newline in `headerKey`, the one segment whose boundary was never
// ambiguous, so it passed with the defect present.
//
// THE RULE IS ABOUT THE PREIMAGE AND NOT ABOUT THE BODY, and the first version of this file got that
// wrong in the way this repository keeps finding. It read `entryKey`'s whole body for a backtick and
// would therefore have gone RED over the repair it exists to protect, because the function
// legitimately ends in a template composing the stored key from its prefix, the epoch and the digest.
// That composition is not a collision hazard: the digest is fixed-width hex and the epoch is minted
// by this service, so neither is a value a client writes. The joiner that matters is the one feeding
// the MAC. A guard that pins a SPELLING rather than a rule is the defect D4 measured in two of my
// own, and widening a subject until the repair is a violation is the same mistake from the other
// side. The clean fixture below carries that template on purpose, so this cannot regress quietly.
//
// Three rules:
//
//   1. WHAT FEEDS THE MAC IS A `macPreimage(` CALL AND NOTHING ELSE. The argument of `.update(` in
//      `entryKey` must open with the encoder, which refuses the shipped template literal, refuses the
//      concatenation that is the obvious way to satisfy a rule reading only for backticks, and
//      refuses a preimage assembled into a local variable above the call, while leaving the key's own
//      format alone.
//   2. ANTI-INERT: `entryKey` exists and carries exactly one `.update(`. A body that stopped MACing
//      anything satisfies rule 1 vacuously, and two `.update(` calls mean there is a second preimage
//      in the one function rule 1 reads.
//   3. THE ENCODER HAS ONE DEFINITION AND BOTH MINTERS REACH IT, held in both directions, so a
//      second copy of the encoder is red and an encoder nothing calls is red too. A shared seam that
//      only one caller uses is a rename, not a seam.
//
// WHAT THIS CANNOT DO. `legacyEntryKeyV1` is a SECOND address minter, alive for exactly one release
// so a rolling deploy can still read a hold written by the old binary, and it is kept out of this
// scan's reach by construction rather than by an exemption that would hollow the rule out: the scan
// names `entryKey` and that function is not it. Nothing in the build knows when the window closes,
// and a dated comment is not a mechanism, so the answer is a ticket deleting the function and
// widening rule 3's caller count in the release after. And the encoder fixes injectivity, not SIZE:
// nothing bounds the length of the host-supplied principal, which is a refusal on a value a host
// already deployed and is recorded as known-uncaught.
//
// Pure auditors exported for the self-test and the mutant corpus.

import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { trackedFiles } from './lib/tracked-files.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** The module that owns both minters and the encoder. */
export const SEAM_MODULE = 'packages/ai/src/async/idempotency.ts'

/** The sole minter of a CURRENT address, and the encoder its preimage must come from. */
export const MINTER = 'entryKey'
export const ENCODER = 'macPreimage'

/** Strip block and line comments, so a mention in prose is never a finding. */
export function stripComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, '')
}

/**
 * The body of one member, from its opener to the next member at the same indent.
 *
 * Read by member openers rather than by balancing braces, for the reason the sibling guards state: a
 * brace counter over a file with template literals and object literals in default arguments is a
 * parser, and a parser that is slightly wrong reports the wrong body.
 */
export function memberBody(source, name) {
  const open = new RegExp(`^ {2}(?:async )?${name}\\s*\\(`, 'm').exec(source)
  if (open === null) return null
  const rest = source.slice(open.index + open[0].length)
  const next = /^ {2}(?:async )?[#A-Za-z_][\w]*\s*\(/m.exec(rest)
  return next === null ? rest : rest.slice(0, next.index)
}

/** Rules 1 and 2: one MAC in the minter, fed by the encoder and by nothing else. */
export function checkPreimageFeedsTheMac(files) {
  const problems = []
  const seam = files.find((file) => file.path === SEAM_MODULE)
  if (seam === undefined) {
    problems.push(
      `${SEAM_MODULE} is not in the scanned set, so this guard would report OK having examined ` +
        'nothing. It owns both address minters and the encoder.'
    )
    return problems
  }
  const bare = stripComments(seam.source)
  const body = memberBody(bare, MINTER)
  if (body === null) {
    problems.push(
      `${SEAM_MODULE}: no \`${MINTER}(\` member. It is the sole minter of a current address; if it ` +
        'moved, move this rule with it rather than leaving the rule green over nothing.'
    )
    return problems
  }

  const updates = [...body.matchAll(/\.update\(\s*/g)]
  if (updates.length !== 1) {
    problems.push(
      `${SEAM_MODULE}: \`${MINTER}\` carries ${updates.length} \`.update(\` call(s) and exactly one ` +
        'is admitted. Zero means it stopped MACing anything, which satisfies the preimage rule ' +
        'vacuously; more than one means there is a second preimage in the one function that rule ' +
        'reads, and it would read only the first.'
    )
    return problems
  }

  const fed = body.slice(updates[0].index + updates[0][0].length)
  if (!fed.startsWith(`${ENCODER}(`)) {
    problems.push(
      `${SEAM_MODULE}: what feeds \`${MINTER}\`'s MAC opens with \`${fed.slice(0, 48).trim()}\` ` +
        `rather than \`${ENCODER}(\`. Every address this package mints comes from one positional ` +
        'encoder, so a template literal, a concatenation or a preimage assembled above the call is a ' +
        "boundary a segment can shift: the host's `resolvePrincipal` returns a string this package " +
        'does not own, and a newline in it collides two different scopes onto one address. The key\'s ' +
        'own format is deliberately not this rule\'s subject, because the digest is fixed-width hex ' +
        'and the epoch is minted here.'
    )
  }
  return problems
}

/** Rule 3: one encoder, reached by both minters, in both directions. */
export function checkEncoderIsShared(files) {
  const problems = []
  const seam = files.find((file) => file.path === SEAM_MODULE)
  if (seam === undefined) return problems
  const bare = stripComments(seam.source)

  const defined = [...bare.matchAll(new RegExp(`function ${ENCODER}\\(`, 'g'))]
  if (defined.length !== 1) {
    problems.push(
      `${SEAM_MODULE}: \`${ENCODER}\` is defined ${defined.length} time(s) and exactly one is ` +
        'admitted. Two encoders over one axis is the pair of vocabularies this invariant exists to ' +
        'end, and zero means the seam is gone.'
    )
  }

  const callers = [...bare.matchAll(new RegExp(`${ENCODER}\\(`, 'g'))].length - defined.length
  if (callers < 2) {
    problems.push(
      `${SEAM_MODULE}: \`${ENCODER}\` has ${callers} caller(s) and both minters must reach it. A ` +
        'shared seam only one caller uses is a rename rather than a seam, which is what makes a ' +
        'second copy of an encoder possible: this is a signature decision and not a rename, because ' +
        "`operationMac`'s canonical array does not fit a narrower segment type."
    )
  }
  return problems
}

/** Both rules over one corpus. */
export function auditEntryKeyJoiner(files) {
  return [...checkPreimageFeedsTheMac(files), ...checkEncoderIsShared(files)]
}

function run() {
  const files = trackedFiles(repoRoot, {
    subject: 'ai src (D9-I3)',
    dirs: ['packages/ai/src'],
  }).map((rel) => ({ path: rel, source: readFileSync(join(repoRoot, rel), 'utf8') }))

  const problems = auditEntryKeyJoiner(files)
  if (problems.length > 0) {
    console.error(
      `check-ai-entrykey-no-joiner: ${problems.length} D9-I3 violation(s):\n  ` +
        problems.join('\n  ')
    )
    process.exit(1)
  }
  console.log(
    `check-ai-entrykey-no-joiner: OK (${files.length} AI source file(s); \`${MINTER}\`'s MAC is fed ` +
      `by \`${ENCODER}\`, which is defined once and shared).`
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

  const seam = (body) => [{ path: SEAM_MODULE, source: body }]
  const encoder = `function ${ENCODER}(parts) {\n  return JSON.stringify(parts)\n}\n`
  // THE CLEAN FIXTURE CARRIES THE KEY'S OWN TEMPLATE, which is the regression this guard's first
  // version would have failed: the composition of prefix, epoch and digest is not a joiner.
  const clean = seam(
    encoder +
      'class S {\n' +
      `  ${MINTER}(scope, epoch) {\n` +
      "    const mac = createHmac('sha256', this.#macKey)\n" +
      `      .update(${ENCODER}([scope.domain, scope.tenantId]), 'utf8')\n` +
      "      .digest('hex')\n" +
      '    return `${KEY_PREFIX}:${epoch}:${mac}`\n' +
      '  }\n' +
      `  other() {\n    return ${ENCODER}([1])\n  }\n` +
      '}\n'
  )

  check('the clean corpus passes', auditEntryKeyJoiner(clean).length === 0)
  check(
    "REGRESSION: the key's own template is not a joiner, which the first version got wrong",
    checkPreimageFeedsTheMac(clean).length === 0
  )
  check(
    '1 A TEMPLATE LITERAL FEEDING THE MAC FAILS, which is the shipped defect',
    checkPreimageFeedsTheMac(
      seam(
        encoder +
          `class S {\n  ${MINTER}(scope, epoch) {\n` +
          '    const mac = h.update(`${scope.domain}\\n${scope.principal}`).digest()\n' +
          '    return `${KEY_PREFIX}:${epoch}:${mac}`\n  }\n}\n'
      )
    ).some((p) => p.includes('rather than'))
  )
  check(
    '1 A CONCATENATION FAILS TOO, which is the same joiner respelled',
    checkPreimageFeedsTheMac(
      seam(
        encoder +
          `class S {\n  ${MINTER}(scope) {\n` +
          `    return h.update(scope.domain + '\\n' + scope.principal).digest()\n  }\n}\n`
      )
    ).some((p) => p.includes('rather than'))
  )
  check(
    '1 A PREIMAGE ASSEMBLED ABOVE THE CALL FAILS, the spelling a looser rule would admit',
    checkPreimageFeedsTheMac(
      seam(
        encoder +
          `class S {\n  ${MINTER}(scope) {\n` +
          '    const pre = [scope.domain, scope.principal].join(String.fromCharCode(10))\n' +
          '    return h.update(pre).digest()\n  }\n}\n'
      )
    ).some((p) => p.includes('rather than'))
  )
  check(
    '2 ANTI-INERT: a minter that MACs nothing fails',
    checkPreimageFeedsTheMac(
      seam(encoder + `class S {\n  ${MINTER}(scope) {\n    return 'x'\n  }\n}\n`)
    ).some((p) => p.includes('0 `.update(`'))
  )
  check(
    '2 TWO `.update(` calls fail, because rule 1 would read only the first',
    checkPreimageFeedsTheMac(
      seam(
        encoder +
          `class S {\n  ${MINTER}(scope) {\n` +
          `    return h.update(${ENCODER}([scope.domain])).update(scope.principal).digest()\n  }\n}\n`
      )
    ).some((p) => p.includes('2 `.update(`'))
  )
  check(
    '2 the minter missing entirely fails rather than passing over nothing',
    checkPreimageFeedsTheMac(seam(encoder + 'class S {\n  other() {}\n}\n')).some((p) =>
      p.includes(`no \`${MINTER}(\``)
    )
  )
  check(
    'ANTI-INERT: the seam missing from the set fails',
    auditEntryKeyJoiner([{ path: 'packages/ai/src/other.ts', source: 'const x = 1\n' }]).some((p) =>
      p.includes('examined nothing')
    )
  )
  check(
    'a joiner inside a COMMENT is not a joiner',
    checkPreimageFeedsTheMac(
      seam(
        encoder +
          `class S {\n  ${MINTER}(scope, epoch) {\n` +
          '    // the old body fed `${scope.domain}\\n${scope.principal}` straight in\n' +
          `    return h.update(${ENCODER}([scope.domain])).digest()\n  }\n}\n`
      )
    ).length === 0
  )
  check(
    'memberBody stops at the next member, so `legacyEntryKeyV1` next door is not this one',
    checkPreimageFeedsTheMac(
      seam(
        encoder +
          'class S {\n' +
          `  ${MINTER}(scope) {\n    return h.update(${ENCODER}([scope.domain])).digest()\n  }\n` +
          '  legacyEntryKeyV1(scope) {\n' +
          '    return h.update(`${scope.domain}\\n${scope.principal}`).digest()\n  }\n' +
          `  other() { return ${ENCODER}([1]) }\n}\n`
      )
    ).length === 0
  )
  check(
    '3 A SECOND ENCODER FAILS, which is the two-vocabularies shape',
    checkEncoderIsShared(
      seam(
        encoder +
          encoder +
          `class S {\n  ${MINTER}() { return ${ENCODER}([1]) }\n` +
          `  other() { return ${ENCODER}([2]) }\n}\n`
      )
    ).some((p) => p.includes('defined 2 time(s)'))
  )
  check(
    '3 BOTH DIRECTIONS: an encoder with one caller fails, because that is a rename',
    checkEncoderIsShared(
      seam(encoder + `class S {\n  ${MINTER}() { return ${ENCODER}([1]) }\n}\n`)
    ).some((p) => p.includes('1 caller(s)'))
  )
  check(
    '3 an encoder nobody defines fails',
    checkEncoderIsShared(
      seam(`class S {\n  ${MINTER}() { return ${ENCODER}([1]) }\n  o() { return ${ENCODER}([2]) }\n}\n`)
    ).some((p) => p.includes('defined 0 time(s)'))
  )

  console.log(`check-ai-entrykey-no-joiner self-test: ${pass}/${pass + fail} cases passed`)
  if (fail > 0) process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--self-test')) selfTest()
  else run()
}
