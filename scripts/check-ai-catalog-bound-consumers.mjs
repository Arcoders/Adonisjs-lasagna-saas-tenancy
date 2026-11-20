#!/usr/bin/env node
// check-ai-catalog-bound-consumers: W7's generated corpus, and an honest weak mechanism.
//
// W7 of `design/ai-rebuild/05-egress.md` (D1-I7): "A declared bound is named in a table the type
// generates, and it is applied."
//
// THE DEFECT WAS A FIELD WITH NO READER, which is the R4 shape this whole rebuild is named after.
// `ModelCatalogEntry.maxOutputTokens` was documented ("a request asking for more is bounded to
// it"), validated at admission as a positive integer, carried on the admitted row, and read by
// nobody on the way to the wire. `RouteChoice` carried the whole entry and the re-route helper
// dropped it, so a tenant routed to a 4k model under a 32k ask reserved and dialled for 32k.
//
// **THIS IS AN HONEST WEAK MECHANISM AND SAYS SO.** A future field can still be validated and never
// read: nothing here can tell "applied" from "mentioned in the file somebody named". What it buys
// is that the DETECTION corpus is GENERATED rather than hand-kept, so a bound added to the row type
// is a red build until somebody says where it is applied. That is strictly better than the
// withdrawn version of this rule, which parsed TSDoc prose for a phrase and would have missed a
// bound documented in other words.
//
// THREE RULES.
//
//   1. THE TUPLE IS THE OPTIONAL NUMERIC FIELDS OF `ModelCatalogEntry`, in both directions.
//      `CATALOG_DECLARED_BOUNDS` is derived from the declaration rather than remembered, so
//      `maxImageBytes?: number` added next year reddens this unedited, which is the mutant the
//      invariant asks for. A tuple member the type does not have is red too: a table naming a
//      bound nobody can declare describes a package that no longer exists.
//
//   2. EVERY BOUND HAS A CONSUMER ROW NAMING A FILE AND A SYMBOL, and `BOUND_CONSUMERS` is a total
//      `Record` over the tuple, so the compiler holds that half as well. This rule holds that the
//      named FILE exists and contains the named SYMBOL, which is the weak half: a file is not an
//      answer, since `model_router.ts` applies plenty of things, and the symbol is what makes the
//      row checkable by a reader rather than only by a grep.
//
//   3. THE GREP BACKSTOP FOR AN EMPTY MODEL IS SCOPED TO `providers/**` AND SAYS WHY. `resolveModel`
//      must refuse an empty resolved model in every provider base that has one, which today is two:
//      the streaming base and the embedding provider, which had the guard all along. W7 states that
//      this is detection for THIS package's providers only, because `resolveModel` is `protected`
//      and `requestBody` is `protected abstract`, so the population it cannot reach is precisely
//      the host subclass that overrides either.
//
// WHAT THIS CANNOT DO, in those words. It cannot say a bound is APPLIED, only that somebody named
// where it is and that the name resolves. It reads the declaration syntactically, so an optional
// numeric field whose type is an alias is invisible to rule 1 and would silently fall out of the
// corpus, which is the one direction this rule is weak in and the reason the tuple is `as const`
// rather than derived at runtime. And rule 3 is a text rule over two files: a provider that resolves
// its model somewhere other than a function called `resolveModel` is outside it.
//
// Run:  node scripts/check-ai-catalog-bound-consumers.mjs
//       node scripts/check-ai-catalog-bound-consumers.mjs --self-test

import { readFileSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

import { interfaceFields, stripComments } from './check-ai-host-seams-raced.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** Where the row type, the tuple and the consumer table are declared. */
export const TYPE_MODULE = 'packages/ai/src/config/model_catalog.ts'

/** The provider bases that resolve a model, which is rule 3's whole corpus. */
export const PROVIDER_BASES = Object.freeze([
  'packages/ai/src/egress/providers/base_provider.ts',
  'packages/ai/src/egress/providers/openai_compatible_embedding_provider.ts',
])

/** The interface whose optional numeric fields are the subject. */
export const ROW_TYPE = 'ModelCatalogEntry'

/** The optional numeric fields of one interface, which is what a declared bound IS. */
export function numericBounds(source, iface = ROW_TYPE) {
  const found = []
  for (const row of interfaceFields(source)) {
    if (row.iface !== iface) continue
    // Optionality is NOT read here, because `interfaceFields` does not report it: the caller
    // intersects this with `optionalFields`. Two readers rather than one because a required number
    // is not a declared bound, it is a field every row must carry, and conflating them would put
    // `weight`-shaped fields into a table about what a host MAY declare.
    const type = row.type.replace(/,$/, '').trim()
    if (type !== 'number') continue
    found.push(row.field)
  }
  return found
}

/** Which fields of the interface are declared optional, read from the source. */
export function optionalFields(source, iface = ROW_TYPE) {
  const bare = stripComments(source)
  const lines = bare.split('\n')
  const found = new Set()
  let inside = false
  for (const line of lines) {
    if (new RegExp('^export interface ' + iface + '\\b').test(line)) {
      inside = true
      continue
    }
    if (inside && /^\}/.test(line)) break
    if (!inside) continue
    const hit = /^ {2}(?:readonly\s+)?(\w+)\?\s*:/.exec(line)
    if (hit !== null) found.add(hit[1])
  }
  return found
}

/** The `as const` tuple's members, read from the declaration. */
export function declaredTuple(source, name = 'CATALOG_DECLARED_BOUNDS') {
  const bare = stripComments(source)
  const hit = new RegExp('export const ' + name + '\\s*=\\s*\\[([^\\]]*)\\] as const').exec(bare)
  if (hit === null) return undefined
  return hit[1]
    .split(',')
    .map((part) => part.trim().replace(/^'|'$/g, ''))
    .filter((part) => part.length > 0)
}

/** The keys of the consumer table, with the file and symbol each names. */
export function consumerRows(source, name = 'BOUND_CONSUMERS') {
  const bare = stripComments(source)
  const at = bare.indexOf('export const ' + name)
  if (at < 0) return undefined
  const body = bare.slice(at)
  const rows = new Map()
  for (const hit of body.matchAll(
    /(\w+):\s*\{\s*file:\s*'([^']+)',\s*symbol:\s*'([^']+)',?\s*\}/g
  )) {
    rows.set(hit[1], { file: hit[2], symbol: hit[3] })
  }
  return rows
}

/**
 * One source with the `BOUND_CONSUMERS` declaration removed.
 *
 * Rule 2 needs it, for the reason that rule records: a row naming a symbol in the very file the
 * table lives in is satisfied by its own text. The block ends at the first line that closes it at
 * column zero, which is how it is written and how the generator-shaped tables in this repository
 * are all written.
 */
export function withoutTable(source, name = 'BOUND_CONSUMERS') {
  const at = source.indexOf('export const ' + name)
  if (at < 0) return source
  const end = source.indexOf('\n})', at)
  return end < 0 ? source.slice(0, at) : source.slice(0, at) + source.slice(end + 3)
}

/** Rule 1: the tuple is the optional numeric fields, both directions. */
export function checkTupleMatchesTheType(typeSource) {
  const problems = []
  const tuple = declaredTuple(typeSource)
  if (tuple === undefined) {
    problems.push(
      `${TYPE_MODULE}: no \`CATALOG_DECLARED_BOUNDS\` tuple, so rule 1 has no subject and every ` +
        'bound below would read as declared. The tuple moved or stopped being `as const`.'
    )
    return problems
  }
  const optional = optionalFields(typeSource)
  const derived = numericBounds(typeSource).filter((field) => optional.has(field))
  if (derived.length === 0) {
    problems.push(
      `${TYPE_MODULE}: \`${ROW_TYPE}\` declares no optional numeric field, so this rule is green ` +
        'over nothing, which is the shape this bundle punishes.'
    )
    return problems
  }
  for (const field of derived) {
    if (!tuple.includes(field)) {
      problems.push(
        `${TYPE_MODULE}: \`${ROW_TYPE}.${field}\` is a declared bound with no row in ` +
          '`CATALOG_DECLARED_BOUNDS`, so nothing says where it is applied. A bound that is ' +
          'validated and never read is the R4 shape this rebuild is named after, and this rule is ' +
          'the detection for it.'
      )
    }
  }
  for (const field of tuple) {
    if (!derived.includes(field)) {
      problems.push(
        `\`CATALOG_DECLARED_BOUNDS\` names \`${field}\`, which is not an optional numeric field ` +
          `of \`${ROW_TYPE}\`. Either it was renamed, in which case the row follows it, or it is ` +
          'gone, in which case delete it: a table naming a bound nobody can declare describes a ' +
          'package that no longer exists.'
      )
    }
  }
  return problems
}

/** Rule 2: every bound names a file that exists and a symbol that file contains. */
export function checkConsumersResolve(typeSource, read, exists) {
  const problems = []
  const tuple = declaredTuple(typeSource) ?? []
  const rows = consumerRows(typeSource)
  if (rows === undefined) {
    problems.push(`${TYPE_MODULE}: no \`BOUND_CONSUMERS\` table, so no bound names a consumer.`)
    return problems
  }
  for (const bound of tuple) {
    const row = rows.get(bound)
    if (row === undefined) {
      problems.push(
        `\`BOUND_CONSUMERS\` has no row for \`${bound}\`. The compiler holds this as well, since ` +
          'the table is a `Record` over the tuple, and the case is here so the claim is readable.'
      )
      continue
    }
    if (!exists(row.file)) {
      problems.push(
        `\`BOUND_CONSUMERS['${bound}']\` names ${row.file}, which does not exist. A row pointing ` +
          'at a file nobody has is worse than no row: it reads as an answer.'
      )
      continue
    }
    // THE TABLE IS NOT EVIDENCE FOR ITSELF, and a plant found that it was. `clampToModelBound`
    // lives in the same file as `BOUND_CONSUMERS`, because `AI_MODULE_GRAPH` admits no edge
    // between the two rails that call it, so a row renamed off its consumer still satisfied the
    // search: the new name was right there in the row. The declaration block is removed before
    // looking, so the row has to be answered by code.
    if (!withoutTable(stripComments(read(row.file))).includes(row.symbol)) {
      problems.push(
        `\`BOUND_CONSUMERS['${bound}']\` names \`${row.symbol}\` in ${row.file}, which does not ` +
          'contain it outside its comments. The consumer was renamed or moved and the row did not ' +
          'follow, which is exactly the drift this rule exists for.'
      )
    }
  }
  for (const bound of rows.keys()) {
    if (!tuple.includes(bound)) {
      problems.push(
        `\`BOUND_CONSUMERS\` names \`${bound}\`, which the tuple does not. The two are held ` +
          'total against each other by the compiler, so reaching this means one of them is not ' +
          'the declaration this rule is reading.'
      )
    }
  }
  return problems
}

/** Rule 3: a provider base that resolves a model refuses an empty one. */
export function checkEmptyModelIsRefused(read, bases = PROVIDER_BASES) {
  const problems = []
  let seen = 0
  for (const path of bases) {
    const bare = stripComments(read(path))
    if (!/resolveModel\s*\(/.test(bare)) {
      problems.push(
        `${path}: resolves no model, so rule 3 is watching the wrong file rather than finding ` +
          'nothing wrong. W7’s subject is the base that defaults a model and then dials with it.'
      )
      continue
    }
    seen += 1
    if (!/requires? a model/.test(bare)) {
      problems.push(
        `${path}: resolves a model and never refuses an empty one. \`builtinDefaultModel\` ` +
          'defaults to the empty string, so a subclass passing no built-in, on a deployment ' +
          'naming no `defaultModel`, for a request naming no model, SENDS `model: \'\'` and is ' +
          'charged for whatever the vendor does with it.'
      )
    }
  }
  if (seen === 0) {
    problems.push(
      'rule 3 found no provider base that resolves a model at all, over ' +
        `${bases.length} declared file(s). The corpus is wrong, not the package.`
    )
  }
  return problems
}

/** Every rule. */
export function auditBoundConsumers(typeSource, read, exists) {
  return [
    ...checkTupleMatchesTheType(typeSource),
    ...checkConsumersResolve(typeSource, read, exists),
    ...checkEmptyModelIsRefused(read),
  ]
}

function run() {
  const typePath = join(repoRoot, TYPE_MODULE)
  if (!existsSync(typePath)) {
    console.error(`check-ai-catalog-bound-consumers: ${TYPE_MODULE} is missing.`)
    process.exit(1)
  }
  const read = (path) => readFileSync(join(repoRoot, path), 'utf8')
  const exists = (path) => existsSync(join(repoRoot, path))
  const typeSource = read(TYPE_MODULE)
  const problems = auditBoundConsumers(typeSource, read, exists)
  const tuple = declaredTuple(typeSource) ?? []
  console.log(
    `check-ai-catalog-bound-consumers: ${tuple.length} declared bound(s) derived from ` +
      `\`${ROW_TYPE}\`, each naming a consumer, over ${PROVIDER_BASES.length} provider base(s).`
  )
  if (problems.length > 0) {
    console.error(
      `check-ai-catalog-bound-consumers: ${problems.length} W7 violation(s):\n  ` +
        problems.join('\n  ')
    )
    process.exit(1)
  }
  console.log(
    'check-ai-catalog-bound-consumers: OK (the tuple is the type’s optional numeric fields in ' +
      'both directions, every consumer row resolves, and both provider bases refuse an empty model).'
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
    'export interface ModelCatalogEntry {',
    '  readonly id: string',
    '  readonly maxInputTokens?: number',
    '  readonly maxOutputTokens?: number',
    '  readonly weight: number',
    '}',
    '',
    "export const CATALOG_DECLARED_BOUNDS = ['maxInputTokens', 'maxOutputTokens'] as const",
    '',
    'export const BOUND_CONSUMERS = Object.freeze({',
    '  maxInputTokens: {',
    "    file: 'a.ts',",
    "    symbol: 'contextKey',",
    '  },',
    '  maxOutputTokens: {',
    "    file: 'b.ts',",
    "    symbol: 'clampToModelBound',",
    '  },',
    '})',
    '',
  ].join('\n')

  const FILES = {
    'a.ts': 'function contextKey(entry) { return entry.maxInputTokens }\n',
    'b.ts': 'function clampToModelBound(a, b) { return Math.min(a, b) }\n',
    [PROVIDER_BASES[0]]: 'protected resolveModel(r) {\n  throw new Error("x requires a model")\n}\n',
    [PROVIDER_BASES[1]]: '#resolveModel(r) {\n  throw new Error("x embeddings require a model")\n}\n',
  }
  const read = (path) => FILES[path] ?? ''
  const exists = (path) => Object.hasOwn(FILES, path)

  // --- the readers -----------------------------------------------------------------------------
  check(
    'derivation: the two optional numbers are the bounds',
    numericBounds(TYPE).filter((f) => optionalFields(TYPE).has(f)).join(',') ===
      'maxInputTokens,maxOutputTokens'
  )
  check(
    'derivation: a REQUIRED number is not a declared bound',
    !optionalFields(TYPE).has('weight')
  )
  check('derivation: a string field is not one', !numericBounds(TYPE).includes('id'))
  check(
    'derivation: the tuple is read as its two members',
    (declaredTuple(TYPE) ?? []).join(',') === 'maxInputTokens,maxOutputTokens'
  )
  check(
    'derivation: a tuple that is not `as const` is not read',
    declaredTuple("export const CATALOG_DECLARED_BOUNDS = ['a']\n") === undefined
  )
  check('derivation: both consumer rows are read', (consumerRows(TYPE) ?? new Map()).size === 2)

  // --- rule 1 ----------------------------------------------------------------------------------
  check('rule 1: the real shape is clean', checkTupleMatchesTheType(TYPE).length === 0)
  check(
    'rule 1: a NEW optional numeric field is red, unedited, which is the invariant’s mutant',
    checkTupleMatchesTheType(
      TYPE.replace('  readonly weight: number', '  readonly maxImageBytes?: number\n  readonly weight: number')
    ).some((problem) => problem.includes('maxImageBytes'))
  )
  check(
    'rule 1: a tuple member the type lost is red the other way',
    checkTupleMatchesTheType(TYPE.replace('  readonly maxInputTokens?: number\n', '')).some(
      (problem) => problem.includes('not an optional numeric field')
    )
  )
  check(
    'rule 1: no tuple at all is red',
    checkTupleMatchesTheType(TYPE.replace(' as const', '')).some((problem) =>
      problem.includes('no `CATALOG_DECLARED_BOUNDS`')
    )
  )
  check(
    'rule 1: a type with no optional number is red rather than green over nothing',
    checkTupleMatchesTheType(
      'export interface ModelCatalogEntry {\n  readonly id: string\n}\n' +
        "export const CATALOG_DECLARED_BOUNDS = ['x'] as const\n"
    ).some((problem) => problem.includes('green over nothing') || problem.includes('no optional'))
  )

  // --- rule 2 ----------------------------------------------------------------------------------
  check('rule 2: both rows resolve', checkConsumersResolve(TYPE, read, exists).length === 0)
  check(
    'rule 2: a row naming a file nobody has is red',
    checkConsumersResolve(TYPE.replace("file: 'b.ts'", "file: 'gone.ts'"), read, exists).some(
      (problem) => problem.includes('does not exist')
    )
  )
  check(
    'rule 2: a row naming a symbol the file lost is red, which is the rename case',
    checkConsumersResolve(
      TYPE,
      (path) => (path === 'b.ts' ? 'function somethingElse() {}\n' : read(path)),
      exists
    ).some((problem) => problem.includes('does not'))
  )
  check(
    'rule 2: the TABLE is not evidence for itself, which a plant had to find',
    (() => {
      // The real shape: the consumer lives in the same file as the table. Renaming the row off
      // its consumer must be red even though the new name now appears in that file, inside the row.
      const sameFile = TYPE.replace("file: 'b.ts'", "file: '" + TYPE_MODULE + "'")
      const renamed = sameFile.replace("symbol: 'clampToModelBound'", "symbol: 'clampToSomethingElse'")
      return checkConsumersResolve(
        renamed,
        (path) => (path === TYPE_MODULE ? renamed : read(path)),
        (path) => path === TYPE_MODULE || exists(path)
      ).some((problem) => problem.includes('does not contain it'))
    })()
  )
  check(
    'rule 2: and a consumer that really is in that file still resolves',
    (() => {
      const sameFile = TYPE.replace("file: 'b.ts'", "file: '" + TYPE_MODULE + "'")
      const withCode = sameFile + 'export function clampToModelBound(a, b) { return a }\n'
      return (
        checkConsumersResolve(
          withCode,
          (path) => (path === TYPE_MODULE ? withCode : read(path)),
          (path) => path === TYPE_MODULE || exists(path)
        ).length === 0
      )
    })()
  )
  check(
    'rule 2: a symbol mentioned only in a COMMENT does not count',
    checkConsumersResolve(
      TYPE,
      (path) => (path === 'b.ts' ? '// clampToModelBound used to live here\n' : read(path)),
      exists
    ).some((problem) => problem.includes('outside its comments'))
  )
  check(
    'rule 2: a bound with no row is red',
    checkConsumersResolve(
      TYPE.replace(
        "  maxOutputTokens: {\n    file: 'b.ts',\n    symbol: 'clampToModelBound',\n  },\n",
        ''
      ),
      read,
      exists
    ).some((problem) => problem.includes('no row for'))
  )

  // --- rule 3 ----------------------------------------------------------------------------------
  check('rule 3: both bases refuse', checkEmptyModelIsRefused(read).length === 0)
  check(
    'rule 3: the streaming base without the refusal is red',
    checkEmptyModelIsRefused((path) =>
      path === PROVIDER_BASES[0] ? 'protected resolveModel(r) { return r.model ?? "" }\n' : read(path)
    ).some((problem) => problem.includes('never refuses'))
  )
  check(
    'rule 3: a base that resolves no model at all is red, not quietly clean',
    checkEmptyModelIsRefused((path) => (path === PROVIDER_BASES[0] ? 'export class X {}\n' : read(path))).some(
      (problem) => problem.includes('resolves no model')
    )
  )
  check(
    'rule 3: a refusal named only in a comment does not count',
    checkEmptyModelIsRefused(
      (path) =>
        path === PROVIDER_BASES[0]
          ? 'protected resolveModel(r) {\n  // it requires a model\n  return ""\n}\n'
          : read(path)
    ).some((problem) => problem.includes('never refuses'))
  )

  console.log(`check-ai-catalog-bound-consumers self-test: ${pass}/${pass + fail} cases passed`)
  if (fail > 0) process.exit(1)
}

if (import.meta.main) {
  if (process.argv.includes('--self-test')) selfTest()
  else run()
}
