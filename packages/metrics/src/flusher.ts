import { getConfig } from '@adonisjs-lasagna/sol'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'
import TenantMetric from './models/tenant_metric.js'
import TenantCustomMetric from './models/tenant_custom_metric.js'
import type { FlushTenancy, MetricCounterDrain } from './types.js'

// `FlushRedis` WAS DECLARED HERE AND IT IS `MetricCounterDrain` IN `./types.js` NOW, which is
// the one module of this package that declares its vocabulary. The frozen docblock's argument
// survives the move and is repeated where the interface went: the seam is structural so this
// module never imports `@adonisjs/redis/services/main`, whose top level awaits `app.booted()`
// and would make the module unimportable in a process with no app. What the move buys is that
// the published `MetricsServiceSeams` can name the drain without `types.ts`, which imports
// nothing at run time, reaching into a module that imports two models and the kernel.

/** Redis MGET fan-in width when flushing. */
const READ_CHUNK = 256
/** Rows per bulk-upsert statement when flushing. */
const WRITE_CHUNK = 500

async function scanKeys(redis: MetricCounterDrain, pattern: string): Promise<string[]> {
  const keys: string[] = []
  let cursor = '0'
  do {
    const [next, batch] = await redis.scan(cursor, 'MATCH', pattern, 'COUNT', 200)
    keys.push(...batch)
    cursor = next
  } while (cursor !== '0')
  return keys
}

/**
 * Flush the built-in `metrics:*` counters for a period into
 * `backoffice.tenant_metrics`, one row per (tenant, period). SCAN, then chunked
 * MGET, then one upsert per tenant inside that tenant's own claim; a no-op when no counters
 * exist. The built-in counters are written by `track_metrics_middleware`, which is a pending row
 * of this wave, so on this tree the pattern this function scans for has no writer yet.
 */
export async function flushBuiltInCounters(
  redis: MetricCounterDrain,
  tenancy: FlushTenancy,
  target: string
): Promise<void> {
  const pattern = `metrics:*:${target}:*`
  const keys = await scanKeys(redis, pattern)
  if (keys.length === 0) return

  const tenantPeriods = new Map<string, { requests: number; errors: number; bandwidth: number }>()

  // Read every counter in chunked MGETs instead of one GET round-trip per key.
  for (let i = 0; i < keys.length; i += READ_CHUNK) {
    const slice = keys.slice(i, i + READ_CHUNK)
    const values = await redis.mget(...slice)
    for (const [j, key] of slice.entries()) {
      const parts = key.split(':')
      const tenantId = parts[1]!
      const metric = parts[3]!
      const value = Number(values[j]) || 0

      let entry = tenantPeriods.get(tenantId)
      if (!entry) {
        entry = { requests: 0, errors: 0, bandwidth: 0 }
        tenantPeriods.set(tenantId, entry)
      }
      if (metric === 'requests') entry.requests = value
      else if (metric === 'errors') entry.errors = value
      else if (metric === 'bandwidth') entry.bandwidth = value
    }
  }

  const rows = [...tenantPeriods].map(([tenantId, counts]) => ({
    tenant_id: tenantId,
    period: target,
    request_count: counts.requests,
    error_count: counts.errors,
    bandwidth_bytes: counts.bandwidth,
  }))

  await upsertPerTenant(tenancy, rows)
}

/**
 * Group the rows by tenant and resolve each tenant, which is the half of this row's repair
 * that has nothing to do with SQL.
 *
 * A tenant id read out of a counter key is a STRING, and a claim is opened for a tenant the
 * registry knows, so an id the registry no longer has is dropped here with its counters. The
 * frozen body wrote that row: it addressed the connection by name and the statement carried no
 * claim, so a counter for a tenant deleted since it was written landed in the table anyway and
 * nothing could read it back out under any claim. Which tenants the registry answers for is the
 * SEAM's decision rather than this function's, and the provider's wiring is where it is argued.
 */
async function claimed<T extends { tenant_id: string }>(
  tenancy: FlushTenancy,
  rows: readonly T[]
): Promise<Array<[TenantModelContract, T[]]>> {
  const byTenant = new Map<string, T[]>()
  for (const row of rows) {
    const batch = byTenant.get(row.tenant_id)
    if (batch) batch.push(row)
    else byTenant.set(row.tenant_id, [row])
  }

  const out: Array<[TenantModelContract, T[]]> = []
  for (const tenant of await tenancy.tenants([...byTenant.keys()])) {
    const batch = byTenant.get(tenant.id)
    if (batch) out.push([tenant, batch])
  }
  return out
}

/**
 * One upsert per tenant, inside that tenant's own claim, chunked.
 *
 * THE FROZEN STATEMENT WAS ONE UPSERT FOR EVERY TENANT AT ONCE AND THE ENGINE REFUSES IT NOW,
 * which is a measurement rather than a preference and is why this row waited for the four
 * models. `enable_rls_backoffice_isolation` renders its policies from the models REGISTERED in
 * the migrating process, so registering `TenantMetric` on 2026-12-07 put this relation in ISO-05's
 * protected set and gave it the tenant policy ISO-13 renders for a `not-null` column,
 * `FOR ALL USING ((tenant_id)::text = current_setting(guc, true)) WITH CHECK (same)`. A statement
 * carrying rows for many tenants cannot satisfy that `WITH CHECK` under any single claim, and
 * `withBackofficeRls` sets the setting to ONE scope's tenant, so the bulk shape is incompatible
 * by construction. Before that commit the relation had no policy and the frozen statement worked
 * and was unprotected, which is the direction worth remembering: what changed is not this
 * module's correctness but the engine's willingness to accept it.
 *
 * WHAT IT COSTS, in the numbers the decision was taken on: four round trips per tenant per run
 * (the transaction, the setting, the upsert, the commit) where the frozen body paid one
 * statement per five hundred rows. The user took that cost on 2026-12-08 over the two
 * alternatives, a platform session per tenant, which writes a `tenant-entered` row into every
 * tenant's own audit chain on every flush, and a definer function in sol, which would be a
 * cross-tenant WRITE route any code in the process could call.
 */
async function upsertPerTenant(
  tenancy: FlushTenancy,
  rows: Array<{
    tenant_id: string
    period: string
    request_count: number
    error_count: number
    bandwidth_bytes: number
  }>
): Promise<void> {
  if (rows.length === 0) return
  const cfg = getConfig()
  for (const [tenant, batch] of await claimed(tenancy, rows)) {
    await tenancy.write(tenant, async (bound) => {
      for (let i = 0; i < batch.length; i += WRITE_CHUNK) {
        await bound.transaction
          .insertQuery()
          .withSchema(cfg.backofficeSchemaName)
          .table(TenantMetric.table)
          .insert(batch.slice(i, i + WRITE_CHUNK))
          .onConflict(['tenant_id', 'period'])
          .merge(['request_count', 'error_count', 'bandwidth_bytes'])
      }
    })
  }
}

/**
 * Flush the host-defined `custom_metrics:*` counters for a period into
 * `backoffice.tenant_custom_metrics`, one row per (tenant, period, name). Same
 * SCAN, chunked MGET, chunked upsert shape as {@link flushBuiltInCounters}.
 */
export async function flushCustomCounters(
  redis: MetricCounterDrain,
  tenancy: FlushTenancy,
  target: string
): Promise<void> {
  const pattern = `custom_metrics:*:${target}:*`
  const keys = await scanKeys(redis, pattern)
  if (keys.length === 0) return

  // key shape: custom_metrics:{tenantId}:{period}:{name}. Names are validated
  // by assertSafeIdentifier (no ':'), so parts[3] is the whole name.
  const byTenantName = new Map<string, { tenant_id: string; name: string; value: number }>()
  for (let i = 0; i < keys.length; i += READ_CHUNK) {
    const slice = keys.slice(i, i + READ_CHUNK)
    const values = await redis.mget(...slice)
    for (const [j, key] of slice.entries()) {
      const parts = key.split(':')
      const tenantId = parts[1]!
      const name = parts[3]!
      const value = Number(values[j]) || 0
      byTenantName.set(`${tenantId}|${name}`, { tenant_id: tenantId, name, value })
    }
  }

  const rows = [...byTenantName.values()].map((r) => ({
    tenant_id: r.tenant_id,
    period: target,
    name: r.name,
    value: r.value,
  }))

  await upsertCustomPerTenant(tenancy, rows)
}

/**
 * The same per-tenant upsert for the tall custom-metrics table, where the chunking still earns
 * its keep: a tenant has one built-in row per period and as many custom rows as it has names.
 */
async function upsertCustomPerTenant(
  tenancy: FlushTenancy,
  rows: Array<{ tenant_id: string; period: string; name: string; value: number }>
): Promise<void> {
  if (rows.length === 0) return
  const cfg = getConfig()
  for (const [tenant, batch] of await claimed(tenancy, rows)) {
    await tenancy.write(tenant, async (bound) => {
      for (let i = 0; i < batch.length; i += WRITE_CHUNK) {
        await bound.transaction
          .insertQuery()
          .withSchema(cfg.backofficeSchemaName)
          .table(TenantCustomMetric.table)
          .insert(batch.slice(i, i + WRITE_CHUNK))
          .onConflict(['tenant_id', 'period', 'name'])
          .merge(['value'])
      }
    })
  }
}
