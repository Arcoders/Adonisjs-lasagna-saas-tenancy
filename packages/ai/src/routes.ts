import router from '@adonisjs/core/services/router'
import app from '@adonisjs/core/services/app'
import logger from '@adonisjs/core/services/logger'
import {
  AI_ROUTE_OPERATIONS,
  assertAiExtractReviewEvidenced,
  assertAiMountAllowed,
  assertCompanionMountAllowed,
  resolveAiRouteOperations,
  type AiRouteOperation,
  type MultitenancyAiRoutesOptions,
} from './routes/mount_gate.js'
import { hasExtractSchemas } from './gateway/extract_registry.js'
import type { MultitenancyConfigWithAi } from './config/define_config.js'

/**
 * Mount the AI gateway routes. Call from `start/routes.ts`, AFTER the kernel
 * middleware is defined, passing your chain with TenantGuard first and your
 * auth middleware after it:
 *
 * @example
 *   // start/routes.ts
 *   import { multitenancyAiRoutes } from '@adonisjs-lasagna/ai'
 *   import { middleware } from '#start/kernel'
 *
 *   multitenancyAiRoutes({ middleware: [middleware.tenantGuard(), middleware.auth()] })
 *
 * Fail-closed: refuses to mount without a middleware chain, without
 * `config.ai`, or without a membership gate (`config.ai.authorizeAIAccess`)
 * unless the host explicitly sets `acknowledgeNoMembershipGate: true`, in
 * which case the acknowledged posture is logged and kept visible by the
 * `ai_membership_gate` doctor check. The controller re-runs the gate per
 * request, so a mis-ordered chain still cannot stream unauthorized.
 *
 * Endpoints (relative to the prefix, default `/ai`), one per operation name a host
 * may pass in `operations`:
 *   chat     POST /chat            SSE stream (`Idempotency-Key` and `Last-Event-ID` honoured)
 *   embed    POST /embed           ingest embeddings into the tenant vector store (JSON; 202 + jobId
 *                                  when `config.ai.embedding.ingestion.enabled` and the body names
 *                                  a sourceUrl)
 *            GET  /embed/jobs/:id  status of one offloaded ingest (404 when the offload is off)
 *   retrieve POST /retrieve        similarity search over the tenant vector store (JSON)
 *   extract  POST /extract         a document in, a schema-validated object out (JSON;
 *                                  `Idempotency-Key` honoured; mounted only when
 *                                  `config.ai.extract.schemas` declares at least one)
 *            POST /extract/feedback  a person corrected a field the model filled: the
 *                                  paths only, never the values (JSON, free; mounted
 *                                  with /extract)
 *   budget   GET  /budget          this tenant's currency budget position (JSON, free)
 *   audit    GET  /audit           the tenant-scoped audit read surface (admin-gated, SELECT-only)
 *   companion POST /companion      the desktop's SSE channel for a phone handoff (mounted only
 *                                  when `config.ai.companion.enabled`)
 *             POST /companion/handoff  the phone's one payload. Declared OUTSIDE the guarded
 *                                  group under `options.companion.handoffMiddleware`, because
 *                                  the phone carries no principal and posts raw bytes
 *
 * Each operation's wiring lives in its own module under `routes/operations/` and is
 * loaded by the dynamic import below, never by this file. Mounting FIRES that import
 * and does not await it, so boot never blocks on parsing a controller; the route
 * closure awaits the same memoized promise, so the first request does not pay for it
 * either. An operation left out of `operations` is neither mounted nor loaded.
 *
 * This module imports Adonis service singletons (router/app/logger), so it is
 * boot-unsafe BY DESIGN: import it from route files only, never from unit
 * specs (the pure mount logic lives in `routes/mount_gate.ts` for those).
 */
export function multitenancyAiRoutes(options: MultitenancyAiRoutesOptions): void {
  const ai = app.config.get<MultitenancyConfigWithAi>('multitenancy')?.ai
  const { warning } = assertAiMountAllowed(options, ai)
  if (warning) logger.warn(warning)

  const mounted = resolveAiRouteOperations(options.operations)
  const prefix = options.prefix ?? '/ai'

  // The companion operation is the one that cannot be registered entirely from
  // inside the group, because half of it must not run the group's middleware: the
  // phone carries no session, no auth header and no principal, and its body is a
  // photograph rather than the JSON a tenant-scoped chain forces. Adonis route
  // groups have no exclusion API, so the only shape available is to declare that
  // route outside the group with its own chain, which is what the billing satellite
  // already does for its webhook.
  //
  // So the phone route is registered here, at the fully-spelled path, and the mount
  // table below registers the desktop route relatively inside the group. One
  // operation, one module, one dynamic import: the split is in the wiring, not in
  // the code that answers.
  const companionMounted = mounted.has('companion') && ai?.companion?.enabled === true
  let mountCompanionAttach: (() => void) | undefined
  if (companionMounted) {
    const { warning: companionWarning } = assertCompanionMountAllowed(options, ai)
    if (companionWarning) logger.warn(companionWarning)
    const load = preload(() => import('./routes/operations/companion.js'))
    const handoff = router.post(`${prefix}/companion/handoff`, async (ctx) =>
      (await load()).handoff(ctx)
    )
    ;(handoff as any).use(options.companion!.handoffMiddleware)
    mountCompanionAttach = () => {
      router.post('/companion', async (ctx) => (await load()).attach(ctx))
    }
  }

  // One entry per operation name, and the type is what keeps the two in step: a name
  // added to AI_ROUTE_OPERATIONS with no mount site here does not compile, and a
  // mount site with no name does not either. That matters more than it looks, because
  // an operation missing from the union would be an operation no host could ever
  // allow-list and every host would silently get.
  const mount: Record<AiRouteOperation, () => void> = {
    chat: () => {
      const load = preload(() => import('./routes/operations/chat.js'))
      router.post('/chat', async (ctx) => (await load()).chat(ctx))
    },
    embed: () => {
      const load = preload(() => import('./routes/operations/embed.js'))
      router.post('/embed', async (ctx) => (await load()).embed(ctx))
      router.get('/embed/jobs/:id', async (ctx) => (await load()).jobStatus(ctx))
    },
    retrieve: () => {
      const load = preload(() => import('./routes/operations/retrieve.js'))
      router.post('/retrieve', async (ctx) => (await load()).retrieve(ctx))
    },
    extract: () => {
      // Structured extraction. Mounted only when the host declared at least one schema,
      // for the same reason /budget was once conditional: a route whose every answer is
      // "no such schema" is worse than no route at all. Checked BEFORE the preload, so a
      // deployment with no schemas does not load the extraction stack to not use it.
      if (!hasExtractSchemas(ai?.extract)) return
      // A review rule with nothing to evidence it refuses the boot rather than the
      // hundredth paid extraction. Here rather than in `validate_config` because the
      // rule only applies to a deployment that actually serves this route, and because
      // one of its two halves is an environment variable rather than config.
      assertAiExtractReviewEvidenced({ ai, appKey: process.env.APP_KEY })
      const load = preload(() => import('./routes/operations/extract.js'))
      router.post('/extract', async (ctx) => (await load()).extract(ctx))
      // The correction loop's write side. Same module, same condition, same block,
      // and deliberately NOT its own operation name: a correction is meaningless
      // without the extraction it corrects, so a host that allow-lists `extract`
      // gets both or neither rather than being able to serve answers it has no way
      // to be told are wrong.
      router.post('/extract/feedback', async (ctx) => (await load()).extractFeedback(ctx))
    },
    budget: () => {
      const load = preload(() => import('./routes/operations/budget.js'))
      router.get('/budget', async (ctx) => (await load()).budget(ctx))
    },
    audit: () => {
      const load = preload(() => import('./routes/operations/audit.js'))
      router.get('/audit', async (ctx) => (await load()).audit(ctx))
    },
    companion: () => {
      // Conditional on `config.ai.companion.enabled`, for the reason `/extract` is
      // conditional on having schemas: a deployment that has not decided who may
      // hand a document to a session should not be serving the endpoint that
      // accepts one, and a route whose every answer is "this feature is off" is
      // worse than no route. The phone's half was already registered above, along
      // with the gate that refuses this mount without a handoff chain.
      mountCompanionAttach?.()
    },
  }

  const group = router.group(() => {
    // Walked in the catalogue's order rather than the host's, so two deployments that
    // asked for the same operations register the same routes in the same order.
    for (const operation of AI_ROUTE_OPERATIONS) {
      if (mounted.has(operation)) mount[operation]()
    }
  })
  if (prefix) group.prefix(prefix)
  ;(group as any).use(options.middleware)
}

/**
 * Start loading one operation's module now, and hand back the handle its route
 * closures will await.
 *
 * The import is fired here and deliberately not awaited: mounting stays synchronous,
 * which is what the router needs, and boot does not block on parsing a module graph
 * no request has asked for yet. By the time a request arrives the module has almost
 * always resolved, and a request that beats it simply awaits the same promise rather
 * than triggering a second load.
 *
 * The `catch` is not swallowing anything. The closure awaits the SAME promise and
 * still rejects there, where there is a request to answer with a 500 and a stack that
 * names the route. It is here only because an unawaited rejection at mount time would
 * take the process down instead, pointing at nothing.
 */
function preload<T>(load: () => Promise<T>): () => Promise<T> {
  const pending = load()
  pending.catch((error) => {
    logger.error({ err: error }, 'multitenancy/ai: an AI operation module failed to load')
  })
  return () => pending
}

/**
 * The TYPE of an operation name is public; the catalogue behind it deliberately is
 * not. A host that could write `operations: [...AI_ROUTE_OPERATIONS]` would be back
 * to a list that grows on its own the next time this package adds a route, which is
 * the one property the option exists to prevent. Naming them costs a line and buys
 * an upgrade that cannot widen the surface.
 */
export type {
  AiCompanionRouteOptions,
  AiMiddlewareEntry,
  AiRouteMiddleware,
  AiRouteOperation,
  MultitenancyAiRoutesOptions,
} from './routes/mount_gate.js'
