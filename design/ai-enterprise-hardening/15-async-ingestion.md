# 15 Async ingestion: move the one operation that has a deadline (Wave 13)

STATUS: Bundle II, Wave 13. Shipped. Read `00-foundation.md` first; where this disagrees with it,
the foundation is right.

## 1. Most of this design is scope discipline

Three things in this package look long-running. Two of them are commands, and a command that takes
five minutes is behaving correctly:

| Operation | Verdict |
|---|---|
| `tenant:ai:purge` | **Not offloaded.** A batched delete bounded by `purgeStatementTimeoutMs`, invoked from a CLI command. Nobody is holding a socket open waiting for it. |
| `tenant:ai:audit:export` / `:archive` | **Not offloaded.** Commands too, already streaming with `await drain()` backpressure and a batch bound. |
| **`POST /ai/embed` with a `sourceUrl`** | **Offloaded.** In a request path, it fetches an arbitrary document over the network, embeds it remotely, and writes N rows. The only one with a deadline to move. |

The whole feature is that last row. Anything wider would be motion rather than progress.

## 2. What the plan asked for, and the one thing that could not be built

The design this wave was written against also listed "a large inline batch near
`DEFAULT_MAX_BATCH_CHUNKS`" as offloadable, behind an `inlineMaxChunks` threshold, with a coupled
invariant pinning `MAX_AI_INGESTION_INLINE_MAX_CHUNKS = DEFAULT_MAX_BATCH_CHUNKS`.

**That contradicts the plan's own first rule and was dropped.** The rule is that the job payload
carries no document text, because the queue must never become an unmanaged copy of every document a
tenant ingests. An inline batch's chunks exist only in the request body: up to 64 of them at up to
8000 characters each, so offloading one means putting half a megabyte of tenant documents into Redis
per job, under a retention nobody configured and a policy nobody wrote. There is no third place to
put them short of a staging table, a migration, and a lifecycle for abandoned rows, all of which are
outside this wave's stated blast radius ("no migration").

So the trigger is `sourceUrl`, and `inlineMaxChunks` does not exist. A request carrying **both** a
`sourceUrl` and inline `input` is refused with a 400 once the offload is on, rather than half-served:
embedding the inline half now and the document later would give one request two outcomes and two
audit rows, and dropping the inline half would lose caller data without saying so.

The arch spec the plan wanted for the dead-config invariant was replaced with one that is actually
load-bearing: `AI_INGESTION_PAYLOAD_FIELDS` is a closed list, the parser rejects unknown keys against
it, and `security_ingestion_payload_no_document_text.spec.ts` asserts that no text-bearing and no
address-bearing field is in it. That guards the property this feature actually turns on, rather than
a threshold that could never be reached.

## 3. The four things that had to be designed rather than hand-waved

### 3a. The payload carries no document text, and no resolved address

Two rules, one mechanism. The field set is closed:

```
v, tenantId, source, sourceUrl, metadata, model, actorHash,
tokenReservation, costReservation, submittedAt
```

`input` is absent for the reason above. A resolved IP address is absent for a sharper one. Pinning
the address at submit and reusing it in the job would look like an optimization to whoever wrote it,
and would be a DNS-rebinding hole: a hostname that resolves to a public address when the request
arrives is free to resolve to a link-local one by the time a worker picks the job up, and an SSRF pin
only means anything applied at the moment of the connection. The payload has **no field to put one
in**, so the job cannot inherit a stale resolution even by accident.

An unknown key on the way out of the queue is a refusal rather than an ignored extra. An ignored
extra is exactly how a text-bearing field would arrive one day and be tolerated.

`v` is a schema version, and a payload from a newer build is refused rather than half-understood. A
rolling deploy runs both versions at once, and a worker that interpreted a payload it only partly
understands would embed the wrong thing against a live reservation.

### 3b. Reserve at submit, settle and release in the job

A job that checked its budget only when it ran could be queued a thousand times inside a budget that
allows ten, and every one of them would pass its own check on the way out of the queue. So the holds
are placed before the 202: the 402 arrives **instead of** the job id, never after it.

Two things follow from that, and both took real design.

**The currency estimate at submit is over `ingestionMaxBytes`, not over the document**, because the
document is not in hand and will not be until the job runs. That is the conservative direction and
the only safe one. `QuotaService.settle` clamps to its reservation, so an under-estimate does not
merely mis-record: spend past the hold stops being recorded at all and the budget reads healthy while
it is being blown. A tenant is therefore gated on what the fetch is *allowed* to cost, and the worker
settles down to what it did cost. (The token side is exact, not a bound: a `sourceUrl` ingest resolves
to exactly one chunk, the drained document.)

**A `CostHold` closes over a price and cannot cross a queue boundary.** Putting the price in the
payload would put a second pricing site in the package, which invariant I10 exists to forbid and
`check-ai-invariant-10.mjs` would catch. So `cost_gate.ts` gained `resumeCostHold`: the worker
re-resolves its own plan through `enforceCostGate` over the document it actually fetched, and binds
it to the reservation the request placed. `holdCost` is now `reserve` plus `resumeCostHold`, so there
is one settle path, not two.

The second cost gate can only refuse in one direction, which is worth stating because it is easy to
mis-describe. The re-estimate is always at or under the submit-time bound (the document cannot exceed
the byte cap the fetch enforces), so it never refuses on **size**. What it catches is a **price that
moved while the job was queued**, since the price book is host code and a job can sit for a while.
The spec exercises exactly that.

If the job never runs at all, the existing `QuotaReservation` TTL releases the holds. No reaper, no
reconciliation job, and nothing new to operate.

### 3c. The tenancy scope does not cross the queue boundary

A worker carries no request, so it carries no scope and no ContextSeal: whatever the submitting
request had died with it. A job that reached the vector store without re-establishing one from its own
payload would write into whichever tenant the worker last touched, which is the confused-deputy shape
this package spends most of its guards on.

So `runAiIngestionJob` resolves the tenant named in the payload and wraps everything after that in
`tenancy.run`. Two things pin it. `check-ai-invariant-1.mjs` now scans `packages/ai/src/jobs/` for the
re-assert statically (and fails when the directory turns up empty, so the scan cannot go inert), and
the flagship `isolation_ai_ingestion_job_scope_reassert.spec.ts` asserts the **ordering** on one
timeline: the scope is entered before the ingest runs, and it names the payload's tenant rather than
the ambient one the worker was already holding. Presence alone would pass on a technicality.

### 3d. Residency and jurisdiction run at submit and again in the job

A tenant's posture is host data and can change while a job waits. The second check is cheap, so it
runs.

This is the one place the wave changed a published type. `ApplicableProfilesResolver`'s context
parameter widened from `HttpContext` to `HttpContext | null`, and `AiPolicyEngine` gained `forTenant`,
which resolves off the request path (unmemoized, because there is no request to memo on and the job
runs the gate once). A host resolver that only knows how to read a request header now has to say what
it does without one. That is better as a type error the host sees once than as either of the
alternatives: throwing (fail-closed, so every queued ingest would be refused) or silently governing
background work under different rules than the same work run inline.

## 4. Audit keeps the existing discipline

Exactly one operation, two rows, same as the inline path. The submit writes the durable `intent` row
fail-closed **before** anything is queued, so an enqueued job that never runs still leaves a record
that someone asked. The job writes the matching `completed` row, joined to the intent by the same
`sourceHash`. A refusal at either end writes `failed_preflight`.

The job builds its audit sink per-job rather than resolving one, because the policy digest is per-job:
there is no request for the usual `policyDigestOf(HttpContext.get())` reader to read, and a row
claiming `policyDigest: null` while a policy really did govern the ingest would be a false statement
in an append-only chain.

## 5. Fail postures

| Situation | Posture |
|---|---|
| `ingestion.enabled` absent (default) | Today's behavior, byte for byte. `shouldOffload` is false for every request. |
| Queue unavailable at submit | **Fail-closed 503** `ingestion_queue_unavailable`, retryable, `guard.ai_ingestion_queue_unavailable`. The holds are released immediately rather than left to the TTL. |
| The seam is not wired, whatever the config says | The request runs inline. An absent seam reads as "the offload is not available here"; treating `enabled: true` as authoritative over an unwired queue would turn a wiring mistake into a 503 on every ingest. |
| A blocked / unfetchable URL in the job | The job fails (`doc_fetch_blocked`), both holds released, `failed_preflight` audited. |
| Posture changed while queued | The job refuses (`residency_denied`), holds released, before any fetch. |
| Queue read outage on the status route | Reported as a 503 rather than thrown. A status read is not a decision, so nothing about the job's real state is invented. |
| Unparseable payload | The job throws and BullMQ records it as failed. Deliberately **not** a guard: the payload comes from this package's own submit path, so reaching that branch means a rolling deploy skew (routine, and it would put noise on a high-severity guard every release) or someone with write access to Redis (already past every boundary a guard could report on). Allowlisted with that reason. |

**Silently running inline after promising a job id is the one thing that is never done.** It would
re-impose the exact request-path deadline the offload exists to remove, on the day the infrastructure
is least healthy, and it would break a contract the 202 already made.

## 6. What this does not buy you

Async moves the deadline off the request. It does not make an ingest faster or cheaper.

The job re-fetches the document, so a URL whose content changed between submit and run ingests the
new content. That is deliberate, and it is the price of the queue not being a PII store.

Job durability is the queue's. Losing Redis loses queued jobs; their holds expire on the reservation
TTL, but the work has to be resubmitted.

A completed job means rows were written, not that retrieval will find them.

The status route can only answer for jobs the queue still retains (`removeOnComplete`), and an unknown
id, another tenant's id and an aged-out id all answer the same 404 on purpose: distinguishing "not
yours" from "not here" is an existence oracle over another tenant's job ids.

Cross-tenant reads on the status route are closed **structurally**, not by a filter: a job id is only
ever looked up inside the requesting tenant's own queue, so there is no query that could reach another
one and therefore no predicate to forget.

## 7. Blast radius

AI only, consuming core's existing `TenantQueueService`. No migration. Two new routes
(`GET /ai/embed/jobs/:id`, and the 202 branch on the existing `POST /ai/embed`), one new `AIErrorCode`,
one new guard (33 to 34 in the registry as the plan predicted; the registry now carries 39 entries),
one new metric family (`ai_ingestion_total`, partitioned by outcome), one new public subpath
(`@adonisjs-lasagna/ai/jobs`), and threat vector 21.

The package stays **dispatch-only**, exactly as the kernel is: it never spawns a `Worker`. The host's
per-tenant worker matches on `AI_INGESTION_JOB_NAME` and calls `processAiIngestionJob`, which keeps
concurrency, retry policy and graceful shutdown where the operator can see them.

## 8. One defect the specs found

The first version of `runOffloaded` performed the document fetch and the second cost gate **before**
the `try` that owned the release. A blocked or failing fetch, which is the single most likely way an
offloaded ingest fails, therefore skipped the release entirely and sat on both holds for the whole
reservation TTL. The health gate, the fetch and the second cost gate all moved inside the `try`. The
TTL is the backstop for a worker that died, not for one that took a normal error branch.
