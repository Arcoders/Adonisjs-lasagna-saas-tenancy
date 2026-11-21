import type { Mutant } from '../closed_patterns.js'

/**
 * D9, the idempotency seam. One pattern has a mutant today, `D9-I1`, and only HALF of it does.
 *
 * ## THE PATTERN IS TWO LOCATIONS AND THIS IS ONE OF THEM, which the row says so nobody reads the
 * ## count as the invariant landing
 *
 * D9-I1 files `:1096`, the purge's epoch read-back, and `:514`, the store seam whose `set` returns
 * `void` over a cache that swallows L2 failures. B3 repaired the first and left the second alone on
 * purpose: the read half needed a mode in sol, which is what B3 landed, and the write half needs
 * `setShared`, which needs a caller that consumes a write tier and is D9's own work. So this file
 * moves `patternsWithMutant` by one while D9-I1 keeps an open, filed defect, and the debt ledger's
 * count means "this pattern has at least one mutant" rather than "this pattern is covered". The
 * corpus has no way to say "half a pattern" and inventing one would be a vocabulary nobody asked
 * for; the row saying it is the mechanism available.
 *
 * ## WHY THE PLANT IS THE OLD LINE RATHER THAN A WEAKENING OF THE NEW ONE
 *
 * The defect was not a wrong comparison or a missing guard. It was that the question was asked of
 * the wrong tier: `bumpEpoch` confirmed its own rotation with a `local-first` read, which is
 * answered by the L1 entry the `set` on the line above had just written, so the confirmation was
 * true for every store in every state including a dead one. Restoring that is therefore the whole
 * defect and nothing less, and it is expressible as text because the old shape still compiles: the
 * local read answers `string | undefined | null`, and wrapping it in `{tier: 'shared', value}` is
 * exactly the lie the repair removed, which is that a value this process holds says anything about
 * what the other processes can see.
 *
 * ## WHAT CATCHES IT IS A SPEC AND NOT A SCAN, and that is declared rather than papered over
 *
 * `caughtBy` is `none`, which here means no exported auditor under `scripts/` reads this line. The
 * first case of `security_idempotency_epoch_readback.spec.ts` goes red with this planted, watched on
 * 2026-11-20, and that case exists because the three cases that stood there before it were green
 * over the shipped defect: all three drove the gate with a store whose `get` does not reflect its
 * own `set`, a state the real wiring cannot be in. A rule that held "a fail-closed confirmation is a
 * shared-tier read" would belong to CTR-09 in sol rather than to this package, since the mode and
 * the stack that serves it are the kernel's.
 */
export const D9_MUTANTS = {
  'D9-I1': [
    {
      id: 'mut.ai_d9_i1_the_purge_confirms_from_its_own_memory',
      pattern: 'D9-I1',
      location: 'packages/ai/src/gateway/idempotency.ts',
      anchor: '    const confirmed = await this.#store.getShared(tenantId, EPOCH_KEY)',
      replacement:
        '    const local = await this.#store.get(tenantId, EPOCH_KEY)\n' +
        "    const confirmed: AiSharedRead = { tier: 'shared', value: local ?? null }",
      caughtBy: {
        kind: 'none',
        ticket:
          'the witness and not a scan: the first case of `security_idempotency_epoch_readback.spec.ts` goes red with this planted, watched on 2026-11-20, and no exported auditor under `scripts/` reads this line. A rule holding that a fail-closed confirmation must be a shared-tier read is CTR-09 work in sol, where the mode and the stack that serves it live, rather than this package',
      },
      severity: 'high',
      reviewed: '2026-11-20',
      closedBy: '11d01cd',
      why:
        'THE PURGE GATE CERTIFYING ITSELF, which is round 1 location 61 and the reason B3 exists. ' +
        '`bumpEpoch` rotates a tenant idempotency epoch so every cached AI answer becomes ' +
        'unreachable, and it confirmed the rotation by reading the epoch back. Both halves ran ' +
        'against this process own memory: measured on `bentocache@1.6.1`, a remote fault is ' +
        'swallowed into a fallback exactly when the stack has a local layer, so with Redis down the ' +
        '`set` RESOLVED having landed in one process, and the read-back asked for `local-first` and ' +
        'was answered by that entry. So a compliance erasure reported success while every other pod ' +
        'went on serving pre-purge answers under the old epoch. The plant is the old line restored, ' +
        'because the defect was the tier the question was asked of and not the shape of the check.',
    },
    {
      id: 'mut.ai_d9_i1_the_fail_closed_write_has_no_detector',
      pattern: 'D9-I1',
      location: 'packages/ai/src/gateway/idempotency.ts',
      anchor:
        "      'fail-closed': async (store, tenantId, key, payload, ttlMs) => {\n" +
        '        const landed = await store.setShared(tenantId, key, payload, ttlMs)',
      replacement:
        "      'fail-closed': async (store, tenantId, key, payload, ttlMs) => {\n" +
        '        await store.set(tenantId, key, payload, ttlMs)\n' +
        "        const landed: AiSharedWrite = { tier: 'shared' }",
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-idempotency-one-namespace.mjs',
        auditor: 'checkSharedTierCallers',
      },
      severity: 'high',
      reviewed: '2026-11-20',
      closedBy: '1083b0e',
      why:
        'THE OTHER HALF OF THE PATTERN, and the one the floor exception existed for. `:514` is the ' +
        'store seam whose `set` resolves `void` over a cache measured to swallow a dead shared ' +
        'layer when it has a local one to fall back on, so a fail-closed write had no failure ' +
        'detector at all: a `saveDurable` that told a client to come back may have kept the answer ' +
        'in one pod memory. This plant is that shape wearing the new type, which is the only way ' +
        'to express it now that the arms are selected out of a `Record`: the fail-closed arm writes ' +
        'through the void-returning `set` and then names the verdict itself. WHAT CATCHES IT IS THE ' +
        'DIRECTION OF THE RULE THAT FORBIDS NOTHING, which is worth more than the plant: ' +
        '`check-ai-idempotency-one-namespace` holds its census of shared-tier callers in BOTH ' +
        'directions, so an admitted member that STOPS calling is red. A rule that only forbade ' +
        'extra callers would have gone green here, because the plant removes a call rather than ' +
        'adding one, and that is exactly how a census outlives its subject.',
    },
    {
      id: 'mut.ai_d9_i1_the_fail_closed_read_disagrees_with_its_writer',
      pattern: 'D9-I1',
      location: 'packages/ai/src/gateway/idempotency.ts',
      anchor:
        '        if (!(await store.hasSharedTier(tenantId))) {\n' +
        '          return normaliseEpoch(await store.get(tenantId, key))\n' +
        '        }',
      replacement: '        // the fail-closed read asks the shared tier whatever this host is',
      caughtBy: {
        kind: 'none',
        ticket:
          'the witness and not a scan: the case `A HOST WITH NO SHARED TIER COMPLETES WITHOUT ANY GUARD, and its holds are purged` in `security_idempotency_epoch_readback.spec.ts` goes red with this planted, watched on 2026-11-20, and no exported auditor under `scripts/` reads this branch. A rule holding that a fail-closed reader must agree with its own writer about which layer is the fleet would have to know a deployment shape from source, which is what the predicate exists to answer at runtime',
      },
      severity: 'high',
      reviewed: '2026-11-20',
      closedBy: 'abd7abf',
      why:
        'THE DEFECT THE CLOSING ROUND FOUND FROM FOUR SIDES, and the one it is worth keeping a ' +
        'mutant for even though no scan sees it. The fail-closed epoch read asked the shared tier ' +
        'unconditionally. On a host with no cache peer that answers a confirmed ABSENCE, because sol ' +
        'folds "there is no shared layer" into a miss rather than making an optional peer a hard ' +
        'dependency, so `normaliseEpoch` returned the never-bumped epoch and that host`s ' +
        'fail-closed keyspace was PINNED there: no purge could move it, `bumpEpoch` reported ' +
        'success, and a paid PII-bearing review hold stayed collectable for the rest of its TTL ' +
        'after a certified erasure. Two lenses proved it by restoring exactly this line and watching ' +
        'the hold come back. The plant is the removal of the agreement, because the defect was never ' +
        'a wrong comparison: it was the writer and the reader disagreeing about which layer this ' +
        'deployment`s answers live in, and the one fact they now both read is what removes the ' +
        'disagreement rather than patching either side.',
    },
  ],
  'D9-I2': [
    {
      id: 'mut.ai_d9_i2_a_redis_fault_named_after_the_model_vendor',
      pattern: 'D9-I2',
      location: 'packages/ai/src/gateway/idempotency.ts',
      anchor:
        "      throw new AIException(\n        'idempotency_store_unavailable',\n" +
        "        'Refusing to confirm the AI response-cache purge: the idempotency epoch did not rotate ' +",
      replacement:
        "      throw new AIException(\n        'provider_unavailable',\n" +
        "        'Refusing to confirm the AI response-cache purge: the idempotency epoch did not rotate ' +",
      caughtBy: {
        kind: 'none',
        ticket:
          "the witness and not a scan: `ai_idempotency_code_space_closed.spec.ts` goes red on this in TWO cases, watched on 2026-11-20, and no exported auditor under `scripts/` reads this file's code space. I first declared `check-ai-notafter-single-producer.mjs` here, which was wrong and the gate refused it by demanding the positive control: that guard holds the REASON the admitted set rests on, the single deadline producer and the single caller of the thrower, and it has nothing to say about which code a refusal names. A guard named because it is nearby is the claim this field exists to stop",
      },
      severity: 'low',
      reviewed: '2026-11-20',
      closedBy: 'abd7abf',
      why:
        'THE SHIPPED CODE, RESTORED. `bumpEpoch` named `provider_unavailable` when its rotation ' +
        'could not be confirmed: a Redis fault reported under the name of the MODEL VENDOR, so an ' +
        'operator chasing a failed erasure step was sent to the provider rail and ' +
        '`AiComplianceService` recorded the step with a code from a vocabulary that has nothing to ' +
        'do with the store. `PROVIDER_HEALTH_CODES` contains that code, and the only reason no ' +
        'breaker behaviour moved is that `providerHealthCode` is consulted on egress paths while ' +
        '`bumpEpoch` never runs through the circuit, which is luck rather than design. ' +
        'AND THE ROUND CLOSED IT RATHER THAN THIS RAIL, which is why the location was already ' +
        'closed when the mutant arrived: the comparison it sat in was rewritten for an unrelated ' +
        'reason, finding 4, and the code went with it. What this plant buys is that the removal is ' +
        'now held by something rather than having happened in passing.',
    },
  ],
  'D9-I4': [
    {
      id: 'mut.ai_d9_i4_eligibility_decided_before_the_header_is_judged',
      pattern: 'D9-I4',
      location: 'packages/ai/src/gateway/idempotency.ts',
      anchor:
        '  const validated =\n' +
        '    input.headerKey === undefined\n' +
        '      ? null\n' +
        '      : validateIdempotencyKeyHeader(input.headerKey, input.tenantId)\n' +
        '  if (validated === null || input.principal === null || input.suppressed === true) return null',
      replacement:
        '  if (input.principal === null || input.suppressed === true) return null\n' +
        '  const validated =\n' +
        '    input.headerKey === undefined\n' +
        '      ? null\n' +
        '      : validateIdempotencyKeyHeader(input.headerKey, input.tenantId)\n' +
        '  if (validated === null) return null',
      caughtBy: {
        kind: 'none',
        ticket:
          "the witness and not a scan: `security_idempotency_header_validated_before_eligibility.spec.ts` goes red on CELLS 1 AND 3 with this planted, watched on 2026-11-20, while cells 2 and 4 stay green, which is the discrimination that matters because those two were always right. A scan could assert that the validation appears before the eligibility test in source order, which is a line-order rule over one function and would be satisfied by any spelling that moved the test into the validation's own expression. The order is behaviour and the four cells are what hold it",
      },
      severity: 'low',
      reviewed: '2026-11-20',
      closedBy: 'dd62521',
      why:
        'BOTH SHIPPED SKIPS IN ONE PLANT, which is what collapsing them into a single mint makes ' +
        'possible. The module documents an unconditional refusal for a malformed key and neither ' +
        'caller implemented it: chat gated the validation on `confirmations.length === 0`, so a ' +
        'request carrying a confirmation header never validated and never emitted ' +
        '`guard.ai_idempotency_key`, and extract returned on an absent principal BEFORE validating, ' +
        'with its own confirmation header not gating it at all. Moving the eligibility test above ' +
        'the validation reproduces both at once, because the mint is now the only place either ' +
        'decision can be made. The honest impact is the guard signal and not a bypass: without a ' +
        'principal the header is inert, so what the defect cost was the 400 and a counter reading ' +
        'zero on the endpoint being probed. The compile-time half of this invariant cannot be a ' +
        'mutant at all, since a scope literal does not typecheck anywhere and a compile error cannot ' +
        'be planted into a source the gate reads as text.',
    },
  ],
  'D9-I5': [
    {
      id: 'mut.ai_d9_i5_the_ring_refreshes_every_rows_clock',
      pattern: 'D9-I5',
      location: 'packages/ai/src/gateway/idempotency.ts',
      anchor: '    const existing = await this.readSemanticIndex(scope.tenantId)',
      replacement:
        '    const existing = (await this.readSemanticIndex(scope.tenantId)).map((row) => ({\n' +
        '      ...row,\n' +
        '      notAfter: stampedAt + options.ttlMs,\n' +
        '    }))',
      caughtBy: {
        kind: 'none',
        ticket:
          "the witness and not a scan: `behavior_semantic_index_rows_do_not_outlive_answers.spec.ts` reddens on two of its four cases with this planted, watched on 2026-11-20, and no exported auditor under `scripts/` reads this expression. `check-ai-notafter-single-producer` is the nearest guard and it is deliberately NOT named: it holds who may MINT a deadline and who may call the thrower, and it has nothing to say about whether a mint reuses one row's deadline for another. Naming it would be a guard named because it is nearby, which this field exists to refuse",
      },
      severity: 'medium',
      reviewed: '2026-11-20',
      closedBy: '2dccefc',
      why:
        'THE SHIPPED SHAPE, expressed in the repaired code. The old append read the ring and wrote ' +
        'it back under a fresh ttl, so every row in the document inherited the newest deadline and a ' +
        "row's age was bounded by the last append rather than by its own. Re-stamping `existing` is " +
        'that exactly: it cannot be reproduced by deleting anything, because the deadline is a ' +
        'required field now and the restart has to be written out. It reddens the thirty-question ' +
        'case and the one that pins a single row across a later write, and NOT the read case, which ' +
        'is the discrimination worth having: the expiry filter and the stamping are different halves ' +
        'and a plant that reddened all four would be testing neither.',
    },
  ],
  'D9-I7': [
    {
      id: 'mut.ai_d9_i7_the_minter_hands_the_rejection_back',
      pattern: 'D9-I7',
      location: 'packages/ai/src/jobs/index.ts',
      // THE ANCHOR CARRIES THE LINE ABOVE IT, because the bare wiring line appears THREE times in
      // this file, once per job, and the gate refused it: a mutation applied to an arbitrary one of
      // several sites tests something nobody chose. The chain-verify wiring is the one with a
      // `verifyChain` above it, which is what makes this the row's own site rather than whichever
      // the scanner reached first.
      anchor:
        '      verifyChain: (tenantId) => reader.verifyChain(tenantId, { incremental: true }),\n' +
        '      emitMetric: bridgeAiMetrics((id, name, value) => metrics.emitMetric(id, name, value)),',
      replacement:
        '      verifyChain: (tenantId) => reader.verifyChain(tenantId, { incremental: true }),\n' +
        '      emitMetric: ((id: string, name: string, value: number) =>\n' +
        '        metrics.emitMetric(id, name, value)) as never,',
      caughtBy: {
        kind: 'none',
        ticket:
          "the witness and not a scan: `behavior_metric_sink_swallows_a_rejecting_backend.spec.ts` and the two inverted cases in `behavior_ai_metric_families.spec.ts` redden when the minter's body is made transparent, watched on 2026-11-20. This plant is the OTHER half, the wiring site escaping the brand through a cast, and what catches it is the type: the cast is what the brand cannot refuse, which is the known price of the idiom and the same residue D4-I4 and Q1 record. The first design proposed a scan keyed on the literal `metrics.emitMetric(`, and it was withdrawn because a differently named service defeats it textually",
      },
      severity: 'medium',
      reviewed: '2026-11-20',
      closedBy: '1cc2f4a',
      why:
        'THE SHIPPED SHAPE AT A WIRING SITE, written through the cast the brand cannot refuse, which ' +
        'is the only way to express it now that a plain arrow does not compile. It restores exactly ' +
        'what twenty-three of the twenty-four sites had: an arrow handing the job whatever the sink ' +
        'returned, promise included, with nothing attached to it. The brand is what makes this a ' +
        'cast rather than ordinary code, and the cast is the residue every brand in this repository ' +
        'declares: it forces every site to obtain its emitter from the minter and cannot stop an ' +
        'author asserting past it. What it buys is that the lie is one word long and visible in a ' +
        'diff, instead of being the default spelling at every site.',
    },
  ],
  'D9-I3': [
    {
      id: 'mut.ai_d9_i3_the_joiner_restored',
      pattern: 'D9-I3',
      location: 'packages/ai/src/gateway/idempotency.ts',
      anchor:
        '        macPreimage([\n          scope.domain,\n          scope.tenantId,\n          scope.principal,\n          scope.sessionId ?? null,\n          scope.headerKey,\n        ]),',
      replacement:
        "        `${scope.domain}\\n${scope.tenantId}\\n${scope.principal}\\n${scope.sessionId ?? ''}\\n${scope.headerKey}`,",
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-entrykey-no-joiner.mjs',
        auditor: 'checkPreimageFeedsTheMac',
      },
      severity: 'medium',
      reviewed: '2026-11-21',
      closedBy: '2a1640c',
      why:
        'THE SHIPPED PREIMAGE, restored exactly, which is the plant the invariant names. It is the ' +
        'one mutant in this corpus whose replacement is a VERBATIM frozen line rather than an edit ' +
        'invented for the plant, because the defect was a spelling: five segments joined with a ' +
        "newline none of them was checked for. The principal is `String(...)` off the host's own " +
        '`resolvePrincipal` hook, so `org7\\nu42` with session `S` and `org7` with session ' +
        '`u42\\nS` produced one address and the first answer either cached was replayed to the ' +
        'other. The anchor is the whole preimage call and carries NO comment, which is deliberate: ' +
        'the gate matches against both the raw and the stripped source, so a comment anywhere inside ' +
        'an anchor makes it match zero times stripped, which it said in those words about this ' +
        "mutant's first attempt one rail earlier. The scan is named rather than the property spec " +
        'because rule 5 runs auditors and not suites; the spec reddens on the same plant and the ' +
        'invariant records it as the PRIMARY guard, this scan being the secondary.',
    },
  ],
  'D9-I8': [
    {
      id: 'mut.ai_d9_i8_a_count_laundered_through_the_cast',
      pattern: 'D9-I8',
      location: 'packages/ai/src/services/ingestion_queue.ts',
      anchor:
        '    total: countOf(v.total),\n' +
        '    completed: countOf(v.completed),\n' +
        '    failed: countOf(v.failed),\n' +
        '    skipped: countOf(v.skipped),\n' +
        '    items,',
      replacement:
        '    total: v.total as ReportedCount,\n' +
        '    completed: countOf(v.completed),\n' +
        '    failed: countOf(v.failed),\n' +
        '    skipped: countOf(v.skipped),\n' +
        '    items,',
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-no-count-cast.mjs',
        auditor: 'auditNoCountCast',
      },
      severity: 'low',
      reviewed: '2026-11-20',
      closedBy: 'fd7c001',
      why:
        'THE SHIPPED FIELD, restored through the cast the brand cannot refuse, which is the only way ' +
        'to express it now that a raw number is not a `ReportedCount`. `total` was the one count ' +
        '`readBatch` passed straight through while the three siblings beside it went through the ' +
        'narrowing. IT TOOK THREE ANCHORS AND THE GATE NAMED BOTH FAILURES, which is the useful part ' +
        'of this row. `readProgress` thirty lines above mints the same four counts in the same order, ' +
        'so keeping one sibling beside the field matched TWICE, and a mutation applied to an ' +
        'arbitrary one of several sites tests something nobody chose. The second attempt reached for ' +
        "the comment recording the defect, this file's own prose and the one line that cannot be " +
        'anywhere else, and the gate answered that it matched once RAW and zero times STRIPPED: it ' +
        'strips comments before matching, so a comment can never disambiguate an anchor here, which ' +
        'is right, because a mutant anchored on prose survives a reword of the prose. What ' +
        'disambiguates is `items`, the one field `readBatch` returns and `readProgress` does not, so ' +
        'the anchor is the whole returned shape and is code in both directions. What catches it is ' +
        'the scan rather than a spec, which is the one ' +
        'thing a scan is better at than a witness here: the type closes every spelling except the ' +
        'assertion, and the assertion is text.',
    },
  ],
  'D9-I6': [
    {
      id: 'mut.ai_d9_i6_a_cancelled_run_reports_completed',
      pattern: 'D9-I6',
      location: 'packages/ai/src/jobs/ai_batch_job.ts',
      anchor:
        "      if (ending.kind === 'walked' && deps.signal.aborted) ending = { kind: 'cancelled' }",
      replacement: '      // the revocation is read and thrown away, which is the shipped defect',
      caughtBy: {
        kind: 'none',
        ticket:
          'the witness and not a scan: `behavior_batch_job_cancelled_run_is_not_completed.spec.ts` goes red with this planted, watched on 2026-11-20. A scan could hold that the abort arm ASSIGNS something, which is one spelling of the repair rather than the property, and the property is that a run cannot reach its emit without having produced an ending value. That is what the union and the total `Record` force at compile time, and a mutant restoring the nullable would not compile at all',
      },
      severity: 'medium',
      reviewed: '2026-11-20',
      closedBy: 'abd7abf',
      why:
        'THE SHIPPED SHAPE EXACTLY, which is why the plant is a deletion. `stopped: string | null` ' +
        'carried three outcomes in two values, and the arm that skips the remaining documents READ ' +
        '`deps.signal.aborted` and never assigned the field, so a run revoked after item 1 of 50 ' +
        'skipped the rest correctly and then emitted `ai_batch_job_completed` having fetched ' +
        'nothing, embedded nothing and stored nothing. An operator watching the completed series saw ' +
        'a successful batch. Removing the observation restores that precisely, because the ending ' +
        'then stays `walked` through a revocation, and the `Record` over the closed ending array ' +
        'maps `walked` to the completed counter. The other half of the invariant cannot be a mutant ' +
        'at all: reaching the emit requires an ending value, so the nullable is not expressible, and ' +
        'a compile error cannot be planted into a source the gate reads as text.',
    },
  ],
} as const satisfies Readonly<Record<string, readonly [Mutant, ...Mutant[]]>>
