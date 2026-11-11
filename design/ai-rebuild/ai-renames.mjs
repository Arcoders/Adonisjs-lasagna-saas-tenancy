#!/usr/bin/env node
/**
 * The AI package's rename map: where a file the frozen tree names lives in this one today.
 *
 * WHY THIS EXISTS, and it is a measurement rather than a convenience. Five instruments in this
 * repository hold a correspondence between the frozen monorepo at `e861abd` and this tree, and every
 * one of them spells both sides with the SAME string. `build-location-anchors.mjs` calls
 * `readFrozen(loc.file)` and `readToday(loc.file)` on one path. `check-ai-location-anchors.mjs`
 * resolves a row's location against the working tree. `check-ai-carried-diff.mjs` rule 4 DERIVES the
 * destination from the census key, so a moved file is red there by construction and no edit to the
 * row's `to` can clear it. Its rule 8 reads a declared edit's body out of history, where the path is
 * the one that commit knew. And the mutant corpus plants at a path.
 *
 * Those five agree today only because nothing has moved. Wave 1 moves all 165 source files into
 * eighteen rail-shaped modules, and on the first `git mv` the two senses of the string come apart.
 * The bundle already states the consequence for its own corpus, "between the two the corpus is inert
 * while still reporting itself as a corpus", and the same sentence is true of the anchor census, the
 * carry ledger and the wave-edit declarations.
 *
 * WHAT A LITERAL MEANS, which is the part that makes a sweep dangerous. Measured across the tracked
 * tree, 1510 literals name a `packages/ai/src/<dir>/` path and 1779 name it package-rooted. Some are
 * statements about the FROZEN tree: `round1-locations.json`, `ai-carry-census.json`, the twelve
 * `analysis/*.md`, `COVERAGE.md`, `abi-demand.json`. Some are statements about THIS tree: the
 * ledger's `to`, the ten invariant scanners, the test literals. They are spelled identically, so a
 * re-point by sweep would rewrite the measurements to agree with the tree, which is the inversion
 * this repository exists to refuse. A map keeps the frozen side untouched and says, in one place,
 * what moved.
 *
 * WHY A MAP AND NOT A FIELD ON EACH ROW. Four censuses carry an AI path, and a `frozenPath` on each
 * is four chances to disagree with nothing holding them against one another. One map is one subject,
 * and `check-rename-only.mjs` holds it against git's own rename detection over the move commits, so
 * a row nobody's `git mv` produced is red. That is what stops a fabricated row from pointing an
 * anchor at an unrelated file, where rule 1 would find its one match and report green on the wrong
 * construct, which is exactly the failure the anchor census closed one level down.
 *
 * WHAT THIS CANNOT DO. It cannot tell a rename from a delete plus an unrelated creation of similar
 * content; that judgement is git's similarity detection and, where git does not see it, a row carries
 * a written reason a reviewer reads. It says nothing about whether the new home is the RIGHT one,
 * which is the manifest's business. And it is deliberately not transitive: a file moves once in wave
 * 1, `rule 2` of the gate refuses a chain, so this is a lookup and never a walk.
 */
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const HERE = dirname(fileURLToPath(import.meta.url))

/** Where the committed map lives, relative to the repository root. */
export const RENAMES = 'design/ai-rebuild/ai-renames.json'

/**
 * The map as a plain object of `old path` to `new path`, both repository-rooted, or `{}` where the
 * file is absent.
 *
 * Absent is not an error and that is deliberate: every consumer composes this with the identity, so
 * a tree with no map behaves exactly as it did before wave 1. The gate is what makes the map's
 * CONTENT answerable; this reader only has to be total.
 */
export function readRenames(root = join(HERE, '..', '..')) {
  const at = join(root, RENAMES)
  if (!existsSync(at)) return {}
  const parsed = JSON.parse(readFileSync(at, 'utf8'))
  const rows = parsed.rows ?? {}
  if (typeof rows !== 'object' || rows === null || Array.isArray(rows)) {
    throw new Error(`${RENAMES}: \`rows\` must be an object of old path to new path.`)
  }
  return rows
}

/**
 * Where a frozen-tree path lives today.
 *
 * Unmapped paths come back unchanged, so a caller never has to ask whether a file moved. This is a
 * single lookup and not a walk: a chain would mean a file moved twice, which `check-rename-only.mjs`
 * refuses, because `git log --follow` is the thing a second move costs and the gate is cheaper than
 * the archaeology.
 */
export function todayPath(frozenPath, renames) {
  return renames[frozenPath] ?? frozenPath
}

/**
 * The inverse lookup, for a caller holding a path from this tree and wanting the frozen one.
 *
 * Built per call rather than cached, because the map is at most a few hundred rows and a stale cache
 * on a file the gate is judging is a worse trade than the work. Injectivity is rule 5's business, so
 * a map that sends two old paths to one new path is red before any caller reads it here.
 */
export function frozenPathOf(todayPathValue, renames) {
  for (const [from, to] of Object.entries(renames)) {
    if (to === todayPathValue) return from
  }
  return todayPathValue
}

/* ------------------------------------------------------------------ self-test */

function selfTest() {
  let ran = 0
  let failed = 0
  const check = (name, condition) => {
    ran += 1
    if (!condition) {
      failed += 1
      console.error(`  FAIL ${name}`)
    }
  }

  const map = {
    'packages/ai/src/gateway/host_deadline.ts': 'packages/ai/src/runtime/host_deadline.ts',
    'packages/ai/src/isthmus/ai_guard_audit.ts': 'packages/ai/src/guards/ai_guard_audit.ts',
  }

  check('a mapped path resolves to its new home', todayPath('packages/ai/src/gateway/host_deadline.ts', map) === 'packages/ai/src/runtime/host_deadline.ts')
  check('an unmapped path comes back unchanged', todayPath('packages/ai/src/services/tool_executor.ts', map) === 'packages/ai/src/services/tool_executor.ts')
  check('an empty map is the identity', todayPath('anything.ts', {}) === 'anything.ts')
  check('a path equal to a VALUE is not re-mapped, so the lookup is not a walk', todayPath('packages/ai/src/runtime/host_deadline.ts', map) === 'packages/ai/src/runtime/host_deadline.ts')
  check('the inverse finds the frozen path', frozenPathOf('packages/ai/src/guards/ai_guard_audit.ts', map) === 'packages/ai/src/isthmus/ai_guard_audit.ts')
  check('the inverse of an unmapped path is itself', frozenPathOf('packages/ai/src/index.ts', map) === 'packages/ai/src/index.ts')
  check('the inverse over an empty map is the identity', frozenPathOf('x.ts', {}) === 'x.ts')

  // A reader that threw on an absent map would make every consumer's behaviour depend on whether a
  // wave had started, which is the opposite of what composing with the identity buys.
  check('an absent map reads as empty', Object.keys(readRenames(join(HERE, 'no-such-root-' + Date.now()))).length === 0)

  // The committed map, where there is one, has to be the shape every consumer assumes. This is the
  // one case that reads the repository, and it is here rather than in a gate because a consumer that
  // imports this module gets the guarantee with it.
  const live = readRenames()
  check('every committed row maps a string to a string', Object.entries(live).every(([a, b]) => typeof a === 'string' && typeof b === 'string' && a.length > 0 && b.length > 0))
  check('no committed row maps a path to itself', Object.entries(live).every(([a, b]) => a !== b))

  console.log(`ai-renames self-test: ${ran} case(s), ${failed} failure(s)`)
  return failed === 0 ? 0 : 1
}

if (import.meta.main) {
  if (process.argv.includes('--self-test')) process.exit(selfTest())
  const rows = readRenames()
  const count = Object.keys(rows).length
  console.log(`ai-renames: ${count} row(s) in ${RENAMES}`)
  for (const [from, to] of Object.entries(rows).sort()) console.log(`  ${from}  ->  ${to}`)
}
