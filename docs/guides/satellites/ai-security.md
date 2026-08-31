---
title: AI security & threat model
description: The AI satellite's consolidated threat model — 28 vectors mapped to their mitigation, the fourteen structural invariants, the fail-closed postures, the honest residual limits, and a production hardening checklist.
---

# AI security & threat model

This page is the consolidated threat model for `@adonisjs-lasagna/ai`. The
[AI satellite guide](/guides/satellites/ai) is the how-to (config, routes,
features); this page is the security posture behind it: the 28 threat vectors an
AI feature adds to a multi-tenant SaaS, how the satellite closes each one, the
fourteen invariants that make the guarantees structural, the postures you opt into,
and the residual risks stated plainly.

The organising idea is that **isolation is structural, not detected**. The
satellite does not try to spot a prompt-injection payload or scan a response for
another tenant's data. It makes cross-tenant leakage impossible by construction:
the model's context is tenant-pure (invariant **I4**), so a successful injection
has nothing foreign to retrieve, and every store is physically tenant-scoped
(**I1**). The mitigations below reinforce that boundary; they are not a filter in
front of a shared pool.

## The threat model: 28 vectors

Every vector below maps to a red-first covering spec in the test suite. The
mapping is pinned by an anti-drift matrix
([ai_threat_vector_coverage_matrix.spec.ts](https://github.com/Arcoders/Adonisjs-lasagna-saas-tenancy/blob/master/packages/ai/tests/@architecture/docs/ai_threat_vector_coverage_matrix.spec.ts)),
so renaming or deleting a covering spec without updating the matrix is a hard CI
failure. The "Proof" link is the spec that exploits the vector and asserts the
mitigation holds.

| # | Vector | How the satellite closes it | Invariant | Proof |
|---|---|---|---|---|
| 1 | Memory injection / persistent contamination | Per-(tenant, user) session HMAC; memory replayed as `user`/`assistant` data, never a system directive; turn and char caps; enc_v2 at rest | I2 | [session isolation](https://github.com/Arcoders/Adonisjs-lasagna-saas-tenancy/blob/master/packages/ai/tests/@guarantees/security/unit/security_memory_session_isolation.spec.ts) |
| 2 | Prompt-size denial of service | Plan-aware rate limiter (fail-closed) + cost reservation cap; `maxPromptChars` / `maxTokens` / `maxTurns` input bounds | — | [preflight statuses](https://github.com/Arcoders/Adonisjs-lasagna-saas-tenancy/blob/master/packages/ai/tests/@guarantees/behavior/unit/behavior_chat_controller_preflight_statuses.spec.ts) |
| 3 | Embedding injection / index poisoning | Ingestion gated by `authorizeIngestion`; provenance (source, actor) per row; rollback-by-source; per-tenant isolation bounds the blast radius | I1 | [vector store](https://github.com/Arcoders/Adonisjs-lasagna-saas-tenancy/blob/master/packages/ai/tests/@guarantees/security/unit/security_vector_store.spec.ts) |
| 4 | BYOK key exploitation | Per-tenant **and** per-key rate limit; cost governor caps spend; audit records the key fingerprint, never the key; rotation via `tenant:secrets:reencrypt` | I6 | [per-key rate limit](https://github.com/Arcoders/Adonisjs-lasagna-saas-tenancy/blob/master/packages/ai/tests/@guarantees/security/unit/security_rate_limit_byok_per_key.spec.ts) |
| 5 | Token / response replay | Response cache namespaced by tenant + user + session + short TTL; idempotency scope is an HMAC, so no component appears in a cache key | I3 | [idempotency scope](https://github.com/Arcoders/Adonisjs-lasagna-saas-tenancy/blob/master/packages/ai/tests/@guarantees/security/unit/security_idempotency_key_hmac_scoped.spec.ts) |
| 6 | Audit tampering | DB triggers reject `UPDATE`/`DELETE`/`TRUNCATE` for every role + a per-tenant `seq`+`checksum` hash chain + optional external WORM/SIEM anchoring | I5 | [chain checksum](https://github.com/Arcoders/Adonisjs-lasagna-saas-tenancy/blob/master/packages/ai/tests/@guarantees/security/unit/security_ai_audit_chain_checksum.spec.ts) |
| 7 | Cross-provider context poisoning | Context built per (tenant, user, session), never shared across providers; audit records which provider saw which data; per-tenant residency allow-list | I4 | [residency gate](https://github.com/Arcoders/Adonisjs-lasagna-saas-tenancy/blob/master/packages/ai/tests/@guarantees/security/unit/security_residency_gate.spec.ts) |
| 8 | Streaming exfiltration | Bounded output + per-chunk validation, abort via `AbortSignal`, plus an optional host `redactOutput` DLP seam (defense-in-depth); by I4 nothing cross-tenant is in context, so this guards prompt-leak and bounds, not isolation | I4, I8 | [output bound](https://github.com/Arcoders/Adonisjs-lasagna-saas-tenancy/blob/master/packages/ai/tests/@architecture/boundaries/ai_invariant_8_output_bound.spec.ts) |
| 9 | Hallucination "exfiltration" | Grounding in retrieved sources; a quality control, not isolation. Cross-tenant leakage is 0 by construction (see [Honest limits](#honest-limits)) | — | [RAG context integrity](https://github.com/Arcoders/Adonisjs-lasagna-saas-tenancy/blob/master/packages/ai/tests/@guarantees/security/unit/security_chat_rag_context_integrity.spec.ts) |
| 10 | Indirect prompt injection via RAG content | Retrieved content is untrusted **data, not instructions** (role + fenced delimiter); harmless because foreign data is never in context (I4) | I4 | [RAG context integrity](https://github.com/Arcoders/Adonisjs-lasagna-saas-tenancy/blob/master/packages/ai/tests/@guarantees/security/unit/security_chat_rag_context_integrity.spec.ts) |
| 11 | SSRF via AI-initiated fetch or BYOK endpoint | Every AI-initiated URL and the provider endpoint pass the kernel's `safeFetch`, which pins the validated IP for the connection (no DNS rebind) and refuses redirects (no 302 bypass), and blocks loopback / RFC-1918 / CGN / metadata / IPv6 transition. A URL that came off a **request** — the ingestion document fetch — is always judged this way and can never be exempted. An operator may declare their own model endpoint in `config.ai.selfHosted.origins`, which **inverts** the address rule for that origin rather than dropping it: still resolved once and pinned, still no redirects, and now *required* to be loopback or RFC-1918/ULA, so a declared origin that resolves public, link-local or metadata is refused. See [Running a model you host yourself](/guides/satellites/ai#running-a-model-you-host-yourself) | — | [ingestion SSRF](https://github.com/Arcoders/Adonisjs-lasagna-saas-tenancy/blob/master/packages/ai/tests/@guarantees/behavior/unit/behavior_embedding_ingestion.spec.ts), [declared origins](https://github.com/Arcoders/Adonisjs-lasagna-saas-tenancy/blob/master/packages/core/tests/@guarantees/security/unit/security_self_hosted_origin_reachable.spec.ts) |
| 12 | Tool / agent confused-deputy | Tools run inside `tenancy.run()` behind a default-deny registry and a per-tool `authorizeTool` hook; the executor re-asserts the ambient tenancy scope *before* binding, so a call arriving under another tenant's scope is refused rather than served; arguments are whitelist-reconstructed, results are fenced `tool`-role data, and every call is audited `op: 'tool'`. Action (mutating) tools stay off behind a kill-switch and, once on, run only after a human confirms a signed challenge | I7 | [tool gate](https://github.com/Arcoders/Adonisjs-lasagna-saas-tenancy/blob/master/packages/ai/tests/@guarantees/behavior/unit/behavior_tool_gate.spec.ts) |
| 13 | Cost amplification / denial-of-wallet | Reserve/settle across the whole run + a per-request token cap + an operator-global ceiling so one tenant cannot bankrupt a shared managed account | I3 | [budget posture](https://github.com/Arcoders/Adonisjs-lasagna-saas-tenancy/blob/master/packages/ai/tests/@guarantees/behavior/unit/behavior_ai_budget_posture.spec.ts) |
| 14 | Audit log as a sensitive-data store | Audit stores only non-PII metadata (counts, ids, model, one-way hashes); GDPR erasure never has to chase content into the immutable log | I5, G1 | [non-PII row](https://github.com/Arcoders/Adonisjs-lasagna-saas-tenancy/blob/master/packages/ai/tests/@guarantees/security/unit/security_ai_audit_persisted_row_non_pii.spec.ts) |
| 15 | PII to provider / training | Residency allow-list (`local-only`); a `check-ai-no-prompt-logging-for-training` guard keeps prompts/responses/documents/memory out of application logs | — | [residency gate](https://github.com/Arcoders/Adonisjs-lasagna-saas-tenancy/blob/master/packages/ai/tests/@guarantees/security/unit/security_residency_gate.spec.ts) |
| 16 | Embedding sensitivity / inversion | An embedding inverts to its source text, so it is treated as sensitive content: per-tenant physical isolation (I1) + purge deletes embeddings and memory. The vector column itself stays plaintext and approximately invertible; encrypting it would lose ANN search, so placement is the control | I1 | [two-tenant no leak](https://github.com/Arcoders/Adonisjs-lasagna-saas-tenancy/blob/master/packages/ai/tests/@guarantees/isolation/integration/isolation_vector_store_two_tenant_no_leak.spec.ts) |
| 17 | Cross-tenant existence disclosure / side channel | Uniform error responses, no "tenant X not found"; `timingSafeEqual` on the security-sensitive comparisons | — | [uniform error](https://github.com/Arcoders/Adonisjs-lasagna-saas-tenancy/blob/master/packages/ai/tests/@guarantees/security/unit/security_ai_uniform_error_no_existence_disclosure.spec.ts) |
| 18 | Vector-store resource exhaustion | A per-plan `embeddingCount` quota enforced atomically (advisory-locked count + insert) before the write; per-tenant limits | I1 | [reserve fail-closed](https://github.com/Arcoders/Adonisjs-lasagna-saas-tenancy/blob/master/packages/ai/tests/@guarantees/security/unit/security_embedding_reserve_failclosed.spec.ts) |
| 19 | Spend burned into a dead or stalled provider | A satellite-owned circuit keyed on the CREDENTIAL (not the tenant, so a shared operator key trips fast and a BYOK key stays isolated) observes real egress outcomes and refuses 503 `provider_circuit_open` with a `Retry-After` once the error or slow-call rate crosses its window. Core's breaker probes the tenant's Postgres and cannot see a provider at all. Re-routing to a second provider is off by default and, when on, re-enters the whole gate chain rather than reusing the first provider's verdict | I9 | [no fallback](https://github.com/Arcoders/Adonisjs-lasagna-saas-tenancy/blob/master/packages/ai/tests/@guarantees/security/unit/security_provider_circuit_no_fallback.spec.ts) |
| 20 | Misrouted connection reaching another tenant's embeddings | The ContextSeal and the placement lookup both live in the application layer, which is the layer a leaked pooled connection or a wrong `search_path` lives in: from inside the process nothing looks inconsistent. So every embedding row carries a `tenant_binding`, a CHECK constraint pins each physical table to one tenant, and every statement names the tenant it believes it is acting for. A misrouted read matches nothing, a misrouted write is refused by Postgres, and a misrouted erasure destroys nothing. Not a defense against a compromised tenant credential | I1 | [binding misroute](https://github.com/Arcoders/Adonisjs-lasagna-saas-tenancy/blob/master/packages/ai/tests/@guarantees/security/unit/security_embedding_binding_misroute.spec.ts) |
| 21 | Queued ingestion as a data store and an SSRF bypass | Moving a `sourceUrl` ingest onto the tenant's queue puts a second copy of the work somewhere with its own retention, and it splits the SSRF pin from the connection it protects. Both are closed by the payload: it carries a closed set of fields with no document text (the document is re-fetched in the job, so Redis never holds one) and no resolved address (so the pin is evaluated when the worker dials, never inherited from submit, which is what a DNS-rebinding flip between the two would need). Reservations are placed before the 202 and settled by the job; residency and the regulatory policy are re-run inside it, because a tenant's posture can change while a job waits | I1 | [payload has no document text](https://github.com/Arcoders/Adonisjs-lasagna-saas-tenancy/blob/master/packages/ai/tests/@guarantees/security/unit/security_ingestion_payload_no_document_text.spec.ts) |
| 22 | Audit evidence dies with the box that holds it | The chain is hash-linked and the DB triggers refuse UPDATE/DELETE/TRUNCATE for every role, but a superuser can DROP the triggers, the table, or the machine, and detection whose only copy is on the dropped box is not evidence. `tenant:ai:audit:replicate` streams each tenant's unconfirmed rows in chain order to a host-owned sink and advances a receipted high-water mark ONLY on a confirmed batch, so a report can state that every row up to seq N exists off-box under receipt R. The bytes are byte-identical to `tenant:ai:audit:export`, so the off-site copy re-verifies under the same chain walk; a failed or hung sink never advances the mark and trips `guard.ai_audit_replication_failed`; and `ai_audit_replication_lag_seq` plus the `ai_audit` doctor check keep the lag visible. Moves the evidence, never prevents the tamper | I5 | [checkpoint never advances unconfirmed](https://github.com/Arcoders/Adonisjs-lasagna-saas-tenancy/blob/master/packages/ai/tests/@guarantees/security/unit/security_audit_replication_failclosed.spec.ts) |
| 23 | Adversarial instruction printed inside an image | A picture is `parts` data on a `user` message and never a system directive, so the I4 rule that makes retrieved text harmless covers pixels on the same terms. Vision is default-deny and three declarations have to agree — the host names which models may be sent a picture, the provider must declare the capability, and the adapter must serialize parts — because a text model handed a picture does not error, it answers off the words around it, and an invented answer is worse than a refusal. The leading bytes decide the media type, size, count and dimension bounds run before the call, and a structured answer is rebuilt from its schema (I13), so an instruction the model read cannot change the shape of what ships | I4, I13 | [vision admission](https://github.com/Arcoders/Adonisjs-lasagna-saas-tenancy/blob/master/packages/ai/tests/@guarantees/security/unit/security_vision_admission.spec.ts), [bytes, not names](https://github.com/Arcoders/Adonisjs-lasagna-saas-tenancy/blob/master/packages/ai/tests/@guarantees/security/unit/security_image_admission.spec.ts) |
| 24 | An extraction body no detector ever reads | The output DLP detectors inspect the chat stream; on `/ai/extract` they are off unless the host sets `extract.inspectBody`, and that default is a considered posture rather than an omission — masking the tax id a tenant declared in its own schema costs a call and returns nothing usable. What always runs is the mandatory I8 byte bound and the host `redactOutput` seam. The posture is published as the `extraction.body.dlp` capability so a regulatory profile can require the opposite instead of discovering the default, and the audit row is the other half of the trade: it records which declared fields were answered and structurally cannot record what they said | I8, I5 | [posture is published](https://github.com/Arcoders/Adonisjs-lasagna-saas-tenancy/blob/master/packages/ai/tests/@guarantees/behavior/unit/behavior_extraction_dlp_posture_capability.spec.ts) |
| 25 | Re-routing after a provider fails, as a residency leak | An open circuit is exactly the moment a request wants to move, and moving it can mean another company in another country under a verdict the first provider's gate produced. Re-routing is off by default. Turned on, it is a per-tenant consent read where only an explicit yes is a yes: a resolver that throws, hangs or answers anything else means "do not move this tenant's data", and that answer serves the request where it was always going rather than refusing it. The alternative provider re-enters the WHOLE gate chain — residency, provider and model allow-lists, regulatory policy — instead of inheriting the first one's verdict. `ai_provider_circuit_events_total{event="rerouted"}` counts every move, and the `ai_provider_circuit` doctor check reports when re-routing is widening where prompts may go | I4, I9 | [re-routed, re-gated](https://github.com/Arcoders/Adonisjs-lasagna-saas-tenancy/blob/master/packages/ai/tests/@guarantees/security/unit/security_provider_circuit_reroute_regated.spec.ts) |
| 26 | The reference resolver as an amplifier pointed at the host | `x-ref` is the one seam in this package that points from a model's output straight at the host's own database, so a document carrying a thousand line items is a thousand lookups somebody else pays for. Three bounds shipped with the seam rather than after an incident: a per-answer budget that refuses an over-budget answer instead of resolving a prefix and reporting "everything resolved" about an answer nobody fully checked; bounded concurrency (`mapWithConcurrency`, never `Promise.all`), because the side holding the whole list is the side deciding how hard to hit the host's pool; and ONE total deadline, raced, since per-lookup deadlines multiply by the budget into a worst case nobody chose. All three failures are fail-closed and told apart (`over_budget`, `unresolved`, `unavailable`) because the operator's move differs, and each carries a path and a kind, never a value | I13 | [reference gate](https://github.com/Arcoders/Adonisjs-lasagna-saas-tenancy/blob/master/packages/ai/tests/@guarantees/behavior/unit/behavior_reference_gate.spec.ts) |
| 27 | An anonymous write into somebody else's open session | The companion handoff is the only route this package mounts that an unauthenticated caller can reach, and the pairing token travels inside a QR code, which is a URL, which is a log line. So the session hands out TWO capabilities that never collapse into each other: a single-use WRITE token for the phone, claimed by one atomic `DEL` whose removed count exactly one caller can observe and dead in minutes, and a READ handle `<sessionId>.<mac>` for the desktop with both halves demanded, so a bare session id is never a capability. Order is the rest of it — the rate limit runs BEFORE the token is judged, so the token-invalid guard is not an alarm an anonymous caller can hold down permanently, and the burn runs before the host's `authorizeHandoff`, so a caller who presented no valid capability never gets a lookup pointed at the deployment's database. The payload is bounded and its media type is decided by its leading bytes, the token guard is `count-only` so an avalanche on the one open endpoint cannot exhaust the shared `high` dispatch budget and blind the other guards, and retention is Redis TTL, with `tenant:ai:purge` erasing all three key families | I5 | [two capabilities](https://github.com/Arcoders/Adonisjs-lasagna-saas-tenancy/blob/master/packages/ai/tests/@guarantees/security/unit/security_companion_capabilities_are_separate.spec.ts), [bounded handoff](https://github.com/Arcoders/Adonisjs-lasagna-saas-tenancy/blob/master/packages/ai/tests/@guarantees/security/unit/security_companion_handoff_is_bounded.spec.ts) |
| 28 | Poisoning the answer a colleague's near-identical question receives | The semantic cache's similarity tier is the only place this package answers a question with a reply written for a DIFFERENT one, so a user who can guess how a colleague words a common question can ask something near it, shape the answer with the rest of their prompt, and have that answer served to them. Nothing is malformed and no gate is bypassed, which is why the mitigation is a set of bounds rather than a filter. The tier does not exist unless the host names a `maxDistance`, and there is no default; that ceiling is refused at or above 1, where two vectors are orthogonal and the first question asked would become the answer to all the rest; only requests already PROVEN principal-invariant take part, so no session, no tool loop and no retrieval ask is ever shared; the embedding model and everything the client decided that is not the text are FILTERED rather than scored, so a near hit is near within one coordinate system and one chat model; an ask past 2000 characters is refused rather than truncated, because comparing two long asks by their opening paragraphs is the same attack with no effort; the ring is per tenant, bounded, and re-asking replaces rather than accumulates, so a repeated question cannot crowd the genuine ones out; every entry dies with the epoch on any purge and within `AI_MAX_RESIDUAL_TTL_MS` regardless; and each near hit is audited as `near_replay` and counted as `ai_semantic_cache_total{outcome="near_hit"}`, which is the series that tells an operator their ceiling is too wide before a customer does | I5 | [bounded on every axis](https://github.com/Arcoders/Adonisjs-lasagna-saas-tenancy/blob/master/packages/ai/tests/@guarantees/security/unit/security_semantic_similarity_is_bounded.spec.ts), [degrades to a miss](https://github.com/Arcoders/Adonisjs-lasagna-saas-tenancy/blob/master/packages/ai/tests/@guarantees/resilience/unit/resilience_semantic_index_degrades_to_no_hit.spec.ts) |

Vectors 9, 17, 23, 24 and 26 carry no chaos/fault spec by design, each for a
stated reason.
Hallucination (#9) is a quality property, not an isolation fault. A uniform 403 (#17)
is a deterministic property asserted by its red spec rather than a fault to inject.
An instruction printed in an image (#23) and an un-inspected extraction body (#24) are
properties of content, and no dependency can be taken down that would change either
verdict. The reference resolver (#26) does have a fault worth injecting, a host
resolver that hangs or throws, but it is the deployment's own function rather than an
external service, so it is injected inside the red spec, which is the only place the
raced total deadline is observable. Every reason is recorded in the coverage matrix, so
each gap is auditable rather than silent.

## The fourteen invariants

The vectors above lean on fourteen invariants. An invariant is a property the
satellite holds structurally, and where one can be pinned by a source scan, a
`check-ai-invariant-*` guard fails the build if a change breaks it.

| # | Invariant | What it guarantees | Pinned by |
|---|---|---|---|
| **I1** | Vector indices are physically tenant-scoped, and the database enforces it | The store never hardcodes a location; it asks the active isolation driver `tableLocation(tenant)` where the tenant's embeddings live. Logical (`rowscope-pg`) placement is refused for inversion-sensitive data. Because that lookup and the ContextSeal both live in the layer a misrouted connection lives in, every row also carries a `tenant_binding` under a CHECK constraint and every statement names the tenant it is acting for, so a connection pointed at the wrong placement reads nothing, writes nothing and erases nothing | [`check-ai-invariant-1`](https://github.com/Arcoders/Adonisjs-lasagna-saas-tenancy/blob/master/scripts/check-ai-invariant-1.mjs) |
| **I2** | Conversation memory is encrypted at rest, tenant-bound, TTL-bounded | enc_v2 with its own secret class; sessions are HMAC-bound to (tenant, principal) and replayed as data, never a system directive | [`check-ai-invariant-2`](https://github.com/Arcoders/Adonisjs-lasagna-saas-tenancy/blob/master/scripts/check-ai-invariant-2.mjs) |
| **I3** | The cost governor is fail-closed | No provider call proceeds without an atomic reservation; actuals settle per chunk; over-budget is a hard stop with no estimate-only bypass | Runtime reserve/settle (no source-scan guard) |
| **I4** | The model's context is tenant-pure | The system prompt carries no other tenant's data; RAG retrieval is tenant-scoped. Prompt injection is harmless by isolation, not "detected". The satellite never authors a system-role message, and a standing instruction a host supplies (`config.ai.extract.prompt`) is static data, never something computed per request: a preamble that took the request would be the same leak with the authorship moved | [`check-ai-invariant-4`](https://github.com/Arcoders/Adonisjs-lasagna-saas-tenancy/blob/master/scripts/check-ai-invariant-4.mjs) |
| **I5** | Every op is append-only audited with attribution | Immutability at the DB level (`BEFORE UPDATE`/`DELETE`/`TRUNCATE` triggers) + a per-tenant `seq`+`checksum` chain; non-PII metadata only | [`check-ai-invariant-5`](https://github.com/Arcoders/Adonisjs-lasagna-saas-tenancy/blob/master/scripts/check-ai-invariant-5.mjs) |
| **I6** | Provider credentials are per-tenant, encrypted, never logged | BYOK keys live encrypted; the key never appears in a prompt, error, metric or span; rotation reuses `tenant:secrets:reencrypt` | Secret-crypto discipline (no AI-specific guard) |
| **I7** | Tool / function calling is tenant-scoped and least-privilege | A tool runs inside the active `tenancy.run()` scope behind a default-deny registry, with the ambient scope re-asserted before the bind and a per-tool authorization hook that denies unless the host wires it. Mutating tools are refused until explicitly enabled, and even then run only after a human confirms a signed challenge bound to the tenant, user, tool and arguments | [`check-ai-invariant-7`](https://github.com/Arcoders/Adonisjs-lasagna-saas-tenancy/blob/master/scripts/check-ai-invariant-7.mjs) |
| **I8** | Output is bounded and the system prompt never leaks | Every streamed response path applies an output bound; the system prompt is never disclosed in an error or log | [`check-ai-invariant-8`](https://github.com/Arcoders/Adonisjs-lasagna-saas-tenancy/blob/master/scripts/check-ai-invariant-8.mjs) |
| **I9** | Every LLM and embedding egress is admitted by the provider-health circuit and reports exactly one outcome | The gate runs before the quota reservation, so a call we already know will fail costs nothing. One observation per LOGICAL call, never per retry or per tool-loop round, so the breaker trips on provider health rather than on our own retry policy. The credential fingerprint never reaches a log, a metric or a span | [`check-ai-invariant-9`](https://github.com/Arcoders/Adonisjs-lasagna-saas-tenancy/blob/master/scripts/check-ai-invariant-9.mjs) |
| **I10** | No priced egress happens without a resolved price | The same closed egress set I9 pins runs the cost gate BEFORE it reserves anything, and `cost_gate.ts` is the only module that resolves or applies a price. An unpriced call is a fail-closed 402, never a free pass | [`check-ai-invariant-10`](https://github.com/Arcoders/Adonisjs-lasagna-saas-tenancy/blob/master/scripts/check-ai-invariant-10.mjs) |
| **I11** | Telemetry is content-free | Span names, span attribute keys and metric names are drawn from closed vocabularies declared in this package. No prompt, completion, retrieved document or tool argument reaches a span, a metric or a Prometheus label, and adding a key means editing the guard | [`check-ai-invariant-11`](https://github.com/Arcoders/Adonisjs-lasagna-saas-tenancy/blob/master/scripts/check-ai-invariant-11.mjs) |
| **I12** | A capability advertised as `enforce` is actually enforced | Every enforced capability in the regulatory manifest is decided by the module its descriptor names, and that module is reached from the single guard emission site. The failure this prevents is an operator reading a compliance report, seeing a control listed, and believing traffic is refused when nothing is checking | [`check-ai-invariant-12`](https://github.com/Arcoders/Adonisjs-lasagna-saas-tenancy/blob/master/scripts/check-ai-invariant-12.mjs) |
| **I13** | Every structured answer is validated against its schema before it leaves the gateway | An answer with a shape is bounded before it is parsed, rebuilt from the schema rather than spread, and checked by the shipped subset checker or the host's own `parseOutput`. A field marked `x-exact` must arrive as a string, and that check is the one a host validator cannot supersede: `JSON.parse` rounds a number before any validator sees it. An answer that never validates is a typed refusal, never a half-built object | [`check-ai-invariant-13`](https://github.com/Arcoders/Adonisjs-lasagna-saas-tenancy/blob/master/scripts/check-ai-invariant-13.mjs) |
| **I14** | `content` is always the textual projection of `parts` | A message carries text and, optionally, the full ordered content. One constructor mints a message with parts and derives its text, so the eight bounds that measure `content.length` stay correct when an image is in the request | [`check-ai-invariant-14`](https://github.com/Arcoders/Adonisjs-lasagna-saas-tenancy/blob/master/scripts/check-ai-invariant-14.mjs) |

## OWASP LLM Top 10 (2025) coverage

The 28 vectors above are Lasagna's own taxonomy. This table crosswalks them to the
industry-standard [OWASP Top 10 for LLM Applications (2025)](https://genai.owasp.org/),
so a security review can map its checklist onto what the satellite enforces. The
posture is stated honestly per row: some categories are closed by construction, and a
couple carry documented residuals in [Honest limits](#honest-limits).

| OWASP (2025) | Vectors | Invariant(s) | How the satellite addresses it |
|---|---|---|---|
| **LLM01** Prompt Injection | #1, #10, #23 | I4, I2 | Retrieved and memory content is fenced `user`-role data, never a system directive; injection is harmless by isolation, not "detected". An instruction printed inside an image is the same class and gets the same answer: a picture rides as `parts` on a `user` message, nothing reads the pixels, and the control is that obeying it can only produce content. |
| **LLM02** Sensitive Information Disclosure | #14, #15, #17, #24, #25, #27, #28 | I5, I6 | Non-PII hash-chained audit; a `residency` egress allow-list plus a no-prompt-logging guard; uniform errors; the optional `redactOutput` output DLP seam. Re-routing off an open circuit never inherits the first provider's verdict, so an availability decision cannot quietly become an egress one; the extraction body's DLP posture is published as a capability rather than assumed; and a companion session is two separate capabilities, so a session id read off a log line is not a read handle to somebody's scan; and the one feature that deliberately hands one caller another's answer is off by default, refuses every request whose answer could depend on who asked, and records each disclosure under its own audit outcome. |
| **LLM03** Supply Chain | provider trust | I6 | No model artifacts are loaded (providers are remote APIs); per-tenant encrypted BYOK keys; SSRF-pinned egress. Provider-SDK trust is a stated residual. |
| **LLM04** Data & Model Poisoning | #3, #28 | I1, I5 | Ingestion is authorized with per-row provenance (source, actor) and rollback-by-source; physical tenant isolation bounds the blast radius. The shared answer cache is the second surface where one user's content can reach another's answer, and it is bounded rather than filtered: the similarity tier does not exist without a host-named distance ceiling, that ceiling is refused at or above orthogonality, only requests proven principal-invariant take part, a long ask is refused rather than compared by its opening, and every near hit is audited `near_replay` and counted separately so the ceiling's effect is visible before a customer finds it. |
| **LLM05** Improper Output Handling | #8, #24 | I8 | A mandatory per-fragment output bound on every response path, plus the optional host `redactOutput` DLP seam (below). The detector stage is the one part that is opt-in for an extraction body, and which way a deployment set it is readable from its capability manifest. |
| **LLM06** Excessive Agency | #12 | I7 | Least agency by default: the registry is default-deny, `authorizeTool` denies unless wired, and every call is scoped, argument-validated and audited. Agency is bounded by construction — mutating (`action`) tools run only after a human confirms a signed challenge, behind a kill-switch that is off by default, so a write is never the model's decision alone; and the loop is capped in rounds, calls per round, calls per request, per-tool timeout, and concurrent loops per tenant. Confirmation stops autonomy, not the injection itself: the mitigation is agency, not persuasion. See [AI tools](/guides/satellites/ai-tools). |
| **LLM07** System Prompt Leakage | #8 | I4, I8 | The system prompt carries no secret, key, or tenant data (authorization lives in code, not the prompt); output handling never discloses it. |
| **LLM08** Vector & Embedding Weaknesses | #3, #16, #18, #20 | I1 | Physically tenant-scoped vectors via `tableLocation` + ContextSeal + `guard.ai_scope_mismatch`; a per-row tenant binding under a CHECK constraint so a misrouted connection fails at the database rather than in the layer the misroute lives in; `rowscope-pg` refused; a per-plan `embeddingCount` quota. |
| **LLM09** Misinformation | #9 | — | Cross-tenant leakage is 0 by construction (I4); the residual is model hallucination, a quality risk, not isolation. Documented as an honest limit. |
| **LLM10** Unbounded Consumption | #2, #13, #26, #27 | I3 | Fail-closed `aiTokens` reserve/settle, an operator ceiling, a per-key request rate limit, and prompt/context bounds. Two seams consume something other than tokens and carry their own bounds: reference resolution spends the host's database (a per-answer budget, bounded concurrency, one raced total deadline), and the companion handoff spends an unauthenticated endpoint (a rate limit ahead of the token check, a bounded payload, and a per-user cap on concurrent streams). |

### LLM05: improper output handling

Every streamed response passes a three-stage output gate at a single choke point:

```
bound -> window( built-in detectors -> host redactOutput ) -> bound
```

The mandatory per-fragment byte bound (I8) applies **first and last**, so no single
fragment can exceed the cap even if an inspector expands one. Everything between the
two bounds is policy, and none of it is the isolation control: I4 (a tenant-pure
context) is what makes cross-tenant leakage impossible, not a pattern over the
output.

**The sliding window.** The gate used to inspect each fragment alone, which meant a
pattern split across two fragments was invisible to *any* inspector. The window
carries up to `config.ai.outputDlp.overlapChars` characters of already-emitted text
in front of each new fragment, so a match that straddles the seam is visible. The
retained tail lives in process memory for the life of one stream and is never
persisted, logged, or attached to a span. If an inspector rewrites that overlap it
has rewritten bytes already on the wire, and the stream aborts with
`guard.ai_output_window_diverged` rather than deliver the leading half of a secret
followed by a mask of its trailing half.

**The built-in detectors** (`config.ai.outputDlp.detectors`, opt-in by naming) are
five patterns whose matches are decidable by a checksum or a structural parse:
`pan-luhn`, `iban-mod97`, `private-key-block`, `jwt`, `aws-access-key-id`. That
inclusion rule is the whole design, and it is what keeps names, addresses, dates of
birth and PHI **out**: none of those is decidable, so a pattern for them would have a
false-positive rate that depends on the corpus rather than on the pattern. They stay
the host's through `redactOutput`, where a host can measure them against its own
data. `onMatch` is `'block'` by default; `'observe'` is the rollout mode that counts
without enforcing.

**The host hook.** `config.ai.redactOutput` remains the seam for anything the
built-ins do not decide. It composes inside the same window, so it now sees across
the fragment seam too, and its `chunk` is `overlap + fragment` rather than the bare
fragment. A redactor that throws or returns a non-string fails closed (the stream
aborts, no un-redacted bytes). Because the gate runs upstream of the recording tee,
whatever it emits is also what the idempotency cache and conversation memory store.

**Structured extraction is exempt, deliberately.** A streamed completion is prose the
model chose to write, so inspecting it costs nothing anyone asked for. A structured
extraction is different in kind: the tenant declared a schema naming the fields it
wants, and a fair number of those fields are exactly what the detectors match. Asking
a model for a tax id and then masking the tax id spends a call to return something
unusable, so it is a contradiction rather than a defense. The body ships whole.

What replaces the redaction is a durable record that cannot carry a value. The audit
note for an extraction is one entry per **declared** field, and the vocabulary comes
from the host's schema rather than from the model's answer, so an undeclared key the
model invented has nowhere to land. Each entry says whether the field was answered
and how sure something that measured it was; nothing measures confidence yet, so it
reads `null` rather than a fabricated score. There is no field a value could travel
in, and a spec fails the build if one is ever added. That matters because the audit
chain is append-only and replicated off-site: a value that leaks into it leaks into
the one store designed never to be edited.

The posture is a choice, so it is visible as one. `config.ai.extract.inspectBody`
turns inspection on for extraction bodies too, and the `extraction.body.dlp`
capability lets a regulatory profile **demand** either direction:

```ts
{ capability: 'extraction.body.dlp', params: { mode: 'inspected' } }
```

Like `audit.chain`, it is a deployment posture rather than a per-request fact, so a
profile that requires the mode this deployment does not run refuses every egress, not
only the extractions: a deployment whose posture the profile forbids is
non-compliant while it is up. Two profiles demanding opposite modes deny each other,
which is the honest outcome of asking for both.

See [Inspect model output](/guides/satellites/ai#inspect-model-output) for the how-to.

## Fail-closed postures and acknowledgements

Every security-relevant decision in the satellite fails closed: the route mount
refuses without a membership gate (**G4**), retrieval refuses without a document
ACL (**G2**), the audit write fails the request rather than succeeding silently
(I5), and a residency-denied egress is a 403 before any spend (#7/#15). None of
these degrade to a permissive default.

Where a fail-closed default would block a legitimate deployment, the satellite
offers an explicit acknowledgement instead of a silent opt-out. An
acknowledgement is a conscious, recorded decision: it names the risk you accept,
and it stays visible.

| Flag | Risk you accept |
|---|---|
| `acknowledgeNoMembershipGate` | Mount AI routes with no membership gate, so every authenticated caller can reach the tenant-scoped, cost-bearing endpoints. Only legitimate when membership is genuinely enforced elsewhere |
| `acknowledgeUnbudgetedAiTokens` | Run the endpoint unmetered (no per-plan `aiTokens` limit and no `operatorCeiling`), which is a denial-of-wallet exposure on a shared provider account |
| `acknowledgeUnscopedRetrieval` | Retrieval runs tenant-wide, so every user of a tenant retrieves that tenant's whole corpus. Tenant isolation still holds; the per-user document ACL is what you are waiving |

<Callout type="warning" title="An acknowledgement is visible, not silent">
Each acknowledgement logs a boot warning and keeps reporting through its doctor
check (`ai_membership_gate`, `ai_budget`, `ai_retrieval_gate`). The check never
stops flagging the posture, so an acknowledged risk stays on the operator's
dashboard rather than disappearing. Wire the real gate whenever you can; reach
for the acknowledgement only when the control genuinely lives elsewhere.
</Callout>

## Regulations are data, never library code

Adding a country, a norm, or next year's amendment is **configuration**. No company
should wait for a library release to comply with its own government, and no library
should hold an opinion about which regulator you answer to.

That works by splitting two things that used to live in one object and whose rates of
change differ by orders of magnitude:

- **Attestation** is what this pipeline can decide and evidence. It inspects live config
  and request facts, so it is genuinely code, and it is small, closed and stable. It
  changes with the **library**.
- **Citation** is which regulation, which article, which threshold, in force from when.
  It is pure data, open and unbounded. It changes with the **world**.

So the library publishes a versioned **capability manifest** (a closed vocabulary of
what the pipeline actually decides), and you supply **regulatory profiles** as
effective-dated data. `node ace tenant:ai:compliance:capabilities` prints the whole
vocabulary with the parameters each id accepts, so authoring a profile never means
reading source.

```ts
compliance: {
  profiles: [
    {
      id: 'eu-privacy',
      manifestVersion: 1,
      obligations: [
        {
          id: 'gdpr.art44.transfers',
          framework: 'gdpr',
          citation: 'art44',
          title: 'Transfers to third countries',
          requires: [
            { capability: 'egress.provider.allowlist', params: { providers: ['claude'] } },
          ],
        },
      ],
    },
  ],
  // Your tenant-to-jurisdiction mapping. Billing address, not request IP.
  applicableProfiles: (tenant) => (tenant.region === 'eu' ? ['eu-privacy'] : []),
}
```

`node ace configure @adonisjs-lasagna/ai` publishes an example set to
`app/compliance/regulatory_profiles.ts`. It is yours: illustrative, non-authoritative,
not legal advice, never imported by the library, and never maintained on your behalf.

**Enforced, and reported.** An `enforce` capability refuses an egress before any spend,
at the same two choke points residency uses, with the same `guard.ai_residency_denied`
and the same 403. There is no per-axis error code on purpose: telling a caller which
policy refused them is a map of your posture handed to whoever is probing it, so the
refusing obligation id travels in the guard metadata where the operator sees it and the
caller does not. An `attest` capability never gates; it reports posture into
`tenant:compliance:report`.

**Neither engine can widen the other.** An egress is permitted only when residency AND
policy both permit it, never `or`. That is structural rather than conventional:
residency runs first and a refusal throws, so the policy pass is unreachable on an
egress residency already refused.

**Effective dating.** The window is half-open, `[effectiveFrom, effectiveUntil)`. A rule
changing mid-year is two entries living side by side, with no deploy and no branch, and
the audit chain records which of the two governed any given request. Mark a rule
`severity: 'advisory'` to evaluate and report it without refusing traffic, which is how
you rehearse a future rule against real requests before it bites.

**Negotiation is fail-closed.** A profile referencing an unknown or misspelled
capability id aborts boot, so you can never silently believe you are compliant. A
profile authored against a NEWER manifest than the running library is refused rather
than partially enforced; an older one is accepted, because capability ids are
additive-only and are never repurposed. At request time, a resolver that throws,
overruns its deadline, returns a malformed shape, or names a profile that does not exist
all refuse the egress: every one of those means nobody knows which rules govern the
request.

**The matrix is generated, not maintained.** At boot the library generates one
`ComplianceControl` per obligation, joining your citation to its own attestation, so
`tenant:compliance:report --framework=pipl` works the day the profile lands. Each report
records the **policy digest**, a SHA-256 over the full canonicalized content of the
in-force obligations (not just their ids, which would let two different policies hash
alike), and the same digest is stamped on every audit row. That is what proves years
later which policy version was actually in force for a given call.

**Profiles are boot-time only.** Not a URL fetch and not hot reload. Whoever controls a
fetched policy controls your enforcement, and reloading enforcement at runtime creates a
window where two in-flight requests are governed by different rules, which is exactly
the ambiguity an audit trail must not have.

## Honest limits

A threat model that hides its edges is not trustworthy. These residuals are
mitigated but not eliminated, so decide how you bound each one.

- **The library enforces mechanisms; it never determines lawfulness.** Compliance is a
  property of the operator. A wrong or stale profile is enforced faithfully and wrongly,
  and the library cannot tell. The `ai_compliance_policy` doctor check catches the two
  drifts that are decidable (a closed in-force window, a deprecated capability id) and
  nothing else.
- **The capability vocabulary is closed.** An obligation requiring something the
  pipeline cannot decide has no capability to bind to, and boot says so rather than
  pretending. That is a feature, but it does mean a genuinely novel class of regulatory
  control needs a library release to add the capability. The manifest is what bounds
  "no code changes" honestly.
- **`attest` capabilities report; they do not enforce.** A data classification, an
  industry, a regulatory filing and what your interface renders are all facts this
  library cannot observe, so each lands in the report with your name on it rather than
  a claim it was checked. `retention.max_age` is reported and never enforced: deleting a
  controller's data on a schedule is a controller decision, so drive `tenant:ai:purge`
  from your own retention job.
- **A capability is only as strong as the seam behind it.**
  `egress.provider.allowlist` checks provider identity, not endpoint geography,
  inheriting the residency limit below verbatim.
- **No prompt is cached at the provider, and the shape that would allow it is already
  law.** A provider-side prompt cache (`cache_control`, `prompt_cache_key`) is a
  cross-tenant leak the moment a cached prefix can contain a tenant's data. Nothing in
  this package sends one today. What changed with extraction is that a genuinely
  tenant-free prefix now exists — the host's standing preamble plus the compiled
  schema, identical for every tenant and re-sent on every call and every re-ask — so
  the guard stopped forbidding the directives and started requiring the only safe
  shape: one seam may mark a boundary, only over a prefix carrying a brand minted from
  static config, and a cast to that brand anywhere else fails the build. The rule
  landed before the saving on purpose, so there is nothing to retrofit the day a cache
  is wired.

- **The embedding tenant binding does not defend a compromised tenant credential.**
  It turns a misrouted connection (a leaked pooled connection, a wrong `search_path`)
  from a silent cross-tenant read into zero rows and a guard trip, which is the residual
  the ContextSeal structurally cannot see. An attacker already inside a tenant's own
  placement computes the binding from the tenant id exactly as the application does. A
  misroute onto an EMPTY table is also invisible: the probe asks the table which tenant
  it belongs to, and an empty table cannot answer. Nothing leaks in that case, so the
  gap is a missing alert rather than a missing defense. A tenant that never ran
  `tenant:migrate` has its embedding calls refused rather than served unprotected;
  the `ai_embedding_binding` doctor check reports it before a request finds it.
- **A superuser can still `DROP` the audit table or its triggers.** The triggers
  stop `UPDATE`/`DELETE`/`TRUNCATE` for every role, and the hash chain makes
  tampering detectable, but they do not stop a superuser from dropping the
  objects. Off-site replication does not prevent that either; it **moves the
  evidence**, so rows already confirmed elsewhere survive the drop. Three bounds
  come with it and none of them is small: rows written since the last run are not
  off-site, and that window is your cron interval; the receipt is whatever your
  sink returned, stored and reported but never validated; and this library ships
  no cloud SDK and cannot verify your destination is genuinely write-once, so a
  replicated copy is exactly as immutable as the bucket policy you wrote. Serve
  requests under a least-privilege role; the `ai_audit` doctor check warns when
  the app role is a superuser and names how far behind replication is.
- **Hallucination is a quality risk, not isolation leakage.** The model can
  invent plausible, wrong content. Leakage of another tenant's real data is 0 by
  construction (it is never in the context); the residual is the model making
  something up. Grounding and citations reduce it but do not eliminate it.
- **The first-token streaming window.** Per-chunk validation reduces but cannot
  fully eliminate the window before the first fragment is validated. The real
  guarantee is I4 plus a secret-free system prompt, not the fragment check.
- **Output inspection is defense-in-depth, not a boundary, and it is not a DLP
  product.** Five decidable patterns are not "PII detection". Names, addresses,
  dates of birth and locale-specific identifiers are not detected and will not be;
  PHI is out of scope by principle rather than oversight, because a PHI pattern is
  not decidable and shipping one would be theater. The sliding window bounds
  split-fragment evasion **at `overlapChars`**: a pattern spread wider still evades,
  and raising the number raises the per-fragment re-scan cost rather than the
  guarantee. `'mask'` changes what the client, the idempotency cache and
  conversation memory all see, and none of the three unspends the provider tokens
  the model already produced. Under `'mask'`, a `private-key-block` whose body
  streams past the window has only its armour masked, which is why `'block'` is the
  default. The host `redactOutput` hook is never the isolation control either: I4
  (tenant-pure context) and the mandatory I8 output bound are the guarantee. A
  redactor that throws or returns a non-string fails closed (the stream aborts, no
  un-redacted bytes reach the client, cache, or memory).
- **A companion payload is bounded, never inspected, and is not model output.** The
  bytes a phone hands to an open session are a document somebody deliberately sent
  from their own device into their own session, so what applies to them is a byte bound
  and a media type read off the leading bytes rather than believed from a header. The
  output DLP window is not one of those rails, and the omission is a scope statement
  rather than an oversight: that window exists to look at what a MODEL produced, and
  masking a document a user asked to move is the same contradiction the extraction body
  already settled. It would also buy nothing measurable, because the payload travels
  base64 and the detectors are defined over text the encoding does not preserve, so the
  walk is a byte cost against zero signal. What the model then says about the payload is
  model output, leaves on the chat path, and passes the whole output gate on the way.
- **Retrieval provenance reports what was retrieved, not whether it was used.** The
  `sources` SSE frame lists the document keys and content hashes a RAG turn
  retrieved. It says nothing about grounding: judging whether the answer actually
  used them would mean bundling a model to score a model, which trades a quality
  risk for a supply-chain risk and would break this package's "no model artifacts"
  property. The host now has the inputs to enforce a grounding rule; the library
  does not pretend to have enforced it.
- **Provider SDKs and endpoints are in the trust boundary.** A compromised
  provider sees all content sent through it. Pinning and auditing reduce, but do
  not remove, that trust; the residency allow-list is how you bound where content
  may egress at all.
- **At-rest encryption raises the at-rest bar, not the runtime bar, and is gated
  off by default.** The optional per-tenant memory DEK (`memory.encryption:
  'tenant-dek'`) and encrypted embeddings (`embedding.encryptContent`) shrink the
  blast radius of a key leak from per-fleet to per-tenant and make a crypto-shred
  cryptographically final, but the key is unwrapped into process memory to serve a
  request, so a live-process compromise still sees plaintext. Encrypting the
  embedding `content` column defends a raw column dump, not vector inversion (the
  vector must stay searchable, so it stays approximately invertible), and `source`
  and `actor` stay plaintext because they key purge and the ACL. Both features
  default off; each is a separate per-host go with its own review, and both fail
  closed at boot if selected without the crypto satellite installed.
- **A uniform 403 is a deterministic property, not a timing guarantee.** The
  satellite returns the same 403 for a non-existent and an unauthorized tenant,
  and uses `timingSafeEqual` on the security-sensitive comparisons, but it does
  not claim constant-time behavior across the whole request path.

## Observability: guards, doctor checks, metrics

### Guard events

Every fail-closed refusal emits the kernel's public `IsthmusGuardTripped` event
before it throws, with a `guard.ai_*` id inside the documented Isthmus taxonomy.
Subscribe once and both kernel and satellite trips arrive on the same channel:

```ts
// start/events.ts
import { IsthmusGuardTripped } from '@adonisjs-lasagna/saas-tenancy/events'

emitter.on(IsthmusGuardTripped, ({ payload }) => {
  if (payload.id.startsWith('guard.ai_')) {
    alerting.notify(payload.severity, payload.event, payload.tenantId)
  }
})
```

The satellite ships 51 guards. Severity is the triage signal: `critical` is a
would-be cross-tenant leak or an integrity break that was refused, `high` is a
capability or authorization boundary, `warn` is a control that trips in normal
operation and is watched by rate rather than per event.

A handful of entries are **signal** guards: they emit without throwing, because
the thing they report is already closed by construction (a neutralized fence
forgery) or already happened off the request path (a verify that found a break).
They are marked below.

| Guard id | Severity | Trips when |
|---|---|---|
| `guard.ai_scope_mismatch` | critical | A vector-store or audit call's request tenant differs from the active tenancy scope (raw SQL bypasses the kernel ContextSeal; both re-assert) |
| `guard.ai_tool_scope_mismatch` | critical | A tool call is about to run inside a tenancy scope that is not the request's (confused deputy, I7) |
| `guard.ai_audit_chain_broken` | critical | A scheduled verify found a checksum, seq-gap or prev-link break in the audit chain (signal) |
| `guard.ai_provider_allowlist` | high | A provider is resolved outside the tenant's default-deny allow-list (G12) |
| `guard.ai_model_allowlist` | high | A request names a model outside the per-provider allow-list (G12) |
| `guard.ai_route_mount` | high | AI routes are mounted without a middleware chain or membership gate, or `/ai/extract` declares review rules with no `APP_KEY` or no audit block to evidence an approval (G4, at boot) |
| `guard.ai_streaming_capability` | high | A non-streaming provider is registered, which would break mid-stream cost control (at boot) |
| `guard.ai_memory_session_invalid` | high | A supplied `sessionId`'s MAC does not verify against the current principal (G6 hijack/pre-seed) |
| `guard.ai_residency_denied` | high | A provider or embedding backend is outside the tenant's residency allow-list (#7/#15) |
| `guard.ai_output_window_diverged` | high | An output inspector rewrote bytes already on the wire, so the stream aborted rather than deliver half a redaction (#10) |
| `guard.ai_auto_purge_failed` | high | A tenant-lifecycle auto-purge (on `TenantDeleted`/`TenantAnonymized`) failed (signal) |
| `guard.ai_tool_unknown` | high | The model named a tool outside the tenant's registry (default-deny) |
| `guard.ai_tool_action_disabled` | high | A mutating `mode: 'action'` tool was called with the kill-switch off (LLM06) |
| `guard.ai_action_ledger_unavailable` | high | The at-most-once fence for a confirmed action could not be written, so the effect is refused |
| `guard.ai_extraction_feedback_unavailable` | warn | The correction loop's store could not be written, so a human's correction is refused rather than silently dropped |
| `guard.ai_ingestion_queue_unavailable` | high | The tenant queue would not take an offloaded ingest, so the submit is refused 503 rather than quietly running inline and breaking the contract a 202 already promised |
| `guard.ai_audit_replication_failed` | high | An off-site audit batch was not confirmed (the sink threw, ran past its deadline, or returned an unusable receipt), so the replication checkpoint did not advance and those rows are still only in this database |
| `guard.ai_injection_detected` | high | A host `InjectionClassifier` returned a block verdict on an input turn (LLM01) |
| `guard.ai_anomaly` | high | Guard-trip velocity for one (tenant, principal, guard) crossed the sliding-window threshold (signal) |
| `guard.ai_cost_price_unknown` | high | The host price book returned no usable price for the selected model, so the egress cannot be metered and is refused 402 before any reservation (#8) |
| `guard.ai_companion_token_invalid` | high | A companion pairing token was presented that does not resolve to a live key, which is what a leaked token being spent a second time looks like. Classified **`count-only`**: it is the one guard reachable without a principal, so it records on the counter and never broadcasts, and an anonymous flood therefore cannot exhaust the shared high-severity dispatch window and silence the other high guards. Alert on `ai_guard_rejections`, not on the event |
| `guard.ai_companion_session_invalid` | high | A desktop presented a session handle whose MAC does not verify for the tenant and principal making the request. The handle is server-minted and its two halves never travel apart, so a mismatch is somebody trying to read a scan that is not theirs. An EXPIRED session does not trip it: expiry is ordinary |
| `guard.ai_access` | warn | The membership gate denied a caller |
| `guard.ai_idempotency_key` | warn | The `Idempotency-Key` header is unbounded or non-printable |
| `guard.ai_idempotency_conflict` | warn | One `Idempotency-Key` was presented for two different operations; refused 422 rather than replaying the first answer |
| `guard.ai_config_invalid` | warn | The `config.ai` block is malformed (at boot) |
| `guard.ai_rate_limited` | warn | The per-key request rate limit was exceeded (#4, denial of wallet) |
| `guard.ai_provider_circuit_open` | warn | The provider-health circuit for that credential is open, so the call was refused 503 with a `Retry-After` instead of dialing a provider already known to be failing (#19) |
| `guard.ai_cost_cap_exceeded` | warn | One request's worst-case estimate exceeded `config.ai.cost.maxRequestMicros`, refused 402 before any reservation (#8) |
| `guard.ai_rowscope_refused` | warn | Embeddings were requested on `rowscope-pg`, the weakest placement (I1) |
| `guard.ai_dimension_mismatch` | warn | An embedding's length does not match the migrated `vector(N)` dimension |
| `guard.ai_embedding_metadata_scope_conflict` | warn | A metadata-scoped retrieval arrived while `encryptMetadata` is on, so the containment predicate cannot run over ciphertext; refused rather than silently matching zero rows |
| `guard.ai_embedding_quota_exhausted` | warn | The per-plan `embeddingCount` cap was hit (#18) |
| `guard.ai_ingestion_denied` | warn | The `authorizeIngestion` write gate denied a caller |
| `guard.ai_retrieval_denied` | warn | The `retrievalFilter` document ACL denied, or is absent and unacknowledged (G2) |
| `guard.ai_audit_write_failed` | warn | An append-only audit row could not be written (I5 fail-closed) |
| `guard.ai_tool_denied` | warn | The per-tool `authorizeTool` hook denied, threw, or is absent (fail-closed, I7) |
| `guard.ai_tool_input_invalid` | warn | Model-generated tool arguments failed the bound, the JSON parse, the prototype-safe rebuild or the schema check |
| `guard.ai_tool_budget_exhausted` | warn | The tool loop hit its round or total-call ceiling |
| `guard.ai_too_many_concurrent` | warn | The tenant is already at its in-flight stream cap (anti-flood) |
| `guard.ai_tool_confirmation_unmatched` | warn | A confirmation token was presented and none authorized the call, or the one that did was already spent |
| `guard.ai_injection_structural` | warn | A retrieved document or tool result forged a fence token; neutralized and reported (signal) |
| `guard.ai_output_dlp_blocked` | warn | A built-in decidable output detector matched under `onMatch: 'block'`, so the stream was aborted rather than delivered (#10) |
| `guard.ai_output_schema_invalid` | warn | A structured answer was not usable: no forced tool call, a value that does not match its schema, or a field marked exact that arrived as a JSON number (I13) |
| `guard.ai_reference_unresolved` | warn | An extraction was refused because a field marked `x-ref` names something the host cannot find, or because the answer carries more references than the deployment checks (D.1). A resolver that threw or timed out is not here: that is `reference_check_unavailable`, the host's own rail |
| `guard.ai_predicate_failed` | warn | A host cross-field rule declared `onFail: 'block'` does not hold for the extracted object, so the extraction was refused (D.2). A rule declared `warn` refuses nothing and never trips this; a rule that threw or timed out is `predicate_check_unavailable`. The metadata carries rule names, never a field value |
| `guard.ai_extraction_review_required` | warn | A host review rule decided this extraction needs a person before it ships, so the answer was HELD and the response carries a signed challenge instead (D.3). The only guard here that does not mean something is wrong: the answer passed its schema, its rules and its references, and what stopped it is your own appetite. Watch the RATE: a flat zero means a threshold nobody reaches, and a rising line means somebody approving all day. Metadata carries rule names, never the summary and never a field value |
| `guard.ai_model_stop_unexpected` | warn | The model declined to answer, or stopped for a reason this package has never classified, so the call was refused instead of recorded as completed |
| `guard.ai_companion_stream_cap` | warn | One principal asked for more concurrent companion streams than `ai.companion.maxStreamsPerUser` allows. The count is a Redis lease set rather than a per-pod number, so it means the same thing across replicas; it can over-refuse under a simultaneous race at exactly the cap, and never over-admits |
| `guard.ai_companion_payload_rejected` | warn | A companion payload was refused on its size, on what its leading bytes turned out to be, or by the host's own `authorizeHandoff`. The bytes decide the media type and the declared content type is never believed, so this is what fires when a request claims `image/jpeg` and carries something else. The RATE is the signal: it says whether a legitimate format is being turned away |
| `guard.ai_model_deprecated` | warn | The router chose a model the catalog declares `deprecated` on a date that has arrived. A **signal** guard: it refuses nothing, because a deprecated model still answers and breaking a deployment on the vendor's date rather than the operator's would be the worse trade. It is how the sunset is learned about in advance |

AI trips are counted per tenant on the `ai_guard_rejections` metric. They do not
appear in the kernel's `multitenancy_isthmus_*` Prometheus counters, which render
kernel guards only. See the [Isthmus reference](/reference/isthmus) for the
taxonomy and budget semantics.

### Doctor checks

`tenant:doctor` surfaces every AI posture. Run it on a cron and page on
`error`-level findings.

| Check | What it reports |
|---|---|
| `ai_membership_gate` | Whether `authorizeAIAccess` is wired, acknowledged, or in a default-deny state |
| `ai_budget` | The `aiTokens` metering posture (per-plan budget, operator ceiling, dynamic, or an unbudgeted denial-of-wallet exposure) |
| `ai_retrieval_gate` | The retrieval document-ACL posture (`retrievalFilter` wired, acknowledged tenant-wide, or fail-closed) |
| `ai_audit` | That `backoffice.ai_audit_logs` exists and the app role is not a superuser |
| `ai_memory` | The conversation-memory principal posture (enabled-but-no-principal memory is inert) |
| `ai_compliance` | Redis reachability for the memory, companion-session and cache-epoch purges, plus a `keyPrefix` confirmation (read-only, never bumps the epoch) |
| `ai_compliance_policy` | Regulatory-profile drift: obligations whose in-force window has already closed (present in config, enforcing nothing) and capability ids that are deprecated (working today through an alias, gone at the next major) |
| `ai_provider_circuit` | Whether the provider-health breaker is enabled, whether opt-in re-routing is widening where prompts may go, and which credential circuits are open or probing right now (by opaque circuit token, never by key fingerprint) |
| `pgvector_extension` | That the `vector` extension is installed in the dedicated `extensions` schema (which schema-pg tenant connections append to their `search_path`) where the tenant's data resolves it, and the app role is not a superuser (G14) |
| `ai_embedding_binding` | Per tenant, that its `ai_embeddings` table is bound to it: the column exists, the CHECK exists and was VALIDATED, and it pins this tenant rather than another. Distinguishes the four states because the fixes differ (no table, no column, an interrupted validation, or a table that belongs to somebody else). Never auto-fixes; the fix is `tenant:migrate` |

### Metrics

Every AI metric is a content-free counter: no prompt, response, key, query, or
document text ever reaches telemetry. The stream emits `ai_requests`,
`ai_tokens_total`, `ai_errors`, `ai_stream_disconnects`; retrieval adds
`ai_retrieval_tokens_total`, `ai_retrieval_matches`, `ai_retrieval_errors`;
memory adds `ai_memory_unreadable`, `ai_memory_persist_failed`,
`ai_memory_decrypt_previous_used`, `ai_memory_undecryptable`, and (on the gated
per-tenant DEK path) `ai_memory_dek_unavailable` when a KeyProvider outage degrades
a read to empty; the gated encrypted-embeddings path adds
`ai_embedding_content_undecryptable` when a row is dropped from a search because it
will not open; compliance adds the `ai_purge_*` family and `ai_auto_purge_failures`; the companion
device session adds `ai_companion_sessions_*`, `ai_companion_payloads_*` and
`ai_companion_bus_*`, one counter per outcome in each vocabulary;
an optional `redactOutput` hook adds `ai_output_redacted` (how many output fragments
it changed or aborted); the built-in output detectors add one counter each
(`ai_output_dlp_pan_luhn`, `ai_output_dlp_iban_mod97`, `ai_output_dlp_private_key_block`,
`ai_output_dlp_jwt`, `ai_output_dlp_aws_access_key_id`), counting matched spans and
never the matched text; and guard trips roll up on `ai_guard_rejections`.

<Callout type="tip" title="The two metrics that mean 'act now'">
`ai_memory_undecryptable` climbing usually means an `APP_KEY` rotation went past
the `OLD_APP_KEY` grace window, so stored memory is being silently dropped.
`ai_auto_purge_failures` climbing means a GDPR erasure on tenant delete/anonymize
did not complete. Neither is visible in the request path, so alert on both.
</Callout>

### Prometheus families

Those metrics are per tenant and live in `backoffice.tenant_custom_metrics`, which
is the right home for a billing question and the wrong one for an alert. So the
satellite also contributes fleet-level families to the kernel's `/metrics` scrape,
summed across tenants with the tenant dimension deliberately dropped. Alert on
these; query the per-tenant table when an alert asks "who".

| Family | Type | Labels |
|---|---|---|
| `ai_requests_total` | counter | none |
| `ai_tokens_total` | counter | none |
| `ai_errors_total` | counter | none |
| `ai_stream_disconnects_total` | counter | none (a **subset** of `ai_errors_total`) |
| `ai_cost_micros_total` | counter | none |
| `ai_cost_events_total` | counter | `event` (`estimate_clamped`, `reserve_orphaned`, `soft_threshold`) |
| `ai_semantic_cache_total` | counter | `outcome` (`hit`, `near_hit`, `miss`) |
| `ai_tool_calls_total` | counter | `outcome` (`attempted`, and its subsets `error`, `denied`, `budget_exhausted`) |
| `ai_output_guarded_total` | counter | `kind` (redaction and injection signals) |
| `ai_output_dlp_total` | counter | `detector` (the five built-ins; counts **spans matched**, not streams) |
| `ai_provider_circuit_events_total` | counter | `event` (`refused`, `rerouted`) |
| `ai_guard_rejections_total` | counter | `guard`, `pillar`, `severity` |
| `ai_anomaly_total` | counter | none |
| `ai_ingestion_total` | counter | `outcome` (`submitted`, `completed`, `failed`; submitted minus the other two is the in-flight backlog) |
| `ai_companion_sessions_total` | counter | `outcome` (`opened`, `resumed`, `refused`; these partition the attach attempts) |
| `ai_companion_session_endings_total` | counter | `outcome` (`delivered`, `expired`, `disconnected`, `unavailable`) for streams that opened |
| `ai_companion_payloads_total` | counter | `outcome` (`accepted`, `refused`, `unreadable`, `tombstoned`) |
| `ai_companion_bus_total` | counter | `outcome` (`subscribed`, `lost`, `reconciled`) |
| `ai_provider_circuits` | gauge | `provider`, `state` |
| `ai_provider_observations` | gauge | `provider`, `kind` (`observed`, `failed`, `slow`) |
| `ai_audit_replication_lag_seq` | gauge | `kind` (`worst`, `tenants_behind`); **absent** when no replication destination is wired |

Read the two "subset" rows literally. A client disconnect increments `ai_errors_total`
**and** `ai_stream_disconnects_total`, so subtract rather than add when you want real
failures; and `ai_tool_calls_total{outcome="attempted"}` counts every call the model
asked for, with `denied` / `error` / `budget_exhausted` being subsets of it, so a
success rate is `(attempted - denied - error) / attempted`, not a share of the family
sum. Nested signals live in their own family or their own label precisely so this is
visible instead of silently baked into a graph.

Provider circuits are aggregated **per provider, never per credential**. The circuit
is keyed on the credential, so a BYOK fleet has roughly one per tenant and a sample
each would put a per-tenant series in the scrape (and hand a reader the size of your
credential inventory). For the per-credential view, `tenant:doctor` reports every
**open or half-open** circuit by opaque token, behind admin authorization. A closed
circuit is not reported anywhere per credential: that is the trade for keeping both
the scrape and the doctor report bounded.

<Callout type="warning" title="Process-local, so scrape every instance">
These families are in-process counters. A restart resets them and a fleet view means
scraping every replica, exactly like the kernel's `multitenancy_isthmus_*` counters.
Build dashboards on `rate()`, not on absolute values. Anything a satellite tries to
contribute that carries a `tenant_id` label is refused by the kernel registry and
counted on `multitenancy_satellite_metrics_dropped_total{satellite,reason}`, which is
worth an alert of its own: it means a satellite is trying to export something the
scrape will not carry.
</Callout>

### Traces

One AI request is a tree of phases, not a single span:

| Span | Covers |
|---|---|
| `ai.request` | The root, opened by the chat controller before tenant resolution |
| `ai.input_guard` | The injection classifier on the user turns |
| `ai.retrieval` | The RAG query embed and scoped search |
| `ai.cost_gate` | Pricing the assembled prompt against the host price book |
| `ai.provider_call` | The model dial and the streamed pump, **including per-fragment output inspection** |
| `ai.output_guard` | The stream's output-guard outcome, once per stream, carrying `redactions` and `dlp_matches` |
| `ai.audit_write` | Each append to the audit chain from the chat gateway, including the fail-closed intent row |

Two scoping notes, because a span table is the kind of thing people build alerts on:

- **`ai.output_guard` records the outcome, it does not contain the work.** All three
  stages (the bound, the built-in detectors, the optional `redactOutput` hook) run at
  the fragment choke point inside the pump, so their cost is inside `ai.provider_call`;
  a host redactor that costs 200ms a fragment shows up there, not here. This span is
  where the per-stream counts are recorded and the per-detector metrics are emitted.
- **Only `/ai/chat` is traced today.** `/ai/embed` and `/ai/retrieve` append to the same
  audit chain but emit no spans, so a slow backoffice write on those endpoints is not
  yet visible in a trace.

Attributes are ids, counts and outcomes only: `tenant.id`, `provider`, `model`, `op`,
`outcome`, `fragments`, `redactions`, `dlp_matches`, `requested`. No prompt, completion, retrieved
document or tool argument reaches a span, and a repository guard (invariant I11)
enforces that against a closed vocabulary rather than trusting review to catch it.
Span names are not configurable, because a name a host can rename is a name nobody
can alert on. With no OTel SDK wired the whole taxonomy is a passthrough and costs
nothing.

## Operations

**A retrieval store outage returns a non-2xx.** If the vector store is
unreachable during a `/ai/retrieve` (or a RAG-into-chat retrieve), the request
currently fails with a 500 and the cost reservation is released. A PostgreSQL
error carries no tenant data, and `AIException.message` is log-safe, so this does
not leak content unless the host's exception handler echoes a raw pg message
(standard production handlers do not). Operationally: monitor `ai_retrieval_errors`
and page on a spike, which is the signal for a store outage or a saturated pool.

**Migrate every tenant after upgrading, and check the binding.** The embeddings
table is bound to its tenant by a per-tenant migration, so an upgraded fleet needs
one `tenant:migrate` pass. It is metadata-only (no table rewrite, no long exclusive
lock), so it does not need a maintenance window, but a tenant that misses it has its
embedding calls refused fail-closed rather than served unprotected:

```bash
node ace tenant:migrate                                   # every tenant
node ace tenant:doctor --check=ai_embedding_binding       # confirm, per tenant
```

The binding migration is the one change in this satellite that does **not** revert
cleanly: a rolled-back binary stops sending the column, and the `NOT NULL` column
with no default then refuses every insert. Roll the schema back first
(`tenant:migrate:rollback`), then the binary, never the other way round.

**Verify the audit chain on a schedule.** The per-tenant hash chain is only
useful if you check it. Run it as a cron and on-demand after any incident:

```bash
node ace tenant:ai:audit:verify              # every tenant; exit 1 on the first break
node ace tenant:ai:audit:verify --tenant=<id> --json
```

**Erase on request.** GDPR erasure composes the purge seams in order, cache epoch
first, then conversation memory, then companion device sessions, then embeddings,
with an honest per-step summary:

```bash
node ace tenant:ai:purge --tenant=<id> --principal=<userId>   # one user, Art.17
node ace tenant:ai:purge --tenant=<id> --force                # the whole tenant
node ace tenant:ai:purge --tenant=<id> --principal=<userId> --dry-run
```

The immutable, non-PII audit chain survives a purge by design (G1); there is no
content in it to erase. See the AI guide's [Audit](/guides/satellites/ai#audit)
and [Compliance](/guides/compliance) for the full contract.

## AI hardening checklist for production

Every item is a host decision; the satellite gives you the primitive and fails
closed until you make the call.

- [ ] `authorizeAIAccess` wired (or `acknowledgeNoMembershipGate: true` recorded) so only members can stream on a tenant's behalf.
- [ ] `retrievalFilter` wired for per-user document scope (or `acknowledgeUnscopedRetrieval: true` recorded), if you use retrieval.
- [ ] `aiTokens` budgeted per plan **and** an `operatorCeiling` set (or `acknowledgeUnbudgetedAiTokens: true` recorded), so a runaway tenant cannot drain the account.
- [ ] `config.ai.rateLimit` set to cap requests-per-window per tenant-key.
- [ ] The app database role is **not** a superuser or `BYPASSRLS` (so it cannot drop the audit table), verified by the `ai_audit` and `pgvector_extension` doctor checks.
- [ ] `node ace tenant:vector:provision` run so the `vector` extension exists where each tenant's data lives, if you use embeddings.
- [ ] `node ace tenant:migrate` run across the whole fleet after an upgrade, and `tenant:doctor --check=ai_embedding_binding` reporting clean, so every tenant's embeddings are bound to it at the database.
- [ ] `config.ai.residency` set if a tenant's prompts or documents must stay on an allow-listed provider or local-only.
- [ ] `config.ai.redactOutput` wired if a channel needs output redaction / DLP (host-owned defense-in-depth, never the isolation control; alert on the `ai_output_redacted` metric). Note its `chunk` is now `overlap + fragment`: a hook that treats it positionally rather than as text to rewrite in place will trip `guard.ai_output_window_diverged`.
- [ ] `config.ai.outputDlp.detectors` chosen if the corpus can carry cards, IBANs, keys or tokens. Roll out with `onMatch: 'observe'`, watch `ai_output_dlp_total` against your own corpus, then switch to `'block'`. Do not expect it to catch names, addresses or PHI: it will not, by design.
- [ ] `node ace tenant:ai:audit:verify` on a cron, paging on a non-zero exit.
- [ ] `Access-Control-Expose-Headers: X-Ai-Session` set for browser clients, if you use conversation memory.
- [ ] `OLD_APP_KEY` kept in the environment across an `APP_KEY` rotation so memory decrypts through the grace window.
- [ ] Decide whether per-tenant at-rest encryption is in scope: `memory.encryption: 'tenant-dek'` and `embedding.encryptContent` shrink a key leak's blast radius to one tenant and make a crypto-shred final, but both are gated off by default, need the crypto satellite, and are a separate per-host go (see the [AI guide](/guides/satellites/ai#conversation-memory)).
- [ ] Alerting subscribed to `guard.ai_*` trips and to the `ai_memory_undecryptable` and `ai_auto_purge_failures` metrics.

If you use [tools](/guides/satellites/ai-tools), add:

- [ ] `authorizeTool` wired (or `acknowledgeUnauthorizedTools: true` recorded), so a tool call is authorized per caller and per tool rather than merely resolved. The `ai_tools` doctor check warns until you make the call.
- [ ] `config.ai.tools.actionTools` left disabled unless you have read the [action-tool posture](/guides/satellites/ai-tools#action-tools-mutating). Enabling it turns on human-confirmed writes: each `mode: 'action'` tool then needs `summarizeArgs`, an `authorizeTool` allow, a resolvable principal and audit on, and every call waits for a human to confirm a signed challenge before it runs. Scrub `X-Ai-Tool-Confirmation` from your access/proxy logs.
- [ ] Each tool's `inputSchema` declares every argument it accepts, since the validator rebuilds arguments from that whitelist — an argument you forget to declare never reaches the handler.
- [ ] `maxConcurrentPerTenant` reviewed against your connection pool, and — for high-concurrency or action deployments — `isolation.enforceConnectionCap` enabled so a cross-tenant flood cannot exhaust it.
- [ ] Alerting subscribed to the `ai_tool_denied` and `ai_tool_budget_exhausted` metrics: a rising denial rate is either a misconfigured authorizer or someone probing the registry.

## Read next

- [AI tools](/guides/satellites/ai-tools) — the authoring guide for vector #12 / I7: registry, authorization, bounds, and the action-tool posture.
- [AI satellite](/guides/satellites/ai) — the how-to for config, routes, and every feature referenced here.
- [Security](/guides/security) — the kernel's guarantees, the host's responsibilities, and the vulnerability-reporting process (which covers this satellite too).
- [Isthmus guard registry](/reference/isthmus) — the guard taxonomy, severities, and budget semantics the `guard.ai_*` ids ride on.
- [Compliance (SOC2 & GDPR)](/guides/compliance) — how erasure and residency map to GDPR controls.
