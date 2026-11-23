import { test } from '@japa/runner'
import { aiComplianceCheck } from '../../../../src/diagnostics/ai_compliance_check.js'
import type { AiConfig } from '../../../../src/config/define_config.js'
import type { AiRedisProbe } from '../../../../src/runtime/redis_seam.js'
import type { DiagnosisIssue } from '@adonisjs-lasagna/sol/health'

/**
 * The `ai_compliance` doctor check, which had NO spec of any kind before D7-I1.
 *
 * G1 of `10-compliance-erasure.md`, location `ai_compliance_check.ts:45`. The check read
 * `redis?.options?.keyPrefix` and reported its info row when
 * `typeof keyPrefix === 'string' && keyPrefix.length > 0`. Every other value fell to
 * `return []`, and in a doctor report an empty list is the shape of "I looked and nothing
 * is wrong". So the one value that makes a right-to-erasure erase nothing, a prefix that
 * is PRESENT but not a string, was reported as a clean bill of health: `resolveKeyPrefix`
 * refuses to let a sweep run on it precisely because every `SCAN MATCH` built from it
 * misses every prefixed key.
 *
 * The reading is minted now, by `readKeyPrefix` around that same throw, and
 * {@link AiRedisProbe} no longer declares `options`, so the two-state read is TS2339
 * rather than a style people are asked to remember.
 */
const emptyCtx = { tenants: [], repo: {} as never, attemptFix: false } as never

function run(ai: AiConfig | undefined, redis: AiRedisProbe | Error): Promise<DiagnosisIssue[]> {
  return aiComplianceCheck({
    getAiConfig: () => ai,
    getRedis: async () => {
      if (redis instanceof Error) throw redis
      return redis
    },
  }).run(emptyCtx) as Promise<DiagnosisIssue[]>
}

/**
 * A probe whose `options` the seam cannot see.
 *
 * The cast is the spec standing in for the real client, which DOES carry `options`: the
 * whole point of the seam change is that this package's own probe type has no such field,
 * so a double declaring one has to say so out loud here rather than in production code.
 */
function probe(options?: unknown): AiRedisProbe {
  return { ping: async () => 'PONG', options } as AiRedisProbe
}

test.group('behaviour: the AI compliance doctor check reports what it could read', () => {
  test('a deployment with no AI block is not this check s subject', async ({ assert }) => {
    assert.deepEqual(await run(undefined, probe({ keyPrefix: 'app:' })), [])
  })

  test('an unreachable Redis is a warning naming what cannot run', async ({ assert }) => {
    const issues = await run({} as AiConfig, new Error('ECONNREFUSED'))
    assert.lengthOf(issues, 1)
    assert.equal(issues[0]!.code, 'ai_compliance_redis_unreachable')
    assert.equal(issues[0]!.severity, 'warn')
  })

  test('a configured prefix is confirmed, with the prefix in the sentence', async ({ assert }) => {
    const issues = await run({} as AiConfig, probe({ keyPrefix: 'app:eu:' }))
    assert.lengthOf(issues, 1)
    assert.equal(issues[0]!.code, 'ai_compliance_redis_key_prefix')
    assert.equal(issues[0]!.severity, 'info')
    assert.include(issues[0]!.message, 'app:eu:')
  })

  test('no prefix at all is the one genuinely empty answer', async ({ assert }) => {
    // Three spellings of the same deployment: ioredis defaults the field to the empty
    // string, a client with no `options` concept does not prefix, and neither is a
    // posture an operator has to do anything about.
    assert.deepEqual(await run({} as AiConfig, probe({ keyPrefix: '' })), [])
    assert.deepEqual(await run({} as AiConfig, probe({})), [])
    assert.deepEqual(await run({} as AiConfig, probe(undefined)), [])
  })

  test('A PREFIX THAT CANNOT BE RESOLVED WARNS, where it used to be silence', async ({
    assert,
  }) => {
    // The defect, as the oracle. Each of these is present and not a string, so every
    // Redis-resident purge refuses rather than sweeping, and the shipped check reported
    // all four as nothing to see.
    for (const keyPrefix of [42, true, { app: 'eu' }, ['app:']]) {
      const issues = await run({} as AiConfig, probe({ keyPrefix }))
      assert.lengthOf(issues, 1, `keyPrefix ${JSON.stringify(keyPrefix)} must be reported`)
      assert.equal(issues[0]!.code, 'ai_compliance_redis_key_prefix_unresolvable')
      assert.equal(issues[0]!.severity, 'warn')
      // The reading carries the resolver's own sentence, so the operator reads why a
      // sweep refuses rather than a second paraphrase of it written here.
      assert.include(issues[0]!.message, 'could silently miss prefixed keys')
    }
  })
})
