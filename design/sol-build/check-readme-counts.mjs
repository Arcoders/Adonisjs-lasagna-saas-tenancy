/**
 * Checks that every number `README.md` states about a generated table still agrees with the table.
 *
 * WHY THIS EXISTS, MEASURED, AND WHY IT IS NOT A NEW IDEA. `README.md`'s document table describes the
 * four generated artefacts and states counts about them BY HAND: 157 symbols for `CROSSWALK.md`, 70
 * documents for `BUNDLE-IMPACT.md`, "All 121 invariants" for `INVARIANTS.md`, and "The 68 demands
 * ... 39 closed, 25 partial, 0 open, 4 declined" for `DEMAND-COVERAGE.md`. Every one of those is a
 * hand-written claim about a file a generator owns, and nothing checked any of them. This repository
 * has already made exactly this mistake once and fixed it in `8d8c922`, whose message is that the
 * onboarding file was still announcing a number it no longer had. The generated tables carry "Do not
 * edit by hand" at the top and are safe; the prose ABOUT them was the unguarded surface, and it is
 * the surface a new reader reads first.
 *
 * ALL FOUR CLAIMS WERE TRUE WHEN THIS GATE WAS WRITTEN, which is the point. A gate written on the day
 * a number breaks proves nothing about the number; a gate written while everything agrees is the one
 * that catches the next edit. The commit that adds `GRD-05` and `GRD-06` is that next edit: it moves
 * the invariant count from 121 to 123 and this gate goes red on `README.md` until the sentence is
 * updated, which is the demonstration rather than a rehearsal of it.
 *
 * WHY A MISSING NUMBER IS A VIOLATION AND NOT A SKIP. Each claim is two regexes, one over the
 * generated file and one over the README row. If either stops matching, the run FAILS and says which
 * side went quiet. A gate that silently checks nothing because somebody reworded a sentence is the
 * `R6` collapse this bundle is named after, and it is the specific way a counting guard rots: the
 * number it guards gets reworded out of its reach and the green run afterwards means nothing. There
 * is no allowlist here on purpose, so the only way to retire a claim is to delete its row below,
 * where a reviewer sees it.
 *
 * WHAT IT DOES NOT DO. It compares numbers a generator printed against numbers a human typed. It
 * cannot tell whether the generator is right, and it says nothing about prose that carries no
 * number, which is most of `README.md`. Its subject is eight integers across five files.
 *
 * Run:  node design/sol-build/check-readme-counts.mjs
 * Test: node design/sol-build/check-readme-counts.mjs --self-test
 */
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'

const DIR = 'design/sol-build'

/**
 * Every hand-written number in `README.md` that a generated table also states.
 *
 * `generated` and `readme` must capture the SAME number of groups; the tuples are compared in order.
 * `label` is what a reader is told when they disagree, so it names the thing rather than the regex.
 */
export const CLAIMS = [
  {
    label: 'CROSSWALK.md symbol count',
    file: 'CROSSWALK.md',
    // Not anchored to a line start: the generator wraps its prose, and this number lands mid-line.
    generated: /(\d+) symbols,/,
    readme: /\| `CROSSWALK\.md` \| (\d+) symbols/,
  },
  {
    label: 'BUNDLE-IMPACT.md document count',
    file: 'BUNDLE-IMPACT.md',
    generated: /^(\d+) documents across \d+ bundles/m,
    readme: /\| `BUNDLE-IMPACT\.md` \| The (\d+) documents/,
  },
  {
    label: 'INVARIANTS.md invariant count',
    file: 'INVARIANTS.md',
    // Only the number the README actually states. An earlier version captured all four from the
    // generated side and made the last three optional in ONE group, which review showed collapses
    // whole: a README stating a wrong family count and a wrong document count inside that group
    // matched nothing, the group vanished, and the run went green on two visibly wrong numbers. A
    // claim now captures exactly what both sides state, and a second claim is how you add a number.
    generated: /^(\d+) invariants in/m,
    readme: /\| `INVARIANTS\.md` \| All (\d+) invariants/,
  },
  {
    label: 'DEMAND-COVERAGE.md demand total',
    file: 'DEMAND-COVERAGE.md',
    generated: /^(\d+) demands from/m,
    readme: /\| `DEMAND-COVERAGE\.md` \| The (\d+) demands/,
  },
  {
    label: 'CARRY-MANIFEST.md file count',
    file: 'CARRY-MANIFEST.md',
    generated: /^Every file wave 2 has to decide about: (\d+) files/m,
    readme: /\| `CARRY-MANIFEST\.md` \| The (\d+) files/,
  },
  {
    // The number this instrument exists for. It is a separate claim rather than a second group on
    // the row above, for the reason the INVARIANTS.md claim gives: a claim captures exactly what
    // both sides state, and a group made optional to carry two numbers collapses whole.
    label: 'CARRY-MANIFEST.md unrowed count',
    file: 'CARRY-MANIFEST.md',
    generated: /, (\d+) with no row \(ceiling/,
    readme: /\| `CARRY-MANIFEST\.md` \|[^|]*?(\d+) have no row today/,
  },
  {
    label: 'DEMAND-COVERAGE.md verdict split',
    file: 'DEMAND-COVERAGE.md',
    generated: /(\d+) closed, (\d+) partial, (\d+) open, (\d+) declined/,
    // Anchored on its own table row like its four siblings. Unanchored, `exec` took the first match
    // anywhere in README.md, so any earlier sentence quoting a historical split satisfied the claim
    // while the table row beneath it was stale. README.md and CLAUDE.md both already carry sentences
    // of exactly that shape, so this was reachable rather than theoretical.
    readme: /\| `DEMAND-COVERAGE\.md` \|[^|]*?(\d+) closed, (\d+) partial, (\d+) open, (\d+) declined/,
  },
]

/**
 * The gate. Pure over its inputs so `--self-test` plants each violation against a patched input
 * rather than against the filesystem, which is `19-verification.md`'s `VRF-02`.
 *
 * `files` is a Map of bare filename to text, covering `README.md` and every generated table.
 */
export function validate({ files, claims = CLAIMS }) {
  const v = []
  let checked = 0
  const readme = files.get('README.md')
  if (readme === undefined) {
    v.push('README.md was not read, so no claim could be checked')
    return { violations: v, checked }
  }

  for (const c of claims) {
    const text = files.get(c.file)
    if (text === undefined) {
      v.push(`${c.label}: ${c.file} was not read, so the claim could not be checked`)
      continue
    }
    const g = c.generated.exec(text)
    if (!g) {
      v.push(`${c.label}: ${c.file} no longer states it where this gate looks`)
      continue
    }
    const r = c.readme.exec(readme)
    if (!r) {
      v.push(`${c.label}: README.md no longer states it where this gate looks`)
      continue
    }
    // Every captured group is compared. There is no optional part: a claim captures exactly what
    // both sides state, so a group that fails to match is a violation rather than a silent skip.
    for (let i = 1; i < g.length; i++) {
      if (r[i] === undefined) {
        v.push(`${c.label}: README.md states nothing for part ${i}, which ${c.file} gives as ${g[i]}`)
        continue
      }
      checked++
      if (r[i] !== g[i]) {
        v.push(`${c.label}: README.md says ${r[i]} and ${c.file} says ${g[i]}`)
      }
    }
  }

  return { violations: v, checked }
}

function selfTest() {
  const base = {
    files: new Map([
      ['README.md',
        '| `CROSSWALK.md` | 157 symbols mapped. | **generated** |\n' +
        '| `BUNDLE-IMPACT.md` | The 70 documents in three bundles. | **generated** |\n' +
        '| `INVARIANTS.md` | All 121 invariants, addressed to the line. | **generated** |\n' +
        '| `DEMAND-COVERAGE.md` | The 68 demands: 39 closed, 25 partial, 0 open, 4 declined. | **generated** |\n' +
        '| `CARRY-MANIFEST.md` | The 368 files of the frozen package. 368 have no row today. | **generated** |\n'],
      ['CROSSWALK.md', 'Blah.\n157 symbols,\n579 import sites, 13 packages.\n'],
      ['CARRY-MANIFEST.md', 'Every file wave 2 has to decide about: 368 files of the package frozen at `e861abd`. 0 placed, 368 with no row (ceiling 368).\n'],
      ['BUNDLE-IMPACT.md', '70 documents across 3 bundles name at least one moved symbol.\n'],
      ['INVARIANTS.md', '121 invariants in 21 families across 21 documents. 53 are breaking.\n'],
      ['DEMAND-COVERAGE.md', '68 demands from `design/core-readiness/DEMANDS.md`. 39 closed, 25 partial, 0 open, 4 declined.\n'],
    ]),
  }
  const patch = (fn) => { const f = new Map(base.files); fn(f); return { files: f } }
  const cases = [
    ['a README that agrees with every table passes', base, 0],
    ['a stale invariant count fails',
      patch((f) => f.set('INVARIANTS.md', '123 invariants in 21 families across 21 documents. 53 are breaking.\n')), 1],
    ['a stale symbol count fails',
      patch((f) => f.set('CROSSWALK.md', 'Blah.\n158 symbols,\n579 import sites, 13 packages.\n')), 1],
    ['a stale document count fails',
      patch((f) => f.set('BUNDLE-IMPACT.md', '71 documents across 3 bundles name at least one moved symbol.\n')), 1],
    ['a stale demand total fails',
      patch((f) => f.set('DEMAND-COVERAGE.md', '69 demands from x. 39 closed, 25 partial, 0 open, 4 declined.\n')), 1],
    ['a moved demand verdict fails on every part that changed',
      patch((f) => f.set('DEMAND-COVERAGE.md', '68 demands from x. 40 closed, 24 partial, 0 open, 4 declined.\n')), 2],
    // Surgical on purpose: reword ONE row and leave the rest. Replacing the whole README removes
    // four other claims as well, and the case then measures the fixture rather than the rule.
    ['a README that reworded one claim out of reach fails rather than skipping',
      patch((f) => f.set('README.md', f.get('README.md').replace('157 symbols mapped', 'lots of symbols mapped'))), 1],
    ['a generated table that stopped stating its number fails rather than skipping',
      patch((f) => f.set('INVARIANTS.md', 'Some invariants, addressed to the line.\n')), 1],
    ['a missing generated table fails rather than skipping',
      patch((f) => f.delete('INVARIANTS.md')), 1],
    ['a missing README fails once and stops',
      patch((f) => f.delete('README.md')), 1],
    // Found by review: the verdict claim used to be unanchored on both sides, so a sentence anywhere
    // above the table satisfied it while the table row itself was stale.
    ['a historical split quoted above the table does not satisfy the verdict claim',
      patch((f) => f.set('README.md',
        'When the mapping was first built it read 41 closed, 23 partial, 0 open, 4 declined.\n' +
        f.get('README.md').replace('39 closed, 25 partial, 0 open, 4 declined',
                                   '38 closed, 26 partial, 0 open, 4 declined'))), 2],
    // The instrument of 2026-09-21. The unrowed count is the number the whole table exists for,
    // and the front door states it, so the shrink is visible where a new reader looks first.
    ['a manifest whose unrowed count moved fails until the README moves with it',
      patch((f) => f.set('CARRY-MANIFEST.md', 'Every file wave 2 has to decide about: 368 files of the package frozen at `e861abd`. 12 placed, 356 with no row (ceiling 356).\n')), 1],
    ['a manifest whose file count moved fails',
      patch((f) => f.set('CARRY-MANIFEST.md', 'Every file wave 2 has to decide about: 369 files of the package frozen at `e861abd`. 0 placed, 368 with no row (ceiling 368).\n')), 1],
    // Null mutants.
    ['null mutant: reordering the README rows stays green',
      patch((f) => f.set('README.md',
        '| `DEMAND-COVERAGE.md` | The 68 demands: 39 closed, 25 partial, 0 open, 4 declined. | **generated** |\n' +
        '| `INVARIANTS.md` | All 121 invariants, addressed to the line. | **generated** |\n' +
        '| `BUNDLE-IMPACT.md` | The 70 documents in three bundles. | **generated** |\n' +
        '| `CROSSWALK.md` | 157 symbols mapped. | **generated** |\n' +
        '| `CARRY-MANIFEST.md` | The 368 files of the frozen package. 368 have no row today. | **generated** |\n')), 0],
    ['null mutant: rewording prose that carries no number stays green',
      patch((f) => f.set('BUNDLE-IMPACT.md', '70 documents across 3 bundles name at least one moved symbol. Reworded entirely.\n')), 0],
  ]
  let bad = 0
  for (const [name, input, want] of cases) {
    const { violations } = validate(input)
    const ok = violations.length === want
    if (!ok) bad++
    console.log(`${ok ? 'ok  ' : 'FALLA'}  ${name}  (violaciones: ${violations.length}, esperadas: ${want})`)
    if (!ok) for (const x of violations) console.log(`        ${x}`)
  }
  process.exitCode = bad > 0 ? 1 : 0
}

// Guarded, because this module exports helpers that its own self-test and other tools import, and
// an unguarded body means importing one gate silently runs a whole gate pass with whatever argv the
// importer happens to carry. Found on 2026-09-19 when a script that imported parseDeclared printed
// this gate's report instead of its own. The body below is unchanged and deliberately not
// re-indented, so the diff is this comment plus two lines.
// Node 24.2.0 is where `import.meta.main` begins to exist. Below it the global is `undefined`,
// every guard below reads false and this script exits 0 having examined nothing, which is how
// all 33 of them were silent no-ops while `engines.node` still said `>=24.0.0`. Measured with a
// 24.1.0 binary on 2026-10-31. A floor that is not read is not a floor, so this refuses.
if (import.meta.main === undefined) {
  console.error(`this script needs Node >= 24.2.0, where import.meta.main exists. This is ${process.version}.`)
  process.exit(2)
}
if (import.meta.main) {
if (process.argv.includes('--self-test')) {
  selfTest()
} else {
  const names = ['README.md', ...new Set(CLAIMS.map((c) => c.file))]
  const files = new Map()
  for (const n of names) {
    const p = join(DIR, n)
    if (existsSync(p)) files.set(n, readFileSync(p, 'utf8'))
  }
  const r = validate({ files })
  console.log(`numeros comparados: ${r.checked}   afirmaciones: ${CLAIMS.length}`)
  for (const x of r.violations) console.log(`VIOLACION  ${x}`)
  process.exitCode = r.violations.length > 0 ? 1 : 0
}
}
