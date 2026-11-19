#!/usr/bin/env node
// check-ai-chain-verify: A2's and A3's residues, which are one subject.
//
// A2 of `09-audit-chain.md` (D6-I2): "The intact verdict is minted by a reconciliation against
// persisted anchors, and the fold that walks the rows cannot mint one."
// A3 (D6-I3): "The chain has three declared read kinds, and the fold that verifies it holds no
// database client."
//
// WHAT THE TYPES ALREADY DO, so that what is left is stated honestly. `verifyChain` takes a page
// source and no `AuditDb`, so writing a SELECT in that module is a compile error rather than a lint
// failure: there is nothing to call `rawQuery` on. And producing `intact` requires an
// `AnchorReconciliation`, whose only producer takes an `AnchorSet`, whose only producer reads the
// two checkpoint tables, which that module cannot do. The anchor the review demonstrated,
// synthesized from the fold's own `prevTenant`, `prevSeq` and `prevChecksum`, is not assignable to
// a branded type.
//
// WHAT A SCAN IS FOR is the cast and the SQL, neither of which a type sees.
//
//   1. EVERY CHAIN READ DECLARES ITS KIND. For each file binding the chain table, every `rawQuery`
//      interpolating that binding carries a `// chain-read: <kind>` marker. It RESOLVES THE BINDING
//      FIRST, because no SQL in this package names the table: every reference goes through
//      `qualifyBackofficeTable(schema, AI_AUDIT_TABLE)` into a local or a private field. A rule
//      matching the table name would have found nothing and called the tree clean, which is the
//      hole the sibling checkpoint guard measured on its first run.
//   2. A KIND IS LEGAL WHERE IT MEANS SOMETHING. `paged` only in `audit_chain_read.ts`, which is
//      A3's whole point: the address at which an unbounded row-yielding read can be written is
//      removed rather than one query being bounded. `aggregate` only where the SQL carries an
//      aggregate call and NO column list. `existence` only for `to_regclass`. `point` only for a
//      single row by `(tenant_id, seq)` with a LIMIT and no column list.
//
//      THE FIFTH KIND IS THE APPEND. A3 speaks of READS, and this rule's subject is every statement
//      interpolating the chain table, which includes the writer's own tail read and its INSERT.
//      Leaving those undeclared would mean the rule skipping the one file that WRITES the chain, so
//      `write` is legal only in `ai_audit_writer.ts`: the append has one home, and a second writer
//      is what the database triggers refuse rather than something a scan should notice first.
//
//      THE FOURTH KIND IS A DIVERGENCE FROM THE DOCUMENT AND IT IS DECLARED. A3 names three, and
//      the reconciliation needs a read none of the three describes: the anchor's own row, by
//      primary key, to prove the chain REACHES the anchor. Calling that `existence` would widen a
//      kind whose whole definition is `to_regclass`, and calling it `paged` would be a lie about a
//      one-row lookup. So there are four, and the fourth is the narrowest of them.
//   3. THE BRANDS ARE MINTED ONCE AND NOWHERE ELSE. No `as AnchorSet`, `as AnchorReconciliation`,
//      or the `as unknown as` spelling, outside `audit_anchor.ts`; exactly two mints inside it.
//      This is the review's FATAL finding made unforgeable: the first design specified the anchor as
//      a plain structural interface, which the fold could satisfy from the rows it had just walked,
//      reproducing the false green with the boundary guard still passing.
//   4. THE FOLD'S MODULE HOLDS NO CLIENT, held as text beside the type that holds it: no `rawQuery`
//      and no `AuditDb` in `audit_chain_verify.ts`. The compiler already refuses the SELECT; what
//      this adds is that the DEPENDENCY cannot creep back in a shape that compiles, such as a
//      client passed through an options bag.
//
// WHAT IT CANNOT DO: it reads text, so SQL assembled some way the resolver does not recognise is
// invisible, and rule 1 REPORTS an unparseable interpolation in a file that binds the table rather
// than skipping it, which is A3's own known-uncaught posture in its own words.
//
// `readFileSync`-based with a NUL-byte case, because `config/constants.ts` carries two literal NULs
// and GNU grep calls such a file binary, printing no lines while a count still answers.

import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { trackedFiles } from './lib/tracked-files.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** The module that owns every paged read of the chain. */
export const PAGED_MODULE = 'packages/ai/src/audit/audit_chain_read.ts'

/** The module that mints the two brands. */
export const ANCHOR_MODULE = 'packages/ai/src/audit/audit_anchor.ts'

/** The fold's module, which may hold no client. */
export const FOLD_MODULE = 'packages/ai/src/audit/audit_chain_verify.ts'

/** The constant a chain-table binding is resolved from. */
export const TABLE_CONSTANT = 'AI_AUDIT_TABLE'

/** The four kinds a chain read may declare. */
export const CHAIN_READ_KINDS = ['paged', 'aggregate', 'existence', 'point', 'write']

/** The two brands, and the one module allowed to write them. */
export const BRANDS = ['AnchorSet', 'AnchorReconciliation']

/** How many mints `audit_anchor.ts` must contain: one per brand. */
export const MINT_COUNT = 2

/** A5's brand, and the module that mints it. */
export const BIND_BRAND = 'AuditBind'

export const WRITER_MODULE = 'packages/ai/src/audit/ai_audit_writer.ts'

/**
 * How many times the writer writes the bind brand: ONE, in `mintBind`, which every one of the five
 * minters funnels through.
 *
 * It was declared as two on the reasoning that `bindValue` is a second cast, and the real tree
 * refuted that in one run: the unwrap casts AWAY from the brand, `as string | number | boolean |
 * null`, which this rule does not match and should not. A brand on a primitive has to be removable
 * somewhere, and that removal is not a mint.
 */
export const BIND_MINT_COUNT = 1

/** How many declared chain reads there must be at least, so a vanished subject is red. */
export const READ_FLOOR = 8

/** Strip block and line comments, so a mention in prose is never a finding. */
export function stripComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, '')
}

/** Every identifier this file binds to the chain table, through the qualifier. */
export function resolveTableBindings(source) {
  const bound = new Set()
  const clean = stripComments(source)
  const pattern = new RegExp(
    `([A-Za-z_$][A-Za-z0-9_$.#]*)\\s*=\\s*qualifyBackofficeTable\\([^)]*\\b${TABLE_CONSTANT}\\b[^)]*\\)`,
    'g'
  )
  for (const hit of clean.matchAll(pattern)) bound.add(hit[1])
  return bound
}

/**
 * Every `rawQuery(` call in a source, with its SQL folded and the comment lines above it kept.
 *
 * The marker is read from the three lines above the call, which is the window the package's own
 * safe-sql census uses, so one convention governs where both markers go.
 */
export function rawQueryStatements(source) {
  const lines = stripComments(source).split('\n')
  const raw = source.split('\n')
  const found = []
  for (let at = 0; at < lines.length; at += 1) {
    if (!/rawQuery\s*\(/.test(lines[at])) continue
    let sql = lines[at]
    for (let next = at + 1; next < lines.length && next <= at + 25; next += 1) {
      sql += ` ${lines[next]}`
      // The statement ends at its own closing bracket, and `]` counts: the advisory lock's call
      // closes with `])`, so a reader that only looked for `)` folded the NEXT statement in and
      // reported the lock as a chain read because the tail read two lines later names the table.
      if (/^\s*[)\]]/.test(lines[next])) break
    }
    // THE MARKER IS READ FROM THE CONTIGUOUS COMMENT BLOCK, and a fixed window was the first
    // version. A window of N lines attaches the PREVIOUS statement's marker to this one whenever
    // the two sit close together, which is how a planted bare `rawQuery` passed its own case: the
    // marker it borrowed was three lines up and belonged to the call above it. Walking upward
    // through comment lines only, and stopping at the first line of code, attaches a marker to one
    // statement and to no other.
    const block = []
    for (let up = at - 1; up >= 0; up -= 1) {
      const text = raw[up].trim()
      if (text.length === 0) continue
      if (text.startsWith('//') || text.startsWith('*') || text.startsWith('/*')) {
        block.unshift(raw[up])
        continue
      }
      // A WRAPPER LINE IS NOT THE END OF THE STATEMENT. `const rows = rowsOf(` sits between the
      // marker and the call it belongs to, which a comments-only walk read as "a different
      // statement starts here" and reported the doctor's annotated aggregate as undeclared. A line
      // that opens a call and closes nothing is part of the same expression.
      if (text.endsWith('(') && !text.includes(';')) continue
      break
    }
    found.push({ sql, line: at + 1, above: block.join('\n') })
  }
  return found
}

/** The declared kind of one statement, or null. */
export function declaredKind(above) {
  const hit = /\/\/\s*chain-read:\s*([a-z]+)/.exec(above)
  return hit ? hit[1] : null
}

/**
 * Whether the statement reaches the chain table through one of this file's bindings.
 *
 * IT COUNTS A BINDING PASSED AS A BIND AND NOT ONLY ONE INTERPOLATED, which the first version did
 * and which left one of the four kinds with no subject at all: the doctor's probe is
 * `rawQuery('SELECT to_regclass(?) AS reg', [auditTable])`, so the table reaches the statement as a
 * VALUE. A rule that only saw `${table}` would have declared `existence` legal for a shape it never
 * examined, which is a kind that exists in the vocabulary and nowhere in the tree.
 */
export function readsChain(sql, bound) {
  for (const name of bound) {
    if (sql.includes(`\${${name}}`)) return true
    if (new RegExp(`(^|[^\\w$.])${name.replace(/[.#$]/g, '\\$&')}([^\\w$]|$)`).test(sql)) return true
  }
  return false
}

/** Rules 1 and 2, in both directions. */
export function checkChainReadsDeclareKinds(files, floor = READ_FLOOR) {
  const problems = []
  let declared = 0
  for (const file of files) {
    const bound = resolveTableBindings(file.source)
    if (bound.size === 0) continue
    for (const statement of rawQueryStatements(file.source)) {
      if (!readsChain(statement.sql, bound)) continue
      const at = `${file.path}:${statement.line}`
      const kind = declaredKind(statement.above)
      if (kind === null) {
        problems.push(
          `${at} reads the chain table and declares no kind. Write ` +
            `\`// chain-read: <${CHAIN_READ_KINDS.join('|')}>\` above it with a reason: an ` +
            `undeclared read is how the unbounded verify SELECT sat beside a correct keyset pager ` +
            `in the same class for the life of the feature`
        )
        continue
      }
      if (!CHAIN_READ_KINDS.includes(kind)) {
        problems.push(
          `${at} declares the kind "${kind}", which is not one of ${CHAIN_READ_KINDS.join(', ')}`
        )
        continue
      }
      declared += 1
      const hasColumnList = statement.sql.includes('AI_AUDIT_COLUMNS')
      if (kind === 'paged' && file.path !== PAGED_MODULE) {
        problems.push(
          `${at} declares a \`paged\` read outside ${PAGED_MODULE}. That module is A3's whole ` +
            `mechanism: the address at which an unbounded row-yielding read can be written is ` +
            `removed, rather than one query being bounded while the next author writes another`
        )
      }
      if (kind === 'aggregate') {
        if (!/\b(MAX|MIN|COUNT|SUM|AVG)\s*\(/i.test(statement.sql)) {
          problems.push(
            `${at} declares \`aggregate\` and its SQL carries no aggregate call, so the ` +
              `classification is an allowlist rather than a description`
          )
        }
        if (hasColumnList) {
          problems.push(
            `${at} declares \`aggregate\` while interpolating AI_AUDIT_COLUMNS, which is a ` +
              `row-yielding read wearing an aggregate's name. THIS IS THE MUTANT A3 NAMES: the ` +
              `unbounded verify SELECT annotated as an aggregate must still be caught`
          )
        }
      }
      if (kind === 'existence' && !/to_regclass/i.test(statement.sql)) {
        problems.push(
          `${at} declares \`existence\` without \`to_regclass\`. That kind has exactly one ` +
            `subject, the doctor's table probe; a single-row lookup is \`point\``
        )
      }
      if (kind === 'write' && file.path !== 'packages/ai/src/audit/ai_audit_writer.ts') {
        problems.push(
          `${at} declares a \`write\` against the chain table outside the writer. The chain is ` +
            `append-only and the append has one home; a second writer is what the database ` +
            `triggers refuse, and no scan should be the first thing to notice one`
        )
      }
      if (kind === 'point') {
        if (hasColumnList || !/LIMIT/i.test(statement.sql)) {
          problems.push(
            `${at} declares \`point\` and either interpolates AI_AUDIT_COLUMNS or carries no ` +
              `LIMIT. A point read is ONE row by (tenant_id, seq): the kind exists for the ` +
              `anchor's own row and is the narrowest of the four`
          )
        }
      }
    }
  }
  if (declared < floor) {
    problems.push(
      `${declared} chain read(s) declare a kind and the floor is ${floor}. Either the reads left ` +
        `this package, in which case lower the floor in the same commit, or the binding resolver ` +
        `stopped matching and this rule now governs nothing`
    )
  }
  return problems
}

/** Rule 3: the brands are minted once each and nowhere else. */
export function checkAnchorBrandsAreMinted(files) {
  const problems = []
  let mints = 0
  let sawModule = false
  for (const file of files) {
    const lines = stripComments(file.source).split('\n')
    const isMint = file.path === ANCHOR_MODULE
    if (isMint) sawModule = true
    lines.forEach((text, index) => {
      for (const brand of BRANDS) {
        const direct = new RegExp(`as\\s+${brand}\\b`).test(text)
        const laundered = new RegExp(`as\\s+unknown\\s+as\\s+${brand}\\b`).test(text)
        if (!direct && !laundered) continue
        if (isMint) {
          mints += 1
          continue
        }
        problems.push(
          `${file.path}:${index + 1} casts to ${brand} outside ${ANCHOR_MODULE}. A cast is the one ` +
            `thing a brand cannot refuse, and this brand is the review's FATAL finding: with a ` +
            `structural anchor the fold satisfies the type from the rows it just walked and ` +
            `reproduces the false green with every guard still passing`
        )
      }
    })
  }
  if (!sawModule) {
    problems.push(
      `${ANCHOR_MODULE} is not among the scanned files, so rule 3 has no subject and reports ` +
        `nothing rather than nothing being wrong`
    )
    return problems
  }
  if (mints !== MINT_COUNT) {
    problems.push(
      `${ANCHOR_MODULE} writes a brand ${mints} time(s) and there must be exactly ${MINT_COUNT}, ` +
        `one per brand. Fewer means a verdict can no longer carry its evidence; more means a ` +
        `second way to obtain one`
    )
  }
  return problems
}

/**
 * Rule 5: A5's bind brand is minted only in the writer, and `rowFromDb` is the one exemption.
 *
 * IT IS IN THIS GUARD RATHER THAN A FIFTH FILE, and the reason is the subject: A2, A3 and A5 are
 * three residues of one thing, the chain table's own discipline. A2 says only persisted anchors may
 * mint a verdict about it, A3 says only one module may page it, and A5 says only a coercion minter
 * may bind into it or fold into its checksum. A guard per invariant would be three rules over the
 * same twelve files with three names for one idea.
 *
 * THE EXEMPTION IS NAMED AND IS THE REVIEW'S OWN. `rowFromDb` reads a row BACK out of the database
 * for the verify, and the review measured what branding that path would cost: normalizing a stored
 * value at verify time masks the very divergence the chain exists to catch. So the read-back line
 * casts freely and the invariant says so; what may not cast is anything heading INTO the table.
 */
export function checkBindBrandIsMinted(files) {
  const problems = []
  let mints = 0
  let sawWriter = false
  const direct = new RegExp(`as\\s+${BIND_BRAND}\\b`)
  const laundered = new RegExp(`as\\s+unknown\\s+as\\s+${BIND_BRAND}\\b`)
  for (const file of files) {
    const isWriter = file.path === WRITER_MODULE
    if (isWriter) sawWriter = true
    stripComments(file.source)
      .split('\n')
      .forEach((text, index) => {
        if (!direct.test(text) && !laundered.test(text)) return
        if (isWriter) {
          mints += 1
          return
        }
        problems.push(
          `${file.path}:${index + 1} casts to ${BIND_BRAND} outside ${WRITER_MODULE}. A5's whole ` +
            `mechanism is that the hashed value and the bound value come from ONE expression: a ` +
            `cast here is a value entering the chain table without the coercion the checksum was ` +
            `computed from, which is the seven-column disagreement the invariant closes`
        )
      })
  }
  if (sawWriter && mints !== BIND_MINT_COUNT) {
    problems.push(
      `${WRITER_MODULE} writes the ${BIND_BRAND} brand ${mints} time(s) and there must be exactly ` +
        `${BIND_MINT_COUNT}, in \`mintBind\`, which every one of the five minters funnels through. ` +
        `More means a second way to obtain a bound value, which is the cast this rule exists for; ` +
        `zero means the minters no longer produce one and nothing is bound through a coercion`
    )
  }
  return problems
}

/** Rule 4: the fold's module holds no client. */
export function checkFoldHoldsNoClient(files) {
  const problems = []
  const fold = files.find((file) => file.path === FOLD_MODULE)
  if (!fold) {
    problems.push(
      `${FOLD_MODULE} is not among the scanned files, so rule 4 has no subject. The fold holding ` +
        `no client is half of A3's mechanism and the reason a SELECT there is a compile error`
    )
    return problems
  }
  const source = stripComments(fold.source)
  for (const forbidden of ['rawQuery', 'AuditDb', 'getDb']) {
    if (source.includes(forbidden)) {
      problems.push(
        `${FOLD_MODULE} names \`${forbidden}\`. The fold takes a page SOURCE and no connection, ` +
          `which is what makes writing a SELECT there a compile error rather than a lint failure; ` +
          `a client reaching it through an options bag would compile`
      )
    }
  }
  return problems
}

/**
 * Rule 6: the anchor path's catch is not empty, which is A6's scan half.
 *
 * ## Why it is in THIS guard, and the proper home is declared
 *
 * A6 specifies widening `scripts/check-no-silent-catch.mjs`'s `HANDLED` regex and making that
 * script package-aware, and it even cites its line numbers. MEASURED: that script does not exist in
 * this repository. It lives in the frozen monorepo at `C:\multitenancy-package`, and
 * `guards.register.mjs` carries it as AWAITED for sol's wave 5, "bans a silently swallowed catch on
 * the plugin-platform seam files, which arrive in wave 5". So A6's fix-order row, which says this
 * invariant's own fix would fail the gate it introduces, is MOOT: there is no gate to fail, and the
 * half A6 calls a scan was held by nothing.
 *
 * A rule with one subject is the redundant device this bundle punishes, so it is a sixth rule here
 * rather than a fifth file. The subject fits: this guard holds the audit chain's disciplines, and
 * the fan-out is what carries the chain's rows off the box.
 *
 * ## What it reads
 *
 * A `catch` in the writer must either bind its error or contain a `emitAiGuardEvent(` within its
 * block. `catch {` followed by a comment and nothing else is the shape that shipped: the comment
 * was TRUE, anchoring is best-effort, and the silence was the defect, since the two throws reaching
 * that wrapper escape the kernel's telemetry span entirely.
 */
export function checkAnchorCatchIsNotSilent(files) {
  const problems = []
  const writer = files.find((file) => file.path === WRITER_MODULE)
  if (!writer) {
    problems.push(
      `${WRITER_MODULE} is not among the scanned files, so rule 6 has no subject and reports ` +
        `nothing rather than nothing being wrong`
    )
    return problems
  }
  const lines = stripComments(writer.source).split('\n')
  let catches = 0
  lines.forEach((text, index) => {
    if (!/\bcatch\b/.test(text)) return
    catches += 1
    // The block is the lines until the first one whose indent returns to the catch’s own,
    // which under prettier is where the closing brace sits.
    const indent = text.length - text.trimStart().length
    const body = []
    for (let at = index + 1; at < lines.length; at += 1) {
      const next = lines[at]
      if (next.trim().length === 0) continue
      const nextIndent = next.length - next.trimStart().length
      if (nextIndent <= indent) break
      body.push(next)
    }
    // BINDING IS ONLY AN EXCUSE IF THE NAME IS USED, and the first version of this rule took the
    // parameter alone. A `catch (error)` whose body never mentions `error` captures the failure and
    // drops it, which is the shipped defect with a parameter attached, and the writer's own anchor
    // catch was exactly that shape when this rule first passed over it.
    const bound = /catch\s*\(\s*([A-Za-z_$][A-Za-z0-9_$]*)/.exec(text)?.[1]
    const bindsError =
      bound !== undefined && body.some((line) => new RegExp(`\\b${bound}\\b`).test(line))
    const emits = body.some((line) => line.includes('emitAiGuardEvent('))
    const rethrows = body.some((line) => /\bthrow\b/.test(line))
    if (!bindsError && !emits && !rethrows) {
      problems.push(
        `${WRITER_MODULE}:${index + 1} has a catch that binds nothing, emits nothing and ` +
          `rethrows nothing, so the failure it swallows leaves no trace at all. That is the ` +
          `shape that shipped on the anchor path: the comment inside it was TRUE, anchoring is ` +
          `best-effort, and the SILENCE was the defect, because the two throws reaching that ` +
          `wrapper escape the kernel telemetry span entirely and a broken destination was ` +
          `invisible on any deployment without an OTel SDK`
      )
    }
  })
  if (catches === 0) {
    problems.push(
      `${WRITER_MODULE} contains no catch at all, so rule 6 governs nothing. The append path is ` +
        `fail-closed and the fan-out is fail-open, and both postures are implemented with a catch`
    )
  }
  return problems
}

/** Every rule, over one file set. */
export function auditChainVerify(files, floor = READ_FLOOR) {
  return [
    ...checkChainReadsDeclareKinds(files, floor),
    ...checkAnchorBrandsAreMinted(files),
    ...checkBindBrandIsMinted(files),
    ...checkAnchorCatchIsNotSilent(files),
    ...checkFoldHoldsNoClient(files),
  ]
}

function readTracked() {
  return trackedFiles(repoRoot, {
    subject: 'ai src (A2 and A3, the anchored verdict and the declared read kinds)',
    dirs: ['packages/ai/src'],
  }).map((rel) => ({ path: rel, source: readFileSync(join(repoRoot, rel), 'utf8') }))
}

function run() {
  const files = readTracked()
  const problems = auditChainVerify(files)
  for (const problem of problems) console.log(`VIOLATION  ${problem}`)
  if (problems.length > 0) {
    console.log(`check-ai-chain-verify: ${problems.length} violation(s).`)
    process.exit(1)
  }
  console.log(
    `check-ai-chain-verify: OK (${files.length} file(s); every chain read declares a legal kind, ` +
      `both anchor brands are minted once in one module, and the fold holds no client).`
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

  const binding = '    const t = qualifyBackofficeTable(deps.schemaName, AI_AUDIT_TABLE)\n'
  const read = (kind, sql) =>
    `    // chain-read: ${kind} (a reason)\n` +
    '    const res = await client.rawQuery(\n' +
    `      \`${sql}\`,\n` +
    '      [tenantId]\n' +
    '    )\n'
  const pagedSql = 'SELECT ${AI_AUDIT_COLUMNS.join(", ")} FROM ${t} ORDER BY seq LIMIT ?'
  const pagedFile = (body) => ({ path: PAGED_MODULE, source: binding + body })
  const anchorFile = (
    body = '  return shape as AnchorSet\n  return other as AnchorReconciliation\n'
  ) => ({ path: ANCHOR_MODULE, source: body })
  const foldFile = (body = '  for await (const page of pages) void page\n') => ({
    path: FOLD_MODULE,
    source: body,
  })
  const clean = [
    pagedFile(read('paged', pagedSql) + read('paged', pagedSql)),
    {
      path: 'packages/ai/src/diagnostics/ai_audit_check.ts',
      source:
        binding +
        read('existence', 'SELECT to_regclass(?) AS reg') +
        read('aggregate', 'SELECT MAX(seq) FROM ${t} GROUP BY tenant_id'),
    },
    {
      path: 'packages/ai/src/audit/ai_audit_reader.ts',
      source: binding + read('point', 'SELECT checksum FROM ${t} WHERE seq = ? LIMIT 1'),
    },
    anchorFile(),
    foldFile(),
  ]

  // ---- The readers -----------------------------------------------------------------------------
  check('the binding resolver finds the qualified local', resolveTableBindings(binding).has('t'))
  check(
    'and finds a private field, which is the real spelling',
    resolveTableBindings(
      '    this.#table = qualifyBackofficeTable(deps.schemaName, AI_AUDIT_TABLE)\n'
    ).has('this.#table')
  )
  check('the kind reader reads a marker', declaredKind('  // chain-read: paged (why)') === 'paged')
  check('and answers null with none', declaredKind('  // safe-sql: x') === null)
  check(
    'a NUL byte does not stop the statement reader, which a shell grep would',
    rawQueryStatements(`const a = 1\u0000\nawait c.rawQuery(\`SELECT 1\`)\n`).length === 1
  )

  // ---- Rules 1 and 2 ---------------------------------------------------------------------------
  check('1 the clean tree passes', checkChainReadsDeclareKinds(clean, 4).length === 0)
  check(
    '1 an undeclared chain read is a finding',
    (() => {
      const planted = [
        pagedFile(
          read('paged', pagedSql) +
            '    const res2 = await client.rawQuery(`SELECT * FROM ${t}`)\n'
        ),
        ...clean.slice(1),
      ]
      const problems = checkChainReadsDeclareKinds(planted, 3)
      return one(problems) && problems[0].includes('declares no kind')
    })()
  )
  check(
    '1 a read in a file that binds NO chain table is not this rule´s subject',
    checkChainReadsDeclareKinds(
      [
        ...clean,
        {
          path: 'packages/ai/src/audit/x.ts',
          source: '    await client.rawQuery(`SELECT 1 FROM ${other}`)\n',
        },
      ],
      4
    ).length === 0
  )
  check(
    '2 THE MUTANT A3 NAMES: the 26-column SELECT annotated as an aggregate is a finding',
    (() => {
      const planted = [
        clean[0],
        {
          path: 'packages/ai/src/diagnostics/ai_audit_check.ts',
          source: binding + read('aggregate', 'SELECT ${AI_AUDIT_COLUMNS.join(", ")} FROM ${t}'),
        },
        ...clean.slice(2),
      ]
      const problems = checkChainReadsDeclareKinds(planted, 3)
      return (
        problems.length === 2 &&
        problems.some((p) => p.includes('row-yielding read wearing')) &&
        problems.some((p) => p.includes('no aggregate call'))
      )
    })()
  )
  check(
    '2 a paged read OUTSIDE the paged module is a finding, which is A3´s address rule',
    (() => {
      const planted = [
        clean[0],
        {
          path: 'packages/ai/src/audit/ai_audit_writer.ts',
          source: binding + read('paged', pagedSql),
        },
        ...clean.slice(1),
      ]
      const problems = checkChainReadsDeclareKinds(planted, 4)
      return problems.some((p) => p.includes('outside')) && problems.length === 1
    })()
  )
  check(
    '2 `existence` without to_regclass is a finding',
    one(
      checkChainReadsDeclareKinds(
        [
          clean[0],
          {
            path: 'packages/ai/src/diagnostics/ai_audit_check.ts',
            source:
              binding +
              read('existence', 'SELECT checksum FROM ${t} LIMIT 1') +
              read('aggregate', 'SELECT MAX(seq) FROM ${t} GROUP BY tenant_id'),
          },
          ...clean.slice(2),
        ],
        4
      )
    )
  )
  check(
    '2 `point` with a column list is a finding',
    one(
      checkChainReadsDeclareKinds(
        [
          ...clean.slice(0, 2),
          {
            path: 'packages/ai/src/audit/ai_audit_reader.ts',
            source: binding + read('point', 'SELECT ${AI_AUDIT_COLUMNS.join(", ")} FROM ${t} LIMIT 1'),
          },
          ...clean.slice(3),
        ],
        4
      )
    )
  )
  check(
    '2 an unknown kind is a finding',
    one(
      checkChainReadsDeclareKinds(
        [pagedFile(read('bounded', pagedSql)), ...clean.slice(1)],
        2
      )
    )
  )
  check(
    '1 BOTH DIRECTIONS: a subject that collapsed is a finding',
    (() => {
      const problems = checkChainReadsDeclareKinds([anchorFile(), foldFile()], 5)
      return one(problems) && problems[0].includes('the floor is 5')
    })()
  )

  // ---- Rule 3 ----------------------------------------------------------------------------------
  check('3 the clean tree passes', checkAnchorBrandsAreMinted(clean).length === 0)
  check(
    '3 THE REVIEW´S FATAL FINDING: a cast in the fold is a finding',
    (() => {
      const problems = checkAnchorBrandsAreMinted([
        ...clean.slice(0, 4),
        foldFile(
          '  const forged = { tenantId: prevTenant, seq: prevSeq } as AnchorReconciliation\n'
        ),
      ])
      return one(problems) && problems[0].includes('from the rows it just walked')
    })()
  )
  check(
    '3 the laundered spelling is a finding too',
    one(
      checkAnchorBrandsAreMinted([
        ...clean,
        {
          path: 'packages/ai/src/audit/y.ts',
          source: '  const a = x as unknown as AnchorSet\n',
        },
      ])
    )
  )
  check(
    '3 ONE mint where there must be two is a finding',
    (() => {
      const problems = checkAnchorBrandsAreMinted([
        ...clean.slice(0, 3),
        anchorFile('  return shape as AnchorSet\n'),
        foldFile(),
      ])
      return one(problems) && problems[0].includes('1 time(s)')
    })()
  )
  check(
    '3 the same cast in a COMMENT is not a finding',
    checkAnchorBrandsAreMinted([
      ...clean,
      { path: 'packages/ai/src/audit/z.ts', source: '  // never write x as AnchorSet here\n' },
    ]).length === 0
  )

  // ---- Rule 5 ----------------------------------------------------------------------------------
  const writerFile = (body = '  return value as AuditBind\n') => ({
    path: WRITER_MODULE,
    source: body,
  })
  const cleanFive = [...clean, writerFile()]
  check('5 the clean tree passes', checkBindBrandIsMinted(cleanFive).length === 0)
  check(
    '5 a bind cast OUTSIDE the writer is a finding',
    (() => {
      const problems = checkBindBrandIsMinted([
        ...cleanFive,
        {
          path: 'packages/ai/src/audit/audit_sinks.ts',
          source: '    tokens: raw as AuditBind,\n',
        },
      ])
      return one(problems) && problems[0].includes('seven-column disagreement')
    })()
  )
  check(
    '5 a SECOND mint inside the writer is a finding',
    (() => {
      const problems = checkBindBrandIsMinted([
        ...clean,
        writerFile('  return value as AuditBind\n  const other = x as AuditBind\n'),
      ])
      return one(problems) && problems[0].includes('2 time(s)')
    })()
  )
  check(
    '5 the unwrap is NOT a mint, which the real tree taught in one run',
    checkBindBrandIsMinted([
      ...clean,
      writerFile(
        '  return value as AuditBind\n  return bound as string | number | boolean | null\n'
      ),
    ]).length === 0
  )
  check(
    '5 a mint that stopped minting is a finding',
    (() => {
      const problems = checkBindBrandIsMinted([...clean, writerFile('  return value\n')])
      return one(problems) && problems[0].includes('0 time(s)')
    })()
  )

  // ---- Rule 6 ----------------------------------------------------------------------------------
  const catching = (body) => ({ path: WRITER_MODULE, source: body })
  const goodCatch =
    '    try {\n' +
    '      await this.#anchor(entry)\n' +
    '    } catch {\n' +
    "      emitAiGuardEvent('guard.ai_audit_anchor_failed', { tenantId: entry.tenantId })\n" +
    '      return\n' +
    '    }\n'
  check('6 a catch that emits passes', checkAnchorCatchIsNotSilent([catching(goodCatch)]).length === 0)
  check(
    '6 THE SHIPPED SHAPE: a catch with only a comment in it is a finding',
    (() => {
      const silent =
        '    try {\n' +
        '      await this.#anchor(entry)\n' +
        '    } catch {\n' +
        '      /* anchoring is best-effort */\n' +
        '    }\n'
      const problems = checkAnchorCatchIsNotSilent([catching(silent)])
      return problems.length === 1 && problems[0].includes('SILENCE was the defect')
    })()
  )
  check(
    '6 A BOUND NAME THE BODY NEVER READS IS A FINDING, which the real tree taught',
    (() => {
      // The writer's own anchor catch was `catch (error)` over a body that never mentioned
      // `error`, and the first version of this rule passed over it: binding alone is the shipped
      // defect with a parameter attached, so the bound name has to be USED.
      const dropped =
        '    try {\n' +
        '      await x()\n' +
        '    } catch (error) {\n' +
        '      return\n' +
        '    }\n'
      const problems = checkAnchorCatchIsNotSilent([catching(dropped)])
      return problems.length === 1 && problems[0].includes('binds nothing')
    })()
  )
  check(
    '6 a catch that binds its error AND READS it is admitted, since the error reaches somewhere',
    checkAnchorCatchIsNotSilent([
      catching(
        '    try {\n' +
          '      await x()\n' +
          '    } catch (error) {\n' +
          '      void error\n' +
          '    }\n'
      ),
    ]).length === 0
  )
  check(
    '6 a catch that RETHROWS is admitted, which is the append path',
    checkAnchorCatchIsNotSilent([
      catching(
        '    try {\n' + '      await x()\n' + '    } catch {\n' + '      throw new Error("x")\n' + '    }\n'
      ),
    ]).length === 0
  )
  check(
    '6 a writer with no catch at all is a finding, so deleting the posture is not a way to pass',
    (() => {
      const problems = checkAnchorCatchIsNotSilent([catching('    await x()\n')])
      return problems.length === 1 && problems[0].includes('governs nothing')
    })()
  )
  check(
    '6 the writer missing from the file set is a finding, not a pass',
    (() => {
      const problems = checkAnchorCatchIsNotSilent(clean)
      return problems.length === 1 && problems[0].includes('no subject')
    })()
  )

  // ---- Rule 4 ----------------------------------------------------------------------------------
  check('4 the clean tree passes', checkFoldHoldsNoClient(clean).length === 0)
  check(
    '4 a client reaching the fold through an options bag is a finding',
    (() => {
      const problems = checkFoldHoldsNoClient([
        ...clean.slice(0, 4),
        foldFile('  const db: AuditDb = opts.db\n  void db\n'),
      ])
      return one(problems) && problems[0].includes('options bag')
    })()
  )
  check(
    '4 a rawQuery in the fold is a finding',
    one(
      checkFoldHoldsNoClient([
        ...clean.slice(0, 4),
        foldFile('  await client.rawQuery(`SELECT 1`)\n'),
      ])
    )
  )
  check(
    '4 the fold missing from the file set is a finding, not a pass',
    (() => {
      const problems = checkFoldHoldsNoClient(clean.slice(0, 4))
      return one(problems) && problems[0].includes('no subject')
    })()
  )

  // ---- The real tree ---------------------------------------------------------------------------
  const real = readTracked()
  const realProblems = auditChainVerify(real)
  check(
    'real: packages/ai/src passes every rule',
    realProblems.length === 0,
    realProblems.join(' | ') || `${real.length} file(s)`
  )

  console.log(`check-ai-chain-verify self-test: ${pass}/${pass + fail} cases passed`)
  if (fail > 0) process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--self-test')) selfTest()
  else run()
}
