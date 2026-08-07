# The AI Satellite Enterprise-Hardening Bundle: Design Document

STATUS: This is a DESIGN document and the guide for a set of PR-sized implementation waves, not
a rewrite. Most of the defenses an "enterprise-grade AI" brief worries about already ship in
`@adonisjs-lasagna/ai` and are test-covered (see the baseline ledger in `00-foundation.md`). What
follows closes the genuine gaps at the root, expressed as proper seams and contracts rather than
local patches. Lasagna 1.0 is not yet released; the two deep data-at-rest items (Wave 5) are
designed and plumbed default-off, and enabling them per host is a separate go.

## The framing principle

Security is a property the OPERATOR earns by wiring the mechanisms correctly, never a claim the
library makes on their behalf. The AI satellite ships MECHANISMS and fail-closed defaults; the
operator owns the policy. No document here claims "prompt-injection-proof", "unhackable", or
"GDPR/SOC2/Ley 09-08 compliant". Every topic doc closes with an explicit honesty bound stating what
its mechanism does NOT guarantee, because a control whose limits are hidden is worse than one whose
limits are stated: the operator plans around a stated limit and gets blindsided by a hidden one.

The governing direction from the user is non-negotiable and reproduced in `00-foundation.md`: no
patches, no theater, everything solved from the root, nothing hardwired. A regex wall that pretends
to be prompt-injection defense is theater; the structural role separation that actually holds the
boundary is the control. Where this bundle adds a detector, the detector is a pluggable seam with a
fail posture set by policy, not a hardcoded ruleset masquerading as protection.

## The documents

Read in this order. The build order and the wave-dependency ordering are the same:
`foundation -> resilience -> injection -> audit -> data-at-rest`, with the threat model framing all
of it. Where a topic doc disagrees with `00-foundation.md`, the foundation is right.

| # | Doc | One line |
|---|---|---|
| 0 | [`00-foundation.md`](./00-foundation.md) | The constitution: the governing direction, the baseline ledger of what already ships (do not rebuild), the named-constant and fail-posture discipline, the honesty bound, and the section template every topic doc is measured against. |
| 1 | [`01-threat-model.md`](./01-threat-model.md) | The OWASP LLM Top 10 (2025) delta against what already ships, plus the probability x impact risk matrix that ranks the genuine gaps. Extends, does not duplicate, the existing vector table in `docs/guides/satellites/ai-security.md`. |
| 2 | [`02-resilience-foundation.md`](./02-resilience-foundation.md) | Waves 0 and 1: the type and error foundation (compile-forced retryability, the extracted stream hotspot, typed Redis seams) and the resilience foundation (one policy seam over every request-path Redis read, a DB-outage classifier at the vector-store boundary, unmetered-spend fail-closed at boot). Dissolves both latent 500 bugs at the root. |
| 3 | [`03-injection-defense.md`](./03-injection-defense.md) | Wave 3: the structural built-in made observable, plus an `InjectionClassifier` async host contract as the seam. No hardwired semantic ruleset ships as the boundary. |
| 4 | [`04-audit-consumption.md`](./04-audit-consumption.md) | Wave 4: the audit consumption pillar. A read/query API, NDJSON/CSV export in chain order, checkpoint-aware verify with no chain mutation, non-destructive retention, anomaly alerting off the guard bus, and the first-class `ai` actor correction. |
| 5 | [`05-data-at-rest.md`](./05-data-at-rest.md) | Wave 5: the gated data-at-rest design. Per-tenant memory DEK and embeddings content-at-rest encryption, fully designed and cost-out, shipped as seam + config that default to today's behavior. Enabling per host is a separate go. |
| 6 | [`06-execution-plan.md`](./06-execution-plan.md) | The phased plan with per-wave acceptance tests, the verification recipe against the real stack, and the success metrics. |
| 7 | [`07-request-integrity.md`](./07-request-integrity.md) | Bundle II, Wave 6: the one live defect in the package. The replay cache keyed only the sharing scope, so one `Idempotency-Key` reused with a different prompt silently replayed the first answer. The operation MAC moves inside the entry and a mismatch refuses 422, because a violation has to be observable rather than dissolved into a cache miss. |
| 8 | [`08-audit-completeness.md`](./08-audit-completeness.md) | Bundle II, Wave 15: a durable intent row before every effect, extending the action-tool pattern to chat, embed and retrieve, plus the single canonical-fields v2 cutover that carries `model_version`, `latency_ms`, the two cost columns and the policy digest at once. The version lives on the row rather than in a cutover table, which removes the race and makes an export self-describing. |
| 9 | [`09-provider-health.md`](./09-provider-health.md) | Bundle II, Wave 7: the satellite's own circuit breaker over LLM and embedding egress. Core's breaker probes the tenant's database and cannot observe a provider at all, so a failing vendor was dialed on every request and each attempt still cost a reservation and a rate-limit hit. Keyed on the credential rather than the tenant, gated on volume so it cannot false-trip, recording exactly one outcome per logical call, and never letting the key fingerprint reach telemetry. Also carries the table-driven docs walker every later wave adds a row to. |

| 10 | [`10-cost-governance.md`](./10-cost-governance.md) | Bundle II, Wave 8: the currency rail beside the token one, because tokens are not money and an expensive model draws on an `aiTokens` budget exactly like a cheap one. `aiCostMicros` is one more quota on the kernel's existing reserve rails rather than a second ledger; the price book is entirely the host's and an unpriced model is refused 402 rather than admitted free; the money is held before the tokens and released if those refuse, which is the flagship edge. |

| 11 | [`11-observability.md`](./11-observability.md) | Bundle II, Wave 9: the satellite seam in the operator's Prometheus scrape, and a phase taxonomy in place of the single span opened at the provider dial. Twenty content-free counters existed and none of them could be alerted on without a bespoke exporter; one span meant every latency question was answered "the model". Core gains a registry that validates what a satellite contributes and counts every refusal, with `tenant_id` banned by mechanism rather than by comment; AI gains invariant I11, because this is the wave that puts an attribute bag a few characters from the user's prompt. |

| 12 | [`12-output-inspection.md`](./12-output-inspection.md) | Bundle II, Wave 10: the output gate was stateless per fragment, so a pattern split across two SSE fragments was invisible to *any* inspector, host or built-in. That is a defect in a shipped mechanism, so the sliding window lands whether or not anything else here is configured, and an inspector that rewrites bytes already on the wire aborts rather than deliver half a redaction. On top of it, five detectors whose matches are decidable by a checksum or a structural parse, opt-in and default `block`; PHI and names are absent by principle, because a pattern for them would have a false-positive rate that depends on the corpus rather than on the pattern. Also folds in the retrieval provenance frame: the library reports what it retrieved and refuses to claim anything about grounding. |

| 13 | [`13-regulation-as-data.md`](./13-regulation-as-data.md) | Bundle II, Wave 11: three controls hardcoded their own citations, so adding a jurisdiction meant editing TypeScript and cutting a release. That fused two things whose rates of change differ by orders of magnitude, and a regulation named in a release is wrong the moment a regulator revises it, wrong for every jurisdiction that never adopted it, and a legal claim the library has no standing to make. So the library publishes a closed, versioned CAPABILITY vocabulary of what its pipeline actually decides, the host supplies effective-dated profiles that cite those capabilities, and `check-ai-no-baked-regulations` proves no framework token is ever minted in source. Neither policy engine can widen the other, the matrix is generated rather than maintained so it cannot drift from enforcement, and every audit row carries a digest over the full obligation content rather than the ids. Written after the wave shipped, which is why it is the only doc here that documents code instead of proposing it. |

| 14 | [`14-defense-in-depth-storage.md`](./14-defense-in-depth-storage.md) | Bundle II, Wave 12: everything keeping one tenant's embeddings from another lived in the application layer, which is the layer a MISROUTED CONNECTION lives in. A leaked pooled connection or a wrong `search_path` passes the ContextSeal and the placement lookup alike, because from inside the process nothing is inconsistent. So every row carries a tenant binding, a CHECK pins each physical table to one tenant, and the store states which tenant it believes it is acting for on every statement: a misrouted read matches nothing, a misrouted write is refused by Postgres, and a misrouted erasure destroys nothing. The only per-tenant migration in the bundle, and metadata-only by construction. |

| 15 | [`15-async-ingestion.md`](./15-async-ingestion.md) | Bundle II, Wave 13: the one request-path operation with a real deadline (`POST /ai/embed` with a `sourceUrl`) moves onto the tenant's queue, and the doc says why the other two candidates are commands that are behaving correctly. Most of the design is the payload: it carries no document text, because the queue must not become an unmanaged copy of every ingested document, and no resolved address, because reusing a submit-time DNS resolution in the job is the rebinding hole an SSRF pin exists to close. The money is reserved before the 202 and settled by the worker (which needed `resumeCostHold`, since a `CostHold` closes over a price and a price cannot travel in a payload without breaking I10), and the tenancy scope is re-established from the payload before anything is stored. The plan's `inlineMaxChunks` threshold was DROPPED: it contradicted the no-document-text rule, and the arch spec it would have earned was replaced with one over the closed payload field set. |

| 16 | [`16-offsite-audit-replication.md`](./16-offsite-audit-replication.md) | Bundle II, Wave 14: the audit chain was hash-linked and trigger-protected on a box whose superuser can drop all three. This does not make tampering harder, it changes what can be STATED: `tenant:ai:audit:replicate` streams each tenant's unconfirmed rows to a host-owned sink and advances a receipted high-water mark ONLY on a confirmed batch, so a report can say every row up to seq N exists off-box under receipt R. The bytes are byte-identical to the export (same two functions, coupled batch size), so the off-site copy re-verifies under the same chain walk rather than becoming a second format to trust. Sink-then-checkpoint is the whole design: advancing first would create a gap invisible to the mechanism meant to catch gaps, so a lost receipt re-sends a harmless duplicate rather than risking one. The plan's hardcoded `soc2:CC7.2`/`gdpr:art30` citations were DROPPED as a Wave 11 violation; the control ships with `frameworks: []` and the citations come from host profiles. |

The wave-dependency ordering is one-way in the sense that matters: Waves 0 and 1 come first because
they dissolve the two latent 500 bugs and lay the resilience foundation the chaos tier (Wave 2)
verifies. Waves 3 and 4 are largely independent of each other. Wave 5 is designed here but its
enablement is gated behind a separate go.

## Open decisions owned by the user

These are the choices this bundle deliberately leaves to the operator. Each topic doc restates the
ones it touches. The recommended default is named in each case, and the recommendation matches the
executed plan unless the user says otherwise.

1. **Wave-1 resilience policy home.** Satellite-owned `config.ai.resilience` (recommended, no core
   change) versus adding AI keys to the core `ResilienceConfig`. Detailed in `02`.
2. **Wave-3 semantic default.** Seam-only (recommended, no theater) versus shipping an optional,
   clearly-labeled, fully-overridable reference classifier that is never the boundary. Detailed in `03`.
3. **Wave-4 scheduling.** A documented host cron over the existing verify command (recommended,
   zero new code) versus wiring the core scheduler behind a validated `config.ai.audit.verify.schedule`
   field. Detailed in `04`.
4. **Wave-5 enablement.** Designed and plumbed default-off in this initiative. Flipping any host to
   `tenant-dek` memory or `encryptContent` embeddings is a separate go with its own review. Detailed in `05`.
5. **Wave ordering past the foundation.** Waves 0 and 1 first (they dissolve the latent bugs and
   underpin the chaos tier); 3 and 4 are largely independent; the recommended order is
   `0 -> 1 -> 2 -> 3 -> 4 -> 5`.

## Relationship to the existing security documentation

This bundle does not replace `docs/guides/satellites/ai-security.md`, it extends it. That page holds
the shipped 20-vector threat table, the twelve structural invariants I1 through I12 (each pinned by a
`check-ai-invariant-*` source-scan guard), the OWASP LLM crosswalk, the honest-limits section, and
the guard-id catalogue. The threat model here (`01`) is the delta on top of that page: what the new
waves change, and the probability x impact ranking that decided which gaps were worth closing now.
When a wave lands, the corresponding sections of `ai-security.md`, `ai.md`, and `audit.md` are
updated in the same PR, and the guard count and invariant list on that page are reconciled with the
registry (the registry carries 38 guard entries as of Wave 10, and the page's count is pinned to
`AI_GUARD_REGISTRY.length` by a spec so it cannot drift again).
