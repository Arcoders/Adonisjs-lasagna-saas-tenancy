import type { Database } from '@adonisjs/lucid/database'
import type { ResolvedMultitenancyConfig } from '../../types/config.js'
import { emitIsthmusEvent } from '../../isthmus/audit.js'
import IsolationConfigException from '../../exceptions/unpublished/isolation_config_exception.js'
import { CONFIG_DEFAULTS } from '../../boot/config_defaults.js'
import {
  INFRASTRUCTURE_CONNECTIONS,
  setDerivedConnectionCeiling,
} from './process_connection_budget.js'

/**
 * The connection ceiling DERIVED at boot from what the server says it can hold, which is the one
 * number `AUDIT-2026-09-14.md`'s section K calls "the one item here that becomes an incident".
 *
 * WHAT WAS WRONG WITH CONFIGURING IT. `maxTenantConnections` and the ceiling above it were both
 * host-configured and derived from nothing: PostgreSQL's `max_connections` was never read, so a busy
 * multi-node deployment exhausted the server with every node individually under its own cap, and the
 * operator's only warning was a docblock asking them to keep the product of two numbers "safely
 * under `max_connections * poolMax`" by hand. The derivation is `11-config-boot.md`'s boot-time
 * construct applied to the number that decides whether schema-per-tenant scales: the server reports
 * what it has, the host declares how many processes share it and how much to leave for everyone
 * else, and the share is arithmetic rather than opinion.
 *
 * THE THREE POSTURES BELOW ARE THE USER'S DECISIONS OF 2026-11-01, each taken against the
 * alternative, and they are written here because this is where a reader meets them.
 *
 * First, a read that FAILS does not stop a boot. The derivation is an upgrade of the ceiling and not
 * a precondition for starting: when the server cannot be asked (its process is down, the role may
 * not read the setting, a pooler answers for itself) the ceiling falls back to the configured field,
 * which is today's behaviour, and the fact is warned about rather than swallowed. The alternative,
 * refusing unless the host sets an acknowledgement flag, turns a database that is briefly down at
 * boot into a host that will not start, and the hardening round of 2026-09-17 counted four host
 * classes a refusal written that way would have bricked.
 *
 * Second, a configuration that cannot FIT does stop a boot. When the derived share cannot hold what
 * this host has configured as its maximum appetite, boot refuses and names every number in the sum,
 * because the posture it demands is always reachable: lower the cap, raise `max_connections`, or
 * correct the node count. That is the condition `00-foundation.md` puts on a refusal, and it is the
 * literal reading of the audit's "a configuration that cannot fit is refused".
 *
 * Third, the configured field STAYS and can only tighten. The derived number is the authority, so
 * the field stops being where the ceiling comes from, and a host that wants a tighter bound than its
 * share (the one behind a transaction pooler, where `max_connections` answers for the pooler and not
 * for the server) keeps a way to ask for one. The effective ceiling is the lower of the two.
 */

/** What to leave for everyone who is not this fleet: psql, migrations from a laptop, monitoring. */
export const DEFAULT_RESERVED_CONNECTION_HEADROOM = 10

/**
 * The most processes a single PostgreSQL server is admitted to be shared by.
 *
 * It is a real bound and not a round number: at more nodes than this, the share of any server a host
 * can actually buy cannot hold even the three connections sol opens outside any pool, so the fit
 * refusal below would fire for every configuration anyway and the bound only makes the diagnostic
 * arrive at the bounds check instead.
 */
export const MAX_DEPLOYMENT_NODES = 1024

/** What the server says about its own capacity. Both numbers are the server's, not the host's. */
export interface ServerConnectionLimits {
  /** `max_connections`: every connection slot the server has. */
  readonly maxConnections: number
  /** `superuser_reserved_connections`: slots this role can never have. */
  readonly superuserReserved: number
}

/**
 * This process's share of the server, and what it is allowed to want.
 *
 * `appetite` is the sum the share is held against: the tenant pool's cap, the replica pool's cap
 * when replicas are configured, and the three connections outside any pool. It is the whole sum
 * rather than the tenant pool alone because F88 made the ceiling the process's, and a host with
 * replicas configured has twice the appetite the old per-pool reading would have counted.
 */
export interface CeilingDerivation {
  readonly share: number
  readonly appetite: number
  readonly breakdown: {
    readonly maxTenantConnections: number
    readonly replicaConnections: number
    readonly infrastructure: number
  }
}

/**
 * The arithmetic, as a pure function so the refusal it decides can be tested without a server.
 *
 * `Math.floor` because a share is a count of connections and half a connection is none. The two
 * server numbers are subtracted before the division: reserved superuser slots are not this fleet's
 * to divide, and the headroom is what the host chose to leave behind.
 */
export function deriveCeiling(
  limits: ServerConnectionLimits,
  headroom: number,
  nodes: number,
  appetite: CeilingDerivation['breakdown']
): CeilingDerivation {
  const usable = limits.maxConnections - limits.superuserReserved - headroom
  return {
    share: Math.floor(Math.max(0, usable) / nodes),
    appetite: appetite.maxTenantConnections + appetite.replicaConnections + appetite.infrastructure,
    breakdown: appetite,
  }
}

/** The appetite this configuration declares, read off the resolved config. */
export function connectionAppetite(
  config: ResolvedMultitenancyConfig
): CeilingDerivation['breakdown'] {
  const replicas = config.tenantReadReplicas
  return {
    maxTenantConnections: config.isolation.maxTenantConnections,
    // Only when replicas are configured: an unconfigured replica pool opens nothing, and counting
    // its default cap would refuse boots over connections no host will ever open.
    replicaConnections:
      replicas && replicas.hosts.length > 0
        ? (replicas.maxReplicaConnections ??
          CONFIG_DEFAULTS.tenantReadReplicas.maxReplicaConnections)
        : 0,
    infrastructure: INFRASTRUCTURE_CONNECTIONS,
  }
}

/**
 * Ask the server for its two numbers, or answer `undefined` when it cannot be asked.
 *
 * One round trip on the central connection, which is registered by the host's `config/database.ts`
 * and is the connection sol's own central plane already uses. Every failure maps to `undefined`
 * rather than to a number, which is the whole reason this function exists separately from the
 * arithmetic: "the server did not answer" is not a capacity.
 */
export async function readServerConnectionLimits(
  db: Database,
  connectionName: string
): Promise<ServerConnectionLimits | undefined> {
  try {
    const result = await db
      .connection(connectionName)
      .rawQuery(
        `select current_setting('max_connections') as max_connections, ` +
          `current_setting('superuser_reserved_connections') as superuser_reserved`
      )
    const row = (result as { rows?: Array<Record<string, unknown>> } | undefined)?.rows?.[0]
    const maxConnections = Number(row?.['max_connections'])
    const superuserReserved = Number(row?.['superuser_reserved'])
    if (!Number.isFinite(maxConnections) || maxConnections < 1) return undefined
    return {
      maxConnections,
      superuserReserved: Number.isFinite(superuserReserved) ? superuserReserved : 0,
    }
  } catch {
    return undefined
  }
}

/** Where a diagnostic goes. The installer defers its logging to `app.booted`, so it passes a sink. */
export type CeilingWarning = (message: string) => void

/**
 * Derive the ceiling and install it, or refuse the boot, or warn and leave the configured one alone.
 *
 * Returns what it did, so the caller and a spec can both read the outcome rather than inferring it
 * from a log line. It is called from `isolation_wiring.boot()` for the two drivers that own a
 * per-tenant pool; `rowscope-pg` shares one connection and `sqlite-memory` has no server, so there
 * is nothing to divide for either.
 */
export async function applyDerivedConnectionCeiling(options: {
  db: Database
  config: ResolvedMultitenancyConfig
  warn: CeilingWarning
}): Promise<
  { kind: 'derived'; ceiling: number } | { kind: 'unreadable' } | { kind: 'not-declared' }
> {
  const { db, config, warn } = options
  const nodes = config.isolation.deploymentNodes
  if (nodes === undefined) {
    // THE ABSENCE IS NOT A ONE. A fleet that forgot this field would get a share computed as if it
    // were the only process on the server, which is precisely the incident the derivation exists to
    // prevent, so an undeclared node count means no derivation at all and a diagnostic naming the
    // field. One is a perfectly good VALUE and a terrible default.
    warn(
      `multitenancy: isolation.deploymentNodes is not set, so the connection ceiling cannot be ` +
        `derived from the server's max_connections and stays whatever ` +
        `isolation.maxTenantConnectionsHardCeiling says (unset means no ceiling). Declare how many ` +
        `processes share this PostgreSQL server and sol will divide its capacity for you, refusing ` +
        `a configuration that cannot fit instead of letting the fleet exhaust the server with ` +
        `every node under its own cap.`
    )
    return { kind: 'not-declared' }
  }

  const limits = await readServerConnectionLimits(db, config.centralConnectionName)
  if (limits === undefined) {
    warn(
      `multitenancy: could not read max_connections from the "${config.centralConnectionName}" ` +
        `connection, so the connection ceiling is not derived and stays whatever ` +
        `isolation.maxTenantConnectionsHardCeiling says (unset means no ceiling). This is a ` +
        `diagnostic and not a refusal on purpose: a database that is briefly unreachable at boot ` +
        `must not stop this process from starting. Check that the role sol connects as may read ` +
        `current_setting('max_connections'), and note that a transaction pooler answers for itself ` +
        `rather than for the server.`
    )
    return { kind: 'unreadable' }
  }

  const headroom =
    config.isolation.reservedConnectionHeadroom ?? DEFAULT_RESERVED_CONNECTION_HEADROOM
  const derivation = deriveCeiling(limits, headroom, nodes, connectionAppetite(config))

  if (derivation.share < derivation.appetite) {
    // The one refusal, and it reuses `guard.config_bounds` rather than claiming an isthmus row of
    // its own: the bug class of that row is `config-out-of-bounds` and that is exactly this, with
    // the bound coming from the server instead of from a constant. The row's `guardFile` names
    // `boot/assert_config_bounds.ts` and keeps naming it, which is the same divergence SCP-04 took
    // on `seal.tenant_context` and left where it left it: whether a second emission site is a
    // widened `guardFile` or a second row is a wave 10 question for `09-isthmus.md`'s GRD-01.
    emitIsthmusEvent('guard.config_bounds', {
      metadata: {
        path: 'isolation.maxTenantConnections',
        rule: `fit within this node's share of max_connections (${derivation.share})`,
      },
    })
    throw new IsolationConfigException(
      `multitenancy: this node's share of the database cannot hold what it is configured to want. ` +
        `The server reports max_connections=${limits.maxConnections} with ` +
        `superuser_reserved_connections=${limits.superuserReserved}; ` +
        `isolation.reservedConnectionHeadroom leaves ${headroom} for everyone else; ` +
        `isolation.deploymentNodes=${nodes} processes share what is left, so this node's share is ` +
        `${derivation.share} connection(s). It wants ${derivation.appetite}: ` +
        `${derivation.breakdown.maxTenantConnections} for the tenant pool ` +
        `(isolation.maxTenantConnections), ${derivation.breakdown.replicaConnections} for the read ` +
        `replicas, and ${derivation.breakdown.infrastructure} for the template, central and ` +
        `backoffice connections. Lower isolation.maxTenantConnections, raise the server's ` +
        `max_connections, or correct isolation.deploymentNodes.`
    )
  }

  setDerivedConnectionCeiling(derivation.share)
  return { kind: 'derived', ceiling: derivation.share }
}
