import type { RefusalPermanence } from '../middleware/unpublished/tenant_lifecycle_disposition.js'

/**
 * LIF-01's command transport map: a permanent refusal and a retryable one leave by DIFFERENT non-zero
 * exits, so a shell can tell "this tenant will never serve" from "ask again".
 *
 * The two codes are 3 and 4 rather than 1, because 1 is what every thrown error already leaves with
 * and a wrapper cannot distinguish a refused tenant from a crash on it. They are deliberately above
 * 2, which `20-execution.md`'s guards use for a refusal to run at all, so an operator reading an exit
 * code in a log has three distinguishable things rather than two.
 *
 * LIKE THE JOB MAP, IT HAS NO CALLER UNTIL LIF-02. `job_refusal.ts` carries the argument for why that
 * ordering is the plan's and not an oversight, and the same admission applies here: if a later reader
 * finds this unread, it is a defect rather than a design.
 */
export type CommandRefusalOutcome = {
  /** Distinct per permanence on purpose. A single non-zero exit is the information this map exists to add. */
  readonly exitCode: 3 | 4
  /** What the command prints. The reason is appended by the caller, which has the tenant in hand. */
  readonly summary: string
}

export const COMMAND_REFUSAL: Record<RefusalPermanence, CommandRefusalOutcome> = {
  permanent: {
    exitCode: 3,
    summary: 'this tenant will not serve until an operator changes its state',
  },
  retryable: {
    exitCode: 4,
    summary: 'this tenant is not ready yet and may be in a few moments',
  },
}
