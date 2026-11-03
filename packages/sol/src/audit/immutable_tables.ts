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
