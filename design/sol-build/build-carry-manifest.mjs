#!/usr/bin/env node
/**
 * Generates CARRY-MANIFEST.md: every file wave 2 has to decide about, with where it lands, which
 * sol entry publishes it, and whether it is carried, rewritten or dropped.
 *
 * WHY IT EXISTS, AND WHY `CROSSWALK.md` IS NOT IT.
 * `DECISION-2026-09-19-greenfield-execution.md` section E measured the hole and named this table as
 * the answer. `04-crosswalk.md` maps the 157 symbols a production consumer imports; the frozen
 * package holds 368 carriable files, of which 106 declare a symbol that map places and 262 have no
 * guidance of any kind. Those two numbers read 86 and 260 until 2026-09-24, when the count stopped
 * ignoring the files whose symbols the table sends OUT of the package. So decision 2's phrase "following `04-crosswalk.md`'s placement map" named
 * an artefact covering a fifth of the job, and the other four fifths were a set of decisions nobody
 * had written down. `CROSSWALK.md` stays exactly what it is; this table is per FILE and the two
 * answer different questions.
 *
 * THE UNROWED COUNT IS THE POINT OF THE FIRST COMMIT. It lands at 368 with an empty map, which is
 * the honest state: every file is a decision nobody has taken. It only shrinks, the same discipline
 * `invariant-debt.json`, `anchor-debt.json` and `build-abi-partition.mjs`'s `UNOWNED_CEILING`
 * already use here, and the rule wave 2 inherits is that it reaches ZERO before the first file is
 * carried. A carry that starts with rows missing is a carry whose gaps are discovered one compile
 * error at a time, which is how the tree this replaces came to hold 120 files nothing imports.
 *
 * WHAT IS BY HAND AND WHAT IS MEASURED. `PLACEMENT` below is by hand: every row is a decision. The
 * subject it is taken over is measured, and it is `_evidence/carry-surface.json`, a census of the
 * package frozen at `e861abd` that no run of this generator can reach. That split is forced rather
 * than chosen: `check-generators-honour-check.mjs` runs every generator with no arguments in a
 * scratch tree holding `design/` and `scripts/`, so a generator that walked the frozen monorepo
 * would fail that gate in CI and pass on one machine.
 *
 * THE ENTRY SET IS READ FROM THE DOCUMENT THAT OWNS IT rather than retyped here. `03-abi.md`
 * section 3 is where sol's entry points are decided, and the set changed under three committed
 * records that went on saying seventeen and eighteen: `20-execution.md` still says it in three
 * places and `22-manifest.md` in one. A copy here would have been the fifth place to correct.
 *
 * WHAT IT CANNOT TELL. Whether a placement is RIGHT. It checks that a row names a file that exists,
 * an entry that exists, a verdict inside a closed set, a destination inside sol and claimed by no
 * other file, and a destination `anchor-debt.json` does not give to a wave BEFORE the carry. It cannot tell whether
 * `src/services/tenant_service.ts` belongs at the path somebody typed beside it, and no gate here
 * can: that is what the review of the second commit is for.
 *
 * Run:    node design/sol-build/build-carry-manifest.mjs
 * Check:  node design/sol-build/build-carry-manifest.mjs --check
 * Test:   node design/sol-build/build-carry-manifest.mjs --self-test
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs'

/**
 * A committed input, or a refusal that names it and says how it is made.
 *
 * `readFileSync` on an absent census died on a raw `node:fs` stack with exit 1, which this
 * bundle reads as a finding rather than as a missing file, and the census is exactly the file a
 * person without the frozen monorepo does not have. Found by the executor lens of the closing
 * round of 2026-09-21; `build-abi-partition.mjs` carried the same shape and is repaired with it.
 */
function required(path, how) {
  if (existsSync(path)) return readFileSync(path, 'utf8')
  console.error(`${path} is not here, and this generator is a pure function of it. ${how}`)
  process.exit(1)
}

const CENSUS = 'design/sol-build/_evidence/carry-surface.json'
const ABI = 'design/sol-build/03-abi.md'
const ANCHORS = 'design/sol-build/anchor-debt.json'
const CROSSWALK = 'design/sol-build/CROSSWALK.md'
const OUT = 'design/sol-build/CARRY-MANIFEST.md'

/**
 * The closed set of verdicts. A row naming anything else is a violation, not a fifth verdict.
 *
 * `departs` IS THE FOURTH AND IT WAS TAKEN BY THE USER ON 2026-09-22, over a set of three that had
 * said "a row naming anything else is a violation, not a fourth verdict". The three folded two
 * different decisions into `dropped`, whose legend reads "Nothing lands. The file's absence is the
 * decision": a file nothing needs any more, and a file that lands in one of the seven packages wave
 * 10 builds. Roughly sixty rows are the second kind and twenty of them are decided outright by
 * `CROSSWALK.md`, which already sends their symbols to `@adonisjs-lasagna/metrics` and its
 * siblings. That is `01-diagnosis.md`'s R6 shape, an absence conflated with a value, committed
 * inside the instrument built to keep it out, and the cost of leaving it was that wave 10 would
 * re-derive `02-boundary.md`'s membership test from nothing: its section names seven packages and
 * says nowhere that their code comes from the frozen tree.
 */
export const VERDICTS = ['carried', 'rewritten', 'dropped', 'departs']

/**
 * The packages a `departs` row may name, which is the set wave 10 builds.
 *
 * `20-execution.md`'s wave 10 reads "`metrics`, `webhooks`, `branding`, `feature-flags`,
 * `impersonation`, `compliance`, plus the `quotas` engine as a seventh package", and
 * `02-boundary.md` section 5 is where each of the seven was decided against the membership test.
 * The list is written here because neither sentence is machine readable, and {@link validate}
 * holds it against `CROSSWALK.md`: every package that table sends a symbol to must appear here, so
 * a satellite added to the design and not to this constant is a red run rather than a quiet one.
 */
export const SATELLITES = [
  '@adonisjs-lasagna/branding',
  '@adonisjs-lasagna/compliance',
  '@adonisjs-lasagna/feature-flags',
  '@adonisjs-lasagna/impersonation',
  '@adonisjs-lasagna/metrics',
  '@adonisjs-lasagna/quotas',
  '@adonisjs-lasagna/webhooks',
]

/** The word a row uses when sol publishes the file from no entry at all. */
export const UNPUBLISHED = 'unpublished'

/** Everything a carried file lands under. A destination outside it is not sol's to write. */
export const DESTINATION_ROOT = 'packages/sol/'

/** The wave that carries. A destination `anchor-debt.json` gives to another wave is a contradiction. */
export const CARRY_WAVE = 2

/**
 * Where each file of the frozen package lands, as `path: [destination, entry, verdict]`.
 *
 * Every row is a decision and there are 368 of them to take. `entry` is a sol entry point from
 * `03-abi.md` section 3, or {@link UNPUBLISHED} when sol ships the file without publishing it.
 * `destination` is a path under `packages/sol/`, or the empty string for a `dropped` row, which is
 * the one verdict that has no destination.
 */
export const PLACEMENT = {}

/**
 * Files with no row in {@link PLACEMENT}.
 *
 * It only shrinks. Lower it in the same commit as the rows that close the gap, and never raise it:
 * a rise means a file reached the census with nobody deciding what happens to it.
 */
export const UNROWED_CEILING = 368

/**
 * The number of entry points `03-abi.md` section 3 must yield, exactly.
 *
 * A parse that stops matching reports an empty set, every row's entry then reads as unknown, and
 * the run is red for a reason that has nothing to do with the manifest. That is loud, which is the
 * right failure, and this count is what makes a QUIET version of it impossible: a table reworded so
 * that fifteen of nineteen rows still match would otherwise pass while four real entries were
 * refused. It moves in the same commit as a decision that adds or removes an entry.
 *
 * IT BINDS IN BOTH DIRECTIONS SINCE 2026-09-29, and it was a floor until then. The closing round over
 * the rule that holds crosswalk destinations against this set added a table of deleted entries to
 * `03-abi.md`, a table the document could plausibly carry, and watched `/internal` come back as an
 * entry: the set grew to twenty-two, a floor of nineteen said nothing, and the defect the rule was
 * written for passed it. The reader below is now scoped to its table as well, and this is the second
 * half, the one that still holds if the table's header is ever repeated. `PINNED_FLOOR` in
 * `check-evidence-corpus.mjs` took the same step on 2026-09-28 for the same reason.
 */
export const ENTRY_FLOOR = 19

/**
 * The number of placed symbols `CROSSWALK.md` must yield, exactly.
 *
 * Without it the cross-check against that table is inert the moment the table is emptied or its
 * row shape changes: `destinationsFor` returns nothing for every file, no row can contradict
 * anything, and the run is green over a rule that checked nothing. Same argument as
 * {@link ENTRY_FLOOR} and the same discipline: it moves in the commit that moves the table.
 *
 * AND IT BINDS BOTH WAYS for the reason {@link ENTRY_FLOOR} does. It was 157 and a floor while the
 * table held 165, so eight rows could stop being read with nothing reporting it, and the closing round
 * of 2026-09-29 produced one such row: a placement with an empty entry rendered a `To` cell the reader
 * skips, and the count fell to 164 inside a floor of 157. `build-crosswalk.mjs` refuses to render that
 * row since the same day, and this is what still notices a row the reader cannot parse.
 */
export const CROSSWALK_FLOOR = 165

/**
 * Sol's entry points, read from the table in `03-abi.md` section 3, and from nothing else in it.
 *
 * The first cell of every row of that table is the entry in a backtick span, and every entry is
 * either `.` or starts with a slash. The alternative to reading it was a copy of the list, and a copy
 * is what left three committed records saying seventeen after the set reached nineteen.
 *
 * SCOPED TO THE TABLE SINCE 2026-09-29. This matched that row shape anywhere in the document, on the
 * ground that nothing else in it had the shape. That was a fact about the document's current prose and
 * not a property of the reader, and the closing round broke it with one realistic edit: a table of the
 * entries sol deletes, under section 3's paragraph that deletes them, put `/internal` back in the set,
 * and the rule holding crosswalk destinations against this set then let through the exact defect it was
 * written to catch. The rows read are the ones under the header `| Entry | What it carries |`, up to the
 * first line that is not a table row; a document with no such header yields nothing, which the count
 * above turns into a red run rather than an empty set nobody notices.
 */
export function entriesFrom(abi) {
  const out = []
  const lines = abi.split(/\r?\n/)
  const header = lines.findIndex((l) => /^\|\s*Entry\s*\|\s*What it carries\s*\|/.test(l))
  if (header < 0) return out
  for (let i = header + 2; i < lines.length && lines[i].startsWith('|'); i++) {
    const m = /^\|\s*`(\.|\/[a-z0-9_/-]+)`\s*\|/.exec(lines[i])
    if (m && !out.includes(m[1])) out.push(m[1])
  }
  return out
}

/** Every `packages/sol/` path `anchor-debt.json` has already given to a wave, mapped to that wave. */
export function anchorWaves(debt) {
  const out = new Map()
  for (const [key, value] of Object.entries(debt.unbuilt ?? {})) {
    const path = key.split('|').pop()
    const wave = /^wave\s+(\d+)/.exec(String(value))
    if (path && wave) out.set(path, Number(wave[1]))
  }
  return out
}

/**
 * What core does with a file today, as one of five words plus its evidence.
 *
 * The five are a closed vocabulary over the two reachability questions `carry-surface.mjs`
 * measures plus the third kind of reach neither of them sees. `internal` and `orphan` are the ones
 * worth separating: both are unpublished, and conflating them is how a carry drops a file that
 * eleven others import.
 *
 * `chained` IS THE FIFTH AND IT WAS FOLDED INTO `orphan` UNTIL 2026-09-22. A file reached only
 * because a module `commands.json` names imports it was reached by nothing as far as this column
 * was concerned, which is the same conflation one level down: five files sat in the word a carry
 * reads as dead code. The census gained `namedReach` and this reads it, so the distinction is a
 * measurement rather than a reviewer's memory.
 */
export function reachOf(file) {
  if (file.publishedBy.length > 0) return { kind: 'published', detail: file.publishedBy.map((e) => `\`${e}\``).join(', ') }
  if (file.namedBy !== null) return { kind: 'named', detail: `by \`${file.namedBy}\`` }
  if (file.imports > 0) return { kind: 'internal', detail: `${file.imports} entr${file.imports === 1 ? 'y' : 'ies'} import it` }
  const chain = file.namedReach ?? []
  if (chain.length > 0) {
    return {
      kind: 'chained',
      detail: `only through ${chain.length} named file${chain.length === 1 ? '' : 's'}, one of them \`${chain[0]}\``,
    }
  }
  return { kind: 'orphan', detail: 'nothing reaches it' }
}

/**
 * Where `CROSSWALK.md` sends each symbol, read from the generated table rather than from the
 * generator that writes it.
 *
 * The table is committed and `build-crosswalk.mjs --check` is in the cadence, so reading it here is
 * reading a guarded artefact. The alternative was parsing the generator's source, because its map
 * sits inside `if (import.meta.main)` and cannot be imported, and a gate that parses another gate's
 * source is a gate that goes quiet the day somebody reformats it.
 */
export function crosswalkDestinations(crosswalk) {
  const out = new Map()
  for (const m of crosswalk.matchAll(/^\| `([^`]+)` \| (?:value|type) \| `[^`]*` \| `([^`]+)` \|/gm)) {
    out.set(m[1], m[2])
  }
  return out
}

/**
 * The destinations `CROSSWALK.md` already gives to the symbols one file declares, split into sol's
 * entry points and the satellite packages that leave.
 *
 * WHY THIS IS A RULE AND NOT A NOTE. `CROSSWALK.md` and this manifest are two committed artefacts
 * deciding the same thing at two granularities, symbol and file, and nothing held them against each
 * other. A row placing `src/types/config.ts` at `/models` would contradict four rows of the
 * crosswalk and both files would read correctly on their own.
 *
 * AND THE SPLIT CASE IS REAL, AGAINST A COMMITTED FINDING. Finding 46 of the closing round of
 * 2026-09-19 reads "The mechanism needs at least one source file whose exports land in two
 * different sol entries, and the finding shows none", and it was reached by reading one barrel.
 * Measured on 2026-09-21 over this census and that table there are three: `src/types/config.ts` to
 * `/types` and `/observability`, `src/services/hook_registry.ts` to `/types` and `/sdk`, and
 * `src/services/quota_service.ts` to `/metering` and to the departing quota engine, which is the
 * harder case because it crosses the package boundary rather than an entry point. A split is not a
 * violation: a file can land once and be re-exported from two barrels. What is a violation is a row
 * naming a destination the crosswalk gives to none of its symbols.
 */
export function destinationsFor(file, placed) {
  const entries = new Set()
  const leaving = new Set()
  for (const symbol of file.declares) {
    const to = placed.get(symbol)
    if (to === undefined) continue
    if (to.startsWith('.') || to.startsWith('/')) entries.add(to)
    else leaving.add(to)
  }
  return { entries, leaving }
}

/**
 * Files of the census with no row in the map.
 *
 * ONE definition, because `validate` and `summarise` each had their own and they were not the same
 * arithmetic: one counted census files without a row, the other counted the census minus the rows
 * that name a census file. They agree only while every row names a real file, which is the one
 * condition `validate` exists to check, so the gate and the number it prints would have disagreed
 * exactly when something was wrong.
 */
export function unrowedCount(files, placement) {
  return files.filter((f) => !Object.hasOwn(placement, f.path)).length
}

/** Every rule this generator enforces, pure so the self-test plants each one against an input. */
export function validate({ files, entries, placement, anchors = new Map(), placed = new Map(), ceiling = UNROWED_CEILING, entryFloor = ENTRY_FLOOR, crosswalkFloor = CROSSWALK_FLOOR }) {
  const v = []
  const known = new Map(files.map((f) => [f.path, f]))

  if (files.length === 0) {
    v.push('the carry census holds no file, so every number below is a zero nobody measured')
  }
  if (entries.length !== entryFloor) {
    v.push(
      entries.length < entryFloor
        ? `03-abi.md section 3 yields ${entries.length} entry points, below the declared ${entryFloor}. ` +
            `Either an entry was removed by a decision, in which case move ENTRY_FLOOR in that commit, or ` +
            `the table was reworded out of this generator's reach and every row's entry is now unchecked`
        : `03-abi.md section 3 yields ${entries.length} entry points, above the declared ${entryFloor}. ` +
            `Either an entry was added by a decision, in which case move ENTRY_FLOOR in that commit, or ` +
            `the reader is taking rows that are not entries, and a destination nobody publishes now passes`
    )
  }

  if (placed.size !== crosswalkFloor) {
    v.push(
      placed.size < crosswalkFloor
        ? `CROSSWALK.md yields ${placed.size} placed symbols, below the declared ${crosswalkFloor}. Either ` +
            `the table shrank by a decision, in which case move CROSSWALK_FLOOR in that commit, or rows ` +
            `stopped being readable and are no longer checked against anything`
        : `CROSSWALK.md yields ${placed.size} placed symbols, above the declared ${crosswalkFloor}. Move ` +
            `CROSSWALK_FLOOR in the commit that grew the table, so a row lost later is a count that moves`
    )
  }

  // {@link SATELLITES} is a hand-written list of what two committed sentences decided, and this is
  // what keeps it from going stale in silence: every package `CROSSWALK.md` sends a symbol to has
  // to be on it. A satellite added to the design and not here would otherwise make every row that
  // departs to it read as naming a package wave 10 does not build.
  for (const to of new Set([...placed.values()].filter((d) => !d.startsWith('.') && !d.startsWith('/')))) {
    if (!SATELLITES.includes(to)) {
      v.push(
        `CROSSWALK.md sends symbols to ${to}, which is not in this generator's SATELLITES. Either a ` +
          `satellite was added to the design and not here, in which case add it in that commit, or ` +
          `the table names a package wave 10 does not build`
      )
    }
  }

  // THE OTHER HALF OF THE SAME RULE, and it was missing until 2026-09-29. The loop above holds every
  // destination that is a package against SATELLITES and let every destination beginning with `.` or
  // `/` through unread, on the assumption that such a string is an entry point. It is only a string.
  // The re-derivation of the demand census on 2026-09-28 placed `createResolverStateBaseline` and
  // `validateResolvedHostIsPublic` at `/internal`, an entry `03-abi.md` section 3 deletes in a
  // paragraph of its own, and every gate stayed green: this one read the table and trusted the prefix,
  // and the only symptom was a row two rules downstream disagreeing with a destination nobody had
  // questioned. A symbol placed at an entry sol does not have is a symbol no consumer can reach.
  for (const to of new Set([...placed.values()].filter((d) => d.startsWith('.') || d.startsWith('/')))) {
    if (!entries.includes(to)) {
      v.push(
        `CROSSWALK.md places symbols at ${to}, which is not an entry point of 03-abi.md section 3. ` +
          `A consumer re-pointed there reaches nothing, so either the owner map in build-crosswalk.mjs ` +
          `names the wrong entry or 03-abi.md gained an entry this table has not been told about`
      )
    }
  }

  const claimed = new Map()
  for (const [path, row] of Object.entries(placement).sort()) {
    const [to, entry, verdict] = row
    if (!known.has(path)) {
      v.push(`${path} has a row and is not in the census, so it names a file the frozen package does not hold`)
    }
    if (!VERDICTS.includes(verdict)) {
      v.push(`${path} is ${verdict}, which is not one of ${VERDICTS.join(', ')}`)
    }
    if (entry !== UNPUBLISHED && !entries.includes(entry)) {
      v.push(`${path} publishes from ${entry}, which is not an entry point of 03-abi.md section 3 and is not ${UNPUBLISHED}`)
    }

    // The crosswalk, held against this table. See `destinationsFor`.
    const file = known.get(path)
    if (file) {
      const { entries: says, leaving: leaves } = destinationsFor(file, placed)
      if (says.size > 0 && !says.has(entry)) {
        v.push(
          `${path} is given ${entry} here and CROSSWALK.md sends the symbols it declares to ` +
            `${[...says].sort().join(', ')}. Two committed artefacts then place the same code in two ` +
            `places, and each reads correctly on its own`
        )
      }
      // The same rule on the other side of the boundary. A row that departs to one package while
      // the crosswalk sends that file's symbols to a different one is the same two artefacts
      // disagreeing, and it decides which package wave 10 has to hold the code.
      if (verdict === 'departs' && leaves.size > 0 && !leaves.has(to)) {
        v.push(
          `${path} departs to ${to} here and CROSSWALK.md sends the symbols it declares to ` +
            `${[...leaves].sort().join(', ')}. Wave 10 then has two answers about which package holds it`
        )
      }
    }
    if (verdict === 'dropped') {
      if (to !== '') v.push(`${path} is dropped and names the destination ${to}. A dropped file lands nowhere`)
      if (entry !== UNPUBLISHED) v.push(`${path} is dropped and publishes from ${entry}. A dropped file publishes nothing`)
    } else if (verdict === 'departs') {
      // A departing row names a PACKAGE and not a path, because wave 10 has not decided any of
      // those packages' layouts and a path here would be this table inventing one. What it must
      // name is which of the seven receives the file, so that the extraction has a ledger.
      if (!SATELLITES.includes(to)) {
        v.push(
          `${path} departs to ${to || 'nowhere'}, which is not one of the packages wave 10 builds: ` +
            `${SATELLITES.join(', ')}. A file that leaves sol leaves for somewhere, and a row that ` +
            `does not say where is the absence the fourth verdict exists to remove`
        )
      }
      if (entry !== UNPUBLISHED) {
        v.push(`${path} departs and publishes from ${entry}. A file sol does not ship publishes nothing from sol`)
      }
    } else {
      if (to === '') {
        v.push(`${path} is ${verdict} and names no destination, so nothing says where it lands`)
      } else if (!to.startsWith(DESTINATION_ROOT)) {
        v.push(`${path} lands at ${to}, which is outside ${DESTINATION_ROOT}`)
      }
    }
    // A package name is not a path, so a departing row claims nothing and collides with nothing:
    // six files leaving for `@adonisjs-lasagna/metrics` is the expected shape and not a carry that
    // writes two files to one place.
    if (to !== '' && verdict !== 'departs') {
      if (claimed.has(to)) {
        v.push(`${to} is claimed by both ${claimed.get(to)} and ${path}. A carry that writes two files to one path loses one`)
      } else {
        claimed.set(to, path)
      }
      // The two committed artefacts held against each other, and what they mean is not the same
      // thing. `anchor-debt.json` says which wave FILLS an anchor; this table says which wave
      // CREATES the file. Until 2026-09-24 the generator read them as one question and refused any
      // destination the ledger gave to another wave, which made six correct carry rows red and
      // pushed the layout toward provisional filenames that existed only to dodge this rule.
      //
      // A LATER wave is the ordinary shape of a carry: wave 2 lands the file and wave 4 writes the
      // mechanism into it, which `20-execution.md:249` already records for `ConnectionLru`, whose
      // five ledger rows land in wave 3 because wave 2 moved the file carrying them. What makes it
      // safe rather than merely permitted is that `check-anchors.mjs` gained the matching state on
      // the same day: a declared debt row now covers "the file is carried and its marker is
      // pending", so the anchor gate reports the row instead of firing three violations at it.
      //
      // An EARLIER wave is still a contradiction, because nobody fills an anchor in a file that
      // does not exist yet, and it is the one direction no reading of the two fields reconciles.
      const wave = anchors.get(to)
      if (wave !== undefined && wave < CARRY_WAVE) {
        v.push(
          `${path} lands at ${to}, which anchor-debt.json gives to wave ${wave}, before the carry. ` +
            `An anchor cannot be filled in a file no wave has written yet, so either the debt row ` +
            `moves to wave ${CARRY_WAVE} or later, or the carry does not land the file there`
        )
      }
    }
  }

  const unrowed = unrowedCount(files, placement)
  if (unrowed > ceiling) {
    v.push(
      `${unrowed} files have no row in the placement map, above the declared ceiling of ${ceiling}. ` +
        `A rise means a file reached the census with nobody deciding what happens to it`
    )
  }
  if (unrowed < ceiling) {
    v.push(
      `${unrowed} files have no row in the placement map, below the declared ceiling of ${ceiling}. ` +
        `Lower UNROWED_CEILING to ${unrowed} in the same commit, so the list can only shrink`
    )
  }
  return v
}

/** The counts the table states about itself, derived once so the prose and the rows cannot disagree. */
export function summarise(files, placement) {
  const byReach = { published: 0, internal: 0, named: 0, chained: 0, orphan: 0 }
  for (const f of files) byReach[reachOf(f).kind]++
  const rows = Object.entries(placement)
  const byVerdict = Object.fromEntries(VERDICTS.map((k) => [k, 0]))
  // WITHDRAWN COUNTS WHAT SOL SHIPS AND DOES NOT PUBLISH, and until 2026-09-22 it counted every
  // published file whose row said `unpublished`, which swept in the dropped rows and, once the
  // fourth verdict existed, the departing ones. Three different decisions in one number, and the
  // sentence it feeds calls it "a withdrawal of published surface", which is only true of the
  // first. A file that leaves for a satellite withdraws nothing from sol: it was never sol's.
  let withdrawn = 0
  let leftPublished = 0
  for (const [path, [, entry, verdict]] of rows) {
    if (Object.hasOwn(byVerdict, verdict)) byVerdict[verdict]++
    const f = files.find((x) => x.path === path)
    if (!f || f.publishedBy.length === 0) continue
    if (entry === UNPUBLISHED && (verdict === 'carried' || verdict === 'rewritten')) withdrawn++
    if (verdict === 'dropped' || verdict === 'departs') leftPublished++
  }
  return {
    total: files.length,
    placed: rows.length,
    unrowed: unrowedCount(files, placement),
    byReach,
    byVerdict,
    withdrawn,
    leftPublished,
    bytes: files.reduce((a, f) => a + f.bytes, 0),
    lines: files.reduce((a, f) => a + f.newlines, 0),
  }
}

/** The directory each file belongs to for the shape table, one level under `src/` and whole elsewhere. */
export function groupOf(path) {
  if (path.startsWith('src/')) {
    const rest = path.slice(4)
    return rest.includes('/') ? `src/${rest.split('/')[0]}` : 'src'
  }
  if (path.startsWith('stubs/')) return 'stubs'
  return '(root)'
}

export function render(census, entries, placement, placed = new Map()) {
  const files = census.files
  const s = summarise(files, placement)
  const groups = new Map()
  for (const f of files) {
    const g = groupOf(f.path)
    if (!groups.has(g)) groups.set(g, { files: 0, placed: 0 })
    groups.get(g).files++
    if (Object.hasOwn(placement, f.path)) groups.get(g).placed++
  }

  const out = []
  out.push('# CARRY-MANIFEST: the frozen package, file by file')
  out.push('')
  out.push('**Generated by `build-carry-manifest.mjs`. Do not edit by hand.**')
  out.push('')
  out.push(
    `Every file wave 2 has to decide about: ${s.total} files of the package frozen at ` +
      `\`${census.frozenAt}\`, ${s.bytes} bytes and ${s.lines} lines, measured by ` +
      '`_evidence/carry-surface.mjs`. ' +
      `${s.placed} placed, ${s.unrowed} with no row (ceiling ${UNROWED_CEILING}). ` +
      'The unrowed count only shrinks and it reaches zero before the first file is carried.'
  )
  out.push('')
  out.push(
    'The subject is wider than `src/`, under the decision of 2026-09-20: every file under `src/`, ' +
      'every template under `stubs/`, and the two at the package root the published surface reaches. ' +
      '`configure.ts` and the templates are what decide what a host database becomes, and the record ' +
      'that specified this table stops at `src/`.'
  )
  out.push('')
  const namers = [...new Set(files.filter((f) => f.namedBy !== null).map((f) => f.namedBy))].sort()
  out.push(
    `Core publishes ${s.byReach.published} of these files from at least one of its ` +
      `${Object.keys(census.entries).length} entry points. Of the rest, ${s.byReach.internal} are ` +
      `imported by a published file without being published themselves, ${s.byReach.named} are ` +
      `reached by NAME rather than by an import, ${s.byReach.chained} are reached only through the ` +
      `module graph of a file that is itself reached by name, and ${s.byReach.orphan} are reached by ` +
      'nothing at all. Those middle classes are the ones a carry gets wrong, because a file nothing ' +
      'imports looks dead: ' +
      namers
        .map((n) => `${files.filter((f) => f.namedBy === n).length} are loaded by writing their names in \`${n}\``)
        .join(', ') +
      '.'
  )
  out.push('')
  out.push(
    `Of the files core publishes, ${s.withdrawn} land in sol marked \`${UNPUBLISHED}\`, which is a ` +
      `withdrawal of published surface, and ${s.leftPublished} do not land in sol at all. Both are ` +
      'decisions rather than consequences of one, and they are counted apart because a file that ' +
      "leaves for a satellite withdraws nothing: it was never sol's to publish."
  )
  out.push('')
  // GUIDANCE IS NOT THE SAME AS GUIDANCE TOWARD A SOL ENTRY, and counting only the second read
  // nineteen files as undecided that the crosswalk had already decided. A file whose symbols the
  // table sends to `@adonisjs-lasagna/metrics` is carrying the strongest guidance there is, which
  // is that it does not land in sol at all. Measured on 2026-09-22: 86 files toward an entry, 20
  // toward a satellite, one in both, so 105 guided and 263 undecided rather than 282.
  const toEntry = files.filter((f) => destinationsFor(f, placed).entries.size > 0)
  const toSatellite = files.filter((f) => destinationsFor(f, placed).leaving.size > 0)
  const guided = files.filter((f) => {
    const d = destinationsFor(f, placed)
    return d.entries.size > 0 || d.leaving.size > 0
  })
  const split = files.filter((f) => destinationsFor(f, placed).entries.size > 1)
  const leaving = files.filter((f) => {
    const d = destinationsFor(f, placed)
    return d.leaving.size > 0 && d.entries.size > 0
  })
  out.push(
    `\`CROSSWALK.md\` already places ${placed.size} symbols, and ${guided.length} of these files ` +
      `declare at least one of them: ${toEntry.length} toward a sol entry point and ` +
      `${toSatellite.length} toward a satellite package, which is guidance that the file does not ` +
      `land in sol at all. So ${files.length - guided.length} rows are decisions with no guidance of ` +
      'any kind. A row that contradicts the crosswalk is a violation here, which is the ' +
      'only thing holding the two artefacts together: they decide the same thing at two ' +
      'granularities and each reads correctly on its own.'
  )
  out.push('')
  if (split.length > 0 || leaving.length > 0) {
    out.push(
      `${split.length} of these files ${split.length === 1 ? 'declares' : 'declare'} symbols the ` +
        `crosswalk sends to two different entry ` +
        `points, and ${leaving.length} ${leaving.length === 1 ? 'declares' : 'declare'} symbols that ` +
        'leave the package altogether. Finding 46 ' +
        'of the closing round of `DECISION-2026-09-19-greenfield-execution.md` says there are none of ' +
        'the first kind, reached by reading one barrel. They are decisions rather than violations: a ' +
        'file can land once and be re-exported from two places.'
    )
    out.push('')
    out.push('| File | Goes to |')
    out.push('|---|---|')
    for (const f of [...new Set([...split, ...leaving])].sort((a, b) => a.path.localeCompare(b.path))) {
      const d = destinationsFor(f, placed)
      out.push(`| \`${f.path}\` | ${[...d.entries, ...d.leaving].sort().map((x) => `\`${x}\``).join(', ')} |`)
    }
    out.push('')
  }
  out.push('## The shape of the work')
  out.push('')
  out.push('| Directory | Files | Placed | With no row |')
  out.push('|---|---|---|---|')
  for (const [g, c] of [...groups].sort((a, b) => b[1].files - a[1].files || a[0].localeCompare(b[0]))) {
    out.push(`| \`${g}\` | ${c.files} | ${c.placed} | ${c.files - c.placed} |`)
  }
  out.push('')
  out.push('## Verdicts')
  out.push('')
  out.push('| Verdict | Files | What it means |')
  out.push('|---|---|---|')
  out.push(`| carried | ${s.byVerdict.carried} | The bytes land unchanged, and wave 2's diff against the frozen tree has no line for it. |`)
  out.push(`| rewritten | ${s.byVerdict.rewritten} | The file is replaced by sol's own, and the invariant that authorised the change is named in the wave record. |`)
  out.push(
    `| dropped | ${s.byVerdict.dropped} | Nothing lands anywhere. The file's absence is the decision, ` +
      'and no later wave is waiting for it. |'
  )
  out.push(
    `| departs | ${s.byVerdict.departs} | Nothing lands in sol and the file is wave 10's to carry ` +
      'into the package named beside it. Added 2026-09-22, because the row above said both things at once. |'
  )
  out.push(`| (no row) | ${s.unrowed} | Nobody has decided. This column reaches zero before the carry starts. |`)
  out.push('')
  out.push('## The manifest')
  out.push('')
  out.push('| File | Core reach | To | Entry | Verdict |')
  out.push('|---|---|---|---|---|')
  for (const f of files) {
    const reach = reachOf(f)
    const row = placement[f.path]
    const [to, entry, verdict] = row ?? ['', '', '']
    out.push(
      `| \`${f.path}\` | ${reach.kind === 'published' ? reach.detail : `${reach.kind}, ${reach.detail}`} | ` +
        `${to ? `\`${to}\`` : ''} | ${entry ? (entry === UNPUBLISHED ? UNPUBLISHED : `\`${entry}\``) : ''} | ${verdict} |`
    )
  }
  out.push('')
  return out.join('\n')
}

function selfTest() {
  const failures = []
  let ran = 0
  const say = (label, ok, detail = '') => {
    ran++
    if (!ok) failures.push(label)
    console.log(`${ok ? 'ok  ' : 'FALLA'}  ${label}${ok || !detail ? '' : `  (${detail})`}`)
  }
  const file = (path, over = {}) => ({
    path,
    bytes: 10,
    newlines: 1,
    sha256: 'x',
    crlf: false,
    publishedBy: [],
    depth: null,
    imports: 0,
    namedBy: null,
    namedReach: [],
    declares: [],
    ...over,
  })
  const files = [file('src/a.ts', { publishedBy: ['.'], depth: 0, imports: 1 }), file('src/b.ts', { imports: 1 }), file('stubs/c.stub', { namedBy: 'configure.ts' })]
  const entries = ['.', '/types', '/models', '/sdk', '/plugin', '/events', '/egress', '/health', '/observability', '/exceptions', '/isolation', '/secrets', '/audit', '/metering', '/jobs', '/middleware', '/testing', '/commands', '/providers/sol_provider']
  const good = {
    'src/a.ts': ['packages/sol/src/a.ts', '.', 'carried'],
    'src/b.ts': ['packages/sol/src/b.ts', UNPUBLISHED, 'rewritten'],
    'stubs/c.stub': ['', UNPUBLISHED, 'dropped'],
  }
  // The crosswalk count binds both ways since 2026-09-29, so the fixture declares the size of whatever
  // map a case passes. DECLARED WORK SPLIT: this is tautological on purpose, so the cases that test other
  // rules do not also test the count; the cases for the count pass a literal and can fail.
  const base = (over = {}) => ({ files, entries, placement: good, ceiling: 0, crosswalkFloor: (over.placed ?? new Map()).size, ...over })

  const cases = [
    ['mutante nulo: tres filas bien puestas y un techo de cero no violan nada', base(), 0],
    ['una fila que nombra un fichero fuera del censo falla', base({ placement: { ...good, 'src/gone.ts': ['packages/sol/src/gone.ts', '.', 'carried'] } }), 1],
    ['un veredicto fuera del conjunto cerrado falla', base({ placement: { 'src/a.ts': ['packages/sol/src/a.ts', '.', 'moved'] }, ceiling: 2 }), 1],
    ['una entrada que 03-abi.md no declara falla', base({ placement: { 'src/a.ts': ['packages/sol/src/a.ts', '/nope', 'carried'] }, ceiling: 2 }), 1],
    ['un dropped con destino falla', base({ placement: { 'src/a.ts': ['packages/sol/src/a.ts', UNPUBLISHED, 'dropped'] }, ceiling: 2 }), 1],
    ['un dropped que publica falla', base({ placement: { 'src/a.ts': ['', '.', 'dropped'] }, ceiling: 2 }), 1],
    ['un carried sin destino falla', base({ placement: { 'src/a.ts': ['', '.', 'carried'] }, ceiling: 2 }), 1],
    ['un destino fuera de packages/sol/ falla', base({ placement: { 'src/a.ts': ['packages/other/a.ts', '.', 'carried'] }, ceiling: 2 }), 1],
    [
      'dos ficheros al mismo destino falla, porque un acarreo que escribe dos veces pierde uno',
      base({ placement: { 'src/a.ts': ['packages/sol/src/a.ts', '.', 'carried'], 'src/b.ts': ['packages/sol/src/a.ts', '.', 'carried'] }, ceiling: 1 }),
      1,
    ],
    // THE FOURTH VERDICT. A departing row names a package and not a path, so every rule that reads
    // the destination as a path has to be watched not firing on it, and the one rule that replaces
    // them has to be watched firing.
    [
      'un departs que nombra uno de los siete paquetes de la ola 10 no viola nada',
      base({ placement: { 'src/a.ts': ['@adonisjs-lasagna/metrics', UNPUBLISHED, 'departs'] }, ceiling: 2 }),
      0,
    ],
    [
      'un departs hacia un paquete que la ola 10 no construye falla',
      base({ placement: { 'src/a.ts': ['@adonisjs-lasagna/inventado', UNPUBLISHED, 'departs'] }, ceiling: 2 }),
      1,
    ],
    [
      'un departs sin destino falla, porque un fichero que se va se va a alguna parte',
      base({ placement: { 'src/a.ts': ['', UNPUBLISHED, 'departs'] }, ceiling: 2 }),
      1,
    ],
    [
      'un departs que aterriza bajo packages/sol falla: si aterriza en sol no se ha ido',
      base({ placement: { 'src/a.ts': ['packages/sol/src/a.ts', UNPUBLISHED, 'departs'] }, ceiling: 2 }),
      1,
    ],
    [
      'un departs que publica desde una entrada de sol falla',
      base({ placement: { 'src/a.ts': ['@adonisjs-lasagna/metrics', '/health', 'departs'] }, ceiling: 2 }),
      1,
    ],
    [
      'dos ficheros que se van al mismo paquete NO chocan, que es la forma esperada',
      base({
        placement: {
          'src/a.ts': ['@adonisjs-lasagna/metrics', UNPUBLISHED, 'departs'],
          'src/b.ts': ['@adonisjs-lasagna/metrics', UNPUBLISHED, 'departs'],
        },
        ceiling: 1,
      }),
      0,
    ],
    [
      'un departs que contradice el paquete al que CROSSWALK.md manda sus simbolos falla',
      base({
        files: [file('src/a.ts', { publishedBy: ['.'], depth: 0, imports: 1, declares: ['Widget'] }), files[1], files[2]],
        placement: { 'src/a.ts': ['@adonisjs-lasagna/webhooks', UNPUBLISHED, 'departs'] },
        placed: new Map([['Widget', '@adonisjs-lasagna/metrics']]),
        ceiling: 2,
      }),
      1,
    ],
    [
      'mutante nulo: el mismo departs de acuerdo con CROSSWALK.md no falla',
      base({
        files: [file('src/a.ts', { publishedBy: ['.'], depth: 0, imports: 1, declares: ['Widget'] }), files[1], files[2]],
        placement: { 'src/a.ts': ['@adonisjs-lasagna/metrics', UNPUBLISHED, 'departs'] },
        placed: new Map([['Widget', '@adonisjs-lasagna/metrics']]),
        ceiling: 2,
      }),
      0,
    ],
    [
      'un satelite que CROSSWALK.md nombra y SATELLITES no lleva falla, asi que la lista no envejece en silencio',
      base({ placement: {}, ceiling: 3, placed: new Map([['Widget', '@adonisjs-lasagna/nuevo']]) }),
      1,
    ],
    // The other half of the same rule. The first case is the defect of 2026-09-28 as it was
    // committed: two symbols placed at `/internal`, an entry 03-abi.md deletes, with every gate green.
    [
      'un simbolo que CROSSWALK.md coloca en una entrada que 03-abi.md no declara falla',
      base({ placement: {}, ceiling: 3, placed: new Map([['Widget', '/internal']]) }),
      1,
    ],
    [
      'un destino que empieza por punto y no es la entrada raiz falla, y no escapa entre las dos mitades',
      base({ placement: {}, ceiling: 3, placed: new Map([['Widget', './testing']]) }),
      1,
    ],
    [
      'mutante nulo: el mismo simbolo en una entrada que 03-abi.md si declara no falla',
      base({ placement: {}, ceiling: 3, placed: new Map([['Widget', '/testing']]) }),
      0,
    ],
    [
      'un destino que anchor-debt.json le da a una ola POSTERIOR no falla: la ola 2 crea el fichero y la 4 escribe el mecanismo',
      base({ placement: { 'src/a.ts': ['packages/sol/src/models/registry.ts', '.', 'carried'] }, ceiling: 2, anchors: new Map([['packages/sol/src/models/registry.ts', 4]]) }),
      0,
    ],
    [
      'un destino que el lastre le da a una ola ANTERIOR falla: nadie rellena un ancla en un fichero que no existe',
      base({ placement: { 'src/a.ts': ['packages/sol/src/models/registry.ts', '.', 'carried'] }, ceiling: 2, anchors: new Map([['packages/sol/src/models/registry.ts', 1]]) }),
      1,
    ],
    [
      'mutante nulo: el mismo destino cuando el lastre ya dice ola 2 no falla',
      base({ placement: { 'src/a.ts': ['packages/sol/src/models/registry.ts', '.', 'carried'] }, ceiling: 2, anchors: new Map([['packages/sol/src/models/registry.ts', 2]]) }),
      0,
    ],
    // The crosswalk held against this table, which is the rule that keeps two committed artefacts
    // from placing the same code in two places while each reads correctly on its own.
    [
      'una fila que contradice a CROSSWALK.md falla',
      base({
        files: [file('src/a.ts', { publishedBy: ['.'], depth: 0, imports: 1, declares: ['Widget'] }), files[1], files[2]],
        placement: { 'src/a.ts': ['packages/sol/src/a.ts', '/models', 'carried'] },
        placed: new Map([['Widget', '/types']]),
        ceiling: 2,
      }),
      1,
    ],
    [
      'mutante nulo: la misma fila de acuerdo con CROSSWALK.md no falla',
      base({
        files: [file('src/a.ts', { publishedBy: ['.'], depth: 0, imports: 1, declares: ['Widget'] }), files[1], files[2]],
        placement: { 'src/a.ts': ['packages/sol/src/a.ts', '/types', 'carried'] },
        placed: new Map([['Widget', '/types']]),
        ceiling: 2,
      }),
      0,
    ],
    [
      'un fichero que parte entre dos entradas acepta cualquiera de las dos y no la tercera',
      base({
        files: [file('src/a.ts', { publishedBy: ['.'], depth: 0, imports: 1, declares: ['Widget', 'Gadget'] }), files[1], files[2]],
        placement: { 'src/a.ts': ['packages/sol/src/a.ts', '/sdk', 'carried'] },
        placed: new Map([['Widget', '/types'], ['Gadget', '/sdk']]),
        ceiling: 2,
      }),
      0,
    ],
    [
      'un destino de satelite no cuenta como entrada de sol, asi que no contradice una fila',
      base({
        files: [file('src/a.ts', { publishedBy: ['.'], depth: 0, imports: 1, declares: ['Widget', 'Gone'] }), files[1], files[2]],
        placement: { 'src/a.ts': ['packages/sol/src/a.ts', '/types', 'carried'] },
        placed: new Map([['Widget', '/types'], ['Gone', '@adonisjs-lasagna/quotas']]),
        ceiling: 2,
      }),
      0,
    ],
    [
      'retirar de la superficie un fichero cuyos simbolos CROSSWALK.md publica falla',
      base({
        files: [file('src/a.ts', { publishedBy: ['.'], depth: 0, imports: 1, declares: ['Widget'] }), files[1], files[2]],
        placement: { 'src/a.ts': ['packages/sol/src/a.ts', UNPUBLISHED, 'carried'] },
        placed: new Map([['Widget', '/types']]),
        ceiling: 2,
      }),
      1,
    ],
    ['un censo vacio falla', base({ files: [], placement: {}, ceiling: 0 }), 1],
    ['un techo por encima del recuento falla, asi que la lista solo encoge', base({ ceiling: 1 }), 1],
    ['un techo por debajo del recuento falla', { files, entries, placement: {}, ceiling: 2, crosswalkFloor: 0 }, 1],
    ['un conjunto de entradas por debajo del suelo falla', base({ entries: entries.slice(0, 4) }), 1],
    [
      'un CROSSWALK.md vaciado deja la comprobacion cruzada inerte, asi que tiene suelo',
      base({ placed: new Map(), crosswalkFloor: 157 }),
      1,
    ],
  ]

  for (const [label, input, want] of cases) {
    const got = validate(input).length
    say(label, got === want, `esperaba ${want}, dio ${got}`)
  }

  // The entry set comes out of the real document, which is the half a pure input cannot check.
  const abi = existsSync(ABI) ? readFileSync(ABI, 'utf8') : ''
  const parsed = entriesFrom(abi)
  say(`el set de entradas sale de 03-abi.md y da ${parsed.length}`, parsed.length === ENTRY_FLOOR && parsed.includes('.') && parsed.includes('/providers/sol_provider'), parsed.join(' '))

  // And a reworded table is a LOUD failure rather than a quiet one.
  say('una tabla reformulada deja el set por debajo del suelo y la corrida roja', validate({ files, entries: entriesFrom('no table here'), placement: {}, ceiling: 3 }).some((v) => v.includes('entry points, below the declared')))

  // THE READER IS SCOPED TO SECTION 3'S TABLE, and these are the closing round's reproduction of
  // 2026-09-29, over the real document: a table of deleted entries added under the paragraph that
  // deletes them put `/internal` back in the set while the reader matched the row shape anywhere.
  const withDeleted = abi.replace('**`/internal` is deleted.**', '| Deleted entry | Where its symbols go |\n|---|---|\n| `/internal` | gone |\n\n**`/internal` is deleted.**')
  const readDeleted = entriesFrom(withDeleted)
  say('una tabla de entradas borradas en otra parte de 03-abi.md no se lee como entradas', withDeleted !== abi && !readDeleted.includes('/internal') && readDeleted.length === parsed.length, readDeleted.join(' '))
  say('un documento sin la cabecera de la tabla no da ninguna entrada', entriesFrom('| `/types` | x |\n').length === 0)
  say('una entrada de mas es tan roja como una de menos', validate({ files, entries: [...entries, '/internal'], placement: {}, ceiling: 3 }).some((v) => v.includes('entry points, above the declared')))
  say('un CROSSWALK.md con una fila de mas que la cuenta declarada es rojo', validate({ files, entries, placement: {}, ceiling: 3, placed: new Map([['Widget', '/types']]), crosswalkFloor: 0 }).some((v) => v.includes('placed symbols, above the declared')))

  // The crosswalk reader, over the committed table rather than over a paraphrase of it, and the
  // split measurement that refutes finding 46 of the closing round of 2026-09-19.
  const table = existsSync(CROSSWALK) ? readFileSync(CROSSWALK, 'utf8') : ''
  const placedReal = crosswalkDestinations(table)
  say(`CROSSWALK.md da ${placedReal.size} simbolos colocados`, placedReal.size >= 157)

  // The anchor reader, over the committed ledger rather than over a paraphrase of it.
  const debt = existsSync(ANCHORS) ? JSON.parse(readFileSync(ANCHORS, 'utf8')) : { unbuilt: {} }
  const waves = anchorWaves(debt)
  say(`anchor-debt.json da ${waves.size} rutas con ola`, waves.size >= 28 && [...waves.values()].every((w) => Number.isInteger(w)))

  // THE FIVE REACH WORDS, EACH WATCHED. `chained` was folded into `orphan` until 2026-09-22 and
  // five real files sat in the word a carry reads as dead code, so the class gets a case and the
  // fold gets a mutant: a reader that ignores `namedReach` answers `orphan` for the same file.
  say('published gana a todo lo demas', reachOf(file('x', { publishedBy: ['.'], imports: 3, namedBy: 'configure.ts' })).kind === 'published')
  say('named gana a imports', reachOf(file('x', { imports: 2, namedBy: 'src/commands/commands.json' })).kind === 'named')
  say('internal es imports sin publicacion ni nombre', reachOf(file('x', { imports: 2 })).kind === 'internal')
  const chainedFile = file('x', { namedReach: ['src/commands/tenant_doctor.ts'] })
  say('chained es alcanzado solo por la cadena de un fichero nombrado', reachOf(chainedFile).kind === 'chained')
  say('chained nombra una de las raices que lo alcanzan', reachOf(chainedFile).detail.includes('src/commands/tenant_doctor.ts'))
  say('mutante: un lector que ignora namedReach devuelve huerfano sobre el mismo fichero', reachOf({ ...chainedFile, namedReach: [] }).kind === 'orphan')
  say('orphan es no alcanzado por nada', reachOf(file('x')).kind === 'orphan')
  say(
    'un censo anterior a namedReach no rompe el lector, lo lee como huerfano',
    reachOf({ publishedBy: [], imports: 0, namedBy: null }).kind === 'orphan'
  )

  // The render is a table a person reads, so one case watches its shape.
  const shaped = render(
    { frozenAt: 'e861abd', entries: { '.': 'src/index.ts' }, files },
    entries,
    good,
    new Map([['Widget', '/types']])
  )
  const shapeOk =
    shaped.startsWith('# CARRY-MANIFEST') &&
    shaped.includes('| File | Core reach | To | Entry | Verdict |') &&
    shaped.includes('| `stubs/c.stub` | named, by `configure.ts` |') &&
    shaped.endsWith('\n')
  say('el render lleva cabecera, la tabla y una fila por fichero del censo', shapeOk)

  // COUNTED RATHER THAN ADDED UP. This was `cases.length + 13`, one number for the case table and a
  // hand-written one for the assertions outside it, and on 2026-09-29 four new assertions over the
  // entry reader left the printed count at 46 where 50 ran. A suite that miscounts itself is the same
  // shape as a floor that cannot fall, so the count comes from `say`, the one place every assertion
  // passes through, and the floor stays a literal.
  const total = ran
  const FLOOR = 51
  if (total < FLOOR) {
    console.error(`\nbuild-carry-manifest --self-test: ${total} casos, por debajo del suelo declarado de ${FLOOR}`)
    process.exit(1)
  }
  if (failures.length > 0) {
    console.error(`\nbuild-carry-manifest --self-test: FALLA (${failures.length} de ${total})`)
    process.exit(1)
  }
  console.log(`\nbuild-carry-manifest --self-test: OK (${total} casos)`)
}

// Guarded so that importing this file does nothing: no read, no write, no output.
// `check-generators-honour-check.mjs` rule 2 enforces it by importing every module under `design/`
// and `scripts/` and failing any that prints or writes.
if (import.meta.main) {
  if (process.argv.includes('--self-test')) selfTest()
  else {
    const census = JSON.parse(
      required(CENSUS, 'It is a committed measurement of the package frozen at e861abd: restore it from git, or take it again with node design/sol-build/take-census.mjs carry-surface.mjs --corpus <dir>.')
    )
    const entries = entriesFrom(required(ABI, 'It is the document that decides sol\'s entry points.'))
    const anchors = anchorWaves(JSON.parse(required(ANCHORS, 'It is the committed anchor ledger.')))
    const placed = crosswalkDestinations(required(CROSSWALK, 'Generate it with node design/sol-build/build-crosswalk.mjs.'))
    const violations = validate({ files: census.files, entries, placement: PLACEMENT, anchors, placed })

    const rendered = render(census, entries, PLACEMENT, placed)
    if (process.argv.includes('--check')) {
      const current = existsSync(OUT) ? readFileSync(OUT, 'utf8') : ''
      if (current !== rendered) violations.push(`${OUT} does not match its sources. Regenerate it without --check.`)
    } else {
      writeFileSync(OUT, rendered)
    }

    const s = summarise(census.files, PLACEMENT)
    console.log(
      `ficheros: ${s.total}   colocados: ${s.placed}   sin fila: ${s.unrowed} (techo ${UNROWED_CEILING})   ` +
        `entradas de sol: ${entries.length}`
    )
    console.log(
      `publicados por core: ${s.byReach.published}   internos: ${s.byReach.internal}   ` +
        `por nombre: ${s.byReach.named}   por cadena de uno nombrado: ${s.byReach.chained}   ` +
        `huerfanos: ${s.byReach.orphan}`
    )
    const guided = census.files.filter((f) => destinationsFor(f, placed).entries.size > 0)
    const split = census.files.filter((f) => destinationsFor(f, placed).entries.size > 1)
    console.log(
      `simbolos colocados por CROSSWALK.md: ${placed.size}   ficheros con guia: ${guided.length}   ` +
        `ficheros que parten entre dos entradas: ${split.length}`
    )
    for (const f of split) {
      console.log(`  parte  ${f.path} -> ${[...destinationsFor(f, placed).entries].sort().join(', ')}`)
    }
    for (const f of census.files) {
      const d = destinationsFor(f, placed)
      if (d.leaving.size > 0 && d.entries.size > 0) {
        console.log(`  se parte del paquete  ${f.path} -> ${[...d.entries, ...d.leaving].sort().join(', ')}`)
      }
    }
    for (const v of violations) console.log(`VIOLACION  ${v}`)
    process.exitCode = violations.length > 0 ? 1 : 0
  }
}
