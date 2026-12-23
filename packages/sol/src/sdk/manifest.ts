import { parsePluginPermissions, serializePluginPermissions } from '../plugin/plugin_permissions.js'

/**
 * The declarative manifest a packaged satellite publishes under the
 * `"lasagnaSatellite"` key of its `package.json`. It is read at configure time
 * as plain JSON. The satellite package is NEVER imported or executed during
 * discovery, so reading a manifest is side-effect-free and safe even for a
 * package whose runtime requires a booted AdonisJS app.
 *
 * Only `name` is required. Everything else is optional and degrades gracefully:
 * a satellite with no `migrations` is a config-only feature; one with no
 * `provider` ships no AdonisJS provider (e.g. a service resolved on demand).
 */
export interface SatelliteManifest {
  /** Display + interactive label. Kebab-case by convention (e.g. `feature-flags`). */
  name: string

  /**
   * The Satellite ABI version this package was built against (a positive
   * integer; see `SATELLITE_API_VERSION`). `configure` refuses to wire a
   * satellite that needs a newer ABI than the installed core provides, and
   * warns on an older or undeclared one. Optional for backward compatibility:
   * a satellite that omits it is treated as "unverified" (warn, not fail).
   */
  satelliteApi?: number

  /**
   * The Plugin API (facade) contract version this package's provider was built
   * against (a positive integer; see `PLUGIN_API_CONTRACT_VERSION`). INDEPENDENT of
   * `satelliteApi`: a `definePlugin()` provider declares it via
   * `definePlugin({ pluginApiVersion })`, and this manifest field MIRRORS that code
   * literal so a reader (and the `check-abi-boot-assertion` guard) can verify the two
   * agree. Previously referenced by JSDoc but never modeled here. Declaring it makes
   * the mirror real instead of phantom. Omitted by a raw (non-facade) provider.
   */
  pluginApiVersion?: number

  /**
   * The satellite's per-package merged-coverage floors, enforced by the merged
   * coverage gate (`check-publish-coverage` / the per-satellite CI job). An object of
   * percentage numbers; any subset of `lines` / `functions` / `branches` /
   * `statements`. Modeled here so a reader/guard can inspect it as part of the typed
   * manifest rather than only as raw `package.json` JSON.
   */
  minMergedCoverage?: SatelliteCoverageFloors

  /**
   * Legacy / short names accepted by `configure --with=<alias>` in addition to
   * the full package name. Lets `--with=billing` keep resolving to
   * `@adonisjs-lasagna/billing` after the migrations move out of core.
   */
  aliases?: string[]

  /**
   * Directory of `.stub` migration files, relative to the package root. The
   * stubs use the same `{{{ exports({ to: app.migrationsPath(...) }) }}}` header
   * core's own stubs use, so they publish through `codemods.makeUsingStub`.
   * Must be a relative path inside the package (absolute paths and `..`
   * segments are rejected by `readSatelliteManifest`).
   */
  migrations?: string

  /**
   * Directory of PER-TENANT migration files, relative to the package root.
   * Unlike `migrations` (central/backoffice `.stub`s published into the
   * host and run once via `migration:run`), these are RUNNABLE migration files
   * that ship inside the package (e.g. `build/tenant_migrations`) and are
   * discovered at `tenant:migrate` time and folded into the run via
   * `MigrateOptions.extraMigrationPaths`, so they execute per tenant into the
   * placement the active isolation driver reports, straight from `node_modules`
   * with no host copy step. Same relative-path validation as `migrations`. A
   * satellite that stores per-tenant rows (e.g. embeddings) ships them here,
   * never as a shared `backoffice` table.
   */
  perTenantMigrations?: string

  /**
   * Ledger names an app inlined a per-tenant migration of THIS satellite under,
   * before the fold via `perTenantMigrations` existed. Each entry maps a legacy
   * `from` (the opaque migration name recorded in a tenant's `adonis_schema.name`
   * when the app shipped its own byte-for-byte copy) to `migration` (the basename,
   * no extension, of the satellite's own file inside its `perTenantMigrations`
   * dir). The doctor's `migration_drift` check reads these to recognise a relocated
   * migration — the object already exists, so it must NOT re-run the DDL — and
   * `--reconcile-ledger` uses it to rewrite the ledger row `from → to` with zero DDL.
   *
   * A satellite may only alias INTO its OWN `perTenantMigrations` dir (`to`
   * ownership is enforced when the fleet map is built); `from` is opaque and never
   * touches the filesystem, so its safety comes entirely from the reconcile gates
   * (physical existence + structural match + data-fingerprint equality), which bound
   * a mis-declared `from` to at worst a no-op refusal. Validated with the same
   * drop-invalid-entries posture as the rest of the manifest.
   */
  migrationAliases?: SatelliteMigrationAlias[]

  /**
   * Core satellite bundles this satellite needs published first (e.g. billing
   * needs `quotas` for `tenant_plans`). Auto-resolved on the core-orchestrated
   * `--with=` path; printed as a prerequisite by the package's own configure hook.
   */
  requires?: string[]

  /**
   * Other satellite PACKAGES this one depends on (e.g. a CRM that needs
   * `@adonisjs-lasagna/notifications`). Unlike `requires` (core feature
   * bundles), these are npm packages. `configure` pulls each dependency into the
   * selection, orders it BEFORE this satellite (so its provider boots first), and
   * fails on a missing dependency or a dependency cycle. The optional semver
   * `range` is checked best-effort against the installed version. Accepts a bare
   * package-name string as shorthand for `{ pkg }`.
   */
  dependsOn?: SatelliteDependency[]

  /** Subpath of the satellite's AdonisJS provider, added to `adonisrc.ts`. */
  provider?: string

  /** Subpath of the satellite's ace commands loader, added to `adonisrc.ts`. */
  commands?: string

  /** Required environment variables, printed as an install reminder. */
  env?: string[]

  /** Install commands (peer packages etc.), printed as an install reminder. */
  install?: string[]

  /** A config block the host pastes into `config/multitenancy.ts` (never patched). */
  configSnippet?: string

  /** Docs URL printed alongside the install reminder. */
  docs?: string

  /**
   * Sensitive capabilities this satellite requests, in canonical wire form
   * (`scheduler` · `data_change:users,orders` · `network:external` · `db:write`).
   * `configure` shows these to the operator for explicit consent before wiring
   * the satellite. Must match the `definePlugin({ permissions })` the
   * provider declares. The `check-plugin-permissions` guard fails on drift.
   */
  permissions?: string[]

  /**
   * Set by `configure`'s package-lock scan (or declared by the author) when the
   * satellite pulls in native (`.node`) addons. A native addon evades the worker
   * Permission Model, so such a satellite is treated as fully-trusted and must be
   * installed with an explicit acknowledgement.
   */
  nativeAddons?: boolean
}

/** Per-package merged-coverage floors (percentages), any subset of the four metrics. */
export interface SatelliteCoverageFloors {
  lines?: number
  functions?: number
  branches?: number
  statements?: number
}

/** A declared dependency on another satellite package. */
export interface SatelliteDependency {
  /** The npm package name of the satellite this one depends on. */
  pkg: string
  /** Optional semver range, checked best-effort against the installed version. */
  range?: string
}

/**
 * One declared migration relocation: the legacy ledger name `from` an app inlined a
 * satellite migration under, and the `migration` basename (no extension) of the
 * satellite's own file inside its `perTenantMigrations` dir that supersedes it.
 */
export interface SatelliteMigrationAlias {
  /** The opaque legacy ledger name recorded in a tenant's `adonis_schema.name`. */
  from: string
  /** Basename (no extension, no path separators) inside `perTenantMigrations`. */
  migration: string
}

/** A satellite discovered in the host app's dependency tree. */
export interface DiscoveredSatellite {
  /** The npm package name (the key in the host's dependencies). */
  packageName: string
  /** Absolute path to the package root (the dir containing its package.json). */
  root: string
  /** The installed package version (from its package.json), if readable. */
  version?: string | undefined
  /** The parsed, validated manifest. */
  manifest: SatelliteManifest
}

/**
 * A JSON object, narrowed so that reading a field off it is typed rather than cast.
 *
 * WHY THIS EXISTS AND WHY IT IS ONE FUNCTION. Everything below parses a third party's
 * `package.json`, so every field starts as `unknown` and has to be narrowed before it is read.
 * This module did that three ways: twice with `(entry as any).pkg`, which turns off checking for
 * the whole expression and was eight of the thirty sites the ABI rigor rules flagged, and three
 * times with the inline `!value || typeof value !== 'object' || Array.isArray(value)` followed by
 * a cast to this exact type. The cast was sound and the `any` was not, and keeping both spellings
 * is how one of them drifts. A predicate narrows `any` as well as `unknown`, so the
 * `Array.isArray` on the arrays below, which TypeScript narrows to `any[]`, stops leaking an
 * implicit `any` per entry too.
 */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * Parse `dependsOn`: an array whose entries are either a bare package-name
 * string (`"@me/dep"`) or an object `{ pkg, range? }`. Invalid entries are
 * dropped with a warning; an empty/invalid result yields `undefined`.
 */
function parseDependsOn(
  value: unknown,
  pkgName: string,
  onWarn: (m: string) => void
): SatelliteDependency[] | undefined {
  if (value === undefined) return undefined
  if (!Array.isArray(value)) {
    onWarn(`[lasagna] ${pkgName}: "lasagnaSatellite.dependsOn" must be an array — dropping it`)
    return undefined
  }
  const out: SatelliteDependency[] = []
  for (const entry of value as unknown[]) {
    if (typeof entry === 'string' && entry.length > 0) {
      out.push({ pkg: entry })
    } else if (isRecord(entry) && typeof entry.pkg === 'string' && entry.pkg.length > 0) {
      const dep: SatelliteDependency = { pkg: entry.pkg }
      if (typeof entry.range === 'string' && entry.range.length > 0) {
        dep.range = entry.range
      }
      out.push(dep)
    } else {
      onWarn(
        `[lasagna] ${pkgName}: a "lasagnaSatellite.dependsOn" entry must be a package name ` +
          `string or { pkg, range? } — dropping ${JSON.stringify(entry)}`
      )
    }
  }
  return out.length > 0 ? out : undefined
}

/**
 * Parse `migrationAliases`: an array of `{ from, migration }` objects. `from` is an
 * opaque non-empty ledger name (may contain path separators — it mirrors a full
 * migration name). `migration` must be a bare basename inside the satellite's own
 * `perTenantMigrations` dir: non-empty, no path separators, no `..` segment (it is
 * joined onto the satellite dir when the fleet map resolves `to`, so it must not
 * escape). Both are NFC-normalized so a decomposed ledger name still matches. Invalid
 * entries are dropped with a warning; an empty/invalid result yields `undefined`.
 */
function parseMigrationAliases(
  value: unknown,
  pkgName: string,
  onWarn: (m: string) => void
): SatelliteMigrationAlias[] | undefined {
  if (value === undefined) return undefined
  if (!Array.isArray(value)) {
    onWarn(
      `[lasagna] ${pkgName}: "lasagnaSatellite.migrationAliases" must be an array — dropping it`
    )
    return undefined
  }
  const out: SatelliteMigrationAlias[] = []
  for (const entry of value as unknown[]) {
    const from = isRecord(entry) ? entry.from : undefined
    const migration = isRecord(entry) ? entry.migration : undefined
    const okFrom = typeof from === 'string' && from.length > 0
    const okMigration =
      typeof migration === 'string' &&
      migration.length > 0 &&
      !/[\\/]/.test(migration) &&
      !migration.split(/[\\/]/).includes('..')
    if (!okFrom || !okMigration) {
      onWarn(
        `[lasagna] ${pkgName}: a "lasagnaSatellite.migrationAliases" entry must be ` +
          `{ from: <ledger name>, migration: <basename in perTenantMigrations> } — dropping ` +
          `${JSON.stringify(entry)}`
      )
      continue
    }
    out.push({ from: from.normalize('NFC'), migration: migration.normalize('NFC') })
  }
  return out.length > 0 ? out : undefined
}

/**
 * Parse `minMergedCoverage`: an object whose known keys (`lines`, `functions`,
 * `branches`, `statements`) are percentage numbers in [0, 100]. Unknown keys and
 * non-numeric values are ignored; an object with no usable key yields `undefined`.
 */
function parseCoverageFloors(value: unknown): SatelliteCoverageFloors | undefined {
  if (!isRecord(value)) return undefined
  const obj = value
  const out: SatelliteCoverageFloors = {}
  for (const key of ['lines', 'functions', 'branches', 'statements'] as const) {
    const v = obj[key]
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100) out[key] = v
  }
  return Object.keys(out).length > 0 ? out : undefined
}

function cleanStringArray(value: unknown): string[] | undefined {
  if (value === undefined) return undefined
  if (!Array.isArray(value)) return undefined
  const out = value.filter((v): v is string => typeof v === 'string' && v.length > 0)
  return out.length > 0 ? out : undefined
}

/**
 * A relative path is "safe" when it does not escape the package root: not
 * absolute, no `..` segment, no leading drive letter / UNC, no URL scheme. Rejecting
 * these stops a crafted manifest from making `configure` read or copy files from
 * outside the satellite package.
 *
 * IT IS JUDGED AS A URL AS WELL AS A PATH, because `provider` and `commands` are handed to
 * `import()` and that reads them with the WHATWG URL parser. **Observed** on Node 24.15.0, each of
 * these was admitted here and imported a file outside the package: `file:///...`, `data:...`, a scheme
 * with a tab inside it or a space in front, and a parent segment spelled `%2e%2e`, `.%2E` or with a tab
 * between its dots, since the parser trims the ends, drops tabs and newlines and decodes an escaped
 * dot. So a control character is refused outright, a dot is read decoded, and what counts as a scheme
 * is the parser's own answer. An encoded slash needs no rule, because node refuses that one.
 *
 * WHAT IT DOES NOT SAY is whose package a bare specifier names. `other-package/provider` is relative
 * to nothing and passes, and it reaches only a package the host has already installed.
 */
export function isSafeRelativePath(p: string): boolean {
  if (typeof p !== 'string' || p.length === 0) return false
  if (/\p{Cc}/u.test(p)) return false
  if (p.startsWith('/') || p.startsWith('\\')) return false
  // A drive letter and a URL scheme are the same prefix to the parser, and `http:` with no host is
  // one it refuses to parse, so the spelling is tested beside its answer.
  if (/^[a-z][a-z0-9+.-]*:/i.test(p) || URL.canParse(p)) return false
  const segments = p.replace(/%2e/gi, '.').split(/[\\/]/)
  return !segments.includes('..')
}

/**
 * Parse + validate the `lasagnaSatellite` key of a parsed `package.json`.
 * Returns `null` when the key is absent or has no usable `name`. Invalid
 * optional fields are dropped (with a warning via `onWarn`) rather than failing
 * the whole manifest. Pure: no fs, no logger import (so it is safe to call from
 * unit tests and from the configure hook alike: pass `command.logger.warning`
 * as `onWarn` there).
 *
 * ## THE DROP POLICY HAS TWO EXCEPTIONS AND THEY ARE THE TWO INSTALL CONSENT GATES
 *
 * Dropping an unreadable field is right for `docs`, for `aliases`, for `minMergedCoverage`: the
 * install proceeds without a convenience and the warning says so. It is the wrong posture, in the
 * dangerous direction, for the two fields `configure.ts` reads to decide whether to ASK THE OPERATOR
 * for consent. `permissions` and `nativeAddons` are gated in `configure.ts`'s external loop as
 * `if (permissions && permissions.length > 0)` and `if (sat.manifest.nativeAddons && ...)`, so a
 * field that arrives malformed and is dropped leaves the gate reading `undefined`, the gate does not
 * fire, and the satellite is installed with nobody having consented to anything. Measured on the
 * shipped body: `"permissions": "data_change:tenants"`, a single permission written without the
 * array around it, which is the most natural mistake available in that file, installed a satellite
 * with NO permission prompt and exit 0; and `"nativeAddons": "true"` installed one as fully trusted
 * that cannot be sandboxed.
 *
 * So for those two the manifest is REFUSED rather than trimmed, which makes the satellite
 * undiscoverable and the install fail closed, and the warning names the field. A declaration a
 * consent gate reads is either understood or the package is not installed, and that includes a
 * permission ENTRY that was dropped while its siblings parsed: consenting to three of a package's
 * four permissions is the same fail-open one level down. An explicitly empty `permissions: []`
 * declares no permissions, parses to nothing, drops nothing and is honoured.
 *
 * THE LIMIT: nothing here can see a consent gate somebody adds in `configure.ts` over a THIRD field.
 * A new gate has to bring its own refusal to this function, by hand.
 */
export function readSatelliteManifest(
  pkgJson: unknown,
  onWarn: (message: string) => void = () => {}
): SatelliteManifest | null {
  if (!isRecord(pkgJson)) return null
  const raw = pkgJson.lasagnaSatellite
  if (!isRecord(raw)) return null

  const obj = raw
  const pkgName = typeof pkgJson.name === 'string' ? pkgJson.name : '<unknown package>'

  if (typeof obj.name !== 'string' || obj.name.length === 0) {
    onWarn(`[lasagna] ${pkgName}: "lasagnaSatellite.name" is required — ignoring the manifest`)
    return null
  }

  const manifest: SatelliteManifest = { name: obj.name }

  if (obj.migrations !== undefined) {
    if (typeof obj.migrations === 'string' && isSafeRelativePath(obj.migrations)) {
      manifest.migrations = obj.migrations
    } else {
      onWarn(
        `[lasagna] ${pkgName}: "lasagnaSatellite.migrations" must be a relative path inside ` +
          `the package — dropping it`
      )
    }
  }

  if (obj.perTenantMigrations !== undefined) {
    if (
      typeof obj.perTenantMigrations === 'string' &&
      isSafeRelativePath(obj.perTenantMigrations)
    ) {
      manifest.perTenantMigrations = obj.perTenantMigrations
    } else {
      onWarn(
        `[lasagna] ${pkgName}: "lasagnaSatellite.perTenantMigrations" must be a relative path ` +
          `inside the package — dropping it`
      )
    }
  }

  const aliases = cleanStringArray(obj.aliases)
  if (aliases) manifest.aliases = aliases
  const requires = cleanStringArray(obj.requires)
  if (requires) manifest.requires = requires
  const env = cleanStringArray(obj.env)
  if (env) manifest.env = env
  const install = cleanStringArray(obj.install)
  if (install) manifest.install = install

  const dependsOn = parseDependsOn(obj.dependsOn, pkgName, onWarn)
  if (dependsOn) manifest.dependsOn = dependsOn

  const migrationAliases = parseMigrationAliases(obj.migrationAliases, pkgName, onWarn)
  if (migrationAliases) manifest.migrationAliases = migrationAliases

  if (obj.satelliteApi !== undefined) {
    if (
      typeof obj.satelliteApi === 'number' &&
      Number.isInteger(obj.satelliteApi) &&
      obj.satelliteApi > 0
    ) {
      manifest.satelliteApi = obj.satelliteApi
    } else {
      onWarn(
        `[lasagna] ${pkgName}: "lasagnaSatellite.satelliteApi" must be a positive integer — ` +
          `dropping it`
      )
    }
  }

  if (obj.pluginApiVersion !== undefined) {
    if (
      typeof obj.pluginApiVersion === 'number' &&
      Number.isInteger(obj.pluginApiVersion) &&
      obj.pluginApiVersion > 0
    ) {
      manifest.pluginApiVersion = obj.pluginApiVersion
    } else {
      onWarn(
        `[lasagna] ${pkgName}: "lasagnaSatellite.pluginApiVersion" must be a positive integer — ` +
          `dropping it`
      )
    }
  }

  if (obj.minMergedCoverage !== undefined) {
    const floors = parseCoverageFloors(obj.minMergedCoverage)
    if (floors) {
      manifest.minMergedCoverage = floors
    } else {
      onWarn(
        `[lasagna] ${pkgName}: "lasagnaSatellite.minMergedCoverage" must be an object of ` +
          `percentage numbers (lines/functions/branches/statements) — dropping it`
      )
    }
  }

  // `provider` / `commands` are written verbatim into the host's `adonisrc.ts`
  // and imported (executed) on every boot. Validate them the same way as
  // `migrations`: a non-string is dropped silently, but a string that escapes
  // the package (absolute path or a `..` segment) is dropped with a warning so a
  // crafted manifest can't point the host's provider import outside the package.
  for (const key of ['provider', 'commands'] as const) {
    const val = obj[key]
    if (typeof val !== 'string') continue
    if (isSafeRelativePath(val)) {
      manifest[key] = val
    } else {
      onWarn(
        `[lasagna] ${pkgName}: "lasagnaSatellite.${key}" must be a safe module specifier ` +
          `(no absolute path, no ".." segment) — dropping it`
      )
    }
  }

  if (typeof obj.configSnippet === 'string') manifest.configSnippet = obj.configSnippet
  if (typeof obj.docs === 'string') manifest.docs = obj.docs

  // THE TWO CONSENT GATES, AND A REFUSAL IS THE ONLY SAFE READING OF A MALFORMED ONE. See this
  // function's docblock: a dropped field leaves `configure.ts`'s gate reading `undefined`, and that
  // gate not firing is an install nobody consented to.
  if (obj.permissions !== undefined) {
    if (Array.isArray(obj.permissions)) {
      // A non-string entry is a dropped entry as surely as an unrecognized one, so it is counted
      // here rather than filtered away above it. `filter` used to discard those silently.
      let dropped = 0
      const wire = obj.permissions.filter((v): v is string => {
        if (typeof v === 'string') return true
        dropped++
        onWarn(
          `[lasagna] ${pkgName}: "lasagnaSatellite.permissions" entry ${JSON.stringify(v)} is not ` +
            `a string, and a permission the install cannot read is one the operator cannot be ` +
            `asked about: refusing the manifest`
        )
        return false
      })
      const parsed = parsePluginPermissions(wire, (entry) => {
        dropped++
        onWarn(
          `[lasagna] ${pkgName}: "lasagnaSatellite.permissions" entry ${JSON.stringify(entry)} ` +
            `is not a recognized permission, and consenting to the rest would be consenting to ` +
            `less than the package declares: refusing the manifest`
        )
      })
      if (dropped > 0) return null
      // Store the CANONICAL wire form so a satellite that declares an equivalent
      // but non-canonical string still matches the guard's spec-side comparison.
      if (parsed.length > 0) manifest.permissions = serializePluginPermissions(parsed)
    } else {
      onWarn(
        `[lasagna] ${pkgName}: "lasagnaSatellite.permissions" must be an array, and a permission ` +
          `list the install cannot read would leave the consent prompt unasked: refusing the ` +
          `manifest. A single permission still needs the brackets around it`
      )
      return null
    }
  }

  if (obj.nativeAddons !== undefined) {
    if (typeof obj.nativeAddons === 'boolean') {
      manifest.nativeAddons = obj.nativeAddons
    } else {
      onWarn(
        `[lasagna] ${pkgName}: "lasagnaSatellite.nativeAddons" must be a boolean, and a package ` +
          `whose native-addon declaration the install cannot read would be installed as fully ` +
          `trusted without anyone acknowledging it: refusing the manifest`
      )
      return null
    }
  }

  // Drop the explicit-undefined keys so the returned object is clean.
  for (const k of ['aliases', 'requires', 'env', 'install'] as const) {
    if (manifest[k] === undefined) delete manifest[k]
  }

  return manifest
}
