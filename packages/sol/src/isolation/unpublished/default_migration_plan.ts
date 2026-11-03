import type { MigrationId } from '../../types/migration_id.js'
import type { MultitenancyConfig } from '../../types/config.js'
import { ISOLATION_PLANES } from '../../types/isolation_kind.js'
import { PLANE_ROW_SCOPE } from '../plane_row_scope.js'
import { BUILT_IN_ISOLATION_DRIVERS } from './built_in_drivers.js'

/**
 * ISO-09's default install, derived: which migrations sol's configure step puts into a host's plan
 * without being asked.
 *
 * `06-isolation.md`'s ISO-09, as the audit of 2026-09-14's finding 1 inverted it, is that the shared
 * plane's engine backstop stops being opt-in. The frozen monorepo kept it behind
 * `--with=rls-backoffice` in `OPT_IN_BUNDLES`, with `postPublishRls` firing only for a host that had
 * selected `rls`, all three **Observed** at `configure.ts:114` and `:612`. The consequence the audit
 * named is that a satellite's first backoffice migration is written either against a backstop it can
 * assume or against one it must not, and the second assumption is permanent once written.
 *
 * IT IS DERIVED FROM THE DRIVERS' `protection` AND NEVER FROM A DRIVER NAME, which is ISO-06's rule
 * reaching configure time. The name enters only as the key that selects a factory, which ISO-06
 * permits in those words; what decides is each driver's own answer for each plane. So a fourth
 * built-in PostgreSQL driver that walls a plane with a row predicate puts that plane's migration into
 * the plan by saying so, and nobody edits a list here.
 *
 * THE TEST IS UNANIMITY AMONG THE POSTGRESQL DRIVERS, and that is forced by something this tree does
 * that the invariant did not anticipate. ISO-09 says the tenant plane's migration "joins the plan for
 * `rowscope-pg` alone, selected at configure time as the driver is today". In THIS tree the driver is
 * not selected at configure time at all: `configure.ts` publishes `config/multitenancy.stub` and the
 * host edits `isolation.driver` afterwards, so configure has no answer to ask. A prompt would be a
 * second place the driver is chosen, and guessing would publish the tenant plane's backstop to every
 * `schema-pg` host, where its policy reads a setting nothing sets. So the plan carries the planes
 * EVERY built-in PostgreSQL driver walls with a row predicate, which is the shared plane and is
 * exactly the plane finding 1 is about, and the tenant plane's migration stays selected the way it is
 * today, by `--with=rls` on a host that chose `rowscope-pg`. That is narrower than ISO-09's sentence
 * and it is the half that is derivable without inventing a second place to choose a driver.
 *
 * THE LEDGER AND THE PLANE FUNCTIONS TRAVEL WITH IT, because ISO-13 requires them on every PostgreSQL
 * host whatever it decided about the shared plane's backstop: its policies name the plane's check
 * functions, and those functions read SCP-05's ledger. A host that declined the backstop still has
 * both, so a satellite's policy can name them on a declined host as on a default one. Until this
 * change `create_platform_session_ledger` was published by no bundle, which `migration_id.ts` records
 * and which `plane_row_scope.spec.ts` asserts one-directionally for that reason.
 */

/**
 * What the factories are built with, and every field of it is UNREAD by the only member this
 * derivation touches.
 *
 * The built-in factories take a configuration because the drivers they build need connection names
 * to ROUTE with. `protection` is a declared record on each driver and reads none of them, which is
 * what makes this sentinel honest rather than a guess: a value here cannot change the answer.
 *
 * THE VALUES ARE DELIBERATELY NOT NAMES. A first version wrote the stub's own defaults, which put the
 * literal `'backoffice'` into a schema field in production source: ISO-10's scan admits that exact
 * spelling, because supplying the configuration field IS what a config file does and the pattern's
 * word boundary cannot separate `backofficeSchemaName` from `schemaName`, which is the residual its
 * own campaign measured at M6. So the scan would have stayed green over a hardcoded schema name in
 * sol's own configure step. Written as a sentence instead, there is nothing for a reader or a scan to
 * mistake for a name, and a driver that ever started reading one of these would fail loudly rather
 * than routing somewhere plausible.
 */
const UNREAD_BY_PROTECTION = {
  centralConnectionName: '(unread: protection is a declared record)',
  centralSchemaName: '(unread: protection is a declared record)',
  backofficeConnectionName: '(unread: protection is a declared record)',
  backofficeSchemaName: '(unread: protection is a declared record)',
} as unknown as MultitenancyConfig

/** The migrations a fresh PostgreSQL host gets with no `--with` asked for, in publication order. */
export function deriveDefaultMigrationPlan(): readonly MigrationId[] {
  const planes = postgresRowScopePlanes(UNREAD_BY_PROTECTION)
  const out: MigrationId[] = []

  for (const plane of planes) {
    const entry = PLANE_ROW_SCOPE[plane]
    if (!entry.rowScope) continue
    out.push(entry.installedBy)
  }

  // ISO-13's two, after the plane's own so a reader of the host's migrations directory meets them in
  // the order they depend on each other: the ledger's relations exist before the functions that read
  // them, and both before any satellite's relation carries a policy that calls one.
  if (planes.length > 0) {
    out.push('create_platform_session_ledger')
    out.push('create_platform_plane_functions')
  }

  return out
}

/**
 * The planes that EVERY built-in PostgreSQL driver walls with a row predicate.
 *
 * Unanimity and not existence, which is the whole content of this function. A plane one PostgreSQL
 * driver row-scopes and another does not is a plane whose backstop depends on a choice the host has
 * not made yet, and publishing its migration anyway would create a policy reading a setting that
 * driver never sets: on a `schema-pg` host the tenant plane's policy would return zero rows for every
 * tenant-plane read, fail-closed and silent, which is the failure mode this whole document exists to
 * end. So a plane joins the plan only when the answer cannot depend on the pending choice.
 *
 * `sqlite-memory` IS EXCLUDED BY ITS OWN DECLARATION AND NOT BY ITS NAME. It answers `none` for every
 * plane, so it contributes no plane to the intersection and would empty it if it were counted; the
 * filter is "declares a row-scope plane at all", which is the driver saying it has an engine, and it
 * is the same question ISO-06's choke asks through `catalog`.
 */
function postgresRowScopePlanes(
  config: MultitenancyConfig
): readonly (typeof ISOLATION_PLANES)[number][] {
  const perDriver: Array<Set<string>> = []
  for (const factory of Object.values(BUILT_IN_ISOLATION_DRIVERS)) {
    const protection = factory(config).protection
    const rowScope = new Set(
      ISOLATION_PLANES.filter((plane) => protection[plane].backstop === 'row-scope')
    )
    if (rowScope.size === 0) continue
    perDriver.push(rowScope)
  }
  if (perDriver.length === 0) return []
  return ISOLATION_PLANES.filter((plane) => perDriver.every((set) => set.has(plane)))
}
