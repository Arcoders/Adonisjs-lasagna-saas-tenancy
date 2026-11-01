import type { RefusalPermanence } from '../../middleware/unpublished/tenant_lifecycle_disposition.js'

/**
 * LIF-01's job transport map: permanent means dead-letter, retryable means the queue's own backoff.
 *
 * IT HAS NO CALLER UNTIL LIF-02, AND THAT IS THE ORDERING RATHER THAN AN OVERSIGHT. A control nobody
 * reads is R4, the shape sixty per cent of the old core's defects fall into and the one this design
 * exists to make unspellable, so a map landing unread is worth saying out loud. `07-lifecycle.md`
 * section 4 argues the order it lands in: LIF-02 makes `driver.connect` unreachable from outside the
 * isolation module, and landing that first forces ten background sites to invent a transport mapping
 * in the same commit in order to compile, under exactly the time pressure that produced the gap. So
 * the vocabulary and the maps land first, LIF-02 lands next in the same wave, and this map is unread
 * for one commit by design. If a later reader finds it still unread, that is a defect and this
 * paragraph is where it is admitted.
 *
 * WHY `deadLetter` IS A VERDICT AND NOT AN ACTION. The map says what should happen and the job runner
 * does it, because the two queues sol supports do it differently and a map that called into one of
 * them would be a map with a dependency. The runner's own LIF-02 work is where the call lands.
 */
export type JobRefusalOutcome = {
  /** `dead-letter` never runs again without an operator; `retry` goes back with the queue's backoff. */
  readonly disposal: 'dead-letter' | 'retry'
  /**
   * Whether the refusal is worth an operator's attention now. A suspended tenant whose jobs keep
   * arriving is a host configuration problem and a provisioning one is a race that resolves itself,
   * which is the difference this field carries so the runner does not have to read the reason.
   */
  readonly alert: boolean
}

export const JOB_REFUSAL: Record<RefusalPermanence, JobRefusalOutcome> = {
  permanent: { disposal: 'dead-letter', alert: true },
  retryable: { disposal: 'retry', alert: false },
}
