import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { randomUUID } from 'node:crypto'
import { getConfig } from '@adonisjs-lasagna/saas-tenancy'
import {
  AI_EMBEDDINGS_TABLE,
  AI_EMBEDDING_BINDING_COLUMN,
  AI_EMBEDDING_BINDING_CONSTRAINT,
} from '../../../../src/constants.js'
import {
  embeddingBindingStatements,
  embeddingTenantBinding,
} from '../../../../src/services/embedding_binding.js'
import { ensureVectorExtension, tenantSearchPath } from '../../../helpers/pgvector.js'

/**
 * The binding migration against real Postgres, on a table that already holds
 * rows. Two claims are made in the docs and both are the kind that is easy to
 * assert loosely and be wrong about:
 *
 *   1. It is METADATA-ONLY. `ADD COLUMN NOT NULL DEFAULT <constant>` does not
 *      rewrite the table on PG 11+, so an operator does not need a maintenance
 *      window and a large corpus does not need a migration plan. `relfilenode` is
 *      how Postgres itself answers that: a rewrite gives the table a new one.
 *   2. Existing rows keep the backfilled value even after the default is DROPPED,
 *      because the value lives in `pg_attribute.attmissingval` rather than in the
 *      default. That is the step that stops a row from asserting its own tenancy,
 *      and it would be an ugly way to lose data if the assumption were wrong.
 *
 * Self-skips when the local Postgres image lacks pgvector; runs in CI.
 */

const DIM = 4
const suffix = randomUUID().replace(/-/g, '').slice(0, 12)
const schema = `ai_bindmig_${suffix}`
const conn = `ai_bindmig_conn_${suffix}`
const tenantId = randomUUID()

let ready = false

function rows(res: any): any[] {
  return res?.rows ?? res ?? []
}

test.group('embedding binding migration on a populated table (real Postgres)', (group) => {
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
    db.manager.add(conn, { ...template, searchPath: tenantSearchPath(schema) } as never)
    await client.rawQuery(`CREATE SCHEMA IF NOT EXISTS "${schema}"`)

    // The table as it existed BEFORE this wave: no binding column at all.
    await db.connection(conn).rawQuery(`CREATE TABLE "${schema}".${AI_EMBEDDINGS_TABLE} (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      content text NOT NULL,
      content_hash char(64) NOT NULL,
      metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
      model text NOT NULL,
      dim integer NOT NULL,
      source text NOT NULL,
      actor text,
      embedding vector(${DIM}) NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (source, content_hash)
    )`)
    for (let i = 0; i < 25; i++) {
      await db.connection(conn).rawQuery(
        `INSERT INTO "${schema}".${AI_EMBEDDINGS_TABLE} (content, content_hash, model, dim, source, embedding)
           VALUES (?, ?, 'm', ?, 'kb', '[1,0,0,0]'::vector)`,
        [`row ${i}`, String(i).padStart(64, '0'), DIM]
      )
    }

    return async () => {
      const cleanup = db.connection(primary)
      await cleanup.rawQuery(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`).catch(() => {})
      if (db.manager.has(conn)) await db.manager.release(conn)
    }
  })

  test('binds a populated table without rewriting it, and the rows keep the value', async ({
    assert,
  }) => {
    const client = db.connection(conn)
    const relfilenode = async () =>
      String(
        rows(
          await client.rawQuery(
            `SELECT c.relfilenode FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
             WHERE c.relname = ? AND n.nspname = ?`,
            [AI_EMBEDDINGS_TABLE, schema]
          )
        )[0].relfilenode
      )

    const before = await relfilenode()
    const binding = embeddingTenantBinding(tenantId)
    for (const statement of embeddingBindingStatements(binding)) {
      await client.rawQuery(
        statement.replace(
          `ALTER TABLE ${AI_EMBEDDINGS_TABLE}`,
          `ALTER TABLE "${schema}".${AI_EMBEDDINGS_TABLE}`
        )
      )
    }

    assert.equal(
      await relfilenode(),
      before,
      'the table was REWRITTEN: this migration is not metadata-only after all, and the docs ' +
        'telling operators they need no maintenance window are wrong'
    )

    // Every pre-existing row carries the binding, even though the default that
    // supplied it has since been dropped.
    const backfilled = rows(
      await client.rawQuery(
        `SELECT count(*)::int AS n FROM "${schema}".${AI_EMBEDDINGS_TABLE} WHERE ${AI_EMBEDDING_BINDING_COLUMN} = ?`,
        [binding]
      )
    )[0].n
    assert.equal(Number(backfilled), 25)

    const columnDefault = rows(
      await client.rawQuery(
        `SELECT column_default FROM information_schema.columns
         WHERE table_schema = ? AND table_name = ? AND column_name = ?`,
        [schema, AI_EMBEDDINGS_TABLE, AI_EMBEDDING_BINDING_COLUMN]
      )
    )[0].column_default
    assert.isNull(
      columnDefault,
      'a surviving default would let a write that omits the column inherit the identity of ' +
        'whatever table it landed in'
    )

    const constraint = rows(
      await client.rawQuery(
        `SELECT c.convalidated FROM pg_constraint c
         JOIN pg_class t ON t.oid = c.conrelid
         JOIN pg_namespace n ON n.oid = t.relnamespace
         WHERE c.conname = ? AND t.relname = ? AND n.nspname = ?`,
        [AI_EMBEDDING_BINDING_CONSTRAINT, AI_EMBEDDINGS_TABLE, schema]
      )
    )[0]
    assert.isTrue(constraint.convalidated, 'the CHECK must end up VALIDATED, not left NOT VALID')
  }).skip(() => !ready, 'pgvector not available (local postgres:16-alpine); runs in CI')

  test('a row claiming another tenant is refused by the constraint', async ({ assert }) => {
    await assert.rejects(
      () =>
        db.connection(conn).rawQuery(
          `INSERT INTO "${schema}".${AI_EMBEDDINGS_TABLE}
             (content, content_hash, model, dim, source, embedding, ${AI_EMBEDDING_BINDING_COLUMN})
             VALUES ('x', ?, 'm', ?, 'kb', '[1,0,0,0]'::vector, ?)`,
          ['f'.repeat(64), DIM, embeddingTenantBinding('somebody-else')]
        ),
      new RegExp(AI_EMBEDDING_BINDING_CONSTRAINT)
    )
  }).skip(() => !ready, 'pgvector not available (local postgres:16-alpine); runs in CI')

  test('re-running the migration statements is a no-op, so an interrupted run is repairable', async ({
    assert,
  }) => {
    const client = db.connection(conn)
    const binding = embeddingTenantBinding(tenantId)
    for (const statement of embeddingBindingStatements(binding)) {
      await client.rawQuery(
        statement.replace(
          `ALTER TABLE ${AI_EMBEDDINGS_TABLE}`,
          `ALTER TABLE "${schema}".${AI_EMBEDDINGS_TABLE}`
        )
      )
    }
    const n = rows(
      await client.rawQuery(
        `SELECT count(*)::int AS n FROM "${schema}".${AI_EMBEDDINGS_TABLE} WHERE ${AI_EMBEDDING_BINDING_COLUMN} = ?`,
        [binding]
      )
    )[0].n
    assert.equal(Number(n), 25)
  }).skip(() => !ready, 'pgvector not available (local postgres:16-alpine); runs in CI')
})
