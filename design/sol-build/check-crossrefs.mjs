/**
 * Checks that every cross-document reference in this bundle resolves, and that every deferred
 * mechanism is answered by name in the document it defers to.
 *
 * WHY THIS EXISTS. `build-invariants.mjs` parses invariant BLOCKS rather than document names,
 * because the AI bundle's crosswalk gate proved that a table keyed on a document name never notices
 * that the document lost the claim. It has one hole, and the hole is its own escape hatch: an
 * invariant may write `*Mechanism.* See `10-platform.md`` and the gate accepts it, having checked
 * that the sentence is well formed and nothing else. The filename is not opened. So a deferral
 * survives its target being renumbered, renamed, or rewritten into something that no longer carries
 * the mechanism, and the block still reads complete in INVARIANTS.md.
 *
 * That is the R4 shape this bundle exists to eliminate, committed by the bundle's own instrument: a
 * control that is resolved, validated, documented, and read by nobody.
 *
 * MEASURED, at the time this was written. The bundle carries 90 backticked references to other
 * documents and three deferring invariants. Nothing checked any of them. Two references,
 * `05-egress.md` and `08-cost-quota.md`, resolve to no file in this directory at all: both are
 * legitimate, because both name documents in `design/ai-rebuild/`, and that is precisely why rule 1
 * resolves against the sibling bundles too rather than failing on a filename it does not recognise.
 * A rule that fired on those nine sites would have been switched off in a week.
 *
 * THE THREE RULES, and the different failure each one catches.
 *
 *  1. A reference names a file that exists, here or in a sibling bundle under `design/`. Catches the
 *     renumber: moving `11-config-boot.md` to `12` leaves twenty references pointing at nothing.
 *  2. A DEFERRAL targets a document in THIS bundle. Catches a mechanism deferred out of the bundle,
 *     which is not a mechanism this bundle can keep: `design/ai-rebuild/` is not gated from here.
 *  3. The deferral target ANSWERS the deferring invariant by name, with an `*Answers.*` line. Catches
 *     the live filename whose document no longer carries the mechanism, which rules 1 and 2 cannot
 *     see because the file is still there and still in this bundle.
 *
 * Rule 3 is the reason the other two are worth having. Without it, a deferral is a pointer somebody
 * has to follow and hope, which is the definition of prose, and 00-foundation discipline rule 10
 * says prose is not a control.
 *
 * Run:  node design/sol-build/check-crossrefs.mjs
 * Test: node design/sol-build/check-crossrefs.mjs --self-test
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'

const DIR = 'design/sol-build'
const DESIGN = 'design'

/** A backticked reference to a numbered design document, anywhere in the prose. */
const REF = /`(\d\d-[a-z0-9-]+\.md)`/g

/**
 * A deferral: an invariant field whose whole content is a pointer at another document. The field
 * list is exactly the one `build-invariants.mjs` lets a deferral satisfy, so this gate covers the
 * hole in that gate rather than inventing a second, differently shaped one.
 */
const DEFERRAL = /^\*(Mechanism|Fail posture|Additive or breaking)\.\*\s*See `(\d\d-[a-z0-9-]+\.md)`/gm

/** The back-reference that closes a deferral. `*Answers.* `06-isolation.md`'s ISO-04.` */
const ANSWER = /^\*Answers\.\*\s*`(\d\d-[a-z0-9-]+\.md)`'s\s+([A-Z]{3}-\d{2})/gm

/** An invariant opening. Same regex the other two gates use, so the three cannot disagree. */
const INVARIANT = /^\*\*([A-Z]{3}-\d{2})\.\s+([^*]+?)\*\*/gm

/**
 * Which invariant a deferral belongs to: the nearest invariant opening ABOVE it. A deferral is a
 * field inside a block, so its owner is whatever block it sits in, and a deferral that sits in no
 * block at all is itself a finding rather than something to skip.
 */
export function attributeDeferrals(text) {
  const opens = [...text.matchAll(INVARIANT)].map((m) => ({ id: m[1], at: m.index }))
  const out = []
  for (const m of text.matchAll(DEFERRAL)) {
    let owner = null
    for (const o of opens) {
      if (o.at < m.index) owner = o
      else break
    }
    out.push({ field: m[1], target: m[2], owner: owner?.id ?? null, at: m.index })
  }
  return out
}

/**
 * The gate. Pure over its inputs so `--self-test` can plant each violation against a patched input
 * rather than against the filesystem, which is `19-verification.md`'s V2: a mutant is a patched
 * input, never a flag the production path reads.
 *
 * `docs` is a Map of filename to text for this bundle. `siblingDocs` is the set of filenames that
 * exist in any other bundle under `design/`.
 */
export function validate({ docs, siblingDocs }) {
  const v = []
  const here = new Set(docs.keys())

  for (const [doc, text] of docs) {
    for (const m of text.matchAll(REF)) {
      const target = m[1]
      if (here.has(target) || siblingDocs.has(target)) continue
      v.push(`${doc}: references \`${target}\`, which is no document in this bundle or any bundle beside it`)
    }
  }

  const answers = new Map()
  for (const [doc, text] of docs) {
    for (const m of text.matchAll(ANSWER)) {
      const [, fromDoc, fromId] = m
      if (!here.has(fromDoc)) {
        v.push(`${doc}: answers \`${fromDoc}\`'s ${fromId}, and this bundle has no ${fromDoc}`)
        continue
      }
      const ids = new Set([...docs.get(fromDoc).matchAll(INVARIANT)].map((x) => x[1]))
      if (!ids.has(fromId)) {
        v.push(`${doc}: answers \`${fromDoc}\`'s ${fromId}, which ${fromDoc} does not contain`)
        continue
      }
      if (!answers.has(doc)) answers.set(doc, new Set())
      answers.get(doc).add(`${fromDoc}#${fromId}`)
    }
  }

  for (const [doc, text] of docs) {
    for (const d of attributeDeferrals(text)) {
      if (d.owner === null) {
        v.push(`${doc}: a "${d.field}" deferral to \`${d.target}\` sits inside no invariant block`)
        continue
      }
      if (!here.has(d.target)) {
        v.push(
          `${doc}: ${d.owner} defers its ${d.field.toLowerCase()} to \`${d.target}\`, which is not a document in this bundle. A mechanism deferred outside the bundle is not one this bundle keeps`
        )
        continue
      }
      const want = `${doc}#${d.owner}`
      if (!(answers.get(d.target) ?? new Set()).has(want)) {
        v.push(
          `${doc}: ${d.owner} defers its ${d.field.toLowerCase()} to \`${d.target}\`, and ${d.target} never answers it. Add "*Answers.* \`${doc}\`'s ${d.owner}." to the invariant there that carries the mechanism`
        )
      }
    }
  }
  return v
}

function selfTest() {
  const base = () => ({
    docs: new Map([
      [
        '06-isolation.md',
        '**ISO-04. The firewall is reachable.**\n\n*Mechanism.* See `10-platform.md`.\n',
      ],
      [
        '10-platform.md',
        '**PLT-01. Plugin code receives capabilities as a value.**\n\n*Answers.* `06-isolation.md`\'s ISO-04.\n',
      ],
    ]),
    siblingDocs: new Set(['05-egress.md']),
  })
  const patch = (fn) => {
    const b = base()
    fn(b)
    return b
  }
  const cases = [
    ['a clean bundle passes', base(), 0],
    [
      'a reference to no document anywhere fails',
      patch((b) => b.docs.set('99-x.md', 'see `77-ghost.md` for this')),
      1,
    ],
    [
      'a reference to a sibling bundle passes',
      patch((b) => b.docs.set('99-x.md', "the AI bundle's `05-egress.md` prescribes a fix")),
      0,
    ],
    [
      'a deferral whose target vanished fails twice, as a dangling ref and as an unanswered deferral',
      patch((b) => {
        b.docs.set('06-isolation.md', '**ISO-04. X.**\n\n*Mechanism.* See `77-gone.md`.\n')
      }),
      2,
    ],
    [
      'a deferral the target stops answering fails',
      patch((b) => b.docs.set('10-platform.md', '**PLT-01. Plugin code.**\n\nno answer here\n')),
      1,
    ],
    [
      'an answer naming an invariant the target does not have fails',
      patch((b) =>
        b.docs.set('10-platform.md', "**PLT-01. X.**\n\n*Answers.* `06-isolation.md`'s ISO-09.\n")
      ),
      // The phantom answer, and I4 left unanswered as a result.
      2,
    ],
    [
      'an answer naming a document this bundle does not have fails',
      patch((b) =>
        b.docs.set(
          '10-platform.md',
          // The phantom target is a SIBLING bundle's document, deliberately. Naming a file that
          // exists nowhere would trip rule 1 as well, and a fixture that plants two defects while
          // claiming one stops testing its own rule the moment either fires. That is the badly
          // written mutant, and this case was written that way first.
          "**PLT-01. X.**\n\n*Answers.* `06-isolation.md`'s ISO-04.\n\n*Answers.* `05-egress.md`'s ZZZ-01.\n"
        )
      ),
      1,
    ],
    [
      'a deferral outside the bundle fails even though the file exists in a sibling',
      patch((b) => {
        b.docs.set('06-isolation.md', '**ISO-04. X.**\n\n*Mechanism.* See `05-egress.md`.\n')
      }),
      1,
    ],
    [
      'a deferral inside no invariant block fails rather than being skipped',
      patch((b) => b.docs.set('99-x.md', '*Mechanism.* See `10-platform.md`.\n')),
      1,
    ],
  ]
  let bad = 0
  for (const [name, input, expected] of cases) {
    const got = validate(input).length
    // EXACT, never `>=`. A case that goes red for a reason other than the one it plants stops
    // testing its own rule the day an unrelated rule starts firing on the fixture, which is the
    // trap `build-demand-coverage.mjs` records having fallen into once.
    const ok = got === expected
    if (!ok) bad++
    console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}  (violaciones: ${got}, esperadas: ${expected})`)
  }
  process.exit(bad === 0 ? 0 : 1)
}

if (process.argv.includes('--self-test')) selfTest()

const docs = new Map(
  readdirSync(DIR)
    .filter((f) => /^\d\d-.*\.md$/.test(f))
    .sort()
    .map((f) => [f, readFileSync(join(DIR, f), 'utf8')])
)

const siblingDocs = new Set()
for (const bundle of readdirSync(DESIGN)) {
  const dir = join(DESIGN, bundle)
  if (bundle === 'sol-build' || !existsSync(dir)) continue
  let names = []
  try {
    names = readdirSync(dir)
  } catch {
    continue
  }
  for (const f of names) if (/^\d\d-.*\.md$/.test(f)) siblingDocs.add(f)
}

const violations = validate({ docs, siblingDocs })
const refCount = [...docs.values()].reduce((n, t) => n + [...t.matchAll(REF)].length, 0)
const deferrals = [...docs.values()].reduce((n, t) => n + attributeDeferrals(t).length, 0)

console.log(
  `documentos: ${docs.size}   referencias: ${refCount}   diferimientos: ${deferrals}   ` +
    `documentos hermanos visibles: ${siblingDocs.size}`
)
for (const x of violations) console.log(`VIOLACION  ${x}`)
process.exitCode = violations.length > 0 ? 1 : 0
