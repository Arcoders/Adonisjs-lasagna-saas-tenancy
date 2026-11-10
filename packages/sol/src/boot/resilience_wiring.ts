import ResilienceService from '../observability/resilience.js'
import ReadReplicaService from '../isolation/read_replica_service.js'
import type { InstallerContext, ProviderInstaller } from './installer.js'

/**
 * Runtime-protection service plane: the retry/timeout resilience helper and the read-replica LRU.
 * Both are register-only: each borrows a shared handle (the replica rides the shared
 * @adonisjs/redis connection), so neither owns a libuv handle to drain at shutdown. The quota
 * enforcer left with its package.
 *
 * THE BREAKER IS NO LONGER REGISTERED HERE, by CTR-02 of `12-contracts.md`. It is a published
 * binding now, `observability/breaker.ts`, which ABI-08 requires to be a declaration in a directory
 * `/observability` owns rather than the adapter's own export. A container registration beside that
 * const would be a second route to a SECOND object, and the breaker's whole state is two in-memory
 * maps, so a tenant could fail fast on one route and not on the other. Its timers are still
 * unref()-ed and it still owns no handle to drain, which is the fact this installer's own docblock
 * carried and `shutdown_handles.ts` repeats.
 */
export const resilienceWiring: ProviderInstaller = {
  name: 'resilience',

  register(ctx: InstallerContext): void {
    ctx.app.container.singleton(ResilienceService, () => new ResilienceService())
    ctx.app.container.singleton(ReadReplicaService, () => new ReadReplicaService())
  },
}
