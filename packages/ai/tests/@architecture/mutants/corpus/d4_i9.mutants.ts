import type { Mutant } from '../closed_patterns.js'

/**
 * D4-I9 (T9), "the confirmation header is a per-conversation accumulator, and no drop is silent".
 *
 * ONE MUTANT, because the pattern is `medium` and rule 4's two-site floor is for `critical` and
 * `high` only. The census gives T9 one location, `tool_confirmation.ts:186`, closed by `fba63d0`,
 * and a mutant needs a site where the repair has landed.
 *
 * ## THE MUTANT IS THE ONE THE INVARIANT NAMES, AND THE SPEC IT KILLS USED TO BE INERT
 *
 * `kept.slice(0, CAP)` instead of `kept.slice(kept.length - CAP)` restores keep-oldest, which is
 * the shipped defect: the oldest entries are precisely the ones most likely to be spent or about
 * to expire, so a client that accumulated tokens across a conversation was refused on the strength
 * of its own history. What makes this worth a corpus row rather than a line in a spec file is what
 * the shipped witness did about it: `security_tool_confirmation_token.spec.ts` asserted
 * `assert.lengthOf(parseToolConfirmationHeader(many), CAP)`, a COUNT, which is green under
 * keep-oldest and keep-newest alike. The one property worth holding was the one the assertion could
 * not see, and T9 named that spec by line as inert before anything was built. It asserts identity
 * now, and this mutant is what proves the new assertion can tell the two apart.
 *
 * ## WHY `none` AND NOT A SCANNER
 *
 * Measured. `check-ai-invariant-16.mjs` holds the budget CONSTANT, that its initializer is a
 * literal, that something reads it, and that no other domain derives from it; it says nothing about
 * which end of an over-full list survives, and a rule that pinned `slice(kept.length - ...)` would
 * be a rule about a spelling rather than about the property, which is the shape D4 measured twice
 * and this bundle punishes. The oracle is the identity assertion, driven end to end through the
 * real parser with real minted tokens.
 */
export const D4_I9_MUTANTS = {
  'D4-I9': [
    {
      id: 'mut.ai_d4_i9_over_budget_keeps_the_oldest',
      pattern: 'D4-I9',
      location: 'packages/ai/src/gateway/tool_confirmation.ts',
      anchor: '    return { live: kept.slice(kept.length - MAX_LIVE_TOOL_CONFIRMATIONS), dropped }',
      replacement: '    return { live: kept.slice(0, MAX_LIVE_TOOL_CONFIRMATIONS), dropped }',
      caughtBy: {
        kind: 'none',
        ticket:
          'The oracle is an identity assertion and not a scanner, measured: with this planted, ' +
          '`over budget keeps the NEWEST, by identity` in security_tool_confirmation_token.spec.ts ' +
          'reddens and nothing else in the suite does, while check-ai-invariant-16.mjs stays green ' +
          'because the budget constant did not move. A scan pinning the slice expression would ' +
          'hold a spelling rather than the property.',
      },
      severity: 'medium',
      reviewed: '2026-11-15',
      closedBy: 'fba63d0',
      why:
        'Findings 200, 209 and 216. The cap was a `break` out of the parse loop, so the entries ' +
        'that survived an over-full header were the FIRST ones read, which are the oldest and so ' +
        'the ones most likely to be already spent or about to expire. A client accumulating ' +
        'confirmation tokens across a conversation, which this module’s own header docblock ' +
        'calls normal behaviour, could therefore be cut off from the token that would have worked ' +
        'by the ones that would not. Keeping the newest and COUNTING the surplus is the repair, ' +
        'and the surplus count is what stops the drop from being silent.',
    },
  ],
} as const
