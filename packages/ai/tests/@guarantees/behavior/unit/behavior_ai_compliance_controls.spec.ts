import { test } from '@japa/runner'
import {
  aiDataResidencyControl,
  aiRightToErasureControl,
  aiEmbeddingRetentionControl,
} from '../../../../src/compliance/ai_compliance_controls.js'

/**
 * The AI posture controls: residency reports its configured/unset posture,
 * right-to-erasure is satisfied by the purge command plus the auto-purge, and the
 * embedding-retention control is INFO (not "satisfied erasure") so an operator is never
 * misled into thinking anonymize cleared the corpus.
 *
 * These three CITE NOTHING, and that is the change the regulation-as-data engine made.
 * They used to carry hardcoded framework tokens, which fused what this pipeline can
 * evidence (rarely changes) with which regulation says so (changes with the world) and
 * meant adding a country required a release. Now they attest, host profiles cite, and
 * the two are joined to generate the matrix. So the assertion here is that
 * `frameworks` is EMPTY: a non-empty one would be a citation this library invented on
 * an operator's behalf, which is exactly what the boundary guard refuses.
 */

const ctx = (ai: unknown) => ({ config: { ai } as never, db: {} as never })

test.group('behavior: AI compliance controls', () => {
  test('residency reports satisfied when configured, info when unset', async ({ assert }) => {
    const on = await aiDataResidencyControl.detect(
      ctx({ residency: () => ({ mode: 'local-only' }) })
    )
    assert.equal(on.status, 'satisfied')
    const off = await aiDataResidencyControl.detect(ctx({}))
    // Info, not action-needed. An unmet posture is a finding only when an obligation
    // required it, and this control requires nothing of anybody.
    assert.equal(off.status, 'info')
    assert.isNotEmpty(off.hostResponsibility)
  })

  test('right-to-erasure is satisfied by the purge path', async ({ assert }) => {
    const r = await aiRightToErasureControl.detect(ctx({}))
    assert.equal(r.status, 'satisfied')
    assert.match(r.evidence, /tenant:ai:purge/)
  })

  test('embedding retention is INFO with a host-responsibility, never satisfied erasure', async ({
    assert,
  }) => {
    const r = await aiEmbeddingRetentionControl.detect(ctx({ embedding: {} }))
    assert.equal(r.status, 'info')
    assert.match(r.evidence, /does NOT delete embeddings/)
    assert.match(r.hostResponsibility, /tenant:ai:purge/)
  })

  test('none of them mints a framework token', ({ assert }) => {
    for (const control of [
      aiDataResidencyControl,
      aiRightToErasureControl,
      aiEmbeddingRetentionControl,
    ]) {
      assert.isEmpty(
        control.frameworks,
        `${control.id} cites a regulation; citations come from host-authored profiles now`
      )
    }
  })
})
