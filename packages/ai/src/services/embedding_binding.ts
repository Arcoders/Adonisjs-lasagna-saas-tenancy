import { createHash } from 'node:crypto'
import {
  AI_EMBEDDINGS_TABLE,
  AI_EMBEDDING_BINDING_COLUMN,
  AI_EMBEDDING_BINDING_CONSTRAINT,
  AI_EMBEDDING_BINDING_DOMAIN,
} from '../config/constants.js'

/**
 * The tenant binding stored on every embedding row: a hex SHA-256 over a frozen
 * domain label and the tenant id.
 *
 * The value is deliberately NOT keyed to `APP_KEY`. An HMAC would buy no secrecy
 * here (the tenant id is already the schema name, so anyone who can read the
 * table can read the id), and it would couple every tenant's CHECK-constraint
 * literal to key rotation: rotating would leave every deployed constraint
 * pinning a value the application no longer computes, and healing that means a
 * fleet-wide re-migration. A plain digest under a frozen label has the same
 * structural force at zero operational coupling.
 *
 * The label is frozen. Changing it changes every tenant's constraint literal at
 * once, which is a migration, not an edit.
 */
export function embeddingTenantBinding(tenantId: string): string {
  return createHash('sha256')
    .update(`${AI_EMBEDDING_BINDING_DOMAIN}\n${tenantId}`, 'utf8')
    .digest('hex')
}

/** Whether a value has the exact shape this module produces (64 lowercase hex chars). */
export function isEmbeddingBinding(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{64}$/.test(value)
}

/**
 * The statements that bind an existing `ai_embeddings` table to one tenant.
 * Shared by the per-tenant migration and by the integration helpers that stand
 * the table up outside the migrator, so the two can never describe different
 * shapes (an architectural spec pins them together).
 *
 * The order matters and each step is cheap on purpose:
 *
 *   1. `ADD COLUMN ... NOT NULL DEFAULT <binding>` is metadata-only on PG 11+
 *      (the value lands in `pg_attribute.attmissingval`, existing rows are never
 *      rewritten), so it holds ACCESS EXCLUSIVE for microseconds rather than for
 *      a table rewrite.
 *   2. `DROP DEFAULT` immediately after. A default means an INSERT that omits the
 *      column gets the binding of whatever table it landed in, which is the local
 *      table asserting its own identity and proves nothing. Every writer must
 *      state which tenant it believes it is writing for. Dropping a default does
 *      not rewrite the table and does not disturb the missing-value already
 *      recorded for the backfilled rows.
 *   3. `ADD CONSTRAINT ... NOT VALID` takes ACCESS EXCLUSIVE for microseconds
 *      (no scan), and `VALIDATE CONSTRAINT` then scans under SHARE UPDATE
 *      EXCLUSIVE, concurrent with reads and writes. That split is only real when
 *      the statements commit separately, which is why the migration disables its
 *      transaction.
 *
 * Every statement is re-runnable, so a migration that fails partway (the
 * validation scan hitting a lock timeout, say) can simply be run again.
 */
export function embeddingBindingStatements(binding: string): readonly string[] {
  // A precondition on a value this module produces itself, not a policy decision
  // about untrusted input: the binding is interpolated into a CHECK literal (which
  // cannot be a bind parameter), so the shape assertion is what keeps that
  // interpolation safe.
  if (!isEmbeddingBinding(binding)) {
    throw new Error(`embedding-binding DDL: "${binding}" is not a 64-char hex binding`)
  }
  const table = AI_EMBEDDINGS_TABLE
  const column = AI_EMBEDDING_BINDING_COLUMN
  const constraint = AI_EMBEDDING_BINDING_CONSTRAINT
  // safe-sql: `table`, `column` and `constraint` are fixed module constants, and `binding` is a 64-char hex digest asserted above; a CHECK literal and a column default cannot be bind parameters.
  return [
    `ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS ${column} char(64) NOT NULL DEFAULT '${binding}'`,
    `ALTER TABLE ${table} ALTER COLUMN ${column} DROP DEFAULT`,
    `ALTER TABLE ${table} DROP CONSTRAINT IF EXISTS ${constraint}`,
    `ALTER TABLE ${table} ADD CONSTRAINT ${constraint} CHECK (${column} = '${binding}') NOT VALID`,
    `ALTER TABLE ${table} VALIDATE CONSTRAINT ${constraint}`,
  ]
}

/** The statements that undo {@link embeddingBindingStatements}. */
export function embeddingBindingRollbackStatements(): readonly string[] {
  const table = AI_EMBEDDINGS_TABLE
  // safe-sql: `table`, the column and the constraint are fixed module constants; no user input.
  return [
    `ALTER TABLE ${table} DROP CONSTRAINT IF EXISTS ${AI_EMBEDDING_BINDING_CONSTRAINT}`,
    `ALTER TABLE ${table} DROP COLUMN IF EXISTS ${AI_EMBEDDING_BINDING_COLUMN}`,
  ]
}

/** What Postgres reports about the placement a statement is currently running in. */
export interface PlacementNames {
  /** `current_database()`. The tenant's own database under `database-pg`. */
  readonly database: string
  /** `current_schema()`. The tenant's own schema under `schema-pg`. */
  readonly schema: string
}

/**
 * How the active driver names a placement for a tenant id: `schemaName` on
 * `schema-pg`, `databaseName` on `database-pg`. Both are pure functions of the id
 * plus configuration, which is what makes the inversion below exact rather than a
 * guess at a prefix.
 */
export type PlacementNamer = (tenantId: string) => string

/**
 * Recover the tenant id of the placement a per-tenant migration is running in.
 *
 * A per-tenant migration is handed a query client, never a tenant: Lucid's
 * migrator resolves files from a connection, and the tenant object stays in the
 * command that drove it. The binding literal has to come from somewhere, and the
 * two obvious ways to smuggle a tenant in are both worse than this. An
 * `AsyncLocalStorage` seeded from a `before:migrate` hook would break every path
 * that migrates without running hooks (`--dry-run` skips them, and so does the
 * healer), turning a defense-in-depth column into a broken operational command.
 * Parsing the throwaway `__migpaths_*` connection name would pin this package to
 * an internal of core's migration runner.
 *
 * So: ask Postgres which placement this statement is in, then ask the driver what
 * it would have named that placement for a candidate id, and accept the candidate
 * only when the two agree. The probe recovers the driver's prefix exactly (custom
 * `databasePrefix` included) instead of assuming `tenantSchemaPrefix`, and the
 * round trip means a near-miss is a loud refusal rather than a constraint pinned
 * to a wrong literal.
 *
 * Pure and total: the caller supplies the two names and the namer, so this is
 * unit-testable without a database or a booted app. Returns `null` when no
 * candidate round-trips, and the caller fails the migration with a message the
 * operator can act on.
 */
export function recoverTenantIdFromPlacement(
  names: PlacementNames,
  opts: { readonly driverName: string; readonly nameFor: PlacementNamer }
): string | null {
  const probeId = 'lasagnaprobe'
  let prefix: string
  try {
    const probed = opts.nameFor(probeId)
    if (!probed.endsWith(probeId)) return null
    prefix = probed.slice(0, probed.length - probeId.length)
  } catch {
    return null
  }

  // `database-pg` puts the tenant in its own database and leaves the schema at
  // `public`; every other supported driver puts it in its own schema. Try the
  // likely one first, but try both: the round trip is what decides, so the order
  // only affects which of two equally valid answers wins on a pathological
  // deployment that names a database and a schema the same way.
  const candidates =
    opts.driverName === 'database-pg'
      ? [names.database, names.schema]
      : [names.schema, names.database]

  for (const placement of candidates) {
    if (typeof placement !== 'string' || !placement.startsWith(prefix)) continue
    const tenantId = placement.slice(prefix.length)
    if (tenantId.length === 0) continue
    try {
      if (opts.nameFor(tenantId) === placement) return tenantId
    } catch {
      // The namer asserts the id is a safe identifier, so a placement that is not
      // a tenant's (the central database, `public`) throws here. Not a candidate.
    }
  }
  return null
}
