import { test } from '@japa/runner'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  AI_EMBEDDINGS_TABLE,
  AI_EMBEDDING_BINDING_COLUMN,
  AI_EMBEDDING_BINDING_CONSTRAINT,
} from '../../../src/config/constants.js'
import { embeddingBindingStatements } from '../../../src/retrieval/embedding_binding.js'
import { embeddingsTableDdl } from '../../helpers/embeddings_ddl.js'

/**
 * The integration tier stands `ai_embeddings` up itself rather than running the
 * migrator, because a spec needs several tenants on one database and a migrator
 * run needs a whole tenancy. That is fine right up until the table the specs
 * build stops being the table production gets, at which point the tier keeps
 * passing while testing a shape nobody deploys.
 *
 * So the helper is pinned to the migrations here, the same way core's
 * `behavior_bootstrap_ddl_drift` pins its backoffice mirror: the create half must
 * declare exactly the columns the create migration declares, and the binding half
 * must be the migration's own statements rather than a copy of them.
 */

const CREATE_MIGRATION = fileURLToPath(
  new URL('../../../tenant_migrations/1751414400000_create_ai_embeddings_table.ts', import.meta.url)
)
const BIND_MIGRATION = fileURLToPath(
  new URL(
    '../../../tenant_migrations/1785196800000_bind_ai_embeddings_to_tenant.ts',
    import.meta.url
  )
)

/**
 * Column names out of a `CREATE TABLE` body: a name at the start of a line
 * followed by one of the types this table uses. Reads the migration's template
 * literal and the helper's generated SQL identically, which is the point.
 */
function createTableColumns(sql: string): string[] {
  const start = sql.indexOf('CREATE TABLE')
  if (start === -1) return []
  const body = sql.slice(start)
  const column = /^\s*([a-z_]+)\s+(uuid|text|char\(|jsonb|integer|vector\(|timestamptz)/gm
  return [...body.matchAll(column)].map((m) => m[1]!)
}

test.group('AI integration DDL stays in sync with the per-tenant migrations', () => {
  test('the helper declares exactly the columns the create migration declares', ({ assert }) => {
    const migration = createTableColumns(readFileSync(CREATE_MIGRATION, 'utf8'))
    const helper = createTableColumns(
      embeddingsTableDdl({ schema: 's', dimension: 4, tenantId: 't' })[0]!
    )

    // A parse that silently returned nothing would make the comparison below
    // vacuous, which is the failure mode this kind of guard usually dies of.
    assert.includeMembers(
      migration,
      ['id', 'content', 'content_hash', 'metadata', 'model', 'dim', 'source', 'actor', 'embedding'],
      'the create-migration parse looks wrong: check the column regex'
    )
    assert.deepEqual(helper, migration)
  })

  test('the binding half is the migration statements, not a copy of them', ({ assert }) => {
    const statements = embeddingsTableDdl({ schema: 's', dimension: 4, tenantId: 't' }).slice(1)
    const expected = embeddingBindingStatements(
      statements.join('\n').match(/[0-9a-f]{64}/)![0]!
    ).map((s) =>
      s.replace(`ALTER TABLE ${AI_EMBEDDINGS_TABLE}`, `ALTER TABLE "s".${AI_EMBEDDINGS_TABLE}`)
    )

    assert.deepEqual(statements, expected)
    assert.isTrue(
      statements.some((s) => s.includes(AI_EMBEDDING_BINDING_COLUMN)),
      'the helper must add the binding column'
    )
    assert.isTrue(
      statements.some((s) => s.includes(AI_EMBEDDING_BINDING_CONSTRAINT)),
      'the helper must add the binding CHECK constraint'
    )
  })

  test('the binding migration builds its DDL from the shared builder', ({ assert }) => {
    // If the migration ever inlines its own ALTER statements, the helper above
    // would still pass while the two drift apart, so the source is asserted too.
    const source = readFileSync(BIND_MIGRATION, 'utf8')
    assert.include(source, 'embeddingBindingStatements(')
    assert.include(source, 'embeddingBindingRollbackStatements(')
    assert.notMatch(
      source.replace(/^\s*\*.*$/gm, ''),
      /`ALTER TABLE/,
      'the binding migration must not hand-write ALTER statements'
    )
  })
})
