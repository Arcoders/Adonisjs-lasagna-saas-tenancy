#!/usr/bin/env node
// check-ai-route-chain-parsed: what `group.use` is handed in the one file that mounts the routes.
//
// B6 of `13-config-boot.md` (D10-I6): "Both middleware chains are admitted by a total parse, and
// `routes.ts` may not name the raw option."
//
// THE INVARIANT'S OWN "THE TYPE SYSTEM ALONE" CLAIM IS WITHDRAWN AND THIS SCAN IS WHAT REPLACES
// IT. `options` is the function parameter and stays in scope for the whole of
// `multitenancyAiRoutes`, and the `as any` the router's typings require is precisely the construct
// that makes `(group as any).use(options.middleware)` compile. So "cannot be written" is false, and
// what is true is "is not written, at two call sites, by construction, pinned by a scan".
//
// ## THE RULE THE DOCUMENT ASKS FOR IS INERT AFTER THE REPAIR, MEASURED
//
// B6 words its scan as: the member expressions `options.middleware` and
// `options.companion.handoffMiddleware` may appear ONLY as arguments to the two
// `assert*MountAllowed` calls. Written that way it holds nothing, because the repair passes
// `options` WHOLE to both gates and reads neither member anywhere: the subject set is empty, every
// member of it satisfies the rule, and the scan reports OK over a file it has not understood. That
// is the shape this repository is named after, so the rule is inverted to read the SINK instead:
//
//   1. EVERY `.use(` CALL IN `boot/routes.ts` IS HANDED A PARSED CHAIN. The allowed identifiers are
//      DERIVED from the destructurings of the two `assert*MountAllowed` calls rather than listed, so
//      renaming the local is free (it is one of B6's null mutants) and handing the sink anything
//      else is red. This is the half that would catch the restoration of the shipped line.
//
//   2. THE RAW OPTIONS ARE NOT READ IN THIS FILE AT ALL. `options.middleware` and any
//      `handoffMiddleware` member access are refused outside an argument position of the two gates.
//      Read off the AST, so a comment naming `options.middleware` is not a read, which is B6's
//      other null mutant and is a spelling that exists in the file today.
//
//   3. ANTI-INERT, AND IT IS A RULE AND NOT A COURTESY. Both gates must be called, both
//      destructurings must bind a chain, and there must be at least two `.use(` calls. Any of those
//      at zero means this scan is watching the wrong file or a renamed function, which is exactly
//      how rule 1 would go quiet while the defect walked back in. Three of this bundle's own rails
//      shipped a counter that reported OK over an empty subject; this one refuses instead.
//
// WHAT THIS CANNOT DO, in those words. It is one file deep, so a chain assembled inside a helper
// module is outside its jurisdiction, and it matches member expressions rather than tracking
// values, so a destructured alias of `options` built before the gate call would be a shape it does
// not see. The router's own handling of a falsy entry stays unverified, deliberately: the parse is
// designed not to depend on it.
//
// Pure auditors exported for the self-test and the mutant corpus; the runner reads the real file.

import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import ts from 'typescript'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** The one file that mounts the AI routes. Boot-unsafe by design, which is why it is alone. */
export const MOUNT_MODULE = 'packages/ai/src/boot/routes.ts'

/** The two gates that own the parse. A chain reaching the sink comes out of one of them. */
export const GATES = ['assertAiMountAllowed', 'assertCompanionMountAllowed']

/** The raw host option names this file may not read. */
export const RAW_OPTIONS = ['middleware', 'handoffMiddleware']

/**
 * What the file does with chains: which identifiers a gate's destructuring bound to `chain`, which
 * identifiers reach a `.use(`, and where a raw option is read.
 *
 * One pass with the TypeScript parser rather than three regexes. The reason is rule 2's null
 * mutant: `boot/routes.ts` legitimately discusses `options.middleware` in two comments, and a text
 * rule would have to special-case them, which is how an exemption becomes a door.
 */
export function readMountFile(source, fileName = MOUNT_MODULE) {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.ESNext, true)
  const chainBindings = []
  const gateCalls = []
  const useArguments = []
  const rawReads = []

  const lineOf = (node) => sf.getLineAndCharacterOfPosition(node.getStart()).line + 1

  const visit = (node) => {
    // A gate call, and what its destructuring bound.
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      GATES.includes(node.expression.text)
    ) {
      gateCalls.push({ gate: node.expression.text, line: lineOf(node) })
    }
    if (
      ts.isVariableDeclaration(node) &&
      node.initializer !== undefined &&
      ts.isCallExpression(node.initializer) &&
      ts.isIdentifier(node.initializer.expression) &&
      GATES.includes(node.initializer.expression.text) &&
      ts.isObjectBindingPattern(node.name)
    ) {
      for (const element of node.name.elements) {
        const declared = (element.propertyName ?? element.name).getText(sf)
        if (declared === 'chain' && ts.isIdentifier(element.name)) {
          chainBindings.push({
            gate: node.initializer.expression.text,
            local: element.name.text,
            line: lineOf(element),
          })
        }
      }
    }

    // A `.use(` sink and the text of its first argument.
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === 'use'
    ) {
      const [first] = node.arguments
      useArguments.push({
        argument: first === undefined ? '<no argument>' : first.getText(sf),
        isIdentifier: first !== undefined && ts.isIdentifier(first),
        line: lineOf(node),
      })
    }

    // A read of a raw option, anywhere but inside a gate's argument list.
    if (ts.isPropertyAccessExpression(node) && RAW_OPTIONS.includes(node.name.text)) {
      let inGateArgument = false
      for (let parent = node.parent; parent !== undefined; parent = parent.parent) {
        if (
          ts.isCallExpression(parent) &&
          ts.isIdentifier(parent.expression) &&
          GATES.includes(parent.expression.text)
        ) {
          inGateArgument = true
          break
        }
      }
      if (!inGateArgument) rawReads.push({ expression: node.getText(sf), line: lineOf(node) })
    }

    ts.forEachChild(node, visit)
  }
  visit(sf)
  return { chainBindings, gateCalls, useArguments, rawReads }
}

/** Rule 1: every `.use(` is handed an identifier a gate bound to `chain`. */
export function checkSinksTakeAParsedChain(read) {
  const problems = []
  const allowed = new Set(read.chainBindings.map((binding) => binding.local))
  for (const use of read.useArguments) {
    if (use.isIdentifier && allowed.has(use.argument)) continue
    problems.push(
      `${MOUNT_MODULE}:${use.line}: \`.use(${use.argument})\` is not handed a parsed chain. The ` +
        `chains this file holds are ${[...allowed].join(', ') || '(none)'}, each bound from a ` +
        'gate that admitted it. A value that did not come through `parseAiMiddleware` is one the ' +
        'router may silently skip, and under `acknowledgeNoMembershipGate` the host chain is the ' +
        'only access control there is.'
    )
  }
  return problems
}

/** Rule 2: the raw host options are not read in this file. */
export function checkRawOptionsAreNotRead(read) {
  return read.rawReads.map(
    (raw) =>
      `${MOUNT_MODULE}:${raw.line}: reads \`${raw.expression}\` outside a gate call. The raw ` +
        'option is `unknown` as far as this file is concerned; the parsed chain is the only value ' +
        'with a type. Pass `options` to the gate and use what it hands back.'
  )
}

/**
 * Rule 3, anti-inert: the subjects of rules 1 and 2 exist.
 *
 * Both gates called, both destructurings binding a chain, at least two sinks. Without this, a
 * renamed function or a moved mount makes rule 1 vacuous and the scan prints OK.
 */
export function checkSubjectsExist(read) {
  const problems = []
  for (const gate of GATES) {
    if (!read.gateCalls.some((call) => call.gate === gate)) {
      problems.push(
        `${MOUNT_MODULE}: no call to \`${gate}\`. Rules 1 and 2 are both written around the two ` +
          'gates, so a missing one means this scan is reading the wrong file rather than that ' +
          'nothing is wrong.'
      )
    }
    if (!read.chainBindings.some((binding) => binding.gate === gate)) {
      problems.push(
        `${MOUNT_MODULE}: \`${gate}\` is called and its \`chain\` is never bound. The gate parses ` +
          'the chain and hands it back; dropping it on the floor puts the raw option back in ' +
          'front of the sink with nothing to notice.'
      )
    }
  }
  if (read.useArguments.length < 2) {
    problems.push(
      `${MOUNT_MODULE}: found ${read.useArguments.length} \`.use(\` call(s) and this package ` +
        'mounts two chains, the guarded group and the anonymous handoff. Rule 1 holds the sinks, ' +
        'so a count below two is rule 1 watching nothing.'
    )
  }
  return problems
}

export function auditMountFile(source) {
  const read = readMountFile(source)
  return [
    ...checkSubjectsExist(read),
    ...checkSinksTakeAParsedChain(read),
    ...checkRawOptionsAreNotRead(read),
  ]
}

function run() {
  const source = readFileSync(join(repoRoot, MOUNT_MODULE), 'utf8')
  const problems = auditMountFile(source)
  if (problems.length > 0) {
    console.error('check-ai-route-chain-parsed: FAIL')
    for (const problem of problems) console.error(`  ${problem}`)
    process.exit(1)
  }
  const read = readMountFile(source)
  console.log(
    `check-ai-route-chain-parsed: OK, ${read.useArguments.length} chain sink(s) over ` +
      `${read.chainBindings.length} parsed chain(s), no raw option read.`
  )
}

// ---------------------------------------------------------------------------
// Self-test. Each case is a form the shipped file could take, and every rule is watched going red
// against a plant and silent against the clean fixture.
// ---------------------------------------------------------------------------

const CLEAN = `
import router from '@adonisjs/core/services/router'
import { assertAiMountAllowed, assertCompanionMountAllowed } from './mount_gate.js'

export function multitenancyAiRoutes(options: MultitenancyAiRoutesOptions): void {
  const ai = read()
  // The raw option named in a COMMENT: options.middleware and options.companion.handoffMiddleware
  // are discussed here on purpose, because rule 2 reads the AST and a comment is not a read.
  const { warning, chain } = assertAiMountAllowed(options, ai)
  if (warning) logger.warn(warning)
  if (companionMounted) {
    const { warning: companionWarning, chain: handoffChain } = assertCompanionMountAllowed(
      options,
      ai
    )
    if (companionWarning) logger.warn(companionWarning)
    const handoff = mountUnauthenticated(router, 'companion', path, run)
    ;(handoff as any).use(handoffChain)
  }
  const group = router.group(() => {})
  ;(group as any).use(chain)
}
`

function selfTest() {
  let cases = 0
  const check = (label, source, expected) => {
    cases++
    const problems = auditMountFile(source)
    const hit = expected === null ? problems.length === 0 : problems.some((p) => p.includes(expected))
    if (!hit) {
      console.error(`check-ai-route-chain-parsed --self-test: ${label}`)
      console.error(
        expected === null
          ? `  expected silence, got:\n    ${problems.join('\n    ')}`
          : `  expected a problem mentioning ${JSON.stringify(expected)}, got:\n    ${problems.join('\n    ') || '(silence)'}`
      )
      process.exit(1)
    }
  }

  // The null mutants B6 names, every one of which must stay silent.
  check('the clean fixture is silent', CLEAN, null)
  check(
    'a comment naming the raw option is not a read',
    CLEAN.replace('const ai = read()', 'const ai = read() // options.middleware'),
    null
  )
  check(
    'renaming the local chain is free, because the allowed set is derived',
    CLEAN.replace('chain } = assertAiMountAllowed', 'chain: parsedChain } = assertAiMountAllowed').replace(
      '.use(chain)',
      '.use(parsedChain)'
    ),
    null
  )
  check(
    'moving the companion gate call does not matter',
    CLEAN.replace('if (companionWarning) logger.warn(companionWarning)\n', ''),
    null
  )

  // Rule 1: the shipped defect, in both of its two places.
  check(
    'the shipped group sink goes red',
    CLEAN.replace('.use(chain)', '.use(options.middleware)'),
    '.use(options.middleware)'
  )
  check(
    'the shipped companion sink goes red',
    CLEAN.replace('.use(handoffChain)', '.use(options.companion!.handoffMiddleware)'),
    'handoffMiddleware'
  )
  check(
    'a sink handed a re-widened value goes red',
    CLEAN.replace('.use(chain)', '.use(chain as any as unknown[])'),
    'is not handed a parsed chain'
  )
  check('a sink handed nothing goes red', CLEAN.replace('.use(chain)', '.use()'), '<no argument>')
  check(
    'a sink handed a chain this file built goes red',
    CLEAN.replace('.use(chain)', '.use(assembled)'),
    '.use(assembled)'
  )

  // Rule 2: a read of the raw option anywhere but a gate argument.
  check(
    'a raw read into a local goes red',
    CLEAN.replace('const ai = read()', 'const raw = options.middleware\n  const ai = read()'),
    'outside a gate call'
  )
  check(
    'a raw read in a condition goes red',
    CLEAN.replace('if (warning)', 'if (options.middleware && warning)'),
    'options.middleware'
  )

  // Rule 3: every anti-inert arm, because this is the arm that keeps rules 1 and 2 honest.
  check(
    'a renamed gate goes red rather than quiet',
    CLEAN.replace(/assertAiMountAllowed/g, 'assertAiMountPermitted'),
    'no call to `assertAiMountAllowed`'
  )
  check(
    'a gate whose chain is dropped goes red',
    CLEAN.replace('const { warning, chain } =', 'const { warning } =').replace(
      ';(group as any).use(chain)',
      ''
    ),
    'is never bound'
  )
  check(
    'one sink instead of two goes red',
    CLEAN.replace(';(handoff as any).use(handoffChain)', ''),
    'a count below two is rule 1 watching nothing'
  )
  check(
    'no sinks at all goes red rather than passing over nothing',
    CLEAN.replace(';(handoff as any).use(handoffChain)', '').replace(';(group as any).use(chain)', ''),
    'watching nothing'
  )

  // And the real file, last, which is the case that would have found a drift this suite cannot
  // imagine. Same arrangement as `check-ai-platform-sessions.mjs`.
  const real = readFileSync(join(repoRoot, MOUNT_MODULE), 'utf8')
  check('the real mount module is clean', real, null)

  console.log(`check-ai-route-chain-parsed --self-test: OK, ${cases} cases.`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [major, minor] = process.versions.node.split('.').map(Number)
  if (major < 24 || (major === 24 && minor < 2)) {
    console.error(
      `check-ai-route-chain-parsed: refusing to run on Node ${process.versions.node}. This ` +
        'script tests `import.meta.main` semantics that begin to exist in 24.2.0, and below that ' +
        'floor a guard exits 0 having examined nothing.'
    )
    process.exit(2)
  }
  if (process.argv.includes('--self-test')) selfTest()
  else run()
}
