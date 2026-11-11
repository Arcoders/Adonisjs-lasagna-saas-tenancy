#!/usr/bin/env node
/**
 * ISO-08's scan. The invariant's guard field asks for two things this file is: "a scan for
 * `RlsCatalogRow &` in production sources, and the scan for a `SELECT` built anywhere but from the
 * declaration".
 *
 * WHY A SCAN AND NOT THE TYPE, which is the whole reason this file exists beside a compiler. ISO-08's
 * mechanism is a mapped type over `keyof typeof RLS_CATALOG_COLUMNS`, and its own block is careful
 * about what that buys: a mapped type DERIVES where `Record<(typeof CLOSED)[number], V>` FORCES, so
 * the forcing is one-directional. The row type cannot gain a member the declaration lacks. Nothing
 * in the type system stops the other three directions, and each of them puts back the split where
 * `policyRoles` was lost in the first place:
 *
 *   1. `type Row = RlsCatalogRow & { policyRoles: readonly string[] }` compiles, and so does an
 *      interface extending it. The consumer then reads a field the projection does not produce, or
 *      reads a declared field at a type the decoder never returns.
 *   2. A second module writes its own `SELECT ... FROM pg_class` and decodes it by hand, which is
 *      exactly what the satellites `demands-conto-01` names were about to do and what ISO-06's
 *      publication of the probe exists to remove the reason for.
 *   3. The probe module itself hand-writes the projection beside the declaration, which is the state
 *      the carried module was in: five members on an interface, a `SELECT` list next to it, and
 *      `polroles` in neither.
 *
 * THE FOUR RULES.
 *
 * Rule 1, over every production module: no intersection with `RlsCatalogRow` and no interface
 * extending it. The row type is the whole shape or it is not the shape.
 *
 * Rule 2, over every production module: the catalog's own vocabulary appears in a READ only in the
 * probe module. `relrowsecurity`, `polroles` and the rest name columns whose only legitimate reader
 * is the declaration, so a literal carrying one anywhere else is a second catalog read being written.
 *
 * IT IS A READ AND NOT A MENTION, which the rule's first run over the real package corrected. ISO-08's
 * guard field asks for "the scan for a `SELECT` built anywhere but from the declaration", and the
 * first version fired on any literal naming any of the tokens, which made `SQLITE_NO_CATALOG`'s own
 * reason red for the sentence "there is no pg_class and no pg_policies to question". A reason that
 * names what it cannot read is not a second read, and a rule that pushed prose around to stay green
 * would be a naming taboo rather than a control. So a literal is a read when it also spells `SELECT`,
 * or when the module issues a `rawQuery` at all, which is the pair that catches a projection
 * assembled from several literals.
 *
 * Rule 3, inside the probe module: the query that reads `pg_class` interpolates
 * `buildCatalogProjection()`, and no literal in the module spells `AS "<field>"` for a field the
 * declaration carries. The field names are read from the declaration's own object literal rather
 * than from a list in this file, so the rule cannot drift from the thing it is about.
 *
 * Rule 4, inside the probe module: `RlsCatalogRow` is a mapped type over
 * `keyof typeof RLS_CATALOG_COLUMNS` and carries no member of its own. That is the mechanism ISO-08
 * claims, held mechanically rather than by a reader noticing.
 *
 * WHAT IT CANNOT SEE, and ISO-08's own guard field is honest about the same boundary. It does not
 * read SQL. A declared expression that is syntactically fine and semantically wrong, an aggregate
 * over the wrong correlation, is a thing only a real PostgreSQL can refuse, and this repository has
 * no integration tier yet. The scan holds the SHAPE of the arrangement, which is where the measured
 * defect lived.
 *
 * Run:   node scripts/check-rls-catalog-projection.mjs [--package <dir>]
 * Test:  node scripts/check-rls-catalog-projection.mjs --self-test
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

/** The module ISO-08 puts the declaration in, as a package-relative POSIX path. */
export const PROBE = 'src/isolation/rls_boot_probe.ts'

/** The declaration's name, the builder's name and the row type's name, all read from the source. */
export const DECLARATION = 'RLS_CATALOG_COLUMNS'
export const BUILDER = 'buildCatalogProjection'
export const ROW_TYPE = 'RlsCatalogRow'

/**
 * The catalog vocabulary rule 2 is about.
 *
 * Each entry is a column or a function whose only reader in this package is the declaration. They
 * are listed here rather than derived, because what the rule refuses is a SECOND place a catalog
 * read can be written, and a second read would name columns the declaration does not: deriving the
 * list from the declaration would make the rule blind to exactly the module it exists to find.
 */
export const CATALOG_TOKENS = [
  'relrowsecurity',
  'relforcerowsecurity',
  'polroles',
  'polqual',
  'polwithcheck',
  'pg_policies',
  'pg_policy',
  'attnotnull',
  'pg_has_role',
]

/** One path spelling, so a path from the disk and a path in this file compare. */
const norm = (p) => posix.normalize(String(p).replace(/\\/g, '/')).replace(/^\.\//, '')

const parse = (source, fileName) =>
  ts.createSourceFile(fileName, source, ts.ScriptTarget.ESNext, true, ts.ScriptKind.TS)

const lineOf = (sf, node) => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1

/** Every `.ts` module under a directory, as package-relative POSIX paths carrying `src/`. */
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
// The readers.
// ---------------------------------------------------------------------------------------------

/**
 * Rule 1's reader: every place a module widens or extends the row type.
 *
 * Both spellings are read because both compile and both do the same damage. An intersection is the
 * one ISO-08 names; a heritage clause is the one a reader reaches for when the intersection is
 * refused, and leaving it out would make the rule a speed bump.
 */
export function widensRowType(source, fileName = 'module.ts') {
  const sf = parse(source, fileName)
  const found = []
  const namesRowType = (node) =>
    ts.isTypeReferenceNode(node) && ts.isIdentifier(node.typeName) && node.typeName.text === ROW_TYPE
  const visit = (node) => {
    if (ts.isIntersectionTypeNode(node) && node.types.some(namesRowType)) {
      found.push({ kind: 'intersection', line: lineOf(sf, node) })
    }
    if (ts.isInterfaceDeclaration(node) && node.heritageClauses) {
      for (const clause of node.heritageClauses) {
        for (const type of clause.types) {
          if (ts.isIdentifier(type.expression) && type.expression.text === ROW_TYPE) {
            found.push({ kind: 'extends', line: lineOf(sf, node) })
          }
        }
      }
    }
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(sf, visit)
  return found
}

/** Rule 2's reader: every string or template literal, with its text and its line. */
export function literalsOf(source, fileName = 'module.ts') {
  const sf = parse(source, fileName)
  const found = []
  const visit = (node) => {
    if (ts.isStringLiteralLike(node) || ts.isTemplateExpression(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      found.push({ text: node.getText(sf), line: lineOf(sf, node) })
    }
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(sf, visit)
  return found
}

/** Every call of one named function or method in a module, with its line. */
export function callsNamed(source, name, fileName = 'module.ts') {
  const sf = parse(source, fileName)
  const found = []
  const visit = (node) => {
    if (
      ts.isCallExpression(node) &&
      ((ts.isIdentifier(node.expression) && node.expression.text === name) ||
        (ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === name))
    ) {
      found.push({ line: lineOf(sf, node) })
    }
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(sf, visit)
  return found
}

/**
 * The probe module's own shape: the declared field names, whether the catalog query interpolates the
 * builder, and whether the row type is the mapped type ISO-08 describes.
 *
 * It returns `fields: null` when the declaration is absent, which is a refusal rather than a pass:
 * a scan that reported clean over a module with no declaration in it would be green on the one edit
 * that removes the whole mechanism.
 */
export function probeShape(source, fileName = PROBE) {
  const sf = parse(source, fileName)
  let fields = null
  let interpolatesBuilder = false
  let rowTypeIsMapped = null
  const visit = (node) => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === DECLARATION
    ) {
      let initializer = node.initializer
      while (initializer && (ts.isAsExpression(initializer) || ts.isParenthesizedExpression(initializer))) {
        initializer = initializer.expression
      }
      if (initializer && ts.isObjectLiteralExpression(initializer)) {
        fields = initializer.properties
          .filter((p) => p.name !== undefined && (ts.isIdentifier(p.name) || ts.isStringLiteralLike(p.name)))
          .map((p) => p.name.text)
      }
    }
    if (ts.isTemplateExpression(node)) {
      for (const span of node.templateSpans) {
        const expression = span.expression
        if (
          ts.isCallExpression(expression) &&
          ts.isIdentifier(expression.expression) &&
          expression.expression.text === BUILDER
        ) {
          interpolatesBuilder = true
        }
      }
    }
    if (ts.isTypeAliasDeclaration(node) && node.name.text === ROW_TYPE) {
      rowTypeIsMapped = ts.isMappedTypeNode(node.type) && /keyof typeof /.test(node.type.getText(sf))
    }
    if (ts.isInterfaceDeclaration(node) && node.name.text === ROW_TYPE) {
      // An interface is never the mapped type, whatever its members say.
      rowTypeIsMapped = false
    }
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(sf, visit)
  return { fields, interpolatesBuilder, rowTypeIsMapped }
}

// ---------------------------------------------------------------------------------------------
// The package.
// ---------------------------------------------------------------------------------------------

export function readPackage(dir) {
  const src = join(dir, 'src')
  if (!existsSync(dir)) {
    return { error: `${dir} does not exist, and a run that read nothing would say nothing about ISO-08` }
  }
  if (!existsSync(src)) return { skip: `${norm(dir)} has no src/` }
  const modules = new Map()
  for (const rel of modulesUnder(src)) {
    modules.set(rel, readFileSync(join(dir, rel), 'utf8'))
  }
  return { label: norm(dir), dir, modules }
}

/**
 * The modules permitted the catalog vocabulary, each because it is a DECLARATION of a read rather
 * than a second answer to one.
 *
 * Rule 2 exempted exactly one file until 2026-11-03, the probe, on ISO-08's argument that one module
 * owns the vocabulary so a projection cannot be typed in one place and selected in another. ISO-15's
 * layer two is the case that argument did not anticipate: its own mechanism requires "one entry per
 * axis carrying the SQL that produces its observed set and the type of its recorded set, so an axis
 * cannot be typed without an expression feeding it". The SQL has to sit BESIDE the axis for that to
 * hold, and the axis is a declaration rather than a query: `runtime_role_shape.ts` issues nothing at
 * all, and the probe is what runs these statements, which is the same division ISO-08 itself draws
 * between `RLS_CATALOG_COLUMNS` and the query built from it.
 *
 * The map's value is the reason, so this set can only grow by somebody writing one.
 */
export const CATALOG_OWNER_REASONS = new Map([
  [
    PROBE,
    'ISO-08 own owner: the row type is a mapped type over the declaration and the projection is ' +
      'built by a function whose only input is that object, so the two cannot drift.',
  ],
  [
    'src/isolation/runtime_role_shape.ts',
    "ISO-15's layer two, which is a DECLARATION and issues nothing. Its own mechanism requires the " +
      'expression to sit beside the axis it feeds, so that an axis cannot be typed without one, ' +
      'which is the construct that makes the two-way set comparison impossible to write against a ' +
      'set nothing produced. The statements are run by the probe, which is the same split ISO-08 ' +
      'already has between its column declaration and the query built from it.',
  ],
])

/** The paths rule 2 does not judge, derived from the reasons so the two cannot disagree. */
export const CATALOG_OWNERS = new Set(CATALOG_OWNER_REASONS.keys())

export function judge(state) {
  const violations = []
  const { modules } = state

  for (const [path, source] of modules) {
    // Rule 1.
    for (const hit of widensRowType(source, path)) {
      violations.push(
        `rule 1: ${path}:${hit.line} ${hit.kind === 'intersection' ? 'intersects' : 'extends'} ` +
          `${ROW_TYPE}, which puts back the split between the row's shape and the projection that ` +
          `feeds it. Add the field to ${DECLARATION} instead, where the SQL that produces it lives`
      )
    }
    // Rule 2.
    if (!CATALOG_OWNERS.has(path)) {
      const queries = callsNamed(source, 'rawQuery', path).length > 0
      for (const literal of literalsOf(source, path)) {
        const named = CATALOG_TOKENS.filter((token) => literal.text.includes(token))
        const reads = /\bselect\b/i.test(literal.text) || queries
        if (named.length > 0 && reads) {
          violations.push(
            `rule 2: ${path}:${literal.line} names ${named.join(', ')} in a literal, which is a ` +
              `second catalog read. ${PROBE} owns that vocabulary, and ISO-06 publishes the probe so ` +
              `nothing has a reason to write another one`
          )
        }
      }
    }
  }

  const probeSource = modules.get(PROBE)
  if (probeSource === undefined) {
    violations.push(
      `rule 3: ${PROBE} is not in this package, so there is no declaration to hold the projection ` +
        `to and nothing here reports on ISO-08`
    )
    return { violations, counts: { modules: modules.size, fields: 0 } }
  }

  const shape = probeShape(probeSource, PROBE)
  if (shape.fields === null) {
    violations.push(
      `rule 3: ${PROBE} declares no ${DECLARATION} object literal. The row type, the SELECT list and ` +
        `every field's decoding all derive from it, so its absence is the mechanism being gone`
    )
    return { violations, counts: { modules: modules.size, fields: 0 } }
  }
  if (!shape.interpolatesBuilder) {
    violations.push(
      `rule 3: ${PROBE} does not interpolate ${BUILDER}() into a query, so whatever it selects is ` +
        `not built from ${DECLARATION}`
    )
  }
  for (const literal of literalsOf(probeSource, PROBE)) {
    for (const field of shape.fields) {
      if (literal.text.includes(`AS "${field}"`)) {
        violations.push(
          `rule 3: ${PROBE}:${literal.line} spells the alias AS "${field}" by hand. ${BUILDER} ` +
            `aliases every declared field to its own key, so a hand-written one is a projection ` +
            `written twice`
        )
      }
    }
  }
  if (shape.rowTypeIsMapped !== true) {
    violations.push(
      `rule 4: ${PROBE} does not declare ${ROW_TYPE} as a mapped type over keyof typeof ` +
        `${DECLARATION}. A hand-written member is the half of the drift ISO-08 measured, and it is ` +
        `the half the compiler can refuse`
    )
  }

  return { violations, counts: { modules: modules.size, fields: shape.fields.length } }
}

export function main(argv) {
  const chosen = subjects(argv, ROOT)
  if (chosen.error) {
    console.error(`check-rls-catalog-projection: ${chosen.error}`)
    process.exit(2)
  }
  // ISO-08'S SUBJECT IS THE KERNEL, for the reason written at the same place in
  // `check-rls-probe-choke.mjs` and measured on the same run. `subjects()` returns EVERY workspace
  // package when no `--package` is named, so the fallback below fired only in a tree with no
  // `packages/` directory, and the first satellite to land was judged for want of
  // `src/isolation/rls_boot_probe.ts`. A satellite declares no catalog field and reads no catalog,
  // so there was never a projection here to hold. The default subject is named now rather than
  // inferred, and `--package` still points the scan anywhere a caller asks.
  const namedAPackage = argv.some((a) => a === '--package' || a.startsWith('--package='))
  const dirs = namedAPackage ? chosen.dirs : [join(ROOT, 'packages', 'sol')]
  const violations = []
  const skipped = []
  let judged = 0
  for (const dir of dirs) {
    const state = readPackage(dir)
    if (state.error) {
      console.error(`check-rls-catalog-projection: ${state.error}`)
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
      `${state.label}: ${counts.fields} declared catalog field(s) over ${counts.modules} module(s)`
    )
  }
  for (const s of skipped) console.log(`not judged: ${s}`)
  if (judged === 0) {
    console.error(
      `check-rls-catalog-projection: judged no package, so this run reports nothing about ISO-08. ` +
        `${dirs.length} director${dirs.length === 1 ? 'y was' : 'ies were'} read and none has a src/`
    )
    process.exit(1)
  }
  if (violations.length > 0) {
    for (const line of violations) console.error(`ISO-08 ${line}`)
    console.error(
      `check-rls-catalog-projection: ${violations.length} violation(s) over ${judged} package(s)`
    )
    process.exit(1)
  }
  console.log(
    `check-rls-catalog-projection: ISO-08's declaration is the only catalog read over ${judged} package(s)`
  )
}

// ---------------------------------------------------------------------------------------------
// The self-test. Every rule is planted against a fixture package and watched going red, the exit
// codes are spawned because they live in the run block, and the LAST case is the real package.
// ---------------------------------------------------------------------------------------------

const CLEAN_PROBE = `const column = (sql, decode) => ({ sql, decode })
export const RLS_CATALOG_COLUMNS = {
  relation: column('c.relname', (raw) => String(raw)),
  rowSecurity: column('c.relrowsecurity', (raw) => raw === true),
  policyRoles: column(\`(SELECT json_agg(p.polroles) FROM pg_policies p)\`, (raw) => raw),
} as const
export type RlsCatalogRow = {
  readonly [K in keyof typeof RLS_CATALOG_COLUMNS]: unknown
}
export function buildCatalogProjection(): string {
  return Object.keys(RLS_CATALOG_COLUMNS).map((f) => \`\${RLS_CATALOG_COLUMNS[f].sql} AS "\${f}"\`).join(', ')
}
const CATALOG_SQL = \`SELECT \${buildCatalogProjection()} FROM pg_class c\`
export const sql = CATALOG_SQL
`

function fixture(scratch, name, modules) {
  const dir = join(scratch, name)
  for (const [rel, source] of Object.entries({ [PROBE]: CLEAN_PROBE, ...modules })) {
    const target = join(dir, rel)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, source, 'utf8')
  }
  return dir
}

function spawnSelf(args) {
  try {
    const out = execFileSync(process.execPath, [SELF, ...args], { encoding: 'utf8', stdio: 'pipe' })
    return { code: 0, out }
  } catch (error) {
    return {
      code: error.status ?? 1,
      out: `${error.stdout ?? ''}${error.stderr ?? ''}`,
    }
  }
}

function selfTest() {
  let cases = 0
  const failures = []
  const say = (what, ok, detail = '') => {
    cases++
    if (!ok) failures.push(`${what}${detail ? ` :: ${detail}` : ''}`)
  }

  // ---- The readers, in isolation. --------------------------------------------------------------
  say(
    'reader: an intersection with the row type is found',
    widensRowType(`type X = RlsCatalogRow & { extra: string }`).length === 1
  )
  say(
    'reader: an interface extending the row type is found, which is the spelling a refused intersection reaches for',
    widensRowType(`interface X extends RlsCatalogRow { extra: string }`)[0]?.kind === 'extends'
  )
  say(
    'reader: an intersection NOT naming the row type is left alone',
    widensRowType(`type X = Other & { extra: string }`).length === 0
  )
  say(
    'reader: a plain reference to the row type is not a widening',
    widensRowType(`function f(rows: readonly RlsCatalogRow[]): void {}`).length === 0
  )
  say(
    'reader: a template literal is a literal, because the catalog query is one',
    literalsOf('const q = `SELECT polroles FROM pg_policy`').length === 1
  )
  say(
    'reader: the declared fields are read off the object literal through the as const',
    JSON.stringify(probeShape(CLEAN_PROBE).fields) ===
      JSON.stringify(['relation', 'rowSecurity', 'policyRoles'])
  )
  say('reader: the builder interpolation is seen', probeShape(CLEAN_PROBE).interpolatesBuilder === true)
  say('reader: the mapped row type is seen', probeShape(CLEAN_PROBE).rowTypeIsMapped === true)
  say(
    'reader: an interface row type is not the mapped type, whatever its members say',
    probeShape(`export interface RlsCatalogRow { relation: string }`).rowTypeIsMapped === false
  )
  say(
    'reader: a module with no declaration answers null rather than an empty list',
    probeShape('export const nothing = 1').fields === null
  )

  const scratch = mkdtempSync(join(tmpdir(), 'iso08-scan-'))
  try {
    // ---- The judgement, rule by rule. ----------------------------------------------------------
    const clean = readPackage(fixture(scratch, 'clean', { 'src/other.ts': 'export const x = 1\n' }))
    say('judge: a clean package is clean', judge(clean).violations.length === 0, JSON.stringify(judge(clean).violations))
    say('judge: and it counted the three declared fields', judge(clean).counts.fields === 3)

    const intersected = readPackage(
      fixture(scratch, 'intersected', {
        'src/other.ts': 'import type { RlsCatalogRow } from "./isolation/rls_boot_probe.js"\ntype X = RlsCatalogRow & { policyRoles: readonly string[] }\nexport type Y = X\n',
      })
    )
    const intersectedOut = judge(intersected).violations
    say('judge: rule 1 refuses an intersection', intersectedOut.some((v) => v.startsWith('rule 1')), JSON.stringify(intersectedOut))

    const extended = readPackage(
      fixture(scratch, 'extended', {
        'src/other.ts': 'import type { RlsCatalogRow } from "./isolation/rls_boot_probe.js"\nexport interface X extends RlsCatalogRow { extra: string }\n',
      })
    )
    say('judge: rule 1 refuses an interface extending it', judge(extended).violations.some((v) => v.startsWith('rule 1')))

    const secondRead = readPackage(
      fixture(scratch, 'second-read', {
        'src/other.ts': 'export const q = `SELECT c.relrowsecurity FROM pg_class c`\n',
      })
    )
    const secondOut = judge(secondRead).violations
    say('judge: rule 2 refuses a second catalog read in another module', secondOut.some((v) => v.startsWith('rule 2')), JSON.stringify(secondOut))
    say('judge: and names the token it found', secondOut.some((v) => v.includes('relrowsecurity')))

    const unrelated = readPackage(
      fixture(scratch, 'unrelated', { 'src/other.ts': 'export const q = `SELECT 1 FROM users`\n' })
    )
    say('judge: rule 2 leaves an unrelated query alone', judge(unrelated).violations.length === 0)

    const prose = readPackage(
      fixture(scratch, 'prose', {
        'src/other.ts': 'export const why = `there is no pg_class and no pg_policies to question`\n',
      })
    )
    say(
      'judge: rule 2 leaves a REASON that names what it cannot read alone, which its first real run got wrong',
      judge(prose).violations.length === 0,
      JSON.stringify(judge(prose).violations)
    )

    const assembled = readPackage(
      fixture(scratch, 'assembled', {
        'src/other.ts':
          'export async function f(db: { rawQuery(s: string): Promise<void> }): Promise<void> {\n' +
          '  await db.rawQuery(`x` + `c.relrowsecurity`)\n}\n',
      })
    )
    say(
      'judge: rule 2 still catches a projection assembled from several literals, because the module issues a rawQuery',
      judge(assembled).violations.some((v) => v.startsWith('rule 2')),
      JSON.stringify(judge(assembled).violations)
    )

    const handBuilt = readPackage(
      fixture(scratch, 'hand-built', {
        [PROBE]: CLEAN_PROBE.replace(
          'const CATALOG_SQL = `SELECT ${buildCatalogProjection()} FROM pg_class c`',
          'const CATALOG_SQL = `SELECT c.relname AS "relation" FROM pg_class c`'
        ),
      })
    )
    const handOut = judge(handBuilt).violations
    say('judge: rule 3 refuses a projection the module spelled itself', handOut.some((v) => v.startsWith('rule 3')), JSON.stringify(handOut))
    say('judge: and it refuses both halves, the missing builder and the hand-written alias', handOut.filter((v) => v.startsWith('rule 3')).length === 2)

    const handWrittenRow = readPackage(
      fixture(scratch, 'hand-written-row', {
        [PROBE]: CLEAN_PROBE.replace(
          'export type RlsCatalogRow = {\n  readonly [K in keyof typeof RLS_CATALOG_COLUMNS]: unknown\n}',
          'export interface RlsCatalogRow {\n  readonly relation: string\n}'
        ),
      })
    )
    say('judge: rule 4 refuses a hand-written row type', judge(handWrittenRow).violations.some((v) => v.startsWith('rule 4')), JSON.stringify(judge(handWrittenRow).violations))

    const noDeclaration = readPackage(
      fixture(scratch, 'no-declaration', { [PROBE]: 'export const nothing = 1\n' })
    )
    say('judge: a probe module with no declaration is a violation and not a clean run', judge(noDeclaration).violations.length > 0)

    const noProbe = join(scratch, 'no-probe')
    mkdirSync(join(noProbe, 'src'), { recursive: true })
    writeFileSync(join(noProbe, 'src', 'other.ts'), 'export const x = 1\n', 'utf8')
    say('judge: a package with no probe module at all is a violation', judge(readPackage(noProbe)).violations.length > 0)

    // ---- The exit codes, which live in the run block, so these spawn. ---------------------------
    const cleanRun = spawnSelf(['--package', clean.dir])
    say('spawn: a clean package exits 0', cleanRun.code === 0, `${cleanRun.code} ${cleanRun.out}`)
    say('spawn: and says what it judged', cleanRun.out.includes('declared catalog field(s)'), cleanRun.out)

    const dirtyRun = spawnSelf(['--package', secondRead.dir])
    say('spawn: a violation exits 1', dirtyRun.code === 1, `${dirtyRun.code} ${dirtyRun.out}`)
    say('spawn: and prints the invariant id', dirtyRun.out.includes('ISO-08 rule 2'), dirtyRun.out)

    const missing = spawnSelf(['--package', join(scratch, 'does-not-exist')])
    say('spawn: a --package that does not exist refuses with exit 2', missing.code === 2, `${missing.code} ${missing.out}`)
    say('spawn: and says the run would otherwise say nothing about ISO-08', missing.out.includes('say nothing about ISO-08'), missing.out)

    const emptyDir = join(scratch, 'empty')
    mkdirSync(emptyDir, { recursive: true })
    const emptyRun = spawnSelf(['--package', emptyDir])
    say('spawn: a directory with no src/ is not judged, and a run that judged nothing exits 1', emptyRun.code === 1, `${emptyRun.code} ${emptyRun.out}`)
    say('spawn: and that refusal says it reports nothing about ISO-08', emptyRun.out.includes('reports nothing about ISO-08'), emptyRun.out)

    const badArg = spawnSelf(['--nonsense'])
    say('spawn: an argument it does not take refuses with exit 2 rather than judging something else', badArg.code === 2, `${badArg.code} ${badArg.out}`)

    // ---- The LAST case is the real package. ----------------------------------------------------
    const real = readPackage(join(ROOT, 'packages', 'sol'))
    if (real.skip || real.error) {
      say(`real: packages/sol is readable`, false, real.skip ?? real.error)
    } else {
      const realOut = judge(real)
      say('real: packages/sol holds all four rules', realOut.violations.length === 0, JSON.stringify(realOut.violations))
      // EIGHT SINCE ISO-14, and the number is here rather than left as `> 0` for the reason every
      // floor in this repository is: a declaration that silently SHRANK still holds all four rules,
      // because each rule is about where the SQL comes from and not about how much of it there is.
      // The eighth field is `scopeColumnPresent`, which ISO-14 needed before it could compare a
      // declared meaning against the column, since `bool_or` over an absent column is NULL and read
      // the same as a column that admits nulls.
      say('real: and its declaration carries eight fields', realOut.counts.fields === 8, String(realOut.counts.fields))
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }

  console.log(`check-rls-catalog-projection --self-test: ${cases} case(s), ${failures.length} failure(s)`)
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
