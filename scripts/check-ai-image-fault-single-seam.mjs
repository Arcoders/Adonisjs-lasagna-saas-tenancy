#!/usr/bin/env node
// check-ai-image-fault-single-seam: fault is a property of the refusal, one seam converts it, and
// that seam counts it.
//
// M3 (D11-I3) of `design/ai-rebuild/16-images.md`: "The image rail's refusal codes are a closed set,
// and fault is a property of the refusal value rather than a decision at the throw site."
//
// M4 (D11-I4) of the same document, folded in here rather than given its own file, which that
// document licenses in those words ("folded into `check-ai-image-fault-single-seam.mjs` if it stays
// small"): "No image is refused silently, and the refusal is a registered count-only guard emitted
// at the one conversion seam." It is the same subject one step on, the seam M3 creates being
// exactly where M4 emits, and a second guard over the same function is the redundant device this
// bundle punishes.
//
// WHAT THE COMPILER ALREADY DOES, so this guard does not claim it. `IMAGE_FAULT` is a
// `Record<AIImageRejectCode, ImageFault>` over the closed `AI_IMAGE_REJECT_CODES` twin, so a member
// added with no fault does not typecheck, and `CODE_BY_IMAGE_FAULT` is a `Record<ImageFault,
// AIErrorCode>`, so a fourth fault does not either. Both minters take the closed code, so a refusal
// cannot be minted with a spelling the map has no entry for. None of that needs a scan.
//
// WHAT NO TYPE REACHES, which is the whole of this file, is M3's own honesty bound stated in its
// words: **the totality over the vocabulary is a compile error; the totality over the throw sites is
// not.** Nothing stops a future author writing `new AIException('image_prepare_failed', …)` by hand
// beside the converter, or stamping a `fault:` of their own choosing into a refusal literal. Those
// are the two routes back into the defect, and they are text.
//
// FOUR RULES.
//
//   1. ONE DECIDER FOR `'image_prepare_failed'`. With comments stripped, the literal appears in
//      exactly one file under `packages/ai/src` other than the code vocabulary's own module, and
//      that file is the image gate's fault map. THE DOCUMENT SAYS THIS COUNT "MOVES FROM 2 TO 1"
//      AND THAT COUNTED THE DECLARATION. `runtime/ai_exception.ts` has to name the code: it is the
//      member of `AI_ERROR_CODES`, the 503 in the status map and the `retryable` row. Declaring a
//      code is not deciding that a refusal is one, so the declaration is excluded by name and the
//      checkable claim is "one decider besides the declaration". Measured on the tree before the
//      repair, that one file was `extraction/ai_extract_controller.ts`; after it, it is
//      `images/image_gate.ts`. The before and after is real, and the count is 1 on both sides.
//   2. ONE READER FOR `CODE_BY_IMAGE_FAULT`, held in both directions. The map is declared in the
//      gate and read in `extraction/image_refusal.ts` and nowhere else. A second reader is a second
//      converter, which is M4's whole claim defeated one commit before it lands, and a map nobody
//      reads is the resolved-validated-documented-and-unread shape this bundle is named after.
//   3. NO `fault:` IS EVER CHOSEN. The property is constructed only in the two minters, and in both
//      the value side is `IMAGE_FAULT[reason]`. A literal `fault: 'caller'` anywhere, the minters
//      included, is a throw site deciding attribution again with the vocabulary standing right
//      there. This is the rule that makes "a refusal cannot exist without a fault" mean "and never
//      a fault somebody picked".
//   4. ANTI-INERT: THE SEAM IS REACHED, more than once. A converter with no caller is a rule about
//      nothing, and this rail has four refusal sites: the set admission, the preparer outcome, the
//      prepared geometry and the body parser's per-entry bytes. The floor is three CALL SITES
//      outside the converter's own module, so losing two of the four is red.
//   5. THE EMISSION IS IN THE CONVERTER'S BODY, exactly once in the package, with comments
//      stripped. This is the rule M4 asks for and it closes two holes in
//      `no_silent_ai_guard.spec.ts` for this one id. That spec's registry-contract case is
//      `assert.include(src, "emitAiGuardEvent('<id>'")`, a raw string search with no comment
//      filter, so COMMENTING THE CALL OUT KEEPS IT GREEN; and its first group's clause is
//      `REGISTERED_FILES.has(rel) && src.includes('emitAiGuardEvent(')`, file level, so one emit
//      anywhere in a module satisfies every refusal site in it. Here the comments are gone before
//      the search and the subject is the brace-matched body of `throwImageRefusal`. It closes
//      neither hole for the other fifty-odd registry ids, which `16-images.md` records as a
//      repo-wide finding this rail surfaced and `12-conformance-and-guards.md` owns.
//   6. NO REGISTERED GUARD'S OWN FILE IS EXCUSED FROM HAVING ONE. An ordering hole rather than a
//      spelling: `no_silent_ai_guard.spec.ts:58` tests the allowlist BEFORE the registry, so a
//      file in both is skipped on the allowlist's word and the emission its own registry row
//      promises is never required. Measured zero overlap over 39 guard files and 9 entries, so the
//      rule is real rather than aspirational. See its own docblock for the half of M4's mutant this
//      substitutes for and cannot reproduce.
//
// WHAT THIS CANNOT DO. Rule 1 reads one literal, and `'invalid_request'` cannot be counted at all,
// that spelling being used legitimately throughout the extraction controller, which M3 states in
// those words. So the caller half of the attribution rests on the refactor plus
// `behavior_image_fault_attribution.spec.ts`, which drives every refusal path through the controller
// against a table keyed on the closed code array. And rule 3 reads text: a fault spelled through a
// variable escapes it, which buys an author a line that reads as a lie in any diff.
//
// Pure auditors exported for the self-test and the mutant corpus.

import { existsSync, readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { trackedFiles } from './lib/tracked-files.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** The module that owns the vocabulary and both maps. */
export const GATE_MODULE = 'packages/ai/src/images/image_gate.ts'

/** The rail's second refusal minter. */
export const PREPARE_MODULE = 'packages/ai/src/images/image_prepare.ts'

/** The one module that turns a refusal into a throw. M4 puts the guard emission inside it. */
export const SEAM_MODULE = 'packages/ai/src/extraction/image_refusal.ts'

/**
 * Where `AIErrorCode` is declared, with its status and its retryability. Excluded from rule 1 by
 * name rather than by a pattern: naming the code is what this module is for.
 */
export const CODE_DECLARATION_MODULE = 'packages/ai/src/runtime/ai_exception.ts'

/** The host-seam code, and the one literal in the rail whose siting is countable. */
export const SEAM_CODE = "'image_prepare_failed'"

/** M4's guard id, and the emission whose siting rules 5 holds. */
export const GUARD_ID = "'guard.ai_image_refused'"

/** The emission, as text. One call, inside the converter's body, comments stripped. */
export const EMIT = `emitAiGuardEvent(${GUARD_ID}`

/** The function rule 5 looks inside. */
export const CONVERTER = 'throwImageRefusal'

/** Escape a literal for use inside a `RegExp`. */
function escape(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Call sites of the converter the rail has to keep. See rule 4.
 *
 * SITES AND NOT MODULES, which the first run corrected. All four of today's refusal sites are in
 * `extraction/ai_extract_controller.ts`, so a module floor of two was red on the repair it exists
 * to protect. The floor is three of the four, which leaves room for one to move onto another rail
 * without a ceremony and is still red if the body parser and the geometry test go back to throwing
 * by hand.
 */
export const SEAM_CALLER_FLOOR = 3

/**
 * Strip comments, and ONLY comments.
 *
 * Deliberately not the string-blanking `check-ai-no-count-cast.mjs` does, because rules 1 and 2
 * have a string literal for a subject: blanking quotes would make rule 1 read nothing at all. The
 * cost is that this guard's subject is `packages/ai/src` and not the tests, so a mutant corpus row
 * quoting the literal is outside the set rather than exempted from it.
 */
export function stripComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, '')
}

/**
 * Comments AND string contents, for rule 3 alone.
 *
 * TWO STRIPPERS IN ONE GUARD, and the second one was written by the first run over the real tree.
 * Rule 3's subject is a property CONSTRUCTION, and `fault` is an ordinary English word: the first
 * version went red on `validate_config.ts` over "Not a host's fault: the two are written in two
 * files" and on `ai_provider_circuit_check.ts` over "That is the safe direction, not a fault: set
 * reroute to true". Both are prose inside a template literal, and prose that happens to put a
 * colon after a noun is not a property anywhere. So the rule whose subject is a literal keeps the
 * literals and the rule whose subject is code does not, which is the same judgement
 * `check-ai-no-count-cast.mjs` reached from the other direction when the mutant corpus made its
 * own forbidden spelling into text.
 *
 * Quotes are blanked rather than deleted so every line number survives, and all three forms are
 * handled because the two findings above were both template literals.
 */
export function stripCommentsAndStrings(text) {
  return stripComments(text)
    .replace(/'(?:[^'\\\n]|\\.)*'/g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/"(?:[^"\\\n]|\\.)*"/g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/`(?:[^`\\]|\\.)*`/g, (hit) => hit.replace(/[^\n]/g, ' '))
}

/** Rule 1: one file besides the declaration decides that a refusal is an `image_prepare_failed`. */
export function checkOneSeamCodeDecider(files) {
  const problems = []
  const deciders = []
  let sawGate = false

  for (const file of files) {
    if (file.path === CODE_DECLARATION_MODULE) continue
    if (file.path === GATE_MODULE) sawGate = true
    if (stripComments(file.source).includes(SEAM_CODE)) deciders.push(file.path)
  }

  if (!sawGate) {
    problems.push(
      `${GATE_MODULE} is not in the scanned set, so this rule would report OK having examined ` +
        'nothing. It is the module that owns the vocabulary and both fault maps.'
    )
    return problems
  }

  for (const path of deciders) {
    if (path === GATE_MODULE) continue
    problems.push(
      `${path}: names ${SEAM_CODE} outside ${GATE_MODULE}, so something other than ` +
        "`CODE_BY_IMAGE_FAULT` decides that a refusal is the host seam's. That is the inline " +
        'disjunction M3 deleted: it was short by `preparer_declared_no_dimensions` in one ' +
        'direction and absorbed an abandoned request in the other, and both are what happens when ' +
        'attribution is chosen at a throw site instead of read off the refusal.'
    )
  }
  if (!deciders.includes(GATE_MODULE)) {
    problems.push(
      `${GATE_MODULE} names ${SEAM_CODE} nowhere. Either \`CODE_BY_IMAGE_FAULT\` no longer answers ` +
        'the host seam, in which case every preparer failure is answering something else, or the ' +
        'map moved and this rule moves with it. A rule that only forbids goes green the moment ' +
        'its subject leaves.'
    )
  }
  return problems
}

/** Rule 2: `CODE_BY_IMAGE_FAULT` is declared in the gate and read in the seam, and nowhere else. */
export function checkOneConverter(files) {
  const problems = []
  const readers = []
  let sawSeam = false

  for (const file of files) {
    if (file.path === GATE_MODULE) continue
    if (file.path === SEAM_MODULE) sawSeam = true
    if (/\bCODE_BY_IMAGE_FAULT\b/.test(stripComments(file.source))) readers.push(file.path)
  }

  if (!sawSeam) {
    problems.push(
      `${SEAM_MODULE} is not in the scanned set, so this rule would report OK having examined ` +
        'nothing. It is the one module that turns an image refusal into a throw.'
    )
    return problems
  }

  for (const path of readers) {
    if (path === SEAM_MODULE) continue
    problems.push(
      `${path}: reads \`CODE_BY_IMAGE_FAULT\`, and the one converter is ${SEAM_MODULE}. A second ` +
        'reader is a second place a refusal becomes an answer, which is the four-site shape that ' +
        'produced the misattribution, and it defeats the single emission site M4 rests on.'
    )
  }
  if (!readers.includes(SEAM_MODULE)) {
    problems.push(
      `${SEAM_MODULE} does not read \`CODE_BY_IMAGE_FAULT\`. The converter is then answering with ` +
        'something other than the fault the refusal carries, and the map is resolved, typed, total ' +
        'and read by nobody.'
    )
  }
  return problems
}

/** Rule 3: `fault:` is constructed only in the two minters, and only from `IMAGE_FAULT[reason]`. */
export function checkFaultIsNeverChosen(files) {
  const problems = []
  const minters = new Set([GATE_MODULE, PREPARE_MODULE])
  const minted = new Set()

  for (const file of files) {
    const lines = stripCommentsAndStrings(file.source).split('\n')
    lines.forEach((line, index) => {
      // A CONSTRUCTED property and not a declaration. The three declaration shapes are
      // `readonly fault:`, `fault?:` and a value side that IS the type, and the last one is
      // spelled out as `ImageFault` rather than tested for a capital letter. That heuristic is
      // what `check-ai-invariant-14.mjs` uses for `parts:`, and it cannot be borrowed here: the
      // one legitimate construction in the rail is `fault: IMAGE_FAULT[reason]`, whose value side
      // opens with a capital, so the cheap rule read every real stamp as a declaration and both
      // minters as stamping nothing. The guard went red on its own clean fixture and said so.
      if (!/(?<!\w)fault\s*:/.test(line)) return
      if (/(?:readonly\s+fault\b|\bfault\s*\?\s*:|\bfault\s*:\s*ImageFault\b)/.test(line)) return
      const at = `${file.path}:${index + 1}`

      // THE LITERAL IS TESTED FIRST AND THE FORWARDING SECOND, which is the order rather than the
      // reverse because a line can carry both. Returning on the forwarding form first would let
      // `{ fault: refusal.fault }, { fault: 'caller' }` past, and a rule whose two halves are
      // decided by which one the line mentions earlier is a rule somebody will walk through.
      //
      // The strings are already blanked, so a value side that is now empty was a quoted literal.
      // That is the one shape this rule is really about and it needs no list of the three words.
      const literal = /\bfault\s*:\s*(?:,|\}|$)/.test(line)

      // FORWARDING IS NOT CHOOSING, and M4 is what made the distinction load-bearing. The guard
      // emission passes `metadata: { fault: refusal.fault }`, which is a READ of the attribution
      // the refusal already carries, and a rule that called that a decision would have gone red on
      // the counter M4 exists to add. A value side that is a property read ending in `.fault` is
      // admitted anywhere; what stays forbidden everywhere, the minters included, is a LITERAL.
      if (!literal && /\bfault\s*:\s*[A-Za-z_$][\w$.]*\.fault\b/.test(line)) return

      if (!minters.has(file.path)) {
        if (!literal) return
        problems.push(
          `${at}: writes a literal \`fault\` outside the two minters. A refusal's attribution ` +
            "comes out of `IMAGE_FAULT` at the vocabulary's owner; a site that picks its own is " +
            'the throw-site decision M3 exists to remove, wearing the field that says it is not.'
        )
        return
      }
      if (!/fault\s*:\s*IMAGE_FAULT\[/.test(line)) {
        problems.push(
          `${at}: sets \`fault\` to something other than \`IMAGE_FAULT[reason]\`. The minters READ ` +
            'the fault rather than taking one, which is what makes "a refusal cannot exist without ' +
            'a fault" also mean "and never a fault somebody picked".'
        )
        return
      }
      minted.add(file.path)
    })
  }

  for (const minter of minters) {
    if (!files.some((file) => file.path === minter)) {
      problems.push(
        `${minter} is not in the scanned set, so this rule would report OK having examined ` +
          "nothing. It is one of the rail's two refusal minters."
      )
      continue
    }
    if (!minted.has(minter)) {
      problems.push(
        `${minter} mints no \`fault\` at all. Its refusals then carry no attribution, so the ` +
          'converter has nothing to read and `CODE_BY_IMAGE_FAULT` is indexed by whatever the ' +
          'compiler inferred.'
      )
    }
  }
  return problems
}

/** Rule 4: the converter is reached, from at least {@link SEAM_CALLER_FLOOR} call sites. */
export function checkSeamIsReached(files) {
  let sites = 0
  for (const file of files) {
    if (file.path === SEAM_MODULE) continue
    sites += [...stripComments(file.source).matchAll(/\bthrowImageRefusal\s*\(/g)].length
  }
  if (sites >= SEAM_CALLER_FLOOR) return []
  return [
    `throwImageRefusal is called from ${sites} site(s) outside ${SEAM_MODULE} and the floor is ` +
      `${SEAM_CALLER_FLOOR}. This rail has four refusal sites, the set admission, the preparer ` +
      "outcome, the prepared geometry and the body parser's per-entry bytes, so a converter " +
      'nobody calls is a rule about nothing and the sites went back to throwing by hand.',
  ]
}

/**
 * The body of a top-level `function <name>(` in `source`, brace-matched, or null.
 *
 * THE PARAMETER LIST IS PAREN-MATCHED FIRST and that is not caution, it is the defect
 * `check-ai-total-code-maps.mjs` shipped: the first `{` after a signature in this package is
 * usually the `{` of the PARAMETER TYPE, because every seam here takes one named-options object.
 * A scan that took it for the body would read a list of field declarations and find no emission in
 * a function that emits on its second line.
 */
export function bodyOf(source, name) {
  const at = source.indexOf(`function ${name}(`)
  if (at === -1) return null
  let i = source.indexOf('(', at)
  let depth = 0
  for (; i < source.length; i++) {
    if (source[i] === '(') depth += 1
    else if (source[i] === ')') {
      depth -= 1
      if (depth === 0) break
    }
  }
  const open = source.indexOf('{', i)
  if (open === -1) return null
  depth = 0
  for (let j = open; j < source.length; j++) {
    if (source[j] === '{') depth += 1
    else if (source[j] === '}') {
      depth -= 1
      if (depth === 0) return source.slice(open, j + 1)
    }
  }
  return null
}

/** Rule 5: the emission is in the converter's BODY, exactly once in the package, comments stripped. */
export function checkEmissionIsInTheConverter(files) {
  const problems = []
  const seam = files.find((file) => file.path === SEAM_MODULE)
  if (seam === undefined) {
    problems.push(
      `${SEAM_MODULE} is not in the scanned set, so this rule would report OK having examined ` +
        'nothing. It is the module M4 puts the emission inside.'
    )
    return problems
  }

  for (const file of files) {
    if (file.path === SEAM_MODULE) continue
    const hits = [...stripComments(file.source).matchAll(new RegExp(escape(EMIT), 'g'))]
    if (hits.length === 0) continue
    problems.push(
      `${file.path}: emits ${GUARD_ID} outside ${SEAM_MODULE}. M4's whole claim is ONE emission ` +
        'site: emitting from the refusal sites gives four today and a fifth the day somebody adds ' +
        'a reason, which is the shape that produced the misattribution M3 deleted.'
    )
  }

  const bare = stripComments(seam.source)
  const body = bodyOf(bare, CONVERTER)
  if (body === null) {
    problems.push(
      `${SEAM_MODULE}: no top-level \`function ${CONVERTER}(\` found, so this rule cannot say ` +
        'where the emission sits. The converter was renamed or inlined, and the rule moves with it.'
    )
    return problems
  }

  const inBody = [...body.matchAll(new RegExp(escape(EMIT), 'g'))].length
  if (inBody === 0) {
    problems.push(
      `${SEAM_MODULE}: ${CONVERTER} does not emit ${GUARD_ID}. THIS IS THE RULE'S WHOLE REASON ` +
        "FOR EXISTING: `no_silent_ai_guard.spec.ts`'s registry-contract case is " +
        '`assert.include(src, "emitAiGuardEvent(\'<id>\'")`, a raw string search with no comment ' +
        'filter over the whole FILE, so commenting the call out keeps it green and so does an emit ' +
        'anywhere else in the module. Comments are stripped here and the subject is the body.'
    )
  } else if (inBody > 1) {
    problems.push(
      `${SEAM_MODULE}: ${CONVERTER} emits ${GUARD_ID} ${inBody} times, so one refusal is counted ` +
        'more than once and the rate an operator alerts on is a multiple of the truth.'
    )
  }
  return problems
}

/**
 * Rule 6: no registered guard's own file is excused from having one.
 *
 * THE DOCUMENT'S MUTANT FOR THIS HALF IS NOT ACHIEVABLE AS WRITTEN and the substitute is stronger
 * in one direction and silent in the other, which is worth saying out loud. M4 asks for a scan that
 * reddens when "the allowlist's image sentence" is restored, and that sentence is PROSE inside the
 * extraction controller's entry, a file that legitimately stays allowlisted for the
 * `failed_preflight` relay it was really written for. No rule distinguishes a true reason from a
 * stale one; that is the same thing `check-isthmus-pillar.mjs` says about copied rows and
 * `check-record-closing-round.mjs` about a round nobody sat. So the reversal is argued on the
 * record, in the entry itself and in the registry row, and is held by a reader.
 *
 * What IS checkable is an ordering hole in the spec that excuses these files:
 * `no_silent_ai_guard.spec.ts:58` tests the allowlist BEFORE it tests the registry, so a file that
 * is both the home of a registered guard and allowlisted is skipped on the allowlist's word and its
 * emission is never required. Measured: zero overlap today over 39 guard files and 9 entries, so
 * the rule is real rather than aspirational.
 */
export function checkNoRegisteredFileIsExcused(guardFiles, allowlisted) {
  if (guardFiles.length === 0 || allowlisted.length === 0) {
    return [
      `rule 6 was handed ${guardFiles.length} guard file(s) and ${allowlisted.length} allowlist ` +
        'entry(ies), and an empty side makes the overlap trivially empty. A scan with nothing to ' +
        'scan reports what a scan that found nothing wrong reports.',
    ]
  }
  const problems = []
  const registered = new Set(guardFiles)
  for (const path of allowlisted) {
    if (!registered.has(path)) continue
    problems.push(
      `${path}: is a registered guard's own \`guardFile\` AND is in ` +
        '`AI_NO_SILENT_GUARD_ALLOWLIST`. `no_silent_ai_guard.spec.ts` tests the allowlist before ' +
        "the registry, so the file is skipped on the allowlist's word and the emission its own " +
        'registry row promises is never required of it. One or the other is wrong, and the ' +
        'allowlist is for files that genuinely cannot carry a guard.'
    )
  }
  return problems
}

/** The six rules over one corpus. Rule 6 takes its two sets from the caller. */
export function auditImageFaultSeam(files, sets = undefined) {
  return [
    ...checkOneSeamCodeDecider(files),
    ...checkOneConverter(files),
    ...checkFaultIsNeverChosen(files),
    ...checkSeamIsReached(files),
    ...checkEmissionIsInTheConverter(files),
    ...(sets === undefined
      ? []
      : checkNoRegisteredFileIsExcused(sets.guardFiles, sets.allowlisted)),
  ]
}

/**
 * The registry's `guardFile` set and the allowlist's paths, read as TEXT off their own modules.
 *
 * Read rather than imported because this is a `.mjs` guard and both are `.ts`: the alternative is
 * the transpile-and-import dance `check-ai-mutants.mjs` does for its ledger, which is worth it for
 * a file whose mechanism IS the compiler and is not worth it for two string lists. Both halves
 * refuse an empty read, which is what rule 6's own first problem is for.
 */
function registryAndAllowlistSets() {
  const read = (rel) => {
    const at = join(repoRoot, rel)
    return existsSync(at) ? readFileSync(at, 'utf8') : ''
  }
  const registry = read('packages/ai/src/guards/ai_guard_registry.ts')
  const allowlist = read('packages/ai/src/guards/no_silent_ai_guard_allowlist.ts')
  return {
    guardFiles: [...registry.matchAll(/guardFile:\s*'([^']+)'/g)].map((hit) => hit[1]),
    allowlisted: [...allowlist.matchAll(/^\s+path:\s*'([^']+)',/gm)].map((hit) => hit[1]),
  }
}

function run() {
  const files = trackedFiles(repoRoot, {
    subject: 'ai src (D11-I3, D11-I4)',
    dirs: ['packages/ai/src'],
  }).map((rel) => ({ path: rel, source: readFileSync(join(repoRoot, rel), 'utf8') }))

  const sets = registryAndAllowlistSets()
  const problems = auditImageFaultSeam(files, sets)
  if (problems.length > 0) {
    console.error(
      `check-ai-image-fault-single-seam: ${problems.length} D11-I3/D11-I4 violation(s):\n  ` +
        problems.join('\n  ')
    )
    process.exit(1)
  }
  console.log(
    `check-ai-image-fault-single-seam: OK (${files.length} file(s); ${SEAM_CODE} is decided in ` +
      `${GATE_MODULE} alone, ${SEAM_MODULE} is its one converter, every \`fault\` is read from ` +
      `\`IMAGE_FAULT\`, the converter is reached, ${GUARD_ID} is emitted inside ${CONVERTER} and ` +
      `nowhere else, and none of ${sets.guardFiles.length} guard file(s) is among the ` +
      `${sets.allowlisted.length} allowlisted one(s)).`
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

  const gate = (body) => ({ path: GATE_MODULE, source: body })
  const prepare = (body) => ({ path: PREPARE_MODULE, source: body })
  const seam = (body) => ({ path: SEAM_MODULE, source: body })
  const other = (body) => ({
    path: 'packages/ai/src/extraction/ai_extract_controller.ts',
    source: body,
  })
  const second = (body) => ({ path: 'packages/ai/src/chat/ai_chat_controller.ts', source: body })

  const goodGate = gate(
    "export const CODE_BY_IMAGE_FAULT = {\n  host_seam: 'image_prepare_failed',\n}\n" +
      '  return { ok: false, reason, detail, fault: IMAGE_FAULT[reason] }\n'
  )
  const goodPrepare = prepare(
    '  return { ok: false, reason, detail, fault: IMAGE_FAULT[reason] }\n'
  )
  // THE CONVERTER FIXTURE CARRIES ITS REAL NAMED-OPTIONS SIGNATURE, which rule 5 needs and which
  // the other rules are indifferent to: the parameter type's `{` is what a naive body scan takes
  // for the body, and a fixture spelled `function f(x) {` would be a fixture unlike its subject in
  // the one respect the subject is hard. That is the defect `check-ai-total-code-maps.mjs` shipped.
  const converter = (body) =>
    seam(
      `export function ${CONVERTER}(options: {\n` +
        '  readonly refusal: AIImageRefusal\n' +
        '  readonly tenantId: string\n' +
        '}): never {\n' +
        body +
        '}\n'
    )
  const goodSeam = converter(
    `  ${EMIT}, { tenantId, metadata: { fault: refusal.fault } })\n` +
      '  throw new AIException(CODE_BY_IMAGE_FAULT[refusal.fault], detail)\n'
  )
  // Three sites in ONE module, which is the shape the real tree has and the shape the first
  // version of rule 4 was red on.
  const goodCallers = [
    other(
      '  if (!set.ok) throwImageRefusal(set)\n' +
        '  if (!prepared.ok) throwImageRefusal(prepared)\n' +
        '  if (!geometry.ok) throwImageRefusal(geometry)\n'
    ),
  ]
  const clean = () => [goodGate, goodPrepare, goodSeam, ...goodCallers]

  check('the clean corpus passes', auditImageFaultSeam(clean()).length === 0)

  // Rule 1.
  check(
    'A HAND-CODED SEAM THROW FAILS, which is the mutant the document names',
    checkOneSeamCodeDecider([
      ...clean(),
      other("  throw new AIException('image_prepare_failed', prepared.detail)\n"),
    ]).some((p) => p.includes('ai_extract_controller.ts'))
  )
  check(
    'the code DECLARATION is excluded by name, since naming a code is not deciding a refusal is one',
    checkOneSeamCodeDecider([
      ...clean(),
      { path: CODE_DECLARATION_MODULE, source: '  image_prepare_failed: 503,\n' },
    ]).length === 0
  )
  check(
    'BOTH DIRECTIONS: a gate that stops answering the host seam fails',
    checkOneSeamCodeDecider([
      gate('  return { ok: false, reason, detail, fault: IMAGE_FAULT[reason] }\n'),
      goodPrepare,
      goodSeam,
    ]).some((p) => p.includes('nowhere'))
  )
  check(
    'the literal in a COMMENT is not a decision',
    checkOneSeamCodeDecider([
      ...clean(),
      other("  // which is 'image_prepare_failed' (503, retryable)\n"),
    ]).length === 0
  )
  check(
    "the literal in a DOCBLOCK is not a decision either, which this rail's own docblocks need",
    checkOneSeamCodeDecider([
      ...clean(),
      other("/**\n * `'image_prepare_failed'` is a 503.\n */\n"),
    ]).length === 0
  )
  check(
    'ANTI-INERT: the gate missing from the set fails rather than passing over nothing',
    checkOneSeamCodeDecider([goodPrepare, goodSeam]).some((p) => p.includes('examined nothing'))
  )

  // Rule 2.
  check(
    'A SECOND READER OF THE FAULT-TO-CODE MAP FAILS, which is a second converter',
    checkOneConverter([...clean(), second('  CODE_BY_IMAGE_FAULT[refusal.fault]\n')]).some((p) =>
      p.includes('ai_chat_controller.ts')
    )
  )
  check(
    'BOTH DIRECTIONS: a converter that stops reading the map fails',
    checkOneConverter([
      goodGate,
      goodPrepare,
      seam("  throw new AIException('invalid_request', detail)\n"),
    ]).some((p) => p.includes('does not read'))
  )
  check(
    'ANTI-INERT: the converter missing from the set fails',
    checkOneConverter([goodGate, goodPrepare]).some((p) => p.includes('examined nothing'))
  )
  check(
    'a mention of the map in a comment is not a read',
    checkOneConverter([...clean(), second('  // CODE_BY_IMAGE_FAULT answers this\n')]).length === 0
  )

  // Rule 3.
  check(
    'A FAULT LITERAL OUTSIDE THE MINTERS FAILS',
    checkFaultIsNeverChosen([...clean(), second("  emit({ fault: 'caller' })\n")]).some((p) =>
      p.includes('outside the two minters')
    )
  )
  check(
    'FORWARDING THE REFUSAL’S OWN FAULT IS NOT CHOOSING, which is M4’s emission',
    checkFaultIsNeverChosen([
      ...clean(),
      second('  emitAiGuardEvent(id, { metadata: { fault: refusal.fault } })\n'),
    ]).length === 0
  )
  check(
    'and a literal BESIDE a forwarded one on the same line is still caught, which is the ORDER',
    checkFaultIsNeverChosen([
      ...clean(),
      second("  emit({ fault: refusal.fault }, { fault: 'caller' })\n"),
    ]).some((p) => p.includes('ai_chat_controller.ts:1'))
  )
  check(
    'A FAULT LITERAL INSIDE A MINTER FAILS TOO, which is the half an exemption would have lost',
    checkFaultIsNeverChosen([
      gate(
        "export const CODE_BY_IMAGE_FAULT = { host_seam: 'image_prepare_failed' }\n" +
          "  return { ok: false, reason, detail, fault: 'caller' }\n"
      ),
      goodPrepare,
      goodSeam,
    ]).some((p) => p.includes('other than'))
  )
  check(
    'a DECLARATION of the field is not a construction',
    checkFaultIsNeverChosen([
      ...clean(),
      second('export interface AIImageRefusal {\n  readonly fault: ImageFault\n}\n'),
    ]).length === 0
  )
  check(
    'an OPTIONAL declaration is not a construction either',
    checkFaultIsNeverChosen([...clean(), second('  fault?: ImageFault\n')]).length === 0
  )
  check(
    'BOTH DIRECTIONS: a minter that stops stamping a fault fails',
    checkFaultIsNeverChosen([
      goodGate,
      prepare('  return { ok: false, reason, detail }\n'),
      goodSeam,
    ]).some((p) => p.includes('mints no'))
  )
  check(
    'ANTI-INERT: a minter missing from the set fails rather than passing over nothing',
    checkFaultIsNeverChosen([goodGate, goodSeam]).some((p) => p.includes('examined nothing'))
  )
  check(
    'the stripper keeps line numbers, so a real stamp beside a commented one is still located',
    checkFaultIsNeverChosen([
      goodGate,
      goodPrepare,
      goodSeam,
      second("// fault: 'caller'\n\n  pass({ fault: 'host_seam' })\n"),
    ]).some((p) => p.includes('ai_chat_controller.ts:3'))
  )

  // THE PROSE HALF, and both of these are verbatim what the first run over the real tree found.
  // `fault` is an English word, and a sentence that puts a colon after it is not a property.
  check(
    "PROSE IN A TEMPLATE LITERAL IS NOT A PROPERTY: validate_config.ts's first finding",
    checkFaultIsNeverChosen([
      ...clean(),
      {
        path: 'packages/ai/src/config/validate_config.ts',
        source:
          '    fail(\n      `is the defect this relation exists for. Not a host\\u0027s ' +
          'fault: the two are written in`\n    )\n',
      },
    ]).length === 0
  )
  check(
    "PROSE IN A TEMPLATE LITERAL IS NOT A PROPERTY: the circuit check's second finding",
    checkFaultIsNeverChosen([
      ...clean(),
      {
        path: 'packages/ai/src/diagnostics/ai_provider_circuit_check.ts',
        source:
          "          message:\n            'That is the safe direction, not a ' +\n" +
          "            'fault: set reroute to true if you meant it.',\n",
      },
    ]).length === 0
  )
  check(
    'BOTH DIRECTIONS under the blanking: a real stamp beside a quoted one is still found',
    checkFaultIsNeverChosen([
      ...clean(),
      second("const hint = 'not a fault: just prose'\nemit({ fault: 'caller' })\n"),
    ]).some((p) => p.includes('ai_chat_controller.ts:2'))
  )

  // Rule 4.
  check(
    'LOSING A SITE BELOW THE FLOOR FAILS, so the sites cannot go back to throwing by hand',
    checkSeamIsReached([
      goodGate,
      goodPrepare,
      goodSeam,
      other('  if (!set.ok) throwImageRefusal(set)\n  throwImageRefusal(prepared)\n'),
    ]).some((p) => p.includes('2 site(s)'))
  )
  check(
    'a converter nobody calls at all fails',
    checkSeamIsReached([goodGate, goodPrepare, goodSeam]).some((p) => p.includes('0 site(s)'))
  )
  check(
    'SITES AND NOT MODULES: three calls in one module satisfy the floor',
    checkSeamIsReached(clean()).length === 0
  )
  check(
    'sites SPREAD over two modules satisfy it too, which is what the chat rail would look like',
    checkSeamIsReached([
      goodGate,
      goodPrepare,
      goodSeam,
      other('  throwImageRefusal(set)\n  throwImageRefusal(prepared)\n'),
      second('  throwImageRefusal(admission)\n'),
    ]).length === 0
  )
  check(
    'a call named only in a comment does not count as a site',
    checkSeamIsReached([
      goodGate,
      goodPrepare,
      goodSeam,
      other('  throwImageRefusal(set)\n  throwImageRefusal(prepared)\n'),
      second('  // throwImageRefusal(admission) would go here\n'),
    ]).some((p) => p.includes('2 site(s)'))
  )

  // Rule 5.
  check(
    'the clean converter passes rule 5',
    checkEmissionIsInTheConverter([goodSeam, goodGate]).length === 0
  )
  check(
    'THE COMMENTED-OUT EMIT FAILS, which is the mutant M4 names and the hole it exists for',
    checkEmissionIsInTheConverter([
      converter(
        `  // ${EMIT}, { tenantId })\n` +
          '  throw new AIException(CODE_BY_IMAGE_FAULT[refusal.fault], detail)\n'
      ),
      goodGate,
    ]).some((p) => p.includes('does not emit'))
  )
  check(
    'AN EMIT INSIDE THE MODULE BUT OUTSIDE THE CONVERTER FAILS, which is the file-level hole',
    checkEmissionIsInTheConverter([
      seam(
        `function warmUp() {\n  ${EMIT}, {})\n}\n` +
          `export function ${CONVERTER}(options: {\n  readonly tenantId: string\n}): never {\n` +
          '  throw new AIException(CODE_BY_IMAGE_FAULT[refusal.fault], detail)\n}\n'
      ),
      goodGate,
    ]).some((p) => p.includes('does not emit'))
  )
  check(
    'THE PARAMETER TYPE IS NOT THE BODY, which is the defect a sibling guard shipped',
    bodyOf(
      `export function ${CONVERTER}(options: {\n  readonly tenantId: string\n}): never {\n` +
        '  THE_BODY\n}\n',
      CONVERTER
    )?.includes('THE_BODY') === true
  )
  check(
    'a second emit of the same id in the converter fails, since one refusal is counted once',
    checkEmissionIsInTheConverter([converter(`  ${EMIT}, {})\n  ${EMIT}, {})\n`), goodGate]).some(
      (p) => p.includes('2 times')
    )
  )
  check(
    'AN EMIT IN ANOTHER MODULE FAILS, since M4’s whole claim is one site',
    checkEmissionIsInTheConverter([goodSeam, goodGate, other(`  ${EMIT}, { tenantId })\n`)]).some(
      (p) => p.includes('ai_extract_controller.ts')
    )
  )
  check(
    'a mention of the id in another module’s comment is not an emission',
    checkEmissionIsInTheConverter([
      goodSeam,
      goodGate,
      other(`  // ${EMIT}, { tenantId }) moved to the seam\n`),
    ]).length === 0
  )
  check(
    'ANTI-INERT: the converter missing from the set fails rather than passing over nothing',
    checkEmissionIsInTheConverter([goodGate]).some((p) => p.includes('examined nothing'))
  )
  check(
    'a renamed or inlined converter fails rather than passing silently',
    checkEmissionIsInTheConverter([
      seam(`export function answerImageRefusal(o: { x: 1 }): never {\n  ${EMIT}, {})\n}\n`),
      goodGate,
    ]).some((p) => p.includes('no top-level'))
  )

  // Rule 6.
  const guardFiles = ['src/extraction/image_refusal.ts', 'src/tools/tool_gate.ts']
  const allowed = ['src/extraction/walk_depth.ts', 'src/audit/audit_query.ts']
  check(
    'disjoint sets pass rule 6',
    checkNoRegisteredFileIsExcused(guardFiles, allowed).length === 0
  )
  check(
    'A REGISTERED GUARD FILE IN THE ALLOWLIST FAILS, which is the ordering hole in the spec',
    checkNoRegisteredFileIsExcused(guardFiles, [
      ...allowed,
      'src/extraction/image_refusal.ts',
    ]).some((p) => p.includes('image_refusal.ts'))
  )
  check(
    'ANTI-INERT: an empty guard-file set fails rather than finding an empty overlap',
    checkNoRegisteredFileIsExcused([], allowed).some((p) => p.includes('0 guard file(s)'))
  )
  check(
    'ANTI-INERT: an empty allowlist fails for the same reason',
    checkNoRegisteredFileIsExcused(guardFiles, []).some((p) => p.includes('0 allowlist entry(ies)'))
  )

  console.log(`check-ai-image-fault-single-seam self-test: ${pass}/${pass + fail} cases passed`)
  if (fail > 0) process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--self-test')) selfTest()
  else run()
}
