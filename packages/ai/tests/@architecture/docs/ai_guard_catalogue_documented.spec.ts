import { test } from '@japa/runner'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { AI_GUARD_REGISTRY } from '../../../src/isthmus/ai_guard_registry.js'

/**
 * The guard catalogue on the security page must match the registry.
 *
 * It had already drifted badly before this spec existed: the page listed 19
 * guards and claimed a count of 19 while the registry carried 33, so every guard
 * added by the tool-calling and audit-consumption work was undocumented and every
 * gate stayed green. A published security page that under-reports its own
 * controls is worse than no page: an operator wiring alerting off it silently
 * misses the very trips that matter most.
 *
 * Files only (no Ignitor, no DB), so it belongs in the architectural tier.
 */

const REPO_ROOT = fileURLToPath(new URL('../../../../../', import.meta.url))
const SECURITY_DOC = REPO_ROOT + 'docs/guides/satellites/ai-security.md'

const read = (path: string) => readFileSync(path, 'utf8')

test.group('Docs integrity: the AI guard catalogue', () => {
  test('every registered guard id appears in the catalogue', ({ assert }) => {
    const page = read(SECURITY_DOC)
    const undocumented = AI_GUARD_REGISTRY.map((entry) => entry.id).filter(
      (id) => !page.includes(id)
    )
    assert.deepEqual(
      undocumented,
      [],
      `These guards refuse input in production but are absent from ai-security.md, so an ` +
        `operator reading that page cannot alert on them: ${undocumented.join(', ')}`
    )
  })

  test('the stated guard count matches the registry', ({ assert }) => {
    const page = read(SECURITY_DOC)
    const match = /The satellite ships (\d+) guards\./.exec(page)
    assert.isNotNull(match, 'ai-security.md must state the guard count in a parseable sentence')
    assert.equal(
      Number(match![1]),
      AI_GUARD_REGISTRY.length,
      'the guard count on the security page drifted from AI_GUARD_REGISTRY.length'
    )
  })

  test('each documented severity matches the registry entry', ({ assert }) => {
    // A severity that reads `warn` on the page and trips as `critical` sends an
    // operator's triage the wrong way, which is a worse failure than an omission.
    const page = read(SECURITY_DOC)
    const drifted: string[] = []
    for (const entry of AI_GUARD_REGISTRY) {
      const row = page.split('\n').find((line) => line.startsWith(`| \`${entry.id}\` |`))
      if (row === undefined) continue // the completeness test above owns this case
      if (!row.includes(`| ${entry.severity} |`)) drifted.push(entry.id)
    }
    assert.deepEqual(drifted, [], `severity drifted between the registry and the page: ${drifted}`)
  })
})
