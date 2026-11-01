import type { Database } from '@adonisjs/lucid/database'
import type { ConnectionManagerContract } from '@adonisjs/lucid/types/database'
import IsolationConfigException from '../../exceptions/unpublished/isolation_config_exception.js'

/**
 * What the caller knows about the connection that the manager cannot say for itself.
 *
 * `draining` is required and not optional, because an absent flag standing for "not draining" is the
 * fold that put ledger row F86 in the old core in the first place: a registration is not the same
 * fact as a usable pool, and a caller that has the answer must give it. The drivers that own no pool
 * pass `false` and say why at the call site.
 */
export interface ConnectionEstablishedFacts {
  /**
   * True while an eviction's `release()` for this connection is still tearing its pool down. The
   * connection is registered (Lucid's state is `closing`), so `manager.has()` reports it and a
   * client handed back from it fails mid-statement.
   */
  readonly draining: boolean
}

/**
 * Fail closed with a typed, actionable error if a tenant's connection was never
 * established, instead of letting Lucid throw an opaque "connection is not
 * registered" when the adapter asks for it. Single-sourced across the drivers that
 * own a per-tenant connection (schema-pg/database-pg via `PooledPgDriver`, and
 * sqlite-memory) so the message and the guard cannot drift between them. Drivers
 * whose connection is always registered (rowscope-pg's shared connection) don't
 * call it. A real Database always exposes a manager; a bare unit-test double
 * without one skips the check (the driver's own routing still covers it).
 *
 * IT REFUSES A DRAINING POOL TOO, which is ledger row F86. `manager.has()` is true for a connection
 * whose eviction is still draining it, so the assert passed and the adapter routed the statement to
 * a pool being torn down. The sibling path for the read-only firewall clone already refused exactly
 * that, with `hasPendingRelease` and this same exception, and the primary path carried no
 * equivalent: one of two structurally identical paths had the guard. The refusal is transient on
 * purpose and its message says so, because the next attempt succeeds once the drain settles and the
 * connection is re-registered by the entry path.
 */
export function assertTenantConnectionEstablished(
  tenantId: string,
  connectionName: string,
  db: Database,
  facts: ConnectionEstablishedFacts
): void {
  const manager = db.manager as ConnectionManagerContract | undefined
  if (manager && typeof manager.has === 'function' && !manager.has(connectionName)) {
    throw new IsolationConfigException(
      `Tenant connection "${connectionName}" is not established for tenant ${tenantId}. ` +
        `Enter tenant context first: request.tenant() on the HTTP path, or ` +
        `tenancy.run(tenant, fn) in jobs, scripts, and custom commands.`
    )
  }
  if (facts.draining) {
    throw new IsolationConfigException(
      `Tenant connection "${connectionName}" for tenant ${tenantId} is being recycled; refusing ` +
        `to serve a draining pool (fail-closed and transient: retry). An eviction released this ` +
        `connection and its pool has not finished draining, so a statement routed to it now would ` +
        `fail mid-flight.`
    )
  }
}
