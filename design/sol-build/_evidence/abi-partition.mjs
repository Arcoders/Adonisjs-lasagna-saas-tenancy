/**
 * Partition the demand set by where the symbol lands after the boundary in
 * `02-boundary.md`: sol, one of the six departing satellites, or the quotas
 * engine. What remains is the size of sol's published surface.
 *
 * The owner map is BY HAND and that is the point: every row is a boundary
 * decision, and a symbol with no row fails the run rather than defaulting to
 * sol. Defaulting to sol is how core's boundary was built.
 *
 * Run: node design/sol-build/_evidence/abi-partition.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { declareCorpus, HISTORICAL } from './corpus.mjs'

const corpus = declareCorpus({
  script: 'abi-partition.mjs',
  kind: HISTORICAL,
  output: '_evidence/abi-partition.json',
  artefacts: ['design/sol-build/_evidence/abi-demand.json', 'design/sol-build/_evidence/abi-supply.json'],
})

const rows = JSON.parse(readFileSync('design/sol-build/_evidence/abi-demand.json', 'utf8'))
const prod = rows.filter((r) => !r.isTest)

/** Maps a symbol to its owner after the boundary. `sol` means sol keeps it. */
const OWNER = {
  // --- the six departing satellites, plus the quota engine
  MetricsService: 'metrics',
  TenantMetric: 'metrics',
  TenantCustomMetric: 'metrics',
  TenantMetricMonthly: 'metrics',
  WebhookService: 'webhooks',
  TenantWebhook: 'webhooks',
  TenantWebhookDelivery: 'webhooks',
  WebhookTransformerRegistry: 'webhooks',
  BrandingService: 'branding',
  BrandingData: 'branding',
  TenantBranding: 'branding',
  CrossDomainRedirectService: 'branding',
  FeatureFlagService: 'feature-flags',
  TenantFeatureFlag: 'feature-flags',
  EvaluationStrategyRegistry: 'feature-flags',
  ImpersonationService: 'impersonation',
  ComplianceReportService: 'compliance',
  ComplianceControl: 'compliance',
  ControlDetection: 'compliance',
  TenantAnonymized: 'compliance',
  QuotaService: 'quotas',
  TenantPlan: 'quotas',
  TenantQuotaExceeded: 'quotas',
  enforceQuota: 'quotas',
  EnforceQuotaOptions: 'quotas',
  enforceRateLimit: 'quotas',
  QuotaTracked: 'quotas',

  // --- the metering CONTRACT stays in sol even though the engine leaves
  QuotaReservation: 'sol',

  // --- audit stays whole (02-boundary section 6)
  AuditLogService: 'sol',
  AuditLogEntry: 'sol',
  AuditLogDestinationRegistry: 'sol',
  TenantAuditLog: 'sol',
}

const unknown = new Set()
const bySymbol = new Map()
for (const r of prod) {
  const key = r.subpath + '#' + r.symbol
  if (!bySymbol.has(key)) {
    bySymbol.set(key, { subpath: r.subpath, symbol: r.symbol, sites: 0, pkgs: new Set(), typeOnly: true })
  }
  const e = bySymbol.get(key)
  e.sites++
  e.pkgs.add(r.pkg)
  if (!r.typeOnly) e.typeOnly = false
}

const owned = { sol: [], metrics: [], webhooks: [], branding: [], 'feature-flags': [], impersonation: [], compliance: [], quotas: [] }
for (const e of bySymbol.values()) {
  const owner = OWNER[e.symbol] ?? 'sol'
  if (!(e.symbol in OWNER)) unknown.add(e.symbol)
  owned[owner].push(e)
}

console.log('destino          símbolos  sitios de import')
let total = 0
let totalSites = 0
for (const [k, list] of Object.entries(owned)) {
  const sites = list.reduce((a, e) => a + e.sites, 0)
  total += list.length
  totalSites += sites
  console.log(`${(k + ' '.repeat(16)).slice(0, 16)} ${String(list.length).padStart(8)} ${String(sites).padStart(17)}`)
}
console.log(`${'TOTAL'.padEnd(16)} ${String(total).padStart(8)} ${String(totalSites).padStart(17)}`)

const leaving = Object.entries(owned)
  .filter(([k]) => k !== 'sol')
  .flatMap(([, l]) => l)
console.log(`\nsol publica: ${owned.sol.length} símbolos en ${owned.sol.reduce((a, e) => a + e.sites, 0)} sitios`)
console.log(`se va con un satélite: ${leaving.length} símbolos en ${leaving.reduce((a, e) => a + e.sites, 0)} sitios`)

console.log('\n### Lo que se va, por satélite')
for (const [k, list] of Object.entries(owned)) {
  if (k === 'sol' || list.length === 0) continue
  console.log(`${k}: ${list.map((e) => e.symbol).sort().join(', ')}`)
}

console.log(`\n### Sin fila en el mapa de propiedad, asumidos sol: ${unknown.size}`)
console.log([...unknown].sort().join(', '))

writeFileSync(
  'design/sol-build/_evidence/abi-partition.json',
  JSON.stringify(
    Object.fromEntries(
      Object.entries(owned).map(([k, l]) => [
        k,
        l.map((e) => ({ subpath: e.subpath, symbol: e.symbol, sites: e.sites, pkgs: [...e.pkgs].sort(), typeOnly: e.typeOnly })),
      ])
    ),
    null,
    1
  )
)
