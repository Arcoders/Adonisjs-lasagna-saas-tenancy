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
 * ## D6-I2 AND D6-I3 PLANT AT THE FILED SITE TOO, AND BOTH SHOW WHAT A PLANT CANNOT REACH
 *
 * Their repairs extracted the fold into `audit_chain_verify.ts` and the paged reads into
 * `audit_chain_read.ts`, neither of which existed when the round was taken, so no location can ever
 * name them: the same rule 6 problem as D6-I1 below, for the third time in this rail. Planting at
 * the writer is better than a compromise here, because the defect WAS the writer doing these two
 * things, and each plant also makes the compile force's own boundary visible. The writer still
 * holds a client, so an unbounded SELECT there is expressible and only the SCAN refuses it; the
 * same read inside the fold's module does not compile at all, which is a property no mutant in this
 * corpus can demonstrate, since a compile error cannot be planted into a source the gate reads as
 * text.
 *
 * ## D6-I1 IS RULE 6'S OTHER PROBLEM, THE ONE D4-I2 MEASURED FIRST
 *
 * A1 repaired three locations by EXTRACTING every query-parameter read into a new module,
 * `audit/audit_query.ts`, and a mutant's location must be a file the anchor census names. The new
 * module did not exist when the round was taken, so no location can ever name it: the repaired code
 * is unreachable to this corpus by construction. That is the case D4-I2 hit first and recorded in
 * its own docblock, and the answer taken then was to plant at the FILED site instead.
 *
 * Here that is strictly better rather than a compromise. The defect was the controller deciding for
 * itself what a parameter means, and the filed site is the controller, so the plant restores the
 * general form of the finding at the address the finding was measured at: a hand-built filter
 * reading `ctx.request.input('op')` in the controller, exactly what all nine sites used to do.
 * `check-ai-audit-query-parser.mjs` rule 1 catches it, with no allowlist to add the controller to,
 * which is the property A1 says the invariant does not exist without.
 *
 * ONE MUTANT AND NOT TWO, DELIBERATELY. The pattern is medium, so rule 4's two-site floor does not
 * apply to it, and the second plant worth having cannot be one: the brand's re-widening is a COMPILE
 * error, and a compile error cannot be a mutant in a corpus that plants text into a source the gate
 * reads. That half is the gate mutant `09-audit-chain.md` section 6 names, run by hand against
 * `npm run gate -- ai`, and it was watched: branding `AiAuditQueryFilter.from` turned both audit
 * commands red in the same run, which is how this invariant reached them at all.
 *
 * Implementing rule 6's own docblock sentence, "a mutant on a closed location must carry that row's
 * `closedBy`", turned TEN of the 48 existing mutants red and proved the sentence false in two ways:
 * eight are anchored in files whose census rows are all open, because a repair's SITE and a filed
 * LOCATION are different things, and two name the commit that repaired THEIR defect while the rows
 * in their file were closed by commits that closed other patterns. The rule now resolves the commit
 * with `git cat-file` instead, which is what it can honestly check.
 */
export const D6_MUTANTS = {
  'D6-I7': [
    {
      id: 'mut.ai_d6_i7_the_digest_is_minted_outside_the_seam',
      pattern: 'D6-I7',
      location: 'packages/ai/src/gateway/ai_chat_controller.ts',
      anchor: '    const principalHash = auditPrincipalMac(tenant.id, principal)',
      replacement:
        "    const principalHash = createHash('sha256')" +
        ".update(principal ?? '', 'utf8').digest('hex') as PrincipalMac",
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-principal-mac.mjs',
        auditor: 'checkBrandsAreMinted',
      },
      severity: 'medium',
      reviewed: '2026-11-19',
      closedBy: 'aacc143',
      why:
        'THE PLANT A7 NAMES BY HAND, in the file A7 names. The brand closes the path the review ' +
        'found underneath the rename: any caller can compute a bare digest in its own file and ' +
        'hand it to the row, which the writer binds raw and hashes into the chain, and nothing in ' +
        'the writer can tell a MAC from a digest. The bare assignment is a COMPILE error, which ' +
        'cannot be planted into a source the gate reads as text, so the mutant is the cast that ' +
        'makes it compile: `as PrincipalMac`. That is the one thing a brand cannot refuse, and it ' +
        'is why the invariant does not exist without the scan. Rule 1 holds it in both ' +
        'directions, so a seam that mints nothing is a finding too.',
    },
    {
      id: 'mut.ai_d6_i7_the_erasure_asks_with_todays_digest',
      pattern: 'D6-I7',
      location: 'packages/ai/src/services/ai_compliance_service.ts',
      anchor: '          deps.vectorStore.deleteByActor(sel.tenant, sel.principalHashes)',
      replacement:
        '          deps.vectorStore.deleteByActor(sel.tenant, [' +
        'auditPrincipalMac(sel.tenant.id, sel.rawPrincipal)])',
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-principal-mac.mjs',
        auditor: 'checkSelectorIsTheSet',
      },
      severity: 'high',
      reviewed: '2026-11-19',
      closedBy: 'aacc143',
      why:
        "THE FAIL-OPEN A7's FIX-ORDER ROW IS ABOUT, and the reason the scheme landed before the " +
        "algorithm. This replacement TYPECHECKS: a one-member array of today's digest satisfies " +
        '`readonly string[]` exactly as the selector set does, and it erases one generation of ' +
        'rows while the summary reports ok. That is worse than the correlation defect A7 closes, ' +
        'because a right-to-erasure request answered with success over rows that are still there ' +
        'is a compliance failure nobody has a signal for. Caught by rule 5 rather than by a ' +
        'spec, and the reason is worth the sentence: a unit spec asserting the argument would ' +
        'agree with any list the service passes, and the real-store spec would need a row ' +
        'written under a derivation this process no longer uses.',
    },
  ],
  'D6-I6': [
    {
      id: 'mut.ai_d6_i6_the_anchor_catch_goes_silent_again',
      pattern: 'D6-I6',
      location: 'packages/ai/src/services/ai_audit_writer.ts',
      anchor:
        "      emitAiGuardEvent('guard.ai_audit_anchor_failed', {\n" +
        '        tenantId: entry.tenantId,\n' +
        '        metadata: {\n' +
        '          op: entry.op,\n' +
        '          attempted: 0,',
      replacement: '      /* anchoring is best-effort */\n      void entry',
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-chain-verify.mjs',
        auditor: 'checkAnchorCatchIsNotSilent',
      },
      why:
        'The silence, restored where it shipped: the catch that fires when the registry will not ' +
        'answer becomes a comment and nothing else, which is the exact text that was there. The ' +
        'comment was TRUE, since anchoring IS best-effort; what was wrong is that three failures ' +
        'read as success, and a permanently broken destination was invisible on any deployment ' +
        'without an OTel SDK because both throws reaching that wrapper escape the kernel telemetry ' +
        'span. The SHIPPED guard stays green against this plant, which A6 predicted and this pass ' +
        'measured rather than read.',
      severity: 'medium',
      reviewed: '2026-11-19',
      closedBy: '583d0ab',
    },
  ],
  'D6-I5': [
    {
      id: 'mut.ai_d6_i5_the_cost_is_bound_raw',
      pattern: 'D6-I5',
      location: 'packages/ai/src/services/ai_audit_writer.ts',
      anchor: '    estimated_cost_micros: auditNullableInt(entry.estimatedCostMicros),',
      replacement: '    estimated_cost_micros: entry.estimatedCostMicros as unknown as AuditBind,',
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-chain-verify.mjs',
        auditor: 'checkBindBrandIsMinted',
      },
      why:
        'The shipped line, restored through the only spelling the brand leaves: a cast. The ' +
        'fold hashed `Math.trunc(12.5)` and this line bound `12.5` into a bigint column, so the ' +
        'row verified against a value the database never saw and the next walk read it as ' +
        'tampering, on a deployment nobody had touched. Without the cast it does not compile, ' +
        'which is the half no mutant in this corpus can show: a compile error cannot be planted ' +
        'into a source the gate reads as text, so that half was watched by hand against ' +
        '`npm run gate -- ai`.',
      severity: 'high',
      reviewed: '2026-11-19',
      closedBy: '2d5e93e',
    },
  ],
  'D6-I2': [
    {
      id: 'mut.ai_d6_i2_the_writer_mints_its_own_verdict',
      pattern: 'D6-I2',
      location: 'packages/ai/src/services/ai_audit_writer.ts',
      anchor: '  async append(unbounded: AiAuditRow): Promise<AiAuditEntry> {',
      replacement:
        '  async verify(): Promise<{ verdict: string }> {\n' +
        '    const forged = { anchoredTenants: 1, sources: [], reachedThrough: new Map() } as AnchorReconciliation\n' +
        "    return { verdict: 'intact', reconciliation: forged }\n" +
        '  }\n' +
        '\n' +
        '  async append(unbounded: AiAuditRow): Promise<AiAuditEntry> {',
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-chain-verify.mjs',
        auditor: 'checkAnchorBrandsAreMinted',
      },
      why:
        'THE REVIEW’S FATAL FINDING, restored through the only spelling the brand leaves. The ' +
        'first design specified the anchor as a plain structural interface, and this very class ' +
        'held the fold with its own `prevTenant`, `prevSeq` and `prevChecksum`, so it could ' +
        'synthesize its own evidence, typecheck, and reproduce the exact false green with the named ' +
        'boundary guard still passing because the member was PRESENT and merely a lie. With the ' +
        'brand the only way back is a cast, which is what this plants and what the scan refuses ' +
        'outside the one minting module.',
      severity: 'high',
      reviewed: '2026-11-19',
      closedBy: '5ed2ee9',
    },
  ],
  'D6-I3': [
    {
      id: 'mut.ai_d6_i3_the_unbounded_chain_read_comes_back',
      pattern: 'D6-I3',
      location: 'packages/ai/src/services/ai_audit_writer.ts',
      anchor:
        '  async #appendChained(client: AuditQueryClient, row: AiAuditRow): Promise<AiAuditEntry> {',
      replacement:
        '  async readEverything(client: AuditQueryClient): Promise<unknown> {\n' +
        '    return client.rawQuery(\n' +
        '      `SELECT ${AI_AUDIT_COLUMNS.join(", ")} FROM ${this.#table} ORDER BY tenant_id ASC, seq ASC`\n' +
        '    )\n' +
        '  }\n' +
        '\n' +
        '  async #appendChained(client: AuditQueryClient, row: AiAuditRow): Promise<AiAuditEntry> {',
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-chain-verify.mjs',
        auditor: 'checkChainReadsDeclareKinds',
      },
      why:
        'The verbatim shape of the read this rail is filed against, re-added to the file it was ' +
        'filed in: a 26-column SELECT over the whole chain with no bound at all. A3 calls this the ' +
        'scan’s known-bad fixture and says to copy it from the file it guards, which is what ' +
        'this is. It also shows what the compile force does NOT reach: the writer still holds a ' +
        'client, so a read HERE is expressible and only the scan refuses it, where the same read in ' +
        'the fold’s module does not compile at all.',
      severity: 'high',
      reviewed: '2026-11-19',
      closedBy: '5ed2ee9',
    },
  ],
  'D6-I1': [
    {
      id: 'mut.ai_d6_i1_the_controller_reads_a_parameter_of_its_own',
      pattern: 'D6-I1',
      location: 'packages/ai/src/gateway/ai_audit_controller.ts',
      anchor: '    const result = await this.deps.reader.query(parseAuditQuery(ctx, tenant.id))',
      replacement:
        "    const op = ctx.request.input('op')\n" +
        '    const result = await this.deps.reader.query({ tenantId: tenant.id, op })',
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-audit-query-parser.mjs',
        auditor: 'checkInputIsCornered',
      },
      why:
        'The general form of the finding at the address it was measured at: the controller deciding ' +
        'for itself what a parameter means. All nine reads used to live here, and the one this ' +
        'restores is the one whose value was DROPPED when it arrived as an array, so the query ran ' +
        'unfiltered and answered 200 with every row in the tenant trail. There is no allowlist to ' +
        'add the controller to, which is the property A1 says the invariant does not exist without.',
      severity: 'medium',
      reviewed: '2026-11-19',
      closedBy: 'd35b7a5',
    },
  ],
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
