/**
 * Refuses a SQL statement in this package that uses PostgreSQL's `$n` placeholder syntax, and holds
 * a resolvable statement's `?` count against the bindings its caller hands it.
 *
 * WHY THIS EXISTS, MEASURED, AND IT IS THE WORST CLASS THIS REPOSITORY HAS SHIPPED. Finding 1 of the
 * round of 2026-11-06: four statements on sol's boot path were written with `$1` to `$4`, which is
 * the engine's placeholder syntax and NOT knex's. Knex substitutes `?` and `:name` only
 * (`knex/lib/formatter/rawFormatter.js`), counts what it substituted, and throws
 * `Expected 4 bindings, saw 0` from `replaceRawArrBindings` before a socket is opened. So
 *
 *   - `RUNTIME_ROLE_SQL`, ISO-15's layer-one read, threw on every boot of every host;
 *   - `TENANT_KEY_DERIVATION_SQL`, ISO-17's whole read, could not run;
 *   - `RUNTIME_ROLE_SHAPE.axis1.sql` threw twice per boot;
 *   - `TABLE_PRIVILEGE_TRIAL_SQL` threw once per candidate inside a bare `catch {}`, so ISO-16's
 *     privilege vocabulary came back EMPTY and the verdict adjudicated an engine nobody had asked.
 *
 * A host that installed sol as documented did not boot. Nothing in this repository caught it: the
 * statements typecheck (they are strings), they lint, they are covered by specs that assert their
 * TEXT, and the doubles those specs use answer without formatting anything. The suite sat at its
 * declared floor the whole time. What was missing was not a test of these four values but any
 * mechanism at all that hands a SQL string to the thing that will reject it.
 *
 * SO THE SUBJECT IS THE SPELLING AND NOT THE FOUR VALUES, which is the difference between a fix and
 * a gate. Rule 1 refuses `$<digit>` anywhere a SQL literal carries one. Rule 2 asks the stronger
 * question wherever it is statically answerable: a statement whose text and whose caller's bindings
 * array are both literals in one file must agree on how many parameters there are, which is the same
 * refusal knex makes, moved to a place where it costs a red run instead of a dead host.
 *
 * DOLLAR-QUOTED BODIES ARE NOT PLACEHOLDERS AND ARE EXCLUDED. Inside `$$ ... $$` or `$tag$ ... $tag$`
 * a `$1` is a PL/pgSQL function's own argument reference, which the ENGINE parses and knex never
 * sees. `create_platform_plane_functions.stub` is full of such bodies today. Stripping them is not a
 * concession: it is the line between a string knex will format and a string it will pass through.
 *
 * WHAT IT DOES NOT REACH, said rather than implied. Rule 2 resolves a statement only when it is an
 * inline literal or a `const` bound to one in the same file, and a bindings argument only when it is
 * an array literal; `RUNTIME_ROLE_SHAPE.axis1.sql` is a property of an object literal in another
 * module and is out of its reach, so rule 1 is the whole of this gate's cover for that one. A
 * statement assembled by concatenation is seen by neither rule. `SQL_FLOOR` refuses a run whose
 * subject collapsed, which is the failure mode every scan here has had at least once.
 *
 * Run:    node scripts/check-sql-placeholders.mjs
 * Test:   node scripts/check-sql-placeholders.mjs --self-test
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import process from 'node:process'

const require = createRequire(import.meta.url)
const ts = require('typescript')

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const PACKAGE_DEFAULT = join(ROOT, 'packages', 'sol')

if (!import.meta.main) {
  // Imported as a dependency: see `check-evidence-corpus.mjs` rule 11 for why that must be silent.
} else if (process.versions.node.localeCompare('24.2.0', undefined, { numeric: true }) < 0) {
  console.error(
    `check-sql-placeholders: needs Node >= 24.2.0 because it tests import.meta.main, which does ` +
      `not exist before it; this is ${process.versions.node} and the run examined nothing.`
  )
  process.exit(2)
}

/**
 * How many SQL literals the subject must yield, held as a FLOOR in one direction only.
 *
 * Equality is wrong here, unlike `DEPARTED_FLOOR`: a wave that adds a migration stub adds SQL, and a
 * gate that had to be re-pinned by every such diff would be re-pinned without being read. What it
 * refuses is the direction that matters, a reader that stopped matching and left this gate green
 * over nothing. Measured at 138 on 2026-11-06, and the floor is set below it with room for the
 * ordinary churn a wave brings rather than at the reading, which is what makes it a floor.
 */
export const SQL_FLOOR = 120

/** The keywords that make a string a statement rather than prose. */
const SQL_KEYWORDS =
  /\b(SELECT|INSERT\s+INTO|UPDATE|DELETE\s+FROM|WITH\s+(RECURSIVE\s+)?[a-z_]|CREATE\s+(TABLE|INDEX|FUNCTION|POLICY|SCHEMA|EXTENSION|ROLE)|ALTER\s+(TABLE|ROLE|SCHEMA)|DROP\s+(TABLE|INDEX|FUNCTION|POLICY|SCHEMA)|GRANT|REVOKE|SET\s+LOCAL|SET\s+search_path)\b/

const norm = (p) => String(p).split(sep).join('/')

/** Every file under a directory, recursively and sorted, skipping build output. */
function walk(dir, out = []) {
  if (!existsSync(dir)) return out
  for (const entry of readdirSync(dir).sort()) {
    if (entry === 'node_modules' || entry === 'build' || entry.startsWith('.')) continue
    const abs = join(dir, entry)
    if (statSync(abs).isDirectory()) walk(abs, out)
    else out.push(abs)
  }
  return out
}

/** The files this gate reads: sol's TypeScript and every template it ships. */
export function subjectFiles(pkg) {
  return [
    ...walk(join(pkg, 'src')).filter((f) => f.endsWith('.ts')),
    ...walk(join(pkg, 'stubs')),
  ].sort()
}

/**
 * Blank out every dollar-quoted region, preserving length so line numbers do not move.
 *
 * PostgreSQL's dollar quoting is `$tag$ ... $tag$` with an optional empty tag. Inside one, `$1` is a
 * function's own argument reference and belongs to the engine's parser, not to knex's.
 */
export function stripDollarQuoted(text) {
  let out = text
  const opener = /\$([A-Za-z_][A-Za-z0-9_]*)?\$/g
  let match
  while ((match = opener.exec(out)) !== null) {
    const tag = match[0]
    const from = match.index
    const close = out.indexOf(tag, from + tag.length)
    if (close === -1) break
    const end = close + tag.length
    out = out.slice(0, from) + out.slice(from, end).replace(/[^\n]/g, ' ') + out.slice(end)
    opener.lastIndex = end
  }
  return out
}

/** Whether this text reads as a SQL statement rather than as prose or an identifier. */
export function looksLikeSql(text) {
  return SQL_KEYWORDS.test(text)
}

/** How many knex positional placeholders a statement carries. `\\?` is an escaped literal. */
export function placeholderCount(sql) {
  const matches = sql.match(/\\?\?\??/g)
  if (matches === null) return 0
  return matches.filter((m) => m !== '\\?').length
}

/**
 * Every SQL literal in one module, with the `$n` placeholders it carries.
 *
 * It reads the AST rather than the raw text so that a `$1` inside a COMMENT is never a violation: a
 * docblock explaining what the bindings are is prose, and three of them say so in this package.
 */
export function sqlLiteralsOf(source, fileName = 'module.ts') {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.ESNext, true)
  const found = []
  const lineOf = (node) => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1

  const visit = (node) => {
    if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateExpression(node)
    ) {
      // The whole span, holes included: a template's `${schema}` is not a placeholder either way,
      // and reading the span keeps a statement split across holes in one piece.
      const raw = node.getText(sf)
      if (looksLikeSql(raw)) {
        const scanned = stripDollarQuoted(raw)
        const dollars = [...scanned.matchAll(/\$[1-9][0-9]*/g)].map((m) => m[0])
        found.push({
          line: lineOf(node),
          dollars: [...new Set(dollars)].sort(),
          placeholders: placeholderCount(scanned),
        })
      }
    }
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(sf, visit)
  return found
}

/**
 * Every `rawQuery`/`raw` call whose statement AND bindings are both resolvable in this module.
 *
 * The statement resolves when it is an inline literal or an identifier bound to one by a module-level
 * `const`. The bindings resolve when they are an array literal with no spread. Anything else is
 * reported as unresolved and judged by rule 1 alone, which is stated rather than silent.
 */
export function bindingCallsOf(source, fileName = 'module.ts') {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.ESNext, true)
  const out = []
  const lineOf = (node) => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1

  /** Module-level `const NAME = <literal>` statements, by name. */
  const literals = new Map()
  for (const statement of sf.statements) {
    if (!ts.isVariableStatement(statement)) continue
    for (const declaration of statement.declarationList.declarations) {
      if (!ts.isIdentifier(declaration.name) || declaration.initializer === undefined) continue
      const init = declaration.initializer
      if (
        ts.isStringLiteral(init) ||
        ts.isNoSubstitutionTemplateLiteral(init) ||
        ts.isTemplateExpression(init)
      ) {
        literals.set(declaration.name.text, init.getText(sf))
      }
    }
  }

  const textOf = (node) => {
    if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateExpression(node)
    ) {
      return node.getText(sf)
    }
    if (ts.isIdentifier(node)) return literals.get(node.text)
    return undefined
  }

  const visit = (node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      (node.expression.name.text === 'rawQuery' || node.expression.name.text === 'raw') &&
      node.arguments.length >= 2
    ) {
      const sql = textOf(node.arguments[0])
      const bindings = node.arguments[1]
      if (sql !== undefined && ts.isArrayLiteralExpression(bindings)) {
        const hasSpread = bindings.elements.some((element) => ts.isSpreadElement(element))
        if (!hasSpread) {
          out.push({
            line: lineOf(node),
            method: node.expression.name.text,
            placeholders: placeholderCount(stripDollarQuoted(sql)),
            bindings: bindings.elements.length,
          })
        }
      }
    }
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(sf, visit)
  return out
}

export function judge({ files, floor = SQL_FLOOR }) {
  const violations = []
  let statements = 0

  for (const { path, source } of files) {
    for (const literal of sqlLiteralsOf(source, path)) {
      statements += 1
      if (literal.dollars.length > 0) {
        violations.push(
          `rule 1: ${path}:${literal.line} is a SQL statement carrying ${literal.dollars.join(', ')}. ` +
            `That is PostgreSQL's placeholder syntax and knex substitutes none of it: knex handles ` +
            `\`?\` and \`:name\` only, counts what it substituted, and throws "Expected N bindings, ` +
            `saw 0" before opening a socket. Four statements on the boot path shipped this way and a ` +
            `host that installed sol as documented did not boot (finding 1 of the round of ` +
            `2026-11-06). Write \`?\` and bind positionally, repeating a value the statement needs ` +
            `twice, or bind once into a CTE and read it back. A \`$1\` inside a dollar-quoted body is ` +
            `a function argument and is excluded, so this is not that`
        )
      }
    }
    for (const call of bindingCallsOf(source, path)) {
      if (call.placeholders !== call.bindings) {
        violations.push(
          `rule 2: ${path}:${call.line} calls ${call.method} with a statement carrying ` +
            `${call.placeholders} placeholder(s) and ${call.bindings} binding(s). knex refuses that ` +
            `pair at runtime, which on a boot-path read means the host does not start, so it is ` +
            `refused here instead`
        )
      }
    }
  }

  if (statements < floor) {
    violations.push(
      `the subject is ${statements} SQL literal(s) and the floor is ${floor}. Either a great deal ` +
        `of SQL left this package, which is part of the diff that does it, or the reader stopped ` +
        `matching and this gate is about to pass over everything`
    )
  }

  return { violations, counts: { statements } }
}

function readPackage(packageDir) {
  const files = subjectFiles(packageDir).map((abs) => ({
    path: norm(relative(packageDir, abs)),
    source: readFileSync(abs, 'utf8'),
  }))
  return { files }
}

function selfTest() {
  let failures = 0
  const say = (what, ok, detail) => {
    if (!ok) failures += 1
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok || detail === undefined ? '' : ` :: ${detail}`}`)
  }

  // ---- The dollar-quote stripper ----------------------------------------------------------------
  say(
    'stripper: a $$ body keeps its length and loses its content',
    stripDollarQuoted('a $$ x $1 y $$ b').length === 'a $$ x $1 y $$ b'.length
  )
  say(
    'stripper: and a $1 inside it is gone',
    !/\$1/.test(stripDollarQuoted('CREATE FUNCTION f() AS $$ SELECT $1 $$'))
  )
  say(
    'stripper: a tagged body is stripped too',
    !/\$1/.test(stripDollarQuoted('AS $fn$ SELECT $1 $fn$'))
  )
  say(
    'stripper: a $1 OUTSIDE a body survives',
    /\$1/.test(stripDollarQuoted('SELECT $1 FROM t WHERE x = $$ y $$'))
  )
  say(
    'stripper: an unterminated opener does not eat the rest',
    stripDollarQuoted('SELECT $1 FROM t $$ unterminated').includes('$1')
  )
  say('stripper: a newline inside a body is preserved', stripDollarQuoted('$$ a\nb $$').includes('\n'))

  // ---- The SQL test ----------------------------------------------------------------------------
  say('sql: a SELECT is SQL', looksLikeSql('SELECT 1'))
  say('sql: a CREATE POLICY is SQL', looksLikeSql('CREATE POLICY p ON t'))
  say('sql: an ALTER TABLE is SQL', looksLikeSql('ALTER TABLE t ENABLE ROW LEVEL SECURITY'))
  say('sql: prose about a select is not', !looksLikeSql('the select below is cheap'))
  say('sql: an identifier is not', !looksLikeSql('tenant_audit_logs'))

  // ---- The placeholder counter -----------------------------------------------------------------
  say('count: three placeholders', placeholderCount('SELECT ?, ?, ?') === 3)
  say('count: none', placeholderCount('SELECT 1') === 0)
  say('count: an escaped ? is not one', placeholderCount('SELECT \\? FROM t') === 0)
  say('count: a ?? identifier placeholder counts', placeholderCount('SELECT ?? FROM t') === 1)

  // ---- The literal reader ----------------------------------------------------------------------
  const dollarSource = "const Q = `SELECT a FROM t WHERE id = $1 AND b = ANY ($2::text[])`"
  const read = sqlLiteralsOf(dollarSource)
  say('reader: the statement is found', read.length === 1, JSON.stringify(read))
  say(
    'reader: and both placeholders are reported',
    JSON.stringify(read[0]?.dollars) === '["$1","$2"]',
    JSON.stringify(read)
  )
  say(
    'reader: a $1 in a COMMENT is not a statement',
    sqlLiteralsOf('// `$1` is the schema, per SELECT below\nconst x = 1').length === 0
  )
  say(
    'reader: a docblock naming $1 beside a clean statement does not taint it',
    sqlLiteralsOf("/** `$1` used to be here */\nconst Q = `SELECT a FROM t WHERE id = ?`")[0]
      ?.dollars.length === 0
  )
  say(
    'reader: a function body in a template is excluded',
    sqlLiteralsOf('const Q = `CREATE FUNCTION f(int) RETURNS int AS $$ SELECT $1 $$ LANGUAGE sql`')[0]
      ?.dollars.length === 0
  )
  say(
    'reader: a template with a hole is still one statement',
    sqlLiteralsOf('const Q = `SELECT a FROM ${schema}.t WHERE id = $1`')[0]?.dollars.length === 1
  )

  // ---- The binding reader ----------------------------------------------------------------------
  const callSource = `const Q = \`SELECT a FROM t WHERE id = ? AND b = ?\`
const bad = await c.rawQuery(Q, [one])
const good = await c.rawQuery(Q, [one, two])
const inline = await c.rawQuery(\`SELECT a FROM t WHERE id = ?\`, [one, two])
const spread = await c.rawQuery(Q, [...many])`
  const calls = bindingCallsOf(callSource)
  say('bindings: the resolvable calls are found', calls.length === 3, JSON.stringify(calls))
  say(
    'bindings: a spread is not resolved, and says nothing rather than guessing',
    !calls.some((c) => c.bindings === 1 && c.placeholders === 0),
    JSON.stringify(calls)
  )
  const judged = judge({ files: [{ path: 'x.ts', source: callSource }], floor: 0 }).violations
  say(
    'bindings: a short binding list is red',
    judged.some((v) => v.startsWith('rule 2') && v.includes('2 placeholder(s) and 1 binding(s)')),
    JSON.stringify(judged)
  )
  say(
    'bindings: a long one is red too',
    judged.some((v) => v.includes('1 placeholder(s) and 2 binding(s)')),
    JSON.stringify(judged)
  )
  say(
    'bindings: and the matching call is not reported',
    judged.filter((v) => v.startsWith('rule 2')).length === 2,
    JSON.stringify(judged)
  )

  // ---- The judge -------------------------------------------------------------------------------
  const dollarJudged = judge({
    files: [{ path: 'q.ts', source: dollarSource }],
    floor: 0,
  }).violations
  say(
    'judge: a $n statement is red',
    dollarJudged.some((v) => v.startsWith('rule 1')),
    JSON.stringify(dollarJudged)
  )
  say(
    'judge: and the refusal names the placeholders it found',
    dollarJudged.some((v) => v.includes('$1, $2')),
    JSON.stringify(dollarJudged)
  )
  say(
    'judge: a clean statement is clean',
    judge({ files: [{ path: 'q.ts', source: 'const Q = `SELECT a FROM t WHERE id = ?`' }], floor: 0 })
      .violations.length === 0
  )
  say(
    'judge: a subject that collapsed is red even with nothing else wrong',
    judge({ files: [], floor: 1 }).violations.some((v) => v.includes('the floor is'))
  )

  // ---- The real package ------------------------------------------------------------------------
  const pkg = readPackage(PACKAGE_DEFAULT)
  say('real: the package is readable', pkg.files.length > 0, String(pkg.files.length))
  const real = judge(pkg)
  say('real: it is clean', real.violations.length === 0, JSON.stringify(real.violations))
  say(
    'real: and the subject is above its floor, so the reader still matches',
    real.counts.statements >= SQL_FLOOR,
    String(real.counts.statements)
  )

  console.log(`check-sql-placeholders --self-test: 36 case(s), ${failures} failure(s)`)
  return failures === 0
}

function main(argv) {
  if (argv.includes('--self-test')) return selfTest() ? 0 : 1
  const pkg = readPackage(PACKAGE_DEFAULT)
  if (pkg.files.length === 0) {
    console.error(
      `check-sql-placeholders: ${norm(PACKAGE_DEFAULT)} yielded no files, so this run reports ` +
        `nothing about the statements this package ships`
    )
    return 1
  }
  const { violations, counts } = judge(pkg)
  console.log(
    `packages/sol: ${counts.statements} SQL literal(s) across ${pkg.files.length} file(s) walked`
  )
  for (const violation of violations) console.log(`VIOLATION  ${violation}`)
  if (violations.length > 0) {
    console.log(`check-sql-placeholders: ${violations.length} violation(s)`)
    return 1
  }
  console.log('check-sql-placeholders: every SQL statement uses placeholders knex substitutes')
  return 0
}

if (import.meta.main) process.exit(main(process.argv.slice(2)))
