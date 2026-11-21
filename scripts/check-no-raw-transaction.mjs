#!/usr/bin/env node
/**
 * SCP-04's scan. `08-scope.md`'s invariant names `check-no-raw-transaction.mjs` as the third of its
 * three constructs, after the brand and the adapter's compare, and until this file that name
 * appeared in a committed document and nowhere on disk.
 *
 * WHAT IT IS FOR. The brand makes a transaction that crosses scopes unspellable where `forTenant` is
 * the entry, and the adapter's compare refuses the two shapes the type cannot help with. Neither
 * reaches code that never presents a client to the adapter at all: a raw `db.transaction()` or a raw
 * `db.connection(name)` opens its own route to storage and nothing in the type system or the routing
 * path sees it. SCP-01's own record says this in those words, that a raw `db.connection(name)`
 * presents no scope to anyone so nothing refuses it past the horizon. This is what sees it.
 *
 * TWO SUBJECTS, AND THE NAME PREDATES THE SECOND. `.transaction(` is the subject SCP-04 was written
 * with. `.connection(` was added on 2026-11-01 by the user
 * (`DECISION-2026-11-01-anchor-places-and-scp-04-subjects.md`), answering `06-isolation.md` section
 * 7's decision 9 by taking its recommendation, and the file keeps the name the invariant gives it
 * because a scan a document cannot name cannot have a register row.
 *
 * WHAT A RED RUN MEANS, MEASURED BEFORE IT WAS TAKEN. Over the 312 production modules this commit
 * started from there are three `.transaction(` sites and thirty-five `.connection(` ones, sixteen of
 * them in `src/isolation/` of which ten are the driver seam and the two adapters that IMPLEMENT the
 * choke. A run prints 314 modules and 40 sites, because this commit adds the mint and its exception
 * and the mint's own two calls are counted by shape rather than by a row. So the ledger is
 * nearly all declaration, and a ledger whose rows are almost all legitimate weakens what one red run
 * means. The user took that against the alternative of leaving the route unwatched until wave 4,
 * because what it buys is that a NEW raw site is red, which is the one question a reviewer could not
 * answer before.
 *
 * THE SIX RULES, and the second half of each is what a reviewer should read.
 *   1. DECLARED. Every call of either subject, in any `.ts` module under the package's `src/`, is
 *      either in the mint named below or carried by a row in the ledger. A file with a site and no
 *      row is red.
 *   2. THE COUNT BINDS BOTH WAYS. A row's `count` is the number of calls of that subject in that
 *      file, exactly. One more is red, which is the rule's point; one FEWER is red too, which is
 *      what stops a row outliving the site it was written for, so the ledger shrinks when the code
 *      does.
 *   3. NO ORPHAN ROW. A row naming a file the package does not have, or a subject that file never
 *      calls, is red. Without it a renamed module leaves its exemption behind, pointing at nothing
 *      and excusing nothing, and the next module to take that path inherits it.
 *   4. THE MINTS, BY SHAPE AND NOT BY A ROW. `src/scope/scoped_transaction.ts` and ISO-13's
 *      `src/isolation/unpublished/platform_transaction.ts` are each permitted one call
 *      of each subject, and the permission is in THIS source rather than in the ledger, because a
 *      choke declared in a data file can be moved by editing data. The count is part of the shape: a
 *      second transaction inside the mint is as red as one outside it, which is the same footing
 *      `active_tenant_scope_mint.spec.ts` holds LIF-02's single cast on.
 *   5. THE PLANE IS A WORD FROM A CLOSED SET, and `seam` is the one half of it this gate can check: a
 *      `seam` row's file has to sit under `src/isolation/`, because `seam` means the module is the
 *      choke's own implementation and a module outside that directory is not. The rest of the word
 *      is taken on trust, which is the mechanism's honest weakness in this wave: ISO-10's derived
 *      file set lands in wave 4 and is what replaces trust with a derivation.
 *   6. A ROW SAYS WHY, AND DEBT SAYS WHICH WAVE. Every row carries a non-empty reason. A row with a
 *      `wave` is a site a named invariant moves rather than a site that stays, and the run PRINTS
 *      the two counts separately, because a ledger that read the same either way would let a
 *      permanent exemption wear a repair's clothes.
 *
 * WHAT IT CANNOT TELL. It reads one spelling of each subject, a call whose callee is a property
 * access or a string-keyed element access named `transaction` or `connection`. A client reached
 * through a destructured method, a computed key or a variable alias is invisible to it, and so is
 * `knex` reached directly. It knows nothing about the plane a row claims beyond `seam`, and nothing
 * about whether the receiver of a permitted call is actually a scope: the subject is "a call of this
 * name happened here", and the ledger is where the judgement lives. ISO-10 is what turns the plane
 * into a derivation, in wave 4.
 *
 * WHY THE READER IS A PARSE. The decision of 2026-11-01 measured both: a line-wise grep of
 * `.connection(` misses the two calls in `src/testing/factory.ts` that split across two lines, and a
 * text match for `.transaction(` would count the method SIGNATURE in the mint's own
 * `TransactionOpener` interface and the four occurrences in this docblock. The same lesson is already
 * recorded twice in this repository, in `active_tenant_scope_mint.spec.ts` and in
 * `check-carried-diff.mjs`'s rule 5: a comment is not a call and only a parser knows the difference.
 *
 * Run:   node scripts/check-no-raw-transaction.mjs [--package <dir>]
 * Test:  node scripts/check-no-raw-transaction.mjs --self-test
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { dirname, join, posix, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { subjects } from './check-api-entry-coverage.mjs'

const SELF = fileURLToPath(import.meta.url)
const ROOT = resolve(dirname(SELF), '..')

/** The ledger, beside the `src/` it is debt against. */
export const LEDGER = 'raw-transaction.debt.json'

/** The two call names, in the order the invariant added them. */
export const SUBJECTS = ['transaction', 'connection']

/**
 * The one module permitted by shape, and how many of each subject it may call.
 *
 * It is a constant in this file and not a row in the ledger for the reason rule 4 states. One
 * `.connection(` to resolve the client on the name the driver derived, one `.transaction(` to open on
 * it; a second of either would be a second route into the brand.
 */
/**
 * The chokes this gate permits BY SHAPE rather than by a row, each with the exact number of calls its
 * own body is allowed.
 *
 * IT IS A LIST BECAUSE ISO-13 LANDED A SECOND ONE, and the reason both belong here rather than in the
 * ledger is the one this gate's docblock already gives: a choke declared in a data file can be moved
 * by editing data, and these move only by editing the gate. The count is part of the shape, so a
 * second transaction inside either mint is as red as one outside it.
 *
 * SCP-04's mint opens the transaction a TENANT scope may use, branded with the tenant, the horizon
 * and the plane. ISO-13's opens the transaction a PLATFORM SESSION may use, which carries no tenant
 * scope at all by construction, sets the session's claim and hands out one of two brands. Neither is
 * a raw transaction in the sense rule 1 is about, which is a transaction that presents nothing to the
 * adapter: each presents a brand the adapter reads and refuses on.
 */
export const MINTS = [
  { file: 'src/scope/scoped_transaction.ts', transaction: 1, connection: 1 },
  // ISO-13's mint lives under `unpublished/` and that is not an accident of layout: the module has no
  // host reader at all, and the golden run on this commit is what proved it mattered. At
  // `src/isolation/platform_transaction.ts` the directory belongs to the `./isolation` entry, so the
  // two open functions, the args they take and, worst of the three, the test seam that replaces where
  // they get their transactions from were published API. SCP-04's own mint says why that is wrong: an
  // injectable opener is a published back door into the thing the invariant closes, and it costs
  // nothing publicly only because `src/scope/` is published by no entry.
  { file: 'src/isolation/unpublished/platform_transaction.ts', transaction: 1, connection: 1 },
]

/** The first mint, kept as a name because the self-test's fixtures are written against it. */
export const MINT = MINTS[0]

/**
 * The closed vocabulary a row's `planes` is drawn from. `seam` and `pubsub` are the two members
 * rule 5 can check.
 *
 * `pubsub` ARRIVED ON 2026-11-21 AND THE REASON IS THAT THE OTHER FOUR WERE TOTAL OVER THE WRONG
 * SET. This gate reads `.connection(` by METHOD NAME off the parse tree, on any receiver, because
 * it has no checker and cannot resolve one. That was unremarkable while every `.connection()` in
 * the workspace was a database connection, and `14-companion.md`'s P6 ended it: the companion bus
 * must subscribe through `RedisManager.connection()`, whose `subscribe` carries the landing
 * callbacks the manager's own drops, so `packages/ai/src/runtime/redis_seam.ts` now calls
 * `.connection()` on a Redis manager. None of `tenant`, `backoffice` or `central` is true of it,
 * `seam` is refused outside `src/isolation/` and means something else entirely, and declaring it
 * `backoffice` would fold "reaches no SQL plane at all" into the name of a real one, which is the
 * R6 shape this repository is named after. So the vocabulary gains the word rather than a row
 * gaining a lie.
 */
export const PLANES = ['tenant', 'backoffice', 'central', 'seam', 'pubsub']

/** Where a `seam` row has to live, which is the derivable half of the word. */
const SEAM_DIR = 'src/isolation/'

/** One path spelling, so a row from the ledger and a path from the disk compare. */
const norm = (p) => posix.normalize(String(p).replace(/\\/g, '/')).replace(/^\.\//, '')

// ---------------------------------------------------------------------------------------------
// The reader. A parse, for the reason the docblock gives.
// ---------------------------------------------------------------------------------------------

/**
 * Every call of either subject in one module, as `{ subject, line }`.
 *
 * Both callee spellings are read. `x.transaction(...)` is the one every site in this package uses;
 * `x['transaction'](...)` is the same call written so a text scan cannot see it, and admitting it
 * here costs two lines and closes a spelling a reviewer would have to remember.
 */
export function callsOf(source, fileName = 'module.ts') {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.ESNext, true, ts.ScriptKind.TS)
  const found = []
  const visit = (node) => {
    if (ts.isCallExpression(node)) {
      const callee = node.expression
      let name
      if (ts.isPropertyAccessExpression(callee)) {
        name = callee.name.text
      } else if (
        ts.isElementAccessExpression(callee) &&
        callee.argumentExpression &&
        ts.isStringLiteralLike(callee.argumentExpression)
      ) {
        name = callee.argumentExpression.text
      }
      if (SUBJECTS.includes(name)) {
        found.push({ subject: name, line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1 })
      }
    }
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(sf, visit)
  return found
}

/**
 * Every `.ts` module under a directory, as PACKAGE-relative POSIX paths carrying the `src/` prefix,
 * sorted.
 *
 * The prefix is kept because every other ledger in this repository keys on `src/...`:
 * `carry-ledger.json`, `wave-edits.json` and `CARRY-MANIFEST.md` all do, and a reviewer reading this
 * ledger beside one of those should not have to translate a path in their head.
 */
function modulesUnder(dir, prefix = 'src') {
  const out = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.isDirectory()) out.push(...modulesUnder(join(dir, entry.name), rel))
    else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts')) out.push(rel)
  }
  return out.sort()
}

// ---------------------------------------------------------------------------------------------
// The ledger.
// ---------------------------------------------------------------------------------------------

/**
 * Read and SHAPE-CHECK the ledger.
 *
 * A malformed row is a refusal with exit 2 and never a row the gate skips, because a row the reader
 * cannot understand is a declaration nobody is holding and the file would then excuse whatever it
 * failed to parse. The `_` and `planes` keys are prose and are read past; anything else at the top
 * level is a refusal, so a field nobody reads cannot sit here looking like a control.
 */
export function readLedger(text, where = LEDGER) {
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch (error) {
    return { error: `${where} is not JSON: ${error.message}` }
  }
  const extra = Object.keys(parsed).filter((k) => k !== '_' && k !== 'planes' && k !== 'sites')
  if (extra.length > 0) {
    return { error: `${where} carries ${extra.join(', ')}, which nothing reads. A field no rule reads is a control nobody runs` }
  }
  if (parsed.sites === null || typeof parsed.sites !== 'object' || Array.isArray(parsed.sites)) {
    return { error: `${where} has no "sites" object` }
  }
  const rows = []
  for (const [file, bySubject] of Object.entries(parsed.sites)) {
    if (bySubject === null || typeof bySubject !== 'object' || Array.isArray(bySubject)) {
      return { error: `${where}: the entry for ${file} is not an object of subjects` }
    }
    for (const [subject, row] of Object.entries(bySubject)) {
      if (!SUBJECTS.includes(subject)) {
        return { error: `${where}: ${file} declares subject "${subject}", which is not one of ${SUBJECTS.join(', ')}` }
      }
      if (row === null || typeof row !== 'object' || Array.isArray(row)) {
        return { error: `${where}: ${file}.${subject} is not a row object` }
      }
      const keys = Object.keys(row).filter((k) => !['count', 'planes', 'why', 'wave'].includes(k))
      if (keys.length > 0) {
        return { error: `${where}: ${file}.${subject} carries ${keys.join(', ')}, which no rule reads` }
      }
      if (!Number.isInteger(row.count) || row.count < 1) {
        return { error: `${where}: ${file}.${subject} has count ${JSON.stringify(row.count)}, which is not a positive integer` }
      }
      if (!Array.isArray(row.planes) || row.planes.length === 0) {
        return { error: `${where}: ${file}.${subject} has no planes array` }
      }
      rows.push({ file: norm(file), subject, ...row })
    }
  }
  return { rows }
}

/**
 * Judge one package: the ledger against the source, in both directions.
 *
 * Returns the violations as whole sentences, plus the counts the run prints, because a gate that
 * reports a number nobody can interpret is how a floor stops being read.
 */
// @sol-invariant SCP-04 scan
export function judge({ label, modules, read, rows }) {
  // The module paths as a set, so rule 4 can ask whether a declared mint's file is in this package at
  // all. `modules` is an array of relative paths, which is what `modulesUnder` returns and what rule
  // 3 already reads with `modules.includes(file)`.
  const present = new Set(modules)
  const v = []
  const counts = { modules: modules.length, sites: 0, rows: rows.length, debt: 0, mint: 0 }

  // What the source actually has: file -> subject -> [lines].
  const actual = new Map()
  // Modules that open a SQL transaction, captured HERE rather than read back out of `actual`,
  // because rule 4 deletes every mint key from that map before rule 5 runs. It is what makes the
  // `pubsub` claim checkable: a module that opens transactions is a database module whatever its
  // row says.
  const opensTransactions = new Set()
  for (const rel of modules) {
    for (const { subject, line } of callsOf(read(rel), rel)) {
      counts.sites++
      if (subject === 'transaction') opensTransactions.add(rel)
      const key = `${rel}\u0000${subject}`
      actual.set(key, [...(actual.get(key) ?? []), line])
    }
  }

  const declared = new Map(rows.map((r) => [`${r.file}\u0000${r.subject}`, r]))

  // Rule 4 first, so every mint's own calls are out of rules 1 and 2 by shape.
  for (const mint of MINTS) {
    // A MINT WHOSE FILE THIS PACKAGE DOES NOT HAVE IS NOT JUDGED, and the reason is that rule 4 is
    // about the SHAPE of a file rather than about its existence. The property "the brand has a mint"
    // is held where it can be held properly: `active_tenant_scope_mint.spec.ts` asserts that the cast
    // to each brand appears in exactly its one mint file, so a deleted mint is a red spec naming the
    // brand that lost its only producer. Judging absence here instead would make this gate red over
    // every synthetic fixture that exercises one mint, which is what it did on its first run after
    // ISO-13 added the second.
    if (!present.has(mint.file)) continue
    for (const subject of SUBJECTS) {
      const key = `${mint.file}\u0000${subject}`
      const lines = actual.get(key) ?? []
      actual.delete(key)
      counts.mint += lines.length
      if (lines.length !== mint[subject]) {
        v.push(
          `rule 4: ${mint.file} calls .${subject}( ${lines.length} time(s) and the mint's shape permits ` +
            `exactly ${mint[subject]}${lines.length ? ` (line ${lines.join(', ')})` : ''}. The mint is permitted in this ` +
            `gate's own source rather than in ${LEDGER}, so a second route into the brand is an edit to the gate`
        )
      }
      if (declared.has(key)) {
        v.push(
          `rule 4: ${LEDGER} carries a row for ${mint.file}.${subject}, which this gate permits by shape. ` +
            `A choke declared in a data file can be moved by editing data, so the row has to go`
        )
        declared.delete(key)
      }
    }
  }

  // Rules 1 and 2: every real site is declared, with the count exact.
  for (const [key, lines] of [...actual].sort()) {
    const [file, subject] = key.split('\u0000')
    const row = declared.get(key)
    if (!row) {
      v.push(
        `rule 1: ${file} calls .${subject}( at line ${lines.join(', ')} and ${LEDGER} declares nothing for it. ` +
          `A raw ${subject === 'transaction' ? 'transaction' : 'connection'} presents no scope to the adapter, so ` +
          `neither the brand nor the compare sees it: declare it with its plane and its reason, or route it through ` +
          `scope.transaction`
      )
      continue
    }
    if (row.count !== lines.length) {
      v.push(
        `rule 2: ${file} calls .${subject}( ${lines.length} time(s) (line ${lines.join(', ')}) and ${LEDGER} ` +
          `declares ${row.count}. The count binds both ways, so ${
            row.count < lines.length
              ? 'a new site is red here'
              : 'a row that outlived its site is red here and the ledger shrinks when the code does'
          }`
      )
    }
  }

  // Rule 3: no row pointing at nothing.
  for (const [key, row] of [...declared].sort()) {
    if (actual.has(key)) continue
    const [file, subject] = key.split('\u0000')
    v.push(
      `rule 3: ${LEDGER} declares ${row.count} .${subject}( site(s) in ${file} and ${
        modules.includes(file) ? 'that file calls it nowhere' : 'the package has no such file'
      }. An exemption pointing at nothing excuses nothing and the next module to take that path inherits it`
    )
  }

  // Rules 5 and 6 over every row, including the ones rules 2 and 3 already reported, because a
  // row can be wrong about its plane and its count at once.
  for (const row of rows) {
    for (const plane of row.planes) {
      if (!PLANES.includes(plane)) {
        v.push(
          `rule 5: ${row.file}.${row.subject} claims plane "${plane}", which is not one of ${PLANES.join(', ')}`
        )
        continue
      }
      if (plane === 'pubsub' && row.subject === 'transaction') {
        v.push(
          `rule 5: ${row.file}.${row.subject} claims the plane "pubsub" for a .transaction( call. ` +
            `"pubsub" means the call reaches no SQL plane at all, and a transaction is SQL by ` +
            `definition, so the row owes a real plane`
        )
      }
      if (plane === 'pubsub' && opensTransactions.has(row.file)) {
        v.push(
          `rule 5: ${row.file}.${row.subject} claims the plane "pubsub" and the same module opens a ` +
            `SQL transaction. "pubsub" means the connection reaches no SQL plane at all; a module ` +
            `that opens transactions is a database module whatever this row says, so it owes a real ` +
            `plane and the gate cannot tell which of its connections the row is about`
        )
      }
      if (plane === 'seam' && !row.file.startsWith(SEAM_DIR)) {
        v.push(
          `rule 5: ${row.file}.${row.subject} claims the plane "seam" and does not sit under src/${SEAM_DIR}. ` +
            `"seam" means the module IS the choke's implementation, deriving a tenant's connection name and opening ` +
            `it; a module outside the isolation directory is not that, so it owes a real plane`
        )
      }
    }
    if (typeof row.why !== 'string' || row.why.trim().length === 0) {
      v.push(`rule 6: ${row.file}.${row.subject} has no reason. A row with no reason is an exemption comment in JSON`)
    }
    if (row.wave !== undefined) {
      if (!Number.isInteger(row.wave) || row.wave < 1) {
        v.push(`rule 6: ${row.file}.${row.subject} has wave ${JSON.stringify(row.wave)}, which is not a wave number`)
      } else {
        counts.debt++
      }
    }
  }

  return { violations: v, counts }
}
// @sol-invariant-end SCP-04

// ---------------------------------------------------------------------------------------------
// The run.
// ---------------------------------------------------------------------------------------------

/** Read one package into the shape `judge` takes, or say why it is not judged. */
export function readPackage(dir) {
  // A directory that is not there at all refuses, and a directory that is there with no `src/` is
  // simply not judged. The difference matters and the self-test is what found it: `subjects` does
  // not check that a `--package` argument exists, so a typo'd path would have read as a package
  // with nothing to declare, and with a second, real package beside it the run would have gone
  // green having judged half of what it was asked to judge.
  if (!existsSync(dir)) {
    return { error: `${dir} does not exist, so this run would report nothing about it and say nothing` }
  }
  if (!existsSync(join(dir, 'src'))) {
    return { skip: `${dir} has no src/, so it declares no database access` }
  }
  const ledgerPath = join(dir, LEDGER)
  if (!existsSync(ledgerPath)) {
    return { error: `${dir} has a src/ and no ${LEDGER}. SCP-04's ledger is what makes a permitted site a declaration` }
  }
  const ledger = readLedger(readFileSync(ledgerPath, 'utf8'), join(dir, LEDGER))
  if (ledger.error) return { error: ledger.error }
  return {
    label: dir,
    modules: modulesUnder(join(dir, 'src')),
    read: (rel) => readFileSync(join(dir, rel), 'utf8'),
    rows: ledger.rows,
  }
}

export function main(argv) {
  const chosen = subjects(argv, ROOT)
  if (chosen.error) {
    console.error(`check-no-raw-transaction: ${chosen.error}`)
    process.exit(2)
  }
  const violations = []
  const skipped = []
  let judged = 0
  for (const dir of chosen.dirs) {
    const state = readPackage(dir)
    if (state.error) {
      console.error(`check-no-raw-transaction: ${state.error}`)
      process.exit(2)
    }
    if (state.skip) {
      skipped.push(state.skip)
      continue
    }
    judged++
    const { violations: found, counts } = judge(state)
    violations.push(...found)
    console.log(
      `${state.label}: ${counts.sites} call site(s) of .transaction( or .connection( over ${counts.modules} module(s), ` +
        `${counts.mint} in the mint by shape, ${counts.rows} ledger row(s) of which ${counts.debt} ` +
        `${counts.debt === 1 ? 'is' : 'are'} debt owed to a named wave`
    )
  }
  for (const s of skipped) console.log(`not judged: ${s}`)
  if (judged === 0) {
    console.error(
      `check-no-raw-transaction: judged no package, so this run reports nothing about SCP-04. ` +
        `${chosen.dirs.length} director${chosen.dirs.length === 1 ? 'y was' : 'ies were'} read and none has a src/`
    )
    process.exit(1)
  }
  if (violations.length > 0) {
    for (const line of violations) console.error(`SCP-04 ${line}`)
    console.error(`check-no-raw-transaction: ${violations.length} violation(s) over ${judged} package(s)`)
    process.exit(1)
  }
  console.log(`check-no-raw-transaction: SCP-04's ledger holds over ${judged} package(s)`)
}

// ---------------------------------------------------------------------------------------------
// The self-test. Every rule is planted against a fixture package and watched going red, and every
// case that reaches an exit code spawns this script, because the exit codes live in the run block
// and a case that calls `judge` directly cannot see them.
// ---------------------------------------------------------------------------------------------

/** Build a fixture package: `src/` modules plus a ledger, as given. */
function fixture(root, name, { modules = {}, ledger = { sites: {} } } = {}) {
  const dir = join(root, name)
  mkdirSync(join(dir, 'src'), { recursive: true })
  for (const [rel, text] of Object.entries(modules)) {
    const full = join(dir, rel)
    mkdirSync(dirname(full), { recursive: true })
    writeFileSync(full, text)
  }
  if (ledger !== null) writeFileSync(join(dir, LEDGER), JSON.stringify(ledger, null, 2))
  return dir
}

/** The mint, written as the real one is, so every fixture satisfies rule 4 without saying so. */
const MINT_SOURCE =
  "const c = db.connection(name)\nexport const go = (fn) => c.transaction(async (trx) => fn(trx))\n"

const withMint = (modules) => ({ [MINT.file]: MINT_SOURCE, ...modules })

function spawnSelf(args) {
  try {
    const out = execFileSync(process.execPath, [SELF, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    return { code: 0, out }
  } catch (error) {
    return { code: error.status ?? 1, out: `${error.stdout ?? ''}${error.stderr ?? ''}` }
  }
}

function selfTest() {
  const failures = []
  // COUNTED, and the count is PRINTED, because the register holds a floor against it: an exit code
  // is not a suite, and a suite that lost cases is a weaker guard that still exits 0.
  let cases = 0
  const say = (label, ok, detail = '') => {
    cases++
    if (!ok) failures.push(`${label}${detail ? `: ${detail}` : ''}`)
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${ok || !detail ? '' : ` (${detail})`}`)
  }

  // ---- The reader, over the forms a line-wise scan is wrong about. ----
  say('callsOf reads a property-access call', callsOf('db.transaction(cb)\n').length === 1)
  say('callsOf reads both subjects', callsOf('db.connection(n).transaction(cb)\n').length === 2)
  say(
    'callsOf reads a call split across two lines, which is the measured miss in testing/factory.ts',
    callsOf('await db\n  .connection(name)\n  .table("t")\n').length === 1
  )
  say(
    'callsOf reports the line of the call and not of the receiver',
    callsOf('await db\n  .connection(name)\n')[0].line === 1
  )
  say('callsOf reads a string-keyed element access', callsOf("db['transaction'](cb)\n").length === 1)
  say('callsOf ignores a computed element access it cannot resolve', callsOf('db[name](cb)\n').length === 0)
  say('callsOf does not count a method SIGNATURE in an interface', callsOf('interface O { transaction<T>(cb: C): P<T> }\n').length === 0)
  say('callsOf does not count a type member named connection', callsOf('type T = { connection(n: string): C }\n').length === 0)
  say('callsOf does not count a line in a block comment', callsOf('/** db.transaction(cb) */\nconst a = 1\n').length === 0)
  say('callsOf does not count a line in a template literal', callsOf('const s = `\ndb.transaction(cb)\n`\n').length === 0)
  say(
    'callsOf survives a regex literal carrying a quote, which is where a scanner loses the file',
    callsOf("const r = /it's/\ndb.transaction(cb)\n").length === 1
  )
  say('callsOf does not count a bare identifier call', callsOf('transaction(cb)\nconnection(n)\n').length === 0)
  say('callsOf does not count a property READ with no call', callsOf('const t = db.transaction\n').length === 0)
  say('callsOf reads a call inside a nested function', callsOf('function f() { return () => db.transaction(cb) }\n').length === 1)
  say('callsOf counts two calls of one subject in one file', callsOf('db.connection(a)\ndb.connection(b)\n').length === 2)

  // ---- The ledger reader, where a malformed row has to refuse and never be skipped. ----
  say('readLedger accepts a well-formed row', readLedger(JSON.stringify({ sites: { 'src/a.ts': { transaction: { count: 1, planes: ['central'], why: 'x' } } } })).rows.length === 1)
  say('readLedger reads past the prose keys', !readLedger(JSON.stringify({ _: ['prose'], planes: { central: 'x' }, sites: {} })).error)
  say('readLedger refuses a top-level field no rule reads', !!readLedger(JSON.stringify({ sites: {}, mood: 'fine' })).error)
  say('readLedger refuses a row field no rule reads', !!readLedger(JSON.stringify({ sites: { 'src/a.ts': { transaction: { count: 1, planes: ['central'], why: 'x', pr: 7 } } } })).error)
  say('readLedger refuses an unknown subject', !!readLedger(JSON.stringify({ sites: { 'src/a.ts': { query: { count: 1, planes: ['central'], why: 'x' } } } })).error)
  say('readLedger refuses a zero count', !!readLedger(JSON.stringify({ sites: { 'src/a.ts': { transaction: { count: 0, planes: ['central'], why: 'x' } } } })).error)
  say('readLedger refuses a non-integer count', !!readLedger(JSON.stringify({ sites: { 'src/a.ts': { transaction: { count: 1.5, planes: ['central'], why: 'x' } } } })).error)
  say('readLedger refuses an empty planes array', !!readLedger(JSON.stringify({ sites: { 'src/a.ts': { transaction: { count: 1, planes: [], why: 'x' } } } })).error)
  say('readLedger refuses a missing sites object', !!readLedger(JSON.stringify({ _: [] })).error)
  say('readLedger refuses text that is not JSON', !!readLedger('{').error)
  say('readLedger normalises a backslash path', readLedger(JSON.stringify({ sites: { 'a\\b.ts': { transaction: { count: 1, planes: ['central'], why: 'x' } } } })).rows[0].file === 'a/b.ts')

  // ---- The rules, against fixtures, through `judge`. ----
  const judgeOf = (modules, ledger) =>
    judge({
      label: 'fixture',
      modules: Object.keys(modules).sort(),
      read: (rel) => modules[rel],
      rows: readLedger(JSON.stringify(ledger)).rows ?? [],
    })

  const cleanModules = withMint({ 'src/a.ts': 'db.transaction(cb)\n' })
  const cleanLedger = { sites: { 'src/a.ts': { transaction: { count: 1, planes: ['central'], why: 'declared' } } } }
  say('null mutant: a declared site with the right count is clean', judgeOf(cleanModules, cleanLedger).violations.length === 0)
  say('null mutant: and the mint is counted by shape rather than by a row', judgeOf(cleanModules, cleanLedger).counts.mint === 2)

  const r1 = judgeOf(withMint({ 'src/a.ts': 'db.transaction(cb)\n' }), { sites: {} })
  say('rule 1: an undeclared site is red', r1.violations.length === 1 && r1.violations[0].startsWith('rule 1'), JSON.stringify(r1.violations))
  say('rule 1: the refusal names the line', r1.violations[0].includes('line 1'), r1.violations[0])
  say(
    'rule 1: an undeclared .connection( site is red too, which is the subject the decision added',
    judgeOf(withMint({ 'src/a.ts': 'db.connection(n)\n' }), { sites: {} }).violations.some((x) => x.startsWith('rule 1'))
  )

  const r2up = judgeOf(withMint({ 'src/a.ts': 'db.transaction(cb)\ndb.transaction(cb)\n' }), cleanLedger)
  say('rule 2: one site more than declared is red', r2up.violations.some((x) => x.startsWith('rule 2')), JSON.stringify(r2up.violations))
  say('rule 2: and the refusal says a new site is red here', r2up.violations.find((x) => x.startsWith('rule 2')).includes('a new site is red'))
  const r2down = judgeOf(withMint({ 'src/a.ts': 'db.transaction(cb)\n' }), {
    sites: { 'src/a.ts': { transaction: { count: 2, planes: ['central'], why: 'declared' } } },
  })
  say('rule 2: one site FEWER than declared is red, so the ledger shrinks with the code', r2down.violations.some((x) => x.startsWith('rule 2')))
  say('rule 2: and that refusal says the ledger shrinks', r2down.violations.find((x) => x.startsWith('rule 2')).includes('shrinks when the code does'))

  const r3gone = judgeOf(withMint({ 'src/a.ts': 'const x = 1\n' }), cleanLedger)
  say('rule 3: a row whose file calls nothing is red', r3gone.violations.some((x) => x.startsWith('rule 3')), JSON.stringify(r3gone.violations))
  say('rule 3: and it says the file calls it nowhere', r3gone.violations.find((x) => x.startsWith('rule 3')).includes('calls it nowhere'))
  const r3missing = judgeOf(withMint({}), cleanLedger)
  say('rule 3: a row naming a file the package does not have is red', r3missing.violations.some((x) => x.includes('no such file')))

  const r4two = judgeOf({ [MINT.file]: MINT_SOURCE + 'db.transaction(cb)\n' }, { sites: {} })
  say('rule 4: a second transaction inside the mint is red', r4two.violations.some((x) => x.startsWith('rule 4')), JSON.stringify(r4two.violations))
  const r4none = judgeOf({ [MINT.file]: 'const a = 1\n' }, { sites: {} })
  say('rule 4: a mint that opens nothing at all is red too', r4none.violations.filter((x) => x.startsWith('rule 4')).length === 2)
  const r4row = judgeOf(cleanModules, {
    sites: {
      'src/a.ts': { transaction: { count: 1, planes: ['central'], why: 'declared' } },
      [MINT.file]: { transaction: { count: 1, planes: ['tenant'], why: 'moving the choke into data' } },
    },
  })
  say('rule 4: a ledger row for the mint is red, because a choke in data moves by editing data', r4row.violations.some((x) => x.startsWith('rule 4') && x.includes('moved by editing data')))

  const r5word = judgeOf(cleanModules, { sites: { 'src/a.ts': { transaction: { count: 1, planes: ['platform'], why: 'x' } } } })
  say('rule 5: a plane outside the closed set is red', r5word.violations.some((x) => x.startsWith('rule 5')), JSON.stringify(r5word.violations))
  const r5seam = judgeOf(cleanModules, { sites: { 'src/a.ts': { transaction: { count: 1, planes: ['seam'], why: 'x' } } } })
  say('rule 5: a seam row outside src/isolation/ is red, which is the half of the word this gate derives', r5seam.violations.some((x) => x.startsWith('rule 5')))
  const r5ok = judgeOf(withMint({ 'src/isolation/d.ts': 'db.connection(n)\n' }), {
    sites: { 'src/isolation/d.ts': { connection: { count: 1, planes: ['seam'], why: 'the driver seam' } } },
  })
  say('rule 5: a seam row inside src/isolation/ is clean', r5ok.violations.length === 0, JSON.stringify(r5ok.violations))
  const r5multi = judgeOf(withMint({ 'src/a.ts': 'db.connection(n)\ndb.connection(m)\n' }), {
    sites: { 'src/a.ts': { connection: { count: 2, planes: ['central', 'tenant'], why: 'two planes in one file' } } },
  })
  say('rule 5: a row may claim a SET of planes, which is what vector_provisioning.ts needs', r5multi.violations.length === 0, JSON.stringify(r5multi.violations))

  // `pubsub`, the word P6 needed, and the two halves of it this gate can derive.
  const r5pub = judgeOf(withMint({ 'src/runtime/redis_seam.ts': 'manager.connection()\n' }), {
    sites: { 'src/runtime/redis_seam.ts': { connection: { count: 1, planes: ['pubsub'], why: "the companion bus's pub/sub mint" } } },
  })
  say('rule 5: a pubsub row on a .connection( call outside any transaction is clean', r5pub.violations.length === 0, JSON.stringify(r5pub.violations))
  const r5pubTx = judgeOf(withMint({ 'src/a.ts': 'db.transaction(cb)\n' }), {
    sites: { 'src/a.ts': { transaction: { count: 1, planes: ['pubsub'], why: 'x' } } },
  })
  say('rule 5: a pubsub row on a .transaction( call is red, because a transaction is SQL by definition', r5pubTx.violations.some((x) => x.startsWith('rule 5') && x.includes('SQL by definition')), JSON.stringify(r5pubTx.violations))
  const r5pubMixed = judgeOf(withMint({ 'src/a.ts': 'db.connection(n)\ndb.transaction(cb)\n' }), {
    sites: {
      'src/a.ts': {
        connection: { count: 1, planes: ['pubsub'], why: 'claims to reach no SQL plane' },
        transaction: { count: 1, planes: ['central'], why: 'and opens a transaction one line down' },
      },
    },
  })
  say('rule 5: a pubsub row in a module that ALSO opens a transaction is red, which is the half that stops the word being a free label', r5pubMixed.violations.some((x) => x.startsWith('rule 5') && x.includes('opens a')), JSON.stringify(r5pubMixed.violations))

  const r6why = judgeOf(cleanModules, { sites: { 'src/a.ts': { transaction: { count: 1, planes: ['central'], why: '  ' } } } })
  say('rule 6: a blank reason is red', r6why.violations.some((x) => x.startsWith('rule 6')), JSON.stringify(r6why.violations))
  const r6wave = judgeOf(cleanModules, { sites: { 'src/a.ts': { transaction: { count: 1, planes: ['central'], why: 'x', wave: 'later' } } } })
  say('rule 6: a wave that is not a number is red', r6wave.violations.some((x) => x.startsWith('rule 6')))
  const r6debt = judgeOf(cleanModules, { sites: { 'src/a.ts': { transaction: { count: 1, planes: ['central'], why: 'x', wave: 4 } } } })
  say('rule 6: a wave number is clean and counted as debt', r6debt.violations.length === 0 && r6debt.counts.debt === 1)
  say('rule 6: a row with no wave is not counted as debt', judgeOf(cleanModules, cleanLedger).counts.debt === 0)

  const both = judgeOf(withMint({ 'src/a.ts': 'db.transaction(cb)\ndb.transaction(cb)\n' }), {
    sites: { 'src/a.ts': { transaction: { count: 1, planes: ['platform'], why: 'x' } } },
  })
  say('a row wrong about its count AND its plane reports both', both.violations.length === 2, JSON.stringify(both.violations))

  // ---- The run block, spawned, because the exit codes live there. ----
  const scratch = mkdtempSync(join(tmpdir(), 'rawtx-selftest-'))
  try {
    const real = spawnSelf(['--package', 'packages/sol'])
    say('spawn: the real package is green today', real.code === 0 && real.out.includes("SCP-04's ledger holds"), `${real.code} ${real.out.slice(-400)}`)
    // A FLOOR AND NOT THE EXACT COUNT, and this case is where that was measured. It asserted
    // `40 call site(s)`, the population on the day it was written: SCP-05's first commit added
    // eleven modules and two declared calls, the gate began printing 44, and this case went red at
    // HEAD while `npm run check` stayed green, because the register runs the gates and not their
    // self-tests. An exact count here is a fact about the live tree that every later commit moves,
    // so what it asserts now is the direction that carries signal: the population may GROW, and a
    // site that silently disappears takes the count below the floor and is red. The floor moves only
    // by somebody editing this line.
    const sites = Number(/(\d+) call site\(s\)/.exec(real.out)?.[1] ?? -1)
    say(
      'spawn: and it reports the real population, at or above the floor measured when this case was written',
      sites >= 40,
      `${sites} call site(s): ${real.out.slice(0, 300)}`
    )

    const clean = fixture(scratch, 'clean', { modules: cleanModules, ledger: cleanLedger })
    const nullRun = spawnSelf(['--package', clean])
    say('spawn: the null mutant exits 0', nullRun.code === 0 && nullRun.out.includes("ledger holds"), `${nullRun.code} ${nullRun.out}`)

    const red = fixture(scratch, 'red', { modules: withMint({ 'src/a.ts': 'db.transaction(cb)\n' }), ledger: { sites: {} } })
    const redRun = spawnSelf(['--package', red])
    say('spawn: an undeclared site exits 1', redRun.code === 1, `${redRun.code} ${redRun.out}`)
    say('spawn: and names SCP-04 on the line', redRun.out.includes('SCP-04 rule 1'), redRun.out)

    const noLedger = fixture(scratch, 'no-ledger', { modules: withMint({}), ledger: null })
    const noLedgerRun = spawnSelf(['--package', noLedger])
    say('spawn: a package with a src/ and no ledger REFUSES with exit 2', noLedgerRun.code === 2, `${noLedgerRun.code} ${noLedgerRun.out}`)

    const badLedger = fixture(scratch, 'bad-ledger', { modules: withMint({}), ledger: { sites: { 'src/a.ts': { transaction: { count: 'one' } } } } })
    const badRun = spawnSelf(['--package', badLedger])
    say('spawn: a malformed row refuses with exit 2 rather than being skipped', badRun.code === 2, `${badRun.code} ${badRun.out}`)

    const noSrc = join(scratch, 'no-src')
    mkdirSync(noSrc, { recursive: true })
    const noSrcRun = spawnSelf(['--package', noSrc])
    say('spawn: a directory with no src/ is not judged, and a run that judged nothing exits 1', noSrcRun.code === 1, `${noSrcRun.code} ${noSrcRun.out}`)
    say('spawn: and that refusal says it reports nothing about SCP-04', noSrcRun.out.includes('reports nothing about SCP-04'))

    const missing = spawnSelf(['--package', join(scratch, 'does-not-exist')])
    say('spawn: a --package that does not exist refuses with exit 2', missing.code === 2, `${missing.code} ${missing.out}`)
    say('spawn: and it says the run would otherwise say nothing about it', missing.out.includes('say nothing'), missing.out)
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }

  console.log(`check-no-raw-transaction --self-test: ${cases} case(s), ${failures.length} failure(s)`)
  if (failures.length > 0) {
    for (const f of failures) console.error(`FAIL ${f}`)
    process.exit(1)
  }
}

// Node 24.2.0 is where `import.meta.main` begins to exist. Below it the global is `undefined`, every
// guard in this repository guarded this way is a silent no-op, and finding 1 of
// `WAVE-2-2026-10-31-the-carry.md` is the measurement: 33 of them printed nothing and exited 0.
if (import.meta.main === undefined) {
  console.error(`this script needs Node >= 24.2.0, where import.meta.main exists. This is ${process.version}.`)
  process.exit(2)
}
if (import.meta.main) {
  if (process.argv.includes('--self-test')) selfTest()
  else main(process.argv.slice(2))
}
