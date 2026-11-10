/**
 * CTR-08's scan: a closed vocabulary is not opened with a bare `string`, and a posture is not
 * decided by an equality test.
 *
 * THE NAME IS WRONG AND IT KEEPS IT ON PURPOSE. This file was specified to fail on any
 * `Record<FailurePolicy, ...>` and tell the author to key the map on the array instead. The audit of
 * 2026-09-14 COMPILED that hazard rather than reading it (`AUDIT-2026-09-14.md`, finding 7) and
 * found the compiler does not produce it: a `Record` over a union opened with `(string & {})` still
 * refuses a map with a literal member missing, so a map keyed on the type stays exactly as total as
 * one keyed on the array, and the clause was, in CTR-08's own words, two re-keyings and no safety.
 * The first clause is retargeted here to the spelling that genuinely collapses. The file keeps its
 * name because `19-verification.md`'s VRF-03 table and sections 6 and 7 of `12-contracts.md` cite
 * it by name, and a gate that renames itself to match its best rule breaks three citations to spare
 * one reader a docblock.
 *
 * WHAT COLLAPSES AND WHAT DOES NOT, which is the whole of rules 1 and 2. Opening a vocabulary as
 * `'a' | 'b' | (string & {})` keeps every `Record` total and costs only `switch` exhaustiveness,
 * which the compiler reports itself because `assertNever` over the branded remainder does not
 * typecheck. Opening it as `'a' | 'b' | string` collapses the union to `string`: a `Record` over it
 * accepts `{}`, a `switch` has no remainder left to check, and NO compiler says a word. So the
 * branded opening is deliberately not a hit here, and the bare one is, in two positions.
 *
 * THE FOUR RULES, every one off the parse tree and none off a grep, because this file's own docblock
 * and four source docblocks spell the forbidden shapes out in prose in order to explain why they are
 * forbidden. A text match would report every explanation, and the cheap repair a reader reaches for
 * is deleting the explanation. `check-departed-relations.mjs` learned this on 2026-11-06 and
 * `check-tenant-cache-reads.mjs` was built with it on 2026-11-10.
 *
 *   1. NO EXPORTED VOCABULARY CARRIES A BARE `string` MEMBER. The vocabulary set is DERIVED and
 *      never listed: an exported type alias counts as a vocabulary when its type carries a string
 *      literal member or an indexed access over a `typeof` of an array, which is the
 *      `(typeof FAILURE_POLICIES)[number]` spelling CTR-08 ships. Both halves are needed, and the
 *      second is the one the invariant's own fourth mutant turns on: after CTR-08 the posture alias
 *      has no literal in it at all, so a derivation that looked only for literals would have gone
 *      blind to the one vocabulary this gate was written for on the very commit that landed it.
 *   2. NO UNION ANYWHERE NAMES ONE OF THOSE ALIASES BESIDE A BARE `string`. Rule 1 guards the
 *      declaration and this guards every use, which is where the old core actually did it:
 *      `types/config.ts:449` at `e861abd` widens its own exported `TenantResolverStrategy` inline as
 *      `Array<TenantResolverStrategy | string | TenantResolver>`, and
 *      `services/isolation/registry.ts:58` and `:85` do the same to `IsolationDriverName` in a
 *      parameter. An alias can be closed at its declaration and open at every call site.
 *   3. NO EQUALITY TEST AGAINST A POSTURE LITERAL. CTR-08 says "outside a `switch`", and no
 *      ancestry walk is needed to mean it: a `case` clause is not a binary expression, so a closed
 *      switch over the vocabulary is invisible to this rule by construction, and `===`, `!==`, `==`
 *      and `!=` against a member of the array are hits wherever they sit. The postures themselves
 *      are read from `FAILURE_POLICIES` rather than typed here, so a fourth member is covered with
 *      no edit to this file and a renamed member cannot leave a stale literal behind.
 *   4. THE VALIDATOR'S FIELD LIST MATCHES THE CONFIG INTERFACE, in both directions. This rule is
 *      BEYOND what CTR-08's text names, and it is here because nothing else in the repository would
 *      hold it. CTR-08's seventh construct is a boot validator whose accepted set is derived from
 *      the array, and `assert_config_vocabularies.ts` is that; what the invariant does not say is
 *      that such a validator also needs to know WHICH fields to check, and that list is a second
 *      vocabulary, of paths. A posture field added to `MultitenancyConfig` and forgotten there
 *      would typecheck, boot, and accept any string at all. The paths are resolved by walking the
 *      interface from `MultitenancyConfig` down, so they are the real dotted paths and not leaf
 *      names that happen to match.
 *
 * WHY TESTS AND DESIGN ARE OUT OF SUBJECT, stated rather than quietly skipped. A case asserting that
 * a posture reaches an event payload has to write the literal and compare it, which is rule 3's
 * shape and is exactly the assertion that makes the switches worth anything; `tracer_channels.spec.ts`
 * does it today. The numbered documents quote every forbidden spelling by design. So the subject is
 * `src/` under every package, which is also where every mechanism this gate protects lives.
 *
 * WHAT IT CANNOT DO, and the second bound is the larger one. It cannot see a vocabulary opened
 * through a generic parameter or an alias of an alias, because it resolves no types and runs no
 * checker. And rule 4 cannot see a posture field a SATELLITE adds, because `MultitenancyConfig`
 * extends `SatelliteConfigRegistry`, which is a module augmentation point no single file can
 * resolve: sol's validator checks the blocks sol declares, and a satellite's own posture is its own
 * to validate. Neither bound is closed by anything else in this repository today.
 *
 * Run:   node scripts/check-closed-record-keys.mjs
 * Suite: node scripts/check-closed-record-keys.mjs --self-test
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import process from 'node:process'
import ts from 'typescript'

const ROOT = join(import.meta.dirname, '..')
const PACKAGES = 'packages'

/** Where CTR-08's array lives. Rules 1 and 3 derive their subject from it rather than listing one. */
const CONTRACT = 'packages/sol/src/contracts/failure_policy.ts'

/** The alias rule 4 looks for in the config interface. */
const POSTURE_ALIAS = 'FailurePolicy'

/** The config interface rule 4 walks, and the root it walks from. */
const CONFIG = 'packages/sol/src/types/config.ts'
const CONFIG_ROOT_INTERFACE = 'MultitenancyConfig'

/** The boot validator whose field list rule 4 holds, and the binding it holds. */
const VALIDATOR = 'packages/sol/src/boot/assert_config_vocabularies.ts'
const VALIDATOR_BINDING = 'POSTURE_FIELDS'

/**
 * Directories a source scan must never enter.
 *
 * `build` is this package's own emitted declarations, and `etc` and `stubs` are generated or
 * templated text. A dot directory is tooling or a scratch tree, and one of them matters more than
 * the rest: a `packages/sol/.tmp-provider-wiring-<pid>/` left behind by a provider-wiring case holds
 * a VENDORED COPY of sol from before the change being judged. A scan that reads its own output and a
 * snapshot of its own past cannot tell a migration that has not happened from one that has.
 */
const SKIP_DIRS = new Set(['node_modules', 'build', 'coverage', 'etc', 'stubs'])

/** Every `.ts` file under a directory, recursively, as paths relative to it. */
export function walk(dir, root = dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory() && (SKIP_DIRS.has(entry.name) || entry.name.startsWith('.'))) continue
    const full = join(dir, entry.name)
    if (entry.isDirectory()) walk(full, root, out)
    else if (entry.name.endsWith('.ts')) out.push(relative(root, full).split(sep).join('/'))
  }
  return out
}

const parse = (path, source) =>
  ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)

const lineOf = (file, node) => file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1

/** The members of a type, whether or not it is a union, so a one member vocabulary is still one. */
const membersOf = (type) => (ts.isUnionTypeNode(type) ? type.types : [type])

const isStringLiteralMember = (type) =>
  ts.isLiteralTypeNode(type) && ts.isStringLiteral(type.literal)

// @sol-invariant CTR-08 scan
// CTR-08's retargeted first clause, which is the `| string` test and nothing else. The span is this
// predicate and not the rules that call it, because the whole correction the audit of 2026-09-14
// made lives here: a bare `string` keyword member collapses the union and is a hit, an intersection
// such as `string & {}` keeps every `Record` total and is NOT, and widening this predicate to any
// member whose text contains `string` would make the branded opening a false positive and the
// recommended spelling of discipline rule 12 a CI failure.
const isBareString = (type) => type.kind === ts.SyntaxKind.StringKeyword
// @sol-invariant-end CTR-08

/**
 * `(typeof SOME_ARRAY)[number]`, which is how a vocabulary declared from an array spells itself.
 *
 * The parentheses are part of the tree and not just of the text: `(typeof X)[number]` parses with a
 * `ParenthesizedTypeNode` between the indexed access and the type query, so a reader that looks for
 * the query directly finds nothing and goes blind to every array-declared vocabulary, which is
 * every vocabulary CTR-08 ships. Measured by this file's own suite on its first run.
 */
const unwrapParens = (type) => (ts.isParenthesizedTypeNode(type) ? unwrapParens(type.type) : type)

const isArrayElementAccess = (type) =>
  ts.isIndexedAccessTypeNode(type) &&
  ts.isTypeQueryNode(unwrapParens(type.objectType)) &&
  type.indexType.kind === ts.SyntaxKind.NumberKeyword

/**
 * The posture literals, read out of `FAILURE_POLICIES` rather than written down again.
 *
 * Returns undefined when the array is not there to read, which `main` turns into a refusal: a gate
 * whose subject has vanished must say so rather than pass over nothing, which is the R6 shape this
 * whole bundle is named after.
 */
export function readPostures(source) {
  const file = parse(CONTRACT, source)
  let found
  const visit = (node) => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === 'FAILURE_POLICIES'
    ) {
      let init = node.initializer
      if (init && ts.isAsExpression(init)) init = init.expression
      if (init && ts.isArrayLiteralExpression(init)) {
        const members = init.elements.filter(ts.isStringLiteral).map((x) => x.text)
        if (members.length === init.elements.length && members.length > 0) found = members
      }
      return
    }
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(file, visit)
  return found
}

/**
 * Rule 1's subject and rule 2's dictionary in one pass: the exported vocabularies of a source, and
 * which of them opened themselves with a bare `string`.
 */
export function readVocabularies(path, source) {
  const file = parse(path, source)
  const found = []
  for (const node of file.statements) {
    if (!ts.isTypeAliasDeclaration(node)) continue
    const exported = (node.modifiers ?? []).some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
    if (!exported) continue
    const members = membersOf(node.type)
    const vocabulary = members.some((m) => isStringLiteralMember(m) || isArrayElementAccess(m))
    if (!vocabulary) continue
    found.push({
      name: node.name.text,
      line: lineOf(file, node),
      openedWithBareString: members.some(isBareString),
    })
  }
  return found
}

/** Rule 2: every union naming one of `names` beside a bare `string`. */
export function readOpenUnions(path, source, names) {
  const file = parse(path, source)
  const found = []
  const visit = (node) => {
    if (ts.isUnionTypeNode(node)) {
      const named = node.types.filter(
        (t) => ts.isTypeReferenceNode(t) && ts.isIdentifier(t.typeName) && names.has(t.typeName.text)
      )
      if (named.length > 0 && node.types.some(isBareString)) {
        for (const t of named) found.push({ alias: t.typeName.text, line: lineOf(file, node) })
      }
    }
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(file, visit)
  return found
}

/** Rule 3: every equality test against one of `postures`. A `case` clause is not one of these. */
export function readEqualities(path, source, postures) {
  const file = parse(path, source)
  const operators = new Set([
    ts.SyntaxKind.EqualsEqualsEqualsToken,
    ts.SyntaxKind.ExclamationEqualsEqualsToken,
    ts.SyntaxKind.EqualsEqualsToken,
    ts.SyntaxKind.ExclamationEqualsToken,
  ])
  const found = []
  const visit = (node) => {
    if (ts.isBinaryExpression(node) && operators.has(node.operatorToken.kind)) {
      for (const side of [node.left, node.right]) {
        if (ts.isStringLiteral(side) && postures.has(side.text)) {
          found.push({ posture: side.text, line: lineOf(file, node) })
        }
      }
    }
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(file, visit)
  return found
}

/**
 * Rule 4, first direction: the real dotted paths of every config property typed `FailurePolicy`.
 *
 * Walks down from `MultitenancyConfig` through named interfaces and inline type literals, carrying
 * the key prefix, so what comes back is `resilience.redis.rateLimit` and not `rateLimit`. A name
 * already on the path is not re-entered, so a config interface that refers to itself terminates.
 */
export function readConfigPostureFields(source) {
  const file = parse(CONFIG, source)
  const interfaces = new Map()
  for (const node of file.statements) {
    if (ts.isInterfaceDeclaration(node)) interfaces.set(node.name.text, node.members)
  }
  const paths = []
  const namesOf = (type) =>
    ts.isUnionTypeNode(type)
      ? type.types
          .filter((t) => ts.isTypeReferenceNode(t) && ts.isIdentifier(t.typeName))
          .map((t) => t.typeName.text)
      : ts.isTypeReferenceNode(type) && ts.isIdentifier(type.typeName)
        ? [type.typeName.text]
        : []

  const walkMembers = (members, prefix, seen) => {
    for (const member of members) {
      if (!ts.isPropertySignature(member) || !member.type) continue
      const key =
        ts.isIdentifier(member.name) || ts.isStringLiteral(member.name)
          ? member.name.text
          : undefined
      if (key === undefined) continue
      const path = prefix === '' ? key : `${prefix}.${key}`
      const named = namesOf(member.type)
      if (named.includes(POSTURE_ALIAS)) {
        paths.push(path)
        continue
      }
      if (ts.isTypeLiteralNode(member.type)) {
        walkMembers(member.type.members, path, seen)
        continue
      }
      for (const name of named) {
        const nested = interfaces.get(name)
        if (nested && !seen.has(name)) walkMembers(nested, path, new Set([...seen, name]))
      }
    }
  }
  const root = interfaces.get(CONFIG_ROOT_INTERFACE)
  if (root) walkMembers(root, '', new Set([CONFIG_ROOT_INTERFACE]))
  return paths
}

/** Rule 4, second direction: the paths the validator says it checks. */
export function readListedPostureFields(source) {
  const file = parse(VALIDATOR, source)
  const paths = []
  const visit = (node) => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === VALIDATOR_BINDING &&
      node.initializer
    ) {
      const visitRow = (inner) => {
        if (ts.isPropertyAssignment(inner)) {
          const key =
            ts.isIdentifier(inner.name) || ts.isStringLiteral(inner.name)
              ? inner.name.text
              : undefined
          if (key === 'path' && ts.isStringLiteral(inner.initializer)) {
            paths.push(inner.initializer.text)
          }
        }
        ts.forEachChild(inner, visitRow)
      }
      visitRow(node.initializer)
      return
    }
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(file, visit)
  return paths
}

/**
 * Whether a walked path is production source of some package, which is this gate's whole subject.
 *
 * The shape is the one `main` builds, `packages/<name>/src/...`, and the suite's fixtures use it
 * verbatim for a reason the first run demonstrated: a subject test written against a shorter
 * spelling passed every fixture and matched NOTHING in the real tree, so the gate reported a clean
 * run over zero files. That is the shape of the defect this whole bundle is named after, produced
 * by the gate written to refuse it.
 */
const isSubject = (rel) => /^packages\/[^/]+\/src\//.test(rel)

/**
 * The four rules over a map of path to source.
 *
 * Two passes, because rule 2's dictionary is every exported vocabulary in the workspace and a union
 * in one package may name an alias declared in another.
 */
export function check(files, postures) {
  const violations = []
  const vocabularies = new Map()
  let judged = 0

  for (const [rel, source] of files) {
    if (!isSubject(rel)) continue
    judged++
    for (const vocabulary of readVocabularies(rel, source)) {
      vocabularies.set(vocabulary.name, rel)
      if (vocabulary.openedWithBareString) {
        violations.push(
          `rule 1  ${rel}:${vocabulary.line}  the exported vocabulary \`${vocabulary.name}\` carries a bare \`string\` member, which collapses the union to \`string\`: a \`Record\` over it accepts \`{}\` and a \`switch\` has no remainder to check. Use \`(string & {})\` if the intent is an open type, which keeps both, or keep it closed`
        )
      }
    }
  }

  const names = new Set(vocabularies.keys())
  for (const [rel, source] of files) {
    if (!isSubject(rel)) continue
    for (const open of readOpenUnions(rel, source, names)) {
      violations.push(
        `rule 2  ${rel}:${open.line}  a union names the vocabulary \`${open.alias}\` beside a bare \`string\`, which widens it at this site however closed its declaration in ${vocabularies.get(open.alias)} is`
      )
    }
    for (const equality of readEqualities(rel, source, postures)) {
      violations.push(
        `rule 3  ${rel}:${equality.line}  the posture \`${equality.posture}\` is decided by an equality test, so a member the test does not name falls silently into the other arm. A closed \`switch\` with \`assertNever\` is the shape CTR-08 asks for`
      )
    }
  }

  const config = files.get(CONFIG)
  const validator = files.get(VALIDATOR)
  if (config === undefined || validator === undefined) {
    violations.push(
      `rule 4  the config interface or the boot validator is not where this gate expects it (${CONFIG}, ${VALIDATOR}), so the field list is held against nothing`
    )
  } else {
    const declared = readConfigPostureFields(config)
    const listed = readListedPostureFields(validator)
    for (const path of declared) {
      if (!listed.includes(path)) {
        violations.push(
          `rule 4  ${CONFIG}  \`multitenancy.${path}\` is typed \`${POSTURE_ALIAS}\` and ${VALIDATOR_BINDING} does not list it, so a host can configure any string there and boot clean`
        )
      }
    }
    for (const path of listed) {
      if (!declared.includes(path)) {
        violations.push(
          `rule 4  ${VALIDATOR}  ${VALIDATOR_BINDING} lists \`multitenancy.${path}\`, which is not a \`${POSTURE_ALIAS}\` field of \`${CONFIG_ROOT_INTERFACE}\` any more, so the validator is checking a path that is gone`
        )
      }
    }
  }

  return { violations, judged, vocabularies: names.size }
}

function main() {
  const base = join(ROOT, PACKAGES)
  if (!existsSync(base)) {
    console.error(`check-closed-record-keys: ${PACKAGES}/ is not there, so there is nothing to judge`)
    process.exit(2)
  }
  const files = new Map(
    walk(base).map((rel) => [`${PACKAGES}/${rel}`, readFileSync(join(base, rel), 'utf8')])
  )
  const contract = files.get(CONTRACT)
  const postures = contract === undefined ? undefined : readPostures(contract)
  if (postures === undefined) {
    console.error(
      `check-closed-record-keys: \`FAILURE_POLICIES\` could not be read from ${CONTRACT}, so rule 3 has no subject. ` +
        'Refusing rather than reporting a rule that did not run.'
    )
    process.exit(2)
  }
  const { violations, judged, vocabularies } = check(files, new Set(postures))
  console.log(
    `${PACKAGES}: ${judged} production file(s) judged of ${files.size} walked, ` +
      `${vocabularies} exported vocabular(ies) derived, ${postures.length} posture(s) read from the array`
  )
  for (const line of violations) console.log(`VIOLACION  ${line}`)
  if (violations.length > 0) {
    console.log(`check-closed-record-keys: ${violations.length} violation(s)`)
    process.exit(1)
  }
  console.log(
    'check-closed-record-keys: no vocabulary is opened with a bare `string` and no posture is decided by an equality test'
  )
}

// ---------------------------------------------------------------------------------------------
// The suite.
// ---------------------------------------------------------------------------------------------

function selfTest() {
  let passed = 0
  let failed = 0
  const ok = (name, condition) => {
    if (condition) passed++
    else {
      failed++
      console.log(`FALLO  ${name}`)
    }
  }
  const POSTURES = new Set(['fail-closed', 'fail-open', 'fail-open-announced'])
  const fires = (result, rule) => result.violations.some((x) => x.startsWith(rule))
  const SRC = 'packages/sol/src/x.ts'

  /** Every run needs rule 4's two files coherent, or its own violations drown the case under test. */
  const withRule4 = (entries) =>
    new Map([
      [CONFIG, 'export interface MultitenancyConfig { a?: string }'],
      [VALIDATOR, 'export const POSTURE_FIELDS = []'],
      ...entries,
    ])
  const run = (entries) => check(withRule4(entries), POSTURES)

  // --- readPostures ---------------------------------------------------------------------------
  ok(
    'readPostures: the three members come off the `as const` array',
    JSON.stringify(
      readPostures("export const FAILURE_POLICIES = ['fail-closed', 'fail-open', 'x'] as const")
    ) === JSON.stringify(['fail-closed', 'fail-open', 'x'])
  )
  ok(
    'readPostures: it reads the array without the `as const` too',
    readPostures("export const FAILURE_POLICIES = ['a']")?.length === 1
  )
  ok(
    'readPostures: a renamed array is unreadable rather than guessed at',
    readPostures("export const POLICIES = ['a'] as const") === undefined
  )
  ok(
    'readPostures: an array with a computed member is not read, because the gate cannot know it',
    readPostures('export const FAILURE_POLICIES = [SOME] as const') === undefined
  )
  ok(
    'readPostures: an empty array is not a vocabulary',
    readPostures('export const FAILURE_POLICIES = [] as const') === undefined
  )
  ok('readPostures: a source without the array at all', readPostures('const a = 1') === undefined)

  // --- readVocabularies -----------------------------------------------------------------------
  const v = (src) => readVocabularies(SRC, src)
  ok(
    'readVocabularies: a union of string literals is a vocabulary',
    v("export type A = 'a' | 'b'").length === 1
  )
  ok(
    'readVocabularies: a single string literal is a one member vocabulary',
    v("export type A = 'a'").length === 1
  )
  ok(
    'readVocabularies: `(typeof ARR)[number]` is a vocabulary with no literal in sight',
    v('export type A = (typeof ARR)[number]').length === 1
  )
  ok(
    'readVocabularies: a NON-exported alias is not subject',
    v("type A = 'a' | 'b' | string").length === 0
  )
  ok('readVocabularies: a union of numbers is not a vocabulary', v('export type A = 1 | 2').length === 0)
  ok(
    'readVocabularies: an interface is not an alias',
    v('export interface A { b: string }').length === 0
  )
  ok(
    'readVocabularies: the bare opening is recorded',
    v("export type A = 'a' | string")[0]?.openedWithBareString === true
  )
  ok(
    'readVocabularies: the BRANDED opening is not recorded, because it collapses nothing',
    v("export type A = 'a' | (string & {})")[0]?.openedWithBareString === false
  )
  ok(
    'readVocabularies: `(typeof ARR)[number] | string` is the fourth mutant and is recorded',
    v('export type A = (typeof ARR)[number] | string')[0]?.openedWithBareString === true
  )
  ok(
    'readVocabularies: `[string]` on an indexed access is not the element spelling',
    v("export type A = (typeof ARR)['length']").length === 0
  )
  ok('readVocabularies: the alias name comes back', v("export type Pol = 'a'")[0]?.name === 'Pol')

  // --- rule 1 ---------------------------------------------------------------------------------
  ok('rule 1: the bare opening of an exported vocabulary fires', fires(run([[SRC, "export type A = 'a' | string"]]), 'rule 1'))
  ok(
    'rule 1: the branded opening does NOT fire, which is the fourth mutant\'s null arm',
    !fires(run([[SRC, "export type A = 'a' | (string & {})"]]), 'rule 1')
  )
  ok(
    'rule 1: a closed vocabulary is silent',
    !fires(run([[SRC, "export type A = 'a' | 'b'"]]), 'rule 1')
  )
  ok(
    'rule 1: the post-CTR-08 spelling of the posture alias is silent',
    !fires(run([[SRC, 'export type A = (typeof FAILURE_POLICIES)[number]']]), 'rule 1')
  )
  ok(
    'rule 1: the array-declared vocabulary opened with a bare string fires',
    fires(run([[SRC, 'export type A = (typeof FAILURE_POLICIES)[number] | string']]), 'rule 1')
  )
  ok(
    'rule 1: a file OUTSIDE `src/` is not subject',
    !fires(run([['packages/sol/tests/x.spec.ts', "export type A = 'a' | string"]]), 'rule 1')
  )
  ok(
    'rule 1: the forbidden spelling inside a COMMENT is invisible',
    !fires(run([[SRC, "// export type A = 'a' | string\nexport type A = 'a'"]]), 'rule 1')
  )
  ok(
    'rule 1: the forbidden spelling inside a STRING is invisible',
    !fires(run([[SRC, 'export const why = "type A = \'a\' | string"']]), 'rule 1')
  )

  // --- rule 2 ---------------------------------------------------------------------------------
  const twoFiles = (use) => [
    ['packages/sol/src/vocab.ts', "export type Pol = 'a' | 'b'"],
    ['packages/sol/src/use.ts', use],
  ]
  ok(
    'rule 2: a union widening the alias at a use site fires',
    fires(run(twoFiles('export type L = Array<Pol | string>')), 'rule 2')
  )
  ok(
    'rule 2: it fires on a parameter position too, which is where the old core did it',
    fires(run(twoFiles('export function f(x: Pol | string): void {}')), 'rule 2')
  )
  ok(
    'rule 2: the alias beside `undefined` is not a widening',
    !fires(run(twoFiles('export type L = Pol | undefined')), 'rule 2')
  )
  ok(
    'rule 2: the alias beside `(string & {})` is not a widening',
    !fires(run(twoFiles('export type L = Pol | (string & {})')), 'rule 2')
  )
  ok(
    'rule 2: a union of a NON-vocabulary name beside a string is not subject',
    !fires(run([['packages/sol/src/use.ts', 'export type L = Other | string']]), 'rule 2')
  )
  ok(
    'rule 2: the alias is reached across packages, which is what the two passes are for',
    fires(
      run([
        ['packages/sol/src/vocab.ts', "export type Pol = 'a'"],
        ['packages/ai/src/use.ts', 'export type L = Pol | string'],
      ]),
      'rule 2'
    )
  )
  ok(
    'rule 2: a vocabulary used closed is silent',
    !fires(run(twoFiles('export type L = Pol | number')), 'rule 2')
  )
  ok(
    'rule 2: the message names the declaring file so the reader knows where the alias lives',
    run(twoFiles('export type L = Pol | string')).violations.some((x) =>
      x.includes('packages/sol/src/vocab.ts')
    )
  )

  // --- rule 3 ---------------------------------------------------------------------------------
  const eq = (src) => readEqualities(SRC, src, POSTURES)
  ok('readEqualities: `===` against a posture is a hit', eq("if (p === 'fail-open') {}").length === 1)
  ok('readEqualities: `!==` is a hit', eq("if (p !== 'fail-open') {}").length === 1)
  ok('readEqualities: `==` is a hit', eq("if (p == 'fail-open') {}").length === 1)
  ok('readEqualities: `!=` is a hit', eq("if (p != 'fail-open') {}").length === 1)
  ok(
    'readEqualities: the literal on the LEFT is a hit too',
    eq("if ('fail-open' === p) {}").length === 1
  )
  ok(
    'readEqualities: a CASE CLAUSE is not an equality test, so a closed switch is invisible',
    eq("switch (p) { case 'fail-open': break }").length === 0
  )
  ok(
    'readEqualities: a string that is not a posture is not a hit',
    eq("if (p === 'fail-sideways') {}").length === 0
  )
  ok(
    'readEqualities: a posture in a COMMENT is invisible',
    eq("// p === 'fail-open'\nconst a = 1").length === 0
  )
  ok(
    'readEqualities: the posture as a VALUE rather than a comparison is not a hit',
    eq("const p = 'fail-open'").length === 0
  )
  ok(
    'readEqualities: a nested equality inside a call argument is still a hit',
    eq("f(p === 'fail-closed')").length === 1
  )
  ok('rule 3: it fires through check()', fires(run([[SRC, "if (p === 'fail-open') {}"]]), 'rule 3'))
  ok(
    'rule 3: a closed switch over all three members is silent',
    !fires(
      run([
        [
          SRC,
          "switch (p) { case 'fail-closed': case 'fail-open': case 'fail-open-announced': break }",
        ],
      ]),
      'rule 3'
    )
  )
  ok(
    'rule 3: a test file is not subject, because its assertions have to write the literal',
    !fires(run([['packages/sol/tests/x.spec.ts', "assert.equal(p, 'fail-open')\nif (p === 'fail-open') {}"]]), 'rule 3')
  )
  ok(
    'rule 3: the postures come from the ARRAY, so a fourth member is covered with no edit here',
    readEqualities(SRC, "if (p === 'fail-quietly') {}", new Set(['fail-quietly'])).length === 1
  )

  // --- readConfigPostureFields ----------------------------------------------------------------
  const cfg = (src) => readConfigPostureFields(src)
  ok(
    'readConfigPostureFields: a top-level posture field resolves to its own key',
    JSON.stringify(
      cfg(`export interface ${CONFIG_ROOT_INTERFACE} { p?: ${POSTURE_ALIAS} }`)
    ) === JSON.stringify(['p'])
  )
  ok(
    'readConfigPostureFields: it walks a named interface and carries the prefix',
    JSON.stringify(
      cfg(
        `export interface R { rateLimit?: ${POSTURE_ALIAS} }\nexport interface ${CONFIG_ROOT_INTERFACE} { resilience?: R }`
      )
    ) === JSON.stringify(['resilience.rateLimit'])
  )
  ok(
    'readConfigPostureFields: it walks an INLINE type literal, which is the real shape here',
    JSON.stringify(
      cfg(
        `export interface R { redis?: { rateLimit?: ${POSTURE_ALIAS} } }\nexport interface ${CONFIG_ROOT_INTERFACE} { resilience?: R }`
      )
    ) === JSON.stringify(['resilience.redis.rateLimit'])
  )
  ok(
    'readConfigPostureFields: a posture in a union position is still a posture field',
    cfg(
      `export interface ${CONFIG_ROOT_INTERFACE} { p?: ${POSTURE_ALIAS} | undefined }`
    ).length === 1
  )
  ok(
    'readConfigPostureFields: a field of another type is not one',
    cfg(`export interface ${CONFIG_ROOT_INTERFACE} { p?: string }`).length === 0
  )
  ok(
    'readConfigPostureFields: an interface NOT reachable from the root is not walked',
    cfg(
      `export interface Orphan { p?: ${POSTURE_ALIAS} }\nexport interface ${CONFIG_ROOT_INTERFACE} { a?: string }`
    ).length === 0
  )
  ok(
    'readConfigPostureFields: a self-referential interface terminates',
    cfg(
      `export interface ${CONFIG_ROOT_INTERFACE} { self?: ${CONFIG_ROOT_INTERFACE}; p?: ${POSTURE_ALIAS} }`
    ).length === 1
  )
  ok(
    'readConfigPostureFields: a missing root interface yields nothing rather than throwing',
    cfg('export interface Other { a?: string }').length === 0
  )

  // --- readListedPostureFields ----------------------------------------------------------------
  const listed = (src) => readListedPostureFields(src)
  ok(
    'readListedPostureFields: the path strings come off the rows',
    JSON.stringify(
      listed(`export const ${VALIDATOR_BINDING} = [{ path: 'a.b', read: () => undefined }]`)
    ) === JSON.stringify(['a.b'])
  )
  ok(
    'readListedPostureFields: two rows come back in order',
    listed(`export const ${VALIDATOR_BINDING} = [{ path: 'a' }, { path: 'b' }]`).length === 2
  )
  ok(
    'readListedPostureFields: it reads through an `as const` and a type annotation',
    listed(
      `export const ${VALIDATOR_BINDING}: readonly X[] = [{ path: 'a.b' }] as const`
    ).length === 1
  )
  ok(
    'readListedPostureFields: a differently named binding is not read',
    listed("export const OTHER = [{ path: 'a.b' }]").length === 0
  )
  ok(
    'readListedPostureFields: a non-literal path is not guessed at',
    listed(`export const ${VALIDATOR_BINDING} = [{ path: SOME }]`).length === 0
  )

  // --- rule 4 ---------------------------------------------------------------------------------
  const rule4 = (config, validator) =>
    check(
      new Map([
        [CONFIG, config],
        [VALIDATOR, validator],
      ]),
      POSTURES
    )
  ok(
    'rule 4: a posture field the validator does not list fires',
    fires(
      rule4(
        `export interface ${CONFIG_ROOT_INTERFACE} { p?: ${POSTURE_ALIAS} }`,
        `export const ${VALIDATOR_BINDING} = []`
      ),
      'rule 4'
    )
  )
  ok(
    'rule 4: THE REVERSE ARM FIRES when the validator lists a path that is gone',
    fires(
      rule4(
        `export interface ${CONFIG_ROOT_INTERFACE} { a?: string }`,
        `export const ${VALIDATOR_BINDING} = [{ path: 'p' }]`
      ),
      'rule 4'
    )
  )
  ok(
    'rule 4: a matching pair is silent',
    !fires(
      rule4(
        `export interface ${CONFIG_ROOT_INTERFACE} { p?: ${POSTURE_ALIAS} }`,
        `export const ${VALIDATOR_BINDING} = [{ path: 'p' }]`
      ),
      'rule 4'
    )
  )
  ok(
    'rule 4: a nested path must match in full and not by its leaf',
    fires(
      rule4(
        `export interface R { redis?: { rateLimit?: ${POSTURE_ALIAS} } }\nexport interface ${CONFIG_ROOT_INTERFACE} { resilience?: R }`,
        `export const ${VALIDATOR_BINDING} = [{ path: 'rateLimit' }]`
      ),
      'rule 4'
    )
  )
  ok(
    'rule 4: both files absent is a violation and not a pass',
    fires(check(new Map([[SRC, 'const a = 1']]), POSTURES), 'rule 4')
  )
  ok(
    'rule 4: the validator alone absent is a violation',
    fires(
      check(new Map([[CONFIG, `export interface ${CONFIG_ROOT_INTERFACE} { a?: string }`]]), POSTURES),
      'rule 4'
    )
  )

  // --- the walk -------------------------------------------------------------------------------
  ok('walk: build output is never entered', SKIP_DIRS.has('build'))
  ok('walk: node_modules is never entered', SKIP_DIRS.has('node_modules'))
  ok('walk: the emitted goldens are never entered', SKIP_DIRS.has('etc'))
  ok('walk: `src` itself is not skipped', !SKIP_DIRS.has('src'))
  ok(
    'isSubject: a package `src/` file is subject',
    isSubject('packages/sol/src/a.ts') && isSubject('packages/sol/src/deep/a.ts')
  )
  ok(
    'isSubject: tests, the package root and a bare file are not',
    !isSubject('packages/sol/tests/a.spec.ts') &&
      !isSubject('packages/sol/configure.ts') &&
      !isSubject('sol/src/a.ts')
  )

  // --- the real tree, which is the case that finds things --------------------------------------
  const base = join(ROOT, PACKAGES)
  if (existsSync(base)) {
    const files = new Map(
      walk(base).map((rel) => [`${PACKAGES}/${rel}`, readFileSync(join(base, rel), 'utf8')])
    )
    const real = readPostures(files.get(CONTRACT) ?? '')
    ok('the real tree: the array is readable where this gate expects it', real !== undefined)
    ok('the real tree: the array has three members', real?.length === 3)
    ok(
      'the real tree: `fail-open-announced` is one of them',
      real?.includes('fail-open-announced') === true
    )
    const result = check(files, new Set(real ?? []))
    ok('the real tree: it judges more than one production file', result.judged > 1)
    ok('the real tree: it derives more than one vocabulary', result.vocabularies > 1)
    ok(`the real tree: clean (${result.violations.join(' | ') || 'no violations'})`, result.violations.length === 0)
  }

  console.log(
    `check-closed-record-keys --self-test: ${passed + failed} case(s), ${passed} passed, ${failed} failed`
  )
  return failed === 0
}

// Guarded: importing this module must not run a scan. Node 24.2.0 is where `import.meta.main`
// begins to exist; below it the global is `undefined` and the script would exit 0 having examined
// nothing, which is how 33 guards here were silent no-ops.
if (import.meta.main === undefined) {
  console.error(
    `this script needs Node >= 24.2.0, where import.meta.main exists. This is ${process.version}.`
  )
  process.exit(2)
}
if (import.meta.main) {
  if (process.argv.includes('--self-test')) process.exit(selfTest() ? 0 : 1)
  else main()
}
