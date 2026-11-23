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
} as const satisfies Record<string, readonly Mutant[]>
