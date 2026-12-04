import type Configure from '@adonisjs/core/commands/configure'
import { describePluginPermissions } from '../sdk/configure_kit.js'
import { SATELLITE_API_VERSION, checkSatelliteApiCompat } from '../sdk/api_version.js'
import type { DiscoveredSatellite } from '../sdk/manifest.js'

// The tables, the environment validations and the pure helpers `configure` runs on. They sit in
// `boot/` and not in `configure.ts` because `.` publishes every module directly in `src/`, and the
// only name that module is for is the `configure` hook `@adonisjs/core`'s command reads.

/**
 * The files every install needs, whatever features it opts into. Each is written
 * only when absent, so `configure` stays re-run safe: a host that has edited its
 * repository keeps its edits.
 *
 * `path` is relative to the app root and must agree with the `exports({ to: … })`
 * line inside the matching stub. `behavior_configure_publish.spec.ts` pins that.
 */
export const CORE_SCAFFOLD: { path: string; stub: string }[] = [
  { path: 'app/models/backoffice/tenant.ts', stub: 'models/tenant.stub' },
  { path: 'app/repositories/tenant_repository.ts', stub: 'repositories/tenant_repository.stub' },
  { path: 'providers/tenancy_provider.ts', stub: 'providers/tenancy_provider.stub' },
]

/**
 * Every environment variable the published `config/multitenancy.ts` reads.
 * AdonisJS types `env.get()` off the host's `start/env.ts`, so a key that is not
 * declared there is a compile error in the very file `configure` just wrote.
 *
 * All optional: the config stub supplies a default for each. `defineEnvValidations`
 * skips keys the host already declares, so re-running is safe and a host that
 * already validates `DB_HOST` as required keeps its stricter rule.
 *
 * Any `env.get('X', …)` added to config/multitenancy.stub must be added here too;
 * `check-stub-render.mjs` does not see this, but the clean-app CI gate does.
 */
export const ENV_VALIDATIONS: Record<string, string> = {
  TENANT_RESOLVER: 'Env.schema.string.optional()',
  TENANT_HEADER_KEY: 'Env.schema.string.optional()',
  TENANT_SCHEMA_PREFIX: 'Env.schema.string.optional()',
  APP_DOMAIN: 'Env.schema.string.optional()',
  DB_HOST: 'Env.schema.string.optional()',
  DB_PORT: 'Env.schema.number.optional()',
  DB_USER: 'Env.schema.string.optional()',
  DB_PASSWORD: 'Env.schema.string.optional()',
  DB_DATABASE: 'Env.schema.string.optional()',
  QUEUE_REDIS_HOST: 'Env.schema.string.optional()',
  QUEUE_REDIS_PORT: 'Env.schema.number.optional()',
  QUEUE_REDIS_DB: 'Env.schema.number.optional()',
  CACHE_REDIS_HOST: 'Env.schema.string.optional()',
  CACHE_REDIS_PORT: 'Env.schema.number.optional()',
  CACHE_REDIS_DB: 'Env.schema.number.optional()',
  BACKUP_STORAGE_PATH: 'Env.schema.string.optional()',
}

/**
 * Each entry maps a core satellite feature name to the migration stubs that
 * implement it. The key is what the user passes via `--with=<feature>` (CSV)
 * or selects from the interactive prompt.
 *
 * Only the audit table is sol's to publish. Feature flags, webhooks, branding,
 * metrics and quotas left with their packages (BND-01), and their migrations with
 * them; billing and SSO moved earlier still. Every one of those is discovered as an
 * external satellite (see `discoverSatellites`) and published through the shared
 * satellite toolkit.
 */
export const SATELLITE_BUNDLES: Record<string, string[]> = {
  audit: ['create_tenant_audit_logs_table'],
}

/**
 * Opt-in hardening bundles. Unlike satellites these are NEVER published by
 * default: the RLS migration must be edited to list your real `rowScopeTables`
 * and only makes sense under the `rowscope-pg` driver, so publishing it
 * unprompted would emit a migration that fails on `migration:run`. Request it
 * explicitly with `--with=rls`.
 */
export const OPT_IN_BUNDLES: Record<string, string[]> = {
  'rls': ['enable_rls_tenant_isolation'],
  // Defense-in-depth RLS for the SHARED backoffice schema (satellite tables).
  // Opt-in for the same reason as `rls`: the migration must be edited to your
  // installed tables and only makes sense once the backoffice GUC is wired on
  // both the per-tenant and the cross-tenant-sweep paths. Request with
  // `--with=rls-backoffice`.
  'rls-backoffice': ['enable_rls_backoffice_isolation'],
  // Per-tenant maintenance mode adds a `maintenance` column to the host's
  // central `tenants` table. It alters host-owned schema rather than creating a
  // backoffice satellite table, so it is opt-in (never auto-published) and
  // requested explicitly with `--with=maintenance`.
  'maintenance': ['add_maintenance_to_tenants_table'],
  // WRM-03's BACKFILL, for a host whose audit table predates the chain. It is opt-in and NEVER in
  // the default plan, because `create_tenant_audit_logs_table` carries the five chain columns and
  // the unique constraint as of 2026-12-03: a host installing today is chained by step 1 of the
  // plan and this migration would be a no-op it had to read to find that out. What it is for is the
  // host that took the earlier stub, whose table holds rows that cannot be chained
  // retroactively, which is section 8's decision 3. Request it with `--with=audit-chain`.
  'audit-chain': ['chain_tenant_audit_logs'],
}

export const ALL_FEATURES = Object.keys(SATELLITE_BUNDLES)
export const KNOWN_FEATURES = [...ALL_FEATURES, ...Object.keys(OPT_IN_BUNDLES)]

/**
 * Legacy short names for the official satellites whose migrations moved out of
 * core into their own package. Used ONLY to print a helpful "install it first"
 * message when the user passes `--with=billing` (or `sso`) but the package is
 * not installed (so discovery found nothing). When the package IS installed,
 * its manifest `aliases` resolve the short name through discovery instead.
 */
export const OFFICIAL_SATELLITE_ALIASES: Record<string, string> = {
  billing: '@adonisjs-lasagna/billing',
  sso: '@adonisjs-lasagna/sso',
}

export function parseWithFlag(raw: unknown): string[] | null {
  if (raw === undefined || raw === null) return null
  if (Array.isArray(raw)) {
    return raw
      .flatMap((v) => String(v).split(','))
      .map((s) => s.trim())
      .filter(Boolean)
  }
  if (typeof raw === 'string') {
    return raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  }
  return null
}

/**
 * Split a requested feature list into the ones we know how to publish as core
 * bundles and the ones we don't. The caller routes `unknown` through external
 * satellite discovery / legacy-alias handling, then warns on anything left.
 */
export function filterUnknown(features: string[]): { known: string[]; unknown: string[] } {
  const known: string[] = []
  const unknown: string[] = []
  for (const f of features) {
    if (KNOWN_FEATURES.includes(f)) known.push(f)
    else unknown.push(f)
  }
  return { known, unknown }
}

/**
 * Flatten the selected core features into the ordered list of migration stub
 * names to publish. Order follows the selection, then each feature's bundle
 * order. Unknown features (no bundle) are skipped. Deduped by first appearance.
 */
export function resolveMigrationStubs(selected: string[]): string[] {
  const stubs: string[] = []
  const seen = new Set<string>()
  for (const feature of selected) {
    const bundle = SATELLITE_BUNDLES[feature] ?? OPT_IN_BUNDLES[feature]
    if (!bundle) continue
    for (const stub of bundle) {
      if (seen.has(stub)) continue
      seen.add(stub)
      stubs.push(stub)
    }
  }
  return stubs
}

/** The outcome of gating a satellite selection on the Satellite ABI version. */
export interface ApiCompatPartition {
  /** Satellites cleared to wire, in the same (dependency-first) order received. */
  accepted: DiscoveredSatellite[]
  /** Satellites refused, each with the operator-facing reason to log as an error. */
  refused: { packageName: string; reason: string }[]
  /** Advisory messages for accepted satellites built against an older/undeclared ABI. */
  warnings: string[]
}

/**
 * Partition a dependency-ordered satellite list by Satellite ABI compatibility,
 * BEFORE any of their code is wired into the host. A satellite that needs a
 * NEWER ABI than this core provides is refused; a satellite that depends on a
 * refused one is refused too (the input is dependency-first, so the dependency
 * has always been seen by the time its dependent is processed, which also
 * catches transitive chains). An OLDER or undeclared ABI is accepted with a
 * warning.
 *
 * Pure: no logger, no command, no fs. `configure()` applies the side effects
 * (logging each reason as an error, the warnings as warnings, and flipping the
 * exit code), and tests assert the decision directly. See
 * {@link checkSatelliteApiCompat} for the per-satellite comparison.
 */
export function partitionSatellitesByApiCompat(
  ordered: DiscoveredSatellite[],
  satIndex: Map<string, DiscoveredSatellite>,
  coreApiVersion: number = SATELLITE_API_VERSION
): ApiCompatPartition {
  const accepted: DiscoveredSatellite[] = []
  const refused: { packageName: string; reason: string }[] = []
  const refusedNames = new Set<string>()
  const warnings: string[] = []

  for (const sat of ordered) {
    const compat = checkSatelliteApiCompat(sat.manifest, sat.packageName, coreApiVersion)
    if (compat.level === 'fail') {
      refused.push({ packageName: sat.packageName, reason: compat.message })
      refusedNames.add(sat.packageName)
      continue
    }
    // A dependency was refused above. Resolve the declared name via the index,
    // since `dependsOn` may use an alias rather than the full package name.
    const brokenDep = (sat.manifest.dependsOn ?? [])
      .map((d) => satIndex.get(d.pkg)?.packageName ?? d.pkg)
      .find((pkg) => refusedNames.has(pkg))
    if (brokenDep) {
      refused.push({
        packageName: sat.packageName,
        reason: `${sat.packageName} depends on "${brokenDep}", which was refused above — skipping it too`,
      })
      refusedNames.add(sat.packageName)
      continue
    }
    if (compat.level === 'warn') warnings.push(compat.message)
    accepted.push(sat)
  }

  return { accepted, refused, warnings }
}

/**
 * Fail-closed install consent: a satellite that declares permissions is only
 * published if the operator grants them. `--accept-permissions` (or
 * `LASAGNA_ACCEPT_PERMISSIONS=1`) grants non-interactively for CI; otherwise, on a
 * TTY, the operator is shown the concrete capabilities and prompted. A
 * non-interactive run WITHOUT the flag is a refusal, so a piped install can never
 * silently accept a plugin's sensitive capabilities.
 */
export async function permissionsGranted(
  command: Configure,
  satellite: DiscoveredSatellite,
  permissions: readonly string[],
  flags: Record<string, unknown>
): Promise<boolean> {
  if (flags['accept-permissions'] === true || process.env.LASAGNA_ACCEPT_PERMISSIONS === '1') {
    return true
  }
  if (!process.stdout.isTTY) return false
  command.logger.warning(`${satellite.manifest.name} requests these permissions:`)
  for (const line of describePluginPermissions(permissions)) command.logger.log(`  - ${line}`)
  return command.prompt.confirm(`Grant ${satellite.manifest.name} the permissions above?`, {
    default: false,
  })
}

/**
 * Fail-closed native-addon acknowledgement: a satellite that ships native
 * (`.node`) addons cannot be sandboxed by the worker Permission Model (a native
 * addon evades `--permission` entirely), so it must be installed as fully-trusted
 * with an explicit `--allow-native` (or `LASAGNA_ALLOW_NATIVE_ADDONS=1`), or on a
 * TTY an explicit confirmation. A non-interactive install without the flag
 * refuses, so a scripted install can't silently pull in an un-sandboxable plugin.
 */
export async function nativeAddonsAcknowledged(
  command: Configure,
  satellite: DiscoveredSatellite,
  flags: Record<string, unknown>
): Promise<boolean> {
  if (flags['allow-native'] === true || process.env.LASAGNA_ALLOW_NATIVE_ADDONS === '1') {
    return true
  }
  if (!process.stdout.isTTY) return false
  command.logger.warning(
    `${satellite.manifest.name} ships native addons, so it CANNOT be sandboxed by the ` +
      `worker Permission Model — it runs fully trusted. Its containment then rests on the ` +
      `read-only DB role and the container network policy.`
  )
  return command.prompt.confirm(`Install ${satellite.manifest.name} as fully trusted?`, {
    default: false,
  })
}
