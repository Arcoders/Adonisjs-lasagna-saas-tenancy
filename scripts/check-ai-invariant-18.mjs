#!/usr/bin/env node
// check-ai-invariant-18: D4-I3's residue, the half the compiler cannot hold.
//
// D4-I3: "One registry, capped once, and `requiresConfirmation: false` is not spellable."
//
// WHAT THE COMPILER ALREADY HOLDS, AND IS THEREFORE NOT HERE. `advertisedTools` and
// `resolveKnownTool` take a branded `ToolRegistry`, so no call site can hand the two of them
// two different arrays; `ACTION_REFUSALS` is a `Record` over a closed `as const` array, so a
// refusal reason without a message does not compile; and `requiresConfirmation` is declared
// `?: true`, so a host that typechecks against us cannot write `false`. A scan asserting any
// of those would be the redundant device this bundle punishes.
//
// WHAT IS LEFT IS FOUR THINGS A TYPE CANNOT SAY.
//
//   1. THE MINT HAS EXACTLY ONE CALLER under `packages/ai/src`. `mintToolRegistry` is exported
//      because the specs need a registry and a test-only seam would be a second producer that
//      nothing checks. Held in both directions: zero callers means the registry is arriving
//      from somewhere else and the brand asserts nothing, two means there is a second place a
//      set becomes one, which is the state D4-I3 exists to end.
//   2. THE CAP RUNS ONCE. `slice(0, MAX_TOOL_DEFS)` occurs exactly once in the package. Before
//      D4-I3 it ran in `advertisedTools` and nowhere else, so a tool past the cap was never
//      named to the model and was still EXECUTABLE through `resolveKnownTool`. Moving it is
//      not enough on its own: a second cap re-added anywhere makes "capped once" false again
//      and the two numbers can then disagree.
//   3. NO LITERAL `requiresConfirmation: false`, in source OR in the package's own markdown.
//      This is the one rule that reads WITH comments, deliberately, because the field's own
//      tsdoc is a comment and a docblock recommending a value the type refuses is how a host
//      learns to reach for a cast. Prose a host copies is a control if it is right and a trap
//      if it is stale.
//
//      WHAT THIS RULE CANNOT REACH, AND IT IS SAID HERE RATHER THAN LEFT TO BE DISCOVERED.
//      D4-I3 names `docs/guides/satellites/ai-tools.md`, and that tree is NOT IN THIS
//      REPOSITORY: the guides live in the frozen monorepo and no carry row brought them over.
//      Pointing the rule at a directory that does not exist is what `trackedFiles` refuses, and
//      rightly, so the subject is `packages/ai/src` plus the package's tracked markdown outside
//      `etc/`, which holds generated goldens nobody edits. The day the guides land, add their
//      directory here. The design documents under `design/` are deliberately OUT of subject:
//      they describe the defect and have to be able to spell it.

//   4. THE `default` MEMBER STAYS DELETED. `ACTION_REFUSALS` carried a `default` row served
//      through `?? ACTION_REFUSALS.default!`, and `kill_switch_off` had no row of its own, so
//      a reason nobody wrote was indistinguishable from one deliberately generic. The `Record`
//      is total now; a `default` row plus a fallback would make it total and meaningless.
//
// WHAT THIS CANNOT DO. It cannot tell whether the one mint applies the cap correctly, which is
// the contract spec's job, and it cannot see a host casting its own registry, which no rule
// here reaches and the runtime arm of `actionRefusalFor` is for.
//
// Pure auditors exported for the self-test and for the mutant corpus; the runner scans the
// real files through git ls-files.

import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { trackedFiles } from './lib/tracked-files.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** The module that owns the mint and the refusal vocabulary. */
export const GATE_MODULE = 'packages/ai/src/tools/tool_gate.ts'

/** Strip block and line comments, so a mention in prose is never a finding. */
export function stripComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, '')
}

/** Every index at which `needle` occurs in `text`. */
function offsetsOf(text, needle) {
  const out = []
  let at = text.indexOf(needle)
  while (at !== -1) {
    out.push(at)
    at = text.indexOf(needle, at + 1)
  }
  return out
}

/**
 * Rule 1: `mintToolRegistry` is called from exactly one place in the package.
 *
 * The declaration is not a call, so it is subtracted by name rather than by counting lines: a
 * run that matched the `export function` line would answer one for a package that never calls
 * the mint at all, which is the vacuous pass this rule exists to refuse.
 */
export function checkOneMint(files) {
  const problems = []
  const calls = []
  let declared = false
  for (const { path, source } of files) {
    const bare = stripComments(source)
    if (bare.includes('export function mintToolRegistry(')) declared = true
    for (const at of offsetsOf(bare, 'mintToolRegistry(')) {
      const before = bare.slice(Math.max(0, at - 40), at)
      if (/export function\s*$/.test(before)) continue
      calls.push(`${path}:${bare.slice(0, at).split('\n').length}`)
    }
  }
  if (!declared) {
    problems.push(
      `${GATE_MODULE}: no \`export function mintToolRegistry(\`; D4-I3's brand has no producer ` +
        'and every rule below would pass over nothing'
    )
    return problems
  }
  if (calls.length !== 1) {
    problems.push(
      `mintToolRegistry is called from ${calls.length} site(s) in packages/ai/src and D4-I3 ` +
        `allows exactly one, \`resolveToolRegistry\`${calls.length > 0 ? `: ${calls.join(', ')}` : ''}. ` +
        'Zero means a registry is being built somewhere the cap does not run, so the brand ' +
        'asserts nothing; more than one means there is a second place a tool set becomes a ' +
        'registry, which is the divergence this invariant closed.'
    )
  }
  return problems
}

/**
 * The span of a function's body, as `[open, close]` offsets, or `null` where it is absent.
 *
 * Brace matching rather than a line window, for the reason `check-ai-wire-bound.mjs` gives about
 * its own: a line range goes stale on the first edit above it and reports the wrong thing while
 * looking precise.
 */
function bodySpan(text, signature) {
  const at = text.indexOf(signature)
  if (at === -1) return null
  const open = text.indexOf('{', at)
  if (open === -1) return null
  let depth = 0
  for (let i = open; i < text.length; i += 1) {
    if (text[i] === '{') depth += 1
    else if (text[i] === '}') {
      depth -= 1
      if (depth === 0) return [open, i]
    }
  }
  return null
}

/**
 * Rule 2: the cap runs exactly once AND it runs inside the mint.
 *
 * BOTH HALVES, AND THE SECOND WAS MISSING ON THE FIRST RUN. This rule began as a count alone,
 * and the plant that reproduces the shipped defect, moving the cap out of the mint and back into
 * `advertisedTools`, left the count at one and this gate GREEN while the parity spec went red.
 * A counter is not a locator. What D4-I3 asserts is not that a cap exists somewhere but that the
 * set is capped before anything reads it, and only the position says that.
 */
export function checkCappedOnce(files) {
  const problems = []
  const sites = []
  for (const { path, source } of files) {
    const bare = stripComments(source)
    const mint = bodySpan(bare, 'export function mintToolRegistry(')
    for (const at of offsetsOf(bare, 'MAX_TOOL_DEFS)')) {
      const before = bare.slice(Math.max(0, at - 20), at)
      if (!/slice\(\s*0\s*,\s*$/.test(before)) continue
      const line = bare.slice(0, at).split('\n').length
      sites.push(`${path}:${line}`)
      if (mint === null || at < mint[0] || at > mint[1]) {
        problems.push(
          `${path}:${line}: the registry cap runs OUTSIDE \`mintToolRegistry\`. D4-I3 asserts the ` +
            'set is capped before anything reads it, and a cap applied by a reader caps only ' +
            'that reader: this is the shipped defect exactly, the cap in `advertisedTools` while ' +
            '`resolveKnownTool` searched the uncapped list, so a tool past the cap was ' +
            'unadvertised and still executable.'
        )
      }
    }
  }
  if (sites.length !== 1) {
    problems.push(
      `the registry cap \`slice(0, MAX_TOOL_DEFS)\` appears at ${sites.length} site(s) and ` +
        `D4-I3 allows exactly one, inside the mint${sites.length > 0 ? `: ${sites.join(', ')}` : ''}. ` +
        'Zero means nothing caps the registry; more than one means two numbers that can disagree.'
    )
  }
  return problems
}

/**
 * Rule 3: no literal `requiresConfirmation: false` anywhere in subject, comments included.
 *
 * The ONE rule here that does not strip comments, and that is the point: the field's tsdoc is
 * a comment, and the docblock that used to sit on it described how to reach `false` and what
 * it costs. A guide's fenced example is in subject for the same reason, since an example is
 * what a host copies.
 */
export function checkFalseNotSpellable(files) {
  const problems = []
  const pattern = /requiresConfirmation\s*:\s*false/g
  for (const { path, source } of files) {
    for (const hit of source.matchAll(pattern)) {
      const line = source.slice(0, hit.index).split('\n').length
      problems.push(
        `${path}:${line}: a literal \`requiresConfirmation: false\`. D4-I3 narrowed the field ` +
          'to `?: true`, so this is either source that no longer compiles or prose teaching a ' +
          'host to cast past it. Comments are IN subject here on purpose: the value was ' +
          'reachable for as long as a docblock explained how to reach it.'
      )
    }
  }
  return problems
}

/**
 * Rule 4: the refusal table has no `default` row and no fallback reaching one.
 *
 * Both halves, because either alone restores the hole. A `default` row with no `??` is dead
 * weight a reader trusts; a `??` with no row is a crash. Together they are what made a missing
 * member invisible, and `kill_switch_off` was the missing member for the life of the file.
 */
export function checkNoRefusalFallback(files) {
  const problems = []
  for (const { path, source } of files) {
    const bare = stripComments(source)
    if (!bare.includes('ACTION_REFUSALS')) continue
    if (/ACTION_REFUSALS\s*\[[^\]]*\]\s*\?\?/.test(bare) || /\?\?\s*ACTION_REFUSALS\./.test(bare)) {
      problems.push(
        `${path}: a \`??\` fallback on ACTION_REFUSALS. The table is a \`Record\` over a closed ` +
          'vocabulary, so a missing message is a compile error; a fallback turns that back into ' +
          'a message nobody wrote, which is how `kill_switch_off` went unnoticed.'
      )
    }
    const table = /const ACTION_REFUSALS[^=]*=\s*\{([\s\S]*?)\n\}/.exec(bare)
    if (table !== null && /(^|\n)\s*default\s*:/.test(table[1])) {
      problems.push(
        `${path}: ACTION_REFUSALS carries a \`default\` member. D4-I3 deletes it, because a ` +
          'default message is precisely how a reason nobody wrote stops being a compile error.'
      )
    }
  }
  return problems
}

/** The four rules over one file set. */
export function auditRegistryAndConfirmation(sourceFiles, docFiles) {
  return [
    ...checkOneMint(sourceFiles),
    ...checkCappedOnce(sourceFiles),
    ...checkFalseNotSpellable([...sourceFiles, ...docFiles]),
    ...checkNoRefusalFallback(sourceFiles),
  ]
}

function read(rel) {
  return { path: rel, source: readFileSync(join(repoRoot, rel), 'utf8') }
}

function run() {
  const sourceFiles = trackedFiles(repoRoot, {
    subject: 'ai src (D4-I3)',
    dirs: ['packages/ai/src'],
  }).map(read)
  const docFiles = trackedFiles(repoRoot, {
    subject: 'ai markdown (D4-I3)',
    dirs: ['packages/ai'],
    extensions: ['.md'],
  })
    .filter((rel) => !rel.startsWith('packages/ai/etc/'))
    .map(read)

  const problems = auditRegistryAndConfirmation(sourceFiles, docFiles)
  if (problems.length > 0) {
    console.error(
      `check-ai-invariant-18: ${problems.length} D4-I3 violation(s):\n  ` + problems.join('\n  ')
    )
    process.exit(1)
  }
  console.log(
    `check-ai-invariant-18: OK (${sourceFiles.length} AI source file(s) and ${docFiles.length} ` +
      'markdown file(s); one mint, one cap, no spellable `requiresConfirmation: false`, no ' +
      'refusal fallback).'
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

  const mint = {
    path: GATE_MODULE,
    source: 'export function mintToolRegistry(x) {}\nconst r = mintToolRegistry(out)\n',
  }
  // The cap fixture carries the mint around it, because rule 2 judges POSITION and not only
  // count: a fixture with a bare cap and no mint is the very state the rule now refuses.
  const cap = {
    path: GATE_MODULE,
    source:
      'export function mintToolRegistry(resolved) {\n' +
      '  const tools = resolved.slice(0, MAX_TOOL_DEFS)\n' +
      '  return { tools }\n' +
      '}\n',
  }
  const capOutside = {
    path: GATE_MODULE,
    source:
      'export function mintToolRegistry(resolved) {\n' +
      '  return { tools: resolved.slice() }\n' +
      '}\n' +
      'export function advertisedTools(r) {\n' +
      '  return r.tools.slice(0, MAX_TOOL_DEFS)\n' +
      '}\n',
  }
  const table = {
    path: GATE_MODULE,
    source: 'const ACTION_REFUSALS = {\n  kill_switch_off: "a",\n}\n',
  }
  const clean = [mint, cap, table]

  // Rule 1.
  check('1 one call site passes', checkOneMint([mint]).length === 0)
  check(
    '1 the declaration alone is not a call',
    checkOneMint([{ path: GATE_MODULE, source: 'export function mintToolRegistry(x) {}\n' }])
      .length === 1
  )
  check(
    '1 two call sites fail',
    checkOneMint([mint, { path: 'packages/ai/src/other.ts', source: 'mintToolRegistry(more)\n' }])
      .length === 1
  )
  check('1 no declaration at all fails', checkOneMint([cap]).length === 1)
  check(
    '1 a mention in a comment is not a call',
    checkOneMint([
      mint,
      { path: 'packages/ai/src/other.ts', source: '// see mintToolRegistry(out)\n' },
    ]).length === 0
  )
  check(
    '1 the message names the sites',
    checkOneMint([
      mint,
      { path: 'packages/ai/src/other.ts', source: 'mintToolRegistry(more)\n' },
    ])[0].includes('packages/ai/src/other.ts:1')
  )

  // Rule 2.
  check('2 one cap inside the mint passes', checkCappedOnce([cap]).length === 0)
  check('2 no cap fails', checkCappedOnce([mint]).length === 1)
  check(
    '2 ONE cap OUTSIDE the mint fails, which a count alone missed',
    checkCappedOnce([capOutside]).length === 1
  )
  check(
    '2 the outside-the-mint message says so',
    checkCappedOnce([capOutside])[0].includes('OUTSIDE')
  )
  check(
    '2 two caps fail',
    checkCappedOnce([cap, { path: 'packages/ai/src/b.ts', source: '.slice(0, MAX_TOOL_DEFS)\n' }])
      .length === 2
  )
  check(
    '2 a bare MAX_TOOL_DEFS is not a cap',
    checkCappedOnce([cap, { path: 'packages/ai/src/b.ts', source: 'if (n > MAX_TOOL_DEFS) {}\n' }])
      .length === 0
  )
  check(
    '2 a capped comment is not a cap',
    checkCappedOnce([
      cap,
      { path: 'packages/ai/src/b.ts', source: '// .slice(0, MAX_TOOL_DEFS)\n' },
    ]).length === 0
  )

  // Rule 3.
  check('3 clean source passes', checkFalseNotSpellable(clean).length === 0)
  check(
    '3 a source literal fails',
    checkFalseNotSpellable([
      { path: 'packages/ai/src/a.ts', source: '{ requiresConfirmation: false }' },
    ]).length === 1
  )
  check(
    '3 A COMMENT FAILS TOO, which is this rule and no other',
    checkFalseNotSpellable([
      { path: 'packages/ai/src/a.ts', source: '// requiresConfirmation: false' },
    ]).length === 1
  )
  check(
    '3 a fenced guide example fails',
    checkFalseNotSpellable([
      {
        path: 'docs/guides/satellites/ai-tools.md',
        source: '```ts\nrequiresConfirmation: false\n```',
      },
    ]).length === 1
  )
  check(
    '3 whitespace variants are caught',
    checkFalseNotSpellable([
      { path: 'packages/ai/src/a.ts', source: 'requiresConfirmation :  false' },
    ]).length === 1
  )
  check(
    '3 `requiresConfirmation: true` passes',
    checkFalseNotSpellable([{ path: 'packages/ai/src/a.ts', source: 'requiresConfirmation: true' }])
      .length === 0
  )
  check(
    '3 the message names the line',
    checkFalseNotSpellable([
      { path: 'packages/ai/src/a.ts', source: 'a\nb\nrequiresConfirmation: false' },
    ])[0].includes(':3:')
  )

  // Rule 4.
  check('4 a total table passes', checkNoRefusalFallback([table]).length === 0)
  check(
    '4 a `default` member fails',
    checkNoRefusalFallback([
      {
        path: GATE_MODULE,
        source: 'const ACTION_REFUSALS = {\n  kill_switch_off: "a",\n  default: "b",\n}\n',
      },
    ]).length === 1
  )
  check(
    '4 an index fallback fails',
    checkNoRefusalFallback([
      { path: GATE_MODULE, source: 'const ACTION_REFUSALS = {}\nACTION_REFUSALS[r] ?? x\n' },
    ]).length === 1
  )
  check(
    '4 a member fallback fails',
    checkNoRefusalFallback([
      { path: GATE_MODULE, source: 'const ACTION_REFUSALS = {}\nx ?? ACTION_REFUSALS.default\n' },
    ]).length === 1
  )
  check(
    '4 a file not naming the table is skipped',
    checkNoRefusalFallback([{ path: 'packages/ai/src/a.ts', source: 'const x = y ?? z\n' }])
      .length === 0
  )
  check(
    '4 a `default` in a COMMENT is not a member',
    checkNoRefusalFallback([
      {
        path: GATE_MODULE,
        source: 'const ACTION_REFUSALS = {\n  // default: "b",\n  kill_switch_off: "a",\n}\n',
      },
    ]).length === 0
  )

  // The whole audit, both ways.
  check('all four pass over clean input', auditRegistryAndConfirmation(clean, []).length === 0)
  check(
    'all four report together',
    auditRegistryAndConfirmation(
      [
        {
          path: GATE_MODULE,
          source:
            'const ACTION_REFUSALS = {\n  default: "b",\n}\n' +
            'ACTION_REFUSALS[r] ?? x\n' +
            'requiresConfirmation: false\n',
        },
      ],
      []
    ).length === 5
  )

  console.log(`check-ai-invariant-18 self-test: ${pass}/${pass + fail} cases passed`)
  if (fail > 0) process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--self-test')) selfTest()
  else run()
}
