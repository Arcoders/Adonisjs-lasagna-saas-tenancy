import type Configure from '@adonisjs/core/commands/configure'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { access } from 'node:fs/promises'
import {
  filterAlreadyPublished,
  finalizeNewMigrations,
  listExistingMigrations,
  migrationSlug,
  snapshotMigrationDir,
  discoverSatellites,
  indexSatellites,
  publishSatellite,
  registerSatelliteInRcFile,
  printSatelliteManifest,
} from './sdk/configure_kit.js'
import { SATELLITE_API_VERSION } from './sdk/api_version.js'
import { deriveDefaultMigrationPlan } from './isolation/unpublished/default_migration_plan.js'
import { resolveSatelliteDependencies } from './sdk/unpublished/dependencies.js'
import type { DiscoveredSatellite } from './sdk/manifest.js'
import {
  ALL_FEATURES,
  CORE_SCAFFOLD,
  ENV_VALIDATIONS,
  KNOWN_FEATURES,
  OFFICIAL_SATELLITE_ALIASES,
  OPT_IN_BUNDLES,
  SATELLITE_BUNDLES,
  filterUnknown,
  nativeAddonsAcknowledged,
  parseWithFlag,
  partitionSatellitesByApiCompat,
  permissionsGranted,
  resolveMigrationStubs,
} from './boot/configure_support.js'

// `build/src/configure.js` sits two directories below the package root, where `stubs/` is. The frozen
// module sat one below it, at `build/configure.js`, and climbing one here lands on `build/stubs`.
const stubsRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'stubs')

export default async function configure(command: Configure) {
  const flags = (command as any).parsed?.flags ?? {}
  const hostRoot: string = command.app.makePath()
  const warn = (m: string) => command.logger.warning(m)

  // `--list-satellites`: discover + print, publish nothing.
  if (flags['list-satellites']) {
    const satellites = await discoverSatellites(hostRoot, warn)
    printSatelliteList(command, satellites)
    return
  }

  const codemods = await command.createCodemods()

  // Register the core provider and commands in adonisrc.ts. `tenancy_provider`
  // (published below) binds TENANT_REPOSITORY and is registered first, so the
  // symbol is bound before the core provider boots.
  await codemods.updateRcFile((rcFile: any) => {
    rcFile.addProvider('#providers/tenancy_provider')
    rcFile.addProvider('@adonisjs-lasagna/sol/providers/sol_provider')
    rcFile.addCommand('@adonisjs-lasagna/sol/commands')
  })

  // Declare the env vars the config below reads, BEFORE publishing it: `env.get()`
  // is typed off start/env.ts, so an undeclared key is a compile error in the file
  // we are about to write. Best-effort: a host with a non-standard env.ts should
  // get a hint, not a failed install.
  try {
    await (codemods as any).defineEnvValidations({
      variables: ENV_VALIDATIONS,
      leadingComment: 'Multitenancy (@adonisjs-lasagna/sol)',
    })
  } catch (error) {
    command.logger.warning(
      `could not add env validations to start/env.ts (${error.message}). ` +
        `Declare these keys yourself or config/multitenancy.ts will not typecheck: ` +
        Object.keys(ENV_VALIDATIONS).join(', ')
    )
  }

  // Publish config file
  await codemods.makeUsingStub(stubsRoot, 'config/multitenancy.stub', {})

  // The three files a working install needs, each published only if absent so a
  // re-run never clobbers the host's edits: the tenant model, the repository the
  // package resolves through TENANT_REPOSITORY, and the provider that binds it.
  for (const scaffold of CORE_SCAFFOLD) {
    const target = command.app.makePath(scaffold.path)
    if (await fileExists(target)) {
      command.logger.info(`skipping ${scaffold.path} — already exists`)
      continue
    }
    await codemods.makeUsingStub(stubsRoot, scaffold.stub, {})
  }

  // The `tenants` table is not a feature. It is the table every command and
  // `request.tenant()` pivot on, so its migration is published unconditionally,
  // before the "no features selected" early return below.
  const migrationsDir = resolveMigrationsDir(command)
  const { toPublish: tenantsTable } = filterAlreadyPublished(
    ['create_tenants_table'],
    await listExistingMigrations(migrationsDir)
  )
  if (tenantsTable.length > 0) {
    await codemods.makeUsingStub(stubsRoot, 'migrations/create_tenants_table.stub', {})
    command.logger.info('published core migration: create_tenants_table')
  } else {
    command.logger.info('skipped already-published migration: create_tenants_table')
  }

  // ISO-09'S DEFAULT INSTALL. The shared plane's engine backstop, SCP-05's session ledger and
  // ISO-13's plane functions are published with no `--with` asked for, because the audit of
  // 2026-09-14's finding 1 is that a satellite's first backoffice migration is written either
  // against a backstop it can assume or against one it must not, and the second assumption is
  // permanent once written. The set is DERIVED from the built-in drivers' own `protection` and from
  // `PLANE_ROW_SCOPE`, never from a driver name compared here: see
  // `isolation/unpublished/default_migration_plan.ts` for why unanimity among the PostgreSQL drivers
  // is the test and for the one half of ISO-09's sentence this tree cannot derive, the tenant plane's
  // migration, which stays selected by `--with=rls` because configure does not know the driver.
  const defaultPlan = deriveDefaultMigrationPlan()
  const { toPublish: planToPublish } = filterAlreadyPublished(
    [...defaultPlan],
    await listExistingMigrations(migrationsDir)
  )
  // AND THE PLAN'S ORDER IS SEALED, WHICH IS THE ONE THING `migration:run` READS. The loop below
  // used to publish without the snapshot and the finalize that the `--with` batch two hundred lines
  // down has carried all along, so the default install, the one every host gets with no flag asked
  // for, emitted `${Date.now()}_<name>.ts` per stub and let Lucid break the ties alphabetically.
  // `deriveDefaultMigrationPlan` exists to put the shared plane's functions ahead of the policies
  // that name them and the two chain tables ahead of the policies applied to them, and none of that
  // survived into the filenames: 32 of 40 measured installations ran the plan in an order the plan
  // does not describe, and the window in which an append reaches a chain table whose policies have
  // not been created yet was hit in five of six samples. The order was derived, logged, and then
  // thrown away one line later, which is this repository's R4 with the audit floor on the other end
  // of it.
  //
  // The snapshot is taken HERE and not above the `tenants` migration on purpose, for the same
  // reason the `--with` batch states: `create_tenants_table` has a fixed zero prefix that
  // `--with=maintenance` ALTERs, so it must not be re-stamped, and a file already in `before` never
  // is. `base` clears every timestamp present, so this batch always lands after it.
  const beforePlan = await snapshotMigrationDir(migrationsDir)
  for (const name of defaultPlan) {
    if (planToPublish.includes(name)) {
      await codemods.makeUsingStub(stubsRoot, `migrations/${name}.stub`, {})
      command.logger.info(`published core migration: ${name}`)
    } else {
      command.logger.info(`skipped already-published migration: ${name}`)
    }
  }
  // The whole plan is the order, and not only the part this run published: a re-run that publishes
  // the tail of the plan leaves the head alone, whose stamps are already lower because `before`
  // bounded them. A name `order` carries that this batch did not emit is skipped.
  await finalizeNewMigrations(migrationsDir, beforePlan, [...defaultPlan])

  // Discover installed external satellites once (reads package.json only, never
  // imports a satellite).
  const satellites = await discoverSatellites(hostRoot, warn)
  const satIndex = indexSatellites(satellites)

  // Decide what to publish.
  //   1. Explicit --with=audit,@scope/pkg wins (core features + external satellites).
  //   2. Else if interactive (TTY): prompt the operator (core + installed externals),
  //      with NOTHING preselected: every satellite is experimental, so publishing
  //      one is an explicit opt-in, not a default.
  //   3. Else (CI / piped): publish NOTHING beyond the core config + tenant model
  //      (already emitted above). The core satellites are experimental and their
  //      migrations create backoffice tables; a bare run must not scaffold features
  //      the operator never asked for. Opt in with `--with=`; `--list-satellites`
  //      surfaces what is installed. External satellites are likewise opt-in.
  let selectedCore: string[] = []
  const selectedExternal: DiscoveredSatellite[] = []
  const externalSeen = new Set<string>()

  const flagValue = flags.with
  const fromFlag = parseWithFlag(flagValue)

  if (fromFlag) {
    const { known, unknown } = filterUnknown(fromFlag)
    selectedCore = known
    const stillUnknown: string[] = []
    for (const token of unknown) {
      const sat = satIndex.get(token)
      if (sat) {
        if (!externalSeen.has(sat.packageName)) {
          selectedExternal.push(sat)
          externalSeen.add(sat.packageName)
        }
      } else if (OFFICIAL_SATELLITE_ALIASES[token]) {
        const pkg = OFFICIAL_SATELLITE_ALIASES[token]
        command.logger.warning(
          `"${token}" now ships as ${pkg}. Install it (npm install ${pkg}) and re-run ` +
            `configure --with=${token}.`
        )
        // A FEATURE THE OPERATOR ASKED FOR THAT WAS NOT PUBLISHED IS A FAILED RUN. See the clause
        // below for the measurement; this arm is the same thing one step earlier, a name that used
        // to be a core feature and is now a package nobody installed.
        ;(command as any).exitCode = 1
      } else {
        stillUnknown.push(token)
      }
    }
    if (stillUnknown.length > 0) {
      const installed = satellites.map((s) => s.packageName)
      command.logger.warning(
        `unknown feature(s): ${stillUnknown.join(', ')}. Known core: ${KNOWN_FEATURES.join(', ')}.` +
          (installed.length ? ` Installed satellites: ${installed.join(', ')}.` : '')
      )
      // AND THE EXIT CODE SAYS SO, WHICH IT DID NOT. `node ace configure --with=audt` warned about
      // one unknown feature and exited 0, so a CI pipeline that runs the install and checks the exit
      // code was told the audit tables had been published when the typo meant nothing was. The two
      // refusals in the external loop below, the ungranted permission and the unsandboxable native
      // addon, both set this, and so does the dependency-graph refusal: a typo is the one way to ask
      // for something and be told nothing happened. The warning stays a warning rather than an
      // error, because the features that WERE recognized are still published and the run is a
      // partial success, which is exactly what a non-zero code beside published output means.
      ;(command as any).exitCode = 1
    }
  } else if (process.stdout.isTTY && (command as any).prompt?.multiple) {
    const externalChoices = satellites.map((s) => s.packageName)
    const picked = (await (command as any).prompt.multiple(
      'Select features to publish (space to toggle, enter to confirm)',
      [...ALL_FEATURES, ...externalChoices],
      { default: [] }
    )) as string[]
    for (const p of picked) {
      if (ALL_FEATURES.includes(p)) {
        selectedCore.push(p)
      } else {
        const sat = satIndex.get(p)
        if (sat && !externalSeen.has(sat.packageName)) {
          selectedExternal.push(sat)
          externalSeen.add(sat.packageName)
        }
      }
    }
  } else {
    // Bare, non-interactive run: publish only the core config + tenant model
    // (already emitted above). Experimental satellites are opt-in via `--with=`.
    selectedCore = []
  }

  // Tracks whether we refused some/all of the requested external satellites, so
  // the "nothing to publish" branch below doesn't report a clean no-op when we
  // actually rejected the operator's selection.
  let externalBatchFailed = false

  // Resolve inter-satellite dependencies (`dependsOn`): pull each dependency
  // into the selection, order dependencies before dependents, and refuse the
  // batch on a missing dependency or a cycle. Range mismatches are advisory.
  if (selectedExternal.length > 0) {
    const dep = resolveSatelliteDependencies(selectedExternal, satIndex)
    for (const rm of dep.rangeMismatches) {
      command.logger.warning(
        `${rm.from} wants ${rm.pkg}@"${rm.range}" but ${rm.actual} is installed`
      )
    }
    if (dep.missing.length > 0 || dep.cycle) {
      for (const m of dep.missing) {
        command.logger.error(
          `${m.from} depends on "${m.pkg}", which is not installed — run \`npm install ${m.pkg}\``
        )
      }
      if (dep.cycle) {
        command.logger.error(`satellite dependency cycle: ${dep.cycle.join(' -> ')} -> …`)
      }
      command.logger.error(
        'refusing to configure external satellites until the dependency graph is valid'
      )
      ;(command as any).exitCode = 1
      externalBatchFailed = true
      selectedExternal.length = 0
    } else {
      // Replace with the topologically-ordered closure (deps first).
      selectedExternal.length = 0
      selectedExternal.push(...dep.ordered)
    }
  }

  // Gate external satellites on the Satellite ABI version BEFORE wiring any of
  // their code into the host. A satellite that needs a newer ABI than this core
  // provides is refused (and `configure` exits non-zero); an older / undeclared
  // one warns but proceeds. Pure check. See `checkSatelliteApiCompat`.
  //
  // `selectedExternal` is in dependency-first order here, so when we refuse a
  // satellite we also refuse anything that depends on it: wiring a dependent
  // whose dependency was rejected would boot it against a missing dependency.
  if (selectedExternal.length > 0) {
    const { accepted, refused, warnings } = partitionSatellitesByApiCompat(
      selectedExternal,
      satIndex,
      SATELLITE_API_VERSION
    )
    for (const message of warnings) command.logger.warning(message)
    if (refused.length > 0) {
      for (const r of refused) command.logger.error(r.reason)
      externalBatchFailed = true
      ;(command as any).exitCode = 1
    }
    selectedExternal.length = 0
    selectedExternal.push(...accepted)
  }

  // External satellites can require core bundles (e.g. billing needs `quotas`
  // for tenant_plans). Auto-add them so the shared table is published first.
  for (const sat of selectedExternal) {
    for (const req of sat.manifest.requires ?? []) {
      if (KNOWN_FEATURES.includes(req)) {
        if (!selectedCore.includes(req)) selectedCore.push(req)
      } else {
        command.logger.warning(
          `${sat.packageName} requires unknown core feature "${req}" — skipping that prerequisite`
        )
      }
    }
  }

  if (selectedCore.length === 0 && selectedExternal.length === 0) {
    if (externalBatchFailed) {
      command.logger.error('no external satellites were configured (see the errors above)')
    } else {
      command.logger.info(
        'no features selected — only the core config, scaffold and tenants migration published'
      )
    }
    return
  }

  // Publish the selected core migration stubs, skipping any already present.
  if (selectedCore.length > 0) {
    const resolved = resolveMigrationStubs(selectedCore)
    const existing = await listExistingMigrations(migrationsDir)
    const { toPublish, skipped } = filterAlreadyPublished(resolved, existing)

    // Snapshotted AFTER the `tenants` migration above, whose fixed zero prefix is
    // load-bearing (`--with=maintenance` ALTERs that table) and must not be re-stamped.
    // `resolved` carries the bundle's dependency order (`tenant_webhooks` before the
    // `tenant_webhook_deliveries` whose foreign key points at it), and
    // `finalizeNewMigrations` seals that order into the timestamps, which is the only
    // thing `migration:run` reads.
    const before = await snapshotMigrationDir(migrationsDir)
    for (const name of toPublish) {
      await codemods.makeUsingStub(stubsRoot, `migrations/${name}.stub`, {})
    }
    await finalizeNewMigrations(migrationsDir, before, toPublish)

    if (skipped.length > 0) {
      command.logger.info(
        `skipped already-published migrations (re-run safe): ${skipped.join(', ')}`
      )
    }
    command.logger.info(`published core migrations: ${selectedCore.join(', ')}`)
  }

  // TWO SATELLITES WHOSE SLUGS COLLIDE ARE REFUSED HERE, BOTH OF THEM, BY NAME. `migrationSlug`
  // folds every run of non-alphanumerics to one `_`, so `@acme/data-sync` and `@acme/data_sync` and
  // `@acme/data.sync` all become `acme_data_sync`. The slug is what namespaces an emitted migration
  // as `<ts>_<slug>__<stub>.ts` and what `isStubPublished` matches on, so two colliding packages
  // that ship a stub with the same basename collide exactly the way namespacing was introduced to
  // stop: the second is read as already published, is reported as skipped, and its table is never
  // created. The install says nothing, because from the inside it looks like a re-run.
  //
  // IT IS A REFUSAL AND NOT A SLUG CHANGE, and that is the measured half. Making the slug injective,
  // by appending a digest of the package name, changes the filename every existing install already
  // carries, so the next `configure` would recognize none of them and republish every satellite
  // migration on every host in the world. The collision only matters when BOTH packages are selected
  // into one host, which is a question this loop can answer, so the cost of closing it here is zero
  // and the cost of closing it in the slug is every install that exists.
  const bySlug = new Map<string, string[]>()
  for (const sat of selectedExternal) {
    const slug = migrationSlug(sat.packageName)
    bySlug.set(slug, [...(bySlug.get(slug) ?? []), sat.packageName])
  }
  const collided = [...bySlug.entries()].filter(([, pkgs]) => pkgs.length > 1)
  if (collided.length > 0) {
    for (const [slug, pkgs] of collided) {
      command.logger.error(
        `${pkgs.join(' and ')} share the migration namespace "${slug}", so one of them would have ` +
          `its migrations silently skipped as already published. Refusing both: rename one package ` +
          `or ask for them in separate runs.`
      )
    }
    ;(command as any).exitCode = 1
    externalBatchFailed = true
    selectedExternal.length = 0
  }

  // Publish each external satellite's own migrations + register it in adonisrc.
  // `publishSatellite` reads the already-published set from `migrationsDir`
  // itself, so a satellite always sees the files an earlier one in this loop
  // just wrote (and namespaces its own).
  for (const sat of selectedExternal) {
    const permissions = sat.manifest.permissions
    if (permissions && permissions.length > 0) {
      if (!(await permissionsGranted(command, sat, permissions, flags))) {
        command.logger.warning(
          `skipping ${sat.packageName}: it requests permissions that were not granted. ` +
            `Re-run with --accept-permissions (or set LASAGNA_ACCEPT_PERMISSIONS=1 in CI) to accept.`
        )
        ;(command as any).exitCode = 1
        continue
      }
    }
    if (sat.manifest.nativeAddons && !(await nativeAddonsAcknowledged(command, sat, flags))) {
      command.logger.warning(
        `skipping ${sat.packageName}: it ships native addons and cannot be sandboxed. ` +
          `Re-run with --allow-native (or set LASAGNA_ALLOW_NATIVE_ADDONS=1 in CI) to install it as trusted.`
      )
      ;(command as any).exitCode = 1
      continue
    }
    const { published, skipped } = await publishSatellite(codemods, sat, migrationsDir)
    if (skipped.length > 0) {
      command.logger.info(
        `${sat.packageName}: skipped already-published migrations: ${skipped.join(', ')}`
      )
    }
    command.logger.info(
      `published satellite: ${sat.packageName} (${published.length} migration(s))`
    )
    await registerSatelliteInRcFile(codemods, sat.manifest)
    printSatelliteManifest(command.logger, sat.manifest)
  }

  // Stability notice for the core experimental satellites.
  const experimentalSelected = selectedCore.filter((f) => f in SATELLITE_BUNDLES)
  if (experimentalSelected.length > 0) {
    command.logger.warning(`experimental satellites: ${experimentalSelected.join(', ')}`)
    command.logger.log('  Experimental features are not part of the 1.x stability promise and may')
    command.logger.log(
      '  change in a minor release. Pin your version and check the changelog before'
    )
    command.logger.log('  upgrading. Stability matrix:')
    command.logger.log(
      '  https://arcoders.github.io/Adonisjs-lasagna-saas-tenancy/reference/stability'
    )
  }

  // Per-feature follow-ups for the core bundles.
  postPublishConfigReminders(command, selectedCore)

  if (selectedCore.includes('rls')) {
    postPublishRls(command)
  }
}

/** Print the `--list-satellites` table: core bundles + installed externals. */
function printSatelliteList(command: Configure, satellites: DiscoveredSatellite[]): void {
  const log = command.logger
  log.log('')
  log.log('Core satellite bundles (publish with --with=<name>):')
  for (const name of ALL_FEATURES) log.log(`  ${name}`)
  log.log('Opt-in hardening bundles:')
  for (const name of Object.keys(OPT_IN_BUNDLES)) log.log(`  ${name}`)

  log.log('')
  if (satellites.length === 0) {
    log.log('Installed external satellites: none found.')
    log.log('Publish one with: node ace configure @adonisjs-lasagna/sol --with=<package>')
    return
  }
  log.log('Installed external satellites (publish with --with=<package> or its own configure):')
  for (const sat of satellites) {
    const reqs = sat.manifest.requires?.length
      ? ` requires: ${sat.manifest.requires.join(',')}`
      : ''
    log.log(`  ${sat.packageName}  (${sat.manifest.name})${reqs}`)
  }
}

/** Resolve the host's migrations directory (recursively scanned by the guard). */
function resolveMigrationsDir(command: Configure): string {
  const app = command.app as unknown as {
    migrationsPath?: (...p: string[]) => string
    makePath: (...p: string[]) => string
  }
  return typeof app.migrationsPath === 'function'
    ? app.migrationsPath()
    : app.makePath('database', 'migrations')
}

/**
 * Surface the config block each selected core feature needs. The audit bundle is
 * zero-config and prints nothing. We never AST-patch the host's config. The operator pastes.
 */
function postPublishConfigReminders(command: Configure, selected: string[]): void {
  const log = command.logger
  const has = (f: string) => selected.includes(f)

  if (has('maintenance')) {
    log.log('')
    log.log('— Maintenance mode — additional setup —')
    log.log('The published migration ALTERS your central `tenants` table (adds maintenance).')
    log.log('Add an optional config/multitenancy.ts block to customise the response:')
    log.log('  maintenance: { retryAfterSeconds: 600, defaultMessage: "Back soon" },')
  }
}

/**
 * Post-publish hint for the RLS hardening migration. The stub ships with
 * placeholder table names on purpose (running it as-is would fail), so make
 * the required edit loud rather than letting `migration:run` blow up later.
 */
function postPublishRls(command: Configure): void {
  const log = command.logger
  log.log('')
  log.log('— Row-Level Security hardening — required edit —')
  log.log('A migration `*_enable_rls_tenant_isolation.ts` was published. Before running it:')
  log.log('  1. Edit TABLES to list your real rowScope tables (mirror isolation.rowScopeTables).')
  log.log('  2. Edit TENANT_COLUMN if you customised isolation.rowScopeColumn.')
  log.log('  3. Run your app under a DB role WITHOUT SUPERUSER/BYPASSRLS, then `migration:run`.')
  log.log(
    '  4. Wrap tenant work in withTenantRls(tenantId, (trx) => ...) so the policy sees the tenant.'
  )
  log.log('See docs/guides/data-isolation/rowscope-pg.md for the full pattern.')
}

async function fileExists(path: string): Promise<boolean> {
  return access(path)
    .then(() => true)
    .catch(() => false)
}

export { configure }
