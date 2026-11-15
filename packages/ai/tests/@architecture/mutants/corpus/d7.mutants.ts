import type { Mutant } from '../closed_patterns.js'

/**
 * D7, the compliance and erasure rail. One pattern, D7-I5, and it is the rail's own root.
 *
 * The repair is `dc8f26f`: four hand-written purge sequences and the four `#gateOpen` calls that
 * followed the epoch rotation become one declared table, `AI_PURGE_STORES`, which the runner
 * iterates. These rows are the commit after it, for the reason D1-I1 already measured and wrote
 * down: the ledger asks that a rail write its pattern's mutant IN the commit that repairs it, and
 * `closedBy` names a commit, which a commit cannot do for itself. The window is one commit long and
 * the debt ledger is exact inside it.
 *
 * ## THIS MUTANT'S ORACLE IS A SPEC, AND `kind: 'none'` IS THE TRUTH RATHER THAN A SHRUG
 *
 * `requires: ['epoch']` on the `action_ledger` descriptor reproduces the shipped defect exactly: a
 * `backoffice` delete waiting on the cache-epoch rotation, so one Redis blip during a tenant
 * deletion abandons the rows permanently in a SHARED schema the tenant-schema drop does not reach.
 * No scanner catches it, and that was MEASURED rather than assumed: with the plant in,
 * `check-ai-purge-covers-stores.mjs` stays green, because `epoch` genuinely is in both plans and is
 * genuinely reachable, so its reachability walk has nothing to report. What goes red is
 * `security_backoffice_erasure_survives_a_redis_outage.spec.ts`, by absolute per-row verdict on both
 * the operator path and the lifecycle path, plus the rewritten behaviour spec and the
 * residency rule in `ai_purge_plan_is_total.spec.ts`. Five oracles, five AssertionErrors, none of
 * them a crash, which is the check D4 learned to make after a mutant reddened by TypeError.
 *
 * A SECOND PLANT OF THE SAME PATTERN *IS* CAUGHT BY A SCANNER AND IS DELIBERATELY NOT HERE.
 * Setting the descriptor's `run.tenant` cell to `null` makes `check-ai-purge-covers-stores.mjs` red
 * on both plans with "action_ledger is not in this plan at all", which is literally how the action
 * ledger went un-purged for its whole life. It is excluded because driving it from this corpus
 * needs an exported auditor shaped for the planter's `{ path, source }` list, and the rule it
 * reddens reads the migration stubs as well as the service, so the auditor would be a second
 * judgement written for the corpus rather than the one the guard ships. It was planted twice and
 * watched red twice, once before and once after prettier moved the indentation the parser's anchors
 * depend on, and both runs are recorded in `dc8f26f`'s message.
 *
 * ## WHAT THE PLANT FOUND IN THE INSTRUMENT, which is worth more than the mutant
 *
 * The first version of that scanner rule reported OK over the planted `null` cell. The comment
 * explaining WHY a cell is null sits between the value and the next key, so the comparison ended up
 * reading prose instead of the value. The plant SURVIVED, and a surviving plant means suspect the
 * witness before the fix. Comments are blanked before parsing now.
 */
export const D7_MUTANTS = {
  'D7-I5': [
    {
      id: 'mut.ai_d7_i5_backoffice_delete_behind_the_epoch_gate',
      pattern: 'D7-I5',
      location: 'packages/ai/src/services/ai_compliance_service.ts',
      // Anchored on the store's own key as well as its fields: `residency: 'backoffice'` with
      // `requires: []` is also true of the `feedback` descriptor, so the key is what makes this
      // exactly one match, and the newlines are part of the anchor so a shorter line containing
      // it as a substring cannot take the edit.
      anchor: "action_ledger: {\n    residency: 'backoffice',\n    requires: [],",
      replacement: "action_ledger: {\n    residency: 'backoffice',\n    requires: ['epoch'],",
      caughtBy: {
        kind: 'none',
        ticket:
          'The oracle is a spec and not a scanner, measured with this planted ALONE: ' +
          'check-ai-purge-covers-stores.mjs stays GREEN, because `epoch` is in both plans and is ' +
          'reachable, so its walk has nothing to report; and five oracles redden, the residency ' +
          "rule in ai_purge_plan_is_total.spec.ts, the behaviour spec's step list, and all three " +
          'cases of security_backoffice_erasure_survives_a_redis_outage.spec.ts. A scanner rule ' +
          'holding what those specs hold would be the redundant device this bundle punishes.',
      },
      severity: 'high',
      reviewed: '2026-11-15',
      closedBy: 'dc8f26f',
      why:
        'Findings 1007 and 1013. The shipped service ran the cache-epoch rotation and then one ' +
        '`if (!gateOpen) return`, so the stores it protected were whichever ones were written ' +
        'below that line, and both `backoffice` deletes were. `backoffice` is SHARED, so unlike a ' +
        'tenant schema it is not carried away by `tenant:purge-expired`: a row keyed by ' +
        '`tenant_id` there outlives the tenant exactly the way a Redis key does, and forever. On ' +
        'the lifecycle path the loss is permanent, because by the time `autoPurge` runs the ' +
        'schema is already dropped and a per-tenant re-run has nothing left to re-run against. ' +
        'The precondition is per store and declared now, and the judgement it encodes is written ' +
        'once in the table: the epoch rotation is required by the stores whose content a cached ' +
        'answer can quote, which is memory, companion sessions and embeddings, and not by the ' +
        'correction and control records no answer quotes.',
    },
    {
      id: 'mut.ai_d7_i5_feedback_delete_behind_the_epoch_gate',
      pattern: 'D7-I5',
      location: 'packages/ai/src/services/ai_compliance_service.ts',
      anchor: "feedback: {\n    residency: 'backoffice',\n    requires: [],",
      replacement: "feedback: {\n    residency: 'backoffice',\n    requires: ['epoch'],",
      caughtBy: {
        kind: 'none',
        ticket:
          'Same oracle as its sibling and measured the same way, planted ALONE rather than ' +
          'together: check-ai-purge-covers-stores.mjs stays green, and the same five oracles redden, ' +
          "the residency rule in ai_purge_plan_is_total.spec.ts, the behaviour spec's step list, and " +
          'all three cases of security_backoffice_erasure_survives_a_redis_outage.spec.ts.',
      },
      severity: 'high',
      reviewed: '2026-11-15',
      closedBy: 'dc8f26f',
      why:
        "THE DEFECT'S SECOND STORE, and the reason this pattern has two sites rather than a declared " +
        'floor exception. The single `if (!gateOpen) return` blocked BOTH backoffice deletes, so ' +
        '`backoffice.ai_extraction_feedback` was abandoned by a Redis blip on exactly the same terms ' +
        'as the action ledger, and the analysis names both descriptors in its own mutant. Keeping ' +
        'them as two rows is what makes the pattern falsifiable per store: repairing one and leaving ' +
        'the other is a state the corpus can express and a one-row pattern could not.',
    },
  ],
} as const
