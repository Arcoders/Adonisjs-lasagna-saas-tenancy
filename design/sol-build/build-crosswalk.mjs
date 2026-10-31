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
// Node 24.2.0 is where `import.meta.main` begins to exist. Below it the global is `undefined`,
// every guard below reads false and this script exits 0 having examined nothing, which is how
// all 33 of them were silent no-ops while `engines.node` still said `>=24.0.0`. Measured with a
// 24.1.0 binary on 2026-10-31. A floor that is not read is not a floor, so this refuses.
if (import.meta.main === undefined) {
  console.error(`this script needs Node >= 24.2.0, where import.meta.main exists. This is ${process.version}.`)
  process.exit(2)
}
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
  // Withheld on 2026-09-28 as demanded only by the benchmark harness, and published by the user's
  // decision of 2026-09-29 on a different ground: `06-isolation.md`'s ISO mechanism reaches a driver a
  // host registers at runtime through this class, whose `assertShape` is the registration-time check,
  // and a host that cannot import the class cannot register a driver, so the check would read a state
  // production never enters. The frozen `src/internal.ts:23` already called it the third-party route.
  // The demand is for the default binding, which MFT-07 names `IsolationDriverRegistry`.
  'default:IsolationDriverRegistry': '/isolation',
  IsolationDriver: '/isolation',
  isProvisionableDriver: '/isolation',
  TableLocation: '/isolation',
  PGVECTOR_EXTENSION_SCHEMA: '/isolation',
  provisionVectorExtension: '/isolation',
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
  // A doctor check, which `03-abi.md`'s `/health` row publishes with the doctor, and whose `DoctorCheck`
  // and `DiagnosisIssue` types publish here. It was placed at `/isolation` until 2026-09-29, on its
  // subject, which made `/isolation` publish a module naming two types of another entry.
  pgvectorExtensionCheck: '/health',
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

  // --- /middleware, visible for the first time on 2026-09-28. Three hosts load these through
  // `import('...').then((m) => ({ default: m.X }))` in `start/kernel.ts`, which the old matcher could
  // not see, so five classes a host cannot boot without read as demanded by nobody. Two of the five are
  // NOT here: `ImpersonationMiddleware` and `TrackMetricsMiddleware` import a service that departs, and
  // they depart with it, which was measured in the frozen sources rather than read off their names.
  // The same measurement kept the other two: `rate_limit_middleware.ts` touches no quota engine and
  // `custom_domain_middleware.ts` touches no branding, so both stay.
  TenantGuardMiddleware: '/middleware',
  RateLimitMiddleware: '/middleware',
  CustomDomainMiddleware: '/middleware',

  // --- Two symbols first visible on 2026-09-28, both reached by a dynamic import of the frozen
  // `/internal`. They were placed at `/internal` that day, on the ground that the frozen package
  // publishes them there, and `03-abi.md` section 3 deletes that entry in a paragraph of its own, so
  // the placement sent two consumers to a subpath sol does not have. Nothing refused it, because
  // `build-carry-manifest.mjs` held a package destination against its satellite list and read a
  // destination beginning with `/` as an entry point on the strength of its first character; it holds
  // both halves since 2026-09-29. Each now goes where its subject publishes. The resolver baseline is
  // test surface: `satellite-test-kit/src/run_integration_suite.ts:161` calls it only after a
  // `typeof ... === 'function'` test, so an absent export would not fail a satellite's suite, it
  // would silently drop the resolver backstop from it. The host check is URL validation, which the
  // `/egress` row names, and `src/utils/url.ts` already lands there for `validateExternalHttpsUrl`.
  createResolverStateBaseline: '/testing',
  validateResolvedHostIsPublic: '/egress',
}

/**
 * Symbols that stay in sol and that NO entry point publishes, each with the reason, decided by the user
 * on 2026-09-28.
 *
 * WHY THIS IS NOT `unplaced`, AND THE DISTINCTION IS THE WHOLE POINT. An unplaced symbol is one nobody
 * has decided about, which is what the section below says in those words. A withheld symbol has been
 * decided: it is demanded, the demand is recorded so the files that declare it are not withdrawn as
 * dead, and sol publishes it anyway not. Folding the second into the first would put "decided against"
 * and "nobody looked" into one representation, which is R6 with this generator as the subject.
 *
 * ALL THIRTEEN HAVE ONE REASON and it is worth stating once. Their only consumer is `benchmarks`, which
 * is the old monorepo's own harness rather than a published package, and it reaches them by a path into
 * `packages/core/build/` PRECISELY BECAUSE the exports map blocks the subpath. Its own docblock says
 * why: the micro tier runs with no Ignitor and must not touch the `/services` barrel, which re-exports
 * `tenant_logger`, which top-level-awaits `app.booted()` and throws. This design's rule is that published
 * surface with no measured demand is withdrawn; its converse is not that all measured demand is
 * published, least of all when the demander rounds the exports map on purpose and the reason it does is a
 * defect of sol's own barrel that wave 3 fixes at the source. Wave 11 rewrites `benchmarks`.
 *
 * The list can only shrink, like `anchor-debt.json` and `invariant-debt.json`: publishing one means
 * deleting its line.
 */
const BENCH = 'demanded only by the benchmark harness, by a deep path that rounds the exports map on purpose'
const WITHHELD = {
  HeaderResolver: BENCH,
  SubdomainResolver: BENCH,
  PathResolver: BENCH,
  DomainOrSubdomainResolver: BENCH,
  RequestDataResolver: BENCH,
  'default:TenantResolverRegistry': BENCH,
  'default:SchemaPgDriver': BENCH,
  'default:ConnectionLru': BENCH,
  'default:TenantAdapter': BENCH,
  DEFAULT_MAX_TENANT_CONNECTIONS: BENCH,
  DEFAULT_EVICTION_GRACE_MS: BENCH,
  __configureTenancyForTests: `${BENCH}, and it is a test seam the published surface must not carry`,
}

/** How the `From` column spells a consumer that reaches the built package by a path. See the loop. */
const DEEP = '(deep)'

const bySymbol = new Map()
for (const r of demand) {
  if (r.isTest) continue
  // A MODULE ROW IS NOT A SYMBOL, and this table places symbols. Since 2026-09-28 the demand census
  // records a second kind of row: a consumer that demands a subpath with no name to bind, which three
  // hosts' `adonisrc.ts` do for `/commands` and `/providers/multitenancy_provider`. Such a row carries no
  // `symbol` key at all, so without this line they all collapse into one entry keyed `undefined` and the
  // table reports an unplaced symbol whose name is empty. What that demand decides is whether an ENTRY
  // POINT must exist, which `03-abi.md` owns and this generator does not.
  if (r.demand === 'module') continue
  if (!bySymbol.has(r.symbol)) {
    bySymbol.set(r.symbol, { from: new Set(), sites: 0, pkgs: new Set(), typeOnly: true })
  }
  const e = bySymbol.get(r.symbol)
  // A DEEP ROW HAS NO SUBPATH, and until 2026-09-29 the absence was rendered as one. A consumer that
  // reaches the built package by a path rather than through the exports map carries `via: 'deep'` and no
  // `subpath` key at all, so `add(undefined)` joined into the column as an empty token: five rows read
  // "`/sdk `", with nothing to say that a second route existed or what it was. That is R6 in the half of
  // this table a person reads, the absence of a value printed where a value goes. The token below is
  // not a subpath, since every subpath begins with `.` or `/`, so it cannot be mistaken for one.
  e.from.add(r.subpath ?? DEEP)
  e.sites++
  e.pkgs.add(r.pkg)
  if (!r.typeOnly) e.typeOnly = false
}

const rows = []
const unplaced = []
const withheld = []
for (const [symbol, e] of [...bySymbol].sort((a, b) => b[1].sites - a[1].sites)) {
  const leaving = LEAVING.get(symbol)
  let to
  let rename = ''
  if (leaving) {
    to = `@adonisjs-lasagna/${leaving}`
  } else if (Object.hasOwn(WITHHELD, symbol)) {
    // WITHHELD ROWS DO NOT JOIN THE MAIN TABLE, and the first attempt put them there with `withheld` in
    // the destination column. That column's vocabulary is closed, an entry point of sol or a satellite
    // package, and `build-carry-manifest.mjs` reads it as exactly that: it answered at once that the
    // crosswalk was sending symbols to a package wave 10 does not build. A third word in a closed
    // vocabulary is how a downstream reader ends up parsing a state nobody told it about, so the
    // withheld set lives in its own section with its own reason column and this table keeps its shape.
    withheld.push(symbol)
    continue
  } else {
    const placed = MAP[symbol]
    // AN EMPTY PLACEMENT IS NO PLACEMENT, and until 2026-09-29 only a missing one counted. `!placed` is
    // false for the array `['', 'resolverBaseline']`, so a rename pair with an empty entry rendered a
    // row whose `To` cell the manifest's reader cannot parse: the closing round of that day watched the
    // row vanish from the cross-check with every gate green, the count falling inside a floor. The
    // entry and, for a pair, the new name must both be non-empty strings, or the symbol is unplaced.
    const entry = Array.isArray(placed) ? placed[0] : placed
    const newName = Array.isArray(placed) ? placed[1] : ''
    if (typeof entry !== 'string' || entry === '' || (Array.isArray(placed) && (typeof newName !== 'string' || newName === ''))) {
      to = '?'
      unplaced.push(symbol)
    } else {
      to = entry
      rename = newName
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
// THE DEMAND EACH DESTINATION RECEIVES, generated because it used to be typed. `03-abi.md` section 3
// carried a sites column beside its entry-point set, written once and never re-derived, and on
// 2026-09-29 it disagreed with this table in fourteen of seventeen rows, `/sdk` by thirty-six sites
// and `/middleware` by eleven, while every gate was green, because no gate read that column. A count
// restated beside the generator that owns it is a copy nobody holds, so the column left that document
// and the number lives here, where the only way to change it is to change what it counts.
const byDest = new Map()
for (const r of rows) {
  const e = byDest.get(r.to) ?? { symbols: 0, sites: 0 }
  e.symbols++
  e.sites += r.sites
  byDest.set(r.to, e)
}
lines.push('## Demand per destination')
lines.push('')
lines.push(
  'The production import sites each destination receives, from the map below. An entry point of ' +
    '`03-abi.md` section 3 with no row here has no measured import demand by name.'
)
lines.push('')
lines.push('| Destination | Symbols | Sites |')
lines.push('|---|---|---|')
for (const [to, e] of [...byDest].sort((a, b) => b[1].sites - a[1].sites || (a[0] < b[0] ? -1 : 1))) {
  lines.push(`| \`${to}\` | ${e.symbols} | ${e.sites} |`)
}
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
if (withheld.length) {
  lines.push('## Withheld')
  lines.push('')
  lines.push(
    `${withheld.length} symbols are demanded, stay in sol, and no entry point publishes them. Each is a ` +
      `decision with a reason, taken on 2026-09-28, and not an absence of one: the section below is what ` +
      `an undecided symbol looks like. Recording the demand is what keeps the files that declare these ` +
      `from being withdrawn as dead; publishing them is a separate question and the answer is no.`
  )
  lines.push('')
  lines.push('| Symbol | Why no entry point publishes it |')
  lines.push('|---|---|')
  for (const s of withheld.sort()) lines.push(`| \`${s}\` | ${WITHHELD[s]} |`)
  lines.push('')
}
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
console.log(`sin colocar: ${unplaced.length}   retenidos: ${withheld.length} (declarados, suelo ${Object.keys(WITHHELD).length})`)
if (unplaced.length) console.log('  ' + unplaced.sort().join(', '))

// AN UNPLACED SYMBOL NOW FAILS THE RUN, and it did not until 2026-09-28. Every symbol the census sees is
// decided: it departs with a satellite, it lands at an entry point, or it is withheld with a reason. So a
// symbol in none of those is one a measurement surfaced and nobody answered, which is exactly what the
// re-derivation of the demand census produced twenty-one of. Printing that and exiting 0 is how the
// number stays on a summary line nobody reads, which this bundle has measured twice.
if (unplaced.length) {
  console.log(
    `VIOLACION  ${unplaced.length} symbols are placed by nothing. Each one is demand a consumer really ` +
      `makes, so it lands at an entry point, departs with a satellite in build-abi-partition.mjs, or is ` +
      `withheld with its reason in WITHHELD. Leaving it here is the fourth option and it is not one.`
  )
  process.exit(1)
}
// A DECLARED ROW THAT NO LONGER APPLIES FAILS TOO, so the list can only shrink. Without it a symbol that
// stopped being demanded, or that was later published, would keep a withheld row forever and the table
// would carry a decision about nothing.
// A MAP ROW THE DECISION ORDER CAN NEVER READ FAILS TOO. The loop above decides a symbol in a fixed
// order, LEAVING first, then WITHHELD, then MAP, so a symbol that also carries a MAP row keeps that row
// forever and the row decides nothing. It is the half-edit of the move this table exists to make
// visible: publishing a withheld symbol means adding its MAP line AND deleting its WITHHELD line, and
// with only the first the symbol stays withheld while the source reads as though it were published.
// Compared on the bare name, because `default:X` and `X` are one class once MFT-07 gives the default
// binding its named export, and the closing round of 2026-09-29 half-published `TenantAdapter` that way:
// a MAP line `TenantAdapter` beside the WITHHELD line `default:TenantAdapter` was silent, since an exact
// comparison saw two different keys.
const bare = (s) => s.replace(/^default:/, '')
const decidedFirst = new Set([...LEAVING.keys(), ...Object.keys(WITHHELD)].map(bare))
const shadowed = Object.keys(MAP).filter((s) => decidedFirst.has(bare(s)))
if (shadowed.length > 0) {
  console.log(
    `VIOLACION  MAP places ${shadowed.join(', ')}, which ${shadowed.length === 1 ? 'is' : 'are'} also ` +
      `decided by LEAVING or WITHHELD, and those are read first, so the MAP row is read by nothing. ` +
      `Delete the line that no longer holds, in the same commit`
  )
  process.exit(1)
}
const stale = Object.keys(WITHHELD).filter((s) => !withheld.includes(s))
if (stale.length > 0) {
  console.log(
    `VIOLACION  WITHHELD declares ${stale.join(', ')}, which the census no longer demands or which is now ` +
      `placed. Delete the line in the same commit, so the list only shrinks`
  )
  process.exit(1)
}
if (drift) {
  console.log('VIOLACION  CROSSWALK.md does not match its sources. Regenerate it without --check.')
  process.exit(1)
}
}
