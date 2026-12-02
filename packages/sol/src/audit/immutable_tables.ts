/**
 * The relations whose rows sol declares immutable, which is the half of `13-audit-worm.md`'s
 * declaration that ISO-13's renderer needs and the whole of what this module carries.
 *
 * WHY IT LANDS HERE AND NOT WITH WRM-11. `13-audit-worm.md` declares this array and builds three
 * things on it: the trigger matrix WRM-09's boot check reads, the append functions WRM-11 owns, and
 * the migration stub generated per member. None of those is in this tree and none of them is wave
 * 4's. What is wave 4's is ISO-13's renderer, and it cannot be written without this set: a member of
 * it gets NO platform write policy and a `FOR SELECT` tenant policy rather than the `FOR ALL` the old
 * stub wrote, because a tenant half that admits writes lets a tenant append its own row past WRM-11's
 * function the moment the insert privilege comes back. So the array lands with its first reader and
 * the rest of the declaration lands with WRM.
 *
 * TWO SPELLINGS ALREADY EXIST IN THIS PACKAGE AND A SPEC IS WHAT TIES THEM. `tenant_audit_logs` is
 * `TenantAuditLog.table` and `worm_ledger` is `WORM_LEDGER_TABLE`, so writing the two names again
 * here is the axis declared twice that discipline rule 3 refuses. They are written as literals anyway
 * because `13-audit-worm.md` keys a `Record` on `(typeof IMMUTABLE_TABLES)[number]` and a non-literal
 * element widens that to `string`, which would let WRM's matrix be built with a member it has no
 * verdict for. What keeps the two spellings from drifting is `immutable_tables.spec.ts`, which holds
 * each element against the constant that already carried it: a rename on either side turns it red,
 * which is the tie a type cannot make here.
 */
export const IMMUTABLE_TABLES = ['tenant_audit_logs', 'worm_ledger'] as const

/**
 * The ledger's bare table name, which lives HERE as of 2026-12-02 and lived in
 * `worm_ledger_writer.ts`.
 *
 * IT MOVED TO BREAK AN IMPORT CYCLE AND THE MOVE REMOVES A SPELLING RATHER THAN ADDING ONE.
 * WRM-11's ledger half put the two definer functions' DDL in `audit/unpublished/worm_append.ts`,
 * which has to name the table it renders statements for, and the writer has to name the two
 * functions it calls: with the constant in the writer those two modules imported each other's
 * values. The cycle happened to be benign, because neither used the other's binding at module
 * evaluation time, and a benign cycle is one top-level `const` away from a `ReferenceError` nobody
 * predicted. The docblock above this array says writing a name twice is discipline rule 3's axis
 * declared twice; this file is where the names already are, so the constant belongs here and the
 * writer imports it.
 *
 * It is still published from `/audit`, because the entry's barrel exports this module too, so the
 * move is visible in the golden's ordering and in nothing a host can import.
 *
 * `satisfies` AND NOT AN ANNOTATION, which the golden is what caught. Written
 * `WORM_LEDGER_TABLE: ImmutableTable = 'worm_ledger'`, the declaration widens to the union and
 * `etc/sol.audit.api.md` printed `WORM_LEDGER_TABLE: ImmutableTable` where it had printed
 * `= "worm_ledger"`: a host comparing against the literal still works, and a host using the value in
 * a position that wants the literal type no longer does. `satisfies` keeps the literal and still
 * refuses a name the array does not carry, which is both halves rather than one.
 */
export const WORM_LEDGER_TABLE = 'worm_ledger' satisfies ImmutableTable

/** One of {@link IMMUTABLE_TABLES}, as the key type `13-audit-worm.md`'s matrix is built on. */
export type ImmutableTable = (typeof IMMUTABLE_TABLES)[number]

/**
 * Whether this relation's rows are ones sol declares immutable.
 *
 * It takes a `string` rather than an {@link ImmutableTable} because every caller is asking about a
 * relation name it read from a declaration, which is exactly the question a narrowed parameter would
 * refuse to let them ask.
 */
export function isImmutableTable(relation: string): relation is ImmutableTable {
  return (IMMUTABLE_TABLES as readonly string[]).includes(relation)
}
