import { test } from '@japa/runner'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { AI_GATE_ORDER } from '../../../src/gateway/gate_chain.js'

/**
 * The order the guide publishes is the order the code runs.
 *
 * `ai.md` carries the whole gate sequence as a table, because an integrator
 * debugging a 403 needs to know what ran before it and what did not. That table is
 * a SECOND copy of `AI_GATE_ORDER`, and a second copy of an ordering is exactly
 * what wave B existed to remove from the source. Removing it from the source and
 * leaving one in the docs would be the same defect wearing a different hat, and
 * this one is worse in one way: nothing else in the suite reads the docs, so it
 * would drift silently and be believed.
 *
 * So the table is compared against the constant, in order, both directions. A stage
 * added to the chain and not documented fails here; a row for a stage that no longer
 * exists fails here; and a row moved to the wrong place fails here, which is the one
 * that matters most, because a reader who trusts a wrong order will conclude the
 * cost gate runs after the reservation.
 */

const AI_DOC = fileURLToPath(
  new URL('../../../../../docs/guides/satellites/ai.md', import.meta.url)
)
const SECTION = '## The gate chain'

/** The section's own text, so the other tables on the page cannot be mistaken for it. */
function gateChainSection(markdown: string): string {
  const start = markdown.indexOf(SECTION)
  if (start === -1) return ''
  const rest = markdown.slice(start + SECTION.length)
  const end = rest.indexOf('\n## ')
  return end === -1 ? rest : rest.slice(0, end)
}

/** The first cell of every table row of that section, in document order. */
function documentedStages(section: string): string[] {
  const stages: string[] = []
  for (const line of section.split('\n')) {
    const match = /^\|\s*`([A-Za-z]+)`\s*\|/.exec(line.trim())
    if (match) stages.push(match[1]!)
  }
  return stages
}

test.group('Docs integrity: the published gate order', () => {
  test('the guide documents every stage of the chain, in the order it runs', ({ assert }) => {
    const section = gateChainSection(readFileSync(AI_DOC, 'utf8'))
    assert.isAbove(
      section.length,
      0,
      `ai.md no longer carries a "${SECTION}" section; the order a reader is given has to live somewhere`
    )

    const documented = documentedStages(section)
    // Anti-inert: a parse that returned nothing would make the comparison below pass
    // over two empty lists, and this spec would guard the drift it exists for by
    // guarding nothing at all.
    assert.isAtLeast(
      documented.length,
      AI_GATE_ORDER.length,
      'the table parse found fewer rows than the chain has stages; did the table format change?'
    )

    assert.deepEqual(
      documented,
      [...AI_GATE_ORDER],
      'the gate-order table in ai.md and AI_GATE_ORDER disagree. A reader who trusts a wrong ' +
        'order will conclude the call is priced after it is reserved, or that a refused caller ' +
        'had their body parsed anyway'
    )
  })
})
