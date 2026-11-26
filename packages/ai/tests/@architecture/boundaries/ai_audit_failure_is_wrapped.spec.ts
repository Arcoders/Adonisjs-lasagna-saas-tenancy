import { test } from '@japa/runner'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/**
 * C5 (D2-I6): the operation's failure-audit seam is reached through the composer's wrapper and
 * from nowhere else in the chain.
 *
 * ## WHY A SPEC AND NOT A TYPE
 *
 * Nothing in TypeScript makes `attributeFailure` the only route to `chain.auditFailureFor`: the
 * seam is a member of an interface the chain holds, so any line in `runAiGateChain` can call it.
 * The invariant's force is that the POSTURE lives with the composer, and a second call site is
 * exactly how the posture comes apart again, which is the state this repaired: three of the four
 * implementations wrapped themselves and the composer wrapped nothing, so whether a refusal
 * survived an audit outage was a property of which controller you were calling.
 *
 * ## WHAT IT READS AND WHAT THAT CANNOT SEE
 *
 * Source text, over one file, with comments stripped. A call assembled through a local alias
 * (`const seam = chain.auditFailureFor`) is invisible to it, and so is a call from another module
 * holding the same chain object. Both are refused by the chain being a value this composer builds
 * and never hands out rather than by a rule here, and that is the boundary of a composer rather
 * than a hole in it.
 */

const GATE_CHAIN = fileURLToPath(new URL('../../../src/access/gate_chain.ts', import.meta.url))

/** Strip comments, so this file's own prose about the seam is never a call. */
function stripComments(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, '')
}

/** The body of a top-level function, from its opener to the first line that is a bare `}`. */
function functionBody(source: string, name: string): string | null {
  const open = new RegExp(`^(?:export )?async function ${name}<?`, 'm').exec(source)
  if (open === null) return null
  const rest = source.slice(open.index)
  const close = rest.indexOf('\n}')
  return close < 0 ? rest : rest.slice(0, close)
}

test.group('boundaries | C5: the failure-audit seam has one caller and it wraps', () => {
  const source = stripComments(readFileSync(GATE_CHAIN, 'utf8'))

  test('`chain.auditFailureFor` is referenced exactly once, inside the wrapper', ({ assert }) => {
    const calls = [...source.matchAll(/chain\.auditFailureFor\b/g)]
    assert.lengthOf(calls, 1, 'a second reference is a route past the posture')

    const wrapper = functionBody(source, 'attributeFailure')
    assert.isNotNull(wrapper, '`attributeFailure` is the wrapper; if it was renamed, rename this')
    assert.include(
      wrapper ?? '',
      'chain.auditFailureFor',
      'the one reference sits inside the wrapper, so no line in the runner reaches the seam raw'
    )
  })

  test('the FAN-OUT is the runner and it goes through the wrapper twice', ({ assert }) => {
    const runner = functionBody(source, 'runAiGateChain') ?? ''
    // R7's shape, preserved: one failure row per intent row the operation actually opened, or
    // one row with `null` when it opened none. Those are two arms, and they are the runner's
    // because only the runner holds the list; what changed is that both now go through the
    // wrapper rather than reaching the seam themselves.
    assert.lengthOf(
      [...runner.matchAll(/attributeFailure\(/g)],
      2,
      'the null arm and the per-intent arm, which is the fan-out a stage ORDINAL could never say'
    )
  })

  test('the wrapper carries both clauses: the catch and the audit_write_failed skip', ({
    assert,
  }) => {
    const wrapper = functionBody(source, 'attributeFailure') ?? ''
    assert.include(
      wrapper,
      'try {',
      'a seam that throws must not replace the refusal it attributes'
    )
    assert.include(wrapper, 'catch {')
    // The clause all three deleted copies carried, each in its own words. The writer has
    // already tripped `guard.ai_audit_write_failed`, the deployment's audit-outage alarm, so
    // re-auditing trips it twice for one request and the rate an operator alerts on tracks the
    // retry rather than the outage.
    assert.include(wrapper, "error.aiCode === 'audit_write_failed'")
  })

  test('the three controller copies are gone, which is the other half of the fix order', ({
    assert,
  }) => {
    // The wrapper lands BEFORE the copies are deleted, and the copies being gone is what makes
    // "three copies means one implementation" true rather than "four copies, one of them
    // shared". Deleting them first would have left a window in which no site guarded the seam,
    // and that window is an audit outage answering 500s.
    for (const rel of [
      '../../../src/retrieval/ai_retrieve_controller.ts',
      '../../../src/retrieval/ai_embed_controller.ts',
      '../../../src/extraction/ai_extract_controller.ts',
    ]) {
      const body = stripComments(readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8'))
      assert.notInclude(
        body,
        "=== 'audit_write_failed') return",
        `${rel} still carries its own short-circuit, so the composer's is not the only one`
      )
    }
  })
})
