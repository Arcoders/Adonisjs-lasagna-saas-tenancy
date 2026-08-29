---
title: Exception reference
description: Every exception the package can throw, with its HTTP status, error code, when it fires, and how to catch it. Import them from @adonisjs-lasagna/saas-tenancy/exceptions.
---

# Exception reference

All exceptions extend AdonisJS's `Exception`, so each carries a stable `status`
and `code`. Import them from the `/exceptions` subpath to catch by type:

```ts
import {
  TenantNotReadyException,
  QuotaExceededException,
  DependencyUnavailableException,
} from '@adonisjs-lasagna/saas-tenancy/exceptions'
```

AdonisJS renders the `status` automatically. Catch by type (or match on `code`)
when you want a custom response.

## Reference table

| Exception | Status | Code | Thrown when |
|---|---|---|---|
| `MissingTenantHeaderException` | `400` | `E_MISSING_TENANT_HEADER` | No tenant id could be resolved from the request (and none from `tenancy.run()`). |
| `TenantHeaderDomainMismatchException` | `400` | `E_TENANT_HEADER_DOMAIN_MISMATCH` | A header-supplied tenant id contradicts the host or custom domain, a possible hijack attempt. |
| `TenantNotFoundException` | `404` | `E_TENANT_NOT_FOUND` | The resolved tenant id doesn't exist in the repository. |
| `CentralRouteViolationException` | `404` | `E_CENTRAL_ROUTE_VIOLATION` | A central-only route was reached in a tenant context (or vice-versa). |
| `TenantSuspendedException` | `403` | `E_TENANT_SUSPENDED` | The tenant exists but is `suspended` or soft-deleted. Thrown by the guard middleware and by `request.tenant()` itself (so an unguarded route fails closed too); admin flows opt out with `request.tenant({ allowInactive: true })`. |
| `TenantAccessForbiddenException` | `403` | `E_TENANT_ACCESS_FORBIDDEN` | The host's optional [`authorizeTenantAccess`](/guides/security#what-the-host-owns) hook returned `false` for the resolved tenant. Thrown by the guard middleware; it is the seam that lets a host reject a caller who is not a member of the tenant. |
| `TenantNotReadyException` | `503` | `E_TENANT_NOT_READY` | The tenant is still `provisioning`, so its schema isn't ready yet. |
| `TenantMaintenanceException` | `503` | `E_TENANT_MAINTENANCE` | The tenant is in maintenance mode. Carries `retryAfterSeconds`. |
| `CircuitOpenException` | `503` | `E_CIRCUIT_OPEN` | The tenant's DB circuit breaker is OPEN, so it fails fast instead of hammering a down database. |
| `RateLimitUnavailableException` | `503` | `E_RATE_LIMIT_UNAVAILABLE` | The rate-limit backend (Redis) errored and the route is **fail-closed**. |
| `DependencyUnavailableException` | `503` | `E_DEPENDENCY_UNAVAILABLE` | A `fail-closed` dependency (Redis/PG/…) errored inside `ResilienceService.run()`. Sets `Retry-After`. Carries `dependency`, `operation`, `tenantId`. |
| `TooManyRequestsException` | `429` | `E_TOO_MANY_REQUESTS` | A request exceeded a `RateLimitMiddleware` window. Sets `Retry-After`. |
| `QuotaExceededException` | `429` | `E_TENANT_QUOTA_EXCEEDED` | `QuotaService.consume()` would exceed the plan limit. Carries `quota`, `limit`, `current`, `attempted`. |
| `TenantConnectionLimitException` | `503` | `E_TENANT_CONNECTION_LIMIT` | Either `isolation.enforceConnectionCap` is on and the budget is exhausted with every open connection inside the eviction grace window, or the pool reached the absolute `isolation.maxTenantConnectionsHardCeiling` (which refuses regardless of `enforceConnectionCap`). |
| `ImpersonationInvalidException` | `401` | `E_IMPERSONATION_TOKEN_INVALID` | An impersonation token failed verification, expired, was revoked, or was presented on a different tenant than it was issued for. |
| `IsolationConfigException` | `500` | `E_ISOLATION_CONFIG` | The isolation configuration is unusable (for example `isolation.driver` names a driver that was never registered). |
| `IsthmusTenantMismatchException` | `500` | `E_ISTHMUS_TENANT_MISMATCH` | The active `tenancy.run()` scope and the HTTP request resolve DIFFERENT tenants for the same model query (context confusion). The [ContextSeal](/reference/isthmus#contextseal-scope) refuses to route and emits the critical `isthmus:seal:tenant:mismatch` event. Deliberate cross-tenant work belongs in a job or an explicit `{ connection }` option. |
| `BillingException` | `400` | `E_BILLING` | A Stripe/billing error. Imported from `@adonisjs-lasagna/billing`. Carries a `billingCode` (see [Billing](/guides/satellites/billing)) and `isRetryable()`. |
| `AIException` | varies | `E_AI` | Every refusal from the AI satellite. Imported from `@adonisjs-lasagna/ai`. The HTTP status comes from its `aiCode` rather than from the class, so catch the type and switch on the code. See [AI refusals](#ai-refusals) below. |

## AI refusals

`AIException` is one class over many refusals, so the status lives on the code:
`exception.httpStatus` is pinned per `aiCode` and `exception.isRetryable()` says
whether trying again is worth anything. Both are derived, never passed in, so a
call site cannot invent a status for a code.

```ts
import { AIException } from '@adonisjs-lasagna/ai'

try {
  await extract(document)
} catch (error) {
  if (!(error instanceof AIException)) throw error
  if (error.isRetryable()) return retryLater(error.retryAfterSeconds)
  return respond(error.httpStatus, error.aiCode)
}
```

The table below is complete, and it is kept complete by a spec rather than by
whoever remembers: a code without a row here, a row naming a code that no longer
exists, or a status written here that disagrees with the one the code actually
carries all fail the build. That is the point of publishing it — an error nobody
gave a code becomes a 500, and a 500 tells a caller nothing about what to do next.

`fatal` means the same request will fail the same way, so retrying spends money to
learn nothing. `retryable` means the failure was in the weather, not in the ask.

| Code | Status | Retry | Refused because |
|---|---|---|---|
| `provider_unavailable` | `503` | retryable | The upstream provider could not be reached, or answered in a way this package cannot read. |
| `provider_not_allowed` | `403` | fatal | The requested provider is not in `allowedProviders` (whether it was resolved for the tenant or named by a model-catalog row), or the model was asked to look at an image without being declared able to see. |
| `provider_circuit_open` | `503` | retryable | This satellite's own breaker over the provider is open, so it refused rather than dialing one it already knows is sick. Distinct from `provider_unavailable` because "our breaker held the door" and "the provider fell over" are different incidents. |
| `over_budget` | `402` | fatal | The tenant's AI budget would be exceeded by this request. |
| `cost_price_unknown` | `402` | fatal | The host price book has no price for the selected model (or no image parameter for a model that can see), so the egress cannot be metered. Refusing beats spending at an unknown rate. |
| `cost_cap_exceeded` | `402` | fatal | The estimate for one request is over the per-request cap. |
| `rate_limited` | `429` | retryable | The tenant's AI rate-limit window is spent. Carries `retryAfterSeconds`. |
| `rate_limit_unavailable` | `503` | retryable | The rate-limit backend errored, and the rail is fail-closed. |
| `config_missing` | `500` | fatal | The `ai` config block does not carry what this operation needs. An operator fault, not a caller's. |
| `byok_endpoint_blocked` | `400` | fatal | The configured provider endpoint (`ai.<provider>.baseUrl`, operator config) failed the SSRF pin: it resolved to a private or blocked address without being declared, or it was declared in `ai.selfHosted.origins` and resolved somewhere public. |
| `byok_endpoint_untrusted` | `400` | fatal | A listener accepted the connection and the TLS handshake was rejected: an expired or self-signed certificate, a private CA this host does not trust, or plaintext behind an `https:` origin. The server is running — the remedy is the certificate or the trust store, never restarting it. Distinct from `byok_endpoint_blocked` because the pin admitted the address. |
| `request_aborted` | `400` | fatal | The caller's own signal, or the host deadline, cut the dial before a first byte. Nobody failed, so this is deliberately **not** a provider-health signal: counting it would let ordinary "stop" clicks open the circuit that every tenant on a shared key streams through. |
| `invalid_request` | `400` | fatal | The request body or an `Idempotency-Key` header failed a bound: a missing field, a value out of range, a header that is empty, oversized or not printable ASCII. On `/ai/extract` it also covers a schema name this deployment does not declare, and a picture the image gate refused: bytes that match no known format, a declared media type the bytes contradict, an image or a request over its size budget, or a prepared image below the resolution worth a call. |
| `idempotency_key_reused` | `422` | fatal | One `Idempotency-Key` was presented for two different operations. Syntactically fine, contradicts what the key already stands for. |
| `idempotency_store_unavailable` | `503` | retryable | The idempotency store could not keep an entry that something downstream was about to be told exists — today, the answer held for human review on `/ai/extract`. Refusing is the point: the alternative is minting a confirmation for an answer nobody kept, so the person who approves it absorbs the failure. Its own rail, deliberately not `tool_action_unavailable`: that one is the action ledger, and an operator chasing an unreachable Redis should not be sent to look at the ledger. |
| `held_answer_too_large` | `500` | fatal | The answer held for human review is larger than the idempotency store accepts, so a confirmation minted for it could never be collected. Split from `idempotency_store_unavailable` because size is a property of the answer, not a state of a rail: the same document produces the same oversized answer forever, so a client following the retryable pattern would pay the provider once per attempt against a perfectly healthy store. The operator's move is to lower `ai.extract.maxOutputChars`, or to shorten what the review rules write; the caller has none. Boot already refuses a `maxOutputChars` above 86016 when review rules are declared, so reaching this at runtime means the answer was larger than its character count suggested. |
| `injection_detected` | `400` | fatal | The host's `InjectionClassifier` returned a block verdict. Defense in depth; the isolation control is I4. |
| `rowscope_unsupported` | `400` | fatal | The tenant is on logical (`rowscope-pg`) placement, which this vector operation refuses to run on. |
| `dimension_mismatch` | `400` | fatal | The embedding's dimension is not the one the index was created with. |
| `embedding_quota_exhausted` | `402` | fatal | The tenant is over its embedding storage cap. |
| `tenant_scope_mismatch` | `500` | fatal | The ambient tenancy scope and the request disagree. An internal invariant, never a caller's fault. |
| `vector_store_unavailable` | `503` | retryable | The vector-store backend errored mid-query. |
| `embedding_metadata_scope_conflict` | `400` | fatal | A metadata-scoped retrieval arrived while embedding metadata is encrypted, which cannot be satisfied. Refused rather than answered with zero rows. |
| `embedding_seal_failed` | `503` | retryable | The content seal could not be applied at ingest, usually a KeyProvider outage. Fails closed rather than writing plaintext. |
| `doc_fetch_blocked` | `400` | fatal | A document URL was blocked by the SSRF pin, or could not be fetched. |
| `ingestion_denied` | `403` | fatal | The host's ingestion authorizer refused. |
| `ingestion_queue_unavailable` | `503` | retryable | The tenant's queue could not take the job, and running inline would break the async contract the endpoint already promised. |
| `retrieval_denied` | `403` | fatal | The host's retrieval authorizer refused. |
| `audit_write_failed` | `503` | retryable | The audit chain could not commit. Fail-closed: no unrecorded operation proceeds. |
| `memory_session_invalid` | `400` | fatal | The conversation-memory session token failed its HMAC, or belongs to another tenant or principal. |
| `residency_denied` | `403` | fatal | The selected provider or embedding backend is outside the tenant's residency posture, or a regulatory profile refused the egress. |
| `tool_unknown` | `400` | fatal | The model called a tool that is not in this tenant's registry. |
| `tool_denied` | `403` | fatal | The host's `authorizeTool` refused this tool for this caller. |
| `tool_input_invalid` | `400` | fatal | The tool arguments did not validate against the tool's schema. |
| `tool_action_disabled` | `403` | fatal | A mutating tool was called while action tools are off. |
| `tool_budget_exhausted` | `402` | fatal | The tool loop spent its round or token budget. |
| `too_many_concurrent` | `429` | fatal | The tenant already has as many tool loops in flight as it is allowed. Fatal rather than retryable because the answer depends on other requests finishing, not on waiting a stated time. |
| `tool_confirmation_required` | `428` | fatal | A human has to agree before this goes ahead. Two surfaces raise it: a mutating tool, and an extraction a review rule decided needs a person. The response carries a signed challenge bound to tenant, user and the thing being agreed to; the client re-sends with the confirmation, which is a new request rather than a retry. |
| `tool_confirmation_invalid` | `403` | fatal | The presented confirmation was forged, expired, or issued for something else. A tool confirmation and an extraction confirmation are minted under different keys, so neither can ever be spent on the other. |
| `tool_action_unavailable` | `503` | retryable | The at-most-once action ledger could not be reached, so the action cannot be proved unperformed. |
| `extraction_feedback_unavailable` | `503` | retryable | The store that records which extracted fields a human had to correct could not be reached. Refused rather than dropped: a hit rate that silently loses failures drifts toward reporting that the model is fine, which is the one way that metric becomes actively misleading. Nothing about the request is wrong; retry once the store recovers. |
| `extraction_feedback_invalid` | `403` | fatal | The `resolution` block quoted back with the correction did not verify. Its handle is signed over the tenant, the schema and the model that answered, so this means the correction is claiming an extraction this deployment did not mint, or one belonging to another tenant, or a different model than the one that ran. Deliberately not detailed further: naming which part failed would turn the refusal into an oracle. |
| `image_prepare_failed` | `503` | retryable | The host's image preparer failed, hung past its deadline, or handed back something that is not the image it promised. |
| `output_tool_call_missing` | `502` | retryable | The model did not call the tool it was forced to call. |
| `output_schema_invalid` | `502` | fatal | The answer never matched its schema, including after the configured re-asks. |
| `output_exactness_violated` | `502` | fatal | A field marked `x-exact` came back as a JSON number, which `JSON.parse` has already rounded. Never accepted, never re-rounded. |
| `output_parse_unavailable` | `503` | retryable | The host's own `parseOutput` did not answer inside its deadline. Deliberately not a 502: an operator's rail not answering is not the vendor misbehaving. |
| `output_stop_unexpected` | `422` | fatal | The model declined to answer, or stopped for a reason this package has never seen and therefore will not call a completed answer. |
| `reference_unresolved` | `502` | fatal | A field marked `x-ref` names something your `resolveReference` lookup cannot find, or the answer carries more references than this deployment checks. Either way the answer is refused whole rather than shipped with a footnote. |
| `reference_check_unavailable` | `503` | retryable | Your own reference lookup threw or ran past its deadline. Deliberately not a `502`: your rail not answering is not the model misbehaving. |
| `predicate_failed` | `502` | fatal | One or more of your cross-field rules declared `onFail: 'block'` do not hold for the extracted object. The refusal names them. Rules declared `warn` never produce this. |
| `predicate_check_unavailable` | `503` | retryable | A cross-field rule threw, or the set ran past its deadline, so no statement about the answer could be made. Your code, not the model's. |
| `review_check_unavailable` | `503` | retryable | A rule deciding whether this answer needs a person threw, or ran past its deadline, so it could not be decided. Your code, not the model, and the retry is worth making. |
| `companion_denied` | `403` | fatal | The desktop's attach carried no principal for the session to belong to, or your `authorizeHandoff` hook refused the phone. A companion session has an owner, so an unidentifiable caller is refused rather than degraded. |
| `companion_session_invalid` | `400` | fatal | The session is unknown, has expired, or belongs to a different principal. A `400` rather than a `404` on purpose: a `404` would confirm which session ids exist to anyone who can call the route. |
| `companion_token_invalid` | `403` | fatal | The pairing token was absent, malformed, expired, or already spent. One code for all four, so the answer never tells a caller whether a session exists. |
| `companion_too_many_streams` | `429` | fatal | This principal already holds the maximum number of live companion streams. Fatal for the reason `too_many_concurrent` is: what frees a slot is another stream ending, not the passage of a stated amount of time. |
| `companion_payload_too_large` | `413` | fatal | The payload is bigger than `ai.companion.payloadMaxBytes`. Split from the outage code because a retry reproduces it exactly, so telling the client to come back would be a lie. |
| `companion_payload_unsupported` | `415` | fatal | The leading bytes are not a format this deployment accepts, or your `classifyPayload` refused them. The declared content type is never believed. |
| `companion_payload_unreadable` | `503` | retryable | The stored session was written by a build this one cannot read, which is a rolling deploy rather than a loss. It resolves itself as the rollout finishes, and the record is left in place so a reconnect on the other pod delivers it. |
| `companion_unavailable` | `503` | retryable | The companion state lives entirely in Redis and Redis is not answering. Nothing was written. |
| `model_not_available` | `422` | fatal | Nothing in this deployment's model catalog can serve the request: no model declares the capabilities the task requires, or the request named one the catalog does not declare. Not a `404`, because the route exists and the request is well-formed. |
| `model_retired` | `410` | fatal | The request named a model the catalog declares `sunset`, and the date has passed. A retired model is never rerouted silently, because being moved to another one changes the answer and the bill at once. |
| `model_catalog_unavailable` | `503` | retryable | The host's `config.ai.models.catalog` resolver threw or overran its deadline, so nobody knows what this deployment may dial. |
| `model_catalog_invalid` | `500` | fatal | The catalog resolver answered with something this package cannot read (a row with no id, a duplicate model, an unknown status). Kept apart from the code above on purpose: that one is a database being down and fixes itself, this one is a file somebody edited and does not. |

## Handling patterns

### Catch by type

```ts
import { QuotaExceededException } from '@adonisjs-lasagna/saas-tenancy/exceptions'

try {
  await quotas.consume(tenant, 'apiRequests', 1)
} catch (err) {
  if (err instanceof QuotaExceededException) {
    return response.tooManyRequests({ quota: err.quota, limit: err.limit })
  }
  throw err
}
```

### Degraded dependencies

When a `fail-closed` dependency is down, `DependencyUnavailableException`
surfaces a clean `503 + Retry-After` instead of a raw driver error. Pair it with
the `DependencyDegraded` event for alerting:

```ts
import emitter from '@adonisjs/core/services/emitter'
import { DependencyDegraded } from '@adonisjs-lasagna/saas-tenancy/events'

emitter.on(DependencyDegraded, ({ payload }) => {
  pager.warn(`dependency ${payload.dependency} degraded on ${payload.operation}`)
})
```

See [Configuration → Resilience](/reference/configuration#resilience-degradation-policy)
for choosing fail-open vs fail-closed per dependency.

### Retry-After aware exceptions

`TenantMaintenanceException`, `TooManyRequestsException`, and
`DependencyUnavailableException` all carry retry hints. Surface them so clients
back off instead of busy-looping.

## Read next

- [Services API](/reference/services); where these exceptions originate.
- [Resilience](/guides/resilience); the policy behind `DependencyUnavailableException`.
- [Troubleshooting](/reference/gotchas); symptoms and fixes when these fire.
