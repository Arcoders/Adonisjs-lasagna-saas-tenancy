#!/usr/bin/env node
/**
 * Fail fast when a workspace package is missing from package-lock.json.
 *
 * Adding a new workspace (e.g. a satellite under `packages/`) without
 * regenerating the lockfile leaves `npm ci` broken in every CI job, with a
 * confusing "Missing: <pkg> from lock file" error deep in the install step.
 * This guard catches that drift in milliseconds — no network, no install — by
 * checking that every workspace directory with a package.json is registered in
 * the lockfile's `packages` map (lockfileVersion 3, keyed by relative path).
 *
 * Fix when it fails: `npm install --package-lock-only --legacy-peer-deps`, then
 * commit package-lock.json.
 */
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs'
import { join } from 'node:path'

// Guarded, and the guard is the carry's one behavioural amendment. Importing an unguarded module
// runs its whole body with whatever argv the importer happens to carry, which
// `check-generators-honour-check.mjs` measured here: importing the five carried guards printed 73
// lines between them, and importing the dispatcher ran 1173 lines of a full guard pass. The body
// below is unchanged and deliberately not re-indented, so the diff is this comment plus two lines.
// Node 24.2.0 is where `import.meta.main` begins to exist. Below it the global is `undefined`,
// every guard below reads false and this script exits 0 having examined nothing, which is how
// all 33 of them were silent no-ops while `engines.node` still said `>=24.0.0`. Measured with a
// 24.1.0 binary on 2026-10-31. A floor that is not read is not a floor, so this refuses.
if (import.meta.main === undefined) {
  console.error(`this script needs Node >= 24.2.0, where import.meta.main exists. This is ${process.version}.`)
  process.exit(2)
}
if (import.meta.main) {
const root = process.cwd()
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'))
const lockPackages = lock.packages || {}

// Resolve the `workspaces` globs to concrete directories. Lockfile keys always
// use forward slashes, so build keys from the pattern strings (which do too),
// never from path.join (backslashes on Windows).
const dirs = []
for (const pattern of pkg.workspaces || []) {
  if (pattern.endsWith('/*')) {
    const base = pattern.slice(0, -2)
    const baseDir = join(root, base)
    if (!existsSync(baseDir)) continue
    for (const name of readdirSync(baseDir)) {
      const full = join(baseDir, name)
      if (statSync(full).isDirectory() && existsSync(join(full, 'package.json'))) {
        dirs.push(`${base}/${name}`)
      }
    }
  } else if (existsSync(join(root, pattern, 'package.json'))) {
    dirs.push(pattern)
  }
}

const missing = dirs.filter((d) => !(d in lockPackages))
if (missing.length > 0) {
  console.error('check-lockfile-workspaces: package-lock.json is out of sync.')
  console.error('Missing workspace package(s) from the lockfile:')
  for (const m of missing) console.error(`  - ${m}`)
  console.error('\nFix: npm install --package-lock-only --legacy-peer-deps')
  console.error('Then commit package-lock.json. (CI `npm ci` fails on an out-of-sync lockfile.)')
  process.exit(1)
}

if (dirs.length === 0) {
  console.error('check-lockfile-workspaces: no workspace directory holds a package.json, so this')
  console.error('guard compared nothing against the lockfile. An empty `workspaces` array, a renamed')
  console.error('packages/ or a glob that stopped matching all look exactly like this pass.')
  process.exit(1)
}

console.log(`check-lockfile-workspaces: passed (${dirs.length} workspaces present in package-lock.json)`)
}
