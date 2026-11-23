/**
 * Files allowed to carry a fail-closed "Refusing …" throw WITHOUT a registered
 * AI guard that emits. Single-sourced so the `@architecture` scan
 * (no_silent_ai_guard.spec.ts) reads one list, mirroring the kernel's
 * `NO_SILENT_GUARD_ALLOWLIST` discipline: every entry needs a written reason,
 * and a stale entry (path gone, or no refusal site left) fails the spec.
 *
 * Short on purpose. Almost every refusal in the AI package belongs to a registered
 * guard, and the entries below are the handful that genuinely cannot: a pure module
 * a unit spec loads bare, or a site relaying a refusal something upstream already
 * counted. Add an entry only with a reason a reviewer can act on.
 */
export const AI_NO_SILENT_GUARD_ALLOWLIST: ReadonlyArray<{ path: string; why: string }> = [
  {
    path: 'src/audit/ai_audit_reader.ts',
    why: 'The audit reader re-asserts the active tenancy scope before a raw read and emits the ALREADY-registered guard.ai_scope_mismatch (its canonical guardFile is the vector store, the first site to raw-query past the ContextSeal). The reader is a second emit site for the same guard, not a new silent guard: the emit is present on the line before the refusal throw.',
  },
  {
    path: 'src/audit/audit_query.ts',
    why: 'The one parser of an audit query refuses a request parameter it cannot turn into a typed value: an array-shaped `op`, a `from` that is not an instant, a `from` of "now" (which PostgreSQL resolves at query time, so two identical audit queries would answer differently), a page that is not a whole number, a principalHash that cannot be the digest the trail stores. Every one of those is a MALFORMED REQUEST and the answer is a 400, which is not a guard and must not become one: a caller mistyping a date is not a security event, and putting it on a rail an operator alerts on would bury the rail in typos. It is not silent either way, because the 400 is the answer to the request that caused it, which is the most direct report a refusal can have. A1 is the invariant, and the shape it replaced is the reason this file exists: `narrow()` opened by returning undefined for anything that was not a string, so an array was "not asked for" rather than "not a thing you may ask", the filter was dropped, and the caller got a 200 carrying every row in the tenant trail with a count that looked like an answer. This scan saw the file at all only because one `if` names `REFUSED_TIME_LITERALS`, which is the wording-dependence the entry above already records.',
  },
  {
    path: 'src/audit/audit_replication.ts',
    why: 'The batch builder refuses input that would make a replication checkpoint lie (rows from a second tenant, or rows out of chain order): either would produce a batch whose fromSeq/toSeq describe a range the bytes do not contain. It is a PURE module with no guard rail of its own by design, and it is not silent: its only caller, ai_audit_replicator.ts, catches both throws and emits the ALREADY-registered guard.ai_audit_replication_failed before reporting the stop, the same one-guard-two-sites shape as the audit reader above. Putting the emit here instead would drag the Isthmus bus into a module a unit spec loads bare.',
  },
  {
    path: 'src/extraction/ai_extract_controller.ts',
    why: 'The extraction relays a refusal the streaming spine already made: `runOneShot` reports the spine three-way outcome, and a `failed_preflight` is the circuit, the quota or the cost gate having refused and ALREADY emitted its own registered guard. Re-emitting here would double-count one refusal on two rails, which is worse than not emitting, because the count an operator alerts on would drift by however many operations relay the same verdict. The controller own decisions (an unknown schema, an unusable picture, an answer that never validated) each emit through the guard that owns them: guard.ai_output_schema_invalid fires inside structured_output.ts, and the image gate verdicts arrive as invalid_request from a rail with no guard of its own by design.',
  },
  {
    path: 'src/extraction/image_refusal.ts',
    why: "M3 of `16-images.md` created the image rail's one conversion seam, and M4 of the same rail puts `guard.ai_image_refused` inside it. THIS ENTRY IS THAT ONE COMMIT'S WIDTH AND M4 DELETES IT, which is the fix order's own consequence rather than a posture: M4's whole claim is that there is one emission site, and emitting before the seam existed meant emitting from the four-site `||` chain, which is the shape that produced the misattribution in the first place. Until then the converter relays a verdict `image_gate.ts` and `image_prepare.ts` already made, and it is not silent either way, because the refusal IS the answer to the request that caused it and carries the fault that chose its code. An entry that merely narrowed the extraction controller's would have been worse than this one: the controller's reason records the opposite design decision in as many words, that the image gate verdicts arrive as `invalid_request` from a rail with no guard of its own BY DESIGN, and M4 reverses that on the record rather than editing it out from under a reviewer.",
  },
  {
    path: 'src/extraction/walk_depth.ts',
    why: 'The value-walk depth mint refuses one level past MAX_AI_VALUE_WALK_DEPTH, and it is a PURE module: it imports one constant, has no container, no Isthmus bus and a unit spec that loads it bare, so an emit here would drag the bus in for a bound that is reached by a value rather than by a request anybody made. That is the same reasoning as audit_replication.ts and redis_keyspace.ts above. It is not silent either, and the relay is total rather than probable: schema_check.ts translates the throw into its own SchemaCheckError, and every one of the four paths that reach the walks counts it through a guard that is ALREADY registered. On the extract path all three sites (the top-level sanitize, the host-parser branch and the subset checker catch) classify through CHECK_FAILURE_ARMS into invalid(), which emits guard.ai_output_schema_invalid; on the tool path validateToolInput wraps the sanitize in the try whose catch emits guard.ai_tool_input_invalid before throwing tool_input_invalid. A guard of its own would put one refusal on two rails and drift whatever an operator alerts on, which is the mistake the extraction controller entry above records. The fourth path, deepFreeze from the extract controller, cannot reach the bound at all because it shares the sanitize walk\'s counter and ceiling from the same root; the controller catches it anyway and answers output_bound_exceeded, because "cannot reach" is an argument about two callers and not a type. This scan saw the module only because the refusal message says "refused" out loud within four lines of the throw, which is the wording-dependence the entries above already record.',
  },
  {
    path: 'src/retrieval/embedding_ingestion_service.ts',
    why: 'The document fetch relays a refusal the KERNEL already made and already counted: safeFetch emits guard.outbound_fetch (bugClass ssrf, severity high) before it throws, so a satellite event here would put one rejection on two rails and drift whatever an operator alerts on, the same shape as the extraction controller above. base_provider maps byok_endpoint_blocked the same way for the same reason. The site was invisible to this scan until the code learned to say "refusal" out loud, which is the argument for writing the decision down rather than leaving it resting on the wording of a message.',
  },
  {
    path: 'src/runtime/redis_keyspace.ts',
    why: 'The shared keyspace sweep refuses to run against a Redis whose configured keyPrefix is present but not a string, because a SCAN MATCH it cannot prefix correctly would match nothing and report a successful erasure of zero keys. It is a PURE module with no container, no Isthmus bus, and a unit spec that loads it bare, so an emit here would drag the bus into it for a condition that is a misconfiguration at boot rather than a request anyone made, the same reasoning as audit_replication.ts above. It is not silent: the throw travels out through the compliance step runner, which records the step as failed with its code, and the operator reads it in the per-step summary and in the non-zero exit of tenant:ai:purge. This refusal lived in conversation_memory_service.ts before it was lifted, where it was covered incidentally by that file registered guard rather than by a decision anybody wrote down.',
  },
  {
    path: 'src/async/ai_batch_job.ts',
    why: 'The batched ingest refuses a job payload it cannot parse, which is the same refusal and the same reasoning as ai_ingestion_job.ts below, one payload shape over. It is a second entry rather than a widened one because the allowlist is keyed on files and a shared entry would stop naming which file it excused. Note what is NOT here: a batch does not throw on a document that failed, or on a shared failure that stopped the run, because a thrown batch is a retried batch and a retried batch re-pays for every document that already succeeded. Those are reported per item, so the only refusal in the file is the one this entry covers.',
  },
  {
    path: 'src/async/ai_ingestion_job.ts',
    why: 'The offloaded ingest refuses a job payload it cannot parse. Not a guard, for two reasons. The payload is not untrusted request input: it is written by this package own submit path, so the only ways to reach the refusal are a rolling deploy whose worker predates the payload version (routine, and it would put noise on a high-severity guard every release) or someone with write access to Redis (already past every boundary a guard could report on). And it is not silent either way: the throw fails the BullMQ job, which records the reason and shows up in the failed count an operator already watches, alongside guard.ai_ingestion_queue_unavailable on the submit side.',
  },
]
