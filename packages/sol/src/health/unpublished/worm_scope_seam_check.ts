import { isCanonicalWormSeam } from '../../audit/sol_active_scope.js'
import { observedWormWriterSeams } from '../../audit/unpublished/worm_seam_report.js'
import { getConfig } from '../../config.js'
import type { DiagnosisIssue, DoctorCheck } from '../types.js'

/**
 * WRM-07's two lines: which tenancy-scope seam this host's chain writers were given, and whether it
 * acknowledged appends made with no scope.
 *
 * WHY A CHECK WHEN THE TYPE ALREADY FORCES THE SEAM. Because the type forces a seam and cannot force
 * a useful one. The field is required, so an unwired seam is a compile error and has no
 * representation left; what remains expressible is the ECHO, a host writing
 * `activeScope: () => ({ kind: 'scoped', tenantId: row.tenantId })`, which makes the writer's
 * comparison compare a value against itself and reproduces the carried behaviour behind a seam that
 * looks wired. WRM-07 says in those words that the echo is made conspicuous rather than impossible,
 * and this is the half of that which reaches a host: the scan forbids the spelling inside sol, and
 * this line says whether what the host wired is sol's own answer.
 *
 * IDENTITY AND NOT SHAPE, which is why `isCanonicalWormSeam` lives beside `solActiveScope` instead of
 * here. The comparison is `===` against a binding nothing outside that module can produce, so a host
 * cannot pass this line by naming a function `solActiveScope` or by setting a property on its own.
 * A wrapper around the canonical seam is correctly reported as not canonical, because a wrapper may
 * return anything, and that is the state worth surfacing.
 *
 * `warn` AND NOT `error`, for the reason `runtime_role_posture_check.ts` gives about ISO-15's flags:
 * an error fails the report, this host chose its posture, and an operator who cannot get a green
 * report learns to stop reading it. What makes these findings useful is that they are present and
 * name the fact.
 *
 * THREE ANSWERS ABOUT THE SEAM AND NOT TWO. `undefined` from the report means no chain writer was
 * constructed in this process, which is ordinary in a bare script and is itself a finding in a
 * serving one, and it is not the same as a host that wired its own: rendering "the seam is fine" for
 * a process that never built a writer would publish a measurement nobody made. That is the same
 * distinction `runtime_role_report.ts` keeps and the reason the report is not a boolean.
 *
 * AND THE CONFIG READ IS WHY THIS CHECK IS WRM-07's READER AT ALL. `acknowledgeUnscopedAuditAppends`
 * is a published flag, and a published flag that only the writer's own deps read would be resolved,
 * typed, documented and read by nobody a host can see, which is the R4 shape `01-diagnosis.md`
 * counts 75 of in the old core. The flag is read here and reported, so choosing the weaker posture
 * costs a line in the report.
 */
const wormScopeSeamCheck: DoctorCheck = {
  name: 'worm_scope_seam',
  description:
    'Reports which tenancy-scope seam the chain writers were given and whether this host acknowledged unscoped audit appends.',

  run(): DiagnosisIssue[] {
    const issues: DiagnosisIssue[] = []
    const observed = observedWormWriterSeams()

    if (observed === undefined) {
      issues.push({
        code: 'worm_scope_seam_unknown',
        severity: 'warn',
        scope: 'platform',
        message:
          `No WORM chain writer was constructed in this process, so this check cannot say which ` +
          `tenancy-scope seam the host wired. That is not a clean result: it is expected in a bare ` +
          `script or a doctor run that booted nothing, and it is a finding in a serving process, ` +
          `where it means the audit chain has no writer at all.`,
      })
    } else {
      const foreign = observed.seams.filter((seam) => !isCanonicalWormSeam(seam)).length
      if (foreign > 0 || observed.dropped > 0) {
        issues.push({
          code: 'worm_scope_seam_not_canonical',
          severity: 'warn',
          scope: 'platform',
          message:
            `${foreign} of ${observed.seams.length} distinct chain-writer seam(s) in this process ` +
            `are not sol's own \`solActiveScope\`, over ${observed.total} construction(s)` +
            (observed.dropped > 0
              ? `, and ${observed.dropped} further seam(s) were not inspected because this process ` +
                `constructed more distinct writers than the report holds`
              : '') +
            `. A host-supplied seam may answer \`{ kind: 'scoped' }\` with the row's own tenant, ` +
            `which makes the writer's comparison compare a value against itself and reproduces the ` +
            `behaviour WRM-07 removed, behind a seam that looks wired.`,
          meta: {
            distinct: observed.seams.length,
            foreign,
            constructions: observed.total,
            uninspected: observed.dropped,
          },
        })
      }
    }

    // THE FLAG IS READ THROUGH `getConfig` AND AN UNREADABLE CONFIG IS ITS OWN ANSWER. `getConfig`
    // throws before the provider has booted, and folding that into "the flag is not set" would
    // report a posture over a configuration nobody read, which is the collapse this whole document
    // is about. A doctor run in a process that never booted sol gets the line above; this one says
    // so separately.
    let acknowledged: boolean | undefined
    try {
      acknowledged = getConfig().acknowledgeUnscopedAuditAppends === true
    } catch {
      acknowledged = undefined
    }

    if (acknowledged === true) {
      issues.push({
        code: 'worm_unscoped_appends_acknowledged',
        severity: 'warn',
        scope: 'platform',
        message:
          `This host sets \`acknowledgeUnscopedAuditAppends\`, so an append made with no tenancy ` +
          `scope is written rather than refused. That is a supported posture and the reason it has ` +
          `a flag: every scheduled job, CLI command and migration that writes an audit row is in ` +
          `that state. What it costs is that a row's tenant is then whatever the caller supplied, ` +
          `with nothing comparing it against a live scope.`,
      })
    }

    return issues
  },
}

export default wormScopeSeamCheck
