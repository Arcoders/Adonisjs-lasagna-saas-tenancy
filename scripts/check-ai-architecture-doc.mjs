#!/usr/bin/env node
/**
 * `packages/ai/ARCHITECTURE.md` says what the satellite is and why, and it is the
 * document a reviewer reads before touching an invariant. It is also git-ignored:
 * it lives on the maintainer's machine and never reaches CI. Both facts are
 * deliberate, and together they are exactly how it went stale — it was three
 * invariants and three threat vectors behind the shipped package, with a heading
 * that counted nineteen over a table of twenty and two anchors pointing at
 * headings that no longer existed.
 *
 * So this guard is CONDITIONAL: absent file, nothing to check, exit 0. On a
 * machine that has the file it is a hard gate, which is the only place a gate on
 * an untracked file can be.
 *
 * The counts are never written down here. They come from
 * `docs/guides/satellites/ai-security.md`, the page `ai_doc_counts_documented`
 * already pins against the invariant scans and the coverage matrix. One chain:
 * scans and matrix pin the page, the page pins this document. A number hardcoded
 * in this script would be a fourth place to update and the first one to rot.
 */
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { join } from 'node:path'

const ROOT = fileURLToPath(new URL('../', import.meta.url))
const DOC = join(ROOT, 'packages', 'ai', 'ARCHITECTURE.md')
const SECURITY_PAGE = join(ROOT, 'docs', 'guides', 'satellites', 'ai-security.md')

const NAME = 'check-ai-architecture-doc'
function run() {
  const problems = []

  if (!existsSync(DOC)) {
    console.log(`${NAME}: OK (packages/ai/ARCHITECTURE.md is not present; it is git-ignored and local-only).`)
    process.exit(0)
  }

  // THE PAGE THIS GUARD JUDGES AGAINST CAN BE ABSENT TOO, and until the AI carry of 2026-11-11 that
  // was a CRASH rather than an answer: `readFileSync` threw ENOENT and printed a stack. The two
  // absences are not the same thing and must not have the same posture. A missing local
  // `ARCHITECTURE.md` means there is nothing to judge, which the conditional above answers with a
  // green by design. A missing `docs/guides/satellites/ai-security.md` means the COUNTS this guard
  // holds the document to do not exist, so it cannot judge at all, and the one thing it must not do
  // then is pass. This repository is exactly that case: its documentation tree is wave 2's work for
  // sol as much as for this satellite, so `docs/` holds one page under `reference/` and nothing under
  // `guides/`. Without this refusal the guard's whole hard-gate half was unreachable here and the
  // only way to find out was to put the local document in place and watch it die.
  if (!existsSync(SECURITY_PAGE)) {
    console.error(
      `${NAME}: REFUSING. packages/ai/ARCHITECTURE.md is here and ` +
        `docs/guides/satellites/ai-security.md is not, and that page is where every count this guard ` +
        `checks comes from. A guard with no reference reports success having read nothing, so it ` +
        `refuses instead. Carry the documentation tree, or remove the local document.`
    )
    process.exit(2)
  }

  const page = readFileSync(SECURITY_PAGE, 'utf8')
  const doc = readFileSync(DOC, 'utf8')

  /** Invariant rows on the security page: `| **I7** | … |`. */
  const invariantNumbers = [...page.matchAll(/^\|\s*\*\*I(\d+)\*\*\s*\|/gm)].map((m) => Number(m[1]))
  /** Threat-vector rows on the security page: `| 7 | … |`. */
  const vectorNumbers = [...page.matchAll(/^\|\s*(\d+)\s*\|/gm)].map((m) => Number(m[1]))

  // Anti-inert. Either list going empty would make every comparison below vacuously
  // true, and a guard that passes because it found nothing to compare is the failure
  // mode this whole file exists to prevent.
  if (invariantNumbers.length === 0)
    problems.push('the security page yielded ZERO invariant rows; the corpus is empty, not clean')
  if (vectorNumbers.length === 0)
    problems.push('the security page yielded ZERO threat-vector rows; the corpus is empty, not clean')

  const expectedInvariants = invariantNumbers.length
  const expectedVectors = vectorNumbers.length

  if (problems.length === 0) {
    // 1. The two headings state the counts, so they are the first thing to drift.
    const vectorHeading = doc.match(/^##\s+The threat model:\s+(\d+)\s+vectors\s*$/m)
    if (!vectorHeading) {
      problems.push('no "## The threat model: N vectors" heading found')
    } else if (Number(vectorHeading[1]) !== expectedVectors) {
      problems.push(
        `the threat-model heading says ${vectorHeading[1]} vectors; the security page lists ${expectedVectors}`
      )
    }

    const invariantHeading = doc.match(/^##\s+The\s+(\d+)\s+invariants\s*$/m)
    if (!invariantHeading) {
      problems.push('no "## The N invariants" heading found')
    } else if (Number(invariantHeading[1]) !== expectedInvariants) {
      problems.push(
        `the invariants heading says ${invariantHeading[1]}; the security page lists ${expectedInvariants}`
      )
    }

    // 2. A heading is cheap to edit on its own, so check what it counts. The table
    //    must carry every vector ONCE and in order: the drift that started this was
    //    two rows transposed, which no count can see.
    const table = [...doc.matchAll(/^\|\s*(\d+)\s*\|/gm)].map((m) => Number(m[1]))
    const expectedOrder = Array.from({ length: expectedVectors }, (_, i) => i + 1)
    if (table.join(',') !== expectedOrder.join(',')) {
      problems.push(
        `the threat-model table is ${table.join(',') || '(empty)'}; expected ${expectedOrder.join(',')} ` +
          `(the numbering the coverage matrix and the security page both use)`
      )
    }

    // 3. Same rule for the invariant bodies: `**I7. …**`.
    const defined = [...doc.matchAll(/^\*\*I(\d+)\./gm)].map((m) => Number(m[1]))
    const expectedInvariantOrder = Array.from({ length: expectedInvariants }, (_, i) => i + 1)
    if (defined.join(',') !== expectedInvariantOrder.join(',')) {
      problems.push(
        `the invariant sections are I[${defined.join(',') || '(none)'}]; expected ` +
          `I[${expectedInvariantOrder.join(',')}]`
      )
    }

    // 4. Renumbering a heading breaks every link that pointed at it, silently: this
    //    is a single self-contained page, so a dead in-page anchor is a dead end for
    //    the reader with nothing to catch it.
    const slugs = new Set(
      [...doc.matchAll(/^#{1,6}\s+(.+?)\s*$/gm)].map((m) =>
        m[1]
          .toLowerCase()
          .replace(/[^\w\s-]/g, '')
          .trim()
          .replace(/\s+/g, '-')
      )
    )
    const dead = [...doc.matchAll(/\]\(#([^)]+)\)/g)]
      .map((m) => m[1])
      .filter((anchor) => !slugs.has(anchor))
    for (const anchor of [...new Set(dead)]) {
      problems.push(`dead in-page anchor: #${anchor} matches no heading`)
    }
  }

  if (problems.length > 0) {
    console.error(`${NAME}: FAILED`)
    for (const p of problems) console.error(`  - ${p}`)
    console.error(
      '\n  packages/ai/ARCHITECTURE.md is git-ignored, so this is the only gate that reads it.'
    )
    process.exit(1)
  }

  console.log(
    `${NAME}: OK (local ARCHITECTURE.md agrees with the security page: ` +
      `${expectedVectors} vectors, ${expectedInvariants} invariants, no dead anchors).`
  )
}

// Run only when invoked directly, not when imported. The eighteen sibling guards this one was
// carried beside all carry this line; these two did not, so importing them ran the whole scan.
// `check-generators-honour-check.mjs` imports every module under scripts/ and requires silence.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run()
}
