import { BaseSchema } from '@adonisjs/lucid/schema'
import {
  embeddingBindingRollbackStatements,
  embeddingBindingStatements,
  embeddingTenantBinding,
  recoverTenantIdFromPlacement,
} from '../src/services/embedding_binding.js'

/**
 * Bind every embedding row to the tenant that owns it, and let Postgres enforce
 * it (invariant I1, defense in depth).
 *
 * What this defends is narrow and worth naming precisely: a MISROUTED
 * CONNECTION. A `search_path` set wrong, a pooled connection reused across
 * tenants, a driver config typo. Everything already guarding the vector store
 * lives in the application layer, which is the same layer such a bug lives in:
 * the satellite ContextSeal compares the request tenant to the active scope and
 * sees two tenant As, and `tableLocation(tenant)` reports where tenant A's table
 * SHOULD be, not where the connection actually went. So the last check moves into
 * the database, where a wrong answer is not available.
 *
 * It does NOT defend a compromised tenant credential: an attacker already inside
 * this placement can compute the binding from the tenant id, exactly as the
 * application does. And it does nothing about vector inversion, which remains an
 * accepted limit of storing embeddings at all.
 *
 * COST, stated so nobody schedules a maintenance window they do not need. Adding
 * a `NOT NULL` column with a constant default is metadata-only on PG 11+, and the
 * CHECK is added `NOT VALID` (a catalog write) and validated afterwards under
 * SHARE UPDATE EXCLUSIVE, concurrent with reads and writes. No table rewrite. A
 * `tenant_id text` column backfilled per row would have rewritten every row, and
 * would have put the comparison back in the layer the bug lives in.
 *
 * Transactions are disabled deliberately. Inside one transaction the ACCESS
 * EXCLUSIVE lock taken by `ADD CONSTRAINT` would be held until commit, so the
 * validation scan would run under it and the `NOT VALID` split would buy nothing.
 * Every statement is written to be re-runnable, so a run interrupted partway
 * (a lock timeout during validation, say) is repaired by running it again.
 */
export default class extends BaseSchema {
  static disableTransactions = true

  async up() {
    const binding = embeddingTenantBinding(await this.resolveTenantId())
    for (const statement of embeddingBindingStatements(binding)) {
      // safe-sql: every statement comes from `embeddingBindingStatements`, which interpolates only fixed module constants and a shape-asserted 64-char hex digest.
      this.schema.raw(statement)
    }
  }

  async down() {
    for (const statement of embeddingBindingRollbackStatements()) {
      // safe-sql: fixed module constants only (the column and constraint names); no user input.
      this.schema.raw(statement)
    }
  }

  /**
   * Which tenant is this migration running for?
   *
   * Lucid hands a migration a query client, never a tenant, and the tenant object
   * stays up in the command that drove the run. Rather than smuggle one in
   * through ambient state (which would break `--dry-run` and the healer, neither
   * of which runs the migrate hooks) or parse core's throwaway `__migpaths_*`
   * connection name, ask Postgres which placement this statement is in and ask
   * the active driver what it would have named that placement. A candidate is
   * accepted only when the two agree, so a near miss is a loud failure rather
   * than a constraint pinned to a literal the application will never compute.
   *
   * Imported lazily for the same reason the create migration imports `getConfig`
   * lazily: this module has to load without a booted app, and only ever executes
   * inside one.
   */
  private async resolveTenantId(): Promise<string> {
    const { getActiveDriver } = await import('@adonisjs-lasagna/saas-tenancy/services')
    const driver = (await getActiveDriver()) as {
      name: string
      schemaName?: (tenant: string) => string
      databaseName?: (tenant: string) => string
    }
    const namer = driver.databaseName ?? driver.schemaName
    if (typeof namer !== 'function') {
      throw new Error(
        `the active isolation driver "${driver.name}" does not expose schemaName()/databaseName(), ` +
          'so the AI embeddings table cannot be bound to a tenant. A driver that places tenants ' +
          'must be able to name a placement for a tenant id.'
      )
    }

    const result = await this.db.rawQuery(
      'SELECT current_database() AS database, current_schema() AS schema'
    )
    const row = (Array.isArray(result) ? result[0] : result?.rows?.[0]) as
      | { database?: unknown; schema?: unknown }
      | undefined

    const tenantId = recoverTenantIdFromPlacement(
      { database: String(row?.database ?? ''), schema: String(row?.schema ?? '') },
      { driverName: driver.name, nameFor: (id) => namer.call(driver, id) }
    )
    if (tenantId === null) {
      throw new Error(
        `could not tell which tenant owns the ai_embeddings table in database "${String(row?.database)}" ` +
          `schema "${String(row?.schema)}" under the "${driver.name}" driver. The AI embeddings ` +
          'binding needs the placement to be the one that driver names for a tenant id; run this ' +
          'migration through `node ace tenant:migrate`, not against a database by hand.'
      )
    }
    return tenantId
  }
}
