import { test } from '@japa/runner'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  AI_CAPABILITY_MANIFEST,
  AI_CAPABILITY_MANIFEST_VERSION,
} from '../../../src/compliance/capabilities.js'

/**
 * The compliance authoring guide has to stay tied to the capability manifest, in
 * BOTH directions.
 *
 * Forwards: a capability the library publishes and the guide never mentions is a
 * control nobody can cite. The manifest is the whole vocabulary a profile author is
 * allowed to use, and an id that only exists in source is one they will not find,
 * so it is enforced by a library nobody asked to enforce it.
 *
 * Backwards, and this is the direction that misleads rather than merely omits: an
 * id documented here that the manifest does not carry. A profile citing it aborts
 * boot, and the author has a page telling them it is real. The same applies to the
 * kind: an `attest` capability written up as enforced is the failure
 * `check-ai-invariant-12` exists to prevent, arriving through the docs instead of
 * through the code. So the two tables are held to the manifest's own `kind`.
 *
 * The scans carry counters. This repo has already shipped a docs scan whose regex
 * matched one pair in the whole corpus and read green for it, and a rule that
 * cannot say how much it matched cannot say it matched anything.
 *
 * Files only (no Ignitor, no DB), so it belongs in the architectural tier.
 */

const REPO_ROOT = fileURLToPath(new URL('../../../../../', import.meta.url))
const GUIDE = join(REPO_ROOT, 'docs', 'guides', 'satellites', 'ai-compliance.md')

const guide = () => readFileSync(GUIDE, 'utf8')

/** The two capability tables, split on the headings that introduce them. */
function tableSections(text: string): { enforce: string; attest: string } {
  const enforceAt = text.indexOf('### Enforced')
  const attestAt = text.indexOf('### Attested')
  if (enforceAt < 0 || attestAt < 0 || attestAt < enforceAt) {
    throw new Error('ai-compliance.md no longer has the "### Enforced" / "### Attested" sections')
  }
  return {
    enforce: text.slice(enforceAt, attestAt),
    attest: text.slice(attestAt),
  }
}

/**
 * The ids in a table's FIRST column, which is where the page claims "this is a
 * capability, of this kind". Deliberately not every code span in the section: the
 * third column legitimately names `authorizeAIAccess`, `tenant:ai:purge`, and the
 * enforced capability an attested one tells you to reach for instead. Reading those
 * as claims would have made this guard fail on a correct page, which is how a gate
 * teaches people to weaken it.
 */
function capabilityColumn(section: string): Set<string> {
  return new Set(
    section
      .split('\n')
      .map((line) => line.match(/^\|\s*`([a-z]+(?:\.[a-z_]+)+)`\s*\|/))
      .filter((m): m is RegExpMatchArray => m !== null)
      .map((m) => m[1]!)
  )
}

test.group('the compliance guide documents the capability manifest', () => {
  test('every published capability appears on the page', ({ assert }) => {
    const { enforce, attest } = tableSections(guide())
    const documented = new Set([...capabilityColumn(enforce), ...capabilityColumn(attest)])
    const missing = AI_CAPABILITY_MANIFEST.filter((c) => !documented.has(c.id)).map((c) => c.id)

    assert.deepEqual(
      missing,
      [],
      'capabilities published by the manifest with no mention in ai-compliance.md; a profile ' +
        'author cannot cite what the guide never names'
    )
    // Anti-inert: the id regex going stale would make the check above vacuous.
    assert.isAbove(
      AI_CAPABILITY_MANIFEST.length,
      0,
      'the manifest is empty; the corpus is gone, not clean'
    )
  })

  test('every capability id on the page is one the manifest publishes', ({ assert }) => {
    // Widened to `string`: the page is scanned as text, so what comes back is a
    // string, and asking a `Set<CapabilityId>` whether it holds one is a compile
    // error rather than the membership test this needs.
    const published = new Set<string>(AI_CAPABILITY_MANIFEST.map((c) => c.id))
    // Only ids in the two tables are claims about the vocabulary. Prose elsewhere
    // legitimately names config paths and guard ids, which are not capabilities.
    const { enforce, attest } = tableSections(guide())
    const claimed = [...capabilityColumn(enforce), ...capabilityColumn(attest)]

    assert.isAbove(claimed.length, 20, 'the table scan matched almost nothing; the parser drifted')

    const unknown = claimed.filter((id) => !published.has(id))
    assert.deepEqual(
      unknown,
      [],
      'ids documented as capabilities that the manifest does not carry; a profile citing one ' +
        'aborts boot while the guide says it is real'
    )
  })

  test('each capability is documented under its own kind', ({ assert }) => {
    const { enforce, attest } = tableSections(guide())
    const inEnforceTable = capabilityColumn(enforce)
    const inAttestTable = capabilityColumn(attest)

    const misplaced = AI_CAPABILITY_MANIFEST.filter((c) =>
      c.kind === 'enforce' ? !inEnforceTable.has(c.id) : !inAttestTable.has(c.id)
    ).map((c) => `${c.id} (${c.kind})`)

    assert.deepEqual(
      misplaced,
      [],
      'capabilities listed under the wrong table; an attested capability written up as enforced ' +
        'tells an operator a control is live when nothing checks it'
    )
    // Anti-inert in both directions: neither table may be empty, and a capability
    // may not appear in both.
    assert.isAbove(inEnforceTable.size, 0, 'the enforced table matched nothing')
    assert.isAbove(inAttestTable.size, 0, 'the attested table matched nothing')
    const both = [...inEnforceTable].filter((id) => inAttestTable.has(id))
    assert.deepEqual(both, [], 'ids listed in BOTH tables; the split is what makes them meaningful')
  })

  test('the manifest version the page quotes is the one the library ships', ({ assert }) => {
    const quoted = guide().match(/manifest is at version (\d+) today/)
    assert.isNotNull(quoted, 'the page no longer states the manifest version it was written for')
    assert.equal(
      Number(quoted![1]),
      AI_CAPABILITY_MANIFEST_VERSION,
      'the guide tells profile authors to pin a manifestVersion the library does not run'
    )
  })
})
