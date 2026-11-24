#!/usr/bin/env node
// check-ai-caller-varying-hooks: the set of host hooks that can make an answer vary by CALLER is
// derived from the config declarations, and every member is classified.
//
// D13-I4 (R4) of `17-chat-retrieval.md`: "`scripts/check-ai-caller-varying-hooks.mjs` derives the
// same set from `src/define_config.ts` and fails when the two disagree."
//
// ## WHY THIS RAIL GOES FIRST, which is R4's own fix-order row
//
// `ai_semantic_cache_sharing_total.spec.ts` is green today and certifies that
// `decideSemanticCacheSharing` is TOTAL over the chat body. Land the code fix first and that guard
// still certifies the narrower domain, so the next context-bearing hook re-opens the hole behind a
// spec whose name says it cannot. A green guard over the wrong domain is what let this through the
// first time, and that is this rail's whole subject rather than a scheduling preference.
//
// ## THE BUNDLE'S TRAP ARRIVING FROM A THIRD DIRECTION, which R4 records as its own worst finding
//
// R4's first form enumerated "`AiConfig` members whose declared type mentions `HttpContext`". That
// returns exactly ONE member, `resolvePrincipal`, and misses `redactOutput`, the hook the whole
// invariant exists for, because that member names an ALIAS. It also misses `classifier`,
// `retrievalFilter`, `resolveTools` and `authorizeTool`, which are members of NESTED interfaces.
// The mechanism was not weak, it was pointed at a domain that did not contain the hazard, and the
// invariant would have shipped green.
//
// So the derivation is one-hop alias resolution PLUS a transitive walk over the interfaces
// `AiConfig`'s own members name, and the anti-inert clause is a named list of six members the
// derived set must contain, which is the shape `ai_semantic_cache_sharing_total.spec.ts`'s own
// sanity assertion already has.
//
// ## THE RULES
//
//   1. THE DERIVED SET AND THE DECLARED ARRAY AGREE, in both directions. A context-bearing hook
//      added to the config is a red build with NO EDIT HERE, which is the property R4's acceptance
//      asks for in those words, and a member of the array the config no longer has is red too.
//   2. EVERY MEMBER IS CLASSIFIED. The classification table in `semantic_cache.ts` is a `Record`
//      over the array, so the compiler already forces an entry; what this adds is that the entry
//      resolves to a refusal word the module declares or to the caller-invariant marker, rather
//      than to a string somebody typed.
//   3. ANTI-INERT, AS A PARSE ERROR. The derived set must contain all six of {@link MUST_CONTAIN}.
//      A parser that silently returns one member, which is exactly what the first design's did,
//      satisfies rules 1 and 2 against an array of one. This is the arm that makes the derivation
//      answerable rather than agreeable.
//   4. THE TWO MODULES ARE IN THE SCANNED SET and the array is a closed `as const`, because a
//      mutable array is a set a request path could widen.
//
// ## WHAT IT CANNOT DO, in those words, and R4 states it as larger than a residue
//
// A hook that varies by principal WITHOUT taking `HttpContext`, by reading a request-scoped
// container binding inside a `redactOutput` typed `(tenant, chunk)`, is invisible to ANY decidable
// rule over the config file, and R4 does not propose classifying intent. What would close it is a
// declared variance marker per hook in the published config types, or a paired boolean required
// whenever the hook is set, a breaking change across six hooks for a hazard nobody has reported.
//
// Pure auditors exported for the self-test and the mutant corpus.

import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import ts from 'typescript'
import { trackedFiles } from './lib/tracked-files.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** The module that declares the config tree. */
export const CONFIG = 'packages/ai/src/config/define_config.ts'

/** The module that declares the closed array and classifies every member. */
export const CACHE = 'packages/ai/src/cost/semantic_cache.ts'

/** The root interface the walk starts from. */
export const ROOT = 'AiConfig'

/** The closed array's name. */
export const ARRAY = 'AI_CALLER_VARYING_HOOKS'

/** The classification table's name. */
export const TABLE = 'AI_CALLER_VARYING_HOOK_VERDICTS'

/**
 * The three verdict kinds, and R4 types the classification with TWO.
 *
 * R4 writes `Record<hook, SemanticCacheRefusal | typeof CALLER_INVARIANT>`, so a hook is either
 * harmless or disqualifying-when-wired. Three of its own six named hooks are neither: wiring a
 * `retrievalFilter` does not make a non-RAG chat vary by caller, and the request that DOES carry a
 * retrieve block is already refused by the rung above. Typed with two members, a `retrievalFilter`
 * would have to read as disqualifying-when-wired, which would disable sharing for every deployment
 * that has one, on every request, which is a hit-rate regression R4 does not describe.
 *
 * So `covered-by-request` is its own kind and this rule knows all three.
 */
export const VERDICT_KINDS = Object.freeze([
  'invariant',
  'refuses-when-wired',
  'covered-by-request',
])

/**
 * The six the derived set must contain, or the derivation is reported as a PARSE ERROR.
 *
 * Five of the six are what R4's first form missed, and the sixth, `resolvePrincipal`, is the only
 * one it found. Each is a different reason the naive rule fails: `redactOutput` names an alias,
 * `classifier` names an alias AND sits in a nested interface, and `retrievalFilter`,
 * `resolveTools` and `authorizeTool` sit in nested interfaces of their own.
 */
export const MUST_CONTAIN = Object.freeze([
  'redactOutput',
  'classifier',
  'retrievalFilter',
  'resolveTools',
  'authorizeTool',
  'resolvePrincipal',
])

/**
 * Derive the set of config members whose declared type can see an `HttpContext`.
 *
 * ONE-HOP ALIAS RESOLUTION PLUS A TRANSITIVE WALK, and both halves were paid for. A member is kept
 * when its declared type mentions `HttpContext` directly, or when it names a type the same file
 * declares whose declaration mentions it. The walk follows every interface an `AiConfig` member
 * names, transitively, because four of the six hooks sit in nested blocks.
 *
 * `HostSeam<[HttpContext, ...], V>` is a mention inside a type ARGUMENT, which is why the test is
 * over the declaration's text rather than over its shape: a shape rule would need an arm per
 * generic wrapper, and the next wrapper would be the one it did not have.
 */
export function deriveContextHooks(source) {
  const file = ts.createSourceFile(CONFIG, source, ts.ScriptTarget.Latest, true)
  /** Every interface and type alias this file declares, by name. */
  const declarations = new Map()
  const visit = (node) => {
    if (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) {
      declarations.set(node.name.text, node)
    }
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(file, visit)

  /** Whether a declaration's own text can see an `HttpContext`, one hop out. */
  const seesContext = (typeNode, depth = 0) => {
    if (typeNode === undefined) return false
    const text = typeNode.getText(file)
    if (text.includes('HttpContext')) return true
    if (depth > 0) return false
    // One hop: the member names a type this file declares. `getText` on the DECLARATION rather
    // than on the reference, because the reference is just a name.
    for (const name of text.match(/\b[A-Z][A-Za-z0-9_]*\b/g) ?? []) {
      const decl = declarations.get(name)
      if (decl === undefined) continue
      if (decl.getText(file).includes('HttpContext')) return true
    }
    return false
  }

  const found = new Set()
  const seen = new Set()
  const walk = (name) => {
    if (seen.has(name)) return
    seen.add(name)
    const decl = declarations.get(name)
    if (decl === undefined || !ts.isInterfaceDeclaration(decl)) return
    for (const member of decl.members) {
      if (!ts.isPropertySignature(member) || !ts.isIdentifier(member.name)) continue
      if (seesContext(member.type)) {
        found.add(member.name.text)
        continue
      }
      // Not a hook itself: follow it if it names an interface this file declares, which is how
      // the four nested hooks are reached at all.
      for (const inner of (member.type?.getText(file) ?? '').match(/\b[A-Z][A-Za-z0-9_]*\b/g) ??
        []) {
        if (declarations.has(inner)) walk(inner)
      }
    }
  }
  walk(ROOT)
  return [...found].sort()
}

/** The members the closed array declares, in declaration order. */
export function declaredHooks(source) {
  const file = ts.createSourceFile(CACHE, source, ts.ScriptTarget.Latest, true)
  const names = []
  const visit = (node) => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === ARRAY &&
      node.initializer !== undefined
    ) {
      const init = ts.isAsExpression(node.initializer) ? node.initializer.expression : null
      if (init !== null && ts.isArrayLiteralExpression(init)) {
        for (const element of init.elements) {
          if (ts.isStringLiteralLike(element)) names.push(element.text)
        }
      }
    }
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(file, visit)
  return names
}

/** Whether the array is a closed `as const`. A mutable one is a set a request path could widen. */
export function arrayIsConst(source) {
  const file = ts.createSourceFile(CACHE, source, ts.ScriptTarget.Latest, true)
  let isConst = false
  const visit = (node) => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === ARRAY &&
      node.initializer !== undefined &&
      ts.isAsExpression(node.initializer) &&
      node.initializer.type.getText(file) === 'const'
    ) {
      isConst = true
    }
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(file, visit)
  return isConst
}

/** The classification each member gets, as the source spells it. */
export function classifications(source) {
  const file = ts.createSourceFile(CACHE, source, ts.ScriptTarget.Latest, true)
  const table = new Map()
  const visit = (node) => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === TABLE &&
      node.initializer !== undefined
    ) {
      const init = ts.isAsExpression(node.initializer) ? node.initializer.expression : node.initializer
      if (ts.isObjectLiteralExpression(init)) {
        for (const prop of init.properties) {
          if (!ts.isPropertyAssignment(prop)) continue
          const key = ts.isIdentifier(prop.name) || ts.isStringLiteralLike(prop.name) ? prop.name.text : null
          if (key === null) continue
          table.set(key, prop.initializer.getText(file))
        }
      }
    }
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(file, visit)
  return table
}

/** Rule 3: the derivation found the six it must find, or it is a parse error. */
export function checkDerivationIsReal(derived) {
  const problems = []
  for (const name of MUST_CONTAIN) {
    if (derived.includes(name)) continue
    problems.push(
      `the derivation did not find \`${name}\`, which is a PARSE ERROR rather than a finding ` +
        'about the package. R4\'s first form enumerated "AiConfig members whose declared type ' +
        'mentions HttpContext" and returned exactly ONE member, `resolvePrincipal`, missing ' +
        '`redactOutput`, the hook the whole invariant exists for, because that member names an ' +
        'ALIAS, and missing four more because they sit in NESTED interfaces. A parser that ' +
        'silently returns one member satisfies every other rule here against an array of one.'
    )
  }
  return problems
}

/** Rule 1: the derived set and the declared array agree, both ways. */
export function checkSetsAgree(derived, declared) {
  const problems = []
  for (const name of derived) {
    if (declared.includes(name)) continue
    problems.push(
      // THE MESSAGE NAMES THE FILE, and that is not decoration: the mutant corpus filters a
      // guard's findings to the ones naming the file it planted in, so a message carrying only
      // the hook name reads as though the guard had stopped catching its own defect. D10 measured
      // that exact failure in `check-ai-config-consumers.mjs`.
      `${CONFIG}: \`${name}\` is a config hook that can see an HttpContext and ${ARRAY} does ` +
        'not list it, ' +
        'so the sharing decision is blind to it. A caller-varying hook the semantic cache has ' +
        'not classified is a control that ran for caller A and is skipped for caller B: add it ' +
        `to the array and classify it in ${TABLE}, which is a compile error until you do.`
    )
  }
  for (const name of declared) {
    if (derived.includes(name)) continue
    problems.push(
      `${ARRAY} lists \`${name}\` and the config declares no such hook that can see an ` +
        'HttpContext. Either it was renamed, in which case the array moves with it, or it is a ' +
        'row nobody can reach, which makes the array look wider than the decision is.'
    )
  }
  return problems
}

/** Rule 2: every member resolves to a declared refusal word or the invariant marker. */
export function checkEveryMemberIsClassified(declared, table, cacheSource) {
  const problems = []
  for (const name of declared) {
    const verdict = table.get(name)
    if (verdict === undefined) {
      problems.push(
        `${TABLE} carries no entry for \`${name}\`. The table is a Record over the array so the ` +
          'compiler already asks for one; this rule reports it anyway, because a parse that ' +
          'cannot read the table would otherwise pass every member silently.'
      )
      continue
    }
    const kind = /kind:\s*'([a-z-]+)'/.exec(verdict)?.[1]
    if (kind === undefined || !VERDICT_KINDS.includes(kind)) {
      problems.push(
        `${TABLE} classifies \`${name}\` with no recognised \`kind\`. The three are ` +
          `${VERDICT_KINDS.join(', ')}, and a verdict outside them is a classification nobody ` +
          'can act on: the sharing ladder reads `refuses-when-wired` and nothing else.'
      )
      continue
    }
    const why = /why:/.test(verdict)
    if (!why) {
      problems.push(
        `${TABLE} classifies \`${name}\` with no \`why\`. Every arm carries one, because the ` +
          'claim IS the reason: "this hook cannot vary the answer" and "an existing rung already ' +
          'refuses exactly those requests" are both statements a reviewer has to be able to check.'
      )
    }
    if (kind === 'invariant') continue
    const word = /reason:\s*'([a-z_]+)'/.exec(verdict)?.[1]
    if (word !== undefined && cacheSource.includes(`| '${word}'`)) continue
    problems.push(
      `${TABLE} classifies \`${name}\` as \`${kind}\` with the reason ${word ?? '(none)'}, ` +
        'which is not a member of the refusal vocabulary this module declares. A refusal reason ' +
        'rides a metric label, so a word nobody declared is a label nobody can read.'
    )
  }
  return problems
}

/** All four rules. */
export function auditCallerVaryingHooks(files) {
  const config = files.find((file) => file.path === CONFIG)
  const cache = files.find((file) => file.path === CACHE)
  if (config === undefined || cache === undefined) {
    return [
      `${CONFIG} or ${CACHE} is not in the scanned set, so the derivation has no subject and ` +
        'every rule here passes over nothing. Either a module moved, in which case the constant ' +
        'moves with it in the same commit, or it is unstaged: every gate reads `git ls-files`.',
    ]
  }
  const derived = deriveContextHooks(config.source)
  const parseErrors = checkDerivationIsReal(derived)
  if (parseErrors.length > 0) return parseErrors
  const declared = declaredHooks(cache.source)
  const problems = []
  if (!arrayIsConst(cache.source)) {
    problems.push(
      `${ARRAY} is not declared \`as const\`, so it is a mutable array and the Record keyed on it ` +
        'degenerates to a string index. The closedness is the mechanism: adding a member has to ' +
        'be a compile error at the construction site and at the classification table.'
    )
  }
  return [
    ...problems,
    ...checkSetsAgree(derived, declared),
    ...checkEveryMemberIsClassified(declared, classifications(cache.source), cache.source),
  ]
}

function run() {
  const files = trackedFiles(repoRoot, {
    subject: 'ai src (D13-I4)',
    dirs: ['packages/ai/src'],
  }).map((rel) => ({ path: rel, source: readFileSync(join(repoRoot, rel), 'utf8') }))

  const problems = auditCallerVaryingHooks(files)
  if (problems.length > 0) {
    console.error(
      `check-ai-caller-varying-hooks: ${problems.length} D13-I4 violation(s):\n  ` +
        problems.join('\n  ')
    )
    process.exit(1)
  }
  const config = files.find((file) => file.path === CONFIG)
  const derived = deriveContextHooks(config.source)
  console.log(
    `check-ai-caller-varying-hooks: OK (${derived.length} caller-varying hook(s) derived from ` +
      `${CONFIG} and classified in ${CACHE}: ${derived.join(', ')}).`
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
  const f = (path, source) => ({ path, source })

  const CONFIG_SRC =
    "import type { HttpContext } from '@adonisjs/core/http'\n" +
    'export type RedactOutput = (ctx: HttpContext, tenant: T, chunk: string) => string | null\n' +
    'export type RetrievalFilter = (ctx: HttpContext, tenant: T) => S\n' +
    'export type InjectionClassifier = HostSeam<[HttpContext, T, { text: string }], V>\n' +
    'export type AIToolResolver = (ctx: HttpContext, tenant: T) => D[]\n' +
    'export type AIToolAuthorizer = (ctx: HttpContext, tenant: T, name: string) => Sc\n' +
    'export interface AIRetrievalConfig {\n  retrievalFilter?: RetrievalFilter\n}\n' +
    'export interface AIInjectionConfig {\n  classifier?: InjectionClassifier\n}\n' +
    'export interface AIToolsConfig {\n  resolveTools?: AIToolResolver\n' +
    '  authorizeTool?: AIToolAuthorizer\n}\n' +
    'export interface AIOutputConfig {\n  redactOutput?: RedactOutput\n}\n' +
    'export interface AiConfig {\n' +
    '  resolvePrincipal?: (ctx: HttpContext) => string | null\n' +
    '  retrieval?: AIRetrievalConfig\n' +
    '  injection?: AIInjectionConfig\n' +
    '  tools?: AIToolsConfig\n' +
    '  output?: AIOutputConfig\n' +
    '  maxPromptChars?: number\n' +
    '}\n'
  const refuses = (name, reason) =>
    `  ${name}: { kind: 'refuses-when-wired', reason: '${reason}', why: 'because of the thing' },`
  const covered = (name, reason) =>
    `  ${name}: { kind: 'covered-by-request', reason: '${reason}', why: 'because of the thing' },`
  const invariant = (name) => `  ${name}: { kind: 'invariant', why: 'because of the thing' },`
  const cacheSrc = (extra = '', table = null) =>
    "export type SemanticCacheRefusal =\n  | 'disabled'\n  | 'output_transform'\n" +
    "  | 'input_guard'\n  | 'retrieval_ask'\n  | 'tool_loop'\n  | 'no_principal'\n" +
    "  | (string & {})\n" +
    `export const ${ARRAY} = [\n` +
    MUST_CONTAIN.map((name) => `  '${name}',`).join('\n') +
    `\n${extra}] as const\n` +
    `export const ${TABLE} = {\n` +
    (table ??
      [
        refuses('redactOutput', 'output_transform'),
        refuses('classifier', 'input_guard'),
        covered('retrievalFilter', 'retrieval_ask'),
        covered('resolveTools', 'tool_loop'),
        covered('authorizeTool', 'tool_loop'),
        invariant('resolvePrincipal'),
      ].join('\n')) +
    '\n}\n'
  const config = f(CONFIG, CONFIG_SRC)
  const clean = [config, f(CACHE, cacheSrc())]

  check('the clean corpus passes', auditCallerVaryingHooks(clean).length === 0)

  // Rule 3's arm, which is the one R4 calls the bundle's trap from a third direction.
  check(
    'THE DERIVATION FINDS ALL SIX, including the five the naive rule misses',
    MUST_CONTAIN.every((name) => deriveContextHooks(CONFIG_SRC).includes(name))
  )
  check(
    'the ALIAS hop is what finds `redactOutput`, the hook the invariant exists for',
    deriveContextHooks(
      "import type { HttpContext } from 'x'\n" +
        'export type RedactOutput = (ctx: HttpContext, c: string) => string\n' +
        'export interface AIOutputConfig {\n  redactOutput?: RedactOutput\n}\n' +
        'export interface AiConfig {\n  output?: AIOutputConfig\n}\n'
    ).includes('redactOutput')
  )
  check(
    'a hook whose alias does NOT see a context is not derived',
    deriveContextHooks(
      "import type { HttpContext } from 'x'\n" +
        'export type Masker = (tenant: T, chunk: string) => string\n' +
        'export interface AiConfig {\n  mask?: Masker\n  p?: (ctx: HttpContext) => string\n}\n'
    ).includes('mask') === false
  )
  check(
    'ANTI-INERT: a derivation that finds only `resolvePrincipal` is a PARSE ERROR',
    checkDerivationIsReal(['resolvePrincipal']).length === 5
  )

  // Rule 1, the acceptance R4 states in those words.
  check(
    'A NEW CONTEXT-BEARING HOOK FAILS THE SCAN WITHOUT THIS SCRIPT BEING EDITED',
    auditCallerVaryingHooks([
      f(
        CONFIG,
        CONFIG_SRC.replace(
          '  maxPromptChars?: number\n',
          '  sanitizeAnswer?: RedactOutput\n  maxPromptChars?: number\n'
        )
      ),
      f(CACHE, cacheSrc()),
    ]).some((p) => p.includes('sanitizeAnswer') && p.includes('does not list it'))
  )
  check(
    'and a hook in a NESTED block is found too, which is where four of the six live',
    auditCallerVaryingHooks([
      f(
        CONFIG,
        CONFIG_SRC.replace(
          'export interface AIToolsConfig {\n',
          'export interface AIToolsConfig {\n  summarizeArgs?: AIToolResolver\n'
        )
      ),
      f(CACHE, cacheSrc()),
    ]).some((p) => p.includes('summarizeArgs'))
  )
  check(
    'the OTHER direction: an array row the config no longer declares fails',
    auditCallerVaryingHooks([config, f(CACHE, cacheSrc("  'retiredHook',\n"))]).some((p) =>
      p.includes('retiredHook') && p.includes('no such hook')
    )
  )

  // Rule 2.
  check(
    'A MEMBER CLASSIFIED WITH AN UNDECLARED WORD FAILS',
    auditCallerVaryingHooks([
      config,
      f(
        CACHE,
        cacheSrc(
          '',
          [
            refuses('redactOutput', 'made_up_reason'),
            refuses('classifier', 'input_guard'),
            covered('retrievalFilter', 'retrieval_ask'),
            covered('resolveTools', 'tool_loop'),
            covered('authorizeTool', 'tool_loop'),
            invariant('resolvePrincipal'),
          ].join('\n')
        )
      ),
    ]).some((p) => p.includes('made_up_reason'))
  )
  check(
    'the `invariant` kind is a legitimate classification and needs no reason word',
    auditCallerVaryingHooks([
      config,
      f(
        CACHE,
        cacheSrc(
          '',
          [
            invariant('redactOutput'),
            refuses('classifier', 'input_guard'),
            covered('retrievalFilter', 'retrieval_ask'),
            covered('resolveTools', 'tool_loop'),
            covered('authorizeTool', 'tool_loop'),
            invariant('resolvePrincipal'),
          ].join('\n')
        )
      ),
    ]).length === 0
  )
  check(
    'A VERDICT WITH NO RECOGNISED `kind` FAILS, which R4\'s two-member type cannot express',
    auditCallerVaryingHooks([
      config,
      f(
        CACHE,
        cacheSrc(
          '',
          [
            "  redactOutput: 'output_transform',",
            refuses('classifier', 'input_guard'),
            covered('retrievalFilter', 'retrieval_ask'),
            covered('resolveTools', 'tool_loop'),
            covered('authorizeTool', 'tool_loop'),
            invariant('resolvePrincipal'),
          ].join('\n')
        )
      ),
    ]).some((p) => p.includes('no recognised `kind`'))
  )
  check(
    'A VERDICT WITH NO `why` FAILS, because the claim IS the reason',
    auditCallerVaryingHooks([
      config,
      f(
        CACHE,
        cacheSrc(
          '',
          [
            "  redactOutput: { kind: 'refuses-when-wired', reason: 'output_transform' },",
            refuses('classifier', 'input_guard'),
            covered('retrievalFilter', 'retrieval_ask'),
            covered('resolveTools', 'tool_loop'),
            covered('authorizeTool', 'tool_loop'),
            invariant('resolvePrincipal'),
          ].join('\n')
        )
      ),
    ]).some((p) => p.includes('no `why`'))
  )

  // Rule 4.
  check(
    'A MUTABLE ARRAY FAILS, because the closedness is the mechanism',
    auditCallerVaryingHooks([
      config,
      f(CACHE, cacheSrc().replace('] as const', ']')),
    ]).some((p) => p.includes('as const'))
  )
  check(
    'ANTI-INERT: the config missing from the set fails rather than deriving nothing',
    auditCallerVaryingHooks([f(CACHE, cacheSrc())]).some((p) => p.includes('has no subject'))
  )
  check(
    'ANTI-INERT: the cache module missing from the set fails',
    auditCallerVaryingHooks([config]).some((p) => p.includes('has no subject'))
  )

  console.log(`check-ai-caller-varying-hooks self-test: ${pass}/${pass + fail} cases passed`)
  if (fail > 0) process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--self-test')) selfTest()
  else run()
}
