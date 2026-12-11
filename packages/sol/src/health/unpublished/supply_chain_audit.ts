/**
 * Pure supply-chain audit helpers for the `lasagna:health-check` command.
 * The command shells `npm audit --json` and reads each installed satellite's
 * package.json; these functions turn that raw data into a report. Kept pure (no
 * fs, no child_process) so they CAN be unit-tested directly.
 *
 * AND THAT SENTENCE USED TO SAY "so they ARE unit-tested directly", WHICH WAS FALSE FOR THE WHOLE
 * LIFE OF THIS FILE. Measured on 2026-12-11: no spec in `packages/sol/tests` named this module, and
 * `parseNpmAudit` had exactly one caller anywhere, `commands/health_check.ts`. Nothing had ever
 * executed it, which is how the defect repaired below survived in the function this file exists to
 * keep testable. What covers it today is `commands/health_check.spec.ts`, by drag through the
 * command, which is the weaker of the two arrangements and is what there is. The correction is left
 * here rather than deleted because a purity claim whose stated purpose is testability, in a file with
 * no test, is this package's own R4 shape in one sentence.
 */

export type Severity = 'info' | 'low' | 'moderate' | 'high' | 'critical'

const SEVERITY_ORDER: readonly Severity[] = ['info', 'low', 'moderate', 'high', 'critical']

export interface AuditAdvisory {
  name: string
  severity: string
  title: string
}

export interface AuditReport {
  total: number
  bySeverity: Record<Severity, number>
  advisories: AuditAdvisory[]
}

function num(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
}

/**
 * Whether `value` is an object this module can read fields off, as a GUARD rather than a coercion.
 *
 * `asRecord` above answers `{}` for anything else, which is right where a missing field means zero
 * and wrong where it means "there was no field", and the difference between those two is the defect
 * {@link parseNpmAudit} was repaired for.
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/**
 * Parse `npm audit --json` (npm v7+ shape) into a report, or answer null when the body is not a
 * report at all.
 *
 * THE RETURN WAS WIDENED ON 2026-12-11 AND THE DOCBLOCK IT REPLACES NAMED THE DEFECT AS A FEATURE.
 * It said this function is "tolerant of a missing or partial object (returns zeros)", and that
 * tolerance is the R6 fold itself: npm REFUSES to audit a project with no lockfile, exiting non-zero
 * and printing a body whose only key is `error`, and the zeros returned for that body made
 * `lasagna:health-check` print `npm audit: 0 advisory(ies)` and exit 0 over an audit that never ran,
 * in the one command whose purpose is to notice risk and which doubles as a CI gate. The command
 * already carried the honest arm, a warning when its parse answers null, and could not reach it,
 * because `AuditReport` had no room for an absence to travel in.
 *
 * TWO SHAPES ANSWER NULL AND THEY ARE DISTINCT CAUSES, kept as separate lines so a reader sees both.
 * A body carrying `error` is npm declining, which is the common case and the one that shipped. A body
 * with no `metadata.vulnerabilities` RECORD is some other output entirely, and refusing it rests on a
 * measured fact rather than caution: a real report always carries that field, observed on 2026-12-11
 * against this repository's own tree, where `npm audit --json` answered `auditReportVersion`,
 * `vulnerabilities` and `metadata.vulnerabilities` with eighteen advisories. Reading an unrecognised
 * shape as zero advisories would be this same defect one npm version later.
 *
 * A REPORT OF GENUINE ZEROS IS STILL A REPORT, which is why what is read is the PRESENCE of that
 * record and never the size of its numbers: a clean tree carries it with every count at zero, and
 * that has to stay distinguishable from a tree nobody audited.
 */
export function parseNpmAudit(raw: unknown): AuditReport | null {
  if (!isRecord(raw)) return null
  if ('error' in raw) return null
  const metaRaw = isRecord(raw.metadata) ? raw.metadata.vulnerabilities : undefined
  if (!isRecord(metaRaw)) return null

  const obj = raw
  const meta = metaRaw
  const bySeverity: Record<Severity, number> = {
    info: num(meta.info),
    low: num(meta.low),
    moderate: num(meta.moderate),
    high: num(meta.high),
    critical: num(meta.critical),
  }
  const summed = SEVERITY_ORDER.reduce((sum, sev) => sum + bySeverity[sev], 0)
  const total = num(meta.total) || summed

  const advisories: AuditAdvisory[] = []
  const vulns = obj.vulnerabilities
  if (vulns && typeof vulns === 'object') {
    for (const [name, entry] of Object.entries(vulns as Record<string, unknown>)) {
      const v = asRecord(entry)
      const severity = typeof v.severity === 'string' ? v.severity : 'unknown'
      const via = Array.isArray(v.via)
        ? v.via.find(
            (x) =>
              x && typeof x === 'object' && typeof (x as Record<string, unknown>).title === 'string'
          )
        : undefined
      const title = via ? String((via as Record<string, unknown>).title) : ''
      advisories.push({ name, severity, title })
    }
  }
  return { total, bySeverity, advisories }
}

/**
 * Count vulnerabilities at or above a severity threshold, the number a caller
 * uses to decide the command's exit code (a supply-chain gate should fail on a
 * `high`/`critical`, not on informational advisories).
 */
export function countAtOrAbove(report: AuditReport, threshold: Severity): number {
  const min = SEVERITY_ORDER.indexOf(threshold)
  return SEVERITY_ORDER.slice(min).reduce((sum, sev) => sum + report.bySeverity[sev], 0)
}

/**
 * True when a package.json declares an install lifecycle script
 * (`preinstall` / `install` / `postinstall`): the vector `--ignore-scripts`
 * blocks. A satellite with one is flagged so the operator installs it with
 * `--ignore-scripts` and reviews the script.
 */
export function hasInstallScripts(scripts: unknown): boolean {
  const s = asRecord(scripts)
  return ['preinstall', 'install', 'postinstall'].some(
    (key) => typeof s[key] === 'string' && (s[key] as string).length > 0
  )
}
