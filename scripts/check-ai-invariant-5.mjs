#!/usr/bin/env node
// check-ai-invariant-5: the I5 structural guard for the AI satellite's audit.
//
// I5 (packages/ai/ARCHITECTURE.md): "Every prompt, response, embedding op, and
// cost event is append-only audited with attribution." The dedicated AI audit
// table must replicate the kernel's full DB-trigger set (BEFORE UPDATE/DELETE/
// TRUNCATE, RAISE EXCEPTION regardless of role) and store ONLY non-PII metadata
// (counts, ids, model, one-way hashes) so GDPR erasure never has to chase content
// into the immutable log (#14, G1).
//
// This scans two surfaces:
//   1. the backoffice migration stubs for `ai_audit_logs` -- the create stub for
//      the four triggers, and the create FOLDED WITH every later alter for a
//      column set that is EXACTLY the reviewed non-PII allowlist (a new column is
//      a reviewed edit);
//   2. the audit sinks (audit_sinks.ts) for object keys built from a PII stem.
//
// Three rules keep it from going quiet, and all three are here because it did.
//
// It named `stubs/migrations/create_ai_audit_logs_table.stub`; the file was
// renamed `0001_create_...` when the ordinals came in, `existsSync` went false, an
// `if (stub)` skipped the whole stub half, and the run still printed
// "OK (1 AI audit file(s), triggers replicated + columns non-PII)" -- a success
// line asserting exactly the two things it had stopped checking. Its unit spec was
// green throughout, because the spec drives the pure auditor with a synthetic stub
// and never asked whether the runner could still find the real one. In that window
// seven columns reached the table without the reviewed edit, and both alter stubs
// assert "invariant I5 holds" in comments nobody was checking.
//
// So: TARGETS ARE DISCOVERED, not named, and an empty target set is a violation
// rather than a skip. CLASSIFICATION READS THE DDL TARGET, not a substring of the
// file, because a comment that merely quotes the table name used to register as a
// second create stub and fail the whole 63-guard gate. And COLUMN PARSING IS
// FAIL-CLOSED: an unrecognised builder call counts as a column that needs review,
// because the alternative -- the previous `[a-z_]+` capture, which silently
// dropped any name containing a digit -- let `table.text('raw_prompt_v2')` through
// with the guard green, which is precisely the failure this guard exists to catch.
//
// Pure auditors exported for focused unit tests; the runner reads the real files.

import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

const STUBS_DIR = 'packages/ai/stubs/migrations'
const SINKS_PATH = 'packages/ai/src/audit/audit_sinks.ts'
const AUDIT_TABLE = 'ai_audit_logs'

/**
 * The fixed non-PII column allowlist for `backoffice.ai_audit_logs`: the shape a
 * row has after the create stub and every alter that has shipped since. Adding a
 * column here is the reviewed decision the guard forces.
 *
 * The first twenty are the original create: identity and hash-chain columns, the
 * frozen attribution set (`principal_hash` and `source_hash` are one-way digests,
 * never the raw identifier or document key), five counters and two timestamps.
 *
 * The last seven arrived by alter and are reviewed here for the first time, which
 * is the debt the blind window left behind. Each is non-PII by construction:
 * `fields_version` is a schema-version integer; `model_version` is what the vendor
 * said it ran; `latency_ms` is a duration; the two `*_cost_micros` are integer
 * money; `policy_digest` is a digest over canonicalized obligations; and
 * `derivation` is the derivation trace, which is bounded and value-free by
 * construction (every path in it comes from the host's own schema and every name
 * from the host's own config -- see `gateway/derivation_trace.ts`, whose own spec
 * fails the build if a value-carrying property is ever added to it).
 *
 * `hash_version` is A7's and is reviewed here as a schema-version integer in the same class as
 * `fields_version`: it is a small number naming WHICH derivation produced `principal_hash`, so it
 * carries nothing about the person it attributes and is the one thing that keeps two digests of
 * one person from reading as two people. The column it describes is already on this list and
 * already a one-way digest; recording the derivation beside it does not widen what the row
 * discloses, and the row it is absent from is one whose attribution nobody can interpret after a
 * key rotation.
 */
export const ALLOWED_COLUMNS = [
  'id',
  'tenant_id',
  'seq',
  'checksum',
  'prev_checksum',
  'op',
  'outcome',
  'reason',
  'principal_hash',
  'source_hash',
  'provider',
  'model',
  'tokens',
  'fragments',
  'embeddings_count',
  'dimension',
  'match_count',
  'idempotent_replay',
  'occurred_at',
  'created_at',
  'fields_version',
  'model_version',
  'latency_ms',
  'estimated_cost_micros',
  'actual_cost_micros',
  'policy_digest',
  'derivation',
  'hash_version',
]

// PII stems that must never appear as a persisted column or as a mapped object
// key. `principal` and `source` are allowed ONLY in `*_hash` form (a one-way
// digest), which the column allowlist already encodes.
//
// HONEST BOUND: this is a per-line scan for the `stem:` object-key form. It does
// NOT see a quoted key (`'prompt':`), a computed key (`[COL]:`), a shorthand
// property, or a spread. It is a tripwire over the one shape a sink is written in
// today, not a proof about every shape one could be written in. The proof that a
// value cannot reach a row is structural and lives elsewhere: the audit event
// types are frozen and carry no value-shaped field, and the derivation trace has
// its own value-free spec.
const PII_KEY = /\b(prompt|response|content|message|query|text|input|body|email|ip_address)\s*:/i

const REQUIRED_TRIGGERS = [
  {
    label: 'the no_mutate function',
    re: /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+backoffice\.ai_audit_logs_no_mutate/i,
  },
  { label: 'a BEFORE UPDATE trigger', re: /BEFORE\s+UPDATE\s+ON\s+backoffice\.ai_audit_logs/i },
  { label: 'a BEFORE DELETE trigger', re: /BEFORE\s+DELETE\s+ON\s+backoffice\.ai_audit_logs/i },
  {
    label: 'a statement-level BEFORE TRUNCATE trigger',
    re: /BEFORE\s+TRUNCATE\s+ON\s+backoffice\.ai_audit_logs[\s\S]*?FOR\s+EACH\s+STATEMENT/i,
  },
]

/**
 * Builder calls that take a string first argument and are NOT a column
 * declaration. Everything else that matches `table.<name>('<string>'` IS treated
 * as one.
 *
 * The default is deliberately the fail-closed direction. An allowlist of column
 * methods goes quiet the day Lucid grows one; this way an unrecognised call shows
 * up as a column nobody reviewed, which is a loud, cheap, correctable failure.
 * Index and constraint builders take an ARRAY first, so they never match at all.
 */
const DROP_COLUMN = new Set(['dropColumn', 'dropColumns'])
const RENAME_COLUMN = 'renameColumn'
const NOT_A_COLUMN = new Set([
  'dropIndex',
  'dropUnique',
  'dropForeign',
  'dropPrimary',
  'comment',
  'check',
  'setNullable',
  'dropNullable',
  'index',
  'unique',
  'primary',
  'foreign',
])

/** Every single-quoted literal in an argument list, in order. */
function quotedArgs(args) {
  return [...args.matchAll(/'([^']*)'/g)].map((m) => m[1])
}

/**
 * The `up()` half of a migration, or the whole source when there is no `up()` to
 * split on (a synthetic fragment in a unit test).
 *
 * Anchored on the method declaration rather than on the phrase, because both
 * shipped alter stubs carry twenty lines of prose above `up()` explaining
 * migration mechanics, and one sentence naming the half would otherwise split the
 * file at a comment and hand back a fragment with no builder calls in it -- an
 * empty column set, reported as no problem at all.
 */
const UP_DECL = /^[ \t]*(?:public\s+|protected\s+|private\s+)?async\s+up\s*\(/m
const DOWN_DECL = /^[ \t]*(?:public\s+|protected\s+|private\s+)?async\s+down\s*\(/m

function upHalf(source) {
  const start = source.search(UP_DECL)
  if (start === -1) return source
  const rest = source.slice(start)
  const end = rest.search(DOWN_DECL)
  return end === -1 ? rest : rest.slice(0, end)
}

/**
 * The ordered column mutations a migration's `up()` performs.
 *
 * Ordered and folded rather than summed, because a migration is a sequence and not
 * a set: `renameColumn('reason', 'prompt')` used to record the OLD name and never
 * the new one, so a column could be renamed to a PII stem with the guard green,
 * and a `dropColumn` in an `up()` used to count as the column being present.
 */
export function columnOps(source) {
  const ops = []
  const call = /\btable\.([A-Za-z_]\w*)\(([^)]*)/g
  let m
  const up = upHalf(source)
  while ((m = call.exec(up)) !== null) {
    const method = m[1]
    const args = quotedArgs(m[2])
    if (args.length === 0) continue
    if (NOT_A_COLUMN.has(method)) continue
    if (DROP_COLUMN.has(method)) {
      for (const name of args) ops.push({ op: 'drop', name })
      continue
    }
    if (method === RENAME_COLUMN) {
      if (args[0] !== undefined) ops.push({ op: 'drop', name: args[0] })
      if (args[1] !== undefined) ops.push({ op: 'add', name: args[1] })
      continue
    }
    ops.push({ op: 'add', name: args[0] })
  }
  return ops
}

/**
 * Fold an ordered list of files into the column set the table ends up with, and
 * remember which file last declared each column so a failure names the right one.
 */
function foldColumns(files) {
  const present = new Map()
  for (const file of files) {
    for (const op of columnOps(file.source)) {
      if (op.op === 'drop') present.delete(op.name)
      else present.set(op.name, file.path)
    }
  }
  return present
}

/**
 * What this migration does to the audit table, decided from the DDL TARGET.
 *
 * Not from a substring of the file: a sibling stub whose comment merely quoted
 * `'ai_audit_logs'` (0003 already says "unlike ai_audit_logs") used to register as
 * a second create stub and fail the whole `npm run check` on a correct tree,
 * naming a stub that creates something else entirely.
 */
export function classify(source) {
  const declared = /(?:protected|public|private)?\s*tableName\s*=\s*'([a-z0-9_]+)'/.exec(source)?.[1]
  const targets = (verb) => {
    const re = new RegExp(`${verb}\\(\\s*(this\\.tableName|'([a-z0-9_]+)')`, 'g')
    return [...source.matchAll(re)].map((m) => (m[2] !== undefined ? m[2] : declared))
  }
  if (targets('createTable').includes(AUDIT_TABLE)) return 'create'
  if (targets('alterTable').includes(AUDIT_TABLE)) return 'alter'
  // Raw DDL against the table: the create stub already uses `defer(rawQuery(...))`
  // for its triggers, so this is house style rather than a hypothetical, and a
  // column added that way is invisible to every builder-based reader here.
  if (/(?:CREATE|ALTER)\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:backoffice\.)?ai_audit_logs\b/i.test(upHalf(source))) {
    return 'raw'
  }
  return 'other'
}

/**
 * Audit the target SET itself, before auditing its contents.
 *
 * This is the half that was missing. A guard that reports what it found and stays
 * quiet about what it could not find is indistinguishable, on a green run, from a
 * guard whose subject has been renamed out from under it.
 *
 * @param {{ createStubs: string[], sinks: boolean, rawStubs?: string[] }} input
 * @returns {string[]}
 */
export function auditDiscovery({ createStubs, sinks, rawStubs = [] }) {
  const problems = []
  if (createStubs.length === 0) {
    problems.push(
      `${STUBS_DIR}: no create stub for '${AUDIT_TABLE}' was found, so the append-only trigger set and the non-PII column allowlist went unaudited (I5); the guard's subject moved or was deleted`
    )
  }
  if (createStubs.length > 1) {
    problems.push(
      `${STUBS_DIR}: ${createStubs.length} create stubs for '${AUDIT_TABLE}' (${createStubs.join(', ')}); exactly one must create the audit table or the persisted shape is ambiguous`
    )
  }
  for (const path of rawStubs) {
    problems.push(
      `${path}: alters '${AUDIT_TABLE}' with raw SQL, whose columns this guard cannot read (I5); express the change with the schema builder so the reviewed allowlist still covers it`
    )
  }
  if (!sinks) {
    problems.push(
      `${SINKS_PATH}: the audit sinks were not found, so no PII-stem scan ran (I5, #14, G1)`
    )
  }
  return problems
}

/**
 * Audit the AI audit surfaces. `files` is a list of `{ path, source }` in the
 * order the migrations run. Returns a list of problem strings (empty = ok). Pure,
 * so a unit test can drive it without a filesystem.
 */
export function auditAppendOnlyAudit(files) {
  const problems = []
  const stub = files.find((f) => classify(f.source) === 'create')
  const alters = files.filter((f) => classify(f.source) === 'alter')
  const sinks = files.find((f) => /audit_sinks\.[jt]s$/.test(f.path))

  if (stub) {
    for (const trig of REQUIRED_TRIGGERS) {
      if (!trig.re.test(stub.source)) {
        problems.push(`${stub.path}: append-only audit table is missing ${trig.label} (I5, #6)`)
      }
    }

    const present = foldColumns([stub, ...alters])
    const allowed = new Set(ALLOWED_COLUMNS)
    for (const [column, path] of present) {
      if (!allowed.has(column)) {
        problems.push(
          `${path}: column '${column}' is not in the reviewed non-PII allowlist (I5, #14); add it to ALLOWED_COLUMNS with review, or drop it`
        )
      }
    }
    for (const want of ALLOWED_COLUMNS) {
      if (!present.has(want)) {
        problems.push(
          `${stub.path}: allowlisted column '${want}' is missing from the audit table (I5); the persisted shape must match the reviewed allowlist`
        )
      }
    }
  }

  if (sinks) {
    sinks.source.split('\n').forEach((line, i) => {
      const t = line.trim()
      if (t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')) return
      if (PII_KEY.test(line)) {
        problems.push(
          `${sinks.path}:${i + 1}: an audit sink maps a PII-stem key into a persisted row (I5, #14, G1); persist only non-PII metadata (counts, ids, model, *_hash)`
        )
      }
    })
  }

  return problems
}

/**
 * The structural half of the sinks rule, and the half that actually holds.
 *
 * Each sink builds `const row: AiAuditRow = { ... }`: an ANNOTATED object literal,
 * so TypeScript's excess-property check rejects a key the row type does not have,
 * and the writer then maps field by field into the closed `AI_AUDIT_COLUMNS` list.
 * A raw prompt cannot become a column through either. The `PII_KEY` line scan
 * above is a third and much weaker layer -- it only sees the `stem:` form -- so
 * what is worth guarding is not a longer list of forbidden words but the two edits
 * that would switch the real layers off: casting instead of annotating, and
 * spreading the event instead of naming its fields.
 *
 * @param {string} source
 * @returns {string[]}
 */
export function auditSinkConstruction(source) {
  const problems = []
  const annotated = [...source.matchAll(/const\s+\w+\s*:\s*AiAuditRow\s*=\s*\{/g)].length
  if (annotated === 0) {
    problems.push(
      `${SINKS_PATH}: no sink builds an annotated 'AiAuditRow' literal (I5, #14); the excess-property check is what keeps a value-shaped key out of a row, and it only applies to an annotated literal`
    )
  }
  if (/as\s+(?:unknown\s+as\s+)?AiAuditRow/.test(source)) {
    problems.push(
      `${SINKS_PATH}: a row is CAST to AiAuditRow rather than annotated (I5, #14); a cast turns the excess-property check off, which is the one thing stopping a key the row type does not have`
    )
  }
  for (const spread of source.matchAll(/\.\.\.\s*(event|payload|request|body|input)\b/g)) {
    problems.push(
      `${SINKS_PATH}: a sink spreads '${spread[1]}' into a row (I5, #14); a spread is not excess-property checked, so name the fields instead`
    )
  }
  return problems
}

/**
 * Find every migration stub that builds the audit table, by reading the directory.
 *
 * Derived rather than listed, for the reason the sibling DDL-drift guard already
 * writes down: a stub that nobody added to a hand-written list is exactly the drift
 * the list cannot see. Reading the directory makes a new stub join the guard by
 * existing. Sorted, because the ordinal prefix is the order the migrations run and
 * the column fold depends on it.
 */
export function discoverAuditStubs(root) {
  const dir = join(root, STUBS_DIR)
  if (!existsSync(dir)) return { createStubs: [], alterStubs: [], rawStubs: [], files: [] }

  const createStubs = []
  const alterStubs = []
  const rawStubs = []
  const files = []
  for (const name of readdirSync(dir).filter((n) => n.endsWith('.stub')).sort()) {
    const source = readFileSync(join(dir, name), 'utf8')
    const kind = classify(source)
    if (kind === 'other') continue
    const rel = `${STUBS_DIR}/${name}`
    if (kind === 'raw') {
      rawStubs.push(rel)
      continue
    }
    files.push({ path: rel, source })
    if (kind === 'create') createStubs.push(rel)
    else alterStubs.push(rel)
  }
  return { createStubs, alterStubs, rawStubs, files }
}

function run() {
  const { createStubs, alterStubs, rawStubs, files } = discoverAuditStubs(repoRoot)

  const sinksAbs = join(repoRoot, SINKS_PATH)
  const sinks = existsSync(sinksAbs)
  const sinksSource = sinks ? readFileSync(sinksAbs, 'utf8') : ''
  if (sinks) files.push({ path: SINKS_PATH, source: sinksSource })

  const problems = [
    ...auditDiscovery({ createStubs, sinks, rawStubs }),
    ...auditAppendOnlyAudit(files),
    ...(sinks ? auditSinkConstruction(sinksSource) : []),
  ]

  if (problems.length > 0) {
    console.error(
      `check-ai-invariant-5: ${problems.length} I5 (append-only audit) violation(s):\n  ` +
        problems.join('\n  ')
    )
    process.exit(1)
  }
  // Counts what was audited, not how many files were opened. The old line said
  // "1 AI audit file(s), triggers replicated + columns non-PII" while auditing no
  // trigger and no column, so a hole read as a small number rather than as a hole.
  console.log(
    `check-ai-invariant-5: OK (${createStubs.length} create + ${alterStubs.length} alter stub(s), ` +
      `${REQUIRED_TRIGGERS.length} trigger(s) and ${ALLOWED_COLUMNS.length} reviewed column(s) checked, sinks non-PII).`
  )
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run()
}
