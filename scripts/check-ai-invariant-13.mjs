#!/usr/bin/env node
// check-ai-invariant-13: the I13 structural guard for the AI satellite.
//
// I13: "Every structured answer is validated against its schema before it
// leaves the gateway."
//
// The rule this scan turns into a build failure: inside the gateway, JSON that
// came from OUTSIDE (a model's answer, a tool call's arguments) is either
// validated against a schema in the same module, or it is one of the envelopes
// this package wrote itself and can therefore trust. There is no third case, and
// the third case is exactly what a future operation would add by hand-rolling a
// `JSON.parse` on a model answer and returning the object.
//
// It is a file-level rule rather than an expression-level one on purpose. A scan
// that tried to follow a parsed value to its validator would be a type checker
// with regular expressions; a scan that asks "does this module validate at all"
// is decidable, and the allowlist makes each exception a sentence somebody had
// to write.
//
// The anti-inert half is the other direction: `validateAgainstSchema` must be
// reached from at least two modules. It was generalised out of the tool seam
// precisely so the output side could share it, and one caller means the sharing
// was quietly undone, which would leave this scan forbidding a shape nothing
// produces.
//
// Pure auditor exported for a focused unit test; the runner scans the real files
// via git ls-files.

import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { trackedFiles } from './lib/tracked-files.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/**
 * The platform modules, which hold no request path. Everything else under `src/` is a rail.
 *
 * WHY THIS IS INVERTED, and the inversion is a strengthening rather than a translation. This scan
 * used to ask `normalized.includes('/src/gateway/')`, and wave 1 of the rebuild empties that
 * directory: its 48 files land in eleven different modules, so there is no new prefix to write. The
 * gate did not go quietly green, because its allowlist is held in BOTH directions and the four
 * self-written envelopes stopped being seen, which is the whole reason that half exists.
 *
 * Naming the platform instead of the rails is fail-closed: a rail somebody adds is scanned on the
 * day it exists, where a list of rails would have to be remembered. And it is WIDER than the
 * prefix it replaces, which is the point `02-module-map.md` section 2 makes about the old layout:
 * `services/` was never scanned here at all, and `services/tool_executor.ts` was the tool rail cut
 * in half by a folder name, reaching seven `gateway/` modules. `boot/` is listed before it exists,
 * which is deliberate: the module arrives in the commit after this one and a rail it is not.
 */
const PLATFORM_MODULES = ['config', 'runtime', 'guards', 'diagnostics', 'boot', 'testing']

/** The module directory a repo-rooted path sits in, or `undefined` for a file directly under `src/`. */
export function railNameOf(path) {
  const matched = path.replace(/\\/g, '/').match(/\/src\/([^/]+)\//)
  return matched === null ? undefined : matched[1]
}

/** `true` when a repo-rooted path sits in a rail module of the AI package. */
export function isRailModule(path) {
  const rail = railNameOf(path)
  return rail !== undefined && !PLATFORM_MODULES.includes(rail)
}

// Gateway modules that parse JSON this package itself wrote. Each one is an
// envelope with a version and a MAC or a derivation of our own, so "validate it
// against a schema" is the wrong question: what protects them is the envelope
// rule (an unknown version is a clean miss, never a partial reading).
/**
 * Modules and files this scan does NOT judge, which is the subject boundary the `src/gateway/`
 * prefix used to draw implicitly and which wave 1 had to make explicit.
 *
 * THIS IS NOT DEBT AND THE FIRST VERSION OF THIS BLOCK CALLED IT DEBT, which was wrong. The scan
 * asked `includes('/src/gateway/')` until wave 1 emptied that directory, and re-keying it to "every
 * rail" surfaced seven parse sites. Read as a widening that found gaps, those seven look like a
 * finding. They are not: `ai_invariant_13_output_validated.spec.ts` carries a case named "a parse
 * OUTSIDE the gateway is not this scan's business", whose comment says in so many words that "wire
 * decoding, queue payloads and stored metadata are other invariants' problems; a scan that grew to
 * cover them would need an allowlist so long that nobody would read it". The prefix was a DECLARED
 * boundary, and the widening contradicted a decision rather than closing a hole.
 *
 * So the boundary is restated where a reader meets it. `egress/` is excluded as a module because
 * wire decoding is the whole of what it does. The other three are excluded as FILES, because their
 * modules also hold request-path code: `retrieval/` owns two controllers and `chat/` owns one, so
 * excluding either module would take the request path out with the storage.
 *
 * A THIRD ROW WAS HERE AND THE RATCHET DELETED IT, which is the half of this list that earns its
 * keep. `commands/main.ts` parsed command input rather than a model answer, so it was declared out
 * of subject; the boot commit then moved it to `src/boot/`, a PLATFORM module, so it stopped being a
 * subject at all and the row became permission for nothing. The both-directions check named it
 * rather than letting it sit.
 *
 * HELD IN BOTH DIRECTIONS, like the allowlist beside it: a row that stops describing a parse is red,
 * so this list cannot rot into an exemption nobody granted.
 */
const OUT_OF_SCOPE_MODULES = ['egress']

const OUT_OF_SCOPE_FILES = [
  {
    path: 'packages/ai/src/chat/conversation_memory_service.ts',
    why: 'stored metadata, which the spec names as another invariant’s problem. It was in `src/services/` before the move and this scan never opened it',
  },
  {
    path: 'packages/ai/src/retrieval/vector_store_service.ts',
    why: 'a stored vector payload, same class as the conversation record, and likewise never in `src/gateway/`',
  },
]

const SELF_WRITTEN = [
  {
    path: 'packages/ai/src/async/idempotency.ts',
    why: 'the cached-response envelope is written by this package, versioned, and a version it does not recognise is a clean cache miss rather than a partial reading',
  },
  {
    path: 'packages/ai/src/companion/companion_envelope.ts',
    why: 'the companion session record is written by this package, versioned, and read through one total parser in which every violation is a plain null; nothing a model produced passes through it. The bytes a PHONE supplied are not parsed here at all: they are inspected as bytes by the image gate before they are ever serialized into this envelope',
  },
  {
    path: 'packages/ai/src/extraction/output_dlp.ts',
    why: 'the detector decodes a base64url segment to decide whether it looks like a JWT; the parse is the DETECTION, and its result is counted, never handed to a host',
  },
  {
    path: 'packages/ai/src/extraction/ai_extract_controller.ts',
    why: 'the only parse here reads back an answer this package serialized itself, after validating it against the very schema this invariant is about: a replay re-sends bytes that already passed validateStructuredOutput, under a MAC that proves they answer the same ask. Re-validating them would check our own output against the schema it was accepted by, and would refuse a cached answer for a schema the host has since edited, which is a cache miss dressed as a model failure. The MODEL\'s output is parsed in structured_output.ts, where it is validated',
  },
]

const PARSE = /\bJSON\.parse\s*\(/
const VALIDATES = /\b(validateAgainstSchema|auditExactness)\s*\(/
const CALLS_VALIDATOR = /\bvalidateAgainstSchema\s*\(/
const VALIDATOR_MODULE = 'packages/ai/src/extraction/schema_check.ts'

function isComment(line) {
  const t = line.trim()
  return t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')
}

/** Whether a source text contains a real (non-comment) match of `pattern`. */
function has(source, pattern) {
  return source.split('\n').some((line) => !isComment(line) && pattern.test(line))
}

/**
 * Audit AI source files for I13 violations. `files` is a list of
 * `{ path, source }`. Returns problem strings (empty = ok). Pure, so a unit test
 * can drive it without a filesystem.
 */
export function auditOutputValidation(files, outOfScope = OUT_OF_SCOPE_FILES) {
  const problems = []
  const allowed = new Map(SELF_WRITTEN.map((entry) => [entry.path, entry.why]))
  const allowlistSeen = new Set()
  const outside = new Map(outOfScope.map((entry) => [entry.path, entry.why]))
  const outsideSeen = new Set()
  let sawValidatorModule = false
  const callerModules = new Set()

  for (const { path, source } of files) {
    const normalized = path.replace(/\\/g, '/')
    if (normalized.endsWith('src/extraction/schema_check.ts')) sawValidatorModule = true
    if (has(source, CALLS_VALIDATOR) && !normalized.endsWith('src/extraction/schema_check.ts')) {
      callerModules.add(normalized)
    }

    if (!isRailModule(normalized)) continue
    if (OUT_OF_SCOPE_MODULES.includes(railNameOf(normalized))) continue
    if (!has(source, PARSE)) continue
    if (allowed.has(normalized)) {
      allowlistSeen.add(normalized)
      continue
    }
    if (has(source, VALIDATES)) continue
    if (outside.has(normalized)) {
      outsideSeen.add(normalized)
      continue
    }

    problems.push(
      `${normalized}: parses JSON in the gateway without validating it against a schema (I13); ` +
        `run it through validateAgainstSchema, or add the file to SELF_WRITTEN in this scan ` +
        `with the reason the bytes are ours`
    )
  }

  // A stale allowlist is a silent hole: the entry stops describing anything and
  // the next module to take that path inherits an exemption nobody granted.
  for (const { path } of SELF_WRITTEN) {
    if (!allowlistSeen.has(path)) {
      problems.push(`${path}: allowlisted by this scan but no longer parses JSON in the gateway`)
    }
  }

  // The out-of-scope list is held in both directions for the same reason the allowlist is: a row
  // that stops describing a parse is an exemption nobody granted, waiting for the next module to
  // take that path.
  for (const { path } of outOfScope) {
    if (!outsideSeen.has(path)) {
      problems.push(
        `${path}: declared out of this scan's subject and it no longer parses JSON unvalidated. ` +
          'Delete the row.'
      )
    }
  }

  if (!sawValidatorModule) {
    problems.push(
      `${VALIDATOR_MODULE}: missing; I13 has no validator to enforce it and the scan would pass vacuously`
    )
  } else if (callerModules.size < 2) {
    problems.push(
      `validateAgainstSchema is called from ${callerModules.size} module(s) in packages/ai/src: ` +
        `it was generalised out of the tool seam so the output side could share it, and fewer ` +
        `than two callers means that sharing was undone`
    )
  }

  return problems
}

/** The module that owns the `WalkDepth` brand, its bound and its two mints. */
export const WALK_DEPTH_MODULE = 'packages/ai/src/extraction/walk_depth.ts'

/** The assertion this rule is about. */
export const WALK_DEPTH_CAST = 'as WalkDepth'

/**
 * Strip comments AND string contents, so a mention is never an assertion.
 *
 * The same judgement `check-ai-no-count-cast.mjs` makes and for the same measured reason: the
 * mutant corpus writes a defect out as TEXT, so a row's `replacement` quotes the forbidden
 * spelling, and the first version of that guard went red over the row that exists to prove it
 * works. A cast inside a string literal is not a cast anywhere.
 */
function stripCommentsAndStrings(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, '')
    .replace(/'(?:[^'\\\n]|\\.)*'/g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/"(?:[^"\\\n]|\\.)*"/g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/`(?:[^`\\]|\\.)*`/g, (hit) => hit.replace(/[^\n]/g, ' '))
}

/**
 * X4's residue: the `WalkDepth` brand is asserted only where it is minted.
 *
 * WHAT THE COMPILER ALREADY DOES, so this rule does not claim it. `WalkDepth` is a branded
 * `number` over a non-exported `unique symbol`, so `deepSanitize(value, 0)` is a compile error
 * and, more to the point, `value.map(deepSanitize)` is `TS2345` because `.map` would pass the
 * array INDEX as the depth. That second one is the whole defect and it was verified rather than
 * argued: the same function with a plain `depth: number` compiles clean under this repo's own
 * strict settings and silently walks for ever. The design's "no numeric literal at a call site"
 * half is therefore already a build failure and needs no scan.
 *
 * WHAT NO TYPE REACHES is the cast, which is the hole every brand in this repository has, and the
 * answer is the one the kernel's own `sdk/brands.ts` takes: a single sanctioned assertion site
 * named by a scan. Held in BOTH directions, because a rule that only forbids goes green the moment
 * the mint stops asserting, and a mint that no longer asserts means the brand is unreachable and
 * every depth in the package is whatever the compiler inferred.
 */
export function auditWalkDepthCast(files) {
  const problems = []
  const mint = files.find((file) => file.path.replace(/\\/g, '/') === WALK_DEPTH_MODULE)
  if (mint === undefined) {
    problems.push(
      `${WALK_DEPTH_MODULE} is not in the scanned set, so this rule would report OK having ` +
        'examined nothing. It is the module that owns the brand, the bound and both mints.'
    )
    return problems
  }

  for (const file of files) {
    const normalized = file.path.replace(/\\/g, '/')
    if (normalized === WALK_DEPTH_MODULE) continue
    const bare = stripCommentsAndStrings(file.source)
    const hits = [...bare.matchAll(/as\s+WalkDepth\b/g)]
    if (hits.length === 0) continue
    problems.push(
      `${normalized}: asserts \`${WALK_DEPTH_CAST}\` ${hits.length} time(s), and the one ` +
        `sanctioned assertion site is ${WALK_DEPTH_MODULE}. A depth that never passed the ` +
        'bound, wearing the type that says it did, is the one route back into a walk that ' +
        'recurses until the engine runs out of stack and leaves as an untyped 500.'
    )
  }

  const mintBare = stripCommentsAndStrings(mint.source)
  if (!/as\s+WalkDepth\b/.test(mintBare)) {
    problems.push(
      `${WALK_DEPTH_MODULE} carries no \`${WALK_DEPTH_CAST}\` at all. Either the brand is no ` +
        'longer minted here, in which case it is unreachable and every walk depth in the ' +
        'package is whatever the compiler inferred, or the mint moved and this rule moves with ' +
        'it. A rule that only forbids goes green the moment its subject leaves.'
    )
  }
  return problems
}

function run() {
  const paths = trackedFiles(repoRoot, { subject: 'ai src (I13)', dirs: ['packages/ai/src'] })

  const files = paths.map((rel) => ({
    path: rel,
    source: readFileSync(join(repoRoot, rel), 'utf8'),
  }))
  const problems = [...auditOutputValidation(files), ...auditWalkDepthCast(files)]

  if (problems.length > 0) {
    console.error(
      `check-ai-invariant-13: ${problems.length} I13 (output validation) violation(s):\n  ` +
        problems.join('\n  ')
    )
    process.exit(1)
  }
  console.log(
    `check-ai-invariant-13: OK (${files.length} AI source file(s), every request-path JSON.parse ` +
      `is schema-validated or a self-written envelope; ${OUT_OF_SCOPE_MODULES.length} module(s) and ` +
      `${OUT_OF_SCOPE_FILES.length} file(s) are declared outside this scan's subject; ` +
      `\`${WALK_DEPTH_CAST}\` appears only in ${WALK_DEPTH_MODULE}, and appears there).`
  )
}

/**
 * The suite this guard did not have.
 *
 * It was registered `selfTest: false`, which is how X4 found it: a rule added to a guard with no
 * suite is a rule nobody has watched fail. The cases below are the new rule's; the older
 * `auditOutputValidation` half is driven by `ai_invariant_13_output_validated.spec.ts` in the
 * package's own architectural tier, which is why this suite does not duplicate it.
 */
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

  const mint = (body) => ({ path: WALK_DEPTH_MODULE, source: body })
  const goodMint = mint('export const WALK_ROOT = 0 as WalkDepth\n  return next as WalkDepth\n')
  const other = (body) => ({ path: 'packages/ai/src/extraction/schema_check.ts', source: body })

  check(
    'the clean corpus passes',
    auditWalkDepthCast([goodMint, other('deepSanitize(value, next, path)\n')]).length === 0
  )
  check(
    'A CAST OUTSIDE THE MINT FAILS, which is the one route back',
    auditWalkDepthCast([goodMint, other('deepSanitize(value, i as WalkDepth)\n')]).some((p) =>
      p.includes('schema_check.ts')
    )
  )
  check(
    'BOTH DIRECTIONS: a mint that stops asserting fails',
    auditWalkDepthCast([mint('export const WALK_ROOT = 0\n')]).some((p) => p.includes('carries no'))
  )
  check(
    'ANTI-INERT: the mint missing from the set fails rather than passing over nothing',
    auditWalkDepthCast([other('deepSanitize(value, next, path)\n')]).some((p) =>
      p.includes('examined nothing')
    )
  )
  check(
    'a cast inside a COMMENT is not a cast',
    auditWalkDepthCast([goodMint, other('// i as WalkDepth would be the defect\n')]).length === 0
  )
  check(
    'a cast inside a STRING is not a cast, which the mutant corpus writes out',
    auditWalkDepthCast([
      goodMint,
      {
        path: 'packages/ai/tests/@architecture/mutants/corpus/d3.mutants.ts',
        source: "      replacement: 'deepSanitize(item, i as WalkDepth)',\n",
      },
    ]).length === 0
  )
  check(
    'the count is reported, so two casts in one file are not read as one',
    auditWalkDepthCast([
      goodMint,
      other('a(x as WalkDepth)\nb(y as WalkDepth)\n'),
    ]).some((p) => p.includes('2 time(s)'))
  )
  check(
    'the blanking keeps line structure, so a real cast beside a quoted one is still found',
    auditWalkDepthCast([
      goodMint,
      other("const s = 'as WalkDepth'\nb(y as WalkDepth)\n"),
    ]).some((p) => p.includes('1 time(s)'))
  )

  console.log(`check-ai-invariant-13 self-test: ${pass}/${pass + fail} cases passed`)
  if (fail > 0) process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--self-test')) selfTest()
  else run()
}
