import type { HttpContext } from '@adonisjs/core/http'
import type { DeclarativeHooks } from './hooks.js'
import type { FailurePolicy } from '../contracts/failure_policy.js'
import type { TenantModelContract } from './contracts.js'
import type { IsolationConfig } from './isolation_config.js'
import type { TenantResolver } from './resolver.js'
import type {
  OperatorResolution,
  PlatformAuthorization,
  PlatformAuthorizationRequest,
} from './platform_session.js'

// The large isolation config shape lives in ./config/isolation.ts; re-export it
// here so the public `./types` surface and every `from '../types/config.js'`
// import keep resolving exactly as before. Satellite config blocks (billing,
// backup) are NOT declared here. See SatelliteConfigRegistry below.
export type {
  IsolationConfig,
  IsolationDriverChoice,
  WarmPoolConfig,
  PgBouncerConfig,
} from './isolation_config.js'

/**
 * Open registry of satellite-contributed config blocks. Core declares it empty:
 * the leaf satellites (`@adonisjs-lasagna/billing`, `@adonisjs-lasagna/backup`)
 * each augment it via `declare module '@adonisjs-lasagna/saas-tenancy/types'` so
 * their config block (`billing` / `backup`) appears on `MultitenancyConfig` ONLY
 * in the compilation that imports the satellite. This keeps core's frozen public
 * type free of satellite-specific shapes (a host that never installs billing
 * sees no `billing` key) while the satellite's own code keeps `getConfig().billing`
 * fully typed. Adding a field here from core would re-freeze satellite config into
 * the core type, the exact coupling this indirection removes.
 */
export interface SatelliteConfigRegistry {}

/**
 * Optional MEMBERSHIP gate: does the authenticated caller belong to the
 * resolved tenant? The package routes by tenant id and verifies the tenant
 * exists + is active, but it never checks membership; that is the host's job,
 * and skipping it is the classic cross-tenant IDOR (a swapped `x-tenant-id`
 * served against another tenant's schema). This is the FIRST line of defense,
 * not full authorization: keep role/permission checks in your own policies.
 * Wire it to your auth layer; return `false` (or throw) to deny. Runs only on
 * the `TenantGuardMiddleware` path (it needs the request principal).
 *
 * @example
 * ```ts
 *   // the @adonisjs/auth session guard, which is the common case
 *   authorizeTenantAccess: (ctx, tenant) => ctx.auth?.user?.tenantId === tenant.id
 * ```
 *
 * @example
 * ```ts
 *   // a membership table, where a user can belong to several tenants
 *   authorizeTenantAccess: async (ctx, tenant) =>
 *     ctx.auth?.user != null &&
 *     (await Membership.query()
 *       .where('user_id', ctx.auth.user.id)
 *       .where('tenant_id', tenant.id)
 *       .first()) != null
 * ```
 */
export type TenantAccessAuthorizer = (
  ctx: HttpContext,
  tenant: TenantModelContract
) => boolean | Promise<boolean>

// `TenantAnonymizer` WAS REMOVED HERE ON 2026-11-06, with the `compliance` block below that was its
// only reference. See the note at that block for why; in short, the command it backed departs to
// `@adonisjs-lasagna/compliance` and the seam stayed published, so a host could wire a GDPR Art.17
// erasure function against a published type and have sol never call it.

export type TenantResolverStrategy =
  | 'subdomain'
  | 'header'
  | 'path'
  | 'domain-or-subdomain'
  | 'request-data'

/**
 * Tuning for the tenant resolution path (host-trust allowlist and the optional
 * per-process resolution cache). Model queries with no active tenancy context
 * (no `request.tenant()`/guard has run and no `tenancy.run()` scope is open)
 * always route through the SAME chain-aware authority the request path uses, so
 * custom and domain-based resolvers stay consistent; there is no separate legacy
 * switch to opt into.
 */
export interface ResolverConfig {
  /**
   * Allowlist of host suffixes the host-based resolvers (`subdomain`,
   * `domain-or-subdomain`) and the custom-domain middleware will accept. When
   * set, a request whose host is neither equal to nor a sub-host of one of
   * these suffixes is refused BEFORE any tenant extraction or `findByDomain`
   * lookup, so a spoofed `X-Forwarded-Host` (under a permissive proxy trust)
   * cannot route to a tenant on an unexpected host.
   *
   * `'app.com'` matches `app.com` and `acme.app.com` but not `app.com.evil.io`.
   * Provide several (e.g. your apex plus known custom-domain suffixes) as an
   * array. Leave UNSET only when you intentionally accept arbitrary customer
   * domains; then you MUST pin host trust at the proxy layer (do not trust
   * `X-Forwarded-Host` from untrusted hops). A host strategy in production with
   * this unset fails boot (see the Security guide).
   */
  expectedHostSuffix?: string | string[]
  /**
   * Opt-in per-process cache for the tenant-registry lookup that the HTTP guard
   * and universal middleware run on EVERY request (`repo.findById`). Without it,
   * every tenant request makes a round-trip to the shared backoffice DB before
   * any tenant work, a fixed latency add and a contention point that funnels
   * all traffic through one pool.
   *
   * When enabled, a resolved tenant is cached in-process (per pod) for `ttlMs`.
   * In-process invalidation is wired to the tenant lifecycle events (suspend /
   * activate / update / delete / maintenance), so the entry is dropped the moment
   * one of those events fires ON THIS POD.
   *
   * IMPORTANT: the invalidation depends on the event actually being emitted:
   *   - The `@adonisjs-lasagna/admin` package emits these events for you on every
   *     status change it performs.
   *   - The core emits `TenantDeleted` (uninstall) and the provisioning events,
   *     but it does NOT emit suspend/activate/maintenance on its own. If you
   *     change a tenant's status by any other means (your own admin code, a raw
   *     `UPDATE`, a custom service), you MUST dispatch the matching event
   *     (`TenantSuspended`, etc.) yourself, or the cached entry will keep serving
   *     until it expires. Without that, suspending a tenant takes effect only
   *     after `ttlMs` even on the pod that performed the change.
   *
   * Cross-instance propagation is ALWAYS bounded by `ttlMs` regardless of events:
   * a tenant suspended on one pod may keep serving on another for up to `ttlMs`
   * (events are per-process; there is no shared invalidation bus). Keep `ttlMs`
   * short (seconds) so that window stays small. Treat the cache as a throughput
   * optimization with bounded staleness, not as an instant kill-switch. For an
   * immediate, fleet-wide suspend, gate on a fresh status check or disable the
   * cache.
   *
   * IMPORTANT: the cached `request.tenant()` is shared across concurrent requests
   * in the same process, so treat it as READ-ONLY. For a mutate-then-save flow,
   * load a fresh instance through your repository instead of mutating the
   * resolved request tenant. Disabled by default (behaviour is byte-for-byte
   * unchanged unless you opt in).
   */
  cache?: {
    /** Turn the cache on. Default `false`. */
    enabled?: boolean
    /**
     * Time-to-live per cached tenant, in ms. Also the upper bound on how long a
     * cross-pod status change can take to propagate. Default `10_000` (10s).
     */
    ttlMs?: number
    /**
     * Max tenants cached per process before the least-recently-used entry is
     * evicted (keeps memory bounded under a very large tenant base). Default
     * `10_000`.
     */
    maxEntries?: number
  }
}

/**
 * The resolution-cache block of {@link ResolverConfig}, with `undefined`
 * stripped. The single source of truth for the cache shape so call sites in
 * `extensions/request.ts` don't hand-duplicate `{ enabled?, ttlMs?, maxEntries? }`.
 */
export type ResolverCacheConfig = NonNullable<ResolverConfig['cache']>

/**
 * Per-strategy configuration the resolvers consume. Optional: the built-in
 * resolvers fall back to sensible defaults when these blocks are absent.
 */
export interface RequestDataResolverConfig {
  /** Query-string key. Default `tenant_id`. */
  queryKey?: string
  /** Request-body key (JSON / form / multipart). Default `tenant_id`. */
  bodyKey?: string
  /**
   * Which sources to read, in precedence order. The first source that yields a
   * value wins. Default `['query', 'body']` (query before body, the historical
   * order). Set `['body', 'query']` to prefer the body, or a single-element
   * array to read only one source.
   */
  sourceOrder?: Array<'query' | 'body'>
}

export interface BackupRetentionTier {
  /** Minimum hours between scheduled backups for tenants on this tier. */
  intervalHours: number
  /** How many recent backup archives to keep; older ones are purged. */
  keepLast: number
}

export interface BackupRetentionConfig {
  /** Tier name applied when no per-tenant resolver is configured or it returns undefined. */
  defaultTier: string
  /** Named tiers; the user picks which one applies to a tenant via `getTier`. */
  tiers: Record<string, BackupRetentionTier>
  /** Optional per-tenant tier resolver. Must return a tier name from `tiers`. */
  getTier?: (tenant: TenantModelContract) => string | undefined | Promise<string | undefined>
}

// `PlanDefinition` AND `PlansConfig` WERE REMOVED FROM THIS FILE ON 2026-11-05, and the removal is
// the boundary being enforced rather than a tidy-up.
//
// They were published from `./types`, and `MultitenancyConfig` carried `plans?: PlansConfig` whose
// `storage` offered three modes including `'auto'`, documented as "probe at boot for the table; use
// it if present, else config-only". NO SUCH PROBE EXISTED IN SOL. `tenant_plans` is one of the files
// `CARRY-MANIFEST.md` marks `departs`, to `@adonisjs-lasagna/quotas`, and the probe and
// `QuotaService.assignPlan` left with it; only the type stayed behind. So a host could set
// `plans.storage = 'tenant_plans'`, typecheck clean, boot clean and get nothing, which is the R4
// shape this whole design exists to prevent, sitting on the published surface.
//
// `PlanDefinition.rateLimit` carried a second stale claim worth naming, because it is the same
// habit: it said the `enforceRateLimit()` middleware consumes it, and
// `middleware/rate_limit_middleware.ts` reads `config.resilience.redis.rateLimit` and never a plan.
// So neither type had a reader anywhere in this package.
//
// The quotas satellite publishes its own config block, which is where the engine that honours it
// lives, and `check-departed-relations.mjs` is what keeps a relation sol does not own from coming
// back into this tree without a row saying why.

export type ReadReplicaStrategy = 'round-robin' | 'random' | 'sticky'

export interface ReadReplicaHost {
  host: string
  port?: number
  user?: string
  password?: string
  /** Optional human-readable label for telemetry. */
  name?: string
}

export interface ReadReplicasConfig {
  /** Pool of read-only replicas. */
  hosts: ReadReplicaHost[]
  /**
   * `round-robin` (default): cycles through hosts globally.
   * `random`: picks at random per call.
   * `sticky`: hashes the tenant id so a given tenant always lands on the same replica.
   */
  strategy?: ReadReplicaStrategy
  /**
   * Connection name suffix for the registered Lucid replica connection.
   * Default: `_read`. Final connection name is
   * `${tenantConnectionNamePrefix}${tenantId}${suffix}_${hostIndex}`.
   */
  connectionSuffix?: string
  /**
   * Max replica connections kept open in Lucid's manager before the oldest
   * IDLE one is evicted. Replica connections multiply by host
   * (`tenants * hosts`), so this is a separate budget from
   * `isolation.maxTenantConnections`. Default 50. The same in-use grace window
   * applies, so an in-flight read is never severed.
   */
  maxReplicaConnections?: number
}

export interface RoutingConfig {
  /**
   * Auto-load `start/tenant.ts` and `start/universal.ts` after the router
   * macros are installed. Defaults to `true`. Set to `false` if you want
   * to wire the files yourself (e.g. via Adonis preloads).
   */
  autoLoad?: boolean
  /** Filename inside `start/` to load tenant routes from. Default: `tenant.ts`. */
  tenantRoutesFile?: string
  /** Filename inside `start/` to load universal routes from. Default: `universal.ts`. */
  universalRoutesFile?: string
}

/**
 * Unified, typed degradation policy. What is left of it after the deletions below is one posture
 * and one switch: `redis.rateLimit`, which `RateLimitMiddleware` reads, and `observe`, which the
 * resilience carrier reads. Both are optional and both default to the safe answer, fail-closed and
 * observed.
 *
 * It no longer "lets ops decide per dependency", and that sentence sat here while four of the five
 * keys it described were read by nobody. A posture belongs in this block when some module in this
 * package asks for it; the postures `ResilienceService` applies arrive at `run()` from the caller,
 * which is why there is no default here to override them with.
 */
export interface ResilienceConfig {
  // `defaultPolicy` WAS REMOVED FROM THIS BLOCK ON 2026-11-10, by the user's decision, and it is
  // the fifth key of the class the three below belong to rather than a fourth instance of it. It
  // was published, optional, typed `FailurePolicy`, and read by NOTHING: the stub writes no
  // `resilience` block at all and `config_defaults.ts` supplies no default for it, so a host
  // setting it changed nothing anywhere. What makes it different from its siblings, and what
  // decided this, is that it could never acquire a reader: it promised a "default for any
  // (dependency, operation) not overridden below", while `ResilienceRunOptions.policy` is REQUIRED,
  // so there is no path on which a default is consulted. Giving it one would mean making `policy`
  // optional, which folds "this caller did not decide" into a real posture, and that is the R6
  // shape sol exists to refuse. The pass of 2026-11-06 measured this block key by key and missed
  // this one; CTR-08 found it by taking the vocabulary's subject.
  //
  // `quota`, `cache` and `metrics` WERE REMOVED FROM THIS BLOCK ON 2026-11-06, the same class as
  // the two above and the third of them is one the round did not name. Each was the failure policy
  // of a consumer that departed: `QuotaService` and `MetricsService` to their own satellites, and
  // the cache bootstrapper's policy is read by nothing in this package at all. Measured key by key
  // rather than taken from the report, which named two: `rateLimit` is read, at
  // `middleware/rate_limit_middleware.ts`, and it is the only one of the four that is.
  //
  // A published policy nobody consults is a host believing it has chosen availability over
  // enforcement when nothing in the process will ever ask.
  /** Per-consumer overrides for the Redis dependency. */
  redis?: {
    /** `RateLimitMiddleware`. Default `'fail-closed'` (don't let floods through on an outage). */
    rateLimit?: FailurePolicy
  }
  /**
   * Emit a `DependencyDegraded` event + log + OpenTelemetry span event on each
   * degradation so ops can alarm. Default `true`.
   */
  observe?: boolean
}

/**
 * Static, fail-closed caps on the plugin surfaces, plus the authorizer response
 * deadline. The caps are enforced once at boot (in the provider's `start()`,
 * after every plugin has registered): a surface whose registered count exceeds
 * its cap aborts the deploy, so a runaway or hostile plugin cannot exhaust the
 * request path or fan a tick out over more schedules than the operator allows.
 * Every field is optional; an omitted cap means UNLIMITED, byte-identical to the
 * pre-cap behavior.
 */
export interface PluginLimitsConfig {
  /** Max tenant-access authorizers the chain may register. Omitted means unlimited. */
  maxAuthorizers?: number
  /** Max plugin-injected route middleware entries. Omitted means unlimited. */
  maxMiddleware?: number
  /** Max capabilities provided into the capability registry. Omitted means unlimited. */
  maxCapabilities?: number
  /** Max tenant schedules registered across all plugins. Omitted means unlimited. */
  maxSchedules?: number
  /**
   * Response deadline (ms) for a SINGLE plugin authorizer before it is treated as
   * a DENY (fail-closed): a hung authorizer must not hang the request. This is a
   * DEADLINE, not cancellation: a non-cooperative authorizer keeps running in the
   * background while the caller is unblocked with a 403. Default `1000`.
   */
  authorizerDeadlineMs?: number
}

/**
 * Optional configuration for the plugin platform (the `definePlugin` facade and
 * its request-path seams). Omit the whole block to run uncapped with the default
 * authorizer deadline. Grows additively as later phases land their seams (the
 * scheduler and data-change tunables attach here under their own sub-blocks).
 */
export interface PluginPlatformConfig {
  /** Fail-closed caps + authorizer deadline for the request-path surfaces. */
  limits?: PluginLimitsConfig
  /** Opt-in read-only DB connection untrusted plugin code is routed to. */
  readOnly?: PluginReadOnlyConfig
}

/**
 * Credentials for the least-privilege, SELECT-only Postgres role that UNTRUSTED
 * plugin code runs under (the real firewall). When set, the tenant adapter
 * routes every query made inside an untrusted plugin execution scope to a
 * connection cloned from the tenant's own (same database/schema/search_path) but
 * authenticated as this role, so Postgres (not a JS proxy) denies a write.
 *
 * The role MUST be provisioned `NOSUPERUSER NOBYPASSRLS` with no write grants (or
 * `ALTER ROLE ... SET default_transaction_read_only = on`); otherwise the denial
 * the adapter relies on does not fire. A plugin is "untrusted" unless it is on the
 * `TRUSTED_SATELLITES` allowlist. Omit the block to disable the read-only
 * route (all plugins then share the app role, in-process friction only).
 */
export interface PluginReadOnlyConfig {
  /** The read-only role's database user. */
  user: string
  /** The read-only role's password. Falls back to the tenant connection's password. */
  password?: string
}

/**
 * The keys of sol's configuration that begin `acknowledge`, which is the set a relaxed fail-closed
 * posture may name.
 *
 * ISO-09 writes it as "the config type's own keys that begin `acknowledge`", and it is derived rather
 * than written as a union so that a flag an invariant names and the configuration does not carry is a
 * compile error. A flag joins this type by being added to the interface below and nowhere else:
 * {@link MultitenancyConfig.acknowledgeNoMembershipGate} from `05-identity.md`'s IDN-01,
 * {@link MultitenancyConfig.acknowledgeNoBackofficeBackstop} from ISO-09,
 * {@link MultitenancyConfig.acknowledgeServingRoleOwnsAuditChain} from `06-isolation.md`'s ISO-15 and
 * {@link MultitenancyConfig.acknowledgeUnscopedAuditAppends} from `13-audit-worm.md`'s WRM-07.
 *
 * THE COUNT THAT USED TO SIT HERE IS GONE AND THE REASON IS WHY THIS TYPE IS DERIVED AT ALL. This
 * paragraph read "there are two today" while the interface carried three, having gone stale the day
 * ISO-15's flag landed: a hand-written number beside a mechanism that computes the same thing is the
 * lagging indicator `CLAUDE.md`'s opening section is about, one scope smaller. The members are named
 * instead, each with the invariant that asks for it, because a reader who wants the count can read
 * the type.
 *
 * IT IS DECLARED HERE AND NOT BESIDE ITS READER, which is where ISO-05 first put it and where
 * ABI-08's ledger showed the cost. `isolation/plane_row_scope.ts` is published from `/isolation`, so
 * declaring this there made `MultitenancyConfig` itself reachable from that entry's signatures and
 * put it in the cross-entry ledger. Declared beside the interface it reads, the entry that needs it
 * names ONE type across the boundary instead, which is the row the ledger now carries.
 *
 * WHAT THE MOVE DID NOT BUY, measured rather than assumed, because the first version of this
 * paragraph claimed it did. `/isolation`'s golden gained `import type { HttpContext }` and
 * `import type { HttpRequest }` from `@adonisjs/core/http` when this type arrived, and it still
 * carries them: api-extractor rolls up the type closure an entry reaches, and a cross-entry reference
 * to a type whose definition reads `keyof MultitenancyConfig` reaches that interface's own imports
 * whichever side of the boundary the alias is declared on. What the move changed is the ledger row
 * and not the rollup. It is NOT an ABI-03 violation and that was checked rather than argued: ABI-03's
 * subject is a third-party type in a published SIGNATURE, no signature in that golden names either of
 * them, and `/types`' own golden has carried both since before this change. Two unused import lines
 * in a golden a reviewer reads is the price of the mechanism above, and the mechanism is worth more
 * than the lines: without `keyof` here, a flag an invariant names and the configuration does not
 * carry compiles.
 *
 * It reads the TOP-LEVEL keys and not a nested block's, which is why
 * `acknowledgeNoBackofficeBackstop` lives at the top level beside its only sibling.
 * `16-health-doctor.md` adjudicated that placement against the field budget already:
 * `11-config-boot.md`'s acceptance item of 32 top-level fields or fewer "was cited on 2026-09-16 as a
 * reason to decline a security posture, and a budget that decides where a flag lives should not also
 * decide whether a guarantee exists". That budget is worth one sentence because ISO-05 measured it:
 * this interface carried 37 top-level fields BEFORE the new flag against an acceptance item of 32, so
 * the item is already red in this tree and no gate under `scripts/` measures it. That is
 * `11-config-boot.md`'s to answer and is reported rather than quietly worsened.
 */
export type AcknowledgementFlag = Extract<keyof MultitenancyConfig, `acknowledge${string}`>

/**
 * The same derivation over the `isolation` block, which is HLT-04's extension of 2026-09-17.
 *
 * **THE COST THIS CLOSES IS STATED IN `isolation_config.ts`'s OWN DOCBLOCK**, which says of
 * `acknowledgeUnhardenedAuditTriggers` that it "is therefore NOT a member of
 * `AcknowledgementFlag`, which reads top-level keys", that two sibling flags are in the same
 * position, and that the cost "is worth stating: the refusal names this key as a string, so nothing
 * ties the name to the field the way `keyof` ties the four top-level ones". Three flags were
 * outside the only type that holds a flag name against the config, because
 * `11-config-boot.md` adjudicated their PLACEMENT against the field budget, and a budget deciding
 * where a flag lives should not also decide whether it is checkable.
 *
 * So the derivation follows the flags rather than the flags following the derivation, which is the
 * extension's own wording. Seven flags today, four here and three in the block.
 */
export type IsolationAcknowledgementFlag = Extract<
  keyof NonNullable<MultitenancyConfig['isolation']>,
  `acknowledge${string}`
>

/**
 * Every acknowledgement flag a host can set, at either level, as ONE union.
 *
 * This is what HLT-04's report is keyed on, and the reason it is a union of two derivations rather
 * than one is that the two levels are two interfaces. A flag added to either and not to the report
 * is a compile error.
 */
export type AnyAcknowledgementFlag = AcknowledgementFlag | IsolationAcknowledgementFlag

export interface MultitenancyConfig extends SatelliteConfigRegistry {
  backofficeSchemaName: string
  backofficeConnectionName: string
  centralSchemaName: string
  centralConnectionName: string
  tenantConnectionNamePrefix: string
  tenantSchemaPrefix: string
  resolverStrategy: TenantResolverStrategy
  /**
   * Optional: chain multiple resolvers in order. The first one to return a
   * hit wins. When provided, this overrides `resolverStrategy`.
   *
   * Each entry is either a built-in resolver name (`'header'`, `'subdomain'`, …),
   * the name of an instance you passed in `resolvers`, or an inline
   * `TenantResolver` instance, so a custom resolver can be chained without
   * reaching into the registry. Unknown string names fail at boot with a clear
   * config-level error.
   *
   * The string member is BRANDED rather than bare, and the difference is not cosmetic. This read
   * `Array<TenantResolverStrategy | string | TenantResolver>` until wave 6, which collapses the
   * union to `string` and hands a host writing a chain no suggestions at all, on the one field
   * where a typo is a resolver that silently never matches. `(string & {})` admits exactly the same
   * values and keeps the five built-in names visible. This is the site `12-contracts.md`'s CTR-08
   * observed at `types/config.ts:449` in the package sol replaces, carried in unchanged.
   */
  resolverChain?: Array<TenantResolverStrategy | (string & {}) | TenantResolver>
  /**
   * Optional: register custom `TenantResolver` instances at boot so they can be
   * referenced by name in `resolverChain` (or selected via
   * `resolverStrategy`). Inline instances placed directly in `resolverChain`
   * are registered too; this bag is for resolvers you want available by name.
   */
  resolvers?: TenantResolver[]
  /**
   * Optional: tune how `TenantAdapter` routes model queries with no active
   * tenancy context. See {@link ResolverConfig}. Defaults preserve the
   * historical behavior.
   */
  resolver?: ResolverConfig
  /**
   * Optional per-request tenant authorization gate run by `TenantGuardMiddleware`
   * after the lifecycle checks. Returns `false` (or throws) to deny with a 403
   * `TenantAccessForbiddenException`. See {@link TenantAccessAuthorizer}.
   */
  authorizeTenantAccess?: TenantAccessAuthorizer
  /**
   * Explicitly acknowledge running WITHOUT a package membership gate
   * (`authorizeTenantAccess`) when a client-controlled resolver strategy
   * (`header` / `path` / `request-data`) is active. Set to `true` only when an
   * equivalent app-layer guard verifies the principal belongs to the resolved
   * tenant, or membership is genuinely out of scope. It silences the
   * cross-tenant-IDOR signal (boot warning + doctor / compliance check) so
   * silence is a deliberate decision rather than an oversight. Leaving it unset
   * with a client-controlled strategy and no `authorizeTenantAccess` is reported
   * as a security risk.
   */
  acknowledgeNoMembershipGate?: boolean
  /**
   * Explicitly acknowledge running the SHARED backoffice plane with no engine-level backstop, which
   * is the one posture ISO-09's default install lets a host choose and the only way to boot without
   * the `enable_rls_backoffice_isolation` migration applied.
   *
   * Declining it is a real choice and not a mistake to trap: the plane still carries ISO-02's closed
   * statics, ISO-12's choke and the scan, so what the backstop adds is the engine refusing a query
   * those three did not shape. What it costs is that a raw spelling nobody reviewed reaches another
   * tenant's rows, so the flag is attached to a refusal in every environment rather than to a
   * warning, which is discipline rule 7 as the audit of 2026-09-14 rewrote it.
   *
   * NOTHING READS THIS FIELD YET AND THAT IS DELIBERATE, decided by the user on 2026-11-02. It is
   * named by `PLANE_ROW_SCOPE.backoffice.declinable` from the commit that lands the record, so the
   * spelling the refusal will read is proven by the compiler before the refusal exists; the boot
   * refusal and the doctor's line arrive with ISO-09's default install, later in this wave. Until
   * then the backoffice migration is opt-in (`--with=rls-backoffice`) and a host that has not
   * applied it boots, so there is no posture to acknowledge.
   */
  acknowledgeNoBackofficeBackstop?: boolean

  /**
   * ISO-15's second flag: this deployment knows its serving role owns, or is a member of the owner
   * of, its own audit chain and platform session ledger.
   *
   * IT IS A SEPARATE FLAG FROM ITS SIBLING AND THE SPLIT IS THE WHOLE POINT, which is section 7's
   * decision 13 re-answered by the pass of 2026-09-17. A host that declined its row policies has not
   * thereby declined the integrity of its own audit trail, and a host that cannot split its roles has
   * not thereby declined its row policies. One flag covering both would have let either decision buy
   * the other silently, and with this flag set the doctor line reads that the audit trail has
   * `no guard`, in those words.
   *
   * WHY IT EXISTS AT ALL, after the same pass first wrote the refusal with no flag. On a host built
   * the way the frozen monorepo builds one there is ONE role and it is the serving role, so it is the
   * only credential that can create the provisioning role. On PostgreSQL 16 and later the creator of
   * a role is recorded as a member of it with admin option, and the grantor of that automatic grant
   * is the cluster's bootstrap superuser, so the serving role becomes a member of the provisioning
   * role, which is a member of the owner, and ISO-15's transitive read answers true on a host that
   * has just performed exactly the split `20-execution.md`'s ordering 12 asks for. The serving role
   * cannot undo it either: revoking its own grant leaves the automatic one, and revoking that one
   * requires `GRANTED BY` the bootstrap superuser, which it is refused with `42501` (**observed**,
   * `_evidence/hardening-2026-09-17/engine/e2_chain_owner.txt` E2-P2 and E2-P3). So the split's first
   * step is not one a host can perform with the credential it has, and a refusal with no flag there
   * is a refusal on a state a real host cannot leave, which is the mistake that pass made four times
   * before its closing round found it.
   */
  acknowledgeServingRoleOwnsAuditChain?: boolean

  /**
   * WRM-07's flag: this deployment writes audit rows with no tenancy scope and knows it.
   *
   * WHAT IT ADMITS, in the words of the state it names. The chain writer's seam answers one of four
   * situations and `{ kind: 'unscoped' }` is the one the default refuses, which is section 8's
   * decision 4 of `13-audit-worm.md` taken as recommended. The cost of that default is stated there
   * and is worth repeating where a host meets it: every scheduled job, every CLI command and every
   * migration that writes an audit row is unscoped, so this is not an exotic state and the refusal is
   * a real operational choice. A host either passes a scope at those call sites or sets this, and the
   * doctor lists it beside the seam it found.
   *
   * WHAT IT DOES NOT COVER, by construction and not by omission. `{ kind: 'bypass' }` and
   * `{ kind: 'platform' }` are never refused whatever this says, because each is the record of a
   * cross-tenant access that `02-boundary.md` promises is never invisible: a fail-closed default over
   * them would turn that promise into an event, which is what WRM-04 exists to prevent. A row whose
   * tenant disagrees with an active scope is never admitted by this flag either, because that is a
   * caller bug rather than a posture.
   *
   * THE COUNTER-ARGUMENT IS RECORDED RATHER THAN ANSWERED: a flag every host sets on day one means
   * nothing, which is a fair description of what happens to acknowledgement flags. It is still
   * stronger than the state it replaces, where the same posture was reached by omitting a field, and
   * the doctor's identity report on the seam is what keeps the third option, answering `scoped` with
   * the row's own tenant, from being the quiet way around the decision.
   */
  acknowledgeUnscopedAuditAppends?: boolean

  tenantHeaderKey: string
  baseDomain: string
  /** Settings for the `request-data` resolver. */
  requestData?: RequestDataResolverConfig
  /**
   * Optional isolation block. If omitted, the package falls back to
   * `{ driver: 'schema-pg' }` to preserve v1 behavior.
   */
  isolation?: IsolationConfig
  /**
   * Optional scope block: how long an `ActiveTenantScope` stays valid. See {@link ScopeConfig}.
   * Omitted, a scope gets `DEFAULT_SCOPE_HORIZON_MS`.
   */
  scope?: ScopeConfig
  /**
   * Optional platform block: the two host seams SCP-05's operator sessions need, and the host's own
   * session horizon. See {@link PlatformConfig}.
   *
   * Omitted, every OPERATOR session is refused naming the hook it wants, and system sessions keep
   * working, which is section 7's decision 5 and is the fail-closed direction: a host that has not
   * wired an authorizer has not decided who may read across tenants, and sol does not decide for it.
   */
  platform?: PlatformConfig
  /**
   * Routing convention. When omitted (or `routing.autoLoad !== false`), the
   * provider will try to import `start/tenant.ts` and `start/universal.ts`
   * after installing the `Route.tenant() / Route.central() / Route.universal()`
   * macros.
   */
  routing?: RoutingConfig
  // `impersonation` WAS REMOVED FROM THIS FILE ON 2026-11-06, and the removal is a breaking change
  // taken on purpose. Finding 13 of the consolidated round of 2026-11-05.
  //
  // Its whole implementation departs: `CARRY-MANIFEST.md` sends `impersonation_service.ts`,
  // `impersonation_middleware.ts`, `tenant_impersonate.ts` and
  // `impersonation_invalid_exception.ts` to `@adonisjs-lasagna/impersonation`, and
  // `boot/audit_wiring.ts` already says "The impersonation service left with" in those words. What
  // stayed behind was the published block and its VALIDATION: three boot refusals reachable from a
  // block whose feature does not exist here, so a host carrying its old `impersonation` config
  // could be refused the boot over a secret length, a duration ordering or a minimum, for a
  // service sol no longer has. With a valid secret the boot proceeded and nothing read the block,
  // which is the R4 shape of a control resolved, validated and read by nobody.
  //
  // Deleting it is what makes the absence legible: `MultitenancyConfig` has no index signature and
  // `SatelliteConfigRegistry` is declared empty, so a host that keeps the key now gets TS2353 at
  // its own config line naming it, which is the same break `044cf63` took for `PlansConfig` and
  // for the same reason. The block belongs in the impersonation satellite's own config.
  //
  // This note is `//` and not a docblock on purpose: a `/** */` here becomes the doc comment of
  // the declaration below it, which is how a paragraph about two deleted plan types was published
  // on 2026-11-05 as the documentation of a read-replica strategy.
  /**
   * Per-tenant maintenance mode (orthogonal to `suspended`). When omitted,
   * tenants without an `isMaintenance` flag are simply never in maintenance.
   */
  maintenance?: {
    /**
     * Default message returned when a tenant is in maintenance without one
     * of its own. Surfaced in the `TenantMaintenanceException`.
     */
    defaultMessage?: string
    /**
     * Value (in seconds) for the `Retry-After` HTTP header carried on the
     * 503 response. Default: 600 (10 minutes).
     */
    retryAfterSeconds?: number
    /**
     * Optional shared-secret bypass token. Requests presenting this value
     * via the `x-tenant-bypass-maintenance` header skip the maintenance
     * check. Use sparingly; rotate often.
     */
    bypassToken?: string
    /**
     * Header name read for the bypass token. Default: `x-tenant-bypass-maintenance`.
     */
    bypassHeader?: string
  }
  schemaCacheTtl: number
  ignorePaths: string[]
  maintenanceSchedule: {
    backupHour: number
    migrateAllHour: number
  }
  circuitBreaker: {
    threshold: number
    resetTimeout: number
    rollingCountTimeout: number
    volumeThreshold: number
    /**
     * Upper bound on simultaneously-tracked tenant breakers. Past it, the
     * oldest CLOSED breaker is shut down and evicted (it re-creates cheaply on
     * the tenant's next request); OPEN/HALF_OPEN breakers are never evicted.
     * Default: 5000.
     */
    maxTrackedCircuits?: number
  }
  /**
   * Optional unified degradation policy for backing dependencies. When
   * omitted, each consumer uses its documented default (see {@link ResilienceConfig}).
   */
  resilience?: ResilienceConfig
  queue: {
    tenantQueuePrefix: string
    defaultConcurrency: number
    attempts: number
    redis: {
      host: string
      port: number
      username?: string
      password?: string
      db?: number
    }
    /**
     * Upper bound on simultaneously-open per-tenant `Queue` handles kept in
     * `TenantQueueService` (the dispatch path). Each handle owns an ioredis
     * connection, so an unbounded map under high tenant churn would leak one
     * connection per dispatched tenant and eventually exhaust Redis
     * `maxclients`. When over cap, the least-recently-used IDLE handle (one not
     * touched within `queueIdleGraceMs`) is closed and re-created lazily on the
     * next dispatch. Default 100.
     */
    maxOpenQueues?: number
    /**
     * In-use grace window (ms) for the queue-handle LRU above. A handle touched
     * more recently than this is never evicted even over cap, so an in-flight
     * dispatch is never severed. Default 30_000 (mirrors the connection LRU).
     */
    queueIdleGraceMs?: number
  }
  cache: {
    ttl: number
    redis: {
      host: string
      port: number
      username?: string
      password?: string
      db?: number
    }
  }
  onboarding?: {
    wizardTtl: number
    wizardKeyPrefix: string
  }
  hooks?: DeclarativeHooks
  /**
   * Optional caps and tuning for the plugin platform (the `definePlugin` facade
   * and its request-path seams). See {@link PluginPlatformConfig}. Omit entirely
   * to run the plugin surfaces uncapped with the default authorizer deadline.
   */
  plugins?: PluginPlatformConfig
  softDelete?: {
    /**
     * Days a soft-deleted tenant's schema is preserved before
     * `tenant:purge-expired` will drop it. Default: 30.
     */
    retentionDays: number
  }
  // `compliance` AND `TenantAnonymizer` WERE REMOVED ON 2026-11-06. Finding 12 of the consolidated
  // round of 2026-11-05, and of the three removals in this commit it is the one that mattered most,
  // because it failed SILENTLY over a legal obligation.
  //
  // `anonymize` backed `tenant:gdpr:anonymize`, and `CARRY-MANIFEST.md` sends
  // `commands/tenant_gdpr_anonymize.ts` and `events/tenant_anonymized.ts` to
  // `@adonisjs-lasagna/compliance`. The command left; the seam stayed published with its own type
  // and its own worked example. So a host could wire the function that redacts a data subject's
  // rows for Art.17 erasure, typecheck it against a published type, boot clean, and have sol never
  // call it: no command, no event, no refusal, nothing to notice. The docblock even promised that
  // "if this is not configured, `tenant:gdpr:anonymize` fails loudly", which was true of the
  // command that departed and false of this package.
  //
  // A silent nothing is the worst available answer here, so the key goes and a host that kept it
  // gets TS2353 naming it. It belongs in the compliance satellite's own config.
  tenantReadReplicas?: ReadReplicasConfig
  /**
   * Optional extra `/readyz` dimensions. Both are OFF by default because they
   * probe tenant infrastructure on every readiness call. Both register as
   * NON-critical checks (a failure degrades the pod, it does not 503 it) so a
   * hot pool or a lagging replica sheds traffic without a hard outage.
   */
  health?: {
    /**
     * Register a `tenant_pools` readiness check that fails when any tenant Lucid
     * connection pool is at or over the saturation threshold
     * (`tenantPoolSaturationThreshold`), so the pod can shed load before pools are
     * fully exhausted. Tenant-pool saturation is ALWAYS exposed as a Prometheus
     * gauge (`multitenancy_pool_saturation_ratio`) regardless of this flag; this
     * only controls whether saturation GATES readiness.
     */
    tenantPoolsCheck?: boolean
    /**
     * Saturation ratio (0..1) at which the `tenant_pools` readiness check fails.
     * Defaults to `doctor.poolSaturationWarnRatio` (built-in 0.9) so there is ONE
     * saturation number across the doctor warning, the readiness gate, and the
     * metric. Set to `1` to fail only when a pool is fully exhausted.
     */
    tenantPoolSaturationThreshold?: number
    /**
     * Register a `read_replicas` readiness check that fails when a configured
     * read replica is unreachable or critically lagged. Reuses the `replica_lag`
     * doctor logic; only meaningful when `tenantReadReplicas.hosts` is non-empty.
     */
    readReplicasCheck?: boolean
  }
  /**
   * Optional thresholds for `tenant:doctor` checks. Each field overrides the
   * built-in default. All durations are in seconds unless noted.
   */
  doctor?: {
    /** Minutes a job can sit in `active` before `queue_stuck_check` flags it as stalled. Default 10. */
    queueStalledMinutes?: number
    /** Seconds of replica lag that warrant a `warn` from `replica_lag_check`. Default 30. */
    replicaLagWarnSeconds?: number
    /** Seconds of replica lag that warrant an `error` from `replica_lag_check`. Default 120. */
    replicaLagErrorSeconds?: number
    /** Seconds a query can stay in `pg_stat_activity.state='active'` before warn. Default 30. */
    longQueryWarnSeconds?: number
    /** Seconds before a long query escalates to error. Default 120. */
    longQueryErrorSeconds?: number
    /**
     * Include the RAW SQL text of a long-running query in `long_running_queries`
     * diagnosis meta. **Default `false` (off).** Off, the check emits only a
     * non-reversible `queryFingerprint` so operators can correlate without
     * exposing the statement. The raw text can carry another tenant's secrets or
     * PII as SQL literals, and the doctor report is reachable over HTTP at the
     * admin `/health/report` surface, so it must never be exposed unless a host
     * deliberately opts in (e.g. for local CLI diagnosis on a trusted box).
     */
    includeQueryText?: boolean
    /** Pool utilization (0-1) above which `connection_pool_check` warns. Default 0.9. */
    poolSaturationWarnRatio?: number
  }
}

// ─── Resolved config (CFG-1) ────────────────────────────────────────────────
//
// `MultitenancyConfig` above is the INPUT shape an app authors and `defineConfig`
// accepts. The types below are the RESOLVED shape `getConfig()` returns, after
// `defineConfig`/`setConfig` merge the single `CONFIG_DEFAULTS` (see
// `src/config_defaults.ts`). The always-present tunables are promoted from
// optional to required, so their read sites drop the `?? DEFAULT_*` fallback and
// read a resolved value directly. Genuine feature toggles (`impersonation`,
// `plans`, `tenantReadReplicas`, and the `resolver.cache` sub-block) stay
// optional: their absence still means "feature off", so code behind them keeps a
// presence check and, when it needs a value, falls back to `CONFIG_DEFAULTS`.
//
// These are written as mapped types over the input shapes on purpose: a new
// numeric tunable is declared once (on the input interface) and the
// `numeric_fields_bounded` guard keeps seeing exactly one leaf per name.

/** {@link MultitenancyConfig.circuitBreaker} with `maxTrackedCircuits` resolved. */
export type ResolvedCircuitBreakerConfig = MultitenancyConfig['circuitBreaker'] &
  Required<Pick<MultitenancyConfig['circuitBreaker'], 'maxTrackedCircuits'>>

/** {@link MultitenancyConfig.queue} with the dispatch-handle LRU tunables resolved. */
export type ResolvedQueueConfig = MultitenancyConfig['queue'] &
  Required<Pick<MultitenancyConfig['queue'], 'maxOpenQueues' | 'queueIdleGraceMs'>>

/**
 * {@link IsolationConfig}, always present in resolved config (defaulting to
 * `schema-pg`), with the connection-pool caps resolved. Per-driver fields
 * (`templateConnectionName`, `provisionConnectionName`, `rowScope*`, …) stay
 * optional so their "unset" reads keep working.
 */
export type ResolvedIsolationConfig = IsolationConfig &
  Required<
    Pick<
      IsolationConfig,
      | 'maxTenantConnections'
      | 'evictionGracePeriodMs'
      | 'operationalConnectionBudget'
      | 'migrateOnProvision'
    >
  >

/**
 * {@link ResolverCacheConfig} with `ttlMs` + `maxEntries` resolved. Only present
 * when the host set a `resolver.cache` block (the cache is opt-in via `enabled`).
 */
export type ResolvedResolverCacheConfig = ResolverCacheConfig &
  Required<Pick<ResolverCacheConfig, 'ttlMs' | 'maxEntries'>>

/** {@link ResolverConfig} whose optional `cache` sub-block, when present, is resolved. */
export type ResolvedResolverConfig = Omit<ResolverConfig, 'cache'> & {
  cache?: ResolvedResolverCacheConfig
}

/**
 * SCP-01: how long a tenant scope stays valid before work has to re-enter.
 *
 * One field today, and a block rather than a bare top-level key for a reason this docblock predicted
 * wrongly and which is corrected here rather than quietly dropped. SCP-01 wrote that "SCP-05 adds a
 * platform session horizon beside it in this same wave". SCP-05 landed it as
 * `platform.sessionHorizonMs` instead, beside the two hooks that govern the thing it bounds, because
 * a block per SUBJECT is what makes a host's configuration readable: `scope` is how long a tenant
 * scope lives and `platform` is everything about platform sessions, where a `scope` holding both
 * would make the reader ask which object each number bounds. The original argument for a block over a
 * bare key survives the correction untouched, since SCP-01's own `horizonMs` would still have been a
 * lone top-level key otherwise.
 */
export interface ScopeConfig {
  /**
   * How long, in milliseconds, a scope this host opens stays valid. Bounded at boot by
   * `MAX_SCOPE_HORIZON_MS`, which a host may not tune. A door that needs longer than the host
   * default declares its own `horizonMs` at entry, which is still clamped by the same cap, so this
   * value is the floor every ordinary path gets rather than a ceiling on what any path may ask.
   */
  horizonMs?: number
}

/** {@link ScopeConfig} with its tunable promoted to required. */
export type ResolvedScopeConfig = ScopeConfig & Required<Pick<ScopeConfig, 'horizonMs'>>

/**
 * SCP-05: the two seams a host wires to let its operators read across tenants, and how long such a
 * session lasts.
 *
 * BOTH HOOKS ARE OPTIONAL IN THE TYPE AND NEITHER IS OPTIONAL IN EFFECT, which is a distinction worth
 * making precisely because it looks like a contradiction. A host that configures neither still boots,
 * and sol's own system sessions, its cross-tenant verify and `tenant_exec`, still run: those are
 * ledgered call sites whose grants are reviewed in `platform-sessions.ledger.json`, and there is no
 * host decision to ask for. What is refused is every OPERATOR session, naming the hook it wanted. So
 * the optionality is honest: it marks the hooks as needed by a feature the host may not use, and not
 * as a posture the host can decline while using it.
 *
 * THERE IS NO ACKNOWLEDGEMENT FLAG AND NO `connectionName`, and both absences are decided rather than
 * pending. Section 7's decision 5 refused the flag because there is no weaker posture to choose in
 * writing: a host that wants every signed-in operator to hold every grant writes that in one line of
 * its own authorizer, and `16-health-doctor.md`'s HLT-04 lists whether an authorizer is configured
 * without calling it. And a `platform.connectionName` was written by the hardening pass of 2026-09-17
 * and withdrawn by its own closing round the same day, for two measured reasons: SCP-04 admits a
 * platform brand only when the client's connection is the backoffice one, so a host that set the field
 * had every model query its sweep built refused by sol's own adapter before the engine was reached;
 * and a serving process holding a designated connection is a serving process that reaches the fleet,
 * so the field was also the escape hatch that voided the control. A host narrows by running its
 * cross-tenant work as a designated role, which is a deployment act and not a configuration field.
 *
 * @example
 * ```ts
 *   platform: {
 *     resolveOperator: (ctx) =>
 *       ctx.auth?.user ? { kind: 'operator', id: String(ctx.auth.user.id) } : { kind: 'anonymous' },
 *     authorize: ({ principal, grants }) =>
 *       isOnCall(principal) ? { kind: 'granted', grants } : { kind: 'refused', why: 'not on call' },
 *   }
 * ```
 */
export interface PlatformConfig {
  /**
   * Who is acting on this request, asked by SOL with the context the operator's request token was
   * minted for, never with one a caller handed in.
   *
   * It answers `{ kind: 'anonymous' }` rather than `null` or a throw when nobody is signed in, so
   * "not authenticated" is a member the mint reads and refuses with a typed error. The hook is read
   * for a presence-and-callability check at boot, and never CALLED at boot, because it reads a
   * request.
   */
  resolveOperator?: (ctx: HttpContext) => OperatorResolution | Promise<OperatorResolution>

  /**
   * Whether this principal may hold these grants, for this reason.
   *
   * The session carries the INTERSECTION of what was asked and what this returns, so a grant returned
   * unasked is dropped and an authorizer that answers with a principal's whole entitlement does not
   * widen the session. Answering `{ kind: 'refused', why }` refuses the session and the `why` reaches
   * both the exception and the audit row.
   */
  authorize?: (
    request: PlatformAuthorizationRequest
  ) => PlatformAuthorization | Promise<PlatformAuthorization>

  /**
   * How long a platform session this host opens stays valid, in milliseconds.
   *
   * Bounded at boot by `MAX_PLATFORM_SESSION_HORIZON_MS`, which a host may not tune, and bounded
   * again inside the ledger's open function in SQL, which is the enforcement that matters because the
   * open function runs for any caller holding the runtime role. A call that needs longer passes its
   * own `horizonMs`, clamped by the same pair.
   */
  sessionHorizonMs?: number
}

/**
 * The config shape `getConfig()` returns: {@link MultitenancyConfig} with the
 * always-present tunables promoted to required (see the section comment above).
 */
export type ResolvedMultitenancyConfig = Omit<
  MultitenancyConfig,
  'circuitBreaker' | 'queue' | 'isolation' | 'resolver' | 'scope'
> & {
  circuitBreaker: ResolvedCircuitBreakerConfig
  queue: ResolvedQueueConfig
  isolation: ResolvedIsolationConfig
  resolver?: ResolvedResolverConfig
  scope: ResolvedScopeConfig
}
