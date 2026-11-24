import { test } from '@japa/runner'
import {
  AI_CALLER_VARYING_HOOKS,
  AI_CALLER_VARYING_HOOK_VERDICTS,
  decideSemanticCacheSharing,
} from '../../../../src/cost/semantic_cache.js'
import type { SemanticCacheInput } from '../../../../src/cost/semantic_cache.js'

/**
 * R4 (D13-I4). A shared replay skips the PER-REQUEST output gate, so a caller-dependent
 * `redactOutput` never runs on another principal's bytes.
 *
 * ## THE DEFECT IS A DOMAIN AND NOT A MISSING `if`
 *
 * `decideSemanticCacheSharing`'s own eligibility test is whether the answer can differ between two
 * callers who sent identical bytes, and it disqualifies `retrieve` for exactly that reason. It was
 * total over the chat BODY and blind to the response pipeline: a shared replay returns at the
 * controller's step 4, before the per-request output gate and before the injection classifier, so
 * a transform that masked a field for caller A does not run on the bytes handed to caller B, and
 * those bytes are A's answer.
 *
 * ## WHY THIS SPEC DRIVES THE DECISION AND NOT A STREAMING PAIR
 *
 * R4 asks for a case that streams as caller A with a role-dependent `redactOutput` and replays as
 * caller B, asserting B's bytes are masked. That case cannot be written here and the reason is
 * worth stating: with the repair in place such a request is NOT SHAREABLE, so there is no replay
 * to assert about. The only tree in which the streaming pair has an observable outcome is the one
 * with the defect, which is the shape `18-verification.md` warns about, a witness that can only
 * exist before the fix.
 *
 * What is asserted instead is the property the repair actually establishes, at the one function
 * that decides it, plus the escape and the totality of the classification. The leak itself is
 * closed by the request never being shareable, which is what the first case says.
 *
 * ## THE HONESTY BOUND R4 STATES, REPEATED HERE because a reader of this file should meet it
 *
 * Refusing to share does not make a prompt-injected answer safe, does not make the classifier
 * sound and does not move the tenant boundary. It removes one specific way a control that ran for
 * caller A is skipped for caller B.
 */

function noHooks(): SemanticCacheInput['hooks'] {
  return {
    authorizeAIAccess: false,
    authorizeAudit: false,
    authorizeHandoff: false,
    authorizeIngestion: false,
    authorizeTool: false,
    classifier: false,
    handler: false,
    redactOutput: false,
    resolvePrincipal: false,
    resolveTools: false,
    retrievalFilter: false,
  }
}

function shareable(over: Partial<SemanticCacheInput> = {}): SemanticCacheInput {
  return {
    config: { enabled: true },
    principal: 'user-1',
    sessionId: null,
    hasRetrieval: false,
    mayUseTools: false,
    hasToolConfirmation: false,
    hooks: noHooks(),
    ...over,
  }
}

test.group('security | a caller-varying host hook disqualifies answer sharing', () => {
  test('a wired redactOutput refuses sharing, so B never receives A unmasked answer', ({
    assert,
  }) => {
    const decision = decideSemanticCacheSharing(
      shareable({ hooks: { ...noHooks(), redactOutput: true } })
    )

    assert.isFalse(
      decision.shareable,
      'the replay returns before the output gate, so a transform that masked a field for one ' +
        'caller does not run on the bytes handed to the next'
    )
    assert.equal(decision.shareable === false && decision.reason, 'output_transform')
  })

  test('a wired injection classifier refuses too, one stage earlier', ({ assert }) => {
    const decision = decideSemanticCacheSharing(
      shareable({ hooks: { ...noHooks(), classifier: true } })
    )

    assert.isFalse(decision.shareable)
    assert.equal(decision.shareable === false && decision.reason, 'input_guard')
  })

  test('the acknowledgement is the escape, and it is additive', ({ assert }) => {
    // The package cannot prove a host hook is caller-invariant. An operator can, and the
    // documented example hook is, so a deployment following the docs sets this once. The cost of
    // leaving it unset is a hit-rate regression and never a wrong answer.
    const decision = decideSemanticCacheSharing(
      shareable({
        config: { enabled: true, acknowledgeCallerInvariantRedaction: true },
        hooks: { ...noHooks(), redactOutput: true, classifier: true },
      })
    )

    assert.isTrue(decision.shareable)
  })

  test('a hook classified `covered-by-request` does NOT disqualify a request on its own', ({
    assert,
  }) => {
    // THE CORRECTION R4's TWO-MEMBER VERDICT TYPE CANNOT EXPRESS. Wiring a `retrievalFilter` does
    // not make a non-RAG chat vary by caller: the filter never runs. The request that DOES carry a
    // retrieve block is refused `retrieval_ask` by the rung above, which this case pins beside it,
    // so the classification is a claim about which rung covers the hook rather than a licence.
    // Typed with two members, a `retrievalFilter` would read as disqualifying-when-wired and
    // disable sharing for every deployment that has one, on every request.
    const wired = { ...noHooks(), retrievalFilter: true, resolveTools: true, authorizeTool: true }
    assert.isTrue(decideSemanticCacheSharing(shareable({ hooks: wired })).shareable)

    const asking = decideSemanticCacheSharing(shareable({ hooks: wired, hasRetrieval: true }))
    assert.isFalse(asking.shareable)
    assert.equal(asking.shareable === false && asking.reason, 'retrieval_ask')
  })

  test('every derived hook is classified, and every refusal reason is one the module declares', ({
    assert,
  }) => {
    // ANTI-INERT, and the shape is `ai_semantic_cache_sharing_total.spec.ts`'s own sanity
    // assertion: the `Record` makes a missing entry a compile error, so what is left for a case to
    // check is that the table is not empty and that the six R4 names are in it. The DERIVATION
    // against the config declarations is `check-ai-caller-varying-hooks.mjs`'s job, because a spec
    // cannot tell a parser that found one member from one that found eleven.
    assert.isAbove(AI_CALLER_VARYING_HOOKS.length, 6, 'R4 predicts six and the tree has eleven')
    assert.includeMembers(
      [...AI_CALLER_VARYING_HOOKS],
      [
        'redactOutput',
        'classifier',
        'retrievalFilter',
        'resolveTools',
        'authorizeTool',
        'resolvePrincipal',
      ],
      'the six R4 names, five of which its own first derivation missed'
    )
    for (const hook of AI_CALLER_VARYING_HOOKS) {
      const verdict = AI_CALLER_VARYING_HOOK_VERDICTS[hook]
      assert.isAbove(verdict.why.length, 40, `${hook} carries a substantive reason`)
    }
    const refusing = AI_CALLER_VARYING_HOOKS.filter(
      (hook) => AI_CALLER_VARYING_HOOK_VERDICTS[hook].kind === 'refuses-when-wired'
    )
    assert.deepEqual(
      refusing,
      ['classifier', 'redactOutput'],
      'exactly two hooks disqualify on being wired, and both are new rungs: the other nine are ' +
        'either invariant or covered by a rung that already existed'
    )
  })
})
