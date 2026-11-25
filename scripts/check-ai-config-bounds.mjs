#!/usr/bin/env node
// check-ai-config-bounds: the config rail's scannable halves, over `packages/ai/src/config`.
//
// B3 (D10-I3) lands it with two rules and B1 (D10-I1) adds its three, which is the same shape
// `check-ai-reserve-choke.mjs` has: one script per subject, rules arriving with the rail that owns
// them. The family convention is a pure exported auditor plus a focused unit spec rather than a
// `--self-test`, stated at `check-ai-invariant-13.mjs:26-28`; this one ships BOTH, because its
// first rule re-runs a generator and the cheapest way to watch that rule fail is from here.
//
// ## RULE 1: THE GENERATED KEY LISTS REPRODUCE
//
// `config_keys.generated.ts` is read off `define_config.ts` by
// `scripts/generate-ai-config-keys.mjs`. This rule renders it again and compares, so a key list
// that drifted from its interface is a red check in both directions: a name missing from a list
// refuses a config that has always worked, and a key with no field is an option a host can write
// and nothing will ever read.
//
// It imports the generator's pure renderer rather than spawning it, for one measured reason: the
// register's runner spawns a guard with NO arguments, so a generator parked in it as an active row
// would WRITE the file it is supposed to be judging and report success.
//
// ## RULE 2: A VALIDATOR OVER A CONFIG BLOCK CONSULTS A LIST
//
// Keyed on the PARAMETER'S DECLARED TYPE and never on the function's name. That is not a style
// preference: `assertRateLimit`, `assertProfile`, `assertObligation` and `assertRequirement` are
// all validators over blocks and none of them matches `assert*Config(`, so a name rule reads green
// over four of the functions it exists to cover. Renaming one must change nothing here.
//
// A validator satisfies the rule two ways, and the second is not an exemption list:
//
//   - it calls `assertKnownKeys`, or
//   - it refuses its whole block UNCONDITIONALLY, which `assertDocumentsConfig` does, because the
//     `documents` block is consumed nowhere and is rejected rather than ignored. A key walk after
//     an unconditional `fail()` is unreachable code, and a hand-written name exemption would have
//     stayed true after somebody made the refusal conditional. The property is checked instead:
//     a top-level `fail(...)` statement in the body.
//
// ## WHAT RULE 2 CANNOT DO, in those words
//
// **Nothing here forces a validator to consult the RIGHT list.**
// `assertKnownKeys('cost', cost, AI_CONFIG_KEY_SPECS.embedding)` typechecks and this rule sees a
// call. What it buys is that a validator with NO call is a red build, which is the failure that
// actually shipped eleven times. The cheap rule that would close it, requiring the path literal
// and the block key to agree, is deliberately deferred and recorded: it is a rule about the fix
// rather than about the defect, and `13-config-boot.md`'s honesty bound says so.
//
// **And a validator whose parameter is `unknown` is invisible to it.**
// `13-config-boot.md` names `assertToolDefinition` (`:1997`) as in scope for this rule, and the
// tree refutes it in both the current and the frozen state: that parameter is `tool: unknown` at
// `e861abd` and today, because the value is judged by `checkToolDefinition`, the same checker the
// REQUEST path reads, in another module. A declared type is the handle this rule has, so a
// validator that declares none is outside it, and the admission belongs here rather than in a
// commit message. `tools.registry[]` has a generated key list that nothing consults for exactly
// that reason.
//
// Pure auditors exported for the self-test, the focused unit spec and the mutant corpus.

import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import ts from 'typescript'
import {
  GENERATED,
  blocksOfTypeNode,
  packageSources,
  renderConfigKeys,
  resolveBlocks,
} from './generate-ai-config-keys.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** The one file whose validators rule 2 judges. */
export const VALIDATOR_MODULE = 'packages/ai/src/config/validate_config.ts'

/** The walk every validator must reach. */
export const WALK = 'assertKnownKeys'

/* ------------------------------------------------------------------ rule 1 */

/** Rule 1: the committed generated file is what the declarations say, and it is the only one. */
export function checkGeneratedKeysReproduce(sources) {
  const problems = []
  // `eslint.config.js` ignores `**/*.generated.ts`, because a formatting error in a file nobody
  // edits by hand is a lint failure with no fix. That exemption is a hole unless the suffix is a
  // census, so it is one: every file wearing the name is a file a generator here reproduces, and
  // there is exactly one. A hand-written module cannot leave the lint set by taking the name.
  const wearing = [...sources.keys()].filter(
    (path) => path.startsWith('packages/ai/src/') && path.endsWith('.generated.ts')
  )
  for (const path of wearing) {
    if (path === GENERATED) continue
    problems.push(
      `${path} is named \`.generated.ts\`, which eslint does not lint, and no generator here ` +
        'reproduces it. Either it is generated and this rule should know about it, or it is ' +
        'hand-written and the name is taking it out of the lint set.'
    )
  }

  const committed = sources.get(GENERATED)
  if (committed === undefined) {
    return [
      ...problems,
      `${GENERATED} is not in the scanned set, so this rule would report OK having compared ` +
        'nothing. The generated key lists are the subject of the whole invariant; a missing ' +
        'subject is a refusal, never a pass.',
    ]
  }
  let rendered
  try {
    rendered = renderConfigKeys(sources)
  } catch (error) {
    return [...problems, `${GENERATED}: the config tree does not resolve. ${error.message}`]
  }
  if (rendered !== committed) {
    problems.push(
      `${GENERATED} is not what the declarations say. Run ` +
        '`node scripts/generate-ai-config-keys.mjs` and read the diff: a key list that drifted ' +
        'from its interface either refuses a config that has always worked or admits an option ' +
        'nothing reads.'
    )
  }
  return problems
}

/* ------------------------------------------------------------------ rule 2 */

/** Whether a function body refuses outright, which makes a key walk unreachable rather than absent. */
export function refusesUnconditionally(fn) {
  for (const statement of fn.body?.statements ?? []) {
    if (!ts.isExpressionStatement(statement)) continue
    const call = statement.expression
    if (
      ts.isCallExpression(call) &&
      ts.isIdentifier(call.expression) &&
      call.expression.text === 'fail'
    ) {
      return true
    }
  }
  return false
}

/** Rule 2: every validator whose parameter is typed by a closed config block consults its list. */
export function checkValidatorsConsultAList(sources) {
  const problems = []
  const text = sources.get(VALIDATOR_MODULE)
  if (text === undefined) {
    return [
      `${VALIDATOR_MODULE} is not in the scanned set, so this rule would report OK having read no ` +
        'validators at all.',
    ]
  }

  const result = resolveBlocks(sources)
  if (result.problems.length > 0) {
    return [
      `the config tree does not resolve, so no validator could be judged: ${result.problems[0]}`,
    ]
  }

  const file = ts.createSourceFile(VALIDATOR_MODULE, text, ts.ScriptTarget.Latest, true)
  let judged = 0
  file.forEachChild((node) => {
    if (!ts.isFunctionDeclaration(node) || node.body === undefined) return
    const name = node.name?.text ?? '<anonymous>'
    for (const parameter of node.parameters) {
      if (parameter.type === undefined) continue
      const paths = blocksOfTypeNode(result, VALIDATOR_MODULE, parameter.type)
      if (paths === null) continue
      const closed = paths.filter((path) => result.blocks.get(path)?.kind === 'closed')
      if (closed.length === 0) continue
      judged++
      const body = node.body.getText(file)
      if (body.includes(`${WALK}(`)) continue
      if (refusesUnconditionally(node)) continue
      const line = text.slice(0, node.getStart(file)).split('\n').length
      problems.push(
        `${VALIDATOR_MODULE}:${line}: \`${name}\` takes \`${parameter.name.getText(file)}\` typed ` +
          `by the config block${closed.length > 1 ? 's' : ''} ${closed.join(', ')} and never ` +
          `calls \`${WALK}\`. A block with no key walk accepts a typo silently, which leaves the ` +
          'option it was meant to set at its default with nothing to say so. Either walk its ' +
          'generated list or refuse the block outright.'
      )
      return
    }
  })

  if (judged === 0) {
    problems.push(
      `${VALIDATOR_MODULE}: no function was judged by rule 2, so it passed over nothing. This file ` +
        'declares more than twenty validators over config blocks; if none resolved, the parameter ' +
        'types moved or the block walk broke.'
    )
  }
  return problems
}

/* ------------------------------------------------------------------ rules 3, 4 and 5 (B1) */

/** The three numeric admission helpers B1 leaves, plus the two shape helpers beside them. */
export const ADMISSION_HELPERS = ['assertBoundedInteger', 'assertRange', 'assertFraction']

/**
 * Where a numeric predicate may be written, per module.
 *
 * ## IT WENT RED OVER K1 AND IT WAS RIGHT, which is worth the paragraph
 *
 * `assertContractVersion` was one of these homes, and K1 (D12-I1) of
 * `12-conformance-and-guards.md` deleted it: that function's `Number.isInteger` was one of TEN
 * hand-rolled readings of a seam's declared contract version, and the conformance harness held the
 * four weakest. So rule 3 found four of its five exempted bodies and reported exactly what its own
 * message says it reports, "a missing helper means the admission moved, and a scan that cannot
 * find its exemptions is about to report the whole file". Only the register's run can see that:
 * no typecheck and no spec in the suite reads this list.
 *
 * ## THE SUBJECT WIDENS RATHER THAN THE LIST SHRINKING, and that is the correction
 *
 * Dropping the row alone would have cost the rule its reach: the predicate did not go away, it
 * moved into `config/seam_contract.ts`, which this rule did not read, so the one admission every
 * host seam's version passes through would have been the one place an inline bound was invisible.
 * The map carries the module as well as the name, and both directions are held: a declared home
 * that is not in the file is red, and a `Number.is*` outside one is red.
 */
export const PREDICATE_HOMES_BY_MODULE = Object.freeze({
  [VALIDATOR_MODULE]: [...ADMISSION_HELPERS, 'assertBoundedList'],
  'packages/ai/src/config/seam_contract.ts': ['admitSeamContract'],
})

/** Every declared home, flattened, for the messages and for rule 3's own arithmetic. */
export const PREDICATE_HOMES = Object.values(PREDICATE_HOMES_BY_MODULE).flat()

/** The peers B1 deleted. A re-introduced one is the free choice coming back. */
export const DELETED_PEERS = [
  'assertPositiveInteger',
  'assertDocumentBound',
  'assertBound',
  'assertExtractBound',
]

/**
 * Blank comments and all three string forms, so prose and a message never read as code.
 *
 * EVERY REPLACEMENT PRESERVES LENGTH, and that is not tidiness. Rule 3 finds its hits in the
 * stripped text and decides whether each one sits inside a helper body whose span the TypeScript
 * parser measured on the original, so a replacement that shortens the text shifts every offset
 * after it. The first version deleted line comments outright and the rule then reported four of
 * the five helper bodies it exempts as violations: the exemption was correct and the arithmetic
 * was not. A strip that changes length is a strip that cannot be mixed with a parse.
 */
export function stripForScan(source) {
  const blank = (hit) => hit.replace(/[^\n]/g, ' ')
  return source
    .replace(/\/\*[\s\S]*?\*\//g, blank)
    .replace(/\/\/[^\n]*/g, blank)
    .replace(/`(?:\\.|[^`\\])*`/g, blank)
    .replace(/'(?:\\.|[^'\\\n])*'/g, blank)
    .replace(/"(?:\\.|[^"\\\n])*"/g, blank)
}

/** The line a character offset falls on, one-indexed. */
function lineAt(text, index) {
  return text.slice(0, index).split('\n').length
}

/** The body span of each named top-level function, as [start, end) offsets. */
function bodySpans(file, text, names) {
  const spans = []
  file.forEachChild((node) => {
    if (!ts.isFunctionDeclaration(node) || node.body === undefined) return
    if (!names.includes(node.name?.text ?? '')) return
    spans.push([node.body.getStart(file), node.body.getEnd()])
  })
  void text
  return spans
}

/**
 * Rule 3: `Number.isInteger(` and `Number.isFinite(` appear nowhere outside the helper bodies.
 *
 * This is the half the invariant labels an HONEST WEAK MECHANISM in those words: totality over the
 * file is a scan and not a type, because nothing in TypeScript stops an author writing
 * `if (!Number.isInteger(x) || x <= 0) fail(...)` inline. What the scan buys is that the inline
 * form is a red build rather than a review question, and what the helper collapse buys is that it
 * needs NO EXEMPTION LIST: the six identical contract-version copies were the largest legitimate
 * inline population, and each became one call.
 *
 * TWO MODULES SINCE K1, per {@link PREDICATE_HOMES_BY_MODULE}, because the seam-version predicate
 * left this file for `config/seam_contract.ts` rather than disappearing.
 */
export function checkNoInlineNumericPredicate(sources) {
  const problems = []
  for (const [module, homes] of Object.entries(PREDICATE_HOMES_BY_MODULE)) {
    const text = sources.get(module)
    if (text === undefined) {
      problems.push(`${module} is not in the scanned set, so rule 3 would examine nothing there.`)
      continue
    }
    const file = ts.createSourceFile(module, text, ts.ScriptTarget.Latest, true)
    const spans = bodySpans(file, text, homes)
    if (spans.length !== homes.length) {
      problems.push(
        `${module}: rule 3 found ${spans.length} of the ${homes.length} helper ` +
          `bodies it exempts (${homes.join(', ')}). A missing helper means the admission ` +
          'moved, and a scan that cannot find its exemptions is about to report the whole file.'
      )
      continue
    }
    const bare = stripForScan(text)
    for (const hit of bare.matchAll(/Number\.is(?:Integer|Finite)\(/g)) {
      if (spans.some(([from, to]) => hit.index >= from && hit.index < to)) continue
      problems.push(
        `${module}:${lineAt(bare, hit.index)}: \`${hit[0]}\` is written outside the ` +
          'admission helpers. A number admitted inline is a number with whatever bound its author ' +
          `reached for; route it through ${ADMISSION_HELPERS.join(', ')} or, for a seam version, ` +
          'admitSeamContract.'
      )
    }
  }
  return problems
}

/**
 * Rule 4: a ceiling is an identifier, never a literal.
 *
 * It holds the third argument of `assertBoundedInteger` and the third and fourth of `assertRange`.
 * **What it cannot do, in those words: it proves an identifier named `MAX_*` was passed and never
 * that its value is right.** What it buys is that changing a bound is a change to a declaration
 * that carries a docblock saying what the number is for, rather than a digit somewhere in two
 * thousand lines of validator, and that the twenty-two ceilings this rail added can be read side
 * by side.
 */
export function checkCeilingsAreNamed(sources) {
  const problems = []
  const text = sources.get(VALIDATOR_MODULE)
  if (text === undefined) {
    return [`${VALIDATOR_MODULE} is not in the scanned set, so rule 4 would examine nothing.`]
  }
  const file = ts.createSourceFile(VALIDATOR_MODULE, text, ts.ScriptTarget.Latest, true)
  let judged = 0
  const visit = (node) => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      const name = node.expression.text
      const positions =
        name === 'assertBoundedInteger' || name === 'assertBoundedList'
          ? [2]
          : name === 'assertRange'
            ? [2, 3]
            : []
      for (const at of positions) {
        const argument = node.arguments[at]
        if (argument === undefined) continue
        judged++
        // THE FLOOR POSITION ADMITS 0 AND 1 AND NOTHING ELSE, which narrows what
        // `13-config-boot.md` asks for and says why. It wants no literal in a `min` or a `max`
        // position; the rule is about a bound somebody CHOSE, and a floor of zero or one is a
        // structural fact about the quantity rather than a choice: zero means "no retained tail"
        // and one means "at least one of the thing". `MIN_ZERO = 0` would be ceremony with a
        // docblock. Any other floor IS a choice and is refused here like a ceiling.
        if (name === 'assertRange' && at === 2 && ts.isNumericLiteral(argument)) {
          if (argument.text === '0' || argument.text === '1') continue
        }
        if (ts.isIdentifier(argument)) {
          if (/^MAX_/.test(argument.text)) continue
          problems.push(
            `${VALIDATOR_MODULE}:${lineAt(text, argument.getStart(file))}: \`${name}\` is given ` +
              `\`${argument.text}\` as a bound and the rule wants a \`MAX_*\` declaration. A ` +
              'ceiling whose name does not say it is one is a ceiling nobody finds when they ' +
              'go looking for the number.'
          )
          continue
        }
        problems.push(
          `${VALIDATOR_MODULE}:${lineAt(text, argument.getStart(file))}: \`${name}\` is given the ` +
            `literal \`${argument.getText(file)}\` as a bound. Declare it as a \`MAX_*\` const ` +
            'with a docblock saying what the number is for: a bound written at its call site is ' +
            'a number with no argument attached to it.'
        )
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
  if (judged === 0) {
    problems.push(
      `${VALIDATOR_MODULE}: rule 4 judged no bound at all, so it passed over nothing. This file ` +
        'admits more than forty bounded knobs; if none resolved, the helpers were renamed.'
    )
  }
  return problems
}

/**
 * Rule 5: no two-parameter admission helper comes back.
 *
 * Deleting `assertPositiveInteger` is the mechanism of the whole invariant: its twenty-four call
 * sites stopped resolving, so each had to name a ceiling to compile again. That mechanism lasts
 * exactly as long as nobody writes the helper back, which costs one function and would re-open
 * every site at once, so the four deleted peers are held by NAME and a new helper taking a label
 * and a value and nothing else is refused by SHAPE.
 */
export function checkNoWeakAdmissionHelper(sources) {
  const problems = []
  const text = sources.get(VALIDATOR_MODULE)
  if (text === undefined) {
    return [`${VALIDATOR_MODULE} is not in the scanned set, so rule 5 would examine nothing.`]
  }
  const file = ts.createSourceFile(VALIDATOR_MODULE, text, ts.ScriptTarget.Latest, true)
  file.forEachChild((node) => {
    if (!ts.isFunctionDeclaration(node) || node.body === undefined) return
    const name = node.name?.text ?? ''
    const line = lineAt(text, node.getStart(file))
    if (DELETED_PEERS.includes(name)) {
      problems.push(
        `${VALIDATOR_MODULE}:${line}: \`${name}\` is back. B1 deleted it so that every call site ` +
          'would have to name a ceiling to compile; one function restores the free choice at all ' +
          'of them at once.'
      )
      return
    }
    if (PREDICATE_HOMES.includes(name)) return
    // By shape: a validator that takes a label and a value and nothing else, and decides what a
    // number is, is `assertPositiveInteger` under another name.
    if (node.parameters.length !== 2) return
    const body = node.body.getText(file)
    if (!/Number\.is(?:Integer|Finite)\(/.test(stripForScan(body))) return
    problems.push(
      `${VALIDATOR_MODULE}:${line}: \`${name}\` takes two parameters and decides what a number ` +
        'is, which is the admission helper B1 deleted wearing a different name. Give it a bound.'
    )
  })
  return problems
}

/** All five rules over one source map. */
export function auditConfigBounds(sources) {
  return [
    ...checkGeneratedKeysReproduce(sources),
    ...checkValidatorsConsultAList(sources),
    ...checkNoInlineNumericPredicate(sources),
    ...checkCeilingsAreNamed(sources),
    ...checkNoWeakAdmissionHelper(sources),
  ]
}

function run() {
  const sources = packageSources(repoRoot)
  const problems = auditConfigBounds(sources)
  if (problems.length > 0) {
    console.error(
      `check-ai-config-bounds: ${problems.length} violation(s):\n  ` + problems.join('\n  ')
    )
    process.exit(1)
  }
  const { blocks } = resolveBlocks(sources)
  const closed = [...blocks.values()].filter((spec) => spec.kind === 'closed').length
  console.log(
    `check-ai-config-bounds: OK (${blocks.size} config block(s), ${closed} closed; the generated ` +
      'key lists reproduce and every validator over a closed block consults one).'
  )
}

/* ------------------------------------------------------------------ self-test */

function selfTest() {
  let pass = 0
  let fail = 0
  const check = (name, condition) => {
    if (condition) pass++
    else {
      fail++
      console.error(`  FAIL ${name}`)
    }
  }

  // The real tree is the clean fixture for rule 1: rendering a hand-written miniature of
  // `define_config.ts` would test the generator against itself and say nothing about the file this
  // repository ships.
  const real = packageSources(repoRoot)

  check('1 the committed generated file reproduces', checkGeneratedKeysReproduce(real).length === 0)
  check(
    '1 a generated file with one key removed fails',
    checkGeneratedKeysReproduce(
      new Map(real).set(GENERATED, real.get(GENERATED).replace("      'apiKey',\n", ''))
    ).length === 1
  )
  check(
    '1 the generated file MISSING from the set fails rather than passing',
    (() => {
      const without = new Map(real)
      without.delete(GENERATED)
      return checkGeneratedKeysReproduce(without).some((p) => p.includes('compared nothing'))
    })()
  )
  check(
    '1 a SECOND file wearing `.generated.ts` fails, because that name leaves the lint set',
    checkGeneratedKeysReproduce(
      new Map(real).set('packages/ai/src/config/handwritten.generated.ts', 'export const x = 1\n')
    ).some((p) => p.includes('taking it out of the lint set'))
  )
  check(
    '1 a config tree that does not resolve is reported as a refusal',
    checkGeneratedKeysReproduce(
      new Map(real).set(
        'packages/ai/src/config/define_config.ts',
        real
          .get('packages/ai/src/config/define_config.ts')
          .replace('export interface AIProviderConfig {', 'export interface AIProviderConfigX {')
      )
    ).length === 1
  )

  check('2 the real validators all consult a list', checkValidatorsConsultAList(real).length === 0)

  const validators = real.get(VALIDATOR_MODULE)
  const drop = (fn) => {
    // Remove the ONE `assertKnownKeys` call inside a named function, by finding the function and
    // blanking the first call in it. A plant that removed every call would not tell rule 2 from a
    // rule that counts.
    const at = validators.indexOf(`function ${fn}(`)
    const call = validators.indexOf(`${WALK}(`, at)
    const end = validators.indexOf('\n', validators.indexOf(')', call))
    return new Map(real).set(
      VALIDATOR_MODULE,
      validators.slice(0, call) + 'void 0' + validators.slice(end)
    )
  }

  check(
    '2 a validator over `cost` with no walk fails, and the message names the file',
    (() => {
      const problems = checkValidatorsConsultAList(drop('assertCostConfig'))
      return problems.length === 1 && problems[0].includes(VALIDATOR_MODULE)
    })()
  )
  check(
    '2 the message names the BLOCK, not the function name it keyed on',
    checkValidatorsConsultAList(drop('assertCostConfig'))[0].includes('cost')
  )
  check(
    '2 a validator the document thought was name-shaped is covered: assertRateLimit',
    checkValidatorsConsultAList(drop('assertRateLimit')).length === 1
  )
  check(
    '2 and so is one whose block is three paths: assertProviderBlock',
    (() => {
      const problems = checkValidatorsConsultAList(drop('assertProviderBlock'))
      return problems.length === 1 && problems[0].includes('claude')
    })()
  )
  check(
    '2 RENAMING a validator changes nothing, because the rule never read the name',
    checkValidatorsConsultAList(
      new Map(real).set(
        VALIDATOR_MODULE,
        validators.split('assertRateLimit').join('assertRateLimitBlock')
      )
    ).length === 0
  )
  check(
    '2 renamed AND stripped of its walk still fails',
    (() => {
      const renamed = validators.split('assertRateLimit').join('assertRateLimitBlock')
      const at = renamed.indexOf('function assertRateLimitBlock(')
      const call = renamed.indexOf(`${WALK}(`, at)
      const end = renamed.indexOf('\n', renamed.indexOf(')', call))
      const planted = renamed.slice(0, call) + 'void 0' + renamed.slice(end)
      return checkValidatorsConsultAList(new Map(real).set(VALIDATOR_MODULE, planted)).length === 1
    })()
  )
  check(
    '2 a validator that refuses its block outright needs no walk',
    (() => {
      // `assertDocumentsConfig` is that validator in the real tree and it has no walk, so the
      // clean run above already proves the admission. This is the other direction: take the
      // refusal away and it owes a walk like everything else.
      const without = validators.replace(
        `  if (documents === undefined) return
  fail(`,
        `  if (documents === undefined) return
  if (documents === null) fail(`
      )
      return checkValidatorsConsultAList(new Map(real).set(VALIDATOR_MODULE, without)).length === 1
    })()
  )
  check(
    '2 the file missing from the set fails rather than passing over no validators',
    (() => {
      const without = new Map(real)
      without.delete(VALIDATOR_MODULE)
      return checkValidatorsConsultAList(without).some((p) => p.includes('read no validators'))
    })()
  )
  check(
    '2 ANTI-INERT: a validator file with no config-typed parameter at all fails',
    checkValidatorsConsultAList(
      new Map(real).set(VALIDATOR_MODULE, 'export function nothing(x: number): void { void x }\n')
    ).some((p) => p.includes('passed over nothing'))
  )

  /* ---------------------------------------------------------------- rules 3, 4, 5 (B1) */

  const planted = (source) => new Map(real).set(VALIDATOR_MODULE, source)
  // Every plant asserts its own anchor. A self-test whose `replace` silently matched nothing
  // reports the rule green over the file it never changed, which is the shape this repository is
  // named after living inside the suite that exists to catch it.
  const at = (needle, replacement) => {
    if (!validators.includes(needle)) {
      throw new Error(`the self-test's own anchor moved and matched nothing: ${needle}`)
    }
    return planted(validators.replace(needle, replacement))
  }

  check(
    '3 the real file has no inline numeric predicate',
    checkNoInlineNumericPredicate(real).length === 0
  )
  check(
    '3 an inline positive-integer test is caught, and the message names the file',
    (() => {
      const problems = checkNoInlineNumericPredicate(
        at(
          "  assertKnownKeys('config.ai.cost', cost, AI_CONFIG_KEY_SPECS.cost)",
          "  if (!Number.isInteger(cost.maxRequestMicros)) fail('nope')"
        )
      )
      return problems.length === 1 && problems[0].includes(VALIDATOR_MODULE)
    })()
  )
  check(
    '3 the SAME predicate inside a helper body is not a finding',
    // The exemption, from the other side: the helpers decide what a number is and that is their
    // job. This is the arm the first version broke, by stripping line comments to nothing and
    // shifting every offset it then compared against a parsed span.
    checkNoInlineNumericPredicate(real).length === 0 &&
      validators.includes('!Number.isInteger(value) || value <= 0 || value > max')
  )
  check(
    '3 a mention in a COMMENT is not a predicate',
    checkNoInlineNumericPredicate(
      at(
        "  assertKnownKeys('config.ai.cost', cost, AI_CONFIG_KEY_SPECS.cost)",
        "  // Number.isInteger( is named here on purpose\n  assertKnownKeys('config.ai.cost', cost, AI_CONFIG_KEY_SPECS.cost)"
      )
    ).length === 0
  )
  check(
    '3 a mention inside a STRING is not a predicate either',
    checkNoInlineNumericPredicate(
      at(
        "  assertKnownKeys('config.ai.cost', cost, AI_CONFIG_KEY_SPECS.cost)",
        "  const hint = 'use Number.isInteger( through a helper'\n  void hint\n  assertKnownKeys('config.ai.cost', cost, AI_CONFIG_KEY_SPECS.cost)"
      )
    ).length === 0
  )
  check(
    '3 a helper that VANISHED is a refusal, not a pass over the whole file',
    checkNoInlineNumericPredicate(at('function assertRange(', 'function assertRangeRenamed(')).some(
      (p) => p.includes('about to report the whole file')
    )
  )

  check('4 every real bound is a MAX_ identifier', checkCeilingsAreNamed(real).length === 0)
  check(
    '4 a literal ceiling is caught and quoted back',
    (() => {
      const problems = checkCeilingsAreNamed(
        // Anchored on the identifier's own LINE rather than on the call, because prettier
        // reflowed that call the first time this file was formatted and the anchor assertion
        // above caught it: an anchor that spans a line break is an anchor a formatter owns.
        at('    MAX_AI_PROVIDER_CIRCUIT_OBSERVATIONS\n  )', '    512\n  )')
      )
      return problems.length === 1 && problems[0].includes('512')
    })()
  )
  check(
    '4 an identifier that is not named like a ceiling is caught',
    checkCeilingsAreNamed(
      at('    MAX_AI_PROVIDER_CIRCUIT_OBSERVATIONS\n  )', '    OBSERVATION_WINDOW\n  )')
    ).some((p) => p.includes('OBSERVATION_WINDOW'))
  )
  check(
    '4 a FLOOR of 0 or 1 is admitted, which is the narrowing this rule declares',
    checkCeilingsAreNamed(real).length === 0 &&
      validators.includes('    0,\n    MAX_AI_OUTPUT_OVERLAP_CHARS,')
  )
  check(
    '4 any OTHER floor literal is refused like a ceiling',
    checkCeilingsAreNamed(
      at(
        "    'outputDlp.overlapChars',\n    dlp.overlapChars,\n    0,",
        "    'outputDlp.overlapChars',\n    dlp.overlapChars,\n    7,"
      )
    ).some((p) => p.includes('`7`'))
  )
  check(
    '4 ANTI-INERT: a file with no bounded call at all fails',
    checkCeilingsAreNamed(planted('export function nothing(): void {}\n')).some((p) =>
      p.includes('judged no bound at all')
    )
  )

  check(
    '5 no weak admission helper in the real file',
    checkNoWeakAdmissionHelper(real).length === 0
  )
  check(
    '5 the deleted helper coming back is caught BY NAME',
    (() => {
      const problems = checkNoWeakAdmissionHelper(
        planted(
          validators +
            '\nfunction assertPositiveInteger(label: string, value: unknown): void {\n  if (!Number.isInteger(value)) fail(label)\n}\n'
        )
      )
      return problems.length === 1 && problems[0].includes('assertPositiveInteger')
    })()
  )
  check(
    '5 and a new one under another name is caught BY SHAPE',
    checkNoWeakAdmissionHelper(
      planted(
        validators +
          '\nfunction assertCount(label: string, value: unknown): void {\n  if (!Number.isInteger(value) || value <= 0) fail(label)\n}\n'
      )
    ).some((p) => p.includes('assertCount'))
  )
  check(
    '5 a two-parameter helper that decides nothing numeric is fine',
    checkNoWeakAdmissionHelper(
      planted(
        validators +
          '\nfunction assertWord(label: string, value: unknown): void {\n  if (typeof value !== "string") fail(label)\n}\n'
      )
    ).length === 0
  )
  check(
    '5 and one with a BOUND is fine, which is the whole point',
    checkNoWeakAdmissionHelper(
      planted(
        validators +
          '\nfunction assertCount(label: string, value: unknown, max: number): void {\n  if (!Number.isInteger(value) || value > max) fail(label)\n}\n'
      )
    ).length === 0
  )

  check('all five rules report together over the real tree', auditConfigBounds(real).length === 0)

  console.log(`check-ai-config-bounds self-test: ${pass}/${pass + fail} cases passed`)
  if (fail > 0) process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--self-test')) selfTest()
  else run()
}
