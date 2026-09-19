/**
 * Generates CROSSWALK.md: every symbol a production consumer imports from core,
 * mapped to the sol entry point that will publish it, with the packages that
 * have to be re-pointed and the site count each one pays.
 *
 * This exists because the user chose a clean ABI redesign over preserving the
 * current surface. That decision is only affordable if the migration is a table
 * rather than an investigation, and only honest if the table is generated from
 * the same scan that measured the demand, rather than typed out beside it.
 *
 * The MAP below is by hand. Every row is a placement decision from 03-abi.md
 * section 3. A symbol with no row lands in `?` and the generator reports it, so
 * an unplaced symbol is visible rather than silently defaulted.
 *
 * Run: node design/sol-build/build-crosswalk.mjs
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs'

// Guarded so that importing this file does nothing. It exports no helper today, and the guard is
// here anyway because the property this repository wants is uniform: a module that runs a gate, or
// rewrites a generated table, merely because something imported it is one `--record` away from
// writing a ledger nobody asked it to touch. check-generators-honour-check.mjs rule 2 enforces it
// by importing every module and asserting the import prints nothing and writes nothing.
if (import.meta.main) {
const demand = JSON.parse(readFileSync('design/sol-build/_evidence/abi-demand.json', 'utf8'))
const partition = JSON.parse(readFileSync('design/sol-build/_evidence/abi-partition.json', 'utf8'))

/** Symbols leaving core with a satellite, keyed by symbol. */
const LEAVING = new Map()
for (const [owner, list] of Object.entries(partition)) {
  if (owner === 'sol') continue
  for (const e of list) LEAVING.set(e.symbol, owner)
}

/**
 * Where each surviving symbol lands. Keys are sol entry points from
 * 03-abi.md section 3. The value is either a plain entry point, or a
 * `[entry, newName]` pair when the symbol is also renamed.
 */
const MAP = {
  // --- `.` activation and configuration
  tenancy: '.',
  withTenantScope: '.',
  getConfig: '.',
  setConfig: '.',
  defineConfig: '.',

  // --- /types
  TenantModelContract: '/types',
  MultitenancyConfig: '/types',
  TenantStatus: '/types',
  TENANT_REPOSITORY: '/types',
  TenantRepositoryContract: '/types',
  TenantResolverStrategy: '/types',
  TenantAccessAuthorizer: '/types',
  EachOptions: '/types',
  IsthmusEvidence: '/types',
  IsthmusFailMode: '/types',
  IsthmusPhase: '/types',
  IsthmusSeverity: '/types',
  DeclarativeHooks: '/types',
  BackupMetadata: '/types',
  BackupRetentionConfig: '/types',
  BackupRetentionTier: '/types',
  CloneResult: '/types',

  // --- /models
  TenantBaseModel: '/models',
  BackofficeBaseModel: '/models',
  CentralBaseModel: '/models',
  TracksDataChanges: '/models',

  // --- /isolation
  getActiveDriver: '/isolation',
  IsolationDriver: '/isolation',
  isProvisionableDriver: '/isolation',
  TableLocation: '/isolation',
  PGVECTOR_EXTENSION_SCHEMA: '/isolation',
  provisionVectorExtension: '/isolation',
  pgvectorExtensionCheck: '/isolation',
  splitSqlStatementsTagged: '/isolation',
  ReadReplicaService: '/isolation',
  qualifyBackofficeTable: '/isolation',

  // --- /audit
  AuditLogService: '/audit',
  AuditLogEntry: '/audit',
  AuditLogDestinationRegistry: '/audit',
  TenantAuditLog: '/audit',
  WormLedgerWriter: '/audit',
  WormDb: '/audit',

  // --- /metering, the contract only
  QuotaReservation: '/metering',
  QuotaExceededException: '/metering',

  // --- /observability
  TelemetryService: ['/observability', 'tracer'],
  CircuitBreakerService: ['/observability', 'breaker'],
  TenantQueueService: ['/observability', 'queue'],
  getCache: '/observability',
  cacheFor: '/observability',
  TenantLogContext: '/observability',
  tenantLogger: '/observability',
  ResilienceService: '/observability',
  ResilienceRunOptions: '/observability',
  FailurePolicy: '/observability',
  isDependencyOutageError: '/observability',
  CircuitOpenException: '/observability',

  // --- /health
  DoctorService: '/health',
  DoctorCheck: '/health',
  DoctorContext: '/health',
  DiagnosisIssue: '/health',
  builtInChecks: '/health',
  CheckResult: '/health',
  HealthCheckFn: '/health',
  SatelliteMetricFamily: '/health',
  registerSatelliteMetrics: '/health',
  clearSatelliteMetrics: '/health',
  multitenancyRoutes: '/health',

  // --- /egress
  safeFetch: '/egress',
  SafeFetchOptions: '/egress',
  SafeFetchError: '/egress',
  isPinRefusal: '/egress',
  isInternalAddressLiteral: '/egress',
  matchesDeclaredOrigin: '/egress',
  validateExternalHttpsUrl: '/egress',
  composeSignals: '/egress',
  onRequestDisconnect: '/egress',

  // --- /secrets
  readSecret: '/secrets',
  writeSecret: '/secrets',
  SECRET_CLASS: '/secrets',
  sealV2WithKey: '/secrets',
  openV2WithKey: '/secrets',
  decryptWithAppKey: '/secrets',

  // --- /sdk
  printSatelliteManifest: '/sdk',
  readSatelliteManifest: '/sdk',
  registerSatelliteInRcFile: '/sdk',
  publishSatellite: '/sdk',
  assertContractCompat: '/sdk',
  assertSafeIdentifier: '/sdk',
  assertNever: '/sdk',
  createGuardAudit: '/sdk',
  GuardCountersSnapshot: '/sdk',
  GuardEmitOptions: '/sdk',
  GuardMetricSink: '/sdk',
  resolveLucidDb: '/sdk',
  tokenizeTenantId: '/sdk',
  isProductionNodeEnv: '/sdk',
  isUuidV4: '/sdk',
  readBooleanEnvFlag: '/sdk',
  resolveTenantRepository: '/sdk',
  mapTenants: '/sdk',
  mapDataAsOf: '/sdk',
  mapWithConcurrency: '/sdk',
  HookRegistry: '/sdk',
  executeExtension: '/sdk',
  ExecuteExtensionOptions: '/sdk',
  ExtensionTimeoutError: '/sdk',
  consumeRateLimit: '/sdk',

  // --- /plugin
  definePlugin: '/plugin',
  LASAGNA_PLUGIN_API_VERSION: '/plugin',
  requestMacro: '/plugin',
  authorizer: '/plugin',
  defineCapability: '/plugin',
  middleware: '/plugin',
  permission: '/plugin',
  schedule: '/plugin',

  // --- /events
  TenantCreated: '/events',
  TenantUpdated: '/events',
  TenantDeleted: '/events',
  TenantRestored: '/events',
  TenantActivated: '/events',
  TenantSuspended: '/events',
  TenantProvisioned: '/events',
  TenantMigrated: '/events',
  TenantBackedUp: '/events',
  TenantCloned: '/events',
  TenantDataChanged: '/events',
  TenantEnteredMaintenance: '/events',
  TenantExitedMaintenance: '/events',
  IsthmusGuardTripped: '/events',

  // --- /exceptions
  TenantNotFoundException: '/exceptions',
  TenantNotReadyException: '/exceptions',
  TenantSuspendedException: '/exceptions',
  TenantAccessForbiddenException: '/exceptions',
  MissingTenantHeaderException: '/exceptions',

  // --- /jobs
  InstallTenant: '/jobs',
  UninstallTenant: '/jobs',
}

const bySymbol = new Map()
for (const r of demand) {
  if (r.isTest) continue
  if (!bySymbol.has(r.symbol)) {
    bySymbol.set(r.symbol, { from: new Set(), sites: 0, pkgs: new Set(), typeOnly: true })
  }
  const e = bySymbol.get(r.symbol)
  e.from.add(r.subpath)
  e.sites++
  e.pkgs.add(r.pkg)
  if (!r.typeOnly) e.typeOnly = false
}

const rows = []
const unplaced = []
for (const [symbol, e] of [...bySymbol].sort((a, b) => b[1].sites - a[1].sites)) {
  const leaving = LEAVING.get(symbol)
  let to
  let rename = ''
  if (leaving) {
    to = `@adonisjs-lasagna/${leaving}`
  } else {
    const placed = MAP[symbol]
    if (!placed) {
      to = '?'
      unplaced.push(symbol)
    } else if (Array.isArray(placed)) {
      to = placed[0]
      rename = placed[1]
    } else {
      to = placed
    }
  }
  rows.push({
    symbol,
    from: [...e.from].sort().join(' '),
    to,
    rename,
    sites: e.sites,
    pkgs: [...e.pkgs].sort(),
    kind: e.typeOnly ? 'type' : 'value',
  })
}

const totalSites = rows.reduce((a, r) => a + r.sites, 0)
const movingSites = rows.filter((r) => r.to.startsWith('@')).reduce((a, r) => a + r.sites, 0)

const byPkg = new Map()
for (const r of rows) for (const p of r.pkgs) byPkg.set(p, (byPkg.get(p) ?? 0) + 1)

const lines = []
lines.push('# CROSSWALK: core symbol to sol entry point')
lines.push('')
lines.push('**Generated by `build-crosswalk.mjs`. Do not edit by hand.**')
lines.push('')
lines.push(
  `Every symbol a production consumer imports from core today, with where it lands after the boundary`
)
lines.push(
  `in \`02-boundary.md\` and the entry-point set in \`03-abi.md\` section 3. ${rows.length} symbols,`
)
lines.push(
  `${totalSites} import sites, ${byPkg.size} packages. ${movingSites} of those sites move to a satellite`
)
lines.push('package rather than to a sol entry point.')
lines.push('')
lines.push('## Cost per package')
lines.push('')
lines.push('| Package | Symbols to re-point |')
lines.push('|---|---|')
for (const [p, n] of [...byPkg].sort((a, b) => b[1] - a[1])) lines.push(`| \`${p}\` | ${n} |`)
lines.push('')
lines.push('## The map')
lines.push('')
lines.push('| Symbol | Kind | From | To | Renamed | Sites | Consumers |')
lines.push('|---|---|---|---|---|---|---|')
for (const r of rows) {
  lines.push(
    `| \`${r.symbol}\` | ${r.kind} | \`${r.from}\` | \`${r.to}\` | ${r.rename ? '`' + r.rename + '`' : ''} | ${r.sites} | ${r.pkgs.join(' ')} |`
  )
}
lines.push('')
if (unplaced.length) {
  lines.push('## Unplaced')
  lines.push('')
  lines.push(
    `${unplaced.length} symbols have no row in the generator's placement map and no satellite owner.`
  )
  lines.push('Each is a placement decision nobody has made yet.')
  lines.push('')
  for (const s of unplaced.sort()) lines.push(`- \`${s}\``)
  lines.push('')
}
// `--check` compares and never writes. Until 2026-09-19 this generator did not read the flag at all,
// while `23-invariant-anchors.md` section 5 asserted `build-crosswalk.mjs --check` **Met** among three
// gates, so the command a reader takes for a read-only verification regenerated its own subject and
// could not fail on drift. The two siblings in this directory were repaired for exactly this and this
// one was never audited, which is why the closing round of 2026-09-19 found it by running it.
const rendered = lines.join('\n')
const OUT = 'design/sol-build/CROSSWALK.md'
let drift = false
if (process.argv.includes('--check')) {
  const current = existsSync(OUT) ? readFileSync(OUT, 'utf8') : ''
  drift = current !== rendered
} else {
  writeFileSync(OUT, rendered)
}

console.log(`símbolos: ${rows.length}   sitios: ${totalSites}   paquetes: ${byPkg.size}`)
console.log(`sin colocar: ${unplaced.length}`)
if (unplaced.length) console.log('  ' + unplaced.sort().join(', '))
if (drift) {
  console.log('VIOLACION  CROSSWALK.md does not match its sources. Regenerate it without --check.')
  process.exit(1)
}
}
