#!/usr/bin/env node
// Guard against a silent per-tenant-migration compilation drift.
//
// A satellite that ships per-tenant migrations (SEAM-2) declares the COMPILED
// output dir in its manifest (`lasagnaSatellite.perTenantMigrations`, e.g.
// "build/tenant_migrations"). `tenant:migrate` discovers that path from
// node_modules and folds it into the run. But the files only reach `build/` if
// the package's tsconfig `include` covers the SOURCE dir. Drop that include line
// in a refactor and there is NO error: tsc emits nothing there, `tenant:migrate`
// discovers an empty/absent dir, and a tenant boots with no table. The same
// silent-drift class as check-bench-paths / check-doc-paths.
//
// For every package declaring `perTenantMigrations`, this asserts three things
// agree, pre-build: (a) the source dir exists and holds >=1 .ts migration, (b)
// the tsconfig `include` covers it, (c) the declared output path is that dir's
// tsc output (outDir/rootDir mapping). Linear I/O over a handful of manifests.
//
// WAVE 10 GAVE IT A SECOND SUBJECT, ON 2026-12-06, AND THE SAME CLASS: an artefact a
// satellite ships that a host never reaches. Two keys of the `lasagnaSatellite`
// manifest are the whole route by which a host installs one, because sol's own
// `configure` discovers an installed satellite, publishes `manifest.migrations`
// and writes `manifest.provider` and `manifest.commands` into `adonisrc.ts`. So a
// key that is missing is not a missing convenience, it is a published artefact with
// no route: the stub never reaches the host's migrations directory, or the ace
// commands never reach its rc file. Both failures are SILENT. `publishSatellite`
// returns `{published: [], skipped: []}` for a satellite with no `migrations` key
// and the configure run reports success; `registerSatelliteInRcFile` writes the
// provider and says nothing about commands it was not told about.
//
// It was measured rather than imagined. `65f7d94` published the compliance
// satellite's `./commands` entry with its api-extractor config, its golden, its
// loader and its `commands.json`, and declared no `commands` key, so no host could
// have run one of those commands. And the four stub rows of this wave arrive in two
// packages whose `files` arrays said `["build"]`, which publishes a tarball with no
// `stubs/` in it at all: the manifest would point at a directory that exists in the
// repository and not in the package a host installs.

import { execFileSync } from 'node:child_process'
import { readFileSync, existsSync, readdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { readJsonc } from './read-jsonc.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** Normalize a tsconfig dir option ("./build", "build/", "build") to "build". */
function normDir(value, fallback) {
  return (value ?? fallback).replace(/^\.\//, '').replace(/\/+$/, '')
}

/**
 * Audit one satellite's per-tenant-migration wiring. Pure over its inputs (an
 * injected tsconfig object and a `.ts` lister) so it is unit-testable without a
 * filesystem. `listTsFiles(srcRel)` returns the `.ts` file names in that source
 * dir, or `null` when the dir is missing. Returns problem strings (empty = ok).
 */
export function auditManifestMigrations(name, out, tsconfig, listTsFiles) {
  const problems = []
  const outDir = normDir(tsconfig.compilerOptions?.outDir, 'build')
  const rootDir = normDir(tsconfig.compilerOptions?.rootDir, '.')
  const include = Array.isArray(tsconfig.include) ? tsconfig.include : []

  if (out !== outDir && !out.startsWith(outDir + '/')) {
    problems.push(
      `${name}: perTenantMigrations "${out}" is not under the tsconfig outDir "${outDir}/", so tsc never emits it`
    )
    return problems
  }

  const relFromOut = out.slice(outDir.length).replace(/^\//, '')
  const srcRel = rootDir === '.' || rootDir === '' ? relFromOut : `${rootDir}/${relFromOut}`

  const files = listTsFiles(srcRel)
  if (files === null) {
    problems.push(
      `${name}: per-tenant migration source dir "${srcRel}" is missing (declared output "${out}")`
    )
  } else if (files.length === 0) {
    problems.push(`${name}: per-tenant migration source dir "${srcRel}" holds no .ts migration`)
  }

  const covered = include.some((glob) => glob === srcRel || glob.startsWith(srcRel + '/'))
  if (!covered) {
    problems.push(
      `${name}: tsconfig "include" does not cover "${srcRel}"; tsc will not emit "${out}" and ` +
        `tenant:migrate will discover nothing. Add "${srcRel}/**/*.ts" to include.`
    )
  }
  return problems
}

/**
 * Audit one satellite's PUBLISHED artefacts against the two manifest keys a host reaches them
 * through. Pure over its inputs for the reason the function above is: `listStubs(dir)` returns the
 * file names under a package-relative directory, or `null` when it is missing, and `pkg` is the
 * parsed package.json. Returns problem strings, empty when the wiring is whole.
 *
 * THE `files` HALF IS THE ONE A REPOSITORY CANNOT FEEL. Every path here exists in the worktree
 * whatever `files` says, so the repository's own gates, this one included, pass over a package
 * whose published tarball would ship none of it. That is why the check is on the key and not on
 * the disk.
 */
export function auditPublishedArtefacts(name, pkg, listStubs) {
  const problems = []
  const manifest = pkg.lasagnaSatellite ?? {}
  const files = Array.isArray(pkg.files) ? pkg.files : []
  const exports = pkg.exports && typeof pkg.exports === 'object' ? pkg.exports : {}

  if (manifest.migrations) {
    const stubs = listStubs(manifest.migrations)
    if (stubs === null) {
      problems.push(
        `${name}: lasagnaSatellite.migrations is "${manifest.migrations}" and that directory is missing, so publishSatellite finds nothing and reports success`
      )
    } else if (!stubs.some((f) => f.endsWith('.stub'))) {
      problems.push(
        `${name}: lasagnaSatellite.migrations is "${manifest.migrations}" and it holds no .stub file, so a configure run publishes zero migrations and says so as if that were the answer`
      )
    }
    const root = manifest.migrations.split('/')[0]
    const shipped = files.some((entry) => entry === root || entry.startsWith(`${root}/`))
    if (!shipped) {
      problems.push(
        `${name}: lasagnaSatellite.migrations is "${manifest.migrations}" and package.json "files" does not ship "${root}", so the installed package has no stub for the manifest to point at. Add "${root}" to files`
      )
    }
  }

  // AND THE DIRECTION A DECLARED KEY CANNOT COVER, which is the one the compliance satellite was
  // in for six commits: the artefact is in the package and the key is absent, so every rule above
  // is silent. A satellite shipping stub migrations under the conventional directory and declaring
  // no `migrations` key publishes nothing and reports success, which is the same silence from the
  // other side.
  const CONVENTIONAL_STUBS = 'stubs/migrations'
  if (!manifest.migrations) {
    const stubs = listStubs(CONVENTIONAL_STUBS)
    if (stubs !== null && stubs.some((f) => f.endsWith('.stub'))) {
      problems.push(
        `${name}: ${CONVENTIONAL_STUBS}/ holds a .stub and lasagnaSatellite declares no migrations key, so a configure run publishes none of them and reports success`
      )
    }
  }

  // Both directions, because each one alone is a different lie. A published entry with no key is an
  // artefact no host registers; a key with no entry hands addCommand a specifier that fails to
  // resolve at the host's first ace run.
  const hasEntry = Object.hasOwn(exports, './commands')
  if (hasEntry && !manifest.commands) {
    problems.push(
      `${name}: exports publishes "./commands" and lasagnaSatellite declares no commands subpath, so sol's configure writes the provider into adonisrc.ts and never the commands loader. Nothing a host runs reaches those commands`
    )
  }
  if (manifest.commands) {
    const prefix = `${pkg.name}/`
    if (!manifest.commands.startsWith(prefix)) {
      problems.push(
        `${name}: lasagnaSatellite.commands is "${manifest.commands}", which is not a subpath of ${pkg.name}`
      )
    } else {
      const subpath = `./${manifest.commands.slice(prefix.length)}`
      if (!Object.hasOwn(exports, subpath)) {
        problems.push(
          `${name}: lasagnaSatellite.commands is "${manifest.commands}" and this package publishes no "${subpath}" entry, so adonisrc.ts would carry a specifier that does not resolve`
        )
      }
    }
  }

  return problems
}

function run() {
  // `:(glob)` AND NOT A BARE PATHSPEC, because git's default wildcard CROSSES a slash. Written
  // without the magic, `packages/*/package.json` matched
  // `packages/sol/tests/fixtures/satellite_exports/exports_default/package.json`, a FIXTURE whose
  // manifest carries a `lasagnaSatellite` block on purpose, and this guard then tried to read a
  // tsconfig beside it and died on ENOENT. Nobody saw it because this file was `awaited` until the AI
  // carry of 2026-11-11 brought a satellite that declares `perTenantMigrations` at all. With the
  // magic, `*` stops at the slash and the corpus is the four real packages. This is the class
  // `check-corpus-pathspecs.mjs` has been awaited for since wave 2, found here by one guard rather
  // than by the scan that will police all of them.
  const pkgFiles = execFileSync('git', ['ls-files', ':(glob)packages/*/package.json'], {
    cwd: repoRoot,
    encoding: 'utf8',
  })
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)

  const problems = []
  let checked = 0
  let audited = 0
  for (const rel of pkgFiles) {
    const pkg = JSON.parse(readFileSync(join(repoRoot, rel), 'utf8'))
    const pkgRoot = join(repoRoot, dirname(rel))
    if (pkg.lasagnaSatellite) {
      audited++
      problems.push(
        ...auditPublishedArtefacts(pkg.lasagnaSatellite.name ?? pkg.name, pkg, (dir) => {
          const abs = join(pkgRoot, dir)
          return existsSync(abs) ? readdirSync(abs) : null
        })
      )
    }
    const out = pkg.lasagnaSatellite?.perTenantMigrations
    if (!out) continue
    checked++
    const pkgDir = join(repoRoot, dirname(rel))
    // The config that GOVERNS EMISSION is what matters here, and since the
    // typecheck/build split that is tsconfig.build.json, not tsconfig.json. The
    // typecheck config no longer carries outDir (it must not emit), so reading it
    // would test the wrong file. Fall back to tsconfig.json for a package that has
    // not split. Both are JSONC: they carry comments documenting the split.
    const buildConfigPath = join(pkgDir, 'tsconfig.build.json')
    const tsconfigPath = existsSync(buildConfigPath)
      ? buildConfigPath
      : join(pkgDir, 'tsconfig.json')
    const tsconfig = readJsonc(tsconfigPath)
    const listTsFiles = (srcRel) => {
      const abs = join(pkgDir, srcRel)
      if (!existsSync(abs)) return null
      return readdirSync(abs).filter((f) => f.endsWith('.ts'))
    }
    problems.push(
      ...auditManifestMigrations(pkg.lasagnaSatellite.name ?? pkg.name, out, tsconfig, listTsFiles)
    )
  }

  if (problems.length > 0) {
    console.error(
      `check-satellite-migrations: ${problems.length} satellite wiring problem(s):\n  ` +
        problems.join('\n  ')
    )
    process.exit(1)
  }
  console.log(
    `check-satellite-migrations: OK (${audited} satellite manifest(s) audited for published artefacts, ` +
      `${checked} of them with per-tenant migrations wired correctly).`
  )
}

// Run only when invoked directly, not when imported by a test.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run()
}
