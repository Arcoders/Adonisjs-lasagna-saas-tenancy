#!/usr/bin/env node
/**
 * Partition the demand census by where each symbol lands after the boundary in `02-boundary.md`:
 * sol, one of the six departing satellites, or the quota engine. What remains is the size of sol's
 * published surface.
 *
 * WHY THIS IS A GENERATOR AND NOT AN EVIDENCE SCRIPT, which is the whole reason it moved here on
 * 2026-09-20. It lived in `_evidence/` declaring `kind: HISTORICAL`, beside `abi-demand.mjs` and
 * `abi-supply.mjs`, and it is not the same kind of thing as either of them. Those two MEASURE the
 * frozen monorepo, and running them again against another tree destroys the measurement, which is
 * what the fence in `_evidence/corpus.mjs` exists to prevent. This file measures nothing. It is a
 * pure function of one committed census and the hand-written owner map below, so it reproduces
 * byte-identically in this repository on any machine, with no corpus and no frozen tree.
 *
 * AND THE MISFILING HAD A COST THAT WAS ABOUT TO COME DUE. `HISTORICAL` declared no corpus root, so
 * the fence let it through only on `--corpus <dir> --print`, on which it chdir'd into the corpus and
 * read THAT tree's copy of `abi-demand.json`. Reproduced against `C:\multitenancy-package`, which
 * carries an untracked copy of this bundle, it re-derived the partition from the corpus's own census
 * rather than from this repository's. Then, because the file kept a `writeFileSync` its two siblings
 * had learned to guard, the same run wrote 24999 bytes over whatever stood in that path: reproduced
 * with a sentinel of 22 bytes that came back a full census. The straightforward repair, taking the
 * write away, would have left a generated 25 KB file with nothing able to rewrite it, and the first
 * boundary decision that moved a row of `OWNER` would have made a gate permanently red with no green
 * path but editing a generated file by hand. The repair is that it stops being a measurement.
 *
 * THE OWNER MAP IS BY HAND and that is the point: every row is a boundary decision. What was NOT
 * true, and said so in this docblock for three months, is that a symbol with no row fails the run.
 * The line was `OWNER[e.symbol] ?? 'sol'`, followed by a counter that printed and refused nothing,
 * so 130 of the 158 partitioned symbols were assumed to be sol's by exactly the default the sentence
 * called out as how core's boundary was built. Refusing today would be a red gate with 130 decisions
 * behind it, so the number is a declared ceiling instead: it fails when it rises AND when it falls
 * without the ceiling moving with it, which is the discipline `invariant-debt.json` already uses, so
 * the list can only shrink and every step is a diff a reviewer reads.
 *
 * WHAT IT CANNOT TELL. Whether a row in `OWNER` is the right decision, and whether a symbol counted
 * in the ceiling should be sol's. It knows only that nobody has said.
 *
 * Run:    node design/sol-build/build-abi-partition.mjs
 * Check:  node design/sol-build/build-abi-partition.mjs --check
 * Test:   node design/sol-build/build-abi-partition.mjs --self-test
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs'

const IN = 'design/sol-build/_evidence/abi-demand.json'
const OUT = 'design/sol-build/_evidence/abi-partition.json'

/** The closed set of destinations. A row naming anything else is a violation, not a ninth bucket. */
export const OWNERS = [
  'sol',
  'metrics',
  'webhooks',
  'branding',
  'feature-flags',
  'impersonation',
  'compliance',
  'quotas',
]

/** Maps a symbol to its owner after the boundary. `sol` means sol keeps it. */
export const OWNER = {
  // --- the six departing satellites, plus the quota engine
  MetricsService: 'metrics',
  // Both first visible on 2026-09-28. `TrackMetricsMiddleware` imports `MetricsService`. `MetricsFlushed`
  // is declared in `src/events/metrics_flushed.ts` and emitted by `src/commands/tenant_metrics_flush.ts`,
  // so the event leaves with the engine that raises it, and `reporting`, which subscribes to it through
  // `await import('@adonisjs-lasagna/saas-tenancy/events')`, takes it from the metrics package instead.
  // That subscription is the row that refuted `22-manifest.md`'s rule 5 excluding `/events` from its
  // blind class on the ground that a subscription is a static import.
  TrackMetricsMiddleware: 'metrics',
  MetricsFlushed: 'metrics',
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
  // Visible for the first time on 2026-09-28, when the demand census learned to read the
  // `import('...').then((m) => ({ default: m.X }))` three hosts load their middleware with. It departs
  // because it imports `ImpersonationService`, which departs, and that was MEASURED in the frozen source
  // rather than inferred from the name: the same measurement KEPT `RateLimitMiddleware`, which touches no
  // quota engine, and `CustomDomainMiddleware`, which touches no branding.
  ImpersonationMiddleware: 'impersonation',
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

/**
 * Symbols with no row in {@link OWNER}, assumed to be sol's.
 *
 * It only shrinks. Lower it in the same commit as the rows that close the gap, and never raise it:
 * a rise means a new symbol reached the census with nobody deciding where it goes.
 */
// 130 until 2026-09-28, when the demand census was re-derived against a repaired reader and eighteen
// more symbols became visible to this partition: twenty-one in total, of which three were given a
// satellite owner in the same commit. The rest are sol's by the default this file argues for, and that
// includes the thirteen `CROSSWALK.md` withholds, because withheld means sol keeps it and publishes it
// nowhere, which is a placement question and not an ownership one. The ceiling moves with the
// measurement rather than against it: the number rose because the instrument stopped being blind, not
// because the boundary moved.
export const UNOWNED_CEILING = 148

/**
 * Group the production demand rows by (subpath, symbol) and assign each to an owner.
 *
 * `Object.hasOwn` rather than `owner[symbol] ?? 'sol'`, because a symbol named `toString` or
 * `constructor` reads a function off `Object.prototype`, the `??` does not fire, and `symbol in
 * owner` is true so it never even reaches the unowned set. No symbol in today's census is named
 * after a prototype member, which is what makes this latent rather than live, and is also why a
 * spec for it would be a spec over an empty subject: the guard is the lookup itself.
 */
export function partition(rows, owner = OWNER) {
  // A MODULE ROW IS NOT A SYMBOL, and this partition assigns symbols to owners. Since 2026-09-28 the
  // demand census records a second kind of row, a consumer demanding a subpath with no name to bind, and
  // it carries no `symbol` key. Without this filter every such row keys on `undefined` and the unowned
  // ceiling counts a symbol that does not exist. Filtered HERE rather than at the call site so that
  // `partition` is total over whatever census it is handed, which is what its self-test drives.
  const prod = rows.filter((r) => !r.isTest && r.demand !== 'module')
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

  const owned = {}
  for (const k of OWNERS) owned[k] = []
  const unowned = new Set()
  const foreign = new Set()
  for (const e of bySymbol.values()) {
    const named = Object.hasOwn(owner, e.symbol)
    if (!named) unowned.add(e.symbol)
    const to = named ? owner[e.symbol] : 'sol'
    if (!OWNERS.includes(to)) {
      foreign.add(`${e.symbol} to ${to}`)
      continue
    }
    owned[to].push(e)
  }
  return { owned, unowned, foreign, symbols: bySymbol.size, prod: prod.length }
}

/** Every rule this generator enforces, pure so the self-test plants each one against an input. */
export function validate({ prod, symbols, unowned, foreign, ceiling = UNOWNED_CEILING, owner = OWNER }) {
  const v = []
  if (prod === 0) {
    v.push('the demand census holds no production row, so every number below is a zero nobody measured')
  }
  if (symbols === 0) {
    v.push('the partition holds no symbol, so every bucket below is empty for a reason nobody measured')
  }
  for (const f of [...foreign].sort()) {
    v.push(`the owner map sends ${f}, which is not one of ${OWNERS.join(', ')}`)
  }
  // The whole map, not only the rows the census happens to reach. Five of the thirty-two rows name
  // a symbol no production consumer imports, so a destination typed wrong in one of those was
  // checked by nothing: the closed set was enforced on the subset of the map the data walked
  // through. Found by the closing round of 2026-09-20.
  for (const [symbol, to] of Object.entries(owner).sort()) {
    if (!OWNERS.includes(to)) v.push(`the owner map's row for ${symbol} names ${to}, which is not one of ${OWNERS.join(', ')}`)
  }
  if (unowned > ceiling) {
    v.push(
      `${unowned} symbols have no row in the owner map, above the declared ceiling of ${ceiling}. ` +
        `Each is assumed to be sol's by the default 02-boundary.md names as how core's boundary was built`
    )
  }
  if (unowned < ceiling) {
    v.push(
      `${unowned} symbols have no row in the owner map, below the declared ceiling of ${ceiling}. ` +
        `Lower UNOWNED_CEILING to ${unowned} in the same commit, so the list can only shrink`
    )
  }
  return v
}

/** The committed bytes. `JSON.stringify(value, null, 1)` and no trailing newline, unchanged since 2026-09-08. */
export function render(owned) {
  return JSON.stringify(
    Object.fromEntries(
      Object.entries(owned).map(([k, l]) => [
        k,
        l.map((e) => ({ subpath: e.subpath, symbol: e.symbol, sites: e.sites, pkgs: [...e.pkgs].sort(), typeOnly: e.typeOnly })),
      ])
    ),
    null,
    1
  )
}

function selfTest() {
  const failures = []
  const row = (symbol, over = {}) => ({ pkg: 'p', file: 'p/a.ts', subpath: '.', symbol, typeOnly: false, isTest: false, ...over })
  const base = [row('QuotaService'), row('AuditLogService'), row('Unruled')]

  const cases = [
    ['null mutant: the base input, one unowned symbol against a ceiling of one', { ...counts(base), ceiling: 1 }, 0],
    ['an unowned symbol above the ceiling fails', { ...counts(base), ceiling: 0 }, 1],
    ['an unowned count BELOW the ceiling fails too, so the list only shrinks', { ...counts(base), ceiling: 2 }, 1],
    ['a demand census with no production row fails', { prod: 0, symbols: 0, unowned: 0, foreign: new Set(), ceiling: 0 }, 2],
    [
      'an owner map sending a symbol to a ninth destination fails',
      { ...counts(base, { Unruled: 'observability' }), ceiling: 0 },
      1,
    ],
    [
      'null mutant: a test-only row is not a subject, so it changes no count',
      { ...counts([...base, row('OnlyInATest', { isTest: true })]), ceiling: 1 },
      0,
    ],
    // A MODULE ROW IS NOT A SYMBOL. The demand census gained a second kind of row on 2026-09-28, for a
    // consumer that demands a subpath with no name to bind, and such a row carries no `symbol` key at
    // all. Unfiltered it keys on `undefined` and the unowned ceiling counts a symbol that does not
    // exist, which is an absence given the representation of a real answer inside the generator whose
    // ceiling exists to make absences visible.
    [
      'null mutant: una fila de MODULO no es un simbolo y no mueve el recuento',
      {
        ...counts([...base, { pkg: 'p', file: 'p/a.ts', subpath: '/commands', demand: 'module', typeOnly: false, isTest: false }]),
        ceiling: 1,
      },
      0,
    ],
    // The closed set over the WHOLE map. Five of the thirty-two owner rows name a symbol no
    // production consumer imports, so before 2026-09-20 a destination typed wrong in one of them
    // reached no rule at all: `foreign` is built while walking the census, and the census never
    // walks through those five. The subject here is a row the input cannot reach.
    [
      'a destination typed wrong in a row the census never reaches still fails',
      { ...counts(base), ceiling: 1, owner: { ...OWNER, NeverImported: 'observability' } },
      1,
    ],
    [
      'null mutant: the same row with a destination inside the closed set passes',
      { ...counts(base), ceiling: 1, owner: { ...OWNER, NeverImported: 'compliance' } },
      0,
    ],
  ]

  for (const [label, input, want] of cases) {
    // EXACT, not `>=`. A rule that fires for the wrong reason passes a `>=` assertion, and this
    // generator's whole subject is a count that has to be the count it says it is.
    const got = validate(input).length
    const ok = got === want
    if (!ok) failures.push(label)
    console.log(`${ok ? 'ok  ' : 'FALLA'}  ${label}${ok ? '' : `  (esperaba ${want}, dio ${got})`}`)
  }

  // The render is the committed bytes, so a case that watches the shape is worth one line.
  const shaped = render(partition(base).owned)
  const shapeOk = shaped.startsWith('{\n "sol": [') && !shaped.endsWith('\n')
  if (!shapeOk) failures.push('render: shape')
  console.log(`${shapeOk ? 'ok  ' : 'FALLA'}  el render es JSON.stringify(v, null, 1) y no lleva salto final`)

  // A symbol named after an Object.prototype member lands in the unowned set rather than reading a
  // function off the prototype. Latent in the census and one token away in the lookup.
  const proto = partition([row('toString')])
  const protoOk = proto.unowned.has('toString') && proto.owned.sol.length === 1 && proto.foreign.size === 0
  if (!protoOk) failures.push('prototype lookup')
  console.log(`${protoOk ? 'ok  ' : 'FALLA'}  un simbolo llamado toString cae en el conjunto sin duenio, no en Object.prototype`)

  const total = cases.length + 2
  // A derived count says what ran and nothing about what stopped running, so it carries a floor
  // that only shrinks by an edit a reviewer reads. Same shape as `check-evidence-corpus.mjs`'s.
  const FLOOR = 11
  if (total < FLOOR) {
    console.error(`\nbuild-abi-partition --self-test: ${total} casos, por debajo del suelo declarado de ${FLOOR}`)
    process.exit(1)
  }
  if (failures.length > 0) {
    console.error(`\nbuild-abi-partition --self-test: FALLA (${failures.length} de ${total})`)
    process.exit(1)
  }
  console.log(`\nbuild-abi-partition --self-test: OK (${total} casos)`)
}

/** The three counts `validate` judges, taken off a row set. Keeps the cases readable. */
function counts(rows, ownerOverride) {
  const r = partition(rows, ownerOverride ? { ...OWNER, ...ownerOverride } : OWNER)
  return { prod: r.prod, symbols: r.symbols, unowned: r.unowned.size, foreign: r.foreign }
}

// Guarded so that importing this file does nothing: no read, no write, no output.
// `check-generators-honour-check.mjs` rule 2 enforces it by importing every module under `design/`
// and `scripts/` and failing any that prints or writes. The body below is unchanged and
// deliberately not re-indented, so the diff is this comment plus two lines.
// Node 24.2.0 is where `import.meta.main` begins to exist. Below it the global is `undefined`,
// every guard below reads false and this script exits 0 having examined nothing, which is how
// all 33 of them were silent no-ops while `engines.node` still said `>=24.0.0`. Measured with a
// 24.1.0 binary on 2026-10-31. A floor that is not read is not a floor, so this refuses.
if (import.meta.main === undefined) {
  console.error(`this script needs Node >= 24.2.0, where import.meta.main exists. This is ${process.version}.`)
  process.exit(2)
}
if (import.meta.main) {
if (process.argv.includes('--self-test')) {
  selfTest()
} else {
  // A refusal rather than a raw ENOENT, for the reason `build-carry-manifest.mjs` gives in its
  // own `required`: this bundle reads exit 1 with a node stack as a finding, and the census is
  // the file somebody restoring a checkout is most likely not to have.
  if (!existsSync(IN)) {
    console.error(`${IN} is not here, and this generator is a pure function of it. Restore it from git.`)
    process.exit(1)
  }
  const rows = JSON.parse(readFileSync(IN, 'utf8'))
  const { owned, unowned, foreign, symbols, prod } = partition(rows)
  const violations = validate({ prod, symbols, unowned: unowned.size, foreign })

  const rendered = render(owned)
  if (process.argv.includes('--check')) {
    const current = existsSync(OUT) ? readFileSync(OUT, 'utf8') : ''
    if (current !== rendered) {
      violations.push(`${OUT} does not match its sources. Regenerate it without --check.`)
    }
  } else {
    writeFileSync(OUT, rendered)
  }

  const sites = (list) => list.reduce((a, e) => a + e.sites, 0)
  const leaving = Object.entries(owned).filter(([k]) => k !== 'sol').flatMap(([, l]) => l)
  console.log(
    `simbolos: ${symbols}   sol: ${owned.sol.length} en ${sites(owned.sol)} sitios   ` +
      `se van: ${leaving.length} en ${sites(leaving)} sitios`
  )
  console.log(`sin duenio: ${unowned.size} (techo ${UNOWNED_CEILING})`)

  for (const v of violations) console.log(`VIOLACION  ${v}`)
  process.exitCode = violations.length > 0 ? 1 : 0
}
}
