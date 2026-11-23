import type { Mutant } from '../closed_patterns.js'

/**
 * D11, images. `16-images.md` calls itself the smallest rail in the bundle and the one nobody had
 * read: four invariants over six confirmed locations, two high and four medium, none critical.
 *
 * ## THE THIRD SITE IS THE REPAIR'S LARGEST HALF AND NO LOCATION WAS EVER FILED THERE
 *
 * That is worth reading this file for, because it is a FOURTH way rule 6's arithmetic bites and the
 * three before it were different. D4-I2 and D6's pair hit a repair that EXTRACTED a control into a
 * module the census cannot name; D7-I3 hit a defect whose second site the round never filed. Here
 * the site exists, is tracked, and is a file the census names many times over, and still no row of
 * this pattern points at it: `ai_extract_controller.ts` is where the `||` chain classified fault by
 * hand, and round 1 filed the collapse where the CODES ARE PRODUCED rather than where they were
 * classified. So the closed count cannot see the half of M3 that deletes the disjunction, and
 * `mut.ai_d11_i3_fault_is_decided_at_the_throw_site` is the only thing in the repository that
 * records it.
 *
 * Rule 6 admits it because it asks whether the mutant's FILE is one the census names, not whether
 * the census filed this pattern there. That is the rule working rather than a loophole: the plant
 * reproduces the shipped code byte for byte, and the guard it reddens was written for exactly it.
 *
 * ## RULE 4 IS MET AND NOT DECLARED AWAY, over three sites in three files
 *
 * D11-I3 is `high`, so the floor is two call sites, and the three below are the three layers the
 * one decision spans: where fault is CLASSIFIED (the controller, before the repair), where the
 * member is CHOSEN (the preparer path), and where the vocabulary ANSWERS (the fault map). A plant
 * at any one of them puts the rail back into a state it shipped in or nearly shipped in.
 *
 * ## TWO OF THE THREE ARE `none`, AND THE ORACLE IS A SPEC BY CONSTRUCTION
 *
 * Both are a legal code swapped for another legal code, so no scan can reach them: rule 1 of the
 * new guard counts one literal's siting, rules 2 to 4 are about where the converter and the stamps
 * live, and the compiler accepts either spelling. What catches them is
 * `behavior_image_fault_attribution.spec.ts`, whose table is keyed on the closed array, and both
 * were planted and watched: the rename reverted reddens exactly the
 * `preparer_declared_no_dimensions` arm, and `request_aborted` remapped to the host seam reddens
 * exactly its two. A scan holding what a named spec already holds is the redundant device this
 * bundle punishes.
 *
 * ## D11-I4 HAS NO MUTANT AND ITS PLANT SITE CANNOT HAVE ONE, which is rule 6's arithmetic again
 *
 * The ledger key is `D11-I1 (+ D11-I4 co-requisite)` because `COVERAGE.md` spells it that way: the
 * counter closes no location by itself and is the precondition for two. Its plant is the one M4
 * names and it is the sharpest in the rail, commenting the `emitAiGuardEvent` call OUT rather than
 * deleting it, and **it has no home here**: the emission lives in `extraction/image_refusal.ts`,
 * a module M3 created, and no round-1 location can ever name a file that did not exist when the
 * round was taken. That is the class D4-I2 measured first and D6's pair and D7-I3 hit after it,
 * and this is the fifth occurrence.
 *
 * SO THE PLANT WAS MADE AND WATCHED ANYWAY, on 2026-11-23, and both halves of M4's acceptance were
 * observed rather than read. Commenting the call out leaves `no_silent_ai_guard.spec.ts` GREEN at
 * 8 of 8, because its registry-contract case is `assert.include(src, "emitAiGuardEvent('<id>'")`,
 * a raw string search with no comment filter, and its first group's clause is file level too. The
 * same plant reddens `check-ai-image-fault-single-seam.mjs` rule 5 by name, which strips comments
 * first and whose subject is the brace-matched body of `throwImageRefusal`. A third plant,
 * hard-coding `fault: 'caller'` into the emission, left all 139 cases of the emission matrix green
 * and reddened rule 3 of the same guard, which is the measurement that declined M4's
 * `expectMetadata` addition: a count-only guard returns from `emit` before a payload exists.
 *
 * A FOURTH PLANT WAS TRIED AND WITHDRAWN rather than filed, and the reason is worth more than the
 * row would have been. It replaced the controller's `throwImageRefusal({ refusal: admitted,
 * tenantId })` with a hand-written `new AIException('invalid_request', admitted.detail)`, which is
 * honestly what shipping M1 without M4 looks like, and the positive control DID NOT FIRE.
 * `'invalid_request'` is exactly the literal M3 states cannot be counted at all, being legitimate
 * throughout that controller, so rule 1 is silent by design and the guard was right. The corpus
 * runner said so in those words: "either the guard stopped catching it or the replacement stopped
 * being the defect, and the second is the more likely."
 */
export const D11_MUTANTS = {
  'D11-I3': [
    {
      id: 'mut.ai_d11_i3_fault_is_decided_at_the_throw_site',
      pattern: 'D11-I3',
      location: 'packages/ai/src/gateway/ai_extract_controller.ts',
      // RE-ANCHORED BY M4, which is the commit that moved the line, and not by a later corpus
      // commit. M4 threads the tenant into the converter so a trip can be attributed, so every
      // call site gained a named-options object. The plant is byte-for-byte the shipped
      // disjunction either way; what moved is the one line it replaces.
      anchor: '      if (!prepared.ok) throwImageRefusal({ refusal: prepared, tenantId })',
      replacement:
        '      if (!prepared.ok) {\n' +
        '        const preparerFault =\n' +
        "          prepared.reason === 'preparer_timeout' ||\n" +
        "          prepared.reason === 'preparer_failed' ||\n" +
        "          prepared.reason === 'preparer_returned_junk' ||\n" +
        "          prepared.reason === 'preparer_exceeded_bound'\n" +
        '        throw new AIException(\n' +
        "          preparerFault ? 'image_prepare_failed' : 'invalid_request',\n" +
        '          prepared.detail\n' +
        '        )\n' +
        '      }',
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-image-fault-single-seam.mjs',
        auditor: 'checkOneSeamCodeDecider',
      },
      severity: 'high',
      reviewed: '2026-11-23',
      closedBy: 'f3cd5b9',
      why:
        'THE SHIPPED DISJUNCTION, verbatim, which is what makes this the right plant rather than a ' +
        'weakening of the repair. Four codes asked about by hand, 674 lines from the vocabulary ' +
        'that owns them, and wrong in BOTH directions at once: short by ' +
        '`preparer_declared_no_dimensions`, which only a host can cause and which therefore bills ' +
        'a 400 to a client who sent a perfectly good picture, and over-broad on `preparer_failed`, ' +
        'which absorbs an abandoned request and answers a 503 classified retryable, telling a ' +
        'suspended tenant to back off while naming a preparer that was working fine. Nothing ' +
        'could notice, because a list of four codes read as careful: it is as complete as whoever ' +
        'last looked at the vocabulary, and that is not a property any reviewer can check. THE ' +
        'PLANT IS AS WIDE AS THE SENTENCE AND NO WIDER: it leaves the other three refusal sites ' +
        'through the seam, so rule 4 stays green at three call sites and only rule 1 fires, which ' +
        'is the rule about where the host-seam code is decided.',
    },
    {
      id: 'mut.ai_d11_i3_one_code_serves_two_opposite_faults',
      pattern: 'D11-I3',
      location: 'packages/ai/src/gateway/image_prepare.ts',
      anchor: "      'preparer_declared_no_dimensions',",
      replacement: "      'dimensions_missing',",
      caughtBy: {
        kind: 'none',
        ticket:
          'A legal code swapped for another legal code, which no scan in this repository can ' +
          'reach: the compiler accepts either spelling, rule 1 of the new guard counts the siting ' +
          'of one unrelated literal, and rules 2 to 4 are about where the converter and the stamps ' +
          'live. The oracle is `behavior_image_fault_attribution.spec.ts`, whose case table is ' +
          'keyed on `AI_IMAGE_REJECT_CODES`, and this plant was watched reddening exactly one of ' +
          'its 36 cases, `preparer_declared_no_dimensions is minted with that fault by production ' +
          'code`. A scan holding what a named spec already holds is the redundant device this ' +
          'bundle punishes.',
      },
      severity: 'high',
      reviewed: '2026-11-23',
      closedBy: 'f3cd5b9',
      why:
        'THE FILED LOCATION, `image_prepare.ts:157`, and the shipped code at it. One code served ' +
        'the upload path and the preparer path, which are OPPOSITE faults: on the upload path an ' +
        "unmeasurable prepared image really is the caller's picture, and here a host ignored " +
        "width and height, which `PreparedImage`'s own docblock requires because an image with " +
        'no area cannot be priced. So a contract violation the client could not have caused and ' +
        'could not see came back as a 400 blaming it. The swap is invisible to the typecheck, ' +
        'invisible to every scan, and in English the detail message is unchanged, which is the ' +
        "review's finding about the four careful sites one layer up: they separated the DETAIL " +
        'and not the code.',
    },
    {
      id: 'mut.ai_d11_i3_an_abandoned_request_is_billed_to_the_seam',
      pattern: 'D11-I3',
      location: 'packages/ai/src/gateway/image_gate.ts',
      anchor: "  request_aborted: 'indeterminate',",
      replacement: "  request_aborted: 'host_seam',",
      caughtBy: {
        kind: 'none',
        ticket:
          'The same class as the row above and unreachable by a scan for the same reason: a legal ' +
          'fault swapped for another legal fault inside a total `Record`, which is what the ' +
          'compiler is for and what it cannot help with. Its oracle is the same spec and this ' +
          'plant was watched reddening exactly two of its cases, `request_aborted is the ' +
          "indeterminate's and answers 400` and `request_aborted is minted with that fault by " +
          'production code`, and no others.',
      },
      severity: 'high',
      reviewed: '2026-11-23',
      closedBy: 'f3cd5b9',
      why:
        'THE THIRD LAYER, where the vocabulary ANSWERS, and the member the disjunction had no room ' +
        'for at all. `indeterminate` exists because the rail has three answers and not two: the ' +
        'request was abandoned, so nobody made a mistake, and both of the other answers are a ' +
        'false accusation. Mapping it to `host_seam` restores the shipped behaviour exactly, a 503 ' +
        'classified RETRYABLE, so a tenant suspended mid-prepare is told to back off and try again ' +
        'while a preparer that was working fine is the one named in the audit row. Worth planting ' +
        'at the map rather than only at the producer because this is the arm M3 moved the decision ' +
        'TO: if a later author can edit the answer here without a red run, the move bought nothing.',
    },
  ],
  'D11-I1 (+ D11-I4 co-requisite)': [
    {
      id: 'mut.ai_d11_i1_a_billion_by_a_billion_is_admitted',
      pattern: 'D11-I1 (+ D11-I4 co-requisite)',
      location: 'packages/ai/src/gateway/image_gate.ts',
      anchor:
        '  const pixels = image.width * image.height\n' +
        '  if (pixels > settings.maxImagePixels) {',
      replacement: '  const pixels = image.width * image.height\n  if (false) {',
      caughtBy: {
        kind: 'none',
        ticket:
          'No scan can reach it: a clause deleted from a function body is not a spelling, and ' +
          'the four rules of `check-ai-image-single-admission.mjs` are about where the brand is ' +
          'minted, narrowed and accumulated rather than about what the admission asks. The ' +
          'oracles are named and were watched: this plant reddens FOUR cases, three in ' +
          '`security_image_admission.spec.ts` (the 182,000-square refusal, the boundary pinned ' +
          'on both sides of 2^32, and the ceiling read from the resolved settings) and one in ' +
          '`behavior_image_fault_attribution.spec.ts`, where `above_max_resolution` loses its ' +
          'producer. A scan asserting that a function contains a comparison would be the ' +
          'spelling-pinning two guards in D4 were measured doing.',
      },
      severity: 'high',
      reviewed: '2026-11-23',
      closedBy: '6c23636',
      why:
        'THE SHIPPED STATE OF THE WHOLE RAIL, which is why it is the first of this pattern. ' +
        '`admitPreparedImage` had exactly ONE geometry test, the long-edge floor, so ' +
        '`{ width: 1e9, height: 1e9 }` returned `ok` and nothing objected, and an image is priced ' +
        'by AREA. Control grep when the round was taken: `minImageLongEdgePx` returned nine hits ' +
        'in `packages/ai/src` and every maximum-geometry symbol returned zero. The plant keeps ' +
        'the `pixels` local so the running total below still computes, which is what makes it as ' +
        'NARROW as its sentence: it removes the per-image ceiling and nothing else, and the ' +
        'request-level pixel cases stay green.',
    },
    {
      id: 'mut.ai_d11_i1_the_byte_total_stops_running',
      pattern: 'D11-I1 (+ D11-I4 co-requisite)',
      location: 'packages/ai/src/gateway/image_gate.ts',
      anchor: '  if (bytesSoFar + image.bytes.length > settings.maxImageBytesPerRequest) {',
      replacement: '  if (image.bytes.length > settings.maxImageBytesPerRequest) {',
      caughtBy: {
        kind: 'none',
        ticket:
          'The same class as the row above and unreachable for the same reason. Its oracle is ' +
          '`security_prepared_set_rebounds_both_dimensions.spec.ts`, which exists for exactly ' +
          'this plant: watched reddening three of its five cases, the one that asserts the ' +
          'POSITION of the refusal, the one that drives a legal count over the budget, and the ' +
          'honest-bound case; plus one in `security_image_admission.spec.ts`. The sibling spec ' +
          'alone would NOT catch it, which is the whole argument for the new file: it can only ' +
          'observe that a set over budget is refused, and an end-of-loop total answers that ' +
          'identically.',
      },
      severity: 'high',
      reviewed: '2026-11-23',
      closedBy: '6c23636',
      why:
        'THE DEFECT WITH THE BOUND LEFT STANDING, which is what makes it the right plant rather ' +
        'than a deletion. `admitImageSet` enforced a per-request byte budget and could only ' +
        'execute once every buffer was resident, so peak memory was `maxImagesPerRequest x ' +
        'maxImageBytes`, 16 MiB on defaults and 320 MiB at the ceilings, whatever the budget ' +
        'said: the bound sat downstream of the accumulation it existed to prevent. Dropping ' +
        '`bytesSoFar` reproduces that reading exactly, a per-request number compared against ONE ' +
        'image, so the clause still refuses something and still names the right ceiling in its ' +
        'message. Nothing about it looks wrong in a diff, which is the point.',
    },
  ],
  'D11-I2': [
    {
      id: 'mut.ai_d11_i2_the_declaration_is_believed_again',
      pattern: 'D11-I2',
      location: 'packages/ai/src/gateway/image_prepare.ts',
      anchor: "    if (geometry === 'mismatch') {",
      replacement: '    if (false) {',
      caughtBy: {
        kind: 'none',
        ticket:
          'The invariant calls this half an honest weak mechanism in those words, and says why: ' +
          'the scan sees a CALL SITE and not a missing call, so nothing in TypeScript or in a ' +
          'grep stops a future author deleting the comparison from `admitReturnedImage` again, ' +
          'and the defence against deletion is one behavioural mutant. This is it. Watched ' +
          'reddening two cases of `behavior_image_prepare.spec.ts`, the mismatch and the ' +
          'host-signature disarm, and nothing else; rule 5 of ' +
          '`check-ai-image-single-admission.mjs` stays GREEN on it, because `compareDeclaredGeometry` ' +
          'is still called from this module and still has both callers, which is exactly the hole ' +
          'the invariant declares rather than hides.',
      },
      severity: 'medium',
      reviewed: '2026-11-23',
      closedBy: 'acde2bc',
      why:
        'THE SHIPPED STATE, and the plant keeps the comparison running so only its CONSEQUENCE is ' +
        'removed, which is what makes it the right shape. The comparison already existed in the ' +
        'conditional form all three lenses asked for, in `checkPreparedShape` under ' +
        '`testing/conformance.ts`, and `admitReturnedImage` reproduced four of its five checks ' +
        'and dropped precisely this one: bytes present, positive integer geometry, signature ' +
        'match and declared-versus-actual media type, and not the geometry comparison. So there ' +
        'were two implementations of image admission and the complete one was the one production ' +
        'never ran. A declared size is what the request is PRICED on, so a preparer declaring ' +
        '100,000 square over a 512 by 384 image is a billing error and not a cosmetic one, and ' +
        'the fault is the host seam because a client cannot influence a declared geometry.',
    },
    {
      id: 'mut.ai_d11_i2_a_host_signature_disarms_the_comparison',
      pattern: 'D11-I2',
      location: 'packages/ai/src/gateway/image_gate.ts',
      anchor:
        '  const measured =\n' +
        '    measureThrough(bytes, signatures) ?? measureThrough(bytes, BUILTIN_AI_IMAGE_SIGNATURES)',
      replacement: '  const measured = measureThrough(bytes, signatures)',
      caughtBy: {
        kind: 'none',
        ticket:
          'Same class as its sibling and unreachable for the same reason: a `??` arm removed from ' +
          'an expression is not a spelling any scan here holds, and the comparator is still ' +
          'called from both of its callers so rule 5 stays green. Its oracle is the one case the ' +
          'invariant names, the host signature registered over the PNG magic, watched reddening ' +
          'that case ALONE while the plain mismatch case stayed green, which is a plant as narrow ' +
          'as its sentence.',
      },
      severity: 'medium',
      reviewed: '2026-11-23',
      closedBy: 'acde2bc',
      why:
        'THE DISARM THE FIRST DESIGN HAD NO ANSWER TO, and it is reachable rather than ' +
        'theoretical. `resolveVisionSettings` consults host signatures FIRST, deliberately, so a ' +
        'host can accept a format this library has not heard of; the same mechanism lets a host ' +
        'register `{ mediaType: "image/x-anything", match: [{ offset: 0, hex: ' +
        '"89504e470d0a1a0a" }] }` over the PNG magic, which makes every PNG resolve to a media ' +
        'type `readImageDimensions` cannot measure and every comparison answer `unmeasurable`, ' +
        'leaving every declaration standing. Dropping the second pass restores exactly that, and ' +
        'it reads as a simplification in a diff: one expression instead of two, with the same ' +
        'name and the same type. What it removes is the only part of this mechanism the host ' +
        'cannot reach.',
    },
  ],
} as const satisfies Record<string, readonly Mutant[]>
