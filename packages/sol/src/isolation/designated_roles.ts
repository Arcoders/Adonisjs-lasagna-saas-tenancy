import { getConfig } from '../config.js'
import { PLATFORM_DESIGNATED_ROLES } from './platform_read_functions.js'

/**
 * ISO-13's designated set: which connections may present a platform claim, read from the engine and
 * never from a name.
 *
 * The clause this module serves is the decision of 2026-09-18, and the measurement behind it is the
 * one worth carrying: a session's secret presented on ANY connection read every tenant [F1-C2], so
 * the read is now bound to a connection as well as to a session. `session_user` and not
 * `current_user`, because inside a definer function `current_user` is the owner while `session_user`
 * is the caller [F1-D0], `SET SESSION AUTHORIZATION` is refused to a non-superuser [F1-D2], and `SET
 * ROLE` moves the first and leaves the second untouched, so a member who reaches the mint is still
 * refused the read [F1-D3].
 *
 * THE SEEDING READS THE ENGINE AND DOES NOT READ A NAME, and that is this module's whole reason to
 * exist rather than a line in a migration. A first version of ISO-13 seeded "the role the
 * configuration names for the application", and its closing round refuted that in one run: an
 * application that authenticates through a connection string, a `PGUSER`, a pooler that rewrites the
 * server-side user, or simply a second credential for its jobs, is seeded with a name that matches no
 * backend, boots clean, serves tenants normally, and refuses every cross-tenant read at its first
 * sweep [F6-N1, F6-N2, F6-N3]. Seeded from the observed `session_user` the upgrade is the no-op it
 * was claimed to be [F6-N4]. `11-config-boot.md` already states this rule for
 * `provisionConnectionName`, that the boot does not trust the name and reads what the name produced,
 * and it is applied here because that pass found this very invariant breaking it.
 *
 * WHAT THE SEEDED POSTURE IS WORTH IS NOTHING, which is ISO-13's eighth weak place and is the price of
 * the seeding rather than an oversight in it. On a fresh host the set contains the role the request
 * path already holds, so the clause admits every connection the host has; the alternative was an empty
 * set, which refuses every cross-tenant read on every host with nothing to set [F2-U1], and this
 * design would rather ship a posture a host improves than a refusal a host cannot satisfy. The
 * guarantee arrives when a host runs its sweeps as a role its request path does not hold, and not
 * before, and `16-health-doctor.md`'s HLT-04 reports which of the two postures a host is in because
 * from outside the database they are indistinguishable and the seeded one is the weaker.
 */

/** What this module needs from a Lucid connection, narrowed so a spec implements one method. */
export interface SessionUserReader {
  rawQuery(sql: string): Promise<unknown>
}

/**
 * The connection names the application serves requests and jobs with, de-duplicated.
 *
 * TWO NAMES AND NOT EVERY NAME IN THE HOST'S DATABASE CONFIG, and the bound is named rather than
 * hidden. These are the two the application always serves with: the central connection and the shared
 * plane's, which are the same name on a default host and two on a host that pointed the shared plane
 * elsewhere. The provisioning connection is deliberately absent, because ISO-15 refuses a serving
 * boot that carries one at all and designating it would put the owner's credential in the set that
 * admits cross-tenant reads.
 *
 * WHAT IS NOT COVERED is a host whose per-tenant connections carry a different credential, which
 * `database-pg` makes possible: those backends answer a `session_user` this seeding never asks, so
 * their sweeps are refused until an operator designates them. That is visible rather than silent,
 * since the refusal names the `session_user` it was presented on, and HLT-04 reports a designated name
 * that matches no role. Asking every tenant connection instead would mean opening one connection per
 * tenant inside a migration, which is a fleet-wide operation to answer a question about credentials.
 */
export function servingConnectionNames(): readonly string[] {
  const config = getConfig()
  return [...new Set([config.centralConnectionName, config.backofficeConnectionName])]
}

/**
 * Ask one connection what `session_user` its backend answers.
 *
 * It is a question and not a derivation: the whole point is that the answer can differ from every
 * name the configuration carries.
 */
export async function sessionUserOf(connection: SessionUserReader): Promise<string | undefined> {
  const result = await connection.rawQuery('SELECT session_user AS role_name')
  const rows = Array.isArray(result) ? result : (result as { rows?: unknown[] })?.rows
  const first = Array.isArray(rows) ? (rows[0] as { role_name?: unknown } | undefined) : undefined
  const name = first?.role_name
  return typeof name === 'string' && name.trim().length > 0 ? name : undefined
}

/**
 * The statement that seeds one observed role into the set, idempotent on re-run.
 *
 * `ON CONFLICT DO NOTHING` against the partial unique index over the live rows, so a re-run of the
 * migration adds nothing and a role an operator has since WITHDRAWN is not silently re-designated,
 * which is the one behaviour a blanket upsert would get wrong: the withdrawal is the operator's
 * decision and a migration is not the place to reverse it.
 */
export function seedDesignatedRoleSql(centralSchema: string): string {
  const schema = centralSchema.replace(/"/g, '""')
  return (
    `INSERT INTO "${schema}"."${PLATFORM_DESIGNATED_ROLES}" (role_name, reason) ` +
    `VALUES (?, ?) ON CONFLICT (role_name) WHERE withdrawn_at IS NULL DO NOTHING`
  )
}

/**
 * The reason the seeding records against a role it observed, which is a sentence an operator reads in
 * the set rather than a blank.
 *
 * It says the role was OBSERVED and by what, so a reader of the set can tell the seeded posture from
 * a narrowing somebody performed on purpose. That distinction is the one HLT-04 reports and the one
 * ISO-13's eighth weak place turns on.
 */
export const SEEDED_DESIGNATION_REASON =
  'seeded by sol: this is the session_user the application serving connection answered when the ' +
  'platform plane migration ran. It admits the connection the request path already holds, which is ' +
  'the weaker of the two postures: narrow it by running cross-tenant work as a role the request ' +
  'path does not hold, then withdraw this row.'
