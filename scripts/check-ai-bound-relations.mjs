#!/usr/bin/env node
// check-ai-bound-relations: every ceiling constant is related to something, or declared not to be.
//
// D3-I6 (X6): "A bound that will fire deterministically for a deployment is refused at boot,
// against its own envelope."
//
// `13-config-boot.md`'s B2 extends this corpus instead of writing a second scan and cites this
// file by name, which is why X6 names it rather than describing it: a citation nobody can resolve
// in the document it points at is the docs-tier failure that bundle indicts, committed inside the
// design bundle.
//
// WHAT THE DEFECT IS. A host declares a quantity. A package constant caps something that quantity
// has to fit inside. Neither number is wrong alone, and the deployment is broken from the moment
// it boots, because the crossing is a fixed property of the configuration rather than of any
// request: the first request to reach the limit is paid for and then refused, or has its value
// silently dropped. Three such pairs existed. ONE was checked, in an inline `if`; the other two
// were checked nowhere.
//
// WHAT NO TYPE REACHES is the ABSENCE of a relation, which is the whole class. A new ceiling
// constant is a perfectly good `export const` and the pair it forms with somebody's config is
// invisible in every build, every type and every spec. So:
//
//   1. EVERY CEILING CONSTANT IS ACCOUNTED FOR. An `AI_*_MAX_BYTES` or `AI_*_MAX_CHARS` constant
//      either appears in `AI_DERIVED_BOUND_RELATIONS` by name, or carries an `@bound-unrelated`
//      annotation in its own docblock with a reason. The annotation lives beside the constant and
//      not in a table here, because that is where the next author writes the next one.
//   2. AND THE ANNOTATION SAYS SOMETHING. A reason under 40 characters is refused, on the floor
//      `18-verification.md` already applies to a mutant's `why`: `unrelated` on its own is the
//      shape this rule exists to prevent somebody reaching for.
//   3. A RELATION'S CONSTANTS EXIST. Every `ceiling` a row names is a real exported constant, so a
//      renamed constant is a red build rather than a row describing nothing.
//   4. AND THE ADVERTISED MAXIMUM IS DERIVED. `MAX_AI_MAX_EXTRACT_CHARS` is an expression over the
//      cache envelope and not a literal, because the two being one number by construction is what
//      X6 buys: as independent literals they were both 262_144, so the package advertised a
//      ceiling its own idempotency store could not hold.
//
// WHAT THIS CANNOT DO. It reads the NAME of a constant, so a ceiling called something else opts
// out, and it cannot tell a true `@bound-unrelated` from a plausible one: the annotation is a
// sentence a reviewer reads, on the same footing `check-isthmus-pillar.mjs` states about copied
// rows. What it buys is that the next ceiling cannot be added in silence.
//
// Pure auditors exported for the self-test and the mutant corpus.

import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { trackedFiles } from './lib/tracked-files.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** Where the constants live. Read as BYTES by its own reader: this file carries NULs. */
export const CONSTANTS_MODULE = 'packages/ai/src/config/constants.ts'

/** Where the relations live. */
export const RELATIONS_MODULE = 'packages/ai/src/config/bound_relations.ts'

/** B3's generated key lists, which rule 5 resolves every advertised config path against. */
export const GENERATED_KEYS_MODULE = 'packages/ai/src/config/config_keys.generated.ts'

/** The naming convention a ceiling follows. See the header on what this cannot do. */
export const CEILING_NAME = /^AI_[A-Z0-9_]*_MAX_(?:BYTES|CHARS)$/

/** The annotation a ceiling carries when it relates to nothing. */
export const UNRELATED = '@bound-unrelated'

/** The floor on an annotation's reason, matching the mutant protocol's own. */
export const REASON_FLOOR = 40

/** The constant whose value X6 makes a derivation rather than a literal. */
export const DERIVED_CONSTANT = 'MAX_AI_MAX_EXTRACT_CHARS'

/**
 * Every `export const` in a source, with the docblock immediately above it.
 *
 * Read from TEXT and not from a token stream, which is the honest bound of this reader and is
 * enough for the question asked: a constant declaration and the comment above it are both
 * line-oriented, and the one thing a looser reader would get wrong, a mention inside a string, is
 * handled by only ever matching at the start of a line.
 */
export function declaredConstants(source) {
  const lines = source.split('\n')
  const found = []
  for (let i = 0; i < lines.length; i++) {
    const hit = /^export const ([A-Z][A-Z0-9_]*)\s*(?::[^=]*)?=\s*(.*)$/.exec(lines[i])
    if (hit === null) continue
    // Walk back over the docblock that sits directly above, if any.
    const doc = []
    for (let j = i - 1; j >= 0; j--) {
      const line = lines[j].trim()
      if (line.endsWith('*/') || line.startsWith('*') || line.startsWith('/*')) {
        doc.unshift(lines[j])
        if (line.startsWith('/*')) break
        continue
      }
      if (line.startsWith('//')) {
        doc.unshift(lines[j])
        continue
      }
      break
    }
    found.push({ name: hit[1], value: hit[2], line: i + 1, doc: doc.join('\n') })
  }
  return found
}

/** The `ceiling` name each relation row declares. */
export function relationCeilings(relationsSource) {
  return [...relationsSource.matchAll(/ceiling:\s*'([A-Z][A-Z0-9_]*)'/g)].map((hit) => hit[1])
}

/** Rules 1 and 2: every ceiling is in a relation or declared unrelated, with a reason. */
export function checkCeilingsAreAccountedFor(constantsSource, relationsSource) {
  const problems = []
  const constants = declaredConstants(constantsSource)
  const ceilings = constants.filter((entry) => CEILING_NAME.test(entry.name))
  if (ceilings.length === 0) {
    problems.push(
      `${CONSTANTS_MODULE}: no ceiling constant matched ${CEILING_NAME}, so rules 1 and 2 ` +
        'examined nothing and this guard would report OK. Either the convention changed, in ' +
        'which case CEILING_NAME moves with it, or the subject is gone.'
    )
    return problems
  }
  const related = new Set(relationCeilings(relationsSource))

  for (const entry of ceilings) {
    if (related.has(entry.name)) continue
    const index = entry.doc.indexOf(UNRELATED)
    if (index === -1) {
      problems.push(
        `${CONSTANTS_MODULE}:${entry.line}: \`${entry.name}\` is a ceiling that appears in no ` +
          `row of AI_DERIVED_BOUND_RELATIONS and carries no \`${UNRELATED}\` annotation. Either ` +
          'it is a quantity something else has to fit inside, in which case it needs a relation ' +
          'and a boot refusal, or it is not, in which case say so and why. A ceiling nobody ' +
          'related to anything is how a deployment comes to be broken at boot with nothing ' +
          'saying so.'
      )
      continue
    }
    // The reason is the rest of the annotation's line plus any continuation, with the comment
    // furniture stripped, so a reason that wraps is read whole.
    const reason = entry.doc
      .slice(index + UNRELATED.length)
      .split('\n')
      .map((line) =>
        line
          .replace(/^\s*\*\s?/, '')
          .replace(/^\s*\/\/\s?/, '')
          .trim()
      )
      .join(' ')
      .replace(/\*\/\s*$/, '')
      .trim()
    if (reason.length < REASON_FLOOR) {
      problems.push(
        `${CONSTANTS_MODULE}:${entry.line}: \`${entry.name}\` is annotated \`${UNRELATED}\` with ` +
          `${reason.length} character(s) of reason, against a floor of ${REASON_FLOOR}. The ` +
          'annotation is the whole control here, and a bare marker is the shape this rule exists ' +
          'to stop somebody reaching for.'
      )
    }
  }
  return problems
}

/** Rule 3: every relation names a constant that exists. */
export function checkRelationsNameRealConstants(constantsSource, relationsSource) {
  const problems = []
  const names = new Set(declaredConstants(constantsSource).map((entry) => entry.name))
  const ceilings = relationCeilings(relationsSource)
  if (ceilings.length === 0) {
    problems.push(
      `${RELATIONS_MODULE}: declares no relation at all, so there is nothing for a ceiling to be ` +
        'accounted for by and rule 1 would pass only the annotated ones. The table is the subject.'
    )
    return problems
  }
  for (const ceiling of ceilings) {
    if (!names.has(ceiling)) {
      problems.push(
        `${RELATIONS_MODULE}: a relation names \`${ceiling}\` as its ceiling and ` +
          `${CONSTANTS_MODULE} exports no such constant. A row describing nothing is an ` +
          'exemption nobody granted: the constant it was watching is free of this rule.'
      )
    }
  }
  return problems
}

/** Rule 4: the advertised maximum is derived rather than declared beside the relation. */
export function checkAdvertisedMaximumIsDerived(constantsSource) {
  const problems = []
  const entry = declaredConstants(constantsSource).find((c) => c.name === DERIVED_CONSTANT)
  if (entry === undefined) {
    problems.push(
      `${CONSTANTS_MODULE}: exports no \`${DERIVED_CONSTANT}\`, so rule 4 examined nothing. It is ` +
        'the published ceiling the cache relation derives.'
    )
    return problems
  }
  if (/^[0-9][0-9_]*$/.test(entry.value.trim())) {
    problems.push(
      `${CONSTANTS_MODULE}:${entry.line}: \`${DERIVED_CONSTANT}\` is the literal ` +
        `\`${entry.value.trim()}\`. It has to be derived from the cache envelope, because as ` +
        'independent literals it and `AI_IDEMPOTENCY_MAX_BYTES` were BOTH 262_144: the package ' +
        'advertised a maximum its own idempotency store could not hold, so an answer at the ' +
        'documented ceiling was cached by nothing and the retry a client was told was free paid ' +
        'for the whole extraction again.'
    )
  }
  return problems
}

/**
 * Rule 5 (B2, D10-I2): every `config.ai` path a relation row names is a key the config has.
 *
 * B2 added three kinds of relation to this table and none of them carries a `ceiling`, so rules 1
 * to 3 are silent about all three: what they name is not a package constant but two host-writable
 * PATHS. Those paths are what the boot refusal interpolates, so a typo in one produces a refusal
 * naming a field that does not exist, which sends an operator looking for a knob they do not have
 * while the relation itself goes on holding.
 *
 * It resolves them against B3's generated key lists, which is the point of the two rails landing
 * in this order: `config.ai.retrieval.defaultLimit` is the block `retrieval` and the key
 * `defaultLimit`, and both halves are read off the declarations rather than off a list here. So a
 * field renamed in `define_config.ts` is a red run in this guard too, and not only in the one that
 * owns the generator.
 *
 * **What it cannot do:** it checks the path a row ADVERTISES and never what the row's `resolve`
 * reads, which is ordinary TypeScript the scan does not follow. A row naming one field and
 * resolving another is a wrong message over a right relation, and the specs are what hold that.
 */
export function checkRelationPathsResolve(relationsSource, keySpecs) {
  const problems = []
  // EVERY PATH OCCURRENCE AND NOT EVERY PATH FIELD, which the first version got wrong. One field
  // is PROSE: the `derivation-trace` row's `configured` reads "config.ai.extract.schemas (its leaf
  // count) and config.ai.extract.review", because what that relation is about is two things at
  // once. Reading the field whole gave a block name with a parenthesis in it. Reading every
  // occurrence instead resolves both halves of that sentence and is strictly stronger: a typo
  // inside prose an operator reads is exactly as misleading as a typo in a field.
  const all = [
    ...new Set(
      [...relationsSource.matchAll(/config\.ai(?:\.[A-Za-z_][\w]*)+/g)].map((hit) => hit[0])
    ),
  ]

  if (all.length === 0) {
    problems.push(
      `${RELATIONS_MODULE}: no \`config.ai\` path was found in any relation row, so rule 5 ` +
        'examined nothing. B2 added three rows whose whole content is two host-writable paths; ' +
        'if none matched, the rows moved or the field names did.'
    )
    return problems
  }

  // ANTI-INERT, and it exists because this rule WAS inert for one run. An open block is skipped,
  // so a key-spec map that parsed every block as open makes rule 5 a function that reports
  // nothing whatever the paths say. That is what happened: a capture-group index was off by one,
  // a planted typo in an advertised path survived, and the guard printed OK.
  const closed = Object.values(keySpecs).filter((spec) => spec.kind === 'closed').length
  if (closed === 0) {
    problems.push(
      `${GENERATED_KEYS_MODULE}: no CLOSED block was parsed out of the generated key lists, so ` +
        'every path resolves trivially and rule 5 would report nothing whatever a row named. The ' +
        'generated file has forty-nine closed blocks; if none parsed, this reader broke.'
    )
    return problems
  }

  for (const path of all) {
    const parts = path.split('.').slice(2)
    if (parts.length === 0) continue
    const key = parts.pop()
    const block = parts.length === 0 ? 'root' : parts.join('.')
    const spec = keySpecs[block]
    if (spec === undefined) {
      problems.push(
        `${RELATIONS_MODULE}: a relation names \`${path}\` and \`${block}\` is not a config ` +
          'block. The generated key lists are read off the declarations, so either the block was ' +
          'renamed or this path never named one.'
      )
      continue
    }
    if (spec.kind === 'open') continue
    if (spec.keys.includes(key)) continue
    problems.push(
      `${RELATIONS_MODULE}: a relation names \`${path}\` and \`${block}\` has no key ` +
        `\`${key}\`. That path is what the boot refusal prints, so a typo here sends an operator ` +
        'looking for a knob they do not have while the relation goes on holding.'
    )
  }

  return problems
}

/** The four rules over the two sources, plus B2's over the generated key lists. */
export function auditBoundRelations(constantsSource, relationsSource, keySpecs) {
  return [
    ...checkRelationsNameRealConstants(constantsSource, relationsSource),
    ...checkCeilingsAreAccountedFor(constantsSource, relationsSource),
    ...checkAdvertisedMaximumIsDerived(constantsSource),
    ...(keySpecs === undefined ? [] : checkRelationPathsResolve(relationsSource, keySpecs)),
  ]
}

/**
 * B3's generated key lists, read as DATA off the generated file rather than parsed again.
 *
 * The file is a `Record` of literal objects with no imports but a type-only one, so a regex over
 * it is a reader and not an evaluator. Rule 5 needs only the block names and their keys, and
 * taking them from the generator's own output is what makes a field renamed in
 * `define_config.ts` a red run here too rather than only in the guard that owns the generator.
 */
export function parseKeySpecs(generatedSource) {
  const specs = {}
  const rows = generatedSource.matchAll(
    /^ {2}(?:'([^']+)'|([A-Za-z_][\w]*)): \{\s*(?:kind: 'open', reason: '[^']*' \},|kind: 'closed',\s*keys: \[([^\]]*)\],)/gm
  )
  for (const row of rows) {
    const block = row[1] ?? row[2]
    // GROUP 3 AND NOT GROUP 4, which is the whole of a defect this reader shipped with for one
    // run. The `reason: '...'` alternative is non-capturing, so the keys are the THIRD group;
    // reading the fourth made every block parse as `open`, open blocks are skipped by the rule,
    // and the rule was therefore inert while reporting OK. A planted typo in an advertised path
    // survived, which is the only reason it was found, and it is why `parseKeySpecs` now refuses a
    // source with no closed block at all rather than returning a map of nothing.
    const keys = row[3]
    if (keys === undefined) {
      specs[block] = { kind: 'open' }
      continue
    }
    specs[block] = {
      kind: 'closed',
      keys: [...keys.matchAll(/'([^']+)'/g)].map((hit) => hit[1]),
    }
  }
  return specs
}

/** The generated key lists as this guard reads them, or an empty object when the file is absent. */
function readKeySpecs() {
  try {
    return parseKeySpecs(read(GENERATED_KEYS_MODULE))
  } catch {
    return {}
  }
}

/**
 * Read a source as BYTES and decode, because `constants.ts` carries two NUL bytes.
 *
 * `readFileSync(path, 'utf8')` is fine with them; what is not fine is reaching for a shell `grep`,
 * which calls the file binary and prints no lines while still answering `-c`. The note is here
 * because this is the one guard whose subject is that file.
 */
function read(rel) {
  return readFileSync(join(repoRoot, rel), 'utf8')
}

function run() {
  const tracked = new Set(
    trackedFiles(repoRoot, { subject: 'ai config (D3-I6)', dirs: ['packages/ai/src/config'] })
  )
  for (const needed of [CONSTANTS_MODULE, RELATIONS_MODULE]) {
    if (!tracked.has(needed)) {
      console.error(
        `check-ai-bound-relations: \`${needed}\` is not a tracked file, so this guard would ` +
          'judge nothing. `git add` it, or the subject moved.'
      )
      process.exit(1)
    }
  }
  const problems = auditBoundRelations(
    read(CONSTANTS_MODULE),
    read(RELATIONS_MODULE),
    readKeySpecs()
  )
  if (problems.length > 0) {
    console.error(
      `check-ai-bound-relations: ${problems.length} D3-I6 violation(s):\n  ` + problems.join('\n  ')
    )
    process.exit(1)
  }
  const ceilings = declaredConstants(read(CONSTANTS_MODULE)).filter((c) =>
    CEILING_NAME.test(c.name)
  )
  const related = new Set(relationCeilings(read(RELATIONS_MODULE)))
  const inRelation = ceilings.filter((c) => related.has(c.name)).length
  console.log(
    `check-ai-bound-relations: OK (${ceilings.length} ceiling constant(s); ${inRelation} in a ` +
      `relation, ${ceilings.length - inRelation} declared unrelated with a reason, ` +
      `${related.size} relation ceiling(s) resolve, and ${DERIVED_CONSTANT} is derived).`
  )
}

function selfTest() {
  let pass = 0
  let fail = 0
  const check = (label, ok) => {
    if (ok) pass++
    else {
      fail++
      console.error(`  FAIL ${label}`)
    }
  }

  const RELATIONS = "  { id: 'answer-cache', ceiling: 'AI_IDEMPOTENCY_MAX_BYTES' },\n"
  const DERIVED =
    'export const MAX_AI_MAX_EXTRACT_CHARS = Math.floor(\n  (AI_IDEMPOTENCY_MAX_BYTES - 1) / 3\n)\n'
  const RELATED = 'export const AI_IDEMPOTENCY_MAX_BYTES = 262_144\n'
  const ANNOTATED =
    '/**\n * Bound on one wire frame.\n *\n * @bound-unrelated it bounds one frame and nothing has to fit inside it; the\n * provider stream cap above is a different quantity measured at a different seam.\n */\nexport const AI_WIRE_FRAME_MAX_CHARS = 64_000\n'
  const clean = () => [RELATED + ANNOTATED + DERIVED, RELATIONS]

  check('the clean corpus passes', auditBoundRelations(...clean()).length === 0)

  /* ---------------------------------------------------------------- rule 5 (B2) */

  const GENERATED =
    "export const AI_CONFIG_KEY_SPECS: Record<AiConfigBlock, KeySpec> = {\n" +
    "  retrieval: {\n    kind: 'closed',\n    keys: [\n      'defaultLimit',\n      'maxLimit',\n    ],\n  },\n" +
    "  'models.tasks': { kind: 'open', reason: 'Readonly<Record<string, AITaskDeclaration>>' },\n" +
    '}\n'
  const SPECS = parseKeySpecs(GENERATED)
  const PATHS = "  { lower: 'config.ai.retrieval.defaultLimit', upper: 'config.ai.retrieval.maxLimit' },\n"

  check(
    '5 the reader finds a CLOSED block and its keys, which is the bug it shipped with',
    // Off by one, group 4 instead of group 3: every block parsed as `open`, open blocks are
    // skipped, and the rule reported nothing whatever a row named. A planted typo survived and
    // that is the only reason it was found.
    SPECS.retrieval?.kind === 'closed' && SPECS.retrieval.keys.length === 2
  )
  check('5 an open block is still read as open', SPECS['models.tasks']?.kind === 'open')
  check('5 the clean paths resolve', checkRelationPathsResolve(PATHS, SPECS).length === 0)
  check(
    '5 a typo in an advertised path is caught, and the message names the key',
    (() => {
      const problems = checkRelationPathsResolve(
        PATHS.replace('defaultLimit', 'defaultLimitt'),
        SPECS
      )
      return problems.length === 1 && problems[0].includes('defaultLimitt')
    })()
  )
  check(
    '5 a path naming no block at all is caught',
    checkRelationPathsResolve("  { lower: 'config.ai.retreival.defaultLimit' },\n", SPECS).some(
      (p) => p.includes('is not a config block')
    )
  )
  check(
    '5 a key under an OPEN block resolves, because the host chooses those',
    checkRelationPathsResolve("  { configured: 'config.ai.models.tasks.whatever' },\n", SPECS)
      .length === 0
  )
  check(
    '5 PROSE naming two paths resolves both, which the field-wise reader could not',
    // The `derivation-trace` row's `configured` reads "config.ai.extract.schemas (its leaf count)
    // and config.ai.extract.review". Read whole it gave a block name with a parenthesis in it.
    checkRelationPathsResolve(
      "  { configured: 'config.ai.retrieval.defaultLimit (its resolved value) and config.ai.retrieval.maxLimitt' },\n",
      SPECS
    ).some((p) => p.includes('maxLimitt'))
  )
  check(
    '5 no path at all is a refusal rather than a pass',
    checkRelationPathsResolve('const rows = []\n', SPECS).some((p) => p.includes('examined nothing'))
  )
  check(
    '5 ANTI-INERT: a key-spec map with no closed block is a refusal',
    checkRelationPathsResolve(PATHS, { 'models.tasks': { kind: 'open' } }).some((p) =>
      p.includes('no CLOSED block was parsed')
    )
  )
  check(
    '5 joins the composite, and the composite without specs skips it',
    // The clean relations fixture carries a `ceiling` row and NO paths, which rules 1 to 3 are
    // about, so rule 5 reports "examined nothing" over it and rightly: the composite case has to
    // supply what each rule's subject is, which is the fixture's job and not the rule's.
    auditBoundRelations(clean()[0], RELATIONS + PATHS, SPECS).length === 0 &&
      auditBoundRelations(...clean()).length === 0
  )

  // Rule 1.
  check(
    'A CEILING IN NO RELATION AND WITH NO ANNOTATION FAILS',
    auditBoundRelations(
      RELATED + DERIVED + 'export const AI_SOURCE_MAX_CHARS = 2_000\n',
      RELATIONS
    ).some((p) => p.includes('appears in no ') && p.includes('AI_SOURCE_MAX_CHARS'))
  )
  check(
    'a ceiling named by a relation needs no annotation',
    auditBoundRelations(...clean()).length === 0
  )
  check(
    'ANTI-INERT: no ceiling matched at all fails rather than passing over nothing',
    auditBoundRelations(DERIVED + RELATED.replace('_MAX_BYTES', '_CAP'), RELATIONS).some((p) =>
      p.includes('examined nothing')
    )
  )

  // Rule 2.
  check(
    'A BARE ANNOTATION FAILS, which is the shape the rule exists to stop',
    auditBoundRelations(
      RELATED + DERIVED + '/** @bound-unrelated no. */\nexport const AI_SOURCE_MAX_CHARS = 2_000\n',
      RELATIONS
    ).some((p) => p.includes('character(s) of reason'))
  )
  check(
    'an annotation that WRAPS is read whole rather than truncated at the line',
    auditBoundRelations(
      RELATED +
        DERIVED +
        '/**\n * @bound-unrelated this bounds one source excerpt and nothing has\n * to fit inside it.\n */\nexport const AI_SOURCE_MAX_CHARS = 2_000\n',
      RELATIONS
    ).length === 0
  )
  check(
    'a LINE-COMMENT annotation works too, since not every constant carries a docblock',
    auditBoundRelations(
      RELATED +
        DERIVED +
        '// @bound-unrelated this bounds one source excerpt and nothing has to fit inside it.\nexport const AI_SOURCE_MAX_CHARS = 2_000\n',
      RELATIONS
    ).length === 0
  )

  // Rule 3, both directions.
  check(
    'A RELATION NAMING A CONSTANT THAT DOES NOT EXIST FAILS',
    auditBoundRelations(
      RELATED + ANNOTATED + DERIVED,
      "  { id: 'x', ceiling: 'AI_RENAMED_AWAY_MAX_BYTES' },\n"
    ).some((p) => p.includes('exports no such constant'))
  )
  check(
    'ANTI-INERT: an empty relation table fails',
    auditBoundRelations(RELATED + ANNOTATED + DERIVED, 'const rows = []\n').some((p) =>
      p.includes('declares no relation at all')
    )
  )

  // Rule 4, both directions.
  check(
    'A LITERAL ADVERTISED MAXIMUM FAILS, and it is the exact figure that shipped',
    auditBoundRelations(
      RELATED + ANNOTATED + 'export const MAX_AI_MAX_EXTRACT_CHARS = 262_144\n',
      RELATIONS
    ).some((p) => p.includes('262_144'))
  )
  check(
    'ANTI-INERT: the advertised maximum missing entirely fails',
    auditBoundRelations(RELATED + ANNOTATED, RELATIONS).some((p) => p.includes('exports no'))
  )
  check(
    'a derivation over any expression passes, since the shape is not pinned',
    auditBoundRelations(
      RELATED + ANNOTATED + 'export const MAX_AI_MAX_EXTRACT_CHARS = cacheableChars()\n',
      RELATIONS
    ).length === 0
  )

  // The reader.
  check(
    'an annotation in a constant further UP the file does not excuse the one below it',
    auditBoundRelations(
      RELATED + ANNOTATED + DERIVED + 'export const AI_SOURCE_MAX_CHARS = 2_000\n',
      RELATIONS
    ).some((p) => p.includes('AI_SOURCE_MAX_CHARS'))
  )
  check(
    'a constant with a TYPE annotation is still read',
    declaredConstants('export const AI_X_MAX_CHARS: number = 5\n').length === 1
  )

  console.log(`check-ai-bound-relations self-test: ${pass}/${pass + fail} cases passed`)
  if (fail > 0) process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--self-test')) selfTest()
  else run()
}
