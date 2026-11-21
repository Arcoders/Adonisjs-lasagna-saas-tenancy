import type { Mutant } from '../closed_patterns.js'

/**
 * D8, the companion. Three patterns have mutants today, `D8-I2`, `D8-I4` and `D8-I6`, and the
 * rail's other three owe theirs to the commits that repair them.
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
 */
export const D8_MUTANTS = {
  'D8-I2': [
    {
      id: 'mut.ai_d8_i2_the_payload_guard_broadcasts_again',
      pattern: 'D8-I2',
      location: 'packages/ai/src/isthmus/ai_guard_registry.ts',
      anchor: "    severity: 'warn',\n    dispatchPolicy: 'count-only',\n    evidence: {",
      replacement: "    severity: 'warn',\n    evidence: {",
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
      closedBy: 'dc29a4b',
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
      closedBy: '37bbf27',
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
      closedBy: '37bbf27',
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
      closedBy: '37bbf27',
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
      closedBy: '37bbf27',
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
} as const satisfies Record<string, readonly Mutant[]>
