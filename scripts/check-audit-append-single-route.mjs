#!/usr/bin/env node
/**
 * WRM-03's scan: sol's own audit rows reach their relation through the CHAIN WRITER and by no other
 * route, and the append function has exactly as many callers as it needs.
 *
 * WHAT THE INVARIANT ASKS FOR AND WHAT THE COMPILER ALREADY DOES, because the difference is the
 * whole subject of this file. WRM-03's mutant is "write an audit row by calling the model directly:
 * the scan for `TenantAuditLog.create` outside the service goes red", and in THIS tree that mutant
 * does not compile at all: ISO-02 narrows every Lucid static that could insert to `never` on a
 * per-tenant shared-plane model, so `TenantAuditLog.create(...)` is a type error at the call site
 * and has been since wave 4. Rule 2 below keeps it anyway, because a scan over a spelling the
 * compiler refuses costs one regex and the day the narrowing is loosened is the day it stops being
 * refused; what it must not do is read as the mechanism, which the register row says in its own
 * words.
 *
 * RULE 1 IS THE ONE THAT HAS A SUBJECT THE COMPILER CANNOT SEE. WRM-03's "why the pattern becomes
 * inexpressible" is that the service holds a writer rather than a model, so there is no unchained
 * write path, and that is true of the service and says nothing about the NEXT module. The append
 * function is published machinery: any module in sol can import `auditAppendFunction`, build its own
 * thirteen-argument call and write a row whose `seq`, `checksum` and `prev_checksum` it chose
 * itself, which is a chained-looking row in a chain nobody can verify. The compiler has nothing to
 * say about it, every gate stays green, and `verify` reports `broken` at that position for ever
 * after. So the rule is that the function's NAME is reachable only from the three modules that have
 * to know it: the module that declares it, the module that installs it, and the writer.
 *
 * THE SUBJECT IS DERIVED FROM THE ROUTE AND NOT WRITTEN AS A LIST, which is the lesson
 * `check-no-silent-catch.mjs` landed in wave 5: the admitted set is the module that declares the
 * name plus the two modules whose own declarations say they install and call it, read out of the
 * tree rather than typed here, so a rename moves the subject with it. What is written here is the
 * ROLE each admitted module plays, which is a sentence a reviewer can disagree with.
 *
 * WHAT IT CANNOT DO, in three places. The name assembled by concatenation is invisible, which is the
 * admission ISO-10's own scan makes about `backofficeSchemaName` and is answered by the same thing:
 * the engine, where the runtime role holds `EXECUTE` on the function and no privilege on the table,
 * so a hand-rolled call still cannot write a row the policies refuse. It reaches sol's own package
 * and no further, so a satellite calling the function is outside it, which is WRM-01's subject
 * rather than this one. And it says nothing about a correct caller passing a wrong `seq`: what
 * refuses that is the function's own re-read, which raises `40001` when the tail moved, and the
 * chain's verification afterwards.
 *
 *   node scripts/check-audit-append-single-route.mjs
 *   node scripts/check-audit-append-single-route.mjs --self-test
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

const [major, minor] = process.versions.node.split('.').map(Number)
if (major < 24 || (major === 24 && minor < 2)) {
  console.error(
    `check-audit-append-single-route: Node ${process.versions.node} is below the 24.2.0 floor this ` +
      `repository declares. Below it \`import.meta.main\` does not exist, so this guard would exit 0 ` +
      `having examined nothing. Refusing with exit 2 instead.`
  )
  process.exit(2)
}

const ROOT = join(import.meta.dirname, '..')
const SRC = join('packages', 'sol', 'src')

/** The module that DECLARES the append function's name, which is where the route is defined. */
export const DECLARES = 'packages/sol/src/audit/unpublished/audit_append.ts'

/** The module that INSTALLS it, which is the published face a host's migration stub imports. */
export const INSTALLS = 'packages/sol/src/audit/audit_chain_install.ts'

/** The module that CALLS it, which is WRM-03's writer and is the one route a row may take. */
export const CALLS = 'packages/sol/src/audit/audit_chain_writer.ts'

/** The three, as the set rule 1 admits. Each plays a role this file names rather than a path. */
export const ADMITTED = [DECLARES, INSTALLS, CALLS]

/** Rule 1: any reach for the append function, by its qualifier or by its bare name. */
const APPEND_REACH = /\bauditAppendFunction\s*\(|\bAUDIT_APPEND_FUNCTION_NAME\b|\bsol_audit_append\b/

/** Rule 2: the invariant's own mutant, which the compiler already refuses. */
const MODEL_WRITE = /\bTenantAuditLog\s*\.\s*(?:create|createMany|updateOrCreate|firstOrCreate)\s*\(/

/**
 * Blank comments and keep strings, which is the ordinary direction for a scan over code.
 *
 * This file's own prose names every spelling it forbids, and so do the three admitted modules'
 * docblocks, so a scan that read comments would go red over its own documentation. Strings are kept
 * because a function name written as a string IS a reach for it: `rawQuery('SELECT * FROM
 * sol_audit_append(...)')` is exactly the hand-rolled call rule 1 exists for.
 */
export function stripComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:])\/\/[^\n]*/g, '$1')
}

export function violationsIn(path, source, admitted = ADMITTED) {
  const code = stripComments(source)
  const out = []

  if (path.startsWith(SRC.split(sep).join('/')) && !admitted.includes(path)) {
    if (APPEND_REACH.test(code)) {
      out.push(
        `${path}: rule 1, this module reaches the audit append function, which only ${admitted.length} ` +
          `modules may: the one that declares its name, the one that installs it, and WRM-03's chain ` +
          `writer. Any other caller can build its own thirteen-argument call and choose the \`seq\`, ` +
          `the \`checksum\` and the \`prev_checksum\` itself, which writes a chained-looking row that ` +
          `verifies \`broken\` at that position for ever. Append through the writer`
      )
    }
  }

  if (path.startsWith(SRC.split(sep).join('/')) && MODEL_WRITE.test(code)) {
    out.push(
      `${path}: rule 2, this module writes an audit row through the MODEL, which is WRM-03's own ` +
        `mutant. ISO-02 narrows that static to \`never\` on a per-tenant shared-plane model, so this ` +
        `is a type error as well as a violation; the rule is here for the day the narrowing is ` +
        `loosened and must not be read as the mechanism`
    )
  }

  return out
}

/**
 * Rule 3: each admitted module still plays the role it is admitted for.
 *
 * WITHOUT THIS THE ADMITTED SET IS A LIST THAT ONLY GROWS, which is the shape every ledger in this
 * repository is held in both directions to avoid. A module admitted for installing the function that
 * stops installing it is an exemption standing over nothing, and the next module to take that path
 * inherits it; a module admitted for calling it that stops calling it is the same finding with a
 * different cause. So each of the three is required to CONTAIN the reach it is admitted for.
 */
export function staleAdmissions(read, admitted = ADMITTED) {
  const out = []
  for (const path of admitted) {
    let source
    try {
      source = read(path)
    } catch {
      out.push(
        `${path}: rule 3, an admitted module that does not exist. Either it moved or the set was ` +
          `written from memory, and in both cases this scan is excusing a file it never reads`
      )
      continue
    }
    if (!APPEND_REACH.test(stripComments(source))) {
      out.push(
        `${path}: rule 3, an admitted module that no longer reaches the append function at all. An ` +
          `exemption pointing at nothing excuses nothing and the next module to take that path ` +
          `inherits it`
      )
    }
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
  ['a module reaching the qualifier fails', "const fn = auditAppendFunction(schema)", 1],
  ['a module naming the bare constant fails', 'import { AUDIT_APPEND_FUNCTION_NAME } from "x"', 1],
  [
    'and the raw function name inside a STRING fails, which is the hand-rolled call',
    "await client.rawQuery('SELECT * FROM sol_audit_append($1)')",
    1,
  ],
  ['a module naming none of the three passes', 'const x = 1', 0],
  [
    'the writer is admitted, because calling it is the role it plays',
    'append: auditAppendFunction(deps.schemaName),',
    0,
    CALLS,
  ],
  [
    'the installer is admitted too',
    'out.push(auditAppendFunctionDdl(schema))\nconst n = AUDIT_APPEND_FUNCTION_NAME',
    0,
    INSTALLS,
  ],
  [
    'and so is the module that declares the name',
    "export const AUDIT_APPEND_FUNCTION_NAME = 'sol_audit_append'",
    0,
    DECLARES,
  ],
  [
    'the mention in a COMMENT is not a reach, or this guard would redden its own documentation',
    '// append through auditAppendFunction( rather than by hand',
    0,
  ],
  ["the model's create fails, which is the invariant's own mutant", 'TenantAuditLog.create(row)', 1],
  ['and so do its three siblings', 'await TenantAuditLog.updateOrCreate(a, b)', 1],
  ['a READ through the model is not a write', 'TenantAuditLog.forTenant(scope, trx)', 0],
  [
    'a file outside src is outside the subject, since the mutants and the fixtures live there',
    "const fn = auditAppendFunction(schema)",
    0,
    'packages/sol/tests/@integration/fault_injection/audit_append_engine.spec.ts',
  ],
]

function selfTest() {
  let cases = 0
  const failures = []
  const say = (name, pass, detail = '') => {
    cases++
    console.log(`${pass ? 'ok  ' : 'FAIL'} ${name}${pass || detail === '' ? '' : ` :: ${detail}`}`)
    if (!pass) failures.push(name)
  }

  for (const [name, source, expected, path = 'packages/sol/src/audit/some_module.ts'] of CASES) {
    const got = violationsIn(path, source)
    say(name, got.length === expected, `${got.length} violation(s): ${JSON.stringify(got)}`)
  }

  // Rule 3, both directions, against a reader this test controls.
  const complete = (p) =>
    p === DECLARES
      ? "export const AUDIT_APPEND_FUNCTION_NAME = 'sol_audit_append'"
      : 'const fn = auditAppendFunction(schema)'
  say('rule 3 passes when every admitted module still reaches it', staleAdmissions(complete).length === 0)
  const stale = (p) => (p === CALLS ? 'const x = 1' : complete(p))
  const staleOut = staleAdmissions(stale)
  say(
    'rule 3 reports an admitted module that stopped reaching it',
    staleOut.length === 1 && staleOut[0].includes('no longer reaches'),
    JSON.stringify(staleOut)
  )
  const absent = (p) => {
    if (p === INSTALLS) throw new Error('ENOENT')
    return complete(p)
  }
  say(
    'rule 3 reports an admitted module that does not exist',
    staleAdmissions(absent).some((v) => v.includes('does not exist'))
  )

  // THE LAST CASE IS THE REAL PACKAGE, which is where every rule has to hold together.
  const files = walk(join(ROOT, SRC))
  const violations = []
  for (const file of files) {
    const path = relative(ROOT, file).split(sep).join('/')
    violations.push(...violationsIn(path, readFileSync(file, 'utf8')))
  }
  violations.push(...staleAdmissions((p) => readFileSync(join(ROOT, p), 'utf8')))
  say('real: packages/sol holds every rule', violations.length === 0, JSON.stringify(violations))

  console.log(`\ncheck-audit-append-single-route --self-test: ${cases} case(s), ${failures.length} failure(s)`)
  process.exit(failures.length === 0 ? 0 : 1)
}

function main() {
  const files = walk(join(ROOT, SRC))
  const violations = []
  for (const file of files) {
    const path = relative(ROOT, file).split(sep).join('/')
    violations.push(...violationsIn(path, readFileSync(file, 'utf8')))
  }
  violations.push(...staleAdmissions((p) => readFileSync(join(ROOT, p), 'utf8')))
  for (const v of violations) console.log(`VIOLACION  ${v}`)
  console.log(
    `check-audit-append-single-route: ${files.length} file(s) of sol, ${ADMITTED.length} admitted ` +
      `module(s) each holding the role it is admitted for, ${violations.length} violation(s). Rule 2 ` +
      `is a spelling the COMPILER already refuses and is kept for the day the narrowing is loosened.`
  )
  process.exit(violations.length === 0 ? 0 : 1)
}

if (import.meta.main) {
  if (process.argv.includes('--self-test')) selfTest()
  else main()
}
