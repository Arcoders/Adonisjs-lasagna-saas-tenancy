import { test } from '@japa/runner'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'
import VectorStoreService from '../../../../src/retrieval/vector_store_service.js'
import { embeddingTenantBinding } from '../../../../src/retrieval/embedding_binding.js'
import { fakeVectorEnv } from '../../../helpers/fake_vector_db.js'

/**
 * Vector purge: `purgeTenant` and `deleteByActor` run as
 * advisory-locked, batched `ctid IN (SELECT … LIMIT N)` loops so a huge index
 * erases in bounded chunks. `deleteByActor` filters by the exact `actor` hash
 * (per-user GDPR erasure), never a broad pattern.
 */

const tenant = { id: 'tenant-a' } as unknown as TenantModelContract

test.group('vector store purge', () => {
  test('purgeTenant takes the advisory lock and deletes by ctid batch', async ({ assert }) => {
    const env = fakeVectorEnv({ deleted: 5 })
    const removed = await new VectorStoreService(env.deps).purgeTenant(tenant)
    assert.equal(removed, 5)
    assert.isTrue(env.queries.some((q) => q.sql.includes('pg_advisory_xact_lock')))
    const del = env.queries.find((q) => q.sql.toLowerCase().startsWith('delete'))
    assert.match(
      del!.sql,
      /DELETE FROM ai_embeddings WHERE ctid IN \(SELECT ctid FROM ai_embeddings WHERE tenant_binding = \? LIMIT \d+\)/i
    )
    assert.deepEqual(del!.bindings, [embeddingTenantBinding(tenant.id)])
  })

  test('deleteByActor scopes to the exact actor hashes (per-user erasure)', async ({ assert }) => {
    const env = fakeVectorEnv({ deleted: 2 })
    const removed = await new VectorStoreService(env.deps).deleteByActor(tenant, [
      'sha256-of-principal',
    ])
    assert.equal(removed, 2)
    const del = env.queries.find((q) => q.sql.toLowerCase().startsWith('delete'))
    assert.match(
      del!.sql,
      /WHERE ctid IN \(SELECT ctid FROM ai_embeddings WHERE tenant_binding = \? AND actor IN \(\?\) LIMIT \d+\)/i
    )
    // The tenant binding stays ahead of the actor: a per-user erasure aimed at
    // the wrong placement must remove nothing rather than the wrong person.
    assert.deepEqual(del!.bindings, [embeddingTenantBinding(tenant.id), 'sha256-of-principal'])
  })

  test('A7: EVERY live derivation is a bind, and the placeholder count follows the list', async ({
    assert,
  }) => {
    // The property the erasure rests on: this column holds whatever digest was current when each
    // row was ingested and it has no version column to say which, so the predicate is a
    // disjunction over the derivations rather than an equality against today's. A placeholder
    // list built from anything but the bind count is how one of them silently stops being asked
    // for.
    const env = fakeVectorEnv({ deleted: 3 })
    await new VectorStoreService(env.deps).deleteByActor(tenant, ['digest-v1', 'digest-v2'])
    const del = env.queries.find((q) => q.sql.toLowerCase().startsWith('delete'))
    assert.include(del!.sql, 'actor IN (?, ?)')
    assert.deepEqual(del!.bindings, [embeddingTenantBinding(tenant.id), 'digest-v1', 'digest-v2'])
  })

  test('A7: an EMPTY selector list refuses rather than erasing the tenant', async ({ assert }) => {
    // `IN ()` is not valid SQL, and the clause that would make it valid is one with no actor
    // filter at all: a per-user erasure that quietly became a tenant purge. It throws before any
    // statement is issued, which is what the empty `queries` asserts.
    const env = fakeVectorEnv({ deleted: 0 })
    await assert.rejects(
      () => new VectorStoreService(env.deps).deleteByActor(tenant, []),
      /at least one digest/
    )
    assert.lengthOf(env.queries, 0)
  })

  test('a per-batch statement_timeout is set inside the batch transaction', async ({ assert }) => {
    const env = fakeVectorEnv({ deleted: 1 })
    env.deps.purgeStatementTimeoutMs = 15000
    await new VectorStoreService(env.deps).purgeTenant(tenant)
    assert.isTrue(
      env.queries.some((q) => /SET LOCAL statement_timeout = 15000/i.test(q.sql)),
      'the batch transaction bounds a single statement, not the whole erasure'
    )
  })

  test('an empty tenant deletes nothing and does not loop', async ({ assert }) => {
    const env = fakeVectorEnv({ deleted: 0 })
    const removed = await new VectorStoreService(env.deps).purgeTenant(tenant)
    assert.equal(removed, 0)
    // Exactly one batch attempt (lock + delete), then the loop breaks on 0 < LIMIT.
    const deletes = env.queries.filter((q) => q.sql.toLowerCase().startsWith('delete'))
    assert.lengthOf(deletes, 1)
  })
})
