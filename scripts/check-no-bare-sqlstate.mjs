#!/usr/bin/env node
/**
 * WRM-09's source scan: a SQLSTATE sol READS is written in one module, and the retry predicate is
 * never handed a constraint name as a literal.
 *
 * WHAT IT HOLDS, four clauses over `packages/sol/src` outside the parser's own module:
 *
 *   1. A SQLSTATE-shaped literal in a COMPARISON or a `case` position.
 *   2. A type assertion whose target names `sqlstate` or `constraint`.
 *   3. A catch-bound read of `.sqlstate` or `.constraint`, or of `.code` against `PG_SQLSTATE`.
 *   4. A string literal in the constraint argument of `retryOnConstraint(...)`.
 *
 * CLAUSES 2 AND 3 DROP `code` ON ITS OWN, AND THAT IS A MEASUREMENT RATHER THAN A SOFTENING.
 * `13-audit-worm.md` writes them over "`code`, `sqlstate` or `constraint`", and run that way over
 * this tree the first time, the gate reported ELEVEN violations of which TEN were not PostgreSQL at
 * all: `code` is Node's universal error property, so `as { code?: string }` in `breaker_opossum.ts`,
 * `single_kernel.ts`, `rate_limit_middleware.ts`, `dependency_outage.ts`, `resilience.ts` and
 * `tenant_healer.ts` reads an `ERR_*` or an `ECONN*`, and `replica_lag_check.ts` labels a failure with
 * whatever code it finds under a shape test of its own. Declaring ten rows on the first run of a rule
 * about PostgreSQL is the allowlist-on-day-one shape this bundle punishes, which WRM-05's scan records
 * about being scoped to `pg_trigger` rather than to `pg_class`. `sqlstate` and `constraint` are
 * PostgreSQL's and nobody else's, so they are the subject; `code` joins them where the COMPARISON says
 * the value is a SQLSTATE, which is clause 1's literal or clause 3's `PG_SQLSTATE` reference, and
 * that second form is the one spelling clause 1 cannot see because importing the constant leaves no
 * literal behind. The eleventh violation was real, `rls_boot_probe.ts` comparing against `'22023'`,
 * and it is repaired rather than declared.
 *
 * THE FIRST CLAUSE IS ABOUT READING AND NOT ABOUT RAISING, which is the measurement that shaped it
 * and the reason this gate did not need an allowlist on its first run. `plane_migration.ts` renders
 * `USING ERRCODE = '42501'` twenty-odd times inside the DDL it emits, and `platform_read_functions.ts`
 * and the migration plan do the same: those are SQLSTATEs sol WRITES, text the database reads, not a
 * code sol compares against an error it caught. A clause written as "any five-character
 * SQLSTATE-shaped literal" would have gone red on sol's own renderer on the day it landed and been
 * repaired by an allowlist, which is the hazard `13-audit-worm.md` records about WRM-05's scan being
 * scoped to `pg_trigger` rather than to `pg_class`. So the clause requires the literal to be in a
 * COMPARISON (`===`, `!==`, `==`, `!=`) or a `case`, which is the only way a code gets READ, and
 * `USING ERRCODE = '42501'` uses one `=` inside a template literal and is not one.
 *
 * THE FOURTH CLAUSE IS THE ONE THE PREVIOUS DRAFT CREDITED ITSELF WITH AND DID NOT HAVE, and
 * `13-audit-worm.md` says so: without it the sentence "the constants module is the only place a
 * constraint name may be written" was prose, because a constraint name is longer than five
 * characters, is not an assertion and is not a catch-bound member access, so it passed all three of
 * the clauses that existed. `retryOnConstraint(parsed, 'worm_ledger_chain_seq_uq')` fails here now
 * and only an identifier imported from the constants module passes.
 *
 * WHAT IT CANNOT DO, and the invariant says it in the same words. `useUnknownInCatchVariables` is
 * `false`, so `catch (error)` is typed `any` and nothing in the type system objects to `error.code`.
 * A call site written `catch (error) { if (error.code === PG_SQLSTATE.uniqueViolation) ... }`,
 * importing the constant, has no literal and no cast and is caught only by clause 3; a value copied
 * out of the catch binding into another variable first defeats even that. The clauses make the cheap
 * spellings fail CI and the expensive ones conspicuous. They do not make them impossible, and the
 * residue clause 4 does not cover is a constraint name written inside a raw SQL string elsewhere in
 * sol, which no name-shaped scan over identifiers can see.
 *
 * STRINGS ARE KEPT AND COMMENTS ARE STRIPPED, which is the ordinary direction here and the opposite
 * of `check-plugin-keys.mjs`: the subject IS a string literal, and the prose above talks about every
 * spelling the clauses forbid, so a scan that read comments would go red over its own documentation.
 *
 *   node scripts/check-no-bare-sqlstate.mjs
 *   node scripts/check-no-bare-sqlstate.mjs --self-test
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

if (!process.versions.node.split('.').map(Number).every(() => true)) process.exit(2)
const [major, minor] = process.versions.node.split('.').map(Number)
if (major < 24 || (major === 24 && minor < 2)) {
  console.error(
    `check-no-bare-sqlstate: Node ${process.versions.node} is below the 24.2.0 floor this repository ` +
      `declares. 33 guards test \`import.meta.main\`, which begins to exist in 24.2.0, so below it a ` +
      `guard exits 0 having examined nothing. Refusing rather than passing.`
  )
  process.exit(2)
}

const ROOT = process.cwd()
const SUBJECT = join('packages', 'sol', 'src')

/** The parser and its vocabulary: the one module where a SQLSTATE may be written as a literal. */
const HOME = [join('packages', 'sol', 'src', 'isolation', 'pg_error.ts')]

/** A SQLSTATE is five characters of digits and upper-case letters, which is the engine's own shape. */
const SQLSTATE = "'[0-9A-Z]{5}'"

const CLAUSES = [
  {
    id: 1,
    what: 'a SQLSTATE-shaped literal in a comparison or a `case`',
    // Either side of a comparison, or a `case` label. The literal must be adjacent to the operator,
    // which is what keeps `USING ERRCODE = '42501'` out: one `=` is not a comparison.
    re: new RegExp(
      `(?:[!=]==?\\s*${SQLSTATE})|(?:${SQLSTATE}\\s*[!=]==?)|(?:\\bcase\\s+${SQLSTATE}\\s*:)`,
      'g'
    ),
  },
  {
    id: 2,
    what: 'a type assertion naming sqlstate or constraint',
    re: /\bas\s*\{[^}]*\b(?:sqlstate|constraint)\s*\??:/g,
  },
  {
    id: 4,
    what: 'a string literal in retryOnConstraint\'s constraint argument',
    re: /retryOnConstraint\s*\([^)]*,\s*['"`]/g,
  },
]

/** Clause 3 needs the catch binding's NAME, so it is a pass of its own rather than one regexp. */
function catchBoundReads(source) {
  const hits = []
  const binding = /\bcatch\s*\(\s*([A-Za-z_$][\w$]*)\s*(?::\s*[^)]*)?\)/g
  let m
  while ((m = binding.exec(source)) !== null) {
    const name = m[1]
    // The block the binding is in, bounded by brace depth from the `catch`'s own `{`.
    const open = source.indexOf('{', binding.lastIndex - 1)
    if (open === -1) continue
    let depth = 0
    let end = open
    for (let i = open; i < source.length; i++) {
      if (source[i] === '{') depth++
      else if (source[i] === '}') {
        depth--
        if (depth === 0) {
          end = i
          break
        }
      }
    }
    const body = source.slice(open, end)
    // `.sqlstate` and `.constraint` are PostgreSQL's and nobody else's, so a catch-bound read of
    // either is the shape whatever it is compared against.
    const pgOnly = new RegExp(`\\b${name}\\s*\\??\\.\\s*(?:sqlstate|constraint)\\b`, 'g')
    let r
    while ((r = pgOnly.exec(body)) !== null) hits.push(r[0])
    // `.code` IS Node's universal error property, so it is a violation only where the comparison says
    // the subject is a SQLSTATE. That is the spelling clause 1 cannot see, because importing the
    // constant leaves no literal: `catch (e) { if (e.code === PG_SQLSTATE.uniqueViolation) }`.
    const viaConstant = new RegExp(
      `\\b${name}\\s*\\??\\.\\s*code\\b[^;{}\\n]*\\bPG_SQLSTATE\\b|\\bPG_SQLSTATE\\b[^;{}\\n]*\\b${name}\\s*\\??\\.\\s*code\\b`,
      'g'
    )
    while ((r = viaConstant.exec(body)) !== null) hits.push(`${name}.code vs PG_SQLSTATE`)
  }
  return hits
}

/** Comments out, strings in: the subject IS a string literal, and the prose names every spelling. */
export function stripComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:])\/\/[^\n]*/g, '$1')
}

/** Judge one file's source, as a pure function, so the self-test needs no filesystem. */
export function violationsIn(path, source) {
  if (HOME.some((home) => path === home || path.endsWith(home.split(sep).join('/')))) return []
  const code = stripComments(source)
  const out = []
  for (const clause of CLAUSES) {
    clause.re.lastIndex = 0
    let m
    while ((m = clause.re.exec(code)) !== null) {
      out.push(`${path}: clause ${clause.id}, ${clause.what}: ${m[0].replace(/\s+/g, ' ').trim()}`)
    }
  }
  for (const hit of catchBoundReads(code)) {
    out.push(`${path}: clause 3, a catch-bound read of ${hit.replace(/\s+/g, ' ').trim()}`)
  }
  return out
}

function walk(dir, acc = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) walk(full, acc)
    else if (name.endsWith('.ts')) acc.push(full)
  }
  return acc
}

const CASES = [
  ['a comparison against a SQLSTATE literal fails', "if (e.code === '23505') {}", 1],
  ['the reversed comparison fails too', "if ('23505' === e.code) {}", 1],
  ['a loose comparison fails', "if (e.code == '23505') {}", 1],
  ['a negated comparison fails', "if (e.code !== '23505') {}", 1],
  ['a case label fails', "switch (s) { case '23505': break }", 1],
  ['a rendered USING ERRCODE is NOT a comparison and passes', "`RAISE USING ERRCODE = '42501';`", 0],
  ['a five-character word that is not a comparison passes', "const x = '23505'", 0],
  ['an assertion naming sqlstate fails', 'const c = (e as { sqlstate?: string }).sqlstate', 1],
  ['an assertion naming constraint fails', 'const c = (e as { constraint: string }).constraint', 1],
  ['an assertion naming only Node\'s `code` passes, which is the measured narrowing', 'const c = (e as { code?: string }).code', 0],
  ['an assertion naming something else passes', 'const r = (e as { rows?: unknown }).rows', 0],
  ['a catch-bound read of .constraint fails', 'try {} catch (error) { log(error.constraint) }', 1],
  ['an optional catch-bound read fails', 'try {} catch (err) { log(err?.sqlstate) }', 1],
  ['a catch-bound .code against PG_SQLSTATE fails, which is the spelling clause 1 cannot see', 'try {} catch (e) { if (e.code === PG_SQLSTATE.uniqueViolation) {} }', 1],
  ['a catch-bound .code against a Node code passes', "try {} catch (e) { if (e.code === 'ERR_MODULE_NOT_FOUND') {} }", 0],
  ['a catch-bound read of something else passes', 'try {} catch (error) { log(error.message) }', 0],
  ['a read of .constraint on a non-catch name passes', 'const row = f(); log(row.constraint)', 0],
  ['a literal in the retry constraint argument fails', "retryOnConstraint(e, 'worm_ledger_chain_seq_uq')", 1],
  ['an identifier there passes', 'retryOnConstraint(e, PG_RETRYABLE_CONSTRAINTS.wormLedgerChainSeq)', 0],
  ['the comment that names every forbidden spelling is stripped', "// e.code === '23505' is forbidden", 0],
  ['a block comment naming one is stripped too', "/* if (e.code === '23505') */", 0],
  ['the parser module itself is exempt by path', "if (code === '23505') {}", 0, 'packages/sol/src/isolation/pg_error.ts'],
]

function selfTest() {
  let failures = 0
  for (const [name, source, expected, path = 'packages/sol/src/x.ts'] of CASES) {
    const got = violationsIn(path, source).length
    const ok = got === expected
    if (!ok) failures++
    console.log(`${ok ? 'ok   ' : 'FAIL '} ${name}  (violaciones: ${got}, esperadas: ${expected})`)
  }
  console.log(`\ncheck-no-bare-sqlstate --self-test: ${CASES.length} caso(s), ${failures} fallo(s)`)
  process.exit(failures === 0 ? 0 : 1)
}

if (import.meta.main) {
  if (process.argv.includes('--self-test')) selfTest()
  const files = walk(join(ROOT, SUBJECT))
  const violations = []
  for (const file of files) {
    const path = relative(ROOT, file).split(sep).join('/')
    violations.push(...violationsIn(path, readFileSync(file, 'utf8')))
  }
  for (const v of violations) console.log(`VIOLACION  ${v}`)
  console.log(
    `check-no-bare-sqlstate: ${files.length} fichero(s) de ${SUBJECT}, ${violations.length} violacion(es). ` +
      `El unico sitio donde un SQLSTATE se escribe como literal es ${HOME.join(', ')}.`
  )
  process.exit(violations.length === 0 ? 0 : 1)
}
