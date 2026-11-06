/**
 * ISO-17's scan: the query sol ships is the query that was measured, and nothing can emit a finding
 * the vocabulary has not declared.
 *
 * `06-isolation.md`'s ISO-17 rests on a 197-line catalog read that was written and broken and
 * rewritten against a live PostgreSQL on 2026-09-18, with four of its clauses added because a lens
 * measured a host getting WORSE without them. That body now ships inside
 * `packages/sol/src/isolation/tenant_keys.ts`, and a carried body with nothing holding it is the class
 * `WAVE-2-2026-10-31-the-carry.md`'s finding 3 names: a carried security guard was rewritten with every
 * gate green. This gate is what makes "carried verbatim" a control rather than a sentence in a
 * docblock.
 *
 * WHAT IT CANNOT DO, said first because ISO-17's guard field asks for it. The invariant wants the
 * fourteen planted shapes of `g6_mutants.mjs` RUN against the same query, each asserting its finding
 * kind by name. That needs a PostgreSQL and this tree has none, so the fault-injection tier is where
 * it lands and ISO-17's `spec` anchor stays declared debt. What rule 5 does instead is engine-free and
 * still worth having: every finding kind those measured shapes expect must be one the shipped
 * vocabulary can express, so a kind renamed or dropped here turns red against the evidence that
 * measured it.
 *
 * THE SOURCE IS READ AS SOURCE AND NOT FROM THE BUILD, which is a deliberate difference from
 * `check-rls-scope-choke.mjs`'s rules 4 and 5. That gate imports the renderer's OUTPUT, because what
 * it judges is a rendering. What this one judges is a literal, and importing it from the build would
 * mean judging whatever was compiled last: `npm run check` runs before `build:all` in the cadence of
 * `20-execution.md` section 5, so a stale build is the normal case rather than the exception, and a
 * carry check that passes over a stale copy of the body is worse than no carry check. The vocabulary
 * is read off the parse tree for the same reason `check-backoffice-sweeps.mjs` rule 4 gives: this
 * file's own docblock names finding kinds in order to explain them.
 *
 * THE FIVE RULES.
 *   1. THE CARRIED BODY IS THE MEASURED ONE. The gate re-derives `derivationV2` from the committed
 *      evidence, applies the two substitutions `tenant_keys.ts` declares, and compares the result
 *      byte for byte against the shipped literal. A hand edit to either side is red, and the diff is
 *      reported as the first differing line rather than as a whole-file mismatch.
 *   2. THE VOCABULARY AND THE QUERY AGREE IN BOTH DIRECTIONS. A kind the statement can emit with no
 *      row in `REFERENCE_FINDING_KINDS` is red, and a row naming a kind the statement cannot emit is
 *      red too. That second direction is the one a hand-maintained list never fails in.
 *   3. THE REFUSING PAIR IS THE EVIDENCE'S. `REFUSING` in the evidence names two kinds; promoting a
 *      third or demoting one of those two is a change to what refuses a boot, and it is red here
 *      rather than a `true` somebody flipped.
 *   4. THE SUBSTITUTIONS ARE PRESENT AND THE PROBE TABLE IS GONE. Rule 1 implies it, and this rule
 *      exists so the failure says which of the two went missing instead of printing a line number.
 *   5. EVERY MEASURED SHAPE IS STILL EXPRESSIBLE. See above. One rename is declared: V1 emitted
 *      `unique-key-without-tenant` and V2 emits `unique-key-fleet-wide`, and the mutants file names
 *      both because it ran against both versions.
 *
 * Run: `node scripts/check-tenant-keys.mjs`
 *      `node scripts/check-tenant-keys.mjs --self-test`
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import process from 'node:process'
import ts from 'typescript'

const ROOT = fileURLToPath(new URL('..', import.meta.url))

/** The module that carries the body, and the evidence it was carried from. */
export const CARRIER = 'packages/sol/src/isolation/tenant_keys.ts'
/**
 * Where the statement lives, which is NOT the carrier, and the reason is ISO-08's.
 *
 * ISO-08 gives the catalog field vocabulary one declaration and `rls_boot_probe.ts` is it: a literal
 * naming `attnotnull` anywhere else is a second catalog read, and `check-rls-catalog-projection.mjs`
 * refused this body by name on its first run here. So the carried statement sits beside ISO-15's axes
 * in the module that owns every statement this package issues, and the vocabulary and the verdict stay
 * in the carrier. Two files and one invariant, held together by rule 2 below.
 */
export const STATEMENT_HOME = 'packages/sol/src/isolation/rls_boot_probe.ts'
export const EVIDENCE = 'design/sol-build/_evidence/decision-17-2026-09-18/engine/derivation.mjs'
export const SHAPES = 'design/sol-build/_evidence/decision-17-2026-09-18/engine/g6_mutants.mjs'

/** The literal the carried body is bound to, which is also ISO-17's `derivation` anchor pattern. */
export const SQL_EXPORT = 'TENANT_KEY_DERIVATION_SQL'
/** ISO-17's `exhaustive` anchor pattern. */
export const VOCAB_EXPORT = 'REFERENCE_FINDING_KINDS'

/**
 * The two substitutions `tenant_keys.ts` declares, as the gate applies them to re-derive the body.
 *
 * They live here and in that module's docblock and nowhere else. A third substitution added to the
 * carrier without a row here turns rule 1 red, which is the whole point: the list of what MAY differ
 * from the measured body is a declaration, not a judgement made at the diff.
 */
// @sol-invariant ISO-17 scan
// ISO-17's scan half: the declared list of what MAY differ between the shipped statement and the body
// the referential-integrity pass measured. A third substitution added to the carrier without a row
// here turns rule 1 red, which is what makes "carried verbatim" a control. The fourteen planted
// shapes ISO-17's guard field asks for need a PostgreSQL this tree has not got, and that is the
// invariant's `spec` anchor rather than this one.
// THE PLACEHOLDERS ARE `?` AND NOT `$n`, corrected by finding 1 of the round of 2026-11-06. These
// three rows read `$1` to `$4` from the day they were written, and `$n` is PostgreSQL's placeholder
// syntax rather than knex's: knex substitutes `?` and `:name` only, counts what it substituted, and
// throws `Expected 4 bindings, saw 0` before reaching a socket, so the statement this gate was
// proving faithful to the evidence could not execute at all. The count is still three, because the
// shape of the licensed difference did not change, only its spelling; the carrier now binds the
// schema twice, since `?` is positional and the schema appears in two places.
export const SUBSTITUTIONS = [
  { from: "'__SCHEMA__.' || relname", to: "(? || '.' || relname)" },
  { from: "'__SCHEMA__'::regnamespace", to: '?::regnamespace' },
  {
    from: '    FROM public.sol_declared',
    to: '    FROM unnest(?::text[], ?::text[], ?::text[])\n           AS sol_declared(relname, tenant_col, tenant_null)',
  },
]
// @sol-invariant-end ISO-17

/** V1's name for the kind V2 renamed, so rule 5 does not report a rename as a missing kind. */
export const RENAMED_IN_V2 = { 'unique-key-without-tenant': 'unique-key-fleet-wide' }

/** Re-derive the measured body with the declared substitutions applied. */
export async function measuredBody(root = ROOT) {
  const url = `file:///${join(root, EVIDENCE).split('\\').join('/')}`
  const mod = await import(url)
  let sql = mod.derivationV2('__SCHEMA__', 'current_user')
  for (const { from, to } of SUBSTITUTIONS) sql = sql.replace(from, to)
  return { sql, refusing: [...mod.REFUSING] }
}

/** The kinds a statement can emit, read off its own SELECT literals. */
export const kindsEmittedBy = (sql) => [
  ...new Set([...sql.matchAll(/SELECT (?:DISTINCT )?'([a-z-]+)'/g)].map((m) => m[1])),
]

/**
 * The shipped body, taken from the source between the one template literal and the end of the file.
 *
 * The carrier's generator refuses to write a body containing a backtick, so the delimiters are
 * unambiguous and this needs no parser. A body that acquired one would fail here rather than silently
 * truncating, because the closing delimiter would then be found early and rule 1 would report the
 * difference.
 */
export function shippedBody(source) {
  const open = source.indexOf(`export const ${SQL_EXPORT} = \``)
  if (open === -1) return { error: `${STATEMENT_HOME} has no ${SQL_EXPORT} template literal` }
  const start = source.indexOf('`', open) + 1
  const end = source.indexOf('`', start)
  if (end === -1) return { error: `${SQL_EXPORT} has no closing delimiter` }
  return { sql: source.slice(start, end) }
}

/**
 * The vocabulary, off the parse tree: every key with its `refuses` value.
 *
 * An AST read and not a text match, because this gate's own docblock and the carrier's both name
 * finding kinds in prose, and a scan that counted those would agree with a vocabulary that had lost a
 * row.
 */
export function shippedVocabulary(source) {
  const file = ts.createSourceFile(CARRIER, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const out = new Map()
  let found = false
  const walk = (node) => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === VOCAB_EXPORT
    ) {
      found = true
      const literal = node.initializer
      const object =
        literal && ts.isAsExpression(literal) ? literal.expression : literal
      if (object && ts.isObjectLiteralExpression(object)) {
        for (const prop of object.properties) {
          if (!ts.isPropertyAssignment(prop)) continue
          const key = ts.isStringLiteralLike(prop.name)
            ? prop.name.text
            : prop.name.getText(file)
          let refuses
          if (ts.isObjectLiteralExpression(prop.initializer)) {
            for (const inner of prop.initializer.properties) {
              if (!ts.isPropertyAssignment(inner)) continue
              if (inner.name.getText(file) !== 'refuses') continue
              refuses = inner.initializer.kind === ts.SyntaxKind.TrueKeyword
            }
          }
          out.set(key.replace(/^'|'$/g, ''), refuses)
        }
      }
    }
    ts.forEachChild(node, walk)
  }
  walk(file)
  return { found, vocabulary: out }
}

/** The whole judgement, over an injectable root and reader so the self-test can patch either side. */
export async function judge(options = {}) {
  const { root = ROOT, read = (rel) => readFileSync(join(root, rel), 'utf8'), measured } = options
  const violations = []

  let carrier
  let home
  try {
    carrier = read(CARRIER)
    home = read(STATEMENT_HOME)
  } catch {
    return { violations: [`${CARRIER} or ${STATEMENT_HOME} is not readable, so ISO-17 ships nothing to judge`] }
  }

  const base = measured ?? (await measuredBody(root))
  const shipped = shippedBody(home)
  if (shipped.error) return { violations: [shipped.error] }

  // ---- Rule 1: the carried body is the measured one -------------------------------------------
  if (shipped.sql !== base.sql) {
    const want = base.sql.split('\n')
    const got = shipped.sql.split('\n')
    const at = want.findIndex((line, i) => got[i] !== line)
    violations.push(
      `rule 1: the body in ${STATEMENT_HOME} is not the one ${EVIDENCE} measured, first differing at line ` +
        `${at + 1} of the statement: measured ${JSON.stringify(want[at] ?? '(end)')}, shipped ` +
        `${JSON.stringify(got[at] ?? '(end)')}. ISO-17 rests on a query that was broken and rewritten ` +
        `against a live cluster, so an edit here is a change to a measurement and belongs in the ` +
        `evidence first`
    )
  }

  const emitted = kindsEmittedBy(shipped.sql)
  const { found, vocabulary } = shippedVocabulary(carrier)
  if (!found) {
    violations.push(`rule 2: ${CARRIER} declares no ${VOCAB_EXPORT}`)
    return { violations, emitted, vocabulary }
  }

  // ---- Rule 2: both directions -----------------------------------------------------------------
  for (const kind of emitted) {
    if (!vocabulary.has(kind)) {
      violations.push(
        `rule 2: the statement can emit "${kind}" and ${VOCAB_EXPORT} has no row for it, so that ` +
          `finding would reach a boot with no declared severity at all`
      )
    }
  }
  for (const kind of vocabulary.keys()) {
    if (!emitted.includes(kind)) {
      violations.push(
        `rule 2: ${VOCAB_EXPORT} declares "${kind}" and the statement cannot emit it, which is the ` +
          `direction a hand-kept list never fails in`
      )
    }
  }

  // ---- Rule 3: the refusing pair is the evidence's ---------------------------------------------
  const shippedRefusing = [...vocabulary.entries()].filter(([, r]) => r === true).map(([k]) => k)
  const missing = base.refusing.filter((k) => !shippedRefusing.includes(k))
  const extra = shippedRefusing.filter((k) => !base.refusing.includes(k))
  if (missing.length > 0) {
    violations.push(
      `rule 3: ${missing.join(', ')} refuses a boot in ${EVIDENCE} and is a doctor line here, so a ` +
        `host that holds the shape the referential-integrity pass measured would boot`
    )
  }
  if (extra.length > 0) {
    violations.push(
      `rule 3: ${extra.join(', ')} refuses a boot here and the evidence does not say it should. ` +
        `Every other kind is a shape a host can hold on purpose or cannot repair at all`
    )
  }

  // ---- Rule 4: the substitutions ----------------------------------------------------------------
  if (shipped.sql.includes('public.sol_declared')) {
    violations.push(
      `rule 4: the shipped body still reads public.sol_declared, the table the probes created for it. ` +
        `sol binds the declared subject as three arrays instead`
    )
  }
  for (const marker of ['unnest(?::text[], ?::text[], ?::text[])', '?::regnamespace']) {
    if (!shipped.sql.includes(marker)) {
      violations.push(`rule 4: the shipped body is missing the declared substitution \`${marker}\``)
    }
  }

  // ---- Rule 5: every measured shape is still expressible ----------------------------------------
  let shapes
  try {
    shapes = read(SHAPES)
  } catch {
    shapes = undefined
  }
  if (shapes === undefined) {
    violations.push(`rule 5: ${SHAPES} is not readable, so no measured shape can be checked`)
  } else {
    const expected = new Set(
      [...shapes.matchAll(/'((?:reference|unique|declared|relation|surrogate|exclusion)[a-z-]+)'/g)].map(
        (m) => m[1]
      )
    )
    for (const kind of expected) {
      const current = Object.hasOwn(RENAMED_IN_V2, kind) ? RENAMED_IN_V2[kind] : kind
      if (!vocabulary.has(current)) {
        violations.push(
          `rule 5: the planted shapes of ${SHAPES} expect "${kind}"${
            current === kind ? '' : ` (renamed to "${current}")`
          } and the shipped vocabulary cannot express it, so a shape measured against a live cluster ` +
            `on 2026-09-18 is one this build would answer nothing for`
        )
      }
    }
  }

  return { violations, emitted, vocabulary, refusing: shippedRefusing }
}

async function main() {
  const { violations, emitted, refusing } = await judge()
  for (const v of violations) console.error(`VIOLATION  ${v}`)
  console.log(
    `check-tenant-keys: ISO-17's body carried, ${emitted?.length ?? 0} finding kind(s), ` +
      `${refusing?.length ?? 0} refusing, ${violations.length} violation(s)`
  )
  if (violations.length > 0) process.exit(1)
}

async function selfTest() {
  let cases = 0
  const failures = []
  const say = (what, ok, detail = '') => {
    cases += 1
    if (!ok) failures.push(`${what}${detail ? `: ${detail}` : ''}`)
  }

  const real = readFileSync(join(ROOT, CARRIER), 'utf8')
  const realHome = readFileSync(join(ROOT, STATEMENT_HOME), 'utf8')
  const shapes = readFileSync(join(ROOT, SHAPES), 'utf8')
  const base = await measuredBody()

  /**
   * Judge a patched tree without touching the real one.
   *
   * THREE FILES AND NOT ONE, which the split ISO-08 forced made necessary and which is worth a line
   * here: the statement lives in the probe, the vocabulary in the carrier and the measured shapes in
   * the evidence, so a case has to say which of the three it is moving. An earlier version of this
   * harness supplied the carrier alone and every rule-1 case passed by reaching the unreadable-file
   * branch, which is a suite agreeing with itself.
   */
  const on = ({ carrier = real, home = realHome, shapeText = shapes } = {}) =>
    judge({
      measured: base,
      read: (rel) => {
        if (rel === CARRIER) return carrier
        if (rel === STATEMENT_HOME) return home
        if (rel === SHAPES) return shapeText
        throw new Error(`unexpected read of ${rel}`)
      },
    })

  // ---- The null run ----------------------------------------------------------------------------
  let out = await on()
  say('the real carrier is clean', out.violations.length === 0, JSON.stringify(out.violations))
  say('and it carries 16 kinds', out.emitted.length === 16, String(out.emitted?.length))
  say('two of which refuse', out.refusing.length === 2, JSON.stringify(out.refusing))

  // ---- Rule 1 -----------------------------------------------------------------------------------
  out = await on({
    home: realHome.replace(
      'JOIN pg_inherits i ON i.inhparent = f.relid',
      'JOIN pg_inherits i ON i.inhparent = f.root'
    ),
  })
  say('a one-token edit to the carried body is red', out.violations.some((v) => v.includes('rule 1')))
  say(
    'and rule 1 names the first differing line rather than the file',
    out.violations.some((v) => v.includes('first differing at line')),
    JSON.stringify(out.violations)
  )
  out = await on({ home: realHome.replace('ORDER BY 1, 2`', 'ORDER BY 1`') })
  say('a truncated tail is red', out.violations.some((v) => v.includes('rule 1')))

  // ---- Rule 2, both directions ------------------------------------------------------------------
  out = await on({ carrier: real.replace(/ {2}'reference-not-validated': \{[\s\S]*?\n {2}\},\n/, '') })
  say(
    'a kind the statement emits with no vocabulary row is red',
    out.violations.some((v) => v.includes('rule 2') && v.includes('reference-not-validated')),
    JSON.stringify(out.violations)
  )
  out = await on({
    carrier: real.replace(
      "  'reference-without-tenant': {",
      "  'reference-invented-here': {\n    refuses: false,\n    reads: 'x',\n  },\n  'reference-without-tenant': {"
    )
  })
  say(
    'a vocabulary row the statement cannot emit is red',
    out.violations.some((v) => v.includes('rule 2') && v.includes('reference-invented-here')),
    JSON.stringify(out.violations)
  )

  // ---- Rule 3 -----------------------------------------------------------------------------------
  out = await on({
    carrier: real.replace(
      "  'reference-without-tenant': {\n    refuses: true,",
      "  'reference-without-tenant': {\n    refuses: false,"
    )
  })
  say(
    'demoting a refusing kind to a doctor line is red',
    out.violations.some((v) => v.includes('rule 3') && v.includes('reference-without-tenant')),
    JSON.stringify(out.violations)
  )
  out = await on({
    carrier: real.replace(
      "  'unique-key-fleet-wide': {\n    refuses: false,",
      "  'unique-key-fleet-wide': {\n    refuses: true,"
    )
  })
  say(
    'promoting an inventory kind to a refusal is red',
    out.violations.some((v) => v.includes('rule 3') && v.includes('unique-key-fleet-wide')),
    JSON.stringify(out.violations)
  )

  // ---- Rule 4 -----------------------------------------------------------------------------------
  out = await on({
    home: realHome.replace(
      '    FROM unnest(?::text[], ?::text[], ?::text[])\n           AS sol_declared(relname, tenant_col, tenant_null)',
      '    FROM public.sol_declared'
    ),
  })
  say(
    'the probe table restored is red, and rule 4 says which substitution went',
    out.violations.some((v) => v.includes('rule 4') && v.includes('public.sol_declared')),
    JSON.stringify(out.violations)
  )

  // ---- Rule 5 -----------------------------------------------------------------------------------
  out = await on({ shapeText: `${shapes}\nconst extra = 'reference-measured-but-undeclared'\n` })
  say(
    'a measured shape the vocabulary cannot express is red',
    out.violations.some((v) => v.includes('rule 5') && v.includes('reference-measured-but-undeclared')),
    JSON.stringify(out.violations)
  )
  out = await on({ shapeText: shapes.replace(/unique-key-without-tenant/g, 'unique-key-fleet-wide') })
  say(
    "and V1's renamed kind does not read as a missing one",
    out.violations.length === 0,
    JSON.stringify(out.violations)
  )

  // ---- The readers themselves -------------------------------------------------------------------
  say(
    'the vocabulary is read off the parse tree and not from prose',
    shippedVocabulary("// 'reference-without-tenant' in a comment\nconst x = 1").vocabulary.size === 0
  )
  say(
    'a carrier with no vocabulary at all is red rather than empty-and-clean',
    (await on({ carrier: real.replace(`export const ${VOCAB_EXPORT} = {`, 'const OTHER = {') })).violations.some(
      (v) => v.includes('declares no')
    )
  )
  say(
    'a carrier with no statement is refused by name',
    (await on({ home: realHome.replace(`export const ${SQL_EXPORT} = \``, 'const OTHER = `') })).violations.some((v) =>
      v.includes('no TENANT_KEY_DERIVATION_SQL template literal')
    )
  )
  say('the evidence still exports what rule 1 re-derives', typeof base.sql === 'string' && base.sql.length > 5000)
  say('and its refusing pair is two', base.refusing.length === 2, JSON.stringify(base.refusing))
  say(
    'the carrier and the evidence both exist where the rules name them',
    existsSync(join(ROOT, CARRIER)) && existsSync(join(ROOT, EVIDENCE)) && existsSync(join(ROOT, SHAPES))
  )

  console.log(`check-tenant-keys --self-test: ${cases} case(s), ${failures.length} failure(s)`)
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
  if (process.argv.includes('--self-test')) await selfTest()
  else await main()
}
