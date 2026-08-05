import type Configure from '@adonisjs/core/commands/configure'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readFile } from 'node:fs/promises'
import {
  publishSatellite,
  registerSatelliteInRcFile,
  printSatelliteManifest,
  readSatelliteManifest,
} from '@adonisjs-lasagna/saas-tenancy/sdk'

/**
 * `node ace configure @adonisjs-lasagna/ai` reads its own
 * `package.json#lasagnaSatellite` manifest and uses the shared toolkit so it
 * behaves identically to core's `configure --with=ai` path. The manifest points
 * `migrations` at a directory, so every stub in `stubs/migrations` publishes
 * without being listed here: today the audit chain and the action ledger.
 */
export default async function configure(command: Configure) {
  const pkgRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
  const pkgJson = JSON.parse(await readFile(join(pkgRoot, 'package.json'), 'utf8'))
  const manifest = readSatelliteManifest(pkgJson, (m) => command.logger.warning(m))
  if (!manifest) {
    command.logger.error('@adonisjs-lasagna/ai: missing or invalid lasagnaSatellite manifest')
    command.exitCode = 1
    return
  }

  const app = command.app as unknown as {
    migrationsPath?: (...p: string[]) => string
    makePath: (...p: string[]) => string
  }
  const migrationsDir =
    typeof app.migrationsPath === 'function'
      ? app.migrationsPath()
      : app.makePath('database', 'migrations')

  const codemods = await command.createCodemods()
  const { published, skipped } = await publishSatellite(
    codemods,
    { packageName: pkgJson.name, root: pkgRoot, manifest },
    migrationsDir
  )

  if (skipped.length > 0) {
    command.logger.info(`skipped already-published migrations (re-run safe): ${skipped.join(', ')}`)
  }
  command.logger.info(`published ${pkgJson.name} migrations: ${published.length}`)

  // Example regulatory profiles for the policy engine. Published as a stub the host
  // then OWNS: the library never imports it, never loads it by default, and never
  // maintains it. Shipping it in `stubs/` rather than `src/` is the line the whole
  // regulation-as-data design rests on. A new operator gets a starting point instead
  // of an empty file, and no regulation name ever becomes library code that a
  // government's next amendment would strand behind a release.
  await codemods.makeUsingStub(pkgRoot, 'stubs/compliance/regulatory_profiles.stub', {})
  command.logger.info(
    'published example regulatory profiles to app/compliance/regulatory_profiles.ts ' +
      '(illustrative, non-authoritative, not legal advice; wire them into config.ai.compliance)'
  )

  // An example model catalog, published on the same terms and for the same reason.
  // Which models exist changes with the market rather than with a release, so the
  // names live in the host's file and only the routing lives in the library. A new
  // operator gets a shape to fill in instead of a blank resolver, and no vendor's
  // model id ever becomes library code that their next deprecation would strand.
  await codemods.makeUsingStub(pkgRoot, 'stubs/models/model_catalog.stub', {})
  command.logger.info(
    'published an example model catalog to app/ai/model_catalog.ts ' +
      '(illustrative and already out of date; check every id against the vendor, ' +
      'then wire it into config.ai.models.catalog)'
  )

  await registerSatelliteInRcFile(codemods, manifest)
  printSatelliteManifest(command.logger, manifest)
}
