#!/usr/bin/env node
// check-ai-caller-model-bounded: one rule for a caller-chosen model, on every surface.
//
// D3-I5 (X5): "No value a caller chose can decide whether an append-only audit row exists, or fire
// the audit alarm." The panel widened the framing from one site to four, since `model` is
// unbounded in the chat, embed and retrieve controllers too.
//
// WHAT SHIPPED. Four controllers each carried the same hand-written line,
// `if (body.model !== undefined && (typeof body.model !== 'string' || body.model.length === 0))`,
// and not one of them bounded the LENGTH. So an oversized name passed every parser, reached the
// audit row, and was truncated there by `boundAuditStrings`. The row then states, append-only and
// for ever, that the request asked for a model it did not ask for. Four copies of one rule, none
// of them right, and NOTHING IN THE SUITE DROVE ANY OF THEM: the parse functions are all
// module-private and no behavioural case sent a bad `model`.
//
// HALF THE INVARIANT WAS ALREADY TRUE BY THE TIME THIS LANDED, and the rule says so rather than
// claiming it. The design's sharpest finding was that an oversized `model` raises `22001` inside
// the append transaction and fires `guard.ai_audit_write_failed`, the deployment's audit-outage
// alarm, at a caller's choosing. `boundAuditStrings` closed that: it runs on the one append path,
// before the checksum, so no caller value can stop a row existing or trip the alarm. What survived
// is what the row SAYS, which is what the parser refusal is for.
//
// WHY A SCAN AND NOT A TYPE, which is the half worth being explicit about. The design asks for an
// `AuditColumn<N>` brand over every string field of `AiAuditRow`. That is DECLINED, and the reason
// is in `caller_bounds.ts`: a brand forces thirteen construction sites to re-establish a property
// the `boundAuditStrings` choke already holds unconditionally, and the design's own honest bound
// admits "an `as` cast reproduces the bug afterwards", so the brand rests on a scan either way.
// What no type reaches is the fifth controller somebody writes next, reading `body.model` and
// checking it by hand. That is a source census, and this is it.
//
// Pure auditors exported for a focused unit test; the runner scans the real files via git ls-files.

import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { trackedFiles } from './lib/tracked-files.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** Where the one rule lives. A move has to be loud, never silent. */
const RULE_MODULE = 'packages/ai/src/audit/caller_bounds.ts'
/** The rule every surface has to call. */
const RULE = 'callerModelRejection'
/** The constant the rule bounds by, which must be DERIVED and not a literal. */
const BOUND = 'MAX_AI_CALLER_MODEL_CHARS'
/** Where the width it derives from lives. */
const BOUNDS_TABLE = 'AI_AUDIT_COLUMN_BOUNDS'

/**
 * Every surface that accepts a caller-chosen `model`, held in BOTH directions.
 *
 * A row whose module stops reading `body.model` is a violation, and a module reading it with no
 * row is a violation too, so the table cannot rot into a list of the four that happened to exist
 * when it was written. That second direction is the whole point: the fifth controller is the one
 * this rule is for.
 */
export const MODEL_SURFACES = Object.freeze([
  'packages/ai/src/chat/ai_chat_controller.ts',
  'packages/ai/src/extraction/ai_extract_controller.ts',
  'packages/ai/src/retrieval/ai_embed_controller.ts',
  'packages/ai/src/retrieval/ai_retrieve_controller.ts',
  // THE TWO THIS GUARD FOUND ON ITS FIRST RUN, and the panel's four-site widening named neither.
  // A queued payload's `model` reaches an audit row through `auditItemFailure`, and the parsers
  // checked it with `isNonEmptyString`, which bounds nothing. The queue is a trust boundary,
  // which is why those parse functions exist at all, so an oversized name arriving there is
  // exactly the case they are for.
  'packages/ai/src/async/batch_offload.ts',
  'packages/ai/src/async/ingestion_offload.ts',
])

/**
 * Modules where `body` is not a caller's body, with what it is instead.
 *
 * Held in BOTH directions, so a row whose module stops reading the field is deleted rather than
 * inherited. One row today, and the reason it is a declared exemption rather than a narrower
 * pattern is that nothing in the text distinguishes a request body from a response body: `body`
 * is a local name. A pattern that guessed would be the kind that gets silenced, and this list is
 * short enough to read.
 */
export const NOT_A_CALLER_BODY = Object.freeze({
  'packages/ai/src/egress/wire/openai_embeddings.ts':
    "the PROVIDER's response body, where `model` is what the vendor reported rather than what " +
    'anybody asked for. That value lands in `modelVersion`, which exists precisely so a vendor ' +
    're-pointing an alias is visible after the fact; bounding it against what a caller may name ' +
    'would be a rule about somebody else’s string.',
})

/** Blank comments, so this file's own words and a corpus row's text are never a finding. */
export function stripComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, (hit) => ' '.repeat(hit.length))
}

/** A read of the caller's model off a request body, which is what makes a module a surface. */
const READS_MODEL = /\bbody\.model\b/

/**
 * Rule 1: the rule exists, derives its bound, and does not declare one of its own.
 *
 * The derivation is the half X6 paid for: an independent literal would advertise a maximum the
 * trail cannot hold the moment either number moves, and the two would be edited by different
 * people a year apart. The absence of the module is itself a violation, because a guard whose
 * subject quietly left reads as a review that happened.
 */
export function checkRuleIsDerived(files) {
  const problems = []
  const rule = files.find((file) => file.path.replace(/\\/g, '/') === RULE_MODULE)
  if (rule === undefined) {
    problems.push(
      `${RULE_MODULE} is not in the scanned set, so rule 1 examined nothing and this guard would ` +
        `report OK. It is where ${RULE} and its bound live; if they moved, move this rule too.`
    )
    return problems
  }
  const bare = stripComments(rule.source)

  if (!new RegExp(`export function ${RULE}\\b`).test(bare)) {
    problems.push(`${RULE_MODULE}: does not export \`${RULE}\`, so no surface can call it.`)
  }

  const declaration = new RegExp(`export const ${BOUND}\\s*=\\s*([^\\n]*)`).exec(bare)
  if (declaration === null) {
    problems.push(`${RULE_MODULE}: does not export \`${BOUND}\`, which the rule bounds by.`)
    return problems
  }
  const value = declaration[1]
  if (!value.includes(BOUNDS_TABLE)) {
    problems.push(
      `${RULE_MODULE}: \`${BOUND}\` is \`${value.trim()}\`, which does not come from ` +
        `\`${BOUNDS_TABLE}\`. The longest model a caller may name IS the width of the column that ` +
        'records it, and a number declared beside that width instead of read from it advertises a ' +
        'maximum the trail cannot hold the day either one moves.'
    )
  }
  if (/^\s*\d/.test(value)) {
    problems.push(
      `${RULE_MODULE}: \`${BOUND}\` is a numeric literal. Whatever it says today, it is a second ` +
        'opinion about a column width that lives somewhere else.'
    )
  }
  return problems
}

/**
 * Rule 2: every surface calls the rule, and nothing checks the model by hand.
 *
 * The hand-written shape is matched specifically rather than by "any mention of length", because
 * the one legitimate reader of `body.model.length` would be the rule itself and it lives in
 * another module. A surface that calls the rule AND keeps a hand check is still a violation: two
 * rules about one field is how the four came to disagree.
 */
export function checkSurfacesUseTheRule(
  files,
  surfaces = MODEL_SURFACES,
  exempt = NOT_A_CALLER_BODY
) {
  const problems = []
  const byPath = new Map(files.map((file) => [file.path.replace(/\\/g, '/'), file.source]))

  for (const surface of surfaces) {
    const source = byPath.get(surface)
    if (source === undefined) {
      problems.push(
        `${surface} is declared a model surface and is not a tracked file. Either it moved and ` +
          'this row moves with it, or the surface is gone and the row goes.'
      )
      continue
    }
    const bare = stripComments(source)
    if (!READS_MODEL.test(bare)) {
      problems.push(
        `${surface} is declared a model surface and no longer reads \`body.model\`. Delete the ` +
          'row rather than leaving a rule pointed at a field nobody accepts.'
      )
      continue
    }
    if (!new RegExp(`${RULE}\\s*\\(`).test(bare)) {
      problems.push(
        `${surface} accepts a caller-chosen \`body.model\` and never calls ${RULE}. That is the ` +
          'shipped defect verbatim: four surfaces each carried their own check and not one of ' +
          'them bounded the length, so an oversized name was truncated into the append-only ' +
          'trail and the row said the request asked for a model it did not ask for.'
      )
    }
    for (const hit of bare.matchAll(/\bbody\.model\.length\b/g)) {
      problems.push(
        `${surface}:${bare.slice(0, hit.index).split('\n').length}: checks \`body.model.length\` ` +
          `by hand. The rule is ${RULE} and it lives in one module; a second opinion here is how ` +
          'the four copies came to disagree in the first place.'
      )
    }
  }

  // The other direction, which is what the fifth controller walks into.
  for (const [path, source] of byPath) {
    if (surfaces.includes(path)) continue
    if (path === RULE_MODULE) continue
    if (!READS_MODEL.test(stripComments(source))) continue
    if (Object.hasOwn(exempt, path)) continue
    problems.push(
      `${path} reads \`body.model\` and is not a declared model surface. Add it to ` +
        'MODEL_SURFACES, which makes rule 2 hold it to the shared rule, declare it in ' +
        "NOT_A_CALLER_BODY with what its `body` actually is, or stop reading a caller's model " +
        'there. A surface nobody declared is a surface nobody bounded.'
    )
  }
  // And the exemptions, so that list only shrinks.
  for (const [path, reason] of Object.entries(exempt)) {
    const source = byPath.get(path)
    if (source === undefined) {
      problems.push(`${path} is declared NOT_A_CALLER_BODY and is not a tracked file.`)
      continue
    }
    if (!READS_MODEL.test(stripComments(source))) {
      problems.push(
        `${path} is declared NOT_A_CALLER_BODY and no longer reads \`body.model\`. Delete the ` +
          `row: this list only shrinks. Its reason was: ${reason.slice(0, 70)}…`
      )
    }
  }
  return problems
}

/** The two rules over one corpus. */
export function auditCallerModel(files, surfaces = MODEL_SURFACES, exempt = NOT_A_CALLER_BODY) {
  return [...checkRuleIsDerived(files), ...checkSurfacesUseTheRule(files, surfaces, exempt)]
}

function run() {
  const paths = trackedFiles(repoRoot, {
    subject: 'ai src (D3-I5)',
    dirs: ['packages/ai/src'],
  })
  const files = paths.map((rel) => ({
    path: rel,
    source: readFileSync(join(repoRoot, rel), 'utf8'),
  }))
  const problems = auditCallerModel(files)

  if (problems.length > 0) {
    console.error(
      `check-ai-caller-model-bounded: ${problems.length} D3-I5 violation(s):\n  ` +
        problems.join('\n  ')
    )
    process.exit(1)
  }
  console.log(
    `check-ai-caller-model-bounded: OK (${files.length} AI source file(s); ${BOUND} is derived ` +
      `from ${BOUNDS_TABLE}, and ${MODEL_SURFACES.length} declared surface(s) reach ${RULE} with ` +
      'no hand-written length check, held both ways).'
  )
}

const RULE_OK = [
  "import { AI_AUDIT_COLUMN_BOUNDS } from './ai_audit_writer.js'",
  '',
  'export const MAX_AI_CALLER_MODEL_CHARS = AI_AUDIT_COLUMN_BOUNDS.model',
  '',
  'export function callerModelRejection(value: unknown): string | undefined {',
  '  if (value === undefined) return undefined',
  '  if (value.length > MAX_AI_CALLER_MODEL_CHARS) return "too long"',
  '  return undefined',
  '}',
].join('\n')

const SURFACE_OK = [
  "import { callerModelRejection } from '../audit/caller_bounds.js'",
  'const modelRejection = callerModelRejection(body.model)',
  'if (modelRejection !== undefined) invalid(modelRejection)',
].join('\n')

const file = (path, source) => ({ path, source })
const SURFACES = ['packages/ai/src/chat/ai_chat_controller.ts']
const corpus = (extra = []) => [file(RULE_MODULE, RULE_OK), file(SURFACES[0], SURFACE_OK), ...extra]
const audit = (files, surfaces = SURFACES, exempt = {}) => auditCallerModel(files, surfaces, exempt)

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

  check('the clean corpus passes', audit(corpus()).length === 0)

  // Rule 1.
  check(
    'A LITERAL BOUND FAILS, which is the number X6 paid to stop declaring',
    audit([
      file(RULE_MODULE, RULE_OK.replace('AI_AUDIT_COLUMN_BOUNDS.model', '255')),
      file(SURFACES[0], SURFACE_OK),
    ]).some((p) => p.includes('numeric literal'))
  )
  check(
    'and a bound from somewhere other than the column width fails',
    audit([
      file(RULE_MODULE, RULE_OK.replace('AI_AUDIT_COLUMN_BOUNDS.model', 'SOME_OTHER_MAX')),
      file(SURFACES[0], SURFACE_OK),
    ]).some((p) => p.includes('does not come from'))
  )
  check(
    'the rule module missing entirely fails rather than passing',
    audit([file(SURFACES[0], SURFACE_OK)]).some((p) => p.includes('examined nothing'))
  )
  check(
    'a rule module that stopped exporting the rule fails',
    audit([
      file(RULE_MODULE, RULE_OK.replace('export function callerModelRejection', 'function x')),
      file(SURFACES[0], SURFACE_OK),
    ]).some((p) => p.includes('does not export'))
  )

  // Rule 2.
  check(
    'A SURFACE THAT NEVER CALLS THE RULE FAILS, which is the shipped defect',
    audit([
      file(RULE_MODULE, RULE_OK),
      file(
        SURFACES[0],
        "if (body.model !== undefined && typeof body.model !== 'string') invalid('nope')\n"
      ),
    ]).some((p) => p.includes('never calls'))
  )
  check(
    'A HAND-WRITTEN LENGTH CHECK FAILS EVEN BESIDE A CORRECT CALL',
    audit([
      file(RULE_MODULE, RULE_OK),
      file(SURFACES[0], `${SURFACE_OK}\nif (body.model.length > 9) invalid('nope')\n`),
    ]).some((p) => p.includes('by hand'))
  )
  check(
    'A FIFTH SURFACE NOBODY DECLARED FAILS, which is what this rule is for',
    audit(corpus([file('packages/ai/src/other/new_controller.ts', 'const m = body.model\n')])).some(
      (p) => p.includes('not a declared model surface')
    )
  )
  check(
    'a declared surface that is not tracked fails',
    audit(corpus(), [...SURFACES, 'packages/ai/src/gone.ts']).some((p) =>
      p.includes('not a tracked file')
    )
  )
  check(
    'a declared surface that stopped reading body.model fails, so the list only shrinks',
    audit([file(RULE_MODULE, RULE_OK), file(SURFACES[0], 'const x = 1\n')]).some((p) =>
      p.includes('no longer reads')
    )
  )
  // The exemption table, both ways. It exists because nothing in the text distinguishes a
  // request body from a response body: `body` is a local name, and the one real false positive
  // on the tree was a wire reader holding what the PROVIDER reported.
  check(
    'A MODULE DECLARED NOT-A-CALLER-BODY IS NOT A SURFACE',
    audit(corpus([file('packages/ai/src/egress/wire/x.ts', 'const m = body.model\n')]), SURFACES, {
      'packages/ai/src/egress/wire/x.ts': "the provider's response body",
    }).length === 0
  )
  check(
    'and such a row that stopped reading the field fails, so that list only shrinks',
    audit(corpus([file('packages/ai/src/egress/wire/x.ts', 'const m = 1\n')]), SURFACES, {
      'packages/ai/src/egress/wire/x.ts': "the provider's response body",
    }).some((p) => p.includes('only shrinks'))
  )
  check(
    'and a row naming an untracked file fails',
    audit(corpus(), SURFACES, { 'packages/ai/src/gone.ts': 'r' }).some((p) =>
      p.includes('not a tracked file')
    )
  )
  check(
    'A MENTION IN A COMMENT IS NOT A READ, so a note about the field is not a surface',
    audit(corpus([file('packages/ai/src/other/notes.ts', '// body.model is bounded elsewhere\n')]))
      .length === 0
  )
  check(
    'and the rule module itself is not judged as a surface',
    audit([file(RULE_MODULE, `${RULE_OK}\n// body.model\nconst y = body.model\n`)]).every(
      (p) => !p.includes('not a declared model surface')
    )
  )

  console.log(`check-ai-caller-model-bounded self-test: ${pass}/${pass + fail} cases passed`)
  if (fail > 0) process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--self-test')) selfTest()
  else run()
}
