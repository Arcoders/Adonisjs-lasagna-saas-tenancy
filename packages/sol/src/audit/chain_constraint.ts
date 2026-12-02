import { PG_RETRYABLE_CONSTRAINTS } from '../isolation/pg_error.js'
import type { PgConstraintName } from '../isolation/pg_error.js'
import { assertNever } from '../sdk/assert_never.js'

/**
 * WRM-09's boot check, and it is a RUNTIME control named as one rather than a derivation.
 *
 * WHY IT EXISTS IS A WITHDRAWN CLAIM. `13-audit-worm.md` first held that a shared constant for the
 * constraint name makes a rename fail to compile. It does not: migrations in this platform ship as
 * STUBS published into the host, so a `.stub` is outside sol's typecheck and a host's already
 * published copy created its constraint under whatever name shipped that day. Single-sourcing the
 * name in `PG_RETRYABLE_CONSTRAINTS` makes sol self-consistent and says nothing whatever about any
 * host's table. So nothing here is computed from anything: a constant is compared against what
 * `pg_constraint` reports, which is discipline rule 4's boot-time shape check and is deliberately
 * NOT cited as one of `00-foundation.md`'s eight constructs.
 *
 * AND IT READS THE COLUMNS AND THE TYPE, NOT ONLY THE NAME, which is the cross-tenant review's
 * correction of 2026-09-16 and the half that catches the host this check is really for. A name alone
 * passes a host that RENAMED its old `UNIQUE (tenant_id, seq)` constraint to the expected name, which
 * is a table whose chain uniqueness is still keyed on a nullable column: two rows with no tenant both
 * take `seq` 1 and the engine admits both. So the verdict below distinguishes three failures, because
 * an operator repairs them differently: the constraint is absent, it exists under that name but is not
 * a unique constraint, or it is unique and keyed on the wrong columns.
 *
 * WHAT IT COSTS, stated because WRM-09 calls it operationally breaking. A host whose existing ledger
 * table carries the right constraint under a DIFFERENT name now fails boot, where before it silently
 * never retried an append collision. That is the intended behaviour and it is still a break, and it
 * is the reason the refusal names the constraint it looked for and the one it found rather than
 * saying the check failed.
 */

/** One row of the catalog read: a constraint on the ledger table, by name, type and columns. */
export interface ChainConstraintRow {
  readonly name: string
  /** `pg_constraint.contype`: `u` for unique, `p` for primary key, `f` for foreign key, and so on. */
  readonly contype: string
  /** The constrained columns, in `conkey` order, resolved to names. */
  readonly columns: readonly string[]
}

/**
 * What the catalog said about the chain's uniqueness.
 *
 * Four members and not a boolean, because the three failures are three different repairs and an
 * operator handed "the constraint check failed" has to go and read the catalog themselves, which is
 * the state this check exists to spare them.
 */
export type ChainConstraintVerdict =
  | { readonly kind: 'ok'; readonly name: PgConstraintName }
  | { readonly kind: 'absent'; readonly sawNames: readonly string[] }
  | { readonly kind: 'not-unique'; readonly contype: string }
  | { readonly kind: 'wrong-columns'; readonly columns: readonly string[] }

/** The columns the chain's uniqueness must be keyed on, which is WRM-10's answer. */
export const CHAIN_CONSTRAINT_COLUMNS = ['chain_key', 'seq'] as const

/**
 * Judge the catalog rows, as a pure function, so a spec can hand it every shape without a database.
 *
 * THE COLUMN COMPARISON IS ORDER-INSENSITIVE AND THAT IS A DECISION. `UNIQUE (seq, chain_key)` keys
 * the same set and refuses the same duplicates; what the order changes is which index prefix the tail
 * read can use, which is a performance fact and not an integrity one. Refusing on it would fail a
 * boot over something this check cannot claim to be about.
 */
export function chainConstraintVerdict(
  rows: readonly ChainConstraintRow[],
  expected: PgConstraintName = PG_RETRYABLE_CONSTRAINTS.wormLedgerChainSeq
): ChainConstraintVerdict {
  const named = rows.find((row) => row.name === expected)
  if (named === undefined) return { kind: 'absent', sawNames: rows.map((row) => row.name) }
  if (named.contype !== 'u') return { kind: 'not-unique', contype: named.contype }
  const want = [...CHAIN_CONSTRAINT_COLUMNS].sort()
  const got = [...named.columns].sort()
  const same = want.length === got.length && want.every((column, i) => column === got[i])
  return same ? { kind: 'ok', name: expected } : { kind: 'wrong-columns', columns: named.columns }
}

/**
 * Refuse the boot, naming what was looked for and what was found, or return on `ok`.
 *
 * A closed `switch` with `assertNever`, so a fifth verdict cannot be added without every message
 * being written: the thing this function is for is that an operator reads a sentence rather than a
 * verdict name, and a default arm would let a new member arrive with no sentence at all.
 */
export function refuseChainConstraintShape(
  verdict: ChainConstraintVerdict,
  table: string,
  throwing: (message: string) => never
): void {
  const expected = PG_RETRYABLE_CONSTRAINTS.wormLedgerChainSeq
  const columns = CHAIN_CONSTRAINT_COLUMNS.join(', ')
  switch (verdict.kind) {
    case 'ok':
      return
    case 'absent':
      throwing(
        `WRM-09: the chain table "${table}" carries no constraint named "${expected}". Sol's append ` +
          `retries a unique violation only when the engine reports THAT constraint, so on this host ` +
          `an append that collided would not be retried and would fail the write instead. The ` +
          `constraints found are ${verdict.sawNames.length === 0 ? 'none' : verdict.sawNames.map((n) => `"${n}"`).join(', ')}. ` +
          `Re-run the "create_worm_ledger_table" migration, or rename the existing constraint over ` +
          `(${columns}) to "${expected}".`
      )
      break
    case 'not-unique':
      throwing(
        `WRM-09: "${table}" carries a constraint named "${expected}", and its type is ` +
          `"${verdict.contype}" rather than "u". Only a UNIQUE constraint refuses a second row at one ` +
          `position of a chain, so whatever this one is, the chain's positions are not unique and ` +
          `two rows can share one.`
      )
      break
    case 'wrong-columns':
      throwing(
        `WRM-09 and WRM-10: "${table}" carries a unique constraint named "${expected}" over ` +
          `(${verdict.columns.join(', ')}) rather than over (${columns}). This is the shape a host ` +
          `reaches by RENAMING its old (tenant_id, seq) constraint to the expected name, and it is ` +
          `refused because the old key is nullable: two rows naming no tenant both take seq 1 and the ` +
          `engine admits both, since a null is distinct from a null in a unique index. The name is ` +
          `right and the key is not, which is why this check reads conkey and contype and not a name.`
      )
      break
    default:
      assertNever(verdict, 'WORM chain constraint verdict')
  }
}
