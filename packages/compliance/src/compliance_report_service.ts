import type {
  ComplianceContext,
  ComplianceControl,
  ComplianceReport,
  ComplianceRunOptions,
  ControlResult,
} from './types.js'

/** How a run obtains its context when the caller does not hand one in. */
export type ComplianceContextResolver = () => Promise<ComplianceContext>

/** The message a run refuses with when it has no context and no override. */
export const NO_CONTEXT_MESSAGE =
  'ComplianceReportService.run() has no context: pass one, or construct the service with a ' +
  'resolveContext seam. A posture report cannot be produced without the config and database ' +
  'handle its controls introspect, and an empty report would read as a clean one.'

/**
 * The registry of compliance posture controls, and the run that reports them.
 *
 * WHAT IT IS FOR, in the only sentence that matters here: a satellite registers its own
 * controls in its provider's `boot()`, so the posture report stays current as the ecosystem
 * grows without anybody editing this file. The AI satellite is the first caller and it
 * registers five of them, four declared directly and one array generated from the host's
 * obligation profile.
 *
 * TWO CHANGES FROM THE FROZEN BODY, both for the same reason. The kernel's version imported
 * `@adonisjs/core/services/app` and `@adonisjs/lucid/database` as VALUES in its module body
 * and resolved the context out of the container inside `run`, which makes the module
 * unimportable by a process that has not booted an app. Here the context arrives through a
 * seam, so this module imports nothing but its own types, and `run` REFUSES when it has
 * neither a seam nor an override instead of reaching for a container that may not exist.
 *
 * The refusal is the second change and it is a posture decision rather than a port. A run
 * with no context could have returned an empty report, and an empty report has
 * `totals.actionNeeded === 0`, which is indistinguishable from a host that is fully
 * compliant. That is the absence-as-a-value shape this repository is named after, so it
 * throws.
 */
export class ComplianceReportService {
  readonly #controls = new Map<string, ComplianceControl>()
  readonly #resolveContext: ComplianceContextResolver | undefined

  constructor(seams: { resolveContext?: ComplianceContextResolver } = {}) {
    this.#resolveContext = seams.resolveContext
  }

  /**
   * Register a control. Keyed by `id`, so registering the same id twice REPLACES rather than
   * duplicating: a report with one control listed twice would double-count it in the tally.
   */
  register(control: ComplianceControl): this {
    this.#controls.set(control.id, control)
    return this
  }

  unregister(id: string): this {
    this.#controls.delete(id)
    return this
  }

  has(id: string): boolean {
    return this.#controls.has(id)
  }

  list(): ComplianceControl[] {
    return [...this.#controls.values()]
  }

  /**
   * Run the selected controls and aggregate their results.
   *
   * `ctxOverride` lets a caller run the registry against a doubled context, which is how
   * every spec here reaches it, and is also the path a later wave's ace command will not need
   * once the provider's resolver is wired.
   *
   * A CONTROL THAT THROWS BECOMES `action-needed` AND NOT AN OMISSION. A posture check that
   * could not run is not a posture check that passed, and dropping it from the report would
   * make a broken control look like one fewer thing to fix.
   */
  async run(
    options: ComplianceRunOptions = {},
    ctxOverride?: ComplianceContext
  ): Promise<ComplianceReport> {
    const framework = (options.framework ?? 'all').toLowerCase()
    const selected =
      options.controls && options.controls.length > 0 ? new Set(options.controls) : null

    const controls = [...this.#controls.values()].filter((control) => {
      if (selected) return selected.has(control.id)
      if (framework === 'all') return true
      return control.frameworks.some((token) => token.split(':')[0] === framework)
    })

    const ctx = ctxOverride ?? (await this.#context())

    const results: ControlResult[] = []
    const totals = { satisfied: 0, actionNeeded: 0, info: 0 }

    for (const control of controls) {
      const detection = await this.#detect(control, ctx)
      const result: ControlResult = {
        id: control.id,
        title: control.title,
        frameworks: control.frameworks,
        ...detection,
      }
      results.push(result)

      if (result.status === 'satisfied') totals.satisfied += 1
      else if (result.status === 'action-needed') totals.actionNeeded += 1
      else totals.info += 1
    }

    return { controls: results, totals }
  }

  async #context(): Promise<ComplianceContext> {
    if (this.#resolveContext === undefined) throw new Error(NO_CONTEXT_MESSAGE)
    return this.#resolveContext()
  }

  async #detect(control: ComplianceControl, ctx: ComplianceContext) {
    try {
      return await control.detect(ctx)
    } catch (error: unknown) {
      const why = error instanceof Error ? error.message : String(error)
      return {
        status: 'action-needed' as const,
        evidence: `The control threw while checking posture: ${why}`,
        hostResponsibility: 'Investigate why this posture check could not run.',
      }
    }
  }
}

/**
 * The default binding the frozen service declared, restored on 2026-12-06. The reimplementation of
 * 2026-11-11 kept the class under its own name and dropped the default, and nothing recorded the
 * loss: rule 7 of `scripts/check-satellite-carried-diff.mjs` filtered the name `default` out of the
 * frozen declarations, so the row's census read `dropped: []` for the one name every frozen consumer
 * of this module imports. Here that consumer is `src/commands/tenant_compliance_report.ts`, a
 * pending row of wave 10 whose frozen body opens `import ComplianceReportService from` this path, so
 * without this line a `carried` row of it does not compile.
 *
 * It adds no published surface. The package barrel reaches this module with `export *`, which does
 * not re-export a default binding, and that is MFT-07's own measured finding rather than an
 * assumption made here.
 */
export default ComplianceReportService
