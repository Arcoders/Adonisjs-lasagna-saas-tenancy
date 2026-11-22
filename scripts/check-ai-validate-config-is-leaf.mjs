#!/usr/bin/env node
// check-ai-validate-config-is-leaf: boot validation may reach the resolver and nothing heavy, and
// "heavy" is held TRANSITIVELY because one hop is not where this regression comes from.
//
// D8-I5 (P5) of `14-companion.md`: "There is one resolver for the companion's bounds, it lives in a
// leaf, and every field it resolves names the code that applies it."
//
// WHY AN IMPORT RULE IS PART OF THAT INVARIANT. P5 moved `resolveCompanionSettings` out of
// `companion/ai_companion_controller.ts` so that the doctor check and the boot validator could call
// it, and the move was forced by LOAD rather than by taste. `config/validate_config.ts` calls itself
// eager, pure validation and is reached from `config_preset.ts` and the public barrel, which means
// from a host's configuration file: whatever it imports is loaded when a host's config is
// constructed, before anything has booted. The controller value-imports the gate chain, the token
// mint, the image gate, the audit seam, the session store and the rate limiter, so a reader added
// there the obvious way would have given every host's config file a boot-time value edge onto the
// heaviest module in the package. The leaf exists to make the reader cheap, and nothing in the type
// system remembers why.
//
// WHAT THIS DOES NOT DO, said first because the guard is named for a property it only half holds:
// it prevents the import-graph regression and not the restatement. An author who copies the
// resolver's body into this file rather than importing it satisfies every rule here.
// `check-ai-single-resolver.mjs` is the one that catches that, and the two are a pair.
//
// Three rules:
//
//   1. NO FORBIDDEN MODULE IS REACHABLE, TRANSITIVELY, THROUGH VALUE EDGES. The forbidden set is
//      the controller plus the six modules whose load cost is the reason the leaf exists. Held
//      transitively because a direct-import rule is the weaker half of its own property: the way
//      this regresses in practice is not `validate_config -> controller`, which a reviewer would
//      stop, but a validator reaching a rail module that reaches one of these, which no reviewer
//      reading one diff can see. Type-only edges are ignored on purpose: they are erased and cost
//      nothing at run time, which is precisely why the controller's own `import type AiRateLimiter`
//      beside its value import of the same module is not a contradiction.
//   2. THE RESOLVER IS STILL REACHED, which is the direction that forbids nothing. A rule that only
//      denies goes green the moment the reader leaves, and the state it would then be green over is
//      the shipped defect: a boot validator restating the TTL defaults by hand because it could not
//      reach the function that folds them.
//   3. THE CLOSURE STAYS INSIDE A DECLARED SET OF DIRECTORIES. Rule 1 can only forbid modules
//      somebody has already written, so it is blind to a heavy module created tomorrow in a
//      directory boot validation has no business reaching at all. Four directories are admitted and
//      each is one a rail already owns a `TARGET_RULES` row for in `src/module_graph.ts`; a fifth is
//      a finding, which is the rule being conservative in the direction that costs a conversation
//      rather than an incident.
//
// MEASURED WHEN WRITTEN, because the document's version of this rule cannot be implemented. P5
// specifies an allowlist of exactly three value imports, `constants.js`, `isthmus/ai_guard_audit.js`
// and `services/companion_settings.js`, and that sentence predates wave 1: there is no `isthmus/`
// and no `services/` in this tree, and `validate_config.ts` has EIGHTEEN value imports, fifteen of
// them inside its own directory and three of them owned by other rails' `TARGET_RULES` rows. An
// allowlist of three would have been red at fifteen sites over correct code, which is exactly the
// mistake `check-ai-anonymous-route-scoped.mjs`'s rule 1 made against K5's own wording and had to
// be rewritten for. The transitive form holds the property the document was reaching for and
// happens to be stronger.
//
// Pure auditors exported for the self-test and the mutant corpus.

import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import ts from 'typescript'
import { trackedFiles } from './lib/tracked-files.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** The module whose load cost is a host's config file's load cost. */
export const ENTRY = 'packages/ai/src/config/validate_config.ts'

/** The resolver rule 2 requires it to keep reaching. */
export const RESOLVER = 'packages/ai/src/config/companion_settings.ts'

/**
 * What boot validation may not load, with the reason each one is on the list.
 *
 * The controller first, because reaching it undoes the move outright, and then the six modules its
 * own header names as the reason the move was necessary. They are named individually rather than by
 * directory because three of their directories hold modules boot validation legitimately reads.
 */
export const FORBIDDEN = Object.freeze([
  Object.freeze({
    module: 'packages/ai/src/companion/ai_companion_controller.ts',
    why: 'the module the resolver was moved OUT of; reaching it undoes P5 and restores every edge below at once',
  }),
  Object.freeze({
    module: 'packages/ai/src/access/gate_chain.ts',
    why: 'the gate chain, which pulls the whole request-path admission sequence into a config file',
  }),
  Object.freeze({
    module: 'packages/ai/src/companion/companion_token.ts',
    why: 'the token mint, which reaches the MAC derivation and therefore the key material',
  }),
  Object.freeze({
    module: 'packages/ai/src/images/image_gate.ts',
    why: 'the image gate and its signature table, loaded for a host that serves no images',
  }),
  Object.freeze({
    module: 'packages/ai/src/audit/audit_seam.ts',
    why: 'the audit seam, which reaches the chain writer and the hash derivation',
  }),
  Object.freeze({
    module: 'packages/ai/src/companion/companion_session.ts',
    why: 'the session store, which is a Redis client in a module a host config constructs',
  }),
  Object.freeze({
    module: 'packages/ai/src/cost/ai_rate_limiter.ts',
    why: 'the rate limiter, whose own header says it is injected rather than imported so that the eager core services barrel is never loaded here',
  }),
])

/**
 * The directories rule 3 admits, each with the reason it is already permitted.
 *
 * `config/` is the entry's own. The other three are the three `TARGET_RULES` rows that `src` already
 * carries for this exact file, so this rule agrees with the module graph rather than inventing a
 * second opinion about it.
 */
export const ADMITTED_DIRS = Object.freeze([
  Object.freeze({ dir: 'config', why: "the entry's own directory, the config spine" }),
  Object.freeze({
    dir: 'guards',
    why: 'the validator emits a guard event when it refuses a block, so the refusal is auditable (TARGET_RULES, owner D12)',
  }),
  Object.freeze({
    dir: 'compliance',
    why: 'boot validation reads the compliance capability vocabulary to check a host block against it (TARGET_RULES, owner D10)',
  }),
  Object.freeze({
    dir: 'extraction',
    why: 'the validator compiles a host-declared extract schema at boot to reject a bad one early (TARGET_RULES, owner D3)',
  }),
])

/**
 * The relative value-import specifiers of one module, resolved to package-relative paths.
 *
 * A type-only import is not an edge: `import type` and a named list every element of which is
 * `type`-qualified are both erased, and treating them as edges would make this rule red over the
 * controller's own deliberate `import type AiRateLimiter` pattern. A bare side-effect import IS an
 * edge and is counted, which is the case `carry-readers.mjs` was found blind to in the kernel
 * bundle for the same reason it matters here: the module runs.
 */
export function valueEdges(path, source) {
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, /* setParentNodes */ true)
  const edges = []
  file.forEachChild((node) => {
    if (!ts.isImportDeclaration(node)) return
    if (!ts.isStringLiteral(node.moduleSpecifier)) return
    const spec = node.moduleSpecifier.text
    if (!spec.startsWith('.')) return
    const clause = node.importClause
    if (clause !== undefined) {
      if (clause.isTypeOnly) return
      const named = clause.namedBindings
      if (
        clause.name === undefined &&
        named !== undefined &&
        ts.isNamedImports(named) &&
        named.elements.length > 0 &&
        named.elements.every((element) => element.isTypeOnly)
      ) {
        return
      }
    }
    edges.push(resolveSpecifier(path, spec))
  })
  return edges
}

/** Resolve a relative `.js` specifier against an importer's package-relative path. */
function resolveSpecifier(fromPath, spec) {
  const parts = fromPath.split('/').slice(0, -1)
  for (const segment of spec.split('/')) {
    if (segment === '.' || segment === '') continue
    if (segment === '..') parts.pop()
    else parts.push(segment)
  }
  return parts.join('/').replace(/\.js$/, '.ts')
}

/** The transitive value-edge closure of the entry, the entry included. */
export function closureOf(files) {
  const byPath = new Map(files.map((file) => [file.path, file]))
  const seen = new Set()
  const queue = [ENTRY]
  while (queue.length > 0) {
    const current = queue.shift()
    if (seen.has(current)) continue
    seen.add(current)
    const file = byPath.get(current)
    if (file === undefined) continue
    for (const next of valueEdges(current, file.source)) {
      if (!seen.has(next)) queue.push(next)
    }
  }
  return seen
}

/** Rule 1: no forbidden module is in the closure. */
export function checkNothingHeavyIsReached(files, closure) {
  const problems = []
  for (const row of FORBIDDEN) {
    if (files.find((file) => file.path === row.module) === undefined) {
      problems.push(
        `${row.module} is on the forbidden list and is not in the scanned set, so rule 1 holds ` +
          'nothing about it. Either it moved, in which case its FORBIDDEN row moves with it in ' +
          'the same commit, or it is gone and the row is stale: a deny list naming a module that ' +
          'does not exist is a rule that reports OK having examined nothing.'
      )
      continue
    }
    if (!closure.has(row.module)) continue
    problems.push(
      `${ENTRY} reaches ${row.module} through value imports, and it may not: ${row.why}. That ` +
        'file is loaded when a host CONSTRUCTS its configuration, before anything has booted, so ' +
        'this edge is paid by every process that reads a config file. Pass what is needed in, or ' +
        'make the edge type-only.'
    )
  }
  return problems
}

/** Rule 2: the resolver is still reached. The direction that forbids nothing. */
export function checkResolverIsReached(files, closure) {
  const problems = []
  if (files.find((file) => file.path === ENTRY) === undefined) {
    problems.push(
      `${ENTRY} is not in the scanned set, so every rule here has no subject and this guard would ` +
        'report OK over a package whose boot validator imports anything it likes. Either the file ' +
        'moved, in which case ENTRY moves with it, or it is unstaged: every gate here reads ' +
        '`git ls-files`.'
    )
    return problems
  }
  if (files.find((file) => file.path === RESOLVER) === undefined) {
    problems.push(
      `${RESOLVER} is not in the scanned set, so rule 2 cannot tell a resolver that moved from one ` +
        'that was deleted. P5 does not exist without that module.'
    )
    return problems
  }
  if (closure.has(RESOLVER)) return problems
  problems.push(
    `${ENTRY} no longer reaches ${RESOLVER}, so the boot validator is judging companion bounds it ` +
      'does not resolve. That is the shipped defect: it restated the TTL defaults by hand, with no ' +
      'ceiling, because the resolver lived inside the controller and was unreachable from here. A ' +
      'deny list alone would be green over exactly this state.'
  )
  return problems
}

/** Rule 3: the closure stays inside the admitted directories. */
export function checkClosureStaysAdmitted(closure) {
  const problems = []
  const admitted = new Set(ADMITTED_DIRS.map((row) => row.dir))
  const prefix = 'packages/ai/src/'
  for (const module of [...closure].sort()) {
    if (!module.startsWith(prefix)) continue
    const dir = module.slice(prefix.length).split('/')[0]
    if (admitted.has(dir)) continue
    problems.push(
      `${ENTRY} reaches ${module}, whose directory \`${dir}/\` is not one boot validation is ` +
        `admitted to load. The admitted four are ${[...admitted].sort().join(', ')}, each already ` +
        'carrying a TARGET_RULES row in src/module_graph.ts for this very file. Rule 1 can only ' +
        'forbid a module somebody has already written, so this rule is what covers the heavy ' +
        'module created tomorrow: if the edge is right, admit the directory here with the reason, ' +
        'in the same commit.'
    )
  }
  return problems
}

/** All three rules. */
export function auditValidateConfigIsLeaf(files) {
  const closure = closureOf(files)
  const resolver = checkResolverIsReached(files, closure)
  // The entry being absent makes every other rule vacuous, so it is reported alone.
  if (resolver.some((problem) => problem.includes('every rule here has no subject')))
    return resolver
  return [
    ...checkNothingHeavyIsReached(files, closure),
    ...resolver,
    ...checkClosureStaysAdmitted(closure),
  ]
}

function run() {
  const files = trackedFiles(repoRoot, {
    subject: 'ai src (D8-I5)',
    dirs: ['packages/ai/src'],
  }).map((rel) => ({ path: rel, source: readFileSync(join(repoRoot, rel), 'utf8') }))

  const problems = auditValidateConfigIsLeaf(files)
  if (problems.length > 0) {
    console.error(
      `check-ai-validate-config-is-leaf: ${problems.length} D8-I5 violation(s):\n  ` +
        problems.join('\n  ')
    )
    process.exit(1)
  }
  const closure = closureOf(files)
  console.log(
    `check-ai-validate-config-is-leaf: OK (${files.length} file(s); ${closure.size} module(s) in ` +
      `the value closure of ${ENTRY}, over ${ADMITTED_DIRS.length} admitted directory(ies), ` +
      `reaching the resolver and none of the ${FORBIDDEN.length} forbidden module(s)).`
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

  const CONTROLLER = FORBIDDEN[0].module
  const LIMITER = FORBIDDEN[6].module
  // Every forbidden module has to be present or rule 1 reports a stale row, so the clean corpus
  // carries all of them as leaves.
  const stubs = FORBIDDEN.map((row) => ({ path: row.module, source: 'export const x = 1\n' }))
  const entry = (body) => ({ path: ENTRY, source: body })
  const resolver = (body = 'export const y = 1\n') => ({ path: RESOLVER, source: body })
  const clean = (body) => [entry(body), resolver(), ...stubs]

  check(
    'the clean corpus passes',
    auditValidateConfigIsLeaf(clean("import { r } from './companion_settings.js'\n")).length === 0
  )

  // Rule 1, direct and transitive.
  check(
    'A DIRECT edge to the controller fails',
    auditValidateConfigIsLeaf(
      clean(
        "import { r } from './companion_settings.js'\n" +
          "import { q } from '../companion/ai_companion_controller.js'\n"
      )
    ).some((p) => p.includes(CONTROLLER) && p.includes('undoes P5'))
  )
  check(
    'A TRANSITIVE edge fails, which is the half a direct-import rule misses',
    auditValidateConfigIsLeaf([
      entry(
        "import { r } from './companion_settings.js'\nimport { s } from '../extraction/x.js'\n"
      ),
      resolver(),
      {
        path: 'packages/ai/src/extraction/x.ts',
        source: `import { q } from '../cost/ai_rate_limiter.js'\n`,
      },
      ...stubs,
    ]).some((p) => p.includes(LIMITER))
  )
  check(
    'a THREE-hop edge fails too, so the walk is not depth-limited',
    auditValidateConfigIsLeaf([
      entry("import { r } from './companion_settings.js'\nimport { a } from './a.js'\n"),
      resolver(),
      { path: 'packages/ai/src/config/a.ts', source: "import { b } from './b.js'\n" },
      {
        path: 'packages/ai/src/config/b.ts',
        source: "import { c } from '../audit/audit_seam.js'\n",
      },
      ...stubs,
    ]).some((p) => p.includes('audit_seam.ts'))
  )
  check(
    'a TYPE-ONLY edge to a forbidden module is not an edge, since it is erased',
    auditValidateConfigIsLeaf(
      clean(
        "import { r } from './companion_settings.js'\n" +
          "import type AiRateLimiter from '../cost/ai_rate_limiter.js'\n"
      )
    ).length === 0
  )
  check(
    'an all-`type`-qualified NAMED list is not an edge either',
    auditValidateConfigIsLeaf(
      clean(
        "import { r } from './companion_settings.js'\n" +
          "import { type A, type B } from '../cost/ai_rate_limiter.js'\n"
      )
    ).length === 0
  )
  check(
    'a MIXED named list IS an edge, because one value binding loads the module',
    auditValidateConfigIsLeaf(
      clean(
        "import { r } from './companion_settings.js'\n" +
          "import { type A, B } from '../cost/ai_rate_limiter.js'\n"
      )
    ).some((p) => p.includes(LIMITER))
  )
  check(
    'a BARE side-effect import is an edge, because the module runs',
    auditValidateConfigIsLeaf(
      clean("import { r } from './companion_settings.js'\nimport '../cost/ai_rate_limiter.js'\n")
    ).some((p) => p.includes(LIMITER))
  )
  check(
    'a PACKAGE specifier is not a relative edge and is left alone',
    auditValidateConfigIsLeaf(
      clean(
        "import { r } from './companion_settings.js'\n" +
          "import { F } from '@adonisjs-lasagna/sol/observability'\n"
      )
    ).length === 0
  )

  // Rule 2, the direction that forbids nothing.
  check(
    'BOTH DIRECTIONS: an entry that stops reaching the resolver fails',
    auditValidateConfigIsLeaf(clean('export const z = 1\n')).some((p) =>
      p.includes('no longer reaches')
    )
  )
  check(
    'and that failure is the SHIPPED state, so a deny-only rule would be green there',
    checkNothingHeavyIsReached(
      [entry('export const z = 1\n'), resolver(), ...stubs],
      closureOf([entry('export const z = 1\n'), resolver(), ...stubs])
    ).length === 0
  )

  // Rule 3.
  check(
    'a closure escaping the admitted directories fails',
    auditValidateConfigIsLeaf([
      entry("import { r } from './companion_settings.js'\nimport { s } from '../stream/x.js'\n"),
      resolver(),
      { path: 'packages/ai/src/stream/x.ts', source: 'export const q = 1\n' },
      ...stubs,
    ]).some((p) => p.includes('`stream/` is not one'))
  )
  check(
    'rule 3 catches a NEW heavy module rule 1 cannot name',
    auditValidateConfigIsLeaf([
      entry(
        "import { r } from './companion_settings.js'\nimport { s } from '../chat/brand_new.js'\n"
      ),
      resolver(),
      { path: 'packages/ai/src/chat/brand_new.ts', source: 'export const q = 1\n' },
      ...stubs,
    ]).some((p) => p.includes('brand_new.ts'))
  )
  check(
    'each of the four admitted directories is admitted',
    ADMITTED_DIRS.every(
      (row) =>
        checkClosureStaysAdmitted(new Set([ENTRY, `packages/ai/src/${row.dir}/x.ts`])).length === 0
    )
  )

  // Anti-inert, three ways.
  check(
    'ANTI-INERT: the entry missing fails rather than passing over nothing',
    auditValidateConfigIsLeaf([resolver(), ...stubs]).some((p) =>
      p.includes('every rule here has no subject')
    )
  )
  check(
    'ANTI-INERT: and it is reported ALONE, since every other rule is vacuous without it',
    auditValidateConfigIsLeaf([resolver(), ...stubs]).length === 1
  )
  check(
    'ANTI-INERT: the resolver missing fails rather than reading as a moved module',
    auditValidateConfigIsLeaf([
      entry("import { r } from './companion_settings.js'\n"),
      ...stubs,
    ]).some((p) => p.includes('cannot tell a resolver that moved'))
  )
  check(
    'ANTI-INERT: a STALE forbidden row fails rather than silently holding nothing',
    auditValidateConfigIsLeaf([
      entry("import { r } from './companion_settings.js'\n"),
      resolver(),
      ...stubs.slice(1),
    ]).some((p) => p.includes('stale'))
  )

  // The resolver itself, since a cycle would hang the walk.
  check(
    'a CYCLE in the closure terminates rather than hanging',
    auditValidateConfigIsLeaf([
      entry("import { r } from './companion_settings.js'\n"),
      resolver("import { v } from './validate_config.js'\n"),
      ...stubs,
    ]).length === 0
  )
  check(
    'the specifier resolver climbs `..` correctly',
    valueEdges(
      'packages/ai/src/config/validate_config.ts',
      "import { x } from '../guards/a.js'\n"
    )[0] === 'packages/ai/src/guards/a.ts'
  )
  check(
    'and stays put on `./`',
    valueEdges('packages/ai/src/config/validate_config.ts', "import { x } from './a.js'\n")[0] ===
      'packages/ai/src/config/a.ts'
  )

  console.log(`check-ai-validate-config-is-leaf self-test: ${pass}/${pass + fail} cases passed`)
  if (fail > 0) process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--self-test')) selfTest()
  else run()
}
