#!/usr/bin/env node
// check-ai-audit-query-parser: A1's two residues, and the ban has NO allowlist.
//
// A1 of `09-audit-chain.md` (D6-I1): "One parser turns a request into an audit query, and a time
// bound is a branded value."
//
// WHAT THE TYPE ALREADY DOES: `AiAuditQueryFilter.from` and `.to` are `IsoInstant`, so a raw
// `@flags.string` no longer compiles at either command, which is how this invariant reached
// `tenant:ai:audit:export` and `tenant:ai:audit:archive` at all. The brand follows the TYPE rather
// than the route, and that is why the first scoping was wrong: a route-level parser would have left
// both commands binding unparsed strings into `occurred_at >= ?`.
//
// WHAT A SCAN IS FOR is the two things a type cannot see.
//
//   1. `request.input(` LIVES IN ONE MODULE, WITH NO ALLOWLIST. That is possible only because all
//      nine sites were in one controller and all nine moved; an allowlist a new controller can be
//      added to is not a reintroduction guard, which is A1's own phrasing. Held in BOTH
//      directions: a parser that reads no input is a parser nothing routes through.
//
//      `request.body(` IS DELIBERATELY NOT BANNED, and the reason is in the invariant: seven
//      legitimate sites already feed `parse*Body` parsers, so banning it would mean an allowlist
//      on the first day, which is the device this rule exists to avoid.
//
//   2. THE BRAND'S CAST IS BANNED OUTSIDE THE MINT, and the mint is single. A cast is the one
//      thing a brand cannot refuse, and A1 names the cheapest escape by hand: `as IsoInstant` at
//      the two commands.
//
//   3. THE PARSERS ARE REACHED. A choke nothing goes through forbids a shape nothing produces, and
//      a guard that only forbids can be satisfied by deleting the feature. `parseAuditQuery` needs
//      a caller outside its own module, and `parseCommandBounds` needs the two commands.
//
// WHAT IT CANNOT DO: it reads text with comments stripped, so a route that reached query
// parameters some other way, through `ctx.request.qs()` or `ctx.params`, is outside rule 1. That is
// a real residue and it is narrower than it sounds: the published route surface of this package is
// four controllers, and the audit one is the only one with a query string at all.
//
// `readFileSync`-based with a NUL-byte case, because `config/constants.ts` carries two literal NULs
// and GNU grep calls such a file binary, printing no lines while a count still answers.

import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { trackedFiles } from './lib/tracked-files.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** The one module that may read a request parameter, and the only mint of the brand. */
export const PARSER_MODULE = 'packages/ai/src/audit/audit_query.ts'

/** The call this rule corners. */
export const INPUT_CALL = 'request.input('

/** The brand's name, as a cast would spell it. */
export const BRAND = 'IsoInstant'

/** The two producers rule 3 requires callers for, with the floor each one needs. */
export const REACHED_PRODUCERS = [
  { name: 'parseAuditQuery', floor: 1 },
  { name: 'parseCommandBounds', floor: 2 },
]

/** Strip block and line comments, so a mention in prose is never a finding. */
export function stripComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, '')
}

/** Every 1-indexed line of `source` carrying `needle`, comments stripped. */
export function linesOf(source, needle) {
  const found = []
  stripComments(source)
    .split('\n')
    .forEach((text, index) => {
      if (text.includes(needle)) found.push(index + 1)
    })
  return found
}

/** Rule 1, in both directions and with no allowlist. */
export function checkInputIsCornered(files) {
  const problems = []
  let inParser = 0
  let sawParser = false
  for (const file of files) {
    const hits = linesOf(file.source, INPUT_CALL)
    if (file.path === PARSER_MODULE) {
      sawParser = true
      inParser = hits.length
      continue
    }
    for (const line of hits) {
      problems.push(
        `${file.path}:${line} calls \`${INPUT_CALL}\` outside ${PARSER_MODULE}. There is no ` +
          `allowlist on this rule and there must not be one: all nine sites were in one ` +
          `controller and all nine moved, and an allowlist a new controller can be added to is ` +
          `not a reintroduction guard. Read the parameter through \`parseAuditQuery\`, which ` +
          `refuses every shape it cannot type rather than dropping it`
      )
    }
  }
  if (!sawParser) {
    problems.push(
      `${PARSER_MODULE} is not among the scanned files, so this rule has no subject and reports ` +
        `nothing rather than nothing being wrong. Either the module moved, in which case ` +
        `PARSER_MODULE moves with it in the same commit, or it is new and unstaged: every gate ` +
        `here reads git ls-files`
    )
    return problems
  }
  if (inParser === 0) {
    problems.push(
      `${PARSER_MODULE} contains no \`${INPUT_CALL}\` call at all, so either the parser stopped ` +
        `reading the request or the reading moved somewhere this rule does not watch. A choke ` +
        `with nothing going through it forbids a shape nothing produces`
    )
  }
  return problems
}

/** Rule 2: the cast is banned outside the mint, and the mint is single. */
export function checkBrandIsMinted(files) {
  const problems = []
  let mints = 0
  let sawParser = false
  const direct = new RegExp(`as\\s+${BRAND}\\b`)
  const laundered = new RegExp(`as\\s+unknown\\s+as\\s+${BRAND}\\b`)
  for (const file of files) {
    const lines = stripComments(file.source).split('\n')
    const isParser = file.path === PARSER_MODULE
    if (isParser) sawParser = true
    lines.forEach((text, index) => {
      if (!direct.test(text) && !laundered.test(text)) return
      if (isParser) {
        mints += 1
        return
      }
      problems.push(
        `${file.path}:${index + 1} casts to ${BRAND} outside ${PARSER_MODULE}. A1 names this as ` +
          `the cheapest escape from the compile error the brand produces at ` +
          `\`tenant:ai:audit:export\` and \`tenant:ai:audit:archive\`, so the invariant does not ` +
          `exist without this rule`
      )
    })
  }
  if (sawParser && mints !== 1) {
    problems.push(
      `${PARSER_MODULE} writes the ${BRAND} brand ${mints} time(s) and the mint is single. Zero ` +
        `means no bound is ever parsed into one; more than one means a second way to obtain one, ` +
        `which is what "minted only by parseIsoInstant" denies`
    )
  }
  return problems
}

/** Rule 3: both producers are reached from outside their own module. */
export function checkProducersAreReached(files, producers = REACHED_PRODUCERS) {
  const problems = []
  for (const producer of producers) {
    let callers = 0
    for (const file of files) {
      if (file.path === PARSER_MODULE) continue
      callers += linesOf(file.source, `${producer.name}(`).length
    }
    if (callers < producer.floor) {
      problems.push(
        `\`${producer.name}\` is called from ${callers} site(s) outside ${PARSER_MODULE} and the ` +
          `floor is ${producer.floor}. A parser nothing routes through is a rule about a shape ` +
          `nothing produces, and a guard that only forbids can be satisfied by deleting the ` +
          `feature it guards`
      )
    }
  }
  return problems
}

/** Every rule, over one file set. */
export function auditAuditQueryParser(files) {
  return [
    ...checkInputIsCornered(files),
    ...checkBrandIsMinted(files),
    ...checkProducersAreReached(files),
  ]
}

function readTracked() {
  return trackedFiles(repoRoot, {
    subject: 'ai src (A1, the one audit-query parser)',
    dirs: ['packages/ai/src'],
  }).map((rel) => ({ path: rel, source: readFileSync(join(repoRoot, rel), 'utf8') }))
}

function run() {
  const files = readTracked()
  const problems = auditAuditQueryParser(files)
  for (const problem of problems) console.log(`VIOLATION  ${problem}`)
  if (problems.length > 0) {
    console.log(`check-ai-audit-query-parser: ${problems.length} violation(s).`)
    process.exit(1)
  }
  const inputs = files.reduce((total, file) => total + linesOf(file.source, INPUT_CALL).length, 0)
  console.log(
    `check-ai-audit-query-parser: OK (${files.length} file(s); ${inputs} request.input site(s), ` +
      `all in the parser, one mint for the brand, and both producers reached).`
  )
}

function selfTest() {
  let pass = 0
  let fail = 0
  const check = (what, ok, detail = '') => {
    if (ok) pass += 1
    else fail += 1
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${detail ? ` :: ${detail}` : ''}`)
  }
  const one = (problems) => problems.length === 1

  const parser = (body) => ({
    path: PARSER_MODULE,
    source:
      body ??
      '  const read = (name) => ctx.request.input(name)\n' +
        "  return new Date(parsed).toISOString() as IsoInstant\n",
  })
  const controller = (body = '  return reader.query(parseAuditQuery(ctx, tenant.id))\n') => ({
    path: 'packages/ai/src/audit/ai_audit_controller.ts',
    source: body,
  })
  const command = (name) => ({
    path: `packages/ai/src/audit/commands/${name}.ts`,
    source: '  const bounds = parseCommandBounds({ from: this.from, to: this.to })\n',
  })
  const clean = [parser(), controller(), command('ai_audit_export'), command('ai_audit_archive')]

  // ---- The reader ------------------------------------------------------------------------------
  check('the line reader finds a call', linesOf('a\nctx.request.input("x")\n', INPUT_CALL)[0] === 2)
  check(
    'a call inside a comment is not a hit',
    linesOf('// ctx.request.input("x")\n', INPUT_CALL).length === 0
  )
  check(
    'a NUL byte does not stop the reader, which a shell grep would',
    linesOf(`const a = 1\u0000\nctx.request.input("x")\n`, INPUT_CALL).length === 1
  )

  // ---- Rule 1 ----------------------------------------------------------------------------------
  check('1 the clean tree passes', checkInputIsCornered(clean).length === 0)
  check(
    '1 a read in the controller is a finding, with no allowlist to add it to',
    (() => {
      const problems = checkInputIsCornered([
        ...clean,
        controller('  const op = ctx.request.input("op")\n'),
      ])
      return one(problems) && problems[0].includes('no allowlist on this rule')
    })()
  )
  check(
    '1 a read in a NEW controller is a finding too, which is the point of having no allowlist',
    one(
      checkInputIsCornered([
        ...clean,
        {
          path: 'packages/ai/src/chat/ai_new_controller.ts',
          source: '  const q = ctx.request.input("q")\n',
        },
      ])
    )
  )
  check(
    '1 a parser that reads nothing is a finding',
    (() => {
      const problems = checkInputIsCornered([
        parser('  return raw as IsoInstant\n'),
        controller(),
        command('ai_audit_export'),
        command('ai_audit_archive'),
      ])
      return one(problems) && problems[0].includes('no `request.input(` call at all')
    })()
  )
  check(
    '1 the parser missing from the file set is a finding, not a pass',
    (() => {
      const problems = checkInputIsCornered([controller()])
      return one(problems) && problems[0].includes('no subject')
    })()
  )
  check(
    '1 `request.body(` is NOT this rule´s subject, which the invariant decides deliberately',
    checkInputIsCornered([
      ...clean,
      {
        path: 'packages/ai/src/chat/ai_chat_controller.ts',
        source: '  const body = parseChatBody(ctx.request.body())\n',
      },
    ]).length === 0
  )

  // ---- Rule 2 ----------------------------------------------------------------------------------
  check('2 the clean tree passes', checkBrandIsMinted(clean).length === 0)
  check(
    '2 A1´S OWN NAMED ESCAPE: a cast at a command is a finding',
    (() => {
      const problems = checkBrandIsMinted([
        ...clean,
        {
          path: 'packages/ai/src/audit/commands/ai_audit_export.ts',
          source: '  from: this.from as IsoInstant,\n',
        },
      ])
      return one(problems) && problems[0].includes('cheapest escape')
    })()
  )
  check(
    '2 the laundered spelling is a finding too',
    one(
      checkBrandIsMinted([
        ...clean,
        {
          path: 'packages/ai/src/audit/x.ts',
          source: '  const a = raw as unknown as IsoInstant\n',
        },
      ])
    )
  )
  check(
    '2 the same cast in a COMMENT is not a finding',
    checkBrandIsMinted([
      ...clean,
      { path: 'packages/ai/src/audit/y.ts', source: '  // never write raw as IsoInstant here\n' },
    ]).length === 0
  )
  check(
    '2 a SECOND mint inside the parser is a finding',
    (() => {
      const problems = checkBrandIsMinted([
        parser(
          '  const read = (name) => ctx.request.input(name)\n' +
            '  const a = x as IsoInstant\n' +
            '  const b = y as IsoInstant\n'
        ),
        controller(),
      ])
      return one(problems) && problems[0].includes('2 time(s)')
    })()
  )
  check(
    '2 a parser that stopped minting is a finding',
    (() => {
      const problems = checkBrandIsMinted([
        parser('  const read = (name) => ctx.request.input(name)\n  return trimmed\n'),
        controller(),
      ])
      return one(problems) && problems[0].includes('0 time(s)')
    })()
  )

  // ---- Rule 3 ----------------------------------------------------------------------------------
  check('3 the clean tree passes', checkProducersAreReached(clean).length === 0)
  check(
    '3 a parser nobody calls is a finding',
    (() => {
      const problems = checkProducersAreReached([parser(), controller('const a = 1\n')])
      return problems.length === 2 && problems[0].includes('parseAuditQuery')
    })()
  )
  check(
    '3 ONE command reaching the bounds parser is not enough, since there are two',
    (() => {
      const problems = checkProducersAreReached([parser(), controller(), command('ai_audit_export')])
      return one(problems) && problems[0].includes('parseCommandBounds')
    })()
  )
  check(
    '3 a call from INSIDE the parser does not count as a caller',
    one(
      checkProducersAreReached(
        [
          parser(
            '  const read = (name) => ctx.request.input(name)\n' +
              '  const self = parseAuditQuery(ctx, t)\n' +
              '  return x as IsoInstant\n'
          ),
          command('ai_audit_export'),
          command('ai_audit_archive'),
        ],
        [{ name: 'parseAuditQuery', floor: 1 }]
      )
    )
  )

  // ---- The real tree ---------------------------------------------------------------------------
  const real = readTracked()
  const realProblems = auditAuditQueryParser(real)
  check(
    'real: packages/ai/src passes every rule',
    realProblems.length === 0,
    realProblems.join(' | ') || `${real.length} file(s)`
  )

  console.log(`check-ai-audit-query-parser self-test: ${pass}/${pass + fail} cases passed`)
  if (fail > 0) process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--self-test')) selfTest()
  else run()
}
