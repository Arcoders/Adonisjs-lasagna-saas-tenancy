import type { Mutant } from '../closed_patterns.js'

/**
 * D12, conformance and guards. One pattern has mutants today, `D12-I5`, which is K5.
 *
 * ## RULE 6 REFUSES THREE OF K5's FOUR POSITIVES, which is the thing to read this file for
 *
 * `12-conformance-and-guards.md` names four positive mutants for K5. A mutant's location must be a
 * file the anchor census names, and the census names `routes.ts`, `mount_gate.ts`,
 * `ai_guard_registry.ts` and `ai_metric_counters.ts` from this neighbourhood. It does NOT name
 * `guards/ai_guard_audit.ts`, because round 1 filed no location there, and that module is where
 * three of the four edits live. So:
 *
 *   (1) The handoff mounted bare is HERE, and so is a second edit the document does not name: the
 *       reach record re-pointed at `'authenticated'`. Both sit in `routes.ts`, at different call
 *       sites, which is what rule 4's floor wants for a pattern the ledger calls high.
 *   (2) The `insideAnonymousReach()` OR removed from `emitAiGuardEvent` CANNOT BE FILED, and it was
 *       planted and watched anyway on 2026-11-21: the flood case of
 *       `security_anonymous_route_never_broadcasts.spec.ts` goes red, the other three stay green,
 *       and so does every other case in the suite. Its sibling, `leaveAnonymousReach` removed, was
 *       planted too and turns the POST-FENCE case red, which is the half that says the scope is not
 *       a request-wide mute. Neither has a home in this corpus.
 *   (3) `crossFence` returning a plain boolean is a TYPECHECK failure rather than an assertion
 *       failure, in the same unfileable module, so it is not a Mode A plant at all: `npm run
 *       typecheck` is its gate.
 *   (4) A guard id in `AI_GUARD_REGISTRY` with no `TRIP_MATRIX` entry is already a compile error,
 *       and with an entry carrying no `reach` is a new one. Both are the compiler and neither is
 *       a plant.
 *
 * That is the same arithmetic D4 recorded for three of its own mutants, and the same resolution:
 * the absence is written down with the plant made and watched, rather than a mutant filed at a
 * site nobody chose, which rule 1 forbids in those words.
 */
export const D12_MUTANTS = {
  'D12-I5': [
    {
      id: 'mut.ai_d12_i5_the_handoff_is_mounted_bare',
      pattern: 'D12-I5',
      location: 'packages/ai/src/routes.ts',
      anchor:
        '    const handoff = mountUnauthenticated(\n' + '      router,\n' + "      'companion',",
      replacement: '    const handoff = router.post(',
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-anonymous-route-scoped.mjs',
        auditor: 'checkRoutesOutsideTheGroupAreScoped',
      },
      severity: 'high',
      reviewed: '2026-11-21',
      closedBy: 'b491449',
      why:
        'THE SHIPPED STATE, which is what makes this the right plant rather than a weakening of ' +
        'the repair. The handoff was registered with a bare `router.post(` outside the group, and ' +
        'every guard its handler tripped broadcast on a dispatch window shared per severity by ' +
        'the whole satellite. One of the two guards on that route carried a hand-written ' +
        '`dispatchPolicy` and the other did not, which is round 1 location 220: the decision was ' +
        'per guard id, so it could only ever be as complete as whoever last read the sequence. ' +
        'Nothing could notice the gap, because the assertion that existed floods the classified ' +
        'guard BY NAME and is green either way.',
    },
    {
      id: 'mut.ai_d12_i5_the_reach_declaration_contradicts_its_route',
      pattern: 'D12-I5',
      location: 'packages/ai/src/routes.ts',
      anchor: "  companion: 'anonymous_prologue',",
      replacement: "  companion: 'authenticated',",
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-anonymous-route-scoped.mjs',
        auditor: 'checkDeclaredReachIsMounted',
      },
      severity: 'high',
      reviewed: '2026-11-21',
      closedBy: 'b491449',
      why:
        'THE SECOND SITE, and it is the one that says the record is load-bearing. Re-pointing the ' +
        'declaration at `authenticated` leaves the mount call in place, so a reader sees a route ' +
        'mounted outside the group for an operation nobody declared anonymous, and at runtime ' +
        '`mountUnauthenticated` refuses the boot naming the operation. The scan catches it one ' +
        'layer earlier and without running: a record that only had to be TOTAL would be satisfied ' +
        'by any of the two words, and what rule 5 holds is that it is also TRUE. Without this ' +
        'arm the record would be exactly the construct this bundle punishes, resolved and ' +
        'validated and documented and read by nobody, landing inside the fix for it.',
    },
  ],
} as const satisfies Record<string, readonly Mutant[]>
