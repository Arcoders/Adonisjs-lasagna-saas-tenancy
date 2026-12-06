import { BaseEvent } from '@adonisjs/core/events'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'

/**
 * The event dispatched when a tenant breaches one of its configured usage quotas. It carries the
 * offending tenant model with the quota name, the limit the plan allows, the usage recorded before
 * the attempt and the value that triggered the breach, so a listener can report the overage
 * without re-reading what the rail already knew.
 *
 * WHAT THE LANDED RAIL DOES INSTEAD IS THROW, WHICH IS WHY NOTHING HERE DISPATCHES THIS CLASS. A
 * refused reservation raises sol's `QuotaExceededException` from `@adonisjs-lasagna/sol/metering`
 * and the caller handles it on the spot. An event is the opposite posture: it tells somebody else,
 * later, and refuses nothing. Both are wanted, the throw for the caller and the event for the
 * fleet, and only the throw landed on 2026-11-11. The class is here so that the dispatch, when it
 * is wired, is a wiring decision over a shape already agreed rather than a new vocabulary.
 */
export default class TenantQuotaExceeded extends BaseEvent {
  constructor(
    readonly tenant: TenantModelContract,
    readonly quota: string,
    readonly limit: number,
    readonly current: number,
    readonly attempted: number
  ) {
    super()
  }
}
