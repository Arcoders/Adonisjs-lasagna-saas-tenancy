import { test } from '@japa/runner'
import AIException, {
  AI_ERROR_CODES,
  type AIErrorCode,
} from '../../../../src/runtime/ai_exception.js'

test.group('AIException', () => {
  test('carries a stable code and a pinned HTTP status', ({ assert }) => {
    assert.equal(new AIException('over_budget', 'x').httpStatus, 402)
    assert.equal(new AIException('rate_limited', 'x').httpStatus, 429)
    assert.equal(new AIException('rate_limit_unavailable', 'x').httpStatus, 503)
    assert.equal(new AIException('provider_unavailable', 'x').httpStatus, 503)
    assert.equal(new AIException('provider_not_allowed', 'x').httpStatus, 403)
    // Data-at-rest codes.
    assert.equal(new AIException('embedding_metadata_scope_conflict', 'x').httpStatus, 400)
    assert.equal(new AIException('embedding_seal_failed', 'x').httpStatus, 503)
  })

  test('classifies fatal vs retryable', ({ assert }) => {
    // Retryable: transient conditions.
    for (const code of [
      'provider_unavailable',
      'rate_limited',
      'rate_limit_unavailable',
    ] as const) {
      assert.isTrue(new AIException(code, 'x').isRetryable(), `${code} should be retryable`)
    }
    // Fatal: config / allow-list / budget / BYOK-endpoint rejections.
    for (const code of [
      'over_budget',
      'config_missing',
      'provider_not_allowed',
      'byok_endpoint_blocked',
    ] as const) {
      assert.isFalse(new AIException(code, 'x').isRetryable(), `${code} should be fatal`)
    }
  })

  test('every code has an explicit fatal/retryable classification (RETRYABILITY totality)', ({
    assert,
  }) => {
    // RETRYABILITY is now a Record<AIErrorCode, 'fatal'|'retryable'> total over the
    // union, so a new code without a classification is a COMPILE error (it no longer
    // silently defaults to retryable, the footgun the old hand-maintained Set carried).
    // This runtime mirror still earns its place: it pins the exact isRetryable() value
    // for each code, and in particular nails the three confirmation codes whose neighbours
    // classify oppositely: a missing (`tool_confirmation_required`) and a bad
    // (`tool_confirmation_invalid`) confirmation are FATAL (re-sending the identical
    // request cannot help), while the ledger being unreachable (`tool_action_unavailable`)
    // is RETRYABLE (nothing is wrong with the request; retry once it recovers).
    const RETRYABLE: Record<AIErrorCode, boolean> = {
      provider_unavailable: true,
      provider_not_allowed: false,
      // The endpoint's answer was larger than this deployment's ceiling, and asking
      // again returns the same answer. Not retryable, and for the same reason it is
      // not a provider-health code either.
      provider_wire_overflow: false,
      // The correction store is unreachable and nothing about the correction is
      // wrong, so retry. A handle that failed to verify never will, so do not.
      extraction_feedback_unavailable: true,
      extraction_feedback_invalid: false,
      // Our own breaker refused. It closes itself once the provider recovers and the
      // refusal says roughly when, so retrying is exactly the right move.
      provider_circuit_open: true,
      tenant_circuit_open: true,
      over_budget: false,
      // Neither cost refusal changes on a retry of the identical request: the price book
      // will not have grown a price, and the same estimate lands on the same side of the
      // cap. The client's move is a smaller ask or a different model, never a backoff.
      cost_price_unknown: false,
      cost_cap_exceeded: false,
      rate_limited: true,
      rate_limit_unavailable: true,
      config_missing: false,
      byok_endpoint_blocked: false,
      // Both of these are un-retryable for reasons the boolean alone hides, and both
      // exist because folding them into `provider_unavailable` (retryable, and a
      // PROVIDER-HEALTH code) let a certificate fault be retried forever and let an
      // ordinary "stop" click count toward opening a shared-key circuit.
      byok_endpoint_untrusted: false,
      request_aborted: false,
      invalid_request: false,
      // Re-sending the same key with the same conflicting body is refused identically:
      // the client's move is a fresh key, not a backoff.
      idempotency_key_reused: false,
      // The store being unreachable is a state of the deployment, not of the request.
      idempotency_store_unavailable: true,
      // The answer's own size, which a healthy store does not change and a retry
      // reproduces exactly, having paid the provider again on the way.
      held_answer_too_large: false,
      injection_detected: false,
      rowscope_unsupported: false,
      dimension_mismatch: false,
      embedding_quota_exhausted: false,
      tenant_scope_mismatch: false,
      vector_store_unavailable: true,
      // A metadata-scope conflict is fatal (the corpus stays encrypted on a
      // retry); a seal failure is retryable (a KeyProvider outage recovers, and it wrote
      // no plaintext).
      embedding_metadata_scope_conflict: false,
      embedding_seal_failed: true,
      doc_fetch_blocked: false,
      ingestion_denied: false,
      // The queue comes back and the identical submit then succeeds, so unlike its
      // ingestion neighbours (a blocked URL, a denied authorizer) this one is a backoff.
      ingestion_queue_unavailable: true,
      retrieval_denied: false,
      audit_write_failed: true,
      memory_session_invalid: false,
      residency_denied: false,
      tool_unknown: false,
      tool_denied: false,
      tool_input_invalid: false,
      tool_action_disabled: false,
      tool_budget_exhausted: false,
      too_many_concurrent: false,
      tool_confirmation_required: false,
      tool_confirmation_invalid: false,
      tool_action_unavailable: true,
      // NOT retryable, and the two adjacent rows are what the table exists to keep apart. Its
      // neighbour above means the ledger could not be CLAIMED, so nothing ran and the next
      // attempt is a second attempt at the same request. This one means the effect ALREADY RAN
      // and only its record failed, so the next attempt is a second mutation. Expected here by
      // hand rather than read off RETRYABILITY, which is the whole point of this table.
      tool_action_indeterminate: false,
      // Retryable for the same reason as tool_action_unavailable: the request is
      // fine, an operator-installed seam is not answering. A preparer that timed
      // out under load succeeds on the next attempt. One that returns junk fails
      // identically until somebody deploys a fix, and that surfaces as a guard
      // rather than as a fatal code that would have mislabelled the transient case.
      image_prepare_failed: true,
      // A model that would not call the forced tool often does on the next attempt.
      output_tool_call_missing: true,
      // These two were already re-asked the configured number of times against the
      // same schema, so a client re-sending the identical request buys another round
      // of the same refusal at full price.
      output_schema_invalid: false,
      output_exactness_violated: false,
      // The host's own validator, not the model: same family as image_prepare_failed.
      output_parse_unavailable: true,
      // The host's own SCHEMA, not their validator and not the model. Fatal, and
      // this is the one classification in the group that was costing money: the
      // catch filed it as output_schema_invalid, which the loop re-asks, so a
      // declaration no call could satisfy was bought once per repair attempt.
      extract_schema_unusable: false,
      // This deployment's ceiling and this deployment's gate. The same answer
      // crosses the same bound and the same bytes meet the same detector, so
      // neither is transient; they are two codes because the operator's move
      // differs, raise a limit against read what the detector caught.
      output_bound_exceeded: false,
      output_gate_refused: false,
      // A model that declined declines the identical prompt again; an unrecognized
      // stop reason cannot be made meaningful by asking twice. Both need a change,
      // not a backoff.
      output_stop_unexpected: false,
      // Capability routing. Three of the four are fatal because the thing standing in
      // the way is a declaration somebody has to edit: a catalog with no capable model,
      // a model the vendor retired, a catalog this package cannot read. The fourth is
      // the odd one out and is the same shape as image_prepare_failed: an operator's
      // rail did not answer, and it will on the next attempt.
      model_not_available: false,
      model_retired: false,
      model_catalog_unavailable: true,
      model_catalog_invalid: false,

      // Reference verification, and the split is whose failure it was. An identifier
      // that resolves to nothing resolves to nothing again on the next attempt, so
      // the move is a corrected document rather than a backoff loop. The lookup not
      // answering is the host's own rail, the same shape as model_catalog_unavailable
      // above and output_parse_unavailable below.
      reference_unresolved: false,
      reference_check_unavailable: true,

      // Cross-field rules, and the same split one rule over. A document that does
      // not balance does not balance on the next attempt either; a rule that threw
      // or timed out is the deployment's own code and answers again.
      predicate_failed: false,
      predicate_check_unavailable: true,
      review_check_unavailable: true,

      // The companion session, where five of the eight are fatal for the same plain
      // reason: an identical retry changes nothing about them. A principal does not
      // appear, a burned token does not come back, an expired session stays expired,
      // a file does not shrink, and bytes do not become another format. The cap is
      // fatal too, and that is the one worth pausing on: it reads like rate_limited
      // but is not, because what frees a slot is another stream ending rather than
      // the passage of a stated amount of time, which is exactly the argument
      // too_many_concurrent already carries.
      companion_denied: false,
      companion_session_invalid: false,
      companion_token_invalid: false,
      companion_too_many_streams: false,
      companion_payload_too_large: false,
      companion_payload_unsupported: false,
      // The two that a retry really does resolve, kept apart on purpose. Both say
      // come back, but only the first is a rolling-deploy artefact that stops by
      // itself as the rollout finishes, and folding it into the outage code would
      // bury it inside the Redis alert.
      companion_payload_unreadable: true,
      companion_unavailable: true,
    }

    // The table covers EXACTLY the code union, so a new code cannot ship without a
    // deliberate fatal/retryable decision here.
    assert.deepEqual(
      Object.keys(RETRYABLE).sort(),
      [...AI_ERROR_CODES].sort(),
      'every AIErrorCode needs an explicit fatal/retryable classification'
    )
    // And each code's runtime classification matches the pinned one.
    for (const code of AI_ERROR_CODES) {
      assert.equal(
        new AIException(code, 'x').isRetryable(),
        RETRYABLE[code],
        `${code} fatal/retryable classification drifted`
      )
    }
  })

  test('never puts the message on the code and keeps codes closed', ({ assert }) => {
    // Every declared code has a status mapping (no missing arm).
    for (const code of AI_ERROR_CODES) {
      assert.isNumber(new AIException(code, 'safe message').httpStatus)
    }
    const err = new AIException('config_missing', 'a short log-safe string', {
      cause: new Error('raw'),
    })
    assert.equal(err.aiCode, 'config_missing')
    assert.instanceOf(err.originalError, Error)
  })
})
