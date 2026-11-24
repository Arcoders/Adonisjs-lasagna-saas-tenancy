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

/** Both rules over one source map. */
export function auditConfigBounds(sources) {
  return [...checkGeneratedKeysReproduce(sources), ...checkValidatorsConsultAList(sources)]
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

  check('both rules report together over the real tree', auditConfigBounds(real).length === 0)

  console.log(`check-ai-config-bounds self-test: ${pass}/${pass + fail} cases passed`)
  if (fail > 0) process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--self-test')) selfTest()
  else run()
}
