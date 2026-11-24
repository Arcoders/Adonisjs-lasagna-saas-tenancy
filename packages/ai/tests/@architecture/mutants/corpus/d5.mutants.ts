import type { Mutant } from '../closed_patterns.js'

/**
 * D5, the cost and quota rail. THREE patterns have mutants today, `D5-I3` being the newest and the
 * LAST CRITICAL in the whole corpus.
 *
 * ## D5-I3 NEEDED NO `floorExceptions` ROW, WHICH THE LEDGER EXPECTED IT TO
 *
 * `mutant-coverage.debt.json` names it the sharpest case of a critical with a single filed
 * location, so rule 4's floor of two mutants from different call sites "cannot be met from the work
 * list" and it would get an exception row with the reason. It did not need one: Q3 closed THREE
 * reserve sites and two of them are in the filed location's own file, so the floor is met by call
 * sites the repair genuinely has. The lesson is narrow and reusable: that ledger note counts FILED
 * locations, and a repair whose subject is a choke usually touches more sites than the round
 * filed. `D5-I4` has three because three of
 * its four locations are closed: MTR-02 retired `isCarriedReservation` in `ec2cc0f` and
 * `carriedReservation` over sol's `parseQuotaReservation` is what stands there now. `D5-I1` has
 * two, from `28b4ca9`, and they are the two faces of one promise nothing kept: a docblock saying
 * the estimator "rounds UP to whole micros" over a body that never rounded the total, and a divisor
 * floored to zero inside the function that prices pictures.
 *
 * ## ONE OF THE TWO IS CAUGHT BY A SCANNER AND THE OTHER CANNOT BE, WHICH IS THE PAIR'S POINT
 *
 * Q1's mechanism is a brand, so the arithmetic defect is a compile error: `perCall * calls + ...`
 * is a `number` and does not satisfy `WholeMicros`, measured by planting it for TS2322. A mutant
 * has to get PAST the compiler to be a mutant at all, so the only way to re-plant that defect is
 * through the cast the brand cannot refuse, and that is exactly the hole
 * `check-ai-money-mint.mjs` was written for. So the first mutant is caught by a named guard, and
 * what it proves is not that the brand works but that its residue is guarded.
 *
 * The second cannot be caught by anything at scan level and says so. A divisor used at the wrong
 * precision is arithmetic, in a line whose shape is identical either way, and the only thing that
 * can tell `Math.floor(0.5)` from `0.5` is a case that seeds a divisor between zero and one.
 * Nothing in the suite did: the estimator spec iterated `[undefined, 0, -1, NaN, Infinity]` and
 * the price-unknown spec `[0, -1, NaN]`, so the "clamped down" assertion stayed green over the
 * shipped defect for the life of the package.
 *
 * `D5-I4` is also the pattern that makes rule 4's floor measurable rather than assumed. The floor
 * asks for at least two mutants from different call sites for a critical or high pattern, and this
 * one can meet it because its repair touched three sites. Its sibling `D5-I3` cannot: the census
 * gives it exactly ONE location, the critical at `embedding_ingestion_service.ts:280`, so a second
 * mutant would have to be planted at a site nobody chose, which rule 1 forbids in those words. That
 * is declared in `mutant-coverage.debt.json` rather than papered over, and it is not a property of
 * this rail: 17 of the 47 critical-or-high patterns have a single location.
 *
 * The three `D5-I4` rows below are the defect's three faces and the finding named all three: a
 * hand-rolled check that was wrong in BOTH directions at once, rejecting the documented inert
 * handle while accepting a reservation that settles nothing, plus the tenant-pairing half that
 * belongs to this package rather than to sol.
 *
 * ## `D5-I2`'S TWO ARE BOTH AT THE CRITICAL'S OWN SITE, AND ONLY ONE IS SCANNABLE
 *
 * `reserveForOffload` is where the currency reserve had no precondition, and rule 4's floor is met
 * from two anchors in that one file rather than from two files, which is the second pattern in this
 * corpus to do that. The two are not the same defect twice: the first restores the bare reserve,
 * which the new scan refuses by file, and the second keeps the mint and throws its ANSWER away,
 * which no scan can see because the call is still there and still the only one.
 *
 * The second is the sharper of the two, and it is the risk Q2's own `null` member creates: `null`
 * means "this plan has no money to hold", so a path that reaches it for a PRICED plan passes the
 * budget gate holding nothing, and the worker then settles against a reservation that was never
 * placed. The type cannot tell those two `null`s apart, which is why the oracle is a case asserting
 * that a priced model places both holds in order.
 */
export const D5_MUTANTS = {
  'D5-I8': [
    {
      id: 'mut.ai_d5_i8_no_body_is_an_empty_document',
      pattern: 'D5-I8',
      location: 'packages/ai/src/services/embedding_ingestion_service.ts',
      anchor: "    if (!body) return { ok: false, reason: 'empty_body' }",
      replacement: "    if (!body) return { ok: true, text: '' as NonEmptyText }",
      caughtBy: {
        kind: 'none',
        ticket:
          'No scan, and Q8 asks for none in those words: this is one private method in one file, ' +
          'and a rule with one subject is the redundant device this bundle punishes. The brand ' +
          'makes the plant need a CAST, which is the shape `check-ai-invariant-17.mjs` scans for ' +
          'the one exported brand in this package, and this one is unexported precisely so no ' +
          'call site outside the module can write that cast. The oracle is `a 204 with no body at ' +
          'all is a typed refusal`.',
      },
      why:
        'The shipped line, restored through the only spelling the brand leaves: a cast. It is the ' +
        'arm the result union closes on its own, and the defect it restores is the one the finding ' +
        'measured, an ingest of nothing answering `{ count: 1, inserted: 1 }` on a permissive ' +
        'backend and recording a provider FAILURE against a healthy circuit on a strict one.',
      severity: 'medium',
      reviewed: '2026-11-19',
      closedBy: '89e59da',
    },
    {
      id: 'mut.ai_d5_i8_the_zero_chunk_arm_the_union_cannot_close',
      pattern: 'D5-I8',
      location: 'packages/ai/src/services/embedding_ingestion_service.ts',
      anchor: "    if (text === null) return { ok: false, reason: 'empty_body' }",
      replacement: '    if (text === null) return { ok: true, text: NON_EMPTY as NonEmptyText }',
      caughtBy: {
        kind: 'none',
        ticket:
          'Same reason as the arm above, and this is the sharper of the two: it is the case the ' +
          'review proved a union cannot reach, because a body object IS present and drains to ' +
          'nothing. The oracle is `a 200 with ZERO BYTES is a typed refusal too, which the union ' +
          'alone does not close`, plus the whitespace case beside it.',
      },
      why:
        'THE ARM THE RESULT UNION DOES NOT CLOSE, which is why the success member is branded rather ' +
        'than typed `string`. A 200 with zero bytes drains to `Buffer.concat([])`, which is the ' +
        'empty string and is perfectly assignable to a `text: string`, so every `ok: true` shape ' +
        'stays satisfiable without the brand. Planting it and the mint\u2019s own refusal separately ' +
        'is what showed the union and the brand are two controls rather than two names: remove ' +
        'either and the same two witnesses go red.',
      severity: 'medium',
      reviewed: '2026-11-19',
      closedBy: '89e59da',
    },
  ],
  'D5-I7': [
    {
      id: 'mut.ai_d5_i7_the_sole_dispatch_bounds_nothing',
      pattern: 'D5-I7',
      location: 'packages/ai/src/services/ingestion_queue.ts',
      anchor: '    if (bytes > AI_QUEUE_PAYLOAD_MAX_BYTES) {',
      replacement: '    if (bytes > Number.POSITIVE_INFINITY) {',
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-queue-dispatch-choke.mjs',
        auditor: 'checkMintBounds',
      },
      why:
        'THIS PLANT SURVIVED THE GUARD ONCE, which is why its rule reads a comparison rather than a ' +
        'mention. Every other rule is true of a sole dispatch that bounds nothing: the mint exists, ' +
        'it is the only dispatch, it has two callers, and it measures the payload. The first version ' +
        'of rule 4 asked only whether the ceiling was NAMED inside the body, and the name still ' +
        'appeared two lines down in the refusal message, so the defect wore the choke\u2019s name and ' +
        'the gate agreed. The behaviour it restores is the shipped one for the single-ingest path: a ' +
        'payload of any size reaches Redis, which accepts a multi-megabyte entry without ' +
        'complaining once.',
      severity: 'medium',
      reviewed: '2026-11-19',
      closedBy: '86e6562',
    },
    {
      id: 'mut.ai_d5_i7_the_dispatch_escapes_its_module',
      pattern: 'D5-I7',
      location: 'packages/ai/src/gateway/ai_embed_controller.ts',
      // Widened by one line, because `const jobId = ...` is two sites in this controller, the
      // single submit's and the batch's, and rule 1 refuses an anchor that matches either: a
      // mutation applied to an arbitrary one of several sites tests something nobody chose. This
      // one is the batch's, which is the method Q7 just took a bound away from.
      anchor:
        '    const jobId = (this.deps.newJobId ?? randomUUID)()\n' +
        '    try {\n      await queue.submitBatch(payload, jobId)',
      replacement:
        '    await (queue as never as { q: { dispatch: (a: 1) => void } }).q.dispatch(1)\n' +
        '    const jobId = (this.deps.newJobId ?? randomUUID)()\n' +
        '    try {\n      await queue.submitBatch(payload, jobId)',
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-queue-dispatch-choke.mjs',
        auditor: 'checkDispatchIsCornered',
      },
      why:
        'A second place a payload reaches Redis, written through a receiver the obvious pattern ' +
        'would miss: the review\u2019s correction to this invariant is that a rule keyed on ' +
        '`.queue.dispatch(` is evaded by `this.#queue` or `deps.rail` on the first attempt, so the ' +
        'rule is about WHERE and this plant spells the receiver differently on purpose. It is also ' +
        'the controller this rail just took a bound away from, which is the file a later author is ' +
        'most likely to put one back in.',
      severity: 'medium',
      reviewed: '2026-11-19',
      closedBy: '86e6562',
    },
  ],
  'D5-I6': [
    {
      id: 'mut.ai_d5_i6_the_deadline_is_absorbed_by_the_error_arm',
      pattern: 'D5-I6',
      location: 'packages/ai/src/gateway/cost_gate.ts',
      // RE-ANCHORED BY X2, which replaced the nested ternary this used to plant into with a
      // total `Record<HostCallFailure, AiUnpricedReason>`. The DEFECT is unchanged and still
      // expressible: the map answers the price book's own failure reason for a deadline, so a
      // race that gave up is filed as the book being broken. What changed is that the plant is
      // now two arms of a map rather than one branch of a ternary, which is the repair making
      // this harder to write and not impossible, exactly as the ticket below says.
      anchor: "  seam_deadline: 'price_book_timeout',\n  seam_threw: 'price_book_error',",
      replacement: "  seam_deadline: 'price_book_error',\n  seam_threw: 'price_book_error',",
      caughtBy: {
        kind: 'none',
        ticket:
          'No scan can see this: both arms are legal string literals reaching the same emission ' +
          'site, and which one is right depends on why the promise rejected. The oracle is `a ' +
          'price book that never settles refuses inside its deadline` in ' +
          '`security_ai_cost_price_unknown.spec.ts`, whose SECOND assertion is the one that ' +
          'catches it: the refusal still happens, so a case asserting only the refusal passes.',
      },
      why:
        'The failure mode the invariant names in its own mutant: a race whose rejection is read as ' +
        'a price-book FAILURE rather than as a deadline. The request still refuses, so nothing ' +
        'breaks and nothing is slow; what breaks is the operator, who is sent after a price book ' +
        'that was answering fine while the real answer is that it was too slow. It is the same ' +
        'shape as the fold Q5 closed one invariant earlier, in the metadata instead of in the ' +
        'return type, which is why the case asserts the reason rather than the refusal.',
      severity: 'medium',
      reviewed: '2026-11-19',
      closedBy: '023ea2c',
    },
    {
      id: 'mut.ai_d5_i6_the_price_book_is_awaited_bare',
      pattern: 'D5-I6',
      location: 'packages/ai/src/gateway/cost_gate.ts',
      // Still anchored past one line because the file has TWO raced calls, the gate's own and
      // the verdict's, and rule 1 refuses an anchor that matches either: a mutation applied to
      // an arbitrary one of several sites tests something nobody chose. This one is the
      // verdict's, which the router's budget filter drives once per candidate.
      //
      // RE-ANCHORED BY X2: the raced call is `runHostCallback` now, because `raceDeadline`
      // became module-private so a caller cannot assemble its own race and then decline to ask
      // which cause it had. The plant is the same defect in the same place, the price book
      // awaited BARE while still being handed a deadline, which is the worst version: the host
      // is told there is a deadline and the request waits for ever. The guard that catches it
      // had to learn the second spelling in this same commit, which is a rule that pinned a
      // spelling going red over a refactor while its property got stronger.
      // THE ANCHOR SPANS THE WHOLE RACED CALL and the replacement DELETES it, which took a
      // correction: the first re-anchoring left `runHostCallback(` in place and added a bare
      // await below it, and rule 5 reported that the positive control did not fire with the
      // message that the replacement was the likelier cause. It was right. The guard's rule 3
      // is a PROXIMITY read, declared crude in its own header: it looks back 400 characters for
      // a racing call, so a bare await sitting just under a raced one is inside the window and
      // reads as raced. A plant has to remove the race rather than sit beside it, which is also
      // the more faithful defect: an author who awaits bare does not leave the race there.
      anchor:
        '  const call = await runHostCallback({\n' +
        '    parent: signal,\n' +
        '    timeoutMs: settings.priceBookTimeoutMs,\n' +
        "    label: 'the ai price book',\n" +
        '    work: (deadline) => Promise.resolve(cost.priceBook(tenant, lookup, { signal: deadline })),\n' +
        '  })\n' +
        '  if (!call.ok) return PROBE_VERDICT_BY_CAUSE[call.cause]\n' +
        '  const resolved: unknown = call.value',
      replacement:
        '  const resolved: unknown = await Promise.resolve(\n' +
        '    cost.priceBook(tenant, lookup, { signal })\n' +
        '  )',
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-host-seams-raced.mjs',
        auditor: 'checkPriceBookIsRaced',
      },
      why:
        'The invariant\u2019s mutant (b), and the one place a scan earns its keep on this rail. The ' +
        'required parameter means a host always RECEIVES a deadline; it cannot make anybody race ' +
        'it, so an author who holds the signal and awaits bare has satisfied the compiler and ' +
        'reintroduced the defect. The signal is still passed here and still never fires, which is ' +
        'the worst version: the host is told there is a deadline and the request waits for ever. ' +
        'Rule 3 is declared crude in the guard\u2019s own header, and this is exactly the crudeness ' +
        'it buys.',
      severity: 'medium',
      reviewed: '2026-11-19',
      closedBy: '023ea2c',
    },
  ],
  'D5-I5': [
    {
      id: 'mut.ai_d5_i5_the_outage_reads_as_a_decision',
      pattern: 'D5-I5',
      location: 'packages/ai/src/services/model_router.ts',
      anchor: "if (verdict === 'unavailable') {",
      replacement: 'if (false as boolean) {',
      caughtBy: {
        kind: 'none',
        ticket:
          'No scan can see this and none should try: the arm is three lines of control flow, and ' +
          'what makes it right is what it does to the consent gate, which is dataflow. The oracle ' +
          'is `a price book that CANNOT ANSWER for home arms the consent gate` in ' +
          '`behavior_model_router.spec.ts`, which asserts BOTH halves, that consent was asked and ' +
          'that the drop names the outage rather than a decision.',
      },
      why:
        'Framing 226 restored at the only place it can still be written. The vocabulary makes the ' +
        'fold unspellable at the seam, so the way back is to receive the third member and treat it ' +
        'as the second: the candidate is dropped `unpriced` and `homeIsDown` stays false. The cost ' +
        'is the one the finding measured: an operator is told their catalog is unpriced while their ' +
        'price book is down, and a tenant is crossed to another vendor, admitted, with nobody ' +
        'having consented, during an outage.',
      severity: 'medium',
      reviewed: '2026-11-19',
      closedBy: 'f1cc106',
    },
    {
      id: 'mut.ai_d5_i5_the_outage_refuses_here_instead_of_demoting',
      pattern: 'D5-I5',
      location: 'packages/ai/src/services/model_router.ts',
      anchor: "price_unavailable: 'demotes',",
      replacement: "price_unavailable: 'refuses',",
      caughtBy: {
        kind: 'none',
        ticket:
          'The disposition is a table of words and both words are legal, so nothing at scan level ' +
          'can judge which one a reason should carry. The oracle is `a catalog nothing can be ' +
          'priced for DEMOTES, so the cost gate answers`, and that case exists BECAUSE this plant ' +
          'survived the whole suite once.',
      },
      why:
        'THIS MUTANT IS WHY ITS ORACLE EXISTS. Planted during the rail it survived every test, so ' +
        'nothing held the classification Q5 had just chosen. Its effect is a real behaviour change: ' +
        'a price-book outage comes back as the ROUTER refusing, with a sentence about a catalog ' +
        'that is perfectly fine, instead of being handed to the cost gate, which refuses with a 402 ' +
        '`cost_price_unknown` from the one emission site, with its own guard, naming the model that ' +
        'was actually going to be dialled. It is also the shape the old `Set<string>` made ' +
        'invisible, since the classification of a new reason was decided by the absence of a row.',
      severity: 'medium',
      reviewed: '2026-11-19',
      closedBy: 'f1cc106',
    },
  ],
  'D5-I2': [
    {
      id: 'mut.ai_d5_i2_bare_reserve_without_the_precondition',
      pattern: 'D5-I2',
      location: 'packages/ai/src/services/embedding_ingestion_service.ts',
      // RE-ANCHORED BY X8 (D3-I8), IN THE COMMIT THAT MOVED THE LINE, which is what rule 1 asks
      // for in those words. The old anchor was
      // `const placed = await reserveCostPlan(this.deps.quota, tenant, plan)` and it stopped
      // matching because X8 gave `reserveCostPlan` a required `hold: CallHold`: the call now
      // passes `nextCallHold(plan, 1)` and the `plan === null` arm moved up to this call site,
      // because a hold has to be minted FROM a plan.
      //
      // THE DEFECT IT PLANTS IS UNCHANGED and the replacement is almost unchanged too: it still
      // bypasses the one mint and reserves `plan.worstCaseMicros` directly, with none of the
      // zero-hold precondition. X8 makes that read the whole-request aggregate rather than a call
      // hold, which is a second thing wrong with the same line and is somebody else's rule; what
      // this row proves is still that `check-ai-reserve-choke.mjs` sees a reserve that skipped the
      // choke.
      anchor:
        '          : await reserveCostPlan(this.deps.quota, tenant, plan, nextCallHold(plan, 1))',
      replacement:
        '          : { reservation: await this.deps.quota.reserve(tenant, plan.quota, plan.worstCaseMicros), plan }',
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-reserve-choke.mjs',
        auditor: 'checkReserveOwners',
      },
      why:
        'Framing 1045 restored exactly: the offload submit reserves currency with none of the ' +
        'precondition its two siblings restated. The engine demands `Math.floor(worstCase) > 0` and ' +
        'refuses with an UNTYPED `Error`, which this service classifies as `rate_limit_unavailable`, ' +
        'so a host pricing a self-hosted model at nothing had every async ingest to it answer a ' +
        'retryable 503 for ever, naming the rate limiter while the cause sat in the price book. The ' +
        'scan catches it by rule 3 rather than by rule 1: the file IS a declared reserve owner, for ' +
        'its two token reserves, so what gives the plant away is the quota argument being a plan\u2019s ' +
        'rather than the token quota, which is the one escape a file rule leaves open.',
      severity: 'high',
      reviewed: '2026-11-19',
      closedBy: '581ac50',
    },
    {
      id: 'mut.ai_d5_i2_the_mint_answer_is_thrown_away',
      pattern: 'D5-I2',
      location: 'packages/ai/src/services/embedding_ingestion_service.ts',
      anchor: 'costReservation = placed === null ? null : placed.reservation',
      replacement: 'costReservation = null',
      caughtBy: {
        kind: 'none',
        ticket:
          'No scan reaches this one and none can: the mint is called, it is the only call, and its ' +
          'answer is discarded one line later. A rule about who may reserve says nothing about who ' +
          'reads the reservation. The oracle is `a priced model still places both holds, money ' +
          'first` in `security_ingestion_offload_reserve_and_regate.spec.ts`, which asserts the ' +
          'ORDER of the two reserves that reached the engine, so a dropped currency hold shows up ' +
          'as a one-element list.',
      },
      why:
        'The risk Q2\u2019s `null` member creates, which is worth a mutant precisely because the type ' +
        'cannot see it. `null` from the mint means "this plan has no money to hold", a supported ' +
        'posture for a zero-priced model. A path that reaches the same `null` for a PRICED plan ' +
        'passes the budget gate holding nothing, answers 202, and leaves the worker settling against ' +
        'a reservation that was never placed, which is the opposite failure from the one the ' +
        'critical had and just as quiet: no refusal, no 503, and a budget that never moves.',
      severity: 'high',
      reviewed: '2026-11-19',
      closedBy: '581ac50',
    },
  ],
  'D5-I3': [
    {
      id: 'mut.ai_d5_i3_the_offload_holds_one_chunk_for_a_megabyte',
      pattern: 'D5-I3',
      location: 'packages/ai/src/services/embedding_ingestion_service.ts',
      anchor:
        '      estimateEmbeddingTokens(submitChars, resolveCostSettings(this.deps.aiConfig?.cost)),',
      replacement: '      this.deps.config?.maxEmbeddingTokens ?? 512,',
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-reserve-choke.mjs',
        auditor: 'checkTokenFigureIsDerived',
      },
      severity: 'critical',
      reviewed: '2026-11-24',
      closedBy: '5f40c48',
      why:
        'THE FILED LOCATION AND THE LAST CRITICAL IN THE CORPUS. At a submit the document is not ' +
        'in hand, so the character bound the request is subject to IS `ingestionMaxBytes` -- the ' +
        'very number the CURRENCY side of this same function passes as `promptChars` twenty lines ' +
        'above. The token side reserved a per-chunk 512 instead, so one function priced forty ' +
        'thousand characters and reserved 512 tokens for them, and on a `sourceUrl` ingest the ' +
        'gap is about 500x because the drained document arrives as ONE text. Under-reserving is ' +
        'not merely imprecise: settle clamps to the reservation, so the excess stops being ' +
        'RECORDED rather than being refused, and the budget reads healthy while it is spent.',
    },
    {
      id: 'mut.ai_d5_i3_the_inline_path_multiplies_a_constant_by_a_chunk_count',
      pattern: 'D5-I3',
      location: 'packages/ai/src/services/embedding_ingestion_service.ts',
      anchor:
        '      estimateEmbeddingTokens(promptChars, resolveCostSettings(this.deps.aiConfig?.cost)),',
      replacement: '      texts.length * (this.deps.config?.maxEmbeddingTokens ?? 512),',
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-reserve-choke.mjs',
        auditor: 'checkTokenFigureIsDerived',
      },
      severity: 'critical',
      reviewed: '2026-11-24',
      closedBy: '5f40c48',
      why:
        'THE SECOND SITE, WHICH IS WHY THIS PATTERN NEEDED NO `floorExceptions` ROW after all. The ' +
        'ledger says D5-I3 is the sharpest case of a critical with ONE filed location, so rule 4 ' +
        'could not be met from the work list; Q3 closed three reserve sites and two of them are in ' +
        'this file, so the floor is met by call sites the repair genuinely has rather than by a ' +
        'site nobody chose. This is the always-on inline path, defective at about four-fold in the ' +
        'DEFAULT posture, which is the posture almost every deployment runs: `texts.length * 512` ' +
        'against a chunk bound of 8000 characters over a divisor of 4, which implies 2000. It is ' +
        'also wrong in the OTHER direction, holding 300 tokens for three characters, which is the ' +
        'half the old spec title asserted as correct.',
    },
  ],
  'D5-I1': [
    {
      id: 'mut.ai_d5_i1_fractional_micros_through_a_cast',
      pattern: 'D5-I1',
      location: 'packages/ai/src/gateway/cost_gate.ts',
      anchor: 'return wholeMicros(\n    perCall * calls +',
      replacement: 'return <WholeMicros>(\n    perCall * calls +',
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-money-mint.mjs',
        auditor: 'checkNoForeignCast',
      },
      why:
        'Framing 1040, re-planted the only way it can still be written. The estimator promised whole ' +
        'micros in its own docblock and never rounded the total, because `priceFloor` hands back a ' +
        'price component exactly as the host declared it, so a `requestMicros` of 0.4 multiplied by ' +
        'the call count left this function fractional and reached the reserve amount, ' +
        '`estimatedCostMicros` on an append-only audit row, and an integer column whose checksum then ' +
        'reads a truncation of what the row stores. The brand makes the bare arithmetic a compile ' +
        'error, so the defect can only come back through a cast, which is what this plants and what ' +
        'rule 1 of the new scan refuses by file.',
      severity: 'high',
      reviewed: '2026-11-19',
      closedBy: '28b4ca9',
    },
    {
      id: 'mut.ai_d5_i1_divisor_floored_to_a_free_image',
      pattern: 'D5-I1',
      location: 'packages/ai/src/gateway/cost_gate.ts',
      anchor: 'const divisor = Math.min(pixelsPerToken, MAX_AI_IMAGE_PIXELS_PER_TOKEN)',
      replacement:
        'const divisor = Math.max(1, Math.min(Math.floor(pixelsPerToken), MAX_AI_IMAGE_PIXELS_PER_TOKEN))',
      caughtBy: {
        kind: 'none',
        ticket:
          'No scan can tell `Math.floor(0.5)` from `0.5`: the line has the same shape either way and ' +
          'the difference is arithmetic. The oracle is a case that seeds a divisor in the open ' +
          'interval, `a fractional divisor is used at the precision the price book declared it` in ' +
          '`behavior_ai_cost_estimator.spec.ts`, which is Q1\u2019s first mutant spec and the one the ' +
          'suite never had.',
      },
      why:
        'The shipped defect at the census\u2019s own `cost_gate.ts:323`, which is the most expensive ' +
        'divisor a host can declare being priced as if it were the cheapest. `Math.floor(0.5)` is 0 ' +
        'and the `Math.max(1, ...)` beside it raised that to 1, so a 1000x1000 image at half a pixel ' +
        'per token was charged 1,000,000 tokens instead of 2,000,000: an under-estimate, which is the ' +
        'one direction this module calls unrecoverable, because `settle` clamps to the reservation ' +
        'and an unreserved micro stops being RECORDED rather than being refused. The clamp was also ' +
        'guarding a state that cannot arrive, since the gate refuses a non-positive divisor before ' +
        'the arithmetic runs.',
      severity: 'low',
      reviewed: '2026-11-19',
      closedBy: '28b4ca9',
    },
  ],
  'D5-I4': [
    {
      id: 'mut.ai_d5_i4_hand_rolled_shape_check',
      pattern: 'D5-I4',
      location: 'packages/ai/src/services/ingestion_offload.ts',
      anchor: 'const parsed = parseQuotaReservation(value)',
      replacement:
        'const parsed = isNonEmptyString((value as { id?: unknown }).id) ? (value as QuotaReservation) : undefined',
      caughtBy: {
        kind: 'none',
        ticket:
          'No scan refuses a hand-rolled shape check standing in for a published parser. The rule ' +
          'belongs with the reserve choke `D5-I2` creates in wave 7, which is also where the sole-mint ' +
          'rule for reservations lands.',
      },
      why:
        'The exact defect MTR-02 retired: a 4-of-7 shape check guessing at a type the owning package ' +
        'now parses, which was wrong in both directions. It required a non-empty `id`, so it REJECTED ' +
        'the documented inert handle and refused an unbudgeted tenant a valid job at this boundary, ' +
        'and it never read `day`, `ttl` or `op`, which are the three the key builders and the TTL ' +
        'arithmetic use, so it ACCEPTED a reservation that settles nothing. Both follow from having to ' +
        'guess the shape, which is what a parser beside the type removes.',
      severity: 'critical',
      reviewed: '2026-11-11',
      closedBy: 'ec2cc0f',
    },
    {
      id: 'mut.ai_d5_i4_tenant_pairing_dropped',
      pattern: 'D5-I4',
      location: 'packages/ai/src/services/ingestion_offload.ts',
      anchor: 'return parsed.tenantId === tenantId ? parsed : undefined',
      replacement: 'return parsed',
      caughtBy: {
        kind: 'none',
        ticket:
          'Nothing refuses a queue payload whose reservation names another tenant. It is the isolation ' +
          'half of `D5-I4` and it has no scan of its own, because the check is about the PAIR and not ' +
          'about either value, which no source rule can see.',
      },
      why:
        'The half that stays this package’s question after MTR-02 moved the other one to sol. "Is ' +
        'this a reservation" is the owning package’s and `parseQuotaReservation` answers it; "does it ' +
        'name MY tenant" is a rule about the payload, because a reservation is plain data by the time ' +
        'it reaches Redis. Dropping the comparison lets a job settle one tenant’s budget against ' +
        'another tenant’s work, and a mismatched pair is either a bug or somebody editing keys.',
      severity: 'high',
      reviewed: '2026-11-11',
      closedBy: 'ec2cc0f',
    },
    {
      id: 'mut.ai_d5_i4_inert_handle_refused',
      pattern: 'D5-I4',
      location: 'packages/ai/src/services/ingestion_offload.ts',
      anchor: 'const tokenReservation = carriedReservation(body.tokenReservation, body.tenantId)',
      replacement:
        'const tokenReservation = isNonEmptyString((body.tokenReservation as { id?: unknown })?.id)\n' +
        '    ? carriedReservation(body.tokenReservation, body.tenantId)\n' +
        '    : undefined',
      caughtBy: {
        kind: 'none',
        ticket:
          'The inert handle has no scan protecting it anywhere in this package. `02-boundary.md` makes ' +
          'the unbudgeted posture supported and boot accepts it with severity `info`, so the rule that ' +
          'nothing may test a reservation for a non-empty id belongs with the reserve choke in wave 7.',
      },
      why:
        'The first direction of the original defect, re-introduced at the CALL SITE rather than inside ' +
        'the parser, which is the shape a repair is most likely to leave open: the parser is correct ' +
        'and a caller adds a non-empty-id guard in front of it because an empty id reads like missing ' +
        "data. An unbudgeted tenant is a supported posture whose handle carries `id: ''`, so every " +
        'one of its async ingests answers 202 and can then never run, which is the failure the row ' +
        'calls completely silent.',
      severity: 'high',
      reviewed: '2026-11-11',
      closedBy: 'ec2cc0f',
    },
  ],
} as const
