# 08 Audit completeness: a durable intent before every effect (Wave 15)

Every AI operation now writes a durable intent row **before** the effect and a settled row after, and the row carries what a forensic reader actually needs. Wave 15 ships second, right after the idempotency fix, because it performs the single canonical-fields version bump the rest of the bundle then populates. Doing it later would mean two cutovers and a verify path that branches three ways for no reason.

## 1. What already shipped, and where it stopped

Action tools already got this right. `#claimAndAuditIntent` in `tool_executor.ts` writes a fail-closed `intent` row before the handler runs, then a settled row after, and `audit_seam.ts` states the reasoning plainly: *"an `intent` with no later `completed` or `failed` is exactly what a crashed mid-effect looks like."*

Chat, embed and retrieve got one post-hoc row instead. So a process that died between the provider call and the audit write left **no trace that the call happened at all**, even though tokens were spent and a document may have shipped to a remote backend. The failure is silent by construction: there is nothing to alert on, because the thing that would have alerted is the row that never got written.

## 2. The design is not new, it is the existing pattern extended

The action-tool shape is reused verbatim: a fail-closed `intent` row written synchronously before egress, a best-effort settled row after. Two shapes were explicitly rejected.

**Not an `UPDATE` in place.** The reference implementation the user supplied installs a `BEFORE UPDATE OR DELETE ... RAISE EXCEPTION` trigger on its audit table and then calls `.update()` on that same table from its repository. One of the two never runs. Two append-only rows is the shape that survives its own WORM guarantee.

**Not a buffered write.** The same reference batches entries in memory for up to five seconds before they reach disk, which means the "pre-audit" has not been persisted at the moment the model is called and a crash loses the whole window. A pre-audit that is not durable before the effect is not a pre-audit; it is a log line with optimistic naming.

## 3. Fail posture, and why it is asymmetric

The intent row is **fail-closed**: no durable intent, no egress. The settled row is **best-effort**.

That asymmetry is the design rather than an inconsistency. A request that already succeeded must not fail on an audit write, and a completed SSE stream cannot be un-sent, so throwing there would only be noise on an ended response. And the missing settled row is not a hole, it is the signal: an intent with nothing after it is precisely what a crash mid-effect looks like.

An intent is written only for operations that actually reach egress. A caller refused at the membership gate, by residency, by the rate limiter or by the input classifier never dialed a provider, so it writes one `failed_preflight` row and no intent. Writing intents for refusals would make every ordinary 403 look like a crashed call and drown the orphan signal in noise.

**Replays get their own row.** An idempotent replay performs no egress, so it has no intent to pair with, but the client did receive an answer. Without a row of its own, the operation-bound cache (Wave 6) and the intent/settle pair would combine into a blind spot neither closes alone: a served response with no evidence anywhere. It writes a single `outcome: 'replayed'` row on the `idempotent_replay` column that already existed.

## 4. The single canonical-fields v2 cutover

`canonicalAuditFields` serializes a frozen positional array, so adding a field is a deliberate version bump and never an edit. This is that bump, and it carries every column the bundle needs at once.

| Column | Why |
|---|---|
| `model_version` | Reproducibility and supply chain. Distinct from `model`, which is what was *asked for*: a vendor silently re-pointing an alias becomes visible after the fact only if both are recorded. |
| `latency_ms` | Already measured on every path, never persisted. Feeds incident forensics and the provider-health work. |
| `estimated_cost_micros` / `actual_cost_micros` | Populated by the cost governor. The gap between the two is the audit evidence that the estimator is calibrated. |
| `policy_digest` | Populated by the regulatory-profile engine: which obligations were in force for this request. |

Every new column is nullable and non-PII by construction, so invariant I5 holds and the append-only triggers are untouched. `ADD COLUMN` with a constant default is metadata-only on PG 11+, so the migration is O(1) regardless of history size: no rewrite, no maintenance window.

### 4a. The version lives on the row, not in a cutover table

The plan called for recording a per-tenant cutover `seq` in the existing mutable `ai_audit_checkpoints` table. Implementation found a strictly better home, and the difference is worth stating because it changes the failure modes:

- **No cutover race.** A per-tenant marker has a window where a tenant's first v2 row lands before its marker does, and every row in that window verifies under the wrong field set. A column on the row cannot be out of step with the row.
- **The all-tenants sweep stays one query.** A marker table means a second read and a per-tenant join in the fold; the column rides along in the SELECT that was already happening.
- **Exports become self-describing.** `fields_version` is in the export record, so an external re-walk of a file spanning the cutover picks the right field set per line without knowing when the deploy happened. That property is what off-site replication later depends on.
- **Tamper evidence improves.** The v2 array leads with its own version marker, so flipping a persisted `fields_version` breaks the checksum rather than silently re-interpreting the row under a field set nobody wrote it with. A cutover table cannot offer that, because the version is not covered by the row's own hash.

Rows written before the migration read `NULL` and are v1 by definition. An unrecognized value is also treated as v1 rather than trusted, so a tampered version fails the checksum instead of finding a lenient path.

### 4b. Table-driven from the first bump, not the third

`CANONICAL_FIELD_SETS` is a `Record<AiAuditFieldsVersion, (row, seq) => readonly unknown[]>`, and `verify`, `export` and the writer all read the same record.

A hand-written `if (version === 1)` branch is a maintenance bomb that grows a new arm per schema change and eventually gets one of them subtly wrong in a way no test notices. With the record, a v3 is one entry plus one constant, a version with no field set is a compile error, and the v2 entry is literally `[2, ...v1(row, seq), ...newTail]`, so appending rather than interleaving is visible in the source instead of being a convention someone has to remember.

## 5. Model version: a report, never a pin

`StreamFragment` gained an optional `modelVersion`, populated by the wire parsers from what the vendor actually said (`message_start.message.model` on Anthropic, `model` on every OpenAI-compatible chunk). The parser learns it once and stamps it on the fragments it was already yielding, so the fragment **count** is unchanged and with it the output bound, the SSE ids, and every existing test of both.

The stream spine reads it off the RAW fragment, before the output gate, so a host redactor that rewrites or drops a fragment cannot erase the record of which model answered.

This is a report and not a pin, and the distinction is the honesty bound. For a remote API there is no artifact to verify and no hash to check; the library records what came back over the wire. A provider that reports nothing leaves the column null rather than having something invented for it.

## 6. Blast radius

AI package only. One `backoffice` stub migration (`0004_add_ai_audit_v2_columns`), which is metadata-only. No core change, no api-extractor regeneration, no `exports` or `typesVersions` change, no new `AIErrorCode`, no new guard registry entry.

The `intent` and `replayed` outcomes are new values in the row's `outcome` union. The column is a plain `text` with no CHECK, so this needs no DDL. The tool sink previously collapsed `intent` onto `aborted` with a marker reason, because the shared row carried only three values; now that `intent` is first-class it maps to itself, and a reader no longer has to know that one particular `aborted` row with one particular reason means something else entirely.

## 7. Tests

| Slot | What it proves |
|---|---|
| `@guarantees/security/unit/security_ai_audit_intent_before_egress.spec.ts` | **Flagship.** With the audit sink down the provider is never dialed. Plus the intent/settled ordering and content, the orphan-intent signal, the replayed row, and that a pre-egress refusal writes one row rather than an orphaned pair. |
| `@guarantees/behavior/unit/behavior_ai_audit_field_versions.spec.ts` | A chain spanning the cutover verifies clean; a v1 row under the v2 field set would fail (which is *why* the version is stored); v2 is v1 plus a tail, never a reordering; a flipped version breaks the checksum; an absent cost hashes as null, never zero. |
| `@guarantees/behavior/unit/behavior_ai_audit_fail_closed.spec.ts` | Embed and retrieve refuse before their egress when the audit is down, and a settled-write failure still never masks the real error. |
| `@integration/fault_injection/chat_audit_db_down_no_egress.spec.ts` | **Required chaos spec.** Against real Postgres and the real writer: no intent, no provider call; a healthy path lands a chained v2 pair that verifies; and a settled write that dies leaves an orphan intent with the chain still intact. |
| `@architecture/contracts/contracts_testkit_ddl_matches_stub.spec.ts` | Extended to parse the alter stub too, so a new column that the integration helper does not mirror is a red build. |

## 8. Honesty bound

- **An intent row proves the request was admitted, not that the provider was reached.** The window between the intent write and the socket opening is real and unclosable; nothing short of a distributed transaction with the vendor would close it, and there is no such thing.
- **The settled row is best-effort**, so a crash-after-success leaves an orphan intent that looks identical to a crash-mid-effect. Distinguishing them is the operator's reconciliation job, and the runbook says so rather than pretending the library can tell.
- **`model_version` is what the provider said**, recorded and never verified. A vendor that reports a stale or wrong identifier is recorded faithfully and wrongly.
- **`latency_ms` measures the call, not the queue in front of it.** It starts when the provider is dialed, so it does not include the gate chain, and it is not a substitute for tracing.
- **The append-only guarantee is still a database trigger**, which a superuser can drop. The chain makes tampering detectable after the fact; getting the evidence off the box is a separate concern, and it is the last wave in this bundle rather than something this one claims.
