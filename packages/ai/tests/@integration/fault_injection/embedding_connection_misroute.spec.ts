import { test } from '@japa/runner'
import { resolveRetrievalLimit } from '../../../src/retrieval/retrieval_limit.js'
import db from '@adonisjs/lucid/services/db'
import { randomUUID } from 'node:crypto'
import { getConfig } from '@adonisjs-lasagna/sol'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'
import VectorStoreService, {
  type VectorDb,
  type VectorStoreDeps,
} from '../../../src/retrieval/vector_store_service.js'
import AIException from '../../../src/runtime/ai_exception.js'
import {
  snapshotAiGuardCounters,
  __resetAiGuardCounters,
  __resetAiGuardRateLimit,
  __setAiGuardDispatcherForTests,
} from '../../../src/guards/ai_guard_audit.js'
import {
  createEmbeddingsTable,
  ensureVectorExtension,
  tenantSearchPath,
} from '../../helpers/pgvector.js'

/**
 * Fault-injection tier: the CONNECTION IS MISROUTED.
 *
 * Everything else in the AI package that keeps one tenant's embeddings away from
 * another asks the application a question the application answers from its own
 * state: is the request tenant the active scope, and where does the driver say
 * this tenant's table is. Neither can see a connection that is registered for
 * tenant A and physically resolves tenant B's schema, which is what a
 * `search_path` bug, a pooled connection leaking across tenants, or a driver
 * misconfiguration produces. From inside the process nothing is inconsistent.
 *
 * The fault injected here is exactly that and nothing else: two real tenants,
 * two real schemas, two real migrated tables, and then tenant A's connection is
 * re-registered pointing at tenant B's schema. Every application-layer check
 * still passes. What must happen is that Postgres refuses, and that the operator
 * finds out.
 *
 * Real pgvector, real CHECK constraint, real `<=>`. Self-skips when the local
 * Postgres image lacks pgvector; runs in CI on `pgvector/pgvector:pg16`.
 */

const DIM = 4
const suffix = randomUUID().replace(/-/g, '').slice(0, 12)
const schemaA = `ai_misroute_a_${suffix}`
const schemaB = `ai_misroute_b_${suffix}`
const connA = `ai_misroute_conn_a_${suffix}`
const connB = `ai_misroute_conn_b_${suffix}`
const tenantA = { id: randomUUID() } as unknown as TenantModelContract
const tenantB = { id: randomUUID() } as unknown as TenantModelContract

let ready = false

/**
 * A store for `tenant`, routed to `connectionName`. Nothing here knows about the
 * misroute: the seal agrees, and the driver reports the placement it believes in.
 */
function storeFor(tenant: TenantModelContract, connectionName: string): VectorStoreService {
  const deps: VectorStoreDeps = {
    getDriver: async () => ({
      name: 'schema-pg',
      tableLocation: () => ({
        kind: 'schema',
        schema: tenant.id === tenantA.id ? schemaA : schemaB,
        connectionName,
      }),
    }),
    getDb: async () => db as unknown as VectorDb,
    activeScopeTenantId: () => tenant.id,
    dimension: DIM,
  }
  return new VectorStoreService(deps)
}

const chunk = (content: string, hash: string) => ({
  content,
  contentHash: hash,
  metadata: {},
  model: 'm',
  actor: null,
  embedding: [1, 0, 0, 0],
})

function rejectedIds() {
  return snapshotAiGuardCounters()
    .rejected.filter((r) => r.value > 0)
    .map((r) => r.id)
}

async function settle() {
  return new Promise<void>((resolve) => setImmediate(resolve))
}

test.group('fault: a connection routed at another tenant embeddings', (group) => {
  group.setup(async () => {
    const primary = getConfig().centralConnectionName
    const client = db.connection(primary)
    try {
      await ensureVectorExtension(client)
    } catch {
      ready = false
      return async () => {}
    }
    ready = true

    const template = db.manager.get(primary)?.config
    db.manager.add(connA, { ...template, searchPath: tenantSearchPath(schemaA) } as never)
    db.manager.add(connB, { ...template, searchPath: tenantSearchPath(schemaB) } as never)
    for (const [schema, conn, tenantId] of [
      [schemaA, connA, tenantA.id],
      [schemaB, connB, tenantB.id],
    ] as const) {
      await client.rawQuery(`CREATE SCHEMA IF NOT EXISTS "${schema}"`)
      await createEmbeddingsTable(db.connection(conn), { schema, dimension: DIM, tenantId })
    }

    // Tenant B has content. Tenant A has none, so a leak would be unmistakable.
    await storeFor(tenantB, connB).insert(tenantB, 'kb', [chunk('secret-of-B', 'h-b')])

    return async () => {
      const cleanup = db.connection(primary)
      await cleanup.rawQuery(`DROP SCHEMA IF EXISTS "${schemaA}" CASCADE`).catch(() => {})
      await cleanup.rawQuery(`DROP SCHEMA IF EXISTS "${schemaB}" CASCADE`).catch(() => {})
      for (const conn of [connA, connB]) {
        if (db.manager.has(conn)) await db.manager.release(conn)
      }
    }
  })

  group.each.setup(() => {
    __resetAiGuardCounters()
    __resetAiGuardRateLimit()
    __setAiGuardDispatcherForTests(async () => {})
    return () => __setAiGuardDispatcherForTests(undefined)
  })

  test("a misrouted read returns nothing instead of the other tenant's rows", async ({
    assert,
  }) => {
    // THE FAULT: tenant A's connection now resolves tenant B's schema. This is a
    // pooled connection that leaked, expressed as the one thing that actually
    // changes when it does.
    const hits = await storeFor(tenantA, connB).search(
      tenantA,
      { model: 'm', vector: [1, 0, 0, 0] },
      { limit: resolveRetrievalLimit(10, undefined) }
    )

    assert.deepEqual(hits, [], "tenant A read tenant B's embeddings")
    await settle()
    assert.include(
      rejectedIds(),
      'guard.ai_scope_mismatch',
      'the read failed safe but silently, so nobody would ever find the misroute'
    )
  }).skip(() => !ready, 'pgvector not available (local postgres:16-alpine); runs in CI')

  test('a misrouted write is refused by the database, not by the application', async ({
    assert,
  }) => {
    const store = storeFor(tenantA, connB)
    await assert.rejects(async () => {
      try {
        await store.insert(tenantA, 'kb', [chunk('written-by-A', 'h-a')])
      } catch (error) {
        assert.instanceOf(error, AIException)
        assert.equal((error as AIException).aiCode, 'tenant_scope_mismatch')
        throw error
      }
    })

    // Nothing landed in tenant B's table: the CHECK aborted the statement.
    const rows = await db
      .connection(connB)
      .rawQuery(`SELECT count(*)::int AS n FROM "${schemaB}".ai_embeddings`)
    assert.equal(Number((rows.rows ?? rows)[0].n), 1, "tenant A's row landed in tenant B's table")
    await settle()
    assert.include(rejectedIds(), 'guard.ai_scope_mismatch')
  }).skip(() => !ready, 'pgvector not available (local postgres:16-alpine); runs in CI')

  test('a misrouted erasure deletes nothing of the tenant it landed on', async ({ assert }) => {
    // The worst shape of this bug: a GDPR purge for one tenant destroying
    // another's corpus. The binding is in the DELETE predicate, so it cannot.
    const removed = await storeFor(tenantA, connB).purgeTenant(tenantA)
    assert.equal(removed, 0)

    const rows = await db
      .connection(connB)
      .rawQuery(`SELECT count(*)::int AS n FROM "${schemaB}".ai_embeddings`)
    assert.equal(Number((rows.rows ?? rows)[0].n), 1, "tenant B's corpus survived")
  }).skip(() => !ready, 'pgvector not available (local postgres:16-alpine); runs in CI')

  test('the correctly-routed tenant is entirely unaffected by all of the above', async ({
    assert,
  }) => {
    const hits = await storeFor(tenantB, connB).search(
      tenantB,
      { model: 'm', vector: [1, 0, 0, 0] },
      { limit: resolveRetrievalLimit(10, undefined) }
    )
    assert.deepEqual(
      hits.map((h) => h.content),
      ['secret-of-B']
    )
    await settle()
    assert.notInclude(rejectedIds(), 'guard.ai_scope_mismatch')
  }).skip(() => !ready, 'pgvector not available (local postgres:16-alpine); runs in CI')
})
