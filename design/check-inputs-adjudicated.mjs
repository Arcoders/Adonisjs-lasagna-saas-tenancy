/**
 * Checks that every document handed into `design/_inputs/` declares whether this tree has ruled on it,
 * and that a declared adjudication points at a record, resolves, and is answered back.
 *
 * WHY THIS EXISTS, MEASURED. `design/_inputs/` holds documents handed over by the user. One of them,
 * the cross-tenant architecture report, was validated claim by claim by
 * `design/sol-build/REVIEW-2026-09-16-cross-tenant.md`: ninety-seven of its claims got a verdict and
 * eighteen of those verdicts carry a refutation. Until 2026-09-17 the report carried no trace of
 * that, and its only classification line said the opposite, "requiere aprobación antes de wave 2", so
 * a reader who opened it alone read a live proposal, reached its section 2.3 and could start a
 * hundred-and-seventeen-site change that a compiler had already refuted. The link ran one way: the
 * record named the report and the report named nothing. No gate under `design/` opened a file in this
 * directory, and the one gate that mentions it puts it in `SKIP_DIRS`.
 *
 * WHY THE FIRST VERSION WAS WEAKER THAN ITS OWN DOCBLOCK CLAIMED, found by the behaviour-only round
 * over the pass that wrote it, and each of these is now a rule rather than a caveat. Its subject was
 * `readdirSync` of one directory filtered to `.md`, so a report handed over as `plan.txt`, or as
 * `wave3/plan.md` because it came with figures, was as unnoticed as before the gate existed, and the
 * subdirectory case was worse than invisible because the file was then counted among the tree's own
 * design documents. Its pointer test accepted any markdown file under `design/`, so an input could
 * declare itself adjudicated by a numbered topic document with one sentence appended to it, and the
 * two gates of that pass never composed at the one place they were meant to meet. Its link rules were
 * anchored end to end, so this repository's own preferred spelling of a citation, a path with a line
 * number, was invisible in one direction and a false red in the other. Its clause capture ran to the
 * end of one line, so the section requirement its docblock called the thing that raises a fabricator's
 * price evaporated whenever the declaration wrapped, which is this bundle's line length. And its
 * answer-back was satisfied by the path appearing anywhere in the record, including inside a fenced
 * code block on a line saying the pass never opened the file.
 *
 * WHAT IT CANNOT TELL. It cannot tell a real pointer from a fabricated one, for the same reason
 * `design/sol-build/check-isthmus-pillar.mjs` cannot tell a copied registry row from an invented one.
 * Both ends of the link are text a writer controls: the header names a record, the record names a
 * path, and a writer who wants a green run needs to add one claim to the record. What raises the price
 * without closing it is that the pointer must be a record, which then owes a behaviour-only round to
 * `design/sol-build/check-record-closing-round.mjs`, and that a named section must be a real heading.
 * It also cannot tell a partial adjudication from a complete one, cannot tell whether the verdicts are
 * right, cannot see that an input was edited after it was adjudicated, since it takes no content hash,
 * and cannot tell an honest `Not adjudicated` from a verdict somebody is avoiding.
 *
 * Run:  node design/check-inputs-adjudicated.mjs
 * Test: node design/check-inputs-adjudicated.mjs --self-test
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'

const INPUTS = 'design/_inputs'
const DESIGN = 'design'
const BUNDLE = 'design/sol-build'

/** How far into a file the declaration has to be. Past this it is not the first thing a reader sees. */
export const HEAD_LINES = 12

/** The two legal declarations, and there is no third state. */
export const ADJUDICATED = /^>\s\*\*Adjudicated\.\*\*\s+See\s+`([^`]+?)`/m
export const NOT_ADJUDICATED = /^>\s\*\*Not adjudicated\.\*\*\s+(\S.*)$/m

/** A near miss, so a reworded declaration fails loudly instead of reading as absent. */
export const NEAR_MISS = /^>?\s*\**\s*(Adjudicated|Not adjudicated|Adjudication|Superseded|Refuted)\b/im

/** A section named anywhere in the declaration's blockquote, as `sections C.1 to C.6` or `section 4`. */
export const SECTION_CLAUSE = /\bsections?\s+([A-Z0-9][A-Za-z0-9.]*)/

/** A backtick span, the same shape check-crossrefs.mjs reads. */
export const SPAN = /`([^`\n]+)`/g

/**
 * A path into the inputs directory, with an optional line anchor and an optional subdirectory,
 * because this repository's own preferred spelling of a citation is `<path>:<line>` and the first
 * version of this rule was blind to it in one direction and reddened on it in the other.
 */
export const INPUT_PATH = /^(?:design\/)?_inputs\/([A-Za-z0-9._\-/]+?)(?::\d+(?:-\d+)?)?$/

/** A home-directory citation, which no gate can resolve. */
export const EXTERNAL_PLAN = /^~\/\.claude\/plans\/([A-Za-z0-9._-]+)$/

// Re-exported from the bundle rather than restated here. This gate and
// `sol-build/check-record-closing-round.mjs` answer the same question for different reasons, and
// each carried its own copy of the answer. See `sol-build/bundle-files.mjs`.
import { NOT_A_RECORD, NUMBERED } from './sol-build/bundle-files.mjs'
// Re-exported because this gate's own self-test reaches them through it.
export { NOT_A_RECORD, NUMBERED }

/** Strip fenced code and HTML comments, so a span inside either is not a claim. */
export function prose(text) {
  return text.replace(/```[\s\S]*?```/g, '').replace(/<!--[\s\S]*?-->/g, '')
}

/** The blockquote a declaration opens, from its own line through the last consecutive `>` line. */
export function declarationBlock(text, at) {
  const start = text.slice(0, at).split(/\r?\n/).length - 1
  const all = text.split(/\r?\n/)
  const out = []
  for (let i = start; i < all.length; i++) {
    if (!all[i].startsWith('>')) break
    out.push(all[i])
  }
  return out.join('\n')
}

export function validate({ inputs, designFiles, pathExists }) {
  const v = []
  let adjudicated = 0
  let declaredNull = 0
  let recordsCited = 0

  if (inputs.size === 0) {
    v.push(`${INPUTS} holds no file, and a run that read nothing is not green`)
    return { violations: v, adjudicated, declaredNull, recordsCited }
  }

  // Which inputs the tree already cites, for rule 4, and which citations no gate can follow, for rule 5.
  const citedBy = new Map()
  for (const [file, text] of designFiles) {
    if (file.startsWith(`${INPUTS}/`)) continue
    const lines = prose(text).split(/\r?\n/)
    for (let i = 0; i < lines.length; i++) {
      for (const m of lines[i].matchAll(SPAN)) {
        const hit = INPUT_PATH.exec(m[1])
        if (hit) {
          if (!citedBy.has(hit[1])) citedBy.set(hit[1], [])
          citedBy.get(hit[1]).push(`${file}:${i + 1}`)
        }
        const ext = EXTERNAL_PLAN.exec(m[1])
        if (ext && inputs.has(ext[1])) {
          v.push(
            `${file}:${i + 1} cites \`~/.claude/plans/${ext[1]}\` while ${INPUTS}/${ext[1]} exists: ` +
              'cite the copy in the tree, which a gate can resolve',
          )
        }
      }
    }
  }

  for (const [name, text] of [...inputs].sort()) {
    const head = text.split(/\r?\n/).slice(0, HEAD_LINES).join('\n')
    const yes = ADJUDICATED.exec(head)
    const no = NOT_ADJUDICATED.exec(head)

    // Rule 1: exactly one of the two declarations, in the head.
    if (yes && no) {
      v.push(`${name} declares both Adjudicated and Not adjudicated`)
      continue
    }
    if (!yes && !no) {
      const late = ADJUDICATED.exec(text) || NOT_ADJUDICATED.exec(text)
      if (late) v.push(`${name} declares its state below line ${HEAD_LINES}, where a reader does not look first`)
      else if (NEAR_MISS.test(text)) v.push(`${name} carries a declaration this gate does not recognise, so it reads as absent`)
      else v.push(`${name} declares neither Adjudicated nor Not adjudicated`)
      continue
    }

    if (no) {
      declaredNull++
      // Rule 4: a declared null names where the tree already engages with the input. Citing an input
      // is not ruling on it, so this is not a refusal of the null; what it refuses is a null that
      // leaves a reader unaware those passages exist.
      const cites = citedBy.get(name) ?? []
      const block = declarationBlock(text, no.index)
      const missing = [...new Set(cites.map((c) => c.split(':')[0].split('/').pop()))].filter((base) => !block.includes(base))
      if (missing.length > 0) {
        v.push(
          `${name} declares Not adjudicated and its declaration does not name ${missing.join(', ')}, ` +
            `which engage with it (${cites.join(', ')})`,
        )
      }
      continue
    }

    // Rule 2: the pointer is a RECORD, it resolves, and it is not an input.
    adjudicated++
    const target = yes[1]
    const base = target.split('/').pop()
    if (INPUT_PATH.test(target)) {
      v.push(`${name} names ${target} as its adjudication, and an input cannot adjudicate an input`)
      continue
    }
    if (!target.startsWith(`${BUNDLE}/`) || !target.endsWith('.md') || NUMBERED.test(base) || NOT_A_RECORD.has(base)) {
      v.push(
        `${name} names ${target}, which is not a record of ${BUNDLE}: an adjudication is a record, which then ` +
          'owes a behaviour-only closing round',
      )
      continue
    }
    if (!pathExists(target)) {
      v.push(`${name} names ${target}, which does not exist`)
      continue
    }
    recordsCited++
    const record = designFiles.get(target)
    if (record === undefined) {
      v.push(`${name} names ${target}, which this gate did not read`)
      continue
    }
    // Rule 2's clause, read over the whole blockquote and not one line: a named section has to be a
    // heading of the target.
    const block = declarationBlock(text, yes.index)
    const sec = SECTION_CLAUSE.exec(block)
    if (sec) {
      const first = sec[1].split('.')[0]
      if (!new RegExp(`^#{2,3}\\s+${first}[.\\s]`, 'm').test(record)) {
        v.push(`${name} names section ${sec[1]} of ${target}, which has no such heading`)
      }
    }
    // Rule 3: the record answers back by naming this input's path, in prose and not in a code fence.
    const answered = [...prose(record).matchAll(SPAN)].some((m) => {
      const hit = INPUT_PATH.exec(m[1])
      return hit && hit[1] === name
    })
    if (!answered) {
      v.push(`${target} does not name \`${INPUTS}/${name}\` in its prose, so the adjudication is claimed on one side only`)
    }
  }

  return { violations: v, adjudicated, declaredNull, recordsCited }
}

/** Every file under a directory, recursively. */
function filesUnder(rel, pred) {
  const out = []
  for (const e of readdirSync(rel, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === '.git') continue
    const p = `${rel}/${e.name}`
    if (e.isDirectory()) out.push(...filesUnder(p, pred))
    else if (pred(e.name)) out.push(p)
  }
  return out
}

function selfTest() {
  const report = (decl) => `# Report\n\n**Autor**: x\n${decl}\n\n---\n\nBody.\n`
  const good = report('\n> **Adjudicated.** See `design/sol-build/REVIEW-2026-09-16-x.md`,\n> sections C.1 to C.6.\n> Prose.')
  const nulled = report('\n> **Not adjudicated.** Nobody has ruled on this.')
  const base = {
    inputs: new Map([['a.md', good], ['b.md', nulled]]),
    designFiles: new Map([
      ['design/sol-build/REVIEW-2026-09-16-x.md', '# R\n\n## C. The claims\n\nIt reads `design/_inputs/a.md` in full.\n'],
      ['design/sol-build/02-boundary.md', 'Prose that cites nothing.\n'],
      ['design/sol-build/10-platform.md', '# P\n\n## 4. Fix order\n\nProse naming `design/_inputs/a.md`.\n'],
    ]),
    pathExists: (p) => p.startsWith('design/sol-build/'),
  }
  const patch = (fn) => {
    const i = new Map(base.inputs)
    const d = new Map(base.designFiles)
    const s = { inputs: i, designFiles: d, pathExists: base.pathExists }
    fn(i, d, s)
    return s
  }
  const cases = [
    ['one adjudicated input with a wrapped clause and one declared null pass', base, 0],
    ['an input declaring neither fails',
      patch((i) => i.set('a.md', report(''))), 1],
    ['an input declaring both fails',
      patch((i) => i.set('a.md', report('\n> **Adjudicated.** See `design/sol-build/REVIEW-2026-09-16-x.md`.\n> **Not adjudicated.** Also this.'))), 1],
    ['a declaration below the head fails',
      patch((i) => i.set('a.md', `# R\n${'\nfiller'.repeat(14)}\n\n> **Adjudicated.** See \`design/sol-build/REVIEW-2026-09-16-x.md\`.\n`)), 1],
    ['a reworded declaration fails as unrecognised rather than reading as absent',
      patch((i) => i.set('a.md', report('\n> **Adjudication:** the review covered it.'))), 1],
    ['a pointer at a numbered topic document fails, so the two gates compose',
      patch((i) => i.set('a.md', report('\n> **Adjudicated.** See `design/sol-build/10-platform.md`, section 4.'))), 1],
    ['a pointer at a generated table fails',
      patch((i) => i.set('a.md', report('\n> **Adjudicated.** See `design/sol-build/INVARIANTS.md`.'))), 1],
    ['a pointer outside the bundle fails',
      patch((i) => i.set('a.md', report('\n> **Adjudicated.** See `design/core-readiness/HANDOFF.md`.'))), 1],
    ['a pointer that does not resolve fails',
      patch((i) => i.set('a.md', report('\n> **Adjudicated.** See `design/sol-build/REVIEW-2026-01-01-nope.md`.'))), 1],
    ['a pointer at another input fails',
      patch((i) => i.set('a.md', report('\n> **Adjudicated.** See `design/_inputs/b.md`.'))), 1],
    ['a named section the target does not have fails, even when the clause wraps',
      patch((i) => i.set('a.md', report('\n> **Adjudicated.** See `design/sol-build/REVIEW-2026-09-16-x.md`,\n> sections Q.1 to Q.9.'))), 1],
    ['a record that does not answer back fails',
      patch((i, d) => d.set('design/sol-build/REVIEW-2026-09-16-x.md', '# R\n\n## C. The claims\n\nIt names no input.\n')), 1],
    ['a record that answers back only from inside a code fence fails',
      patch((i, d) => d.set('design/sol-build/REVIEW-2026-09-16-x.md',
        '# R\n\n## C. The claims\n\nFiles this pass did not open:\n\n```\nls -l `design/_inputs/a.md`\n```\n')), 1],
    ['a record that answers back with a line anchor passes',
      patch((i, d) => d.set('design/sol-build/REVIEW-2026-09-16-x.md', '# R\n\n## C. The claims\n\nIt reads `design/_inputs/a.md:5` in full.\n')), 0],
    ['an input declared null whose declaration does not name a document that engages with it fails',
      patch((i, d) => d.set('design/sol-build/02-boundary.md', 'As `design/_inputs/b.md` section 2.9 says.\n')), 1],
    ['the same case with the citation anchored to a line still fails, so anchoring is not a hole',
      patch((i, d) => d.set('design/sol-build/02-boundary.md', 'As `design/_inputs/b.md:412` says.\n')), 1],
    ['and it passes once the declaration names that document',
      patch((i, d) => {
        d.set('design/sol-build/02-boundary.md', 'As `design/_inputs/b.md:412` says.\n')
        i.set('b.md', report('\n> **Not adjudicated.** Nobody has ruled on this, though 02-boundary.md disputes a claim of it.'))
      }), 0],
    ['a home-directory citation of an input that exists in the tree fails',
      patch((i, d) => d.set('design/sol-build/02-boundary.md', 'See `~/.claude/plans/b.md` for the rest.\n')), 1],
    ['an input that is not markdown must declare its state too',
      patch((i) => i.set('plan.txt', 'A plan with no declaration.\n')), 1],
    ['an input in a subdirectory must declare its state too',
      patch((i) => i.set('wave3/plan.md', 'A plan with no declaration.\n')), 1],
    ['an empty inputs directory fails rather than passing on nothing',
      patch((i) => { i.clear() }), 1],
    // Null mutants.
    ['null mutant: a home-directory citation of a file with no copy in the tree stays green',
      patch((i, d) => d.set('design/sol-build/02-boundary.md', 'See `~/.claude/plans/unrelated.md`.\n')), 0],
    ['null mutant: an input citing another input in its own body stays green',
      patch((i) => i.set('b.md', nulled.replace('Body.', 'Body citing `design/_inputs/a.md`.'))), 0],
    ['null mutant: a declaration naming no section stays green',
      patch((i) => i.set('a.md', report('\n> **Adjudicated.** See `design/sol-build/REVIEW-2026-09-16-x.md`, in full.'))), 0],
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
  const inputs = new Map()
  if (existsSync(INPUTS)) {
    for (const p of filesUnder(INPUTS, () => true)) {
      inputs.set(p.slice(INPUTS.length + 1), readFileSync(p, 'utf8'))
    }
  }
  const designFiles = new Map()
  for (const p of existsSync(DESIGN) ? filesUnder(DESIGN, (n) => n.endsWith('.md')) : []) {
    designFiles.set(p, readFileSync(p, 'utf8'))
  }
  const r = validate({ inputs, designFiles, pathExists: (p) => existsSync(p) })
  console.log(
    `entradas: ${inputs.size}   adjudicadas: ${r.adjudicated}   nulos declarados: ${r.declaredNull}   ` +
      `registros citados: ${r.recordsCited}   ficheros de design leidos: ${designFiles.size}`,
  )
  for (const x of r.violations) console.log(`VIOLACION  ${x}`)
  process.exitCode = r.violations.length > 0 ? 1 : 0
}
}
