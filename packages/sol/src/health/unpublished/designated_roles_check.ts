import { getConfig } from '../../config.js'
import { getActiveDriver } from '../../isolation/active_driver.js'
import { SEEDED_DESIGNATION_REASON } from '../../isolation/designated_roles.js'
import { liveDesignatedRolesSql } from '../../isolation/unpublished/designated_role_writes.js'
import type { DiagnosisIssue, DoctorCheck } from '../types.js'

/**
 * HLT-04's line for ISO-13's designated set: which of the two postures this host is actually in.
 *
 * WHY A DOCTOR LINE AND NOT A BOOT REFUSAL. ISO-13 is explicit that its designation clause "refuses no
 * boot and adds no acknowledgement flag", and the reason is measured rather than chosen: a host whose
 * set is empty refuses every cross-tenant read [F2-U1], and this design would rather ship a posture a
 * host improves than a refusal a host cannot satisfy. So the clause ships seeded from the observed
 * `session_user`, which admits the connection the request path already holds, and that is worth
 * nothing against request-path code. The guarantee arrives when a host runs its sweeps as a role its
 * request path does not hold, and not before.
 *
 * FROM OUTSIDE THE DATABASE THE TWO POSTURES ARE INDISTINGUISHABLE, which is the whole reason this
 * file exists. A set with one row looks the same whether that row is sol's own seeding or an
 * operator's deliberate narrowing, and one of them is the weaker. The reason column is what tells them
 * apart, because the seeding records a sentence saying it OBSERVED the role, so this check reads the
 * reason rather than counting rows.
 *
 * AND IT REPORTS A ROLE THAT NO LONGER EXISTS, which ISO-13 asks for by name. The set stores a role
 * NAME, so a rename or a credential rotation orphans a row, and a REUSED name silently designates a
 * new role. Only the first of those is detectable, and this is where it is detected: an orphaned row
 * means a sweep that used to work now fails with `42501`, and nothing else in the system would say
 * why.
 *
 * IT IS SILENT ON A DRIVER WITH NO ENGINE BACKSTOP, through the driver's own `protection` and never a
 * driver NAME compared here, which is ISO-06's rule. Under `sqlite-memory` there is no row security,
 * no roles and no designated set, so a check that queried anyway would report a missing relation as a
 * finding on the one driver whose whole purpose is to run with no engine behind it.
 */
const designatedRolesCheck: DoctorCheck = {
  name: 'platform_designated_roles',
  description:
    "Reports which posture ISO-13's designated set is in, and any designated role the server no longer has.",

  async run(): Promise<DiagnosisIssue[]> {
    // THE DRIVER RESOLUTION IS INSIDE THE CATCH TOO, which the closing round of 2026-11-03 found
    // outside it. `DoctorService` wraps each check and records `report.error`, so a throw here does not
    // abort the run; what it does is produce a report whose STATUS is `ok`, because a thrown check
    // contributes no issue and `totals.platformError` stays zero. So "this check could not run" would
    // read as "this check found nothing wrong" in the one field an operator looks at first. Every exit
    // from this check is therefore a finding or a deliberate empty list.
    let driver
    try {
      driver = await getActiveDriver()
    } catch (error) {
      return [
        {
          code: 'platform_designated_roles_undetermined',
          severity: 'warn',
          scope: 'platform',
          message:
            `sol could not resolve the active isolation driver, so this check cannot say whether this ` +
            `host has a designated set to read: ` +
            `${error instanceof Error ? error.message : String(error)}. That is expected in a bare ` +
            `script and is a finding in a serving process.`,
        },
      ]
    }
    if (driver.protection.backoffice.backstop !== 'row-scope') return []

    const config = getConfig()
    // THE DB SERVICE IS RESOLVED LAZILY, which is not a style choice and cost one red suite to find.
    // `@adonisjs/lucid/services/db` runs `await app.booted(...)` at module scope, so importing it at
    // the top of a file the check registry pulls in makes the registry unimportable in a bare
    // process: the whole unit suite died on it, because `built_in_checks.ts` reaches every check.
    // That is the class `DECISION-2026-10-01-cross-entry-class.md` named when it measured EGR-06 going
    // red on `/jobs`, `/observability` and `/health` over four carried modules that throw `booted`.
    // `platform_transaction.ts` already resolves the same service this way, for the same reason.
    const { default: db } = await import('@adonisjs/lucid/services/db')
    const connection = db.connection(config.centralConnectionName)

    let rows: Array<Record<string, unknown>>
    try {
      const result = await connection.rawQuery(liveDesignatedRolesSql(config.centralSchemaName))
      const got = Array.isArray(result) ? result : (result as { rows?: unknown[] })?.rows
      rows = Array.isArray(got) ? (got as Array<Record<string, unknown>>) : []
    } catch (error) {
      // A READ THAT FAILED IS ITS OWN FINDING AND NEVER AN EMPTY SET, which is the distinction this
      // bundle is named after. Reported as "no designation" a failed read would tell an operator their
      // host refuses every sweep, which may be false; reported as a clean zero it would tell them
      // nothing. The usual cause is the central-plane migration not having run.
      return [
        {
          code: 'platform_designated_roles_unreadable',
          severity: 'warn',
          scope: 'platform',
          message:
            `sol could not read the designated set on "${config.centralConnectionName}": ` +
            `${error instanceof Error ? error.message : String(error)}. This is not the same as an ` +
            `empty set: sol cannot say which posture this host is in. The usual cause is that the ` +
            `platform plane migration has not run.`,
        },
      ]
    }

    if (rows.length === 0) {
      return [
        {
          code: 'platform_designated_roles_empty',
          severity: 'error',
          scope: 'platform',
          message:
            `No live row in the designated set, so EVERY read across tenants on this host is ` +
            `refused, whatever session is open and whatever grants it holds. Designate the role your ` +
            `sweeps connect as with: node ace sol:platform:designate <role> --reason="..."`,
        },
      ]
    }

    const issues: DiagnosisIssue[] = []
    const names = rows.map((row) => String(row.role_name))

    // THE POSTURE, read off the reason and not off the count. The seeding's own sentence is what
    // distinguishes it from a narrowing somebody performed, which is the one thing a row count cannot.
    const seeded = rows.filter((row) => String(row.reason ?? '') === SEEDED_DESIGNATION_REASON)
    if (seeded.length > 0) {
      issues.push({
        code: 'platform_designated_roles_seeded',
        severity: 'warn',
        scope: 'platform',
        message:
          `${seeded.map((row) => `"${String(row.role_name)}"`).join(', ')} ` +
          `${seeded.length === 1 ? 'is' : 'are'} still designated by sol's own seeding, which admits ` +
          `the connection the request path already holds. The clause is therefore worth nothing ` +
          `against code running in this process: it binds a cross-tenant read to a connection, and ` +
          `that connection is the serving one. Run cross-tenant work as a role the request path does ` +
          `not hold, designate that role, then withdraw this one.`,
        meta: { seeded: seeded.map((row) => String(row.role_name)) },
      })
    }

    // THE ORPHANS, which is what ISO-13 asks HLT-04 for in those words. Asked of the server rather
    // than derived from the configuration, because the whole premise of the set is that the name it
    // stores is one the engine answered and not one anybody wrote down.
    const present = await existingRoles(connection, names)
    const orphans = names.filter((name) => !present.has(name))
    if (orphans.length > 0) {
      issues.push({
        code: 'platform_designated_role_absent',
        severity: 'warn',
        scope: 'platform',
        message:
          `${orphans.map((name) => `"${name}"`).join(', ')} ${orphans.length === 1 ? 'is' : 'are'} ` +
          `designated but ${orphans.length === 1 ? 'is' : 'are'} not a role on this server. A rename ` +
          `or a credential rotation orphans a row, and a sweep presented on the new name is refused ` +
          `with 42501. Note what sol cannot see: a REUSED name silently designates a different role, ` +
          `and that has no detectable signature at all.`,
        meta: { absent: orphans },
      })
    }

    return issues
  },
}

/** Which of `names` the server actually has, asked of `pg_roles` with the names bound. */
async function existingRoles(
  // THE BINDINGS ARE `string[]` AND NOT `unknown[]`, which Lucid's own types force: `RawQueryBindings`
  // is `StrictValues[]`, and `unknown` is not assignable to it. Role names are strings by
  // construction here, since they came back from `role_name`, so the narrow type is also the honest
  // one rather than a cast to satisfy a signature.
  connection: { rawQuery(sql: string, bindings?: string[]): Promise<unknown> },
  names: readonly string[]
): Promise<Set<string>> {
  if (names.length === 0) return new Set()
  const placeholders = names.map(() => '?').join(', ')
  const result = await connection.rawQuery(
    `SELECT r.rolname AS role_name FROM pg_catalog.pg_roles r WHERE r.rolname IN (${placeholders})`,
    [...names]
  )
  const rows = Array.isArray(result) ? result : (result as { rows?: unknown[] })?.rows
  const found = Array.isArray(rows) ? (rows as Array<Record<string, unknown>>) : []
  return new Set(found.map((row) => String(row.role_name)))
}

export default designatedRolesCheck
