import {
  CHAIN_CONSTRAINT_COLUMNS,
  chainConstraintVerdict,
  refuseChainConstraintShape,
  type ChainConstraintRow,
} from '../chain_constraint.js'
import { WORM_LEDGER_TABLE } from '../worm_ledger_writer.js'
import IsolationConfigException from '../../exceptions/unpublished/isolation_config_exception.js'

/**
 * WRM-09's boot check, read from the catalog, with the one posture decision it has to take.
 *
 * WHY THE READ AND THE JUDGEMENT ARE SEPARATE MODULES. `chain_constraint.ts` is a pure function over
 * rows, so a spec hands it every shape with no database, and this module is the only thing that needs
 * one. That split is the reason the three verdicts have witnesses at all: a check that could only be
 * exercised against a real PostgreSQL would have had none in this tree, because sol has no
 * integration tier, which is the honesty bound's own entry about WRM-05's and WRM-09's mutant pairs.
 *
 * A READ THAT FAILS WARNS AND DOES NOT REFUSE, AND THAT IS THE DECISION. The three verdicts refuse a
 * boot, and "I could not ask the catalog" is none of them. Refusing on it would turn an unreachable
 * database into a refusal that names a constraint, which tells an operator the wrong thing and
 * refuses a host whose table may be perfectly correct; passing silently would be the R6 shape, "I do
 * not know" folded into "it is fine". So the failure is reported with the reason the driver gave and
 * the boot continues, which is the posture the derived connection ceiling took for the same reason
 * and which `06-isolation.md` records being corrected on 2026-11-05: a read that fails leaves the
 * process with no bound for ever unless somebody looks again. The same correction is OWED here and is
 * declared rather than built, because the path that proves the database is back is a tenant
 * connection and this check has no claim on one.
 *
 * AND A LEDGER TABLE THAT DOES NOT EXIST IS NOT A VIOLATION. A host that has not run the migration
 * has no chain to protect, and `migration_drift_check` owns telling it so. Refusing here would make
 * sol unbootable on a fresh install before its own migrations ran, which is the order every host
 * does it in.
 */

/** The minimal query surface this read needs, so the check is drivable from a spec with no app. */
export interface ChainCatalogReader {
  rawQuery(sql: string, bindings?: readonly unknown[]): Promise<unknown>
}

/** What the read did, so the caller can report rather than guess. */
export type ChainConstraintReadOutcome =
  | { readonly kind: 'checked' }
  | { readonly kind: 'no-table' }
  | { readonly kind: 'unreadable'; readonly why: string }

function rowsOf(res: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(res)) return res as Array<Record<string, unknown>>
  const rows = (res as { rows?: unknown } | null)?.rows
  return Array.isArray(rows) ? (rows as Array<Record<string, unknown>>) : []
}

/**
 * Every constraint on the ledger table, by name, type and column names in `conkey` order.
 *
 * `conkey` IS AN ARRAY OF ATTRIBUTE NUMBERS AND NOT COLUMN NAMES, so the join to `pg_attribute` is
 * what makes the verdict readable, and `WITH ORDINALITY` is what keeps the order `conkey` declared
 * rather than whatever the join returns. The order is not what the verdict compares, which
 * `chainConstraintVerdict` says and gives its reason for; it is what the refusal PRINTS, and a
 * refusal that printed the columns in an order the table does not have would send an operator to
 * look for the wrong constraint.
 */
const CONSTRAINTS_SQL = `
  SELECT c.conname AS name,
         c.contype::text AS contype,
         (SELECT array_agg(a.attname ORDER BY k.ord)
            FROM unnest(c.conkey) WITH ORDINALITY AS k(attnum, ord)
            JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum) AS columns
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
   WHERE n.nspname = ? AND t.relname = ?`

const TABLE_EXISTS_SQL = `
  SELECT 1 FROM pg_class t
    JOIN pg_namespace n ON n.oid = t.relnamespace
   WHERE n.nspname = ? AND t.relname = ? AND t.relkind IN ('r', 'p')`

/**
 * Read the catalog and refuse the boot when the chain's uniqueness is not what WRM-10 keys.
 *
 * It returns what it managed to do rather than `void`, so the caller reports `unreadable` instead of
 * treating a failed read as a pass. That is the difference between this and a check that returns
 * nothing: a `void` signature cannot say "I did not run".
 */
export async function checkChainConstraintShape(
  db: ChainCatalogReader,
  schema: string
): Promise<ChainConstraintReadOutcome> {
  let rows: Array<Record<string, unknown>>
  try {
    const exists = rowsOf(await db.rawQuery(TABLE_EXISTS_SQL, [schema, WORM_LEDGER_TABLE]))
    if (exists.length === 0) return { kind: 'no-table' }
    rows = rowsOf(await db.rawQuery(CONSTRAINTS_SQL, [schema, WORM_LEDGER_TABLE]))
  } catch (error) {
    return {
      kind: 'unreadable',
      why: error instanceof Error ? error.message : String(error),
    }
  }

  const parsed: ChainConstraintRow[] = rows.map((row) => ({
    name: String(row.name),
    contype: String(row.contype),
    columns: Array.isArray(row.columns) ? row.columns.map((c) => String(c)) : [],
  }))
  refuseChainConstraintShape(
    chainConstraintVerdict(parsed),
    `${schema}.${WORM_LEDGER_TABLE}`,
    (message) => {
      throw new IsolationConfigException(message)
    }
  )
  return { kind: 'checked' }
}

/** The sentence an operator reads when the catalog could not be asked, named once. */
export function unreadableChainConstraintWarning(why: string, schema: string): string {
  return (
    `WRM-09: sol could not read ${schema}.${WORM_LEDGER_TABLE}'s constraints, so it does not know ` +
    `whether the chain's uniqueness is the UNIQUE (${CHAIN_CONSTRAINT_COLUMNS.join(', ')}) its ` +
    `append retries on. The boot is NOT refused, because "I could not ask" is not one of the three ` +
    `states this check refuses and refusing on it would name a constraint over a database that did ` +
    `not answer. It is also not a pass: until this read succeeds, an append collision on this host ` +
    `may be surfaced rather than retried. The driver said: ${why}`
  )
}
