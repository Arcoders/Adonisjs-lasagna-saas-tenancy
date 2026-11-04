import TenantAuditLog, { type AuditActorType } from './tenant_audit_log.js'
import AuditLogDestinationRegistry, {
  type AuditLogEntry,
} from './audit_log_destination_registry.js'
import { executeExtension } from '../sdk/execute_extension.js'

const lazyLogger = () =>
  import('@adonisjs/core/services/logger').then((m) => m.default).catch(() => null)

/** Per-destination fan-out deadline. Kept short so a slow sink never holds the
 *  audited request. The canonical DB write is already done by the time it runs. */
const DESTINATION_TIMEOUT_MS = 2_000

/**
 * Describes the fields accepted by {@link AuditLogService.log} when recording a single
 * audit entry. It carries the optional tenant id, actor type and actor id, the required
 * action string, plus optional structured metadata and an originating IP address, all of
 * which become columns on the persisted `TenantAuditLog` row before fan-out to any
 * registered destinations.
 */
export interface LogOptions {
  tenantId?: string | null
  actorType?: AuditActorType | undefined
  actorId?: string | null
  action: string
  metadata?: Record<string, unknown> | undefined
  ipAddress?: string | null
}

/**
 * Deprecated alias for {@link LogOptions}, the shape passed to
 * {@link AuditLogService.log} to describe one audit entry through fields such as
 * `tenantId`, `actorType`, `actorId`, the required `action`, optional `metadata`,
 * and `ipAddress`. Prefer importing `LogOptions` directly in new code.
 * @deprecated Use {@link LogOptions}, removed no earlier than 2027-05-04. Renamed because `log()`
 * takes log options and not "action" options, so the old name described a parameter that never
 * existed. The floor is six months from the day ABI-05 acquired its gate, which is the horizon
 * `scripts/check-deprecation-dates.mjs` suggests rather than one this alias earned: it is an alias of
 * a type, it costs a line, and nothing in this repository imports it.
 */
export type LogActionOptions = LogOptions

/**
 * Writes append-only audit log rows to the backoffice satellite table and fans
 * each persisted row out to any host-registered destinations. The canonical
 * database row is created first and stays authoritative, while destination
 * delivery runs afterward, isolated and time-bounded, so a slow or throwing
 * sink can never fail the audited operation. It also exposes paginated
 * per-tenant reads and an uncapped streaming export for deep histories.
 */
export default class AuditLogService {
  async log(options: LogOptions): Promise<TenantAuditLog> {
    // The DB row is the source of truth and stays authoritative: it is written
    // first and returned to the caller. Host destinations run afterwards,
    // isolated and time-bounded, so a slow or throwing sink can never fail the
    // audited operation nor change what `log()` returns.
    const row = await TenantAuditLog.create({
      tenantId: options.tenantId ?? null,
      actorType: options.actorType ?? 'system',
      actorId: options.actorId ?? null,
      action: options.action,
      metadata: options.metadata ?? null,
      ipAddress: options.ipAddress ?? null,
    })
    await this.#fanOut(row)
    return row
  }

  /**
   * Fan the persisted row out to every registered destination, isolated
   * (`allSettled`) and bounded (`executeExtension` timeout). With no destinations
   * registered it returns immediately, so the default path adds nothing.
   */
  async #fanOut(row: TenantAuditLog): Promise<void> {
    const registry = await this.#destinationRegistry()
    if (!registry || registry.list().length === 0) return

    const entry: AuditLogEntry = {
      id: row.id,
      tenantId: row.tenantId ?? null,
      actorType: row.actorType,
      actorId: row.actorId ?? null,
      action: row.action,
      metadata: row.metadata ?? null,
      ipAddress: row.ipAddress ?? null,
      createdAt: row.createdAt?.toISO() ?? new Date().toISOString(),
    }

    const results = await Promise.allSettled(
      registry.list().map((destination) =>
        executeExtension(() => Promise.resolve(destination.write(entry)), {
          label: `audit:${destination.name}`,
          timeoutMs: DESTINATION_TIMEOUT_MS,
        })
      )
    )
    const failed = results.filter((r) => r.status === 'rejected').length
    if (failed > 0) {
      const logger = await lazyLogger()
      logger?.warn(
        { action: row.action, failed, total: results.length },
        'audit.log: some destinations failed (the canonical DB row is unaffected)'
      )
    }
  }

  /** Resolve the host destination registry from the container, best-effort. */
  async #destinationRegistry(): Promise<AuditLogDestinationRegistry | undefined> {
    try {
      const app = (await import('@adonisjs/core/services/app')).default
      return await app.container.make(AuditLogDestinationRegistry)
    } catch {
      return undefined
    }
  }

  async listForTenant(
    tenantId: string,
    page = 1,
    limit = 50,
    range: { from?: Date; to?: Date } = {}
  ) {
    const q = TenantAuditLog.query().where('tenant_id', tenantId).orderBy('created_at', 'desc')
    if (range.from) q.where('created_at', '>=', range.from)
    if (range.to) q.where('created_at', '<=', range.to)
    const paginator = await q.paginate(page, Math.min(limit, 200))
    return paginator.serialize()
  }

  /**
   * Stream audit rows for export, batch by batch, oldest first. Unlike
   * `listForTenant` (capped at 200/page for the REST API), this is
   * uncapped and yields page-sized batches so a tenant with a very deep history
   * never has to be materialized in memory at once. Omit `tenantId` to export
   * every tenant (including `system` rows whose `tenantId` is null). Ordering is
   * `(created_at, id)` ascending for a deterministic, resumable sweep.
   */
  async *exportStream(
    options: { tenantId?: string; from?: Date; to?: Date; batchSize?: number } = {}
  ): AsyncGenerator<TenantAuditLog[]> {
    const batchSize = Math.max(1, options.batchSize ?? 500)
    let page = 1
    for (;;) {
      const q = TenantAuditLog.query().orderBy('created_at', 'asc').orderBy('id', 'asc')
      if (options.tenantId) q.where('tenant_id', options.tenantId)
      if (options.from) q.where('created_at', '>=', options.from)
      if (options.to) q.where('created_at', '<=', options.to)
      const rows = await q.forPage(page, batchSize)
      if (rows.length === 0) break
      yield rows
      if (rows.length < batchSize) break
      page++
    }
  }
}

export { AuditLogService }
