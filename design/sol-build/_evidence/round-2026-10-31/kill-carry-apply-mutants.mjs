#!/usr/bin/env node
/**
 * The mutant campaign that holds the four cases the closing round of
 * `WAVE-2-2026-10-31-the-carry.md` added to `carry-apply.mjs`.
 *
 * WHY IT IS COMMITTED. The round measured that six of twelve mutants of `carry-apply.mjs` survived its
 * 16-case self-test, and that one of the six, the multi-edit cursor, corrupts 111 of the carry's 280
 * outputs. Four cases were added for the two that a case could reach. A case nobody has watched fail is
 * not a case, so this is the script that watched them, and it is here so that a later wave can watch
 * them again rather than take this record's word.
 *
 * WHAT IT DOES. It copies `design/sol-build` into a scratch tree, plants each mutant in the copy, runs
 * the suite there and asserts the exit code. It writes nothing in the repository and needs no corpus,
 * because the suite is a pure function of the module. The null mutant, the unchanged copy, must stay
 * green: a campaign where everything is red proves nothing.
 *
 * This is not a scanner and declares no corpus. It measures the repository it sits in.
 *
 * Run:  node design/sol-build/_evidence/round-2026-10-31/kill-carry-apply-mutants.mjs
 */
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join, resolve, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'

// Node 24.2.0 is where `import.meta.main` begins to exist. Below it the global is `undefined`,
// every guard below reads false and this script exits 0 having examined nothing, which is how
// all 33 of them were silent no-ops while `engines.node` still said `>=24.0.0`. Measured with a
// 24.1.0 binary on 2026-10-31. A floor that is not read is not a floor, so this refuses.
if (import.meta.main === undefined) {
  console.error(`this script needs Node >= 24.2.0, where import.meta.main exists. This is ${process.version}.`)
  process.exit(2)
}

const HERE = dirname(fileURLToPath(import.meta.url))
const BUNDLE = resolve(HERE, '..', '..')

/**
 * Each mutant is one edit a maintainer could plausibly make, with the case that must catch it. The
 * two that survived the 16 cases are first; the rest are the ones the round confirmed were already
 * caught, kept so that a weakening of an old case shows up here too.
 */
const MUTANTS = [
  {
    id: 'M6  multi-edit cursor starts from zero',
    from: 'out += source.slice(cursor, site.start)',
    to: 'out += source.slice(0, site.start)',
    caught: 'rewrite: two edits stitch the text between them',
    note: 'survived the 16 cases and changes 111 of the 280 carried outputs',
  },
  {
    id: 'M12 the comment stripper is not used',
    from: 'const clean = stripComments(source)\n  const sites = []',
    to: 'const clean = source\n  const sites = []',
    caught: 'sites: an import line inside a block comment is not a site',
    note: 'survived the 16 cases, because both comment cases used a line comment',
  },
  {
    id: 'M8  the relative-specifier guard is removed',
    from: "if (!site.spec.startsWith('.')) continue",
    to: 'if (false) continue',
    caught: 'rewrite: a bare specifier is neither rewritten nor reported',
    note: 'survived the 16 cases and the first four the round added, so it needed a fifth',
  },
]

/**
 * Ask whether every mutant still names code that is there, and write nothing.
 *
 * It comes before the scratch directory on purpose: a dry run that made a temporary tree first would
 * leave one behind on every call from `scripts/check-mutant-campaigns.mjs`, which runs this thirteen
 * times in the per-item line. The three mutants here are the ones that survived the sixteen cases,
 * so a moved target is the difference between a suite that caught them and a suite nobody has
 * measured since 2026-10-31.
 */
if (process.argv.includes('--dry-run')) {
  const source = readFileSync(join(BUNDLE, 'carry-apply.mjs'), 'utf8')
  let missing = 0
  for (const m of MUTANTS) {
    if (!source.includes(m.from)) {
      console.log(`MISSING  ${m.id}  design/sol-build/carry-apply.mjs  ${JSON.stringify(m.from.slice(0, 70))}`)
      missing += 1
    }
  }
  console.log(
    missing === 0
      ? `dry run: all ${MUTANTS.length} mutant(s) still name code that is there`
      : `dry run: ${missing} target(s) absent, so the campaign has stopped measuring what it names`
  )
  process.exit(missing === 0 ? 0 : 1)
}

const scratch = mkdtempSync(join(tmpdir(), 'round-2026-10-31-'))
try {
  cpSync(BUNDLE, join(scratch, 'design', 'sol-build'), { recursive: true })
  const target = join(scratch, 'design', 'sol-build', 'carry-apply.mjs')
  const pristine = readFileSync(target, 'utf8')

  const run = () => {
    try {
      return { code: 0, out: execFileSync(process.execPath, ['design/sol-build/carry-apply.mjs', '--self-test'], { cwd: scratch, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) }
    } catch (e) {
      return { code: e.status ?? 1, out: `${e.stdout ?? ''}${e.stderr ?? ''}` }
    }
  }

  const problems = []
  const base = run()
  console.log(`null mutant, nothing changed: exit=${base.code}  ${base.out.trim().split('\n').pop()}`)
  if (base.code !== 0) problems.push('the null mutant is red, so nothing below means anything')

  for (const m of MUTANTS) {
    if (!pristine.includes(m.from)) {
      problems.push(`${m.id}: its anchor is gone from the module, so this mutant was never planted`)
      continue
    }
    writeFileSync(target, pristine.replace(m.from, m.to), 'utf8')
    const r = run()
    const failed = r.out.split('\n').filter((l) => /FALLA|FAIL/i.test(l)).map((l) => l.trim())
    console.log(`${m.id}: exit=${r.code} ${r.code === 0 ? 'SURVIVED' : 'killed'}  (${m.note})`)
    for (const l of failed.slice(0, 2)) console.log(`      ${l}`)
    if (r.code === 0) problems.push(`${m.id} survives, and the case meant to catch it is "${m.caught}"`)
    writeFileSync(target, pristine, 'utf8')
  }

  const after = run()
  console.log(`restored: exit=${after.code}  ${after.out.trim().split('\n').pop()}`)
  if (after.code !== 0) problems.push('the module did not come back green after the campaign')

  if (problems.length) {
    for (const p of problems) console.error(`VIOLACION  ${p}`)
    process.exit(1)
  }
  console.log(`mutants planted: ${MUTANTS.length}   all killed, null mutant green`)
} finally {
  rmSync(scratch, { recursive: true, force: true })
}
