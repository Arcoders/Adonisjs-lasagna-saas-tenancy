import type { Mutant } from '../closed_patterns.js'

/**
 * D4-I7 (T7), reversed by the user's decision of 2026-11-12: the action ledger holds tenant
 * content BY DECISION, so it carries a principal and joins per-user erasure.
 *
 * ## THE MUTANT IS NOT AT THE FILED LOCATION, AND THAT IS THE MEASUREMENT
 *
 * T7's census rows are `tool_executor.ts:346` and `:351`, where `settle` writes the handler's
 * output into `result`. Those lines are UNCHANGED and the rows stay OPEN, because the repair does
 * not move them: it makes the claim the column sits under true and makes the erasure reach the
 * table. That is the floor-in-both-directions the bundle already records about its closed count, met
 * from the direction nobody had hit yet, a repair that leaves its line quiet. A mutant at those
 * lines would therefore have to re-write the `settle` call, which is not where the defect lives any
 * more.
 *
 * So the mutant sits where the judgement lives, which is the purge descriptor, in a file the census
 * names. Rule 6 wants the census to NAME the location and `closedBy` to be present; it does not
 * require the row to be the one the mutant reproduces, and this docblock is the reason that matters
 * here rather than a technicality to lean on.
 *
 * ## IT REPRODUCES THE SHIPPED SHAPE EXACTLY, AND MY FIRST ORACLE WOULD HAVE MISSED IT
 *
 * `holdsPrincipalData: false` with a null `run.user` cell IS what shipped: a store carrying the
 * handler's output under a docblock asserting the rows held no PII, with no per-user delete and
 * nothing able to notice, so an erasure completed, reported `ok` and left the row behind.
 *
 * The first version of `ai_purge_plan_is_total.spec.ts`'s rule only refused `true` with a null
 * cell, so this mutant SURVIVED it: the flag is a self-declared judgement, and a wrong declaration
 * defeats a rule written over the declaration. Found by asking what mutant would live rather than
 * by reading the rule. The three stores are named in the spec now, at the price of a list somebody
 * has to edit on purpose, which is the price this bundle prefers.
 */
export const D4_I7_MUTANTS = {
  'D4-I7': [
    {
      id: 'mut.ai_d4_i7_ledger_declares_no_principal_data',
      pattern: 'D4-I7',
      location: 'packages/ai/src/services/ai_compliance_service.ts',
      anchor:
        '    holdsPrincipalData: true,\n' +
        '    run: {\n' +
        '      tenant: (deps, sel) => deps.actionLedger.purgeTenant(sel.tenant.id),',
      replacement:
        '    holdsPrincipalData: false,\n' +
        '    run: {\n' +
        '      tenant: (deps, sel) => deps.actionLedger.purgeTenant(sel.tenant.id),',
      caughtBy: {
        kind: 'none',
        ticket:
          'The oracle is a named-store assertion in ai_purge_plan_is_total.spec.ts and not a ' +
          'scanner, measured: with this planted the principal-data case reddens, and it reddens ' +
          'only because the three stores are named. The filtered form of the rule, which refused ' +
          '`true` with a null cell, let this through, because the flag is a judgement and a wrong ' +
          'declaration defeats a rule written over the declaration. No scan can do better: ' +
          'whether a column holds a person data is not derivable from a schema.',
      },
      severity: 'high',
      reviewed: '2026-11-15',
      closedBy: '34a78cb',
      why:
        "The `result` column holds the handler's own output, unredacted, and the ledger declared " +
        'itself free of personal data while doing it. That was false and harmless at the same ' +
        'time, because nothing read the column; the replay hand-back supplies the reader, so the ' +
        'content reaches the principal who approved the action and the rows are that person data ' +
        'for as long as they exist. Declaring otherwise is how a per-user erasure comes to ' +
        'complete, report `ok`, and leave a row still disclosing that output to any request ' +
        'presenting the still-live token.',
    },
    {
      id: 'mut.ai_d4_i7_per_user_purge_does_not_reach_the_ledger',
      pattern: 'D4-I7',
      location: 'packages/ai/src/services/ai_compliance_service.ts',
      anchor:
        '      user: (deps, sel) => deps.actionLedger.purgeUser(sel.tenant.id, sel.principalHashes),',
      replacement: '      user: null,',
      caughtBy: {
        kind: 'none',
        ticket:
          'Two oracles, measured together and separately: the principal-data case in ' +
          'ai_purge_plan_is_total.spec.ts, and `a companion step is emitted even when the ' +
          'principal has no embeddings to erase` in behavior_ai_compliance_service.spec.ts, which ' +
          'asserts the per-user step list and the HASH the ledger seam received. No scanner: the ' +
          'cell is a function in a data table and the question is which erasure reaches which ' +
          'store, which the plan spec answers by reading the table the service iterates.',
      },
      severity: 'high',
      reviewed: '2026-11-15',
      closedBy: '34a78cb',
      why:
        'THE SECOND SITE AND THE SAME DEFECT FROM THE OTHER SIDE, which is why this pattern has ' +
        'two rather than a declared floor exception: one plants the wrong judgement and one plants ' +
        'the missing delete, and a repair that fixed only the judgement would leave the rows ' +
        'exactly as unreachable as before. This is the cell that was `null` when the gap was ' +
        'filed at `ai_compliance_service.ts:219`, and the spec comment beside it recorded the gap ' +
        'as the contract: "neither table has a principal column, so per-user erasure has nothing ' +
        'to target in them".',
    },
  ],
} as const
