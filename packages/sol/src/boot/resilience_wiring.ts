import CircuitBreakerService from '../observability/unpublished/circuit_breaker_service.js'
import ResilienceService from '../observability/resilience.js'
import ReadReplicaService from '../isolation/read_replica_service.js'
import type { InstallerContext, ProviderInstaller } from './installer.js'

/**
 * Runtime-protection service plane: the per-tenant circuit breaker, the retry/
 * timeout resilience helper and the read-replica LRU. All are register-only: each
 * borrows a shared handle (the breaker's opossum timers are unref()-ed, the
 * replica rides the shared @adonisjs/redis connection), so none owns a libuv
 * handle to drain at shutdown. The quota enforcer left with its package.
 */
export const resilienceWiring: ProviderInstaller = {
  name: 'resilience',

  register(ctx: InstallerContext): void {
    ctx.app.container.singleton(CircuitBreakerService, () => new CircuitBreakerService())
    ctx.app.container.singleton(ResilienceService, () => new ResilienceService())
    ctx.app.container.singleton(ReadReplicaService, () => new ReadReplicaService())
  },
}
