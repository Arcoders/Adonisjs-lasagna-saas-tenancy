#!/usr/bin/env node
// gate: the narrow per-item gate, for when a change touched one package.
//
// `npm run build:all && npm run typecheck` is the honest whole-repo answer and stays the
// gate before a push. It is also thirteen `&&`-chained builds, each of which deletes its
// own `build/` first, followed by seventeen sequential `tsc --noEmit` runs, and it takes
// upwards of ten minutes. Paid once per item on a plan with dozens of items, that is where
// the days go, and paying it for seventeen workspaces when one package changed is paying
// for an answer nobody asked for.
//
// So this rebuilds the package that changed and typechecks it plus everything that
// consumes it, transitively. The dependents are DERIVED from the workspace graph on every
// run rather than listed here: a hardcoded list is a list that silently stops covering a
// consumer the day somebody adds one, which is the exact class of drift the rest of this
// repo spends scans preventing.
//
//   node scripts/gate.mjs ai          # the @adonisjs-lasagna/ai package
//   node scripts/gate.mjs core crypto # several at once
//
// What it deliberately does NOT do: run the unit suites, `npm run check`, or eslint. Those
// are cheap enough to run directly and are already per-package. This closes the one gap
// that was expensive.
//
// The assumption it makes, stated because it can bite: the target's own DEPENDENCIES are
// already built. True after any `build:all`, false on a fresh clone, and the failure is a
// loud "cannot find module" rather than a wrong green.

import { execFileSync } from 'node:child_process'
import { readFileSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { globSync } from 'node:fs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** Every workspace, as `{ name, dir, deps }`. Read from disk so the graph is never stale. */
function readWorkspaces() {
  const root = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8'))
  const dirs = (root.workspaces ?? []).flatMap((pattern) =>
    globSync(pattern, { cwd: repoRoot }).sort()
  )
  const workspaces = []
  for (const dir of dirs) {
    const manifest = join(repoRoot, dir, 'package.json')
    if (!existsSync(manifest)) continue
    const pkg = JSON.parse(readFileSync(manifest, 'utf8'))
    if (!pkg.name) continue
    workspaces.push({
      name: pkg.name,
      dir,
      hasTypecheck: Boolean(pkg.scripts?.typecheck),
      hasBuild: Boolean(pkg.scripts?.build),
      deps: Object.keys({ ...pkg.dependencies, ...pkg.devDependencies, ...pkg.peerDependencies }),
    })
  }
  return workspaces
}

/**
 * Resolve a short name a human types (`ai`, `core`) to a workspace.
 *
 * Exact package name wins, then the directory basename, then a unique suffix match. An
 * AMBIGUOUS short name is an error rather than a pick: gating the wrong package would
 * report green about work nobody did.
 */
function resolveTarget(workspaces, token) {
  const exact = workspaces.filter((w) => w.name === token || w.dir.split('/').pop() === token)
  if (exact.length === 1) return exact[0]
  const suffix = workspaces.filter((w) => w.name.endsWith(`/${token}`))
  if (suffix.length === 1) return suffix[0]
  const names = workspaces.map((w) => w.name).join(', ')
  if (exact.length > 1 || suffix.length > 1) {
    throw new Error(`gate: "${token}" matches more than one workspace. Name one of: ${names}`)
  }
  throw new Error(`gate: no workspace matches "${token}". Available: ${names}`)
}

/** Everything that consumes these packages, transitively, plus the packages themselves. */
function withDependents(workspaces, targets) {
  const affected = new Set(targets.map((t) => t.name))
  let grew = true
  while (grew) {
    grew = false
    for (const workspace of workspaces) {
      if (affected.has(workspace.name)) continue
      if (workspace.deps.some((dep) => affected.has(dep))) {
        affected.add(workspace.name)
        grew = true
      }
    }
  }
  return workspaces.filter((w) => affected.has(w.name))
}

function run(script, workspaceName) {
  execFileSync('npm', ['run', script, '--workspace', workspaceName, '--if-present'], {
    cwd: repoRoot,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  })
}

function main() {
  const tokens = process.argv.slice(2)
  if (tokens.length === 0) {
    // The example has to be a workspace THIS tree has. The carried version named `ai`, which
    // is a satellite of the monorepo sol replaces, so typing the hint produced an uncaught error.
    // `globSync` answers with the platform separator, so the directory is normalised before the
    // basename is taken: without it the hint read `packages\sol` on Windows.
    const first = readWorkspaces()[0]?.dir.split('\\').join('/').split('/').pop() ?? 'sol'
    console.error(`gate: name at least one workspace, e.g. \`node scripts/gate.mjs ${first}\``)
    process.exit(1)
  }

  const workspaces = readWorkspaces()
  const targets = tokens.map((token) => resolveTarget(workspaces, token))
  const affected = withDependents(workspaces, targets)

  // Said out loud, because a narrow gate that quietly narrowed further than the reader
  // thinks is worse than no narrow gate. What it skipped is as much the result as what it
  // ran, and `build:all && typecheck` is still the answer before a push.
  const skipped = workspaces.filter((w) => !affected.includes(w))
  console.log(
    `gate: ${targets.map((t) => t.name).join(', ')} changed. ` +
      `Building ${targets.length}, typechecking ${affected.filter((w) => w.hasTypecheck).length} ` +
      `of ${workspaces.length} workspaces; ${skipped.length} cannot be affected and are skipped. ` +
      `Run \`npm run build:all && npm run typecheck\` before pushing.`
  )

  for (const target of targets) {
    if (target.hasBuild) run('build', target.name)
  }
  for (const workspace of affected) {
    if (workspace.hasTypecheck) run('typecheck', workspace.name)
  }
  console.log(`gate: OK (${affected.length} affected workspace(s) typecheck clean).`)
}

// Guarded: importing this module must not run a build and a typecheck.
// Node 24.2.0 is where `import.meta.main` begins to exist. Below it the global is `undefined`,
// every guard below reads false and this script exits 0 having examined nothing, which is how
// all 33 of them were silent no-ops while `engines.node` still said `>=24.0.0`. Measured with a
// 24.1.0 binary on 2026-10-31. A floor that is not read is not a floor, so this refuses.
if (import.meta.main === undefined) {
  console.error(`this script needs Node >= 24.2.0, where import.meta.main exists. This is ${process.version}.`)
  process.exit(2)
}
if (import.meta.main) main()
