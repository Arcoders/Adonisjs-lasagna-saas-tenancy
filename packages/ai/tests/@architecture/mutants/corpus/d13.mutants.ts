import type { Mutant } from '../closed_patterns.js'

/**
 * D13, chat and retrieval. Ten patterns, and the rail closed EIGHT of its twelve locations, which
 * is the most any rail here has closed.
 *
 * ## WHY THE CLOSED COUNT IS HIGH HERE AND WAS LOW IN D10 AND D11
 *
 * It is a property of how round 1 wrote its rows rather than of how much a rail repaired. D13's
 * round anchored on the defective LINE nearly everywhere: `embeddedTokens = embedded.tokens`,
 * `return { matches: [], model: request.model ?? '', tokens: 0 }`, `return stamp > turnStartedAt`
 * and `const sources = batchSources.length > 0 ? batchSources : [null]` are each the defect
 * written out, so deleting the defect deleted the anchor. D10's round anchored on four
 * SIGNATURES and closed none of them.
 *
 * ## FIVE PATTERNS NAME A GUARD AND FIVE NAME NOTHING, and the split is not about strength
 *
 * The five with a scanner are the ones whose repair left a textual trace a rule can locate: a
 * series name, a `ctx.response.status(`, a config knob read, a comparison in an admitted
 * consumer, a hook in the config tree. The five `none` rows are the ones whose mechanism is a
 * TYPE: a required field, a discriminated union, a branded receipt, a nominal ledger. Their
 * mutants are reachable only by writing the defect back through a cast or an empty closure, and
 * what catches each is a named spec, which every ticket names.
 *
 * ## THE DOCUMENT'S OWN MUTANT SURVIVES FOR D13-I2, MEASURED
 *
 * R2 says to restore `return { matches: [], model: request.model ?? '', tokens: 0 }` behind a cast
 * and watch the new spec redden. Planted: both cases stayed GREEN. The repair is in two places,
 * the producer and the two readers, and the readers narrow, so a producer that invents a model has
 * it discarded one frame later. The honest mutant is a READER, and both were planted and watched
 * separately. That is the bundle's honesty bound paying out again: every mutant claim in these
 * documents was read from source and none was verified by planting.
 *
 * ## RULE 6 REFUSED NOTHING IN THIS RAIL, WHICH IS THE FIRST TIME
 *
 * Six rails have had a mutant refused because its only observable site is a module the anchor
 * census can never name. D13 has four such modules, `embed_dial.ts`, `token_ledger.ts`,
 * `erasure_boundary.ts` and `refusal_terminus.ts`, and not one of them is a mutant's home: every
 * pattern had a census-named file where the defect is still writable, because the repairs are
 * CHOKES that the old call sites still route through. A rail that extracts a choke keeps its
 * mutants; a rail that extracts a CONTROL loses them.
 */
export const D13_MUTANTS = {
  'D13-I1': [
    {
      id: 'mut.ai_d13_i1_the_retrieval_settle_reads_a_stale_zero',
      pattern: 'D13-I1',
      location: 'packages/ai/src/services/retrieval_service.ts',
      anchor: '      await ledger.settleBoth()',
      replacement:
        '      await this.deps.quota.release(reservation).catch(() => {})\n' +
        '      await cost?.settleAndRelease(0)',
      caughtBy: {
        kind: 'none',
        ticket:
          'The oracle is the new case in `behavior_retrieval_service.spec.ts`, "a post-dial store ' +
          'failure settles BOTH rails from the provider number, not from zero", which asserts ' +
          '`settle:7` on the token rail and no `settle:0` on either. It was watched failing under ' +
          'this plant and under the narrower one that deletes `ledger.observed(embedded)`, three ' +
          'of nine red. A SCANNER DOES CATCH THIS and is deliberately not named: ' +
          '`check-ai-invariant-9.mjs` rule 7 holds that `settleAndRelease(` is called only inside ' +
          '`token_ledger.ts` and `cost_gate.ts`, so this replacement turns it red. Its auditor is ' +
          'not in the adapter table, because `auditEgressAdmission` judges nine PINNED modules and ' +
          'handed one file would report eight of them missing, which is the floor-arm-for-the-wrong-' +
          'reason trap this corpus has recorded twice.',
      },
      severity: 'high',
      reviewed: '2026-11-24',
      closedBy: 'c7af97a',
      why:
        'THE FILED LOCATION AND THE RAIL`S HIGHEST-SEVERITY FINDING. The shipped shape held the ' +
        'dial`s token count in a local assigned AFTER the awaited vector search and read it from ' +
        'the `finally`, which runs on every path including the ones that never reached the ' +
        'assignment. So a metered embed settled at ZERO the moment the store threw, on both rails: ' +
        'the currency rail metered nothing and the token rail never settled at all, releasing the ' +
        'whole worst-case hold for a call the vendor had already charged for. The replacement is ' +
        'that shape with the local removed, which is the strongest form still writable: ' +
        '`settleBoth()` takes no argument, so `cost?.settleAndRelease(embeddedTokens)` does not ' +
        'compile and the honest plant passes the literal zero the old code read.',
    },
    {
      id: 'mut.ai_d13_i1_the_ingestion_settle_reads_a_stale_zero',
      pattern: 'D13-I1',
      location: 'packages/ai/src/services/embedding_ingestion_service.ts',
      anchor: '      await ledger.settleBoth()',
      replacement:
        '      await this.deps.quota.release(reservation).catch(() => {})\n' +
        '      await cost?.settleAndRelease(0)',
      caughtBy: {
        kind: 'none',
        ticket:
          'The oracle is the new case in `behavior_embedding_ingestion.spec.ts`, "a refusal AFTER ' +
          'the dial still settles the provider number, not zero", watched failing three of ' +
          'fourteen. It plants `getLimit`-s `unknown-quota` arm, which is MTR-06`s real refusal of ' +
          'a real misconfiguration rather than an invented fault: the document is charged for, the ' +
          'refusal arrives afterwards, and the old code settled it at zero. Same scanner note as ' +
          'the sibling row: `check-ai-invariant-9.mjs` rule 7 catches this replacement and its ' +
          'auditor is not in the adapter table for the reason recorded there.',
      },
      severity: 'high',
      reviewed: '2026-11-24',
      closedBy: 'c7af97a',
      why:
        'THE SECOND CALL SITE, WHICH IS WHY THIS PATTERN HAS TWO MUTANTS RATHER THAN AN EXCEPTION ' +
        'ROW. The review found this shape here and named ONE caller of `#embedStoreSettle`; there ' +
        'are two, `ingest` and `runOffloaded`, each with a `finally` of its own. The report sat ' +
        'twenty-two lines after the dial, past `quota.getLimit` and `store.insert`, so either ' +
        'throwing left a fully billed document settling at zero. The review then prescribed the ' +
        '`reportTokens` callback already shipping in THIS FILE as the cure, which is the ' +
        'rebuttal: a callback existing is not the mechanism.',
    },
  ],
  'D13-I2': [
    {
      id: 'mut.ai_d13_i2_the_retrieve_row_invents_the_asked_for_model',
      pattern: 'D13-I2',
      location: 'packages/ai/src/gateway/ai_retrieve_controller.ts',
      anchor: '            model: result.dialed ? result.model : null,',
      replacement: "            model: (result as { model?: string }).model ?? '',",
      caughtBy: {
        kind: 'none',
        ticket:
          'The oracle is `security_retrieval_zero_source_row.spec.ts`, which drives the REAL ' +
          'retrieval service over the fake vector environment rather than a double, because the ' +
          'short-circuit lives inside `RetrievalService.retrieve` and every spec that fakes the ' +
          'service bypasses the subject. Watched: this plant reddens the `/ai/retrieve` case ' +
          'alone, and the same plant at the chat reader reddens the chat case alone.',
      },
      severity: 'low',
      reviewed: '2026-11-24',
      closedBy: '4e39fca',
      why:
        'THE DOCUMENT`S OWN MUTANT SURVIVES AND THIS IS THE CORRECTION. R2 says to restore the ' +
        'invented row in the SERVICE behind a cast and watch the spec redden; planted, both cases ' +
        'stayed green, because the repair is in two places and the readers narrow, so a producer ' +
        'that invents a model has it discarded one frame later. The honest mutant is a reader, and ' +
        'this is the one whose shipped value was a CLIENT STRING: `/ai/retrieve` takes a `model` ' +
        'from the body, so the row recorded the name the caller typed in a column whose own ' +
        'docblock says it records what the provider reported, append-only and for ever. The chat ' +
        'reader is the same defect in the other spelling, an EMPTY STRING, because that path passes no model.',
    },
  ],
  'D13-I3': [
    {
      id: 'mut.ai_d13_i3_the_near_tier_emits_the_miss_itself',
      pattern: 'D13-I3',
      location: 'packages/ai/src/gateway/ai_chat_controller.ts',
      anchor: '    const retrieval = plan.retrieval',
      replacement:
        '    const retrieval = plan.retrieval\n' +
        "    this.deps.emitMetric?.(tenant.id, 'ai_semantic_cache_miss', 1)",
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-semantic-cache-report.mjs',
        auditor: 'checkNoForeignSeries',
      },
      severity: 'medium',
      reviewed: '2026-11-24',
      closedBy: '29cadda',
      why:
        'THE SECOND HALF OF THE DOUBLE COUNT, written in the form that needs no import. The ' +
        'shipped `#nearReplay` had a `miss` closure called from five early returns while the exact ' +
        'tier reported its own miss four hundred lines up, so one request incremented one counter ' +
        'twice. The FIRST mutant R3 names, re-deriving the tier predicate at the call site, does ' +
        'not compile: none of its four locals exists any more, which is the mechanism rather than ' +
        'an obstacle and is why this pattern plants the other defect. The literal spelling is the ' +
        'point: the three constants are nameable only in `semantic_cache_report.ts`, so an author ' +
        'reaching for a fourth emission site reaches for the string, which rule 1 refuses as a ' +
        'literal and not only as an identifier.',
    },
  ],
  'D13-I4': [
    {
      id: 'mut.ai_d13_i4_a_new_context_bearing_hook_is_unclassified',
      pattern: 'D13-I4',
      location: 'packages/ai/src/define_config.ts',
      anchor: '  redactOutput?: RedactOutput',
      replacement: '  redactOutput?: RedactOutput\n  sanitizeAnswer?: RedactOutput',
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-caller-varying-hooks.mjs',
        auditor: 'auditCallerVaryingHooks',
      },
      severity: 'high',
      reviewed: '2026-11-24',
      closedBy: '776c2fd',
      why:
        'R4`S OWN ACCEPTANCE, IN ITS OWN WORDS: "a context-bearing hook added to `define_config.ts` ' +
        'fails the derivation scan WITHOUT the script being edited". The hook names an alias, which ' +
        'is exactly the shape R4`s first derivation could not see: it enumerated members whose ' +
        'declared type mentions `HttpContext` and returned ONE, missing `redactOutput` for this ' +
        'reason and four more for sitting in nested interfaces. The adapter supplies the classified ' +
        'array from disk, because this rule`s subject is the DISAGREEMENT between two files and ' +
        'handed one it would report its own anti-inert arm instead.',
    },
    {
      id: 'mut.ai_d13_i4_the_hook_map_lies_about_what_is_wired',
      pattern: 'D13-I4',
      location: 'packages/ai/src/gateway/ai_chat_controller.ts',
      anchor: '        redactOutput: ai?.redactOutput !== undefined,',
      replacement: '        redactOutput: false,',
      caughtBy: {
        kind: 'none',
        ticket:
          'DECLARED UNCAUGHT AND IT IS A REAL HOLE, not a shape nothing can reach. The scan holds ' +
          'that the ARRAY matches the config and the `Record` holds that every member is ' +
          'classified; neither reads the one object that answers "is this hook wired", which is ' +
          'this map. A row here that lies reads as a deployment with no `redactOutput` and shares ' +
          'answers it must not. What holds it today is a reviewer and the eleven required entries, ' +
          'since a map with a missing key does not compile; what would close it is deriving the ' +
          'accessor path per hook from the config declarations, which is a second parser over the ' +
          'same tree and was not taken in this rail. `security_semantic_cache_output_transform.' +
          'spec.ts` drives `decideSemanticCacheSharing` directly, so it cannot see this either.',
      },
      severity: 'high',
      reviewed: '2026-11-24',
      closedBy: '776c2fd',
      why:
        'THE SECOND CALL SITE FOR A HIGH PATTERN, and it is the residue rather than a second copy ' +
        'of the first. R4`s mechanism is a derived set plus a total classification, and both live ' +
        'away from the request path; this is the one place the request path answers a question ' +
        'about the config, and it answers it eleven times by hand. The plant is the cheapest lie: ' +
        'one entry says a wired hook is absent, the sharing ladder never reaches its rung, and a ' +
        'caller-dependent transform is skipped on another principal`s bytes exactly as before the ' +
        'rail.',
    },
  ],
  'D13-I5': [
    {
      id: 'mut.ai_d13_i5_the_chat_parser_stops_bounding_the_model',
      pattern: 'D13-I5',
      location: 'packages/ai/src/gateway/ai_chat_controller.ts',
      anchor: '  const modelRejection = callerModelRejection(body.model)',
      replacement:
        '  const modelRejection =\n' +
        "    typeof body.model === 'string' && body.model.length === 0\n" +
        "      ? 'model, when set, must be a non-empty string'\n" +
        '      : undefined',
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-caller-model-bounded.mjs',
        auditor: 'checkSurfacesUseTheRule',
      },
      severity: 'medium',
      reviewed: '2026-11-24',
      closedBy: 'c864986',
      why:
        'THE SHIPPED DEFECT VERBATIM. All four parsers carried `body.model.length === 0` and not ' +
        'one bounded the LENGTH, so an oversized name passed every parser and was truncated into ' +
        'the append-only trail by `boundAuditStrings`: the row then states for ever that the ' +
        'request asked for a model it did not ask for. The replacement is that test, restored at ' +
        'the surface R5 names first. The scanner is X5`s and catches it because the rule`s one ' +
        'producer is no longer called here; what R5 OWED and this rail landed is the four-endpoint ' +
        'witness, and writing it is what found R6`s defect, because the chat case failed on the ' +
        'refusal escaping the controller rather than on the bound.',
    },
  ],
  'D13-I6': [
    {
      id: 'mut.ai_d13_i6_the_commit_point_arm_renders_its_own_body',
      pattern: 'D13-I6',
      location: 'packages/ai/src/gateway/ai_chat_controller.ts',
      anchor: '        await renderAiRefusal(',
      replacement:
        '        if (retryAfter !== undefined) ctx.response.header(`Retry-After`, String(retryAfter))\n' +
        '        ctx.response.status(httpStatusForAiCode(result.error)).send({ error: result.error })\n' +
        '        await (',
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-chat-refusal-terminus.mjs',
        auditor: 'checkChatRendersNothing',
      },
      severity: 'medium',
      reviewed: '2026-11-24',
      closedBy: 'c864986',
      why:
        'THE ARM A CATCH-BASED TERMINUS ALONE WOULD HAVE LEFT EXEMPT, which is why R6 asks for a ' +
        'zero-occurrence rule rather than a wrapped catch. Chat refuses by RETURNING here, ' +
        'rendering its own body from the spine`s outcome and pairing it with a `settled` row ' +
        'carrying real cost figures the catch-side record cannot produce, so one renderer has to ' +
        'serve two attributions. The replacement restores the inline render. WATCHED RED AT LINE ' +
        '1237 against the real file, and the two new preflight cases go red with it.',
    },
  ],
  'D13-I7': [
    {
      id: 'mut.ai_d13_i7_the_failure_fan_out_reads_a_data_variable',
      pattern: 'D13-I7',
      location: 'packages/ai/src/gateway/ai_embed_controller.ts',
      anchor: '        await this.#auditFailure(',
      replacement:
        '        const sources = batchSources.length > 0 ? batchSources : [null]\n' +
        '        for (const _source of sources)\n' +
        '        await this.#auditFailure(',
      caughtBy: {
        kind: 'none',
        ticket:
          'The oracle is `behavior_embed_batch_submit.spec.ts`-s "a refused submit closes every ' +
          'intent row it opened", watched failing thirteen of fourteen under this plant. ' +
          '`behavior_gate_chain_order.spec.ts` carries the three properties one level up, the ' +
          'pre-intent refusal, the mid-loop throw and the declared residue. No scanner holds it: ' +
          'the mechanism is a branded receipt and a renamed callback, so what a rule could check ' +
          'is the SHAPE of a call this plant does not change, since it loops around a call that ' +
          'is still correct.',
      },
      severity: 'medium',
      reviewed: '2026-11-24',
      closedBy: 'ed1b074',
      why:
        'THE MISINFERENCE RESTORED, which is the defect rather than its site. The failure path ' +
        'reconstructed the fan-out from `batchSources`, a DATA variable that says nothing about ' +
        'how many intent rows were written, so a batch refused BEFORE the intent stage wrote N ' +
        'failure rows closing ZERO intent rows. `auditFailureFor` receives one opened intent, so ' +
        'writing N rows is not expressible inside it; the plant has to put the loop back OUTSIDE ' +
        'the callback`s own body, which is exactly how much harder the type made it.',
    },
  ],
  'D13-I8': [
    {
      id: 'mut.ai_d13_i8_the_overflow_observer_counts_nothing',
      pattern: 'D13-I8',
      location: 'packages/ai/src/gateway/ai_chat_controller.ts',
      anchor:
        '      onOverflow: () => this.deps.emitMetric?.(tenant.id, AI_RESPONSE_UNCACHEABLE_METRIC, 1),',
      replacement: '      onOverflow: () => {},',
      caughtBy: {
        kind: 'none',
        ticket:
          'The oracle is `behavior_recording_overflow_is_counted.spec.ts`, which drives ' +
          '`recordingStreamTarget` directly and was watched failing one of five under the plant ' +
          'that removes the invocation inside the target. THIS plant is the OTHER half, the ' +
          'required field satisfied by an empty closure, and nothing in the repository catches it: ' +
          'the target`s contract is met, the metric is registered, and the controller path that ' +
          'would notice needs 256 KiB of streamed frames, which no chat spec here produces. What ' +
          'holds it is a reviewer meeting a required field whose name says what it is for, and ' +
          'that is weaker than the field`s own compile force. Declared rather than claimed away.',
      },
      severity: 'medium',
      reviewed: '2026-11-24',
      closedBy: '81ff75c',
      why:
        'THE SILENCE RESTORED AT THE ONE CONSTRUCTION SITE. The cap dropped four things with no ' +
        'signal of any kind, the idempotency save, the shared cache copy, the semantic-index ' +
        'append and the memory turn, and every drop is deliberate: reconstructing a partial answer ' +
        'into a session`s history would fabricate an assistant turn. What was wrong is that a ' +
        'threshold no client can see degraded a guarantee silently, and an empty closure restores ' +
        'exactly that while satisfying the required field, which is the honest limit of making the ' +
        'field required.',
    },
  ],
  'D13-I9': [
    {
      id: 'mut.ai_d13_i9_the_retrieve_parser_resolves_a_limit_inline',
      pattern: 'D13-I9',
      location: 'packages/ai/src/gateway/ai_retrieve_controller.ts',
      anchor: '  const limit = resolveRetrievalLimit(body.limit, retrieval)',
      replacement:
        '  const limit = (\n' +
        '    body.limit === undefined\n' +
        '      ? (retrieval?.defaultLimit ?? 8)\n' +
        '      : Math.min(body.limit, retrieval?.maxLimit ?? 50)\n' +
        '  ) as RetrievalLimit',
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-retrieval-limits.mjs',
        auditor: 'checkNoForeignRead',
      },
      severity: 'medium',
      reviewed: '2026-11-24',
      closedBy: '8742c95',
      why:
        'THE SHIPPED ASYMMETRY RESTORED WHERE IT SHIPPED, and the asymmetry is the whole defect: ' +
        'both copies of this clamp bounded the branch the client NAMED and left the fallback ' +
        'alone, so a host with a cap below the resolved default served every unasked request above ' +
        'its own ceiling, on both paths, with nothing able to say so. R9`s third mutant is this ' +
        'one ("resolve a limit inline in `ai_chat_controller.ts` and the scan must name it") and ' +
        'the retrieve controller is the surface its location names. The cast is needed because B2`s ' +
        'brand makes an unminted number a compile error, which is the half the scan does not do.',
    },
  ],
  'D13-I10': [
    {
      id: 'mut.ai_d13_i10_the_memory_site_compares_a_mark_by_hand',
      pattern: 'D13-I10',
      location: 'packages/ai/src/services/conversation_memory_service.ts',
      anchor: '    return blocksWrite(',
      replacement:
        '    return (\n' +
        '      Math.max(Number(tenantTomb) || 0, Number(userTomb) || 0) > turnStartedAt\n' +
        '    ) || false === Boolean(',
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-erasure-boundary.mjs',
        auditor: 'checkConsumersDecideThere',
      },
      severity: 'low',
      reviewed: '2026-11-24',
      closedBy: '25ddf75',
      why:
        'BOTH REACHABLE DEFECTS IN ONE EXPRESSION, which is what the shipped line was. The tie: ' +
        '`>` let a write through at the exact millisecond a tombstone was written, while ' +
        '`companion_session.ts` dropped it twenty files away with the argument for dropping ' +
        'written above it. The unparseable mark: `Number(x) || 0` answers 0 for a mark that is ' +
        'PRESENT and corrupt as well as for an absent one, so a corrupted erasure mark read as "no ' +
        'erasure" and the write proceeded. The scanner catches it through the direction that ' +
        'forbids nothing, a declared consumer that stopped calling the decider, which is the arm ' +
        'rule 1 is silent about: rule 1 excludes the two admitted consumers by construction.',
    },
  ],
} as const satisfies Record<string, readonly Mutant[]>
