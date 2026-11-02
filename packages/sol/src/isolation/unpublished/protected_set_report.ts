import type { Plane } from '../../types/isolation_kind.js'
import { ISOLATION_PLANES } from '../../types/isolation_kind.js'
import type { RowScopeBackstopResult } from './verify_row_scope_backstop.js'

/**
 * What ISO-05 calls `guard.rls_protected_set`: the per-plane count of derived relations, recorded at
 * boot so an empty subject and a fully protected one are two observable states rather than one
 * silence.
 *
 * IT IS A METRIC AND NOT AN ISTHMUS REGISTRY ROW, and that is a divergence from ISO-05's own words
 * rather than a reading of them. The invariant calls it "a registered guard under discipline rule 6",
 * and rule 6 is a disjunction: "every new outcome is a named-constant METRIC or a registered guard".
 * This outcome is the first arm, and it was measured against the second before being written here.
 * `emitIsthmusEvent`'s own contract is "record a guard trip: bump the counters, then dispatch the
 * public `IsthmusGuardTripped` event... call it on the line BEFORE the guard's throw". A count emitted
 * on every healthy boot through that machinery would do three things, and each is worse than the
 * silence it replaces: it would increment `multitenancy_isthmus_rejected_total` on clean boots, so
 * the counter an operator reads to find rejections stops meaning rejections; it would dispatch
 * `IsthmusGuardTripped` to every subscriber on every boot; and it would consume the severity's shared
 * fixed dispatch window, which is the suppression class `dispatchPolicy: 'count-only'` exists for.
 * The isthmus counters also carry no per-plane label, which is the one thing this outcome has to say.
 *
 * `06-isolation.md` is internally consistent about this even while using the other word: it says of
 * the sibling emission beside this one that "that emission is a report and not a refusal". A report
 * is a metric here. The name `guard.rls_protected_set` is kept in the DESIGN's prose and is not
 * claimed as an isthmus id, and nothing in `ISTHMUS_REGISTRY` names it, so a reader grepping for it
 * finds this file.
 *
 * WHY IT IS A MODULE-LEVEL RECORD, which is the shape the pool's own reporting already uses. The
 * derivation happens once, in the provider's `boot`, and the Prometheus scrape and the doctor both
 * run much later on a different stack. Re-deriving on each scrape would read the registry and the
 * ledger again, so a model registered after boot would change a number boot refused on, and the
 * scrape would then disagree with the refusal that let the process start. What boot derived is the
 * fact worth reporting, so it is what is stored.
 */

export interface ProtectedPlaneStat {
  readonly plane: Plane
  /** How many relations ISO-05 derived for this plane. Zero is a value and not an absence. */
  readonly relations: number
  /** Whether the active driver walls this plane with a row predicate. */
  readonly rowScope: boolean
  /**
   * Whether the plane's `installedBy` migration is in the applied-migration ledger.
   *
   * `rowScope` true with `armed` false is the posture ISO-09's default install later refuses: the
   * plane's wall is a row predicate and the policies that implement it were never created.
   */
  readonly armed: boolean
}

/**
 * The boot-derived report, or `undefined` before boot has derived one.
 *
 * `undefined` is NOT an empty report, and keeping them apart is the whole reason this accessor can
 * return it. A scrape that ran before the provider's boot finished, or in a process that never booted
 * sol, has no answer, and rendering a count of zero for it would publish "no relation is protected"
 * as a measurement nobody made. That conflation is the R6 shape, and 39 of the old core's defects are
 * instances of it.
 */
let report: readonly ProtectedPlaneStat[] | undefined

/** Record what boot derived. Called once, from the isolation installer's `boot`. */
export function recordProtectedSet(result: RowScopeBackstopResult): void {
  report = ISOLATION_PLANES.map((plane) => ({
    plane,
    relations: result.countByPlane.get(plane) ?? 0,
    rowScope: result.armedPlanes.includes(plane) || result.unarmedPlanes.includes(plane),
    armed: result.armedPlanes.includes(plane),
  }))
}

/** What boot derived, or `undefined` when nothing has. See the note on {@link report}. */
export function protectedSetReport(): readonly ProtectedPlaneStat[] | undefined {
  return report
}

/** Test seam: forget the recorded report so a spec starts from the pre-boot state. */
export function __resetProtectedSetForTests(): void {
  report = undefined
}
