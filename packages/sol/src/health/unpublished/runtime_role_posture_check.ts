import { acknowledgedRoleFindings } from '../../isolation/unpublished/runtime_role_report.js'
import type { DiagnosisIssue, DoctorCheck } from '../types.js'

/**
 * ISO-15's line: which guarantees this host acknowledged away, reported where somebody will see it.
 *
 * WHY THE CHECK EXISTS WHEN THE BOOT ALREADY WARNED. Because a warning is a line that scrolls past.
 * This is the same argument `membership_gate_check.ts` makes about ISO-04's IDOR posture, and ISO-15
 * is the stronger case for it: the facts a flag admits here are a serving role that is a superuser,
 * one that bypasses row security, one that is a member of the owner of the protected relations, or one
 * holding privileges on the audit chain and the session ledger. A host that set the flag kept booting,
 * which is deliberate, and the only trace was one log line at startup.
 *
 * WHAT A FLAG MEANS AND DOES NOT MEAN. It means an operator read the fact and decided to run anyway;
 * `11-config-boot.md`'s CFG-05 gives no relaxed posture in development or test, so the flag is the
 * only way past it and it is a decision with a name attached. It does not mean the fact went away: the
 * findings are RETURNED by `assertRuntimeRoleShape` rather than swallowed, precisely so the provider
 * can warn and this check can list them. A flag that made the fact disappear would be a host that
 * declined a guarantee with nothing left saying so.
 *
 * SEVERITY IS `warn` AND NOT `error`, ON PURPOSE. An error fails the report, and this host chose this
 * posture: failing its health check would make a deliberate decision indistinguishable from a
 * regression, and an operator who cannot get a green report learns to stop reading it. What makes the
 * finding useful is that it is present and names the fact, not that it is loud.
 *
 * IT REPORTS THE PRE-BOOT STATE AS ITS OWN ANSWER, which is the distinction `runtime_role_report.ts`
 * keeps: `undefined` means nothing booted sol in this process, and that is not the same as a clean
 * host. Rendering "nothing acknowledged" for a process that never looked would publish a measurement
 * nobody made.
 */
const runtimeRolePostureCheck: DoctorCheck = {
  name: 'runtime_role_posture',
  description:
    'Lists the ISO-15 role findings a flag admitted at boot, which the boot only warned about.',

  run(): DiagnosisIssue[] {
    const lines = acknowledgedRoleFindings()

    if (lines === undefined) {
      return [
        {
          code: 'runtime_role_posture_unknown',
          severity: 'warn',
          scope: 'platform',
          message:
            `sol has not read the serving role's shape in this process, so this check cannot say ` +
            `which posture the host is in. That is not a clean result: it means the isolation boot ` +
            `did not run here, which is expected in a bare script and is a finding in a serving ` +
            `process. Under a driver with no engine backstop there is nothing to read and this line ` +
            `is the honest answer.`,
        },
      ]
    }

    return lines.map((line) => ({
      code: 'runtime_role_acknowledged',
      severity: 'warn' as const,
      scope: 'platform' as const,
      message:
        `A flag admits this at boot, so sol serves with it: ${line}. Every row policy in ` +
        `06-isolation.md rests on row security being evaluated for the role this application ` +
        `connects as, and this fact is one of the ways it is not.`,
      meta: { finding: line },
    }))
  },
}

export default runtimeRolePostureCheck
