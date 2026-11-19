import type { Mutant } from '../closed_patterns.js'

/**
 * D6, the audit chain. One pattern has mutants today, `D6-I4`, the planned monotonic checkpoint.
 *
 * ## WHY THE PATTERN WITH THE LOWEST SEVERITY IN THE RAIL IS THE FIRST ONE HERE
 *
 * `D6-I4` is the only `low` in the pack and cluster 1 raised it to high, which is the whole shape of
 * this rail: the mark an incremental verify SEEDS FROM could be lowered by `tenant:ai:audit:archive
 * --to <an old date>`, a documented operator action. Anchor a tamper detector to that mark first and
 * the two-step erasure gets CHEAPER rather than harder. So the fix order puts it before the anchored
 * verify, and the corpus follows the fix order rather than the severities.
 *
 * ## THE TWO MUTANTS ARE THE TWO HALVES OF A FIX THAT HAD TO BE WHOLE, AND ONLY ONE IS SCANNABLE
 *
 * The first is the SUBSTRING MUTANT MADE REAL, and it is the reason `09-audit-chain.md` deletes the
 * first design's mutant rather than keeping it. That one was an SQL-substring assertion in a spec,
 * and `security_ai_audit_reader.spec.ts` is still that shape: it asserts the statement carries
 * `on conflict` and the right bindings, and it stays perfectly green against
 * `WHERE EXCLUDED.last_seq > 0`, which rewinds every mark above zero while carrying every word such
 * a test looks for. A substring cannot read a comparison. So the plant is exactly that line, and
 * what catches it is `check-ai-checkpoint-monotonic.mjs` rule 1, which locates the comparison and
 * reads its RIGHT-HAND side: it must be the stored row's own column through the alias the INSERT
 * declares, never a constant, a bind or `EXCLUDED` on both sides.
 *
 * The second is the WEAKER COMPARISON on the OTHER table, `>=` for `>`, and it is what makes rule
 * 1's floor meetable from two sites rather than one. A `>=` admits an equal seq, so the row is
 * rewritten and `replicated_at` moves: the one column an operator reads to answer "when did this
 * last move" then reports a move that did not happen. The two upserts are two tables with two
 * column names, and a rule that only knew the retention one would have left the replication mark
 * guarded by nothing, which is why both rows drive the same auditor and neither is a copy of the
 * other.
 *
 * WHAT NEITHER MUTANT CAN PLANT is the review's finding 14, that the SQL clause ALONE makes the fix
 * worse than the defect: with only the clause the rewinding UPDATE is filtered out, no row changes,
 * the write resolves, and the command still prints "checkpoint advanced to seq N", so the operator
 * holds a receipt for something that did not happen. That half is a `Record` over the plan kinds and
 * a three-member write outcome, and planting it means deleting a `Record` entry, which does not
 * COMPILE rather than running wrong. A compile error cannot be a mutant here, because every mutant
 * in this corpus is planted into a source the gate reads as text; the acceptance criterion for that
 * half is the compile mutant `09-audit-chain.md` section 6 names, run by hand against
 * `npm run gate -- ai`, and the unit case asserting an equal candidate is `noop`.
 *
 * ## RULE 6 CHANGED IN THE COMMIT THAT ADDED THESE, AND IT CHANGED DOWNWARD
 *
 * Both rows name `e420c68` in `closedBy`, and the census row they sit under, `ai_audit_reader.ts:306`,
 * is OPEN: its anchor is the `ON CONFLICT ... DO UPDATE SET last_seq = EXCLUDED.last_seq` line
 * itself and the repair ADDS a line beneath it, so rule 2 of the anchor gate forbids closing it.
 * That row is the first in the census to carry `repairedBy`, a field added for exactly this and
 * owed nine times before it.
 *
 * Implementing rule 6's own docblock sentence, "a mutant on a closed location must carry that row's
 * `closedBy`", turned TEN of the 48 existing mutants red and proved the sentence false in two ways:
 * eight are anchored in files whose census rows are all open, because a repair's SITE and a filed
 * LOCATION are different things, and two name the commit that repaired THEIR defect while the rows
 * in their file were closed by commits that closed other patterns. The rule now resolves the commit
 * with `git cat-file` instead, which is what it can honestly check.
 */
export const D6_MUTANTS = {
  'D6-I4': [
    {
      id: 'mut.ai_d6_i4_the_guard_compares_against_a_constant',
      pattern: 'D6-I4',
      location: 'packages/ai/src/services/ai_audit_reader.ts',
      anchor: '        `WHERE EXCLUDED.last_seq > cp.last_seq`,',
      replacement: '        `WHERE EXCLUDED.last_seq > 0`,',
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-checkpoint-monotonic.mjs',
        auditor: 'checkUpsertsAreGuarded',
      },
      why:
        'The substring mutant made real, and the reason the first design of this invariant deletes ' +
        'its own mutant rather than keeping it. `WHERE EXCLUDED.last_seq > 0` carries every word an ' +
        'SQL-substring assertion looks for and rewinds every mark above zero, so a spec of that ' +
        'shape stays green over it; `security_ai_audit_reader.spec.ts` is that shape today. What ' +
        'catches it reads the comparison rather than counting one: the right-hand side must be the ' +
        "stored row's own column through the alias the INSERT declares.",
      severity: 'low',
      reviewed: '2026-11-19',
      closedBy: 'e420c68',
    },
    {
      id: 'mut.ai_d6_i4_an_equal_candidate_advances',
      pattern: 'D6-I4',
      location: 'packages/ai/src/services/ai_audit_reader.ts',
      anchor: '      `WHERE EXCLUDED.last_replicated_seq > cp.last_replicated_seq`,',
      replacement: '      `WHERE EXCLUDED.last_replicated_seq >= cp.last_replicated_seq`,',
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-checkpoint-monotonic.mjs',
        auditor: 'checkUpsertsAreGuarded',
      },
      why:
        'The OTHER table, and the weaker comparison. A `>=` admits an equal seq, which rewrites the ' +
        'row and moves `replicated_at`, so the one column an operator reads to answer "when did ' +
        'this last move" reports a move that did not happen. It is also the half that makes rule ' +
        "1's floor meetable from two sites rather than one: the two upserts are two tables with two " +
        'column names, and a rule that only knew the retention one would have left the replication ' +
        'mark guarded by nothing.',
      severity: 'low',
      reviewed: '2026-11-19',
      closedBy: 'e420c68',
    },
  ],
} as const satisfies Readonly<Record<string, readonly [Mutant, ...Mutant[]]>>
