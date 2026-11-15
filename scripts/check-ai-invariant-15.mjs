#!/usr/bin/env node
// check-ai-invariant-15: D4-I1's residue, which is a sole-constructor rule and a refusal census.
//
// D4-I1 (T1): "The confirmation verdict is 'does a presented token authorize THIS call', and no
// control flow may read the count."
//
// WHAT THE DEFECT WAS. The package decided an authorization question by COUNTING. A caller
// distinguished "no confirmation" from "a bad one" by how many tokens were presented, so a client
// echoing one spent token was refused for presenting SOMETHING rather than for presenting the wrong
// thing, and every later action in that conversation went with it. The shape shipped twice, and the
// copy nobody filed was worse: on the extraction path the count routed the whole request, so a
// stale review token killed the READ path rather than delaying a mutation.
//
// WHAT THE TYPE DOES AND WHERE IT STOPS. `decideActionConfirmation` takes a verifier CALLBACK and
// no token array, so `confirmations.length > 0` does not typecheck where it stood. That closes the
// decision site and nothing more: the array still exists in the two callers, and a count can be
// re-read anywhere else. So this guard holds three things a type cannot.
//
//   1. ONE CALLER OF THE VERIFIER. `verifyToolConfirmation(` occurs exactly twice in
//      `packages/ai/src`: its own declaration and one call, and that call must sit inside
//      `verifyPresentedConfirmation`. That is the sole-constructor device, and it is what makes
//      the emission single: a second caller is a second place a presented-and-unmatched token can
//      be observed, or silently not observed.
//   2. `tool_confirmation_invalid` IS THROWN ONLY AT DECLARED ANCHORS, and an unmatched token is
//      not one of them. The census is written below rather than counted, because D4 measured the
//      cost of a counter that does not locate: a rule that admitted "two throw sites" kept its
//      count while the plant moved one of them.
//   3. THE DECISION SITE HAS NO ARRAY AND NO LENGTH. Read off the source of
//      `decideActionConfirmation` only, because that is the one function whose parameter list is
//      the mechanism; a `.length` anywhere else is somebody counting something unrelated.
//
// WHAT THIS CANNOT DO, in those words. It cannot see a SEMANTIC re-introduction: a caller that
// refuses on T9's drop counts, or on its own header parse, is reading a count this guard never
// looks at. That residue is what T9's guard event exists for, and saying so here is cheaper than
// discovering it later.
//
// Pure auditors exported for the self-test and the mutant corpus; the runner scans via
// git ls-files.

import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { trackedFiles } from './lib/tracked-files.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** The module that declares the raw verifier. Its own occurrence is the declaration. */
export const VERIFIER_MODULE = 'packages/ai/src/tools/tool_confirmation.ts'

/** The one function allowed to call it, and the only place the unmatched warn is emitted. */
export const SOLE_CALLER = 'verifyPresentedConfirmation'

/**
 * Every place `tool_confirmation_invalid` may be THROWN, with why each one is not an
 * unmatched-token branch. Written out, never counted.
 */
export const THROW_ANCHORS = {
  'packages/ai/src/tools/tool_gate.ts': {
    // Anchored on the EXPRESSION rather than a message literal, because this one's message
    // comes out of `CLAIM_REFUSAL_MESSAGE`, a `Record` over the replay vocabulary.
    carries: 'CLAIM_REFUSAL_MESSAGE[state]',
    why:
      "T10's fatal replay arms, via `claimRefusal`. The token is spent on an effect the ledger " +
      'recorded: `claimed` is the honest unknown and `failed` is a decision the system observed. ' +
      'Neither is a token that failed to match.',
  },
  'packages/ai/src/extraction/ai_extract_controller.ts': {
    carries: 'the held answer is no longer available',
    why:
      'The held answer is gone, so a verified approval has nothing left to release and the ' +
      'document has to be submitted again. The confirmation MATCHED here; what is missing is the ' +
      'bytes it authorized.',
  },
}

/** Strip block and line comments, so a mention in prose is never a finding. */
export function stripComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, '')
}

/** Occurrences of `needle` in `haystack`, with their 1-based lines. */
function hits(bare, pattern) {
  const out = []
  for (const hit of bare.matchAll(pattern)) {
    out.push(bare.slice(0, hit.index).split('\n').length)
  }
  return out
}

/**
 * Rule 1: the verifier has exactly one caller and it is the named one.
 *
 * Both directions, and the second is the anti-inert half: zero callers passes a rule that only
 * forbids extra ones, and a verifier nobody calls is a gate nothing enters. The first version of
 * this rule counted occurrences and would have been satisfied by a tree where the declaration had
 * been renamed and the call deleted.
 */
export function checkSoleVerifierCaller(files) {
  const problems = []
  let declared = false
  const callSites = []
  for (const { path, source } of files) {
    const bare = stripComments(source)
    for (const line of hits(bare, /\bverifyToolConfirmation\s*\(/g)) {
      if (path === VERIFIER_MODULE && /export function verifyToolConfirmation\s*\(/.test(bare)) {
        // The declaration itself, which is not a call site. Counted once per module so a
        // SECOND call inside the declaring module is still reported.
        if (!declared) {
          declared = true
          continue
        }
      }
      callSites.push({ path, line })
    }
  }
  if (!declared) {
    problems.push(
      `${VERIFIER_MODULE}: no \`export function verifyToolConfirmation(\`. D4-I1's verifier has ` +
        'no declaration, so every rule here would pass over nothing'
    )
    return problems
  }
  if (callSites.length === 0) {
    problems.push(
      `verifyToolConfirmation has no call site in packages/ai/src, so \`${SOLE_CALLER}\` answers ` +
        'without verifying anything and every confirmation decision is taken over a value nothing ' +
        'produced'
    )
    return problems
  }
  for (const { path, line } of callSites) {
    const source = files.find((f) => f.path === path)
    const bare = stripComments(source.source)
    const owner = enclosingFunction(bare, line)
    if (owner !== SOLE_CALLER) {
      problems.push(
        `${path}:${line}: \`verifyToolConfirmation\` is called from \`${owner ?? 'the module body'}\`` +
          ` and the only caller may be \`${SOLE_CALLER}\`. A second caller is a second place a ` +
          'presented-but-unmatched token is observed, or silently is not.'
      )
    }
  }
  if (callSites.length > 1) {
    problems.push(
      `verifyToolConfirmation has ${callSites.length} call sites and D4-I1 allows one: ` +
        callSites.map(({ path, line }) => `${path}:${line}`).join(', ')
    )
  }
  return problems
}

/**
 * The name of the nearest `function`/`const fn =` declaration above `line`.
 *
 * Deliberately crude and deliberately NOT a parser: it answers "which function is this call
 * written inside", which is all rule 1 asks, and a wrong answer makes the rule stricter rather
 * than looser, since it then names a function the allowlist does not hold.
 */
export function enclosingFunction(bare, line) {
  const lines = bare.split('\n').slice(0, line)
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const found = /^\s*(?:export\s+)?(?:async\s+)?function\s+(\w+)\s*\(/.exec(lines[i])
    if (found) return found[1]
    // A CLASS METHOD, which is the common shape in this package and which the first version
    // of this function could not see: planting the second caller inside `#verifyReview`
    // made the message name `derivation`, a `const` thirty lines above it. The rule still
    // fired, because a wrong name is not the allowed name, but a message that misdirects a
    // reader to the wrong function is worth the four lines.
    const method = /^\s{2,}(?:async\s+)?(#?\w+)\s*\(/.exec(lines[i])
    if (method && !['if', 'for', 'while', 'switch', 'catch', 'return'].includes(method[1])) {
      return method[1]
    }
    const arrow = /^\s*(?:export\s+)?const\s+(\w+)\s*=\s*(?:async\s*)?\(/.exec(lines[i])
    if (arrow) return arrow[1]
  }
  return null
}

/**
 * Rule 2: `tool_confirmation_invalid` is thrown only where {@link THROW_ANCHORS} says, and every
 * anchor still throws it.
 *
 * Both directions again. A stale anchor is a refusal somebody removed with the rule still
 * vouching for it, which is how a census becomes a comment.
 */
export function checkRefusalAnchors(files) {
  const problems = []
  const seen = new Set()
  for (const { path, source } of files) {
    const bare = stripComments(source)
    for (const hit of bare.matchAll(/new AIException\(\s*\n?\s*'tool_confirmation_invalid'/g)) {
      const line = bare.slice(0, hit.index).split('\n').length
      const anchor = THROW_ANCHORS[path]
      if (anchor === undefined) {
        problems.push(
          `${path}:${line}: throws \`tool_confirmation_invalid\` and no anchor in this guard ` +
            'admits it. D4-I1 removed the refusal for a token that does not match: if this is ' +
            'that refusal returning, it is the defect; if it is a new fact, add it to ' +
            '`THROW_ANCHORS` with the reason it is not an unmatched token.'
        )
        continue
      }
      // LOCATED AND NOT MERELY COUNTED. A path-level allowlist was the first version of
      // this rule and it is the defect it exists to catch, one layer up: the extraction
      // controller is an admitted path, so re-introducing
      // `if (presented.length > 0) throw` INSIDE it would have passed. The anchor
      // therefore declares the text its one legitimate throw carries, and every throw in
      // an admitted file has to be that one.
      const tail = bare.slice(hit.index, hit.index + 400).toLowerCase()
      if (!tail.includes(anchor.carries.toLowerCase())) {
        problems.push(
          `${path}:${line}: throws \`tool_confirmation_invalid\` inside an admitted file, but it ` +
            `is not the admitted throw: the anchor declares it carries \`${anchor.carries}\` and ` +
            'this one does not. A second refusal in a file the census admits is how the count ' +
            'stays right while the defect comes back.'
        )
        continue
      }
      seen.add(path)
    }
  }
  for (const path of Object.keys(THROW_ANCHORS)) {
    if (!seen.has(path)) {
      problems.push(
        `${path}: declared in THROW_ANCHORS as throwing \`tool_confirmation_invalid\` and it does ` +
          'not any more. Remove the row, so this census stays a measurement rather than a comment.'
      )
    }
  }
  return problems
}

/**
 * Rule 3: the decision function reads no count.
 *
 * Scoped to `decideActionConfirmation`'s own body, because that is the function whose parameter
 * list IS the mechanism. `confirmations` must not appear in it at all (it takes a verifier), and
 * neither must `.length`, which is the expression the defect was written as.
 */
export function checkDecisionReadsNoCount(files) {
  const problems = []
  let found = false
  for (const { path, source } of files) {
    const bare = stripComments(source)
    const at = bare.indexOf('export function decideActionConfirmation(')
    if (at < 0) continue
    found = true
    const body = sliceFunction(bare, at)
    for (const needle of ['confirmations', '.length']) {
      if (body.includes(needle)) {
        const line = bare.slice(0, at + body.indexOf(needle)).split('\n').length
        problems.push(
          `${path}:${line}: \`decideActionConfirmation\` mentions \`${needle}\`. D4-I1's mechanism ` +
            'is that the decision site has no token array and therefore no count: it takes a ' +
            'verifier callback, and a count here is the authorization question being answered by ' +
            'arithmetic again.'
        )
      }
    }
  }
  if (!found) {
    problems.push(
      'no `export function decideActionConfirmation(` in packages/ai/src. D4-I1 renamed ' +
        '`resolveActionConfirmation` so every call site had to be revisited; if the name moved ' +
        'again, move this rule with it rather than leaving it green over nothing.'
    )
  }
  return problems
}

/** The text of one function, from its declaration to the matching close brace. */
export function sliceFunction(bare, at) {
  const open = bare.indexOf('{', at)
  if (open < 0) return bare.slice(at)
  let depth = 0
  for (let i = open; i < bare.length; i += 1) {
    if (bare[i] === '{') depth += 1
    else if (bare[i] === '}') {
      depth -= 1
      if (depth === 0) return bare.slice(at, i + 1)
    }
  }
  return bare.slice(at)
}

/** All three rules over one file set. */
export function auditConfirmationVerdict(files) {
  return [
    ...checkSoleVerifierCaller(files),
    ...checkRefusalAnchors(files),
    ...checkDecisionReadsNoCount(files),
  ]
}

function run() {
  const files = trackedFiles(repoRoot, {
    subject: 'ai src (D4-I1)',
    dirs: ['packages/ai/src'],
  }).map((rel) => ({ path: rel, source: readFileSync(join(repoRoot, rel), 'utf8') }))

  const problems = auditConfirmationVerdict(files)
  if (problems.length > 0) {
    console.error(
      `check-ai-invariant-15: ${problems.length} D4-I1 violation(s):\n  ` + problems.join('\n  ')
    )
    process.exit(1)
  }
  console.log(
    `check-ai-invariant-15: OK (${files.length} AI source file(s); one caller of ` +
      `verifyToolConfirmation, ${Object.keys(THROW_ANCHORS).length} declared refusal anchor(s), ` +
      'and the decision site reads no count).'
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

  const decl = {
    path: VERIFIER_MODULE,
    source: 'export function verifyToolConfirmation(k, p, b, n) {\n  return null\n}\n',
  }
  const sole = {
    path: 'packages/ai/src/tools/tool_gate.ts',
    source:
      'export function verifyPresentedConfirmation(k, p, b, s) {\n' +
      '  const c = verifyToolConfirmation(k, p, b)\n' +
      '  return c\n' +
      '}\n' +
      'export function claimRefusal(s) {\n' +
      "  return new AIException('tool_confirmation_invalid', CLAIM_REFUSAL_MESSAGE[state])\n" +
      '}\n',
  }
  const extract = {
    path: 'packages/ai/src/extraction/ai_extract_controller.ts',
    source:
      'async function release() {\n' +
      "  throw new AIException('tool_confirmation_invalid', 'the held answer is no longer available')\n" +
      '}\n',
  }
  const decide = {
    path: 'packages/ai/src/tools/tool_gate2.ts',
    source:
      'export function decideActionConfirmation(tool, tenantId, attempt, verify, macKey) {\n' +
      '  const c = verify(attempt.binding)\n' +
      '  if (c) return { kind: "confirmed" }\n' +
      '  return { kind: "challenge" }\n' +
      '}\n',
  }
  const clean = [decl, sole, extract, decide]

  // Rule 1.
  check('1 one caller inside the sole function passes', checkSoleVerifierCaller(clean).length === 0)
  check(
    '1 a second caller elsewhere fails, and names the enclosing function',
    checkSoleVerifierCaller([
      ...clean,
      {
        path: 'packages/ai/src/other.ts',
        source: 'function sneak() {\n  return verifyToolConfirmation(k, p, b)\n}\n',
      },
    ]).some((p) => p.includes('`sneak`'))
  )
  check(
    '1 a SECOND call inside the declaring module is still a call site',
    checkSoleVerifierCaller([
      {
        path: VERIFIER_MODULE,
        source:
          'export function verifyToolConfirmation(k) {\n  return null\n}\n' +
          'function helper() {\n  return verifyToolConfirmation(k)\n}\n',
      },
      sole,
      extract,
      decide,
    ]).length > 0
  )
  check(
    '1 no declaration at all fails',
    checkSoleVerifierCaller([sole, extract, decide]).some((p) => p.includes('no `export function'))
  )
  check(
    '1 ANTI-INERT: a declaration with no call site fails',
    checkSoleVerifierCaller([decl, extract, decide]).some((p) => p.includes('no call site'))
  )
  check(
    '1 a call in a COMMENT is not a call site',
    checkSoleVerifierCaller([
      decl,
      {
        path: 'packages/ai/src/tools/tool_gate.ts',
        source:
          'export function verifyPresentedConfirmation() {\n  return verifyToolConfirmation(k)\n}\n' +
          '// do not call verifyToolConfirmation( here\n' +
          "export function claimRefusal() {\n  return new AIException('tool_confirmation_invalid', m)\n}\n",
      },
      extract,
      decide,
    ]).length === 0
  )

  // Rule 2.
  check('2 the two declared anchors pass', checkRefusalAnchors(clean).length === 0)
  check(
    '2 a throw at an undeclared path fails',
    checkRefusalAnchors([
      ...clean,
      {
        path: 'packages/ai/src/tools/tool_loop.ts',
        source: "throw new AIException('tool_confirmation_invalid', 'nope')\n",
      },
    ]).some((p) => p.includes('no anchor in this guard'))
  )
  check(
    '2 a STALE anchor fails, so the census cannot outlive its subject',
    checkRefusalAnchors([decl, sole, decide]).some((p) => p.includes('does not any more'))
  )
  check(
    '2 a throw in a COMMENT is not a throw',
    checkRefusalAnchors([
      decl,
      sole,
      {
        path: 'packages/ai/src/extraction/ai_extract_controller.ts',
        source:
          extract.source + "// never: new AIException('tool_confirmation_invalid')\n",
      },
      decide,
    ]).length === 0
  )
  check(
    // THE PLANT `07-tools-hitl.md` NAMES, and the reason rule 2 is anchored on the text its
    // admitted throw carries rather than on the file. A path-level allowlist was the first
    // version and this case passed it: the extraction controller is an admitted path, so the
    // refusal T1 deleted could come back inside it with the census still reporting two.
    '2 a SECOND throw inside an admitted file, not the admitted one, fails',
    checkRefusalAnchors([
      decl,
      sole,
      {
        path: 'packages/ai/src/extraction/ai_extract_controller.ts',
        source:
          extract.source +
          'function release2(presented) {\n' +
          '  if (presented.length > 0)\n' +
          "    throw new AIException('tool_confirmation_invalid', 'does not authorize this request')\n" +
          '}\n',
      },
      decide,
    ]).some((p) => p.includes('is not the admitted throw'))
  )

  // Rule 3.
  check('3 a decision taking a verifier passes', checkDecisionReadsNoCount(clean).length === 0)
  check(
    '3 a `confirmations` parameter fails',
    checkDecisionReadsNoCount([
      decl,
      sole,
      extract,
      {
        path: 'packages/ai/src/tools/tool_gate2.ts',
        source:
          'export function decideActionConfirmation(tool, tenantId, attempt, confirmations) {\n' +
          '  return { kind: "challenge" }\n' +
          '}\n',
      },
    ]).some((p) => p.includes('`confirmations`'))
  )
  check(
    '3 a `.length` read fails even without the parameter name',
    checkDecisionReadsNoCount([
      decl,
      sole,
      extract,
      {
        path: 'packages/ai/src/tools/tool_gate2.ts',
        source:
          'export function decideActionConfirmation(tool, tenantId, attempt, presented) {\n' +
          '  if (presented.length > 0) throw new Error("no")\n' +
          '  return { kind: "challenge" }\n' +
          '}\n',
      },
    ]).some((p) => p.includes('`.length`'))
  )
  check(
    '3 a `.length` OUTSIDE the decision function is not a finding',
    checkDecisionReadsNoCount([
      decl,
      sole,
      extract,
      {
        path: 'packages/ai/src/tools/tool_gate2.ts',
        source: decide.source + 'function other(xs) {\n  return xs.length > 0\n}\n',
      },
    ]).length === 0
  )
  check(
    '3 the function missing entirely fails rather than passing over nothing',
    checkDecisionReadsNoCount([decl, sole, extract]).some((p) =>
      p.includes('no `export function decideActionConfirmation(')
    )
  )

  // All three.
  check('all pass over the clean set', auditConfirmationVerdict(clean).length === 0)
  check(
    'the three rules report together',
    // THREE, and the breakdown is written out because I expected four and was wrong, which
    // is the whole reason a count in a test has to be derived rather than guessed. Rule 1
    // reports twice, once for the call being outside `verifyPresentedConfirmation` and once
    // for there being two call sites at all; rule 3 reports once, for `confirmations`. Rule
    // 2 reports NOTHING here: both declared anchors still throw and the fourth file throws
    // nothing, so the fixture never exercises it. A fixture that cannot express a rule's
    // finding is the thing this bundle calls an inert witness.
    auditConfirmationVerdict([
      decl,
      sole,
      extract,
      {
        path: 'packages/ai/src/tools/tool_gate2.ts',
        source:
          'export function decideActionConfirmation(tool, t, a, confirmations) {\n' +
          '  return verifyToolConfirmation(k, confirmations, a)\n' +
          '}\n',
      },
    ]).length === 3
  )

  console.log(`check-ai-invariant-15 self-test: ${pass}/${pass + fail} cases passed`)
  if (fail > 0) process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--self-test')) selfTest()
  else run()
}
