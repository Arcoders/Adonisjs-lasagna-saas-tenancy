#!/usr/bin/env node
// check-ai-checkpoint-monotonic: D6-I4's residue, and it READS THE COMPARISON rather than counting
// one.
//
// A4 of `09-audit-chain.md` (D6-I4): "A checkpoint write is a planned advance, its three outcomes
// each have an operator line, and the database refuses a rewind."
//
// WHAT THE TYPE ALREADY DOES, so that what is left is stated honestly. The payload a checkpoint
// write takes is a `CheckpointAdvance`, which lives on the `advance` arm of what
// `planCheckpointAdvance` returns, so an unconditional overwrite cannot be SPELLED and the
// reporting `Record` over `CHECKPOINT_PLAN_KINDS` makes an unreported outcome a compile error.
// Neither of those needs a scan. What a scan is for is the two things a type cannot see: the SQL
// text, which is a string as far as the compiler is concerned, and the cast that forges the brand.
//
// RULE 1 IS WHY THIS FILE EXISTS, AND IT IS THE D4 LESSON SPELLED OUT. The invariant's own first
// design held the clause with an SQL-SUBSTRING assertion in a spec, and A4 deletes that mutant in
// its own words: `security_ai_audit_reader.spec.ts` is that shape today and stays green against
// `WHERE EXCLUDED.last_seq > 0`, which rewinds every mark above zero. So rule 1 does not ask
// whether the words `WHERE EXCLUDED` appear. It locates the comparison and reads its RIGHT-HAND
// side, which must be the stored row's own column through the insert's alias. A constant, a bind
// placeholder, or the EXCLUDED pseudo-row on both sides is a finding. A counter is not a locator.
//
//   1. Every upsert in `packages/ai/src` against a declared checkpoint table carries a DO UPDATE
//      guard comparing `EXCLUDED.<col>` against `<alias>.<col>` for that table's own seq column,
//      with the alias the INSERT declares. Held in BOTH directions: a declared table with no
//      upsert anywhere is a finding too, because a rule whose subject left is decoration.
//   2. No cast forges the payload. `as CheckpointAdvance`, and the `as unknown as` spelling that
//      gets past a direct one, are banned outside the minting module. This is the hole a brand
//      cannot close on its own, and it is the same shape `check-ai-purge-intent-minted.mjs` holds
//      for `PurgeIntent`.
//   3. The mint is SINGLE. Exactly one expression in the package writes the brand, and it is in
//      `checkpoint_advance.ts`, so "obtainable only from the plan" is a property of the tree
//      rather than of one reading of it.
//   4. The DDL half is declared and present: the stub that installs a BEFORE UPDATE no-rewind
//      trigger names every declared checkpoint table, in both directions. A table that gains a
//      row here and no trigger is a finding, and a trigger for a table nobody declares is one too.
//
// WHAT IT CANNOT DO, in those words. It cannot see SQL assembled somewhere it does not look, which
// is the residue every text rule in this package carries; rule 1 reports an upsert against a
// declared table whose guard it cannot PARSE rather than skipping it, which is the choice that
// keeps that residue small. It says nothing about a host's own SQL, and nothing about a superuser
// dropping the trigger, which A4's own residual paragraph states: impossible from inside the
// package and loud from outside, not impossible.
//
// Every read is `readFileSync`-based with a NUL-byte case in the self-test, because
// `packages/ai/src/config/constants.ts` carries two literal NUL bytes and GNU grep calls such a
// file binary, printing no lines while a count still answers. A scan built on a shell grep would
// have read green over the file that defines the table names.
//
// Pure auditors exported for the self-test and the mutant corpus; the runner scans via git
// ls-files.

import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { trackedFiles } from './lib/tracked-files.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** The module that mints the payload, and the only file rules 2 and 3 admit. */
export const MINT_MODULE = 'packages/ai/src/audit/checkpoint_advance.ts'

/** The brand's type name, as the cast would spell it. */
export const PAYLOAD_TYPE = 'CheckpointAdvance'

/** The stub that installs the database half. */
export const TRIGGER_STUB = 'packages/ai/stubs/migrations/0008_ai_audit_checkpoints_monotonic.stub'

/**
 * The checkpoint tables and the column each one's mark lives in.
 *
 * Declared rather than discovered, and the declaration is held in both directions by rule 1 and
 * rule 4. Two tables and not one: they are different claims, which their own stubs argue at
 * length, and sharing a row would let an archive run advance a number replication never
 * confirmed.
 */
export const CHECKPOINT_TABLES = [
  {
    constant: 'AI_AUDIT_CHECKPOINT_TABLE',
    table: 'ai_audit_checkpoints',
    column: 'last_seq',
  },
  {
    constant: 'AI_AUDIT_REPLICATION_TABLE',
    table: 'ai_audit_replication_checkpoints',
    column: 'last_replicated_seq',
  },
]

/** Strip block and line comments, so a mention in prose is never a finding. */
export function stripComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, '')
}

/**
 * Read the alias an INSERT declares for its conflict target, or null.
 *
 * The alias is what the DO UPDATE guard has to name, and PostgreSQL offers no other way to reach
 * the stored row when the insert target is schema-qualified through a template interpolation,
 * which every table reference in this package is.
 */
export function insertAlias(sql) {
  return /INSERT\s+INTO\s+\S+\s+AS\s+([A-Za-z_][A-Za-z0-9_]*)/i.exec(sql)?.[1] ?? null
}

/**
 * The guard on a DO UPDATE, parsed rather than matched: `{ left, operator, right }` or null.
 *
 * It deliberately reads only the shape `EXCLUDED.<col> <op> <something>.<col>`, because that is
 * the one shape that means what this invariant needs, and anything else is reported by the caller
 * as unparseable rather than passed over. A rule that quietly skips what it cannot read is how a
 * clause becomes decoration.
 */
export function doUpdateGuard(sql) {
  const match =
    /WHERE\s+EXCLUDED\.([A-Za-z_][A-Za-z0-9_]*)\s*(>=|<=|>|<|=)\s*([A-Za-z_][A-Za-z0-9_.]*|\?|\d+)/i.exec(
      sql
    )
  if (!match) return null
  return { left: match[1], operator: match[2], right: match[3] }
}

/**
 * Every upsert in a source file, as `{ sql, line }`.
 *
 * The SQL of one statement in this package is a `+`-joined chain of template literals, so the
 * reader folds a statement's lines together from the `INSERT INTO` until the closing backtick run
 * followed by a `,`, which is what every one of these calls looks like under prettier. Crude by
 * design, and it only has to be right about the handful of upserts a package that writes two
 * checkpoint rows contains.
 */
export function upsertStatements(source) {
  const lines = stripComments(source).split('\n')
  const found = []
  for (let at = 0; at < lines.length; at += 1) {
    if (!/INSERT\s+INTO/i.test(lines[at])) continue
    let sql = lines[at]
    for (let next = at + 1; next < lines.length && next <= at + 20; next += 1) {
      sql += ` ${lines[next]}`
      if (/`\s*,\s*$/.test(lines[next])) break
    }
    found.push({ sql, line: at + 1 })
  }
  return found
}

/**
 * Every identifier this file binds to a checkpoint table, resolved through the qualifier.
 *
 * IT RESOLVES THE BINDING BEFORE IT LOOKS FOR TEXT, which is the only way this rule can have a
 * subject at all: no SQL in this package names a checkpoint table, because every reference goes
 * through `qualifyBackofficeTable(schema, AI_AUDIT_CHECKPOINT_TABLE)` into a private field and the
 * statement interpolates the field. A rule matching the table NAME in the SQL would have found
 * zero upserts and reported the clean tree as clean, which is the inert guard this rail is full of
 * examples of. Measured: the first version of this rule did exactly that.
 */
export function resolveTableBindings(source, tables = CHECKPOINT_TABLES) {
  const bound = new Map()
  const clean = stripComments(source)
  for (const row of tables) {
    const pattern = new RegExp(
      `([A-Za-z_$][A-Za-z0-9_$.#]*)\\s*=\\s*qualifyBackofficeTable\\([^)]*\\b${row.constant}\\b[^)]*\\)`,
      'g'
    )
    for (const hit of clean.matchAll(pattern)) bound.set(hit[1], row)
  }
  return bound
}

/** The `${...}` expressions an SQL statement interpolates as its INSERT target. */
export function insertTargetExpressions(sql) {
  return [...sql.matchAll(/INSERT\s+INTO\s+\$\{([^}]+)\}/gi)].map((hit) => hit[1].trim())
}

/**
 * Which declared table an upsert targets: `{ row }`, `{ unresolved }`, or null for none.
 *
 * A literal table name counts, because a stub and a test fixture spell it that way. An
 * interpolation this file binds counts. An interpolation it does NOT bind, in a file that binds
 * some other checkpoint table, is `unresolved` and is reported rather than skipped: that is the
 * one escape a binding resolver leaves, an author assembling the name some way the resolver does
 * not recognise, and A3 states the same posture in the same words for the chain table.
 */
export function targetedTable(sql, bound, tables = CHECKPOINT_TABLES) {
  for (const row of tables) {
    if (new RegExp(`\\b${row.table}\\b`).test(sql)) return { row }
  }
  for (const expression of insertTargetExpressions(sql)) {
    const row = bound.get(expression)
    if (row) return { row }
  }
  if (bound.size > 0 && insertTargetExpressions(sql).length > 0) {
    return { unresolved: insertTargetExpressions(sql).join(', ') }
  }
  return null
}

/** Rule 1, in both directions. */
export function checkUpsertsAreGuarded(files, tables = CHECKPOINT_TABLES) {
  const problems = []
  const seen = new Set()
  for (const file of files) {
    const bound = resolveTableBindings(file.source, tables)
    for (const statement of upsertStatements(file.source)) {
      const hit = targetedTable(statement.sql, bound, tables)
      if (!hit) continue
      if (hit.unresolved) {
        problems.push(
          `${file.path}:${statement.line} upserts into \`${hit.unresolved}\`, which this file ` +
            `binds to no checkpoint table that the rule can resolve, in a file that binds one. ` +
            `An unparseable target is reported rather than skipped: it is the escape a binding ` +
            `resolver leaves, and a silent skip is how this rule would stop having a subject`
        )
        continue
      }
      const target = hit.row
      seen.add(target.table)
      const alias = insertAlias(statement.sql)
      const guard = doUpdateGuard(statement.sql)
      if (!guard) {
        problems.push(
          `${file.path}:${statement.line} upserts into ${target.table} with no readable ` +
            `DO UPDATE guard. The mark an incremental verify seeds from may only move forward, ` +
            `so the clause is WHERE EXCLUDED.${target.column} > <alias>.${target.column}. An ` +
            `upsert whose guard this rule cannot PARSE is reported rather than skipped`
        )
        continue
      }
      if (guard.left !== target.column) {
        problems.push(
          `${file.path}:${statement.line} guards its upsert into ${target.table} on ` +
            `EXCLUDED.${guard.left}, and this table's mark is ${target.column}. A comparison on ` +
            `the wrong column admits exactly the rewind it looks like it prevents`
        )
        continue
      }
      if (guard.operator !== '>') {
        problems.push(
          `${file.path}:${statement.line} compares EXCLUDED.${guard.left} with "${guard.operator}" ` +
            `rather than ">". A ">=" lets an equal seq rewrite the row and move updated_at, which ` +
            `is the one column an operator reads to answer when the mark last moved`
        )
        continue
      }
      if (!alias) {
        problems.push(
          `${file.path}:${statement.line} upserts into ${target.table} without declaring an ` +
            `alias (INSERT INTO <table> AS cp), so the guard has no way to name the STORED row: ` +
            `the insert target is a schema-qualified interpolation`
        )
        continue
      }
      if (guard.right !== `${alias}.${target.column}`) {
        problems.push(
          `${file.path}:${statement.line} compares EXCLUDED.${guard.left} against ` +
            `"${guard.right}" rather than ${alias}.${target.column}, the stored row's own ` +
            `column. THIS IS THE CASE THE FIRST DESIGN'S SQL-SUBSTRING MUTANT COULD NOT SEE: ` +
            `"WHERE EXCLUDED.${target.column} > 0" carries every word a substring test looks for ` +
            `and rewinds every mark above zero`
        )
      }
    }
  }
  for (const row of tables) {
    if (!seen.has(row.table)) {
      problems.push(
        `no upsert anywhere in the scanned files targets ${row.table}, which is declared in ` +
          `CHECKPOINT_TABLES. Either the write left this package, in which case drop the row in ` +
          `the same commit, or the walk stopped matching and this rule now guards nothing`
      )
    }
  }
  return problems
}

/** Rules 2 and 3: the cast is banned outside the mint, and the mint is single. */
export function checkPayloadIsMinted(files) {
  const problems = []
  let mints = 0
  let sawMint = false
  for (const file of files) {
    const source = stripComments(file.source)
    const lines = source.split('\n')
    const isMint = file.path === MINT_MODULE
    if (isMint) sawMint = true
    lines.forEach((text, index) => {
      const direct = new RegExp(`as\\s+${PAYLOAD_TYPE}\\b`).test(text)
      const laundered = new RegExp(`as\\s+unknown\\s+as\\s+${PAYLOAD_TYPE}\\b`).test(text)
      if (!direct && !laundered) return
      if (isMint) {
        mints += 1
        return
      }
      problems.push(
        `${file.path}:${index + 1} casts to ${PAYLOAD_TYPE} outside ${MINT_MODULE}. A cast is the ` +
          `one thing a brand cannot refuse, so an unconditional overwrite would be spellable ` +
          `again in exactly one line`
      )
    })
  }
  if (!sawMint) {
    // AN EMPTY SUBJECT IS A FINDING, and this arm was added because a plant SURVIVED. Changing
    // the mint's one cast to `as never` left this gate green, and the reason is not in the rule
    // at all: the runner reads `git ls-files`, the mint module was new and unstaged, so rules 2
    // and 3 were judging a tree with no mint in it and had nothing to disagree with. That is the
    // inert-subject shape `check-ai-queue-dispatch-choke` paid for in D5, one layer down, and it
    // is a property every tracked-files gate here shares: a file is invisible until it is added.
    problems.push(
      `${MINT_MODULE} is not among the scanned files, so rules 2 and 3 have no subject and ` +
        `report nothing rather than nothing being wrong. Either the module moved, in which case ` +
        `MINT_MODULE moves with it in the same commit, or it is a new file that has not been ` +
        `added yet and this gate cannot see it`
    )
    return problems
  }
  if (mints !== 1) {
    problems.push(
      `${MINT_MODULE} writes the ${PAYLOAD_TYPE} brand ${mints} time(s) and the mint is single. ` +
        `Zero means the planner no longer produces a payload at all; more than one means there ` +
        `is a second way to obtain one, which is what "obtainable only from the plan" denies`
    )
  }
  return problems
}

/** Rule 4: the DDL half exists and covers every declared table, in both directions. */
export function checkTriggerStubCovers(stubSource, tables = CHECKPOINT_TABLES) {
  const problems = []
  if (stubSource === null) {
    problems.push(
      `${TRIGGER_STUB} is missing. The application half of this invariant is a type, and the ` +
        `half that holds against SQL this package did not write is a BEFORE UPDATE trigger`
    )
    return problems
  }
  for (const row of tables) {
    const armed = new RegExp(`BEFORE\\s+UPDATE\\s+ON\\s+\\S*${row.table}\\b`, 'i').test(stubSource)
    if (!armed) {
      problems.push(
        `${TRIGGER_STUB} installs no BEFORE UPDATE trigger on ${row.table}, which is declared in ` +
          `CHECKPOINT_TABLES. An unarmed table is one where the only thing refusing a rewind is ` +
          `the code that asks for it`
      )
    }
    const compares = new RegExp(`NEW\\.${row.column}\\s*<\\s*OLD\\.${row.column}`, 'i').test(
      stubSource
    )
    if (!compares) {
      problems.push(
        `${TRIGGER_STUB} arms ${row.table} without comparing NEW.${row.column} to ` +
          `OLD.${row.column}, so the trigger either refuses every UPDATE, which breaks the ` +
          `second archive run of every host, or refuses none`
      )
    }
  }
  const named = [...stubSource.matchAll(/BEFORE\s+UPDATE\s+ON\s+\S*?([A-Za-z_][A-Za-z0-9_]*)\s/gi)]
  for (const hit of named) {
    if (!tables.some((row) => row.table === hit[1])) {
      problems.push(
        `${TRIGGER_STUB} arms ${hit[1]}, which no row of CHECKPOINT_TABLES declares. A trigger on ` +
          `a table this rule does not know about is a guarantee nothing here can hold`
      )
    }
  }
  return problems
}

/** Every rule, over one file set plus the stub. */
export function auditCheckpointMonotonic(files, stubSource, tables = CHECKPOINT_TABLES) {
  return [
    ...checkUpsertsAreGuarded(files, tables),
    ...checkPayloadIsMinted(files),
    ...checkTriggerStubCovers(stubSource, tables),
  ]
}

function readTracked() {
  return trackedFiles(repoRoot, {
    subject: 'ai src (A4, the planned monotonic checkpoint)',
    dirs: ['packages/ai/src'],
  }).map((rel) => ({ path: rel, source: readFileSync(join(repoRoot, rel), 'utf8') }))
}

function readStub() {
  try {
    return readFileSync(join(repoRoot, TRIGGER_STUB), 'utf8')
  } catch {
    return null
  }
}

function run() {
  const files = readTracked()
  if (files.length === 0) {
    console.log(
      'check-ai-checkpoint-monotonic: no packages/ai/src sources were discovered, which is a ' +
        'walk that stopped matching rather than a clean tree'
    )
    process.exit(1)
  }
  const problems = auditCheckpointMonotonic(files, readStub())
  for (const problem of problems) console.log(`VIOLATION  ${problem}`)
  if (problems.length > 0) {
    console.log(`check-ai-checkpoint-monotonic: ${problems.length} violation(s).`)
    process.exit(1)
  }
  console.log(
    `check-ai-checkpoint-monotonic: OK (${files.length} file(s); ${CHECKPOINT_TABLES.length} ` +
      `checkpoint table(s) upserted forward, guarded on the stored column, armed by a trigger, ` +
      `and one mint for the payload).`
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

  // THE FIXTURE IS THE REAL SPELLING, which is the whole reason rule 1 resolves bindings: no SQL
  // in this package names a checkpoint table. Every reference is a private field assigned from
  // `qualifyBackofficeTable`, and the statement interpolates the field.
  const binding = (constant, field) =>
    `    this.${field} = qualifyBackofficeTable(deps.schemaName, ${constant})\n`

  const good = (constant, field, column, alias = 'cp') =>
    binding(constant, field) +
    '    const res = await client.rawQuery(\n' +
    `      \`INSERT INTO \${this.${field}} AS ${alias} (tenant_id, ${column}) \` +\n` +
    `        \`VALUES (?, ?) \` +\n` +
    `        \`ON CONFLICT (tenant_id) DO UPDATE SET ${column} = EXCLUDED.${column} \` +\n` +
    `        \`WHERE EXCLUDED.${column} > ${alias}.${column}\`,\n` +
    '      [tenantId, advance.seq]\n' +
    '    )\n'

  const retention = (over = (text) => text) =>
    over(good('AI_AUDIT_CHECKPOINT_TABLE', '#checkpointTable', 'last_seq'))
  const replication = (over = (text) => text) =>
    over(good('AI_AUDIT_REPLICATION_TABLE', '#replicationTable', 'last_replicated_seq'))

  const readerFile = (body) => ({ path: 'packages/ai/src/audit/ai_audit_reader.ts', source: body })
  const mintFile = (body = '      advance: { seq: 1, checksum: "c" } as CheckpointAdvance,\n') => ({
    path: MINT_MODULE,
    source: body,
  })
  const clean = [
    readerFile(
      retention() +
        replication()
    ),
    mintFile(),
  ]
  const stub =
    'CREATE TRIGGER a BEFORE UPDATE ON backoffice.ai_audit_checkpoints FOR EACH ROW\n' +
    'IF NEW.last_seq < OLD.last_seq THEN\n' +
    'CREATE TRIGGER b BEFORE UPDATE ON backoffice.ai_audit_replication_checkpoints FOR EACH ROW\n' +
    'IF NEW.last_replicated_seq < OLD.last_replicated_seq THEN\n'

  // ---- The readers -----------------------------------------------------------------------------
  check(
    'the alias reader finds a declared alias',
    insertAlias('INSERT INTO "b"."t" AS cp (a) VALUES (?)') === 'cp'
  )
  check(
    'and answers null when the INSERT declares none',
    insertAlias('INSERT INTO "b"."t" (a) VALUES (?)') === null
  )
  check(
    'the guard reader parses the three parts',
    (() => {
      const got = doUpdateGuard('DO UPDATE SET x = 1 WHERE EXCLUDED.last_seq > cp.last_seq')
      return got?.left === 'last_seq' && got?.operator === '>' && got?.right === 'cp.last_seq'
    })()
  )
  check(
    'the guard reader reads a CONSTANT right-hand side as what it is',
    doUpdateGuard('WHERE EXCLUDED.last_seq > 0')?.right === '0'
  )
  check('the guard reader answers null with no WHERE at all', doUpdateGuard('DO UPDATE SET x = 1') === null)
  check(
    'a comment mentioning an INSERT is not a statement',
    upsertStatements('// INSERT INTO ai_audit_checkpoints (a) VALUES (?)\n').length === 0
  )
  check(
    'a NUL byte in the source does not stop the reader, which a shell grep would',
    upsertStatements(`const a = 1\u0000\nINSERT INTO ai_audit_checkpoints AS cp (a)\n`).length === 1
  )

  // ---- Rule 1 ----------------------------------------------------------------------------------
  check('1 the clean tree passes', checkUpsertsAreGuarded(clean).length === 0)
  check(
    '1 THE SUBSTRING MUTANT: "> 0" is a finding, which is the case the first design could not make',
    (() => {
      const planted = [
        readerFile(
          retention().replace(
            'WHERE EXCLUDED.last_seq > cp.last_seq',
            'WHERE EXCLUDED.last_seq > 0'
          ) + replication()
        ),
      ]
      const problems = checkUpsertsAreGuarded(planted)
      return one(problems) && problems[0].includes('rewinds every mark above zero')
    })()
  )
  check(
    '1 a bind placeholder on the right is a finding too',
    one(
      checkUpsertsAreGuarded([
        readerFile(
          retention().replace(
            '> cp.last_seq',
            '> ?'
          ) + replication()
        ),
      ])
    )
  )
  check(
    '1 EXCLUDED on both sides is a finding, because it compares the new row with itself',
    one(
      checkUpsertsAreGuarded([
        readerFile(
          retention().replace(
            '> cp.last_seq',
            '> EXCLUDED.last_seq'
          ) + replication()
        ),
      ])
    )
  )
  check(
    '1 >= is a finding, since an equal seq would move updated_at',
    (() => {
      const problems = checkUpsertsAreGuarded([
        readerFile(
          retention().replace(
            'EXCLUDED.last_seq > cp',
            'EXCLUDED.last_seq >= cp'
          ) + replication()
        ),
      ])
      return one(problems) && problems[0].includes('">="')
    })()
  )
  check(
    '1 the WRONG COLUMN is a finding: the replication mark guarded on last_seq',
    (() => {
      const problems = checkUpsertsAreGuarded([
        readerFile(
          retention() +
            replication().replace(
              'WHERE EXCLUDED.last_replicated_seq > cp.last_replicated_seq',
              'WHERE EXCLUDED.last_seq > cp.last_seq'
            )
        ),
      ])
      return one(problems) && problems[0].includes("this table's mark is last_replicated_seq")
    })()
  )
  check(
    '1 a missing alias is a finding naming the spelling that fixes it',
    (() => {
      const problems = checkUpsertsAreGuarded([
        readerFile(
          retention().replace(' AS cp ', ' ') +
            replication()
        ),
      ])
      return one(problems) && problems[0].includes('INSERT INTO <table> AS cp')
    })()
  )
  check(
    '1 an unguarded upsert is a finding, which is the shipped line',
    (() => {
      const problems = checkUpsertsAreGuarded([
        readerFile(
          retention().replace(
            ' +\n        `WHERE EXCLUDED.last_seq > cp.last_seq`',
            ''
          ) + replication()
        ),
      ])
      return one(problems) && problems[0].includes('no readable')
    })()
  )
  check(
    '1 BOTH DIRECTIONS: a declared table nothing upserts is a finding',
    (() => {
      const problems = checkUpsertsAreGuarded([readerFile(retention())])
      return one(problems) && problems[0].includes('ai_audit_replication_checkpoints')
    })()
  )
  check(
    '1 a target the resolver cannot bind is REPORTED, not skipped',
    (() => {
      // The one escape a binding resolver leaves: a file that binds one checkpoint table and
      // assembles the other's name some way this rule does not recognise. A4's own honesty bound
      // says an unparseable construction in a file that names the constant is a violation rather
      // than a skip, which is the only reason the residue stays small.
      const problems = checkUpsertsAreGuarded([
        readerFile(
          retention() +
            replication() +
            '    const t = `${schema}.ai_audit_replication_checkpoints`.toLowerCase()\n' +
            '    await client.rawQuery(`INSERT INTO ${t} AS cp (tenant_id) VALUES (?)`,\n' +
            '      [tenantId]\n' +
            '    )\n'
        ),
      ])
      return one(problems) && problems[0].includes('reported rather than skipped')
    })()
  )
  check(
    '1 an upsert against an unrelated table is not this rule´s subject',
    checkUpsertsAreGuarded([
      ...clean,
      readerFile(retention()),
      { path: 'packages/ai/src/async/x.ts', source: 'INSERT INTO ai_other (a) VALUES (?)\n' },
    ]).length === 0
  )

  // ---- Rules 2 and 3 ---------------------------------------------------------------------------
  check('2 the clean tree passes', checkPayloadIsMinted(clean).length === 0)
  check(
    '2 a cast outside the mint is a finding',
    (() => {
      const problems = checkPayloadIsMinted([
        ...clean,
        {
          path: 'packages/ai/src/audit/commands/ai_audit_archive.ts',
          source: '    await reader.advanceCheckpoint(t, { seq: 1 } as CheckpointAdvance)\n',
        },
      ])
      return one(problems) && problems[0].includes('a brand cannot refuse')
    })()
  )
  check(
    '2 the laundered spelling is a finding too',
    one(
      checkPayloadIsMinted([
        ...clean,
        {
          path: 'packages/ai/src/audit/ai_audit_replicator.ts',
          source: '    const a = bare as unknown as CheckpointAdvance\n',
        },
      ])
    )
  )
  check(
    '2 the same cast in a COMMENT is not a finding',
    checkPayloadIsMinted([
      ...clean,
      {
        path: 'packages/ai/src/audit/x.ts',
        source: '    // never write `x as CheckpointAdvance` outside the mint\n',
      },
    ]).length === 0
  )
  check(
    '3 a SECOND mint inside the module is a finding',
    (() => {
      const problems = checkPayloadIsMinted([
        readerFile(
          retention() +
            replication()
        ),
        mintFile(
          '      advance: { seq: 1, checksum: "c" } as CheckpointAdvance,\n' +
            '      other: { seq: 2, checksum: "d" } as CheckpointAdvance,\n'
        ),
      ])
      return one(problems) && problems[0].includes('2 time(s)')
    })()
  )
  check(
    '3 THE MINT MODULE MISSING ALTOGETHER is a finding, which a surviving plant asked for',
    (() => {
      // The plant was `as never` in place of the mint's one cast, and this gate stayed green
      // because the runner reads `git ls-files` and the module was a new unstaged file: rules 2
      // and 3 were judging a tree with no mint. An empty subject is a finding now.
      const problems = checkPayloadIsMinted([
        readerFile(retention() + replication()),
        { path: 'packages/ai/src/audit/commands/ai_audit_archive.ts', source: 'const a = 1\n' },
      ])
      return one(problems) && problems[0].includes('no subject')
    })()
  )
  check(
    '3 a mint that stopped minting is a finding, so deleting the payload is not a way to pass',
    (() => {
      const problems = checkPayloadIsMinted([
        readerFile(
          retention() +
            replication()
        ),
        mintFile('      advance: { seq: 1, checksum: "c" },\n'),
      ])
      return one(problems) && problems[0].includes('0 time(s)')
    })()
  )

  // ---- Rule 4 ----------------------------------------------------------------------------------
  check('4 the clean stub passes', checkTriggerStubCovers(stub).length === 0)
  check(
    '4 an absent stub is a finding',
    (() => {
      const problems = checkTriggerStubCovers(null)
      return one(problems) && problems[0].includes('is missing')
    })()
  )
  check(
    '4 a table armed with no comparison is a finding, because it would refuse every UPDATE',
    (() => {
      const problems = checkTriggerStubCovers(
        stub.replace('IF NEW.last_seq < OLD.last_seq THEN\n', '')
      )
      return one(problems) && problems[0].includes('refuses every UPDATE')
    })()
  )
  check(
    '4 a declared table with no trigger at all is a finding',
    checkTriggerStubCovers(
      'CREATE TRIGGER a BEFORE UPDATE ON backoffice.ai_audit_checkpoints FOR EACH ROW\n' +
        'IF NEW.last_seq < OLD.last_seq THEN\n'
    ).length === 2
  )
  check(
    '4 a trigger on an UNDECLARED table is a finding, which is the other direction',
    (() => {
      const problems = checkTriggerStubCovers(
        `${stub}CREATE TRIGGER c BEFORE UPDATE ON backoffice.ai_audit_logs FOR EACH ROW\n`
      )
      return one(problems) && problems[0].includes('ai_audit_logs')
    })()
  )

  // ---- The real tree, which is the case that finds things --------------------------------------
  const real = readTracked()
  const realProblems = auditCheckpointMonotonic(real, readStub())
  check(
    'real: packages/ai/src and the shipped stub pass every rule',
    realProblems.length === 0,
    realProblems.join(' | ') || `${real.length} file(s)`
  )

  console.log(`check-ai-checkpoint-monotonic self-test: ${pass}/${pass + fail} cases passed`)
  if (fail > 0) process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--self-test')) selfTest()
  else run()
}
