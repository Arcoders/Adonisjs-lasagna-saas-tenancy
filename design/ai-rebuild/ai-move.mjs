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

/** `true` when a package-rooted tail in this file means the AI package. */
export function pkgRootedMeansAi(rel) {
  return PKG_ROOTED_ALLOW.some((allow) => rel.startsWith(allow))
}

/** `true` when this file's path literals may be rewritten. */
export function mayRewriteLiterals(rel) {
  if (LITERAL_DENY.some((deny) => rel === deny)) return false
  return LITERAL_ALLOW.some((allow) => (allow.endsWith('/') ? rel.startsWith(allow) : rel === allow))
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
export function rewriteLiterals(text, rel, moves) {
  const isSource = /\.(?:ts|mts|mjs|js|cjs)$/.test(rel)
  const isJson = rel.endsWith('.json')
  if (!isSource && !isJson) return { text, changed: 0 }

  const inAi = pkgRootedMeansAi(rel)
  const substitutions = []
  for (const [oldRel, newRel] of Object.entries(moves)) {
    substitutions.push([oldRel, newRel, false])
    if (inAi) substitutions.push([oldRel.slice(`${PKG}/`.length), newRel.slice(`${PKG}/`.length), true])
  }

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
  const literals = stringLiteralsOf(text)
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

  // Every tracked text file is a candidate, because a specifier or a literal can be anywhere. The
  // two rewrites are reported separately so a surprise in either is visible in the summary.
  const edits = []
  const skipped = []
  for (const rel of tracked) {
    const at = join(ROOT, rel)
    if (!existsSync(at)) continue
    let text
    try {
      text = readFileSync(at, 'utf8')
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
      const result = rewriteLiterals(next, rel, moves)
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
    writeFileSync(join(ROOT, target), edit.next)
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
  const ledger = updateLedgerForMove()
  console.log(`  carry ledger: ${ledger.rows} row(s) gained a pair, ${ledger.pairs} pair(s) in all`)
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
export function updateLedgerForMove(root = ROOT) {
  const at = join(root, 'design', 'ai-rebuild', 'ai-carry-ledger.json')
  const ledger = JSON.parse(readFileSync(at, 'utf8'))
  const renames = JSON.parse(readFileSync(join(root, 'design', 'ai-rebuild', 'ai-renames.json'), 'utf8')).rows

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
  for (const [key, row] of Object.entries(ledger)) {
    if (declared.has(key)) continue
    const today = renames[row.to] ?? row.to
    let before
    try {
      before = execFileSync('git', ['-C', root, 'show', `HEAD:${row.to}`], { maxBuffer: 1 << 28 }).toString('utf8')
    } catch {
      continue
    }
    const after = existsSync(join(root, today)) ? readFileSync(join(root, today), 'utf8') : null
    if (after === null || after === before) continue

    const oldSpecs = specifiersOf(before)
    const newSpecs = specifiersOf(after)
    if (oldSpecs.length !== newSpecs.length) {
      throw new Error(`${row.to}: the move changed the NUMBER of specifiers, which a rename cannot do`)
    }

    const rewrites = row.rewrites ?? []
    let changedHere = 0
    // Idempotent on purpose: a second run over the same move must not append a duplicate pair, so
    // an exact pair already present is a no-op rather than a match on its old side.
    const record = (from, to) => {
      if (from === to) return
      if (rewrites.some((pair) => pair[0] === from && pair[1] === to)) return
      const existing = rewrites.find((pair) => pair[1] === from)
      if (existing) existing[1] = to
      else rewrites.push([from, to])
      changedHere += 1
    }

    // THE QUOTES ARE PART OF THE PAIR, and leaving them off turned rule 5 red on 164 rows. That
    // rule decides "confined to a specifier" by blanking every QUOTED literal and comparing what is
    // left, so a bare `../isthmus/x.js` to `../guards/x.js` pair reads as a change to live code. The
    // carry's own pairs carry their quotes for the same reason, so this follows the convention the
    // ledger already had rather than inventing one.
    for (let i = 0; i < oldSpecs.length; i += 1) {
      const q = oldSpecs[i].quote
      record(`${q}${oldSpecs[i].spec}${q}`, `${q}${newSpecs[i].spec}${q}`)
    }

    // PATH LITERALS ARE THE SECOND KIND, and they were found by a red run rather than foreseen.
    // Four architecture specs pin a module by a repo-rooted string rather than by importing it, so
    // the move changed a carried body outside any specifier. Rule 5 still passes them, because what
    // it actually judges is a change confined to a STRING LITERAL and a path literal is one, but
    // rule 1 is red until the pair is recorded. The same old-side argument holds: where the carry
    // left a literal alone, the pre-move text is the frozen text.
    for (const [from, to] of Object.entries(renames)) {
      const pkgFrom = from.startsWith('packages/ai/') ? from.slice('packages/ai/'.length) : null
      const pkgTo = to.startsWith('packages/ai/') ? to.slice('packages/ai/'.length) : null
      // The package-rooted tail is only its own occurrence when it is NOT the tail of a repo-rooted
      // one, which is the same lookbehind `rewriteLiterals` applies. Without it the four specs that
      // pin a module by `'packages/ai/src/...'` each reported their own quoted literal as an
      // unquoted occurrence of its suffix, which is a diagnostic inventing a failure.
      const variants = pkgFrom && pkgTo ? [[from, to, false], [pkgFrom, pkgTo, true]] : [[from, to, false]]
      for (const [a, b, isTail] of variants) {
        for (const literal of enclosingLiteralsOf(before, a, isTail)) {
          record(literal, literal.split(a).join(b))
        }
        if (unquotedOccurrence(before, a, isTail)) {
          unquoted.push(`${row.to}: the path ${a} occurs outside a string literal, so the move reaches past one`)
        }
      }
    }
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
  check(
    'a path in a literal on the SAME line as a comment is still rewritten',
    rewriteLiterals(`const P = 'packages/ai/src/isthmus/ai_guard_audit.ts' // see packages/ai/src/isthmus/ai_guard_audit.ts\n`, 'scripts/x.mjs', moves).text ===
      `const P = 'packages/ai/src/guards/ai_guard_audit.ts' // see packages/ai/src/isthmus/ai_guard_audit.ts\n`
  )
  check(
    'markdown is not rewritten at all, because none of it is a string literal',
    rewriteLiterals(`See packages/ai/src/isthmus/ai_guard_audit.ts\n`, 'packages/ai/README.md', moves).changed === 0
  )
  check('the ledger is denied even though it sits under design/', mayRewriteLiterals('design/ai-rebuild/ai-carry-ledger.json') === false)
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
