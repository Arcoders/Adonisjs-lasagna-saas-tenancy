#!/usr/bin/env node
// check-ai-semantic-cache-report: one module names the three semantic-cache series, and the two
// places that report an outcome are the two this rail placed.
//
// D13-I3 (R3) of `17-chat-retrieval.md`: "`reportSemanticCacheOutcome(plan, outcome)` is the only
// code in `packages/ai/src` naming the hit, near-hit and miss constants."
//
// ## WHAT THE TYPE ALREADY DOES, so this guard does not claim it
//
// The forcing half of R3 is `SemanticCachePlan`, a discriminated union branded over a non-exported
// `unique symbol` and minted only by `planSemanticCache`. The shipped defect was two independent
// derivations of one fact: `willTrySimilarity` read the retrieval service and the call site four
// hundred lines below read four other things, so with a distance ceiling configured and no
// embedding backend the exact tier reported a miss AND the similarity method reported one, twice
// per shareable request. Restoring that four-clause gate does not compile now, because none of its
// four locals exists, and the similarity method's `retrieval === undefined` arm is deleted by the
// compiler because the arm it is handed carries the seam as a required member. A mutant that does
// not compile is the mechanism rather than an obstacle, which is why the corpus row for this
// pattern plants the OTHER defect.
//
// ## THE RULES
//
//   1. NOTHING OUTSIDE THREE MODULES NAMES A SERIES, by identifier OR by its string value. The
//      identifier half is the one R3 writes; the string half is the hole that half leaves, because
//      `emitMetric(tenant.id, 'ai_semantic_cache_miss', 1)` needs no import at all and is the
//      cheapest way back to a fourth emission site. Both read from the TypeScript AST, so a
//      docblock naming a series is invisible rather than exempted, which this repository's prose
//      needs: three guards and two of the module docblocks discuss these names.
//
//      A STRING LITERAL IS THE SUBJECT HERE AND THAT IS NOT A CONTRADICTION of what D9 and D10
//      measured. Those two rules were about a CAST and a BOUND, constructs the compiler reads as
//      code, so the same six words inside a string are prose. A metric name is a string: the
//      literal IS the thing, and `name.startsWith('ai_semantic_cache_')` in a spec is a reader of
//      the family rather than an emission, which is why the subject is `packages/ai/src` and the
//      prefix is not in {@link SERIES}.
//   2. THE THREE ADMITTED MODULES EACH NAME ALL THREE, in both directions. `constants.ts` declares
//      them, `semantic_cache_report.ts` emits them and `ai_metric_counters.ts` carries their
//      family rows and emits nothing. A rule that only forbids goes green the instant its subject
//      leaves: drop a series from the family table and the counter ships with no documented
//      family, which `ai_metric_families_documented.spec.ts` then cannot force a docs row for.
//   3. THE CALL SITES ARE THE ONES THIS RAIL PLACED, located and not counted. Every call of
//      `reportSemanticCacheOutcome(` under `packages/ai/src` must sit in a declared (file,
//      enclosing function) pair, and each pair's count is pinned. D4 measured a guard that counted
//      `slice(0, MAX_TOOL_DEFS)` sites without locating them, so a plant reproducing the shipped
//      defect kept the count at one and left the gate green: a counter is not a locator. This
//      reports every line it found on either failure, so a third call names itself.
//   4. ANTI-INERT, FOUR ARMS, each covering a different way a rule above becomes vacuous: the
//      three admitted modules present in the scanned set, the reporter's own corpus non-empty, at
//      least one call site anywhere, and the admitted set asserted ABSENT from rule 1's corpus
//      rather than assumed absent. That last arm is D10's lesson stated as a rule: an anti-inert
//      arm whose corpus contained its own subject matched every word against its own declaration
//      and stayed green under a plant.
//
// ## WHAT IT CANNOT DO, in those words, and R3 labels this an honest weak mechanism
//
// Exactly-once is a scan and not a type. The emit seam stays reachable from anywhere in the
// controller class, because it carries every other metric the controller owns, and nothing in
// TypeScript stops a second `reportSemanticCacheOutcome(plan, 'miss')` inside a declared site.
// Rule 3 catches the second CALL and not a loop around the first. What the move buys, which is the
// stronger half, is that no other module can emit these three series at all.
//
// R3 ASKS FOR ONE CALL SITE AND THE TREE ADMITS TWO, which is recorded rather than smoothed away.
// The exact tier's verdict is known inside the step-4 replay loop, which serves frames and
// returns; the similarity tier runs after provider selection, the rate limiter and the liveness
// handle. Threading the hit forward to one statement would mean carrying a served-flag through the
// whole preflight so a replayed request falls out of the bottom of it, which is a worse controller
// than two calls. Both sites sit in one method and rule 3 pins both.
//
// Pure auditors exported for the self-test and the mutant corpus.

import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import ts from 'typescript'
import { trackedFiles } from './lib/tracked-files.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** The one module that may emit the three series. */
export const REPORTER = 'packages/ai/src/cost/semantic_cache_report.ts'

/** The module that carries their family rows and emits nothing. */
export const FAMILY_TABLE = 'packages/ai/src/guards/ai_metric_counters.ts'

/** The module that declares the three names, like every other metric in the package. */
export const DECLARATION = 'packages/ai/src/config/constants.ts'

/** The three admitted modules, in the order a failure should read them. */
export const ADMITTED = Object.freeze([DECLARATION, REPORTER, FAMILY_TABLE])

/** The constant identifiers. */
export const METRICS = Object.freeze([
  'AI_SEMANTIC_CACHE_HIT_METRIC',
  'AI_SEMANTIC_CACHE_NEAR_HIT_METRIC',
  'AI_SEMANTIC_CACHE_MISS_METRIC',
])

/**
 * The series' own string values.
 *
 * The shared prefix `ai_semantic_cache_` is deliberately NOT here. A reader that filters a metrics
 * array by prefix is counting the family, which is what a partition spec has to do, and a rule
 * that refused the prefix would refuse the two cases that hold this invariant.
 */
export const SERIES = Object.freeze([
  'ai_semantic_cache_hit',
  'ai_semantic_cache_near_hit',
  'ai_semantic_cache_miss',
])

/** The reporting function. */
export const REPORTER_FN = 'reportSemanticCacheOutcome'

/**
 * The (file, enclosing function, count) triples this rail placed.
 *
 * Two, and the document asks for one. See the header: the exact tier's verdict and the similarity
 * tier's are three hundred lines and four gates apart, and both sites are in `#chat`.
 */
export const CALL_SITES = Object.freeze([
  Object.freeze({
    path: 'packages/ai/src/chat/ai_chat_controller.ts',
    enclosing: '#chat',
    calls: 2,
  }),
])

/** Whether a path is one of the three modules allowed to name a series. */
export function isAdmitted(path) {
  return ADMITTED.includes(path)
}

/** The corpus rule 1 runs over: every scanned file but the three admitted ones. */
export function rule1Corpus(files) {
  return files.filter((file) => !isAdmitted(file.path))
}

/** Every place a file names one of the series, by identifier or by string value. */
export function seriesMentions(path, source) {
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, /* setParentNodes */ true)
  const found = []
  const at = (node) => file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1
  const visit = (node) => {
    if (ts.isIdentifier(node) && METRICS.includes(node.text)) {
      found.push({ kind: 'identifier', name: node.text, line: at(node) })
    } else if (ts.isStringLiteralLike(node) && SERIES.includes(node.text)) {
      found.push({ kind: 'literal', name: node.text, line: at(node) })
    }
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(file, visit)
  return found
}

/**
 * The name of the function, method or accessor a node sits inside, or `'<module>'`.
 *
 * A private method's name is a `PrivateIdentifier`, whose `text` already carries the `#`, which is
 * what lets a declared site be spelt the way the source spells it.
 */
export function enclosingName(node, file) {
  for (let current = node.parent; current !== undefined; current = current.parent) {
    if (
      ts.isMethodDeclaration(current) ||
      ts.isFunctionDeclaration(current) ||
      ts.isGetAccessorDeclaration(current) ||
      ts.isSetAccessorDeclaration(current)
    ) {
      return current.name === undefined ? '<anonymous>' : current.name.getText(file)
    }
    if (ts.isConstructorDeclaration(current)) return 'constructor'
  }
  return '<module>'
}

/** Every call of the reporter in one file, with its line and the function it sits in. */
export function reporterCalls(path, source) {
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, /* setParentNodes */ true)
  const found = []
  const visit = (node) => {
    if (ts.isCallExpression(node)) {
      const callee = node.expression
      const name = ts.isIdentifier(callee)
        ? callee.text
        : ts.isPropertyAccessExpression(callee)
          ? callee.name.getText(file)
          : null
      if (name === REPORTER_FN) {
        found.push({
          path,
          line: file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1,
          enclosing: enclosingName(node, file),
        })
      }
    }
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(file, visit)
  return found
}

/** Rule 1: nothing outside the three admitted modules names a series. */
export function checkNoForeignSeries(files) {
  const problems = []
  for (const file of rule1Corpus(files)) {
    for (const hit of seriesMentions(file.path, file.source)) {
      problems.push(
        `${file.path}:${hit.line} names the semantic-cache series \`${hit.name}\` as a ` +
          `${hit.kind}, and the only module that may emit one is ${REPORTER}. The three series ` +
          'PARTITION the eligible requests, so exactly one may be incremented per request, and ' +
          'the shipped code held that with two predicates in two places that disagreed: one ' +
          'request incremented one counter twice for every shareable ask on a deployment with a ' +
          `distance ceiling and no embedding backend. Call \`${REPORTER_FN}\` with the plan.`
      )
    }
  }
  return problems
}

/** Rule 2: each admitted module names all three. The direction that forbids nothing. */
export function checkAdmittedNameAllThree(files) {
  const problems = []
  for (const path of ADMITTED) {
    const file = files.find((entry) => entry.path === path)
    if (file === undefined) continue
    const named = new Set(seriesMentions(path, file.source).map((hit) => hit.name))
    for (const metric of METRICS) {
      if (named.has(metric)) continue
      problems.push(
        `${path} does not name \`${metric}\`, and all three admitted modules must name all ` +
          'three: one declares them, one emits them and one carries their family rows. A rule ' +
          'that only forbids goes green the instant its subject leaves, and a series dropped ' +
          'from the family table ships as a counter with no family, which is the state ' +
          '`ai_metric_families_documented.spec.ts` cannot force a docs row for.'
      )
    }
  }
  return problems
}

/** Rule 3: the reporter's call sites are the declared ones, located and counted. */
export function checkCallSitesAreDeclared(files) {
  const problems = []
  const calls = files.flatMap((file) => reporterCalls(file.path, file.source))
  if (calls.length === 0) {
    problems.push(
      `nothing under the scanned set calls \`${REPORTER_FN}\`, so the three series are declared, ` +
        'moved into one module and emitted by NOBODY. That is the partition held perfectly by a ' +
        'counter that never fires, which is worse than the double count it replaced because ' +
        'every ratio reads as zero rather than as wrong.'
    )
    return problems
  }
  const seen = new Map()
  for (const call of calls) {
    const key = `${call.path}::${call.enclosing}`
    const row = seen.get(key) ?? { ...call, lines: [] }
    row.lines.push(call.line)
    seen.set(key, row)
  }
  for (const [key, row] of seen) {
    const declared = CALL_SITES.find(
      (site) => site.path === row.path && site.enclosing === row.enclosing
    )
    if (declared === undefined) {
      problems.push(
        `${row.path}:${row.lines.join(', ')} calls \`${REPORTER_FN}\` inside \`${row.enclosing}\`` +
          ', which is not a declared reporting site. Exactly one of the three series may be ' +
          'incremented per eligible request, and a site this rail did not place is a second ' +
          'verdict for the same request. If the site is right, declare it here in the same ' +
          'commit with the reason it is not a double count.'
      )
      continue
    }
    if (row.lines.length !== declared.calls) {
      problems.push(
        `${row.path} calls \`${REPORTER_FN}\` ${row.lines.length} time(s) inside ` +
          `\`${row.enclosing}\` (lines ${row.lines.join(', ')}) and ${declared.calls} is ` +
          'declared. A count that moved is either a second verdict for one request or a site ' +
          'that stopped reporting; this rule locates them rather than counting them so the ' +
          'message can name which lines it found.'
      )
    }
  }
  for (const site of CALL_SITES) {
    if (seen.has(`${site.path}::${site.enclosing}`)) continue
    problems.push(
      `${site.path} declares ${site.calls} call(s) of \`${REPORTER_FN}\` inside ` +
        `\`${site.enclosing}\` and there are none. Either the site moved, in which case ` +
        'CALL_SITES moves with it in the same commit, or a tier has stopped reporting its ' +
        'outcome and its requests have silently left the denominator.'
    )
  }
  return problems
}

/** Rule 4: the admitted set and the corpus are what this guard thinks they are. */
export function checkCorpusExcludesSubjects(files) {
  const problems = []
  for (const path of ADMITTED) {
    if (files.some((file) => file.path === path)) continue
    problems.push(
      `${path} is not in the scanned set, so rule 2 has no subject for it and rule 1 would judge ` +
        'a package with one of its three admitted modules missing. Either the module moved, in ' +
        'which case the constant here moves with it in the same commit, or it is new and ' +
        'unstaged: every gate here reads `git ls-files`.'
    )
  }
  const corpus = rule1Corpus(files)
  if (corpus.length === 0) {
    problems.push(
      'rule 1 has an EMPTY corpus, so it reports OK having read nothing. Either every tracked ' +
        'file in the scanned set is one of the three admitted modules, or the exclusion is ' +
        'matching more than it should.'
    )
  }
  for (const path of ADMITTED) {
    if (!corpus.some((file) => file.path === path)) continue
    problems.push(
      `${path} is inside rule 1's own corpus, so a module admitted to name the series would be ` +
        'reported as the violation. That is the shape where somebody adds an exemption and the ' +
        'rule stops meaning anything, and it is held here rather than assumed.'
    )
  }
  return problems
}

/** All four rules. */
export function auditSemanticCacheReport(files) {
  return [
    ...checkCorpusExcludesSubjects(files),
    ...checkAdmittedNameAllThree(files),
    ...checkNoForeignSeries(files),
    ...checkCallSitesAreDeclared(files),
  ]
}

function run() {
  const files = trackedFiles(repoRoot, {
    subject: 'ai src (D13-I3)',
    dirs: ['packages/ai/src'],
  }).map((rel) => ({ path: rel, source: readFileSync(join(repoRoot, rel), 'utf8') }))

  const problems = auditSemanticCacheReport(files)
  if (problems.length > 0) {
    console.error(
      `check-ai-semantic-cache-report: ${problems.length} D13-I3 violation(s):\n  ` +
        problems.join('\n  ')
    )
    process.exit(1)
  }
  const sites = CALL_SITES.reduce((total, site) => total + site.calls, 0)
  console.log(
    `check-ai-semantic-cache-report: OK (${rule1Corpus(files).length} file(s) scanned of ` +
      `${files.length} tracked; ${SERIES.length} series named only in ${ADMITTED.length} ` +
      `admitted module(s), each naming all three; ${REPORTER_FN} called ${sites} time(s) at ` +
      `${CALL_SITES.length} declared site(s)).`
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

  const named = (path, source) => ({ path, source })
  const declaration = named(
    DECLARATION,
    METRICS.map((metric, index) => `export const ${metric} = '${SERIES[index]}'`).join('\n') + '\n'
  )
  const reporter = named(
    REPORTER,
    `const BY = {\n  hit: ${METRICS[0]},\n  near_hit: ${METRICS[1]},\n  miss: ${METRICS[2]},\n}\n`
  )
  const familyTable = named(
    FAMILY_TABLE,
    `const FAMILIES = {\n  [${METRICS[0]}]: {},\n  [${METRICS[1]}]: {},\n  [${METRICS[2]}]: {},\n}\n`
  )
  const controller = (body) => named(CALL_SITES[0].path, body)
  const goodController = controller(
    'class C {\n' +
      '  async #chat() {\n' +
      `    ${REPORTER_FN}(this.emit, t, plan, 'miss')\n` +
      `    ${REPORTER_FN}(this.emit, t, plan, near.outcome)\n` +
      '  }\n' +
      '}\n'
  )
  const clean = [declaration, reporter, familyTable, goodController]

  check('the clean corpus passes', auditSemanticCacheReport(clean).length === 0)

  // Rule 1, both halves. The identifier half is R3's; the literal half is the hole it leaves.
  check(
    'THE MUTANT FAILS: the miss constant emitted straight from the controller',
    auditSemanticCacheReport([
      declaration,
      reporter,
      familyTable,
      controller(
        'class C {\n' +
          '  async #chat() {\n' +
          `    ${REPORTER_FN}(this.emit, t, plan, 'miss')\n` +
          `    ${REPORTER_FN}(this.emit, t, plan, near.outcome)\n` +
          '  }\n' +
          `  async #nearReplay() {\n    this.emit?.(t, ${METRICS[2]}, 1)\n  }\n` +
          '}\n'
      ),
    ]).some((p) => p.includes('as a identifier') && p.includes(METRICS[2]))
  )
  check(
    'THE IMPORT-FREE FORM FAILS TOO, which is the half R3 does not write',
    auditSemanticCacheReport([
      declaration,
      reporter,
      familyTable,
      controller(
        'class C {\n' +
          '  async #chat() {\n' +
          `    ${REPORTER_FN}(this.emit, t, plan, 'miss')\n` +
          `    ${REPORTER_FN}(this.emit, t, plan, near.outcome)\n` +
          `    this.emit?.(t, '${SERIES[2]}', 1)\n` +
          '  }\n' +
          '}\n'
      ),
    ]).some((p) => p.includes('as a literal') && p.includes(SERIES[2]))
  )
  check(
    'a FOURTH module importing a constant fails even with no emission',
    auditSemanticCacheReport([
      ...clean,
      named(
        'packages/ai/src/diagnostics/ai_semantic_cache_check.ts',
        `const n = ${METRICS[0]}\n`
      ),
    ]).some((p) => p.includes('ai_semantic_cache_check.ts:1'))
  )
  check(
    'NO FALSE POSITIVE: a series named in a DOCBLOCK is not a mention',
    auditSemanticCacheReport([
      declaration,
      reporter,
      familyTable,
      controller(
        `/** ${METRICS[2]} was emitted here, as '${SERIES[2]}' */\n` +
          'class C {\n' +
          '  async #chat() {\n' +
          `    ${REPORTER_FN}(this.emit, t, plan, 'miss')\n` +
          `    ${REPORTER_FN}(this.emit, t, plan, near.outcome)\n` +
          '  }\n' +
          '}\n'
      ),
    ]).length === 0
  )
  check(
    'NO FALSE POSITIVE: the family PREFIX is not a series, which the partition cases need',
    auditSemanticCacheReport([
      declaration,
      reporter,
      familyTable,
      controller(
        'class C {\n' +
          '  async #chat() {\n' +
          `    ${REPORTER_FN}(this.emit, t, plan, 'miss')\n` +
          `    ${REPORTER_FN}(this.emit, t, plan, near.outcome)\n` +
          "    const n = names.filter((x) => x.startsWith('ai_semantic_cache_'))\n" +
          '  }\n' +
          '}\n'
      ),
    ]).length === 0
  )
  check(
    'the three admitted modules may name all three, which is the point of there being three',
    auditSemanticCacheReport(clean).length === 0
  )

  // Rule 2, the direction that forbids nothing.
  check(
    'BOTH DIRECTIONS: a family table that dropped a series fails',
    auditSemanticCacheReport([
      declaration,
      reporter,
      named(FAMILY_TABLE, `const F = {\n  [${METRICS[0]}]: {},\n  [${METRICS[1]}]: {},\n}\n`),
      goodController,
    ]).some((p) => p.includes(METRICS[2]) && p.includes('must name all'))
  )
  check(
    'a reporter that stopped naming a series fails, which rule 1 is silent about',
    auditSemanticCacheReport([
      declaration,
      named(REPORTER, `const BY = {\n  hit: ${METRICS[0]},\n  near_hit: ${METRICS[1]},\n}\n`),
      familyTable,
      goodController,
    ]).some((p) => p.includes(METRICS[2]) && p.includes('must name all'))
  )

  // Rule 3, the locator.
  check(
    'A THIRD CALL IN THE DECLARED SITE FAILS AND NAMES ITS LINES',
    auditSemanticCacheReport([
      declaration,
      reporter,
      familyTable,
      controller(
        'class C {\n' +
          '  async #chat() {\n' +
          `    ${REPORTER_FN}(a, b, plan, 'miss')\n` +
          `    ${REPORTER_FN}(a, b, plan, 'miss')\n` +
          `    ${REPORTER_FN}(a, b, plan, near.outcome)\n` +
          '  }\n' +
          '}\n'
      ),
    ]).some((p) => p.includes('3 time(s)') && p.includes('lines 3, 4, 5'))
  )
  check(
    'A CALL IN AN UNDECLARED FUNCTION FAILS, which a bare count cannot see',
    auditSemanticCacheReport([
      declaration,
      reporter,
      familyTable,
      controller(
        'class C {\n' +
          '  async #chat() {\n' +
          `    ${REPORTER_FN}(a, b, plan, 'miss')\n` +
          '  }\n' +
          `  async #nearReplay() {\n    ${REPORTER_FN}(a, b, plan, 'miss')\n  }\n` +
          '}\n'
      ),
    ]).some((p) => p.includes('#nearReplay') && p.includes('not a declared reporting site'))
  )
  check(
    'A CALL IN AN UNDECLARED MODULE FAILS',
    auditSemanticCacheReport([
      ...clean,
      named('packages/ai/src/cost/cost_gate.ts', `${REPORTER_FN}(a, b, plan, 'miss')\n`),
    ]).some((p) => p.includes('cost_gate.ts') && p.includes('<module>'))
  )
  check(
    'A DECLARED SITE THAT STOPPED REPORTING FAILS',
    auditSemanticCacheReport([
      declaration,
      reporter,
      familyTable,
      controller('class C {\n  async #chat() {\n    void plan\n  }\n}\n'),
      named('packages/ai/src/cost/cost_gate.ts', `${REPORTER_FN}(a, b, plan, 'miss')\n`),
    ]).some((p) => p.includes('and there are none'))
  )
  check(
    'a call named in a COMMENT is not a call site',
    auditSemanticCacheReport([
      declaration,
      reporter,
      familyTable,
      controller(
        'class C {\n' +
          '  async #chat() {\n' +
          `    ${REPORTER_FN}(a, b, plan, 'miss')\n` +
          `    // a second ${REPORTER_FN}(a, b, plan, 'miss') would be a double count\n` +
          `    ${REPORTER_FN}(a, b, plan, near.outcome)\n` +
          '  }\n' +
          '}\n'
      ),
    ]).length === 0
  )

  // Rule 4, anti-inert. Each absence makes a different rule vacuous.
  check(
    'ANTI-INERT: the reporter missing from the set fails rather than passing',
    auditSemanticCacheReport([declaration, familyTable, goodController]).some((p) =>
      p.includes(`${REPORTER} is not in the scanned set`)
    )
  )
  check(
    'ANTI-INERT: the family table missing from the set fails',
    auditSemanticCacheReport([declaration, reporter, goodController]).some((p) =>
      p.includes(`${FAMILY_TABLE} is not in the scanned set`)
    )
  )
  check(
    'ANTI-INERT: ZERO call sites anywhere fails rather than reading as a perfect partition',
    auditSemanticCacheReport([
      declaration,
      reporter,
      familyTable,
      controller('class C {\n  async #chat() {\n    void plan\n  }\n}\n'),
    ]).some((p) => p.includes('emitted by NOBODY'))
  )
  check(
    'ANTI-INERT: an empty rule-1 corpus fails rather than reporting OK over nothing',
    auditSemanticCacheReport([declaration, reporter, familyTable]).some((p) =>
      p.includes('EMPTY corpus')
    )
  )
  check(
    'ANTI-INERT: the admitted modules are never inside rule 1\'s corpus, held not assumed',
    rule1Corpus(clean).every((file) => !isAdmitted(file.path))
  )

  // The readers themselves.
  check(
    'a series inside a template SUBSTITUTION is code and is found',
    seriesMentions('x.ts', `const s = \`\${${METRICS[0]}}\`\n`).length === 1
  )
  check(
    'a series name inside a template CHUNK is not a mention',
    seriesMentions('x.ts', 'const s = `ai_semantic_cache_hit is the name`\n').length === 0
  )
  check(
    'the enclosing name of a PRIVATE method carries its hash',
    reporterCalls('x.ts', `class C {\n  #m() {\n    ${REPORTER_FN}(a)\n  }\n}\n`)[0]?.enclosing ===
      '#m'
  )
  check(
    'a call at module level reports `<module>` rather than guessing',
    reporterCalls('x.ts', `${REPORTER_FN}(a)\n`)[0]?.enclosing === '<module>'
  )
  check(
    'a METHOD call spelt through a property access is still the reporter',
    reporterCalls('x.ts', `class C {\n  m() {\n    report.${REPORTER_FN}(a)\n  }\n}\n`).length === 1
  )
  check(
    'an arrow inside a method reports the METHOD, so a closure is not an undeclared site',
    reporterCalls('x.ts', `class C {\n  #m() {\n    f(() => ${REPORTER_FN}(a))\n  }\n}\n`)[0]
      ?.enclosing === '#m'
  )

  console.log(`check-ai-semantic-cache-report self-test: ${pass}/${pass + fail} cases passed`)
  if (fail > 0) process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--self-test')) selfTest()
  else run()
}
