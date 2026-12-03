#!/usr/bin/env node
/**
 * WRM-07's scan: sol's own code cannot answer the chain writer's tenancy-scope question with a value
 * it already holds, and the seam cannot quietly go back to being optional.
 *
 * WHAT IT HOLDS, four rules.
 *
 *   1. A construction of `WormLedgerWriterDeps` inside `packages/sol/src` passes the identifier
 *      `solActiveScope` and nothing else.
 *   2. `isCanonicalWormSeam` judges by `===` against the one declaration of `solActiveScope`.
 *   3. The carried spelling `activeScopeTenantId` appears nowhere in sol, in either direction.
 *   4. `activeScope` and `acknowledgeUnscopedAuditAppends` are REQUIRED fields of
 *      `WormLedgerWriterDeps`.
 *
 * RULE 1 IS THE INVARIANT'S OWN AND ITS SUBJECT IS EMPTY TODAY, which is declared here rather than
 * discovered by the next reader. `packages/sol/src` holds no `new WormLedgerWriter` anywhere:
 * the writer is published and a host constructs it, and the only constructions in this repository
 * are in its own spec. So rule 1 cannot go red in this tree until something in sol builds a writer,
 * which WRM-03 does when `AuditLogService` takes one as a dependency. That is the same limit WRM-06's
 * anti-fork clause carries and it is stated for the same reason: a rule whose subject is absent is
 * worth having when the absence is temporary and named, and worth nothing when nobody says so.
 * Rules 2, 3 and 4 have subjects today, which is why this gate is not a placeholder.
 *
 * RULE 1'S SUBJECT IS `src` AND NOT THE TESTS, AND THAT IS A DECISION RATHER THAN AN ALLOWLIST.
 * WRM-07's own third and fourth mutants construct the writer with a seam that is deliberately not
 * `solActiveScope`: a posture table over all four members of `WormWriteScope` needs eleven such
 * constructions, and the spec that proves a host-supplied echo is reported as not canonical needs one
 * by definition. A rule covering the test tree would go red over the witnesses it exists to protect,
 * which is exactly what `check-ai-entrykey-no-joiner.mjs` measured about widening a subject until the
 * repair is a violation. Rule 3 does cover the tests, because the carried spelling is dead
 * everywhere and a spec reaching for it would be a spec of the hole.
 *
 * RULE 4 IS THE ONE THE COMPILER CANNOT DO ALONE, and it is the reason this file is not just rule 1.
 * The invariant's whole mechanism is that the seam is REQUIRED under `strict`, so a construction
 * omitting it is a compile error. That holds for every construction and says nothing about the
 * declaration: an edit adding one `?` to `activeScope` restores the carried hole in every host at
 * once, every construction still compiles, every test still passes, and the only thing that moves is
 * one character in a golden nobody is required to read as a security change. A text rule over the
 * declaration is cheap and is the only thing here that sees it.
 *
 * RULE 2 IS ABOUT THE MECHANISM AND NOT THE SPELLING. "Canonical" has to mean reference identity,
 * because a check comparing a function's NAME, or reading a property a host could set, reports
 * canonical for a seam that answers anything: inert-guard form two, one layer up from the echo this
 * invariant is about. So the rule requires `isCanonicalWormSeam`'s body to compare with `===` against
 * `solActiveScope`, and requires that identifier to be declared exactly once in the package.
 *
 * WHAT IT CANNOT DO. Rule 1 reads the property's VALUE as written, so a construction passing a local
 * alias of `solActiveScope` is reported and a construction passing a function that merely calls it is
 * reported too, which is correct in both cases and is strictly stronger than the invariant asks. What
 * it cannot see is a deps object assembled across statements, `const deps = {...}; deps.activeScope =
 * f`, which no property-position scan reaches; the compiler still requires the field, so the hole is
 * which value it gets and not whether it is there. And nothing here reaches a host's own package,
 * which is the residue WRM-07 names: the scan forbids the echo inside sol and the doctor reports a
 * host's substitution, and neither makes it impossible.
 *
 *   node scripts/check-worm-writer-scope-seam.mjs
 *   node scripts/check-worm-writer-scope-seam.mjs --self-test
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

const [major, minor] = process.versions.node.split('.').map(Number)
if (major < 24 || (major === 24 && minor < 2)) {
  console.error(
    `check-worm-writer-scope-seam: Node ${process.versions.node} is below the 24.2.0 floor this ` +
      `repository declares. 33 guards test \`import.meta.main\`, which begins to exist in 24.2.0, ` +
      `so below it a guard exits 0 having examined nothing. Refusing rather than passing.`
  )
  process.exit(2)
}

const ROOT = process.cwd()
const SRC = join('packages', 'sol', 'src')
const TESTS = join('packages', 'sol', 'tests')

/** The one module that declares the canonical seam, and the writer whose declaration rule 4 reads. */
export const SEAM_HOME = 'packages/sol/src/audit/sol_active_scope.ts'
export const WRITER = 'packages/sol/src/audit/worm_ledger_writer.ts'

/**
 * Blank comments and keep strings, which is the ordinary direction here. The subject is code, and
 * this file's own prose names every spelling the rules forbid, so a scan that read comments would go
 * red over its own documentation. Strings are kept because a seam written as a string is not a seam
 * at all and nothing below can match one.
 */
export function stripComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:])\/\/[^\n]*/g, '$1')
}

/** Rule 1: the value written in an `activeScope:` property position. */
const ACTIVE_SCOPE_PROPERTY = /\bactiveScope\s*:\s*([^,\n}]+)/g

/**
 * The one value in that position that is a TYPE and therefore cannot be a construction.
 *
 * RULE 1 COULD NOT TELL A DECLARATION FROM A CONSTRUCTION AND A PATH TEST WAS HIDING IT, which is
 * the correction of 2026-12-03. The rule skipped `worm_ledger_writer.ts` entirely, because that is
 * where `WormLedgerWriterDeps` declares the field and a declaration's value matches the same pattern
 * a construction's does. So the one file that could hold a construction of the writer beside its own
 * declaration was the one file rule 1 did not read, which is ISO-10's altitude argument in
 * miniature: an exclusion keyed on a path rather than on the thing being excused.
 *
 * WRM-03 IS WHAT FOUND IT. The chain's mechanics are one module with two subjects now, so
 * `ChainScopeDeps` declares the same field in `unpublished/chain_core.ts`, a second declaration the
 * path test did not cover, and rule 1 reported it as a construction answering the seam with
 * `() => WormWriteScope`.
 *
 * WHY THE SHAPE IS A SAFE DISCRIMINATOR AND NOT A SECOND GUESS. `() => WormWriteScope` in a VALUE
 * position is an arrow function returning the identifier `WormWriteScope`, which is a type and not a
 * value, so it does not compile: no construction can pass this text. Admitting exactly it therefore
 * lets the path exclusion go, which makes the rule STRONGER in the direction that matters, since
 * every file in `src` is judged now including the writer's own, and it holds however many modules
 * come to declare the seam.
 */
const SEAM_TYPE_ANNOTATION = '() => WormWriteScope'

/** Rule 3: the carried optional seam, dead in both directions. */
const CARRIED_SPELLING = /\bactiveScopeTenantId\b/g

export function violationsIn(path, source) {
  const code = stripComments(source)
  const out = []

  if (path.startsWith(SRC.split(sep).join('/'))) {
    ACTIVE_SCOPE_PROPERTY.lastIndex = 0
    let m
    while ((m = ACTIVE_SCOPE_PROPERTY.exec(code)) !== null) {
      const value = m[1].trim()
      if (value !== 'solActiveScope' && value !== SEAM_TYPE_ANNOTATION) {
        out.push(
          `${path}: rule 1, a construction inside sol answers the tenancy-scope seam with ` +
            `\`${value}\` rather than \`solActiveScope\`. Sol's own call sites cannot answer this ` +
            `question with a value they already hold: a seam returning the row's own tenant makes ` +
            `the writer compare a value against itself`
        )
      }
    }
  }

  CARRIED_SPELLING.lastIndex = 0
  if (CARRIED_SPELLING.test(code)) {
    out.push(
      `${path}: rule 3, the carried spelling \`activeScopeTenantId\` is back. It was ` +
        `\`() => string | undefined\` and optional, so three situations arrived as one \`undefined\` ` +
        `and all three were trusted; WRM-07 replaced it with a required closed union`
    )
  }

  if (path === SEAM_HOME) {
    const declarations = (code.match(/\bfunction\s+solActiveScope\b/g) ?? []).length
    if (declarations !== 1) {
      out.push(
        `${path}: rule 2, \`solActiveScope\` is declared ${declarations} time(s) and must be ` +
          `declared exactly once, because reference identity is what \`isCanonicalWormSeam\` means`
      )
    }
    const judge = /function\s+isCanonicalWormSeam[\s\S]*?\{([\s\S]*?)\n\}/.exec(code)
    if (judge === null) {
      out.push(`${path}: rule 2, \`isCanonicalWormSeam\` is not declared in the seam's own module`)
    } else if (!/\bseam\s*===\s*solActiveScope\b/.test(judge[1])) {
      out.push(
        `${path}: rule 2, \`isCanonicalWormSeam\` does not compare with \`===\` against ` +
          `\`solActiveScope\`. A check reading a name or a property reports canonical for a seam ` +
          `that answers anything, which is the inert guard one layer up from the echo`
      )
    }
  }

  if (path === WRITER) {
    for (const field of ['activeScope', 'acknowledgeUnscopedAuditAppends']) {
      if (new RegExp(`\\b${field}\\?\\s*:`).test(code)) {
        out.push(
          `${path}: rule 4, \`${field}\` is declared OPTIONAL on \`WormLedgerWriterDeps\`. One ` +
            `question mark restores the carried hole in every host at once, every construction ` +
            `still compiles and the only thing that moves is a character in a golden`
        )
      } else if (!new RegExp(`\\b${field}\\s*:`).test(code)) {
        out.push(
          `${path}: rule 4, \`${field}\` is not declared on \`WormLedgerWriterDeps\` at all, so ` +
            `the seam WRM-07 requires is gone rather than optional`
        )
      }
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

const WRITER_DECL = `
export interface WormLedgerWriterDeps {
  getDb: () => Promise<WormDb>
  activeScope: () => WormWriteScope
  acknowledgeUnscopedAuditAppends: boolean
}
`
const SEAM_DECL = `
export function solActiveScope(): WormWriteScope {
  return { kind: 'unscoped' }
}
export function isCanonicalWormSeam(seam: () => WormWriteScope): boolean {
  return seam === solActiveScope
}
`

const CASES = [
  ['a sol construction passing the canonical seam passes', 'new W({ activeScope: solActiveScope })', 0],
  [
    'a sol construction passing an inline echo fails, which is the invariant mutant',
    "new W({ activeScope: () => ({ kind: 'scoped', tenantId: row.tenantId }) })",
    1,
  ],
  ['a sol construction passing a local alias fails', 'new W({ activeScope: mySeam })', 1],
  ['a sol construction passing a call through fails', 'new W({ activeScope: () => solActiveScope() })', 1],
  [
    'the same echo in the TEST tree passes, because the mutants live there',
    "new W({ activeScope: () => ({ kind: 'scoped', tenantId: row.tenantId }) })",
    0,
    'packages/sol/tests/@guarantees/security/unit/worm_ledger_chain.spec.ts',
  ],
  [
    "the writer's own declaration is not a construction",
    'activeScope: () => WormWriteScope',
    0,
    WRITER,
    WRITER_DECL,
  ],
  // THE THREE CASES THE PATH TEST MADE UNNECESSARY AND THE SHAPE RULE MAKES REAL, added 2026-12-03.
  // Until then rule 1 skipped the writer's whole file, so "a declaration is not a construction" was
  // true of one PATH rather than of a shape, and a second module declaring the seam was reported as
  // a construction. The admission is the type's own text, which cannot appear in a value position
  // because `WormWriteScope` is a type and an arrow returning it does not compile.
  [
    'a SECOND module declaring the same seam is not a construction either',
    'export interface ChainScopeDeps {\n  activeScope: () => WormWriteScope\n}',
    0,
    'packages/sol/src/audit/unpublished/chain_core.ts',
  ],
  [
    "and a CONSTRUCTION in the writer's own file is judged now, which the path test excused",
    'const w = new WormLedgerWriter({ activeScope: mySeam })',
    1,
    WRITER,
    WRITER_DECL,
  ],
  [
    'a declaration with a different RETURN type is not admitted, so the shape is the rule',
    'activeScope: () => SomethingElse',
    1,
  ],
  ['a file naming no seam passes', 'const x = 1', 0],
  [
    'the carried spelling in src fails',
    'const active = this.deps.activeScopeTenantId?.()',
    1,
  ],
  [
    'the carried spelling in the tests fails too, because rule 3 is everywhere',
    'function writer(fake, activeScopeTenantId) {}',
    1,
    'packages/sol/tests/x.spec.ts',
  ],
  [
    'a comment naming the carried spelling is stripped, so this file can document it',
    '// activeScopeTenantId was the carried seam',
    0,
  ],
  [
    'a block comment naming an echo is stripped too',
    "/* activeScope: () => ({ kind: 'scoped' }) */",
    0,
  ],
  ['the seam home with both declarations passes', '', 0, SEAM_HOME, SEAM_DECL],
  [
    'a second declaration of the seam fails rule 2',
    `${SEAM_DECL}\nexport function solActiveScope(): WormWriteScope { return { kind: 'unscoped' } }`,
    1,
    SEAM_HOME,
  ],
  [
    'a judge comparing by NAME fails rule 2, which is the inert guard',
    `
export function solActiveScope(): WormWriteScope { return { kind: 'unscoped' } }
export function isCanonicalWormSeam(seam: () => WormWriteScope): boolean {
  return seam.name === 'solActiveScope'
}
`,
    1,
    SEAM_HOME,
  ],
  [
    'a judge reading a property a host could set fails rule 2 as well',
    `
export function solActiveScope(): WormWriteScope { return { kind: 'unscoped' } }
export function isCanonicalWormSeam(seam: () => WormWriteScope): boolean {
  return (seam as { seam?: string }).seam === 'sol:activeScope'
}
`,
    1,
    SEAM_HOME,
  ],
  [
    'a seam home with no judge at all fails rule 2',
    "export function solActiveScope(): WormWriteScope { return { kind: 'unscoped' } }",
    1,
    SEAM_HOME,
  ],
  [
    'an optional `activeScope` on the deps fails rule 4, which is the one-character hole',
    WRITER_DECL.replace('activeScope:', 'activeScope?:'),
    1,
    WRITER,
  ],
  [
    'an optional acknowledgement fails rule 4 too',
    WRITER_DECL.replace('acknowledgeUnscopedAuditAppends:', 'acknowledgeUnscopedAuditAppends?:'),
    1,
    WRITER,
  ],
  [
    'both fields gone fails rule 4 twice, naming each',
    'export interface WormLedgerWriterDeps {\n  getDb: () => Promise<WormDb>\n}',
    2,
    WRITER,
  ],
  [
    'rule 4 reads the writer only, so another file declaring an optional field of that name passes',
    'interface Other { activeScope?: () => WormWriteScope }',
    0,
    'packages/sol/src/audit/other.ts',
  ],
]

function selfTest() {
  let failures = 0
  for (const [name, source, expected, path = 'packages/sol/src/boot/audit_wiring.ts', extra] of CASES) {
    const got = violationsIn(path, extra === undefined ? source : `${extra}\n${source}`).length
    const ok = got === expected
    if (!ok) failures++
    console.log(`${ok ? 'ok   ' : 'FAIL '} ${name}  (violaciones: ${got}, esperadas: ${expected})`)
  }
  console.log(
    `\ncheck-worm-writer-scope-seam --self-test: ${CASES.length} caso(s), ${failures} fallo(s)`
  )
  process.exit(failures === 0 ? 0 : 1)
}

if (import.meta.main) {
  if (process.argv.includes('--self-test')) selfTest()
  const files = [...walk(join(ROOT, SRC)), ...walk(join(ROOT, TESTS))]
  const violations = []
  let constructions = 0
  for (const file of files) {
    const path = relative(ROOT, file).split(sep).join('/')
    const source = readFileSync(file, 'utf8')
    if (/\bactiveScope\s*:/.test(stripComments(source))) constructions += 1
    violations.push(...violationsIn(path, source))
  }
  for (const v of violations) console.log(`VIOLACION  ${v}`)
  console.log(
    `check-worm-writer-scope-seam: ${files.length} fichero(s) de sol, ` +
      `${constructions} fichero(s) escribiendo un seam, ${violations.length} violacion(es). ` +
      `La regla 1 juzga TODO fichero de src desde el 3-dic-2026, incluido el del writer: admite la ` +
      `ANOTACION de tipo por su forma en vez de excluir un path, asi que una segunda declaracion ` +
      `del seam pasa y una construccion en el fichero del writer ya no se excusa. Sigue sin sujeto ` +
      `de CONSTRUCCION en src (nada en sol construye un writer todavia; la segunda mitad de WRM-03 ` +
      `lo hara) y las reglas 2, 3 y 4 si lo tienen.`
  )
  process.exit(violations.length === 0 ? 0 : 1)
}
