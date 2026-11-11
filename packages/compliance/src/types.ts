import type { Database } from '@adonisjs/lucid/database'
import type { MultitenancyConfig } from '@adonisjs-lasagna/sol/types'

/**
 * The vocabulary of a compliance posture control. Carried from the frozen kernel's
 * `src/services/compliance/types.ts`, which is a `departs` row of `CARRY-MANIFEST.md` naming
 * this package, with one change: `MultitenancyConfig` is imported from sol's published
 * `/types` rather than from a sibling path inside the kernel.
 */

/**
 * What a control reports after inspecting runtime posture. `satisfied` means the system
 * already meets the expectation, `action-needed` means a concrete remediation step remains
 * for the host, and `info` is advisory and carries no pass or fail judgement.
 */
export type ControlStatus = 'satisfied' | 'action-needed' | 'info'

/**
 * Everything a control needs in order to introspect posture: the resolved runtime config and
 * a Lucid `Database` handle. They are PASSED IN rather than reached for out of the container,
 * which is what keeps each `detect()` testable against doubles and keeps this module
 * importable by a process that has not booted an app.
 */
export interface ComplianceContext {
  config: MultitenancyConfig
  db: Database
}

/**
 * What a control's `detect()` returns. `evidence` is the auditable fact, what the system
 * actually shows right now, and `hostResponsibility` is the part that stays the host
 * application's job even when the control is satisfied, which is the field that stops a green
 * report from reading as a compliance certificate.
 */
export interface ControlDetection {
  status: ControlStatus
  /** What the system actually shows right now, as an auditable fact. */
  evidence: string
  /** What stays the host's job even when this control is satisfied. */
  hostResponsibility: string
  /** A concrete next step, when the status is `action-needed`. */
  remediation?: string
}

/**
 * One posture control.
 *
 * `frameworks` are namespaced tokens of the form `<framework>:<ref>`, as in `gdpr:art30` or
 * `soc2:CC7.2`, so one control maps to several frameworks at once and a run can filter by
 * framework without the logic being duplicated per framework.
 *
 * THIS IS THE TYPE THE AI SATELLITE BINDS TO, at two sites, and it is the reason this package
 * exists before the rest of its own wave: `generated_controls.ts` builds an array of these
 * from the host's obligation profile, and `ai_compliance_controls.ts` declares four of them
 * directly.
 */
export interface ComplianceControl {
  readonly id: string
  readonly title: string
  readonly frameworks: string[]
  detect(ctx: ComplianceContext): Promise<ControlDetection> | ControlDetection
}

/**
 * A fully evaluated control as it appears in a report: the raw detection plus the control's
 * own identity, so every row carries the id, title and framework tokens it was produced
 * under and a reader never has to join it back against the registry.
 */
export interface ControlResult extends ControlDetection {
  id: string
  title: string
  frameworks: string[]
}

/** The aggregated outcome of a run: one result per control that ran, and a tally. */
export interface ComplianceReport {
  controls: ControlResult[]
  totals: { satisfied: number; actionNeeded: number; info: number }
}

/**
 * Which controls a run executes. `framework` matches the token prefix, so `gdpr` selects
 * every control carrying a `gdpr:` token; `controls` restricts the run to named ids. With
 * neither, every registered control runs.
 */
export interface ComplianceRunOptions {
  /** A token prefix such as `soc2`, `gdpr`, `iso` or `hipaa`, or `all`, which is the default. */
  framework?: string | undefined
  /** Run only the named control ids. */
  controls?: string[] | undefined
}
