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
} as const satisfies Record<string, readonly Mutant[]>
