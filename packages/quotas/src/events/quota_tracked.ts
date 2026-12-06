import { BaseEvent } from '@adonisjs/core/events'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'

/**
 * The event a metered rail dispatches when a tenant's usage of one quota moves, carrying the
 * tenant, the quota name, the amount and the new total, so a listener can report usage without
 * re-reading the counter the rail just wrote.
 *
 * NOTHING DISPATCHES IT, AND THE FLAG THAT WOULD TURN IT ON IS DELIBERATELY ABSENT. The frozen
 * docblock named `QuotaService.track` and `QuotaService.consume` as the dispatchers and
 * `config.plans.emitTracked` as the switch. The landed rail is `reserve`, `settle` and
 * `release`: `track` never landed and `consume` is a DECLARED drop in that row's census.
 * `src/types.ts` leaves `emitTracked` out and says so where it is written, and adding the field
 * with no dispatcher would be a published config field with no reader, which
 * `scripts/check-config-has-reader.mjs` refuses by name. So the switch arrives with the dispatch
 * rather than with the class.
 *
 * AND THE SUBSCRIBER THE FROZEN PROSE PROMISED IS NOT HERE AT ALL. It named a `BillingService`
 * filtering by `config.billing.usageMapping` and batch-reporting to Stripe meters. Billing is
 * deferred by the user's decision of 2026-10-31: there is no such service and no such config block
 * in this repository, so that sentence sent a reader to a tree that does not exist.
 */
export default class QuotaTracked extends BaseEvent {
  constructor(
    readonly tenant: TenantModelContract,
    readonly quota: string,
    readonly amount: number,
    readonly newTotal: number
  ) {
    super()
  }
}
