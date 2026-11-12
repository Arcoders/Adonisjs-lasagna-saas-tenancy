#!/usr/bin/env node
/**
 * W1's scan: the residue of the wire bound that no type can reach.
 *
 * `05-egress.md`'s W1 closes most of its subject with types. `WireAccumulator` has no `+`, so
 * `block.args += delta` is a compile error on its own line, measured by planting. `maxBytes` is a
 * REQUIRED field of `SafeFetchOptions` since EGR-01, so a `deps.fetch(` with no ceiling does not
 * compile. `BudgetedByteSource`'s brand key is unexported, so a dialect parser cannot be handed a
 * stream whose reader nobody owns. None of those needs a scan, and W1's guard list asks for two of
 * them anyway; writing them would be the redundant device this bundle punishes, so this file does
 * not. W1's own "what is not closed" paragraph names what is left, and that is all this holds.
 *
 * RULE 1: WHOEVER TAKES A READER CANCELS IT. W1: "only the grep stops a future adapter calling
 * `res.body.getReader()` itself". Taking a reader is taking ownership of a socket, and the owner has
 * to cancel it on every exit: `releaseLock()` returns the lock and leaves the connection open, which
 * is the leak `streamBytes` carried for its whole life, and planting it back reddens two cases by
 * name. No type can refuse it, because `getReader` is a method on a standard `ReadableStream` and
 * cannot be removed.
 *
 * The first version of this rule said something narrower and wrong, that `readProviderBody` is the
 * ONLY caller, and its first run over the real package refuted it: `embedding_ingestion_service.ts`
 * takes a reader to drain a fetched document, bounds the bytes during the transfer and cancels in its
 * own `finally`, which is the same discipline and not a violation of anything. A rule that forbade
 * it would have been a rule that forbids the correct code, and the ledger row excusing it would have
 * hidden the property worth holding. So the subject is the obligation rather than the identity of the
 * caller, and a future adapter that takes a reader is held to it rather than refused.
 *
 * RULE 2: NO LOCAL STRING IS GROWN INSIDE A WIRE LOOP. W1: "a future dialect parser can declare its
 * own `let text = ''` and grow it, because the brand constrains the source and the two shipped
 * fields, not every local". That is exactly the defect this invariant repaired in the framer, where
 * `buffer = buffer + decoder.decode(chunk)` had no bound, and the type cannot see it because a local
 * is not a field anybody declared. The subject is `egress/wire/`, which is where a dialect parser
 * goes, and the test is a `let` or `var` initialised to an empty string in a module that also grows
 * a string with `+=` or a self-referencing `+`.
 *
 * WHAT IT CANNOT DO, and the honest form of both rules is weak. Rule 1 is a token scan: a caller
 * reaching the method through a computed name, or aliasing it, is invisible. Rule 2 cannot tell a
 * string that grows across wire chunks from one built in a bounded local loop, so it reports by NAME
 * and carries an allow-list of lines a reader has judged, which is a ledger and not a proof. A scan
 * is weaker than a type and this file is the weaker half of W1 on purpose; what makes it worth
 * running is that the strong half is already a type and a NEW violation of either rule is red.
 *
 * Run:  node scripts/check-ai-wire-bound.mjs
 *       node scripts/check-ai-wire-bound.mjs --self-test
 */
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import process from 'node:process'
import { trackedFiles } from './lib/tracked-files.mjs'

const NODE_FLOOR = [24, 2, 0]
function refuseOldNode() {
  const [major, minor] = process.versions.node.split('.').map(Number)
  if (major > NODE_FLOOR[0] || (major === NODE_FLOOR[0] && minor >= NODE_FLOOR[1])) return
  console.error(
    `check-ai-wire-bound: refusing to run on Node ${process.versions.node}. ` +
      'This guard tests `import.meta.main`, which begins to exist in 24.2.0, so on an older ' +
      'runtime it would exit 0 having examined nothing. Use the version in .nvmrc.'
  )
  process.exit(2)
}

const ROOT = resolve(import.meta.dirname, '..')
const PKG = 'packages/ai'

/**
 * The file rule 1's floor requires to be present, so a move is reported rather than passed over.
 *
 * It is NOT an allow-list: every caller is judged the same way. This is the site whose teardown the
 * invariant was written for, and a tree where it has no `getReader(` at all is a tree where the read
 * moved somewhere this guard is not looking.
 */
export const READER_FLOOR_FILE = 'packages/ai/src/egress/providers/base_provider.ts'

/** Where a dialect parser lives, and therefore where rule 2 looks. */
export const WIRE_DIR = 'packages/ai/src/egress/wire'

/**
 * Lines rule 2 has been shown and a reader has judged bounded, as `path:text`.
 *
 * A ledger rather than a proof, and it only shrinks. Each row names a local that is grown but whose
 * growth a reader has checked is bounded by something other than the wire. Empty today: the framer's
 * `carry` holds at most one character and is never grown with `+=`, and nothing else in
 * `egress/wire/` accumulates at all.
 */
export const JUDGED_BOUNDED = Object.freeze([])

/** Strip block and line comments, so a mention in prose is never a finding. */
export function stripComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, '')
}

/**
 * Rule 1: every `getReader(` call is inside a block that cancels the reader on the way out.
 *
 * Judged by brace matching outward from the call rather than by a line range, because a line range
 * goes stale on the first edit above it and reports the wrong thing while looking precise. A block
 * counts when it carries a `finally` AFTER the call whose body mentions cancelling, which admits
 * both shapes the package uses: `await reader.cancel()` written in place, and
 * `await cancelQuietly(reader)` through the helper that swallows what cancelling can throw.
 */
export function checkReaderOwner(files) {
  const violations = []
  for (const { path, source } of files) {
    const bare = stripComments(source)
    for (const at of offsetsOf(bare, 'getReader(')) {
      if (!cancelledNearby(bare, at)) {
        violations.push(
          `${path}: takes a reader with getReader() and no enclosing \`finally\` cancels it. ` +
            'Releasing the lock is not closing the socket, which is the leak `streamBytes` carried: ' +
            'every exit, including a ceiling refusing and a consumer breaking out, must cancel'
        )
      }
    }
  }
  return violations
}

/** Every index at which `needle` occurs. */
export function offsetsOf(haystack, needle) {
  const out = []
  for (let at = haystack.indexOf(needle); at !== -1; at = haystack.indexOf(needle, at + 1))
    out.push(at)
  return out
}

/**
 * Whether some block enclosing `at` cancels afterwards.
 *
 * It walks outward up to {@link ENCLOSING_DEPTH} blocks, which is generous for a reader loop and
 * stops a whole class of false pass: without a bound, the outermost block is the module and any
 * `cancel` anywhere in the file would answer yes.
 */
export function cancelledNearby(bare, at, depth = ENCLOSING_DEPTH) {
  let from = at
  for (let level = 0; level < depth; level += 1) {
    const span = enclosingSpan(bare, from)
    if (span === null) return false
    const after = bare.slice(at, span.end)
    const finallyAt = after.indexOf('finally')
    if (finallyAt !== -1 && after.slice(finallyAt).includes('cancel')) return true
    from = span.start
  }
  return false
}

/** How many enclosing blocks rule 1 will look through. See {@link cancelledNearby}. */
export const ENCLOSING_DEPTH = 4

/**
 * The innermost `{ ... }` block strictly containing `at`, or `null` at the top level.
 *
 * `from` is where the outward walk resumes, so passing a previous block's opening brace finds the
 * block around it.
 */
export function enclosingSpan(bare, from) {
  let depth = 0
  for (let i = from - 1; i >= 0; i -= 1) {
    if (bare[i] === '}') depth += 1
    else if (bare[i] === '{') {
      if (depth === 0) {
        const end = matchingBrace(bare, i)
        return end === -1 ? null : { start: i, end }
      }
      depth -= 1
    }
  }
  return null
}

/** The index of the `}` closing the `{` at `opened`, or -1 when the source is unbalanced. */
export function matchingBrace(bare, opened) {
  let depth = 0
  for (let i = opened; i < bare.length; i += 1) {
    if (bare[i] === '{') depth += 1
    else if (bare[i] === '}') {
      depth -= 1
      if (depth === 0) return i
    }
  }
  return -1
}

/**
 * Rule 2: no local in `egress/wire/` is declared empty and then grown.
 *
 * Both halves are required, and that is what keeps it usable. A `let x = ''` that is only ever
 * assigned whole is how the framer's `carry` works and is bounded by construction; a `+=` on
 * something that was never declared empty is a counter or a field the type already holds. Reported
 * by name against {@link JUDGED_BOUNDED}.
 */
export function checkNoGrownLocals(files, judged = JUDGED_BOUNDED) {
  const violations = []
  const allowed = new Set(judged)
  for (const { path, source } of files) {
    if (!path.startsWith(`${WIRE_DIR}/`)) continue
    const bare = stripComments(source)
    const emptied = [
      ...bare.matchAll(/(?:let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:''|""|``)\s*;?/g),
    ].map((hit) => hit[1])
    for (const name of emptied) {
      const grown =
        new RegExp(`\\b${name}\\s*\\+=`).test(bare) ||
        new RegExp(`\\b${name}\\s*=\\s*${name}\\s*\\+`).test(bare)
      if (!grown) continue
      if (allowed.has(`${path}:${name}`)) continue
      violations.push(
        `${path}: the local \`${name}\` is declared empty and then grown, which is the unbounded ` +
          'accumulator W1 names as the residue a type cannot reach. Mint one through ' +
          '`budget.accumulator(cap)`, or add a row to JUDGED_BOUNDED saying what bounds it'
      )
    }
  }
  return violations
}

function sources() {
  return trackedFiles(ROOT, { subject: 'check-ai-wire-bound', dirs: [`${PKG}/src`] }).map(
    (path) => ({
      path,
      source: readFileSync(join(ROOT, path), 'latin1'),
    })
  )
}

function main(argv) {
  if (argv.includes('--self-test')) return selfTest()
  refuseOldNode()

  const files = sources()
  const wire = files.filter((file) => file.path.startsWith(`${WIRE_DIR}/`))
  console.log(
    `check-ai-wire-bound: ${files.length} AI source file(s), ${wire.length} in ${WIRE_DIR}/, ` +
      `${JUDGED_BOUNDED.length} judged-bounded row(s)`
  )

  // A gate can pass over zero subjects, which this repository has measured twice. Both rules have a
  // floor and the floor names what probably moved.
  const floor = files.find((file) => file.path === READER_FLOOR_FILE)
  if (floor === undefined || !stripComments(floor.source).includes('getReader(')) {
    console.error(
      `check-ai-wire-bound: ${READER_FLOOR_FILE} is absent or no longer calls getReader(), so rule 1 ` +
        'would pass having judged nothing at the site it was written for. The read probably moved.'
    )
    return 1
  }
  if (wire.length === 0) {
    console.error(
      `check-ai-wire-bound: found ZERO files under ${WIRE_DIR}/, so rule 2 has no subject. The ` +
        'directory probably moved.'
    )
    return 1
  }

  const failures = [...checkReaderOwner(files), ...checkNoGrownLocals(wire)]
  if (failures.length > 0) {
    console.error(`check-ai-wire-bound: ${failures.length} violation(s)`)
    for (const failure of failures) console.error(`  - ${failure}`)
    return 1
  }
  console.log(
    'check-ai-wire-bound: OK, every reader is cancelled by an enclosing finally and no local in the ' +
      'wire modules is grown'
  )
  return 0
}

function selfTest() {
  let ran = 0
  let failed = 0
  const ok = (what, condition) => {
    ran += 1
    if (!condition) {
      failed += 1
      console.error(`  FAIL ${what}`)
    }
  }
  const red = (what, violations, fragment) => {
    ok(what, violations.length === 1 && violations[0].includes(fragment))
  }

  const file = (source, path = 'packages/ai/src/egress/providers/p.ts') => [{ path, source }]

  ok(
    'rule 1 admits a reader cancelled in place',
    checkReaderOwner(
      file(
        'async function* c(body) {\n  const r = body.getReader()\n  try {\n    await r.read()\n' +
          '  } finally {\n    await r.cancel()\n  }\n}\n'
      )
    ).length === 0
  )
  ok(
    'rule 1 admits a reader cancelled through a helper, which is the shape the package uses',
    checkReaderOwner(
      file(
        'async function* c(body) {\n  const r = body.getReader()\n  try {\n    await r.read()\n' +
          '  } finally {\n    await cancelQuietly(r)\n  }\n}\n'
      )
    ).length === 0
  )
  red(
    'rule 1 refuses a reader that only releases its lock, which is the leak streamBytes carried',
    checkReaderOwner(
      file(
        'async function* c(body) {\n  const r = body.getReader()\n  try {\n    await r.read()\n' +
          '  } finally {\n    r.releaseLock()\n  }\n}\n'
      )
    ),
    'no enclosing `finally` cancels it'
  )
  red(
    'rule 1 refuses a reader with no teardown at all',
    checkReaderOwner(file('function c(body) {\n  return body.getReader()\n}\n')),
    'no enclosing `finally` cancels it'
  )
  red(
    'rule 1 refuses a cancel that runs BEFORE the read rather than after it',
    checkReaderOwner(
      file(
        'async function c(body) {\n  try {\n    await other()\n  } finally {\n    await x.cancel()\n  }\n' +
          '  const r = body.getReader()\n  await r.read()\n}\n'
      )
    ),
    'no enclosing `finally` cancels it'
  )
  ok(
    'rule 1 ignores the word in a line comment',
    checkReaderOwner(file('// never call getReader() yourself\n')).length === 0
  )
  ok(
    'rule 1 ignores the word in a block comment',
    checkReaderOwner(file('/**\n * getReader() belongs to the owner.\n */\n')).length === 0
  )
  ok(
    'rule 1 does not accept a cancel in an unrelated function far outside, within the depth bound',
    checkReaderOwner(
      file(
        'function far() {\n  try {\n    void 0\n  } finally {\n    await r.cancel()\n  }\n}\n' +
          'function c(body) {\n  return body.getReader()\n}\n'
      )
    ).length === 1
  )

  const wireFile = (source) => [{ path: `${WIRE_DIR}/dialect.ts`, source }]

  red(
    'rule 2 refuses a local declared empty and grown with +=',
    checkNoGrownLocals(wireFile("let text = ''\nfor (const c of s) text += c\n")),
    'declared empty and then grown'
  )
  red(
    'rule 2 refuses the self-referencing + form the framer used',
    checkNoGrownLocals(wireFile("let buffer = ''\nbuffer = buffer + decode(chunk)\n")),
    'declared empty and then grown'
  )
  ok(
    'rule 2 admits a local declared empty and only ever assigned whole, which is the framer carry',
    checkNoGrownLocals(wireFile("let carry = ''\ncarry = text.endsWith('\\r') ? '\\r' : ''\n"))
      .length === 0
  )
  ok(
    'rule 2 admits a += on something never declared empty, which is a counter or a held field',
    checkNoGrownLocals(wireFile('let seen = 0\nseen += 1\n')).length === 0
  )
  ok(
    'rule 2 ignores a grown local outside the wire directory',
    checkNoGrownLocals([{ path: 'packages/ai/src/chat/x.ts', source: "let t = ''\nt += 'a'\n" }])
      .length === 0
  )
  ok(
    'rule 2 ignores the pattern in a comment',
    checkNoGrownLocals(wireFile("// let text = ''\n// text += c\n")).length === 0
  )
  ok(
    'rule 2 honours a JUDGED_BOUNDED row',
    checkNoGrownLocals(wireFile("let text = ''\ntext += c\n"), [`${WIRE_DIR}/dialect.ts:text`])
      .length === 0
  )
  ok(
    'rule 2 is not silenced by a row naming another file',
    checkNoGrownLocals(wireFile("let text = ''\ntext += c\n"), ['packages/ai/src/other.ts:text'])
      .length === 1
  )
  ok(
    'the comment stripper keeps line numbering, so a report still points at the right line',
    stripComments('a\n/* x\ny */\nb\n').split('\n').length === 5
  )
  ok(
    'enclosingSpan answers null at the top level rather than guessing a span',
    enclosingSpan('const a = 1\n', 5) === null
  )
  ok('matchingBrace answers -1 on unbalanced source', matchingBrace('{ a', 0) === -1)
  ok('offsetsOf finds every occurrence', offsetsOf('a.b.a.b.a', 'a').length === 3)

  console.log(`check-ai-wire-bound --self-test: ${ran} case(s), ${failed} failure(s)`)
  return failed === 0 ? 0 : 1
}

if (import.meta.main) process.exit(main(process.argv.slice(2)))
