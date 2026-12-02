import type { WormWriteScope } from '../worm_write_scope.js'

/**
 * What the chain writers constructed in this process were given as their tenancy-scope seam, so
 * WRM-07's doctor line has a subject.
 *
 * WHY A REPORT AND NOT A REGISTRY, which is the half of WRM-07's doctor clause this tree had to
 * answer for itself. The invariant says the doctor "reports whether the registered writer's seam is
 * `solActiveScope` by reference identity", and nothing registers a writer with sol: `WormLedgerWriter`
 * is published and a host constructs it, `packages/sol/src` holds no `new WormLedgerWriter` anywhere,
 * and the only constructions in the repository are in its own spec. Building a registry to give the
 * doctor something to read would be a container binding whose only consumer is the report that reads
 * it, which is the R4 shape one layer up. So the writer reports what it was handed, the way
 * `isolation/unpublished/runtime_role_report.ts` reports what the isolation boot saw, and this module
 * imports NOTHING so the writer's own module graph does not grow a dependency on the scope reader it
 * must stay independent of.
 *
 * THE COMPARISON IS NOT MADE HERE, DELIBERATELY. Judging a seam means naming `solActiveScope`, which
 * imports `scoping.ts` and `tenancy.ts`, and importing that from the writer's graph is exactly the
 * benign import cycle `f64dc91` created and removed at the root one commit ago. The doctor check does
 * the comparison, because it already holds both ends and because that is where the answer is read.
 *
 * THREE ANSWERS AND NOT TWO, which is the distinction `runtime_role_report.ts` keeps and the reason
 * this is not a boolean. `undefined` means no chain writer was constructed in this process, which is
 * the ordinary state of a bare script and a finding in a serving one; it is not the same as a host
 * that wired its own seam, and rendering "nothing to report" for a process that never looked would
 * publish a measurement nobody made.
 *
 * THE SET IS CAPPED AND THE OVERFLOW IS COUNTED. A writer is a container singleton, so the honest
 * expectation is one, and holding seam references for a host that constructed one per request would
 * be a leak in a diagnostic. Eight distinct seams is far past anything a correct host does; past
 * that the references are dropped and `dropped` says how many, so the doctor reports a number it
 * could not inspect rather than a clean set it does not have.
 */
const CAP = 8

const observed: { seams: Set<() => WormWriteScope>; total: number; dropped: number } = {
  seams: new Set(),
  total: 0,
  dropped: 0,
}

/** Record one writer's seam. Called from `WormLedgerWriter`'s constructor and nowhere else. */
export function recordWormWriterSeam(seam: () => WormWriteScope): void {
  observed.total += 1
  if (observed.seams.has(seam)) return
  if (observed.seams.size >= CAP) {
    observed.dropped += 1
    return
  }
  observed.seams.add(seam)
}

/** What this process saw, or `undefined` when no chain writer was constructed in it. */
export function observedWormWriterSeams():
  | {
      readonly seams: readonly (() => WormWriteScope)[]
      readonly total: number
      readonly dropped: number
    }
  | undefined {
  if (observed.total === 0) return undefined
  return { seams: [...observed.seams], total: observed.total, dropped: observed.dropped }
}

/**
 * Test-only: forget what this process saw. It exists because the report is process-wide state and a
 * spec asserting the `undefined` answer cannot reach it once any other spec in the same runner has
 * constructed a writer, which is the same reason `boot/tenancy_seam.ts` carries
 * `__configureTenancyForTests` beside the singletons it clears.
 */
export function __resetWormSeamReportForTests(): void {
  observed.seams = new Set()
  observed.total = 0
  observed.dropped = 0
}
