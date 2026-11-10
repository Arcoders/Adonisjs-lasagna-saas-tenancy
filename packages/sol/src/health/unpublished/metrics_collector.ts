import app from '@adonisjs/core/services/app'
import { breaker } from '../../observability/breaker.js'
import { queue as tenantQueue } from '../../observability/queue.js'
import { collectTenantPoolStats } from './connection_pool_check.js'
import { resolveTenantRepository } from '../../sdk/resolve_tenant_repository.js'
import { snapshotIsthmusCounters } from '../../isthmus/audit.js'
import { collectSatelliteMetrics } from '../satellite_metrics.js'
import { TENANT_STATUSES } from '../../types/contracts.js'
import type { TenantModelContract } from '../../types/contracts.js'
import type { MetricsSnapshot, QuotaCeilingStat } from './metrics_exporter.js'
import { protectedSetReport } from '../../isolation/unpublished/protected_set_report.js'

// Single-sourced from the status tuple so a new status is counted automatically.
const STATUSES = TENANT_STATUSES

interface CollectOptions {
  /** Skip the tenants registry query (useful when DB is unreachable). */
  includeTenants?: boolean
  /** Skip queue stats lookup (BullMQ can be slow). */
  includeQueues?: boolean
}

const startedAt = Date.now()

export async function collectSnapshot(options: CollectOptions = {}): Promise<MetricsSnapshot> {
  const { includeTenants = true, includeQueues = true } = options

  const tenantsByStatus: Record<string, number> = {}
  for (const s of STATUSES) tenantsByStatus[s] = 0
  let tenantsTotal = 0

  // The /metrics endpoint must always respond: it's polled by Prometheus
  // and a hard failure cascades into alerts about the alerting system. So
  // every section below catches and surfaces zeros on error, but logs a
  // warn so the degradation is visible.
  if (includeTenants) {
    try {
      const repo = await resolveTenantRepository()
      // Prefer the O(1) aggregate: the scrape only needs counts, so a host that
      // implements countByStatus lets us avoid loading (and hydrating) every
      // tenant row on every Prometheus poll. Fall back to the full scan only when
      // the repo doesn't provide it.
      if (typeof repo.countByStatus === 'function') {
        const byStatus = await repo.countByStatus({ includeDeleted: true })
        for (const [status, count] of Object.entries(byStatus)) {
          if (typeof count !== 'number') continue
          tenantsByStatus[status] = (tenantsByStatus[status] ?? 0) + count
          tenantsTotal += count
        }
      } else {
        const tenants = await repo.all({ includeDeleted: true })
        tenantsTotal = tenants.length
        for (const t of tenants as TenantModelContract[]) {
          tenantsByStatus[t.status] = (tenantsByStatus[t.status] ?? 0) + 1
        }
      }
    } catch (err) {
      await warn('tenants_unavailable', err)
    }
  }

  let circuits = {}
  try {
    circuits = breaker.getAllMetrics()
  } catch (err) {
    await warn('circuit_breaker_service_unavailable', err)
  }

  let queues: any[] = []
  if (includeQueues) {
    try {
      // The published binding is the one instance, so the map reflects queues this process has
      // dispatched to. A fresh instance always reported an empty map, which is why the carried code
      // resolved the container singleton here and why CTR-02 withdrew the registration rather than
      // leaving a second route to a second map. Per-process by design; scrape every instance for a
      // full fleet view.
      queues = await tenantQueue.getAllStats()
    } catch (err) {
      await warn('queue_stats_unavailable', err)
    }
  }

  // Tenant pool saturation is always exposed (observability by default), even
  // though the readiness GATE on it is opt-in. Cheap in-memory read; best-effort.
  let poolSaturation: MetricsSnapshot['poolSaturation'] = []
  try {
    poolSaturation = (await collectTenantPoolStats()) ?? []
  } catch (err) {
    await warn('pool_saturation_unavailable', err)
  }

  // The operator-global quota ceilings are the quota engine's to report. The engine lives in
  // `@adonisjs-lasagna/quotas`, which the kernel never imports (BND-01), so the section stays in the
  // snapshot's shape and is empty here.
  const quotaCeilings: QuotaCeilingStat[] = []

  // Installed satellites contribute their own families. Best-effort like every
  // other section: the registry already isolates one satellite's failure from
  // the others, and this catch covers the registry itself.
  let satellites: MetricsSnapshot['satellites']
  try {
    satellites = await collectSatelliteMetrics({
      warn: (message, meta) =>
        void warn(`satellite_metrics:${meta.satellite ?? 'unknown'}`, message),
    })
  } catch (err) {
    await warn('satellite_metrics_unavailable', err)
  }

  // Bound once rather than called twice inside the spread: under `exactOptionalPropertyTypes` a
  // second call is a second expression and the narrowing from the first does not reach it.
  const rlsProtectedSet = protectedSetReport()

  return {
    tenantsTotal,
    tenantsByStatus,
    circuits,
    queues,
    poolSaturation,
    quotaCeilings,
    ...(satellites ? { satellites } : {}),
    // In-memory monotonic counters; synchronous and infallible by contract.
    isthmus: snapshotIsthmusCounters(),
    // ISO-05's derived set, as the isolation installer's boot recorded it. Spread conditionally so
    // the key is ABSENT rather than an empty array in a process that never booted sol: the renderer
    // reads that difference to tell "nothing is protected" from "nobody asked".
    ...(rlsProtectedSet !== undefined ? { rlsProtectedSet } : {}),
    uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
  }
}

async function warn(kind: string, err: unknown): Promise<void> {
  const message = (err as Error)?.message ?? String(err)
  try {
    const logger = await app.container.make('logger').catch(() => undefined)
    if (logger) {
      logger.warn(
        { collector: 'health.metrics', kind, error: message },
        'multitenancy: metrics collector degraded — surfacing zeros for this section'
      )
      return
    }
  } catch {
    // Logger itself is broken. Fall through to console as a last resort.
  }
  console.warn(`[multitenancy] metrics collector ${kind}: ${message}`)
}
