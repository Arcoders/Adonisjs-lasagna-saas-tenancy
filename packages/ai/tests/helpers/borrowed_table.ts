import type db from '@adonisjs/lucid/services/db'
import { getConfig } from '@adonisjs-lasagna/saas-tenancy'

/**
 * Borrowing a shared `backoffice` table, and giving it back.
 *
 * CI gives each tier its own database, but a developer's `.env` usually points these
 * specs at the one the demo app migrated, where these tables are owned by a migration
 * ledger. A tier that provisions such a table is borrowing it, and the two ways of
 * getting that wrong have both already happened here, months apart, on the same table:
 *
 *   1. Dropping it left the ledger row behind claiming a table that was gone, so
 *      `backoffice:setup` reported success while doing nothing.
 *   2. Re-creating it handed back a table one column AHEAD of that ledger, because the
 *      DDL in a test helper tracks the newest stub. The migration adding that column
 *      then failed "already exists" on every run, and the ledger could never converge.
 *
 * Both are the same mistake — deciding what to hand back from what this package knows
 * rather than from what was there — so the answer lives here once, and the tier helpers
 * describe their loans rather than re-implementing the arithmetic.
 */

type Client = ReturnType<typeof db.connection>

/**
 * The connection the `backoffice` schema lives on. Every borrowed table below is
 * reached through it, which is why it sits here rather than beside any one tier.
 */
export function centralConn(): string {
  return getConfig().centralConnectionName
}

/** Rows from a Lucid rawQuery result (node-pg `{ rows }` or a bare array). */
export function rowsOfResult(res: unknown): Array<Record<string, unknown>> {
  const rows = (res as { rows?: unknown } | null)?.rows
  if (Array.isArray(rows)) return rows as Array<Record<string, unknown>>
  return Array.isArray(res) ? (res as Array<Record<string, unknown>>) : []
}

/**
 * A `backoffice` table's column names, or null when there is no such table.
 *
 * Read from the catalog rather than from a list kept beside the DDL: a second copy of
 * the shape is a second thing to update when a stub adds a column, and the day it is
 * missed the restore below quietly goes back to handing out the newest shape. A table
 * with zero columns cannot exist, so the empty result IS the absence.
 */
export async function backofficeTableColumns(
  client: Client,
  name: string
): Promise<string[] | null> {
  const res = await client.rawQuery(
    `SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'backoffice' AND table_name = ?
      ORDER BY column_name`,
    [name]
  )
  const rows = rowsOfResult(res)
  return rows.length > 0 ? rows.map((row) => String(row.column_name)) : null
}

/**
 * Narrow a freshly re-created table back to the columns it had when it was borrowed.
 *
 * Call it right after re-creating, on a table that was found. The columns this package
 * has added since the host last migrated come off; anything the host had that this
 * package's DDL cannot produce is said out loud, because that one is not repairable
 * from here and a table that looks fine while missing a column is the worse outcome.
 */
export async function restoreBorrowedShape(
  client: Client,
  name: string,
  found: readonly string[]
): Promise<void> {
  const now = (await backofficeTableColumns(client, name)) ?? []

  for (const column of now.filter((c) => !found.includes(c))) {
    await client.rawQuery(`ALTER TABLE backoffice."${name}" DROP COLUMN "${column}"`)
  }

  const lost = found.filter((c) => !now.includes(c))
  if (lost.length > 0) {
    throw new Error(
      `the test harness cannot hand back backoffice.${name} as it found it: ` +
        `${lost.join(', ')} is not in this package's DDL, so re-creating the table drops it. ` +
        `Restore the table from the migration that owns it before running this tier again.`
    )
  }
}
