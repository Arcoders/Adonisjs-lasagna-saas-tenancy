#!/usr/bin/env node
/**
 * The mover wave 1 is executed with: one `git mv` per file, and every specifier re-derived.
 *
 * WHY THIS IS AN INSTRUMENT AND NOT FOUR HAND PASSES. Wave 1 moves 165 files in four commits, and
 * `02-module-map.md` section 5 prices the re-point at 943 literals across 238 test files. A hand
 * pass over that is not reviewable and not repeatable, and the one thing this repository has
 * measured over and over is that a mechanical edit done by hand lands the defect it was removing.
 * So the move is a function, the same function runs four times, and `check-rename-only.mjs` proves
 * after the fact that nothing but a specifier changed.
 *
 * THE TWO REWRITES ARE NOT THE SAME PROBLEM, and conflating them is how sol's carry census would
 * have been corrupted here. A RELATIVE SPECIFIER is resolved against the disk and rewritten only
 * when it resolves to a file that moved, or when the file holding it moved. A PATH LITERAL is a
 * string naming a file, and it is rewritten only inside a declared allow list, because the same
 * string means different things in different places.
 *
 * MEASURED, AND IT IS THE REASON THE ALLOW LIST IS NOT A CONVENIENCE: a package-rooted
 * `src/isthmus/...` is AMBIGUOUS. sol has `src/isthmus/`, `src/exceptions/` and `src/sdk/` of its
 * own, so a first scan of commit 1's blast radius charged 303 rows of
 * `design/sol-build/_evidence/carry-surface.json` to the AI move. A sweep would have rewritten the
 * kernel's frozen carry census to agree with the AI package's new shape, with every gate green until
 * the next `--corpus` run. The rule that falls out: a repo-rooted `packages/ai/src/...` literal is
 * unambiguous anywhere, a package-rooted `src/...` literal counts only INSIDE `packages/ai/`, and
 * nothing under `design/` is rewritten unless it is named in {@link LITERAL_ALLOW}.
 *
 * AND ONE IT REACHES THAT IT ARGUABLY SHOULD NOT. A path inside a string literal is rewritten
 * whether it is a REFERENCE or a MENTION, and the two are indistinguishable from the outside. The
 * boot batch rewrote a reason string in `check-ai-invariant-13.mjs` that read "it sat in
 * `src/commands/`" into "it sat in `src/boot/`", which is a true path and a false sentence: the file
 * sat in `src/commands/` and that is the whole point of the remark. Comments are protected because
 * they are always prose; a string literal cannot be, because almost all of them are references.
 * Reading the literal rewrites in a diff is the only control, and the count is printed for that.
 *
 * TWO SHAPES NO LITERAL REWRITER CAN REACH, measured on the rails batch and listed here because
 * the next wave to move a file will meet them again. A path ASSEMBLED FROM SEGMENTS is not a
 * literal: `join(ROOT, 'packages', 'ai', 'src', 'services', 'x.ts')` spells the directory in a
 * string of its own, so nothing here and no residue check that looks for the whole path will see
 * it. And a path in a COMMENT is prose this mover refuses to touch, which includes sol's
 * `@consumers` tags, since they name an AI module from outside the package entirely. Both were
 * caught by a guard REFUSING rather than passing, `check-ai-purge-covers-stores.mjs` with an ENOENT
 * and `check-sol-contract-consumers.mjs` with "the consumer went and the tag stayed", which is the
 * argument for building guards that refuse over guards that scan.
 *
 * WHAT IS DELIBERATELY NOT REWRITTEN, which is most of `design/`. A literal in
 * `round1-locations.json`, `ai-carry-census.json`, `ai-carry-ledger.json`, `COVERAGE.md` or any
 * `analysis/*.md` is a statement about the FROZEN tree at `e861abd`: it records where a defect was
 * measured or where a carried file came from. Rewriting one would move the measurement to fit the
 * code, which is the inversion the anchor census exists to refuse. Those paths stay, and
 * `ai-renames.json` is what says where they live now.
 *
 * Run:  node design/ai-rebuild/ai-move.mjs --batch <name> [--dry-run]
 *       node design/ai-rebuild/ai-move.mjs --self-test
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'

import { stripComments } from '../sol-build/carry-readers.mjs'
import { fileURLToPath } from 'node:url'
import { dirname, join, posix, relative, resolve as resolvePath } from 'node:path'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolvePath(HERE, '..', '..')
const PKG = 'packages/ai'

/**
 * The files whose PATH LITERALS this mover may rewrite, by exact path or by directory prefix.
 *
 * A row here is a claim that every `packages/ai/src/...` literal in that file is a statement about
 * THIS tree rather than about the frozen one. It is deliberately short, it is read by a reviewer,
 * and the mover reports every file it skipped so a missing row is visible rather than silent.
 */
export const LITERAL_ALLOW = [
  'packages/ai/',
  'scripts/',
  'knip.json',
  'eslint.config.js',
  // A generator under `design/` whose SUBJECT is this tree rather than the frozen one: it walks
  // `packages/ai/src` and pins two modules by path. Named one by one rather than by prefix, because
  // every one of its neighbours is a frozen-side measurement.
  'design/ai-rebuild/build-wave0-census.mjs',
  // A MUTANT CAMPAIGN PLANTS INTO TODAY'S TREE, so its targets are today's paths even though it
  // lives in the evidence directory beside frozen-side censuses. This is a pattern and not a prefix
  // for exactly that reason: `_evidence/` holds `carry-surface.json` and `abi-demand.json`, which
  // measure `e861abd` and must never move, and `demand-readers.mjs` names a frozen path too. The
  // egress campaign is what found this, by refusing with ENOENT on a file that had just moved.
  /^design\/sol-build\/_evidence\/round-[0-9-]+\/kill-[a-z-]+\.mjs$/,
]

/** Paths inside the allow list that are nevertheless frozen-side and must never be rewritten. */
export const LITERAL_DENY = [
  // The carry ledger's `to` records where the CARRY landed a file, which is a fact about `4904248`
  // and not about today. `check-ai-carried-diff.mjs` composes it with the rename map instead.
  'design/ai-rebuild/ai-carry-ledger.json',
  'design/ai-rebuild/ai-carry-census.json',
  'design/ai-rebuild/ai-carry-hand.json',
  'design/ai-rebuild/ai-wave-edits.json',
  'design/ai-rebuild/round1-locations.json',
  'design/ai-rebuild/round1-anchors.json',
  'design/ai-rebuild/round1-anchor-hand.json',
  'design/ai-rebuild/ai-renames.json',
  // THE MUTANT CORPUS SPELLS A LOCATION THE WAY THE CENSUS DOES, which is the frozen path, and the
  // third batch is what settled it. The corpus's `location` is tied by rule 6 of
  // `check-ai-mutants.mjs` to a row of `round1-anchors.json`, and those rows carry the address the
  // 183 were MEASURED at. Re-pointing the corpus to today's path broke that tie and the gate said
  // so: "the anchor census names no location in packages/ai/src/egress/providers/...". The corpus
  // keeps the measurement's spelling and the gate maps it when it plants, which is the same
  // arrangement the anchor gate already has and for the same reason.
  'packages/ai/tests/@architecture/mutants/corpus/d1.mutants.ts',
  'packages/ai/tests/@architecture/mutants/corpus/d5.mutants.ts',
  'packages/ai/tests/@architecture/mutants/corpus/nulls.ts',
]

/**
 * Where a PACKAGE-ROOTED `src/...` literal unambiguously means the AI package.
 *
 * Inside `packages/ai/` that is true by construction. Outside it, it is true of the AI bundle's own
 * guards and of nothing else, because sol has `src/isthmus/`, `src/exceptions/` and `src/sdk/` of
 * its own and a bare tail cannot tell the two apart. Measured on the first batch:
 * `check-ai-invariant-14.mjs` pins its constructor module with `src/gateway/content_parts.ts`, the
 * move left it untouched, and the guard went red naming a file that had just arrived. The residue
 * report below is what turns that class from a surprise into a line of output.
 */
export const PKG_ROOTED_ALLOW = ['packages/ai/', 'scripts/check-ai-']

/**
 * The directory renames a batch's file moves imply, derived rather than declared.
 *
 * A DIRECTORY IS A SUBJECT TOO, and the third batch is what proved it.
 * `check-ai-no-provider-prompt-cache.mjs` roots its scan at `['packages/ai/src/providers']`, which
 * is not a file path and so matched no row of the map; the directory emptied, `trackedFiles` found
 * nothing, and the guard refused. It refused rather than passing, which is the one reason this cost
 * a run instead of a silent hole, and it is exactly the posture that rule exists for.
 *
 * A directory is only renamed when EVERY file the batch moves out of it lands in one new directory
 * and the batch moves all of them. A directory that half emptied is not a rename and gets no row,
 * because re-pointing a scan root at a directory that still holds files would move the scan off
 * them.
 */
export function directoryMoves(moves, tracked = null) {
  const byOldDir = new Map()
  for (const [from, to] of Object.entries(moves)) {
    const oldDir = from.slice(0, from.lastIndexOf('/'))
    const newDir = to.slice(0, to.lastIndexOf('/'))
    if (!byOldDir.has(oldDir)) byOldDir.set(oldDir, new Set())
    byOldDir.get(oldDir).add(newDir)
  }
  const out = []
  for (const [oldDir, targets] of byOldDir) {
    if (targets.size !== 1) continue
    const newDir = [...targets][0]
    if (newDir === oldDir) continue
    // A ONE-SEGMENT TAIL IS TOO SHORT TO SUBSTITUTE, and the boot batch produced two of them. That
    // batch moves `src/index.ts` and `src/routes.ts` out of `src/` itself, so the emptiness test saw
    // `packages/ai/src` as a directory every file left; its package-rooted tail is the bare string
    // `src`, and rewriting `src` to `src/boot` turned `build/src/boot/routes.js` into
    // `build/src/boot/boot/routes.js`. The same batch empties `packages/ai/providers`, whose tail is
    // the bare `providers`, and rewriting that would have hit `egress/providers` as well. Both are
    // refused by one rule: a directory rename needs a tail of at least two segments to name anything
    // precisely. The file moves still carry those paths, and the derived build paths carry their
    // compiled spellings, so nothing is lost by declining the directory.
    if (!oldDir.slice(`${PKG}/`.length).includes('/')) continue
    // THE DIRECTORY HAS TO EMPTY, and the first version of this function did not ask. `src/services/`
    // holds 49 files and the egress batch moves 8 of them, all to one place, so without this check it
    // would have emitted `src/services` to `src/egress` and re-pointed every literal naming any of
    // the other 41 files at a directory they are not in.
    if (tracked !== null) {
      const stillThere = [...tracked].some(
        (path) => path.slice(0, path.lastIndexOf('/')) === oldDir && moves[path] === undefined
      )
      if (stillThere) continue
    }
    out.push([oldDir, newDir])
  }
  return out
}

/** `true` when a package-rooted tail in this file means the AI package. */
export function pkgRootedMeansAi(rel) {
  return PKG_ROOTED_ALLOW.some((allow) => rel.startsWith(allow))
}

/** `true` when this file's path literals may be rewritten. */
export function mayRewriteLiterals(rel) {
  if (LITERAL_DENY.some((deny) => rel === deny)) return false
  return LITERAL_ALLOW.some((allow) => {
    if (allow instanceof RegExp) return allow.test(rel)
    return allow.endsWith('/') ? rel.startsWith(allow) : rel === allow
  })
}

/* ------------------------------------------------------------------ specifiers */

/** Every relative specifier in a source text, with the span it occupies. */
export function specifiersOf(text) {
  const found = []
  const patterns = [
    /(?:^|[^A-Za-z0-9_$])(?:import|export)\s[^;]*?\bfrom\s*(['"])(\.[^'"]*)\1/gms,
    /(?:^|[^A-Za-z0-9_$])import\s*(['"])(\.[^'"]*)\1/gm,
    /\bimport\s*\(\s*(['"])(\.[^'"]*)\1\s*\)/gm,
    /\brequire\s*\(\s*(['"])(\.[^'"]*)\1\s*\)/gm,
  ]
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) {
      const spec = match[2]
      const at = match.index + match[0].lastIndexOf(spec)
      if (!found.some((f) => f.at === at)) found.push({ at, spec, quote: match[1] })
    }
  }
  return found.sort((a, b) => a.at - b.at)
}

/**
 * The repo-rooted file a relative specifier names, or `null` when it leaves the package.
 *
 * `exists` is injected so the self-test drives this with a fixture set and no disk, which is the
 * property `carry-readers.mjs` was moved out of `_evidence/` to get.
 */
export function resolveSpecifier(fromRel, spec, exists) {
  const base = posix.dirname(fromRel)
  const target = posix.normalize(posix.join(base, spec))
  const stem = target.endsWith('.js') ? target.slice(0, -3) : target
  for (const candidate of [`${stem}.ts`, target, posix.join(target, 'index.ts')]) {
    if (exists(candidate)) return candidate
  }
  return null
}

/**
 * The specifier that names `toRel` from `fromRel`, spelled the way the old one was.
 *
 * The extension is preserved rather than normalised: this package writes `.js` specifiers for `.ts`
 * sources, a few write none, and a move is not the place to decide which is right. A rewrite that
 * also normalised would put a non-specifier change inside a commit whose whole claim is that it
 * carries none, and `check-rename-only.mjs` would be refusing its own move.
 */
export function specifierFor(fromRel, toRel, oldSpec) {
  const fromDir = posix.dirname(fromRel)
  let target = toRel
  let suffix = ''
  if (oldSpec.endsWith('.js')) {
    target = toRel.replace(/\.ts$/, '')
    suffix = '.js'
  } else if (oldSpec.endsWith('.ts')) {
    target = toRel.replace(/\.ts$/, '')
    suffix = '.ts'
  } else if (oldSpec.endsWith('/index') || posix.basename(oldSpec) === posix.basename(posix.dirname(toRel))) {
    target = toRel.replace(/\/index\.ts$/, '')
  } else {
    target = toRel.replace(/\.ts$/, '')
  }
  let out = posix.relative(fromDir, target)
  if (!out.startsWith('.')) out = `./${out}`
  return out + suffix
}

/**
 * One file's text with every specifier re-derived against the move.
 *
 * Both directions are handled by the same expression, which is why it is one function: the
 * importer may have moved, the importee may have moved, or both, and recomputing from the two new
 * paths is correct in all four cases where patching one side is correct in two.
 */
export function rewriteSpecifiers(text, oldRel, moves, exists) {
  const newRel = moves[oldRel] ?? oldRel
  let out = ''
  let cursor = 0
  let changed = 0
  for (const { at, spec } of specifiersOf(text)) {
    const target = resolveSpecifier(oldRel, spec, exists)
    if (target === null) continue
    const newTarget = moves[target] ?? target
    const replacement = specifierFor(newRel, newTarget, spec)
    if (replacement === spec) continue
    out += text.slice(cursor, at) + replacement
    cursor = at + spec.length
    changed += 1
  }
  return { text: out + text.slice(cursor), changed }
}

/* ------------------------------------------------------------------ literals */

/**
 * One file's text with every path literal naming a moved file re-pointed.
 *
 * ONLY INSIDE A STRING LITERAL, FOR SOURCE FILES, and this bound was bought by breaking it. The
 * first version rewrote raw text, and in `check-ai-location-anchors.mjs` it rewrote a COMMENT whose
 * whole point was to name the frozen path: "a row says `packages/ai/src/isthmus/...` because that is
 * where the defect was found" became a sentence naming the new path and arguing nothing.
 * `check-rename-only.mjs` rule 5 refuses exactly that inside `packages/ai`, but `scripts/` is
 * outside its subject, so nothing would have caught it. A path in prose is a statement a human
 * wrote, and moving a file is not a reason to rewrite it.
 *
 * JSON is rewritten whole, because every value in it is a string. Markdown is not rewritten at all
 * and is reported as residue, because none of it is.
 */
export function rewriteLiterals(text, rel, moves, dirMoves = []) {
  const isSource = /\.(?:ts|mts|mjs|js|cjs)$/.test(rel)
  const isJson = rel.endsWith('.json')
  if (!isSource && !isJson) return { text, changed: 0 }

  const inAi = pkgRootedMeansAi(rel)
  const substitutions = []
  for (const [oldRel, newRel] of [...Object.entries(moves), ...dirMoves]) {
    substitutions.push([oldRel, newRel, false])
    if (inAi && oldRel.startsWith(`${PKG}/`)) {
      substitutions.push([oldRel.slice(`${PKG}/`.length), newRel.slice(`${PKG}/`.length), true])
    }
  }
  // BUILD PATHS ARE A THIRD SPELLING AND THE BOOT COMMIT IS WHERE THEY MATTER. `package.json`'s
  // `exports` names `./build/src/index.js` and each api-extractor config names
  // `<projectFolder>/build/src/index.d.ts`, and neither contains a `.ts` source path, so no
  // substitution above touches them. They are derived rather than listed, because a derivation
  // cannot disagree with the move that produced it.
  if (inAi) {
    for (const [oldRel, newRel] of Object.entries(moves)) {
      if (!oldRel.startsWith(`${PKG}/`) || !oldRel.endsWith('.ts')) continue
      const from = oldRel.slice(`${PKG}/`.length, -'.ts'.length)
      const to = newRel.slice(`${PKG}/`.length, -'.ts'.length)
      substitutions.push([`build/${from}.js`, `build/${to}.js`, true])
      substitutions.push([`build/${from}.d.ts`, `build/${to}.d.ts`, true])
    }
  }

  // LONGEST FIRST OVER THE WHOLE LIST, which the boot commit forced. Sorting only the moves and the
  // directory renames left the derived build paths at the end, and the directory rename
  // `src/routes` to `src/boot` is a SUBSTRING of `build/src/routes.js`, so it fired first and turned
  // that into `build/src/boot.js`. A longer pattern always wins now, so a file path is never
  // half-rewritten by the directory it sits in and a build path is never half-rewritten by either.
  substitutions.sort((a, b) => b[0].length - a[0].length)

  const apply = (chunk) => {
    let out = chunk
    let hits = 0
    for (const [from, to, isTail] of substitutions) {
      if (isTail) {
        // The negative lookbehind keeps a repo-rooted literal, already rewritten, from being matched
        // a second time by its own package-rooted tail.
        const pattern = new RegExp(`(?<!${PKG}/)${escapeRe(from)}`, 'g')
        const found = out.match(pattern)
        if (found) {
          hits += found.length
          out = out.replace(pattern, to)
        }
      } else {
        hits += countOf(out, from)
        out = out.split(from).join(to)
      }
    }
    return { out, hits }
  }

  if (isJson) {
    const { out, hits } = apply(text)
    return { text: out, changed: hits }
  }

  // Source: splice only the string literals, leaving every byte outside them untouched.
  //
  // COMMENTS ARE BLANKED FIRST, and the boot batch is what forced it. A backtick span inside a
  // comment is markdown emphasis, and `stringLiteralsOf` reads it as a template literal, so three
  // comments naming `providers/ai_provider.ts` and `src/jobs/` were rewritten. Two of the three read
  // correctly afterwards and the third did not: "check-ai-invariant-1.mjs scans `src/jobs/`" became
  // "scans `src/async/`", which is a true path in a false sentence, because that gate was re-keyed to
  // a filename shape and scans no directory at all. No mechanism can tell a path a comment USES from
  // one it ARGUES ABOUT, so comments are left alone and a stale one is fixed by a hand that read it.
  // `stripComments` turns them into spaces of equal length, so every offset below is still the
  // offset in the real text.
  // THE LITERALS ARE FOUND IN THE REAL TEXT AND FILTERED BY THE STRIPPED ONE, and the version that
  // scanned the stripped text directly CORRUPTED A FILE. `stripComments` blanks a comment to spaces
  // of equal length, which keeps every offset, but a literal whose own content looks like a comment
  // is blanked too: `t.startsWith('//')` becomes `t.startsWith('` plus spaces, and the scanner then
  // read a literal running to the next quote several lines down. Splicing that back into the real
  // text deleted three lines of `check-ai-invariant-11.mjs` and left an unterminated string, which
  // the typecheck caught. So the spans come from the real text, and a span the stripper altered is
  // one that sits inside a comment and is skipped.
  const stripped = stripComments(text)
  const literals = stringLiteralsOf(text).filter(
    (literal) => stripped.slice(literal.at, literal.at + literal.text.length) === literal.text
  )
  let out = ''
  let cursor = 0
  let changed = 0
  for (const literal of literals) {
    if (literal.at < cursor) continue
    const { out: replaced, hits } = apply(literal.text)
    out += text.slice(cursor, literal.at) + replaced
    cursor = literal.at + literal.text.length
    changed += hits
  }
  return { text: out + text.slice(cursor), changed }
}

function escapeRe(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function countOf(haystack, needle) {
  if (needle.length === 0) return 0
  let count = 0
  let at = 0
  for (;;) {
    at = haystack.indexOf(needle, at)
    if (at === -1) return count
    count += 1
    at += 1
  }
}

/* ------------------------------------------------------------------ the run */

const git = (...args) => execFileSync('git', ['-C', ROOT, ...args], { encoding: 'utf8', maxBuffer: 1 << 28 })

function trackedFiles() {
  return git('ls-files').split('\n').map((line) => line.trim()).filter(Boolean)
}

function applyBatch(moves, dryRun) {
  const tracked = trackedFiles()
  const trackedSet = new Set(tracked)
  const exists = (rel) => trackedSet.has(rel)

  for (const [oldRel, newRel] of Object.entries(moves)) {
    if (!exists(oldRel)) throw new Error(`${oldRel}: nothing tracked there, so it cannot be moved`)
    if (exists(newRel)) throw new Error(`${newRel}: already tracked, so the move would overwrite it`)
  }

  const dirMoves = directoryMoves(moves, trackedSet)
  if (dirMoves.length > 0) {
    console.log(`ai-move: ${dirMoves.length} directory(ies) emptied by this batch and re-pointed with it`)
    for (const [from, to] of dirMoves) console.log(`      ${from}  ->  ${to}`)
  }

  // Every tracked text file is a candidate, because a specifier or a literal can be anywhere. The
  // two rewrites are reported separately so a surprise in either is visible in the summary.
  const edits = []
  const skipped = []
  for (const rel of tracked) {
    const at = join(ROOT, rel)
    if (!existsSync(at)) continue
    // READ AND WRITTEN AS LATIN1, which round-trips every byte exactly. `constants.ts` carries two
    // NUL bytes, which is what makes ripgrep call it binary, and it happens to be valid UTF-8; a
    // file that was not would be silently corrupted by a utf8 round trip, and 153 files still have
    // to move. Every substitution here is ASCII, so the decoding cannot affect a match.
    let text
    try {
      text = readFileSync(at).toString('latin1')
    } catch {
      continue
    }

    let next = text
    let specChanges = 0
    let litChanges = 0

    if (rel.startsWith(`${PKG}/`) && (rel.endsWith('.ts') || rel.endsWith('.mts'))) {
      const result = rewriteSpecifiers(next, rel, moves, exists)
      next = result.text
      specChanges = result.changed
    }

    if (mayRewriteLiterals(rel)) {
      const result = rewriteLiterals(next, rel, moves, dirMoves)
      next = result.text
      litChanges = result.changed
    } else if (Object.keys(moves).some((old) => text.includes(old))) {
      skipped.push(rel)
    }

    if (next !== text) edits.push({ rel, next, specChanges, litChanges })
  }

  console.log(`ai-move: ${Object.keys(moves).length} file(s) move, ${edits.length} file(s) re-pointed`)
  console.log(`  specifier rewrites: ${edits.reduce((n, e) => n + e.specChanges, 0)}`)
  console.log(`  literal rewrites:   ${edits.reduce((n, e) => n + e.litChanges, 0)}`)
  if (skipped.length > 0) {
    console.log(`  NOT rewritten, because they are not in the allow list (${skipped.length}):`)
    for (const rel of skipped) console.log(`      ${rel}`)
  }
  if (dryRun) {
    console.log('  --dry-run: nothing written')
    return 0
  }

  for (const [oldRel, newRel] of Object.entries(moves)) {
    mkdirSync(dirname(join(ROOT, newRel)), { recursive: true })
    git('mv', oldRel, newRel)
  }
  for (const edit of edits) {
    const target = moves[edit.rel] ?? edit.rel
    writeFileSync(join(ROOT, target), Buffer.from(edit.next, 'latin1'))
  }
  // THE RESIDUE REPORT. A literal this mover declined to rewrite is not necessarily wrong, because
  // most of `design/` names the frozen tree on purpose, but a literal left behind inside a file the
  // allow list covers is always wrong. Printing both sets is what made the package-rooted tail in
  // `check-ai-invariant-14.mjs` a line of output instead of a red guard three steps later.
  const residue = []
  for (const { rel } of edits) {
    const target = moves[rel] ?? rel
    if (!mayRewriteLiterals(rel)) continue
    const written = edits.find((e) => e.rel === rel).next
    for (const old of Object.keys(moves)) {
      if (written.includes(old)) residue.push(`${target}: still names ${old}`)
      const tail = old.slice(`${PKG}/`.length)
      if (pkgRootedMeansAi(rel) && new RegExp(`(?<!${PKG}/)${escapeRe(tail)}`).test(written)) {
        residue.push(`${target}: still names ${tail}`)
      }
    }
  }
  if (residue.length > 0) {
    console.log(`  RESIDUE, a literal an allowed file still carries (${residue.length}):`)
    for (const line of residue) console.log(`      ${line}`)
  }

  mergeRenames(moves)

  // THE FORMATTER RUNS BEFORE THE LEDGER, and the order is the whole point. A specifier of a
  // different length moves a clause across Prettier's print width, so the move leaves eighteen
  // imports that `eslint --fix` will re-wrap. Deriving the ledger first would record pairs against a
  // body that is about to change, and the next `npm run lint` would turn rule 1 red with nothing in
  // the diff to explain it. Running it here, inside the instrument, is what makes the two orders
  // impossible to get wrong. It REFUSES rather than skipping if the formatter cannot run, because a
  // ledger derived from an unformatted tree is worse than no ledger at all.
  console.log('  running eslint --fix over packages/ai')
  execFileSync('npx', ['eslint', 'packages/ai', '--fix'], { cwd: ROOT, stdio: 'inherit', shell: true })

  const ledger = updateLedgerForMove(moves)
  console.log(`  carry ledger: ${ledger.rows} row(s) gained a pair, ${ledger.pairs} pair(s) in all`)
  for (const line of [...ledger.unreadable, ...ledger.unquoted]) console.log(`      LEDGER: ${line}`)
  console.log('  written')
  return 0
}

/**
 * Teach the carry ledger the specifier re-points this move made.
 *
 * WHY THE LEDGER HAS TO LEARN THEM, measured rather than anticipated. The first batch moved twelve
 * files and turned `check-ai-carried-diff.mjs` rule 1 red on 175 rows, not twelve: a move re-points
 * the specifier INSIDE every file that imported a moved file, and a carried body that gained an
 * edit no row records no longer reverses to its frozen blob. That is rule 1 working, and the repair
 * is to record the edit rather than to weaken the rule.
 *
 * WHY A PAIR AND NOT A WAVE-EDIT DECLARATION. `ai-wave-edits.json` exists for a rail REPAIRING a
 * defect, where the landed body is the right baseline because the frozen one is wrong on purpose. A
 * rename is not a repair and the frozen body is still the truth, so the honest record is the one
 * rule 5 already judges: a `carried` row whose rewrites differ only inside a module specifier
 * string. The verdicts do not move, which is the property the kernel's carry states about itself.
 *
 * HOW A PAIR IS CHOSEN, and the asymmetry is the whole correctness argument. Where the carry already
 * rewrote a specifier, a pair exists whose NEW side is the pre-move text, and that side is updated.
 * Where the carry left a specifier alone, no pair exists, and then the pre-move text IS the frozen
 * text, so appending `[preMove, postMove]` records a true pair. Those two cases are exhaustive, and
 * rule 6 holds the result in both directions, so a pair this function gets wrong is a red run rather
 * than a quiet one.
 */
export function updateLedgerForMove(batch = {}, root = ROOT) {
  const at = join(root, 'design', 'ai-rebuild', 'ai-carry-ledger.json')
  const ledger = JSON.parse(readFileSync(at, 'utf8'))
  const renames = JSON.parse(readFileSync(join(root, 'design', 'ai-rebuild', 'ai-renames.json'), 'utf8')).rows

  // TWO MAPS, AND THE SECOND BATCH IS WHAT PROVED IT. A row's `to` is where the CARRY landed the
  // file, so after an earlier batch it names a path HEAD no longer has. Reading the pre-batch body
  // needs the map as it stood at HEAD; reading today's needs the map including this batch. Using one
  // map for both made `git show` fail on the eleven files batch 1 had already moved, and a `catch`
  // swallowed every one of them, so eleven carried bodies silently kept no pair for batch 2's edits.
  // A skip that prints nothing is the shape this repository is named after, so a row that cannot be
  // read is reported now rather than continued past.
  const prior = { ...renames }
  for (const key of Object.keys(batch)) delete prior[key]

  // A ROW THAT DECLARES A LATER EDIT IS NOT A SUBJECT HERE, and rule 6 is what taught it. For those
  // rows `check-ai-carried-diff.mjs` reverses the body the carry LANDED, read out of `70cd53a`,
  // rather than the tree's, which is the whole point of the declaration. That body predates the
  // move, so a move pair's new text is not in it and recording one describes a replacement that
  // never happened. The move still reaches those files in the tree; it simply is not the ledger's
  // business, because the ledger is judging a commit the move did not touch.
  const declaredAt = join(root, 'design', 'ai-rebuild', 'ai-wave-edits.json')
  const declared = new Set(
    existsSync(declaredAt) ? Object.keys(JSON.parse(readFileSync(declaredAt, 'utf8')).edits ?? {}) : []
  )

  let touched = 0
  const unquoted = []
  const unreadable = []
  for (const [key, row] of Object.entries(ledger)) {
    if (declared.has(key)) continue
    const today = renames[row.to] ?? row.to
    const atHead = prior[row.to] ?? row.to
    // LATIN1 ON BOTH SIDES, because that is how `check-ai-carried-diff.mjs` reads a body before
    // comparing a pair against it. Recording a pair decoded one way and matching it decoded another
    // is a mismatch that only shows up on a file with a byte above 0x7f, which is the kind of defect
    // that waits for the one file nobody tried.
    let before
    try {
      before = execFileSync('git', ['-C', root, 'show', `HEAD:${atHead}`], {
        maxBuffer: 1 << 28,
        stdio: ['ignore', 'pipe', 'ignore'],
      }).toString('latin1')
    } catch {
      unreadable.push(`${row.to}: HEAD has nothing at ${atHead}, so this batch's pairs cannot be derived`)
      continue
    }
    const after = existsSync(join(root, today)) ? readFileSync(join(root, today)).toString('latin1') : null
    if (after === null) {
      unreadable.push(`${row.to}: the tree has nothing at ${today}`)
      continue
    }
    if (after === before) continue

    const rewrites = row.rewrites ?? []
    let changedHere = 0
    // Idempotent on purpose: a second run over the same move must not append a duplicate pair.
    //
    // APPEND ONLY, never update an existing pair. `reverse` runs the list LAST FIRST, so a pair
    // appended here is applied FIRST and hands the carry's own pairs back exactly the body they
    // were written against. Rewriting a carry pair's `to` instead would describe the move as
    // something the carry did.
    const record = (from, to) => {
      if (from === to) return
      // A BYTE ABOVE 0x7f IN A PAIR IS FINE, AND THE GUARD THAT REFUSED ONE WAS WRONG. The worry was
      // that a pair is stored in JSON, read back as UTF-8, and then matched against a body the gate
      // decodes as latin1, so the same byte would be two different characters on the two sides. It
      // is not, because the whole pipeline is latin1: `check-ai-carried-diff.mjs` reads the body with
      // `.toString('latin1')` and hashes the reversal with `Buffer.from(..., 'latin1')`, and this
      // function derives its pairs from that same latin1 decoding. The round trip is byte-exact. The
      // guard cost two real pairs on `src/index.ts`, which carries four such bytes, and it was
      // removed on that measurement rather than on the argument.
      if (rewrites.some((pair) => pair[0] === from && pair[1] === to)) return
      rewrites.push([from, to])
      changedHere += 1
    }

    for (const [from, to] of pairsFromDiff(before, after)) record(from, to)

    if (changedHere > 0) {
      row.rewrites = rewrites
      touched += 1
    }
  }

  writeFileSync(at, `${JSON.stringify(ledger, null, 2)}\n`)
  return {
    rows: touched,
    pairs: Object.values(ledger).reduce((n, r) => n + (r.rewrites?.length ?? 0), 0),
    unquoted,
    unreadable,
  }
}

/** The quote characters wrapping each occurrence of `needle`, for occurrences that are quoted. */
export function quotedOccurrencesOf(text, needle, isTail = false) {
  const quotes = []
  let at = 0
  for (;;) {
    at = text.indexOf(needle, at)
    if (at === -1) return quotes
    const before = text[at - 1]
    const after = text[at + needle.length]
    const nested = isTail && text.slice(0, at).endsWith(`${PKG}/`)
    if (!nested && (before === "'" || before === '"' || before === '`') && before === after) quotes.push(before)
    at += 1
  }
}

/**
 * The changed line ranges between two texts, as `[aStart, aEnd, bStart, bEnd)` quadruples.
 *
 * Common prefix and suffix come off first, which is what keeps this cheap: a move touches a handful
 * of import lines in a file of hundreds, so the middle the quadratic part runs over is small. Past
 * {@link LCS_CAP} lines the middle is returned as one range rather than aligned, because a pair
 * spanning a thousand lines is useless to a reviewer either way and the cost is not worth paying to
 * produce it.
 */
const LCS_CAP = 1200

export function changedRanges(a, b) {
  let lo = 0
  while (lo < a.length && lo < b.length && a[lo] === b[lo]) lo += 1
  let hiA = a.length
  let hiB = b.length
  while (hiA > lo && hiB > lo && a[hiA - 1] === b[hiB - 1]) {
    hiA -= 1
    hiB -= 1
  }
  if (lo === hiA && lo === hiB) return []

  const midA = a.slice(lo, hiA)
  const midB = b.slice(lo, hiB)
  if (midA.length > LCS_CAP || midB.length > LCS_CAP) return [[lo, hiA, lo, hiB]]

  // Longest common subsequence over the middle, so unchanged lines between two edits stay out of
  // the pairs instead of being swallowed by one range covering everything between them.
  const n = midA.length
  const m = midB.length
  const table = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      table[i][j] = midA[i] === midB[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1])
    }
  }
  const ranges = []
  let i = 0
  let j = 0
  let runA = -1
  let runB = -1
  const closeRun = () => {
    if (runA !== -1) ranges.push([lo + runA, lo + i, lo + runB, lo + j])
    runA = -1
    runB = -1
  }
  while (i < n && j < m) {
    if (midA[i] === midB[j]) {
      closeRun()
      i += 1
      j += 1
      continue
    }
    if (runA === -1) {
      runA = i
      runB = j
    }
    if (table[i + 1][j] >= table[i][j + 1]) i += 1
    else j += 1
  }
  if (i < n || j < m) {
    if (runA === -1) {
      runA = i
      runB = j
    }
    i = n
    j = m
  }
  closeRun()
  return coalesce(ranges)
}

/**
 * Merge changed ranges separated by only a line or two of context.
 *
 * WHY, AND IT WAS A RED RUN RATHER THAN A PREDICTION. Prettier re-wraps a whole import block when
 * one specifier in it changes length, and a line-level diff then reports that as two ranges with an
 * unchanged line between them: the first range ends by DELETING an import, the second begins by
 * ADDING it back four lines wide. Each pair is a true description of its own hunk and the
 * composition reverses exactly, so rule 1 of `check-ai-carried-diff.mjs` was green, but rule 5 reads
 * each pair on its own and saw text moving between them, which is not a specifier change. Coalescing
 * makes the block one pair, whose two sides carry the same bindings in the same order and differ
 * only in their specifiers and their wrapping.
 */
const COALESCE_GAP = 3

function coalesce(ranges) {
  if (ranges.length < 2) return ranges
  const merged = [ranges[0]]
  for (const [aStart, aEnd, bStart, bEnd] of ranges.slice(1)) {
    const last = merged[merged.length - 1]
    if (aStart - last[1] <= COALESCE_GAP && bStart - last[3] <= COALESCE_GAP) {
      last[1] = aEnd
      last[3] = bEnd
      continue
    }
    merged.push([aStart, aEnd, bStart, bEnd])
  }
  return merged
}

/**
 * The (old text, new text) pairs that turn `after` back into `before`, one per changed range.
 *
 * EACH PAIR IS WIDENED WITH CONTEXT UNTIL BOTH SIDES OCCUR EXACTLY ONCE, and that is not tidiness.
 * `reverse` applies a pair with `split(to).join(from)`, which is a GLOBAL replace: a pair whose new
 * text appears twice would be undone in both places, and one that appears nowhere would be undone
 * in none. The same widening `build-location-anchors.mjs` does for an anchor, for the same reason
 * and with the same failure if it is skipped.
 *
 * A pure insertion or deletion also needs the context, because a pair whose new side is empty is a
 * deletion with no anchor to reverse and rule 6 of `check-ai-carried-diff.mjs` refuses it outright.
 */
export function pairsFromDiff(before, after, maxContext = 12) {
  const a = before.split('\n')
  const b = after.split('\n')
  const pairs = []
  for (const [aStart, aEnd, bStart, bEnd] of changedRanges(a, b)) {
    let pad = 0
    let from = ''
    let to = ''
    for (;;) {
      from = a.slice(Math.max(0, aStart - pad), Math.min(a.length, aEnd + pad)).join('\n')
      to = b.slice(Math.max(0, bStart - pad), Math.min(b.length, bEnd + pad)).join('\n')
      const unique = from !== '' && to !== '' && countOf(before, from) === 1 && countOf(after, to) === 1
      if (unique || pad >= maxContext) break
      pad += 1
    }
    pairs.push([from, to])
  }
  return pairs
}

/** Every string literal in a source text, as `{ at, text }`, quotes included. */
export function stringLiteralsOf(text) {
  const out = []
  for (const pattern of [/(['"])(?:\\.|[^\\\n])*?\1/g, /`(?:\\.|[^\\])*?`/gs]) {
    for (const match of text.matchAll(pattern)) out.push({ at: match.index, text: match[0] })
  }
  return out.sort((a, b) => a.at - b.at)
}

/**
 * The whole string literals that CONTAIN `needle`, rather than the ones that equal it.
 *
 * Measured, and it is the last thing that kept rule 1 red on the first batch.
 * `no_silent_ai_guard.spec.ts` carries a guidance message that names a module in the middle of a
 * sentence: `'... AI_GUARD_REGISTRY (src/isthmus/ai_guard_registry.ts) and emit before the throw'`.
 * The path is inside a literal but is not wrapped by its quotes, so a pair spelled as the bare path
 * would have no quotes in it at all, and rule 5 decides "confined to a specifier" by blanking QUOTED
 * runs: two unquoted texts blank to themselves, differ, and the row loses its `carried` verdict over
 * a prose change it did not make. Widening the pair to the enclosing literal fixes both halves at
 * once, because the pair now blanks to `'SPECIFIER'` on each side and names exactly one place.
 */
export function enclosingLiteralsOf(text, needle, isTail = false) {
  const literals = stringLiteralsOf(text)
  const found = new Map()
  let at = 0
  for (;;) {
    at = text.indexOf(needle, at)
    if (at === -1) return [...found.values()]
    const nested = isTail && text.slice(0, at).endsWith(`${PKG}/`)
    if (!nested) {
      const holder = literals.find((lit) => lit.at < at && at + needle.length <= lit.at + lit.text.length)
      if (holder) found.set(holder.at, holder.text)
    }
    at += 1
  }
}

/**
 * `true` when `needle` occurs somewhere that is not wrapped in matching quotes.
 *
 * This is not pedantry. A carried body whose CHANGE falls outside a string literal cannot stay
 * `carried` under rule 5, so a move that rewrites a path inside a comment would silently demand a
 * verdict change, and the carry's verdicts are the one thing this repository says never move again.
 * Reporting it is what makes that a decision somebody takes rather than one the mover takes.
 */
export function unquotedOccurrence(text, needle, isTail = false) {
  const literals = stringLiteralsOf(text)
  let at = 0
  for (;;) {
    at = text.indexOf(needle, at)
    if (at === -1) return false
    if (isTail && text.slice(0, at).endsWith(`${PKG}/`)) {
      at += 1
      continue
    }
    const inside = literals.some((lit) => lit.at < at && at + needle.length <= lit.at + lit.text.length)
    if (!inside) return true
    at += 1
  }
}

/**
 * Fold a batch's moves into the committed rename map.
 *
 * The map is written by the instrument that performed the move rather than typed afterwards, so the
 * two cannot disagree by a keystroke. That is not the control: `check-rename-only.mjs` holding the
 * map against git's own rename detection is, and it would catch a row this function got wrong just
 * as it would catch one a hand invented. What this buys is that the honest path is also the easy
 * one, which is the only kind of discipline that survives four commits.
 *
 * A row whose key is already present is a file moving twice, and it throws rather than overwriting:
 * the map is a lookup and not a walk, and the gate's rule 2 refuses a chain for the same reason.
 */
export function mergeRenames(moves, root = ROOT) {
  const at = join(root, 'design', 'ai-rebuild', 'ai-renames.json')
  const existing = existsSync(at) ? JSON.parse(readFileSync(at, 'utf8')) : null
  const rows = { ...(existing?.rows ?? {}) }
  for (const [from, to] of Object.entries(moves)) {
    if (rows[from] !== undefined) throw new Error(`${from}: already in the rename map, so this would be a second move`)
    if (Object.values(rows).includes(from)) throw new Error(`${from}: it is the DESTINATION of an earlier row, so this is a chain`)
    rows[from] = to
  }
  const ordered = Object.fromEntries(Object.entries(rows).sort(([a], [b]) => a.localeCompare(b)))
  const body = {
    _: [
      'Where a file the frozen tree at e861abd names lives in this tree today.',
      'Written by design/ai-rebuild/ai-move.mjs as each of wave 1 move commits lands, and held',
      'against git own rename detection by scripts/check-rename-only.mjs. Never edited by hand:',
      'a row nobody git mv produced is a row that can point an anchor at an unrelated file, where',
      'exactly-once matching would find its one hit on the wrong construct and report green.',
      'The frozen side of every census stays spelled as the measurement spelled it; this is what',
      'says where it went.',
    ],
    writtenBy: 'design/ai-rebuild/ai-move.mjs',
    frozenRef: 'e861abd',
    count: Object.keys(ordered).length,
    rows: ordered,
  }
  writeFileSync(at, `${JSON.stringify(body, null, 2)}\n`)
  return body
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

  const tree = new Set([
    'packages/ai/src/index.ts',
    'packages/ai/src/isthmus/ai_guard_audit.ts',
    'packages/ai/src/gateway/cost_gate.ts',
    'packages/ai/src/gateway/host_deadline.ts',
    'packages/ai/src/services/tool_executor.ts',
    'packages/ai/src/testing/index.ts',
  ])
  const exists = (rel) => tree.has(rel)
  const moves = {
    'packages/ai/src/isthmus/ai_guard_audit.ts': 'packages/ai/src/guards/ai_guard_audit.ts',
    'packages/ai/src/gateway/host_deadline.ts': 'packages/ai/src/runtime/host_deadline.ts',
  }

  check('a specifier is found after `from`', specifiersOf(`import { a } from '../isthmus/ai_guard_audit.js'`).length === 1)
  check('a bare side-effect import is found', specifiersOf(`import './x.js'`).length === 1)
  check('a dynamic import is found', specifiersOf(`await import('./x.js')`).length === 1)
  check('a bare package specifier is not a subject', specifiersOf(`import x from '@adonisjs/core'`).length === 0)
  check('two specifiers on one line are both found', specifiersOf(`import a from './a.js'; import b from './b.js'`).length === 2)

  check(
    'a `.js` specifier resolves to the `.ts` source',
    resolveSpecifier('packages/ai/src/gateway/cost_gate.ts', '../isthmus/ai_guard_audit.js', exists) ===
      'packages/ai/src/isthmus/ai_guard_audit.ts'
  )
  check(
    'a directory specifier resolves to its index',
    resolveSpecifier('packages/ai/src/index.ts', './testing', exists) === 'packages/ai/src/testing/index.ts'
  )
  check(
    'a specifier that leaves the package resolves to nothing',
    resolveSpecifier('packages/ai/src/index.ts', '../../elsewhere/x.js', exists) === null
  )

  check(
    'the importee moving re-points the importer',
    rewriteSpecifiers(`import { a } from '../isthmus/ai_guard_audit.js'\n`, 'packages/ai/src/gateway/cost_gate.ts', moves, exists).text ===
      `import { a } from '../guards/ai_guard_audit.js'\n`
  )
  check(
    'the importer moving re-points its own specifiers',
    rewriteSpecifiers(`import { d } from '../services/tool_executor.js'\n`, 'packages/ai/src/gateway/host_deadline.ts', moves, exists).text ===
      `import { d } from '../services/tool_executor.js'\n`
  )
  // Both ends moving is the case a one-sided patch gets wrong, and the first expectation written
  // here said `./ai_guard_audit.js`, which would have been true only if the two landed together.
  // They land in `runtime/` and `guards/`, so the answer is `../guards/`. The witness was wrong and
  // the code was right, which is the order this repository keeps having to be reminded of.
  check(
    'both moving yields a specifier derived from BOTH new homes',
    rewriteSpecifiers(`import { a } from '../isthmus/ai_guard_audit.js'\n`, 'packages/ai/src/gateway/host_deadline.ts', moves, exists).text ===
      `import { a } from '../guards/ai_guard_audit.js'\n`
  )
  check(
    'both moving INTO one directory collapses the specifier to `./`',
    rewriteSpecifiers(
      `import { a } from '../isthmus/ai_guard_audit.js'\n`,
      'packages/ai/src/gateway/host_deadline.ts',
      { ...moves, 'packages/ai/src/isthmus/ai_guard_audit.ts': 'packages/ai/src/runtime/ai_guard_audit.ts' },
      exists
    ).text === `import { a } from './ai_guard_audit.js'\n`
  )
  check(
    'a specifier at an unmoved target is left alone, byte for byte',
    rewriteSpecifiers(`import { c } from './cost_gate.js'\n`, 'packages/ai/src/gateway/tool_gate.ts', moves, exists).changed === 0
  )
  check(
    'the extension style survives the rewrite',
    rewriteSpecifiers(`import { a } from '../isthmus/ai_guard_audit'\n`, 'packages/ai/src/gateway/cost_gate.ts', moves, exists).text ===
      `import { a } from '../guards/ai_guard_audit'\n`
  )

  check(
    'a repo-rooted literal is re-pointed',
    rewriteLiterals(`'packages/ai/src/isthmus/ai_guard_audit.ts'`, 'scripts/x.mjs', moves).text ===
      `'packages/ai/src/guards/ai_guard_audit.ts'`
  )
  check(
    'a package-rooted literal is re-pointed INSIDE the package',
    rewriteLiterals(`'src/isthmus/ai_guard_audit.ts'`, 'packages/ai/tests/x.spec.ts', moves).text ===
      `'src/guards/ai_guard_audit.ts'`
  )
  check(
    'a package-rooted literal is NOT re-pointed outside the package, because sol has one too',
    rewriteLiterals(`'src/isthmus/ai_guard_audit.ts'`, 'design/sol-build/carry-ledger.json', moves).text ===
      `'src/isthmus/ai_guard_audit.ts'`
  )
  check(
    'a repo-rooted literal is not also matched by its own package-rooted tail',
    rewriteLiterals(`'packages/ai/src/isthmus/ai_guard_audit.ts'`, 'packages/ai/tests/x.spec.ts', moves).text ===
      `'packages/ai/src/guards/ai_guard_audit.ts'`
  )

  // The case this cost: a comment naming the frozen path is an argument somebody wrote, and the
  // first version of `rewriteLiterals` rewrote raw text and silently changed one.
  check(
    'a path in a COMMENT is left alone, because prose is not a specifier',
    rewriteLiterals(`// see packages/ai/src/isthmus/ai_guard_audit.ts for why\n`, 'scripts/x.mjs', moves).text ===
      `// see packages/ai/src/isthmus/ai_guard_audit.ts for why\n`
  )
  // A backtick span in a comment is markdown, not a template literal, and reading it as one rewrote
  // three comments in the boot batch.
  check(
    'a BACKTICKED path in a line comment is left alone',
    rewriteLiterals('// see `packages/ai/src/isthmus/ai_guard_audit.ts` for why\n', 'scripts/x.mjs', moves).changed === 0
  )
  check(
    'a BACKTICKED path in a block comment is left alone',
    rewriteLiterals(
      '/**\n * scans `packages/ai/src/isthmus/ai_guard_audit.ts` statically\n */\n',
      'scripts/x.mjs',
      moves
    ).changed === 0
  )
  check(
    'a real template literal is still rewritten',
    rewriteLiterals('const p = `packages/ai/src/isthmus/ai_guard_audit.ts`\n', 'scripts/x.mjs', moves).text ===
      'const p = `packages/ai/src/guards/ai_guard_audit.ts`\n'
  )
  // THE CASE THAT WAS MISSING WHEN THIS CORRUPTED A FILE. A literal whose CONTENT looks like a
  // comment is blanked by the stripper, and a scanner reading the stripped text then runs past the
  // closing quote. Nothing may change here and nothing may be lost.
  check(
    'a literal containing a comment marker survives untouched, byte for byte',
    rewriteLiterals(
      "function isComment(line) {\n  const t = line.trim()\n  return t.startsWith('//') || t.startsWith('/*')\n}\n",
      'scripts/x.mjs',
      moves
    ).text === "function isComment(line) {\n  const t = line.trim()\n  return t.startsWith('//') || t.startsWith('/*')\n}\n"
  )
  check(
    'and a real path beside such a literal is still rewritten',
    rewriteLiterals(
      "const a = '//'\nconst p = 'packages/ai/src/isthmus/ai_guard_audit.ts'\n",
      'scripts/x.mjs',
      moves
    ).text === "const a = '//'\nconst p = 'packages/ai/src/guards/ai_guard_audit.ts'\n"
  )
  check(
    'a path in a literal on the SAME line as a comment is still rewritten',
    rewriteLiterals(`const P = 'packages/ai/src/isthmus/ai_guard_audit.ts' // see packages/ai/src/isthmus/ai_guard_audit.ts\n`, 'scripts/x.mjs', moves).text ===
      `const P = 'packages/ai/src/guards/ai_guard_audit.ts' // see packages/ai/src/isthmus/ai_guard_audit.ts\n`
  )
  check(
    'markdown is not rewritten at all, because none of it is a string literal',
    rewriteLiterals(`See packages/ai/src/isthmus/ai_guard_audit.ts\n`, 'packages/ai/README.md', moves).changed === 0
  )
  // The diff that derives the ledger's pairs. These are the cases that decide whether a carried
  // body still reverses to its frozen blob after the move re-points it.
  const roundTrips = (before, after) => {
    let out = after
    const pairs = pairsFromDiff(before, after)
    for (let i = pairs.length - 1; i >= 0; i -= 1) out = out.split(pairs[i][1]).join(pairs[i][0])
    return out === before
  }

  check('an unchanged text yields no pair', pairsFromDiff('a\nb\nc\n', 'a\nb\nc\n').length === 0)
  check(
    'one changed line yields one pair that reverses it',
    roundTrips("import x from './a.js'\nconst k = 1\n", "import x from './b.js'\nconst k = 1\n")
  )
  check(
    'TWO distant changes yield two pairs rather than one covering everything between',
    changedRanges(
      ['a', 'x', 'c', 'd', 'e', 'f', 'g', 'h', 'y', 'j'],
      ['a', 'X', 'c', 'd', 'e', 'f', 'g', 'h', 'Y', 'j']
    ).length === 2
  )
  check(
    'two changes a line apart COALESCE, which is the re-wrapped import block',
    changedRanges(['a', 'x', 'c', 'y', 'e'], ['a', 'X', 'c', 'Y', 'e']).length === 1
  )
  check(
    'a reflow from one line to three reverses exactly',
    roundTrips(`import { A, B } from '../x/x.js'\nconst k = 1\n`, `import {\n  A,\n  B,\n} from '../a_long_dir/x.js'\nconst k = 1\n`)
  )
  check(
    'a reflow from three lines to one reverses exactly',
    roundTrips(`import {\n  A,\n  B,\n} from '../a_long_dir/x.js'\nconst k = 1\n`, `import { A, B } from '../x/x.js'\nconst k = 1\n`)
  )
  check(
    'a repeated line is widened with context until the pair is unique',
    roundTrips("same\nsame\nold\nsame\n", "same\nsame\nnew\nsame\n")
  )
  check(
    'a pure deletion gets context, so no pair has an empty side',
    pairsFromDiff('a\nb\nc\n', 'a\nc\n').every(([from, to]) => from !== '' && to !== '')
  )
  check(
    'a pure insertion gets context too',
    pairsFromDiff('a\nc\n', 'a\nb\nc\n').every(([from, to]) => from !== '' && to !== '')
  )
  check('a deletion still reverses', roundTrips('a\nb\nc\nd\n', 'a\nc\nd\n'))
  check('an insertion still reverses', roundTrips('a\nc\nd\n', 'a\nb\nc\nd\n'))

  // Directory literals. A scan root is a subject too, and the egress batch is what proved it.
  const tracked3 = new Set([
    'packages/ai/src/providers/a.ts',
    'packages/ai/src/providers/b.ts',
    'packages/ai/src/services/x.ts',
    'packages/ai/src/services/y.ts',
  ])
  const emptied = { 'packages/ai/src/providers/a.ts': 'packages/ai/src/egress/providers/a.ts', 'packages/ai/src/providers/b.ts': 'packages/ai/src/egress/providers/b.ts' }
  const partial = { 'packages/ai/src/services/x.ts': 'packages/ai/src/egress/x.ts' }

  check(
    'a directory every file leaves is re-pointed',
    JSON.stringify(directoryMoves(emptied, tracked3)) === JSON.stringify([['packages/ai/src/providers', 'packages/ai/src/egress/providers']])
  )
  check(
    'a directory that only HALF empties is NOT re-pointed, which would have moved 41 literals off their files',
    directoryMoves(partial, tracked3).length === 0
  )
  check(
    'a directory whose files scatter is not a rename',
    directoryMoves(
      { 'packages/ai/src/d/a.ts': 'packages/ai/src/one/a.ts', 'packages/ai/src/d/b.ts': 'packages/ai/src/two/b.ts' },
      new Set(['packages/ai/src/d/a.ts', 'packages/ai/src/d/b.ts'])
    ).length === 0
  )
  check(
    'a directory literal is rewritten in a scan root',
    rewriteLiterals(`const DIRS = ['packages/ai/src/providers']`, 'scripts/x.mjs', emptied, directoryMoves(emptied, tracked3)).text ===
      `const DIRS = ['packages/ai/src/egress/providers']`
  )
  check(
    'a FILE path is not half-rewritten by its own directory substitution',
    rewriteLiterals(`'packages/ai/src/providers/a.ts'`, 'scripts/x.mjs', emptied, directoryMoves(emptied, tracked3)).text ===
      `'packages/ai/src/egress/providers/a.ts'`
  )

  // The boot commit's case: a BUILD path must beat the directory rename that is a substring of it.
  const bootMove = {
    'packages/ai/src/routes.ts': 'packages/ai/src/boot/routes.ts',
    'packages/ai/src/routes/mount_gate.ts': 'packages/ai/src/boot/mount_gate.ts',
  }
  const bootTracked = new Set(['packages/ai/src/routes.ts', 'packages/ai/src/routes/mount_gate.ts'])
  const bootDirs = directoryMoves(bootMove, bootTracked)
  check(
    'a build path is re-pointed whole, not cut short by the `src/routes` directory rename',
    rewriteLiterals(`"./build/src/routes.js"`, 'packages/ai/package.json', bootMove, bootDirs).text ===
      `"./build/src/boot/routes.js"`
  )
  check(
    'a build declaration path is re-pointed too',
    rewriteLiterals(`"<projectFolder>/build/src/routes.d.ts"`, 'packages/ai/api-extractor.routes.json', bootMove, bootDirs).text ===
      `"<projectFolder>/build/src/boot/routes.d.ts"`
  )

  check('the ledger is denied even though it sits under design/', mayRewriteLiterals('design/ai-rebuild/ai-carry-ledger.json') === false)
  check('the mutant corpus is denied, because its location is the census spelling', mayRewriteLiterals('packages/ai/tests/@architecture/mutants/corpus/d1.mutants.ts') === false)
  check('a mutant campaign is allowed, because it plants into today’s tree', mayRewriteLiterals('design/sol-build/_evidence/round-2026-11-11/kill-egress-mutants.mjs') === true)
  check('its neighbour census is still denied', mayRewriteLiterals('design/sol-build/_evidence/carry-surface.json') === false)
  check('the frozen demand reader beside it is denied', mayRewriteLiterals('design/sol-build/demand-readers.mjs') === false)
  check('the frozen location census is denied', mayRewriteLiterals('design/ai-rebuild/round1-locations.json') === false)
  check('an analysis document is not in the allow list', mayRewriteLiterals('design/ai-rebuild/analysis/D8-companion-final.md') === false)
  check('sol’s carry census is not in the allow list', mayRewriteLiterals('design/sol-build/_evidence/carry-surface.json') === false)
  check('the wave 0 census generator is allowed by name', mayRewriteLiterals('design/ai-rebuild/build-wave0-census.mjs') === true)
  check('the package is allowed by prefix', mayRewriteLiterals('packages/ai/tests/x.spec.ts') === true)
  check('a guard is allowed by prefix', mayRewriteLiterals('scripts/check-ai-invariant-11.mjs') === true)

  console.log(`ai-move self-test: ${ran} case(s), ${failed} failure(s)`)
  return failed === 0 ? 0 : 1
}

/* ------------------------------------------------------------------ batches */

/** Wave 1's four move commits, in the order `02-module-map.md` section 5 sets. */
export const BATCHES = {
  'runtime-and-guards': {
    'packages/ai/src/exceptions/ai_exception.ts': 'packages/ai/src/runtime/ai_exception.ts',
    'packages/ai/src/gateway/host_deadline.ts': 'packages/ai/src/runtime/host_deadline.ts',
    'packages/ai/src/gateway/sse_constants.ts': 'packages/ai/src/runtime/sse_constants.ts',
    'packages/ai/src/gateway/content_parts.ts': 'packages/ai/src/runtime/content_parts.ts',
    'packages/ai/src/services/redis_keyspace.ts': 'packages/ai/src/runtime/redis_keyspace.ts',
    'packages/ai/src/services/redis_seam.ts': 'packages/ai/src/runtime/redis_seam.ts',
    'packages/ai/src/services/resilience_seam.ts': 'packages/ai/src/runtime/resilience_seam.ts',
    'packages/ai/src/sdk/contract_version.ts': 'packages/ai/src/runtime/contract_version.ts',
    'packages/ai/src/isthmus/ai_guard_registry.ts': 'packages/ai/src/guards/ai_guard_registry.ts',
    'packages/ai/src/isthmus/ai_guard_audit.ts': 'packages/ai/src/guards/ai_guard_audit.ts',
    'packages/ai/src/isthmus/ai_metric_counters.ts': 'packages/ai/src/guards/ai_metric_counters.ts',
    'packages/ai/src/isthmus/no_silent_ai_guard_allowlist.ts': 'packages/ai/src/guards/no_silent_ai_guard_allowlist.ts',
  },
  // The config spine and the nine seam contract types it is mutually recursive with. Highest fan-in
  // of the four batches: `constants.ts` alone has 73 runtime importers.
  //
  // `02-module-map.md` section 3 asks `config/` to "contain the eight-file cycle" and to import
  // nothing in the package, and MEASURED AGAINST THIS TREE both are false. The runtime import graph
  // is already acyclic: the eight-file spine and the two-file `compliance/` pair are cycles only
  // when type-only edges are counted, and the layering walker skips those. And `validate_config.ts`
  // has runtime edges into `compliance/`, `extraction/` and `guards/`, so `config/` is not a sink
  // whatever this batch does. A pure rename relabels nodes and cannot delete an edge, so neither is
  // wave 1's to fix; both are recorded for the manifest, which pins what is and carries the target
  // rules as debt that only shrinks.
  config: {
    'packages/ai/src/constants.ts': 'packages/ai/src/config/constants.ts',
    'packages/ai/src/define_config.ts': 'packages/ai/src/config/define_config.ts',
    'packages/ai/src/config_preset.ts': 'packages/ai/src/config/config_preset.ts',
    'packages/ai/src/validate_config.ts': 'packages/ai/src/config/validate_config.ts',
    'packages/ai/src/types/ai_embedding_contract.ts': 'packages/ai/src/config/ai_embedding_contract.ts',
    'packages/ai/src/types/ai_provider_contract.ts': 'packages/ai/src/config/ai_provider_contract.ts',
    'packages/ai/src/types/document_paginator.ts': 'packages/ai/src/config/document_paginator.ts',
    'packages/ai/src/types/field_predicate.ts': 'packages/ai/src/config/field_predicate.ts',
    'packages/ai/src/types/image_preparer.ts': 'packages/ai/src/config/image_preparer.ts',
    'packages/ai/src/types/model_catalog.ts': 'packages/ai/src/config/model_catalog.ts',
    'packages/ai/src/types/output_parser.ts': 'packages/ai/src/config/output_parser.ts',
    'packages/ai/src/types/reference_resolver.ts': 'packages/ai/src/config/reference_resolver.ts',
    'packages/ai/src/types/review_rule.ts': 'packages/ai/src/config/review_rule.ts',
  },
  // The egress rail: vendor adapters, wire codecs, model routing and selection, residency and
  // circuit breaking. `02-module-map.md` section 3 gives this module a boundary rule it calls a
  // FREE GUARD, that nothing under `egress/` may import a rail, a controller or `stream/`, on the
  // grounds that the property already holds and nothing pins it. Measured against the assignment:
  // it holds except for `services/residency_gate.ts`, which imports `compliance/posture.ts`. One
  // edge, and a rename cannot remove it, so the manifest records it rather than the move.
  //
  // The vendor adapters keep a directory called `providers`, now under `egress/`, which is what
  // section 4's collision guard asks for: the LLM-vendor sense of the word cannot be re-overloaded
  // by the AdonisJS sense once the only `providers/` in `src/` sits inside this rail. The root
  // `packages/ai/providers/ai_provider.ts` is the other half and moves with `boot/`.
  egress: {
    'packages/ai/src/providers/base_provider.ts': 'packages/ai/src/egress/providers/base_provider.ts',
    'packages/ai/src/providers/claude_provider.ts': 'packages/ai/src/egress/providers/claude_provider.ts',
    'packages/ai/src/providers/model_allowlist.ts': 'packages/ai/src/egress/providers/model_allowlist.ts',
    'packages/ai/src/providers/openai_compatible_embedding_provider.ts': 'packages/ai/src/egress/providers/openai_compatible_embedding_provider.ts',
    'packages/ai/src/providers/openai_compatible_provider.ts': 'packages/ai/src/egress/providers/openai_compatible_provider.ts',
    'packages/ai/src/providers/provider_constants.ts': 'packages/ai/src/egress/providers/provider_constants.ts',
    'packages/ai/src/providers/wire/anthropic_sse.ts': 'packages/ai/src/egress/wire/anthropic_sse.ts',
    'packages/ai/src/providers/wire/openai_embeddings.ts': 'packages/ai/src/egress/wire/openai_embeddings.ts',
    'packages/ai/src/providers/wire/openai_sse.ts': 'packages/ai/src/egress/wire/openai_sse.ts',
    'packages/ai/src/providers/wire/sse_frames.ts': 'packages/ai/src/egress/wire/sse_frames.ts',
    'packages/ai/src/providers/wire/stop_reason.ts': 'packages/ai/src/egress/wire/stop_reason.ts',
    'packages/ai/src/services/model_catalog.ts': 'packages/ai/src/egress/model_catalog.ts',
    'packages/ai/src/services/model_router.ts': 'packages/ai/src/egress/model_router.ts',
    'packages/ai/src/services/provider_circuit.ts': 'packages/ai/src/egress/provider_circuit.ts',
    'packages/ai/src/services/residency_gate.ts': 'packages/ai/src/egress/residency_gate.ts',
    'packages/ai/src/services/tenant_provider_selection.ts': 'packages/ai/src/egress/tenant_provider_selection.ts',
    'packages/ai/src/services/ai_provider_registry.ts': 'packages/ai/src/egress/ai_provider_registry.ts',
    'packages/ai/src/services/embedding_provider_registry.ts': 'packages/ai/src/egress/embedding_provider_registry.ts',
    'packages/ai/src/services/reroute_consent.ts': 'packages/ai/src/egress/reroute_consent.ts',
  },
  // THE THIRTEEN RAILS AND `diagnostics/`, which is section 5's fourth commit plus a module its
  // four commits never place. Section 5 lists `runtime`+`guards`, `config`, `egress` and "the
  // rails", and that covers fifteen of the eighteen modules: `diagnostics/` and `boot/` appear in
  // section 3's tables and in no commit. `diagnostics/` rides here because its fourteen doctor
  // checks are just mis-filed services. `boot/` does NOT, and the reason is risk rather than taste:
  // six of the seven published entry FILES land in it, so each one changes an `exports` target and
  // an api-extractor entry path, and that belongs in a commit a reviewer can read on its own
  // instead of underneath 102 file moves.
  //
  // TWO LANDINGS ARE GROUPED RATHER THAN FLAT, both because a flat one collided. An ace command and
  // a library module can share a basename: `utils/ai_audit_export.ts` is the helper and
  // `commands/ai_audit_export.ts` is the command that drives it, and both wanted
  // `audit/ai_audit_export.ts`. A route module is grouped for the same reason, since `retrieval/`
  // owns two of them. So a command lands at `<module>/commands/` and a route module at
  // `<module>/routes/`.
  rails: {
    'packages/ai/src/commands/ai_audit_archive.ts': 'packages/ai/src/audit/commands/ai_audit_archive.ts',
    'packages/ai/src/commands/ai_audit_export.ts': 'packages/ai/src/audit/commands/ai_audit_export.ts',
    'packages/ai/src/commands/ai_audit_replicate.ts': 'packages/ai/src/audit/commands/ai_audit_replicate.ts',
    'packages/ai/src/commands/ai_audit_verify.ts': 'packages/ai/src/audit/commands/ai_audit_verify.ts',
    'packages/ai/src/commands/ai_compliance_capabilities.ts': 'packages/ai/src/compliance/commands/ai_compliance_capabilities.ts',
    'packages/ai/src/commands/tenant_ai_purge.ts': 'packages/ai/src/compliance/commands/tenant_ai_purge.ts',
    'packages/ai/src/gateway/access_gate.ts': 'packages/ai/src/access/access_gate.ts',
    'packages/ai/src/gateway/ai_audit_controller.ts': 'packages/ai/src/audit/ai_audit_controller.ts',
    'packages/ai/src/gateway/ai_budget_controller.ts': 'packages/ai/src/cost/ai_budget_controller.ts',
    'packages/ai/src/gateway/ai_chat_controller.ts': 'packages/ai/src/chat/ai_chat_controller.ts',
    'packages/ai/src/gateway/ai_companion_controller.ts': 'packages/ai/src/companion/ai_companion_controller.ts',
    'packages/ai/src/gateway/ai_embed_controller.ts': 'packages/ai/src/retrieval/ai_embed_controller.ts',
    'packages/ai/src/gateway/ai_extract_controller.ts': 'packages/ai/src/extraction/ai_extract_controller.ts',
    'packages/ai/src/gateway/ai_feedback_controller.ts': 'packages/ai/src/extraction/ai_feedback_controller.ts',
    'packages/ai/src/gateway/ai_retrieve_controller.ts': 'packages/ai/src/retrieval/ai_retrieve_controller.ts',
    'packages/ai/src/gateway/audit_seam.ts': 'packages/ai/src/audit/audit_seam.ts',
    'packages/ai/src/gateway/audit_sinks.ts': 'packages/ai/src/audit/audit_sinks.ts',
    'packages/ai/src/gateway/companion_envelope.ts': 'packages/ai/src/companion/companion_envelope.ts',
    'packages/ai/src/gateway/companion_stream.ts': 'packages/ai/src/companion/companion_stream.ts',
    'packages/ai/src/gateway/companion_token.ts': 'packages/ai/src/companion/companion_token.ts',
    'packages/ai/src/gateway/context_builder.ts': 'packages/ai/src/retrieval/context_builder.ts',
    'packages/ai/src/gateway/cost_gate.ts': 'packages/ai/src/cost/cost_gate.ts',
    'packages/ai/src/gateway/derivation_trace.ts': 'packages/ai/src/extraction/derivation_trace.ts',
    'packages/ai/src/gateway/document_paginate.ts': 'packages/ai/src/extraction/document_paginate.ts',
    'packages/ai/src/gateway/extract_audit.ts': 'packages/ai/src/extraction/extract_audit.ts',
    'packages/ai/src/gateway/extract_registry.ts': 'packages/ai/src/extraction/extract_registry.ts',
    'packages/ai/src/gateway/extract_schema.ts': 'packages/ai/src/extraction/extract_schema.ts',
    'packages/ai/src/gateway/extract_turns.ts': 'packages/ai/src/extraction/extract_turns.ts',
    'packages/ai/src/gateway/extraction_handle.ts': 'packages/ai/src/extraction/extraction_handle.ts',
    'packages/ai/src/gateway/field_predicates.ts': 'packages/ai/src/extraction/field_predicates.ts',
    'packages/ai/src/gateway/fragment_pipeline.ts': 'packages/ai/src/stream/fragment_pipeline.ts',
    'packages/ai/src/gateway/gate_chain.ts': 'packages/ai/src/access/gate_chain.ts',
    'packages/ai/src/gateway/idempotency.ts': 'packages/ai/src/async/idempotency.ts',
    'packages/ai/src/gateway/image_gate.ts': 'packages/ai/src/images/image_gate.ts',
    'packages/ai/src/gateway/image_prepare.ts': 'packages/ai/src/images/image_prepare.ts',
    'packages/ai/src/gateway/injection_gate.ts': 'packages/ai/src/access/injection_gate.ts',
    'packages/ai/src/gateway/money.ts': 'packages/ai/src/cost/money.ts',
    'packages/ai/src/gateway/one_shot.ts': 'packages/ai/src/stream/one_shot.ts',
    'packages/ai/src/gateway/output_dlp.ts': 'packages/ai/src/extraction/output_dlp.ts',
    'packages/ai/src/gateway/output_gate.ts': 'packages/ai/src/extraction/output_gate.ts',
    'packages/ai/src/gateway/output_window.ts': 'packages/ai/src/stream/output_window.ts',
    'packages/ai/src/gateway/recording_target.ts': 'packages/ai/src/stream/recording_target.ts',
    'packages/ai/src/gateway/reference_gate.ts': 'packages/ai/src/extraction/reference_gate.ts',
    'packages/ai/src/gateway/review_gate.ts': 'packages/ai/src/extraction/review_gate.ts',
    'packages/ai/src/gateway/schema_check.ts': 'packages/ai/src/extraction/schema_check.ts',
    'packages/ai/src/gateway/semantic_cache.ts': 'packages/ai/src/cost/semantic_cache.ts',
    'packages/ai/src/gateway/sources_frame.ts': 'packages/ai/src/retrieval/sources_frame.ts',
    'packages/ai/src/gateway/sse_writer.ts': 'packages/ai/src/stream/sse_writer.ts',
    'packages/ai/src/gateway/stream_extension.ts': 'packages/ai/src/stream/stream_extension.ts',
    'packages/ai/src/gateway/structured_output.ts': 'packages/ai/src/extraction/structured_output.ts',
    'packages/ai/src/gateway/tool_confirmation.ts': 'packages/ai/src/tools/tool_confirmation.ts',
    'packages/ai/src/gateway/tool_gate.ts': 'packages/ai/src/tools/tool_gate.ts',
    'packages/ai/src/gateway/tool_input.ts': 'packages/ai/src/tools/tool_input.ts',
    'packages/ai/src/gateway/tool_loop.ts': 'packages/ai/src/tools/tool_loop.ts',
    'packages/ai/src/jobs/ai_batch_job.ts': 'packages/ai/src/async/ai_batch_job.ts',
    'packages/ai/src/jobs/ai_ingestion_job.ts': 'packages/ai/src/async/ai_ingestion_job.ts',
    'packages/ai/src/routes/operations/audit.ts': 'packages/ai/src/audit/routes/audit.ts',
    'packages/ai/src/routes/operations/budget.ts': 'packages/ai/src/cost/routes/budget.ts',
    'packages/ai/src/routes/operations/chat.ts': 'packages/ai/src/chat/routes/chat.ts',
    'packages/ai/src/routes/operations/companion.ts': 'packages/ai/src/companion/routes/companion.ts',
    'packages/ai/src/routes/operations/embed.ts': 'packages/ai/src/retrieval/routes/embed.ts',
    'packages/ai/src/routes/operations/extract.ts': 'packages/ai/src/extraction/routes/extract.ts',
    'packages/ai/src/routes/operations/retrieve.ts': 'packages/ai/src/retrieval/routes/retrieve.ts',
    'packages/ai/src/services/action_ledger.ts': 'packages/ai/src/tools/action_ledger.ts',
    'packages/ai/src/services/ai_audit_anomaly_watcher.ts': 'packages/ai/src/audit/ai_audit_anomaly_watcher.ts',
    'packages/ai/src/services/ai_audit_check.ts': 'packages/ai/src/diagnostics/ai_audit_check.ts',
    'packages/ai/src/services/ai_audit_reader.ts': 'packages/ai/src/audit/ai_audit_reader.ts',
    'packages/ai/src/services/ai_audit_replicator.ts': 'packages/ai/src/audit/ai_audit_replicator.ts',
    'packages/ai/src/services/ai_audit_writer.ts': 'packages/ai/src/audit/ai_audit_writer.ts',
    'packages/ai/src/services/ai_budget_check.ts': 'packages/ai/src/diagnostics/ai_budget_check.ts',
    'packages/ai/src/services/ai_companion_check.ts': 'packages/ai/src/diagnostics/ai_companion_check.ts',
    'packages/ai/src/services/ai_compliance_check.ts': 'packages/ai/src/diagnostics/ai_compliance_check.ts',
    'packages/ai/src/services/ai_compliance_controls.ts': 'packages/ai/src/compliance/ai_compliance_controls.ts',
    'packages/ai/src/services/ai_compliance_policy_check.ts': 'packages/ai/src/diagnostics/ai_compliance_policy_check.ts',
    'packages/ai/src/services/ai_compliance_service.ts': 'packages/ai/src/compliance/ai_compliance_service.ts',
    'packages/ai/src/services/ai_cost_budget_check.ts': 'packages/ai/src/diagnostics/ai_cost_budget_check.ts',
    'packages/ai/src/services/ai_embedding_binding_check.ts': 'packages/ai/src/diagnostics/ai_embedding_binding_check.ts',
    'packages/ai/src/services/ai_endpoint_check.ts': 'packages/ai/src/diagnostics/ai_endpoint_check.ts',
    'packages/ai/src/services/ai_injection_check.ts': 'packages/ai/src/diagnostics/ai_injection_check.ts',
    'packages/ai/src/services/ai_membership_gate_check.ts': 'packages/ai/src/diagnostics/ai_membership_gate_check.ts',
    'packages/ai/src/services/ai_memory_check.ts': 'packages/ai/src/diagnostics/ai_memory_check.ts',
    'packages/ai/src/services/ai_provider_circuit_check.ts': 'packages/ai/src/diagnostics/ai_provider_circuit_check.ts',
    'packages/ai/src/services/ai_rate_limiter.ts': 'packages/ai/src/cost/ai_rate_limiter.ts',
    'packages/ai/src/services/ai_retrieval_gate_check.ts': 'packages/ai/src/diagnostics/ai_retrieval_gate_check.ts',
    'packages/ai/src/services/ai_tools_check.ts': 'packages/ai/src/diagnostics/ai_tools_check.ts',
    'packages/ai/src/services/audit_replication.ts': 'packages/ai/src/audit/audit_replication.ts',
    'packages/ai/src/services/batch_offload.ts': 'packages/ai/src/async/batch_offload.ts',
    'packages/ai/src/services/companion_bus.ts': 'packages/ai/src/companion/companion_bus.ts',
    'packages/ai/src/services/companion_limiter.ts': 'packages/ai/src/companion/companion_limiter.ts',
    'packages/ai/src/services/companion_session.ts': 'packages/ai/src/companion/companion_session.ts',
    'packages/ai/src/services/conversation_memory_service.ts': 'packages/ai/src/chat/conversation_memory_service.ts',
    'packages/ai/src/services/embedding_binding.ts': 'packages/ai/src/retrieval/embedding_binding.ts',
    'packages/ai/src/services/embedding_ingestion_service.ts': 'packages/ai/src/retrieval/embedding_ingestion_service.ts',
    'packages/ai/src/services/extraction_feedback.ts': 'packages/ai/src/extraction/extraction_feedback.ts',
    'packages/ai/src/services/ingestion_offload.ts': 'packages/ai/src/async/ingestion_offload.ts',
    'packages/ai/src/services/ingestion_queue.ts': 'packages/ai/src/async/ingestion_queue.ts',
    'packages/ai/src/services/retrieval_service.ts': 'packages/ai/src/retrieval/retrieval_service.ts',
    'packages/ai/src/services/task_requirements.ts': 'packages/ai/src/async/task_requirements.ts',
    'packages/ai/src/services/tenant_liveness_watcher.ts': 'packages/ai/src/access/tenant_liveness_watcher.ts',
    'packages/ai/src/services/tool_executor.ts': 'packages/ai/src/tools/tool_executor.ts',
    'packages/ai/src/services/vector_store_service.ts': 'packages/ai/src/retrieval/vector_store_service.ts',
    'packages/ai/src/utils/ai_audit_export.ts': 'packages/ai/src/audit/ai_audit_export.ts',
  },
  // `boot/`, and the published entry FILES. Section 3 gives this module "everything that runs once:
  // the Adonis service provider, the mount gate, `routes.ts`, the public barrel, the command
  // registry", and section 9 decision 1 recommends it absorb `packages/ai/providers/ai_provider.ts`,
  // which also finishes section 4's collision guard: after this there is no directory named
  // `providers` anywhere outside `egress/`.
  //
  // IT IS ITS OWN COMMIT BECAUSE SIX OF THE SEVEN PUBLISHED ENTRY FILES ARE IN IT. Every one changes
  // an `exports` target and an api-extractor entry path, so the published surface's PLUMBING moves
  // even though no subpath does: a host still writes `@adonisjs-lasagna/ai/routes` and still gets
  // the same declarations. `commands.json` travels with `main.ts` because `main.ts` reads it through
  // `new URL('./commands.json', import.meta.url)`, so the two cannot be separated.
  //
  // `tools.ts` and `jobs/index.ts` land as their rails' barrels rather than in `boot/`: section 3
  // gives the public tool helpers to `tools/` and the job entry points to `async/`, and a barrel
  // belongs to the module it publishes.
  boot: {
    'packages/ai/src/index.ts': 'packages/ai/src/boot/index.ts',
    'packages/ai/src/routes.ts': 'packages/ai/src/boot/routes.ts',
    'packages/ai/src/routes/mount_gate.ts': 'packages/ai/src/boot/mount_gate.ts',
    'packages/ai/src/commands/main.ts': 'packages/ai/src/boot/main.ts',
    'packages/ai/src/commands/commands.json': 'packages/ai/src/boot/commands.json',
    'packages/ai/src/tools.ts': 'packages/ai/src/tools/index.ts',
    'packages/ai/src/jobs/index.ts': 'packages/ai/src/async/index.ts',
    'packages/ai/providers/ai_provider.ts': 'packages/ai/src/boot/ai_provider.ts',
  },
}

function main(argv) {
  if (argv.includes('--self-test')) return selfTest()
  const at = argv.indexOf('--batch')
  const name = at === -1 ? undefined : argv[at + 1]
  if (!name || BATCHES[name] === undefined) {
    console.error(`ai-move: name a batch with --batch. Known: ${Object.keys(BATCHES).join(', ')}`)
    return 2
  }
  return applyBatch(BATCHES[name], argv.includes('--dry-run'))
}

if (import.meta.main) process.exit(main(process.argv.slice(2)))
