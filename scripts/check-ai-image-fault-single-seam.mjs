#!/usr/bin/env node
// check-ai-image-fault-single-seam: fault is a property of the refusal, and one seam converts it.
//
// M3 (D11-I3) of `design/ai-rebuild/16-images.md`: "The image rail's refusal codes are a closed set,
// and fault is a property of the refusal value rather than a decision at the throw site."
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
//      prepared geometry and the body parser's per-entry bytes. The floor is two callers outside the
//      converter's own module, so losing three of the four is still red.
//
// WHAT THIS CANNOT DO. Rule 1 reads one literal, and `'invalid_request'` cannot be counted at all,
// that spelling being used legitimately throughout the extraction controller, which M3 states in
// those words. So the caller half of the attribution rests on the refactor plus
// `behavior_image_fault_attribution.spec.ts`, which drives every refusal path through the controller
// against a table keyed on the closed code array. And rule 3 reads text: a fault spelled through a
// variable escapes it, which buys an author a line that reads as a lie in any diff.
//
// Pure auditors exported for the self-test and the mutant corpus.

import { readFileSync } from 'node:fs'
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
      if (!minters.has(file.path)) {
        problems.push(
          `${at}: constructs a \`fault\` outside the two minters. A refusal's attribution comes ` +
            "out of `IMAGE_FAULT` at the vocabulary's owner; a site that writes its own is the " +
            'throw-site decision M3 exists to remove, wearing the field that says it is not.'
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

/** The four rules over one corpus. */
export function auditImageFaultSeam(files) {
  return [
    ...checkOneSeamCodeDecider(files),
    ...checkOneConverter(files),
    ...checkFaultIsNeverChosen(files),
    ...checkSeamIsReached(files),
  ]
}

function run() {
  const files = trackedFiles(repoRoot, {
    subject: 'ai src (D11-I3)',
    dirs: ['packages/ai/src'],
  }).map((rel) => ({ path: rel, source: readFileSync(join(repoRoot, rel), 'utf8') }))

  const problems = auditImageFaultSeam(files)
  if (problems.length > 0) {
    console.error(
      `check-ai-image-fault-single-seam: ${problems.length} D11-I3 violation(s):\n  ` +
        problems.join('\n  ')
    )
    process.exit(1)
  }
  console.log(
    `check-ai-image-fault-single-seam: OK (${files.length} file(s); ${SEAM_CODE} is decided in ` +
      `${GATE_MODULE} alone, ${SEAM_MODULE} is its one converter, every \`fault\` is read from ` +
      '`IMAGE_FAULT`, and the converter is reached).'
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
  const goodSeam = seam('  throw new AIException(CODE_BY_IMAGE_FAULT[refusal.fault], detail)\n')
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

  console.log(`check-ai-image-fault-single-seam self-test: ${pass}/${pass + fail} cases passed`)
  if (fail > 0) process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--self-test')) selfTest()
  else run()
}
