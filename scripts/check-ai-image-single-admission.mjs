#!/usr/bin/env node
// check-ai-image-single-admission: an admitted image part has one mint, and no cast forges one.
//
// M1 (D11-I1) of `design/ai-rebuild/16-images.md`: "An image becomes a message part, a provider
// payload or a price only as a value the admission minted."
//
// WHAT THE COMPILER ALREADY DOES, so this guard does not claim it. `AdmittedImagePart` and
// `AdmittedImageGeometry` brand their members with a `unique symbol` that `image_gate.ts` declares
// and does not export, so no other module can write the key down and `parts.push({ kind: 'image',
// ... })` has no spelling at all. `AiMessageOptions.parts` takes `AITextPart | AdmittedImagePart`,
// so `aiMessage({ role: 'user', parts })` with an unbranded image part is a second error one line
// later. `CostEstimateInput.images` and `CostGateInput.images` take the geometry half, so an
// unadmitted picture cannot be priced either. None of that needs a scan.
//
// WHAT NO TYPE REACHES is the one route back, and it is the same hole every brand in this
// repository has: a CAST. `declare const` gives the symbol no runtime value, so the mint is an
// `as` and the only thing separating the mint from a forgery is which file it sits in. That is the
// whole of this file, plus the two halves of the mechanism a scan can see at all.
//
// FOUR RULES.
//
//   1. THE CAST LIVES IN ONE FILE. `as AdmittedImagePart` and `as AdmittedImageGeometry` appear
//      only in `packages/ai/src/images/image_gate.ts`, and appear there, held both ways: a mint
//      that stops asserting means the brand is unreachable and every part in the package is
//      whatever the compiler inferred. `as unknown as` is caught by the same rule, because the
//      forbidden text is the tail.
//   2. AND SO DOES THE PREDICATE, WITH ONE NAMED EXEMPTION. A type predicate `x is
//      AdmittedImagePart` is an unchecked claim exactly like a cast, so a rule that held only the
//      `as` form would be satisfied by writing a one-line narrowing instead. The exemption is
//      `runtime/content_parts.ts`, whose `isAdmittedImagePart` carries the soundness argument
//      beside it: `AIMessage.parts` is the PROVIDER contract and stays wide, so the narrowing is
//      sound exactly while `aiMessage()` is the sole minter of a parts-bearing message.
//   3. NO ARRAY LITERAL IN THE `sofar` POSITION. `sofar` is what the request already admitted, so
//      `sofar: []` every iteration defeats both running totals while every type still checks.
//      M1's own honesty bound says an aliased `const none: AdmittedImagePart[] = []` defeats this,
//      and that the branded tally which would close it is more ceremony than a four-line loop
//      earns. So this is an honest weak mechanism, in those words.
//   4. ANTI-INERT, TWO WAYS. `admitPreparedPart` is reached from outside its own module, because a
//      sole constructor nobody calls is a rule about nothing; and rule 2's exemption DEPENDS on
//      another guard, so this asserts that `check-ai-invariant-14.mjs` still carries its
//      constructor rule. If invariant 14 is ever weakened, the exemption becomes a claim about
//      nothing, and this is what makes that a red run rather than a silent one.
//
// WHAT THIS CANNOT DO, said rather than implied. Its subject is `packages/ai/src` and NOT the
// tests, which is the same scoping `check-ai-answer-minted.mjs` takes and for the same reason:
// `tests/helpers/admitted_image.ts` holds the one stand-in cast a spec needs, named for what it is,
// because some cost cases have to hand the estimator a geometry the admission REFUSES by design.
// And a brand forces a shape, never a behaviour: none of this forces the ceilings to be sensible
// numbers, which is why M4's counter ships a release ahead.
//
// Pure auditors exported for the self-test and the mutant corpus.

import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { trackedFiles } from './lib/tracked-files.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** The module that owns the brand, the bounds and the one mint. */
export const MINT_MODULE = 'packages/ai/src/images/image_gate.ts'

/** The sole constructor. */
export const CONSTRUCTOR = 'admitPreparedPart'

/** The one module whose narrowing predicate is exempt from rule 2, with its argument beside it. */
export const PREDICATE_MODULE = 'packages/ai/src/runtime/content_parts.ts'

/** The guard this one's exemption rests on, and the rule it has to still carry. */
export const DEPENDED_GUARD = 'scripts/check-ai-invariant-14.mjs'

/** The brands. Both halves, because the geometry one is what reaches the price. */
export const BRANDS = ['AdmittedImagePart', 'AdmittedImageGeometry']

/** M2's shared comparator. One implementation, two callers. */
export const COMPARATOR = 'compareDeclaredGeometry'

/** The only modules that may read a header. A third is a third place the comparison re-derives. */
export const HEADER_READERS = [MINT_MODULE, 'packages/ai/src/images/image_prepare.ts']

/**
 * The caller the comparator must keep: the production refusal.
 *
 * ## IT WAS TWO AND K1 SUPERSEDED THE SECOND, which is why this list shrank rather than widened
 *
 * M2's defect was TWO IMPLEMENTATIONS of the declared-versus-measured comparison, one in
 * `checkPreparedShape` and one missing from `admitReturnedImage`, with the complete one being the
 * one production never ran. M2's repair extracted the comparator and had both call it, and this
 * row held that pair. `12-conformance-and-guards.md`'s K1 (D12-I1) deletes `checkPreparedShape`
 * outright: the harness has no implementation of image admission at all now, it calls
 * `prepareImage`, and `prepareImage` calls the comparator. So the duplication M2 was closing is
 * gone rather than relocated, and the comparator having one caller is the END STATE and not the
 * regression this row was watching for.
 *
 * What was lost is the half that said the HARNESS reaches it, and that half moved rather than
 * disappearing: `check-ai-conformance-mints-problems.mjs` rule 1 derives its seam set from the
 * `*_CONTRACT_VERSION` exports and requires `conformance.ts` to IMPORT `prepareImage` by name, so
 * a harness that stops reaching production is red there. Each guard holds one property, which is
 * the arrangement this bundle asks for: two guards holding one property is the redundant device it
 * punishes, and watched, both fire on the plant that removes the import.
 */
export const COMPARATOR_CALLERS = ['packages/ai/src/images/image_prepare.ts']

/**
 * Strip comments AND string contents.
 *
 * Both, for the reason `check-ai-no-count-cast.mjs` measured: this guard's own subjects are words
 * its header writes out, and the mutant corpus writes a defect out as TEXT, so a quoted
 * `as AdmittedImagePart` is not a cast anywhere. Quotes are blanked rather than deleted so every
 * line number survives.
 */
export function stripCommentsAndStrings(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, '')
    .replace(/'(?:[^'\\\n]|\\.)*'/g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/"(?:[^"\\\n]|\\.)*"/g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/`(?:[^`\\]|\\.)*`/g, (hit) => hit.replace(/[^\n]/g, ' '))
}

/**
 * Rule 1: the cast appears EXACTLY ONCE in all of `packages/ai/src`, and that once is in the mint.
 *
 * ONCE AND NOT ONCE-PER-FILE, which is the half a file-level rule loses. M1's mutant list asks for
 * a scan that reddens when a second minter is added INSIDE `image_gate.ts`, and a rule that
 * exempted the mint module wholesale would be green over it: `brandGeometry()` sitting beside
 * `admitPreparedPart`, asserting the brand onto whatever it is handed, is a sole constructor that
 * is no longer sole and no type can tell. So the count is over the whole subject.
 */
export function checkCastIsSoleSited(files) {
  const problems = []
  const mint = files.find((file) => file.path === MINT_MODULE)
  if (mint === undefined) {
    problems.push(
      `${MINT_MODULE} is not in the scanned set, so this rule would report OK having examined ` +
        'nothing. It is the module that owns the brand and the one assertion.'
    )
    return problems
  }

  let total = 0
  for (const file of files) {
    const bare = stripCommentsAndStrings(file.source)
    let here = 0
    for (const brand of BRANDS) {
      here += [...bare.matchAll(new RegExp(`as\\s+${brand}\\b`, 'g'))].length
    }
    total += here
    if (here === 0) continue
    if (file.path !== MINT_MODULE) {
      problems.push(
        `${file.path}: asserts the brand ${here} time(s), and the one sanctioned assertion site ` +
          `is ${MINT_MODULE}. An image that passed no bound, wearing the type that says it did, ` +
          'is the one route back into the defect M1 closes: there was a resolution FLOOR and no ' +
          'ceiling in either direction, so a header declaring a billion by a billion was admitted ' +
          'and nothing objected.'
      )
      continue
    }
    if (here > 1) {
      problems.push(
        `${MINT_MODULE}: asserts the brand ${here} times, and a sole constructor that asserts ` +
          'twice is not sole. A second mint beside the admission hands out the type without the ' +
          'seven clauses behind it, which is the whole mechanism gone with every type still green.'
      )
    }
  }

  if (total === 0) {
    problems.push(
      `nothing in ${MINT_MODULE} asserts the brand. Either it is no longer minted here, in which ` +
        'case it is unreachable and every image part in the package is whatever the compiler ' +
        'inferred, or the mint moved and this rule moves with it. A rule that only forbids goes ' +
        'green the moment its subject leaves.'
    )
  }
  return problems
}

/** Rule 2: the narrowing predicate has one home, which is the named exemption. */
export function checkPredicateIsExempted(files) {
  const problems = []
  const narrowers = []
  let sawExemption = false

  for (const file of files) {
    if (file.path === MINT_MODULE) continue
    if (file.path === PREDICATE_MODULE) sawExemption = true
    const bare = stripCommentsAndStrings(file.source)
    for (const brand of BRANDS) {
      if (new RegExp(`\\bis\\s+${brand}\\b`).test(bare)) narrowers.push(file.path)
    }
  }

  if (!sawExemption) {
    problems.push(
      `${PREDICATE_MODULE} is not in the scanned set, so this rule would report OK having ` +
        'examined nothing. It is the one module whose narrowing is exempt, and the exemption is ' +
        'what makes `requestImageParts` typecheck at all.'
    )
    return problems
  }

  for (const path of narrowers) {
    if (path === PREDICATE_MODULE) continue
    problems.push(
      `${path}: narrows to an admitted image with a type predicate, and the one exempt narrowing ` +
        `is in ${PREDICATE_MODULE}. A predicate is an unchecked claim exactly like a cast, so a ` +
        'rule holding only the `as` form would be satisfied by a one-line narrowing, which is the ' +
        'same forgery spelled differently.'
    )
  }
  if (!narrowers.includes(PREDICATE_MODULE)) {
    problems.push(
      `${PREDICATE_MODULE} carries no narrowing to an admitted part. Either \`messageImageParts\` ` +
        'stopped answering branded parts, in which case the cost gate is being handed something ' +
        'it cannot take, or the narrowing moved and the exemption moves with it.'
    )
  }
  return problems
}

/** Rule 3: nothing passes an array literal where the request's accumulator belongs. */
export function checkAccumulatorIsNotReset(files) {
  const problems = []
  for (const file of files) {
    const lines = stripCommentsAndStrings(file.source).split('\n')
    lines.forEach((line, index) => {
      if (!/\bsofar\s*:\s*\[\s*\]/.test(line)) return
      problems.push(
        `${file.path}:${index + 1}: passes an array literal as \`sofar\`. That is the request's ` +
          'own accumulator, so a fresh one on each iteration defeats BOTH running totals while ' +
          'every type still checks: the byte total goes back to being per-image and the pixel ' +
          'total never forms at all. M1 states the residue in its own words, that an aliased ' +
          '`const none: AdmittedImagePart[] = []` defeats this rule, which makes it an honest ' +
          'weak mechanism rather than a closure.'
      )
    })
  }
  return problems
}

/** Rule 4: the constructor is reached, and the guard this one leans on still exists. */
export function checkMechanismIsReached(files, dependedSource) {
  const problems = []
  const callers = files.filter(
    (file) =>
      file.path !== MINT_MODULE &&
      new RegExp(`\\b${CONSTRUCTOR}\\s*\\(`).test(stripCommentsAndStrings(file.source))
  )
  if (callers.length === 0) {
    problems.push(
      `${CONSTRUCTOR} is called from nowhere outside ${MINT_MODULE}. A sole constructor nobody ` +
        'calls is a rule about a shape nothing produces, which is the inert half of every scan ' +
        'in this bundle.'
    )
  }

  // THE HALF THAT MAKES THIS GUARD DEPEND ON ANOTHER GUARD, which M1 asks for in those words.
  if (dependedSource === null || dependedSource.length === 0) {
    problems.push(
      `${DEPENDED_GUARD} could not be read, so rule 2's exemption rests on a guard this run ` +
        'cannot see. The exemption is sound only while `aiMessage()` is the sole minter of a ' +
        'parts-bearing message, and that is the rule that file carries.'
    )
    return problems
  }
  if (!/auditContentProjection/.test(dependedSource) || !/PARTS_CONSTRUCT/.test(dependedSource)) {
    problems.push(
      `${DEPENDED_GUARD} no longer carries its constructor rule (\`auditContentProjection\` over ` +
        "`PARTS_CONSTRUCT`), so rule 2's exemption has become a claim about nothing: an object " +
        'literal could set `parts` outside `content_parts.ts`, an unbranded image part could ' +
        'reach a provider, and the narrowing would still typecheck.'
    )
  }
  return problems
}

/**
 * Rule 5: the header reader has two callers and the comparator has one implementation.
 *
 * M2 (D11-I2), folded in here rather than given its own file, and the subject is the same one:
 * M1's title says an image becomes a payload or a price only as a value the admission minted, and
 * M2's is that the admission has ONE implementation of the declared-versus-measured comparison.
 * The defect was a second one: `checkPreparedShape` in `testing/conformance.ts` compared declared
 * against measured, `admitReturnedImage` reproduced four of its five checks and dropped precisely
 * that one, and the complete implementation was the one production never ran.
 *
 * `readImageDimensions` is the subject because the comparison is what a caller writes AROUND it. A
 * third module reading a header is a third place the comparison can be re-derived, which is the
 * drift that produced the defect. When this landed the rule reported exactly the one call pair
 * that had to move, `conformance.ts`'s import and its call.
 *
 * The second direction is that `compareDeclaredGeometry` must be reached by the production
 * refusal, because a comparator production stops calling is a mis-declaring preparer silently
 * admitted. It used to require the HARNESS to reach it too, and K1 (D12-I1) superseded that half:
 * see {@link COMPARATOR_CALLERS} for what moved and where it went.
 */
export function checkOneComparator(files) {
  const problems = []
  const readers = []
  const comparators = []

  for (const file of files) {
    const bare = stripCommentsAndStrings(file.source)
    if (/\breadImageDimensions\s*\(/.test(bare)) readers.push(file.path)
    if (new RegExp(`\\b${COMPARATOR}\\s*\\(`).test(bare)) comparators.push(file.path)
  }

  for (const path of readers) {
    if (HEADER_READERS.includes(path)) continue
    problems.push(
      `${path}: calls \`readImageDimensions\`, and the only two modules that may are ` +
        `${HEADER_READERS.join(' and ')}. A third module reading a header is a third place the ` +
        'declared-versus-measured comparison can be re-derived, which is the drift that produced ' +
        'the defect: two implementations of image admission existed and the complete one was the ' +
        'one production never ran.'
    )
  }
  for (const path of HEADER_READERS) {
    if (!files.some((file) => file.path === path)) {
      problems.push(
        `${path} is not in the scanned set, so this rule would report OK having examined nothing. ` +
          'It is one of the two modules allowed to read a header.'
      )
    }
  }

  for (const path of COMPARATOR_CALLERS) {
    if (!files.some((file) => file.path === path)) continue
    if (comparators.includes(path)) continue
    problems.push(
      `${path} does not call \`${COMPARATOR}\`. That is the production refusal, so a declared ` +
        'geometry that contradicts its own bytes stops being refused and the request is priced on ' +
        'a number nothing checked. The harness reaching the comparator is held one guard over, by ' +
        "check-ai-conformance-mints-problems.mjs rule 1's derived import of `prepareImage`."
    )
  }
  return problems
}

/** The five rules over one corpus. `depended` is the source of the guard rule 4 asserts. */
export function auditSingleAdmission(files, depended = null) {
  return [
    ...checkCastIsSoleSited(files),
    ...checkPredicateIsExempted(files),
    ...checkAccumulatorIsNotReset(files),
    ...checkMechanismIsReached(files, depended),
    ...checkOneComparator(files),
  ]
}

function run() {
  const files = trackedFiles(repoRoot, {
    subject: 'ai src (D11-I1)',
    dirs: ['packages/ai/src'],
  }).map((rel) => ({ path: rel, source: readFileSync(join(repoRoot, rel), 'utf8') }))

  const depended = readFileSync(join(repoRoot, DEPENDED_GUARD), 'utf8')
  const problems = auditSingleAdmission(files, depended)
  if (problems.length > 0) {
    console.error(
      `check-ai-image-single-admission: ${problems.length} D11-I1/D11-I2 violation(s):\n  ` +
        problems.join('\n  ')
    )
    process.exit(1)
  }
  console.log(
    `check-ai-image-single-admission: OK (${files.length} file(s); the brand is cast only in ` +
      `${MINT_MODULE}, narrowed only in ${PREDICATE_MODULE}, no \`sofar\` is reset by a literal, ` +
      `${CONSTRUCTOR} is reached, ${DEPENDED_GUARD} still holds the rule this one leans on, and ` +
      `${COMPARATOR} has ${HEADER_READERS.length} header reader(s) and its production caller).`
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

  const mint = (body) => ({ path: MINT_MODULE, source: body })
  const predicate = (body) => ({ path: PREDICATE_MODULE, source: body })
  const other = (body) => ({
    path: 'packages/ai/src/extraction/ai_extract_controller.ts',
    source: body,
  })
  const second = (body) => ({ path: 'packages/ai/src/chat/ai_chat_controller.ts', source: body })

  const goodMint = mint('  return { ok: true, part: image as AdmittedImagePart }\n')
  const goodPredicate = predicate(
    'function isAdmittedImagePart(part: AIContentPart): part is AdmittedImagePart {\n' +
      "  return part.kind === 'image'\n}\n"
  )
  const goodCaller = other(
    '      const admitted = admitPreparedPart({ image, settings, sofar: parts })\n'
  )
  const depended = 'export function auditContentProjection(files) {}\nconst PARTS_CONSTRUCT = /x/\n'
  // The clean corpus carries rule 5's subjects too, since `auditSingleAdmission` runs all five:
  // the mint reads a header, and both declared callers reach the comparator.
  const goodReader = {
    path: HEADER_READERS[1],
    source: '  compareDeclaredGeometry({ bytes, declared, signatures })\n',
  }
  const goodHarness = {
    path: COMPARATOR_CALLERS[1],
    source: '  compareDeclaredGeometry({ bytes, declared, signatures })\n',
  }
  const clean = () => [goodMint, goodPredicate, goodCaller, goodReader, goodHarness]

  check('the clean corpus passes', auditSingleAdmission(clean(), depended).length === 0)

  // Rule 1.
  check(
    'A CAST OUTSIDE THE MINT FAILS, which is the one route back',
    checkCastIsSoleSited([...clean(), second('  const p = raw as AdmittedImagePart\n')]).some((p) =>
      p.includes('ai_chat_controller.ts')
    )
  )
  check(
    'THE GEOMETRY HALF IS HELD TOO, because that is what reaches the price',
    checkCastIsSoleSited([...clean(), second('  const g = raw as AdmittedImageGeometry\n')]).some(
      (p) => p.includes('ai_chat_controller.ts')
    )
  )
  check(
    '`as unknown as` is the same forgery and is caught by the same tail',
    checkCastIsSoleSited([
      ...clean(),
      second('  const p = raw as unknown as AdmittedImagePart\n'),
    ]).some((p) => p.includes('ai_chat_controller.ts'))
  )
  check(
    'BOTH DIRECTIONS: a mint that stops asserting fails',
    checkCastIsSoleSited([
      mint('  return { ok: true, part: image }\n'),
      goodPredicate,
      goodCaller,
    ]).some((p) => p.includes('nothing in'))
  )
  check(
    'A SECOND MINTER INSIDE THE MINT MODULE FAILS, which a file-level rule would have missed',
    checkCastIsSoleSited([
      mint(
        '  return { ok: true, part: image as AdmittedImagePart }\n' +
          'export function brandGeometry(g) {\n  return g as AdmittedImageGeometry\n}\n'
      ),
      goodPredicate,
      goodCaller,
    ]).some((p) => p.includes('asserts the brand 2 times'))
  )
  check(
    'ANTI-INERT: the mint missing from the set fails rather than passing over nothing',
    checkCastIsSoleSited([goodPredicate, goodCaller]).some((p) => p.includes('examined nothing'))
  )
  check(
    'a cast inside a COMMENT is not a cast',
    checkCastIsSoleSited([...clean(), second('  // raw as AdmittedImagePart\n')]).length === 0
  )
  check(
    'a cast inside a STRING is not a cast, which the mutant corpus needs',
    checkCastIsSoleSited([
      ...clean(),
      {
        path: 'packages/ai/src/chat/ai_chat_controller.ts',
        source: "const row = 'part: image as AdmittedImagePart'\n",
      },
    ]).length === 0
  )

  // Rule 2.
  check(
    'A PREDICATE OUTSIDE THE EXEMPTION FAILS, since a narrowing is a cast spelled differently',
    checkPredicateIsExempted([
      ...clean(),
      second('function narrow(p: AIContentPart): p is AdmittedImagePart {\n  return true\n}\n'),
    ]).some((p) => p.includes('ai_chat_controller.ts'))
  )
  check(
    'BOTH DIRECTIONS: the exemption losing its narrowing fails',
    checkPredicateIsExempted([goodMint, predicate('export const x = 1\n'), goodCaller]).some((p) =>
      p.includes('carries no narrowing')
    )
  )
  check(
    'ANTI-INERT: the exempt module missing from the set fails',
    checkPredicateIsExempted([goodMint, goodCaller]).some((p) => p.includes('examined nothing'))
  )
  check(
    'a predicate named in a comment is not a narrowing',
    checkPredicateIsExempted([...clean(), second('  // p is AdmittedImagePart here\n')]).length ===
      0
  )

  // Rule 3.
  check(
    'A RESET ACCUMULATOR FAILS, which is the clause that defeats both running totals',
    checkAccumulatorIsNotReset([
      ...clean(),
      other('  admitPreparedPart({ image, settings, sofar: [] })\n'),
    ]).some((p) => p.includes('array literal'))
  )
  check(
    'and a spaced literal is the same reset',
    checkAccumulatorIsNotReset([other('  admitPreparedPart({ sofar: [ ] })\n')]).length === 1
  )
  check(
    'passing the accumulator is fine',
    checkAccumulatorIsNotReset([other('  admitPreparedPart({ sofar: parts })\n')]).length === 0
  )
  check(
    'a reset inside a comment is not a reset',
    checkAccumulatorIsNotReset([other('  // sofar: [] would defeat this\n')]).length === 0
  )

  // Rule 4.
  check(
    'A CONSTRUCTOR NOBODY CALLS FAILS',
    checkMechanismIsReached([goodMint, goodPredicate], depended).some((p) =>
      p.includes('called from nowhere')
    )
  )
  check(
    'a call named only in a comment does not count',
    checkMechanismIsReached(
      [goodMint, goodPredicate, other('  // admitPreparedPart(x) would go here\n')],
      depended
    ).some((p) => p.includes('called from nowhere'))
  )
  check(
    'THE DEPENDED GUARD LOSING ITS RULE FAILS, which is what makes the exemption answerable',
    checkMechanismIsReached(clean(), 'export function somethingElse() {}\n').some((p) =>
      p.includes('no longer carries its constructor rule')
    )
  )
  check(
    'and an unreadable depended guard fails rather than passing',
    checkMechanismIsReached(clean(), null).some((p) => p.includes('could not be read'))
  )
  check('the depended guard intact passes', checkMechanismIsReached(clean(), depended).length === 0)

  // Rule 5.
  const prepareModule = (body) => ({ path: HEADER_READERS[1], source: body })
  // The harness is still a FIXTURE here, and no longer a declared comparator caller: K1 deleted
  // its implementation, so what rule 5 has to say about it is only that it may not read a header.
  const harness = (body) => ({ path: 'packages/ai/src/testing/conformance.ts', source: body })
  const readers = () => [
    mint('  return readImageDimensions(bytes, mediaType)\n'),
    prepareModule('  compareDeclaredGeometry({ bytes, declared, signatures })\n'),
    harness('  const outcome = await prepareImage({ bytes, mediaType, settings })\n'),
  ]

  check('the clean comparator corpus passes rule 5', checkOneComparator(readers()).length === 0)
  check(
    'A THIRD MODULE READING A HEADER FAILS, which is the one call pair this rule had to move',
    checkOneComparator([...readers(), harness('  readImageDimensions(bytes, actual)\n')]).some(
      (p) => p.includes('conformance.ts')
    )
  )
  check(
    'BOTH DIRECTIONS: production dropping the comparator fails',
    checkOneComparator([
      mint('  return readImageDimensions(bytes, mediaType)\n'),
      prepareModule('  return refuse(reason, detail)\n'),
      harness('  compareDeclaredGeometry({})\n'),
    ]).some((p) => p.includes('image_prepare.ts does not call'))
  )
  check(
    'and the HARNESS is NOT required to call it, which is what K1 moved one guard over',
    checkOneComparator([
      mint('  return readImageDimensions(bytes, mediaType)\n'),
      prepareModule('  compareDeclaredGeometry({})\n'),
      harness('  problems.push(label)\n'),
    ]).length === 0
  )
  check(
    'ANTI-INERT: a header reader missing from the set fails rather than passing over nothing',
    checkOneComparator([prepareModule('  compareDeclaredGeometry({})\n')]).some((p) =>
      p.includes('examined nothing')
    )
  )
  check(
    'a header read named only in a comment is not a read',
    checkOneComparator([...readers(), harness('  // readImageDimensions(bytes, actual) moved\n')])
      .length === 0
  )

  console.log(`check-ai-image-single-admission self-test: ${pass}/${pass + fail} cases passed`)
  if (fail > 0) process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--self-test')) selfTest()
  else run()
}
