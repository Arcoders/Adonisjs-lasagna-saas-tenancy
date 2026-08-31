---
title: Configuration reference
description: Every config/multitenancy.ts option, with its type, default, and meaning, in one place. Covers the resilience degradation policy, isolation, circuit breaker, quotas, backups, billing, replicas, and doctor thresholds.
---

# Configuration reference

All configuration lives in `config/multitenancy.ts`, wrapped in `defineConfig()`
so TypeScript checks the shape at build time. The stub the installer copies is a
good starting point; this page is the exhaustive reference.

```ts
import { defineConfig } from '@adonisjs-lasagna/saas-tenancy'

export default defineConfig({
  // …see the sections below
})
```

::: tip
`getConfig()` throws until `MultitenancyProvider` has booted. That's the
intended guard. Read config at request or job time, not at module top-level.
:::

## Core

| Key | Type | Default | Meaning |
|---|---|---|---|
| `backofficeSchemaName` | `string` |  | PG schema holding shared/satellite data. |
| `backofficeConnectionName` | `string` |  | Lucid connection used for the backoffice schema. |
| `centralSchemaName` | `string` |  | Schema for central/global (non-tenant) tables. |
| `centralConnectionName` | `string` |  | Lucid connection for the central schema; also the shared connection for `rowscope-pg`. |
| `tenantConnectionNamePrefix` | `string` |  | Prefix for per-tenant Lucid connection names (`<prefix><tenantId>`). |
| `tenantSchemaPrefix` | `string` |  | Prefix for per-tenant schema names (`<prefix><tenantId>`). |
| `schemaCacheTtl` | `number` |  | TTL (seconds) for cached schema-existence probes. |
| `ignorePaths` | `string[]` |  | Request paths that skip tenant resolution (health checks, the Stripe webhook, and so on). |

## Tenant resolution

| Key | Type | Default | Meaning |
|---|---|---|---|
| `resolverStrategy` | `'subdomain' \| 'header' \| 'path' \| 'domain-or-subdomain' \| 'request-data'` |  | How the tenant id is read from the request. |
| `resolverChain` | `Array<string \| TenantResolver>` |  | Ordered resolvers; first hit wins. **Overrides** `resolverStrategy`. Each entry is a built-in name, the name of an instance from `resolvers`, or an inline `TenantResolver`. Unknown names fail at boot. |
| `resolvers` | `TenantResolver[]` |  | Custom `TenantResolver` instances registered at boot so they can be referenced by name in `resolverChain`. |
| `resolver.cache.enabled` | `boolean` | `false` | Opt-in per-process cache of resolved tenants — cuts the steady-state backoffice round-trips per request from two to one. The cached tenant is the SAME instance for every concurrent request: treat it as read-only. See [Performance](/guides/performance). |
| `resolver.cache.ttlMs` | `number` | `10000` | Freshness bound per entry; also the cross-pod staleness bound for a status change (in-process invalidation fires when the matching lifecycle event is emitted). |
| `resolver.cache.maxEntries` | `number` | `10000` | LRU cap on simultaneously-cached tenants per process. |
| `tenantHeaderKey` | `string` |  | Header name read by the `header` resolver. |
| `baseDomain` | `string` |  | Apex domain used to parse subdomains. |
| `requestData.queryKey` | `string` | `'tenant_id'` | Query-string key for the `request-data` resolver. |
| `requestData.bodyKey` | `string` | `'tenant_id'` | Body key for the `request-data` resolver. |

::: warning Always resolve via the helper
Never read the tenant header directly. Call `resolveTenantId(request)`, which
honours `resolverStrategy` and `resolverChain` so a strategy change doesn't
silently bypass your code. See [Troubleshooting](/reference/gotchas).
:::

## Isolation

```ts
isolation: { driver: 'schema-pg' }
```

| Key | Type | Default | Meaning |
|---|---|---|---|
| `isolation.driver` | `'schema-pg' \| 'database-pg' \| 'rowscope-pg' \| 'sqlite-memory'` | `'schema-pg'` | Isolation strategy. |
| `isolation.templateConnectionName` | `string` | `'tenant'` | Connection whose config is cloned per tenant (`schema-pg`/`database-pg`). |
| `isolation.tenantDatabasePrefix` | `string` | `'tenant_'` | Per-tenant database name prefix (`database-pg`). |
| `isolation.rowScopeTables` | `string[]` |  | Tenant-scoped tables (`rowscope-pg`) for `destroy`/`reset`. |
| `isolation.rowScopeColumn` | `string` | `'tenant_id'` | Tenant id column (`rowscope-pg`). |
| `isolation.rowScopeMode` | `'strict' \| 'allowGlobal'` | `'strict'` | `strict` throws on an unscoped query outside `tenancy.run()`. This is the safe default. |
| `isolation.rowScopeRls` | `boolean` | `false` | Acknowledges the PostgreSQL RLS backstop is applied (`--with=rls` migration + `withTenantRls`). Until set, the provider logs a boot warning that bare `rowscope-pg` is convention-isolated. See [rowscope-pg](/guides/data-isolation/rowscope-pg). |
| `isolation.maxTenantConnections` | `number` | `50` | LRU budget for open tenant connections (`schema-pg`/`database-pg`). Keep `cap × pool max` under PG's `max_connections`. |
| `isolation.evictionGracePeriodMs` | `number` | `30000` | A connection touched more recently than this is in-use and never evicted — set above your p99 request duration. |
| `isolation.enforceConnectionCap` | `boolean` | `false` | Turn the LRU budget into a hard cap: refuse new tenant connections with a 503 (`TenantConnectionLimitException`) instead of exceeding it. |
| `isolation.maxTenantConnectionsHardCeiling` | `number?` | unset | Absolute upper bound above `maxTenantConnections`: once the pool reaches it, `connect()` refuses a new tenant connection with a 503 **regardless of `enforceConnectionCap`**, so an availability-favouring pool can never exhaust PG's `max_connections`. **Unbypassable**: unlike the soft cap, operational paths (provisioning, migrations) do *not* bypass it, and bulk/parallel operational paths draw from `operationalConnectionBudget`. Set it generously above the soft cap. |
| `isolation.operationalConnectionBudget` | `number` | `4` | How many connections the bulk/parallel operational paths (migration worker pool, warm pool, satellite migration temp clones) may hold open at once. Kept small so operational work never crowds out request-serving connections; additionally clamped at runtime to `maxTenantConnectionsHardCeiling`, so a parallel/warm operation can never push the pool past the absolute ceiling. |
| `isolation.migrateOnProvision` | `boolean` | `false` | Migrate **and seed** a tenant to head as part of provisioning, before it is marked `active`. Off by default (provision and migrate stay separate lifecycles). With it `true`, `InstallTenant` provisions, fires the provision hooks, then applies all pending migrations and runs the `after:migrate` seeders (via `healTenant`) and only then flips the tenant to `active` — so a UI-created tenant is born fully migrated and can never land in the active-but-unmigrated state that serves 500s and trips the doctor. A migration failure leaves the tenant `failed`, never a half-baked `active`. Idempotent with a separate fleet-migrate step. |
| `isolation.warmPool.enabled` | `boolean` | `false` | **F2 warm pool.** Pre-open connections at boot for the declared hot tenants so their first request skips the cold-connection cliff. Off unless `true`. |
| `isolation.warmPool.count` | `number` | `1` | Connections to pre-open per declared tenant. The absolute ceiling still caps the total. |
| `isolation.warmPool.tenants` | `string[]` | | **Operator-declared** hot-tenant ids to warm. Never derived from request input (so it can't be an attacker-forced warm DoS). Ignored when `selectTenants` is set. |
| `isolation.warmPool.selectTenants` | `() => string[] \| Promise<string[]>` | | Authenticated policy hook returning the tenant ids to warm (e.g. "top N by traffic"), called once at boot in the app's own context. Alternative to a static `tenants` list. |
| `isolation.pgBouncer.mode` | `'auto' \| 'transaction' \| 'session' \| 'off'` | `off` | **F3 PgBouncer awareness.** `auto` never *assumes* transaction pooling (declare `transaction`/`session` explicitly for a confirmed mode); the tenant routing path is transaction-pooling-safe regardless. Detection is informational and never raises a cap or the ceiling. The `pgbouncer` doctor check reports the posture. |
| `isolation.pgBouncer.autoTuneCaps` | `boolean` | `false` | When a transaction-pooling posture is confirmed, allow a conservative auto-tune. Detection may only confirm or tighten, never raise a cap. |

## Resilience (degradation policy)

Decides, per backing dependency, whether an outage fails **open** (skip the
check, stay available) or **closed** (return `503`). Consumed by
`ResilienceService`; emits a `DependencyDegraded` event on every degradation.

```ts
resilience: {
  redis: { quota: 'fail-open', rateLimit: 'fail-closed' },
  observe: true,
}
```

| Key | Type | Default | Meaning |
|---|---|---|---|
| `resilience.redis.quota` | `'fail-open' \| 'fail-closed'` | `'fail-open'` | `QuotaService.consume/track` on a Redis outage. Fail-open returns `0` (no enforcement); fail-closed throws `DependencyUnavailableException`. |
| `resilience.redis.rateLimit` | `'fail-open' \| 'fail-closed'` | `'fail-closed'` | `RateLimitMiddleware` (an explicit per-route `failOpen` option still wins). |
| `resilience.observe` | `boolean` | `true` | Emit `DependencyDegraded` + log + OTel span event on degradation. |
| `resilience.defaultPolicy`, `resilience.redis.cache`, `resilience.redis.metrics` | — | reserved | Typed but **not consulted yet**: the cache bootstrapper and `MetricsService` currently always fail open, and there is no generic default-policy fan-out. Reserved for a future release. |

::: warning Fail-open is silent enforcement loss
`fail-open` for quotas means a Redis outage stops enforcing limits. That's the
right default for availability, but subscribe to `DependencyDegraded` so you
**know** it's happening. Choose `fail-closed` where correctness beats uptime.
:::

## Circuit breaker

| Key | Type | Meaning |
|---|---|---|
| `circuitBreaker.threshold` | `number` | Error-percentage threshold to open. |
| `circuitBreaker.resetTimeout` | `number` | ms in OPEN before probing (HALF_OPEN). |
| `circuitBreaker.rollingCountTimeout` | `number` | ms window for the rolling error stats. |
| `circuitBreaker.volumeThreshold` | `number` | Minimum requests in the window before the breaker can trip. |

Open/closed state is persisted to Redis and **restored on restart** so a
known-down tenant DB isn't hammered with timeouts after a deploy.

## Queue, cache, backup

| Key | Type | Default | Meaning |
|---|---|---|---|
| `queue.tenantQueuePrefix` | `string` |  | BullMQ queue-name prefix per tenant. |
| `queue.defaultConcurrency` | `number` |  | Default worker concurrency. |
| `queue.attempts` | `number` |  | Default job retry attempts. |
| `queue.redis` | `{ host, port, username?, password?, db? }` |  | Dedicated Redis for queues (separate DB from `cache.redis`). |
| `cache.ttl` | `number` |  | Default cache TTL (seconds). |
| `cache.redis` | `{ host, port, username?, password?, db? }` |  | Dedicated Redis for the cache. |
| `backup.storagePath` | `string` |  | Local dir for `.dump` archives + `backup.json` sidecar. |
| `backup.metadataTtl` | `number` |  | TTL (seconds) for backup metadata in Redis. |
| `backup.pgConnection` | `{ host, port, user, password, database }` |  | Connection used by `pg_dump`/`pg_restore`/`psql`. |
| `backup.s3` | `{ enabled, bucket, region, endpoint?, accessKeyId, secretAccessKey }` |  | Optional S3 offload (peer dep `@aws-sdk/client-s3`). |
| `backup.retention` | `BackupRetentionConfig` |  | Tiered retention (`tiers`, `defaultTier`, `getTier`). |
| `backup.lockFailOpenOnDestructive` | `boolean` | `false` | When Redis (the lock layer) is unreachable, destructive ops (restore/clone/import) fail **closed** by default. Set `true` to restore the legacy fail-open behaviour. The read-only `backup` always fails open. |

## Plans & billing

| Key | Type | Default | Meaning |
|---|---|---|---|
| `plans.defaultPlan` | `string` |  | Plan applied when nothing else resolves. |
| `plans.definitions` | `Record<string, { limits: Record<string, number> }>` |  | Named plans and their quota limits. |
| `plans.getPlan` | `(tenant) => string \| undefined` |  | Host callback to resolve a tenant's plan. |
| `plans.storage` | `'config-only' \| 'tenant_plans' \| 'auto'` | `'auto'` | Where the tenant→plan assignment lives. |
| `plans.emitTracked` | `boolean` | `false` | Emit `QuotaTracked` on every `track`/`consume` (enables the Stripe metering bridge). |
| `billing` | `BillingConfig` |  | Stripe satellite. See the [Billing](/guides/satellites/billing) page for the full block. |

## Impersonation, maintenance, soft delete

| Key | Type | Default | Meaning |
|---|---|---|---|
| `impersonation.secret` | `string` |  | HMAC secret (≥ 32 chars). Without it, `start()` throws. |
| `impersonation.defaultDuration` | `number` | `900` | Session length (seconds, min 60). |
| `impersonation.maxDuration` | `number` | `86400` | Hard upper bound (seconds). |
| `impersonation.headerName` | `string` | `x-impersonation-token` | Header read by the middleware. |
| `impersonation.cookieName` | `string` | `__impersonation` | Cookie fallback name. |
| `maintenance.defaultMessage` | `string` |  | Default body for `TenantMaintenanceException`. |
| `maintenance.retryAfterSeconds` | `number` | `600` | `Retry-After` on the 503. |
| `maintenance.bypassToken` / `bypassHeader` | `string` | `x-tenant-bypass-maintenance` | Shared-secret bypass. Rotate often. |
| `softDelete.retentionDays` | `number` | `30` | Days a soft-deleted tenant's schema survives before `tenant:purge-expired` drops it. |

## Doctor thresholds

`doctor` overrides the built-in `tenant:doctor` check thresholds (all optional):
`queueStalledMinutes` (10), `replicaLagWarnSeconds` (30), `replicaLagErrorSeconds`
(120), `longQueryWarnSeconds` (30), `longQueryErrorSeconds` (120),
`poolSaturationWarnRatio` (0.9).

`includeQueryText` (default `false`) controls whether the `long_running_queries`
check puts the **raw SQL text** of a slow query in its diagnosis `meta`. It is off
by default because that text can carry another tenant's secrets or PII as SQL
literals, and the Doctor report is reachable over HTTP at the admin
`/health/report` surface; off, the check emits only a non-reversible
`queryFingerprint` so operators can still correlate queries. Turn it on only for
trusted local CLI diagnosis.

## Routing, scheduling, onboarding, hooks

| Key | Type | Default | Meaning |
|---|---|---|---|
| `routing.autoLoad` | `boolean` | `true` | Auto-import `start/tenant.ts` and `start/universal.ts` after the router macros install. |
| `routing.tenantRoutesFile` | `string` | `'tenant.ts'` | Filename inside `start/` for tenant routes. |
| `routing.universalRoutesFile` | `string` | `'universal.ts'` | Filename inside `start/` for universal routes. |
| `maintenanceSchedule.backupHour` | `number` |  | Hour of day (UTC) the host's scheduler should run backups at. |
| `maintenanceSchedule.migrateAllHour` | `number` |  | Hour of day (UTC) for whole-fleet migrations. |
| `onboarding.wizardTtl` / `onboarding.wizardKeyPrefix` | `number` / `string` |  | Cache TTL and key prefix for an onboarding-wizard flow, if your app uses one. |
| `hooks` | `DeclarativeHooks` |  | Lifecycle callbacks (`beforeProvision`, `afterMigrate`, …). See [Hooks](/reference/hooks). |

## Plugin platform

Caps and tuning for the [plugin platform](/guides/plugins) (the `definePlugin`
facade and its request-path seams). The whole block is optional; omit it to run
the plugin surfaces uncapped with the default authorizer deadline.

```ts
plugins: {
  limits: {
    maxAuthorizers: 16,
    maxMiddleware: 16,
    maxCapabilities: 64,
    authorizerDeadlineMs: 1000,
  },
}
```

| Key | Type | Default | Meaning |
|---|---|---|---|
| `plugins.limits.maxAuthorizers` | `number` | unlimited | Cap on registered tenant-access authorizers. |
| `plugins.limits.maxMiddleware` | `number` | unlimited | Cap on registered plugin route middleware. |
| `plugins.limits.maxCapabilities` | `number` | unlimited | Cap on provided capabilities. |
| `plugins.limits.authorizerDeadlineMs` | `number` | `1000` | Response deadline (ms) for a single plugin authorizer before it is treated as a DENY (fail-closed). A deadline, not cancellation. |

The `max*` caps are **fail-closed and enforced once at boot**: after every plugin
has registered, a surface whose count exceeds its cap aborts the deploy with a
`PluginBootException`, so a runaway or hostile plugin can't quietly bloat the
per-request chain. An omitted cap means unlimited (byte-identical to the pre-cap
behavior). A cap of `0` (or a negative / non-finite value) is a config mistake and
fails boot via the bounds check.

## Read replicas

```ts
tenantReadReplicas: { hosts: [{ host: 'replica-1' }], strategy: 'sticky' }
```

| Key | Type | Default | Meaning |
|---|---|---|---|
| `tenantReadReplicas.hosts` | `{ host, port?, user?, password?, name? }[]` |  | Pool of read replicas. |
| `tenantReadReplicas.strategy` | `'round-robin' \| 'random' \| 'sticky'` | `'round-robin'` | How a replica is chosen per request. |
| `tenantReadReplicas.connectionSuffix` | `string` | `'_read'` | Suffix for the registered replica connection name. |
| `tenantReadReplicas.maxReplicaConnections` | `number` | `50` | Separate LRU budget for replica connections (they multiply by host). |

::: warning No automatic lag failover
Replica selection does **not** check lag or health. Reads can be stale, and a
down replica isn't auto-skipped. Route latency-sensitive reads to the primary,
or add your own health gate. See [Troubleshooting](/reference/gotchas).
:::

## WebSockets

Read by the `@adonisjs-lasagna/websockets` satellite from the `websockets` block, and
validated at boot. The core never reads it; apps without the satellite omit it. See the
[WebSockets satellite](/guides/satellites/websockets) for the full guide.

| Key | Type | Default | Meaning |
|---|---|---|---|
| `websockets.path` | `string` | socket.io default (`/socket.io`) | Mount path for the socket.io endpoint. |
| `websockets.cors` | `ServerOptions['cors']` |  | Passed straight to socket.io's `cors` option. |
| `websockets.handshake.authKey` | `string \| false` | `'tenantId'` | Key read from `handshake.auth`; `false` disables this source. |
| `websockets.handshake.headerKey` | `string \| false` | core `tenantHeaderKey` | Header read for the tenant id; `false` disables. |
| `websockets.handshake.queryKey` | `string \| false` | `false` | Query-param read for the tenant id; set a name to enable. |
| `websockets.handshake.subdomain` | `boolean` | `false` | Derive the tenant from the leftmost `Host` label. |
| `websockets.handshake.baseDomain` | `string` |  | Base domain stripped when `subdomain` is on. |
| `websockets.authorize` | `(socket, tenant) => boolean \| Promise<boolean>` |  | Optional handshake gate; a falsy return (or throw) rejects the connection. |

## AI

Read by the `@adonisjs-lasagna/ai` satellite from the `ai` block, and validated at boot;
a malformed shape aborts the deploy through `guard.ai_config_invalid` rather than failing
on the first request. The core never reads it; apps without the satellite omit it. This
table is the complete key surface. The [AI satellite guide](/guides/satellites/ai) teaches
the workflows, [AI tools](/guides/satellites/ai-tools) covers the tool block in depth, and
[AI security](/guides/satellites/ai-security) covers the threat model behind the postures.

| Key | Type | Default | Meaning |
|---|---|---|---|
| `ai.preset` | `'hardened' \| 'balanced'` | absent | A named set of blocks, expanded by `defineAiConfig` and then removed. Anything you write explicitly wins field by field, and absent the key the behaviour is exactly the same as today. `hardened` sets `ai.injection.onError` to `'closed'`, `ai.injection.scanRetrieved` to `true`, and `ai.outputDlp.detectors` to all five built-in detectors; `balanced` sets nothing and exists so you can write down that you chose today's posture. Only works through `defineAiConfig`: written into a bare object literal it aborts the boot. |
| `ai.allowedProviders` | `string[]` | required | Per-tenant default-deny allow-list. A registered provider is never auto-enabled. |
| `ai.defaultProvider` | `string` | `'claude'` | The provider a tenant streams through. Must appear in `allowedProviders`. |
| `ai.claude` / `ai.deepseek` / `ai.kimi` | `AIProviderConfig` | | Built-in provider blocks. Required when that provider is allow-listed. |
| `ai.<provider>.apiKey` | `string` | required | The credential. Never logged, never in a prompt, never in an error. |
| `ai.<provider>.baseUrl` | `string` | vendor default | BYOK or self-hosted endpoint. Must be HTTPS on a public address, and is IP-pinned by the SSRF guard on every call, **unless** its origin is declared in `ai.selfHosted.origins`. |
| `ai.<provider>.defaultModel` | `string` | the adapter's built-in | Model used when the request names none. |
| `ai.<provider>.allowedModels` | `string[]` | | Per-provider model allow-list, default-deny when set. |
| `ai.<provider>.apiVersion` | `string` | vendor default | Wire API version header, where the vendor has one. |
| `ai.selfHosted` | `AISelfHostedConfig` | absent | Model endpoints you run yourself. Absent means every AI egress stays pinned, exactly as before. |
| `ai.selfHosted.origins` | `string[]` | required in the block | Exact origins (`scheme://host[:port]`, nothing after the host), matched whole with no wildcard or suffix rule. An endpoint whose origin is listed may be plain HTTP on a private or loopback address; everything else must be public HTTPS. Max 16. |
| `ai.heartbeatMs` | `number` | `15000` | SSE heartbeat. Keep it below any upstream proxy idle timeout. |
| `ai.timeoutMs` | `number` | none | Response deadline for one streamed call. |
| `ai.maxTokens` | `number` | `1024` | Default per-request output cap, and the reservation worst case. |
| `ai.maxPromptChars` | `number` | `32000` | Bound on the combined request `messages[].content`. |
| `ai.idempotencyTtlMs` | `number` | `60000` | How long a completed response stays replayable. Capped at 5 minutes. This is the knob, not the retention bound: an answer held for human review is written with its own lifetime, derived from the confirmation token's, so the longest any AI-cached bytes survive a purge is **6 minutes** (`AI_MAX_RESIDUAL_TTL_MS`). Lowering this value shortens ordinary replays and does not shorten a review hold. |
| `ai.rateLimit` | `{ limit, windowSeconds }` | | Per-tenant, per-provider-key request rate. A different rail from the token budget. |
| `ai.semanticCache` | `{ enabled, ttlMs? }` | | The SHARED answer cache: one tenant's answer served to the next person who asks the same question. Absent means off. |
| `ai.semanticCache.enabled` | `boolean` | | Required, with no default. Writing the block is not the same as asking for answer sharing, so the boot check refuses a block that does not say. |
| `ai.semanticCache.ttlMs` | `number` | `120000` | How long a shared answer stays servable, which is the staleness window. Capped at 5 minutes, and by the 6-minute `AI_MAX_RESIDUAL_TTL_MS` at the moment of the write. |
| `ai.authorizeAIAccess` | `(ctx, tenant) => boolean` | | The AI membership gate. Routes refuse to mount without it unless acknowledged. |
| `ai.acknowledgeNoMembershipGate` | `boolean` | `false` | Explicitly mount without a membership gate. Stays visible in the doctor report. |
| `ai.resolvePrincipal` | `(ctx) => string \| number \| null` | `@adonisjs/auth` user id | The stable per-user id idempotency, audit and memory all bind to. |
| `ai.acknowledgeUnbudgetedAiTokens` | `boolean` | `false` | Accept running with no `aiTokens` budget. Silences the boot warning, not the check. |
| `ai.acknowledgeUnscopedRetrieval` | `boolean` | `false` | Accept tenant-wide retrieval with no per-user document ACL. |
| `ai.purgeStatementTimeoutMs` | `number` | connection default | Per-batch `statement_timeout` for the compliance purge. Not a wall clock on the erasure. |
| `ai.residency` | `ResidencyResolver` | | Per-tenant data-residency posture, enforced before any spend. |
| `ai.compliance` | `AIComplianceConfig` | | The regulation-as-data policy engine. Absent means inert. Adding a country or a norm is a profile entry here, never a library release. |
| `ai.compliance.profiles` | `RegulatoryProfile[]` | required | Host-authored regulatory profiles. At most 64; walked per request, so the bound is deliberate. |
| `ai.compliance.applicableProfiles` | `(tenant, ctx) => string[]` | required | Which profile ids govern this tenant. Fail-closed: a throw, a malformed return or an unknown id refuses the egress. |
| `ai.compliance.now` | `() => Date` | wall clock | Clock seam, so effective-date evaluation is deterministic and testable. |
| `ai.compliance.resolverTimeoutMs` | `number` | `2000` | Deadline for `applicableProfiles`. Ceiling 30000. A hanging resolver degrades to a refusal, never to a stuck request. |
| `ai.compliance.profiles[].id` | `string` | required | Unique profile id, referenced by `applicableProfiles`. |
| `ai.compliance.profiles[].manifestVersion` | `number` | required | Capability-manifest version the profile was authored against. A NEWER one is refused at boot; an older one is accepted. |
| `ai.compliance.profiles[].obligations` | `Obligation[]` | required | The rules in this profile. Non-empty, at most 512. |
| `ai.compliance.profiles[].obligations[].id` | `string` | required | Unique within the profile; it is what the audit guard names when this obligation refuses. |
| `ai.compliance.profiles[].obligations[].framework` | `string` | required | Free string, e.g. `gdpr`. Joined with `citation` into the `<framework>:<citation>` report token, so `tenant:compliance:report --framework=<x>` filters on it. May not contain `:`. |
| `ai.compliance.profiles[].obligations[].citation` | `string` | required | The article or control reference within that framework. |
| `ai.compliance.profiles[].obligations[].title` | `string` | required | Human title, shown as the generated control's title. |
| `ai.compliance.profiles[].obligations[].requires` | `{ capability, params? }[]` | required | Capability ids from the manifest. Non-empty; an unknown id is a boot abort. Run `tenant:ai:compliance:capabilities` for the list. |
| `ai.compliance.profiles[].obligations[].effectiveFrom` | `string` (ISO date) | inception | Start of the half-open in-force window `[from, until)`. |
| `ai.compliance.profiles[].obligations[].effectiveUntil` | `string` (ISO date) | indefinite | End of the window, exclusive. A rule changing mid-year is two entries side by side. |
| `ai.compliance.profiles[].obligations[].severity` | `'mandatory' \| 'advisory'` | `'mandatory'` | `advisory` is evaluated and reported but never refuses, which is how a future rule is rehearsed against real traffic. |
| `ai.redactOutput` | `RedactOutput` | | Host output-redaction hook. Defense-in-depth, never the isolation control. Its `chunk` is `overlap + fragment`, so it can see across the fragment seam. |
| `ai.outputDlp` | `AIOutputDlpConfig` | | Built-in output detectors and the sliding inspection window. Absent means no built-in detector runs. |
| `ai.outputDlp.detectors` | `AiDlpDetector[]` | required | Which built-ins run: `pan-luhn`, `iban-mod97`, `private-key-block`, `jwt`, `aws-access-key-id`. Opt-in by naming; an unknown name is a boot abort. |
| `ai.outputDlp.onMatch` | `'mask' \| 'block' \| 'observe'` | `'block'` | What a match does. `'observe'` is the rollout mode: it counts and enforces nothing. |
| `ai.outputDlp.overlapChars` | `number` | `256` | Characters of already-emitted output carried into the next fragment. Ceiling 4096. Governs the window around `ai.redactOutput` too. |
| `ai.embedding` | `AIEmbeddingConfig` | | The vector-store block. Present when the host opts into embeddings. |
| `ai.embedding.provider` | `string` | required | The embedding backend name. |
| `ai.embedding.dimension` | `number` | `1536` | Must match the migrated `vector(N)` column. |
| `ai.embedding.maxEmbeddingTokens` | `number` | `512` | Worst-case tokens reserved per chunk. |
| `ai.embedding.maxChunkChars` | `number` | `8000` | Bound on one inline chunk. |
| `ai.embedding.maxBatchChunks` | `number` | `64` | Bound on chunks per ingest request. |
| `ai.embedding.maxMetadataBytes` | `number` | `4096` | Bound on the per-row non-PII metadata. |
| `ai.embedding.ingestionMaxBytes` | `number` | `1048576` | Byte cap on a fetched `sourceUrl` document, enforced while streaming. |
| `ai.embedding.ingestionTimeoutMs` | `number` | `10000` | Deadline for that fetch. |
| `ai.embedding.authorizeIngestion` | hook | | Per-request ingestion gate. Fail-closed when absent. |
| `ai.embedding.encryptContent` | `boolean` | `false` | Seal the `content` column at rest. Requires the crypto satellite. |
| `ai.embedding.encryptMetadata` | `boolean` | `false` | Seal `metadata` too, which disables metadata-scoped retrieval. |
| `ai.embedding.ingestion` | `AIIngestionConfig` | | The async ingestion offload. Absent is today's behavior byte for byte. |
| `ai.embedding.ingestion.enabled` | `boolean` | `false` | Queue a `sourceUrl` ingest (202 + `{ jobId }`) instead of running it in the request. A body carrying both `sourceUrl` and `input` is then a 400. |
| `ai.embedding.ingestion.maxDocuments` | `number` | `25` | How many documents one batched ingest (`{ items: [...] }`) may name. Hard ceiling 200. The submit reserves budget and writes an audit intent row per document, so this is the multiplier on both. |
| `ai.retrieval` | `AIRetrievalConfig` | | The RAG block. |
| `ai.retrieval.retrievalFilter` | `RetrievalFilter` | | The per-user document ACL. Fail-closed when absent and unacknowledged. |
| `ai.retrieval.defaultLimit` | `number` | `8` | Matches returned when the request names no limit. |
| `ai.retrieval.maxLimit` | `number` | `50` | Ceiling on the requested match count. |
| `ai.retrieval.maxQueryChars` | `number` | `4000` | Bound on the query text. |
| `ai.retrieval.maxContextItems` | `number` | `8` | Retrieved chunks folded into a RAG chat. |
| `ai.retrieval.maxContextChars` | `number` | `8000` | Char budget for that fenced context block. |
| `ai.memory` | `AIMemoryConfig` | | Conversation memory. Absent leaves chat stateless. |
| `ai.memory.maxTurns` | `number` | `20` | Prior exchanges replayed into the context. |
| `ai.memory.maxChars` | `number` | `8000` | Char budget for the replayed block. |
| `ai.memory.ttlMs` | `number` | `86400000` | Sliding TTL, refreshed each turn. |
| `ai.memory.encryption` | `'app-key' \| 'tenant-dek'` | `'app-key'` | At-rest key strategy. `tenant-dek` requires the crypto satellite. |
| `ai.audit` | `AIAuditConfig` | on | The append-only audit block. |
| `ai.audit.enabled` | `boolean` | `true` | Set `false` to opt out. Audit is fail-closed while on. |
| `ai.audit.authorizeAudit` | hook | | Gate on the audit read API. |
| `ai.audit.anomaly` | `AIAnomalyConfig` | | Guard-trip velocity watcher. |
| `ai.audit.anomaly.windowMs` | `number` | `60000` | Sliding window trips are counted over. |
| `ai.audit.anomaly.threshold` | `number` | `20` | Trips in one window that fire `guard.ai_anomaly`. |
| `ai.audit.onAnomaly` | `(summary) => void` | | Host callback for that breach. Content-free summary. |
| `ai.audit.verify` | `{ schedule? }` | | Scheduling hints for the chain-verify command. |
| `ai.audit.replication` | `AIAuditReplicationConfig` | | Off-site replication of the audit chain. Absent leaves it in this database only. |
| `ai.audit.replication.sink` | `(batch) => Promise<{ receipt }>` | | Your destination. Driven by `tenant:ai:audit:replicate`, never by a request. |
| `ai.resilience` | `AIResilienceConfig` | | Per-operation failure policy for the request-path Redis reads. |
| `ai.resilience.memory` | `{ policy }` | `fail-open` | A lost history degrades gracefully, bounded by the TTL. |
| `ai.resilience.idempotency` | `{ policy }` | `fail-open` | A skipped replay is safe. |
| `ai.resilience.rateLimit` | `{ policy }` | `fail-closed` | A blind cost limiter must not pass. |
| `ai.resilience.companion` | `{ policy }` | `fail-closed` | Companion session reads and writes. Fail-closed costs nothing here: the whole feature is Redis-resident, so failing open would pretend to serve a session whose state is gone. An outage answers `companion_unavailable`. |
| `ai.injection` | `AIInjectionConfig` | | Input-side prompt-injection detection. Defense-in-depth, never the boundary. |
| `ai.injection.classifier` | `InjectionClassifier` | | Host classifier. A `block` verdict refuses with 400 before any spend. |
| `ai.injection.onError` | `'open' \| 'closed'` | `'open'` | What a classifier's own failure does. |
| `ai.injection.scanRetrieved` | `boolean` | `false` | Also scan retrieved RAG content as an input turn. |
| `ai.providerCircuit` | `AIProviderCircuitConfig` | on | The provider-health breaker over LLM and embedding egress. |
| `ai.providerCircuit.enabled` | `boolean` | `true` | Master switch. Off means a dead vendor is dialed on every request. |
| `ai.providerCircuit.windowMs` | `number` | `60000` | Sliding window both rates are measured over. Ceiling 600000. |
| `ai.providerCircuit.volumeThreshold` | `number` | `20` | Observations required before either arm may trip. |
| `ai.providerCircuit.errorRateThreshold` | `number` | `0.05` | Failure fraction that opens it. A fraction, not a percentage. |
| `ai.providerCircuit.slowTtfbMs` | `number` | `10000` | Time to FIRST fragment above which a call counts as slow. |
| `ai.providerCircuit.slowRateThreshold` | `number` | `0.5` | Fraction of the window that must be slow before the latency arm opens it. |
| `ai.providerCircuit.openMs` | `number` | `30000` | How long it refuses before admitting one probe. Ceiling 600000. |
| `ai.providerCircuit.reroute` | `boolean` | `false` | Allow an open circuit to re-route, re-entering the whole gate chain. |
| `ai.providerCircuit.rerouteResolver` | `(tenant) => boolean \| Promise<boolean>` | — | Per-tenant consent that narrows `reroute`. Absent means every tenant may be re-routed. A throw, a timeout (1s) or a non-`true` answer means no. |
| `ai.cost` | `AICostConfig` | | The currency cost governor. Absent means inert: no estimate, no cost hold, no headers. |
| `ai.cost.priceBook` | `ModelPriceResolver` | required | Host price lookup per `(provider, model)`. `null` is a fail-closed 402, never a free pass. |
| `ai.cost.priceBook.inputMicrosPerKToken` | `number` | required | Micros per 1000 prompt tokens. Micros because input runs around three millionths of a unit per token and in cents every ordinary request rounds to zero; integers because the quota rail floors, so a fraction would be truncated somewhere nobody can see. |
| `ai.cost.priceBook.outputMicrosPerKToken` | `number` | required | Micros per 1000 completion tokens. Zero for an embedding model. |
| `ai.cost.priceBook.requestMicros` | `number` | `0` | A flat per-call charge, for a vendor that has one. |
| `ai.cost.priceBook.imagePixelsPerToken` | `number` | | Pixels per input token, for a model that accepts images. A picture is priced off `width × height`, never off its bytes: estimating from base64 length overshoots by orders of magnitude and refuses tenants on `over_budget` who have spent nothing. A model sent an image with no divisor here is refused 402 `cost_price_unknown`, because the alternative is spending at a rate nobody stated. |
| `ModelPrice.imagePixelsPerToken` | `number` | | Pixels per input token for a vision model. A request carrying an image against a price without it is a 402: an image is priced by area, never by byte count. |
| `ai.cost.currency` | `string` | required | Opaque accounting label ('USD', 'MAD'). Printed, never converted. |
| `ai.cost.maxRequestMicros` | `number` | | Hard per-request ceiling in micros, checked before any reservation. A request that may make several calls (an extraction’s re-asks, a tool loop’s rounds) is measured across all of them. |
| `ai.cost.softThresholdRatio` | `number` | `0.8` | Budget fraction past which responses carry a warning header. Refuses nothing. |
| `ai.cost.charsPerTokenEstimate` | `number` | `4` | Input-token estimator divisor. Raising it is a boot abort: it under-reserves. |
| `ai.cost.acknowledgeUnbudgeted` | `boolean` | `false` | Accept a configured governor with no `aiCostMicros` budget. Otherwise a boot abort. |
| `ai.models` | `AIModelsConfig` | | The host-owned model catalog. Absent means no capability routing: the provider allow-list decides and a request runs against the provider's `defaultModel`, exactly as it did before this block existed. |
| `ai.models.catalog` | `ModelCatalogResolver` | required | Host lookup of which models this tenant has and what each can do. Run under a deadline and raced, so a resolver that ignores its signal cannot hold the request. A throw, an overrun or a shape the package cannot read is a refusal, never a guess. |
| `ai.models.catalog.contractVersion` | `number` | | The seam version the resolver was written against. A version newer than the satellite implements aborts boot rather than reading half a contract. |
| `ai.models.resolverTimeoutMs` | `number` | `2000` | Deadline for the catalog resolver. Ceiling 30000. Paid before anything is chosen, reserved or dialed. |
| `ai.models.tasks` | `Record<string, AITaskDeclaration>` | | The task vocabulary this deployment offers. A task names what a request is for and states what that demands of a model. The names are yours: an accounting product's tasks and a legal product's have nothing in common, so there is no enumeration here to work around. A task named after an operation (`chat`, `extract`, `embedding`, `retrieval`) states what every request of that kind needs. Ceiling 64 tasks, 64 characters a name. |
| `ai.models.tasks.<name>.requires` | `string[]` | | Capabilities a model must declare to serve this task, matched by string equality against `ai.models.catalog[].capabilities`. Absent or empty is a real declaration: the task narrows nothing and exists so a request can name what it is doing. Ceiling 16, and the same capability twice is a boot abort rather than a silent dedupe. |
| `ai.models.route` | `AIModelRouteConfig` | | How the router ranks the models that survived its four filters. |
| `ai.models.route.order` | `string[]` | `['preference']` | The tie-breaks, in the order they apply: `preference` (the order of your catalog), `status` (`active` before `deprecated`), `context` (larger `maxInputTokens` first, an entry declaring none is neutral), `capabilities` (fewer declared capabilities first, i.e. the least capable model that still qualifies). Catalog order is appended as the final tie-break whatever you write, so ranking is a total order. There are no weights and no `cost` criterion: you wrote the price book, so the order of your catalog is where you say which model you would rather pay for. An unknown name or a repeat aborts boot. |
| `ai.models.catalog[].id` | `string` | required | The model id exactly as it goes on the wire. This is the string a request names. |
| `ai.models.catalog[].provider` | `string` | required | Which registered provider dials it. Still subject to the provider allow-list and to residency. |
| `ai.models.catalog[].capabilities` | `string[]` | required | What the model can do, in your own vocabulary. Matched by string equality against what a task asks for. Two names the library derives on its own: `vision` for a request carrying images, `tools` for one carrying tools. |
| `ai.models.catalog[].maxInputTokens` | `number` | | The context window. Absent means unstated, and the router does not invent a bound nobody declared. |
| `ai.models.catalog[].maxOutputTokens` | `number` | | The most output this model produces. A request asking for more is bounded to it. |
| `ai.models.catalog[].acceptedFormats` | `string[]` | | Image media types this model accepts. Absent means whatever the image gate's own signature table admits. |
| `ai.models.catalog[].status` | `'active' \| 'preview' \| 'deprecated' \| 'sunset'` | required | Where the model is in its life. `preview` is reached only by name, `deprecated` warns, `sunset` stops being a candidate on its date. |
| `ai.models.catalog[].statusOn` | `string` | | The `YYYY-MM-DD` the status takes effect. A sunset dated ahead stays dialable until then, which is what turns a vendor's retirement into a window instead of an outage. |
| `ai.vision` | `AIVisionConfig` | | Image input. Absent means a request carrying a picture is refused: fail-closed by omission, not by a flag. |
| `ai.vision.preparer` | `ImagePreparer` | | Host seam that resizes, re-encodes, applies EXIF orientation and strips metadata. Contract only; `sharp` stays in the host. |
| `ai.vision.prepareTimeoutMs` | `number` | `8000` | Deadline for the preparer. Ceiling 60000. |
| `ai.vision.maxImageBytes` | `number` | `4194304` | Bound on one image, in bytes of the original upload. Ceiling 16 MiB. |
| `ai.vision.maxImagesPerRequest` | `number` | `4` | Bound on images per request. Ceiling 20. |
| `ai.vision.maxImageBytesPerRequest` | `number` | `8388608` | Bound on the COMBINED image bytes of one request. Ceiling 32 MiB. |
| `ai.vision.minImageLongEdgePx` | `number` | `512` | Minimum long edge for an image to be worth a call. Ceiling 8192. |
| `ai.vision.signatures` | `AIImageSignature[]` | | Extra format signatures, checked before the built-in table. How a host accepts AVIF without a release. |
| `ai.vision.signatures[].mediaType` | `string` | required | The media type these bytes mean, lower case (`image/avif`). |
| `ai.vision.signatures[].match` | `AIImageSignatureClause[]` | required | Every clause must match for the signature to. A list rather than one prefix because a container format needs more than one: WEBP is `RIFF` at offset 0 and `WEBP` at offset 8, and a single-prefix table would either miss it or accept every RIFF file, audio included. |
| `ai.vision.signatures[].match[].offset` | `number` | required | Byte offset the clause reads from. |
| `ai.vision.signatures[].match[].hex` | `string` | required | Hex bytes expected there (`89504e47`). Case-insensitive, and whitespace is ignored so a long signature stays readable. |
| `ai.vision.models` | `string[]` | `[]` | The models this host declares can see, by exact id. A request carrying images against any other model is a 403. Empty means none: vision is off by omission, and a picture sent to a text model comes back as invented fields rather than an error. |
| `ai.documents` | `AIDocumentsConfig` | | Multi-page documents (PDF and friends), read through a host seam. Absent means a document that is not already an image is refused: this package has no parser and will not guess at one. |
| `ai.documents.paginator` | `DocumentPaginator` | | Host seam that turns a document into ordered pages, each text or image. Contract only; **no PDF parser ever goes into this package** — doing it well means a parser, and a parser is one of the larger attack surfaces a program can own. |
| `ai.documents.maxPages` | `number` | `10` | Bound on pages read from one document. Ceiling 200. A money bound before a performance one: every page is prompt, and an image page is priced by area. |
| `ai.documents.maxPageChars` | `number` | `20000` | Bound on characters of ONE text page. Ceiling 200000. "One page" is a claim about structure, not size. |
| `ai.documents.maxDocumentChars` | `number` | `120000` | Bound on characters the whole document may contribute. Ceiling 2000000. |
| `ai.documents.paginateTimeoutMs` | `number` | `15000` | Deadline for the paginator, raced rather than delegated. Ceiling 120000. |
| `ai.companion` | `AICompanionConfig` | | The companion device session: a phone contributes one payload to a session a desktop already has open. Absent means the routes are never mounted, which is the fail-closed default for the only surface in this package a request reaches without your auth chain. |
| `ai.companion.enabled` | `boolean` | `false` | Whether the companion routes mount at all. Listing `companion` in `multitenancyAiRoutes({ operations })` says this deployment CAN serve it; this says it does. |
| `ai.companion.authorizeHandoff` | `CompanionHandoffAuthorizer` | | Your policy on one phone handoff, run after the token is burned and the session read, so it is handed a session that exists and the owner it belongs to. `false` refuses; a throw or an overrun is a refusal, never a 500. Required unless you acknowledge its absence, because the handoff runs outside the membership gate every other AI route sits behind. |
| `ai.companion.acknowledgeNoCompanionGate` | `boolean` | `false` | State, deliberately, that the pairing token alone authorizes a handoff. Without it and without `authorizeHandoff`, mounting refuses at boot. |
| `ai.companion.acceptedMediaTypes` | `string[]` | | Media types a payload may be, by DETECTED type: the leading bytes decide and the declared content type is never believed. Absent accepts every format the package can name, which is the built-in table plus `ai.vision.signatures`. |
| `ai.companion.sessionTtlMs` | `number` | `300000` | How long a session stays open. Ceiling 360000, which is the published retention bound for everything this package writes, not a second number. |
| `ai.companion.tokenTtlMs` | `number` | `120000` | How long the pairing token is spendable. Ceiling 300000, and validated to stay strictly below the resolved session TTL: a token that outlives its session is a credential for a key that is already gone. |
| `ai.companion.maxStreamsPerUser` | `number` | `2` | Concurrent companion streams one principal may hold, counted across replicas. Two rather than one so a page reload is not refused while the old socket closes. Ceiling 8. |
| `ai.companion.payloadMaxBytes` | `number` | `262144` | Bytes one payload may carry, before base64. Ceiling 1048576. |
| `ai.companion.handoffPerMinute` | `number` | `12` | Hits per minute the phone's POST accepts, per tenant and session. It bounds the only unauthenticated write surface here, and it is what makes the token-invalid guard worth alerting on: an alarm anyone can hold on permanently is not a detection control. Ceiling 240. |
| `ai.extract` | `AIExtractConfig` | | Structured output. Absent means the defaults, which already validate every answer against its schema. |
| `ai.extract.schemas` | `Record<string, ExtractSchema>` | | The extractions this deployment offers, by name. A request names one; it never carries a schema of its own, so a tenant cannot decide the shape of the ask, the size of the answer or the cost of the call. Each is compiled once at boot, and a malformed declaration fails start-up rather than a tenant's first document. Absent or empty leaves `POST /ai/extract` unmounted. |
| `ai.extract.prompt` | `AIExtractPromptTurn[]` | | The instructions an extraction leads with: document families, formats, the vocabulary a field name means in this business. Authored as turns, roles included, so the satellite splices the host's own turns instead of writing a system prompt (I4). Static data, never a function: a preamble computed per request could carry one tenant's document into another tenant's instructions. Bounded at 8 turns and 16384 characters. |
| `ai.extract.inspectBody` | `boolean` | `false` | Whether the output DLP detectors also inspect an extraction body. Off by default: the tenant declared the schema, so masking the fields it asked for returns nothing usable. What replaces it is an audit note of field names and confidence that structurally cannot carry values. Set it only when a regulator requires inspection, and expect masked extractions. Visible to a compliance profile as `extraction.body.dlp`. |
| `ai.extract.parseOutput` | `OutputParser` | | The host's own output validator, for a schema the shipped subset cannot express. Supersedes the subset checker; never supersedes the exactness rule. |
| `ai.extract.parseTimeoutMs` | `number` | `2000` | Deadline for `parseOutput`. Ceiling 30000. |
| `ai.extract.maxRepairAttempts` | `number` | `1` | Re-asks on top of the first attempt when an answer does not validate. Ceiling 3; zero is a real posture, since every re-ask is a whole priced call. |
| `ai.extract.maxOutputChars` | `number` | `32768` | Bound on the raw answer text, applied before it is parsed. Ceiling 262144 — but **86016 once any `ai.extract.review` rule is declared**, because a held answer is embedded in a store entry as a JSON string and the store caps that entry at 256 KB. Boot refuses a configuration above the applicable ceiling rather than letting every document be extracted, paid for and then refused. |
| `ai.extract.resolveReference` | `AIReferenceResolver` | | Says whether an identifier the model read off a document actually exists. Every field a schema marks `x-ref` is looked up through it, and one that does not resolve refuses the extraction rather than shipping an answer nobody can act on. Absent, `x-ref` marks are inert: without a resolver there is no fact to fail closed against. |
| `ai.extract.maxReferences` | `number` | `16` | How many references one answer may carry. Ceiling 64. An answer over it is refused rather than truncated, because resolving a prefix would report that everything resolved about an answer nobody finished checking. |
| `ai.extract.referenceConcurrency` | `number` | `4` | How many lookups run at once. Ceiling 16. A dial on the load this seam puts on **your** database, which is why the satellite owns the fan-out instead of handing a resolver the whole list. |
| `ai.extract.referenceTimeoutMs` | `number` | `2000` | Total deadline for resolving every reference on one answer, not per lookup. Ceiling 30000. Per-lookup multiplied by the budget is the real worst case, and it is what a client waits through. |
| `ai.extract.predicates` | `AIFieldPredicate[]` | | Cross-field rules over the whole extracted object, the check a schema cannot make ("the lines add up to the total"). Each rule declares `onFail: 'block' \| 'warn'`; there is no default, because assuming either one ships a rule its author meant the other way. Ceiling 32 rules, since every one runs on every extraction it applies to. |
| `ai.extract.predicateTimeoutMs` | `number` | `2000` | Total deadline for running every applicable rule on one answer, not per rule. Ceiling 30000. A set that does not finish cannot say anything about the answer, so it refuses. |
| `ai.extract.review` | `AIExtractReviewRule[]` | | Which answers a person has to see before they ship. A rule declares `when` (true means this one needs a human) and `summarize`, the one line that person reads. A rule that fires does not refuse the extraction: the answer is HELD, the response is a `428` carrying that sentence and a signed token, and re-sending with the token in `X-Ai-Extract-Confirmation` returns the held answer without calling the model again. Ceiling 32 rules. |
| `ai.extract.reviewTimeoutMs` | `number` | `2000` | Total deadline for deciding whether one answer needs a person, not per rule. Ceiling 30000. Its own number rather than `predicateTimeoutMs`: a rule that hangs must not decide the verdict for a rule of the other kind. |
| `ai.tools` | `AIToolsConfig` | | Tool / function calling. Default-deny; see the tools guide. |
| `ai.tools.registry` | `AIToolHostDefinition[]` | | Statically declared tools. |
| `ai.tools.resolveTools` | `AIToolResolver` | | Per-tenant dynamic tool resolution. |
| `ai.tools.authorizeTool` | `AIToolAuthorizer` | | Per-tool authorization. Fail-closed when absent. |
| `ai.tools.acknowledgeUnauthorizedTools` | `boolean` | `false` | Accept tenant-wide tool access with no per-tool ACL. |
| `ai.tools.actionTools` | `{ enabled }` | off | The mutating-tool kill switch. |
| `ai.tools.maxRounds` | `number` | `4` | Provider round trips per request. Ceiling 8. |
| `ai.tools.maxToolsPerRound` | `number` | `4` | Tools executed per round. Ceiling 8. |
| `ai.tools.maxToolCallsPerRequest` | `number` | `16` | Total calls across the request. |
| `ai.tools.toolTimeoutMs` | `number` | `5000` | One tool's wall time. Ceiling 30000. |
| `ai.tools.maxToolResultChars` | `number` | `4000` | A fenced result's size. Ceiling 16000. |
| `ai.tools.maxToolArgsChars` | `number` | `8000` | Raw argument text, bounded before parsing. Ceiling 16000. |
| `ai.tools.maxConcurrentPerTenant` | `number` | `8` | In-flight streams admitting a tool loop, per tenant. Ceiling 32. |
| `ai.tools.surfaceToolArgs` | `boolean` | `false` | Include tool arguments in the SSE tool frames. |

## Read next

- [CLI commands](/reference/commands); the ace surface that reads this config.
- [Hooks](/reference/hooks); the lifecycle callbacks you register here.
- [Resilience](/guides/resilience); the degradation-policy block, explained.
