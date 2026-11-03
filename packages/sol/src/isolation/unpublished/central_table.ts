import { getConfig } from '../../config.js'

/**
 * A central-plane relation's qualified reference, for the code that writes those relations directly.
 *
 * WHY IT EXISTS, and the defect is measured rather than imagined. ISO-10's rule is that a name the
 * CONFIGURATION owns is never a literal and never left to `search_path`, and the shared plane has had
 * `backofficeTable` for exactly that since the carry. The central plane had no such helper, so
 * `scope/platform_session.ts` grew a module-private `centralRef` and the two platform commands grew
 * nothing: `sol:platform:revoke` wrote `INSERT INTO sol_platform_session_closures` and
 * `sol:platform:roster:add` wrote `INSERT INTO sol_platform_roster`, both unqualified, both landing in
 * whichever schema headed the provisioning connection's `search_path`.
 *
 * IT IS THE SAME CLASS ISO-10 CLOSED IN TWO STUBS AND WAVE 4 FOUND AS A FOURTH IN SCP-05'S LEDGER
 * STUB, and the reason it keeps recurring is that no gate can see it: ISO-10's scan looks for a
 * hardcoded NAME, and this shape is the ABSENCE of one. A relation written unqualified reads exactly
 * like a relation written correctly on every host whose `search_path` happens to agree, which is most
 * of them during development and not the one that matters.
 *
 * WHAT IT IS WORTH ON A HOST THAT NEVER RENAMED ITS SCHEMA IS NOTHING, said plainly. The default
 * `centralSchemaName` is what a default `search_path` resolves to anyway, so this changes no behaviour
 * on a default host. What it buys is the host that pointed the central plane at a schema of its own,
 * where an unqualified write either fails or, worse, succeeds against a relation of the same name in
 * `public` and splits the session ledger in two with no error.
 *
 * IT IS UNPUBLISHED ON PURPOSE. A symmetric published `centralTable` beside `backofficeTable` is
 * arguable and is a published name this wave did not predict, so it stays inside the package until
 * somebody asks for it: `24-layout.md` gives `unpublished/` no entry, so MFT-07's barrel scan never
 * reaches this file and no host can name either function.
 */
export function qualifyCentralTable(schema: string, relation: string): string {
  return `"${schema.replace(/"/g, '""')}"."${relation.replace(/"/g, '""')}"`
}

/** The same, reading the schema the host configured at call time rather than at module load. */
export function centralTable(relation: string): string {
  return qualifyCentralTable(getConfig().centralSchemaName, relation)
}
