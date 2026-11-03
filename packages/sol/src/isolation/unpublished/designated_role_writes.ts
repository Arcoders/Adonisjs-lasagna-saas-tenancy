import { PLATFORM_DESIGNATED_ROLES } from '../platform_read_functions.js'

/**
 * The three statements `sol:platform:designate` issues, and the one it reads with.
 *
 * THEY LIVE IN `unpublished/` AND THE SEEDING DOES NOT, which is a distinction worth the sentence
 * because the four statements are siblings. `seedDesignatedRoleSql` is published from `/isolation`
 * because ISO-13's central-plane MIGRATION emits it, and a migration is a satellite-facing artefact:
 * a host's own migration, or a satellite's, legitimately names it. These three are issued by one ace
 * command inside this package and nothing else, so publishing them would add three names no host
 * reader asked for, which is the R4 shape this bundle counts 36 times. ABI-08 caught the first draft
 * of exactly that: they were written beside the seeding, the golden moved, and `/isolation` gained
 * three exported SQL builders in a commit whose subject was a command.
 *
 * THE RELATION'S REFERENCE IS WRITTEN ONCE, below, so the four statements cannot disagree about which
 * schema or which relation they mean. ISO-10's rule reaches here the same way it reaches the renderer:
 * the central schema is a name the host owns, so it arrives as an argument and is quoted, never left
 * to `search_path`.
 */

/**
 * An operator's designation, idempotent against the partial unique index over the live rows.
 *
 * `DO NOTHING` and not an upsert, like the seeding's, and for two reasons rather than one. A role that
 * is already live needs no second row; and a role carrying a WITHDRAWN row had that withdrawal written
 * by an operator, so a blanket upsert would reverse somebody's decision silently. The caller is told
 * which state it met and decides.
 */
export function designateRoleSql(centralSchema: string): string {
  return (
    `INSERT INTO ${qualified(centralSchema)} (role_name, reason) ` +
    `VALUES (?, ?) ON CONFLICT (role_name) WHERE withdrawn_at IS NULL DO NOTHING ` +
    `RETURNING role_name`
  )
}

/**
 * A withdrawal, which is an UPDATE and never a DELETE.
 *
 * ISO-13 makes the relation append-only and the engine enforces it with a trigger refusing a `DELETE`
 * or a `TRUNCATE` to the owner included, so a withdrawal spelled as a deletion fails loudly rather
 * than quietly losing the record. What survives is "who designated this role, who withdrew it and
 * when" [F6-R1, F6-R2, F6-R3], and the partial unique index over the live rows is what lets the same
 * role be designated again later without the set ever saying two things about it at once.
 *
 * THE PREDICATE IS `withdrawn_at IS NULL` AND THAT MAKES IT IDEMPOTENT: withdrawing an already
 * withdrawn role updates nothing and returns nothing, which the command reports as the state it is
 * rather than as an error, because the postcondition the operator wanted already holds.
 */
export function withdrawRoleSql(centralSchema: string): string {
  return (
    `UPDATE ${qualified(centralSchema)} ` +
    `SET withdrawn_at = clock_timestamp(), withdrawn_by = session_user ` +
    `WHERE role_name = ? AND withdrawn_at IS NULL ` +
    `RETURNING role_name`
  )
}

/** Every live row, for the listing that tells an operator which posture this host is in. */
export function liveDesignatedRolesSql(centralSchema: string): string {
  return (
    `SELECT role_name, reason, designated_at, designated_by FROM ${qualified(centralSchema)} ` +
    `WHERE withdrawn_at IS NULL ORDER BY role_name`
  )
}

/** The relation's qualified reference, written once so the statements above cannot disagree. */
function qualified(centralSchema: string): string {
  return `"${centralSchema.replace(/"/g, '""')}"."${PLATFORM_DESIGNATED_ROLES}"`
}
