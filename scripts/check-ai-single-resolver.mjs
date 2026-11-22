#!/usr/bin/env node
// check-ai-single-resolver: a companion default is folded in ONE place, and `??` is the spelling
// that means somebody folded it somewhere else.
//
// D8-I5 (P5) of `14-companion.md`: "There is one resolver for the companion's bounds, it lives in a
// leaf, and every field it resolves names the code that applies it."
//
// WHAT THE TYPE ALREADY DOES, so this guard does not claim it. Nothing. There is no type here: a
// second reader of `config.ai.companion.sessionTtlMs` that supplies its own fallback is ordinary,
// well-typed TypeScript, and that is exactly why the defect survived. One fact had four readers and
// three answers. `resolveCompanionSettings` clamped toward strictness, the doctor check gated on
// `!== undefined` and interpolated the literal string `'the default'`, and `validate_config.ts`
// restated the TTL defaults by hand with no ceiling. The compiler cannot see a disagreement between
// three correct programs.
//
// THE RULE IS DECLARED CRUDE AND P5 CALLS IT AN HONEST WEAK MECHANISM IN THOSE WORDS. It is exactly
// as strong as the `DEFAULT_AI_COMPANION_*` family is small, and an author who writes a fourth
// reading from a bare literal rather than from a named constant is invisible to it. What it buys is
// that the cheap way to reintroduce the defect, reaching for the constant the resolver already
// reads, is a red build. That is worth having and it is not prevention; see rule 2 for the half
// that stops it being decoration.
//
// Two rules:
//
//   1. NO FAMILY MEMBER IS AN OPERAND OF `??` OUTSIDE THE LEAF. Read from the TypeScript AST and
//      not line-wise, because the two spellings are the same defect: prettier wraps
//      `x ?? DEFAULT_AI_COMPANION_SESSION_TTL_MS` across two lines as soon as the line is long
//      enough, and a line-wise rule reads the wrapped form as clean. A window over the text was the
//      first design and it is wrong in the other direction, which is worse: `const a = x ?? 1` on
//      one line and `const b = DEFAULT_AI_COMPANION_PAYLOAD_BYTES` on the next are within any
//      window wide enough to catch the wrap, so the rule would have gone red over correct code,
//      which is the mistake D4 measured in two guards in this same bundle. A `??` whose operand
//      contains the identifier is exact, carries no window, and is what the compiler itself sees.
//   2. THE LEAF ACTUALLY READS THE WHOLE FAMILY, in both directions. A rule that only forbids goes
//      green the moment its subject leaves: delete the resolver's body and rule 1 is silent while
//      every bound in the package is whatever a reader happened to write. So every member of the
//      family must be referenced by the leaf, and a constant the leaf never reads is reported as a
//      published default with no resolver, which is the R4 shape this bundle is named after applied
//      to a number.
//
// THE FAMILY IS DERIVED AND NOT LISTED, which is the one thing here that is better than a grep. It
// is read from `constants.ts`'s own `export const DEFAULT_AI_COMPANION_*` declarations, so a
// seventh default added tomorrow is inside both rules without anybody editing this file, and a
// renamed one cannot leave a stale row behind. A hand list would make rule 2 agree with itself by
// construction, which is the defect the carry ledger measured: nothing read it, so a rewritten
// guard stayed green.
//
// `constants.ts` carries NUL bytes, so grep calls it binary and `grep -c` answers while printing no
// lines. This reads it through `readFileSync`, for which a NUL is an ordinary code point.
//
// Pure auditors exported for the self-test and the mutant corpus.

import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import ts from 'typescript'
import { trackedFiles } from './lib/tracked-files.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** The one module allowed to fold a companion default into a resolved bound. */
export const LEAF = 'packages/ai/src/config/companion_settings.ts'

/** The module that declares the family, read rather than listed. */
export const CONSTANTS_MODULE = 'packages/ai/src/config/constants.ts'

/**
 * The prefixes that name the family: both the defaults and the ceilings.
 *
 * P5 WRITES THIS RULE OVER `DEFAULT_AI_COMPANION_*` ALONE AND THE CEILINGS WERE ADDED BY
 * MEASUREMENT, which is worth the paragraph because it is the one place this guard is stronger
 * than the document that specified it. The first version watched the defaults only. Planting
 * `companion.sessionTtlMs ?? MAX_AI_COMPANION_SESSION_TTL_MS` in `validate_config.ts` left it
 * GREEN, and that is a real defect shape rather than a curiosity: it is the same disagreement
 * between two readers of one bound, spelled so that an absent field defaults to the CEILING
 * instead of the default, which is the most permissive reading of a bound this package publishes
 * and the one a reviewer is least likely to question.
 *
 * Widening a subject until the correct state becomes a violation is the mistake from the other
 * side, and D4 measured it in two guards of this bundle, so the widening was checked before it was
 * taken rather than after: the leaf reads all ten constants, five as defaults and five as clamp
 * ceilings, and no module outside it folds either family, so rule 2 stays satisfiable and rule 1
 * stays green on the clean tree. The prefix `MAX_AI_COMPANION_` also picks out exactly those five:
 * `AI_COMPANION_TOKEN_MAX_LENGTH` and its three siblings spell the word in the middle and are
 * bounds on a wire format rather than resolved settings, so they are outside both rules by their
 * own names and not by an exemption.
 */
export const FAMILY_PREFIXES = Object.freeze(['DEFAULT_AI_COMPANION_', 'MAX_AI_COMPANION_'])

/**
 * The family, derived from the declarations themselves.
 *
 * Read from the AST rather than by regex so a mention of the prefix in a docblock, of which this
 * repository's prose has many, can never enlarge the family. An empty answer is a finding and not
 * an empty rule, which rule 2's caller is what enforces.
 */
export function familyOf(constantsSource) {
  const file = ts.createSourceFile(
    'constants.ts',
    constantsSource,
    ts.ScriptTarget.Latest,
    /* setParentNodes */ true
  )
  const names = []
  file.forEachChild((node) => {
    if (!ts.isVariableStatement(node)) return
    for (const decl of node.declarationList.declarations) {
      if (!ts.isIdentifier(decl.name)) continue
      if (FAMILY_PREFIXES.some((prefix) => decl.name.text.startsWith(prefix))) {
        names.push(decl.name.text)
      }
    }
  })
  return names.sort()
}

/**
 * Rule 1: no family member is an operand of `??`, outside the leaf.
 *
 * Both operands are read, because the defect has two spellings and only one of them is the one
 * that shipped: `declared ?? DEFAULT_X` is the fallback form, and `DEFAULT_X ?? declared` is the
 * same disagreement written backwards by somebody who has the arguments the wrong way round.
 */
export function checkNoForeignFallback(files, family) {
  const problems = []
  if (family.length === 0) return problems
  for (const file of files) {
    if (file.path === LEAF) continue
    if (!family.some((name) => file.source.includes(name))) continue
    const source = ts.createSourceFile(
      file.path,
      file.source,
      ts.ScriptTarget.Latest,
      /* setParentNodes */ true
    )
    const visit = (node) => {
      if (
        ts.isBinaryExpression(node) &&
        node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken
      ) {
        for (const side of [node.left, node.right]) {
          const text = side.getText(source)
          const hit = family.find((name) => new RegExp(`\\b${name}\\b`).test(text))
          if (hit === undefined) continue
          const { line } = source.getLineAndCharacterOfPosition(node.getStart(source))
          problems.push(
            `${file.path}:${line + 1} folds ${hit} with \`??\`, and the one place a companion ` +
              `default may be folded is ${LEAF}. A second reader supplying its own fallback is ` +
              `how one fact gets three answers: the resolver clamps toward strictness and a ` +
              `hand-written \`??\` does not, so the number a boot check judges and the number a ` +
              `request runs under drift apart with every gate green. Call ` +
              `\`resolveCompanionSettings\` and read the field.`
          )
        }
      }
      ts.forEachChild(node, visit)
    }
    ts.forEachChild(source, visit)
  }
  return problems
}

/** Rule 2: the leaf reads every member of the family. The direction that forbids nothing. */
export function checkLeafResolvesFamily(files, family) {
  const problems = []
  const leaf = files.find((file) => file.path === LEAF)
  if (leaf === undefined) {
    problems.push(
      `${LEAF} is not in the scanned set, so rule 2 has no subject and this guard would report ` +
        'OK over a package with no resolver at all. Either the leaf moved, in which case LEAF ' +
        'moves with it in the same commit, or it is new and unstaged: every gate here reads ' +
        '`git ls-files`.'
    )
    return problems
  }
  for (const name of family) {
    if (new RegExp(`\\b${name}\\b`).test(leaf.source)) continue
    problems.push(
      `${name} is declared in ${CONSTANTS_MODULE} and ${LEAF} does not read it, so it is a ` +
        'published default that no resolver folds. Either a bound is resolved somewhere else, ' +
        'which is the whole defect this guard is about, or it is resolved nowhere and a host can ' +
        'set the field, pass boot validation and be governed by nothing.'
    )
  }
  return problems
}

/** Both rules, over the family derived from the tree. */
export function auditSingleResolver(files) {
  const constants = files.find((file) => file.path === CONSTANTS_MODULE)
  if (constants === undefined) {
    return [
      `${CONSTANTS_MODULE} is not in the scanned set, so the family would be derived as empty ` +
        'and BOTH rules would pass over nothing. That file carries NUL bytes and grep calls it ' +
        'binary: read it with `readFileSync`, never with a shell grep.',
    ]
  }
  const family = familyOf(constants.source)
  if (family.length === 0) {
    return [
      `${CONSTANTS_MODULE} declares no \`export const\` matching ${FAMILY_PREFIXES.join(' or ')}` +
        `, so the derived family ` +
        'is empty and both rules are vacuous. A guard whose corpus is empty reports OK having ' +
        'examined nothing, which is the shape this repository is named after.',
    ]
  }
  return [...checkNoForeignFallback(files, family), ...checkLeafResolvesFamily(files, family)]
}

function run() {
  const files = trackedFiles(repoRoot, {
    subject: 'ai src (D8-I5)',
    dirs: ['packages/ai/src'],
  }).map((rel) => ({ path: rel, source: readFileSync(join(repoRoot, rel), 'utf8') }))

  const problems = auditSingleResolver(files)
  if (problems.length > 0) {
    console.error(
      `check-ai-single-resolver: ${problems.length} D8-I5 violation(s):\n  ` + problems.join('\n  ')
    )
    process.exit(1)
  }
  const constants = files.find((file) => file.path === CONSTANTS_MODULE)
  const family = familyOf(constants.source)
  console.log(
    `check-ai-single-resolver: OK (${files.length} file(s); ${family.length} companion ` +
      `bound(s) derived from ${CONSTANTS_MODULE} over ${FAMILY_PREFIXES.join(' and ')}, each ` +
      `read by ${LEAF} and none folded with \`??\` anywhere else).`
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

  const TTL = 'DEFAULT_AI_COMPANION_SESSION_TTL_MS'
  const BYTES = 'DEFAULT_AI_COMPANION_PAYLOAD_BYTES'
  const constants = (body) => ({ path: CONSTANTS_MODULE, source: body })
  const twoDefaults = constants(`export const ${TTL} = 300_000\nexport const ${BYTES} = 262_144\n`)
  const leaf = (body) => ({ path: LEAF, source: body })
  const goodLeaf = leaf(
    `clamp(c?.sessionTtlMs, ${TTL}, M)\nclamp(c?.payloadMaxBytes, ${BYTES}, M)\n`
  )
  const other = (body) => ({
    path: 'packages/ai/src/config/validate_config.ts',
    source: body,
  })

  check(
    'the clean corpus passes',
    auditSingleResolver([twoDefaults, goodLeaf, other('const t = bounds.tokenTtlMs\n')]).length ===
      0
  )

  // Rule 1, the shipped defect.
  check(
    'THE SHIPPED DEFECT FAILS: a `??` fallback outside the leaf',
    auditSingleResolver([
      twoDefaults,
      goodLeaf,
      other(`const sessionTtl = companion.sessionTtlMs ?? ${TTL}\n`),
    ]).some((p) => p.includes('validate_config.ts:1') && p.includes(TTL))
  )
  check(
    'THE WRAPPED FORM FAILS TOO, which is why this reads the AST and not lines',
    auditSingleResolver([
      twoDefaults,
      goodLeaf,
      other(`const sessionTtl =\n  companion.sessionTtlMs ??\n  ${TTL}\n`),
    ]).some((p) => p.includes(TTL))
  )
  check(
    'the operands are read BOTH ways round',
    auditSingleResolver([
      twoDefaults,
      goodLeaf,
      other(`const sessionTtl = ${TTL} ?? companion.sessionTtlMs\n`),
    ]).some((p) => p.includes(TTL))
  )
  check(
    'two foreign folds in one file are two findings, not one',
    auditSingleResolver([
      twoDefaults,
      goodLeaf,
      other(`const a = x ?? ${TTL}\nconst b = y ?? ${BYTES}\n`),
    ]).filter((p) => p.includes('validate_config.ts')).length === 2
  )
  check(
    'the LEAF may fold, which is the whole point of there being one',
    auditSingleResolver([
      twoDefaults,
      leaf(`const a = c?.sessionTtlMs ?? ${TTL}\nconst b = c?.payloadMaxBytes ?? ${BYTES}\n`),
    ]).length === 0
  )

  // The false-positive direction a text window gets wrong, which is the reason for the AST.
  check(
    'NO FALSE POSITIVE: an unrelated `??` on the line before a bare family mention',
    auditSingleResolver([twoDefaults, goodLeaf, other(`const a = x ?? 1\nconst b = ${TTL}\n`)])
      .length === 0
  )
  check(
    'NO FALSE POSITIVE: a family member passed as an ARGUMENT is not folded',
    auditSingleResolver([
      twoDefaults,
      goodLeaf,
      other(`assertBoundedInteger('x', v, ${TTL})\nconst a = y ?? 1\n`),
    ]).length === 0
  )
  check(
    'a family member inside a `??` in a COMMENT is not a fold',
    auditSingleResolver([
      twoDefaults,
      goodLeaf,
      other(`// const sessionTtl = companion.sessionTtlMs ?? ${TTL}\n`),
    ]).length === 0
  )
  check(
    'a family member inside a `??` in a STRING is not a fold, which the corpus row needs',
    auditSingleResolver([
      twoDefaults,
      goodLeaf,
      {
        path: 'packages/ai/tests/@architecture/mutants/corpus/d8.mutants.ts',
        source: `      replacement: 'const t = c.sessionTtlMs ?? ${TTL}',\n`,
      },
    ]).length === 0
  )

  // Rule 2, the direction that forbids nothing.
  check(
    'BOTH DIRECTIONS: a default the leaf never reads fails',
    auditSingleResolver([twoDefaults, leaf(`clamp(c?.sessionTtlMs, ${TTL}, M)\n`)]).some(
      (p) => p.includes(BYTES) && p.includes('no resolver folds')
    )
  )
  check(
    'a gutted resolver fails rule 2 even though rule 1 is silent',
    auditSingleResolver([
      twoDefaults,
      leaf('export function resolveCompanionSettings() {}\n'),
    ]).filter((p) => p.includes('no resolver folds')).length === 2
  )

  // Anti-inert, three ways, because each absence makes a different rule vacuous.
  check(
    'ANTI-INERT: the leaf missing from the set fails rather than passing',
    auditSingleResolver([twoDefaults, other('const t = 1\n')]).some((p) =>
      p.includes('rule 2 has no subject')
    )
  )
  check(
    'ANTI-INERT: constants.ts missing from the set fails rather than deriving an empty family',
    auditSingleResolver([goodLeaf, other('const t = 1\n')]).some((p) =>
      p.includes('BOTH rules would pass over nothing')
    )
  )
  check(
    'ANTI-INERT: a constants.ts declaring no family member fails rather than being vacuous',
    auditSingleResolver([constants('export const UNRELATED = 1\n'), goodLeaf]).some((p) =>
      p.includes('both rules are vacuous')
    )
  )

  // The derivation itself, which is what makes rule 2 worth more than a hand list.
  check(
    'the family is DERIVED, so a new default is inside both rules with no edit here',
    auditSingleResolver([
      constants(
        `export const ${TTL} = 1\nexport const ${BYTES} = 2\n` +
          'export const DEFAULT_AI_COMPANION_HANDOFF_PER_TENANT_PER_MINUTE = 3\n'
      ),
      goodLeaf,
    ]).some((p) => p.includes('DEFAULT_AI_COMPANION_HANDOFF_PER_TENANT_PER_MINUTE'))
  )
  check(
    'the prefix in PROSE never enlarges the family, which this guard own header needs',
    familyOf(`/** every ${FAMILY_PREFIXES[0]}X is folded once */\nexport const ${TTL} = 1\n`)
      .length === 1
  )
  check(
    'a NON-exported declaration is still a declaration, so it cannot hide from rule 2',
    familyOf(`const ${TTL} = 1\n`).length === 1
  )
  check(
    'the family is sorted, so the report order does not depend on declaration order',
    JSON.stringify(familyOf(`export const ${TTL} = 1\nexport const ${BYTES} = 2\n`)) ===
      JSON.stringify([BYTES, TTL])
  )

  console.log(`check-ai-single-resolver self-test: ${pass}/${pass + fail} cases passed`)
  if (fail > 0) process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--self-test')) selfTest()
  else run()
}
