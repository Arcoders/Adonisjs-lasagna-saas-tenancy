#!/usr/bin/env node
// check-ai-catalog-bounds: W5's derived corpus of string leaves.
//
// W5 of `design/ai-rebuild/05-egress.md` (D1-I5): "A catalog row's identity is the (provider, id)
// pair, and every string leaf is bounded from the type."
//
// THE DEFECT WAS A BOUND ON THE CONTAINER AND NONE ON THE LEAVES. `admitModelCatalog` refused a
// catalog of more than 512 rows before walking one, and then admitted a row carrying a megabyte in
// its id, or in the single element of a `capabilities` array whose LENGTH passed because it held
// one item. Both axes, and both reached the router, the guard metadata and a refusal detail that
// goes to an operator's log.
//
// WHY A SCAN AND NOT A TYPE, since this bundle prefers the type. `ModelCatalogEntry` is published
// with `readonly id: string`, so branding the leaves is a break for every host that builds a row,
// which W5 considered and rejected in those words. What a scan can do instead is make the CORPUS
// derived: the subject is the string-shaped fields of that interface, read from the declaration, so
// a field somebody adds next year is a red build until it is bounded or declared.
//
// FOUR RULES.
//
//   1. EVERY STRING-SHAPED LEAF OF `ModelCatalogEntry` REACHES `boundedString(`, inside the brace
//      span of `admitEntry`. An ARRAY leaf is satisfied by a `boundedString(` call on a local the
//      file binds from it, `for (const x of row.f)`, because the element is the leaf: that is the
//      distinction the invariant's own mutant tests. A leaf bounded by another mechanism is
//      declared in `BOUNDED_ELSEWHERE` with its reason, never skipped by a name pattern.
//
//   2. EVERY ARRAY LEAF IS ALSO BOUNDED IN LENGTH, against `MAX_AI_CATALOG_LIST_ENTRIES`. Bounding
//      each element and leaving the array free moves the same megabyte into a list of short words,
//      which is the same defect one axis over.
//
//   3. `boundedString` IS DECLARED ONCE AND IN THE CATALOG MODULE. A second copy is a second
//      ceiling, and the two would not stay equal: the package already carried three copies of a
//      four-line truncation in three modules, which is the residue W5 folded into `clipName`.
//
//   4. NO REFUSAL CARRIES THE RAW ID. `admitEntry` interpolated `row.id` into seven messages, so a
//      row carrying a megabyte in its id put that megabyte into a detail string. The id is clipped
//      once into a local and the messages read that, so `${row.id}` inside the span is a finding.
//
// WHAT THIS CANNOT DO, in those words. It cannot say the CEILING is right, only that one is
// applied. It reads the declaration syntactically rather than through a checker, so a leaf whose
// type is an alias imported from another module is reported as undecidable and needs a row like any
// other, which is the posture `check-ai-host-seams-raced.mjs` had to be taught after it answered
// "not a callback" to everything it could not read. And it says nothing about the dedupe: the pair
// key is DATA, which W5 states, and `seen.add(entry.id)` is still writable by anybody.
//
// Run:  node scripts/check-ai-catalog-bounds.mjs
//       node scripts/check-ai-catalog-bounds.mjs --self-test

import { readFileSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

import { interfaceFields, stripComments } from './check-ai-host-seams-raced.mjs'
import { aiSources, enclosingSpanRange } from './check-ai-host-seam.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** Where the row type is declared. */
export const TYPE_MODULE = 'packages/ai/src/config/model_catalog.ts'

/** The one module that admits a row, and therefore the one that may bound a leaf. */
export const ADMIT_MODULE = 'packages/ai/src/egress/model_catalog.ts'

/** The interface whose string leaves are the subject. */
export const ROW_TYPE = 'ModelCatalogEntry'

/**
 * Leaves bounded by something other than `boundedString`, and by what.
 *
 * Two, and both are bounded more tightly than a character ceiling would be: a word that must be a
 * member of a four-name vocabulary, and a string that must be a real calendar date. A row here is
 * a judgement somebody wrote down, which is the difference between this and an exemption list.
 */
export const BOUNDED_ELSEWHERE = Object.freeze({
  status: 'Bounded by MEMBERSHIP, which is stronger than a length: `KNOWN_STATUSES.includes(row.status)` admits four words of at most nine characters and refuses everything else, so a ceiling would be a second, weaker test of the same thing.',
  statusOn:
    'Bounded by `isCalendarDate`, which requires the `YYYY-MM-DD` shape AND that the date exists, so the value is ten characters or it is refused. A length ceiling on top would never fire.',
})

// A STRING BLINDER WAS TRIED HERE AND IT ATE RULE 4's SUBJECT, which a plant found. The refusal
// messages are template literals carrying `("${named}")`, so a blinder that understands `'` and `"`
// but not a backtick treats the `"` inside the template as opening a string and blanks everything
// to the next one, `${row.id}` included. The plant putting the raw id back then LIVED. Comments are
// stripped, which is the case that matters (a comment saying "never interpolate ${row.id}" must not
// be a finding, and there is one in the tree), and strings are left alone.

/**
 * The string-shaped leaves of one interface, as `{ field, array }`.
 *
 * A type is string-shaped when it mentions `string` or names a type this module can see resolving
 * to a union of string literals. Anything else capitalised and unresolvable is UNDECIDABLE and
 * comes back as a leaf needing a row, which is the honest direction: a field this scan cannot read
 * is not a field it may call a number.
 */
export function stringLeaves(source, iface = ROW_TYPE) {
  const bare = stripComments(source)
  const unions = new Set()
  for (const hit of bare.matchAll(/export type (\w+)\s*=([^;]*?)(?=\nexport |\ninterface |\n\/\*|$)/g)) {
    if (/'[^']*'/.test(hit[2])) unions.add(hit[1])
  }
  const leaves = []
  const undecidable = []
  for (const row of interfaceFields(source)) {
    if (row.iface !== iface) continue
    const type = row.type.replace(/,$/, '').trim()
    const array = /\[\]\s*$/.test(type)
    const base = type.replace(/^readonly\s+/, '').replace(/\[\]\s*$/, '').trim()
    if (/\bnumber\b|\bboolean\b/.test(base) && !/\bstring\b/.test(base)) continue
    if (/\bstring\b/.test(base)) {
      leaves.push({ field: row.field, array, line: row.line })
      continue
    }
    const name = base.replace(/[|<].*$/, '').trim()
    if (unions.has(name)) {
      leaves.push({ field: row.field, array, line: row.line })
      continue
    }
    undecidable.push({ field: row.field, base: name, line: row.line, array })
  }
  return { leaves, undecidable }
}

/** The brace span of one named function in a source, comment- and string-stripped. */
export function functionSpan(source, name) {
  const bare = stripComments(source)
  const at = bare.search(new RegExp('function ' + name + '\\s*\\('))
  if (at < 0) return undefined
  const open = bare.indexOf('{', at)
  if (open < 0) return undefined
  return enclosingSpanRange(bare, open + 1).text
}

/** Rule 1: every leaf reaches the judge. */
export function checkLeavesAreBounded(typeSource, admitSource, table = BOUNDED_ELSEWHERE) {
  const problems = []
  const { leaves, undecidable } = stringLeaves(typeSource)
  if (leaves.length === 0 && undecidable.length === 0) {
    problems.push(
      `${TYPE_MODULE}: \`${ROW_TYPE}\` has no string-shaped leaf at all, so this rule has no ` +
        'subject. A scan green over nothing is the shape this bundle punishes.'
    )
    return problems
  }
  for (const row of undecidable) {
    if (!Object.hasOwn(table, row.field)) {
      problems.push(
        `${TYPE_MODULE}:${row.line}: \`${ROW_TYPE}.${row.field}\` has type \`${row.base}\`, which ` +
          'this scan cannot resolve, so whether it is a string leaf is UNDECIDABLE. Give it a row ' +
          'in BOUNDED_ELSEWHERE, even one saying it is not a string.'
      )
    }
  }
  const span = functionSpan(admitSource, 'admitEntry')
  if (span === undefined) {
    problems.push(
      `${ADMIT_MODULE}: no \`admitEntry\` function, so the subject of this rule is gone and every ` +
        'leaf below would read as unbounded. The admission moved: follow it.'
    )
    return problems
  }
  // Locals the file binds from an array leaf, so an element call counts for its field.
  const boundTo = new Map()
  for (const hit of span.matchAll(/for \(const (\w+) of row\.(\w+)\)/g)) {
    boundTo.set(hit[1], hit[2])
  }
  const covered = new Set()
  for (const hit of span.matchAll(/boundedString\(\s*(?:row\.)?(\w+)/g)) {
    const name = hit[1]
    covered.add(name)
    const field = boundTo.get(name)
    if (field !== undefined) covered.add(field)
  }
  for (const leaf of leaves) {
    if (Object.hasOwn(table, leaf.field)) {
      if (covered.has(leaf.field)) {
        problems.push(
          `BOUNDED_ELSEWHERE names \`${leaf.field}\`, which now reaches \`boundedString(\` as ` +
            'well. Delete the row: a leaf with two bounds and a note saying it has one somewhere ' +
            'else is a reader being told the wrong thing.'
        )
      }
      continue
    }
    if (!covered.has(leaf.field)) {
      problems.push(
        `${ADMIT_MODULE}: \`${ROW_TYPE}.${leaf.field}\` is a string leaf that never reaches ` +
          '`boundedString(` inside `admitEntry`' +
          (leaf.array
            ? ', and it is an ARRAY, so what must be bounded is each ELEMENT: the invariant’s own ' +
              'mutant is a one-item list carrying five megabytes.'
            : '. A host-authored string admitted unbounded reaches the router, the guard metadata ' +
              'and a refusal detail.')
      )
    }
  }
  for (const field of Object.keys(table)) {
    if (!leaves.some((leaf) => leaf.field === field) && !undecidable.some((row) => row.field === field)) {
      problems.push(
        `BOUNDED_ELSEWHERE names \`${field}\`, which is not a field of \`${ROW_TYPE}\`. Either it ` +
          'was renamed, in which case the row follows it, or it is gone, in which case delete it.'
      )
    }
  }
  for (const [field, why] of Object.entries(table)) {
    if (typeof why !== 'string' || why.trim().length < 60) {
      problems.push(
        `BOUNDED_ELSEWHERE['${field}'] has no readable reason. "It is bounded somewhere else" and ` +
          '"I could not find where" must not look the same.'
      )
    }
  }
  return problems
}

/** Rule 2: every array leaf is bounded in length. */
export function checkArrayLengthsAreBounded(typeSource, admitSource, table = BOUNDED_ELSEWHERE) {
  const problems = []
  const { leaves } = stringLeaves(typeSource)
  const span = functionSpan(admitSource, 'admitEntry')
  if (span === undefined) return problems
  for (const leaf of leaves) {
    if (!leaf.array || Object.hasOwn(table, leaf.field)) continue
    const bounded = new RegExp('row\\.' + leaf.field + '\\.length >\\s*MAX_AI_CATALOG_LIST_ENTRIES')
    if (!bounded.test(span)) {
      problems.push(
        `${ADMIT_MODULE}: \`${ROW_TYPE}.${leaf.field}\` is an array leaf with no length bound ` +
          'against MAX_AI_CATALOG_LIST_ENTRIES. Bounding each element and leaving the array free ' +
          'moves the same memory into a list of short strings.'
      )
    }
  }
  return problems
}

/** Rule 3: one judge, in the admitting module. */
export function checkOneJudge(sources, read) {
  const problems = []
  let declared = 0
  for (const path of sources) {
    const bare = stripComments(read(path))
    const here = (bare.match(/function boundedString\b/g) ?? []).length
    declared += here
    if (here > 0 && path !== ADMIT_MODULE) {
      problems.push(
        `${path}: declares \`boundedString\`. A second declaration is a second ceiling, and two ` +
          'ceilings do not stay equal: this package already carried three copies of one ' +
          'four-line truncation in three modules.'
      )
    }
  }
  if (declared !== 1) {
    problems.push(
      `\`boundedString\` is declared ${declared} time(s) and must be declared exactly once. Zero ` +
        'means nothing bounds a leaf and rule 1 is reading the wrong name.'
    )
  }
  return problems
}

/** Rule 4: a refusal does not carry the raw id. */
export function checkRefusalsClipTheId(admitSource) {
  const problems = []
  const span = functionSpan(admitSource, 'admitEntry')
  if (span === undefined) return problems
  // `.length` is admitted, and the real tree is what asked for it: the oversize refusal says how
  // many characters arrived, which is the one thing about an unprintable id worth printing. A COUNT
  // is not a value. Anything else, `${row.id}` or a hand-rolled `${row.id.slice(...)}`, is the
  // finding, the second because `clipName` is the one truncation in the package.
  for (const hit of span.matchAll(/\$\{row\.id(?!\.length)/g)) {
    const line = span.slice(0, hit.index).split('\n').length
    problems.push(
      `${ADMIT_MODULE}: a refusal message interpolates the RAW \`row.id\` (about ${line} line(s) ` +
        'into `admitEntry`). A row carrying a megabyte in its id puts that megabyte into a detail ' +
        'string, which reaches an operator’s log and, through `model_catalog_invalid`, a caller. ' +
        'The id is clipped once into a local; read that.'
    )
  }
  return problems
}

/** Every rule. */
export function auditCatalogBounds(typeSource, admitSource, sources, read) {
  return [
    ...checkLeavesAreBounded(typeSource, admitSource),
    ...checkArrayLengthsAreBounded(typeSource, admitSource),
    ...checkOneJudge(sources, read),
    ...checkRefusalsClipTheId(admitSource),
  ]
}

function run() {
  for (const path of [TYPE_MODULE, ADMIT_MODULE]) {
    if (!existsSync(join(repoRoot, path))) {
      console.error(`check-ai-catalog-bounds: ${path} is missing, so this scan has no subject.`)
      process.exit(1)
    }
  }
  const read = (path) => readFileSync(join(repoRoot, path), 'utf8')
  const typeSource = read(TYPE_MODULE)
  const admitSource = read(ADMIT_MODULE)
  const { leaves, undecidable } = stringLeaves(typeSource)
  // THE WHOLE PACKAGE, not the two files this scan is about. A plant put a second
  // `boundedString` in the router and rule 3 never saw it, because `sources` was the two-file
  // corpus the other rules need: a rule that says a judge is declared ONCE has to look everywhere
  // a second one could be written.
  const problems = auditCatalogBounds(typeSource, admitSource, aiSources(), read)
  console.log(
    `check-ai-catalog-bounds: ${leaves.length} string leaf(ves) derived from \`${ROW_TYPE}\` ` +
      `(${leaves.filter((leaf) => leaf.array).length} of them arrays), ` +
      `${undecidable.length} undecidable, ${Object.keys(BOUNDED_ELSEWHERE).length} bounded ` +
      'elsewhere by declaration.'
  )
  if (problems.length > 0) {
    console.error(
      `check-ai-catalog-bounds: ${problems.length} W5 violation(s):\n  ` + problems.join('\n  ')
    )
    process.exit(1)
  }
  console.log(
    'check-ai-catalog-bounds: OK (every derived leaf reaches one judge, both arrays are bounded ' +
      'in length, and no refusal carries the raw id).'
  )
}

function selfTest() {
  let pass = 0
  let fail = 0
  const check = (name, ok) => {
    if (ok) pass += 1
    else {
      fail += 1
      console.error(`  FAIL ${name}`)
    }
  }

  const TYPE = [
    "export type AiModelStatus = 'active' | 'sunset'",
    "export type AiModelCapability = 'vision' | (string & {})",
    'export interface ModelCatalogEntry {',
    '  readonly id: string',
    '  readonly provider: string',
    '  readonly capabilities: readonly AiModelCapability[]',
    '  readonly maxInputTokens?: number',
    '  readonly acceptedFormats?: readonly string[]',
    '  readonly status: AiModelStatus',
    '  readonly statusOn?: string',
    '}',
    '',
  ].join('\n')

  const ADMIT = [
    'function admitEntry(candidate: unknown, index: number): EntryOutcome {',
    '  if (boundedString(row.id, MAX) === undefined) return oversize(`bad`)',
    '  if (boundedString(row.provider, MAX) === undefined) return oversize(`bad`)',
    '  if (row.capabilities.length > MAX_AI_CATALOG_LIST_ENTRIES) return oversize(`bad`)',
    '  for (const capability of row.capabilities) {',
    '    if (boundedString(capability, MAX) === undefined) return oversize(`bad`)',
    '  }',
    '  if (row.acceptedFormats.length > MAX_AI_CATALOG_LIST_ENTRIES) return oversize(`bad`)',
    '  for (const format of row.acceptedFormats) {',
    '    if (boundedString(format, MAX) === undefined) return oversize(`bad`)',
    '  }',
    '  return { ok: true, entry }',
    '}',
    'function boundedString(value: string, max: number): string | undefined {',
    '  return value.length > max ? undefined : value',
    '}',
    '',
  ].join('\n')

  const ONLY = { [TYPE_MODULE]: TYPE, [ADMIT_MODULE]: ADMIT }
  const read = (path) => ONLY[path] ?? ''
  const sources = [TYPE_MODULE, ADMIT_MODULE]

  // --- the derivation --------------------------------------------------------------------------
  check(
    'derivation: the two scalar strings and the two arrays are leaves',
    (() => {
      const { leaves } = stringLeaves(TYPE)
      const names = leaves.map((leaf) => leaf.field).sort().join(',')
      return names === 'acceptedFormats,capabilities,id,provider,status,statusOn'
    })()
  )
  check(
    'derivation: a numeric field is not a leaf',
    !stringLeaves(TYPE).leaves.some((leaf) => leaf.field === 'maxInputTokens')
  )
  check(
    'derivation: an array leaf is marked as one',
    stringLeaves(TYPE).leaves.find((leaf) => leaf.field === 'capabilities')?.array === true
  )
  check(
    'derivation: a union of string literals is string-shaped',
    stringLeaves(TYPE).leaves.some((leaf) => leaf.field === 'status')
  )
  check(
    'derivation: an unresolvable alias is UNDECIDABLE rather than assumed to be a number',
    stringLeaves(
      'export interface ModelCatalogEntry {\n  readonly tier: VendorTier\n}\n'
    ).undecidable.some((row) => row.field === 'tier')
  )

  // --- rule 1 ----------------------------------------------------------------------------------
  check('rule 1: the real shape is clean', checkLeavesAreBounded(TYPE, ADMIT).length === 0)
  check(
    'rule 1: the ELEMENT call removed is red, naming the array',
    checkLeavesAreBounded(
      TYPE,
      ADMIT.replace('    if (boundedString(capability, MAX) === undefined) return oversize(`bad`)', '    void capability')
    ).some((problem) => problem.includes('capabilities') && problem.includes('ARRAY'))
  )
  check(
    'rule 1: a scalar left unbounded is red',
    checkLeavesAreBounded(TYPE, ADMIT.replace('boundedString(row.provider, MAX)', 'String(row.provider)')).some(
      (problem) => problem.includes('provider')
    )
  )
  check(
    'rule 1: a NEW leaf nobody bounded is red, unedited',
    checkLeavesAreBounded(
      TYPE.replace('  readonly statusOn?: string', '  readonly statusOn?: string\n  readonly vendorNote?: string'),
      ADMIT
    ).some((problem) => problem.includes('vendorNote'))
  )
  check(
    'rule 1: a declared leaf is admitted',
    checkLeavesAreBounded(TYPE, ADMIT).length === 0 &&
      Object.hasOwn(BOUNDED_ELSEWHERE, 'status')
  )
  check(
    'rule 1: a declared leaf that is now bounded anyway is red the other way',
    checkLeavesAreBounded(
      TYPE,
      ADMIT.replace(
        '  return { ok: true, entry }',
        '  if (boundedString(row.status, MAX) === undefined) return oversize(`bad`)\n  return { ok: true, entry }'
      )
    ).some((problem) => problem.includes('Delete the row'))
  )
  check(
    'rule 1: a row for a field the type does not have is red',
    checkLeavesAreBounded(TYPE, ADMIT, { ...BOUNDED_ELSEWHERE, ghost: 'x'.repeat(70) }).some(
      (problem) => problem.includes('ghost')
    )
  )
  check(
    'rule 1: a short reason is red',
    checkLeavesAreBounded(TYPE, ADMIT, { status: 'because', statusOn: 'x'.repeat(70) }).some(
      (problem) => problem.includes('no readable reason')
    )
  )
  check(
    'rule 1: `admitEntry` gone is red rather than silently clean',
    checkLeavesAreBounded(TYPE, 'function somethingElse() {}\n').some((problem) =>
      problem.includes('no `admitEntry`')
    )
  )
  check(
    'rule 1: a type with no string leaf at all is red, not green over nothing',
    checkLeavesAreBounded('export interface ModelCatalogEntry {\n  readonly n?: number\n}\n', ADMIT).some(
      (problem) => problem.includes('no string-shaped leaf')
    )
  )

  // --- rule 2 ----------------------------------------------------------------------------------
  check('rule 2: both arrays bounded is clean', checkArrayLengthsAreBounded(TYPE, ADMIT).length === 0)
  check(
    'rule 2: one length bound removed is red, naming the field',
    checkArrayLengthsAreBounded(
      TYPE,
      ADMIT.replace('  if (row.acceptedFormats.length > MAX_AI_CATALOG_LIST_ENTRIES) return oversize(`bad`)', '')
    ).some((problem) => problem.includes('acceptedFormats'))
  )
  check(
    'rule 2: a scalar leaf needs no length bound',
    !checkArrayLengthsAreBounded(TYPE, ADMIT).some((problem) => problem.includes('`id`'))
  )

  // --- rule 3 ----------------------------------------------------------------------------------
  check('rule 3: one declaration is clean', checkOneJudge(sources, read).length === 0)
  check(
    'rule 3: a second declaration elsewhere is red',
    checkOneJudge([...sources, 'other.ts'], (path) =>
      path === 'other.ts' ? 'function boundedString(v, m) { return v }\n' : read(path)
    ).some((problem) => problem.includes('declares `boundedString`'))
  )
  check(
    'rule 3: none at all is red',
    checkOneJudge(sources, (path) => (path === ADMIT_MODULE ? '' : read(path))).some((problem) =>
      problem.includes('declared 0 time(s)')
    )
  )

  // --- rule 4 ----------------------------------------------------------------------------------
  check('rule 4: the clipped shape is clean', checkRefusalsClipTheId(ADMIT).length === 0)
  check(
    'rule 4: the raw id back in a message is red',
    checkRefusalsClipTheId(
      ADMIT.replace('  return { ok: true, entry }', '  return badEntry(`the row ${row.id} is wrong`)')
    ).some((problem) => problem.includes('RAW'))
  )
  check(
    'rule 4: the id LENGTH in a message is a count and not a value, which the real tree asked for',
    checkRefusalsClipTheId(
      ADMIT.replace(
        '  return { ok: true, entry }',
        '  return oversize(`an id of ${row.id.length} characters`)'
      )
    ).length === 0
  )
  check(
    'rule 4: a hand-rolled slice of the id IS a finding, because clipName is the one truncation',
    checkRefusalsClipTheId(
      ADMIT.replace(
        '  return { ok: true, entry }',
        '  return badEntry(`the row ${row.id.slice(0, 20)} is wrong`)'
      )
    ).some((problem) => problem.includes('RAW'))
  )
  check(
    'rule 4: the id named in a COMMENT is not a finding',
    checkRefusalsClipTheId(
      ADMIT.replace('  return { ok: true, entry }', '  // never interpolate ${row.id} here\n  return { ok: true, entry }')
    ).length === 0
  )

  console.log(`check-ai-catalog-bounds self-test: ${pass}/${pass + fail} cases passed`)
  if (fail > 0) process.exit(1)
}

if (import.meta.main) {
  if (process.argv.includes('--self-test')) selfTest()
  else run()
}
