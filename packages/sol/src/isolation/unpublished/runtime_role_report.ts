/**
 * What ISO-15's boot read found and a flag ADMITTED, recorded so a doctor sweep can report it.
 *
 * WHY RECORDED AND NOT RE-PROBED, which is the design decision in this file. ISO-15's facts are read
 * at boot, on every connection the application serves with, against a subject
 * `verify_row_scope_backstop.ts` derives from the armed planes, the protected relations, SCP-05's
 * ledger and `IMMUTABLE_TABLES`. A doctor check that probed again would have to derive that subject a
 * second time, and discipline rule 3 is about exactly that: two derivations of one subject disagree
 * eventually, and the one that disagrees quietly is the one nobody runs at boot. So the boot stays the
 * authority and this is a window onto what it decided, which is the same arrangement
 * `protected_set_report.ts` already has for the protected set.
 *
 * WHAT IT COSTS, stated rather than hidden: these are boot-time facts, so a role altered after boot is
 * not reflected until the process restarts. That is acceptable here and would not be for everything.
 * The facts ISO-15 reads are role attributes, memberships, ownership and role-level settings, which an
 * operator changes with a deliberate `ALTER` and not as a side effect of serving traffic, and the
 * posture a running process actually HAS is the one it read when it connected. A check that reported
 * current catalog state could say "clean" about a process still serving under the old reading.
 *
 * `undefined` IS NOT AN EMPTY LIST and the accessor can return it, for the reason
 * `protected_set_report.ts` gives about its own: a sweep in a process that never booted sol, or before
 * the provider finished, has no answer, and rendering "nothing was acknowledged" for it would publish
 * a measurement nobody made. That conflation is the R6 shape 39 of the old core's defects are
 * instances of.
 */
let acknowledged: readonly string[] | undefined

/**
 * Record the findings a flag admitted at boot, one line each, with the connection they were read on.
 *
 * Called once per boot from the isolation installer, including with an empty list, because an empty
 * list is the answer on a clean host and is what distinguishes it from a process that never looked.
 */
export function recordAcknowledgedRoleFindings(lines: readonly string[]): void {
  acknowledged = [...lines]
}

/** What boot acknowledged, or `undefined` when nothing has booted. See the note above. */
export function acknowledgedRoleFindings(): readonly string[] | undefined {
  return acknowledged
}

/** Test seam: forget the recorded lines so a spec starts from the pre-boot state. */
export function __resetRuntimeRoleReportForTests(): void {
  acknowledged = undefined
}
