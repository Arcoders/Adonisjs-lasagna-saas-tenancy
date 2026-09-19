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
 *  4. A reference to one of this bundle's dated records names a file in this bundle's directory, and
 *     a reference to `_evidence/` names a path that exists. Added 2026-09-16 by the cross-tenant
 *     review, which was about to cite a second record from many documents: rule 1's pattern only reads
 *     numbered documents, so the 105 references the numbered documents carried to the audit that day
 *     were resolved by nobody, and a misspelt record name would have read as a citation forever.
 *     Records live only here, so siblings do not count.
 *
 *     Hardened the same day, after panel 1 of that review planted three gate mutants that survived
 *     both the self-test and the real run, and six document spellings the first version never read.
 *     The subject is every markdown file in the bundle's directory and under its `_evidence/`, not
 *     only the numbered documents, because the records and the README cite records too. The token is
 *     any record-shaped name inside any backtick span, whatever surrounds it: a path prefix, a `#`
 *     anchor, or no `.md` at all. A record name carrying a path other than this bundle's is
 *     resolved at that path. Rules 2 and 3 stay on the numbered documents, which are the only ones that
 *     carry invariant blocks.
 *
 * Run:  node design/sol-build/check-crossrefs.mjs
 * Test: node design/sol-build/check-crossrefs.mjs --self-test
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { join, posix } from 'node:path'

const DIR = 'design/sol-build'
const DESIGN = 'design'

/** A backticked reference to a numbered design document, anywhere in the prose. */
const REF = /`(\d\d-[a-z0-9-]+\.md)`/g

/** Every backtick span on one line. Rule 4 reads inside each. */
export const SPAN = /`([^`\n]+)`/g

/**
 * A dated record's name inside a span, such as `AUDIT-2026-09-14.md` or
 * `REVIEW-2026-09-16-cross-tenant.md`, with or without its extension, and whatever path or anchor
 * surrounds it. Group 1 is the path before the name, possibly empty; group 2 the name without its
 * extension. Rule 4.
 */
export const RECORD_TOKEN = /((?:[A-Za-z0-9_.-]+\/)*)(?<![A-Za-z0-9])([A-Z]+-\d{4}-\d{2}-\d{2}[A-Za-z0-9-]*)(?:\.md)?(?![A-Za-z0-9-])/g

/** A span that is a path under the bundle's evidence directory, with an optional line or anchor. */
export const EVIDENCE_SPAN = /^(?:design\/sol-build\/)?(_evidence\/[^\s*<>:#]*)(?::\d+(?:-\d+)?)?(?:#\S*)?$/

/** Rule 4 reads every markdown file; rules 2 and 3 read the numbered documents only. */
export const isNumbered = (name) => /^\d\d-.*\.md$/.test(name)
export const isMarkdown = (name) => name.endsWith('.md')

/**
 * Where a record-shaped name points, as a path from the repository root. A bare name is this bundle's
 * record. A path starting with `.` is relative to the file that carries it, one starting with
 * `_evidence/` is relative to the bundle, and any other path is relative to the repository root.
 */
export function resolveRecordPath(doc, prefix, file) {
  if (prefix === '') return `${DIR}/${file}`
  if (prefix.startsWith('.')) return posix.normalize(`${DIR}/${posix.dirname(doc)}/${prefix}${file}`)
  if (prefix.startsWith('_evidence/')) return `${DIR}/${prefix}${file}`
  return posix.normalize(`${prefix}${file}`)
}

/** The filename shape of a dated record, for reading the directory. */
export const RECORD_FILE = /^[A-Z]+-\d{4}-\d{2}-\d{2}[A-Za-z0-9-]*\.md$/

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
 * `docs` is a Map of path to text for every markdown file this bundle carries, keyed relative to
 * the bundle's directory; the numbered documents among them are the ones rules 2 and 3 read.
 * `siblingDocs` is the set of numbered filenames that exist in any other bundle under `design/`.
 * `records` is the set of dated record filenames in this bundle's directory. `pathExists` answers
 * for a path relative to the repository root, and is how a record under another path and an evidence
 * path are resolved.
 */
export function validate({ docs, siblingDocs, records, pathExists }) {
  const v = []
  const here = new Set([...docs.keys()].filter(isNumbered))

  for (const [doc, text] of docs) {
    for (const m of text.matchAll(REF)) {
      const target = m[1]
      if (here.has(target) || siblingDocs.has(target)) continue
      v.push(`${doc}: references \`${target}\`, which is no document in this bundle or any bundle beside it`)
    }
    // Rule 4: every span, every record-shaped token in it, and the span itself when it is an
    // evidence path.
    for (const s of text.matchAll(SPAN)) {
      const span = s[1]
      for (const m of span.matchAll(RECORD_TOKEN)) {
        const [, prefix, name] = m
        const file = `${name}.md`
        const full = resolveRecordPath(doc, prefix, file)
        const atHome = full === `${DIR}/${file}`
        if (atHome ? records.has(file) : pathExists(full)) continue
        const why = atHome ? `this bundle has no ${file}` : `${full} does not exist`
        v.push(`${doc}: references the record \`${span}\`, and ${why}`)
      }
      const e = EVIDENCE_SPAN.exec(span)
      if (e && !pathExists(`${DIR}/${e[1]}`)) {
        v.push(`${doc}: references \`${span}\`, and ${DIR}/${e[1]} does not exist`)
      }
    }
  }

  const answers = new Map()
  for (const [doc, text] of docs) {
    if (!isNumbered(doc)) continue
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
    if (!isNumbered(doc)) continue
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
    records: new Set(['AUDIT-2026-09-14.md', 'REVIEW-2026-09-16-cross-tenant.md']),
    pathExists: (p) =>
      [
        `${DIR}/_evidence/review-2026-09-16/engine/RESULT.txt`,
        `${DIR}/_evidence/review-2026-09-16/types/`,
        'design/other-bundle/NOTES-2026-01-02.md',
      ].includes(p),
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
    [
      'a reference to a dated record that exists passes',
      patch((b) => b.docs.set('99-x.md', 'corrected by the audit (`AUDIT-2026-09-14.md`, finding 1)')),
      0,
    ],
    [
      'a reference to a dated record that does not exist fails, and a sibling bundle cannot answer it',
      patch((b) => {
        b.siblingDocs.add('AUDIT-2026-09-41.md')
        b.docs.set('99-x.md', 'corrected by the audit (`AUDIT-2026-09-41.md`, finding 1)')
      }),
      1,
    ],
    [
      'a record with a suffix after its date passes when it exists',
      patch((b) => b.docs.set('99-x.md', 'see `REVIEW-2026-09-16-cross-tenant.md`, section D')),
      0,
    ],
    [
      'a record with a suffix after its date fails when the date is misspelt',
      patch((b) => b.docs.set('99-x.md', 'see `REVIEW-2026-09-61-cross-tenant.md`, section D')),
      1,
    ],
    [
      'of two record references on one line, a wrong first one fails',
      patch((b) => b.docs.set('99-x.md', 'see `AUDIT-2026-09-41.md` and then `AUDIT-2026-09-14.md`')),
      1,
    ],
    [
      'of two record references on one line, a wrong second one fails',
      patch((b) => b.docs.set('99-x.md', 'see `AUDIT-2026-09-14.md` and then `AUDIT-2026-09-41.md`')),
      1,
    ],
    [
      'a record reference with this bundle as its path prefix is resolved as a record',
      patch((b) => b.docs.set('99-x.md', '`design/sol-build/REVIEW-2026-09-16-cross-tenant.md` and `design/sol-build/REVIEW-2026-09-61-cross-tenant.md`')),
      1,
    ],
    [
      'a record reference under another path is resolved at that path',
      patch((b) => b.docs.set('99-x.md', '`design/other-bundle/NOTES-2026-01-02.md` and `design/other-bundle/NOTES-2026-01-20.md`')),
      1,
    ],
    [
      'a record reference with an anchor, and one without its extension, are read',
      patch((b) => b.docs.set('99-x.md', '`AUDIT-2026-09-41.md#section-s`, `AUDIT-2026-09-41`, `AUDIT-2026-09-14.md#s` and `AUDIT-2026-09-14`')),
      2,
    ],
    [
      'an evidence path that exists passes, with a line suffix, a directory slash or the bundle prefix',
      patch((b) => b.docs.set('99-x.md', '`_evidence/review-2026-09-16/engine/RESULT.txt`, `_evidence/review-2026-09-16/engine/RESULT.txt:12`, `_evidence/review-2026-09-16/types/` and `design/sol-build/_evidence/review-2026-09-16/engine/RESULT.txt#o`')),
      0,
    ],
    [
      'an evidence path that does not exist fails',
      patch((b) => b.docs.set('99-x.md', 'observed in `_evidence/review-2026-09-16/engine/RESULTS.txt`')),
      1,
    ],
    [
      'a record reference in a file that is not a numbered document is still read: a README, a record, an evidence note',
      patch((b) => {
        b.docs.set('README.md', 'recorded in `AUDIT-2026-09-41.md`')
        b.docs.set('REVIEW-2026-09-16-cross-tenant.md', 'the meaning `AUDIT-2026-09-41.md` gives them')
        b.docs.set('_evidence/review-2026-09-16/README.md', 'every claim `../../REVIEW-2026-09-61-cross-tenant.md` marks')
      }),
      3,
    ],
    [
      'a record reference relative to the file that carries it is resolved from that file',
      patch((b) =>
        b.docs.set('_evidence/review-2026-09-16/README.md', 'every claim `../../REVIEW-2026-09-16-cross-tenant.md` marks')
      ),
      0,
    ],
    [
      'rules 2 and 3 do not read a file that is not a numbered document',
      // The dangling reference is rule 1's and is reported; the unowned deferral is not, for a record.
      patch((b) => b.docs.set('AUDIT-2026-09-14.md', 'a quoted field:\n*Mechanism.* See `77-gone.md`.\n')),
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

// Guarded, because this module exports helpers that its own self-test and other tools import, and
// an unguarded body means importing one gate silently runs a whole gate pass with whatever argv the
// importer happens to carry. Found on 2026-09-19 when a script that imported parseDeclared printed
// this gate's report instead of its own. The body below is unchanged and deliberately not
// re-indented, so the diff is this comment plus two lines.
if (import.meta.main) {
if (process.argv.includes('--self-test')) selfTest()

/** Every markdown file in the bundle's directory and under its `_evidence/`, relative to the bundle. */
function markdownUnder(rel = '') {
  const out = []
  for (const entry of readdirSync(join(DIR, rel), { withFileTypes: true })) {
    const path = rel === '' ? entry.name : `${rel}/${entry.name}`
    if (entry.isDirectory()) {
      if (rel !== '' || entry.name === '_evidence') out.push(...markdownUnder(path))
    } else if (isMarkdown(entry.name)) {
      out.push(path)
    }
  }
  return out
}

const docs = new Map(
  markdownUnder()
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

const records = new Set(readdirSync(DIR).filter((f) => RECORD_FILE.test(f)))

const violations = validate({ docs, siblingDocs, records, pathExists: (p) => existsSync(p) })
// The subject is wired here, where no self-test reaches, so the run asserts it read the files rule 4
// was hardened for: every record it resolves, and the README.
for (const must of ['README.md', ...records]) {
  if (!docs.has(must)) violations.push(`the gate did not read ${must}, and rule 4 reads every markdown file in the bundle`)
}
const numbered = [...docs].filter(([f]) => isNumbered(f)).map(([, t]) => t)
const refCount = numbered.reduce((n, t) => n + [...t.matchAll(REF)].length, 0)
const spans = [...docs.values()].flatMap((t) => [...t.matchAll(SPAN)].map((s) => s[1]))
const recordRefs = spans.reduce((n, s) => n + [...s.matchAll(RECORD_TOKEN)].length, 0)
const evidenceRefs = spans.filter((s) => EVIDENCE_SPAN.test(s)).length
const deferrals = numbered.reduce((n, t) => n + attributeDeferrals(t).length, 0)

console.log(
  `documentos: ${numbered.length}   ficheros markdown: ${docs.size}   referencias: ${refCount}   ` +
    `diferimientos: ${deferrals}   documentos hermanos visibles: ${siblingDocs.size}   ` +
    `referencias a registros: ${recordRefs} (registros: ${records.size})   ` +
    `referencias a _evidence: ${evidenceRefs}`
)
for (const x of violations) console.log(`VIOLACION  ${x}`)
process.exitCode = violations.length > 0 ? 1 : 0
}
