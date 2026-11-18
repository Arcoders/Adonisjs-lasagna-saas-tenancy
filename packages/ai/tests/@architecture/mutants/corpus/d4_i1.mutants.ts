import type { Mutant } from '../closed_patterns.js'

/**
 * D4-I1 (T1), "the confirmation verdict is 'does a presented token authorize THIS call', and no
 * control flow may read the count".
 *
 * Kept in its own file rather than appended to `d4.mutants.ts` for the reason the ledger's docblock
 * gives for one file per rail: a fix lands next to its mutant in the same diff, and T1 landed as its
 * own pair of commits weeks after the other six of D4.
 *
 * ## BOTH SITES ARE IN ONE FILE AND THAT IS NOT A WORKAROUND
 *
 * Rule 4 wants two call sites for a `high` pattern, and `sites` is `(location, anchor)`, so two
 * anchors in one file are two sites. T1's census rows are `tool_gate.ts:302`, closed by `b484bf9`,
 * and `tool_confirmation.ts:186`, which stays OPEN because findings 200, 209 and 216 are the header
 * accumulator and belong to T9. A mutant needs a site where the repair has LANDED, so the open one
 * cannot host one, and the unfiled copy on the extraction path can never be named by a census that
 * counts findings.
 *
 * What makes the two anchors two real defects rather than one split in half: T1's statement has two
 * halves, that the verdict is a value and not a count, and that the one verifier EMITS on null. The
 * first mutant breaks the first half and the second breaks the second, and they are caught by
 * different things, which is the test that they are not the same mutant twice.
 *
 * ## AND THE DEFECT IS NO LONGER WRITABLE WHERE IT SHIPPED
 *
 * The shipped expression was `if (confirmations.length > 0) throw` inside the decision function.
 * That function takes a verifier callback now, so the array is not in scope and the expression does
 * not compile there: it cannot be planted at its original site at all. Both mutants are therefore
 * written at the one place the array still lives, which is the sole verifier, and that relocation is
 * itself the measurement that the type closed the decision site.
 */
export const D4_I1_MUTANTS = {
  'D4-I1': [
    {
      id: 'mut.ai_d4_i1_unmatched_token_refuses',
      pattern: 'D4-I1',
      location: 'packages/ai/src/gateway/tool_gate.ts',
      // RE-ANCHORED BY THE 64 RENAME, which is the ratchet working rather than a nuisance. Naming
      // the guard-metadata bound made this line longer than the print width, so prettier split the
      // metadata object across four lines, and rule 1 went red at zero matches. The anchor is the
      // reflowed block, still exactly one match raw and stripped; the plant and its oracle are
      // untouched.
      anchor:
        "    emitAiGuardEvent('guard.ai_tool_confirmation_unmatched', {\n" +
        '      tenantId: binding.tenantId,\n' +
        '      metadata: {\n' +
        '        tool: subject.slice(0, AI_GUARD_METADATA_MAX_CHARS),\n' +
        '        presented: presented.length,\n' +
        '      },\n' +
        '    })',
      replacement:
        "    throw new AIException(\n      'tool_confirmation_invalid',\n" +
        "      'Refusing the action: the confirmation presented does not authorize this call'\n    )",
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-invariant-15.mjs',
        auditor: 'checkRefusalAnchors',
      },
      severity: 'high',
      reviewed: '2026-11-15',
      closedBy: 'b484bf9',
      why:
        'Finding 196. The shipped code refused an action because a token had been PRESENTED ' +
        'rather than because it was the wrong token, so a client echoing one spent token lost ' +
        'that action and every later one in the conversation, and the header docblock calls ' +
        'echoing a stale token normal client behaviour across a multi-step conversation. This ' +
        'plants the refusal back at the one place the array still exists. It is caught by the ' +
        'refusal census and NOT by the file allowlist that census started as: `tool_gate.ts` is ' +
        'an admitted path, so the rule only sees this because each anchor declares the text its ' +
        'one legitimate throw carries, which is `CLAIM_REFUSAL_MESSAGE[state]` here.',
    },
    {
      id: 'mut.ai_d4_i1_unmatched_token_goes_unobserved',
      pattern: 'D4-I1',
      location: 'packages/ai/src/gateway/tool_gate.ts',
      anchor: '  if (confirmed === null && presented.length > 0) {',
      replacement: '  if (false && confirmed === null && presented.length > 0) {',
      caughtBy: {
        kind: 'none',
        ticket:
          'The oracle is the emission matrix and not a scanner, measured: with this planted, ' +
          "`guard.ai_tool_confirmation_unmatched`'s row in " +
          'security_ai_guard_emission_matrix.spec.ts reddens on "expected exactly one dispatch", ' +
          'while check-ai-invariant-15.mjs stays green because no refusal moved and no count ' +
          'entered the decision site. A scan asserting that one emit call is reached would be a ' +
          'rule about a call site that the matrix already drives end to end.',
      },
      severity: 'high',
      reviewed: '2026-11-15',
      closedBy: 'b484bf9',
      why:
        "T1's OTHER half, which is easy to lose while the first stays true: the verdict is a value " +
        'and the one verifier emits `guard.ai_tool_confirmation_unmatched` itself on null. ' +
        'Disabling the arm leaves every refusal gone and every count unread, so the invariant ' +
        'reads satisfied, while the signal that distinguishes a redaction layer eating every ' +
        "token from a model rephrasing a number is silently absent. That is the `unmatched` row's " +
        'own argument for existing, and it is why removing the refusal had to keep the warn.',
    },
  ],
} as const
