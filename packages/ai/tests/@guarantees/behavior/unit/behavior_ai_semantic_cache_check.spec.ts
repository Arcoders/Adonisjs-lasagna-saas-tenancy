import { test } from '@japa/runner'
import { aiSemanticCacheCheck } from '../../../../src/diagnostics/ai_semantic_cache_check.js'
import type { AiConfig } from '../../../../src/config/define_config.js'

/**
 * B2 (D10-I2)'s doctor half, which is the weaker of two halves and the invariant says so.
 *
 * The boot relation refuses the one configuration where the similarity tier is CERTAIN to be
 * inert. This is what keeps the posture visible for the host that accepted it, and it closes a
 * gap wider than the relation: `semanticCache` appeared in no file under `services/` before this,
 * against fourteen `*_check.ts` files that did, so the one feature in this package that can hand a
 * customer an answer computed for somebody else had no line in `tenant:doctor` at all.
 */
const doctorCtx = {} as never

function check(ai: unknown) {
  return aiSemanticCacheCheck({ getAiConfig: () => ai as AiConfig | undefined })
}

test.group('behavior | the semantic cache doctor check reports every tier', () => {
  test('an absent block is reported rather than being silence', async ({ assert }) => {
    // The arm that makes the check worth registering unconditionally: a check that only appeared
    // when the block was present could not tell an operator the cache is off.
    const issues = await check(undefined).run(doctorCtx)
    assert.lengthOf(issues, 1)
    assert.equal(issues[0]!.code, 'ai_semantic_cache_absent')
    assert.equal(issues[0]!.severity, 'info')
  })

  test('a present block with enabled false is reported too', async ({ assert }) => {
    const issues = await check({ semanticCache: { enabled: false } }).run(doctorCtx)
    assert.equal(issues[0]!.code, 'ai_semantic_cache_disabled')
    assert.equal(issues[0]!.severity, 'info')
  })

  test('the exact tier alone is a complete configuration, not an incomplete one', async ({
    assert,
  }) => {
    const issues = await check({ semanticCache: { enabled: true } }).run(doctorCtx)
    assert.equal(issues[0]!.code, 'ai_semantic_cache_exact_only')
    assert.equal(issues[0]!.severity, 'info')
  })

  test('a similarity tier with a backend reports the distance it shares answers at', async ({
    assert,
  }) => {
    const issues = await check({
      semanticCache: { enabled: true, maxDistance: 0.08 },
      embedding: { apiKey: 'k' },
    }).run(doctorCtx)
    assert.equal(issues[0]!.code, 'ai_semantic_cache_similarity_on')
    assert.include(issues[0]!.message, '0.08')
  })

  test('an acknowledged INERT tier is a warning, because the host knowing does not fix it', async ({
    assert,
  }) => {
    // Reachable only through the acknowledgement, boot refusing it otherwise, which is why this
    // is the one arm that is not `info`: the acknowledgement says the host knows and the warning
    // says it is still true.
    const issues = await check({
      semanticCache: { enabled: true, maxDistance: 0.08 },
      acknowledgeInertSimilarityTier: true,
    }).run(doctorCtx)
    assert.equal(issues[0]!.code, 'ai_semantic_cache_similarity_inert')
    assert.equal(issues[0]!.severity, 'warn')
    assert.include(issues[0]!.message, 'acknowledgeInertSimilarityTier')
  })

  test('no message carries a cached question or answer', async ({ assert }) => {
    // The cache's whole risk is that it holds one tenant's text, so a doctor report pasted into a
    // ticket must not be a sample of it. There is nothing to redact here by construction, and
    // this is the case that stops a later arm introducing something.
    //
    // THE SECRET IS A DISTINCTIVE STRING AND THE FIRST VERSION OF THIS CASE USED `'k'`, which
    // every one of these messages contains because it is a letter. The assertion failed and the
    // code was fine: a witness that cannot be satisfied is not a stricter witness.
    const secret = 'sk-zzqqx-do-not-print-me'
    for (const ai of [
      undefined,
      { semanticCache: { enabled: false } },
      { semanticCache: { enabled: true } },
      { semanticCache: { enabled: true, maxDistance: 0.5 }, embedding: { apiKey: secret } },
      { semanticCache: { enabled: true, maxDistance: 0.5 }, acknowledgeInertSimilarityTier: true },
    ]) {
      const issues = await check(ai).run(doctorCtx)
      for (const issue of issues) {
        assert.notInclude(issue.message, secret)
        assert.notInclude(issue.message, 'apiKey')
      }
    }
  })

  test('the check names itself and describes itself for --check=list', ({ assert }) => {
    const subject = check(undefined)
    assert.equal(subject.name, 'ai_semantic_cache')
    assert.isAbove(subject.description.length, 20)
  })
})
