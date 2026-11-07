import type { Database } from '@adonisjs/lucid/database'
import type { ResolvedMultitenancyConfig } from '../../types/config.js'
import { emitIsthmusEvent } from '../../isthmus/audit.js'
import IsolationConfigException from '../../exceptions/unpublished/isolation_config_exception.js'
import { CONFIG_DEFAULTS } from '../../boot/config_defaults.js'
import { isIsolationFieldDeclared } from '../../boot/unpublished/declared_config_seam.js'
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
  /** This node's share of the server, in SERVER SOCKETS, which is what `max_connections` counts. */
  readonly share: number
  /**
   * What the configuration wants, in SOCKETS at peak: every registered connection times `pool.max`.
   *
   * This is the number the refusal compares, and the unit is finding 13 of the round of 2026-11-04.
   * The appetite used to be a count of REGISTERED LUCID CONNECTIONS held against a share counted in
   * server sockets, and a registered connection is a knex pool: `{ min: 2, max: 10 }` by default, so
   * the comparison was out by up to a factor of ten in the direction that admits. A grid of 2520
   * combinations gave 1043 admitted configurations whose fleet exceeds the server EVEN AT `pool.min`.
   */
  readonly appetite: number
  /**
   * The ceiling to install, in REGISTERED CONNECTIONS, which is what `openConnectionCount()` counts.
   *
   * A SECOND UNIT ON PURPOSE, by the user's decision of 2026-11-05, and the two answer different
   * questions. The refusal above asks whether this fleet can fit AT PEAK, so it uses `pool.max`: a
   * pool is permitted to reach its max, and a bound computed on anything smaller is a bound the pool
   * may walk through. The runtime ceiling asks how many registrations this process may hold NOW, and
   * the thing it is compared against counts registrations, so the socket share is divided by the
   * sockets a registration holds at rest, `pool.min`. Installing the socket share directly would
   * reintroduce the very unit confusion this field exists to end, one layer further on.
   */
  readonly ceiling: number
  /** The pool shape both numbers were computed with, so a diagnostic can print it. */
  readonly pool: PoolShape
  readonly breakdown: {
    readonly maxTenantConnections: number
    readonly replicaConnections: number
    readonly infrastructure: number
  }
}

/** A knex pool's bounds, which are per REGISTERED connection and not per process. */
export interface PoolShape {
  readonly min: number
  readonly max: number
}

/**
 * Knex's own defaults, which is what a template connection that declares no `pool` gets.
 *
 * Written here rather than assumed, because the whole of finding 13 is that these two numbers were
 * invisible to the arithmetic: a host that configures nothing still opens two sockets per registered
 * connection and may open ten.
 */
export const KNEX_DEFAULT_POOL: PoolShape = { min: 2, max: 10 }

/**
 * The pool shape every tenant connection will inherit, read off the TEMPLATE connection's config.
 *
 * The template and not the central one, for the same reason the server numbers are now read from the
 * template: `buildTenantConfig` clones the template with `{ ...template }`, so `pool` travels to
 * every per-tenant connection, and the template is therefore the one config that says how many
 * sockets a tenant registration costs.
 */
export function poolShapeOf(templateConfig: unknown): PoolShape {
  const pool = (templateConfig as { pool?: { min?: unknown; max?: unknown } } | undefined)?.pool
  const min = Number(pool?.min)
  const max = Number(pool?.max)
  return {
    min: Number.isFinite(min) && min >= 0 ? min : KNEX_DEFAULT_POOL.min,
    max: Number.isFinite(max) && max >= 1 ? max : KNEX_DEFAULT_POOL.max,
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
  appetite: CeilingDerivation['breakdown'],
  pool: PoolShape = KNEX_DEFAULT_POOL
): CeilingDerivation {
  const usable = limits.maxConnections - limits.superuserReserved - headroom
  const share = Math.floor(Math.max(0, usable) / nodes)
  const registrations =
    appetite.maxTenantConnections + appetite.replicaConnections + appetite.infrastructure
  return {
    share,
    // SOCKETS AT PEAK for the refusal, which is the unit the share is in.
    appetite: registrations * pool.max,
    // REGISTRATIONS for the ceiling, which is the unit `openConnectionCount()` is in. `pool.min` of
    // zero is admissible in knex and would divide by zero here, so it falls back to one socket per
    // registration: a pool that is allowed to hold nothing at rest still costs one while serving.
    ceiling: Math.floor(share / Math.max(1, pool.min)),
    pool,
    breakdown: appetite,
  }
}

/**
 * Warn a host whose configured ceiling was written against the OLD meaning of that field.
 *
 * FINDING 19 OF THE ROUND OF 2026-11-04, and it is the only one of these four that is blocking for a
 * host rather than for every host. Ledger row F88 changed what
 * `isolation.maxTenantConnectionsHardCeiling` bounds: from the TENANT POOL'S OWN SIZE to three plus
 * every registered pool in the process, replicas included. That happened with no configuration
 * change and no diagnostic for this case. An operator who had followed the old docblock and set the
 * ceiling as headroom above `maxTenantConnections` now serves a fraction of the tenants that node
 * served, and the symptom is the worst kind to debug: a 503 while the pool is below half its
 * configured cap, with every number in the configuration looking deliberate.
 *
 * WHAT IT DETECTS is the configuration that cannot reach its own cap under the new reading: a ceiling
 * below the infrastructure plus the tenant cap plus the replicas is one where the tenant pool is
 * bounded by the ceiling rather than by `maxTenantConnections`, which is precisely the host that
 * silently shrank. A host that set the ceiling with the new meaning in mind is above that sum and
 * hears nothing.
 *
 * IT WARNS AND DOES NOT REFUSE, and the asymmetry with the derivation's refusal is deliberate. The
 * derivation refuses a configuration the SERVER cannot hold, which is a fact about the world; this is
 * a configuration sol can serve perfectly well and whose author probably meant something else, which
 * is a guess about intent. Refusing on a guess would brick a host whose numbers are merely
 * conservative, and sol cannot tell that host from the one that was surprised.
 */
export function warnOnReinterpretedCeiling(
  config: ResolvedMultitenancyConfig,
  warn: CeilingWarning
): void {
  const configured = config.isolation.maxTenantConnectionsHardCeiling
  if (configured === undefined) return

  const appetite = connectionAppetite(config)
  const needed =
    appetite.infrastructure + appetite.maxTenantConnections + appetite.replicaConnections
  if (configured >= needed) return

  warn(
    `multitenancy: isolation.maxTenantConnectionsHardCeiling is ${configured}, which is below the ` +
      `${needed} registered connection(s) this process wants: ${appetite.maxTenantConnections} for ` +
      `the tenant pool (isolation.maxTenantConnections), ${appetite.replicaConnections} for the read ` +
      `replicas, and ${appetite.infrastructure} for the template, central and backoffice ` +
      `connections. So the tenant pool is bounded by the CEILING and never reaches its own cap, and ` +
      `this node will answer 503 while that pool is well under ${appetite.maxTenantConnections}. ` +
      `That field used to bound the tenant pool alone; it now bounds every pool in the process plus ` +
      `the three outside any pool, which is what makes an absolute bound absolute. If you set it as ` +
      `headroom above isolation.maxTenantConnections, raise it to at least ${needed}; if you meant ` +
      `to cap this whole process there, lower isolation.maxTenantConnections to ` +
      `${Math.max(0, configured - appetite.infrastructure - appetite.replicaConnections)} and this ` +
      `diagnostic will stop.`
  )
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
 * The derivation that could not be made at boot, so the connection path can make it later.
 *
 * FINDING 14 OF THE ROUND OF 2026-11-04 IS THAT NOTHING EVER LOOKED AGAIN. The server read is
 * awaited once in `boot()`, and when it failed the function warned and installed nothing. On a host
 * that set `isolation.deploymentNodes` and therefore never hand-computed
 * `isolation.maxTenantConnectionsHardCeiling`, the result was NO absolute bound for the entire life
 * of the process, on exactly the host the derivation exists for. The posture that a briefly
 * unreachable database must not stop the process from starting was chosen in writing on 2026-11-01
 * and is kept whole here: what was wrong was never the boot continuing, it was the permanence.
 *
 * So the retry lives on the path that proves the database is back: a tenant connection. It is
 * fire-and-forget, so no request waits for it, and it stops asking after the first success.
 */
let pendingCeilingDerivation:
  | { readonly run: () => Promise<void>; lastTriedAt: number; running: boolean }
  | undefined

/** How often a retry may be attempted, so a dead database is not asked once per connection. */
const CEILING_RETRY_INTERVAL_MS = 30_000

/**
 * Retry the derivation if boot could not make it. Fire-and-forget and safe to call on every connect.
 *
 * It answers nothing because there is nothing a caller can do with the answer: the ceiling is
 * installed in the process budget, which is what the admission tiers already read, so a successful
 * retry changes the next admission and not this one.
 */
export function retryDerivedConnectionCeiling(now: number = Date.now()): void {
  const pending = pendingCeilingDerivation
  if (pending === undefined || pending.running) return
  if (now - pending.lastTriedAt < CEILING_RETRY_INTERVAL_MS) return
  pending.lastTriedAt = now
  pending.running = true
  void pending
    .run()
    .catch(() => {})
    .finally(() => {
      pending.running = false
    })
}

/** Test-only: forget a pending retry, so one spec's unreadable server is not another's. */
export function __resetPendingCeilingDerivationForTests(): void {
  pendingCeilingDerivation = undefined
}

/** Test-only: whether boot left a retry owed, which is what a spec asserts rather than infers. */
export function __ceilingDerivationIsPending(): boolean {
  return pendingCeilingDerivation !== undefined
}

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
  /**
   * What to do when the configuration cannot fit this node's share.
   *
   * `refuse` is boot's answer and the invariant's: a configuration that cannot fit is one sol will
   * not serve, and the refusal names every number in the sum. `warn` is the RETRY's answer, and it
   * is not a softening. Post-boot there is nothing a throw can refuse: the process is already
   * serving, so the only two choices are to leave it unbounded, which is finding 14, or to install
   * the bound and say so. Installing it is fail-closed, because the admission tiers then answer 503
   * once the process is at the ceiling, which is the same protection the refusal buys and arrives by
   * the only route still open.
   */
  onUnfittable?: 'refuse' | 'warn'
}): Promise<
  | { kind: 'derived'; ceiling: number }
  | { kind: 'unservable'; ceiling: number }
  | { kind: 'unreadable' }
  | { kind: 'not-declared' }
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

  // THE SERVER THE POOL LANDS ON, not the one sol's central plane happens to use, which is the
  // second half of finding 13. The two numbers were read from `centralConnectionName` while the pool
  // they bound is cloned from `templateConnectionName`, and on a split-cluster host those are
  // DIFFERENT SERVERS: a node would divide the capacity of a database its tenant connections never
  // touch. The template is also the config whose `pool` every tenant registration inherits, so one
  // connection now answers both questions the arithmetic asks.
  const boundServer = config.isolation.templateConnectionName ?? config.centralConnectionName
  const limits = await readServerConnectionLimits(db, boundServer)
  if (limits === undefined) {
    warn(
      `multitenancy: could not read max_connections from the "${boundServer}" ` +
        `connection, so the connection ceiling is not derived and stays whatever ` +
        `isolation.maxTenantConnectionsHardCeiling says (unset means no ceiling). This is a ` +
        `diagnostic and not a refusal on purpose: a database that is briefly unreachable at boot ` +
        `must not stop this process from starting. It will be RETRIED, so a database that comes ` +
        `back gets its ceiling without a restart; until the first successful read this process has ` +
        `no derived bound. Check that the role sol connects as may read ` +
        `current_setting('max_connections'), and note that a transaction pooler answers for itself ` +
        `rather than for the server.`
    )
    // THE RETRY IS ARMED HERE, which is the whole of finding 14's repair. The closure captures the
    // same three collaborators this call had, so the retry derives exactly what boot would have.
    pendingCeilingDerivation = {
      lastTriedAt: Date.now(),
      running: false,
      run: async () => {
        // `warn` and not `refuse`: the process is already serving, so a throw refuses nothing and
        // would be swallowed by the fire-and-forget caller, which is the R6 shape of hiding a real
        // configuration error. The retry says it and installs the bound.
        const outcome = await applyDerivedConnectionCeiling({ ...options, onUnfittable: 'warn' })
        // ONLY A BOUND THAT WAS ACTUALLY INSTALLED DISARMS THIS, which is root 7 of the round of
        // 2026-11-07 and a correction to the comment that used to sit here.
        //
        // `not-declared` cannot happen on a retry, because the node count is read from the same
        // config that armed this, and `unreadable` means the database is still away. `unservable`
        // USED TO DISARM, on the stated reason that "asking the same server the same question again
        // cannot change that". That reason is false, and the refusal's own message is what gives it
        // away: it tells the operator to raise `max_connections`, which takes a PostgreSQL restart
        // and no sol restart at all, so the next read genuinely can answer differently. Worse, the
        // combination it produced is the state findings 13 and 14 exist to forbid: a host that
        // declared `deploymentNodes` and therefore hand-computed no ceiling, whose database was away
        // for the one boot read, got `unreadable` (no bound, armed), then `unservable` on the first
        // tenant connection (no bound, DISARMED), and ran with no absolute bound for the life of the
        // process on exactly the host the derivation exists for.
        //
        // So an unservable answer now leaves the retry armed. It installs nothing, for the reason
        // the block below gives, and the throttle is what keeps that from warning once per
        // connection: `lastTriedAt` is what spaces the attempts, and it is the same throttle an
        // unreadable server already relies on.
        if (outcome.kind === 'derived') {
          pendingCeilingDerivation = undefined
        }
      },
    }
    return { kind: 'unreadable' }
  }

  const headroom =
    config.isolation.reservedConnectionHeadroom ?? DEFAULT_RESERVED_CONNECTION_HEADROOM
  // OPTIONAL ALL THE WAY DOWN, because this reaches into a third party's object to read a field
  // sol does not own. A `Database` whose manager is absent or whose manager has no `get` answers
  // `undefined`, and `poolShapeOf` then returns knex's own defaults, which is the right answer: a
  // template that declares no pool gets exactly those. Measured rather than anticipated, by a stand-in
  // `Database` in this invariant's own spec throwing a TypeError here on the first run.
  const pool = poolShapeOf(
    (
      db as { manager?: { get?: (name: string) => { config?: unknown } | undefined } }
    ).manager?.get?.(boundServer)?.config
  )
  const derivation = deriveCeiling(limits, headroom, nodes, connectionAppetite(config), pool)

  // THE REFUSAL IS ABOUT A NUMBER THE HOST WROTE, and that gate is the decision of 2026-11-06.
  //
  // WHAT WAS WRONG, MEASURED AND PROVEN RATHER THAN SAMPLED. The appetite is
  // `registrations * pool.max`, so sol's own default of 50 tenant connections wants 530 sockets at
  // peak and every PostgreSQL under 543 refused the boot of a host that had configured NOTHING.
  // The operator was walked into it by sol's own warning, which tells them to declare
  // `isolation.deploymentNodes` and says sol will divide the server for them; declaring it is what
  // made the share computable and therefore what made the refusal fire. Worse, the bound this
  // function installs could never bind on any host that DID boot, and that is algebra and not a
  // sweep: a passing boot means `share >= registrations * pool.max`, the ceiling is
  // `floor(share / pool.min)` and `pool.min <= pool.max`, so the ceiling is always at least
  // `registrations`, which is what `openConnectionCount()` is bounded by anyway. The derivation was
  // unreachable where it was safe and harmful only where it was reachable, which is the
  // post-boot retry of findings 13 and 14.
  //
  // AND THE DEEPER ERROR IS WHAT THE FIELD MEANS. `maxTenantConnections` is the connection LRU's
  // cap on how many tenant pools it keeps WARM. It is not a reservation: a warm pool holds
  // `pool.min` and grows to `pool.max` only under its own load, so treating the cap as a peak
  // appetite to be refused reads every tenant as simultaneously saturated. That reading is
  // defensible for a number a host CHOSE, because then sol is answering "can what you asked for
  // fit", and it is indefensible for a number sol invented.
  //
  // So: a declared value that cannot fit still refuses, with every number named, exactly as before.
  // An UNDECLARED one installs the derived share as the ceiling instead, which is the one case
  // where that bound binds and therefore the one case where this whole derivation does any work.
  const chosen = isIsolationFieldDeclared('maxTenantConnections')
  if (!chosen && derivation.share < derivation.appetite) {
    // Said rather than hidden, because a host whose server cannot hold sol's own default is a host
    // whose tenant pool is about to be bounded well below that default, and the number it will
    // actually get is worth printing next to the number it would have had.
    warn(
      `multitenancy: this node's share of the database is ${derivation.share} server ` +
        `connection(s), which cannot hold the ${derivation.appetite} that sol's default ` +
        `isolation.maxTenantConnections of ${derivation.breakdown.maxTenantConnections} would want ` +
        `at peak, because each registered connection is a knex pool of up to ${pool.max} (min ` +
        `${pool.min}). You configured no value, so this is not a refusal: the derived ceiling of ` +
        `${derivation.ceiling} registration(s) is installed and is what bounds this process. Set ` +
        `isolation.maxTenantConnections yourself if you want a different bound, and it will be ` +
        `held against this share.`
    )
  }
  if (chosen && derivation.share < derivation.appetite) {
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
    const unfittable =
      `multitenancy: this node's share of the database cannot hold what it is configured to want. ` +
      `The server reports max_connections=${limits.maxConnections} with ` +
      `superuser_reserved_connections=${limits.superuserReserved}; ` +
      `isolation.reservedConnectionHeadroom leaves ${headroom} for everyone else; ` +
      `isolation.deploymentNodes=${nodes} processes share what is left, so this node's share is ` +
      `${derivation.share} server connection(s). It wants ${derivation.appetite} at peak, ` +
      `because each registered connection is a knex pool of up to ${pool.max} (min ${pool.min}): ` +
      `${derivation.breakdown.maxTenantConnections} for the tenant pool ` +
      `(isolation.maxTenantConnections), ${derivation.breakdown.replicaConnections} for the read ` +
      `replicas, and ${derivation.breakdown.infrastructure} for the template, central and ` +
      `backoffice connections. Lower isolation.maxTenantConnections, raise the server's ` +
      `max_connections, or correct isolation.deploymentNodes.`
    if ((options.onUnfittable ?? 'refuse') === 'refuse')
      throw new IsolationConfigException(unfittable)
    // The retry's path: say it, and install the bound anyway so the 503s do the protecting.
    warn(unfittable)
  }

  // A CEILING THAT ADMITS NO TENANT AT ALL IS A CONFIGURATION THAT CANNOT FIT, which is finding 6 of
  // the round of 2026-11-06 and the only state in which this derivation is actively harmful.
  //
  // WHAT IT MEASURED. `openConnectionCount()` starts at INFRASTRUCTURE_CONNECTIONS, the template,
  // central and backoffice registrations this process holds before a single tenant exists, and
  // `atOrOverCeiling()` is `openConnectionCount() >= ceiling`. So a derived ceiling at or below that
  // constant makes the comparison true forever: the node boots clean, reports nothing, and refuses
  // every tenant connection for the life of the process. It is not a corner. On a stock PostgreSQL
  // (max_connections 100, superuser_reserved 3) with the default headroom of 10 and knex's default
  // `pool.min` of 2, eleven nodes already derive a ceiling of exactly 3, and the arithmetic is
  // CORRECT: eleven processes cannot each hold sol's three infrastructure registrations inside a
  // seven-connection share. The defect was never the sum, it was installing an unservable answer in
  // silence while every gate stayed green.
  //
  // SO IT IS THE SAME REFUSAL AS THE ONE ABOVE AND NOT A NEW POSTURE. A share that cannot hold what
  // the host asked for refuses the boot naming every number, by the user's decision of 2026-11-01,
  // and a share that cannot hold what sol needs to serve ANYONE is the same statement with the
  // appetite set to its floor. The retry's answer differs from that of the refusal above, and
  // deliberately: it warns and does NOT install. Post-boot this process is already serving, so
  // installing a bound that refuses every tenant would take a working node down in the name of
  // protecting the server, and leaving the configured ceiling alone is what an unreadable server
  // already does.
  if (derivation.ceiling <= INFRASTRUCTURE_CONNECTIONS) {
    const unservable =
      `multitenancy: this node's derived connection ceiling is ${derivation.ceiling} registered ` +
      `connection(s) and sol holds ${INFRASTRUCTURE_CONNECTIONS} before any tenant exists (the ` +
      `template, central and backoffice connections), so this node would admit ` +
      `${Math.max(0, derivation.ceiling - INFRASTRUCTURE_CONNECTIONS)} tenant connection(s) and ` +
      `refuse every request for one. The server reports ` +
      `max_connections=${limits.maxConnections} with ` +
      `superuser_reserved_connections=${limits.superuserReserved}; ` +
      `isolation.reservedConnectionHeadroom leaves ${headroom} for everyone else; ` +
      `isolation.deploymentNodes=${nodes} processes share what is left, so this node's share is ` +
      `${derivation.share} server connection(s), which is ${derivation.ceiling} registration(s) at ` +
      `knex's pool.min of ${pool.min}. Lower isolation.deploymentNodes, raise the server's ` +
      `max_connections, lower isolation.reservedConnectionHeadroom, or give the template ` +
      `connection a smaller pool.min.`
    if ((options.onUnfittable ?? 'refuse') === 'refuse')
      throw new IsolationConfigException(unservable)
    // AND IT SAYS THAT NOTHING WAS INSTALLED, which is the second half of root 7. The sentence above
    // is written for the BOOT refusal, where it describes what sol is refusing to let happen; on the
    // retry path it was printed verbatim while no bound was installed at all, so it told an operator
    // their node "would admit 0 tenant connection(s) and refuse every request" at the exact moment
    // sol had decided not to make that true. Post-boot the two facts are opposite and both matter.
    warn(
      `${unservable} sol is NOT installing this bound, because this process is already serving and ` +
        `a bound that refuses every tenant would take a working node down in the name of protecting ` +
        `the server. So this node currently has no DERIVED ceiling: whatever ` +
        `isolation.maxTenantConnections holds is what bounds it. sol will ask again on a later ` +
        `tenant connection, because raising max_connections takes a PostgreSQL restart and not a ` +
        `sol restart, so this answer can change without this process being replaced.`
    )
    // Nothing is installed: see the paragraph above for why the retry's answer is not the boot's.
    // `unservable` AND NOT `unreadable`, because the server answered: folding a read that succeeded
    // into the kind that means it failed is the R6 shape this file's own history is made of, and the
    // retry reads this value to decide whether asking again could ever help. It cannot here.
    return { kind: 'unservable', ceiling: derivation.ceiling }
  }

  // THE REGISTRATION CEILING AND NOT THE SOCKET SHARE. `openConnectionCount()` counts registered
  // connections, so installing the share would compare sockets against registrations, which is the
  // unit error of finding 13 one layer further on. `CeilingDerivation.ceiling` carries the converted
  // number and its own block carries why the two units are both right.
  setDerivedConnectionCeiling(derivation.ceiling)
  // THE CEILING IT INSTALLED, not the socket share, so a caller and a spec read the same number the
  // admission tiers compare against. Reporting the share here while installing the ceiling is how a
  // unit error survives a test suite: both would be plausible and only one is what the pool uses.
  return { kind: 'derived', ceiling: derivation.ceiling }
}
