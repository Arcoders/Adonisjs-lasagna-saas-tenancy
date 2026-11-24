import router from '@adonisjs/core/services/router'
import app from '@adonisjs/core/services/app'
import logger from '@adonisjs/core/services/logger'
import {
  AI_ROUTE_OPERATIONS,
  assertAiExtractReviewEvidenced,
  assertAiMountAllowed,
  assertCompanionMountAllowed,
  judgeAiMount,
  resolveAiRouteOperations,
  type AiMountOutcome,
  type AiMountSkipReason,
  type AiRouteOperation,
  type AiRouteReach,
  type MultitenancyAiRoutesOptions,
} from './mount_gate.js'
import { hasExtractSchemas } from '../extraction/extract_registry.js'
import { runAnonymouslyReachable } from '../guards/ai_guard_audit.js'
import type { MultitenancyConfigWithAi } from '../config/define_config.js'
import type { HttpContext } from '@adonisjs/core/http'

/**
 * Which operations register anything outside the authenticated group, declared once.
 *
 * K5 of `12-conformance-and-guards.md`, and it sits beside the mount table below because it is
 * the same census read a second way: a name added to `AI_ROUTE_OPERATIONS` with no entry here
 * does not compile, exactly as a name with no mount site does not.
 *
 * IT IS LOAD-BEARING AND NOT A LABEL, which is the thing to check before trusting it.
 * {@link mountUnauthenticated} reads it and refuses the boot for an operation declared
 * `'authenticated'`, and `check-ai-anonymous-route-scoped.mjs` holds the other direction: an
 * operation declared `'anonymous_prologue'` with no `mountUnauthenticated(` call is red. A record
 * that nothing read would be the resolved-validated-documented-and-unread shape this bundle
 * measured in sixty per cent of the old core.
 */
const AI_ROUTE_REACH: Record<AiRouteOperation, AiRouteReach> = {
  chat: 'authenticated',
  embed: 'authenticated',
  retrieve: 'authenticated',
  extract: 'authenticated',
  budget: 'authenticated',
  audit: 'authenticated',
  // The phone's handoff only. The desktop's attach is inside the group with everything else,
  // which is why this is a property of the OPERATION and the fence is a property of the request.
  companion: 'anonymous_prologue',
}

/**
 * The only way to register a route outside the authenticated group.
 *
 * `check-ai-anonymous-route-scoped.mjs` requires every `router.post(`, `router.get(` and
 * `router.put(` in this file that sits lexically outside the `router.group(` callback to be this
 * function's `handler` argument, and requires `runAnonymouslyReachable` to have exactly one
 * caller, which is here.
 *
 * What that buys is the thing the per-guard-id classification could not: a SECOND unauthenticated
 * route cannot be mounted without the scope, and a guard added anywhere inside its prologue
 * inherits the scope whether or not anybody remembered to classify it. The shipped arrangement
 * had one hand-written `dispatchPolicy: 'count-only'` on one guard id, while
 * `guard.ai_rate_limited` sat on the same anonymous route broadcasting by default, which is round
 * 1 location 220.
 *
 * `router` is a parameter rather than the module singleton this file already imports, so the
 * function is a function of its inputs and the scan is reading an argument rather than a closure.
 */
function mountUnauthenticated(
  routerService: typeof router,
  operation: AiRouteOperation,
  path: string,
  handler: (ctx: HttpContext) => Promise<void>
): ReturnType<typeof router.post> {
  if (AI_ROUTE_REACH[operation] !== 'anonymous_prologue') {
    // A boot refusal and not a warning. A route mounted outside the group for an operation
    // nobody declared anonymous is a middleware chain that silently does not run, and the
    // alternative to refusing is serving it.
    throw new Error(
      `[ai] ${operation} is declared '${AI_ROUTE_REACH[operation]}' in AI_ROUTE_REACH and ` +
        `cannot be mounted outside the authenticated group. Either the route belongs inside the ` +
        `group, or the operation's reach declaration is wrong and changing it is a decision ` +
        `about who may reach ${path} without a principal.`
    )
  }
  return routerService.post(path, async (ctx) => runAnonymouslyReachable(() => handler(ctx)))
}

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
  // B6 of `13-config-boot.md`: the gate hands back the PARSED chain, and that value is what
  // reaches `group.use` below. `options.middleware` is never read again in this function, which
  // `check-ai-route-chain-parsed.mjs` holds: the sink stops accepting `unknown`, and re-widening
  // it takes a second deliberate `as any` the scan can see.
  const { warning, chain } = assertAiMountAllowed(options, ai)
  if (warning) logger.warn(warning)

  const { mounted, named } = resolveAiRouteOperations(options.operations)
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
    const { warning: companionWarning, chain: handoffChain } = assertCompanionMountAllowed(
      options,
      ai
    )
    if (companionWarning) logger.warn(companionWarning)
    const load = preload(() => import('../companion/routes/companion.js'))
    const handoff = mountUnauthenticated(
      router,
      'companion',
      `${prefix}/companion/handoff`,
      async (ctx) => (await load()).handoff(ctx)
    )
    ;(handoff as any).use(handoffChain)
    mountCompanionAttach = () => {
      router.post('/companion', async (ctx) => (await load()).attach(ctx))
    }
  }

  // One entry per operation name, and the type is what keeps the two in step: a name
  // added to AI_ROUTE_OPERATIONS with no mount site here does not compile, and a
  // mount site with no name does not either. That matters more than it looks, because
  // an operation missing from the union would be an operation no host could ever
  // allow-list and every host would silently get.
  const mount: Record<AiRouteOperation, () => AiMountOutcome> = {
    chat: () => {
      const load = preload(() => import('../chat/routes/chat.js'))
      router.post('/chat', async (ctx) => (await load()).chat(ctx))
      return { registered: ['/chat'] }
    },
    embed: () => {
      const load = preload(() => import('../retrieval/routes/embed.js'))
      router.post('/embed', async (ctx) => (await load()).embed(ctx))
      router.get('/embed/jobs/:id', async (ctx) => (await load()).jobStatus(ctx))
      return { registered: ['/embed', '/embed/jobs/:id'] }
    },
    retrieve: () => {
      const load = preload(() => import('../retrieval/routes/retrieve.js'))
      router.post('/retrieve', async (ctx) => (await load()).retrieve(ctx))
      return { registered: ['/retrieve'] }
    },
    extract: () => {
      // Structured extraction. Mounted only when the host declared at least one schema,
      // for the same reason /budget was once conditional: a route whose every answer is
      // "no such schema" is worse than no route at all. Checked BEFORE the preload, so a
      // deployment with no schemas does not load the extraction stack to not use it.
      // A NAMED SKIP REASON AND NOT A BARE RETURN, which is B5's whole mechanism at this one
      // line: the closure's return type has no empty member, so the skip has to be reported and a
      // new skip condition with no reason is a compile error until the union widens.
      if (!hasExtractSchemas(ai?.extract)) return { skipped: 'extract_no_schemas' }
      // A review rule with nothing to evidence it refuses the boot rather than the
      // hundredth paid extraction. Here rather than in `validate_config` because the
      // rule only applies to a deployment that actually serves this route, and because
      // one of its two halves is an environment variable rather than config.
      assertAiExtractReviewEvidenced({ ai, appKey: process.env.APP_KEY })
      const load = preload(() => import('../extraction/routes/extract.js'))
      router.post('/extract', async (ctx) => (await load()).extract(ctx))
      // The correction loop's write side. Same module, same condition, same block,
      // and deliberately NOT its own operation name: a correction is meaningless
      // without the extraction it corrects, so a host that allow-lists `extract`
      // gets both or neither rather than being able to serve answers it has no way
      // to be told are wrong.
      router.post('/extract/feedback', async (ctx) => (await load()).extractFeedback(ctx))
      return { registered: ['/extract', '/extract/feedback'] }
    },
    budget: () => {
      const load = preload(() => import('../cost/routes/budget.js'))
      router.get('/budget', async (ctx) => (await load()).budget(ctx))
      return { registered: ['/budget'] }
    },
    audit: () => {
      const load = preload(() => import('../audit/routes/audit.js'))
      router.get('/audit', async (ctx) => (await load()).audit(ctx))
      return { registered: ['/audit'] }
    },
    companion: () => {
      // Conditional on `config.ai.companion.enabled`, for the reason `/extract` is
      // conditional on having schemas: a deployment that has not decided who may
      // hand a document to a session should not be serving the endpoint that
      // accepts one, and a route whose every answer is "this feature is off" is
      // worse than no route. The phone's half was already registered above, along
      // with the gate that refuses this mount without a handoff chain.
      if (mountCompanionAttach === undefined) return { skipped: 'companion_disabled' }
      mountCompanionAttach()
      // The handoff is registered OUTSIDE the group, above, and it is reported here because this
      // is the operation that owns it: an operation's `registered` list is what the host asked for
      // and got, not what this particular closure happened to call the router for.
      return { registered: ['/companion', '/companion/handoff'] }
    },
  }

  const registered: string[] = []
  const skipped: { operation: AiRouteOperation; reason: AiMountSkipReason }[] = []
  const group = router.group(() => {
    // Walked in the catalogue's order rather than the host's, so two deployments that
    // asked for the same operations register the same routes in the same order.
    for (const operation of AI_ROUTE_OPERATIONS) {
      if (!mounted.has(operation)) continue
      const outcome = mount[operation]()
      if ('skipped' in outcome) skipped.push({ operation, reason: outcome.skipped })
      else registered.push(...outcome.registered)
    }
  })
  if (prefix) group.prefix(prefix)
  ;(group as any).use(chain)

  // JUDGED AFTER THE GROUP IS WIRED AND NOT INSIDE THE WALK, which matters for the refusal: a
  // throw from inside `router.group`'s callback leaves the group half-built and the chain
  // unattached, so the one posture that refuses would be the one that leaves the router in a state
  // nothing here chose. The accumulation is pure data and `judgeAiMount` is a function of it, so
  // the whole decision unit-tests with no router at all.
  const { warnings } = judgeAiMount({ registered, skipped }, named)
  for (const notice of warnings) logger.warn(notice)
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
} from './mount_gate.js'
