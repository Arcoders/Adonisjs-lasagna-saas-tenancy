#!/usr/bin/env node
// check-ai-retrieval-limits: one module resolves a retrieval row count, and the two knobs that
// decide it have no spelling anywhere else in the package that a request path can reach.
//
// D13-I9 (R9) of `17-chat-retrieval.md`: "`resolveRetrievalLimit` exists once and is the only code
// reading `defaultLimit` or `maxLimit`." The substance of that invariant landed with B2 (D10-I2) in
// `5f40c48`: the resolver exists, both call sites read it, one `Math.min` clamps the request and
// the fallback identically, and `assertDerivedBoundRelations` refuses `defaultLimit > maxLimit` at
// boot. What B2 did not land is this scan, and the row at
// `packages/ai/src/gateway/ai_retrieve_controller.ts:208` stayed OPEN saying so in those words.
// The brand B2 landed instead is not a substitute and the two are orthogonal: `RetrievalLimit`
// stops an UNMINTED number reaching the store, and this stops a THIRD site resolving one inline.
//
// ## WHAT THE TYPE ALREADY DOES, so this guard does not claim it
//
// `RetrievalLimit` is a `number` branded over a non-exported `unique symbol`, carried by
// `RetrieveBody.limit`, `RetrievalRequest.limit` and `VectorStoreService.search`'s `opts.limit`, so
// `store.search(tenant, q, { limit: body.limit })` with a raw number does not compile. That is a
// real compile force and it is why this file does not pretend to be the mechanism for the clamp.
// What no type reaches is a fourth module writing `config.ai.retrieval.defaultLimit ?? 8` and
// passing the result through the mint: the brand forces the PATH and never the arithmetic, which
// `retrieval_limit.ts`'s own docblock says in those words.
//
// ## THE SUBJECT IS WIDER THAN THE DOCUMENT'S AND THE WIDENING IS WHY
//
// R9 scopes the rule to `packages/ai/src/gateway/` and says so deliberately, "so
// `define_config.ts`, `validate_config.ts`, the docs and the specs are out of range by
// construction". That directory does not exist: wave 1 moved the kernel's AI sources into nineteen
// modules, the resolver is `src/retrieval/retrieval_limit.ts` (singular) and the two call sites now
// live in `src/retrieval/` and `src/chat/`. Reproducing the document's scoping literally would
// leave a scan over one directory while the other call site sits in a sibling.
//
// So the subject is every tracked `.ts` under `packages/ai/src` EXCEPT `src/config/`, which is
// where the declaration, the validator, the boot relation and the generated key census live. That
// is the same partition the document drew, re-derived against the tree it has to run on, and it is
// strictly stronger: R9 declares "nothing stops a third caller resolving a limit inline outside
// `src/gateway/`" as its known-uncaught residue, and under this corpus a third caller anywhere
// outside `src/config/` is red.
//
// ## THE RULES
//
//   1. NO READ OF `defaultLimit` OR `maxLimit` outside {@link RESOLVER}, over the corpus above.
//      Read from the TypeScript AST and never from text, for the reason D10 measured twice in one
//      pass: a text scan finds a reader for 198 of 200 config fields because the words appear in
//      prose and in unrelated locals, and a bound inside a string literal is not a bound anywhere.
//      Both docblocks that mention `maxLimit` today (`ai_retrieve_controller.ts` and
//      `sources_frame.ts`) are comments, so they are invisible here rather than exempted. What
//      counts is a read: a property access, a property signature, a shorthand or named binding
//      element, a property-assignment name, or an element access whose argument is the string. A
//      BARE string literal is not a read, which is what keeps `config_keys.generated.ts`'s census
//      rows out of the rule on the day somebody moves that file.
//   2. THE RESOLVER ACTUALLY READS BOTH, which is the direction that forbids nothing. A rule that
//      only denies goes green the instant its subject leaves: delete the body of
//      `resolveRetrievalLimit` and rule 1 is silent while every request is served whatever a
//      caller happened to write. This is the same half `check-ai-single-resolver.mjs` rule 2 holds
//      for the companion family, and it is the half that makes rule 1 worth running.
//   3. NEITHER CONSTANT IS IMPORTED OUTSIDE THE RESOLVER AND `src/config/`. This is not in R9 and
//      it went RED on the tree the day it was written, which is the measurement worth keeping:
//      `chat/ai_chat_controller.ts` and `retrieval/ai_retrieve_controller.ts` each still imported
//      `DEFAULT_RETRIEVAL_LIMIT` and `MAX_RETRIEVAL_LIMIT` and used NEITHER. B2 moved the
//      resolution out and left the imports, lint does not flag an unused named import here and
//      `knip:deps` reads package manifests rather than bindings, so two modules carried the whole
//      vocabulary of the defect in scope with nothing able to say so. A module holding both
//      constants is one line away from the asymmetric fallback this rail exists to delete, and that
//      line needs no new import for a reviewer to notice.
//   4. THE CORPUS EXCLUDES ITS OWN SUBJECTS, HELD RATHER THAN ASSUMED. D10 measured an anti-inert
//      arm that searched all of `src/` for the words a module under `src/` declares, so every word
//      matched its own declaration and a plant left three cases green. The exclusions here are the
//      resolver and `src/config/`, and both are asserted absent from rule 1's corpus and present in
//      the tree. A stale exclusion is then red rather than vacuous: if the resolver moves, rule 1
//      reports the resolver itself and rule 2 reports it missing, both of which name the move.
//
// ## WHAT IT CANNOT DO, in those words, and R9 labels this an honest weak mechanism
//
// It is a scan over declarations and not a type. An author who reads the two knobs through a local
// alias built elsewhere (`const r = ai.retrieval; const d = r['default' + 'Limit']`) is invisible
// to it, and so is one who writes the numerals 8 and 50 by hand. What it buys is that the cheap
// routes back to two resolvers, reading the field or reaching for the constant the resolver
// already reads, are a red build that names the line.
//
// Pure auditors exported for the self-test and the mutant corpus.

import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import ts from 'typescript'
import { trackedFiles } from './lib/tracked-files.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** The one module allowed to resolve a retrieval row count. */
export const RESOLVER = 'packages/ai/src/retrieval/retrieval_limit.ts'

/**
 * The directory that owns the two knobs as DATA rather than as a resolved bound.
 *
 * The declaration (`define_config.ts`), the admission checks (`validate_config.ts`), the boot
 * ordering relation (`bound_relations.ts`), the consumer census (`config_consumers.ts`) and the
 * generated key list all live here, and every one of them legitimately names both fields. Scoping
 * by directory rather than by a file list is what keeps rule 1 green the day a sixth config module
 * arrives, and rule 4 is what stops the scoping becoming a hole.
 */
export const CONFIG_DIR = 'packages/ai/src/config/'

/** The module whose presence in rule 1's corpus would mean the config exclusion has gone stale. */
export const DECLARATION_MODULE = 'packages/ai/src/config/define_config.ts'

/** The two host-writable fields that decide a row count. */
export const LIMIT_FIELDS = Object.freeze(['defaultLimit', 'maxLimit'])

/** The two constants the resolver folds them against. Rule 3's subject. */
export const LIMIT_CONSTANTS = Object.freeze(['DEFAULT_RETRIEVAL_LIMIT', 'MAX_RETRIEVAL_LIMIT'])

/** Whether a path is inside the config directory, which owns both fields as data. */
export function inConfigDir(path) {
  return path.startsWith(CONFIG_DIR)
}

/** The corpus rule 1 runs over: everything but the resolver and the config directory. */
export function rule1Corpus(files) {
  return files.filter((file) => file.path !== RESOLVER && !inConfigDir(file.path))
}

/**
 * Every place a file READS one of the two fields, by AST.
 *
 * The six admitted shapes are the ones that are a read of the field and not a mention of its name.
 * `PropertyAccessExpression` is `retrieval.maxLimit`; `PropertySignature` and `PropertyDeclaration`
 * are a re-declaration of the field, which is how a second config shape would smuggle it in;
 * `ShorthandPropertyAssignment`, `PropertyAssignment` and `BindingElement` are the three ways to
 * take it out of or put it into an object; and an `ElementAccessExpression` argument is the string
 * form of the first. A string literal anywhere else is not a read, which is the distinction D9
 * closed in `check-ai-no-count-cast.mjs` and D10 closed again in
 * `check-ai-guard-metadata-bound.mjs`: six words of text the compiler does not read as code.
 */
export function fieldReads(path, source) {
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, /* setParentNodes */ true)
  const found = []
  const at = (node) => file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1
  const visit = (node) => {
    if (ts.isIdentifier(node) && LIMIT_FIELDS.includes(node.text)) {
      const parent = node.parent
      const named =
        (ts.isPropertyAccessExpression(parent) && parent.name === node) ||
        (ts.isPropertySignature(parent) && parent.name === node) ||
        (ts.isPropertyDeclaration(parent) && parent.name === node) ||
        (ts.isPropertyAssignment(parent) && parent.name === node) ||
        ts.isShorthandPropertyAssignment(parent) ||
        (ts.isBindingElement(parent) && (parent.propertyName === node || parent.name === node))
      if (named) found.push({ name: node.text, line: at(node) })
    }
    if (
      ts.isStringLiteralLike(node) &&
      LIMIT_FIELDS.includes(node.text) &&
      ts.isElementAccessExpression(node.parent) &&
      node.parent.argumentExpression === node
    ) {
      found.push({ name: node.text, line: at(node) })
    }
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(file, visit)
  return found
}

/** Every module a file imports one of the two constants from, with the binding's line. */
export function constantImports(path, source) {
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, /* setParentNodes */ true)
  const found = []
  file.forEachChild((node) => {
    if (!ts.isImportDeclaration(node)) return
    const clause = node.importClause
    if (clause === undefined || clause.namedBindings === undefined) return
    if (!ts.isNamedImports(clause.namedBindings)) return
    for (const element of clause.namedBindings.elements) {
      const imported = (element.propertyName ?? element.name).text
      if (!LIMIT_CONSTANTS.includes(imported)) continue
      found.push({
        name: imported,
        line: file.getLineAndCharacterOfPosition(element.getStart(file)).line + 1,
      })
    }
  })
  return found
}

/** Rule 1: nothing outside the resolver reads either field. */
export function checkNoForeignRead(files) {
  const problems = []
  for (const file of rule1Corpus(files)) {
    for (const read of fieldReads(file.path, file.source)) {
      problems.push(
        `${file.path}:${read.line} reads \`${read.name}\`, and the one module that may resolve a ` +
          `retrieval row count is ${RESOLVER}. The clamp was written twice before, in the ` +
          'retrieve controller and in the chat controller, and BOTH copies clamped the requested ' +
          'branch and left the fallback alone, so a host with a cap below the default served ' +
          'every unasked request above its own ceiling. Call `resolveRetrievalLimit` and read ' +
          'what it returns.'
      )
    }
  }
  return problems
}

/** Rule 2: the resolver reads both fields. The direction that forbids nothing. */
export function checkResolverReadsBoth(files) {
  const problems = []
  const resolver = files.find((file) => file.path === RESOLVER)
  if (resolver === undefined) {
    problems.push(
      `${RESOLVER} is not in the scanned set, so rule 2 has no subject and rules 1 and 3 would ` +
        'report OK over a package with no resolver in it at all. Either the module moved, in ' +
        'which case RESOLVER moves with it in the same commit, or it is new and unstaged: every ' +
        'gate here reads `git ls-files`.'
    )
    return problems
  }
  const read = new Set(fieldReads(resolver.path, resolver.source).map((hit) => hit.name))
  for (const field of LIMIT_FIELDS) {
    if (read.has(field)) continue
    problems.push(
      `${RESOLVER} does not read \`${field}\`, so it is a published knob that no resolver folds. ` +
        'A host can set it, pass boot validation and be governed by nothing, which is the R4 ' +
        'shape this bundle is named after applied to a row count. Rule 1 is silent in exactly ' +
        'this state, which is why this direction exists.'
    )
  }
  return problems
}

/** Rule 3: neither constant is imported outside the resolver and the config directory. */
export function checkConstantsStayHome(files) {
  const problems = []
  for (const file of rule1Corpus(files)) {
    for (const hit of constantImports(file.path, file.source)) {
      problems.push(
        `${file.path}:${hit.line} imports \`${hit.name}\`, which only ${RESOLVER} and ` +
          `${CONFIG_DIR} may name. A module holding both retrieval constants in scope is one ` +
          'line away from a second resolver and needs no new import to get there. This rule went ' +
          'red on its first run over two modules that imported BOTH and used NEITHER: B2 moved ' +
          'the resolution out and left the imports, and nothing in this repository could see it.'
      )
    }
  }
  return problems
}

/**
 * Rule 4: the exclusions are real, in both directions.
 *
 * Three absences each make a different rule vacuous, so each is named rather than counted. The
 * third is the one D10 paid for: an anti-inert arm whose corpus contained its own subject matched
 * every word against its own declaration and stayed green under a plant.
 */
export function checkCorpusExcludesSubjects(files) {
  const problems = []
  const corpus = rule1Corpus(files)
  if (corpus.length === 0) {
    problems.push(
      'rule 1 and rule 3 have an EMPTY corpus, so both report OK having read nothing. Either ' +
        `every tracked file under packages/ai/src is inside ${CONFIG_DIR} or the exclusion is ` +
        'matching more than it should.'
    )
  }
  if (corpus.some((file) => file.path === RESOLVER)) {
    problems.push(
      `${RESOLVER} is inside rule 1's own corpus, so the resolver would be reported as the ` +
        'violation it exists to prevent. That is the shape where somebody adds an exemption and ' +
        'the rule stops meaning anything.'
    )
  }
  if (corpus.some((file) => file.path === DECLARATION_MODULE)) {
    problems.push(
      `${DECLARATION_MODULE} is inside rule 1's own corpus, so the DECLARATION of the two fields ` +
        `would read as a foreign resolution. ${CONFIG_DIR} owns both knobs as data and the ` +
        'exclusion is held here rather than assumed, because an exclusion nobody checks is how a ' +
        'rule comes to be green over its own subject.'
    )
  }
  if (!files.some((file) => inConfigDir(file.path))) {
    problems.push(
      `no tracked file sits under ${CONFIG_DIR}, so the config exclusion matches nothing and ` +
        'rule 4 cannot tell a moved directory from a correct one. The directory moved, or the ' +
        'corpus is not what this guard thinks it is.'
    )
  }
  return problems
}

/** All four rules. */
export function auditRetrievalLimits(files) {
  return [
    ...checkCorpusExcludesSubjects(files),
    ...checkResolverReadsBoth(files),
    ...checkNoForeignRead(files),
    ...checkConstantsStayHome(files),
  ]
}

function run() {
  const files = trackedFiles(repoRoot, {
    subject: 'ai src (D13-I9)',
    dirs: ['packages/ai/src'],
  }).map((rel) => ({ path: rel, source: readFileSync(join(repoRoot, rel), 'utf8') }))

  const problems = auditRetrievalLimits(files)
  if (problems.length > 0) {
    console.error(
      `check-ai-retrieval-limits: ${problems.length} D13-I9 violation(s):\n  ` +
        problems.join('\n  ')
    )
    process.exit(1)
  }
  const scanned = rule1Corpus(files).length
  console.log(
    `check-ai-retrieval-limits: OK (${scanned} file(s) scanned of ${files.length} tracked; ` +
      `${LIMIT_FIELDS.join(' and ')} read only in ${RESOLVER}, which reads both; ` +
      `${LIMIT_CONSTANTS.join(' and ')} imported nowhere outside it and ${CONFIG_DIR}).`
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

  const resolver = (body) => ({ path: RESOLVER, source: body })
  const goodResolver = resolver(
    'export function resolveRetrievalLimit(requested, retrieval) {\n' +
      '  const maxLimit = retrieval?.maxLimit ?? MAX_RETRIEVAL_LIMIT\n' +
      '  const configuredDefault = retrieval?.defaultLimit ?? DEFAULT_RETRIEVAL_LIMIT\n' +
      '  return Math.min(requested ?? configuredDefault, maxLimit)\n' +
      '}\n'
  )
  const declaration = (body = 'export interface AIRetrievalConfig {\n  defaultLimit?: number\n  maxLimit?: number\n}\n') => ({
    path: DECLARATION_MODULE,
    source: body,
  })
  const chat = (body) => ({ path: 'packages/ai/src/chat/ai_chat_controller.ts', source: body })
  const clean = [goodResolver, declaration(), chat('const limit = resolveRetrievalLimit(b.limit, ai?.retrieval)\n')]

  check('the clean corpus passes', auditRetrievalLimits(clean).length === 0)

  // Rule 1, the shipped defect in both of its spellings.
  check(
    'THE SHIPPED DEFECT FAILS: an unclamped fallback read outside the resolver',
    auditRetrievalLimits([
      goodResolver,
      declaration(),
      chat('let limit = retrieval?.defaultLimit ?? DEFAULT_RETRIEVAL_LIMIT\n'),
    ]).some((p) => p.includes('ai_chat_controller.ts:1') && p.includes('defaultLimit'))
  )
  check(
    'a read of the CAP outside the resolver fails too',
    auditRetrievalLimits([
      goodResolver,
      declaration(),
      chat('const cap = ai?.retrieval?.maxLimit ?? 50\n'),
    ]).some((p) => p.includes('maxLimit'))
  )
  check(
    'two foreign reads in one file are two findings, not one',
    auditRetrievalLimits([
      goodResolver,
      declaration(),
      chat('const a = r.defaultLimit\nconst b = r.maxLimit\n'),
    ]).filter((p) => p.includes('ai_chat_controller.ts')).length === 2
  )
  check(
    'a DESTRUCTURING read fails, which a property-access-only rule would miss',
    auditRetrievalLimits([
      goodResolver,
      declaration(),
      chat('const { defaultLimit } = ai.retrieval\n'),
    ]).some((p) => p.includes('defaultLimit'))
  )
  check(
    'a RENAMED destructuring read fails, because the property name is what travels',
    auditRetrievalLimits([
      goodResolver,
      declaration(),
      chat('const { maxLimit: cap } = ai.retrieval\n'),
    ]).some((p) => p.includes('maxLimit'))
  )
  check(
    'an ELEMENT ACCESS by string literal fails, the string spelling of the same read',
    auditRetrievalLimits([
      goodResolver,
      declaration(),
      chat("const cap = ai.retrieval['maxLimit']\n"),
    ]).some((p) => p.includes('maxLimit'))
  )
  check(
    'a SECOND declaration of the field outside config fails: a smuggled config shape',
    auditRetrievalLimits([
      goodResolver,
      declaration(),
      chat('interface Opts {\n  maxLimit?: number\n}\n'),
    ]).some((p) => p.includes('maxLimit'))
  )

  // The false-positive direction, which is the whole reason this reads the AST.
  check(
    'NO FALSE POSITIVE: the field named in a DOCBLOCK is not a read',
    auditRetrievalLimits([
      goodResolver,
      declaration(),
      chat('/** clamped to `maxLimit`, defaulting to `defaultLimit` */\nconst n = 1\n'),
    ]).length === 0
  )
  check(
    'NO FALSE POSITIVE: a BARE string literal is not a read, which the key census needs',
    auditRetrievalLimits([
      goodResolver,
      declaration(),
      chat("const keys = ['defaultLimit', 'maxLimit']\n"),
    ]).length === 0
  )
  check(
    'NO FALSE POSITIVE: a dotted config PATH string is not a read of the leaf',
    auditRetrievalLimits([
      goodResolver,
      declaration(),
      chat("const row = 'retrieval.defaultLimit'\n"),
    ]).length === 0
  )
  check(
    'NO FALSE POSITIVE: an unrelated local called `cap` near the words is not a read',
    auditRetrievalLimits([
      goodResolver,
      declaration(),
      chat('// maxLimit lives in config\nconst cap = resolveRetrievalLimit(x, r)\n'),
    ]).length === 0
  )
  check(
    'the RESOLVER may read both, which is the whole point of there being one',
    auditRetrievalLimits([goodResolver, declaration(), chat('const n = 1\n')]).length === 0
  )
  check(
    'the CONFIG directory may read both: five modules there own them as data',
    auditRetrievalLimits([
      goodResolver,
      declaration(),
      {
        path: 'packages/ai/src/config/bound_relations.ts',
        source: 'const lower = config.retrieval?.defaultLimit ?? D\nconst upper = c.retrieval?.maxLimit ?? M\n',
      },
      chat('const n = 1\n'),
    ]).length === 0
  )

  // Rule 2, the direction that forbids nothing.
  check(
    'BOTH DIRECTIONS: a resolver that stopped reading the cap fails',
    auditRetrievalLimits([
      resolver('export function resolveRetrievalLimit(r, c) {\n  return c?.defaultLimit ?? 8\n}\n'),
      declaration(),
      chat('const n = 1\n'),
    ]).some((p) => p.includes('maxLimit') && p.includes('no resolver folds'))
  )
  check(
    'a GUTTED resolver fails twice even though rule 1 is silent',
    auditRetrievalLimits([
      resolver('export function resolveRetrievalLimit() {\n  return 8\n}\n'),
      declaration(),
      chat('const n = 1\n'),
    ]).filter((p) => p.includes('no resolver folds')).length === 2
  )

  // Rule 3, the residue R9 declares open and this closes.
  check(
    'THE REAL LEFTOVER FAILS: a module importing a constant it does not use',
    auditRetrievalLimits([
      goodResolver,
      declaration(),
      chat("import { DEFAULT_RETRIEVAL_LIMIT, MAX_RETRIEVAL_LIMIT } from '../config/constants.js'\n"),
    ]).filter((p) => p.includes('imports')).length === 2
  )
  check(
    'a RENAMED import of a constant fails, because the imported name is what matters',
    auditRetrievalLimits([
      goodResolver,
      declaration(),
      chat("import { MAX_RETRIEVAL_LIMIT as cap } from '../config/constants.js'\n"),
    ]).some((p) => p.includes('MAX_RETRIEVAL_LIMIT'))
  )
  check(
    'the CONFIG directory may import them: the boot relation folds the same defaults',
    auditRetrievalLimits([
      goodResolver,
      declaration(),
      {
        path: 'packages/ai/src/config/bound_relations.ts',
        source: "import { DEFAULT_RETRIEVAL_LIMIT } from './constants.js'\n",
      },
      chat('const n = 1\n'),
    ]).length === 0
  )
  check(
    'the constant named in PROSE is not an import',
    auditRetrievalLimits([
      goodResolver,
      declaration(),
      chat('/** was MAX_RETRIEVAL_LIMIT before B2 */\nconst n = 1\n'),
    ]).length === 0
  )

  // Rule 4, anti-inert. Each absence makes a different rule vacuous.
  check(
    'ANTI-INERT: the resolver missing from the set fails rather than passing',
    auditRetrievalLimits([declaration(), chat('const n = 1\n')]).some((p) =>
      p.includes('rule 2 has no subject')
    )
  )
  check(
    'ANTI-INERT: an empty rule-1 corpus fails rather than reporting OK over nothing',
    auditRetrievalLimits([goodResolver, declaration()]).some((p) => p.includes('EMPTY corpus'))
  )
  check(
    'ANTI-INERT: a config directory with no files fails, so a moved directory is loud',
    auditRetrievalLimits([goodResolver, chat('const n = 1\n')]).some((p) =>
      p.includes('matches nothing')
    )
  )
  check(
    'ANTI-INERT: the corpus never contains the resolver, held rather than assumed',
    rule1Corpus([goodResolver, declaration(), chat('x')]).every((f) => f.path !== RESOLVER)
  )
  check(
    'ANTI-INERT: the corpus never contains the declaration module',
    rule1Corpus([goodResolver, declaration(), chat('x')]).every(
      (f) => f.path !== DECLARATION_MODULE
    )
  )

  // The reader itself, where the two D10 corrections live.
  check(
    'a read inside a template SUBSTITUTION is code and is found',
    fieldReads('x.ts', 'const s = `${r.maxLimit}`\n').length === 1
  )
  check(
    'a field name inside a template CHUNK is not a read',
    fieldReads('x.ts', 'const s = `maxLimit is set`\n').length === 0
  )
  check(
    'the resolver reads exactly the two fields and names the cap three times',
    fieldReads(RESOLVER, goodResolver.source).filter((h) => h.name === 'maxLimit').length === 1
  )
  check(
    'a constant import is found by its IMPORTED name and not its local one',
    constantImports('x.ts', "import { DEFAULT_RETRIEVAL_LIMIT as d } from './c.js'\n")[0]?.name ===
      'DEFAULT_RETRIEVAL_LIMIT'
  )
  check(
    'a namespace import of the constants module is not a named import of either constant',
    constantImports('x.ts', "import * as C from './constants.js'\n").length === 0
  )

  console.log(`check-ai-retrieval-limits self-test: ${pass}/${pass + fail} cases passed`)
  if (fail > 0) process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--self-test')) selfTest()
  else run()
}
