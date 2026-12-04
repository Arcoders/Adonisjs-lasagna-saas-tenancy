#!/usr/bin/env node
/**
 * EGR-03's scan: every predicate `safe_fetch.ts` imports from `url.ts` is published by `/egress`.
 *
 * WHAT IT IS FOR. The defect EGR-03 names is small and the class is not: `isLoopbackUrl` was
 * declared at `url.ts:387`, branched on by `safe_fetch.ts:445`, and exported by none of the twenty
 * entry points, so the AI bundle's `05-egress.md` prescribed a repair that imported it and the
 * repair did not compile. A published guard whose own predicates are private is the forgotten-export
 * class with a consequence attached, and the per-symbol judgement "should this helper be public"
 * is what produced it one helper at a time.
 *
 * THE SUBJECT IS DERIVED AND THAT IS THE WHOLE MECHANISM. The list of names this gate holds is read
 * off `safe_fetch.ts`'s own import declaration, so a predicate added to the guard tomorrow is in the
 * subject tomorrow with no edit here. A hand-written list of names would be a second copy of the
 * import list, which is `01-diagnosis.md`'s condition four and the shape `check-ai-invariant-7.mjs`
 * was found pinning in wave 8: a rule that names a spelling goes red on a refactor and green on the
 * defect. There is deliberately no allowlist and no ledger, because a row here could only ever say
 * "this predicate the guard branches on is not published", which is the violation itself.
 *
 * RULE 3 IS THE ONE THAT KEEPS THE DERIVATION TRUE, and it is not about names at all. The barrel
 * publishes `url.ts` with `export * from './url.js'`, which is why a new predicate "arrives already
 * covered" the way EGR-06's gate inherits a new entry from the `exports` map. Replace that star with
 * a named list and every rule above still passes while the property they rest on is gone: the next
 * predicate would have to be published by hand, which is the per-symbol judgement EGR-03 deletes. So
 * the star line is held directly. It is the sibling of `check-barrel-covers-modules.mjs`'s subject,
 * narrowed to the one barrel this invariant rests on.
 *
 * AND RULE 4 IS HERE BECAUSE AN EMPTY SUBJECT READS GREEN. If the import declaration is renamed,
 * moved or split, the derivation yields nothing and a gate judging nothing exits 0 with a cheerful
 * line, which is the `check-no-audit-forks.mjs` failure of wave 8: a clause that recognised the
 * generic spellings and not `T[]` reported nothing over 664 files and read as "no forks". A
 * derivation with no rows is a violation here, not a pass.
 *
 * WHAT IT CANNOT TELL. It judges the GOLDEN and therefore judges what api-extractor last recorded,
 * not what node will resolve at runtime; `check-api-report.mjs` is what holds the golden to the
 * source and this gate leans on it rather than repeating it. It also says nothing about a predicate
 * `safe_fetch.ts` does NOT import: `url.ts` exports eleven names and the guard branches on three, and
 * the other eight are published because the barrel is a star and not because this rule asked for it.
 * EGR-03's altitude claim is about the ones the guard uses, and that is the claim held here.
 *
 * Run:   node scripts/check-egress-predicates.mjs
 * Suite: node scripts/check-egress-predicates.mjs --self-test
 */
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import process from 'node:process'
import ts from 'typescript'

const ROOT = resolve(import.meta.dirname, '..')

/** The guard whose import list IS the subject. */
export const GUARD_MODULE = 'packages/sol/src/egress/safe_fetch.ts'

/** The module whose predicates have to be reachable. */
export const PREDICATE_MODULE = 'packages/sol/src/egress/url.ts'

/** The barrel that publishes them, and whose star line rule 3 holds. */
export const ENTRY_BARREL = 'packages/sol/src/egress/index.ts'

/** The golden that records what `/egress` publishes. */
export const ENTRY_GOLDEN = 'packages/sol/etc/sol.egress.api.md'

/** The specifier `safe_fetch.ts` reaches its predicates through, as the source writes it. */
export const PREDICATE_SPECIFIER = './url.js'

/**
 * The named bindings `safe_fetch.ts` imports from `url.ts`, read off the parse tree.
 *
 * Both halves are collected and reported apart. A value binding is EGR-03's own subject, the
 * predicate the guard branches on. A type binding is held too, because a published signature naming
 * a type the entry does not publish is `ae-forgotten-export` and ABI-08's subject one layer up, and
 * `resolvePinnedHttpsTarget` returns `PinnedHttpsTarget | string` on this very seam. Holding it here
 * costs nothing while it is green and names the right file when it is not.
 */
export function importedPredicates(source) {
  const sf = ts.createSourceFile('safe_fetch.ts', source, ts.ScriptTarget.ESNext, true)
  const values = []
  const types = []
  for (const statement of sf.statements) {
    if (!ts.isImportDeclaration(statement)) continue
    if (!ts.isStringLiteral(statement.moduleSpecifier)) continue
    if (statement.moduleSpecifier.text !== PREDICATE_SPECIFIER) continue
    const clause = statement.importClause
    if (!clause?.namedBindings || !ts.isNamedImports(clause.namedBindings)) continue
    for (const element of clause.namedBindings.elements) {
      // `import type { X }` marks the clause; `import { type X }` marks the element.
      const isType = clause.isTypeOnly || element.isTypeOnly
      ;(isType ? types : values).push(element.name.text)
    }
  }
  return { values, types }
}

/** Every name the golden records as exported, which is what `/egress` publishes. */
export function goldenExports(golden) {
  const names = new Set()
  const re =
    /^export\s+(?:declare\s+)?(?:abstract\s+)?(?:function|const|let|var|class|interface|type|enum|namespace)\s+([A-Za-z_$][\w$]*)/gm
  let match
  while ((match = re.exec(golden)) !== null) names.add(match[1])
  return names
}

/** Every name a module exports with a bare `export` keyword, for rule 2. */
export function moduleExports(source) {
  const sf = ts.createSourceFile('m.ts', source, ts.ScriptTarget.ESNext, true)
  const names = new Set()
  const exported = (node) =>
    ts.canHaveModifiers(node) &&
    (ts.getModifiers(node) ?? []).some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
  for (const statement of sf.statements) {
    if (!exported(statement)) continue
    if (ts.isVariableStatement(statement)) {
      for (const d of statement.declarationList.declarations) {
        if (ts.isIdentifier(d.name)) names.add(d.name.text)
      }
      continue
    }
    if (statement.name && ts.isIdentifier(statement.name)) names.add(statement.name.text)
  }
  return names
}

/** Whether the barrel reaches the predicate module with a star, which is rule 3's subject. */
export function barrelStarsPredicateModule(barrel) {
  const sf = ts.createSourceFile('index.ts', barrel, ts.ScriptTarget.ESNext, true)
  for (const statement of sf.statements) {
    if (!ts.isExportDeclaration(statement)) continue
    if (statement.exportClause !== undefined) continue // a named list, not a star
    if (!statement.moduleSpecifier || !ts.isStringLiteral(statement.moduleSpecifier)) continue
    if (statement.moduleSpecifier.text === PREDICATE_SPECIFIER) return true
  }
  return false
}

export function judge({ guard, predicates, barrel, golden }) {
  const violations = []
  const { values, types } = importedPredicates(guard)
  const published = goldenExports(golden)
  const declared = moduleExports(predicates)

  // Rule 4 first, because every rule below is vacuous without it.
  if (values.length === 0) {
    violations.push(
      `${GUARD_MODULE}  imports no value from ${PREDICATE_SPECIFIER}, so this gate derived an empty subject and would pass over anything. EGR-03's mechanism IS the import list; if the guard reaches its predicates another way now, this gate has to learn that way rather than report nothing`
    )
  }

  // Rule 1: the predicate the guard branches on is published by the entry.
  for (const name of values) {
    if (!published.has(name)) {
      violations.push(
        `${name}  is imported from ${PREDICATE_SPECIFIER} by ${GUARD_MODULE} and is not exported by /egress (${ENTRY_GOLDEN}). EGR-03: a satellite cannot need a predicate the guard uses and be unable to name it`
      )
    }
  }

  // Rule 1's type half, named apart so the message says which claim broke.
  for (const name of types) {
    if (!published.has(name)) {
      violations.push(
        `${name}  is imported as a TYPE from ${PREDICATE_SPECIFIER} by ${GUARD_MODULE} and is not exported by /egress (${ENTRY_GOLDEN}). A published signature on this seam names it, which is ABI-08's forgotten-export class`
      )
    }
  }

  // Rule 2: and the predicate module itself exports it, so the barrel's star can reach it.
  for (const name of [...values, ...types]) {
    if (!declared.has(name)) {
      violations.push(
        `${name}  is imported from ${PREDICATE_SPECIFIER} and ${PREDICATE_MODULE} does not export it under that name. The golden may still carry it through another module, which would mean two homes for one predicate`
      )
    }
  }

  // Rule 3: the star line, which is what makes rules 1 and 2 self-maintaining.
  if (!barrelStarsPredicateModule(barrel)) {
    violations.push(
      `${ENTRY_BARREL}  does not carry \`export * from '${PREDICATE_SPECIFIER}'\`. Every rule above can pass with a named list while the property they rest on is gone: the next predicate would be published by hand, which is the per-symbol judgement EGR-03 exists to delete`
    )
  }

  return { violations, values, types }
}

function read(relative) {
  const abs = join(ROOT, relative)
  return existsSync(abs) ? readFileSync(abs, 'utf8') : null
}

function realInputs() {
  return {
    guard: read(GUARD_MODULE),
    predicates: read(PREDICATE_MODULE),
    barrel: read(ENTRY_BARREL),
    golden: read(ENTRY_GOLDEN),
  }
}

function selfTest() {
  let cases = 0
  let failures = 0
  const say = (name, ok) => {
    cases += 1
    if (!ok) {
      failures += 1
      console.error(`  FAIL  ${name}`)
    }
  }

  const base = {
    guard: "import { isLoopbackUrl, type PinnedHttpsTarget } from './url.js'\n",
    predicates: 'export function isLoopbackUrl(v) {}\nexport interface PinnedHttpsTarget {}\n',
    barrel: "export * from './safe_fetch.js'\nexport * from './url.js'\n",
    golden: 'export function isLoopbackUrl(value: unknown): boolean;\nexport interface PinnedHttpsTarget {\n',
  }
  const red = (patch, needle) =>
    judge({ ...base, ...patch }).violations.some((v) => v.includes(needle))
  const green = (patch) => judge({ ...base, ...patch }).violations.length === 0

  say('the clean fixture is green', green({}))

  // Rule 1, which is the invariant's own mutant: a predicate imported and not published.
  say(
    "EGR-03's mutant: a predicate in the import list and not in the golden is red",
    red(
      {
        guard: "import { isLoopbackUrl, hostForms } from './url.js'\n",
        predicates: base.predicates + 'export function hostForms(h) {}\n',
      },
      'hostForms'
    )
  )
  say(
    'and it is red for the publication and not for the declaration',
    red(
      {
        guard: "import { isLoopbackUrl, hostForms } from './url.js'\n",
        predicates: base.predicates + 'export function hostForms(h) {}\n',
      },
      'is not exported by /egress'
    )
  )

  // The type half, reported apart.
  say(
    'a TYPE import missing from the golden is red, and says it is a type',
    red({ golden: 'export function isLoopbackUrl(value: unknown): boolean;\n' }, 'as a TYPE')
  )

  // Rule 2.
  say(
    'a name the predicate module does not export is red even when the golden carries it',
    red({ predicates: 'export interface PinnedHttpsTarget {}\n' }, 'does not export it under that name')
  )

  // Rule 3, the one that keeps the derivation honest.
  say(
    'a barrel that publishes url.ts by a NAMED list is red, though every name is still published',
    red(
      {
        barrel: "export * from './safe_fetch.js'\nexport { isLoopbackUrl } from './url.js'\n",
      },
      'does not carry'
    )
  )
  say(
    'a barrel with no line for url.ts at all is red',
    red({ barrel: "export * from './safe_fetch.js'\n" }, 'does not carry')
  )

  // Rule 4, the empty subject.
  say(
    'an import list with no value is red rather than vacuously green',
    red({ guard: "import { type PinnedHttpsTarget } from './url.js'\n" }, 'derived an empty subject')
  )
  say(
    'a guard that imports nothing from url.ts at all is red',
    red({ guard: "import { composeSignals } from './signals.js'\n" }, 'derived an empty subject')
  )

  // The things a grep would get wrong.
  say(
    'a predicate named only in PROSE is not an import, which a grep would take',
    green({ guard: base.guard + '// one day we will use hostForms(x)\n' })
  )
  say(
    'a predicate named only in a STRING is not an import either',
    green({ guard: base.guard + "const s = 'hostForms'\n" })
  )
  say(
    'an import of the same name from ANOTHER module is not this rule\'s subject',
    green({ guard: base.guard + "import { hostForms } from './other.js'\n" })
  )
  say(
    '`import type { X }` on the clause is read as a type, not a value',
    green({
      guard:
        "import { isLoopbackUrl } from './url.js'\nimport type { PinnedHttpsTarget } from './url.js'\n",
    })
  )

  // THE LAST CASE IS THE REAL PACKAGE, because a suite over fixtures proves the judgement is
  // consistent and never that it is about this repository.
  const inputs = realInputs()
  if (Object.values(inputs).some((v) => v === null)) {
    say('the real package has all four inputs', false)
  } else {
    const real = judge(inputs)
    say(
      `the real package is clean (${real.violations.join(' | ') || 'no violations'})`,
      real.violations.length === 0
    )
    say(
      `the real derivation is not empty (${real.values.length} value(s))`,
      real.values.length > 0
    )
  }

  console.log(`check-egress-predicates --self-test: ${cases} case(s), ${failures} failure(s)`)
  return failures === 0 ? 0 : 1
}

if (import.meta.main) {
  const [major, minor] = process.versions.node.split('.').map(Number)
  if (major < 24 || (major === 24 && minor < 2)) {
    console.error(
      `check-egress-predicates: node ${process.versions.node} does not have import.meta.main, so this guard would exit 0 having examined nothing. Needs >=24.2.0.`
    )
    process.exit(2)
  }

  if (process.argv.includes('--self-test')) process.exit(selfTest())

  const inputs = realInputs()
  for (const [name, value] of Object.entries(inputs)) {
    if (value === null) {
      console.error(
        `check-egress-predicates: refusing, the ${name} input is missing, so there is nothing to judge`
      )
      process.exit(2)
    }
  }

  const result = judge(inputs)
  console.log(
    `check-egress-predicates: ${result.values.length} predicate(s) and ${result.types.length} type(s) ` +
      `derived from ${GUARD_MODULE}'s import of ${PREDICATE_SPECIFIER}, judged against ${ENTRY_GOLDEN}`
  )
  for (const violation of result.violations) console.error(`VIOLATION  ${violation}`)
  if (result.violations.length > 0) {
    console.error(`check-egress-predicates: ${result.violations.length} violation(s)`)
    process.exit(1)
  }
  console.log(
    'check-egress-predicates: every predicate the guard branches on is published by /egress, and the barrel still reaches them with a star'
  )
}
