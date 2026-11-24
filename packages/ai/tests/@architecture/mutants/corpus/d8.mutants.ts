import type { Mutant } from '../closed_patterns.js'

/**
 * D8, the companion. Every pattern in the rail has a mutant now, and D8-I3 is the one that closes
 * it.
 *
 * ## D8-I3'S ORDERING HALF HAS NO FILABLE MUTANT, AND THAT IS A STATEMENT ABOUT THE MECHANISM
 *
 * P3 is two claims: the cap counts streams, and no companion state is written before a lease is
 * held. The first gets the member plant above. The second cannot be written at a census-named file
 * in an edit that COMPILES, and the reason is the repair: `AiCompanionSessionStore.open` takes a
 * `CompanionLease` whose brand key is a `unique symbol` its module does not export, so every text
 * edit that puts the write back in front of the admission is a type error rather than a latent
 * defect. Reordering the controller's two calls needs a lease that does not exist yet; widening
 * `#openOrResume`'s parameter to the unbranded shape makes its own call to `store.open` red;
 * dropping the argument is an excess-property error at the call site. The plant that IS latent,
 * `lease?: CompanionLease` in the store, compiles clean and turns
 * `check-ai-companion-lease-before-write.mjs` rule 1 red, and rule 6 refuses it as a row because
 * round 1 filed no location in `companion_session.ts`. It was planted and watched anyway on
 * 2026-11-22, which is the same refusal P2 and D8-I1 already record for `ai_rate_limiter.ts`.
 *
 * So the ordering half is held by the compiler, by that guard's declaration rules, and by
 * `security_companion_refused_attach_writes_nothing.spec.ts`, and not by a row here. A corpus that
 * invented one would be filing a defect the package cannot express.
 *
 * ## D8-I2 GETS ONE MUTANT AND RULE 6 REFUSES ITS OTHER, for the reason K5's row records
 *
 * P2 names two positives. The one that lands is the registry entry, in a file the anchor census
 * names. The other, `companion_handoff` flipped to `'principal'` in `AI_RATE_LIMIT_OP_AUDIENCE`,
 * cannot be filed: the record lives in `src/services/ai_rate_limiter.ts` and round 1 filed no
 * location there, so rule 6 refuses it. It was planted and watched anyway on 2026-11-21, and the
 * case "the rate limit on the anonymous op cannot starve its co-severity guards" goes red on it
 * alone while nothing else in the suite moves.
 *
 * P2 CLOSES NO LOCATION ON PURPOSE, which is why this pattern is in the crosswalk and not in
 * `COVERAGE.md`: it is a co-landing constraint on P1 rather than a repair of a filed defect. The
 * mutant is here all the same, because the property is real and the corpus is the only place a
 * reader can find out that somebody watched it hold.
 *
 * ## D8-I4's FOUR ARMS ARE THE DISPOSITION TABLE READ FOUR WAYS
 *
 * P4's three locations are one decision taken three times by accident, so its mutants are not
 * three edits at three sites: they are four edits to the ONE table and the ONE exit that replaced
 * them. Three of the four are caught by a witness rather than by a scan, which is declared rather
 * than apologised for: no exported auditor under `scripts/` can know whether an audit row was
 * written, and a rule asserting that a zone is the RIGHT zone for a code would be the table's own
 * argument copied into a grep.
 *
 * THE FOURTH IS THE ONE A SCAN CAN HOLD, and it is the honest weak half by construction. A
 * required discriminated argument does not stop an author writing a subjectless refusal; what it
 * buys is that they must do it deliberately and write down why, so the scannable property is the
 * writing-down and nothing more. P4 says that in those words and so does this.
 *
 * ## THE SITE IS REPAIRED AND STILL OPEN, AND THE ANCHOR IS WHY
 *
 * D8-I6 files one location, `companion_bus.ts:147`, whose anchor in the census is
 * `redis.subscribe(channel, opened.fanOut, {`. That line is UNCHANGED by the repair and was always
 * correct: the bus was right to pass the landing callbacks. What was wrong is what `redis` WAS, so
 * the census row is `status: 'open'` with `repairedBy`, and `closedBy` here names the repairing
 * commit under rule 6's "closed OR repaired" arm rather than a closure that has not happened.
 *
 * ## WHY THE PLANT IS THE TYPE AND NOT THE OLD LINE
 *
 * There is no old line to restore at this location, which is the whole shape of this defect: the
 * manager's `subscribe(channel, handler)` is arity 2 against the connection's arity 3, a
 * two-parameter function is assignable to a three-parameter signature, and the seam's third
 * parameter is optional besides, so the call site compiled identically before and after and the
 * only thing that differed was the object bound in `ai_provider.ts`. The expressible defect at a
 * census-named file is therefore the DECLARATION: weaken `AiCompanionBusDeps.redis` back to the
 * unbranded carrier and the type stops forcing the hop. It stays latent rather than breaking
 * anything, which is exactly how it shipped: `companionPubSub`'s answer is still an
 * `AiRedisCompanion`, so the provider keeps compiling with the hop in place, and the next author to
 * touch that binding is free to drop it.
 *
 * The replacement writes the type INLINE, `import('../runtime/redis_seam.js').AiRedisCompanion`,
 * rather than the bare name, because this module no longer imports the unbranded type: a plant that
 * referenced an undefined name would be caught by the compiler for the wrong reason and would say
 * nothing about whether any rule here reads the declaration.
 *
 * ## THE PLANT CAUGHT A BUG IN ITS OWN GUARD BEFORE IT CAUGHT THE DEFECT
 *
 * Planted on 2026-11-21, `check-ai-companion-brands.mjs` stayed GREEN. Rule 2 requires the brand to
 * be named in a type position by some module outside the mint, and it was counting
 * `resilience_companion_bus_real_redis.spec.ts`, which annotates `redisOf(): Promise<CompanionRedis>`.
 * A spec naming the brand says nothing about whether the shipped package still asks for it, so rule
 * 2's namer count is production-only now while rule 1's cast ban keeps the whole subject, tests
 * included, because a fixture launders a brand as well as a reader does. Two rules in one guard
 * wanting two subjects is the thing that was wrong, and the case pinning it is named after this
 * mutant.
 *
 * ## D8-I1 FILES THREE AND RULE 6 REFUSES ITS FOURTH, for the file P2's row already names
 *
 * The fourth is the audience record: `companion_handoff_tenant` flipped to `'principal'` in
 * `AI_RATE_LIMIT_OP_AUDIENCE`. It is the row P2 could not write and P1 owes, because P2 closed the
 * record over the ops that existed and P1 adds this one, and it is critical rather than cosmetic:
 * `ISTHMUS_BUDGETS.warn` is fifty per ten seconds per process shared by thirty AI guards, so one
 * word hands an unauthenticated caller the ability to silence `guard.ai_output_dlp_blocked`,
 * `guard.ai_tool_denied` and `guard.ai_rowscope_refused` for every tenant on the pod. P2's own fix
 * order calls landing P1 without that classification worse than the status quo.
 *
 * It cannot be filed. The record lives in `src/services/ai_rate_limiter.ts` and round 1 filed NO
 * location in that file, which is the same refusal the P2 paragraph above records for the same
 * module, so the two rows are one edit on two keys of one record and neither is fileable. IT WAS
 * PLANTED AND WATCHED ANYWAY on 2026-11-22: the flood case of
 * `security_anonymous_route_never_broadcasts.spec.ts` and P2's emission-matrix case both go red on
 * it, and nothing else in the suite moves.
 *
 * AND THE ATTEMPT MEASURED SOMETHING ABOUT RULE 5 WORTH MORE THAN THE ROW. Filed with
 * `caughtBy: {kind: 'none'}`, rule 5 reported that `check-ai-companion-brands.mjs`'s
 * `checkMintsAreReached` had CAUGHT it and demanded the ticket be replaced by a named guard. It had
 * not: the planted frozen path resolves to that brand's mint module, so the rule's anti-inert arm
 * fires on a set that is missing it, and the message names the planted file and therefore survives
 * rule 5's filter while saying nothing whatever about an audience record. That is the D8-I6 adapter
 * comment's lesson from the other side, a rule whose finding names the right file for the wrong
 * reason, and it is why this mutant is recorded here rather than filed against a guard it does not
 * exercise.
 */
export const D8_MUTANTS = {
  'D8-I2': [
    {
      id: 'mut.ai_d8_i2_the_payload_guard_broadcasts_again',
      pattern: 'D8-I2',
      location: 'packages/ai/src/isthmus/ai_guard_registry.ts',
      // RE-ANCHORED BY M4 OF `16-images.md`, in the commit that made the old anchor AMBIGUOUS
      // rather than in the one that writes a corpus, which is what rule 1 asks for. It read
      // `severity: 'warn',\n    dispatchPolicy: 'count-only',\n    evidence: {` and started
      // matching TWICE the moment `guard.ai_image_refused` landed: that row is the registry's
      // second count-only `warn` guard, and until then those three policy lines happened to be
      // unique. AN ANCHOR THAT PINS A SHAPE IS NOT AN ANCHOR, which is what two guards in D4
      // learned about pinning a spelling, met from the corpus side instead: the plant is still
      // exactly the shipped state, and what changed is that the site is now named. The event line
      // is the discriminator because it carries the guard id and no two rows share one.
      //
      // RE-ANCHORED AGAIN BY B5 OF `13-config-boot.md`, in the commit that moved it, which is the
      // rule for a foreign row losing its line. B5 made `reasons` a required member of every
      // registry entry and it lands between `dispatchPolicy` and `evidence`, so the four-line
      // sequence stopped matching and rule 1 said so by name. THE ANCHOR NO LONGER REACHES
      // `evidence:` at all: it stops at the line the plant deletes, which is one line shorter and
      // spans no field a later rail can insert into. M4's lesson was that an anchor pinning a
      // SHAPE is not an anchor; this one adds that an anchor spanning a gap is an anchor every
      // future field walks through.
      anchor:
        "    event: 'isthmus:guard:ai_companion_payload_rejected:rejected',\n" +
        "    severity: 'warn',\n    dispatchPolicy: 'count-only',\n",
      replacement:
        "    event: 'isthmus:guard:ai_companion_payload_rejected:rejected',\n" +
        "    severity: 'warn',\n",
      caughtBy: {
        kind: 'none',
        ticket:
          'the witness and not a scan: the case "the payload guard cannot starve them either, ' +
          'and no attacker is needed" in `security_ai_guard_emission_matrix.spec.ts` goes red on ' +
          'this, watched on 2026-11-21. No exported auditor under `scripts/` reads a registry ' +
          'entry for its dispatch policy, and a rule asserting that a guard SHOULD be count-only ' +
          'would be the entry own argument copied into a grep: the kernel applies the field ' +
          'centrally, so what is left to check is the effect, which is a run',
      },
      severity: 'medium',
      reviewed: '2026-11-21',
      closedBy: '58a57d6',
      why:
        'THE CASE NEEDS NO ATTACKER, which is what the sibling argument misses. This guard trips ' +
        'past the token burn, so K5 scope has already ended and its rebuttal is right that an ' +
        'unauthenticated caller cannot reach it for free. What the rebuttal is silent about is a ' +
        'deployment whose authorizeHandoff hook denies broadly, or whose acceptedMediaTypes ' +
        'misses the format its fleet of phones actually sends: it emits one broadcast warn per ' +
        'LEGITIMATE handoff, the warn window is shared per severity by thirty AI guards, and what ' +
        'it buries is ai_output_dlp_blocked, ai_tool_denied and ai_rowscope_refused for every ' +
        'tenant on the pod. The registry entry is the only mechanism for this one, which is why ' +
        'P2 survives K5 in both halves, and this plant is the state the package shipped in.',
    },
  ],
  'D8-I6': [
    {
      id: 'mut.ai_d8_i6_the_bus_asks_for_the_unbranded_carrier',
      pattern: 'D8-I6',
      location: 'packages/ai/src/services/companion_bus.ts',
      anchor: '  readonly redis: () => Promise<CompanionRedis>',
      replacement:
        "  readonly redis: () => Promise<import('../runtime/redis_seam.js').AiRedisCompanion>",
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-companion-brands.mjs',
        auditor: 'checkMintsAreReached',
      },
      severity: 'high',
      reviewed: '2026-11-21',
      closedBy: 'a74702f',
      why:
        'THE METRIC WAS NOT SLOW, IT WAS LYING, which is round 1 location 85. The bus passes ' +
        '`onSubscription` and `onError` as a third argument and was handed the RedisManager, whose ' +
        '`subscribe(channel, handler)` takes two and drops a third in silence. Delivery worked ' +
        'throughout, because the handler still lands and `wake()` still fires, so the only ' +
        'casualty was the landing report: the promise settled through ' +
        '`AI_COMPANION_SUBSCRIBE_TIMEOUT_MS` and `ai_companion_bus_total{outcome="lost"}` fired on ' +
        '100 per cent of subscriptions while `subscribed` was unreachable. Nothing could see it. ' +
        'The compiler cannot, because fewer parameters are assignable to more; the unit tier could ' +
        'not, because the double offered the three-argument form and so observed an outcome ' +
        'production was incapable of producing; and the real-Redis spec could not, because every ' +
        'case in it reads `publish` counts and listener delivery, both unaffected. This plant ' +
        'removes the brand that forces the hop and leaves everything compiling, which is the state ' +
        'the package shipped in.',
    },
  ],
  'D8-I4': [
    {
      id: 'mut.ai_d8_i4_the_rate_limit_refusal_starts_writing_rows',
      pattern: 'D8-I4',
      location: 'packages/ai/src/gateway/ai_companion_controller.ts',
      anchor: "  rate_limited: 'render+count',",
      replacement: "  rate_limited: 'render+count+audit',",
      caughtBy: {
        kind: 'none',
        ticket:
          'the witness and not a scan: `security_companion_rate_limit_writes_no_row.spec.ts` ' +
          'goes red on this, and so does the shipped ' +
          '`security_companion_handoff_is_bounded.spec.ts`, both watched on 2026-11-21. No ' +
          'exported auditor under `scripts/` can know whether an audit row was written, and a ' +
          'rule asserting that a zone is the RIGHT zone for a code would be the disposition ' +
          'table own argument copied into a grep. What the scan DOES hold is that the table ' +
          'exists and is total, and that half is the compiler, so there is nothing here for a ' +
          'second opinion to add',
      },
      severity: 'medium',
      reviewed: '2026-11-21',
      closedBy: 'b3b8587',
      why:
        'THE PROPERTY WAS THE POSITION OF A `return` AND NOT A DECISION, which is round 1 ' +
        'location 114 read from the other side. The handoff ran two `try` blocks and the ' +
        'rate-limit refusal was caught by the first, rendered, and returned four lines before ' +
        'the block that writes the audit row. A shipped case asserted no row for it and was ' +
        'green for that reason alone, so any tidy merging the two blocks, which is exactly what ' +
        'unifying the exits is, would have routed an anonymous flood into a hash-chained audit ' +
        'table while every gate stayed green. This plant is that tidy done wrong, expressed as ' +
        'the one line it is now: the whole point of bounding this endpoint is that a flood costs ' +
        'the deployment nothing.',
    },
    {
      id: 'mut.ai_d8_i4_a_silent_refusal_goes_back_to_being_silent',
      pattern: 'D8-I4',
      location: 'packages/ai/src/gateway/ai_companion_controller.ts',
      anchor: "  companion_denied: 'render+count+audit',",
      replacement: "  companion_denied: 'render',",
      caughtBy: {
        kind: 'none',
        ticket:
          'the witness and not a scan: ' +
          '`behavior_companion_attach_refusals_are_counted.spec.ts` goes red on this in two ' +
          'cases, the attach with no principal and the handoff the host hook declined, watched ' +
          'on 2026-11-21. No auditor under `scripts/` reads a metric emission from a disposition ' +
          'zone, and the table is held total by the compiler, so the only thing left to check is ' +
          'the EFFECT, which is a run',
      },
      severity: 'medium',
      reviewed: '2026-11-21',
      closedBy: 'b3b8587',
      why:
        'ROUND 1 LOCATION 113: the refused counter was emitted from one of the eight attach ' +
        'refusal sites, the per-principal stream cap, so a deployment refusing one hundred per ' +
        'cent of its attaches read as zero traffic on the family named after them. The repair ' +
        'did not add seven emissions, and this plant is why that matters: it removes ONE table ' +
        'entry and two conditions on two different surfaces go dark at once, which is the ' +
        'mechanism being one decision rather than eight. `render` is a live zone and the right ' +
        'answer for a refusal raised before a tenant exists, so this is a plausible edit rather ' +
        'than an absurd one, which is what makes it worth planting.',
    },
    {
      id: 'mut.ai_d8_i4_the_refusal_stops_naming_its_session',
      pattern: 'D8-I4',
      location: 'packages/ai/src/gateway/ai_companion_controller.ts',
      anchor: "      sessionHash: companionSourceHash(refusalSessionId(error) ?? ''),",
      replacement: "      sessionHash: companionSourceHash(''),",
      caughtBy: {
        kind: 'none',
        ticket:
          'the witness and not a scan: ' +
          '`security_companion_refusal_names_its_session.spec.ts` goes red on this in two cases, ' +
          'the owner mismatch and the expired resume, watched on 2026-11-21. Deliberately NOT in ' +
          'its handoff case, which stays green because that route falls back to the request own ' +
          'session: the two readings agree there and come apart on the attach, which is what the ' +
          'subject exists for. No scan can tell a digest of a session id from a digest of the ' +
          'empty string',
      },
      severity: 'low',
      reviewed: '2026-11-21',
      closedBy: 'b3b8587',
      why:
        'ROUND 1 LOCATION 116, AND THE PLANT IS THE SHIPPED CODE rather than a weakening of the ' +
        'repair. An ambient `let sessionId` carried a refusal subject, assigned after ' +
        '`#openOrResume` RETURNED while every refusal that function raises happens before it ' +
        'does, so the carrier was correct for one of the eight attach refusal sites and a digest ' +
        'of the empty string for the other seven: an attach refused for owner mismatch was ' +
        'audited as belonging to no session though the targeted id was in hand. Restoring the ' +
        'whole `let` is not the mutant, because the `let` is not the defect; reading the empty ' +
        'string where the subject is available is, and it is one line.',
    },
    {
      id: 'mut.ai_d8_i4_a_subjectless_refusal_with_no_reason',
      pattern: 'D8-I4',
      location: 'packages/ai/src/gateway/ai_companion_controller.ts',
      anchor:
        "        'companion_session_invalid',\n" +
        "        { kind: 'session', sessionId: resolved.sessionId },\n" +
        "        'Refusing the request: that session belongs to a different principal.'",
      replacement:
        "        'companion_session_invalid',\n" +
        "        { kind: 'none' },\n" +
        "        'Refusing the request: that session belongs to a different principal.'",
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-companion-refusals-are-choked.mjs',
        auditor: 'checkSubjectlessRefusalsAreJustified',
      },
      severity: 'low',
      reviewed: '2026-11-21',
      closedBy: 'b3b8587',
      why:
        'THE ONE ARM A SCAN CAN HOLD, and it holds the writing-down rather than the choice. A ' +
        'required discriminated argument makes "no session" a named branch instead of a nullable ' +
        'default value, which is this corpus own root cause applied to its own fix, and what it ' +
        'buys is that a future author must write the subjectless form deliberately and carry a ' +
        'justification past this rule. It does not stop them, and P4 labels it an honest weak ' +
        'mechanism for exactly that reason. The anchor spans three lines because the subject ' +
        'expression alone occurs three times in this file, at the three resume refusals, and ' +
        'rule 1 wants exactly one: the message is what makes it the owner-mismatch site, which ' +
        'is location 116 own.',
    },
  ],
  'D8-I5': [
    {
      id: 'mut.ai_d8_i5_the_boundary_payload_is_refused_again',
      pattern: 'D8-I5',
      location: 'packages/ai/src/gateway/ai_companion_controller.ts',
      anchor: '    if ((data as string).length > maxBase64CharsFor(settings.payloadMaxBytes)) {',
      replacement:
        '    if (Math.ceil(((data as string).length * 3) / 4) > settings.payloadMaxBytes) {',
      caughtBy: {
        kind: 'none',
        ticket:
          'the witness and not a scan: `behavior_companion_payload_boundary.spec.ts` goes red on ' +
          'this in two cases, watched by name on 2026-11-22, one at the default bound and one at ' +
          'a configured 1000. No auditor under `scripts/` can hold this, and the reason is worth ' +
          'the sentence rather than a ticket number: BOTH expressions are correct upper bounds ' +
          'read on their own, so there is no spelling to forbid and no identifier to require. ' +
          'What distinguishes them is that one derives the character count from the byte bound ' +
          'and the other re-derives the relation, and a rule that could tell those apart would ' +
          'have to do the arithmetic, which is what the spec does',
      },
      severity: 'low',
      reviewed: '2026-11-22',
      closedBy: '2d8562c',
      why:
        'ROUND 1 LOCATION 115, AND IT IS NOT AN OFF-BY-ONE, which is the whole reason this plant ' +
        'is worth making rather than reasoning about. Both roundings are defensible: ' +
        '`ceil(length * 3 / 4)` is a correct upper bound on the bytes a base64 string of that ' +
        'length can carry, and the bound it was compared against was correct too. They disagree ' +
        'because 262144 bytes encode to 349528 characters and `ceil(349528 * 3 / 4)` is 262146, ' +
        'two above the ceiling, so the ONE payload the published bound promises to accept was ' +
        'refused 413. Nothing in the test tree could have caught it: the only ' +
        '`payloadMaxBytes` reference anywhere in it sets the bound to 32 and posts an ' +
        'over-length PNG, which is the other side of the comparison and passes either way. This ' +
        'plant is the shipped line restored exactly, and the spec it reddens asserts the ' +
        'arithmetic over nine bounds rather than the three sizes a case happens to post, because ' +
        'a formula is where the property lives.',
    },
    {
      id: 'mut.ai_d8_i5_the_doctor_row_goes_quiet_again',
      pattern: 'D8-I5',
      location: 'packages/ai/src/services/ai_companion_check.ts',
      anchor: '      const bounds = resolveCompanionSettings(companion, ai?.heartbeatMs)',
      replacement:
        '      const bounds = resolveCompanionSettings(companion, ai?.heartbeatMs)\n' +
        '      void bounds\n' +
        '      if (companion.tokenTtlMs === undefined && companion.payloadMaxBytes === undefined) {\n' +
        '        return issues\n' +
        '      }',
      caughtBy: {
        kind: 'none',
        ticket:
          'the witness and not a scan: `behavior_ai_companion_check.spec.ts` goes red on this in ' +
          'four of its five cases, watched by name on 2026-11-22. No auditor under `scripts/` ' +
          'reads what a doctor row SAYS, and a rule requiring the row to be unconditional would ' +
          'be a grep for the absence of an `if`, which the next refactor defeats by moving the ' +
          'gate one function up',
      },
      severity: 'low',
      reviewed: '2026-11-22',
      closedBy: '2d8562c',
      why:
        'ROUND 1 LOCATION 117, RESTORED AS THE GATE RATHER THAN AS THE LITERAL, and the choice ' +
        'between those two is the finding. The shipped row was wrong twice over: the gate meant a ' +
        "host who configured nothing got NO row, and the `?? 'the default'` interpolation meant " +
        'a host who configured one of the two fields got a sentence answering the question with ' +
        'the name of the answer. The gate is the stronger plant because it is the half that ' +
        'cannot be noticed: a row that reads badly is a row somebody can read, while a row that ' +
        'never appears is indistinguishable from a healthy deployment, and the deployment it hides ' +
        'from is the one that configured nothing and is therefore least likely to know what its ' +
        'bounds are. `void bounds` keeps the resolver call so the plant is the GATE alone and not ' +
        'a second edit removing the reader, which would have measured the import rather than the ' +
        'condition.',
    },
    {
      id: 'mut.ai_d8_i5_the_boot_validator_folds_a_default_again',
      pattern: 'D8-I5',
      location: 'packages/ai/src/validate_config.ts',
      anchor: '  const bounds = resolveCompanionSettings(companion)',
      replacement:
        '  const sessionTtl = companion.sessionTtlMs ?? DEFAULT_AI_COMPANION_SESSION_TTL_MS\n' +
        '  const tokenTtl = companion.tokenTtlMs ?? DEFAULT_AI_COMPANION_TOKEN_TTL_MS\n' +
        '  const bounds = { sessionTtlMs: sessionTtl, tokenTtlMs: tokenTtl }',
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-single-resolver.mjs',
        auditor: 'checkNoForeignFallback',
      },
      severity: 'low',
      reviewed: '2026-11-22',
      closedBy: '2d8562c',
      why:
        'THE THIRD INSTANCE NOBODY FILED, which is why this mutant has a real guard while the two ' +
        'above have tickets. P5 names `:614` and `ai_companion_check.ts:52` and then observes a ' +
        'third reading of the same bounds that round 1 never filed: the boot validator restating ' +
        'the TTL defaults by hand. This plant is that restatement, and it is caught by rule 1 of ' +
        'the scan reading the `??` operands off the TypeScript AST. A TEXT WINDOW WOULD NOT DO, ' +
        'in both directions: prettier wraps the fallback across two lines as soon as the line is ' +
        'long enough, so a line-wise rule reads the wrapped form as clean, and a window wide ' +
        'enough to catch the wrap also fires on `const a = x ?? 1` standing above an unrelated ' +
        'mention of the constant, which is a guard red over correct code. The replacement keeps ' +
        'the `bounds` name so the comparison below it still compiles and the plant measures the ' +
        'FOLD rather than a broken program, which is the error `nulls.ts` own docblock warns ' +
        'about from the other side.',
    },
    {
      id: 'mut.ai_d8_i5_boot_validation_takes_an_edge_onto_the_gate_chain',
      pattern: 'D8-I5',
      location: 'packages/ai/src/validate_config.ts',
      anchor: "import { resolveCompanionSettings } from './companion_settings.js'",
      replacement:
        "import { resolveCompanionSettings } from './companion_settings.js'\n" +
        "import { runAiGateChain } from '../access/gate_chain.js'",
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-validate-config-is-leaf.mjs',
        auditor: 'checkNothingHeavyIsReached',
      },
      severity: 'low',
      reviewed: '2026-11-22',
      closedBy: '2d8562c',
      why:
        'THE REGRESSION P5 MOVED THE RESOLVER TO PREVENT, planted at the file that pays for it. ' +
        '`validate_config.ts` calls itself eager, pure validation and is reached from ' +
        '`config_preset.ts` and the public barrel, so whatever it imports is loaded when a host ' +
        'CONSTRUCTS its configuration, before anything has booted. The obvious way to give it a ' +
        'reader was to import the controller, and that would have put the gate chain, the token ' +
        'mint, the image gate, the audit seam, the session store and the rate limiter on every ' +
        'host config file. WHAT THE PLANT MEASURED THAT THE RULE WAS WRITTEN FOR: a single ' +
        'import of the controller produced THIRTY findings, all seven forbidden modules reached ' +
        'transitively plus four escaped directories, which is why the rule holds the closure ' +
        'rather than the direct edge. This arm plants one hop short of that on purpose, a module ' +
        'the controller itself imports, because the way this regresses in practice is not an ' +
        'edge onto the controller, which a reviewer stops, but an edge onto a rail module a ' +
        'reviewer reading one diff cannot evaluate.',
    },
  ],
  'D8-I3': [
    {
      id: 'mut.ai_d8_i3_the_cap_member_stops_identifying_the_attach',
      pattern: 'D8-I3',
      location: 'packages/ai/src/services/companion_limiter.ts',
      anchor: '        .zadd(key, now + leaseTtlMs, streamId)',
      replacement: "        .zadd(key, now + leaseTtlMs, 'stream')",
      caughtBy: {
        kind: 'none',
        ticket:
          'the witness and not a scan: the case "two concurrent attaches presenting the same ' +
          'handle are not one stream" in `performance_companion_stream_cap_holds.spec.ts` goes ' +
          'red on this, watched on 2026-11-22, and nothing else in the suite moves. No exported ' +
          'auditor under `scripts/` can judge WHAT a ZSET member is: the brand makes the ' +
          'parameter unforgeable from a header, which is a type, and what this plant breaks is ' +
          'the value passed to a Redis command, which is a run',
      },
      severity: 'high',
      reviewed: '2026-11-22',
      closedBy: '69be8ef',
      why:
        'THE CAP WAS A CAP ON SESSIONS AND WAS PUBLISHED AS A CAP ON STREAMS, which is round 1 ' +
        'at this file. The shipped member was `opened.sessionId`, and a session handle is ' +
        'RESUMABLE by design: the desktop re-presents it after a reconnect and the server ' +
        'resolves it to the same id, so two concurrent attaches holding one handle wrote ONE ' +
        'member, `ZADD` overwrote a score instead of adding a second, `ZCARD` answered one and ' +
        'both were admitted. A constant member is the same defect with the collision widened to ' +
        'every attach, which is why it is the expressible plant: the shipped spelling cannot be ' +
        'restored, because `acquire` takes a `CompanionStreamId` now and a session id is not one. ' +
        'EVERY CASE THAT FILE ALREADY HAD IS STRUCTURALLY INCAPABLE OF GOING RED ON IT, the one ' +
        'labelled ANTI-INERT included, because all of them pass distinct members; the case this ' +
        'plant is watched against is the one P3 added, and it mints one session and attaches ' +
        'twice against a cap of one.',
    },
    {
      id: 'mut.ai_d8_i3_the_limiter_asserts_a_lease_instead_of_minting_one',
      pattern: 'D8-I3',
      location: 'packages/ai/src/services/companion_limiter.ts',
      anchor:
        '      lease: mintCompanionLease({\n' +
        '        refresh: async () => {\n' +
        '          if (released) return\n' +
        '          await this.#stamp(options.tenantId, key, options.streamId, options.leaseTtlMs)\n' +
        '        },\n' +
        '        release: async () => {\n' +
        '          if (released) return\n' +
        '          released = true\n' +
        '          await this.#drop(options.tenantId, key, options.streamId)\n' +
        '        },\n' +
        '      }),',
      replacement:
        '      lease: ({\n' +
        '        refresh: async () => {\n' +
        '          if (released) return\n' +
        '          await this.#stamp(options.tenantId, key, options.streamId, options.leaseTtlMs)\n' +
        '        },\n' +
        '        release: async () => {\n' +
        '          if (released) return\n' +
        '          released = true\n' +
        '          await this.#drop(options.tenantId, key, options.streamId)\n' +
        '        },\n' +
        '      } as CompanionLease),',
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-companion-brands.mjs',
        auditor: 'checkNoForeignCast',
      },
      severity: 'high',
      reviewed: '2026-11-22',
      closedBy: '69be8ef',
      why:
        'THE PROOF STOPS BEING ONE, which is the other half of D8-I3. `store.open` takes a ' +
        '`CompanionLease` it never reads, and the whole mechanism is that such a value cannot ' +
        'exist until `acquire` has admitted the attach: a limiter that asserts its own object into ' +
        'the type instead of calling the mint satisfies every signature in the package while ' +
        'proving nothing, so the write is reachable again with nothing admitted and the ordering ' +
        'is back to being the position of two statements. The plant leaves the object identical ' +
        'and only swaps the mint for an assertion, which is why it compiles and is latent rather ' +
        'than broken. THE ANCHOR IS THE WHOLE EXPRESSION AND THE FIRST VERSION WAS ONE LINE, ' +
        'which rule 5 caught: removing the mint CALL alone leaves no cast behind, so the cast ' +
        'ban had nothing to see and the positive control did not fire. A plant has to be as ' +
        'wide as its sentence, which is the rule the null arms in this corpus already carry.\n\n' +
        'TWO GUARDS GO RED AND ONLY ONE IS CREDITED, which is D8-I6`s lesson met from the other ' +
        'side. `check-ai-companion-lease-before-write.mjs` rule 3 fires on its zero-caller arm, ' +
        'and that arm exists because a rule forbidding EXTRA callers passes happily over none; its ' +
        'message names `companion_lease.ts`, the module it looked in, which rule 5`s filter drops. ' +
        'The cast ban names the planted line, so that is the row. Both were watched on 2026-11-22.',
    },
  ],
  'D8-I1': [
    {
      id: 'mut.ai_d8_i1_the_tenant_wide_bucket_is_deleted',
      pattern: 'D8-I1',
      location: 'packages/ai/src/gateway/ai_companion_controller.ts',
      anchor:
        '      await this.deps.rateLimiter.check({\n' +
        '        op: AI_COMPANION_TENANT_RATE_LIMIT_OP,\n' +
        '        tenantId: tenant.id,\n' +
        '        fingerprint: tenantWideFingerprint(),\n' +
        '      })\n',
      replacement: '',
      caughtBy: {
        kind: 'none',
        ticket:
          'the witness and not a scan: the `rotating the session header does not escape the ' +
          'bound` case of `security_companion_handoff_is_bounded.spec.ts` goes red on this, ' +
          'watched on 2026-11-22. No auditor under `scripts/` can hold it, and the reason is the ' +
          'one that matters: `check-ai-rate-limit-fingerprints.mjs` rule 2 WOULD report ' +
          '`tenantWideFingerprint` as having no caller, which is true and is a finding about the ' +
          'producer rather than about the route, so the message names the mint module and rule ' +
          '5\'s filter drops it. A rule that could say "this route consults two buckets in this ' +
          'order" would have to decide reachability from a route to a container-resolved limiter, ' +
          'which K5 records as undecidable in those words',
      },
      severity: 'critical',
      reviewed: '2026-11-22',
      closedBy: 'a2d1a23',
      why:
        'ROUND 1 LOCATIONS 94 AND 119, AND THE PLANT IS A DELETION BECAUSE THE DEFECT WAS AN ' +
        'ABSENCE. There was no tenant-wide bucket: the route consulted one window keyed on the ' +
        'session id it had just read out of a request header, so N header rotations were N virgin ' +
        'buckets and a configured `handoffPerMinute` was unreachable BY CONSTRUCTION rather than ' +
        'rarely. Removing these five lines restores exactly that, and it leaves a program that ' +
        'compiles and passes every other case in the file, because the per-session bucket is still ' +
        'there and still bites a caller who reuses one id. That is what makes it worth planting: ' +
        'the surviving bound looks like a bound. The case it reddens posts ' +
        '`handoffPerTenantPerMinute + 1` handoffs each carrying a fresh random session id, which is ' +
        'what an attacker does for free and what no spec in this package could have contained ' +
        'before P1, since there was no bound to escape.',
    },
    {
      id: 'mut.ai_d8_i1_the_bucket_is_keyed_on_the_presented_session_again',
      pattern: 'D8-I1',
      location: 'packages/ai/src/gateway/ai_companion_controller.ts',
      anchor: '        fingerprint: presentedSessionFingerprint(sessionId),',
      replacement: '        fingerprint: sessionId as never,',
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-rate-limit-fingerprints.mjs',
        auditor: 'checkFingerprintsAreProduced',
      },
      severity: 'high',
      reviewed: '2026-11-22',
      closedBy: 'a2d1a23',
      why:
        'THE SHIPPED BUCKET, LAUNDERED PAST THE BRAND, which is the only form of this defect that ' +
        'still compiles. `fingerprint: sessionId` on its own is TS2322 and was watched being ' +
        'refused, so a mutant of that shape measures the compiler rather than this rule; `as ' +
        'never` is assignable to everything and therefore carries every brand, which is the same ' +
        'hole that the register row for `check-ai-companion-brands.mjs` records about ' +
        "`app.container.make('redis')` resolving to `never`. So the plant is the cast, and rule 1 " +
        'catches it because what feeds a bucket must be a PRODUCER CALL and not an expression a ' +
        'reader has to go and evaluate.\n\nWATCHED WITH BOTH ARMS FIRING: planting it also turns ' +
        'rule 2 red, saying `presentedSessionFingerprint` now has no caller, which is the ' +
        'both-directions half doing its job on a defect that removes a derivation as well as ' +
        'adding one. Only rule 1 is credited here, because rule 2 names the mint module rather ' +
        "than the planted file and rule 5's filter drops it.",
    },
    {
      id: 'mut.ai_d8_i1_the_policy_map_loses_its_bounded_half',
      pattern: 'D8-I1',
      location: 'packages/ai/src/validate_config.ts',
      anchor: '  if (bounds.handoffPerMinute > bounds.handoffPerTenantPerMinute) {',
      replacement: '  if (false && bounds.handoffPerMinute > bounds.handoffPerTenantPerMinute) {',
      caughtBy: {
        kind: 'none',
        ticket:
          'the witness and not a scan: `behavior_companion_config_bounds.spec.ts` goes red on this ' +
          'in two cases, watched on 2026-11-22. No auditor under `scripts/` reads whether a boot ' +
          'refusal FIRES, and a rule asserting that this particular comparison exists would be the ' +
          'cross-field rule copied into a grep, which is the redundant device this bundle punishes',
      },
      severity: 'critical',
      reviewed: '2026-11-22',
      closedBy: 'a2d1a23',
      why:
        'P1 ASKS FOR A MUTANT THAT CANNOT BE WRITTEN, so this is the nearest one that can, and the ' +
        'difference is recorded rather than smoothed over. Its mutant (d) configures ' +
        '`handoffPerMinute: 50` against `handoffPerTenantPerMinute: 10` and expects a new boot case ' +
        'to go red; that is a FIXTURE and not a plant, so the corpus has no way to express it, and ' +
        'the case exists in `behavior_companion_config_bounds.spec.ts` where it belongs. Its mutant ' +
        '(c) deletes a field from `AiRateLimitPolicies`, which the compiler refuses at ' +
        '`resolveAiRateLimitPolicies` and at every construction site, and a mutant whose oracle is ' +
        'the typecheck is the redundant device this bundle punishes.\n\nWhat IS plantable is the ' +
        'rule going quiet while every type stays satisfied, and the spelling is `false &&` rather ' +
        'than a deletion for a reason: deleting the block leaves `bounds` read only by the TTL rule ' +
        'above, which still compiles, so the two plants would be indistinguishable to a reader of ' +
        'the diff. This one changes a condition and nothing else, which is the shape a tidy ' +
        'actually takes.',
    },
  ],
} as const satisfies Record<string, readonly Mutant[]>
