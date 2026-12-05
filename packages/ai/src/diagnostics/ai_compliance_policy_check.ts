import type { DiagnosisIssue } from '@adonisjs-lasagna/sol/health'
import { capabilityById, resolveCapabilityId } from '../compliance/capabilities.js'
import { isInForce } from '../compliance/evaluate.js'
import type { AIComplianceConfig } from '../compliance/types.js'
import type { AiDoctorCheck } from './ai_doctor_check.js'

/**
 * The `ai_compliance_policy` doctor check: the two ways a regulatory profile stops
 * meaning what its author thinks it means, both of which are silent.
 *
 * **A closed in-force window.** An obligation whose `effectiveUntil` has passed is
 * still sitting in the config file, still reads like policy to anyone opening it, and
 * enforces nothing. That is the worst shape a control can have, because the artifact
 * that would tell an operator it is off is the same artifact that says it is on.
 *
 * **A deprecated capability id.** It keeps working through its `supersededBy` alias,
 * which is the point of the alias, right up until the major release that removes it.
 * Surfacing it while it still works is the only moment where fixing it is free.
 *
 * Config-only and read-only, so it costs nothing to run and needs no database. The
 * clock comes from the compliance block's own `now` seam when the host supplied one,
 * so a diagnosis is reproducible against the same instant the engine evaluates.
 */
export function aiCompliancePolicyCheck(
  getCompliance: () => AIComplianceConfig | undefined
): AiDoctorCheck {
  return {
    name: 'ai_compliance_policy',
    description:
      'Reports regulatory-profile drift: obligations whose in-force window has already closed (present in ' +
      'config, enforcing nothing) and capability ids that are deprecated (working today through an alias, ' +
      'gone at the next major).',
    run(): DiagnosisIssue[] {
      const compliance = getCompliance()
      if (!compliance) return []
      const now = readClock(compliance)
      const issues: DiagnosisIssue[] = []

      const expired: string[] = []
      const deprecated: string[] = []
      let inForce = 0

      for (const profile of compliance.profiles) {
        for (const obligation of profile.obligations) {
          if (isInForce(obligation, now)) {
            inForce++
          } else if (obligation.effectiveUntil !== undefined) {
            const until = Date.parse(obligation.effectiveUntil)
            // Only a window that has CLOSED is drift. One that has not opened yet is a
            // scheduled rule, which is the feature working, not a problem to report.
            if (Number.isFinite(until) && now.getTime() >= until) {
              expired.push(`${profile.id}/${obligation.id} (until ${obligation.effectiveUntil})`)
            }
          }
          for (const requirement of obligation.requires) {
            const descriptor = capabilityById(requirement.capability)
            if (!descriptor?.deprecated) continue
            const resolved = resolveCapabilityId(requirement.capability)
            deprecated.push(
              `${profile.id}/${obligation.id} cites ${requirement.capability}, superseded by ` +
                `${resolved?.id ?? descriptor.deprecated.supersededBy}`
            )
          }
        }
      }

      if (expired.length > 0) {
        issues.push({
          code: 'ai_compliance_policy_obligation_expired',
          severity: 'warn',
          message:
            `${expired.length} obligation(s) have an in-force window that already closed and are ` +
            `enforcing nothing: ${expired.slice(0, 5).join('; ')}` +
            `${expired.length > 5 ? `; and ${expired.length - 5} more` : ''}. ` +
            'Remove them, or extend effectiveUntil if the rule is still in force.',
        })
      }

      if (deprecated.length > 0) {
        issues.push({
          code: 'ai_compliance_policy_capability_deprecated',
          severity: 'warn',
          message:
            `${deprecated.length} requirement(s) cite a deprecated capability id. They still resolve ` +
            `through the alias today and will stop at the next major: ${deprecated.slice(0, 5).join('; ')}` +
            `${deprecated.length > 5 ? `; and ${deprecated.length - 5} more` : ''}.`,
        })
      }

      issues.push({
        code: 'ai_compliance_policy_posture',
        severity: 'info',
        message:
          `${compliance.profiles.length} regulatory profile(s) configured, ${inForce} obligation(s) in ` +
          `force at ${now.toISOString()}. Run \`node ace tenant:ai:compliance:capabilities\` for every ` +
          'capability id a profile may cite. This library enforces the mechanisms a profile names; whether ' +
          'they satisfy the regulation remains your determination.',
      })

      return issues
    },
  }
}

/** The compliance block's clock seam, falling back to the wall clock on absence or a throw. */
function readClock(compliance: AIComplianceConfig): Date {
  if (typeof compliance.now !== 'function') return new Date()
  try {
    const value = compliance.now()
    return value instanceof Date && Number.isFinite(value.getTime()) ? value : new Date()
  } catch {
    return new Date()
  }
}
