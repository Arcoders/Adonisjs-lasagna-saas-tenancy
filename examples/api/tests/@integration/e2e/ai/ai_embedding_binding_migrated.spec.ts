import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { PGVECTOR_EXTENSION_SCHEMA } from '@adonisjs-lasagna/saas-tenancy/services'
import Tenant from '#app/models/backoffice/tenant'
import { createInstalledTenant, dropAllTenants } from '../_helpers.js'

/**
 * End-to-end proof for the embedding tenant binding, driven through the real
 * `tenant:migrate`.
 *
 * The unit and integration tiers run the binding statements themselves. What they
 * cannot cover is the part with the most moving pieces: a per-tenant migration
 * gets a query client and no tenant, so the migration works out which tenant it
 * is running for by asking Postgres which placement it is in and asking the
 * active isolation driver what it would have named that placement. That only
 * happens for real inside `tenant:migrate`, with a real driver, a real throwaway
 * migration connection and a real tenant, which is exactly this suite.
 *
 * Self-skips unless Postgres has pgvector; runs in CI on pgvector/pgvector:pg16.
 */
let ready = false

async function pgvectorReady(): Promise<boolean> {
  try {
    const r = await db
      .connection('public')
      .rawQuery(`SELECT 1 FROM pg_extension WHERE extname = 'vector'`)
    return (r.rows ?? []).length > 0
  } catch {
    return false
  }
}

const H = (id: string, user: string) => ({ 'x-tenant-id': id, 'x-ai-user': user })

test.group('AI e2e — embeddings are bound to their tenant after tenant:migrate', (group) => {
  group.setup(async () => {
    ready = await pgvectorReady()
    await dropAllTenants()
    return async () => {
      await dropAllTenants()
    }
  })

  test('tenant:migrate binds the table to that tenant, and retrieval still works', async ({
    client,
    assert,
  }) => {
    const a = await createInstalledTenant(client)
    const b = await createInstalledTenant(client)
    const schemaA = (await Tenant.findOrFail(a.id)).schemaName
    const schemaB = (await Tenant.findOrFail(b.id)).schemaName
    const central = db.connection('public')

    // 1. The constraint exists, is VALIDATED, and pins a value distinct per
    //    tenant. The migration recovered each tenant id from its own placement.
    const definitions: Record<string, { def: string; validated: boolean }> = {}
    for (const [id, schema] of [
      [a.id, schemaA],
      [b.id, schemaB],
    ] as const) {
      const r = await central.rawQuery(
        `SELECT pg_get_constraintdef(c.oid) AS def, c.convalidated AS validated
         FROM pg_constraint c
         JOIN pg_class t ON t.oid = c.conrelid
         JOIN pg_namespace n ON n.oid = t.relnamespace
         WHERE c.conname = 'ai_embeddings_tenant_binding' AND t.relname = 'ai_embeddings'
           AND n.nspname = ?`,
        [schema]
      )
      const row = (r.rows ?? [])[0]
      assert.exists(
        row,
        `tenant ${id} has no ai_embeddings_tenant_binding constraint after tenant:migrate`
      )
      assert.isTrue(row.validated, `tenant ${id} binding CHECK was left NOT VALID`)
      definitions[id] = { def: String(row.def), validated: row.validated }
    }
    assert.notEqual(
      definitions[a.id]!.def,
      definitions[b.id]!.def,
      'both tenants were bound to the same value, so the binding distinguishes nothing'
    )

    // 2. The happy path is untouched: embed and retrieve still work end to end.
    const embed = await client
      .post('/ai/embed')
      .headers(H(a.id, 'user-a'))
      .json({ source: 'kb', input: ['the refund window is 30 days'] })
    assert.equal(
      embed.status(),
      200,
      `POST /ai/embed should succeed; got ${embed.status()}: ${JSON.stringify(embed.body())}`
    )
    assert.equal(embed.body().inserted, 1)

    const retrieve = await client
      .post('/ai/retrieve')
      .headers(H(a.id, 'user-a'))
      .json({ query: 'refund window', limit: 10 })
    retrieve.assertStatus(200)
    const contents = (retrieve.body().matches as { content: string }[]).map((m) => m.content)
    assert.isTrue(
      contents.some((c) => c.includes('refund window')),
      'the binding predicate filtered out the tenant own rows'
    )

    // 3. The row that landed carries tenant A's binding, and tenant B's table
    //    physically refuses it. This is the misroute, expressed at the database.
    const written = await central.rawQuery(
      `SELECT tenant_binding FROM "${schemaA}".ai_embeddings LIMIT 1`
    )
    const bindingOfA = String((written.rows ?? [])[0].tenant_binding).trim()
    assert.match(bindingOfA, /^[0-9a-f]{64}$/)

    let refusal: { code?: string; constraint?: string } | null = null
    try {
      await central.rawQuery(
        `INSERT INTO "${schemaB}".ai_embeddings
           (content, content_hash, model, dim, source, embedding, tenant_binding)
         VALUES ('leaked', ?, 'm', 8, 'kb', '[0,0,0,0,0,0,0,0]'::${PGVECTOR_EXTENSION_SCHEMA}.vector, ?)`,
        ['a'.repeat(64), bindingOfA]
      )
    } catch (error) {
      // Lucid re-throws with the SQL as the message, so assert on the driver
      // fields: SQLSTATE 23514 raised by our constraint, not some other failure
      // that happens to make the statement fail.
      refusal = error as { code?: string; constraint?: string }
    }
    assert.exists(refusal, "tenant A's row was accepted into tenant B's table")
    assert.equal(refusal!.code, '23514')
    assert.equal(refusal!.constraint, 'ai_embeddings_tenant_binding')
  }).skip(() => !ready, 'pgvector not available; runs in CI on pgvector/pgvector:pg16')
})
