import { Exception } from '@adonisjs/core/exceptions'

/**
 * Stable, user-facing error codes for the AI satellite. Always match on the
 * `aiCode` rather than the message; messages may be rephrased, codes will not
 * change without a major bump. The list is a closed union: a new code is a
 * deliberate, reviewed addition, and every switch over it is `assertNever`-guarded.
 */
export const AI_ERROR_CODES = [
  'provider_unavailable',
  'provider_not_allowed',
  // provider health: this satellite's own breaker over LLM / embedding egress is
  // open, so we refused rather than dialing a provider we already know is sick
  'provider_circuit_open',
  // C5 (D2-I6). The TENANT's breaker, sol's, which fails fast on a tenant plane that has
  // been failing. Same shape as the code above it and a different subject, and that is
  // the whole reason it exists: the spine's pre-flight reported this refusal as
  // `provider_unavailable`, so a sick tenant database sent an operator to the vendor's
  // status page. A code is a diagnosis, and that one was the wrong organ.
  'tenant_circuit_open',
  'over_budget',
  // cost governance: the host price book had no price for the selected model, and an
  // estimate over the per-request cap
  'cost_price_unknown',
  'cost_cap_exceeded',
  'rate_limited',
  'rate_limit_unavailable',
  'config_missing',
  'byok_endpoint_blocked',
  // the endpoint answered and the TLS handshake was rejected, so the box IS up and
  // the remedy is a certificate or a trust store, never "start the server"
  'byok_endpoint_untrusted',
  // the endpoint streamed past the ceiling its budget was built with: too many bytes off
  // the socket, an accumulator over its character cap, or one SSE frame that never
  // terminated. Deliberately NOT a provider-health code, so it never reaches the breaker:
  // on a BYOK endpoint whose answers are simply larger than this deployment admits the
  // condition is permanently true, and PROVIDER_HEALTH_CODES excludes permanent faults in
  // those words, or one tenant's oversized model would open the circuit every tenant on
  // that credential streams through
  'provider_wire_overflow',
  // the caller's own signal (or our deadline) cut the dial before a first byte.
  // Distinct from an outage because NOBODY failed, and a code that says otherwise
  // feeds the provider breaker with ordinary "stop" clicks
  'request_aborted',
  'invalid_request',
  // request integrity: one Idempotency-Key presented for two different operations
  'idempotency_key_reused',
  // the idempotency store could not keep an entry something downstream was about to be
  // told exists (the human-review hold). Its own rail, deliberately not merged with
  // tool_action_unavailable: that one is the action ledger, and an operator chasing a
  // dead Redis should not be sent to look at the ledger
  'idempotency_store_unavailable',
  // the answer itself is too big to hold, which no retry and no healthy store changes.
  // Split from idempotency_store_unavailable because that one names a rail that is
  // down and says "come back": both are false here, and a client that believes them
  // pays for the same extraction on every attempt of a loop that cannot terminate
  'held_answer_too_large',
  // injection defense: a host InjectionClassifier returned a block verdict
  'injection_detected',
  // vector store
  'rowscope_unsupported',
  'dimension_mismatch',
  'embedding_quota_exhausted',
  'tenant_scope_mismatch',
  'vector_store_unavailable',
  // data at rest (gated): a metadata-scoped retrieval on an encryptMetadata
  // corpus is unsatisfiable, and a content seal that fails must never write plaintext
  'embedding_metadata_scope_conflict',
  'embedding_seal_failed',
  // ingestion
  'doc_fetch_blocked',
  'ingestion_denied',
  // async ingestion offload: the tenant's queue could not take the job, and running
  // inline after the endpoint promised an async job would break that contract
  'ingestion_queue_unavailable',
  // retrieval
  'retrieval_denied',
  // audit
  'audit_write_failed',
  // memory
  'memory_session_invalid',
  // compliance / residency
  'residency_denied',
  // tool / function calling
  'tool_unknown',
  'tool_denied',
  'tool_input_invalid',
  'tool_action_disabled',
  'tool_budget_exhausted',
  'too_many_concurrent',
  // Action-tool confirmation
  'tool_confirmation_required',
  'tool_confirmation_invalid',
  'tool_action_unavailable',
  // The action RAN and its at-most-once record could not be updated, so whether the effect
  // completed is unknown. Split from tool_action_unavailable rather than reusing it, because
  // that one means nothing has run and says "retry once the store recovers": advice that, on
  // this state, invites a client to perform the mutation a second time. The two sit adjacent on
  // purpose and classify OPPOSITELY, which is the same shape the two confirmation codes already
  // have one line above.
  'tool_action_indeterminate',
  // correction loop: the store that records which fields a human had to fix is
  // unreachable, so the correction is refused rather than dropped
  'extraction_feedback_unavailable',
  'extraction_feedback_invalid',
  // image input: the host's image preparer failed, hung past its deadline, or
  // handed back something that is not the image it promised
  'image_prepare_failed',
  // structured output: the model did not call the tool it was forced to call, the
  // answer never matched its schema, a field with numeric consequence came back as
  // a JSON number, or the host's own parseOutput never answered
  'output_tool_call_missing',
  'output_schema_invalid',
  'output_exactness_violated',
  'output_parse_unavailable',
  // the host's own extraction schema is unusable, so no answer can be checked against
  // it. Kept apart from output_schema_invalid because that one says the MODEL wrote
  // something the schema refuses, which another call can fix, and this one says the
  // declaration itself cannot be enforced, which another call buys again at full price
  'extract_schema_unusable',
  // the answer crossed this deployment's total bound, and the output gate refused
  // bytes the answer was carrying. Two codes rather than one because the fixes have
  // nothing in common: the first is a ceiling somebody raises, the second is a leak
  // somebody reads, and the single code they shared named the first for both
  'output_bound_exceeded',
  'output_gate_refused',
  // the model declined to answer, or stopped for a reason this package has never
  // seen and therefore cannot call a completed answer
  'output_stop_unexpected',
  // capability routing: nothing in the host's catalog can serve this request, the
  // model a request named has been retired, the catalog resolver did not answer,
  // and the catalog it did answer with is not one this package can read
  'model_not_available',
  'model_retired',
  'model_catalog_unavailable',
  'model_catalog_invalid',
  // reference verification: an identifier the model read off a document names
  // something the host cannot find, and the host's own lookup did not answer
  'reference_unresolved',
  'reference_check_unavailable',
  // cross-field rules: the host's own rule over the whole extracted object said the
  // answer is not internally consistent, or the rule itself never answered
  'predicate_failed',
  'predicate_check_unavailable',
  // human review: a host rule said this answer needs a person before it ships, or the
  // rule that decides that never answered
  'review_check_unavailable',
  // companion device session: the desktop opened a stream without a principal, or the
  // host's own handoff hook refused the phone
  'companion_denied',
  // the session named by a request is unknown, expired, or owned by somebody else
  'companion_session_invalid',
  // the pairing token was absent, malformed, expired, or already spent. There is one
  // code for all four on purpose: telling a caller WHICH would say whether a session
  // exists, on the one route in this package anybody can reach
  'companion_token_invalid',
  // the per-principal cap on live companion streams is full
  'companion_too_many_streams',
  // the payload is bigger than this deployment accepts, or its declared length is
  'companion_payload_too_large',
  // the leading bytes are not a media type this deployment accepts, or the host's own
  // classifier refused them
  'companion_payload_unsupported',
  // a stored session was written by a build this one cannot read, which is a rolling
  // deploy rather than a loss. Kept apart from companion_unavailable so an operator
  // watches it subside as the rollout finishes instead of hunting a Redis alert
  'companion_payload_unreadable',
  // the companion state lives entirely in Redis, and Redis is not answering
  'companion_unavailable',
] as const

export type AIErrorCode = (typeof AI_ERROR_CODES)[number]

/**
 * The HTTP status a pre-flight failure maps to, so a future gateway can set a
 * real status even though the streaming service resolves a `StreamResult` rather
 * than throwing. Pinned by SEAMS.md: over-budget is 402, rate-limited is 429,
 * a Redis outage on the fail-closed reserve and an open breaker are 503.
 */
const STATUS_BY_CODE: Record<AIErrorCode, number> = {
  provider_unavailable: 503,
  provider_not_allowed: 403,
  // We refused; they did not fail. Same 503 family as provider_unavailable because
  // the client's move is identical (wait and retry), but a distinct code so an
  // operator reading logs can tell "our breaker held the door" apart from "the
  // provider fell over", which are different incidents with different fixes.
  provider_circuit_open: 503,
  over_budget: 402,
  // Both cost refusals are 402, like over_budget, because they are the same kind of
  // answer: this request is not going to be paid for. A price the host cannot supply is
  // deliberately NOT a 500: nothing is broken in the library, the operator's price book
  // simply does not cover the model that was asked for, and refusing is the only honest
  // move when the alternative is spending money at an unknown rate.
  cost_price_unknown: 402,
  cost_cap_exceeded: 402,
  rate_limited: 429,
  rate_limit_unavailable: 503,
  // The same 503 as its provider-side sibling, because what a client does about either is
  // identical: come back. What differs is who an operator calls, and the code is the only
  // thing that says so.
  tenant_circuit_open: 503,
  config_missing: 500,
  byok_endpoint_blocked: 400,
  // Same 400 as its sibling and for the same reason: an operator config fault the
  // request can never talk its way out of. It is a SEPARATE code because the fix is
  // a different one (trust the certificate, not widen the origin allow-list).
  byok_endpoint_untrusted: 400,
  // A 502, joining the three answer failures below for the reason their comment gives:
  // the request was well-formed, we were well-behaved, and the upstream answered with
  // something unusable. Not a 413, which would blame the client for a body they never
  // sent, and not a 503, which would promise that waiting helps.
  provider_wire_overflow: 502,
  // 499 is nginx's, not an RFC status, and inventing one here would leak into every
  // client's status table. The caller hung up, so this response is read by nobody;
  // what matters is that the code is fatal and is not a provider-health signal.
  request_aborted: 400,
  invalid_request: 400,
  // One Idempotency-Key presented for two different operations. 422 rather than 400
  // or 409: the request is syntactically fine, the key just contradicts what it
  // already stands for. Refusing beats the alternative of a silent cache miss, which
  // would run both operations and leave the client believing it had retry safety.
  idempotency_key_reused: 422,
  // 503 like tool_action_unavailable and audit_write_failed: the request is fine, one
  // of the operator's rails is not, and the next attempt can succeed. Refusing here is
  // the point, because the alternative is minting a confirmation for an answer nobody
  // kept and letting the person who approves it absorb the failure.
  idempotency_store_unavailable: 503,
  // 500 like config_missing and model_catalog_invalid: nothing about the request is
  // wrong and no rail is down, but the deployment cannot serve it as configured. The
  // operator's move is to lower extract.maxOutputChars; the caller has none, which is
  // why this is not a 4xx inviting them to change something.
  held_answer_too_large: 500,
  // A host injection classifier's block verdict is a permanent client fault, like
  // invalid_request: the forged/manipulated input is a 400, not a retryable outage.
  injection_detected: 400,
  // vector store: a rowscope tenant / a dimension mismatch / a malformed
  // request are permanent 4xx; over the storage cap is 402 (like over_budget); a
  // tenant-scope-seal breach is a 500 (an internal invariant, never a client fault).
  rowscope_unsupported: 400,
  dimension_mismatch: 400,
  embedding_quota_exhausted: 402,
  tenant_scope_mismatch: 500,
  // A vector-store backend outage (the pg connection died mid-query) is a transient
  // 503, like the reserve rail's rate_limit_unavailable: nothing is wrong with the
  // request, retrying once the database recovers is exactly right.
  vector_store_unavailable: 503,
  // A metadata-scoped retrieval arriving while embeddings metadata is encrypted is
  // unsatisfiable (the `metadata @> ?::jsonb` containment cannot run over ciphertext),
  // so it is a permanent 400 refusal like rowscope_unsupported, never a silent zero-row
  // answer. A content seal that fails at ingest is a transient 503 (usually a KeyProvider
  // outage): fail closed, never write plaintext, and let the retry succeed once it recovers.
  embedding_metadata_scope_conflict: 400,
  embedding_seal_failed: 503,
  // A document URL the SSRF pin blocked (or could not fetch) is a 400; a denied
  // ingestion authorizer is a 403, like the access gate.
  doc_fetch_blocked: 400,
  ingestion_denied: 403,
  // A queue that cannot take the job is an availability problem on our side, so it is
  // a retryable 503 like the reserve rail's rate_limit_unavailable, never a silent
  // fallback to running the ingest inline.
  ingestion_queue_unavailable: 503,
  // A denied retrievalFilter (the per-user document ACL) is a 403, like the
  // access and ingestion gates.
  retrieval_denied: 403,
  // An audit row that cannot be written is a fail-closed 503 (the action must
  // be attributable, and the failure is usually a transient audit-DB outage).
  audit_write_failed: 503,
  // A conversation-memory session token that does not verify is a malformed /
  // forged request (like a malformed Idempotency-Key), a permanent 400.
  memory_session_invalid: 400,
  // A request whose provider/embedding egress is not allowed by the tenant's
  // residency posture is a permanent 403, like the other authz gates.
  residency_denied: 403,
  // Tool-calling refusals: an unknown tool or invalid model-generated arguments
  // are permanent 400s; a denied authorization and a disabled action tool are
  // 403s like the other authz gates. The loop ceiling is 402 like over_budget (a
  // spend cap), and too many concurrent tool loops for one tenant is a 429.
  tool_unknown: 400,
  tool_denied: 403,
  tool_input_invalid: 400,
  tool_action_disabled: 403,
  tool_budget_exhausted: 402,
  too_many_concurrent: 429,
  // A presented confirmation that does not authorize the action is a 403: the
  // client sent a credential and it does not grant this. Distinct from sending
  // none, which is not an error at all but a fresh challenge. The ledger being
  // unreachable is a 503: nothing is wrong with the request, we just cannot
  // promise the effect happens only once, so we decline to make it.
  // 428: the request is well-formed and permitted, it is just missing the one
  // precondition that matters, a human agreeing. The client's move is to show the
  // confirmation and re-send with the token, not to fix the request.
  tool_confirmation_required: 428,
  tool_confirmation_invalid: 403,
  tool_action_unavailable: 503,
  // 503 like its neighbour, and for a different reason worth stating: the request is fine and
  // one of the operator's rails is not, but the next attempt may double the effect rather than
  // succeed. The status says "us, not you"; the retryability below says "not automatically".
  tool_action_indeterminate: 503,
  // Same family and the same reasoning: the request is fine, an operator's store is
  // not answering, and the client should try again rather than change anything.
  extraction_feedback_unavailable: 503,
  // A 403 rather than a 400. The handle did not verify, which means the correction
  // is claiming an extraction, a tenant, or a model that this deployment did not
  // mint. That is a refused claim, not a malformed field, and it must not be
  // detailed further: naming which part failed would turn the refusal into an
  // oracle for forging the next one.
  extraction_feedback_invalid: 403,
  // A host image preparer that failed, hung, or returned junk is a 503 rather than a
  // 500 or a 400: nothing is wrong with the library and nothing is wrong with what
  // the client sent, an operator-installed seam is not answering. Same family as
  // audit_write_failed and tool_action_unavailable, and the same reason: the request
  // is fine, one of the operator's rails is not.
  image_prepare_failed: 503,
  // The three answer failures are 502s, which is the first time this package uses
  // one and is exactly what it is for: the request was well-formed, we were
  // well-behaved, and the upstream model answered with something unusable. A 500
  // would blame us and a 4xx would blame the client, and an operator who reads
  // either one goes looking in the wrong place. They are kept apart from each
  // other because the fixes differ: no tool call is usually the prompt or a model
  // that cannot force one, an unmatched schema is a schema the model cannot
  // satisfy, and an exactness violation is a cent about to go missing.
  output_tool_call_missing: 502,
  output_schema_invalid: 502,
  output_exactness_violated: 502,
  // Not the model's failure at all: the host's own parseOutput never answered. A
  // 503 like image_prepare_failed and for the same reason, and deliberately NOT a
  // 502, so "our validator is down" is never read as "the vendor is misbehaving".
  output_parse_unavailable: 503,
  // A 500, like model_catalog_invalid and for the identical reason: the deployment's
  // own declaration is the thing that is wrong. Deliberately not the 502 its
  // neighbours carry, because a 502 sends an operator to the vendor, and the schema
  // this refusal is about is one of their own files.
  extract_schema_unusable: 500,
  // Both 502s, the same family as the three answer failures above: the request was
  // well-formed, we were well-behaved, and what came back cannot be used. They are
  // apart from each other because one is this host's ceiling and one is this host's
  // gate, and an operator reading a single code for both goes and raises a limit
  // when what happened is that a detector caught something leaving.
  output_bound_exceeded: 502,
  output_gate_refused: 502,
  // 422, and deliberately not a 502 like the three above. Nothing malfunctioned:
  // the model was asked something and it declined, or it stopped for a reason
  // whose meaning this package cannot vouch for. The request was well-formed and
  // the vendor was well-behaved, so blaming either would send an operator looking
  // in the wrong place; what is unprocessable is the answer. It shares its status
  // with idempotency_key_reused for the same reason: syntactically fine, and
  // still not something we can act on.
  output_stop_unexpected: 422,
  // 422 and not 404: the route exists, the request is well-formed, and what cannot
  // be processed is the combination of what it asked for and what this deployment
  // declares it can dial. A 404 would say the endpoint is not there, which would
  // send an integrator looking at their URL.
  model_not_available: 422,
  // The one 410 in this package, and it is what 410 is for: the model was here, the
  // vendor announced its end, the date passed. A request that named it is told so
  // rather than quietly rerouted, because being moved to a different model changes
  // the answer and the bill at once and the caller would see neither happen.
  model_retired: 410,
  // The host's own catalog resolver did not answer, so nobody knows what this
  // deployment may dial. Same 503 family as image_prepare_failed and
  // tool_action_unavailable, and the same reason: the request is fine, an
  // operator's rail is not, and it will answer on the next attempt.
  model_catalog_unavailable: 503,
  // Deliberately NOT merged with the one above, which is the whole reason the
  // catalog reader keeps its two reject groups apart. "The resolver is down" is a
  // page for whoever owns that database; "the catalog says something we cannot
  // read" is a page for whoever edited the file, and it will not fix itself. A 500
  // because the deployment's own declaration is the thing that is wrong, like
  // config_missing.
  model_catalog_invalid: 500,
  // A 502 for the same reason output_schema_invalid is one: the request was
  // well-formed, we were well-behaved, and the answer that came back is not
  // usable. An identifier that resolves to nothing is exactly that, and the
  // over-budget case rides the same code because what it says is also about the
  // answer (it carries more references than this deployment will check, so no
  // statement about it can be made). A 404 would be wrong twice over: the route
  // exists, and the thing that is missing belongs to the host, not to us.
  reference_unresolved: 502,
  // Not the model's failure at all: the host's own lookup never answered. A 503
  // and deliberately NOT a 502, the same split output_parse_unavailable makes
  // against output_schema_invalid, so "our repository is down" is never read as
  // "the vendor is misbehaving".
  reference_check_unavailable: 503,
  // The reference pair's argument, one rule over. The answer is well-shaped and the
  // deployment's own rule says it is not internally consistent, so the reply is not
  // usable and that is a 502. A 422 was the alternative and it is wrong here: 422
  // says the REQUEST was unprocessable, and the request was a document plus a schema
  // name, both of them fine. What failed arrived from the vendor.
  predicate_failed: 502,
  // The rule never answered: it threw, or the set ran past its deadline. That is the
  // deployment's own code, so it gets the 503 its sibling gets, and an operator
  // reading it goes and looks at their rule rather than at the model.
  predicate_check_unavailable: 503,
  // The rule deciding whether a person is needed never answered. Same 503 as its two
  // siblings, and the same reading: this is the deployment's own code, not the model's.
  // There is deliberately no code for review being REQUIRED, because that is not an
  // error at all: it is a 428 carrying a challenge, and it is SENT rather than thrown.
  review_check_unavailable: 503,
  // No principal on the desktop attach, or the host's authorizeHandoff said no. A 403
  // for both, because both are "you may not", and the companion stream refuses a null
  // principal rather than degrading: the cap is per user and the session has an owner,
  // so with nobody there is no cap key and nobody to compare against on reattach.
  companion_denied: 403,
  // A 400 rather than a 404, and the reason is the same one the memory session has:
  // 404 would confirm which session ids exist to anyone who can call the route.
  companion_session_invalid: 400,
  // A capability was presented and did not match, which is the reading
  // tool_confirmation_invalid already has. 401 would invite a WWW-Authenticate dance
  // that has no meaning here: there is no realm to re-authenticate against, the token
  // is spent, and the only move is to re-pair.
  companion_token_invalid: 403,
  // The same 429 too_many_concurrent takes, and fatal for the same reason: what frees
  // a slot is another stream ending, not the passage of a stated amount of time.
  companion_too_many_streams: 429,
  // The one status in this family that is not borrowed. 413 is exactly what it says,
  // and a client on a phone with the document in hand can act on it (photograph at a
  // lower resolution) in a way a generic 400 would not let it.
  companion_payload_too_large: 413,
  // The bytes are not what this deployment accepts. Split from the size refusal
  // because the two need different UI on the same screen.
  companion_payload_unsupported: 415,
  // A rolling deploy, not an outage. The 503 is the honest status because the answer
  // really is "come back", but it is its own CODE so an operator can watch it subside
  // as the rollout finishes rather than reading it as Redis being sick.
  companion_payload_unreadable: 503,
  // The fail-closed companion policy met a dependency that is not answering. Same 503
  // family as every other dependency refusal in this package.
  companion_unavailable: 503,
}

/**
 * The pinned HTTP status for an AI error code. This is the single source of
 * truth for status mapping: the gateway resolves a pre-flight failure to a
 * status through here rather than a parallel hand-maintained table, so a fatal
 * typed refusal thrown before the first byte (provider_not_allowed stays 403,
 * byok_endpoint_blocked stays 400) keeps its own status instead of drifting into a
 * retryable 503. Total over `AIErrorCode` by construction.
 */
export function httpStatusForAiCode(code: AIErrorCode): number {
  return STATUS_BY_CODE[code]
}

/**
 * Whether a code is a transient condition worth retrying (`'retryable'`) or a
 * fatal one where retrying wastes compute (`'fatal'`). Unlike the hand-maintained
 * `Set` this replaced, it is a `Record<AIErrorCode, ...>` total over the code
 * union exactly like {@link STATUS_BY_CODE}: adding a code without classifying its
 * retryability is now a compile error, not a silent default-to-retryable. That
 * closes the one footgun the old design documented in-line, where the two adjacent
 * confirmation codes classify OPPOSITELY: `tool_confirmation_invalid` /
 * `tool_confirmation_required` are `'fatal'` (a forged or missing confirmation does
 * not become valid by re-sending the identical request), while
 * `tool_action_unavailable` is `'retryable'` (the ledger is down, nothing about the
 * request is wrong, retry once it recovers) while its own neighbour
 * `tool_action_indeterminate` is `'fatal'` (the effect already ran, so retrying is a second
 * mutation rather than a second attempt). `'fatal'` also covers config /
 * allow-list / budget / BYOK-endpoint / vector-store / scope / tool refusals.
 * `'retryable'` covers provider-down, rate-limited, a transient rate-limit-backend
 * outage, and an audit-DB write blip.
 */
const RETRYABILITY: Record<AIErrorCode, 'fatal' | 'retryable'> = {
  provider_unavailable: 'retryable',
  provider_not_allowed: 'fatal',
  // Fatal, and the reason is the same one that keeps it out of PROVIDER_HEALTH_CODES:
  // the response was too large for the ceiling this deployment admits, and asking the
  // same endpoint the same question returns the same oversized answer. A retryable
  // verdict here would spend the money again for the identical refusal.
  provider_wire_overflow: 'fatal',
  // The circuit closes on its own once the provider recovers, and the refusal carries
  // a Retry-After saying roughly when. Retrying is the right move; retrying too soon
  // is simply refused again at zero cost, which is the point of a breaker.
  provider_circuit_open: 'retryable',
  // Retryable for the same reason: a breaker closes on its own, so a client that comes back
  // is a client that will eventually be served.
  tenant_circuit_open: 'retryable',
  over_budget: 'fatal',
  // Neither cost refusal becomes correct on a retry of the identical request: the price
  // book will not have grown a price by the next attempt, and the estimate will land on
  // the same side of the cap. The client's move is a smaller request or a different
  // model, never a backoff loop against a 402.
  cost_price_unknown: 'fatal',
  cost_cap_exceeded: 'fatal',
  rate_limited: 'retryable',
  rate_limit_unavailable: 'retryable',
  config_missing: 'fatal',
  byok_endpoint_blocked: 'fatal',
  // A certificate does not become trusted by asking again. Marking this retryable is
  // what made a client hammer an endpoint whose handshake will never succeed.
  byok_endpoint_untrusted: 'fatal',
  // Retrying something the caller cancelled is the caller's decision to make afresh,
  // not a backoff loop we prescribe.
  request_aborted: 'fatal',
  invalid_request: 'fatal',
  // Re-sending the same key with the same different body is refused identically, so
  // retrying is a waste. The client's move is a fresh key, not a backoff.
  idempotency_key_reused: 'fatal',
  // Retryable: the store being down is a state of the deployment, not of the request.
  // The same document submitted again once Redis answers is held normally.
  idempotency_store_unavailable: 'retryable',
  // Fatal, and the split from the line above exists for this word. Size is a property
  // of the answer, so the same document produces the same oversized answer forever:
  // a client following the documented `if (isRetryable()) retryLater(...)` pattern
  // would pay the provider once per attempt, indefinitely, against a healthy store.
  held_answer_too_large: 'fatal',
  // A blocked request never becomes correct on a retry of the IDENTICAL input, so a
  // block verdict is fatal (retrying the same manipulated prompt must be refused).
  injection_detected: 'fatal',
  // The vector-store codes never become correct on a retry: a rowscope host cannot
  // use the vector store, a dimension mismatch is a config fault, the storage cap is
  // a plan limit, a scope-seal breach is a bug. A backend outage is a SEPARATE code
  // (`vector_store_unavailable`), which is retryable.
  rowscope_unsupported: 'fatal',
  dimension_mismatch: 'fatal',
  embedding_quota_exhausted: 'fatal',
  tenant_scope_mismatch: 'fatal',
  // A backend outage is the one vector-store code that IS worth retrying (the query
  // will succeed once the database is back), unlike the four permanent ones above.
  vector_store_unavailable: 'retryable',
  // A metadata-scope conflict never becomes satisfiable on a retry of the identical
  // request (the corpus is still encrypted), so it is fatal. A seal failure is the
  // opposite: the KeyProvider is down, the ingest is fine, retrying once it recovers is
  // exactly right, so it is retryable (and it wrote no plaintext in the meantime).
  embedding_metadata_scope_conflict: 'fatal',
  embedding_seal_failed: 'retryable',
  // A blocked/unfetchable document URL and a denied ingestion are both permanent.
  doc_fetch_blocked: 'fatal',
  ingestion_denied: 'fatal',
  // The queue comes back; the same submit then succeeds unchanged.
  ingestion_queue_unavailable: 'retryable',
  // A denied retrieval authorizer is permanent, not retryable.
  retrieval_denied: 'fatal',
  // An audit row that cannot be written is a fail-closed 503 whose cause is usually
  // a transient audit-DB outage, so retrying is right.
  audit_write_failed: 'retryable',
  // A forged/malformed session token will not become valid on a retry.
  memory_session_invalid: 'fatal',
  // A residency denial is a permanent policy refusal (a client would otherwise retry
  // the very egress residency exists to block).
  residency_denied: 'fatal',
  // An unknown tool, a denied authorization, invalid model arguments and a disabled
  // action tool are all permanent refusals: the same request re-run is refused
  // identically. The tool-loop ceiling is deterministic too. The per-tenant
  // concurrency cap is fatal on purpose (anti-flood): a client must back off, not
  // hammer retries that would worsen the very flood it defends.
  tool_unknown: 'fatal',
  tool_denied: 'fatal',
  tool_input_invalid: 'fatal',
  tool_action_disabled: 'fatal',
  tool_budget_exhausted: 'fatal',
  too_many_concurrent: 'fatal',
  // Re-sending the IDENTICAL request cannot help: it will lack a confirmation again.
  // The client's next move is a different request carrying the token.
  tool_confirmation_required: 'fatal',
  // A presented confirmation that does not authorize the action never will: forged,
  // expired, or minted for a different tenant/user/tool/arguments. Making it read as
  // retryable would invite a client to hammer the MAC on a mutation path.
  tool_confirmation_invalid: 'fatal',
  // The opposite of the two above: the ledger is unreachable, the request is fine,
  // retrying once it recovers is exactly right.
  tool_action_unavailable: 'retryable',
  // FATAL, and it is the sharpest entry in this table. The effect already ran, so a retry is
  // not a second chance at the same request, it is a second mutation. `tool_action_unavailable`
  // one line above is retryable because nothing has run, and the two differ by exactly that.
  // The objection to this classification is recorded rather than dismissed, in
  // `07-tools-hitl.md` section 8 item 6: it removes the only signal a human operator had that
  // retrying after the store recovers is sometimes correct. The judgement is that an automated
  // client taking the old advice is worse, and the runbook carries the hint instead.
  tool_action_indeterminate: 'fatal',
  // The store is unreachable and nothing about the correction is wrong.
  extraction_feedback_unavailable: 'retryable',
  // Fatal: a handle that does not verify will not verify on a retry either, and
  // inviting one would be inviting a client to hammer a MAC.
  extraction_feedback_invalid: 'fatal',
  // Retryable, though the honest version is "retryable, and if it keeps happening it
  // is a deploy and not a backoff". A preparer that timed out under load succeeds on
  // the next attempt; one that returns junk fails identically until somebody fixes
  // it, and that shows up as a guard nobody can miss rather than as a fatal code
  // that would also have covered the transient case wrongly.
  image_prepare_failed: 'retryable',
  // A model that would not call the forced tool often does on the next attempt,
  // which is why the re-asks exist; once they are spent the client's own retry is
  // the same bet at a larger granularity, so it is retryable.
  output_tool_call_missing: 'retryable',
  // The other two are not. Both were already asked again the configured number of
  // times against the same schema, so a client re-sending the identical request
  // buys another round of the same refusal at full price. The move is a different
  // schema, a different model, or a look at the document, never a backoff loop.
  output_schema_invalid: 'fatal',
  output_exactness_violated: 'fatal',
  // The rail, not the answer: a validator that timed out under load answers the
  // next attempt, exactly like image_prepare_failed.
  output_parse_unavailable: 'retryable',
  // All three fatal, and the schema one is the money half of this rail: a
  // declaration this checker cannot enforce is unenforceable on the next call too,
  // so re-asking buys the identical refusal once per configured repair attempt.
  // Filing it as re-askable is what charged a host up to four provider calls for a
  // fault in one of their own files.
  extract_schema_unusable: 'fatal',
  // The same answer crosses the same ceiling, and the same bytes meet the same
  // detector. Neither is a transient condition, and neither is a provider-health
  // signal: a retryable classification here would have a client hammer a bound.
  output_bound_exceeded: 'fatal',
  output_gate_refused: 'fatal',
  // A model that declined declines the identical prompt again, so a backoff loop
  // buys nothing but the same refusal at full price; the client's move is a
  // different prompt or a different model. An unrecognized stop reason is fatal
  // for a colder reason: a retry cannot make the word mean something, and the
  // fix is a release that classifies it.
  output_stop_unexpected: 'fatal',
  // Retrying buys the same catalog and the same answer. The move is a different
  // task, a different model, or a catalog entry somebody has to add.
  model_not_available: 'fatal',
  model_retired: 'fatal',
  // The one retryable of the four: a resolver that timed out under load answers the
  // next attempt, exactly like image_prepare_failed and output_parse_unavailable.
  model_catalog_unavailable: 'retryable',
  // A catalog this package cannot read reads the same way on every attempt until an
  // operator edits it, so a backoff loop buys nothing.
  model_catalog_invalid: 'fatal',
  // The same document read again produces the same identifier, and the same
  // identifier resolves to nothing again. The move is a corrected document, a
  // different schema, or a human looking at it, never a backoff loop; and an
  // answer carrying more references than the budget allows carries exactly as
  // many on the next attempt.
  reference_unresolved: 'fatal',
  // The rail, not the answer: a repository that timed out under load answers the
  // next attempt, exactly like output_parse_unavailable.
  reference_check_unavailable: 'retryable',
  // The same document produces the same numbers, and the same numbers fail the same
  // rule. The move is a corrected document or a corrected rule, never a backoff
  // loop. Worth being explicit about why this is not re-askable: a model that read a
  // 3 as an 8 might read it right on a second pass, but a rule that fails is just as
  // often a document that is genuinely inconsistent, and spending attempts to find
  // out which is a cost the caller did not agree to.
  predicate_failed: 'fatal',
  // A rule that timed out under load answers the next attempt, exactly like
  // reference_check_unavailable and output_parse_unavailable.
  predicate_check_unavailable: 'retryable',
  // A rule that timed out under load answers the next attempt, and nothing about the
  // request is wrong, so the client's retry is the right move rather than a wasted one.
  review_check_unavailable: 'retryable',
  // Nothing about an identical retry changes any of these five. A principal does not
  // appear, a spent token does not come back, a session that expired stays expired, a
  // file does not shrink, and bytes do not become a different format.
  companion_denied: 'fatal',
  companion_session_invalid: 'fatal',
  companion_token_invalid: 'fatal',
  companion_payload_too_large: 'fatal',
  companion_payload_unsupported: 'fatal',
  // The cap is full because other streams are live. Fatal for the reason
  // too_many_concurrent is: the client has to close a tab, and a backoff loop against
  // a cap is a client spending attempts on a condition only it can change.
  companion_too_many_streams: 'fatal',
  // The two where a retry genuinely changes the outcome, and they are kept apart on
  // purpose. Both say come back, but only the first is a rolling-deploy artefact that
  // stops on its own, and folding it into the outage code would hide it inside the
  // Redis alert.
  companion_payload_unreadable: 'retryable',
  companion_unavailable: 'retryable',
}

/**
 * The satellite's error type. It never carries an upstream provider body, key
 * fragment, prompt or response text: `message` is always a short, log-safe
 * string, so routing it to a client or a log cannot leak a secret. A
 * raw cause may be attached for structured logs, redacted at the log layer.
 */
export default class AIException extends Exception {
  static readonly status = 400
  static readonly code = 'E_AI'

  readonly aiCode: AIErrorCode
  readonly originalError?: unknown
  /**
   * How long a client should wait before retrying, in whole seconds, when the refusal
   * knows the answer. Set by the provider circuit (the remaining open window) and
   * rendered as a `Retry-After` header, matching core's `DependencyUnavailableException`
   * and `TenantMaintenanceException`. Absent means we have no better advice than
   * ordinary backoff, so no header is sent rather than a made-up number.
   */
  readonly retryAfterSeconds?: number

  constructor(
    aiCode: AIErrorCode,
    message: string,
    opts?: { cause?: unknown; retryAfterSeconds?: number }
  ) {
    super(message, { status: STATUS_BY_CODE[aiCode], code: 'E_AI' })
    this.aiCode = aiCode
    this.originalError = opts?.cause
    if (opts?.retryAfterSeconds !== undefined) this.retryAfterSeconds = opts.retryAfterSeconds
  }

  /** The pinned HTTP status for this code (402 / 429 / 503 / ...). */
  get httpStatus(): number {
    return STATUS_BY_CODE[this.aiCode]
  }

  /** Whether retrying is worthwhile (transient) or a waste (fatal). */
  isRetryable(): boolean {
    return RETRYABILITY[this.aiCode] === 'retryable'
  }
}
