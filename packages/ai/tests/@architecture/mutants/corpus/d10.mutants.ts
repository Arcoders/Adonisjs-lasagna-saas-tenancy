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
