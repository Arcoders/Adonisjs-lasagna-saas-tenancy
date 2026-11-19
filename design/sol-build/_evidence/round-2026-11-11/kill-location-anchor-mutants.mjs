#!/usr/bin/env node
/**
 * The campaign over the work list's two instruments, `build-location-anchors.mjs` and
 * `check-ai-location-anchors.mjs`.
 *
 * WHY THESE TWO EARN A CAMPAIGN. They are the subject every later mutant of the AI rebuild anchors
 * to: the census says which of the 183 confirmed locations are still open and what code each one
 * names, and `18-verification.md`'s whole corpus is built on top of it. A gate with a green suite and
 * a vacuous rule would hand that corpus a subject nobody is holding, which is the failure
 * `check-sol-contract-consumers.mjs`'s rule 6 was bought by: five rules passed, a mutant survived,
 * and the rule had been counting the wrong thing all along.
 *
 * THE ORACLE IS EACH MODULE'S OWN `--self-test`, and that is the point. A mutant here does not ask
 * whether the gate still runs; it asks whether the SUITE still notices. So every mutant names the
 * case it expects to kill it, and a mutant that survives accuses that case rather than the code,
 * which is the direction this repository has been wrong in four times.
 *
 * POSTURE: `scratch`. It copies the three modules it needs into a temporary directory and mutates
 * there, so the working tree is never written to and there is nothing to restore. The signal
 * handlers are here anyway, because `rmSync` on the scratch directory is the only cleanup and an
 * interrupted run should not leave a tree behind in `tmpdir()`.
 *
 * Run:  node design/sol-build/_evidence/round-2026-11-11/kill-location-anchor-mutants.mjs
 *       node design/sol-build/_evidence/round-2026-11-11/kill-location-anchor-mutants.mjs --dry-run
 */
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, '..', '..', '..', '..')

const GATE = 'scripts/check-ai-location-anchors.mjs'
const GENERATOR = 'design/ai-rebuild/build-location-anchors.mjs'
const READER = 'design/sol-build/carry-readers.mjs'
/**
 * The rename map reader, staged from 2026-11-19 because without it this campaign could not run AT
 * ALL.
 *
 * The gate imports it to turn a row's location, which is the measurement's address in the frozen
 * tree, into a path on this disk. The staged copy therefore failed to LOAD, the null arm read the
 * unmutated self-test as red, and the run refused with "the campaign would score everything as
 * caught" rather than scoring anything. Nothing noticed because `check-mutant-campaigns.mjs` drives
 * every committed campaign with `--dry-run`, which only asks whether each anchor still matches
 * once, and that half was green throughout. So a campaign of 21 mutants over the instrument that
 * holds the whole work list has been un-runnable since the gate gained that import, with its own
 * register row green beside it.
 */
const RENAMES = 'design/ai-rebuild/ai-renames.mjs'

/**
 * Every mutant: the file it edits, the anchor it replaces, what it becomes, the oracle that must go
 * red, and the case that is expected to do the killing.
 *
 * `kills` is a claim about the SUITE and it is checked by the campaign only in the sense that
 * something went red. Naming it is what makes a surviving mutant diagnosable instead of a shrug.
 */
const MUTANTS = [
  // --- the gate's six rules -------------------------------------------------------------------
  {
    id: 'M1',
    file: GATE,
    anchor: "if (row.status === 'open' && hits !== 1) {",
    becomes: "if (row.status === 'open' && hits < 0) {",
    oracle: GATE,
    kills: "r1 twice is a problem / r1 zero is a problem",
    why: "rule 1's open arm stops firing, so an anchor that matches nothing or twice reads as held",
  },
  {
    id: 'M2',
    file: GATE,
    anchor: "if (row.status === 'closed' && hits !== 0) {",
    becomes: "if (row.status === 'closed' && hits < 0) {",
    oracle: GATE,
    kills: 'r1 a closed anchor back in code is a problem',
    why: 'the ratchet stops noticing a reintroduced defect, which is the arm that caught EGR-01 coming back',
  },
  {
    id: 'M3',
    file: GATE,
    anchor: 'const hits = countOf(normalise(source), row.anchor)',
    becomes: 'const hits = countOf(source, row.anchor)',
    oracle: GATE,
    kills: 'r1 a closed anchor surviving only in a comment stays closed',
    why: 'the comment stripper goes, so a docblock mentioning a retired symbol reads as live code; this is the isCarriedReservation case measured in the real tree',
  },
  {
    id: 'M4',
    file: GATE,
    anchor: "if (!rowKeys.has(key)) problems.push(`${key}: rule 2, the vendored 183 name it and no row covers it`)",
    becomes: 'if (false) problems.push(`never`)',
    oracle: GATE,
    kills: 'r2 an uncovered location is a problem',
    why: 'rule 2 stops noticing a location the census dropped, which is how a work list shrinks in silence',
  },
  {
    id: 'M5',
    file: GATE,
    anchor:
      "if (!locKeys.has(key)) problems.push(`${key}: rule 2, a row covers it and the vendored 183 do not name it`)",
    becomes: 'if (false) problems.push(`never`)',
    oracle: GATE,
    kills: 'r2 a row off the list is a problem',
    why: 'the reverse direction goes, so an invented row passes and the census can grow past its round',
  },
  {
    id: 'M6',
    file: GATE,
    anchor: 'if (duplicates > 0)',
    becomes: 'if (duplicates > 1)',
    oracle: GATE,
    kills: 'r2 two rows for one location is a problem',
    why: 'an off-by-one that admits exactly one duplicated location, which is the shape a real edit produces',
  },
  {
    id: 'M7',
    file: GATE,
    anchor: 'if (rows.length !== TOTAL) {',
    becomes: 'if (rows.length > TOTAL) {',
    oracle: GATE,
    kills: 'r3 a census under the total is a problem',
    why: "equality becomes a ceiling, so a deleted row passes, which rule 3's own message says is the failure it exists for",
  },
  {
    id: 'M8',
    file: GATE,
    anchor: 'if (closed < CLOSED_FLOOR) {',
    becomes: 'if (closed < 0) {',
    oracle: GATE,
    kills: 'r3 the closed ratchet fires',
    why: 'the ratchet is disarmed, so a closed location re-opens by being edited rather than by a diff a reviewer reads',
  },
  {
    id: 'M9',
    file: GATE,
    anchor: "problems.push(`${row.location}: rule 4, a closed row must name the commit that closed it`)",
    becomes: 'void 0',
    oracle: GATE,
    kills: 'r4 no commit is a problem',
    why: 'a closed row needs no commit, so "this was fixed" goes back to being a sentence',
  },
  {
    id: 'M10',
    file: GATE,
    anchor: '} else if (!commitExists(row.closedBy)) {',
    becomes: '} else if (false) {',
    oracle: GATE,
    kills: 'r4 an unknown commit is a problem',
    why: 'the commit is no longer resolved, so any seven characters pass as a repair',
  },
  {
    id: 'M11',
    file: GATE,
    // RE-ANCHORED ON 2026-11-19, in the commit that moved it: `e420c68`'s `repairedBy` row applies
    // the same floor to a repaired-in-place row's reason, so the old one-line anchor occurs twice
    // and rule 1 of this campaign refuses an anchor that names two sites. The anchor is the hand-row
    // arm's own guard plus the line above it, which is unique and is the site this mutant meant.
    anchor: `    if (row.anchorSource === 'hand') {
      const reason = typeof row.reason === 'string' ? row.reason.trim() : ''
      if (reason.length < REASON_FLOOR) {`,
    becomes: `    if (row.anchorSource === 'hand') {
      const reason = typeof row.reason === 'string' ? row.reason.trim() : ''
      if (reason.length < 0) {`,
    oracle: GATE,
    kills: 'r5 a thin reason is a problem',
    why: 'the reason floor goes, and ten of these rows are judgements that only a reason records',
  },
  {
    id: 'M12',
    file: GATE,
    anchor: 'if (census.counts?.[key] !== recomputed[key]) {',
    becomes: 'if (false) {',
    oracle: GATE,
    kills: 'r6 an edited header is a problem',
    why: 'the header may drift from the rows, which is the only half of reproduction this gate can see without the frozen tree',
  },
  {
    id: 'M13',
    file: GATE,
    anchor: '    typeof value.location === \'string\' &&',
    becomes: '    true &&',
    oracle: GATE,
    kills: 'a row missing only its location is named',
    // RE-DECLARED, because the first wording was wrong and it was the wording and not the code. It
    // said such a row "counts toward the total and is never read". It IS read: `row.location` is the
    // first thing the loop touches, so the gate throws rather than reporting. And the mutant survived
    // its first run for a second reason worth keeping: the suite's only malformed fixture was
    // `{ nope: true }`, which all four of isRow's conjuncts reject at once, so deleting any single
    // one of them left the fixture failing anyway. A conjunct needs a fixture that isolates it.
    why: 'isRow stops requiring a location, so a hand-edited row with no subject passes the shape door and the gate throws on it instead of naming it',
  },

  // --- the generator -------------------------------------------------------------------------
  {
    id: 'M14',
    file: GENERATOR,
    anchor:
      "  if ((frozen[line - 1] ?? '').trim().length === 0) return { kind: 'prose', anchor: '', lines: 0 }",
    becomes: '  // the prose guard, removed',
    oracle: GENERATOR,
    kills: '2 prose refuses',
    why: 'THE DEFECT THIS CAMPAIGN WAS WRITTEN AFTER FINDING BY HAND: widening reaches past a prose line into the next statement and anchors on a construct the finding was never measured on, with no sign that it guessed',
  },
  {
    id: 'M15',
    file: GENERATOR,
    anchor: '    if (hits !== 1) {',
    becomes: '    if (hits < 0) {',
    oracle: GENERATOR,
    kills: '6 a hand anchor matching twice refuses',
    why: "a hand-chosen anchor is no longer held against the tree, which is the one place a wrong hand survives the derivation",
  },
  {
    id: 'M16',
    file: GENERATOR,
    anchor: "      if (typeof declared.closedBy !== 'string' || declared.closedBy.length === 0) {",
    becomes: '      if (false) {',
    oracle: GENERATOR,
    kills: '4 closed with no commit refuses',
    why: 'the birth accepts a closed row with no commit, so the census records a repair nobody can find',
  },
  {
    id: 'M17',
    file: GENERATOR,
    anchor: '    if (declared.derivation !== derived.kind) {',
    becomes: '    if (false) {',
    oracle: GENERATOR,
    kills: '5 a stale derivation word refuses',
    why: 'a hand row written against another tree is accepted, so the ten judgements stop being tied to what the tree says',
  },
  {
    id: 'M18',
    file: GENERATOR,
    // RE-ANCHORED ON 2026-11-19, in the commit that moved it. `e420c68` admitted ONE shape of hand
    // row over a clean derivation, the repaired-in-place row, so this refusal now carries the
    // condition that distinguishes the two and the message names the admitted shape.
    anchor:
      "        if (declared.derivation !== 'unique' || declared.status !== 'open') {",
    becomes: '        if (false) {',
    oracle: GENERATOR,
    kills: '7 a hand row that is no longer needed refuses',
    why: 'the hand file stops being a list that only shrinks, so a stale judgement outlives the reason for it',
  },
  {
    id: 'M19',
    file: GENERATOR,
    anchor: "    .map((line) => line.replace(/\\s+$/, ''))",
    becomes: '    .map((line) => line)',
    oracle: GENERATOR,
    kills: '9 trailing comment stripped',
    why: 'the whitespace a stripped comment leaves behind stays, so an anchor derived from a line with a trailing comment carries trailing spaces and matches nothing',
  },
  {
    id: 'M20',
    file: GENERATOR,
    anchor: '    at += 1\n  }\n}',
    becomes: '    at += needle.length\n  }\n}',
    oracle: GENERATOR,
    kills: '10 overlapping matches count',
    why: 'countOf stops counting overlaps, so two anchors that overlap read as one match and rule 1 passes over a site nobody chose',
  },
  {
    id: 'M21',
    file: GENERATOR,
    anchor: '  if (needle.length === 0) return 0',
    becomes: '  if (needle.length < 0) return 0',
    oracle: GENERATOR,
    hangs: true,
    kills: 'nothing: it HANGS the oracle, which is the verdict rather than a pass',
    // RE-DECLARED. The first wording said an empty anchor "counts matches instead of refusing", which
    // is not what happens: `''.indexOf` at an offset past the end answers the string's length rather
    // than -1, so the loop advances one character, finds the clamped position again, and never ends.
    // The guard prevents a HANG and not a wrong count, which is a stronger reason to keep it than the
    // one it was written with, and no assertion in any tier can express it. `oracle`'s per-run budget
    // is what turns that into a named verdict instead of a campaign that never finishes.
    why: 'countOf loses its empty-needle guard and loops forever, because indexOf of an empty needle clamps to the length instead of answering -1',
  },
  // ---- The repaired-in-place row, added with it on 2026-11-19 -----------------------------------
  //
  // `e420c68` gave a row a THIRD thing it can say, `repairedBy`, because a repair that leaves its
  // anchored line alone can never close its row and until then could not say anything either. Four
  // mutants, because the field makes four separate claims and each one is what some reader will
  // trust: that it is a real commit, that the reason behind it is substantive, that the count only
  // rises, and that the row did not quietly re-choose its anchor on the way through.
  {
    id: 'M22',
    file: GENERATOR,
    anchor: "        if (typeof declared.repairedBy !== 'string' || declared.repairedBy.length === 0) {",
    becomes: '        if (false) {',
    oracle: GENERATOR,
    kills: '7b a repaired row with no commit refuses',
    why: 'a hand row over a clean derivation is admitted with no commit behind it, so the census records a repair nobody can find, which is the same hole M16 closes one arm over',
  },
  {
    id: 'M23',
    file: GENERATOR,
    anchor: '        if (declared.anchor !== undefined) {',
    becomes: '        if (false) {',
    oracle: GENERATOR,
    kills: '7b a repaired row that re-chooses its own anchor refuses',
    why: 'a repaired row re-chooses its anchor over a derivation that is clean, which is how a census starts describing a tree it was never measured against: the derivation says one construct and the row would say another',
  },
  {
    id: 'M24',
    file: GATE,
    anchor: '  if (repaired < REPAIRED_FLOOR) {',
    becomes: '  if (false) {',
    oracle: GATE,
    kills: 'r3 both ratchets fire',
    why: 'the repaired count stops being a ratchet, so a repair un-happens by being edited out of the census, which is exactly what CLOSED_FLOOR exists to prevent for the other half',
  },
  {
    id: 'M25',
    file: GATE,
    anchor: '      } else if (!commitExists(row.repairedBy)) {',
    becomes: '      } else if (false) {',
    oracle: GATE,
    kills: 'r3 a repaired row naming a commit this repository lacks is a problem',
    why: 'the one field claiming a defect is gone while its line is still there stops being resolved against git, so the claim becomes a sentence rather than a reference, which is the weakness rule 4 was written for',
  },
]

/**
 * Edits that must NOT be caught, and each one's edit is exactly as wide as its sentence.
 *
 * That width is the whole discipline here: a null arm whose edit is narrower than what it claims
 * measures the NEGATION of its claim, which happened twice in one session on 2026-11-11, in
 * metering's M12 and egress's M9. So "renaming a local changes nothing" renames the local at EVERY
 * one of its occurrences inside the function, and not just at the one that was easy to anchor.
 */
const NULLS = [
  {
    id: 'N1',
    file: GATE,
    // THE EDIT IS AS WIDE AS THE SENTENCE, and the first version of this arm was not: it claimed to
    // rename the accumulator and renamed two of its fifteen occurrences, which is not a rename but a
    // `ReferenceError`, so the arm came back NOISY having measured the negation of its own claim.
    // That is the failure the user named twice on 2026-11-11, in metering's M12 and egress's M9, and
    // this is the third. `file` is local to the loop body and occurs exactly twice, both inside this
    // one contiguous block, so renaming it here is the whole rename.
    edits: [
      [
        "    const file = row.location.slice(0, row.location.lastIndexOf(':'))\n    let source\n    try {\n      source = readFile(file)",
        "    const subjectFile = row.location.slice(0, row.location.lastIndexOf(':'))\n    let source\n    try {\n      source = readFile(subjectFile)",
      ],
    ],
    oracle: GATE,
    why: 'renaming a loop-local at every one of its occurrences is a rename and nothing else, so every rule has to stay exactly as loud',
  },
  {
    id: 'N2',
    file: GATE,
    edits: [['export function auditAnchors(', '// normalise countOf closedBy REASON_FLOOR CLOSED_FLOOR\nexport function auditAnchors(']],
    oracle: GATE,
    why: 'a comment naming five of the symbols the rules read is prose, and a suite that goes red over it is reading its own explanation, which is the defect check-mutant-campaigns rule 2 is built on',
  },
  {
    id: 'N3',
    file: GENERATOR,
    edits: [['export function normalise(source) {', 'export function normalise(source)  {']],
    oracle: GENERATOR,
    why: 'one extra space in a signature is whitespace, and the generator judges code with comments stripped rather than source bytes, so nothing may move',
  },
]

/**
 * A fresh scratch tree holding the three modules the oracles need, and nothing else.
 *
 * `mkdtempSync` rather than a hand-rolled `tmpdir()/prefix-<pid>`, which is what this was first
 * written as: rule 5 of `check-mutant-campaigns.mjs` reads the parse tree for that exact call to
 * judge a `scratch` posture, and it was right to, because the hand-rolled version is a uniqueness
 * guarantee re-implemented one worse. Two concurrent runs with a recycled pid share a directory.
 */
function stage() {
  const dir = mkdtempSync(join(tmpdir(), 'kill-location-anchors-'))
  for (const rel of [GATE, GENERATOR, READER, RENAMES]) {
    mkdirSync(join(dir, dirname(rel)), { recursive: true })
    cpSync(join(ROOT, rel), join(dir, rel))
  }
  return dir
}

/** How long one oracle may take before the mutation is judged to have hung it. */
const ORACLE_BUDGET_MS = 60_000

/**
 * The oracle's exit code, or `'hung'`.
 *
 * THE BUDGET IS PER ORACLE AND IS NOT A `timeout` AROUND THE CAMPAIGN, which is the thing this
 * repository forbids and for a measured reason: a `timeout` around the whole run sends `SIGTERM`,
 * leaves the remaining mutants unplanted and reports a green campaign. A budget around ONE oracle is
 * the opposite. It produces a THIRD verdict rather than a pass, and the verdict is reported by name,
 * because a mutation that hangs the suite has been detected and has not been asserted against, and
 * those are not the same evidence. M21 is the case that bought this: without `countOf`'s empty-needle
 * guard the loop never ends, since `''.indexOf` at an offset past the end answers the length instead
 * of -1, so the guard turns out to prevent a hang rather than a wrong count.
 *
 * Spawned directly, never through a shell and never through a pipe: a pipe hands back the pipe's own
 * exit code, which is finding 7 of the wave 4 record.
 */
function oracle(dir, script) {
  try {
    execFileSync(process.execPath, [script, '--self-test'], {
      cwd: dir,
      stdio: 'pipe',
      timeout: ORACLE_BUDGET_MS,
      killSignal: 'SIGKILL',
    })
    return 0
  } catch (error) {
    if (error.code === 'ETIMEDOUT' || error.signal === 'SIGKILL') return 'hung'
    return typeof error.status === 'number' ? error.status : 1
  }
}

function applyEdits(dir, file, edits) {
  const path = join(dir, file)
  let source = readFileSync(path, 'utf8')
  for (const [from, to] of edits) {
    let count = 0
    let at = 0
    for (;;) {
      at = source.indexOf(from, at)
      if (at === -1) break
      count += 1
      at += 1
    }
    if (count !== 1) {
      return `anchor occurs ${count} time(s), need exactly one: ${JSON.stringify(from.slice(0, 60))}`
    }
    source = source.replace(from, to)
  }
  writeFileSync(path, source)
  return null
}

function dryRun() {
  const dir = stage()
  let bad = 0
  try {
    for (const mutant of [...MUTANTS, ...NULLS]) {
      const edits = mutant.edits ?? [[mutant.anchor, mutant.becomes]]
      const source = readFileSync(join(dir, mutant.file), 'utf8')
      for (const [from] of edits) {
        let count = 0
        let at = 0
        for (;;) {
          at = source.indexOf(from, at)
          if (at === -1) break
          count += 1
          at += 1
        }
        if (count !== 1) {
          bad += 1
          console.error(`${mutant.id}: anchor occurs ${count} time(s) in ${mutant.file}`)
          console.error(`    ${JSON.stringify(from.slice(0, 80))}`)
        }
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
  if (bad > 0) {
    console.error(`\ndry run: ${bad} anchor(s) no longer name code that is there.`)
    return 1
  }
  console.log(`dry run: ${MUTANTS.length} mutant(s) and ${NULLS.length} null arm(s), every anchor matches exactly once`)
  return 0
}

function campaign() {
  const dir = stage()
  const cleanup = () => rmSync(dir, { recursive: true, force: true })
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.on(signal, () => {
      cleanup()
      process.exit(130)
    })
  }

  const pristine = new Map()
  for (const rel of [GATE, GENERATOR]) pristine.set(rel, readFileSync(join(dir, rel), 'utf8'))

  const alive = []
  const hung = []
  const noisy = []
  try {
    // The null arm goes FIRST, because a suite that is red before any mutant is planted scores every
    // mutant as caught and the whole run is worthless.
    for (const rel of [GATE, GENERATOR]) {
      if (oracle(dir, rel) !== 0) {
        console.error(`the unmutated ${rel} self-test is already red; the campaign would score everything as caught`)
        return 1
      }
    }

    for (const mutant of MUTANTS) {
      const problem = applyEdits(dir, mutant.file, [[mutant.anchor, mutant.becomes]])
      if (problem !== null) {
        console.error(`${mutant.id}: ${problem}`)
        alive.push({ ...mutant, note: 'could not be planted' })
        continue
      }
      const code = oracle(dir, mutant.oracle)
      writeFileSync(join(dir, mutant.file), pristine.get(mutant.file))
      const verdict = code === 0 ? 'ALIVE ' : code === 'hung' ? 'hung  ' : 'killed'
      if (code === 0) alive.push(mutant)
      // The hang posture is held in BOTH directions. A mutant declared to hang and killed by an
      // assertion means the suite grew a case nobody claimed; one that hangs undeclared means a rule
      // acquired a loop. Either way the declaration has stopped describing the run, which is how an
      // honest third verdict becomes an exemption.
      if (code === 'hung' && mutant.hangs !== true) {
        hung.push({ ...mutant, note: 'hung and is NOT declared to' })
        alive.push({ ...mutant, note: 'hung without a declaration, so nothing asserted against it' })
      } else if (code === 'hung') {
        hung.push(mutant)
      } else if (mutant.hangs === true) {
        alive.push({ ...mutant, note: `declared to hang the oracle and exited ${code} instead` })
      }
      console.log(`  ${verdict}  ${mutant.id.padEnd(4)} ${mutant.why.slice(0, 96)}`)
    }

    for (const arm of NULLS) {
      const problem = applyEdits(dir, arm.file, arm.edits)
      if (problem !== null) {
        console.error(`${arm.id}: ${problem}`)
        noisy.push({ ...arm, note: 'could not be planted' })
        continue
      }
      const code = oracle(dir, arm.oracle)
      writeFileSync(join(dir, arm.file), pristine.get(arm.file))
      if (code !== 0) noisy.push(arm)
      console.log(`  ${code === 0 ? 'silent' : 'NOISY '}  ${arm.id.padEnd(4)} ${arm.why.slice(0, 96)}`)
    }
  } finally {
    cleanup()
  }

  console.log(
    `\ncampaign: ${MUTANTS.length} mutant(s), ${MUTANTS.length - alive.length - hung.length} killed by an ` +
      `assertion, ${hung.length} detected by hanging the oracle, ${alive.length} alive; ` +
      `${NULLS.length} null arm(s), ${NULLS.length - noisy.length} silent`
  )
  for (const mutant of hung) {
    console.log(`hung   ${mutant.id} in ${mutant.file}: the oracle never returned, so nothing asserted against it`)
    console.log(`       ${mutant.why}`)
  }
  for (const mutant of alive) {
    console.error(`ALIVE  ${mutant.id} in ${mutant.file}: expected "${mutant.kills}" to kill it`)
    console.error(`       ${mutant.why}`)
  }
  for (const arm of noisy) {
    console.error(`NOISY  ${arm.id} in ${arm.file}: a semantically irrelevant edit turned the suite red`)
    console.error(`       ${arm.why}`)
  }
  return alive.length + noisy.length > 0 ? 1 : 0
}

if (import.meta.main === undefined) {
  console.error(`this script needs Node >= 24.2.0, where import.meta.main exists. This is ${process.version}.`)
  process.exit(2)
}
if (import.meta.main) {
  process.exit(process.argv.includes('--dry-run') ? dryRun() : campaign())
}
