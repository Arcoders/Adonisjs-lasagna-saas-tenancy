import { AI_EMBEDDINGS_TABLE } from '../../src/config/constants.js'
import {
  embeddingBindingStatements,
  embeddingTenantBinding,
} from '../../src/retrieval/embedding_binding.js'

/**
 * The `ai_embeddings` table as the shipped per-tenant migrations build it, for
 * the integration specs that stand a tenant up without running the migrator.
 *
 * It lived inline in four spec files, byte-identical in each, which is four
 * chances for the tier to drift off the real shape and still pass. It now lives
 * here once and an architectural spec pins it against the migrations, so a column
 * added there and forgotten here is a red build.
 *
 * A zero-import leaf on purpose (constants and the pure binding module, nothing
 * else): the architectural spec that pins it runs in the bare unit harness, where
 * importing core's eager `/services` barrel would pull Redis in and fail.
 */
export function embeddingsTableDdl(opts: {
  schema: string
  dimension: number
  tenantId: string
}): string[] {
  const qualified = `"${opts.schema}".${AI_EMBEDDINGS_TABLE}`
  return [
    `CREATE TABLE IF NOT EXISTS ${qualified} (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      content text NOT NULL,
      content_hash char(64) NOT NULL,
      metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
      model text NOT NULL,
      dim integer NOT NULL,
      source text NOT NULL,
      actor text,
      embedding vector(${opts.dimension}) NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (source, content_hash)
    )`,
    // The binding half comes from the same builder the migration uses, so the
    // constraint the specs run against is the constraint production gets. The
    // statements name the table unqualified (they execute on the tenant's own
    // connection in production), so qualify them for a spec that creates several
    // tenants over one connection.
    ...embeddingBindingStatements(embeddingTenantBinding(opts.tenantId)).map((statement) =>
      statement.replace(`ALTER TABLE ${AI_EMBEDDINGS_TABLE}`, `ALTER TABLE ${qualified}`)
    ),
  ]
}
