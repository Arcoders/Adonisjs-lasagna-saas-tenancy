import { qualifyBackofficeTable } from '../../isolation/backoffice_table.js'
import {
  IMMUTABILITY_TRIGGER_ROLES,
  REQUIRED_TRIGGER_LEVEL,
  type ImmutabilityTriggerRole,
} from '../immutability_triggers.js'
import type { ImmutableTable } from '../immutable_tables.js'

/**
 * WRM-05's seventh construct: the immutability triggers a chain table carries, rendered from the
 * table array rather than written out per stub.
 *
 * WHY THIS IS THE ONLY PART OF WRM-05 THAT FORCES MEMBERSHIP. Everything else in that invariant
 * OBSERVES: the reader reports what it found and the doctor says what it means, and neither can make a
 * table join `IMMUTABLE_TABLES`. This can, in one direction: a table cannot receive triggers from sol
 * without being in the array, because {@link immutabilityTriggerStatements} takes an
 * {@link ImmutableTable} and a stub asking for a third table does not compile until the array has it.
 * What it still cannot do is the other direction, and `immutable_tables.ts` says so where the array is
 * declared: nothing forces a table a host gave triggers to by hand into it.
 *
 * IT EXISTS BECAUSE THE DDL WAS WRITTEN TWICE AND IS NOW WRITTEN ONCE. Both published stubs carried
 * their own copy of the function and the three `CREATE TRIGGER` statements, which is the axis declared
 * twice that discipline rule 3 refuses, and it had already cost something measurable: neither copy
 * emitted `ENABLE ALWAYS`, so every host that took either stub has triggers that do not fire in a
 * session whose `session_replication_role` is `replica` (**observed**,
 * `_evidence/wave8-2026-12-01/RESULT-w4.txt` W4-08 to W4-10), and repairing that meant editing two
 * files in step. The stubs call this now, `sol:audit:harden` calls this, and the boot's shape check
 * judges what this emits, so the three cannot disagree.
 *
 * THE TRIGGER AND FUNCTION NAMES ARE THE CARRIED ONES AND THAT IS DELIBERATE. `<table>_no_update`,
 * `<table>_no_delete`, `<table>_no_truncate` and `<table>_no_mutate` are what both stubs already
 * published into every host's migrations directory, so rendering a new scheme would leave a host with
 * two sets of triggers on one table, the old ones still `'O'`, and `CREATE OR REPLACE FUNCTION` would
 * no longer reach the function its existing triggers point at. The names are derived from the table
 * here rather than listed, which is what makes a third member of the array need no edit.
 *
 * AND THE TABLES DO NOT SHARE ONE FUNCTION, which `13-audit-worm.md` says twice that they do. Each
 * gets its own `<table>_no_mutate`, which is what the carried stubs already did and what the reader
 * measured as two different body digests (**observed**, W5-07). One function per table is also what
 * makes the doctor's digest line mean anything: the three triggers of ONE table point at one function,
 * so three digests that disagree on one table is somebody having repointed one of them.
 */

/** The trigger's name for one table and one command, derived rather than listed. */
export function immutabilityTriggerName(
  table: ImmutableTable,
  role: ImmutabilityTriggerRole
): string {
  return `${table}_no_${role}`
}

/** The refusing function's name for one table, unqualified. */
export function immutabilityFunctionName(table: ImmutableTable): string {
  return `${table}_no_mutate`
}

/**
 * The refusing function, schema-qualified and quoted.
 *
 * IT GOES THROUGH `qualifyBackofficeTable` AND THAT IS THE PRECEDENT RATHER THAN A SHORTCUT.
 * `auditAppendFunction` in this same directory qualifies a FUNCTION name with the same helper, for
 * the same reason: the helper's whole body is `assertSafeIdentifier` on each half and a quoted join,
 * which is exactly what a function in the shared schema needs, and routing around it to save one
 * imprecise word in an error message nobody should see would mean this module quoting identifiers by
 * hand. ISO-10 is why the schema is a parameter and not a literal.
 */
function immutabilityFunction(schema: string, table: ImmutableTable): string {
  return qualifyBackofficeTable(schema, immutabilityFunctionName(table))
}

/**
 * The statements that put one chain table's triggers into the shape WRM-05's boot check requires.
 *
 * THE ORDER IS LOAD-BEARING AND THE TRANSACTION IS THE CALLER'S. The function is replaced first,
 * because every trigger below points at it; then each trigger is dropped and recreated, because
 * `CREATE TRIGGER` has no `OR REPLACE` in the PostgreSQL versions this platform admits and a `WHEN`
 * clause an attacker added cannot be removed any other way; then each is moved to `ENABLE ALWAYS`,
 * which is a separate statement because `CREATE TRIGGER` has no syntax for it. Between the drop and
 * the create the table has no guard, and what closes that window is that `DROP TRIGGER` takes an
 * `ACCESS EXCLUSIVE` lock on the table, so inside ONE transaction no other session can write to it in
 * between. Every caller runs these in a transaction and the ones in this package do; a host calling
 * them by hand outside one has a window, which is said here rather than assumed away.
 *
 * `ENABLE ALWAYS` IS THE WHOLE POINT OF THIS RENDERER AND IT IS IDEMPOTENT. Applied to a trigger that
 * is already `'A'` it succeeds and changes nothing, and applied to the `'O'` a carried stub created it
 * moves it (**observed**, W4-11 and W4-12), which is what lets `sol:audit:harden` be a repair a host
 * runs on a table it published months ago rather than a migration it cannot take.
 *
 * THE LEVEL COMES FROM `REQUIRED_TRIGGER_LEVEL` AND NOT FROM A CONDITIONAL HERE, because the engine
 * refuses a per-row TRUNCATE trigger with `0A000` (**observed**, W4-05) and that fact belongs beside
 * the vocabulary the boot check compares against, not duplicated in a renderer where the two could
 * drift. That is also why WRM-05's text, which asks for `FOR EACH ROW` on every command, is not what
 * this emits.
 */
export function immutabilityTriggerStatements(schema: string, table: ImmutableTable): string[] {
  const qualified = qualifyBackofficeTable(schema, table)
  const fnName = immutabilityFunction(schema, table)
  const out: string[] = [
    `CREATE OR REPLACE FUNCTION ${fnName}()
       RETURNS TRIGGER AS $$
       BEGIN
         RAISE EXCEPTION '${table} is append-only; UPDATE/DELETE/TRUNCATE is forbidden'
           USING ERRCODE = 'insufficient_privilege';
       END;
       $$ LANGUAGE plpgsql`,
  ]
  for (const role of IMMUTABILITY_TRIGGER_ROLES) {
    const trigger = `"${immutabilityTriggerName(table, role)}"`
    const level = REQUIRED_TRIGGER_LEVEL[role] === 'row' ? 'FOR EACH ROW' : 'FOR EACH STATEMENT'
    out.push(`DROP TRIGGER IF EXISTS ${trigger} ON ${qualified}`)
    out.push(
      `CREATE TRIGGER ${trigger}
         BEFORE ${role.toUpperCase()} ON ${qualified}
         ${level} EXECUTE FUNCTION ${fnName}()`
    )
    out.push(`ALTER TABLE ${qualified} ENABLE ALWAYS TRIGGER ${trigger}`)
  }
  return out
}

/** The down statements for one table: drop the three triggers and their function. */
export function dropImmutabilityTriggerStatements(schema: string, table: ImmutableTable): string[] {
  const qualified = qualifyBackofficeTable(schema, table)
  const fnName = immutabilityFunction(schema, table)
  return [
    ...IMMUTABILITY_TRIGGER_ROLES.map(
      (role) => `DROP TRIGGER IF EXISTS "${immutabilityTriggerName(table, role)}" ON ${qualified}`
    ),
    `DROP FUNCTION IF EXISTS ${fnName}()`,
  ]
}
