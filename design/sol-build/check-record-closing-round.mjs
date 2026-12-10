/**
 * Checks that a change to an invariant is recorded, that the record which changed it closes with a
 * behaviour-only round, and that an invariant field leaning on an analogy says where the analogy's
 * evidence is.
 *
 * WHY THIS EXISTS, MEASURED. On 2026-09-17 the third panel over `REVIEW-2026-09-16-cross-tenant.md`
 * found that `13-audit-worm.md`'s WRM-11 broke the WORM chain at its second append. The defect was
 * the review's own: it had written a definer function "of the same shape" as one the same run had
 * observed, without seeing that `FORCE` binds the owner and blinds the tail read. Two earlier panels
 * over the same text read past it, because the sentence sat inside a paragraph carrying real
 * `**Observed**` markers and the observed-against-design split was four hundred lines away in the
 * honesty bound. What caught it was a round nobody was required to sit. This gate is
 * `00-foundation.md`'s discipline rules 14 and 15 with a subject, and `19-verification.md`'s VRF-06
 * is the invariant.
 *
 * WHY THE FIRST VERSION OF THIS GATE WAS OPT-IN BY THE PARTY IT CONSTRAINS, which is the defect the
 * closing round over its own pass found and the reason for the hash ledger. That version derived its
 * whole subject from each invariant's provenance line, the `Added <date> by ... (`RECORD.md`)`
 * sentence. That line is text the author of the change writes, so the entire class of change that
 * edits an invariant in place, writes no record and adds no provenance sentence owed nothing, and the
 * round's own reproduction landed such an edit with all nine gates green: five lines of ISO-15
 * rewritten so a host could withdraw an axis from the comparison, and a host then booting with a
 * measured bypass in place. Two spellings also silenced the obligation even when a record was
 * written, a period between the date and the backtick span and a filename with the date last. So:
 * the record set is DERIVED by exclusion rather than matched against a filename shape, the provenance
 * scan tolerates prose between the date and the name, and `invariant-bodies.hash.json` pins every
 * block's body, so an edit either names a record, which then owes a round, or declares itself
 * editorial with a reason, and either way it is a diff a reviewer sees.
 *
 * WHAT THIS GATE CANNOT TELL, and it is most of what matters. It cannot tell a real round from a
 * fabricated one. A panel sits outside this tree, in another worktree and another process, and leaves
 * no artefact this script can authenticate. Every rule here forces a SHAPE and never a fact. An
 * author who types the section without sitting a panel passes, exactly as `check-isthmus-pillar.mjs`
 * cannot tell a copied registry row from an invented one, and it says so in its own docblock for the
 * same reason. **Do not close a red run here by writing the section, and do not close one by moving a
 * hash.** It cannot tell whether a round declared behaviour-only was behaviour-only in substance,
 * whether its findings were reproduced before their fixes were written, which is the half of rule 14
 * that carries the most weight and has no mechanism at all, or whether an analogy it lets through is
 * sound rather than merely disclosed.
 *
 * AND RULE 4 OVER-REPORTS, WHICH IS WRITTEN HERE BECAUSE A MAINTAINER WILL MEET IT. The analogy scan
 * tests for the presence of one of five phrases and cannot tell an import of another claim's evidence
 * from an ordinary connective: "every plane reaches the doctor the same way" borrows nothing and is
 * reported. The honest discharge for such a sentence is to name what it compares to, which is always
 * possible, or to rewrite it without the phrase. Do not discharge it by inserting a decorative
 * evidence marker, which is the habit discipline rule 15 exists to remove; the gate cannot tell those
 * apart either, and a sentence that says `**Observed**` about nothing is worse than the phrase was.
 *
 * Run:    node design/sol-build/check-record-closing-round.mjs
 * Test:   node design/sol-build/check-record-closing-round.mjs --self-test
 * Record: node design/sol-build/check-record-closing-round.mjs --record   (rewrites the hash ledger)
 */
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'

const DIR = 'design/sol-build'
// @sol-invariant VRF-06 record
const HASHES = 'design/sol-build/invariant-bodies.hash.json'
// @sol-invariant-end VRF-06

// The two are re-exported rather than restated. Both gates classified the bundle's markdown files
// with their own character-for-character copy of this set until 2026-09-21, and a fifth generated
// table was about to be added to one copy and not the other. See `bundle-files.mjs`.
import { NOT_A_RECORD, NUMBERED } from './bundle-files.mjs'
// Re-exported because this gate's own self-test reaches them through it.
export { NOT_A_RECORD, NUMBERED }

/** An invariant block opens with its ID in bold, which is `00-foundation.md` section 7's template. */
export const INVARIANT_OPEN = /^\*\*([A-Z]{3}-\d{2})\.\s/gm

/** A section heading, which ends both an invariant block and a closing round. */
export const HEADING = /^##\s/m

/** The three fields discipline rule 15 reaches. */
export const ANALOGY_FIELDS = ['Statement', 'Mechanism', 'Altitude']

/**
 * Rule 4's closed phrase list, discipline rule 15's own five spellings and no more. An earlier draft
 * carried `of that shape` as a sixth and it fired on an Altitude describing the class of control it
 * replaces, which is not the import the rule is about.
 */
// @sol-invariant VRF-06 derivation
export const ANALOGY_PHRASES = ['the same shape', 'the same construct', 'the same way', 'likewise', 'similarly']
// @sol-invariant-end VRF-06

/**
 * What discharges an analogy, required in the analogy's OWN SENTENCE and not anywhere in the field.
 * The field scope was tried first and is too weak: a Mechanism of two hundred words carries an
 * `**Observed**` marker somewhere almost always, and the sentence that leans on the analogy is
 * exactly the one that was never run.
 *
 * Every entry is word-anchored. An earlier version carried the stem `/\bcompile/`, which discharged
 * `22-manifest.md`'s MFT-08 through the word `compiler` in a clause about the guards rather than
 * about the address of anything, found by the closing round over this gate's own pass.
 */
export const DISCLOSURE = [
  /_evidence\//,
  /\bobserved\b/i,
  /\b[A-Z]{3}-\d{2}\b/,
  /\bnot run\b/,
  /\bnot compiled\b/,
  /\bnot observed\b/,
  /\bunmeasured\b/,
  /\bread rather than\b/,
  /\bcompiled\b/,
  /\bcompile of\b/,
]

/** The closing round's declared shape. All three parts, or the record has not declared a round. */
// @sol-invariant VRF-06 scan
export const BEHAVIOUR_ONLY = /^\*\*Behaviour-only closing round, (\d{4}-\d{2}-\d{2})\.\*\*/m
// @sol-invariant-end VRF-06
export const FORBIDDEN = /Forbidden to its lenses: ([^.]+)\./
export const FINDING_COUNT = /\b(\d+) numbered findings?\b/
/** A finding item, numbered or bulleted, because a round written as bullets is still a round. */
export const FINDING_ITEM = /^(?:(\d+)\.|[-*])\s+\S/gm
export const VERDICT = /\*\*(Confirmed|Refuted|Withdrawn)\b/

/**
 * An invariant's provenance. The window between the date and the record's name may contain prose and
 * sentence breaks: the first version forbade a period there, so `Restated 2026-10-01 for managed
 * hosts. See \`RECORD.md\`.` was invisible and owed no round.
 */
export const PROVENANCE_DATE = /\b(?:Added|Extended|Restated|Rewritten|Corrected|Withdrawn|Superseded|Answered|Measured|Closed)(?: again)?\s+(\d{4}-\d{2}-\d{2})/g
/** A record name inside a backtick span, anywhere in the window after a provenance date. */
export const RECORD_SPAN = /`([A-Za-z0-9][A-Za-z0-9._-]*\.md)`/g
/** How far past a provenance date a record name still belongs to it. */
export const PROVENANCE_WINDOW = 400

/**
 * Records written before this rule existed, each with the reason its absence is admitted. Only
 * shrinks. A record added here is a visible diff; a record that simply says nothing is a violation.
 */
export const NO_CLOSING_ROUND = [
  {
    record: 'WAVE-10-2026-12-10-the-satellite-boundary.md',
    reason:
      'THE FIFTH ROW HERE FOR A REASON OTHER THAN PREDATING THE RULE, under the same standing ' +
      'decision of 2026-11-07 the four rows below it record, and its own section D says so rather ' +
      'than leaving it to this field. **WHAT A READER SHOULD WEIGH IS THAT THIS SUBSTITUTE IS ' +
      "WEAKER THAN WAVE 9'S IN THE ONE WAY THAT WAVE MADE ITS OWN.** Wave 9 committed thirteen " +
      'mutant campaigns and took CAMPAIGN_FLOOR from 22 to 35, so every plant in its record is one ' +
      'a reader can re-run with --only N. This wave commits NONE, because no guard here gained a ' +
      'rule: what its rows gained are witnesses, and the eleven plants over its two middleware ' +
      'rows were driven from a harness in a scratch directory that is not committed, which is wave ' +
      "8's position and not wave 9's. What the plants did buy is the one thing in the record a lens " +
      'could not have replaced: the fifth of them SURVIVED, and it is the only reason that record ' +
      'can say which layer the metrics witness was holding, because the sink and the middleware ' +
      'both drop an unsafe tenant id and the assertion was true either way. What is missing is what ' +
      'a lens would have argued: nobody has read the quota middleware against a host that meters a ' +
      'route and now finds an unlimited plan recording nothing, which is the behaviour the rail ' +
      "changed under that host's feet and which section A names rather than defends. A later wave " +
      'that sits that round deletes this row',
  },
  {
    record: 'DECISION-2026-12-06-satellite-layout.md',
    reason:
      'THE FOURTH ROW HERE FOR A REASON OTHER THAN PREDATING THE RULE, under the same standing ' +
      'decision of 2026-11-07 the three rows below it record, and its own section I says so rather ' +
      'than leaving it to this field. **WHAT A READER SHOULD WEIGH IS THAT THIS RECORD CHANGES NO ' +
      'BEHAVIOUR AT ALL, which is the first time that is true of a row here.** It lands a layout, a ' +
      'rule in `scripts/check-satellite-carried-diff.mjs` that derives a destination rather than ' +
      'reading one off the row, and one file moved inside `packages/compliance` whose golden is ' +
      'byte-identical after the move because api-extractor reports declarations and not the modules ' +
      'they came from. No published signature moved, no engine statement changed and no row of the ' +
      'thirty still pending was carried. The substitute for a lens is that the layout is a CONTROL ' +
      'and not this document: rule 9 was watched going red on two of the seven landed rows before ' +
      'either was repaired, and its fourteen self-test cases include the three ways the rule could ' +
      'have been written inert, an exception with no reason, one shorter than an argument, and one ' +
      'on a row the layout already agrees with. What is missing is the only thing a lens could have ' +
      'given: nobody has argued that these five placement rules produce a package a maintainer ' +
      'navigates worse than the flat tree of 2026-11-11, which section I states as the open ' +
      'question. A later wave that sits that round deletes this row',
  },
  {
    record: 'WAVE-9-2026-12-05-the-egress-floor.md',
    reason:
      'THE THIRD ROW HERE FOR A REASON OTHER THAN PREDATING THE RULE, under the same standing ' +
      'decision of 2026-11-07 the two rows below it record, and its own section F says so rather ' +
      'than leaving it to this field. **WHAT A READER SHOULD WEIGH IS THAT THIS SUBSTITUTE IS ' +
      "STRONGER THAN WAVE 8's IN THE ONE WAY THAT WAVE'S OWN RECORD CALLED ITSELF WEAK.** Wave 8 " +
      'committed NO campaign and counted sixty-five plants in its commit messages, so for those ' +
      'sixty-five measurements the evidence was a message. Wave 9 commits THIRTEEN campaigns and ' +
      'takes CAMPAIGN_FLOOR from 22 to 35, so every plant in its record is one a reader can re-run ' +
      'with `--only N`, and two of them are findings rather than confirmations: mutant 6 of ' +
      '`kill-bgd03-bgd04-mutants.mjs` SURVIVED and proved its own gate inert, and the null arm of ' +
      "`kill-hlt02-mutants.mjs` went red on this repository's documented floor flake. That was the " +
      "explicit lesson of wave 8's section F and it is the one thing in this close done because the " +
      'previous record asked for it. What is still missing is a reader: sixteen invariants, five ' +
      'escapes and three shipped defects rest on a witness and a dead mutant each, not on a lens. A ' +
      'later wave that sits a round over wave 9 deletes this row',
  },
  {
    record: 'WAVE-8-2026-12-04-the-audit-floor.md',
    reason:
      'THE SECOND ROW HERE FOR A REASON OTHER THAN PREDATING THE RULE, under the same standing ' +
      'decision of 2026-11-07 the row below it records, and its own section F says so rather than ' +
      'leaving it to this field. What is worth a reader weighing is that this wave\'s substitute is ' +
      "WEAKER than wave 5's and the record states it: wave 5 committed a campaign of 38 mutants, and " +
      'wave 8 committed NONE. Sixty-five plants are counted in the messages of nine of its nineteen ' +
      'commits and five more commits plant without a total, every one applied, watched, restored and ' +
      'watched again, and not one of them is in the tree, which is why CAMPAIGN_FLOOR is unchanged at ' +
      '22 and why no gate noticed. What a reader can re-run is the suites, the integration tier and ' +
      'the six engine probes under design/sol-build/_evidence/wave8-2026-12-01/; for the plants the ' +
      'evidence is a commit message. A later wave that commits that corpus, or that sits a round over ' +
      'wave 8, deletes this row',
  },
  {
    record: 'WAVE-5-2026-12-01-the-plugin-platform.md',
    reason:
      'THE FIRST ROW HERE FOR A REASON OTHER THAN PREDATING THE RULE, which changes what this list ' +
      'means and is why the record says so in its own section F rather than leaving it to this field. ' +
      'The user ended the round-and-record loop on 2026-11-07 in these words, "arreglamos todas y nos ' +
      'movemos, no mas rondas", so wave 5 had no lens and this record can cite no round. The two ' +
      'alternatives were weighed: sitting a round against the standing decision, or writing the ' +
      'declaration anyway and naming a date nobody sat, which is exactly the fabrication this gate ' +
      "says in its own docblock it is powerless to detect. What the wave carries instead is a witness " +
      'per repair and a dead mutant per pattern, 38 of them in ' +
      'design/sol-build/_evidence/round-2026-11-26/kill-plt-mutants.mjs, which is the strongest ' +
      'substitute available and is not the same thing as a reader. A later wave that sits a round over ' +
      'wave 5 deletes this row',
  },
  {
    record: 'AUDIT-2026-09-14.md',
    reason:
      'two adversarial rounds sat over it and neither was behaviour-only; the rule did not exist on the day, ' +
      'and its findings were re-adjudicated by the review of 2026-09-16 and by the hardening pass of 2026-09-17',
  },
]

/** A sentinel no markdown carries, and not a control byte: discipline rule 13 counts those. */
const DOT = ''

/** Split a field's text into sentences, coarsely. A `.md` or a `.ts` must not end one. */
export function sentences(text) {
  return text
    .replace(/\.(md|ts|mjs|json|stub|sql|txt)\b/g, `${DOT}$1`)
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.split(DOT).join('.'))
}

/** Strip fenced code and HTML comments, so a span inside either is not a claim. */
export function prose(text) {
  return text.replace(/```[\s\S]*?```/g, '').replace(/<!--[\s\S]*?-->/g, '')
}

/** The three analogy-bearing fields of one invariant block, as {name, text} pairs. */
export function fieldsOf(body) {
  const out = []
  const firstLabel = /^\*[A-Z][a-z]/m.exec(body)
  out.push({ name: 'Statement', text: firstLabel ? body.slice(0, firstLabel.index) : body })
  for (const name of ['Mechanism', 'Altitude']) {
    const open = new RegExp(`^\\*${name}\\.\\*`, 'm').exec(body)
    if (!open) continue
    const rest = body.slice(open.index)
    const next = /^\*[A-Z][a-z][^*]*\.\*/m.exec(rest.slice(1))
    out.push({ name, text: next ? rest.slice(0, next.index + 1) : rest })
  }
  return out
}

/**
 * Every invariant block of a document, as {id, body}. A block ends at the next block OR at the next
 * section heading, because the first version gave the last invariant of a document a body running to
 * the end of the file, so section 7's decision prose was read as that invariant's provenance and
 * ISO-16 reported two provenance matches naming a record that never touched it.
 */
export function blocksOf(text) {
  const opens = [...text.matchAll(INVARIANT_OPEN)]
  return opens.map((m, i) => {
    const from = m.index
    const nextBlock = i + 1 < opens.length ? opens[i + 1].index : text.length
    const rest = text.slice(from)
    const headingAt = HEADING.exec(rest.slice(1))
    const nextHeading = headingAt ? from + 1 + headingAt.index : text.length
    return { id: m[1], body: text.slice(from, Math.min(nextBlock, nextHeading)) }
  })
}

/** The body hash an edit moves. Whitespace-normalised, so a rewrap is not an edit. */
export function bodyHash(body) {
  return createHash('sha256').update(body.replace(/\s+/g, ' ').trim()).digest('hex').slice(0, 16)
}

/**
 * Every provenance date in a body, with the record it names, if any. A numbered document and a
 * generated table are not records, and a provenance sentence routinely names one: "Extended by the
 * audit ... `06-isolation.md`'s ISO-09" would otherwise be read as naming a record this gate cannot
 * find.
 */
/**
 * The ledger's bytes, in the shape the committed file already has.
 *
 * WHY THE INDENT IS A RULE AND NOT A TASTE. `--record` wrote `JSON.stringify(next, null, 2)` over a
 * file committed at one space, so every rewrite reformatted all 201 lines and the one hash that had
 * actually moved sat inside a diff of 198 insertions and 198 deletions. This file exists so that an
 * invariant's edit is "a diff a reviewer sees outside the document", which its own header says, and
 * a whole-file reformat is the one thing that makes that diff unreadable. Found on 2026-09-24 the
 * first time this ledger was rewritten after the shape drifted. `--self-test` asserts the round
 * trip, so the next drift is a red run rather than another unreadable diff.
 */
export function renderLedger(ledger) {
  return `${JSON.stringify(ledger, null, 1)}\n`
}

/**
 * A ledger row, in either shape. A row used to be the hash alone; since 2026-11-01 it also carries
 * the newest record-naming provenance date the ledger accounted for, which is what lets rule 3 tell
 * an in-place edit from one that names the record that made it. A bare string still reads, with an
 * unknown provenance that makes the new branch silent rather than wrong, because a gate that threw
 * on the old shape would be a gate nobody could bisect past.
 */
export function rowOf(entry) {
  if (typeof entry === 'string') return { hash: entry, provenance: null }
  if (!entry || typeof entry !== 'object') return { hash: null, provenance: null }
  return { hash: entry.hash ?? null, provenance: entry.provenance ?? null }
}

export function provenanceOf(body) {
  const out = []
  for (const m of [...body.matchAll(PROVENANCE_DATE)]) {
    const window = body.slice(m.index, m.index + PROVENANCE_WINDOW)
    const span = [...window.matchAll(RECORD_SPAN)].map((s) => s[1]).find((n) => !NUMBERED.test(n) && !NOT_A_RECORD.has(n))
    out.push({ date: m[1], record: span ?? null })
  }
  return out
}

/**
 * Parse a record's declared closing round. The section ends at the next heading: the first version
 * sliced to the end of the file, so every numbered line after the round, in any later section, was
 * read as one of its findings, and the only edit that turned the gate green was moving the round to
 * the end of the record forever.
 */
export function roundOf(text) {
  const head = BEHAVIOUR_ONLY.exec(text)
  if (!head) return { declared: false }
  const rest = text.slice(head.index)
  const headingAt = HEADING.exec(rest.slice(1))
  const section = headingAt ? rest.slice(0, headingAt.index + 1) : rest
  const forbidden = FORBIDDEN.exec(section)
  const count = FINDING_COUNT.exec(section)
  const marks = [...section.matchAll(FINDING_ITEM)]
  const items = marks.map((m, i) => ({
    n: m[1] ? Number(m[1]) : i + 1,
    numbered: Boolean(m[1]),
    text: section.slice(m.index, i + 1 < marks.length ? marks[i + 1].index : section.length),
  }))
  return {
    declared: true,
    date: head[1],
    forbidden: forbidden ? forbidden[1].trim() : null,
    count: count ? Number(count[1]) : null,
    items,
  }
}

/**
 * WHY A BODY'S HASH IS ALLOWED TO BE WHAT IT IS, as ONE function both the judgement and the
 * recorder read, which is the repair of 2026-11-20 and not a tidy-up.
 *
 * `--record` used to recompute every hash and write unconditionally, so the documented remedy had a
 * third branch nobody wrote down: an author could move any body, run `--record`, and leave no reason
 * anywhere, with this gate green for ever after, because once the ledger matched the body rule 3
 * could never fire again. That is verbatim the class the ledger exists to close, surviving in the
 * one command that writes it, and it is the same defect the provenance repair of 2026-11-01 found in
 * the judgement half: that pass closed it for a block that cites a record and left it open in the
 * writer. It was measured the honest way, by using it: B3's own editorial correction to CTR-09 went
 * green through `--record` with no declaration anywhere before this was written.
 *
 * So the two documented branches are the only two now. A moved hash is written when the move is
 * `editorial` (a declaration pinned to the NEW hash) or `unledgered` (a record newer than the date
 * the ledger accounted for), and refused otherwise. Both callers reading one function is the point:
 * two readers of one rule is how the gate and its own writer came to disagree.
 */
export function moveVerdict({ id, hash, newest, row, editorialByHash }) {
  if (row.hash === hash) return { kind: 'unmoved' }
  if (editorialByHash.has(`${id}:${hash}`)) return { kind: 'editorial' }
  if (!newest) return { kind: 'no-record' }
  if (row.provenance && newest.date <= row.provenance) {
    return { kind: 'stale-record', date: newest.date }
  }
  return { kind: 'unledgered' }
}

/**
 * The ledger `--record` would write, and the moves it refuses to write. Pure, so a case drives it.
 *
 * It writes nothing when anything is refused, which is the posture `check-api-report.mjs`'s
 * `--update` already takes: a partial rewrite of a ledger whose job is to be a readable diff is
 * worse than no rewrite, because the next run reads the half that landed as accounted for.
 */
export function recordedLedger({ docs, prev }) {
  const editorialByHash = new Map((prev.editorial ?? []).map((e) => [`${e.id}:${e.hash}`, e]))
  const hashes = {}
  const refusals = []
  for (const [doc, text] of docs) {
    for (const b of blocksOf(text)) {
      // The provenance recorded beside the hash is the newest date the body attaches to a record, or
      // null for the hundred-odd original blocks that attach to none. Writing it is what makes the
      // next in-place edit visible: the hash alone cannot distinguish an edit that named its record
      // from one that reused a sentence written a month earlier.
      const hash = bodyHash(b.body)
      const named = provenanceOf(b.body).filter((p) => p.record)
      const newest = named.length ? named.reduce((a, p) => (p.date > a.date ? p : a)) : null
      const row = rowOf((prev.hashes ?? {})[b.id])
      const verdict = moveVerdict({ id: b.id, hash, newest, row, editorialByHash })
      if (verdict.kind === 'no-record' || verdict.kind === 'stale-record') {
        refusals.push(
          `${doc}'s ${b.id} moved to ${hash} and nothing accounts for the move: ` +
            (verdict.kind === 'no-record'
              ? 'the body names no record'
              : `the newest record it names is dated ${verdict.date}, which this ledger already accounted for`) +
            `. Name a record, or add {"id": "${b.id}", "hash": "${hash}", "reason": "..."} to the editorial list.`
        )
      }
      hashes[b.id] = { hash, provenance: newest ? newest.date : null }
    }
  }
  return { hashes, refusals }
}

export function validate({ records, docs, hashes = {}, editorial = [], exempt = NO_CLOSING_ROUND }) {
  const v = []
  let roundsRead = 0
  let analogiesRead = 0
  let blocksSeen = 0
  const exemptNames = new Set(exempt.map((e) => e.record))
  const editorialByHash = new Map(editorial.map((e) => [`${e.id}:${e.hash}`, e]))

  // Rules 1 and 2, over EVERY record, not only the ones an invariant names.
  for (const [record, text] of [...records].sort()) {
    if (exemptNames.has(record)) continue
    const r = roundOf(text)
    if (!r.declared) {
      v.push(`${record} is a record and declares no behaviour-only closing round`)
      continue
    }
    roundsRead++
    if (!r.forbidden) v.push(`${record}'s closing round does not say what its lenses were forbidden`)
    if (r.count === null) v.push(`${record}'s closing round gives no finding count, and zero is a count`)
    else if (r.count !== r.items.length) {
      v.push(`${record}'s closing round says ${r.count} numbered findings and lists ${r.items.length} items`)
    }
    for (const f of r.items) {
      if (!VERDICT.test(f.text)) v.push(`${record}'s closing round item ${f.n} carries no verdict`)
    }
  }

  for (const e of exempt) {
    // THE LIST'S OWN DOCBLOCK PROMISES "each with the reason its absence is admitted" AND NOTHING
    // HELD IT, which is prose standing in for a control inside the gate that mechanises discipline
    // rule 15. A row with no reason is the quiet exemption this list exists to make loud, so it is a
    // violation here rather than a convention somebody follows.
    if (typeof e.reason !== 'string' || e.reason.trim() === '') {
      v.push(`the exemption for ${e.record} carries no reason, and a row that says nothing is the exemption this list refuses`)
    }
    if (!records.has(e.record)) {
      v.push(`the exemption list names ${e.record}, which this gate did not read`)
      continue
    }
    if (roundOf(records.get(e.record)).declared) {
      v.push(`${e.record} now declares a closing round, so its exemption is stale and the entry is deleted`)
    }
  }

  // Rule 3, the hash ledger and the round's date, over every invariant block.
  for (const [doc, text] of docs) {
    for (const b of blocksOf(text)) {
      blocksSeen++
      const hash = bodyHash(b.body)
      const prov = provenanceOf(b.body)
      const named = prov.filter((p) => p.record)
      const newest = named.length ? named.reduce((a, p) => (p.date > a.date ? p : a)) : null
      const row = rowOf(hashes[b.id])

      const verdict = moveVerdict({ id: b.id, hash, newest, row, editorialByHash })
      switch (verdict.kind) {
        case 'unmoved':
        case 'editorial':
          // Unchanged, or declared editorial and the declaration is the diff a reviewer sees.
          break
        case 'no-record':
          v.push(
            `${doc}'s ${b.id} body does not match the hash ledger and names no record: an invariant change is ` +
              'recorded or declared editorial, and the ledger is rewritten in the same commit',
          )
          break
        case 'stale-record':
          // THE BRANCH BELOW USED TO SWALLOW THIS, measured on 2026-11-01 by the anchor re-point,
          // which moved thirteen bodies and watched ten of them ask for nothing but a hash rewrite.
          // A block that cites ANY record, however old, named one, so the gate's remedy was to
          // rewrite the hash and no reason was written anywhere: verbatim the class the docblock
          // above says the ledger exists to close, surviving inside the ledger. The ledger now
          // records the provenance date it accounted for beside the hash, so a body that moved while
          // its newest record-naming date stood still is a change that declares itself or is red.
          v.push(
            `${doc}'s ${b.id} body moved and the newest record it names is still dated ${verdict.date}, which the ` +
              'ledger already accounted for: declare the edit editorial with a reason, or name the record that made it',
          )
          break
        default:
          v.push(`${doc}'s ${b.id} body does not match the hash ledger; rewrite it with --record in the same commit`)
      }

      for (const p of named) {
        if (!records.has(p.record)) {
          v.push(`${doc}'s ${b.id} names ${p.record}, which this gate did not read`)
          continue
        }
        if (exemptNames.has(p.record)) continue
        const r = roundOf(records.get(p.record))
        if (r.declared && r.date < p.date) {
          v.push(
            `${p.record}'s closing round is dated ${r.date}, before the ${p.date} edit ${doc}'s ${b.id} records: ` +
              'a closing round follows the last edit',
          )
        }
      }

      // Rule 4, discipline rule 15 mechanised.
      for (const f of fieldsOf(b.body)) {
        for (const s of sentences(f.text)) {
          const phrase = ANALOGY_PHRASES.find((p) => s.includes(p))
          if (!phrase) continue
          analogiesRead++
          if (!DISCLOSURE.some((d) => d.test(s))) {
            v.push(`${doc}'s ${b.id} ${f.name} leans on "${phrase}" in a sentence that names no address and no absence of evidence`)
          }
        }
      }
    }
  }

  // A ledger entry for an invariant that no longer exists, so the ledger only describes what is there.
  const live = new Set([...docs.values()].flatMap((t) => blocksOf(t).map((b) => b.id)))
  for (const id of Object.keys(hashes)) {
    if (!live.has(id)) v.push(`the hash ledger names ${id}, which no document carries`)
  }
  for (const e of editorial) {
    if (!live.has(e.id)) v.push(`the editorial list names ${e.id}, which no document carries`)
  }

  return { violations: v, roundsRead, analogiesRead, blocksSeen }
}

function readTree() {
  const all = existsSync(DIR) ? readdirSync(DIR).filter((f) => f.endsWith('.md')) : []
  const records = new Map()
  const docs = new Map()
  for (const f of all) {
    const text = readFileSync(join(DIR, f), 'utf8')
    if (NUMBERED.test(f)) docs.set(f, text)
    else if (!NOT_A_RECORD.has(f)) records.set(f, text)
  }
  return { records, docs }
}

function selfTest() {
  const round = (date = '2026-09-20', body = '\n1. A thing went wrong. **Confirmed.**\n\n2. Another thing. **Refuted.**\n') =>
    `## The closing round\n\n**Behaviour-only closing round, ${date}.** Forbidden to its lenses: wording, ` +
    `counts, citations, specs, evidence scripts. They raised 2 numbered findings.\n${body}`
  const doc = (body) => `# Doc\n\n**AAA-01. A claim.**\n\n${body}\n`
  const bodyA = 'It holds. Added 2026-09-20 by the review (`REVIEW-2026-09-20-x.md`).\n\n*Mechanism.* A choke.\n\n*Altitude.* Replaces nothing.'
  const bodyB = 'It holds. Extended 2026-09-14 by the audit (`AUDIT-2026-09-14.md`).\n\n*Mechanism.* A type.\n\n*Altitude.* Replaces a comment.'
  const hashFor = (body) => bodyHash(blocksOf(doc(body))[0].body)
  // THE FIXTURES CARRY THEIR OWN EXEMPTION LIST, AND UNTIL 2026-12-04 THEY DID NOT. `validate`
  // defaults `exempt` to the real `NO_CLOSING_ROUND`, so every case here was judged against
  // production data: the list named one record the fixtures happen to carry, `AUDIT-2026-09-14.md`,
  // and the day wave 5's close added a second, `76303db`, every case in this suite gained the
  // violation "the exemption list names WAVE-5-... which this gate did not read" and 29 of the 32
  // went red. Nobody saw it for three days, because nothing in the cadence runs a guard's own
  // `--self-test`, and the real run stayed green throughout, which is the worst half: the gate was
  // CORRECT about the tree and broken about itself. A fixture that reads a production constant is
  // VRF-02's own rule broken one level up, where the planted input is the input and the constant is
  // the filesystem, so the list is a fixture here and the real one is judged by a case of its own.
  const base = {
    records: new Map([
      ['REVIEW-2026-09-20-x.md', round()],
      ['AUDIT-2026-09-14.md', 'An older record with two rounds and neither behaviour only.\n'],
    ]),
    docs: new Map([['a.md', doc(bodyA)], ['b.md', doc(bodyB)]]),
    hashes: { 'AAA-01': hashFor(bodyA) },
    exempt: [{ record: 'AUDIT-2026-09-14.md', reason: 'the fixture stands in for a record that predates the rule' }],
  }
  // Both documents carry AAA-01, so the ledger has one entry and the two bodies differ: b.md is the
  // fixture's own declared editorial entry, which is also the null case for that rule.
  base.editorial = [{ id: 'AAA-01', hash: hashFor(bodyB), reason: 'the fixture carries the same id twice' }]
  const patch = (fn) => {
    const s = {
      records: new Map(base.records),
      docs: new Map(base.docs),
      hashes: { ...base.hashes },
      editorial: [...base.editorial],
      exempt: [...base.exempt],
    }
    fn(s.records, s.docs, s)
    return s
  }
  const reHash = (s, file, body) => {
    s.docs.set(file, doc(body))
    return s
  }
  const cases = [
    ['a record with a complete round, an exempt older record and a matching ledger pass', base, 0],
    // Rules 1 and 2.
    ['a record that declares no round fails even though no invariant names it',
      patch((r) => r.set('NOTE-2026-09-21-something.md', 'A record with no round.\n')), 1],
    ['a record whose date sits last in its filename is still a record',
      patch((r) => r.set('REVIEW-managed-hosts-2026-10-01.md', 'No round here.\n')), 1],
    ['a round dated before the invariant edit fails',
      patch((r) => r.set('REVIEW-2026-09-20-x.md', round('2026-09-19'))), 1],
    ['a round that does not say what its lenses were forbidden fails',
      patch((r) => r.set('REVIEW-2026-09-20-x.md', round().replace('Forbidden to its lenses: wording, counts, citations, specs, evidence scripts.', 'They sat.'))), 1],
    ['a round with no finding count fails',
      patch((r) => r.set('REVIEW-2026-09-20-x.md', round().replace('They raised 2 numbered findings.', 'They raised some.'))), 1],
    ['a count that disagrees with the items listed fails',
      patch((r) => r.set('REVIEW-2026-09-20-x.md', round().replace('2 numbered findings', '3 numbered findings'))), 1],
    ['an item with no verdict fails',
      patch((r) => r.set('REVIEW-2026-09-20-x.md', round('2026-09-20', '\n1. A thing. **Confirmed.**\n\n2. Another, left hanging.\n'))), 1],
    ['a round declaring zero findings while listing three bullets fails on the count',
      patch((r) => r.set('REVIEW-2026-09-20-x.md',
        '**Behaviour-only closing round, 2026-09-20.** Forbidden to its lenses: wording, counts, citations, ' +
        'specs, evidence scripts. They raised 0 numbered findings that survived adjudication.\n\n' +
        '- Blocking: the mint opens for its own caller.\n- Important: a thing.\n- Minor: another.\n')), 4],
    ['a bulleted round whose count agrees and whose items carry verdicts passes',
      patch((r) => r.set('REVIEW-2026-09-20-x.md',
        '**Behaviour-only closing round, 2026-09-20.** Forbidden to its lenses: wording, counts, citations, ' +
        'specs, evidence scripts. They raised 2 numbered findings.\n\n' +
        '- A thing. **Confirmed.**\n- Another. **Refuted.**\n')), 0],
    ['a later section with a numbered list does not become part of the round',
      patch((r) => r.set('REVIEW-2026-09-20-x.md', `${round()}\n## What a later pass superseded\n\n1. One thing.\n\n2. Another.\n`)), 0],
    ['an exempt record that has acquired a round fails, so the list only shrinks',
      patch((r) => r.set('AUDIT-2026-09-14.md', round('2026-09-14'))), 1],
    ['an exemption naming a record the gate did not read fails, beside the invariant that names it',
      patch((r) => r.delete('AUDIT-2026-09-14.md')), 2],
    ['an exemption carrying no reason fails, which the list promised in prose until 2026-12-04',
      patch((r, d, s) => { s.exempt = [{ record: 'AUDIT-2026-09-14.md' }] }), 1],
    ['an exemption whose reason is blank fails the same way, since a space is not a reason',
      patch((r, d, s) => { s.exempt = [{ record: 'AUDIT-2026-09-14.md', reason: '   ' }] }), 1],
    // THE CASE THAT KEEPS THE FIXTURES HERMETIC. Every row of the real list names a record this
    // bundle carries and gives a reason, judged here against the rows themselves rather than by
    // defaulting the fixtures to them, which is what went red for three days on 2026-12-01.
    ['the production exemption list is well formed, judged without the fixtures inheriting it',
      { records: new Map(NO_CLOSING_ROUND.map((e) => [e.record, 'A record with no round.\n'])), docs: new Map(), exempt: NO_CLOSING_ROUND }, 0],
    // Rule 3, the hash ledger: the blocking finding this version exists for.
    ['an invariant edited in place with no record and no editorial entry fails',
      patch((r, d, s) => reHash(s, 'a.md', 'It holds, and now it also permits something. *Mechanism.* A choke.\n\n*Altitude.* Replaces nothing.')), 1],
    ['the same edit declared editorial with a reason passes',
      patch((r, d, s) => {
        const body = 'It holds, reworded. *Mechanism.* A choke.\n\n*Altitude.* Replaces nothing.'
        reHash(s, 'a.md', body)
        s.editorial.push({ id: 'AAA-01', hash: hashFor(body), reason: 'a rewording' })
      }), 0],
    ['an edit that names a record fails until the ledger is rewritten, and says so',
      patch((r, d, s) => reHash(s, 'a.md', `It holds differently. Added 2026-09-20 by the review (\`REVIEW-2026-09-20-x.md\`).\n\n*Mechanism.* A choke.\n\n*Altitude.* Replaces nothing.`)), 1],
    // THE BRANCH OF 2026-11-01, and the case is the measurement that produced it: a body edited in
    // place whose only record-naming sentence is the one the ledger already accounted for. Before the
    // provenance column this was the generic "rewrite the hash" line, so citing any record, however
    // old, bought silence for an edit with no reason written anywhere.
    ['an edit whose newest record is the one the ledger already accounted for fails',
      patch((r, d, s) => {
        reHash(s, 'a.md', 'It holds, and now it permits something. Added 2026-09-20 by the review (`REVIEW-2026-09-20-x.md`).\n\n*Mechanism.* A choke.\n\n*Altitude.* Replaces nothing.')
        s.hashes['AAA-01'] = { hash: base.hashes['AAA-01'], provenance: '2026-09-20' }
      }), 1],
    ['the same edit falls through to the hash rewrite once it names a record dated after the one recorded',
      patch((r, d, s) => {
        reHash(s, 'a.md', 'It holds, and now it permits something. Added 2026-09-20 by the review (`REVIEW-2026-09-20-x.md`). Extended 2026-09-21 by the late one (`REVIEW-2026-09-21-late.md`).\n\n*Mechanism.* A choke.\n\n*Altitude.* Replaces nothing.')
        s.hashes['AAA-01'] = { hash: base.hashes['AAA-01'], provenance: '2026-09-20' }
        r.set('REVIEW-2026-09-21-late.md', round('2026-09-21'))
      }), 1],
    ['the same edit declared editorial passes whatever its provenance says',
      patch((r, d, s) => {
        const body = 'It holds, and now it permits something. Added 2026-09-20 by the review (`REVIEW-2026-09-20-x.md`).\n\n*Mechanism.* A choke.\n\n*Altitude.* Replaces nothing.'
        reHash(s, 'a.md', body)
        s.hashes['AAA-01'] = { hash: base.hashes['AAA-01'], provenance: '2026-09-20' }
        s.editorial.push({ id: 'AAA-01', hash: hashFor(body), reason: 'an anchor path re-pointed to the file the carry landed' })
      }), 0],
    ['a provenance line with a sentence break before the record name is still read',
      patch((r, d, s) => {
        const body = 'It holds. Restated 2026-09-21 for hosts. See `REVIEW-2026-09-21-late.md`.\n\n*Mechanism.* A choke.\n\n*Altitude.* Replaces nothing.'
        reHash(s, 'a.md', body)
        s.hashes['AAA-01'] = hashFor(body)
        r.set('REVIEW-2026-09-21-late.md', round('2026-09-20'))
      }), 1],
    ['a ledger entry for an invariant no document carries fails',
      patch((r, d, s) => { s.hashes['ZZZ-99'] = 'deadbeefdeadbeef' }), 1],
    // Rule 4.
    ['an undisclosed analogy in a Mechanism fails',
      patch((r, d, s) => {
        const body = 'It holds. Added 2026-09-20 by the review (`REVIEW-2026-09-20-x.md`).\n\n*Mechanism.* A definer function of the same shape.\n\n*Altitude.* Replaces nothing.'
        reHash(s, 'a.md', body)
        s.hashes['AAA-01'] = hashFor(body)
      }), 1],
    ['an analogy discharged by an evidence path passes',
      patch((r, d, s) => {
        const body = 'It holds. Added 2026-09-20 by the review (`REVIEW-2026-09-20-x.md`).\n\n*Mechanism.* A definer function of the same shape, `_evidence/x/RESULT.txt`.\n\n*Altitude.* Replaces nothing.'
        reHash(s, 'a.md', body)
        s.hashes['AAA-01'] = hashFor(body)
      }), 0],
    ['an analogy discharged only by the word compiler fails, which the first version admitted',
      patch((r, d, s) => {
        const body = 'It holds. Added 2026-09-20 by the review (`REVIEW-2026-09-20-x.md`).\n\n*Mechanism.* The guards take the same construct from the other side: the compiler does not reach them.\n\n*Altitude.* Replaces nothing.'
        reHash(s, 'a.md', body)
        s.hashes['AAA-01'] = hashFor(body)
      }), 1],
    ['an observed marker elsewhere in the field does not discharge the analogy sentence',
      patch((r, d, s) => {
        const body = 'It holds. Added 2026-09-20 by the review (`REVIEW-2026-09-20-x.md`).\n\n*Mechanism.* Three constructs, each **observed**. A fourth of the same shape.\n\n*Altitude.* Replaces nothing.'
        reHash(s, 'a.md', body)
        s.hashes['AAA-01'] = hashFor(body)
      }), 1],
    ['an undisclosed analogy in a Fail posture field is out of scope and stays green',
      patch((r, d, s) => {
        const body = 'It holds. Added 2026-09-20 by the review (`REVIEW-2026-09-20-x.md`).\n\n*Mechanism.* A choke.\n\n*Altitude.* Replaces nothing.\n\n*Fail posture.* Fail-closed the same way.'
        reHash(s, 'a.md', body)
        s.hashes['AAA-01'] = hashFor(body)
      }), 0],
    ['section prose after the last invariant is not read as its provenance',
      patch((r, d, s) => {
        const body = 'It holds. Added 2026-09-20 by the review (`REVIEW-2026-09-20-x.md`).\n\n*Mechanism.* A choke.\n\n*Altitude.* Replaces nothing.\n\n## 7. Open decisions\n\n1. Added 2026-12-01 by a record that does not exist (`REVIEW-2026-12-01-ghost.md`).'
        reHash(s, 'a.md', body)
        s.hashes['AAA-01'] = hashFor(body)
      }), 0],
    // Null mutants.
    ['null mutant: a round declared empty with a count of zero and no items stays green',
      patch((r) => r.set('REVIEW-2026-09-20-x.md',
        '**Behaviour-only closing round, 2026-09-20.** Forbidden to its lenses: wording, counts, citations, ' +
        'specs, evidence scripts. They raised 0 numbered findings, and the round came back empty.\n')), 0],
    ['null mutant: a rewrap that changes no word stays green',
      patch((r, d, s) => reHash(s, 'a.md', bodyA.replace('It holds. Added', 'It holds.\nAdded'))), 0],
  ]
  let bad = 0
  for (const [name, input, want] of cases) {
    const { violations } = validate(input)
    const ok = violations.length === want
    if (!ok) bad++
    console.log(`${ok ? 'ok  ' : 'FALLA'}  ${name}  (violaciones: ${violations.length}, esperadas: ${want})`)
    if (!ok) for (const x of violations) console.log(`        ${x}`)
  }

  // THE TWO BRANCHES SAY DIFFERENT THINGS, and the count cannot tell them apart: both are one
  // violation, so a mutant that deleted the provenance branch would leave every case above green.
  // These two read the message.
  const staleRow = { hash: base.hashes['AAA-01'], provenance: '2026-09-20' }
  const edited = 'It holds, and now it permits something. Added 2026-09-20 by the review (`REVIEW-2026-09-20-x.md`).\n\n*Mechanism.* A choke.\n\n*Altitude.* Replaces nothing.'
  const stale = validate(patch((r, d, s) => { reHash(s, 'a.md', edited); s.hashes['AAA-01'] = staleRow }))
  const okStale = stale.violations.some((x) => x.includes('already accounted for'))
  if (!okStale) bad++
  console.log(`${okStale ? 'ok  ' : 'FALLA'}  la rama de proveniencia dice que el ledger ya contaba esa fecha  (${stale.violations[0] ?? 'sin violaciones'})`)

  const fresh = validate(
    patch((r, d, s) => {
      reHash(s, 'a.md', edited.replace('*Mechanism.*', 'Extended 2026-09-21 by the late one (`REVIEW-2026-09-21-late.md`).\n\n*Mechanism.*'))
      s.hashes['AAA-01'] = staleRow
      r.set('REVIEW-2026-09-21-late.md', round('2026-09-21'))
    })
  )
  const okFresh = fresh.violations.some((x) => x.includes('rewrite it with --record'))
  if (!okFresh) bad++
  console.log(`${okFresh ? 'ok  ' : 'FALLA'}  con una fecha posterior la queja vuelve a ser reescribir el ledger  (${fresh.violations[0] ?? 'sin violaciones'})`)

  // `--record` IS NOT A BLESS, which it was until 2026-11-20. These five drive `recordedLedger`
  // rather than `validate`, because the hole was in the writer and every case above reads the
  // judgement: all of them stayed green while one command made any edit disappear.
  // A body naming NO record, which is what the refusal's first arm needs: `edited` above names the
  // review dated 2026-09-20, so against a ledger row with no provenance it reaches `unledgered` and
  // is written, correctly. Writing the first two cases with it was a wrong premise rather than a
  // finding, and they threw instead of failing, which is why they read as a crash and not as a red.
  const editedBare = [
    'It holds, and now it permits something.',
    '',
    '*Mechanism.* A choke.',
    '',
    '*Altitude.* Replaces nothing.',
  ].join('\n')
  const recordCases = [
    [
      'a moved body with no record is REFUSED rather than written',
      () => {
        const docs = new Map([['a.md', doc(editedBare)]])
        const prev = { hashes: { 'AAA-01': { hash: hashFor(bodyA), provenance: null } }, editorial: [] }
        const { refusals } = recordedLedger({ docs, prev })
        return refusals.length === 1 && refusals[0].includes('names no record')
      },
    ],
    [
      'and the refusal carries the new hash, so the declaration can be written',
      () => {
        const docs = new Map([['a.md', doc(editedBare)]])
        const prev = { hashes: { 'AAA-01': { hash: hashFor(bodyA), provenance: null } }, editorial: [] }
        const { refusals } = recordedLedger({ docs, prev })
        return refusals[0].includes(hashFor(editedBare))
      },
    ],
    [
      'a move whose newest record the ledger already counted is REFUSED too',
      () => {
        const docs = new Map([['a.md', doc(edited)]])
        const prev = {
          hashes: { 'AAA-01': { hash: hashFor(bodyA), provenance: '2026-09-20' } },
          editorial: [],
        }
        const { refusals } = recordedLedger({ docs, prev })
        return refusals.length === 1 && refusals[0].includes('already accounted for')
      },
    ],
    [
      'a move declared editorial against the NEW hash is written',
      () => {
        const docs = new Map([['a.md', doc(editedBare)]])
        const prev = {
          hashes: { 'AAA-01': { hash: hashFor(bodyA), provenance: null } },
          editorial: [{ id: 'AAA-01', hash: hashFor(editedBare), reason: 'a rewording' }],
        }
        const { hashes, refusals } = recordedLedger({ docs, prev })
        return refusals.length === 0 && hashes['AAA-01'].hash === hashFor(editedBare)
      },
    ],
    [
      'a declaration pinned to the OLD hash does not license the new body',
      () => {
        const docs = new Map([['a.md', doc(editedBare)]])
        const prev = {
          hashes: { 'AAA-01': { hash: hashFor(bodyA), provenance: null } },
          editorial: [{ id: 'AAA-01', hash: hashFor(bodyA), reason: 'an earlier edit of the same block' }],
        }
        const { refusals } = recordedLedger({ docs, prev })
        return refusals.length === 1
      },
    ],
  ]
  for (const [name, run] of recordCases) {
    const ok = run()
    if (!ok) bad++
    console.log(`${ok ? 'ok  ' : 'FALLA'}  ${name}`)
  }

  // THE LEDGER'S SHAPE, ROUND-TRIPPED AGAINST THE COMMITTED FILE. `--record` wrote at two spaces
  // over a file committed at one, so the one hash that moved sat inside a 396-line reformat and the
  // ledger stopped being the diff it exists to be. This case fails on the next drift instead.
  if (existsSync(HASHES)) {
    const committed = readFileSync(HASHES, 'utf8')
    const rendered = renderLedger(JSON.parse(committed))
    const ok = rendered === committed
    if (!ok) bad++
    console.log(
      `${ok ? 'ok  ' : 'FALLA'}  el ledger se reescribe byte a byte igual, asi que --record no reformatea el fichero entero` +
        `${ok ? '' : `  (${committed.length} bytes commiteados, ${rendered.length} escritos)`}`
    )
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
} else if (process.argv.includes('--record')) {
  const { docs } = readTree()
  const prev = existsSync(HASHES) ? JSON.parse(readFileSync(HASHES, 'utf8')) : {}
  const { hashes, refusals } = recordedLedger({ docs, prev })
  if (refusals.length > 0) {
    // Nothing is written, and the refusal carries the hash the declaration needs. See
    // `recordedLedger`: this command was the third, undocumented branch of the remedy.
    console.log(`RECHAZADO  ${refusals.length} cuerpo(s) movido(s) sin nada que lo explique:`)
    for (const x of refusals) console.log(`  - ${x}`)
    process.exitCode = 1
  } else {
    const next = { _: prev._ ?? [], editorial: prev.editorial ?? [], hashes }
    writeFileSync(HASHES, renderLedger(next))
    console.log(`escritas ${Object.keys(hashes).length} huellas en ${HASHES}`)
  }
} else {
  const { records, docs } = readTree()
  const ledger = existsSync(HASHES) ? JSON.parse(readFileSync(HASHES, 'utf8')) : { hashes: {}, editorial: [] }
  const r = validate({ records, docs, hashes: ledger.hashes ?? {}, editorial: ledger.editorial ?? [] })
  console.log(
    `registros: ${records.size}   documentos: ${docs.size}   bloques: ${r.blocksSeen}   ` +
      `rondas leidas: ${r.roundsRead}   analogias leidas: ${r.analogiesRead}`,
  )
  if (records.size === 0 || docs.size === 0) {
    console.log('VIOLACION  el gate no leyo ni un registro o ni un documento, y una corrida vacia no es verde')
    process.exitCode = 1
  } else {
    for (const x of r.violations) console.log(`VIOLACION  ${x}`)
    process.exitCode = r.violations.length > 0 ? 1 : 0
  }
}
}
