#!/usr/bin/env node
// check-ai-invariant-1: the I1 structural guard for the AI satellite.
//
// I1 (packages/ai/ARCHITECTURE.md): "Vector indices are physically tenant-scoped
// via the active driver. Never a global public.embeddings; never a hardcoded
// tenant_<id>." An embedding can be inverted to its source text, so a leaked or
// mis-placed embeddings table is a tenant-content leak.
//
// This scans the AI package's runtime SQL surface (src + the per-tenant
// migration) for the two placement violations the invariant forbids: a global
// `public.(ai_)embeddings` table, and a `tenant_${...}` / 'tenant_' + id schema
// interpolation (which hardcodes placement instead of asking the active driver
// via tableLocation(tenant)). Comments are ignored. Pure auditor exported for a
// focused unit test; the runner scans the real files via git ls-files.
//
// It also enforces the defense-in-depth half added with the row binding: every
// statement that reads or writes ai_embeddings must carry the tenant_binding
// predicate. Placement resolution and the ContextSeal both live in the same
// application layer a misrouting bug lives in, so the binding is what makes a
// misrouted connection fail at the DATABASE. A query that forgets it is back to
// trusting the routing, silently, which is exactly the class of regression a
// source scan is good at catching. The queries live in one file, so the scan is
// tight.

import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

const GLOBAL_TABLE = /\bpublic\s*\.\s*(?:ai_)?embeddings\b/i
const HARDCODED_TENANT_SCHEMA = /\btenant_\$\{|["'`]\s*tenant_\s*["'`]\s*\+|\+\s*["'`]\s*tenant_/

/**
 * A statement reading from or writing to the embeddings table. The table name is
 * a `${table}` interpolation at every real call site, so the `\b` anchor only
 * applies to the bare-name alternative: `}` followed by a space is not a word
 * boundary, and anchoring the whole group would silently match nothing.
 */
const EMBEDDINGS_DML =
  /\b(?:FROM|INTO|UPDATE)\s+(?:\$\{table\}|\$\{AI_EMBEDDINGS_TABLE\}|ai_embeddings\b)/i
/** The tenant-binding predicate (or the column in an INSERT column list). */
const BINDING_PREDICATE = /tenant_binding|AI_EMBEDDING_BINDING_COLUMN/

/**
 * DML statements exempt from the binding predicate, each for a stated reason. An
 * exemption is a deliberate, written decision, never a convention: the point of
 * the scan is that forgetting the predicate cannot be silent.
 */
const BINDING_EXEMPT = [
  {
    // The probe's whole job is to ask the table what binding it holds, so
    // filtering by our own binding would make it always return nothing.
    match: /SELECT \$\{AI_EMBEDDING_BINDING_COLUMN\} FROM \$\{table\} LIMIT 1/,
    why: 'the misroute probe reads the table own binding; filtering by ours would defeat it',
  },
  {
    // DDL, not DML: it is the statement that CREATES the binding.
    match: /ALTER TABLE/i,
    why: 'the binding migration DDL is what establishes the column and the constraint',
  },
  {
    match: /CREATE (?:TABLE|INDEX)/i,
    why: 'the create migration DDL predates any row',
  },
]

function isComment(line) {
  const t = line.trim()
  return t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')
}

/**
 * Statement-level scan for the binding predicate. SQL in this package is built
 * over several source lines (a template literal plus concatenated fragments), so
 * a line-by-line check would false-positive on every wrapped query. Instead take
 * a window from the DML line forward, which is where the WHERE clause and the
 * column list both land.
 */
function bindingViolations(path, source, counter) {
  const problems = []
  const lines = source.split('\n')
  lines.forEach((line, i) => {
    if (isComment(line) || !EMBEDDINGS_DML.test(line)) return
    const window = lines
      .slice(i, i + 4)
      .filter((l) => !isComment(l))
      .join('\n')
    if (BINDING_EXEMPT.some((e) => e.match.test(window))) return
    if (counter) counter.checked++
    if (BINDING_PREDICATE.test(window)) return
    problems.push(
      `${path}:${i + 1}: an ai_embeddings statement with no tenant_binding predicate breaks I1 defense in depth; a misrouted connection would read or write another tenant rows`
    )
  })
  return problems
}

/**
 * Audit AI source files for I1 placement violations. `files` is a list of
 * `{ path, source }`. Returns a list of problem strings (empty = ok). Pure, so a
 * unit test can drive it without a filesystem.
 */
export function auditVectorPlacement(files, counter) {
  const problems = []
  for (const { path, source } of files) {
    source.split('\n').forEach((line, i) => {
      if (isComment(line)) return
      if (GLOBAL_TABLE.test(line)) {
        problems.push(
          `${path}:${i + 1}: a global embeddings table (public.embeddings) breaks I1; place it via tableLocation(tenant)`
        )
      }
      if (HARDCODED_TENANT_SCHEMA.test(line)) {
        problems.push(
          `${path}:${i + 1}: a hardcoded tenant_<id> schema breaks I1; ask the active driver via tableLocation(tenant)`
        )
      }
    })
    problems.push(...bindingViolations(path, source, counter))
  }
  return problems
}

function run() {
  const paths = execFileSync(
    'git',
    ['ls-files', 'packages/ai/src/**/*.ts', 'packages/ai/tenant_migrations/**/*.ts'],
    { cwd: repoRoot, encoding: 'utf8' }
  )
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)

  const files = paths.map((rel) => ({ path: rel, source: readFileSync(join(repoRoot, rel), 'utf8') }))
  const counter = { checked: 0 }
  const problems = auditVectorPlacement(files, counter)

  if (problems.length > 0) {
    console.error(
      `check-ai-invariant-1: ${problems.length} I1 (vector placement) violation(s):\n  ` +
        problems.join('\n  ')
    )
    process.exit(1)
  }
  // A binding scan that matched no statement is not a passing scan, it is a scan
  // that checked nothing. The store has always had several embeddings statements,
  // so zero means the DML pattern stopped matching how the SQL is written and the
  // guard silently went inert.
  if (counter.checked === 0) {
    console.error(
      'check-ai-invariant-1: found ZERO ai_embeddings statements to check. The binding scan ' +
        'has gone inert (the SQL is probably built differently now); fix EMBEDDINGS_DML rather ' +
        'than trusting this green.'
    )
    process.exit(1)
  }
  console.log(
    `check-ai-invariant-1: OK (${files.length} AI SQL file(s), ${counter.checked} embeddings ` +
      'statement(s) carry the tenant binding, no I1 placement violation).'
  )
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run()
}
