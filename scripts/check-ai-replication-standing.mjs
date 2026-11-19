#!/usr/bin/env node
// check-ai-replication-standing: A8's residue, and it holds the one half TypeScript cannot see.
//
// A8 of `09-audit-chain.md` (D6-I8): "'The replicated mark is above the surviving head' is its own
// value, and the query that would show it is driven from the mark."
//
// WHAT THE TYPE ALREADY DOES, so what is left is stated honestly. `replicationStanding` returns a
// closed union of OBJECTS, so `Math.max(0, headSeq - replicatedSeq)` and `if (lag > worst)` do not
// typecheck and every call site had to decide what `above_head` means for it. That needed no scan
// and it is why the rename was chosen over a widened string union: this repository enables no
// `strict-boolean-expressions`, so a widened truthy union would have kept compiling and become
// silently always-true.
//
// WHAT A SCAN IS FOR IS THE JOIN DIRECTION, and A8 says in its own words that the query half is
// "spec-enforced", caught "only by the real-PG spec, and only when the integration tier runs".
// MEASURED: `packages/ai` has no runnable integration tier in this repository, which the carry
// recorded, so in this tree that sentence means caught by nothing. A rewrite back to a chain-driven
// LEFT JOIN would pass every gate, every test and every build, and reintroduce the defect whole:
// a tenant whose rows are gone contributes no group to the aggregate, produces no row, and the
// doctor prints that every tenant is fully replicated off-site.
//
//   1. EVERY QUERY THAT READS BOTH TABLES IS A FULL JOIN AND COALESCES BOTH TENANT IDS. A tenant
//      present on either side has to produce a row. Driving from the chain table loses the wiped
//      tenant, which is the defect; driving from the replication table alone loses every tenant
//      that has rows and no checkpoint yet, which is every tenant before the first run. Held in
//      BOTH directions against a declared floor of two readers, because a rule whose subject
//      disappeared is worse than no rule.
//   2. THE SUBTRACTION LIVES IN ONE PLACE. `headSeq - replicatedSeq`, in any spelling the source
//      uses, appears only inside `replicationStanding`. Two readers computing the same fact in two
//      places is what let one of them be wrong for the life of the feature, and the one that was
//      wrong was the SQL.
//   3. THE ABOVE-HEAD ISSUE IS EMITTED, AND AT `error`. A code that is declared, documented and
//      emitted by nothing is this repository's R4, and a severity nobody alerts on is the same
//      thing one step softer. The doctor must name `ai_audit_replication_above_head` with
//      `severity: 'error'`.
//
// WHAT IT CANNOT DO: it reads text, so a query assembled some way it does not recognise is invisible
// to it, and rule 1 reports an unparseable two-table statement rather than skipping it for that
// reason. It cannot tell whether the FULL JOIN is CORRECT, only that it is there; that is what the
// real-PG spec is for, and that spec is red-by-absence here rather than green-by-skip.
//
// Every read is `readFileSync`-based with a NUL-byte case in the self-test, because
// `packages/ai/src/config/constants.ts` carries two literal NUL bytes and GNU grep calls such a file
// binary, printing no lines while a count still answers.

import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { trackedFiles } from './lib/tracked-files.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** The module that owns the judgement, and the only place rule 2 admits the subtraction. */
export const STANDING_MODULE = 'packages/ai/src/audit/audit_replication.ts'

/** The function inside it that may subtract. */
export const STANDING_FUNCTION = 'replicationStanding'

/** The doctor check rule 3 reads. */
export const DOCTOR_MODULE = 'packages/ai/src/diagnostics/ai_audit_check.ts'

/** The issue code rule 3 requires, and the severity it requires it at. */
export const ABOVE_HEAD_CODE = 'ai_audit_replication_above_head'

/**
 * How many readers of both tables there must be, at least.
 *
 * Two: `AiAuditReader.readReplicationPositions`, which the gauge and the replicate command read
 * through, and the `ai_audit` doctor check, which has its own connection and cannot use the reader.
 * The two are the pair the invariant is about, and they were wrong in the same way at the same time.
 */
export const READER_FLOOR = 2

/** Strip block and line comments, so a mention in prose is never a finding. */
export function stripComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, '')
}

/**
 * Every `rawQuery(` call in a source, folded into one line each.
 *
 * IT ANCHORS ON THE CALL AND NOT ON `SELECT`, which the first version did and which the clean tree
 * refuted: the two-table read carries an inner `(SELECT tenant_id, MAX(seq) ...)` on its own line
 * under prettier, so anchoring on `SELECT` counted the derived table as a second reader and the
 * floor stopped meaning anything. One statement is a `+`-joined chain of template literals, folded
 * from the call until the line that closes it.
 */
export function rawQueryStatements(source) {
  const lines = stripComments(source).split('\n')
  const found = []
  for (let at = 0; at < lines.length; at += 1) {
    if (!/rawQuery\s*\(/.test(lines[at])) continue
    let sql = lines[at]
    for (let next = at + 1; next < lines.length && next <= at + 25; next += 1) {
      sql += ` ${lines[next]}`
      if (/^\s*\)/.test(lines[next])) break
    }
    found.push({ sql, line: at + 1 })
  }
  return found
}

/** Rule 1: a statement reading both tables joins them so neither side can vanish. */
export function checkBothTableReadsAreFullJoins(files, floor = READER_FLOOR) {
  const problems = []
  let readers = 0
  for (const file of files) {
    for (const statement of rawQueryStatements(file.source)) {
      const readsChain = /\bMAX\s*\(\s*seq\s*\)/i.test(statement.sql)
      const readsMark = /last_replicated_seq/i.test(statement.sql)
      if (!readsChain || !readsMark) continue
      readers += 1
      const at = `${file.path}:${statement.line}`
      if (!/\bFULL\s+(OUTER\s+)?JOIN\b/i.test(statement.sql)) {
        problems.push(
          `${at} reads the chain aggregate and the replication mark in one statement without a ` +
            `FULL JOIN. A tenant present on EITHER side has to produce a row: driving from the ` +
            `chain table loses the tenant whose rows are gone, which is the defect A8 exists for, ` +
            `and driving from the mark alone loses every tenant that has rows and no checkpoint yet`
        )
        continue
      }
      if (!/COALESCE\s*\(\s*\w+\.tenant_id\s*,\s*\w+\.tenant_id\s*\)/i.test(statement.sql)) {
        problems.push(
          `${at} FULL JOINs the two tables and does not COALESCE the two tenant ids, so the row ` +
            `a wiped tenant produces carries a NULL tenant and the reader cannot name it. The ` +
            `join direction is fixed and the projection then throws the answer away`
        )
      }
    }
  }
  if (readers < floor) {
    problems.push(
      `${readers} statement(s) read both the chain aggregate and the replication mark, and the ` +
        `floor is ${floor}. The two are the gauge's reader and the doctor's own query, which were ` +
        `wrong in the same way at the same time; a rule that can no longer find them guards nothing`
    )
  }
  return problems
}

/**
 * The 1-indexed span of a top-level `export function`, by brace column.
 *
 * A top-level function closes with `}` at column zero, which is what prettier guarantees here.
 */
export function spanOfFunction(source, name) {
  const lines = stripComments(source).split('\n')
  const open = lines.findIndex((text) => new RegExp(`^export function ${name}\\b`).test(text))
  if (open === -1) return null
  for (let at = open + 1; at < lines.length; at += 1) {
    if (lines[at] === '}') return { from: open + 1, to: at + 1 }
  }
  return { from: open + 1, to: lines.length }
}

/** Rule 2: the subtraction has one home. */
export function checkSubtractionHasOneHome(files) {
  const problems = []
  // THE SUBJECT IS A LINE, NOT AN OPERAND SHAPE, and that is the second correction this rule
  // needed. The first version matched `headSeq - replicatedSeq` literally, which the clean tree
  // refuted: the shipped judgement reads `head - position.replicatedSeq`, where the left operand
  // is a LOCAL. The second version matched a mark immediately after the minus, and a PLANT walked
  // through it: `Number(row.head_seq) - Number(row.replicated_seq)` puts a `(` between the two, so
  // the operand pattern missed it while the arithmetic was exactly the defect. A line that
  // mentions a replication mark AND uses a binary minus is the honest subject, and it is what the
  // two real spellings, the TypeScript one and the SQL one, have in common.
  // AND THE MINUS HAS TO BE SPACED ON BOTH SIDES, which is the third correction and the one the
  // real tree forced: an unspaced hyphen is PROSE, and six of this package's own sentences carry
  // it next to the word replicated, "off-site" being the one that fires five times. Prettier
  // guarantees spaces around a binary operator here, so requiring them costs nothing a human
  // would write and drops every hyphenated adjective. The residue is declared: `a-b` with no
  // spaces is invisible to this rule, and nothing in this package is formatted that way.
  // NO LEADING `\b`, which cost a case: `_` is a word character, so `\breplicated` does not match
  // inside `last_replicated_seq`, which is the SQL column name and therefore the half of this
  // rule's subject that was actually wrong in production.
  const mentionsMark = /replicated/i
  const binaryMinus = /[\w)] +- +[\w(]/
  const owner = files.find((file) => file.path === STANDING_MODULE)
  if (!owner) {
    problems.push(
      `${STANDING_MODULE} is not among the scanned files, so rule 2 has no subject and reports ` +
        `nothing rather than nothing being wrong. Either the module moved, in which case ` +
        `STANDING_MODULE moves with it in the same commit, or this gate cannot see it yet`
    )
    return problems
  }
  const span = spanOfFunction(owner.source, STANDING_FUNCTION)
  if (!span) {
    problems.push(
      `${STANDING_MODULE} declares no top-level \`${STANDING_FUNCTION}\`, so the judgement this ` +
        `rule corners has no home at all`
    )
    return problems
  }
  let inside = 0
  for (const file of files) {
    const lines = stripComments(file.source).split('\n')
    lines.forEach((text, index) => {
      if (!mentionsMark.test(text) || !binaryMinus.test(text)) return
      const line = index + 1
      if (file.path === STANDING_MODULE && line >= span.from && line <= span.to) {
        inside += 1
        return
      }
      problems.push(
        `${file.path}:${line} subtracts a replication mark from a chain head outside ` +
          `\`${STANDING_FUNCTION}\`. Two readers computing this fact in two places is what let ` +
          `one of them be wrong for the life of the feature, and the one that was wrong was the ` +
          `SQL: it subtracted in the query and filtered the negative case out with a WHERE`
      )
    })
  }
  if (inside === 0) {
    problems.push(
      `\`${STANDING_FUNCTION}\` contains no head-minus-mark comparison, so either the judgement ` +
        `moved somewhere this rule does not watch or it stopped being made. A choke that chokes ` +
        `nothing cannot corner anything`
    )
  }
  return problems
}

/** Rule 3: the above-head issue is emitted, at `error`. */
export function checkAboveHeadIsReported(files) {
  const problems = []
  const doctor = files.find((file) => file.path === DOCTOR_MODULE)
  if (!doctor) {
    problems.push(
      `${DOCTOR_MODULE} is not among the scanned files, so rule 3 has no subject. A8's reporting ` +
        `half is the one an operator reads over a verify verdict`
    )
    return problems
  }
  const source = stripComments(doctor.source)
  if (!source.includes(ABOVE_HEAD_CODE)) {
    problems.push(
      `${DOCTOR_MODULE} never names \`${ABOVE_HEAD_CODE}\`. A8's whole argument is that an ` +
        `operator whose verify says broken reads the doctor, sees "fully replicated off-site" and ` +
        `believes the doctor, so the third state has to be something this check can SAY`
    )
    return problems
  }
  // The severity has to sit in the same issue literal, which here means within a few lines of the
  // code: an `error` elsewhere in the file proves nothing about this one.
  const lines = source.split('\n')
  const at = lines.findIndex((text) => text.includes(ABOVE_HEAD_CODE))
  const window = lines.slice(at, at + 4).join('\n')
  if (!/severity:\s*'error'/.test(window)) {
    problems.push(
      `${DOCTOR_MODULE}:${at + 1} emits \`${ABOVE_HEAD_CODE}\` without \`severity: 'error'\` ` +
        `beside it. Rows confirmed off-site and now gone from this box have no benign reading, ` +
        `and a severity nobody alerts on is the same dead control one step softer`
    )
  }
  return problems
}

/** Every rule, over one file set. */
export function auditReplicationStanding(files, floor = READER_FLOOR) {
  return [
    ...checkBothTableReadsAreFullJoins(files, floor),
    ...checkSubtractionHasOneHome(files),
    ...checkAboveHeadIsReported(files),
  ]
}

function readTracked() {
  return trackedFiles(repoRoot, {
    subject: 'ai src (A8, the replication standing)',
    dirs: ['packages/ai/src'],
  }).map((rel) => ({ path: rel, source: readFileSync(join(repoRoot, rel), 'utf8') }))
}

function run() {
  const files = readTracked()
  const problems = auditReplicationStanding(files)
  for (const problem of problems) console.log(`VIOLATION  ${problem}`)
  if (problems.length > 0) {
    console.log(`check-ai-replication-standing: ${problems.length} violation(s).`)
    process.exit(1)
  }
  console.log(
    `check-ai-replication-standing: OK (${files.length} file(s); both-table reads are full joins ` +
      `with coalesced tenants, the subtraction has one home, and the above-head issue is an error).`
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

  const goodSql = (indent = '      ') =>
    `${indent}const res = await client.rawQuery(\n` +
    `${indent}  \`SELECT COALESCE(h.tenant_id, c.tenant_id) AS tenant_id, h.head_seq, \` +\n` +
    `${indent}    \`COALESCE(c.last_replicated_seq, 0) AS replicated_seq \` +\n` +
    `${indent}    \`FROM (SELECT tenant_id, MAX(seq) AS head_seq FROM \${t} GROUP BY tenant_id) h \` +\n` +
    `${indent}    \`FULL JOIN \${r} c ON c.tenant_id = h.tenant_id\`\n` +
    `${indent})\n`

  const standingSource =
    'export function replicationStanding(position) {\n' +
    '  const head = position.headSeq\n' +
    '  if (head === null) return { kind: "current" }\n' +
    '  if (head > position.replicatedSeq) return { rows: head - position.replicatedSeq }\n' +
    '  return { kind: "current" }\n' +
    '}\n'

  const owner = (body = standingSource) => ({ path: STANDING_MODULE, source: body })
  const reader = (sql = goodSql()) => ({
    path: 'packages/ai/src/audit/ai_audit_reader.ts',
    source: sql,
  })
  const doctorSource =
    "    issues.push({\n      code: 'ai_audit_replication_above_head',\n" +
    "      severity: 'error',\n      message: 'x',\n    })\n"
  const doctor = (body = doctorSource) => ({ path: DOCTOR_MODULE, source: body + goodSql('    ') })
  const clean = [owner(), reader(), doctor()]

  // ---- The readers -----------------------------------------------------------------------------
  check('a rawQuery is folded into one statement', rawQueryStatements(goodSql()).length === 1)
  check(
    'a rawQuery inside a comment is not a statement',
    rawQueryStatements('// await c.rawQuery(`SELECT MAX(seq), last_replicated_seq`)\n').length === 0
  )
  check(
    'a NUL byte does not stop the reader, which a shell grep would',
    rawQueryStatements(`const a = 1\u0000\nawait c.rawQuery(\`SELECT MAX(seq) FROM t\`)\n`).length === 1
  )
  check(
    'the span reader finds a top-level function',
    (() => {
      const got = spanOfFunction(standingSource, 'replicationStanding')
      return got?.from === 1 && got?.to === 6
    })()
  )
  check('and answers null for an absent one', spanOfFunction('const a = 1\n', 'nope') === null)

  // ---- Rule 1 ----------------------------------------------------------------------------------
  check('1 the clean tree passes', checkBothTableReadsAreFullJoins(clean).length === 0)
  check(
    '1 THE SHIPPED DEFECT: a chain-driven LEFT JOIN is a finding',
    (() => {
      const planted = [
        owner(),
        reader(goodSql().replace('FULL JOIN', 'LEFT JOIN')),
        doctor(),
      ]
      const problems = checkBothTableReadsAreFullJoins(planted)
      return one(problems) && problems[0].includes('tenant whose rows are gone')
    })()
  )
  check(
    '1 a FULL JOIN whose projection drops the coalesce is a finding',
    (() => {
      const planted = [
        owner(),
        reader(goodSql().replace('COALESCE(h.tenant_id, c.tenant_id) AS tenant_id', 'h.tenant_id')),
        doctor(),
      ]
      const problems = checkBothTableReadsAreFullJoins(planted)
      return one(problems) && problems[0].includes('NULL tenant')
    })()
  )
  check(
    '1 FULL OUTER JOIN spelled in full is admitted',
    checkBothTableReadsAreFullJoins([
      owner(),
      reader(goodSql().replace('FULL JOIN', 'FULL OUTER JOIN')),
      doctor(),
    ]).length === 0
  )
  check(
    '1 BOTH DIRECTIONS: one reader where there should be two is a finding',
    (() => {
      const problems = checkBothTableReadsAreFullJoins([owner(), reader()])
      return one(problems) && problems[0].includes('the floor is 2')
    })()
  )
  check(
    '1 a one-table read is not this rule´s subject',
    checkBothTableReadsAreFullJoins([
      ...clean,
      {
        path: 'packages/ai/src/audit/x.ts',
        source: '  await c.rawQuery(`SELECT MAX(seq) FROM ${t} GROUP BY tenant_id`)\n',
      },
    ]).length === 0
  )

  // ---- Rule 2 ----------------------------------------------------------------------------------
  check('2 the clean tree passes', checkSubtractionHasOneHome(clean).length === 0)
  check(
    '2 a subtraction in ANOTHER module is a finding, which is where the SQL one was',
    (() => {
      const problems = checkSubtractionHasOneHome([
        ...clean,
        {
          path: 'packages/ai/src/boot/ai_provider.ts',
          source: '  const lag = Math.max(0, position.headSeq - position.replicatedSeq)\n',
        },
      ])
      return one(problems) && problems[0].includes('outside `replicationStanding`')
    })()
  )
  check(
    '2 the snake_case spelling counts too, since the SQL is where this lived',
    one(
      checkSubtractionHasOneHome([
        ...clean,
        {
          path: 'packages/ai/src/diagnostics/ai_audit_check.ts',
          source: '  `SELECT h.head_seq - c.last_replicated_seq AS lag`\n',
        },
      ])
    )
  )
  check(
    '2 a judge that stopped judging is a finding',
    (() => {
      const problems = checkSubtractionHasOneHome([
        owner('export function replicationStanding(position) {\n  return { kind: "current" }\n}\n'),
        reader(),
        doctor(),
      ])
      return one(problems) && problems[0].includes('no head-minus-mark comparison')
    })()
  )
  check(
    '2 the owner missing from the file set is a finding, not a pass',
    (() => {
      const problems = checkSubtractionHasOneHome([reader(), doctor()])
      return one(problems) && problems[0].includes('no subject')
    })()
  )
  check(
    '2 the same subtraction in a COMMENT is not a finding',
    checkSubtractionHasOneHome([
      ...clean,
      {
        path: 'packages/ai/src/audit/y.ts',
        source: '  // never write headSeq - replicatedSeq here\n',
      },
    ]).length === 0
  )

  // ---- Rule 3 ----------------------------------------------------------------------------------
  check('3 the clean tree passes', checkAboveHeadIsReported(clean).length === 0)
  check(
    '3 a doctor that never names the code is a finding',
    (() => {
      const problems = checkAboveHeadIsReported([owner(), reader(), doctor('const a = 1\n')])
      return one(problems) && problems[0].includes('never names')
    })()
  )
  check(
    '3 the code at `warn` is a finding, which is the dead control one step softer',
    (() => {
      const problems = checkAboveHeadIsReported([
        owner(),
        reader(),
        doctor(doctorSource.replace("severity: 'error'", "severity: 'warn'")),
      ])
      return one(problems) && problems[0].includes("severity: 'error'")
    })()
  )
  check(
    '3 an `error` severity elsewhere in the file does not satisfy it',
    (() => {
      const planted = doctor(
        "    issues.push({ code: 'other', severity: 'error' })\n" +
          "    issues.push({\n      code: 'ai_audit_replication_above_head',\n" +
          "      severity: 'warn',\n      message: 'x',\n    })\n"
      )
      return checkAboveHeadIsReported([owner(), reader(), planted]).length === 1
    })()
  )

  // ---- The real tree ---------------------------------------------------------------------------
  const real = readTracked()
  const realProblems = auditReplicationStanding(real)
  check(
    'real: packages/ai/src passes every rule',
    realProblems.length === 0,
    realProblems.join(' | ') || `${real.length} file(s)`
  )

  console.log(`check-ai-replication-standing self-test: ${pass}/${pass + fail} cases passed`)
  if (fail > 0) process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--self-test')) selfTest()
  else run()
}
