import env from '#start/env'
import type { TenantResolverStrategy } from '@adonisjs-lasagna/saas-tenancy/types'
import type { DeclarativeHooks } from '@adonisjs-lasagna/saas-tenancy/services'
import { createMembershipAuthorizer } from '#app/security/membership_authorizer'

// ─── The AI per-request cost ceiling, derived rather than picked ────
// A per-request cap is only a control if a request this deployment ACCEPTS can
// reach it. These bounds are named here, and set explicitly on `ai` below, so the
// arithmetic runs on the numbers actually in force instead of on package defaults
// this file never mentions.
const AI_MAX_PROMPT_CHARS = 32_000
const AI_MAX_OUTPUT_TOKENS = 1_024
// The satellite's estimator divides prompt characters by this to get input tokens.
const AI_CHARS_PER_TOKEN = 4
// The only chat model the price book below covers, and therefore the priciest.
const AI_CHAT_PRICE = { inputMicrosPerKToken: 2, outputMicrosPerKToken: 10, requestMicros: 1 }

const perThousand = (units: number, micros: number) => Math.ceil((units * micros) / 1_000)

// What the largest request the validator admits costs: a full prompt in, a full
// completion out, both charged as though they happened. 28 micros with the numbers
// above, against a cap that used to read 20_000 — a barrier no accepted request
// could ever reach, so the demo published a control that never fired and the e2e
// asserting a refusal could not pass. Three quarters leaves ordinary questions
// (13 micros) well clear while the biggest ask is refused.
const AI_WORST_CASE_MICROS =
  AI_CHAT_PRICE.requestMicros +
  perThousand(
    Math.ceil(AI_MAX_PROMPT_CHARS / AI_CHARS_PER_TOKEN),
    AI_CHAT_PRICE.inputMicrosPerKToken
  ) +
  perThousand(AI_MAX_OUTPUT_TOKENS, AI_CHAT_PRICE.outputMicrosPerKToken)

/**
 * Full configuration exercising every optional block:
 *  - lifecycle hook (beforeProvision rejects non-.test emails to demo a hook aborting provisioning)
 *  - declarative plans + quotas
 *  - read replicas (single replica is the primary in this demo)
 *  - backup retention with two tiers
 *  - soft-delete TTL
 */
export default {
  // ─── Schema and connection names ─────────────────────────────────
  backofficeSchemaName: 'backoffice',
  backofficeConnectionName: 'backoffice',
  centralSchemaName: 'public',
  centralConnectionName: 'public',
  tenantConnectionNamePrefix: 'tenant_',
  tenantSchemaPrefix: 'tenant_',

  // ─── Resolution ──────────────────────────────────────────────────
  resolverStrategy: 'header' as TenantResolverStrategy,
  tenantHeaderKey: env.get('TENANT_HEADER_KEY'),
  baseDomain: env.get('APP_DOMAIN'),

  // ─── Membership gate (cross-tenant IDOR firewall) ────────────────
  // Denies any request whose credentials don't belong to the resolved tenant:
  // a bearer token is checked against the tenant guard (the token must exist
  // in the resolved tenant's own schema), and the e2e stand-in principal
  // header must match the tenant id. Anonymous requests stay allowed so the
  // demo remains explorable with bare curl. See the branch-by-branch
  // reasoning in app/security/membership_authorizer.ts; exercised by the
  // membership_gate, auth_realms and crypto IDOR e2e.
  authorizeTenantAccess: createMembershipAuthorizer(),

  // Health, admin and the Stripe webhook don't carry a tenant, so let them
  // through. The webhook resolves its tenant later from the event's customer id.
  ignorePaths: ['/livez', '/readyz', '/healthz', '/metrics', '/admin', '/webhooks/billing'],

  schemaCacheTtl: 300,
  maintenanceSchedule: { backupHour: 2, migrateAllHour: 3 },

  // ─── Admin impersonation ─────────────────────────────────────────
  // Powers `tenant:impersonate`, the admin `/admin/impersonate` route, and
  // ImpersonationMiddleware. The secret must be ≥ 32 chars; in a real app
  // load it from a secret manager. Never commit it.
  impersonation: {
    secret: 'demo-impersonation-secret-not-for-production-0123456789abcdef0123',
  },

  // ─── Circuit breaker ─────────────────────────────────────────────
  // `volumeThreshold: 10` is friendlier in dev than the default `2`,
  // which trips immediately on a single bad seed.
  circuitBreaker: {
    threshold: 50,
    resetTimeout: 30_000,
    rollingCountTimeout: 10_000,
    volumeThreshold: 10,
  },

  // ─── Per-tenant queues ───────────────────────────────────────────
  queue: {
    tenantQueuePrefix: 'tenant_queue_',
    defaultConcurrency: 1,
    attempts: 3,
    redis: {
      host: env.get('QUEUE_REDIS_HOST'),
      port: env.get('QUEUE_REDIS_PORT'),
      password: env.get('REDIS_PASSWORD'),
      db: env.get('QUEUE_REDIS_DB'),
    },
  },

  // ─── Backups ─────────────────────────────────────────────────────
  backup: {
    storagePath: env.get('BACKUP_STORAGE_PATH', './storage/backups'),
    metadataTtl: 86_400,
    pgConnection: {
      host: env.get('DB_HOST'),
      port: env.get('DB_PORT'),
      user: env.get('DB_USER'),
      password: env.get('DB_PASSWORD', ''),
      database: env.get('DB_DATABASE'),
    },
    s3: env.get('BACKUP_S3_ENABLED')
      ? {
          enabled: true,
          bucket: env.get('BACKUP_S3_BUCKET', ''),
          region: env.get('BACKUP_S3_REGION', 'us-east-1'),
          endpoint: env.get('BACKUP_S3_ENDPOINT', ''),
          accessKeyId: env.get('AWS_ACCESS_KEY_ID', ''),
          secretAccessKey: env.get('AWS_SECRET_ACCESS_KEY', ''),
        }
      : undefined,

    // Two-tier retention. tenant:backups:run reads this.
    retention: {
      defaultTier: 'standard',
      tiers: {
        standard: { intervalHours: 24, keepLast: 7 },
        premium: { intervalHours: 6, keepLast: 30 },
      },
      // Pick the tier from the tenant's typed metadata. See app/models/backoffice/tenant.ts.
      getTier: (tenant: any) => tenant.metadata?.tier ?? 'standard',
    },
  },

  // ─── Cache (BentoCache) ──────────────────────────────────────────
  cache: {
    ttl: 300,
    redis: {
      host: env.get('CACHE_REDIS_HOST'),
      port: env.get('CACHE_REDIS_PORT'),
      password: env.get('REDIS_PASSWORD'),
      db: env.get('CACHE_REDIS_DB'),
    },
  },

  // ─── Lifecycle hooks (declarative form) ──────────────────────────
  // `beforeProvision` runs inside the InstallTenant job; throwing aborts
  // provisioning and the tenant flips to status=failed.
  // `after*` hooks are best-effort and continue on error.
  hooks: {
    // Demo-only business rule, deliberately placed in the hook to show a
    // throwing beforeProvision aborting provisioning (status flips to failed,
    // see tests/e2e/full.spec.ts). A production app would keep domain rules
    // like this in a service or validator; email shape already lives in
    // app/validators/tenants_validator.ts.
    beforeProvision: async ({ tenant }) => {
      if (!tenant.email.endsWith('.test')) {
        throw new Error(
          `Demo enforces *.test emails only — got "${tenant.email}". This shows beforeProvision aborting.`
        )
      }
    },

    // Seeds a demo user inside each freshly migrated tenant schema so the
    // tenant realm has someone to log in as. Gated on DEMO_SEED_TENANT_USERS
    // (absent = off) so only the demo/e2e stacks grow well-known credentials;
    // idempotent via updateOrCreate, and after-phase hook errors log and
    // continue, so a concurrent-migrate race cannot fail the migration.
    // The inProduction refusal mirrors demo:seed's: even a production deploy
    // that copied .env.example wholesale never grows these credentials.
    afterMigrate: async ({ tenant, direction }) => {
      if (direction !== 'up') return
      if (!env.get('DEMO_SEED_TENANT_USERS')) return
      const { default: app } = await import('@adonisjs/core/services/app')
      if (app.inProduction) return
      const { tenancy } = await import('@adonisjs-lasagna/saas-tenancy')
      const { default: TenantUser } = await import('#app/models/tenant_scoped/tenant_user')
      const { DEMO_TENANT_USER } = await import('#app/helpers/demo_credentials')
      await tenancy.run(tenant, async () => {
        await TenantUser.updateOrCreate(
          { email: DEMO_TENANT_USER.email },
          { password: DEMO_TENANT_USER.password, fullName: DEMO_TENANT_USER.fullName }
        )
      })
    },
  } satisfies DeclarativeHooks,

  // ─── Soft-delete TTL ─────────────────────────────────────────────
  // tenant:purge-expired drops schemas older than this many days.
  softDelete: {
    retentionDays: 30,
  },

  // ─── Compliance tooling seam ─────────────────────────────────────
  // Powers `tenant:gdpr:anonymize` (GDPR Art.17 erasure-by-anonymization). The
  // package never touches your models. YOU decide what PII is and how to mask
  // it. This runs inside tenancy.run(tenant), so Note queries hit the tenant's
  // own schema. Honors dryRun (count, don't write) and returns { affected } for
  // the audit trail. Here Note stands in for a PII-bearing model.
  compliance: {
    anonymize: async ({ dryRun }: { dryRun: boolean }) => {
      const { default: Note } = await import('#app/models/tenant_scoped/note')
      const notes = await Note.all()
      if (dryRun) return { affected: notes.length }
      for (const note of notes) {
        note.title = 'Redacted'
        note.body = null
        await note.save()
      }
      return { affected: notes.length }
    },
  },

  // ─── Plans + quotas ──────────────────────────────────────────────
  // The demo middleware enforceQuota('apiCallsPerDay') is wired on /demo/notes.
  plans: {
    defaultPlan: 'free',
    definitions: {
      free: {
        limits: {
          apiCallsPerDay: 50,
          notesPerTenant: 10,
          // The AI currency budget, in micros of config.ai.cost.currency. Small on
          // purpose: the e2e has to be able to reach it inside one test run.
          aiCostMicros: 5_000,
        },
      },
      pro: { limits: { apiCallsPerDay: 10_000, notesPerTenant: 1_000, aiCostMicros: 500_000 } },
    },
    getPlan: (tenant: any) => tenant.metadata?.plan ?? 'free',
    // The fleet-wide denial-of-wallet ceiling, the one cap no per-tenant plan can widen.
    operatorCeiling: { aiCostMicros: 50_000_000 },
  },

  // ─── Billing (Stripe) ────────────────────────────────────────────
  // Added incrementally on top of the satellites above. The exact flow this
  // demonstrates lives in docs/guides/cookbook/adding-features-incrementally.md.
  // The keys are safe placeholders: BillingService.verify() runs at boot but
  // only validates the key shape (no network), and the e2e suite injects
  // MockStripe, so no real Stripe account is needed. `products` maps Stripe
  // product ids to plans declared in `plans.definitions` above.
  billing: {
    // Configurable so deploys can pick a provider without a code change (and so
    // the satellite_boot_failure e2e can point it at a bogus driver to prove the
    // billing provider fails the boot fast and names itself). Defaults to stripe.
    driver: env.get('BILLING_DRIVER', 'stripe'),
    stripe: {
      apiKey: env.get('STRIPE_API_KEY', 'sk_test_demo_placeholder_key'),
      webhookSecret: env.get('STRIPE_WEBHOOK_SECRET', 'whsec_demo_placeholder_secret'),
    },
    // Maps Stripe product OR price ids to plans declared in `plans.definitions`.
    // The demo checkout uses `price_pro_monthly`, so it is allowlisted directly
    // here; that is what lets the controller skip `allowUnknownPrices`.
    products: { prod_pro: 'pro', price_pro_monthly: 'pro' },
    defaultPlan: 'free',
  },

  // ─── Multi-tenant WebSockets (socket.io) ─────────────────────────
  // Provided by @adonisjs-lasagna/websockets. The provider attaches socket.io
  // to the HTTP server and isolates connections per tenant; start/socket.ts
  // registers the chat handlers. Browsers connect with
  // io(url, { auth: { tenantId } }). `authorize` is the seam for real auth.
  // The demo accepts any resolved, active tenant.
  websockets: {
    cors: { origin: true, credentials: true },
    handshake: { authKey: 'tenantId' },
    authorize: async () => true,
  },

  // ─── Read replica routing ────────────────────────────────────────
  // Local dev runs a single Postgres, so the "replica" falls back to the
  // primary host, enough to demonstrate the routing API. The deploy e2e
  // stack (deploy/docker-compose.e2e.yml) sets DB_REPLICA_HOST to a real
  // streaming standby, so reads on the `_read` connection genuinely leave
  // the primary. Disable by removing this block.
  tenantReadReplicas: {
    hosts: [{ host: env.get('DB_REPLICA_HOST', env.get('DB_HOST')), name: 'demo-replica-1' }],
    strategy: 'sticky',
    connectionSuffix: '_read',
  },

  // ─── Reporting (@adonisjs-lasagna/reporting) ─────────────────────
  // Opt into the monthly rollup read path (run `tenant:metrics:rollup` to fill it)
  // and clear the dashboard cache the moment a flush lands.
  reporting: {
    rollups: { enabled: true },
    cache: { invalidateOnFlush: true },
  },

  // ─── AI satellite (@adonisjs-lasagna/ai) ─────────────────────────
  // Fully offline in the demo: AppProvider registers a MockAIProvider (chat) and a
  // MockEmbeddingProvider (embed/retrieve) so the AI e2e run with no network. The
  // `dimension: 8` here is baked into the per-tenant `ai_embeddings vector(8)` column
  // by the satellite migration and matches the mock's vectors. `retrievalFilter`
  // returns the tenant-wide scope (isolation stays structural, per-tenant schema);
  // `authorizeAIAccess` is open for the demo; `resolvePrincipal` reads `x-ai-user`.
  // The AI routes are mounted under TenantGuard in start/routes.ts. `baseUrl` is an
  // unreachable https placeholder: the mock override means it is never dialed. The
  // AI e2e self-skip unless Postgres has the pgvector extension.
  ai: {
    allowedProviders: ['mock'],
    defaultProvider: 'mock',
    // Named, not inherited: the per-request cap below is derived from these two.
    maxPromptChars: AI_MAX_PROMPT_CHARS,
    maxTokens: AI_MAX_OUTPUT_TOKENS,
    authorizeAIAccess: () => true,
    resolvePrincipal: (ctx: any) => ctx.request.header('x-ai-user') ?? null,
    rateLimit: { limit: 5, windowSeconds: 60 },
    audit: { enabled: true },
    // The companion device session: a phone contributes one payload to a session a
    // desktop already has open. On here because the mount is the part of it worth
    // demonstrating — the handoff is the one route this package puts OUTSIDE the
    // guarded group, and the only way to see that is to reach it without a tenant
    // guard in front. `handoffPerMinute` is tuned small for the same reason the
    // breaker above is: the e2e has to be able to reach the limit it asserts.
    companion: {
      enabled: true,
      // Open for the demo, exactly as `authorizeAIAccess` is. The point of the hook
      // is that the mount refuses to boot without an answer either way; a deployment
      // that means "token only" writes `acknowledgeNoCompanionGate` instead.
      authorizeHandoff: () => true,
      handoffPerMinute: 4,
    },
    // The provider-health breaker, tuned small so the e2e can actually reach it inside
    // the demo's own 5-requests-per-minute rate limit. Production defaults are 20
    // observations over 60s and a 30s open window; the shape is identical.
    providerCircuit: {
      volumeThreshold: 3,
      errorRateThreshold: 0.3,
      openMs: 2_000,
    },
    embedding: {
      provider: 'mock-embedding',
      apiKey: 'demo-embeddings-key',
      baseUrl: 'https://embeddings.invalid',
      // Named explicitly because the cost gate prices what the REQUEST asks for,
      // and an ingest that names no model asks for "", which no price book can
      // price. Matches what the mock reports back, so stored rows are unchanged.
      defaultModel: 'mock-embedding-v1',
      dimension: 8,
      authorizeIngestion: () => true,
    },
    retrieval: { retrievalFilter: () => ({ kind: 'all' as const }) },
    // The currency cost governor. The price book is the HOST's, always: this demo writes
    // one for its own offline mock, and a model outside it is refused 402 rather than
    // admitted free, which is what makes an unpriced model a visible decision.
    cost: {
      // Every model this demo actually calls has to be in here, embeddings
      // included: an ingest is a priced egress like any other, and a price book
      // that only knows the chat model refuses `/ai/embed` 402 for the same
      // reason it would refuse an unknown chat model.
      priceBook: (_tenant: any, { model }: { provider: string; model: string }) =>
        ({
          // The same entry the cap at the top of this file is derived from. One copy,
          // so a price change moves the ceiling and the cap together.
          'mock-small': AI_CHAT_PRICE,
          'mock-embedding-v1': { inputMicrosPerKToken: 1, outputMicrosPerKToken: 0 },
        })[model] ?? null,
      currency: 'DEMO',
      // A per-request ceiling, so one enormous ask cannot spend a whole day's budget in a
      // single call the way a per-day budget alone would allow. Derived from the worst
      // case these bounds admit (see the top of this file); a cap above that ceiling is
      // decoration.
      maxRequestMicros: Math.ceil(AI_WORST_CASE_MICROS * 0.75),
      softThresholdRatio: 0.5,
    },
    // A demo output-redaction (DLP) hook: strip anything shaped like an SSN from
    // the model's streamed output. Host-owned defense-in-depth, NEVER the isolation
    // control. Tenant-context purity and the mandatory output bound stay the real
    // guarantees, and they run whether or not this hook is set.
    // Proven end to end by the ai_output_redaction e2e.
    redactOutput: (_ctx: any, _tenant: any, chunk: string) =>
      chunk.replace(/SSN-\d{3}-\d{2}-\d{4}/g, '[redacted]'),
  },

  // ─── crypto satellite (@adonisjs-lasagna/crypto) ─────────────────
  // Field-level encryption with per-(subject × category) DEKs. The demo runs the
  // dev-grade `env` KeyProvider (KEK derived from APP_KEY); prod binds Vault/KMS.
  // `secureNote.secret` is the one demo encrypted field, blind-index searchable.
  // The erasabilityResolver is the governance gate crypto CONSULTS before a shred
  // (I7): crypto NEVER decides erasability itself. This demo policy marks the
  // `demo-secret` category consent-based (erasable on request) and refuses every
  // other category fail-closed — the shape a real rental fills in from its lawyer's
  // retention table (see packages/crypto/PRODUCTION_READINESS.md §5.1). The crypto
  // e2e drives encrypt/decrypt, blind-index search, and crypto-shred over HTTP.
  crypto: {
    keyProvider: 'env',
    fields: {
      'secureNote.secret': { category: 'demo-secret', searchable: true },
    },
    erasabilityResolver: (_tenant: any, _subject: string, category: string) =>
      category === 'demo-secret'
        ? { erasable: true, reason: 'consent' }
        : { erasable: false, reason: `category '${category}' is not erasable on request` },
  },
} as const
