import type { ApplicationService } from '@adonisjs/core/types'
import { queue } from '../observability/queue.js'

/**
 * Close the long-lived libuv handles owned by core's container singletons so a
 * graceful SIGTERM (the `app.terminate()` a worker or web process runs on the
 * signal) lets the event loop drain instead of hanging until the orchestrator
 * SIGKILLs it after the termination grace period.
 *
 * `MultitenancyProvider.shutdown()` delegates here. The logic lives in its own
 * module, with no eager-boot static imports of its own, so a case can drive it without standing up
 * an Ignitor, which is the same reason `shutdown_caches.ts` is extracted. MEASURED 2026-11-10: the
 * "regression spec" this sentence used to promise does not exist in this repository and nothing
 * under `tests/` names `closeOwnedHandles`, so what the extraction buys here is importability and
 * not a case. The queue contract's own spec is what covers `closeAll`.
 *
 * Only the tenant job queue owns such a handle: it keeps a persistent engine
 * handle per dispatched-to tenant, each holding its own ioredis TCP socket, and
 * nothing else closes them (`app.terminate()` drains Lucid's pools and the
 * shared `@adonisjs/redis` connection, but not these). A worker that processed
 * an InstallTenant job leaves exactly one such socket referenced, which was
 * enough to survive SIGTERM. The other long-lived objects are clean on this
 * axis: the breaker's timers are all `unref()`-ed, and the rate limiter borrows
 * the shared `@adonisjs/redis` connection rather than opening its own.
 *
 * IT IS THE PUBLISHED BINDING NOW AND NOT A CONTAINER LOOKUP, by CTR-02. What
 * that removes is a case this docblock used to describe as safe: resolving the
 * singleton in a process that never dispatched handed back an EMPTY instance
 * whose `closeAll()` was a no-op, which is only harmless while the instance the
 * dispatch path uses is the same one. Reaching the module const makes that true
 * by construction rather than by the container agreeing. The `app` argument
 * stays, because the provider passes it and a shutdown step that stops needing
 * it today may need it tomorrow; nothing here reads it.
 */
export async function closeOwnedHandles(_app: ApplicationService): Promise<void> {
  await queue.closeAll()
}
