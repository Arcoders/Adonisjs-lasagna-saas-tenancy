import { test } from '@japa/runner'
import { resolveRetrievalLimit } from '../../../../src/retrieval/retrieval_limit.js'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'
import VectorStoreService from '../../../../src/retrieval/vector_store_service.js'
import AIException from '../../../../src/runtime/ai_exception.js'
import { embeddingTenantBinding } from '../../../../src/retrieval/embedding_binding.js'
import {
  snapshotAiGuardCounters,
  __resetAiGuardCounters,
  __resetAiGuardRateLimit,
  __setAiGuardDispatcherForTests,
} from '../../../../src/guards/ai_guard_audit.js'
import { fakeVectorEnv, vec } from '../../../helpers/fake_vector_db.js'

/**
 * The flagship for the embedding row binding.
 *
 * Everything upstream of this file that keeps one tenant's embeddings away from
 * another lives in the application layer: the satellite ContextSeal compares the
 * request tenant to the active scope, and `VectorStoreService#target` asks the
 * driver where the tenant's table is. Both are correct, and both are blind to the
 * one failure this file is about: the connection they were handed is pointed at
 * somebody else's placement. A `search_path` set wrong, a pooled connection
 * reused across tenants, a driver config typo. The seal sees tenant A asking for
 * tenant A and waves it through, because from inside the application nothing is
 * inconsistent.
 *
 * So the binding moves the last check out of that layer and into Postgres. Every
 * row carries the binding of the tenant it belongs to, a CHECK constraint pins
 * every row in one physical table to one binding, and the store states which
 * tenant it believes it is acting for on every read and every write. A misrouted
 * read then matches nothing and a misrouted write is refused by the database.
 *
 * `activeScopeTenantId` is deliberately left unbound in these specs: the seal
 * passing is the premise, not an oversight.
 */

const tenantA = { id: 'tenant-a' } as unknown as TenantModelContract
const BINDING_B = embeddingTenantBinding('tenant-b')

const hit = {
  id: 'row-of-b',
  source: 'doc',
  content_hash: 'hb',
  content: 'secret-of-B',
  metadata: {},
  distance: 0.1,
}

function chunk(embedding: number[], contentHash = 'h1') {
  return { content: 'c', contentHash, metadata: {}, model: 'm', actor: null, embedding }
}

async function settle() {
  return new Promise<void>((resolve) => setImmediate(resolve))
}

function rejectedIds() {
  return snapshotAiGuardCounters()
    .rejected.filter((r) => r.value > 0)
    .map((r) => r.id)
}

test.group('embedding tenant binding: a misrouted connection fails at the database', (group) => {
  group.each.setup(() => {
    __resetAiGuardCounters()
    __resetAiGuardRateLimit()
    __setAiGuardDispatcherForTests(async () => {})
    return () => __setAiGuardDispatcherForTests(undefined)
  })

  test('a search on a connection pointed at another tenant returns zero rows, not theirs', async ({
    assert,
  }) => {
    const env = fakeVectorEnv({ dimension: 8, tableBinding: BINDING_B, searchHits: [hit] })
    const hits = await new VectorStoreService(env.deps).search(
      tenantA,
      { model: 'm', vector: vec(8) },
      { limit: resolveRetrievalLimit(5, undefined) }
    )

    assert.deepEqual(hits, [], "a misrouted read must not surface another tenant's rows")
    await settle()
    assert.include(rejectedIds(), 'guard.ai_scope_mismatch')
  })

  test('an insert on a connection pointed at another tenant is refused by the database', async ({
    assert,
  }) => {
    const env = fakeVectorEnv({ dimension: 8, tableBinding: BINDING_B })
    const store = new VectorStoreService(env.deps)

    await assert.rejects(async () => {
      try {
        await store.insert(tenantA, 'doc', [chunk(vec(8))])
      } catch (error) {
        assert.instanceOf(error, AIException)
        // An internal invariant breach, never a client fault: the caller did
        // nothing wrong, the deployment routed them somewhere they do not belong.
        assert.equal((error as AIException).aiCode, 'tenant_scope_mismatch')
        throw error
      }
    })
    await settle()
    assert.include(rejectedIds(), 'guard.ai_scope_mismatch')
  })

  test('a misrouted purge deletes nothing of the tenant it landed on', async ({ assert }) => {
    // Well under PURGE_BATCH_SIZE, so the batched loop sees a tail and stops.
    const env = fakeVectorEnv({ tableBinding: BINDING_B, deleted: 7 })
    const removed = await new VectorStoreService(env.deps).purgeTenant(tenantA)

    assert.equal(removed, 0, 'a misrouted erasure must never delete another tenant rows')
    const del = env.queries.find((q) => q.sql.toLowerCase().startsWith('delete'))
    assert.include(del!.sql, 'tenant_binding = ?')
    await settle()
    assert.include(rejectedIds(), 'guard.ai_scope_mismatch')
  })

  test('the correctly-routed path is unchanged: rows come back and nothing trips', async ({
    assert,
  }) => {
    const env = fakeVectorEnv({
      dimension: 8,
      tableBinding: embeddingTenantBinding('tenant-a'),
      searchHits: [{ ...hit, id: 'row-of-a', content: 'secret-of-A' }],
      count: 1,
    })
    const store = new VectorStoreService(env.deps)

    const hits = await store.search(
      tenantA,
      { model: 'm', vector: vec(8) },
      { limit: resolveRetrievalLimit(5, undefined) }
    )
    assert.deepEqual(
      hits.map((h) => h.content),
      ['secret-of-A']
    )
    assert.equal(await store.count(tenantA), 1)
    await settle()
    assert.notInclude(rejectedIds(), 'guard.ai_scope_mismatch')
  })

  test('an empty corpus is not reported as a misroute', async ({ assert }) => {
    // A correctly-routed tenant who has ingested nothing reads zero rows for the
    // ordinary reason. The probe finds no row to disagree with, so there is
    // nothing to report and the operator is not sent chasing a phantom.
    const env = fakeVectorEnv({ dimension: 8 })
    const hits = await new VectorStoreService(env.deps).search(
      tenantA,
      { model: 'm', vector: vec(8) },
      { limit: resolveRetrievalLimit(5, undefined) }
    )

    assert.deepEqual(hits, [])
    await settle()
    assert.notInclude(rejectedIds(), 'guard.ai_scope_mismatch')
  })

  test('every embeddings read and write states which tenant it is acting for', async ({
    assert,
  }) => {
    const env = fakeVectorEnv({ dimension: 8, count: 0, insertedHashes: ['h1'] })
    const store = new VectorStoreService(env.deps)
    const binding = embeddingTenantBinding(tenantA.id)

    await store.insert(tenantA, 'doc', [chunk(vec(8))], { maxCount: 10 })
    await store.search(
      tenantA,
      { model: 'm', vector: vec(8) },
      { limit: resolveRetrievalLimit(3, undefined) }
    )
    await store.count(tenantA)
    await store.countByActor(tenantA, ['actor-hash'])
    await store.countBySource(tenantA, 'doc')
    await store.deleteBySource(tenantA, 'doc')
    await store.deleteByActor(tenantA, ['actor-hash'])

    // Every statement that touches the embeddings table, minus the advisory lock
    // (which is keyed on the tenant id already) and the probe (which asks the
    // table what it holds, so it must NOT filter).
    const touching = env.queries.filter(
      (q) =>
        q.sql.includes('ai_embeddings') &&
        !q.sql.includes('pg_advisory_xact_lock') &&
        !q.sql.startsWith('SELECT tenant_binding')
    )
    assert.isAbove(touching.length, 0)
    for (const query of touching) {
      assert.include(
        query.sql,
        'tenant_binding',
        `this statement can be misrouted without noticing: ${query.sql}`
      )
      assert.include(
        query.bindings as unknown[],
        binding,
        `this statement names the column but binds someone else's value: ${query.sql}`
      )
    }
  })
})
