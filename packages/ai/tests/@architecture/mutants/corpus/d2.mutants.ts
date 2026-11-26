import type { Mutant } from '../closed_patterns.js'

/**
 * D2, the carrier: one measured payload, and every bound reads it. All eight patterns carry
 * mutants, which empties the last rail off `mutant-coverage.debt.json`'s ceiling.
 *
 * ## RULE 6 REFUSED ONE MUTANT AND IT IS THE RAIL'S BEST ONE, which is the third rail in a row
 *
 * D2-I1's sharpest plant is `ANSWER_PAYLOAD_BY_EVENT.tool_call: []`, a table row saying a tool
 * call carries no answer: it reproduces the shipped defect through the new mechanism and reddens
 * SIXTY-FOUR cases across the suite. It cannot be filed. The table lives in
 * `packages/ai/src/config/fragment_chars.ts`, a module this rail created, and a mutant's location
 * must be a file the anchor census NAMES, which no new module can ever be. It was planted and
 * watched anyway on 2026-11-26, with the inverse edit restoring it, and the two mutants filed for
 * D2-I1 are the same defect reached through the two census-named files instead.
 *
 * That is the arithmetic D4 and D12 both recorded, and the reason transfers exactly: a rail that
 * extracts a CHOKE keeps its mutants and one that extracts a CONTROL loses them. This rail created
 * `config/fragment_chars.ts`, `config/stream_timeout.ts` and `config/tool_bounds.ts`, and only the
 * first is a plant's natural home, because the other two are resolvers whose defect is expressible
 * at the call sites the census does name.
 *
 * ## SIX ARE CAUGHT BY A NAMED SCANNER AND EIGHT BY A SPEC, which is the honest split
 *
 * The six scanner-caught plants are the six rules that hold something no type can: a required
 * option going optional again, a membership check dropped from a sole constructor, a literal
 * written at a catch, `noteReason` inside the pump, the total ceiling put back in the run loop,
 * and a companion ending left unreachable. Each of those is one line and each guard was watched
 * red on it.
 *
 * THE LAST OF THE SIX IS THE ONE THAT HAD TO EXIST, and this paragraph counted five until the
 * campaign was measured rather than read. `check-ai-companion-ending-reachable.mjs` is the only
 * thing holding D2-I3, because the compile error `04-carrier.md` promises for a fourth abort
 * source does not happen: a four-element `composeSignals` beside a three-member
 * `ATTRIBUTION_BY_SOURCE` was planted and `tsc --noEmit --strict` compiled it clean. So a scan
 * stands where the document expected the compiler, which is the one case here where dropping the
 * guard drops the whole mechanism.
 *
 * The eight `none` arms are not a gap: they are the cases where the thing that notices is a
 * BEHAVIOUR, and a scan judging it would be a scan judging whether a predicate is strong enough,
 * which is the device this bundle refuses. D2-I8's is the clearest, and the invariant labels itself
 * an honest weak mechanism for exactly that reason.
 *
 * ## ONE PLANT SURVIVED AND THE WITNESS WAS WHAT WAS WRONG
 *
 * D2-I7's spec records whether the producer's own signal fired, because the spine's result says
 * `aborted / fragment_rejected` either way. Its first version recorded AFTER the loop, which a pump
 * that `break`s never reaches, so the value stayed `undefined` and a `??` fallback onto
 * `disposedDisconnect` made the assertion true whatever the exit did: the plant below left all
 * sixteen cases green. Breaking a `for await` calls the generator's `return()`, which runs its
 * `finally`, so the observation is there now and the fallback is gone. That is D12's
 * missing-witness class arriving through a fallback written in the same hour as the fix, and it is
 * why D2-I7 asks for its mutant to be caught twice.
 */
export const D2_MUTANTS = {
  'D2-I1': [
    {
      id: 'mut.ai_d2_i1_the_collector_charges_prose_only',
      pattern: 'D2-I1',
      location: 'packages/ai/src/gateway/one_shot.ts',
      anchor: '      if (!carriesAnswer(admitted.fragment)) return admitted',
      replacement:
        '      if ((admitted.fragment.event ?? DEFAULT_EVENT) !== DEFAULT_EVENT) return admitted',
      caughtBy: {
        kind: 'none',
        ticket:
          'The oracle is `behavior_one_shot_drain.spec.ts`’s "a forced tool call over the ' +
          'total is refused whole, never trimmed", added by this rail. Watched: one case red ' +
          'under this plant and the two shipped regression guards, the 30-character `sources` ' +
          "frame against `maxResponseChars: 8` and `text === 'the answer'`, both still green, " +
          'which is the pair C1 exists to keep. NO SCANNER CATCHES IT and none should: the ' +
          'replacement is a predicate over an event name, and a scan judging whether a predicate ' +
          'is WIDE ENOUGH is the device this bundle refuses. The scan that does exist holds the ' +
          'mint and the two tables, which this plant leaves alone.',
      },
      severity: 'high',
      reviewed: '2026-11-26',
      closedBy: 'f27ecf6',
      why:
        'THE PRE-X1 ALLOW-LIST, restored exactly: prose only, so a `tool_call` frame contributes ' +
        "nothing to the total-answer bound. A tool-call frame carries `data: ''`, so measuring " +
        'the default event alone charged an extraction’s entire answer as ZERO characters and ' +
        'the ceiling bounded nothing on the one path where the tool call IS the answer. What the ' +
        'replacement also loses is the thing C1 adds over X1: the decision is a table total over ' +
        '`AI_RESERVED_SSE_EVENTS`, so a reserved event added later is a compile error until ' +
        'somebody classifies it, where an inline disjunction is invisible to one.',
    },
    {
      id: 'mut.ai_d2_i1_the_round_retains_every_call_it_is_offered',
      pattern: 'D2-I1',
      location: 'packages/ai/src/gateway/tool_loop.ts',
      anchor: '            if (calls.length < maxToolsPerRound) {',
      replacement: '            if (true) {',
      caughtBy: {
        kind: 'none',
        ticket:
          'The oracle is SHIPPED and is the regression guard C1’s own fix order names: ' +
          '`behavior_tool_loop.spec.ts`’s "a round over maxToolsPerRound executes the first N ' +
          'and logs the drop (no silent cap)", which asserts `executor.calls` is `[c1, c2]` for a ' +
          'round of three. Watched: exactly that one case red under this plant and nothing else ' +
          'in the suite, because the trim that used to produce `toExecute` is gone and the cap is ' +
          'the push. A scan could count the guard but not tell a cap from a comment, and D4 ' +
          'measured a counter passing over the exact defect it existed to catch.',
      },
      severity: 'medium',
      reviewed: '2026-11-26',
      closedBy: 'f27ecf6',
      why:
        'THE RETENTION DEFECT, which is the absence of a ceiling rather than a wrong one: `calls` ' +
        'grew with no per-round bound of any kind, so a provider yielding ten thousand tool-call ' +
        'frames in one round had ten thousand argument strings resident while it ran, and the ' +
        'only thing that ever looked at the count was the trim AFTER they were all in memory. The ' +
        'cap is the COUNT and not the characters, because the product is what bounds the heap: at ' +
        'most `maxToolsPerRound` survive and each one’s arguments were already capped by the ' +
        'wire accumulators, which is D1-I1’s doing and not this rail’s.',
    },
  ],
  'D2-I2': [
    {
      id: 'mut.ai_d2_i2_the_total_ceiling_returns_to_the_run_loop',
      pattern: 'D2-I2',
      location: 'packages/ai/src/gateway/tool_loop.ts',
      anchor: '        const result = await plan.run()',
      replacement:
        '        totalToolCalls += 1\n' +
        '        if (totalToolCalls > maxToolCallsPerRequest) {\n' +
        "          throw new AIException('tool_budget_exhausted', 'the request reached its max')\n" +
        '        }\n' +
        '        const result = await plan.run()',
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-round-admission-mint.mjs',
        auditor: 'checkTheCallGateTakesTheToken',
      },
      severity: 'medium',
      reviewed: '2026-11-26',
      closedBy: '38847cc',
      why:
        'THE LINE THAT MADE A ROUND HALF-APPLIABLE, put back where it shipped: inside the execute ' +
        'loop, per call, after earlier calls of the same round had already run their effects. A ' +
        'round whose second call crossed the request total ran the first and threw on the second, ' +
        'which is exactly what the whole-round scan three steps above it exists to prevent and ' +
        'documents. IT IS CAUGHT BY THE GUARD AND NOT BY A SPEC, deliberately, and that is the ' +
        'anti-inert rule earning its place: `admitRoundCalls` still refuses first, so the inner ' +
        'check never fires and every behavioural case stays GREEN while the defect is back in the ' +
        'tree. A rule that only forbade `noteReason`-shaped things would have missed it.',
    },
    {
      id: 'mut.ai_d2_i2_a_resent_turn_costs_its_text_only',
      pattern: 'D2-I2',
      location: 'packages/ai/src/gateway/tool_loop.ts',
      anchor: '      appendedChars += appendedTurnChars(assistantTurn)',
      replacement: '      appendedChars += assistantTurn.content.length',
      caughtBy: {
        kind: 'none',
        ticket:
          'The oracle is `security_ai_cost_tool_loop_billing.spec.ts`’s "a tool call with ' +
          '4,000 argument characters settles strictly higher than `{}`", added by this rail ' +
          'because the case was UNWRITABLE against this file’s fixtures: every tool call in ' +
          "them carries `'{}'`, so the omitted term was worth thirty-two characters and no case " +
          'could tell a ruler that charged it from one that did not. Watched red under this plant, ' +
          'together with the triangular-growth case whose constant now carries the tool-call term. ' +
          'No scan can judge an estimator.',
      },
      severity: 'medium',
      reviewed: '2026-11-26',
      closedBy: '38847cc',
      why:
        'THE OMITTED TERM, restored: a re-sent assistant turn carries its tool calls, the vendor ' +
        'serializes every one of them into the prompt, and this line charged for the text beside ' +
        'them and not for them. A round whose tool call carried four thousand argument characters ' +
        'settled as a round that carried none, which is the under-recording half of this ' +
        'invariant’s fail posture. `appendedTurnChars` prices the turn field by field through ' +
        'a table total over `keyof AIMessage`, with `parts` excluded and the exclusion citing ' +
        'INVARIANT I14, because `content` IS the projection of `parts` and counting both would ' +
        'double-count every text part and price an image’s bytes as prompt characters.',
    },
  ],
  'D2-I3': [
    {
      id: 'mut.ai_d2_i3_an_unreadable_record_is_an_expiry_again',
      pattern: 'D2-I3',
      location: 'packages/ai/src/gateway/companion_stream.ts',
      anchor: "        observe('unreadable')",
      replacement: "        this.#emit(tenantId, aiCompanionPayloadMetric('unreadable'))",
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-companion-ending-reachable.mjs',
        auditor: 'checkEveryEndingIsProduced',
      },
      severity: 'medium',
      reviewed: '2026-11-26',
      closedBy: '5be2cd4',
      why:
        'THE SHIPPED `record === null` BRANCH, restored: the payload counter emitted and the ' +
        'session ending left at the state initialiser, so a rolling deploy counted one payload as ' +
        'unreadable and one session as EXPIRED. Two halves of one event, filed under two ' +
        'different stories. The scan catches it because `unreadable` then becomes an ending no ' +
        'branch produces, which is a label on a dashboard that is always zero, and that direction ' +
        'has no type form at all: a total `Record` over the vocabulary merely restates the ' +
        'compiler, which is what the invariant’s own honest limit says in those words. The ' +
        "resilience case asserting `result.outcome === 'unreadable'` reddens on the same edit.",
    },
    {
      id: 'mut.ai_d2_i3_a_dialed_failure_counts_as_zero_errors',
      pattern: 'D2-I3',
      location: 'packages/ai/src/gateway/stream_extension.ts',
      anchor: "    if (result.outcome === 'failed_preflight' && result.dialed) {",
      replacement: "    if (result.outcome === 'failed_preflight' && false) {",
      caughtBy: {
        kind: 'none',
        ticket:
          'The oracle is `behavior_observability.spec.ts`’s "a producer that throws before ' +
          'the first fragment emits ai_errors exactly once", added by this rail beside the ' +
          'negative that pins a pre-dial refusal emitting none. It lands THERE rather than in ' +
          '`behavior_stream_extension.spec.ts` where the invariant puts it, because the ' +
          'metric-capturing harness and every other `ai_errors` assertion already live there, and ' +
          'a second capture harness is how two specs come to disagree about what the spine emits. ' +
          'No scan can judge which outcomes are errors.',
      },
      severity: 'medium',
      reviewed: '2026-11-26',
      closedBy: '5be2cd4',
      why:
        'THE METRICS ARM AS IT SHIPPED: `ai_errors` bumped only inside the `aborted` branch, so a ' +
        'provider that threw or hung before its first fragment resolved `failed_preflight` and ' +
        'counted as ZERO errors, on the one outcome class the runbook’s ' +
        '`ai_errors_total - ai_stream_disconnects_total` recipe reads. That is the commonest ' +
        'provider outage there is. It had to land BEFORE the defaulted deadline, which is the one ' +
        'fix-order row the review added: with a deadline, a hang becomes a timed-out ' +
        '`failed_preflight`, so leaving this would have made the outage SILENT in exactly the ' +
        'family an operator looks at.',
    },
  ],
  'D2-I4': [
    {
      id: 'mut.ai_d2_i4_the_deadline_is_spread_in_only_if_it_exists',
      pattern: 'D2-I4',
      location: 'packages/ai/src/gateway/stream_extension.ts',
      anchor: '          timeoutMs: options.timeoutMs,',
      replacement:
        '          ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),',
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-stream-timeout-mint.mjs',
        auditor: 'checkTheSpineOptionIsRequired',
      },
      severity: 'high',
      reviewed: '2026-11-26',
      closedBy: '3534bae',
      why:
        'THE CONDITIONAL SPREAD, which asked whether a deadline existed and on every deployment ' +
        'that had not configured one answered no: the call had no stop but a client hanging up, ' +
        'and it held a token reservation and a currency hold for as long as it ran. Seven config ' +
        'timeouts in this package default and the one holding the money did not. THIS IS WHY RULE ' +
        '3 OF THAT GUARD IS NOT REDUNDANT WITH THE COMPILER: making the field required and ' +
        'branded is what named every call site, but now that every site passes a value, restoring ' +
        'the `?` leaves `tsc` clean everywhere and says nothing at all, so the spread would ' +
        'become writable again with no gate to see it.',
    },
    {
      id: 'mut.ai_d2_i4_the_companion_read_is_unbounded_again',
      pattern: 'D2-I4',
      location: 'packages/ai/src/gateway/companion_stream.ts',
      anchor:
        'record = await withDeadline(\n' +
        '          this.#deps.sessions.read({ tenantId, sessionId }),\n' +
        '          AI_COMPANION_READ_TIMEOUT_MS\n' +
        '        )',
      replacement: 'record = await this.#deps.sessions.read({ tenantId, sessionId })',
      caughtBy: {
        kind: 'none',
        ticket:
          'The oracle is `resilience_companion_stream_releases_everything.spec.ts`’s "a store ' +
          'that never answers does not take the heartbeat down with it", added by this rail. It ' +
          'costs one read bound of real wall clock, which is the price of driving it through the ' +
          'SHIPPED constant: a `readTimeoutMs` option would make it instant and would be a knob ' +
          'whose only reader is that spec. Watched red under this plant. A scan cannot tell a ' +
          'bounded promise from an unbounded one without naming every store call, and the two in ' +
          'this tick are the only ones there are.',
      },
      severity: 'high',
      reviewed: '2026-11-26',
      closedBy: '3534bae',
      why:
        'THE UNBOUNDED TICK READ. ioredis ships no default command timeout and queues while ' +
        'offline, so a read that never settled held `inFlight` for ever; the tick SKIPS while one ' +
        'is outstanding and `writer.writeHeartbeat()` lives inside the tick, so exactly one ' +
        'heartbeat ever reached the socket and then silence for as long as the store stayed sick. ' +
        'An upstream proxy reaps that, and the stream dies looking healthy. The price of the bound ' +
        'is stated rather than discovered: a command over it counts as a read FAILURE, so three in ' +
        'a row end the stream as `unavailable`, which is the answer the three-strike arm already ' +
        'gives for a store that is answering wrongly.',
    },
  ],
  'D2-I5': [
    {
      id: 'mut.ai_d2_i5_the_host_word_is_believed',
      pattern: 'D2-I5',
      location: 'packages/ai/src/gateway/stream_extension.ts',
      anchor: '  const stopReason = isStopDisposition(raw.stopReason) ? raw.stopReason : undefined',
      replacement: '  const stopReason = raw.stopReason',
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-normalized-fragment-mint.mjs',
        auditor: 'checkTheAdoptionStillChecks',
      },
      severity: 'medium',
      reviewed: '2026-11-26',
      closedBy: 'e4a6771',
      why:
        'THE TRUSTED ANNOTATION, restored inside the adoption that exists to refuse it. ' +
        '`StreamFragment.stopReason` is typed `AiStopDisposition` and a HOST provider fills it in, ' +
        'so the compiler believes a declaration nothing verifies; the spine then indexed ' +
        '`ABORT_REASON_BY_STOP`, an object literal, with whatever arrived. A word outside the ' +
        'union answered `undefined`, so the frame read as a CLEAN END and the chat controller ' +
        "wrote `outcome: 'completed', reason: null` for a request the model had refused, and " +
        "`'constructor'` answered with a function. THE GUARD IS WHAT CATCHES THIS AND NOT A " +
        'TYPE: `#onStopFragment` takes a `NormalizedFragment`, so the key site is unreachable ' +
        'without the adoption, and nothing in a type says the adoption still CHECKS.',
    },
  ],
  'D2-I6': [
    {
      id: 'mut.ai_d2_i6_the_breaker_refusal_blames_the_provider',
      pattern: 'D2-I6',
      location: 'packages/ai/src/gateway/stream_extension.ts',
      anchor: '        return { failed: classifyBreakerError(error) }',
      replacement: "        return { failed: 'provider_unavailable' }",
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-preflight-arms-classify.mjs',
        auditor: 'checkNoLiteralVerdicts',
      },
      severity: 'low',
      reviewed: '2026-11-26',
      closedBy: 'bc2977c',
      why:
        'THE BARE LITERAL AT THE CATCH, and a code is a DIAGNOSIS. That breaker is sol’s, over ' +
        'the TENANT’s own plane, so a tenant database sick enough to open it was reported to ' +
        'the client and to the operator as the vendor being unavailable: the 503 spike sent ' +
        'somebody to a status page that was green and there was nothing left to look at. ' +
        '`classifyBreakerError` answers `tenant_circuit_open` for the open rejection and ' +
        '`rate_limit_unavailable` for a breaker that could not decide, which are two different ' +
        'facts about the request that the one literal could not separate.',
    },
    {
      id: 'mut.ai_d2_i6_the_composer_calls_the_seam_raw',
      pattern: 'D2-I6',
      location: 'packages/ai/src/gateway/gate_chain.ts',
      anchor:
        "  if (error instanceof AIException && error.aiCode === 'audit_write_failed') return\n" +
        '  try {\n' +
        '    await chain.auditFailureFor(base, opened, error)\n' +
        '  } catch {',
      replacement:
        '  await chain.auditFailureFor(base, opened, error)\n' +
        '  if (false as boolean) {\n' +
        '    await chain.auditFailureFor(base, opened, error)\n' +
        '  } catch {',
      caughtBy: {
        kind: 'none',
        ticket:
          'Two oracles, both added by this rail: ' +
          '`behavior_gate_chain_order.spec.ts`’s "a throwing failure-audit still answers the ' +
          'refusal the request earned" (429 with its own body rather than a 500 about the audit ' +
          'sink) and "an audit_write_failed refusal is not re-audited, so the alarm trips once". ' +
          'Watched: both red under this plant. The architectural spec ' +
          '`ai_audit_failure_is_wrapped.spec.ts` reddens too, on the seam’s reference count, ' +
          'so this is caught three times; it is `none` here because none of the three is a ' +
          'declared AUDITOR, and naming a spec in `caughtBy` would make the sweep look wider than ' +
          'it is.',
      },
      severity: 'high',
      reviewed: '2026-11-26',
      closedBy: 'bc2977c',
      why:
        'THE COMPOSER WRAPPING NOTHING. `renderAiRefusal`’s own docblock says its attribution ' +
        'callback "is expected to swallow its own failures: an attribution that throws here would ' +
        'replace the client’s refusal with a 500 about the audit sink", and the callback did ' +
        'not swallow anything. Three of the four implementations wrapped THEMSELVES, so whether a ' +
        'refusal survived an audit outage was a property of which controller you were calling ' +
        'rather than of the chain that publishes the guarantee. The replacement keeps the second ' +
        'call unreachable so the shape still parses while the posture is gone, which is the ' +
        'narrowest edit that reproduces the defect.',
    },
  ],
  'D2-I7': [
    {
      id: 'mut.ai_d2_i7_the_pump_records_without_cancelling',
      pattern: 'D2-I7',
      location: 'packages/ai/src/gateway/stream_extension.ts',
      anchor: "        run.endPump('fragment_rejected')",
      replacement: "        run.noteReason('fragment_rejected')",
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-pump-single-exit.mjs',
        auditor: 'checkThePumpNeverNotes',
      },
      severity: 'medium',
      reviewed: '2026-11-26',
      closedBy: '470ddc0',
      why:
        'THE EXIT AS IT SHIPPED: a reason recorded and a `break`, with nothing cancelling the ' +
        'provider call. `break` stops CONSUMING a `for await`, and an HTTP stream nobody is ' +
        'consuming is an HTTP stream still arriving, so the output gate refused those bytes as a ' +
        'leak and the provider went on sending them, metered, to a socket that would never see ' +
        'them. CAUGHT TWICE, which D2-I7 asks for, and the second catch earned its place: the ' +
        'behavioural case’s first version was INERT, recording the producer’s signal after ' +
        'a loop a breaking pump never reaches and falling back with `??` onto a value that was ' +
        'true either way, so this plant SURVIVED it. A guard red in one line is what makes that ' +
        'kind of mistake cheap to find.',
    },
  ],
  'D2-I8': [
    {
      id: 'mut.ai_d2_i8_the_listener_sets_a_flag_and_does_no_work',
      pattern: 'D2-I8',
      location: 'packages/ai/src/gateway/companion_stream.ts',
      anchor: '          if (Number.isInteger(rev)) announcedRev = rev\n          void wake()',
      replacement: '          if (Number.isInteger(rev)) announcedRev = rev',
      caughtBy: {
        kind: 'none',
        ticket:
          'The oracle is `behavior_companion_session_lifecycle.spec.ts`’s "a published payload ' +
          'reaches the desktop without waiting for a heartbeat", added by this rail with the ' +
          'heartbeat held at ten seconds, and it is THE WHOLE ENFORCEMENT: D2-I8 labels itself an ' +
          'honest weak mechanism and says in its own words that no type and no source scan can ' +
          'prove a listener shortens a wait. Watched red under this plant. The invariant also ' +
          'claims the split makes a non-waking listener a "DEAD FUNCTION", and that does NOT reach ' +
          'the build: deleting this call leaves `tsc --noEmit` and `eslint` both silent, because ' +
          '`noUnusedLocals` is set nowhere in this repository. Planted and measured.',
      },
      severity: 'high',
      reviewed: '2026-11-26',
      closedBy: '8f42864',
      why:
        'THE LISTENER THAT DID NOTHING. It set a flag, and nothing read the flag until the next ' +
        'heartbeat tick, so the channel shortened the wait by exactly nothing: on the shipped ' +
        'fifteen-second default a scan announced the instant a phone posted still took up to ' +
        'fifteen seconds to reach the desktop, while three docblocks in this feature called the ' +
        'bus a latency optimisation. That is an inert control reporting itself as enforced, which ' +
        'is this corpus’s own severest pattern. The replacement keeps `announcedRev`, so the ' +
        'detached-subscriber counter still works and the ONLY thing lost is the latency, which is ' +
        'what makes this plant a test of the latency case rather than of the split.',
    },
    {
      id: 'mut.ai_d2_i8_a_detached_subscriber_is_never_counted',
      pattern: 'D2-I8',
      location: 'packages/ai/src/gateway/companion_stream.ts',
      anchor: '        if (announcedRev === undefined || announcedRev < record.rev) {',
      replacement: '        if (announcedRev !== undefined) {',
      caughtBy: {
        kind: 'none',
        ticket:
          'The oracle is `behavior_companion_session_lifecycle.spec.ts`’s "a read that finds ' +
          'what the channel never announced is COUNTED", added by this rail, which drops the ' +
          'stream’s own subscriber so the record changes with no announcement reaching it. ' +
          'Watched red under this plant. It also needed the HARNESS fixed: `companionHarness` ' +
          'built `AiCompanionBus` with no `emitMetric` at all, so every bus outcome went nowhere ' +
          'in the unit tier and no case about this counter could be written against a ' +
          'collaborator that cannot speak. No scan can judge a counter’s condition.',
      },
      severity: 'medium',
      reviewed: '2026-11-26',
      closedBy: '8f42864',
      why:
        'THE OTHER HALF OF THE SPLIT, and the second call site rule 4 asks for rather than a floor ' +
        'exception: `announcedRev` has exactly one reader and this is it. The replacement ' +
        'reproduces the direction the shipped flag failed in. `!pending` suppressed the count ' +
        'whenever an announcement had arrived, and the flag was cleared at the top of the tick and ' +
        'set again by any publish, so a publish landing MID-READ suppressed a count that was ' +
        'legitimate. Comparing the highest announcement to the revision the read actually found is ' +
        'the question the counter is asking; suppressing on "the channel has ever spoken" is the ' +
        'race with the timing removed, and it hides the one signal that says this pod’s ' +
        'subscriber has quietly detached.',
    },
  ],
} as const satisfies Readonly<Record<string, readonly [Mutant, ...Mutant[]]>>
