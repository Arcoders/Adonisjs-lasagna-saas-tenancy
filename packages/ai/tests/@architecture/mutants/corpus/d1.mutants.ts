export const D1_MUTANTS = {
  'D1-I8': [
    {
      id: 'mut.ai_d1_i8_empty_tool_round_ends_clean',
      pattern: 'D1-I8',
      location: 'packages/ai/src/providers/wire/stop_reason.ts',
      anchor:
        '    if (!TOOL_CALL_STOP_REASONS[dialect].has(raw) || finalizedToolCalls > 0) return undefined',
      replacement: '    return undefined',
      caughtBy: {
        kind: 'none',
        ticket:
          'No scanner, and the reason is the shape: what is wrong about this plant is the VALUE ' +
          'a round reports, not a pattern in the text. The required fourth parameter is what ' +
          'makes the DECISION single-sourced, and the compiler holds that; whether the decision ' +
          'is right is a behaviour. The oracle is behavior_model_stop_reason.spec.ts, the two ' +
          'cases named \u201ca tool_use round that finalized NO call gets its own disposition\u201d and ' +
          'its openai twin, with the anti-inert case beside them: firing the arm for EVERY tool ' +
          'round passes both and reports every real tool round as empty, and that direction was ' +
          'planted and watched too.',
      },
      severity: 'medium',
      reviewed: '2026-11-20',
      closedBy: 'd7aead6',
      why:
        'The shipped defect restored. Every dialect sends the same word whether or not a usable ' +
        'call came with it, and that word classifies as `normal`, so a round that finalized zero ' +
        'calls ended with the same fragment count as a clean answer, an audit row reading ' +
        '`completed`, nothing for the tool loop to run and no event anywhere saying so. ' +
        '`openai_sse.ts` makes it cheap to reach, because an id-less tool entry is discarded on ' +
        'purpose and documented as such.',
    },
    {
      id: 'mut.ai_d1_i8_endpoint_check_reports_nothing_for_nothing',
      pattern: 'D1-I8',
      location: 'packages/ai/src/services/ai_endpoint_check.ts',
      anchor: '      if (providers.length === 0) {',
      replacement: '      if (providers.length === -1) {',
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-doctor-nonempty-verdict.mjs',
        auditor: 'checkLoopsAreGuarded',
      },
      why:
        'The second site, and the one with a scanner: a loop over a population that can be empty, ' +
        'with no length test, answers `[]`, which in a doctor report is the shape of \u201cI looked ' +
        'and found nothing wrong\u201d. Reachable rather than theoretical: a host that allow-lists a ' +
        'provider name whose registration never ran gets exactly this. The plant keeps the ' +
        'verdict in the file and makes its condition unreachable, which is the honest ' +
        'reproduction, because a rule that only looked for the WORDS would stay green on it.',
      severity: 'medium',
      reviewed: '2026-11-20',
      closedBy: 'd7aead6',
    },
  ],
  'D1-I7': [
    {
      id: 'mut.ai_d1_i7_model_bound_is_never_applied',
      pattern: 'D1-I7',
      location: 'packages/ai/src/types/model_catalog.ts',
      anchor: '  return declared === undefined ? worstCase : Math.min(worstCase, declared)',
      replacement: '  void declared' + String.fromCharCode(10) + '  return worstCase',
      caughtBy: {
        kind: 'none',
        ticket:
          'No scanner, and `check-ai-catalog-bound-consumers.mjs` is honest about why: it can ' +
          'tell that a bound NAMES a consumer and that the named symbol is there, and it cannot ' +
          'tell that the consumer applies anything. This plant leaves the function, the name and ' +
          'the row exactly where they are and empties the body, which is precisely the state the ' +
          'rule admits. The oracle is the spec: ' +
          'security_provider_circuit_reroute_regated.spec.ts, the case named \u201cthe chosen ' +
          'row\u2019s own output ceiling is what the second vendor is asked for\u201d, which goes red ' +
          'on 32000 where it wants 4096.',
      },
      severity: 'medium',
      reviewed: '2026-11-20',
      closedBy: '86e46ef',
      why:
        'The shipped defect restored in one line. `maxOutputTokens` was documented, validated ' +
        'at admission as a positive integer, carried on the admitted row and read by nobody, so ' +
        'a tenant routed to a 4k model under a 32k ask reserved and dialled for 32k. The plant ' +
        'is the emptied clamp rather than the dropped field, because the field now has three ' +
        'readers and a single anchor cannot delete all of them: what it reproduces is the ' +
        'PROPERTY the defect had, a declared bound that reaches the wire unapplied.',
    },
    {
      id: 'mut.ai_d1_i7_empty_model_reaches_the_wire',
      pattern: 'D1-I7',
      location: 'packages/ai/src/providers/base_provider.ts',
      anchor: "      throw new AIException('invalid_request', `${this.name} requires a model`)",
      replacement: '      void 0',
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-catalog-bound-consumers.mjs',
        auditor: 'checkEmptyModelIsRefused',
      },
      why:
        'The second site, and the second half of the same R4 shape: `builtinDefaultModel` ' +
        'defaults to the empty string, so a subclass passing no built-in, on a deployment ' +
        'naming no `defaultModel`, for a request naming no model, resolved to it and SENT it. ' +
        'What came back was whatever the vendor does with an empty model field, classified as a ' +
        'provider failure, after the request had reached the wire and been charged for. Rule 3 ' +
        'of the scan is a text rule and declared crude, so what it catches is the refusal ' +
        'disappearing; that the refusal is LOCAL is the spec\u2019s job, and its case asserts ' +
        'deps.fetch was never called.',
      severity: 'low',
      reviewed: '2026-11-20',
      closedBy: '86e46ef',
    },
  ],
  'D1-I5': [
    {
      id: 'mut.ai_d1_i5_capability_element_unbounded',
      pattern: 'D1-I5',
      location: 'packages/ai/src/services/model_catalog.ts',
      anchor: '    if (boundedString(capability, MAX_AI_CATALOG_STRING_CHARS) === undefined) {',
      replacement: '    if (capability.length < 0) {',
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-catalog-bounds.mjs',
        auditor: 'checkLeavesAreBounded',
      },
      why:
        'THE MUTANT THE INVARIANT NAMES, in its own words: remove `boundedString` from the ' +
        'capabilities ELEMENT and a row whose only capability is five megabytes passes every ' +
        'container bound there is, because the array holds one item. The element is the leaf. ' +
        'The scan reports it naming the ARRAY rather than the local, which is what makes the ' +
        'finding readable: the subject is derived from `ModelCatalogEntry`, so what is missing ' +
        'is a bound on `capabilities`, however the loop over it is spelled.',
      severity: 'medium',
      reviewed: '2026-11-20',
      closedBy: 'd78850d',
    },
    {
      id: 'mut.ai_d1_i5_dedupe_keys_on_the_id_alone',
      pattern: 'D1-I5',
      location: 'packages/ai/src/services/model_catalog.ts',
      anchor: '    const key = catalogRowKey(entry)',
      replacement: '    const key = entry.id',
      caughtBy: {
        kind: 'none',
        ticket:
          'No scanner, and W5 says why in those words: the pair key is DATA and not a type, so ' +
          'what is wrong about this plant is the VALUE the identity carries and not a pattern in ' +
          'the text. A rule requiring the call would be a spelling rule any wrapper satisfies, ' +
          'and `seen.add(entry.id)` stays writable by anybody. The oracle is ' +
          'behavior_model_catalog_admission.spec.ts, the case named \u201ctwo rows for one id on ' +
          'DIFFERENT providers are two routable models\u201d, which the old spec could not express ' +
          'because its duplicate was a same-provider spread.',
      },
      why:
        'The shipped defect restored: the dedupe keyed on the id alone refused a whole catalog ' +
        'over a second provider serving one id, which is how an OpenAI-compatible mirror of the ' +
        'same weights is ordinarily declared. The refusal message argued the winner would ' +
        'otherwise depend on write order, and the tie-break at the end of `compare` already ' +
        'made that false. It is a SECOND site rather than a note on the first because rule 4 ' +
        'asks for two, and because the two halves of this rail are genuinely two things: a ' +
        'ceiling on a leaf and an identity for a row.',
      severity: 'high',
      reviewed: '2026-11-20',
      closedBy: 'd78850d',
    },
  ],
  'D1-I6': [
    {
      id: 'mut.ai_d1_i6_context_criterion_subtracts_again',
      pattern: 'D1-I6',
      location: 'packages/ai/src/services/model_router.ts',
      anchor: '    rank: (a, b) => descending(contextKey(a.entry), contextKey(b.entry)),',
      replacement:
        '    rank: (a, b) =>' +
        String.fromCharCode(10) +
        '      ((contextKey(b.entry) ?? Number.NEGATIVE_INFINITY) -' +
        String.fromCharCode(10) +
        '        (contextKey(a.entry) ?? Number.NEGATIVE_INFINITY)) as Ordering,',
      caughtBy: {
        kind: 'none',
        ticket:
          'No scanner, and the reason is the shape of the defect rather than a gap: what is wrong ' +
          'about this plant is the VALUE it answers on one input pair, not a pattern in the text. ' +
          'The real oracle is the compiler, which refuses the subtraction outright, and this ' +
          'replacement pays a cast to get past it so that something other than tsc can be ' +
          'watched. A scan banning the word `-` in this file would fire on `a.index - b.index` ' +
          'and on nothing that matters. The spec oracle is ' +
          'behavior_model_router.spec.ts, the case named \u201ca criterion after context still runs ' +
          'when neither entry declares a window\u201d, which goes red on the chosen model.',
      },
      severity: 'high',
      reviewed: '2026-11-20',
      closedBy: 'fd3fc79',
      why:
        'THE DEFECT WAS A NaN THAT NOTHING COULD SEE. `-Infinity - -Infinity` is NaN, `compare` ' +
        'tested `verdict !== 0`, NaN is not 0, so the NaN was returned as a verdict and every ' +
        'criterion after `context` was skipped. Afterwards nothing looked wrong: the engine ' +
        'coerces NaN to +0 and the sort is stable, so the pair tied and ranked by catalog ' +
        'position, which is a plausible answer and the wrong one. This plant restores the ' +
        'arithmetic WITH the sentinel, because both halves were needed to produce the NaN, and ' +
        'it keeps the combinator-shaped call out of the way so only the value is wrong.',
    },
    {
      id: 'mut.ai_d1_i6_context_description_drifts_from_its_prose',
      pattern: 'D1-I6',
      location: 'packages/ai/src/services/model_router.ts',
      anchor:
        "      'larger declared context window first, and an entry declaring none sorts LAST rather than ' +",
      replacement: "      'larger declared context window first',",
      caughtBy: {
        kind: 'none',
        ticket:
          'No scanner: whether a sentence is TRUE of a comparator is not a property of its text, ' +
          'and a rule requiring the words would be a spelling rule any paraphrase satisfies. The ' +
          'oracle is contracts_ai_route_criteria_documented.spec.ts, which holds each published ' +
          'bullet against the string ROUTE_CRITERIA carries, word for word, in BOTH directions, ' +
          'so this plant reddens the case named \u201cevery table description is the published ' +
          'bullet, word for word\u201d.',
      },
      severity: 'low',
      reviewed: '2026-11-20',
      closedBy: 'fd3fc79',
      why:
        'THE SECOND SITE, AND IT IS THE HALF THAT HAD ALREADY SHIPPED WRONG, approached from the ' +
        'direction a corpus of comment-stripped anchors can reach. The published prose promised a ' +
        'host that an undeclared context window is neutral rather than last, from the day the ' +
        'implementation was repaired until W6, so the one criterion whose behaviour had been ' +
        'fixed was the one the prose was wrong about, in the direction an operator would plan ' +
        'around. Nothing could see it, because a docblock is not a control and the api report ' +
        'does not carry TSDoc bodies. The drift is one string in two readers now, and this plant ' +
        'shortens the data half while leaving the prose alone, which is the mirror of putting the ' +
        'old sentence back: both directions were planted and watched against the real tree. A ' +
        'TSDoc anchor was tried first and this corpus refused it, correctly: rule 1 judges an ' +
        'anchor raw AND comment-stripped and wants one match of each, so no comment can ever be ' +
        'a mutant site here.',
    },
  ],
  'D1-I4': [
    {
      id: 'mut.ai_d1_i4_residency_resolver_awaited_bare',
      pattern: 'D1-I4',
      location: 'packages/ai/src/services/residency_gate.ts',
      anchor: '    result = await callHostSeam({',
      replacement:
        '    result = await (resolver as (t: unknown) => unknown)(tenant)' +
        String.fromCharCode(10) +
        '    void callHostSeam({',
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-host-seam.mjs',
        auditor: 'checkReadersGoThroughTheDoor',
      },
      why:
        'The shipped defect restored, and it takes a cast because W4 made the field a union whose ' +
        'arms are not all callable: there is no spelling of a bare await that compiles. That is ' +
        'why the CAST is what the rule reports rather than the call. The defect itself is the ' +
        'host residency hook awaited with nothing bounding the wait and nothing remembering the ' +
        'answer, so a hung resolver held the request before a model was chosen and a flaky one ' +
        'was three chances at a 403 on a re-routed chat request. THE FIRST VERSION OF THE RULE ' +
        'LET THIS EXACT PLANT THROUGH: it watched `ai.residency(` and every reader binds the hook ' +
        'to a local first, so the guard stayed green over the defect it exists to catch. A local ' +
        'bound to a seam field is tracked now, inside its own brace span.',
      severity: 'high',
      reviewed: '2026-11-20',
      closedBy: '5776801',
    },
    {
      id: 'mut.ai_d1_i4_request_scope_built_on_a_dead_controller',
      pattern: 'D1-I4',
      location: 'packages/ai/src/gateway/gate_chain.ts',
      anchor: '  const base: AiGateBase = { ctx, tenant, policy, scope: hostSeamScopeFor(ctx) }',
      replacement:
        '  const base: AiGateBase = {' +
        String.fromCharCode(10) +
        '    ctx,' +
        String.fromCharCode(10) +
        '    tenant,' +
        String.fromCharCode(10) +
        '    policy,' +
        String.fromCharCode(10) +
        '    scope: jobHostSeamScope(new AbortController().signal),' +
        String.fromCharCode(10) +
        '  }',
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-host-seam.mjs',
        auditor: 'checkAbortControllersAreDeclared',
      },
      why:
        'The second site, and it is the half a type cannot hold: the brand says a scope came from ' +
        'a mint, never that the mint was handed a live request. This plant builds the request ' +
        'path a JOB scope over a controller nobody holds, which typechecks, runs, and silently ' +
        'restores the state `types/model_catalog.ts:183` was filed for, a seam whose contract ' +
        'promises it fires on client disconnect being handed a signal that cannot fire. The ' +
        'oracle is the abort-controller census rather than the scope census, because the row for ' +
        'this file legitimately admits a scope mint: what is wrong is where the SIGNAL came ' +
        'from, and an undeclared `new AbortController()` is exactly that question written down.',
      severity: 'medium',
      reviewed: '2026-11-20',
      closedBy: '5776801',
    },
  ],
  'D1-I1': [
    {
      id: 'mut.ai_d1_i1_unbounded_framer_tail',
      pattern: 'D1-I1',
      location: 'packages/ai/src/providers/wire/sse_frames.ts',
      anchor: 'const pending = budgetOf(source).frameBuffer(AI_WIRE_FRAME_MAX_CHARS)',
      replacement:
        "let pending = ''\n  const grow = (chunk: string): void => {\n    pending += chunk\n  }",
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-wire-bound.mjs',
        auditor: 'checkNoGrownLocals',
      },
      why:
        'The framer held `buffer = buffer + decoder.decode(chunk)` and shrank it only when a frame ' +
        'boundary arrived, so a response carrying none grew one string to the size of the whole ' +
        'body while every per-frame bound read green. The repair makes the ceiling apply to what is ' +
        'PENDING rather than to the response, which is why 2 MB with no boundary refuses and 2 MB of ' +
        'ordinary frames passes. This mutant restores the SHAPE rather than the whole historical ' +
        'body, and the bound is worth stating: a single anchor cannot rewrite two places, so the ' +
        'growth is reached from a helper instead of from the loop. The shape is what the scan judges, ' +
        'a local declared empty and then grown, and both halves are required so the one-character ' +
        '`carry` one line below stays clean, which was verified by planting this against the real ' +
        'tree and watching exactly one row appear.',
      severity: 'high',
      reviewed: '2026-11-12',
      closedBy: '1616dcf',
    },
    {
      id: 'mut.ai_d1_i1_anthropic_tool_args_plus_equals',
      pattern: 'D1-I1',
      location: 'packages/ai/src/providers/wire/anthropic_sse.ts',
      anchor: 'if (block) block.args.append(delta.partial_json)',
      replacement: 'if (block) block.args += delta.partial_json',
      caughtBy: {
        kind: 'none',
        ticket:
          'No scanner refuses this and none should. `ToolBlock.args` is a `WireAccumulator`, an ' +
          'interface with no `+`, so the oracle is the typecheck: with the field left typed, this ' +
          'replacement reddens tsc ON THIS LINE and on no other, which was measured by planting ' +
          'and is the exact claim W1 makes. A scan asserting what the compiler already asserts is ' +
          'the redundant device this bundle punishes, so the row says `none` rather than inventing ' +
          'a guard. What this corpus adds is the anchor: the day somebody widens the field back to ' +
          '`string`, rule 1 reports that the repaired text is gone.',
      },
      why:
        'The Anthropic dialect accumulated tool arguments across `input_json_delta` chunks with no ' +
        'ceiling, which is one of the four confirmed wire OOMs and the one a forced tool call ' +
        'reaches most cheaply. The repair is a type rather than a check: the accumulator is minted ' +
        'only with a required cap, so an unbounded one has no spelling, and the refusal is ' +
        'fail-closed because handing the tool loop half a JSON document is what ' +
        '`tool_input.ts` already refuses to do.',
      severity: 'high',
      reviewed: '2026-11-12',
      closedBy: '1616dcf',
    },
    {
      id: 'mut.ai_d1_i1_openai_tool_args_plus_equals',
      pattern: 'D1-I1',
      location: 'packages/ai/src/providers/wire/openai_sse.ts',
      anchor: 'existing.args.append(entry.function.arguments)',
      replacement: 'existing.args += entry.function.arguments',
      caughtBy: {
        kind: 'none',
        ticket:
          'The same reasoning as its Anthropic twin: the oracle is the typecheck and a scanner ' +
          'holding it would be redundant. It is a SECOND row rather than a note on the first ' +
          'because rule 4 asks for two mutants from different call sites, and because the two ' +
          'dialects are the two sites: their own error-classification comment says these two must ' +
          'not diverge, and an accumulator bounded in one and not the other is precisely the next ' +
          'unbounded accumulator W1 warns about.',
      },
      why:
        'The OpenAI-compatible dialect grew `existing.args` across `delta.tool_calls[]` chunks with ' +
        'no ceiling, the same defect one directory over. Closed by the same mint in the same commit, ' +
        'and kept as its own mutant so a repair that lands in one parser and not the other is a red ' +
        'run rather than a half-finished invariant nobody measured.',
      severity: 'high',
      reviewed: '2026-11-12',
      closedBy: '1616dcf',
    },
  ],
  'D1-I3': [
    {
      id: 'mut.ai_d1_i3_half_open_folds_in_a_stale_verdict',
      pattern: 'D1-I3',
      location: 'packages/ai/src/services/provider_circuit.ts',
      anchor:
        '        if (!admission.holdsProbe) {' +
        String.fromCharCode(10) +
        '          entry.lastTouchedAt = now' +
        String.fromCharCode(10) +
        '          return' +
        String.fromCharCode(10) +
        '        }',
      replacement: '        void admission',
      caughtBy: {
        kind: 'none',
        ticket:
          'No scanner, and this one could not have one: whether the half-open arm READS the field ' +
          'is a property of the state machine rather than of its text, and a scan requiring the ' +
          'identifier would be satisfied by a void of it. The oracle is ' +
          'resilience_provider_circuit_state_machine.spec.ts, the case W3 names: a verdict from a ' +
          'call that does NOT hold the probe leaves half-open alone. That case did not exist before ' +
          'this rail and could not: deleting the old spec call to admit left it green, because ' +
          'record took a key and the recording side never knew the difference.',
      },
      severity: 'high',
      reviewed: '2026-11-19',
      closedBy: 'cfed1e8',
      why:
        'THE DEFECT WAS THE ABSENCE OF THIS TEST, so the mutant is its deletion: three findings ' +
        'sat on one line, and a call admitted before the circuit opened was credited as the ' +
        'half-open probe and closed the window on a success that proved nothing about recovery. ' +
        'The replacement keeps the parameter used, so the plant is not a lint failure wearing a ' +
        'mutant name: what it removes is the DECISION.',
    },
    {
      id: 'mut.ai_d1_i3_the_refusal_widens_its_own_retry_after',
      pattern: 'D1-I3',
      location: 'packages/ai/src/services/provider_circuit.ts',
      anchor: '    const retryAfterMs = this.#nextAdmitAtMs(entry, now) ?? 0',
      replacement:
        '    const retryAfterMs = this.#nextAdmitAtMs(entry, now) ?? this.#settings.openMs',
      caughtBy: {
        kind: 'none',
        ticket:
          'The oracle is ai_circuit_admission_is_single_sourced.spec.ts, the case that requires ' +
          'the refusal not to re-derive the window. No scanner, because the subject is one ' +
          'expression in one method and the spec reads that method by name, which a corpus-wide ' +
          'scan cannot do without re-implementing a parser.',
      },
      severity: 'medium',
      reviewed: '2026-11-19',
      closedBy: 'cfed1e8',
      why:
        'THE SECOND FILED LOCATION OF THIS PATTERN AND A DIFFERENT DEFECT: finding 144, a ' +
        'half-open refusal advertising Retry-After 1 while the breaker holds for up to a full ' +
        'window. The plant restores the fallback, and what makes it worth a mutant rather than a ' +
        'note is that the arm it restores is UNREACHABLE: it fired only for an entry with no ' +
        'openedAt, which is a closed circuit, and nothing refuses from one. So the mutant is a ' +
        'second computation of a quantity that has one reader, which is exactly the shape the ' +
        'rule exists to refuse, and its value was wrong in the bargain.',
    },
  ],
  'D1-I2': [
    {
      id: 'mut.ai_d1_i2_the_ternary_is_back_at_the_chat_adapter',
      pattern: 'D1-I2',
      location: 'packages/ai/src/providers/base_provider.ts',
      anchor:
        "      const verdict = classifyEgressFailure({ kind: 'http', status: res.status })" +
        String.fromCharCode(10) +
        '      throw new AIException(verdict.code, `${this.name} returned HTTP ${res.status}`)',
      replacement:
        "      const verdict = { code: res.status === 429 ? 'rate_limited' : " +
        "'provider_unavailable' } as const",
      caughtBy: {
        kind: 'none',
        ticket:
          'No scanner, and the reason is the shape of the defect rather than a gap: the verdict is a ' +
          'VALUE, so what is wrong about this mutant is the answer it carries and not a pattern in ' +
          'the text. The single-sourcing spec would catch a ternary written at a call site, which is ' +
          'the regression a later author writes by hand, and this plant deliberately keeps the ' +
          'classifier-call shape so the scan stays silent and only the verdict is wrong. The oracle ' +
          'is security_vendor_4xx_never_opens_the_circuit.spec.ts, the 401 case and the 400 case: ' +
          'that whole file exists because this plant survived 2703 tests before it did.',
      },
      severity: 'high',
      reviewed: '2026-11-19',
      closedBy: '3692c6d',
      why:
        'THE MUTANT THAT SURVIVED BEFORE ITS WITNESS EXISTED, which is why this row names a ' +
        'spec rather than a scanner. Restoring the ternary left the entire AI suite green over ' +
        '2703 tests: the classifier, both total records and the single-sourcing scan were all ' +
        'in place, and nothing drove a vendor 4xx through a provider and looked at what the ' +
        'caller got. The plant is shaped to keep compiling, so the rest of the arm is ' +
        'untouched and only the VERDICT is wrong, which is exactly the regression a later ' +
        'author would write by hand.',
    },
    {
      id: 'mut.ai_d1_i2_loopback_is_a_prefix_again',
      pattern: 'D1-I2',
      location: 'packages/ai/src/services/residency_gate.ts',
      anchor: '  return isLoopbackUrl(baseUrl)',
      replacement: "  return new URL(baseUrl).hostname.toLowerCase().startsWith('127.')",
      caughtBy: {
        kind: 'none',
        ticket:
          'No scanner: whether a hostname classifier is CORRECT is not a property of its text, and a ' +
          'scan requiring the call to isLoopbackUrl would be a spelling rule any wrapper satisfies. ' +
          'The oracle is security_residency_gate.spec.ts, the attacker-hostname case, with the ' +
          'anti-inert case beside it for the widening: re-pointing at isInternalAddressLiteral keeps ' +
          'the first case green and admits every RFC1918 endpoint under local-only.',
      },
      severity: 'high',
      reviewed: '2026-11-19',
      closedBy: '3692c6d',
      why:
        'The shipped defect, restored to its sharpest line. `127.0.0.1.attacker.example` passes ' +
        "a prefix test and is a public host, so `local-only` sent the tenant's prompts to " +
        'whoever registered the name. The WIDENING is the second half and has its own oracle: ' +
        're-pointing at `isInternalAddressLiteral` keeps this case green, because an attacker ' +
        'hostname is not an internal literal either, and admits every RFC1918 endpoint under a ' +
        'posture that says the data stays on this machine.',
    },
    {
      id: 'mut.ai_d1_i2_unbounded_embedding_body',
      pattern: 'D1-I2',
      location: 'packages/ai/src/providers/openai_compatible_embedding_provider.ts',
      anchor: 'return parseOpenAiEmbeddings(JSON.parse(bounded), model)',
      replacement: 'return parseOpenAiEmbeddings(await res.json(), model)',
      caughtBy: { kind: 'scanner', script: 'check-bounded-reads.mjs', auditor: 'judge' },
      why:
        'The one violation `check-bounded-reads.mjs` found on its first run over the real workspace, ' +
        'and the site `FIXORDER.md` names when it says the buffered path leaves this provider OOMing ' +
        'on a 2 GB 200. `.json()` takes no ceiling from the caller at all, so a site reading that way ' +
        'has silently adopted whatever the dial passed. Re-introducing it must turn that scan red, ' +
        'which is the half of EGR-01 the compiler cannot hold: `maxBytes` being required makes the ' +
        'TRANSPORT unavoidable, and nothing in the type system stops a caller reaching past it for ' +
        'the standard `Response` methods, which cannot be removed.',
      severity: 'medium',
      reviewed: '2026-11-11',
      closedBy: 'daf3c5e',
    },
  ],
} as const
