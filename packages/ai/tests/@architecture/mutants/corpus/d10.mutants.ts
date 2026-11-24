import type { Mutant } from '../closed_patterns.js'

/**
 * D10, config and boot. `D10-I3` is B3, the generated accepted-key lists.
 *
 * ## BOTH MUTANTS SIT EXACTLY ON THEIR FILED LOCATION, which is new here
 *
 * The two locations round 1 filed for this pattern are `validate_config.ts:1882` and `:2278`, and
 * the frozen lines at those two addresses are the signatures of `assertCostConfig` and
 * `assertEmbeddingConfig`. So the defect is "this validator decides what a key is on its own", the
 * repair is the walk added inside each body, and the mutant is that walk removed. Nothing had to be
 * re-anchored and nothing sits away from its site, unlike D4-I7's pair.
 *
 * ## NEITHER ROW CLOSES, AND THAT IS THE WHOLE RECORD
 *
 * Both anchors are the `function assert…(` line, and a repair that adds a clause inside the body
 * leaves that line exactly where it was. So the rows stay OPEN with `repairedBy: eb1560f`, the
 * closed count does not move for this rail, and `REPAIRED_FLOOR` rises from 30 to 32. This is the
 * class D11 measured on three of its six rows and D4 recorded first: the closed count is a floor
 * that cannot see a repair which leaves its line quiet, and only the rows' reasons tell the two
 * apart.
 *
 * ## THE ADAPTER OVERLAYS, AND IT HAS TO
 *
 * `checkValidatorsConsultAList` resolves the config tree from `define_config.ts` before it can know
 * which parameter types are blocks at all, and it refuses to pass having judged nothing. Handed the
 * planted file alone it reports "the config tree does not resolve" naming `define_config.ts`, rule
 * 5's `includes(target)` filter drops that, and the positive control would read as though the guard
 * had stopped catching the defect while the guard is fine and the corpus is asking it to resolve a
 * package of one file. Same reason as `checkSurfacesUseTheRule` and `auditPostureReadings`.
 *
 * ## D10-I4 CANNOT HAVE A MUTANT HERE, AND IT IS RULE 6's SIXTH REFUSAL
 *
 * B4's filed location is `define_config.ts:1367`, the `onError` declaration, and rule 6 requires a
 * mutant's file to be one the anchor census names for its pattern. Every observable form of B4's
 * defect lives in `injection_gate.ts`, which the census names no location in, so both plants are
 * refused. The class is D4-I2's, D6's, D7-I3's and D11-I4's: the census counts what a round FILED,
 * so a corpus keyed to it carries mutants only for defects somebody filed at a site where the
 * behaviour is.
 *
 * WHAT IS NOT AVAILABLE IS THE INTERESTING HALF. A plant inside `define_config.ts` would be legal
 * and there is no useful one: reverting `InjectionClassifier` from a `HostSeam` to a bare function
 * type still compiles and still races, because a function is assignable to the seam's function arm;
 * deleting `classifierTimeoutMs` is a TYPECHECK failure, which is a real oracle and not one this
 * gate can run; and `check-ai-host-seams-raced.mjs` derives its corpus from function-typed fields,
 * so neither edit reddens it. The one thing that makes B4's deadline unwritable is the non-callable
 * union, and a mechanism whose mutant does not compile is not a replacement a planter can apply,
 * which is B1's situation stated one rail earlier.
 *
 * BOTH PLANTS WERE MADE AND WATCHED ANYWAY, which is the posture the other five refusals set.
 * `timeout: 'detector_timeout'` changed to `'detector_error'` reddens "and the same classifier
 * refuses under onError closed, naming the timeout" alone, 13 of 14; dropping `reason: 'blocked'`
 * from the block arm reddens "a block verdict fires guard.ai_injection_detected" alone, 13 of 14.
 * Both were restored by the inverse edit. The non-callable union was watched as TS2349 naming
 * `HostSeamRunner` as the arm with no call signatures, and the deadline itself by ignoring the
 * configured value, which reddens both timeout cases through japa's own per-test timeout rather
 * than hanging the suite.
 *
 * ## THE DEFECT IS ALSO CAUGHT BEHAVIOURALLY, AND THE SCANNER IS NAMED ANYWAY
 *
 * Removing the `cost` walk also reddens `behavior_ai_cost_config.spec.ts`'s new case, the one
 * asserting that `maxRequestMicro` singular is refused by name. The scanner is what `caughtBy`
 * names because it fires without running a suite and because it covers the `embedding` plant too,
 * which has no behavioural case of its own: `behavior_ai_config.spec.ts` asserts what a valid
 * embedding block does and an UNKNOWN embedding key is a shape no case there writes.
 */
export const D10_MUTANTS = {
  'D10-I1': [
    {
      id: 'mut.ai_d10_i1_a_ceiling_written_at_its_call_site',
      pattern: 'D10-I1',
      location: 'packages/ai/src/validate_config.ts',
      anchor: '    circuit.volumeThreshold,',
      replacement: '    circuit.volumeThreshold as number,\n    512 as number,',
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-config-bounds.mjs',
        auditor: 'checkCeilingsAreNamed',
      },
      severity: 'high',
      reviewed: '2026-11-24',
      closedBy: '55e1a88',
      why:
        'THE FILED LOCATION, approached from the half a scan can hold. The shipped defect was the ' +
        'weak helper with no ceiling at all, and that helper is DELETED, so restoring the call is ' +
        'not a replacement a planter can apply: it does not compile, which is the mechanism and ' +
        'not an obstacle. What remains spellable is the ceiling written at its call site instead ' +
        'of named, and that is the state the rule exists for: `MAX_AI_PROVIDER_CIRCUIT_OBSERVATIONS` ' +
        'is 512 and it is what caps `entry.observations.length`, so a reader who goes to ' +
        '`constants.ts` for the number finds the argument for it, while a literal here is a digit ' +
        'in two thousand lines of validator with nothing attached to it.',
    },
    {
      id: 'mut.ai_d10_i1_an_admission_written_inline',
      pattern: 'D10-I1',
      location: 'packages/ai/src/validate_config.ts',
      anchor: "  assertBoundedInteger('memory.maxTurns', memory.maxTurns, MAX_AI_MEMORY_MAX_TURNS)",
      replacement:
        '  if (memory.maxTurns !== undefined && !Number.isInteger(memory.maxTurns)) {\n' +
        "    fail('[ai] config.ai.memory.maxTurns must be a positive integer')\n" +
        '  }',
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-config-bounds.mjs',
        auditor: 'checkNoInlineNumericPredicate',
      },
      severity: 'high',
      reviewed: '2026-11-24',
      closedBy: '55e1a88',
      why:
        'THE SECOND SITE AND THE HALF THE INVARIANT CALLS AN HONEST WEAK MECHANISM IN THOSE WORDS: ' +
        'totality over the file is a scan and not a type, because nothing in TypeScript stops an ' +
        'author writing the test inline, which eighteen lines of this file did. The plant is the ' +
        'exact form they took, a positive-integer test with no ceiling, on a field that had no ' +
        'ceiling before B1. What the scan buys is that the inline form is a red build rather than ' +
        'a review question, and what the helper collapse buys is that it needs NO exemption list: ' +
        'the six identical contract-version copies were the largest legitimate inline population ' +
        'and each became one call.',
    },
  ],
  'D10-I2': [
    {
      id: 'mut.ai_d10_i2_the_ordering_relation_stops_refusing',
      pattern: 'D10-I2',
      location: 'packages/ai/src/validate_config.ts',
      anchor: '      if (lower <= upper) return null',
      replacement: '      void lower\n      void upper\n      return null',
      caughtBy: {
        kind: 'none',
        ticket:
          'The oracle is a named spec and not a scan, deliberately, and THIS TICKET WAS WRONG ' +
          'ONCE: it named a case in `behavior_ai_config.spec.ts` that did not exist, written from ' +
          "the invariant's mutant list rather than from a spec, and the arm was planted and the " +
          'run came back green. The case exists now, in a group whose docblock records that, and ' +
          'it was watched failing under the plant and passing restored. ' +
          '`behavior_ai_config.spec.ts` ' +
          'refuses `{ maxLimit: 5 }` with `defaultLimit` unset, and what makes that the right ' +
          'oracle rather than a weaker one is which control it pins: the rail corrected itself ' +
          'here, having first called the ordering "for legibility rather than for safety", and ' +
          'with the pair refused on RESOLVED values the unclamped fallback branch cannot exceed ' +
          '`maxLimit`. So the boot relation is the safety mechanism and the clamp in ' +
          '`resolveRetrievalLimit` is belt and braces. A scan over this switch would hold the ' +
          'shape the compiler already holds, the arm being an exhaustive case over a closed ' +
          '`kind` union, which is the redundant device this bundle punishes.',
      },
      severity: 'high',
      reviewed: '2026-11-24',
      closedBy: '5f40c48',
      why:
        'THE ORDERING ARM, and the defect it replaces is two knobs that had to agree being ' +
        'validated independently: `assertRetrievalConfig` asserted both positive on adjacent ' +
        'lines, so `{ maxLimit: 5 }` with `defaultLimit` unset booted against a resolved default ' +
        'of 8 and every request that named no limit asked for more rows than the host own cap ' +
        'allowed. The plant keeps the arm and its destructuring and removes only the comparison, ' +
        'so the switch stays exhaustive and the relation stays in the table: what it reproduces ' +
        'is a relation that is CONSULTED and refuses nothing, which is a strictly quieter defect ' +
        'than a missing row and the one a reader of this table would not see.',
    },
    {
      id: 'mut.ai_d10_i2_the_requires_block_relation_stops_refusing',
      pattern: 'D10-I2',
      location: 'packages/ai/src/validate_config.ts',
      anchor: '      if (!set || present || acknowledged) return null',
      replacement: '      void set\n      void present\n      void acknowledged\n      return null',
      caughtBy: {
        kind: 'none',
        ticket:
          'The oracle is `behavior_semantic_cache_config.spec.ts`, whose case "the same distance ' +
          'with NO embedding block is refused, naming the acknowledgement" is one of the two ' +
          'specs this rail had to rewrite because each asserted the defect state AS the contract. ' +
          'No scan, for the reason the sibling row gives, and because this arm is the weakest of ' +
          "B2's three mechanisms by the invariant's own admission: a boot check plus a doctor " +
          'check and no type. `behavior_ai_semantic_cache_check.spec.ts` is the other half, ' +
          'asserting that the acknowledged posture is a WARN rather than an info, because the ' +
          'acknowledgement says the host knows and the warning says it is still true.',
      },
      severity: 'high',
      reviewed: '2026-11-24',
      closedBy: '5f40c48',
      why:
        'THE REQUIRES-BLOCK ARM, and the defect is this domain severest pattern: a knob ' +
        'validated, clamped, stored, documented and read by nothing. The similarity tier only ' +
        'runs when `config.ai.embedding` is present, because a shared answer is found by comparing ' +
        'vectors and there is nothing to produce one without it, so a `maxDistance` set with no ' +
        'embedding block is a number the package carries and never consults. The plant is the ' +
        'same shape as its sibling, the arm present and the comparison gone, which is what makes ' +
        'the pair a pair: two relations in one table, two ways to be consulted and refuse nothing.',
    },
  ],
  'D10-I3': [
    {
      id: 'mut.ai_d10_i3_the_cost_block_decides_for_itself',
      pattern: 'D10-I3',
      location: 'packages/ai/src/validate_config.ts',
      anchor: "assertKnownKeys('config.ai.cost', cost, AI_CONFIG_KEY_SPECS.cost)",
      replacement: 'void cost',
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-config-bounds.mjs',
        auditor: 'checkValidatorsConsultAList',
      },
      severity: 'medium',
      reviewed: '2026-11-24',
      closedBy: 'eb1560f',
      why:
        'THE SHIPPED STATE, and it is one of the eleven blocks that had no key walk at all. ' +
        '`cost: { priceBook, currency, maxRequestMicro: 50_000 }`, singular, booted clean: the ' +
        'cap it was meant to set stayed at no cap, and nothing in the deployment could tell a cap ' +
        'somebody turned off from a cap somebody mistyped. What made it invisible is that the ' +
        'seven blocks that DID walk their keys made the file look as though coverage were the ' +
        'rule, when coverage was whatever the last author remembered. `void cost` is the ' +
        'replacement rather than an empty line because rule 3 wants the edit to change the file ' +
        'and the parameter has to stay used for the plant to be the defect and not a compile error.',
    },
    {
      id: 'mut.ai_d10_i3_the_embedding_block_decides_for_itself',
      pattern: 'D10-I3',
      location: 'packages/ai/src/validate_config.ts',
      anchor: "assertKnownKeys('config.ai.embedding', embedding, AI_CONFIG_KEY_SPECS.embedding, {",
      replacement: 'void ((embedding) => embedding)({',
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-config-bounds.mjs',
        auditor: 'checkValidatorsConsultAList',
      },
      severity: 'medium',
      reviewed: '2026-11-24',
      closedBy: 'eb1560f',
      why:
        'THE SECOND SITE, and it is the block the whole rail is ordered around. A swallowed key ' +
        'here leaves no runtime symptom at all, because `authorizeIngestion` is the one host ' +
        'authorization hook whose absence fails OPEN: the ingestion requests succeed, which is ' +
        'what the host expected them to do only for authorized writers, so a typo in that field ' +
        'name is indistinguishable from a deployment that never wired it. The replacement keeps ' +
        'the object literal the real call opens, so the plant removes the WALK and not the lines ' +
        'after it; an edit that deleted the whole call would have been a syntax error rather than ' +
        'a defect, and a mutant that cannot parse tests the planter instead of the guard.',
    },
  ],
  'D10-I5': [
    {
      id: 'mut.ai_d10_i5_the_walk_forgets_what_the_host_asked_for',
      pattern: 'D10-I5',
      location: 'packages/ai/src/routes/mount_gate.ts',
      anchor:
        "  const asked = report.skipped.filter((entry) => named !== 'all' && named.has(entry.operation))",
      replacement: '  void named\n  const asked = report.skipped',
      caughtBy: {
        kind: 'none',
        ticket:
          'The oracle is the case "a skip the host never asked for is silent, which is B5 null ' +
          'mutant" in `security_ai_routes_mount_refusal.spec.ts`, which goes red ALONE under ' +
          'this plant: watched, 22 of 23 passing. The emission matrix’s `happy` arm for ' +
          '`guard.ai_route_mount_incomplete` is the same property a second time, so the matrix ' +
          'reddens too. No scan, because the subject is a value threaded through one function ' +
          'and a rule asserting that `named` is read would hold the shape rather than the rule, ' +
          'which is what two guards in D4 were corrected for.',
      },
      severity: 'medium',
      reviewed: '2026-11-24',
      closedBy: '2c01599',
      why:
        'THE HALF OF B5 THAT MAKES THE DIAGNOSTIC HONEST, AND THE ONE A CARELESS REPAIR DROPS. ' +
        'The defect filed was a mount that registers nothing in silence, and the obvious fix is ' +
        'a warning on every skip. That fix is worse than the silence: a host passing no ' +
        '`operations` gets every operation this version knows about, so a skip there is this ' +
        'package declining to mount a feature the deployment has no opinion on, and warning ' +
        'about it fires at EVERY such deployment. That is the noise that gets guards disabled. ' +
        'The plant keeps the whole diagnostic and removes only the question of whether the host ' +
        'asked, so what it reproduces is a warning that is correct for the operation it names and ' +
        'wrong for everybody who never named one.',
    },
  ],
  'D10-I6': [
    {
      id: 'mut.ai_d10_i6_the_raw_option_reaches_the_sink_again',
      pattern: 'D10-I6',
      location: 'packages/ai/src/routes.ts',
      anchor: '  ;(group as any).use(chain)',
      replacement: '  ;(group as any).use(options.middleware)',
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-route-chain-parsed.mjs',
        auditor: 'checkSinksTakeAParsedChain',
      },
      severity: 'medium',
      reviewed: '2026-11-24',
      closedBy: '1cb3230',
      why:
        'THE SHIPPED LINE, AND THE REASON IT IS SPELLABLE AT ALL IS B6’S OWN WITHDRAWN ' +
        'CLAIM. The invariant first said the parse made this enforced by the type system alone, ' +
        'and that is false: `options` is the function parameter and stays in scope for the whole ' +
        'of `multitenancyAiRoutes`, and the `as any` the router’s typings require is exactly ' +
        'the construct that makes this compile. So the claim is "is not written, at two call ' +
        'sites, by construction, pinned by a scan", and this plant is what pins it. Watched red ' +
        'against the real file with rules 1 and 2 firing together on the same line, which is the ' +
        'scan reading the SINK rather than the source: B6 words its rule as "the raw option may ' +
        'appear only as an argument to the gates", and written that way it is inert after the ' +
        'repair, because the repair passes `options` whole and reads neither member anywhere.',
    },
    {
      id: 'mut.ai_d10_i6_the_entry_predicate_admits_anything',
      pattern: 'D10-I6',
      location: 'packages/ai/src/routes/mount_gate.ts',
      anchor: "  if (typeof value === 'string') return value.length > 0",
      replacement: "  if (typeof value !== 'symbol') return true",
      caughtBy: {
        kind: 'none',
        ticket:
          'The oracle is `security_ai_routes_mount_refusal.spec.ts`, where three cases go red ' +
          'together: the admit-list case iterating `[false, 0, {}, [false], [undefined], ' +
          "[null], [''], [{}], ['auth', false]]`, and the two mount cases asserting " +
          '`middleware_invalid` and `companion_middleware_invalid`. No scan, because the subject ' +
          'is a total function and a rule restating which values it admits would be the ' +
          'enumeration this invariant exists to delete, written a second time where nothing ' +
          'runs it.',
      },
      severity: 'medium',
      reviewed: '2026-11-24',
      closedBy: '1cb3230',
      why:
        'THE DEFECT’S SHAPE RATHER THAN ITS FOUR VALUES, which is what makes this a mutant ' +
        'and not a restatement of the shipped predicate. `isAbsentAiMiddleware` enumerated the ' +
        'values it thought were BAD over a type owned by somebody else, so everything it had not ' +
        'thought of was admitted, and `false` is the one value the option’s own docblock ' +
        'says is not accepted. The plant makes the ENTRY test admit rather than restoring the ' +
        'four-value list, so it reproduces the class instead of the instance: a hand-rolled check ' +
        'over a foreign contract that is wrong by omission. The shipped spec could not have ' +
        'caught either, because it iterated exactly the implementation’s own four values and ' +
        'therefore asserted the predicate’s list back to itself.',
    },
  ],
  'D10-I7': [
    {
      id: 'mut.ai_d10_i7_a_classified_read_quietly_stops_reading',
      pattern: 'D10-I7',
      location: 'packages/ai/src/gateway/ai_companion_controller.ts',
      anchor: '            cap: settings.maxStreamsPerUser,',
      replacement: '            cap: 3,',
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-config-consumers.mjs',
        auditor: 'checkReadRowsNameARealReader',
      },
      severity: 'high',
      reviewed: '2026-11-24',
      closedBy: '59345e2',
      why:
        'THE MUTANT THAT PROVES THE SCAN IS NOT VACUOUS, which matters because 197 of the 200 ' +
        'rows are `kind: "read"` and every one of them is true today. A field with a real ' +
        'consumer losing its read site is the drift this rule exists for, and the stream cap is ' +
        'the honest site to plant it at: ONE read, `settings.maxStreamsPerUser` at the point the ' +
        'limiter is handed its bound. A literal there is precisely how a knob becomes R4, and ' +
        'nothing else in the package would notice, because the cap still exists and the limiter ' +
        'still refuses. THIS IS ALSO THE ROW THE CROSS-TABLE PIN ARGUED ABOUT: the derivation ' +
        'first pointed it at `companion_limiter.ts`, to satisfy decision 4’s module ' +
        'equality, and the scan went red because the limiter never names the field. The two ' +
        'tables name different stages and that equality is refuted.',
    },
    {
      id: 'mut.ai_d10_i7_a_second_classified_read_stops_reading',
      pattern: 'D10-I7',
      location: 'packages/ai/src/gateway/ai_companion_controller.ts',
      anchor:
        '    if (settings.acceptedMediaTypes.size > 0 && !settings.acceptedMediaTypes.has(detected!)) {',
      replacement: '    if (false) {',
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-config-consumers.mjs',
        auditor: 'checkReadRowsNameARealReader',
      },
      severity: 'high',
      reviewed: '2026-11-24',
      closedBy: '59345e2',
      why:
        'THE SECOND SITE, AND IT IS A DIFFERENT ROW ON PURPOSE. Decision 4 names `enabled`, ' +
        '`payloadMaxBytes` and `acceptedMediaTypes` as carrying the same divergence risk as the ' +
        'field the rail argued about, and says in those words that a pin written to one key ' +
        'would not see them, so the corpus should not plant twice on one key either. This is ' +
        'also the only companion field whose single read site is a WHOLE PREDICATE rather than ' +
        'an argument: `if (false)` leaves a reachable branch the compiler accepts and removes ' +
        'the media-type gate on the one route in this package that carries no principal. ' +
        '`payloadMaxBytes` was the field B7 names for this mutant and it has TWO read sites, so ' +
        'planting one leaves the other and the scan stays green, which is measured rather than ' +
        'assumed: a single-site plant there does not fire.',
    },
  ],
} as const satisfies Record<string, readonly Mutant[]>
