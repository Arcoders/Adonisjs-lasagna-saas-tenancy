import type { Mutant } from '../closed_patterns.js'

/**
 * D12, conformance and guards. All seven patterns carry mutants now.
 *
 * ## RULE 6 REFUSED THREE OF K5's FOUR POSITIVES, which is the thing this file was first written for
 *
 * `12-conformance-and-guards.md` names four positive mutants for K5. A mutant's location must be a
 * file the anchor census names, and the census names `routes.ts`, `mount_gate.ts`,
 * `ai_guard_registry.ts` and `ai_metric_counters.ts` from this neighbourhood. It does NOT name
 * `guards/ai_guard_audit.ts`, because round 1 filed no location there, and that module is where
 * three of the four edits live. So:
 *
 *   (1) The handoff mounted bare is HERE, and so is a second edit the document does not name: the
 *       reach record re-pointed at `'authenticated'`. Both sit in `routes.ts`, at different call
 *       sites, which is what rule 4's floor wants for a pattern the ledger calls high.
 *   (2) The `insideAnonymousReach()` OR removed from `emitAiGuardEvent` CANNOT BE FILED, and it was
 *       planted and watched anyway on 2026-11-21: the flood case of
 *       `security_anonymous_route_never_broadcasts.spec.ts` goes red, the other three stay green,
 *       and so does every other case in the suite. Its sibling, `leaveAnonymousReach` removed, was
 *       planted too and turns the POST-FENCE case red, which is the half that says the scope is not
 *       a request-wide mute. Neither has a home in this corpus.
 *   (3) `crossFence` returning a plain boolean is a TYPECHECK failure rather than an assertion
 *       failure, in the same unfileable module, so it is not a Mode A plant at all: `npm run
 *       typecheck` is its gate.
 *   (4) A guard id in `AI_GUARD_REGISTRY` with no `TRIP_MATRIX` entry is already a compile error,
 *       and with an entry carrying no `reach` is a new one. Both are the compiler and neither is
 *       a plant.
 *
 * That is the same arithmetic D4 recorded for three of its own mutants, and the same resolution:
 * the absence is written down with the plant made and watched, rather than a mutant filed at a
 * site nobody chose, which rule 1 forbids in those words.
 *
 * ## AND RULE 6 REFUSED NOTHING FOR THE OTHER SIX, which is the second time in seven rails
 *
 * D13 was the first and its reason transfers exactly: a rail that extracts a CHOKE keeps its
 * mutants and one that extracts a CONTROL loses them. This rail created `testing/seam_problem.ts`,
 * `config/seam_contract.ts` and `diagnostics/ai_image_metadata_check.ts`, three modules the census
 * can never name, and not one of them is a mutant's home: every pattern had a census-named file
 * where the defect is still writable, because these repairs are chokes the old call sites go
 * through. `conformance.ts` carries four of the eight on its own, which is this rail in one fact.
 *
 * ## TWO THINGS THE PLANTS FOUND THAT NO READING WOULD HAVE
 *
 * **D12-I1's first plant SURVIVED, and the guard was the thing wrong with it.** Putting the
 * harness's paraphrase of the streaming gate back where `admitAIProvider(provider)` is called left
 * `check-ai-conformance-mints-problems.mjs` green on every rule: the import was still there, and
 * the per-function mint COUNT was unchanged, because a paraphrase replaces an admission one for
 * one. Worse, the derivation could not see that seam at all, since it scanned `src/config` for
 * `*_CONTRACT_VERSION` exports and the provider declares `AI_CONTRACT_VERSION` in
 * `src/runtime/contract_version.ts`: the one seam this rail actually files a location for was the
 * one seam no derived rule reached. Rule 1 holds the CALL now and the derivation reads all of
 * `src`, and the plant is red.
 *
 * **D12-I2's second plant SURVIVED and the WITNESS was what was missing**, which is the inverse of
 * the shape D13 measured twice. Handing the fold a throwaway accumulator for the second catalog
 * read swallows a refusal exactly as the dropped arm did, the repair is real, and nothing in the
 * suite noticed because the case the document names, "a resolver answering an admissible catalog
 * then an inadmissible one, reported by naming the second call", had never been written. It is
 * written now and the plant turns it red.
 */
export const D12_MUTANTS = {
  'D12-I1': [
    {
      id: 'mut.ai_d12_i1_the_harness_paraphrases_the_streaming_gate',
      pattern: 'D12-I1',
      location: 'packages/ai/src/testing/conformance.ts',
      anchor:
        '  const admission = admitAIProvider(provider)\n' +
        "  if (admission.level === 'fail') {\n" +
        "    problems.push(harnessProblem('provider', admission.message))\n" +
        '  }',
      replacement:
        '  if (provider.capabilities?.streaming !== true) {\n' +
        '    problems.push(\n' +
        '      harnessProblem(\n' +
        "        'provider',\n" +
        "        'provider.capabilities.streaming must be true (the registry presence gate rejects otherwise)'\n" +
        '      )\n' +
        '    )\n' +
        '  }',
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-conformance-mints-problems.mjs',
        auditor: 'checkSeamsAreAccountedFor',
      },
      severity: 'medium',
      reviewed: '2026-11-25',
      closedBy: '030818d',
      why:
        'THE SHIPPED STATE AT `conformance.ts:44`, restored exactly: the harness reported a ' +
        'PARAPHRASE of the registry presence gate, "must be true (the registry presence gate ' +
        'rejects otherwise)", instead of calling the predicate `register()` reads. What that cost ' +
        'is not the wording. `checkContractCompat` WARNS an absent version while ' +
        '`assertContractCompat` throws only on `fail`, so an unversioned TOOL-CARRYING provider ' +
        'walked past the version gate and was thrown out by `assertShape` one line later, and the ' +
        'harness never asked: a host passed conformance and failed the deploy, which is the ' +
        'sentence `03-public-surface.md` says a conformance checker exists to prevent. ' +
        'THIS PLANT SURVIVED ITS FIRST WATCHING AND THE GUARD IS WHAT WAS WRONG. Rule 2 counts ' +
        'mints per function and a paraphrase replaces an admission one for one, so the count held ' +
        'at four; rule 1 held the IMPORT, which the plant leaves standing; and the derivation ' +
        'scanned `src/config` while the provider declares `AI_CONTRACT_VERSION` in ' +
        '`src/runtime/contract_version.ts`, so this seam had no row at all. Rule 1 holds the CALL ' +
        'now, over a derivation that reads all of `src`, and the finding names this file.',
    },
    {
      id: 'mut.ai_d12_i1_a_parser_may_erase_the_answer_again',
      pattern: 'D12-I1',
      location: 'packages/ai/src/gateway/structured_output.ts',
      anchor:
        '  const expected = Object.keys(input).length\n' +
        '  if (expected > 0 && Object.keys(returned as Record<string, unknown>).length === 0) {',
      replacement: '  const expected = Object.keys(input).length\n  if (false && expected > 0) {',
      caughtBy: {
        kind: 'none',
        ticket:
          'The oracles are the two cases this rail added on BOTH sides of the seam, which is the ' +
          'point of the gap table row it closes: "a parser that erases the answer is caught by ' +
          'neither side". `behavior_output_parser_conformance.spec.ts` gains "catches a parser ' +
          'that ERASES the answer, which neither side could see before" and ' +
          '`behavior_structured_output.spec.ts` gains "a parser that ERASES the answer is refused, ' +
          'and not re-asked". Watched: three of forty-two red under this plant, the third being ' +
          'the harness case counted twice because two spec files drive it. NO SCANNER CATCHES IT ' +
          'and none should: `admitParserReturn` is a predicate over two values, and a scan that ' +
          'judged whether a predicate is STRONG ENOUGH is the thing K1 refuses to ship.',
      },
      severity: 'medium',
      reviewed: '2026-11-25',
      closedBy: '030818d',
      why:
        'THE SECOND SITE, and it is the one whose production side DID NOT EXIST. The gap table ' +
        'reads "`conformance.ts:582` | `admitParserReturn`, which does not exist", and the ' +
        "consequence it names is that nothing on either side compared the parser's return to its " +
        'input: `runHostParser` already held the input as `safe`, the whole return BECOMES the ' +
        'answer, so a validator handing back `{}` replaced an extraction with nothing and the only ' +
        'signal was an empty audit row. The plant disarms the one clause rather than deleting it, ' +
        'so the reader still runs and still answers `kept` and `replaced`, which is the shipped ' +
        'shape exactly. AND THE RULE IS NARROWER THAN K1 WROTE IT: its second clause, "one ' +
        'dropping every top-level key of `input`", refuses exactly the restructure ' +
        '`config/output_parser.ts` documents the seam as permitting, and ' +
        '`behavior_structured_output.spec.ts`\'s shipped "what it returns is sanitized on the way ' +
        'back too" went red under it, which is how the clause was refuted rather than argued away.',
    },
  ],
  'D12-I2': [
    {
      id: 'mut.ai_d12_i2_the_catalog_refusal_is_swallowed',
      pattern: 'D12-I2',
      location: 'packages/ai/src/testing/conformance.ts',
      anchor:
        '  return foldOutcome(label, outcome, {\n' +
        '    onOk: (ok) => ({ models: ok.models }),\n' +
        '    onRefused: (problem) => {\n' +
        '      problems.push(problem)\n' +
        '      return null\n' +
        '    },\n' +
        '  })',
      replacement:
        '  return foldOutcome(label, outcome, {\n' +
        '    onOk: (ok) => ({ models: ok.models }),\n' +
        '    onRefused: () => null,\n' +
        '  })',
      caughtBy: {
        kind: 'none',
        ticket:
          'The oracles are two shipped cases of `behavior_model_catalog_conformance.spec.ts`, "a ' +
          'resolver that throws is reported rather than read as an empty catalog" and "a catalog ' +
          'the router would refuse is refused here, on the host machine". Watched: two of nine ' +
          'red. NOTHING AT THE `npm run check` LEVEL CATCHES IT AND K2 SAYS SO IN THOSE WORDS, ' +
          'with the reason: the scan that claimed to forbid this is DELETED rather than reworded, ' +
          "because `const { ok } = outcome`, `outcome['ok']`, `== null` and " +
          "`!('detail' in outcome)` each defeat it in one line, and a scan four one-liners " +
          'defeat is worse than an honest absence because it reads as coverage in review.',
      },
      severity: 'high',
      reviewed: '2026-11-25',
      closedBy: '030818d',
      why:
        "THE SENTINEL'S OWN SHAPE at `conformance.ts:706`. `resolveOrExplain` returned " +
        '`Promise<unknown>` and a bare `null` from its catch, so `if (first === null)` could not ' +
        'tell a refusal from a resolver that ANSWERED `null`, and it was one of three copies of ' +
        'one helper, written correctly twice and wrong once. The plant restores the half that ' +
        'matters: a refusal that produces a `null` and records nothing, so `problems.length === 0` ' +
        'coexists with "we never looked". The compile force is real and is NOT what this tests: ' +
        '`foldOutcome` requires both handlers, so a fold with no `onRefused` is a call-site error, ' +
        'and a plant that omitted the property would be a typecheck rather than a Mode A mutant.',
    },
    {
      id: 'mut.ai_d12_i2_the_second_read_reports_into_nothing',
      pattern: 'D12-I2',
      location: 'packages/ai/src/testing/conformance.ts',
      anchor:
        "  const second = await resolve(catalog, tenant, problems, 'the catalog, asked again')\n" +
        '  if (second !== null) {',
      replacement:
        "  const second = await resolve(catalog, tenant, [], 'the catalog, asked again')\n" +
        '  if (second !== null) {',
      caughtBy: {
        kind: 'none',
        ticket:
          'The oracle is the case this plant FORCED somebody to write: "an admissible catalog ' +
          'followed by an inadmissible one is reported, naming the second call". K2 names that ' +
          'mutant and the suite had no witness for it, so the first watching of this plant came ' +
          'back GREEN on all nine cases. One of ten red now, and the assertion is on the LABEL, ' +
          "which is what `foldOutcome`'s first parameter buys: the same production entry is " +
          'called twice and the two reports have to be told apart.',
      },
      severity: 'high',
      reviewed: '2026-11-25',
      closedBy: '030818d',
      why:
        'THE DISCARDED ARM AT `conformance.ts:726`, AND THE SECOND CALL SITE RULE 4 WANTS for a ' +
        "high pattern. `if (secondAdmitted.ok) {` dropped an outcome's failing arm in silence: a " +
        'second catalog read that came back inadmissible made the determinism comparison VANISH ' +
        'rather than report, so a resolver that answered a usable catalog once and an unusable one ' +
        'after it passed. The plant cannot omit `onRefused`, which is a compile error, so it does ' +
        'the thing the type cannot see and hands the fold a throwaway accumulator, which is ' +
        'exactly the discipline half K2 labels an HONEST WEAK MECHANISM in its own words: nothing ' +
        'in TypeScript forbids it. WHEN THIS PLANT SURVIVED THE MUTANT WAS NOT WHAT WAS WRONG, ' +
        'which is the inverse of the shape D13 measured twice and worth recording as its own ' +
        'case: the repair was real, the plant was honest, and the witness did not exist.',
    },
  ],
  'D12-I3': [
    {
      id: 'mut.ai_d12_i3_the_posture_stops_asking_who_claimed',
      pattern: 'D12-I3',
      location: 'packages/ai/src/gateway/image_prepare.ts',
      anchor:
        '  const metadata = readImageMetadataVerdict(bytes, mediaType)\n' +
        "  if (decideMetadata(metadata, preparedByHost) === 'refuse') {",
      replacement:
        '  const metadata = readImageMetadataVerdict(bytes, mediaType)\n' +
        "  if (decideMetadata(metadata, false) === 'refuse') {",
      caughtBy: {
        kind: 'none',
        ticket:
          'The oracles are six cases across three files, which is what a leak reaching a vendor ' +
          "should cost: `security_image_metadata_refused.spec.ts`'s two refusing cases, " +
          "`behavior_image_preparer_conformance.spec.ts`'s EXIF, PNG and rotated-output cases, " +
          "and `behavior_image_fault_attribution.spec.ts`'s `preparer_returned_metadata` row, " +
          'which drives the refusal through the real converter. Watched: six of 3159 red. NO ' +
          'SCANNER, and the reason is the shape rather than the effort: what a scan could hold is ' +
          'that the posture record is consulted, and `decideMetadata` IS consulted here, by the ' +
          'plant as much as by the repair.',
      },
      severity: 'medium',
      reviewed: '2026-11-25',
      closedBy: '70ad286',
      why:
        'THE SHIPPED STATE, WHICH WAS NO METADATA CONTROL IN PRODUCTION AT ALL, reproduced in the ' +
        'one edit that reaches it: the posture stops asking whether a claim was made, so a host ' +
        'preparer that returned an image still carrying its EXIF is admitted and the bytes reach ' +
        'the vendor. `conformance.ts:451` was the only EXIF-detecting code in the satellite, so a ' +
        'host who never ran the conformance suite shipped GPS coordinates and nothing noticed. ' +
        'THE PLANT PASSES `false` RATHER THAN DELETING THE CALL, which is the sharper edit by ' +
        'exactly the margin that matters: the verdict is still read, the record is still ' +
        'consulted, every type still checks, and the asymmetry is gone. It is also the uniform ' +
        'posture turned the other way round, so it demonstrates the pair K3 insists on together: ' +
        'this arm reddens the refusing cases, and making the posture uniform in the OTHER ' +
        'direction reddens the no-preparer case that must not refuse, which is the EXIF-bearing ' +
        'phone JPEG the first draft would have broken.',
    },
  ],
  'D12-I4': [
    {
      id: 'mut.ai_d12_i4_two_runs_are_compared_by_their_type_tag',
      pattern: 'D12-I4',
      location: 'packages/ai/src/testing/conformance.ts',
      anchor:
        '    switch (page.kind) {\n' +
        "      case 'text':\n" +
        "        return other.kind === 'text' && other.text === page.text\n" +
        "      case 'image':\n" +
        '        return (\n' +
        "          other.kind === 'image' &&\n" +
        '          other.mediaType === page.mediaType &&\n' +
        '          other.bytes.length === page.bytes.length\n' +
        '        )\n' +
        '    }',
      replacement: '    return other.kind === page.kind',
      caughtBy: {
        kind: 'none',
        ticket:
          'The oracle is `behavior_document_paginator_conformance.spec.ts`\'s "five text pages ' +
          'returned in a different order on the second run is caught", which is the case that DID ' +
          'NOT EXIST: the control the invariant publishes is `grep -rln ' +
          '"checkDocumentPaginatorBehavior" packages/ai/tests` returning nothing while the same ' +
          'grep for each of the other three behavioural checkers returns one file. Watched: one of ' +
          '3159 red, and the anti-inert rasteriser case stays green. NONE AT THE `npm run check` ' +
          'LEVEL, DELIBERATELY, in K4\'s own words: a scan cannot decide "this comparison is ' +
          'strong enough" and this rail will not ship one that pretends to.',
      },
      severity: 'medium',
      reviewed: '2026-11-25',
      closedBy: 'cd5ab0e',
      why:
        'THE DEFECT WRITTEN OUT. `samePageShapes` compared `page.kind` and the array length and ' +
        'nothing else, so for a homogeneous document, the normal case for a text-extracted or a ' +
        'rasterised PDF, the determinism check degraded to a page COUNT comparison and five text ' +
        'pages returned in a different order every run reported nothing. The plant is deliberately ' +
        'the ONE-LINE form rather than a restored `samePageShapes`, because that is what a future ' +
        'author writing a shallower comparison produces, and K4 labels its own mechanism the ' +
        'weakest in the rail for exactly that reason: the exhaustive switch makes a new page kind ' +
        'impossible to forget and does not make this line impossible to write. It also disarms the ' +
        'compile force without looking like it: with the switch gone there is no arm for a third ' +
        '`DocumentPage` kind to fail to cover, which is the `TS2366` the rail measured.',
    },
  ],
  'D12-I5': [
    {
      id: 'mut.ai_d12_i5_the_handoff_is_mounted_bare',
      pattern: 'D12-I5',
      location: 'packages/ai/src/routes.ts',
      anchor:
        '    const handoff = mountUnauthenticated(\n' + '      router,\n' + "      'companion',",
      replacement: '    const handoff = router.post(',
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-anonymous-route-scoped.mjs',
        auditor: 'checkRoutesOutsideTheGroupAreScoped',
      },
      severity: 'high',
      reviewed: '2026-11-21',
      closedBy: '46034e9',
      why:
        'THE SHIPPED STATE, which is what makes this the right plant rather than a weakening of ' +
        'the repair. The handoff was registered with a bare `router.post(` outside the group, and ' +
        'every guard its handler tripped broadcast on a dispatch window shared per severity by ' +
        'the whole satellite. One of the two guards on that route carried a hand-written ' +
        '`dispatchPolicy` and the other did not, which is round 1 location 220: the decision was ' +
        'per guard id, so it could only ever be as complete as whoever last read the sequence. ' +
        'Nothing could notice the gap, because the assertion that existed floods the classified ' +
        'guard BY NAME and is green either way.',
    },
    {
      id: 'mut.ai_d12_i5_the_reach_declaration_contradicts_its_route',
      pattern: 'D12-I5',
      location: 'packages/ai/src/routes.ts',
      anchor: "  companion: 'anonymous_prologue',",
      replacement: "  companion: 'authenticated',",
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-anonymous-route-scoped.mjs',
        auditor: 'checkDeclaredReachIsMounted',
      },
      severity: 'high',
      reviewed: '2026-11-21',
      closedBy: '46034e9',
      why:
        'THE SECOND SITE, and it is the one that says the record is load-bearing. Re-pointing the ' +
        'declaration at `authenticated` leaves the mount call in place, so a reader sees a route ' +
        'mounted outside the group for an operation nobody declared anonymous, and at runtime ' +
        '`mountUnauthenticated` refuses the boot naming the operation. The scan catches it one ' +
        'layer earlier and without running: a record that only had to be TOTAL would be satisfied ' +
        'by any of the two words, and what rule 5 holds is that it is also TRUE. Without this ' +
        'arm the record would be exactly the construct this bundle punishes, resolved and ' +
        'validated and documented and read by nobody, landing inside the fix for it.',
    },
  ],
  'D12-I6': [
    {
      id: 'mut.ai_d12_i6_a_failed_read_reads_as_nothing_wired',
      pattern: 'D12-I6',
      location: 'packages/ai/src/isthmus/ai_metric_counters.ts',
      anchor:
        '  } catch {\n' + "    return { state: 'unmeasured', reason: 'read_failed' }\n" + '  }',
      replacement: '  } catch {\n' + "    return { state: 'not_configured' }\n" + '  }',
      caughtBy: {
        kind: 'none',
        ticket:
          'The oracle is `behavior_ai_metric_families.spec.ts`\'s "a destination that has never ' +
          'answered is reported as unmeasured, not as unwired", in a group that did not exist: the ' +
          'control the invariant publishes is `grep -c "replication"` over that file returning 0 ' +
          'against 20 `test(` hits, measured true, and `replication` was the one ' +
          '`AiMetricSources` member with no spec anywhere. Watched: one of 3159 red, and the ' +
          'anti-inert case that requires NEITHER family on an unwired deployment stays green, ' +
          'which is what says the two are not one assertion.',
      },
      severity: 'medium',
      reviewed: '2026-11-25',
      closedBy: '84706ad',
      why:
        'THE COLLAPSE AT `ai_metric_counters.ts:514`, reproduced at the one arm that still has ' +
        'somewhere to collapse TO. The shipped line was `if (!sample) return undefined` and it ' +
        'folded four facts onto one value: no reader wired, a reader answering nothing, one ' +
        "answering a non-finite number and one that threw, while the family's help text assigned " +
        'absence exactly one meaning, "ABSENT when no replication destination is wired". Three of ' +
        'the four were reported as the fourth. With the reading widened, `undefined` has no ' +
        'spelling left, so the plant has to NAME the wrong state, which is the honest form of the ' +
        'same defect: a database blip on a deployment that wired a sink reads as a deployment that ' +
        'wired none, and the sibling gauge goes absent along with the lag family rather than ' +
        'saying `state="read_failed"`.',
    },
  ],
  'D12-I7': [
    {
      id: 'mut.ai_d12_i7_every_mis_key_becomes_a_foreign_key',
      pattern: 'D12-I7',
      location: 'packages/ai/src/testing/eval_score.ts',
      anchor: '  const at = path.search(/[.[]/)',
      replacement: '  const at = -1',
      caughtBy: {
        kind: 'none',
        ticket:
          'The oracle is `behavior_eval_score.spec.ts`\'s "an override addressed at no declared ' +
          'leaf of this schema is refused, exactly as one contradicting an x-exact mark is". ' +
          "Watched: one of 3159 red, and the anti-inert case, a key from a sibling schema's " +
          'namespace that must NOT throw, stays green under the same plant, which is what says the ' +
          'namespace split is a split and not a blanket refusal. NONE AT THE `npm run check` ' +
          "LEVEL, in K7's words, since this is a pure function on a non-gating tier and a scan " +
          'would add nothing a spec does not.',
      },
      severity: 'low',
      reviewed: '2026-11-25',
      closedBy: 'adc438e',
      why:
        'THE SHIPPED SILENCE, REACHED THROUGH THE ONE LINE THAT STILL PRODUCES IT. The defect was ' +
        'the nullish fallback on the override lookup, and that `??` is gone, so the plant attacks ' +
        'the classifier instead: with `rootSegment` returning the whole path, no key can share a ' +
        'root with a declared leaf, every mis-key lands in `foreign`, the refusal never fires, and ' +
        'the field scores `exact`. An override aimed at `lines[0].amount` where the declared leaf ' +
        'is the index-free `lines[].amount` is then dropped exactly as before, and on an amount ' +
        '`exact` is the comparison that reports a changed figure as a match. It is also the ' +
        'sharper plant for a second reason: it leaves the three-bucket SHAPE intact and makes one ' +
        'bucket unreachable, which is the inert arm this bundle keeps measuring rather than a ' +
        'deleted check a reviewer would see.',
    },
  ],
} as const satisfies Record<string, readonly Mutant[]>
