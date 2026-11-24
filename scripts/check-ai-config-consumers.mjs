#!/usr/bin/env node
// check-ai-config-consumers: a `kind: 'read'` classification names a module that mentions the field.
//
// B7 of `13-config-boot.md` (D10-I7): "Every field a config interface declares is classified by who
// reads it, and the classification does not compile away."
//
// THE COMPILE-FORCED HALF IS NOT HERE AND IS THE STRONGER ONE. `config_consumers.ts` declares a
// `Record` over the generated `AI_CONFIG_FIELDS`, so a config field nobody classified does not
// typecheck and a field deleted from the surface does not either. Watched: planting
// `injection.plantedKnobMs` gives TS2741 naming the field. This script is the other half, the one a
// type cannot do, and it is deliberately narrower than the thing it checks.
//
//   1. EVERY `kind: 'read'` ROW NAMES A MODULE THAT EXISTS AND MENTIONS THE FIELD'S IDENTIFIER, in
//      a property-access, string-index or destructuring position, read off the AST.
//
//      OFF THE AST AND NOT AS TEXT, which is the one place this is stronger than B7's wording. B7
//      specifies "the scan half checks a `kind: 'read'` entry's module mentions the identifier, in
//      comment-stripped source". Measured both ways over the real tree: a text rule finds a
//      "reader" for 198 of the 200 fields, because `enabled`, `preset` and `timeoutMs` appear in
//      prose, in unrelated locals and in other packages' vocabulary all over the tree. The AST
//      reading leaves three fields with no reader, and those three are exactly the ones whose only
//      consumer is boot. A rule that answers OK for 198 of 200 whatever the truth is would be the
//      shape this repository is named after.
//
//   2. A `validate_only` OR `resolved_only` ROW IS NOT SILENTLY A `read` ONE. Both carry a `why`
//      with a floor on it, a `resolved_only` row names a resolver that exists, and the field must
//      NOT be read as a property anywhere outside `config/`: if something does read it, the row is
//      a false sentence and the honest classification is `read`. This is the direction that keeps
//      the three exemptions from becoming a parking space.
//
//   3. ANTI-INERT. The field list must be the generated one, the table must be total over it in
//      both directions, the module walk must have found a non-trivial number of modules, and the
//      `read` population must not be empty. Any of those at zero means rules 1 and 2 are judging
//      nothing, which is how this script would go quiet while the classifications rotted.
//
// WHAT THIS CANNOT DO, in B7's own words and they are not softened here. **Nothing forces the
// classification to be true.** A mention inside a dead branch counts as a mention, which is the
// distinction that cost D3-I7 a rewrite, and an author can name any module that happens to use the
// identifier for something else. What the mechanism buys is that a false statement has to be
// written down as a sentence rather than being the absence of a thought.
//
// THE BOUNDARY WITH D3-I7 IS STATED SO THE TWO SCANS DO NOT COLLIDE. D3-I7, in `06-extraction.md`,
// landed an import-graph reachability scan over MODULES and explicitly retracted its
// identifier-read version for being green on the very file it was written for. An import-graph scan
// cannot see this defect, because `ai_companion_controller.ts` is reachable. This is a per-field
// classification at a different granularity, and its weak half is scoped far more narrowly than
// D3-I7's was: one named module per field rather than "somewhere on a request path".
//
// Pure auditors exported for the self-test and the mutant corpus; the runner reads the real files.

import { readFileSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import ts from 'typescript'
import { trackedFiles } from './lib/tracked-files.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

export const PACKAGE = 'packages/ai'
export const GENERATED = 'packages/ai/src/config/config_keys.generated.ts'
export const TABLE = 'packages/ai/src/config/config_consumers.ts'

/**
 * The directory whose modules are NOT evidence of a read.
 *
 * Every one of the 200 fields is named in `validate_config.ts` by construction, so a validator
 * mentioning a field is the question this table answers rather than the answer.
 */
export const VALIDATOR_DIR = 'src/config/'

/** The generated leaf list, parsed out of the generated module. */
export function readGeneratedFields(source) {
  const at = source.indexOf('export const AI_CONFIG_FIELDS')
  if (at < 0) return []
  return [...source.slice(at).matchAll(/^ {2}'([^']+)',$/gm)].map((match) => match[1])
}

/** The table's rows, parsed out of the hand-written module with the TypeScript parser. */
export function readConsumerTable(source, fileName = TABLE) {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.ESNext, true)
  const rows = []
  const visit = (node) => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === 'AI_CONFIG_CONSUMERS' &&
      node.initializer !== undefined &&
      ts.isObjectLiteralExpression(node.initializer)
    ) {
      for (const property of node.initializer.properties) {
        if (!ts.isPropertyAssignment(property)) continue
        const field = ts.isStringLiteralLike(property.name)
          ? property.name.text
          : property.name.getText(sf)
        if (!ts.isObjectLiteralExpression(property.initializer)) {
          rows.push({ field, kind: null })
          continue
        }
        const read = (name) => {
          const found = property.initializer.properties.find(
            (p) => ts.isPropertyAssignment(p) && p.name.getText(sf) === name
          )
          if (found === undefined || !ts.isPropertyAssignment(found)) return undefined
          if (ts.isStringLiteralLike(found.initializer)) return found.initializer.text
          // A `why` composed from several quoted lines, which is how this package writes long
          // strings: concatenate the literals rather than reporting it absent.
          const parts = []
          const walk = (n) => {
            if (ts.isStringLiteralLike(n)) parts.push(n.text)
            else if (ts.isBinaryExpression(n)) {
              walk(n.left)
              walk(n.right)
            }
          }
          walk(found.initializer)
          return parts.length > 0 ? parts.join('') : undefined
        }
        rows.push({
          field,
          kind: read('kind') ?? null,
          module: read('module'),
          resolver: read('resolver'),
          why: read('why'),
        })
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return rows
}

/**
 * Per module, every name read as a property, indexed by a string literal, or destructured.
 *
 * The same reading the table's own rows were derived from, so the scan and the derivation cannot
 * disagree about what a read is.
 */
export function readsByModule(files) {
  const out = new Map()
  for (const { path, source } of files) {
    const short = path.startsWith(`${PACKAGE}/`) ? path.slice(PACKAGE.length + 1) : path
    if (short.startsWith(VALIDATOR_DIR)) continue
    const sf = ts.createSourceFile(path, source, ts.ScriptTarget.ESNext, true)
    const names = new Set()
    const visit = (node) => {
      if (ts.isPropertyAccessExpression(node)) names.add(node.name.text)
      else if (
        ts.isElementAccessExpression(node) &&
        node.argumentExpression !== undefined &&
        ts.isStringLiteralLike(node.argumentExpression)
      )
        names.add(node.argumentExpression.text)
      else if (ts.isObjectBindingPattern(node))
        for (const element of node.elements)
          names.add((element.propertyName ?? element.name).getText(sf))
      ts.forEachChild(node, visit)
    }
    visit(sf)
    out.set(short, names)
  }
  return out
}

/** A field's own identifier: the last dotted segment, with an array marker dropped. */
export function identifierOf(field) {
  const last = field.split('.').pop() ?? field
  return last.replace(/\[\]$/, '')
}

/** Rule 1: a `read` row names a module that exists and mentions the identifier. */
export function checkReadRowsNameARealReader(rows, reads, moduleExists) {
  const problems = []
  for (const row of rows) {
    if (row.kind !== 'read') continue
    if (typeof row.module !== 'string' || row.module.length === 0) {
      problems.push(`${TABLE}: \`${row.field}\` is \`kind: 'read'\` and names no module.`)
      continue
    }
    if (!moduleExists(row.module)) {
      problems.push(
        `${TABLE}: \`${row.field}\` names \`${row.module}\`, which is not a module of this ` +
          'package. A classification pointing at a file that does not exist is the clearest form ' +
          'of the false sentence this table exists to make writable rather than thinkable.'
      )
      continue
    }
    const names = reads.get(row.module)
    const identifier = identifierOf(row.field)
    if (names === undefined || !names.has(identifier)) {
      problems.push(
        // The module's FULL repo-relative path, which is not a tidiness choice: the mutant
        // corpus filters a guard's findings to the ones naming the planted file, so a message
        // carrying only `src/...` is dropped and the positive control reads as though the guard
        // had stopped catching its own defect. Measured, by watching exactly that happen.
        `${TABLE}: \`${row.field}\` is classified as read by \`${PACKAGE}/${row.module}\`, and ` +
          `that module never mentions \`${identifier}\` as a property, a string index or a ` +
          'destructured binding. Either the read moved, in which case re-point the row, or it is ' +
          'gone, in which case the field is a knob nobody consults and the row should say so.'
      )
    }
  }
  return problems
}

/** Rule 2: an unread classification is not silently a read one, and carries its sentence. */
export function checkUnreadRowsAreHonest(rows, reads) {
  const problems = []
  for (const row of rows) {
    if (row.kind !== 'validate_only' && row.kind !== 'resolved_only') continue
    if (typeof row.why !== 'string' || row.why.trim().length < 60) {
      problems.push(
        `${TABLE}: \`${row.field}\` is \`${row.kind}\` with no readable \`why\`. This is the arm ` +
          'where a reviewer has to be told why a knob nobody reads is allowed to exist.'
      )
    }
    if (row.kind === 'resolved_only' && (typeof row.resolver !== 'string' || row.resolver.length === 0)) {
      problems.push(`${TABLE}: \`${row.field}\` is \`resolved_only\` and names no resolver.`)
    }
    const identifier = identifierOf(row.field)
    const readers = [...reads.entries()]
      .filter(([, names]) => names.has(identifier))
      .map(([module]) => module)
    if (readers.length > 0) {
      problems.push(
        `${TABLE}: \`${row.field}\` is \`${row.kind}\`, and ${readers.length} module(s) outside ` +
          `\`${VALIDATOR_DIR}\` read \`${identifier}\`: ${readers.slice(0, 4).join(', ')}. The ` +
          'row is a false sentence; the honest classification is `read`. This direction is what ' +
          'keeps the exemption arms from becoming a parking space.'
      )
    }
  }
  return problems
}

/** Rule 3, anti-inert: the subjects of rules 1 and 2 exist and are the generated ones. */
export const PRODUCTION_FLOORS = Object.freeze({ fields: 150, modules: 50 })

export function checkSubjectsExist(rows, fields, reads, floors = PRODUCTION_FLOORS) {
  const problems = []
  if (fields.length < floors.fields) {
    problems.push(
      `${GENERATED}: only ${fields.length} field(s) parsed out of \`AI_CONFIG_FIELDS\`. The ` +
        'config surface is two hundred leaves, so a count this low means the emission moved and ' +
        'this scan is judging a fraction of its subject.'
    )
  }
  if (reads.size < floors.modules) {
    problems.push(
      `${PACKAGE}: the module walk found ${reads.size} module(s) outside \`${VALIDATOR_DIR}\`. ` +
        'Rule 1 asks whether a named module reads a field, so a walk this small answers no for ' +
        'everything and rule 2 answers yes for everything.'
    )
  }
  if (!rows.some((row) => row.kind === 'read')) {
    problems.push(
      `${TABLE}: no \`kind: 'read'\` row at all, so rule 1 examined nothing. Every field being an ` +
        'exemption is not a state this table can reach honestly.'
    )
  }
  const declared = new Set(rows.map((row) => row.field))
  for (const field of fields) {
    if (!declared.has(field)) {
      problems.push(
        `${TABLE}: \`${field}\` is in \`AI_CONFIG_FIELDS\` and has no row. The compiler normally ` +
          'catches this, so seeing it here means the table was parsed wrong or the `Record` lost ' +
          'its annotation.'
      )
    }
  }
  const generated = new Set(fields)
  for (const row of rows) {
    if (!generated.has(row.field)) {
      problems.push(
        `${TABLE}: \`${row.field}\` has a row and is not a generated field. A row for a field the ` +
          'surface does not declare describes a package that no longer exists.'
      )
    }
    if (row.kind === null) {
      problems.push(`${TABLE}: \`${row.field}\` declares no \`kind\`.`)
    }
  }
  return problems
}

export function auditConsumers(files, floors = PRODUCTION_FLOORS) {
  const byPath = new Map(files.map((file) => [file.path, file.source]))
  const fields = readGeneratedFields(byPath.get(GENERATED) ?? '')
  const rows = readConsumerTable(byPath.get(TABLE) ?? '')
  const reads = readsByModule(files)
  const moduleExists = (module) => byPath.has(`${PACKAGE}/${module}`)
  return [
    ...checkSubjectsExist(rows, fields, reads, floors),
    ...checkReadRowsNameARealReader(rows, reads, moduleExists),
    ...checkUnreadRowsAreHonest(rows, reads),
  ]
}

function sourceFiles() {
  return trackedFiles(repoRoot, {
    subject: 'the AI package source',
    dirs: [`${PACKAGE}/src`],
  })
    .filter((rel) => rel.endsWith('.ts'))
    .map((rel) => ({ path: rel, source: readFileSync(join(repoRoot, rel), 'utf8') }))
}

function run() {
  const files = sourceFiles()
  const problems = auditConsumers(files)
  if (problems.length > 0) {
    console.error('check-ai-config-consumers: FAIL')
    for (const problem of problems) console.error(`  ${problem}`)
    process.exit(1)
  }
  const byPath = new Map(files.map((file) => [file.path, file.source]))
  const rows = readConsumerTable(byPath.get(TABLE) ?? '')
  const counts = rows.reduce((acc, row) => ({ ...acc, [row.kind]: (acc[row.kind] ?? 0) + 1 }), {})
  console.log(
    `check-ai-config-consumers: OK, ${rows.length} field(s) classified ` +
      `(${counts.read ?? 0} read, ${counts.validate_only ?? 0} validate-only, ` +
      `${counts.resolved_only ?? 0} resolved-only), every named reader mentions its field.`
  )
}

// ---------------------------------------------------------------------------
// Self-test.
// ---------------------------------------------------------------------------

const GEN = `export const AI_CONFIG_FIELDS = [
  'alpha',
  'beta.gamma',
  'delta',
] as const
`

const TABLE_SRC = `export const AI_CONFIG_CONSUMERS: Record<(typeof AI_CONFIG_FIELDS)[number], FieldConsumer> = {
  alpha: { kind: 'read', module: 'src/runtime/one.ts' },
  'beta.gamma': { kind: 'read', module: 'src/runtime/two.ts' },
  delta: {
    kind: 'validate_only',
    why:
      'Its only consumer is the boot relation that refuses the pair, which is a long enough ' +
      'sentence to clear the floor this rule puts on a why.',
  },
}
`

function fixture(overrides = {}) {
  const base = {
    [GENERATED]: GEN,
    [TABLE]: TABLE_SRC,
    [`${PACKAGE}/src/runtime/one.ts`]: 'const x = cfg.alpha\n',
    [`${PACKAGE}/src/runtime/two.ts`]: 'const { gamma } = cfg.beta\n',
    [`${PACKAGE}/src/config/validate_config.ts`]: 'const d = cfg.delta\n',
  }
  // Fifty more modules so rule 3's walk floor is met by the clean fixture.
  for (let i = 0; i < 55; i++) base[`${PACKAGE}/src/runtime/pad_${i}.ts`] = 'export const pad = 1\n'
  const merged = { ...base, ...overrides }
  return Object.entries(merged)
    .filter(([, source]) => source !== null)
    .map(([path, source]) => ({ path, source }))
}

function selfTest() {
  let cases = 0
  // THE FIXTURE'S FLOORS ARE THE FIXTURE'S AND THE PRODUCTION ONES ARE TESTED SEPARATELY. Rule
  // 3's field floor is 150 because the real surface is 200 leaves, and a three-field fixture
  // cannot clear it. Lowering the production floor to suit the fixture would have retired the
  // rule; passing the fixture its own floor keeps both honest, and the two cases below drive the
  // PRODUCTION floors against a small corpus so the arm that matters is watched.
  const FIXTURE_FLOORS = Object.freeze({ fields: 3, modules: 50 })
  const check = (label, files, expected, floors = FIXTURE_FLOORS) => {
    cases++
    const problems = auditConsumers(files, floors)
    const hit =
      expected === null ? problems.length === 0 : problems.some((p) => p.includes(expected))
    if (!hit) {
      console.error(`check-ai-config-consumers --self-test: ${label}`)
      console.error(
        expected === null
          ? `  expected silence, got:\n    ${problems.join('\n    ')}`
          : `  expected a problem mentioning ${JSON.stringify(expected)}, got:\n    ${problems.join('\n    ') || '(silence)'}`
      )
      process.exit(1)
    }
  }

  check('the clean fixture is silent', fixture(), null)

  // Rule 1.
  check(
    'a read row whose module does not read the field fails',
    fixture({ [`${PACKAGE}/src/runtime/one.ts`]: 'const x = cfg.unrelated\n' }),
    'never mentions `alpha`'
  )
  check(
    'a read row naming a module that does not exist fails',
    fixture({
      [TABLE]: TABLE_SRC.replace("module: 'src/runtime/one.ts'", "module: 'src/runtime/gone.ts'"),
    }),
    'not a module of this package'
  )
  check(
    'a read row with no module fails',
    fixture({ [TABLE]: TABLE_SRC.replace(", module: 'src/runtime/one.ts' ", ' ') }),
    'names no module'
  )
  check(
    'a nested field is matched on its own identifier and not its path',
    fixture({ [`${PACKAGE}/src/runtime/two.ts`]: 'const x = cfg.beta\n' }),
    'never mentions `gamma`'
  )
  // The reads this rule admits, each of which must stay silent.
  check(
    'a string-indexed read counts',
    fixture({ [`${PACKAGE}/src/runtime/one.ts`]: "const x = cfg['alpha']\n" }),
    null
  )
  check(
    'a destructured read counts',
    fixture({ [`${PACKAGE}/src/runtime/one.ts`]: 'const { alpha } = cfg\n' }),
    null
  )
  check(
    'a renamed destructured read counts',
    fixture({ [`${PACKAGE}/src/runtime/one.ts`]: 'const { alpha: a } = cfg\n' }),
    null
  )
  // And the one it must NOT admit, which is B7's own null mutant.
  check(
    'a comment naming the field is not a read',
    fixture({ [`${PACKAGE}/src/runtime/one.ts`]: '// reads cfg.alpha one day\nexport const x = 1\n' }),
    'never mentions `alpha`'
  )
  check(
    'a string naming the field is not a read',
    fixture({ [`${PACKAGE}/src/runtime/one.ts`]: "export const x = 'alpha'\n" }),
    'never mentions `alpha`'
  )

  // Rule 2.
  check(
    'a validate_only field that something does read fails',
    fixture({ [`${PACKAGE}/src/runtime/three.ts`]: 'const d = cfg.delta\n' }),
    'the honest classification is `read`'
  )
  check(
    'a validate_only row with a thin why fails',
    fixture({
      [TABLE]: TABLE_SRC.replace(
        /why:\n      'Its only[\s\S]*?a why\.',/,
        "why: 'too short',"
      ),
    }),
    'no readable `why`'
  )
  check(
    'a resolved_only row with no resolver fails',
    fixture({ [TABLE]: TABLE_SRC.replace("kind: 'validate_only'", "kind: 'resolved_only'") }),
    'names no resolver'
  )
  // A read inside `config/` does NOT make a validate_only row false, which is the whole point of
  // excluding the validator: every field is named there by construction.
  check(
    'a read inside config/ leaves a validate_only row alone',
    fixture({ [`${PACKAGE}/src/config/bound_relations.ts`]: 'const d = cfg.delta\n' }),
    null
  )

  // Rule 3, every anti-inert arm.
  check(
    'a field with no row fails',
    fixture({ [GENERATED]: GEN.replace("  'delta',\n", "  'delta',\n  'epsilon',\n") }),
    '`epsilon` is in `AI_CONFIG_FIELDS` and has no row'
  )
  check(
    'a row for a field the surface does not declare fails',
    fixture({ [GENERATED]: GEN.replace("  'delta',\n", '') }),
    'has a row and is not a generated field'
  )
  check(
    'an unparseable field list fails rather than passing over nothing',
    fixture({ [GENERATED]: 'export const AI_CONFIG_FIELDS = [] as const\n' }),
    'field(s) parsed out of'
  )
  check(
    'a missing generated module fails',
    fixture({ [GENERATED]: null }),
    'field(s) parsed out of'
  )
  check(
    'a shrunken module walk fails',
    (() => {
      const files = fixture().filter((f) => !f.path.includes('/pad_'))
      return files
    })(),
    'module(s) outside'
  )
  check(
    'a table with no read row at all fails',
    fixture({
      [TABLE]: TABLE_SRC.replace(/alpha: \{ kind: 'read'[^\n]*\n/, '').replace(
        /'beta\.gamma': \{ kind: 'read'[^\n]*\n/,
        ''
      ),
    }),
    "no `kind: 'read'` row at all"
  )
  check(
    'a row with no kind fails',
    fixture({
      [TABLE]: TABLE_SRC.replace("alpha: { kind: 'read', module: 'src/runtime/one.ts' },", 'alpha: {},'),
    }),
    'declares no `kind`'
  )

  // And the real package, last, which is the case that catches a drift this suite cannot imagine.
  check('the real package is clean under the PRODUCTION floors', sourceFiles(), null, PRODUCTION_FLOORS)

  console.log(`check-ai-config-consumers --self-test: OK, ${cases} cases.`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [major, minor] = process.versions.node.split('.').map(Number)
  if (major < 24 || (major === 24 && minor < 2)) {
    console.error(
      `check-ai-config-consumers: refusing to run on Node ${process.versions.node}. This script ` +
        'tests `import.meta.main` semantics that begin to exist in 24.2.0, and below that floor a ' +
        'guard exits 0 having examined nothing.'
    )
    process.exit(2)
  }
  if (!existsSync(join(repoRoot, GENERATED))) {
    console.error(`check-ai-config-consumers: ${GENERATED} is absent; run the generator first.`)
    process.exit(2)
  }
  if (process.argv.includes('--self-test')) selfTest()
  else run()
}
