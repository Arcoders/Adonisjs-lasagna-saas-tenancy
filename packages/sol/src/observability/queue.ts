import { createQueue } from '../adapters/queue_bullmq.js'
import type { TenantQueue } from '../contracts/queue.js'

/**
 * The job queue a host imports, and the only published binding of CTR-02's queue contract.
 *
 * IT IS THE RENAME `04-crosswalk.md` RECORDED, and the only one of the three that the crosswalk
 * spells out: `TenantQueueService` moves from `/services` to `/observability` and becomes `queue`,
 * with three measured import sites across `admin`, `ai` and `backup`. A consumer changes the path,
 * the symbol and the call shape in one edit, and the call shape is `queue.dispatch(...)` on a value
 * where it was `(await app.container.make(TenantQueueService)).dispatch(...)`.
 *
 * WHY IT IS A LINE IN THIS DIRECTORY, as with `tracer` and `breaker`: `24-layout.md` gives
 * `src/adapters/` no owning entry, and ABI-08 judges that every declaration reachable from a
 * published signature is exported by an entry owning its directory. The annotation is `TenantQueue`
 * rather than `ReturnType<typeof createQueue>`, so the published type is the contract's interface
 * and no bullmq type travels with it.
 *
 * WHY A MODULE CONST AND NOT A CONTAINER SINGLETON, which is the same argument the breaker's binding
 * carries and matters more here. The carried service was registered with
 * `container.singleton(TenantQueueService, ...)` and its docblock said, correctly, that resolving a
 * fresh instance per call would leak one ioredis connection per dispatch and make `destroy` and
 * `getAllStats` see an empty map. A published `const` beside that registration would be exactly the
 * second instance that docblock warns about, so the registration goes and this is the one instance.
 * The shutdown path is unchanged in substance and now reaches the same object the dispatch path
 * uses: `closeOwnedHandles` imports this binding instead of resolving the class, which also removes
 * the case its own comment described, where a container miss handed back an empty instance whose
 * `closeAll` was a silent no-op while real handles stayed open.
 */
export const queue: TenantQueue = createQueue()
