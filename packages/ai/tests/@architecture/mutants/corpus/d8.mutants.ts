import type { Mutant } from '../closed_patterns.js'

/**
 * D8, the companion. One pattern has a mutant today, `D8-I6`, and the rail's other five owe theirs
 * to the commits that repair them.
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
} as const satisfies Record<string, readonly Mutant[]>
