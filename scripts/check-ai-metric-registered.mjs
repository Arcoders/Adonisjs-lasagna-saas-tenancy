#!/usr/bin/env node
// check-ai-metric-registered: a metric this package emits has a family entry.
//
// D13-I8 (R8) of `17-chat-retrieval.md`: "every `AI_*_METRIC` identifier passed as the second
// argument of an `emitMetric` call in `packages/ai/src` appears in the family table."
//
// ## IT IS A NEW RAIL BECAUSE THE DIRECTION IT CHECKS EXISTS NOWHERE, and R8 reports that as an
// ## inert guard it found rather than as a gap it filled
//
// A first draft of that invariant credited `behavior_ai_metric_families.spec.ts` with "every
// emitted metric name must be registered". That spec asserts the OPPOSITE direction, produced
// within declared, and explicitly pins an unmapped name as a supported outcome. So nothing in this
// repository reddens for an emitted metric with no family entry: it reaches the scrape with a bare
// HELP line and is missing from every list the docs and the other specs consult. R8's own fix order
// puts this rail BEFORE its counter, with the reason stated: "without it the counter can be added,
// emitted and silently unregistered".
//
// ## THE RULES
//
//   1. EVERY EMITTED `AI_*_METRIC` HAS A FAMILY ENTRY. The subject is the second argument of an
//      `emitMetric` call, read from the TypeScript AST, so a constant passed through a local or a
//      table is out of range by construction and says so below rather than being assumed covered.
//   2. EVERY FAMILY A BINDING NAMES HAS HELP TEXT. The counters module maps a metric name to a
//      family and the help table maps a family to a sentence; a binding with no help is what
//      `behavior_ai_metric_families.spec.ts` already catches at the suite, and this is the half
//      that catches it without running one, which is what a guard in the register buys.
//   3. BOTH DIRECTIONS ON THE EMITTED SET. A declared metric constant that NOTHING emits is
//      reported too, because a counter nobody increments is a series an operator will build an
//      alert on and never see fire. It is a WARNING in the output and not a failure, and the
//      distinction is deliberate: 47 constants exist and several are emitted from modules whose
//      call shape rule 1 cannot read, so a hard failure here would be a rule about this scanner's
//      reach rather than about the package.
//   4. ANTI-INERT. The two tables must parse to a non-empty map, the emitted set must be non-empty,
//      and the floors are PARAMETERS with the production values as defaults, so a three-entry
//      fixture cannot retire the rule it is testing.
//
// ## WHAT IT CANNOT DO, in those words
//
// Rule 1 reads a literal identifier in an argument position. A metric emitted through a variable,
// a `Record` lookup or a helper that takes the name is invisible to it, and
// `reportSemanticCacheOutcome` is exactly that shape: it emits from a table keyed on an outcome.
// Those three series are covered by rule 3 instead, which notices a declared constant nothing
// emits, and by `check-ai-semantic-cache-report.mjs`, which owns that family's own invariant.
//
// Pure auditors exported for the self-test and the mutant corpus.

import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import ts from 'typescript'
import { trackedFiles } from './lib/tracked-files.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** The module that maps a metric constant to its family and labels. */
export const COUNTERS = 'packages/ai/src/guards/ai_metric_counters.ts'

/** The module that declares every metric name. */
export const CONSTANTS = 'packages/ai/src/config/constants.ts'

/** A metric constant's shape. `AI_<something>_METRIC`, which is the package's whole convention. */
export const METRIC_NAME = /^AI_[A-Z0-9_]+_METRIC$/

/**
 * Production floors, so a fixture cannot retire a rule by being small.
 *
 * MEASURED AT THE COMMIT THAT LANDS THIS and not chosen: 48 declared constants, 39 bound, 22
 * families with help text and 52 emission sites rule 1 can read. Each floor sits a little under
 * its figure, because what it is for is a parse that stopped matching, not a package that lost one
 * metric. `bound` was 40 in the first draft and the run said 39, which is the arithmetic rather
 * than a disagreement: 36 were bound before this rail, and it found three emitted with no family.
 */
export const FLOORS = Object.freeze({ declared: 40, bound: 36, families: 15, emitted: 20 })

/** Every `AI_*_METRIC` the constants module declares. */
export function declaredMetrics(source) {
  const file = ts.createSourceFile(CONSTANTS, source, ts.ScriptTarget.Latest, true)
  const names = []
  file.forEachChild((node) => {
    if (!ts.isVariableStatement(node)) return
    for (const decl of node.declarationList.declarations) {
      if (ts.isIdentifier(decl.name) && METRIC_NAME.test(decl.name.text)) names.push(decl.name.text)
    }
  })
  return names.sort()
}

/**
 * Every metric constant the counters module BINDS to a family, with the family name.
 *
 * Read from the computed property keys of the bindings object, `[AI_X_METRIC]: { family: '...' }`,
 * which is the one shape that table has.
 */
export function boundFamilies(source) {
  const file = ts.createSourceFile(COUNTERS, source, ts.ScriptTarget.Latest, true)
  const bound = new Map()
  const visit = (node) => {
    if (ts.isPropertyAssignment(node) && ts.isComputedPropertyName(node.name)) {
      const key = node.name.expression
      if (ts.isIdentifier(key) && METRIC_NAME.test(key.text)) {
        let family = null
        if (ts.isObjectLiteralExpression(node.initializer)) {
          for (const prop of node.initializer.properties) {
            if (
              ts.isPropertyAssignment(prop) &&
              ts.isIdentifier(prop.name) &&
              prop.name.text === 'family' &&
              ts.isStringLiteralLike(prop.initializer)
            ) {
              family = prop.initializer.text
            }
          }
        }
        bound.set(key.text, family)
      }
    }
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(file, visit)
  return bound
}

/**
 * Every family name the help table carries a non-empty sentence for.
 *
 * TWO SHAPES, AND THE SECOND ONE BROKE THIS READER THE DAY IT ARRIVED. K6 (D12-I6) of
 * `12-conformance-and-guards.md` gives each entry a required `absence` member, so the table went
 * from `name: '<sentence>'` to `name: { help: '<sentence>', absence: '<meaning>' }` and every
 * initializer stopped being a string literal. This reader found NO helped family, rule 2 reported
 * every bound family as unhelped and rule 4's floor fired on top: the right failure for the wrong
 * reason, a parse that had stopped matching rather than a package that lost its help text. It is
 * the fourth time in this bundle that a reader of a shape rather than of a rule has reported on a
 * table it could no longer read.
 *
 * BOTH SHAPES ARE ACCEPTED AND THE SHAPE IS NOT THIS GUARD'S BUSINESS, which is the correction and
 * not laziness. `MetricFamilyDoc` makes `absence` required, so a family reverting to a bare string
 * does not COMPILE; a scan pinning the object form here would be a second, weaker copy of a rule
 * the compiler already enforces, which is exactly what K1 of the same document exists to delete.
 * What this reader is for is the one question no type answers: does the family a BINDING names
 * have a sentence at all.
 */
export function helpedFamilies(source) {
  const file = ts.createSourceFile(COUNTERS, source, ts.ScriptTarget.Latest, true)
  const helped = new Set()
  const sentence = (node) =>
    (ts.isStringLiteralLike(node) || ts.isTemplateExpression(node)) &&
    node.getText(file).length > 8
  const helpOf = (node) => {
    if (!ts.isObjectLiteralExpression(node)) return undefined
    return node.properties.find(
      (property) =>
        ts.isPropertyAssignment(property) &&
        (ts.isIdentifier(property.name) || ts.isStringLiteralLike(property.name)) &&
        property.name.text === 'help'
    )?.initializer
  }
  const visit = (node) => {
    if (
      ts.isPropertyAssignment(node) &&
      (ts.isIdentifier(node.name) || ts.isStringLiteralLike(node.name)) &&
      /^ai_[a-z0-9_]+$/.test(node.name.text)
    ) {
      const help = helpOf(node.initializer) ?? node.initializer
      if (sentence(help)) helped.add(node.name.text)
    }
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(file, visit)
  return helped
}

/**
 * Every metric constant passed as the SECOND argument of an `emitMetric` call, with its site.
 *
 * `emitMetric(tenantId, NAME, value)` is the seam's shape everywhere in this package, including
 * through `this.deps.emitMetric?.(...)` and a destructured local, because the callee's NAME is what
 * is matched rather than its receiver.
 */
export function emittedMetrics(path, source) {
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true)
  const found = []
  const visit = (node) => {
    if (ts.isCallExpression(node)) {
      const callee = node.expression
      const name = ts.isIdentifier(callee)
        ? callee.text
        : ts.isPropertyAccessExpression(callee)
          ? callee.name.getText(file)
          : null
      const second = node.arguments[1]
      if (
        name === 'emitMetric' &&
        second !== undefined &&
        ts.isIdentifier(second) &&
        METRIC_NAME.test(second.text)
      ) {
        found.push({
          name: second.text,
          path,
          line: file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1,
        })
      }
    }
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(file, visit)
  return found
}

/** Rule 1: every emitted metric is bound to a family. */
export function checkEmittedAreBound(files, bound) {
  const problems = []
  for (const file of files) {
    for (const hit of emittedMetrics(file.path, file.source)) {
      if (bound.has(hit.name)) continue
      problems.push(
        `${hit.path}:${hit.line} emits \`${hit.name}\` and ${COUNTERS} binds it to no family, so ` +
          'it reaches the scrape with a bare HELP line and is missing from every list the docs ' +
          'and the other specs consult. NOTHING ELSE IN THIS REPOSITORY CHECKS THIS DIRECTION: ' +
          '`behavior_ai_metric_families.spec.ts` asserts produced-within-declared and explicitly ' +
          'pins an unmapped name as a supported outcome.'
      )
    }
  }
  return problems
}

/** Rule 2: every family a binding names has help text. */
export function checkBoundFamiliesAreHelped(bound, helped) {
  const problems = []
  for (const [metric, family] of bound) {
    if (family === null) {
      problems.push(
        `${COUNTERS} binds \`${metric}\` with no \`family\` string, so the binding cannot be ` +
          'resolved to a family at all and every rule about families steps over it.'
      )
      continue
    }
    if (helped.has(family)) continue
    problems.push(
      `${COUNTERS} binds \`${metric}\` to the family \`${family}\`, which carries no help text. A ` +
        'family with no sentence reaches the scrape bare and an operator reads a number with no ' +
        'statement of what it counts.'
    )
  }
  return problems
}

/** Rule 4: every table and set has a real subject. */
export function checkTablesAreReal(declared, bound, helped, emitted, floors = FLOORS) {
  const problems = []
  if (declared.length < floors.declared) {
    problems.push(
      `${CONSTANTS} declares ${declared.length} metric constant(s) and the floor is ` +
        `${floors.declared}. Either the parse stopped matching the declarations or the package ` +
        'lost most of its metrics; both are findings, and a rule over an empty set is neither.'
    )
  }
  if (bound.size < floors.bound) {
    problems.push(
      `${COUNTERS} binds ${bound.size} metric(s) and the floor is ${floors.bound}. Rule 1 passes ` +
        'trivially against a binding table the parse could not read.'
    )
  }
  if (helped.size < floors.families) {
    problems.push(
      `${COUNTERS} helps ${helped.size} family(ies) and the floor is ${floors.families}. Rule 2 ` +
        'passes trivially against a help table the parse could not read.'
    )
  }
  if (emitted.length < floors.emitted) {
    problems.push(
      `${emitted.length} emission site(s) found and the floor is ${floors.emitted}. Rule 1 has ` +
        'nothing to judge, which is how a scan reports OK having examined nothing.'
    )
  }
  return problems
}

/** Rule 3: a declared constant nothing emits, as a WARNING rather than a failure. */
export function unemittedMetrics(declared, emitted) {
  const seen = new Set(emitted.map((hit) => hit.name))
  return declared.filter((name) => !seen.has(name))
}

/** All the failing rules. Rule 3's output is returned separately by {@link unemittedMetrics}. */
export function auditMetricRegistration(files, floors = FLOORS) {
  const constants = files.find((file) => file.path === CONSTANTS)
  const counters = files.find((file) => file.path === COUNTERS)
  if (constants === undefined || counters === undefined) {
    return [
      `${CONSTANTS} or ${COUNTERS} is not in the scanned set, so every rule here judges nothing. ` +
        'Either a module moved, in which case the constant moves with it in the same commit, or ' +
        'it is unstaged: every gate here reads `git ls-files`. `constants.ts` carries NUL bytes, ' +
        'so it is read with `readFileSync` and never a shell grep.',
    ]
  }
  const declared = declaredMetrics(constants.source)
  const bound = boundFamilies(counters.source)
  const helped = helpedFamilies(counters.source)
  const emitted = files.flatMap((file) => emittedMetrics(file.path, file.source))
  return [
    ...checkTablesAreReal(declared, bound, helped, emitted, floors),
    ...checkBoundFamiliesAreHelped(bound, helped),
    ...checkEmittedAreBound(files, bound),
  ]
}

function run() {
  const files = trackedFiles(repoRoot, {
    subject: 'ai src (D13-I8)',
    dirs: ['packages/ai/src'],
  }).map((rel) => ({ path: rel, source: readFileSync(join(repoRoot, rel), 'utf8') }))

  const problems = auditMetricRegistration(files)
  if (problems.length > 0) {
    console.error(
      `check-ai-metric-registered: ${problems.length} D13-I8 violation(s):\n  ` +
        problems.join('\n  ')
    )
    process.exit(1)
  }
  const constants = files.find((file) => file.path === CONSTANTS)
  const counters = files.find((file) => file.path === COUNTERS)
  const declared = declaredMetrics(constants.source)
  const bound = boundFamilies(counters.source)
  const emitted = files.flatMap((file) => emittedMetrics(file.path, file.source))
  const unemitted = unemittedMetrics(declared, emitted)
  if (unemitted.length > 0) {
    // Rule 3, and it is a warning by design: several constants are emitted through shapes rule 1
    // cannot read, so a hard failure here would be a rule about this scanner's reach.
    console.log(
      `check-ai-metric-registered: ${unemitted.length} declared metric(s) with no emission this ` +
        `scan can see: ${unemitted.join(', ')}`
    )
  }
  console.log(
    `check-ai-metric-registered: OK (${declared.length} declared, ${bound.size} bound, ` +
      `${emitted.length} emission site(s), every one bound to a family with help text).`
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
  const LOW = { declared: 1, bound: 1, families: 1, emitted: 1 }
  const f = (path, source) => ({ path, source })
  const constants = (body) => f(CONSTANTS, body)
  const counters = (body) => f(COUNTERS, body)
  const goodConstants = constants(
    "export const AI_A_METRIC = 'ai_a'\nexport const AI_B_METRIC = 'ai_b'\n"
  )
  const goodCounters = counters(
    'const BINDINGS = {\n' +
      "  [AI_A_METRIC]: { family: 'ai_a_total', labels: {} },\n" +
      "  [AI_B_METRIC]: { family: 'ai_b_total', labels: {} },\n" +
      '}\n' +
      'const FAMILY_HELP = {\n' +
      '  ai_a_total: {\n' +
      "    help: 'what a counts, at length enough to be a sentence',\n" +
      "    absence: 'no_meaning',\n" +
      '  },\n' +
      '  ai_b_total: {\n' +
      "    help: 'what b counts, at length enough to be a sentence',\n" +
      "    absence: 'not_applicable',\n" +
      '  },\n' +
      '}\n'
  )
  const emitter = (body) => f('packages/ai/src/cost/cost_gate.ts', body)
  const clean = [goodConstants, goodCounters, emitter('emitMetric(t, AI_A_METRIC, 1)\n')]

  check('the clean corpus passes', auditMetricRegistration(clean, LOW).length === 0)

  // Rule 1, the mutant R8 names.
  check(
    'THE MUTANT FAILS: a constant emitted with no family entry',
    auditMetricRegistration(
      [goodConstants, goodCounters, emitter('emitMetric(t, AI_C_METRIC, 1)\n')],
      LOW
    ).some((p) => p.includes('AI_C_METRIC') && p.includes('binds it to no family'))
  )
  check(
    'the seam reached through `this.deps.emitMetric?.(...)` is the same call',
    emittedMetrics('x.ts', 'this.deps.emitMetric?.(t, AI_C_METRIC, 1)\n')[0]?.name ===
      'AI_C_METRIC'
  )
  check(
    'NO FALSE POSITIVE: a metric named in a COMMENT is not an emission',
    auditMetricRegistration(
      [goodConstants, goodCounters, emitter('// emitMetric(t, AI_C_METRIC, 1)\nemitMetric(t, AI_A_METRIC, 1)\n')],
      LOW
    ).length === 0
  )
  check(
    'NO FALSE POSITIVE: a constant in the FIRST or THIRD argument is not the metric name',
    emittedMetrics('x.ts', 'emitMetric(AI_C_METRIC, t, 1)\n').length === 0
  )
  check(
    'a non-constant second argument is out of range rather than a violation',
    emittedMetrics('x.ts', 'emitMetric(t, name, 1)\n').length === 0
  )

  // Rule 2.
  check(
    'A FAMILY WITH NO HELP TEXT FAILS',
    auditMetricRegistration(
      [
        goodConstants,
        counters(
          "const B = {\n  [AI_A_METRIC]: { family: 'ai_a_total' },\n}\nconst H = { ai_z_total: 'x' }\n"
        ),
        emitter('emitMetric(t, AI_A_METRIC, 1)\n'),
      ],
      LOW
    ).some((p) => p.includes('carries no help text'))
  )
  check(
    'a binding with no `family` string at all fails on its own arm',
    auditMetricRegistration(
      [
        goodConstants,
        counters("const B = {\n  [AI_A_METRIC]: { labels: {} },\n}\nconst H = { ai_a_total: 'xxxxxxxxxx' }\n"),
        emitter('emitMetric(t, AI_A_METRIC, 1)\n'),
      ],
      LOW
    ).some((p) => p.includes('no `family` string'))
  )

  // Rule 3, the warning direction.
  check(
    'a declared constant nothing emits is reported',
    unemittedMetrics(['AI_A_METRIC', 'AI_B_METRIC'], [{ name: 'AI_A_METRIC' }]).includes(
      'AI_B_METRIC'
    )
  )

  // Rule 4, anti-inert.
  check(
    'ANTI-INERT: the production floors refuse a three-entry fixture',
    auditMetricRegistration(clean).some((p) => p.includes('the floor is'))
  )
  check(
    'ANTI-INERT: constants.ts missing from the set fails rather than deriving nothing',
    auditMetricRegistration([goodCounters, emitter('emitMetric(t, AI_A_METRIC, 1)\n')], LOW).some(
      (p) => p.includes('judges nothing')
    )
  )
  check(
    'ANTI-INERT: a counters module the parse cannot read fails on its floor',
    auditMetricRegistration(
      [goodConstants, counters('export const nothing = 1\n'), emitter('emitMetric(t, AI_A_METRIC, 1)\n')],
      LOW
    ).some((p) => p.includes('binds 0 metric'))
  )
  check(
    'ANTI-INERT: no emission sites at all fails',
    auditMetricRegistration([goodConstants, goodCounters], LOW).some((p) =>
      p.includes('emission site(s) found')
    )
  )

  // The readers.
  check(
    'the declaration reader ignores a prefix mention in prose',
    declaredMetrics("/** AI_X_METRIC is a shape */\nexport const AI_A_METRIC = 'a'\n").length === 1
  )
  check(
    'the binding reader reads the family off the computed key',
    boundFamilies("const B = { [AI_A_METRIC]: { family: 'ai_a_total' } }\n").get('AI_A_METRIC') ===
      'ai_a_total'
  )
  check(
    'the help reader refuses a one-character sentence',
    helpedFamilies("const H = { ai_a_total: 'x' }\n").has('ai_a_total') === false
  )
  // K6's shape, held in both directions: the sentence is found inside the entry, and an entry
  // whose `help` is a one-character string is refused there too. Without the second of these the
  // widening would accept any object-valued `ai_*` property as helped, which is the floor arm
  // satisfied for the wrong reason.
  check(
    'the help reader reads the sentence out of a { help, absence } entry',
    helpedFamilies(
      "const H = { ai_a_total: { help: 'what a counts, at length', absence: 'no_meaning' } }\n"
    ).has('ai_a_total')
  )
  check(
    'and refuses a one-character sentence inside one',
    helpedFamilies("const H = { ai_a_total: { help: 'x', absence: 'no_meaning' } }\n").has(
      'ai_a_total'
    ) === false
  )

  console.log(`check-ai-metric-registered self-test: ${pass}/${pass + fail} cases passed`)
  if (fail > 0) process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--self-test')) selfTest()
  else run()
}
