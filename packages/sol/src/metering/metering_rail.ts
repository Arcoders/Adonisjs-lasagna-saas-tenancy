import type { TenantModelContract } from '../types/contracts.js'
import type { LimitOutcome, QuotaReservation, SettleOutcome, UsageOutcome } from './types.js'

/**
 * MTR-04: the quota rail sol publishes and does not implement.
 *
 * ## The risk is named before the interface, because it is the same shape as a known failure
 *
 * A contract in the kernel with no implementation behind it is exactly `LasagnaCapabilities`,
 * which is declared empty and has no first-party provider, and `02-boundary.md` is explicit that
 * repeating it would be the second one. `14-metering.md`'s honesty bound names the three things
 * that distinguish this contract from that one, and all three are facts rather than intentions.
 * There is a runtime parser beside the type rather than only types, which is MTR-02 and it ships
 * in this directory. There are named consumers on day one, which is what the `@consumers` lines
 * below declare and what BND-02's gate resolves. And if those turn out not to be enough, the
 * fallback is written down: move the contract into the quotas satellite and accept that `ai`,
 * `billing` and `conto` peer-depend on it, which `02-boundary.md` section 4 argues is a second
 * kernel nobody designed.
 *
 * ## What it replaces
 *
 * Three structural interfaces, each a private guess at the same shape: one in `packages/ai`, one
 * in Conto's design, and one billing would have written. They were read from three sources and
 * never compiled against one another. The AI's five seams are now projections of this interface
 * through `Pick`, which keeps each service declaring only what it needs while making a drift
 * impossible: a seam cannot name a method this contract does not have, and it cannot disagree
 * about a signature it does not restate.
 *
 * ## Sol implements none of it and calls it from nowhere
 *
 * The engine is 754 lines of good accounting and it left with `02-boundary.md`'s decision: atomic
 * Lua check-and-increment, a watermark-native settle, a rolling UTC-day counter with a 48 hour TTL
 * so the previous day's key survives, a snapshot fallback, and a resilience policy on every store
 * touch. None of that is in question and none of it is here. What is here is the seven-field
 * interface between it and its three consumers, which is what nobody owned.
 */

// @consumers @adonisjs-lasagna/quotas packages/quotas/src/quota_service.ts
// @consumers @adonisjs-lasagna/ai packages/ai/src/gateway/cost_gate.ts

/**
 * The shape of the contract, moved only when the SHAPE moves.
 *
 * It is allowed to lag the quotas package's own version and that is section 7's decision 3: the
 * engine's version moves whenever the engine does, which is most releases, and a contract version
 * that tracked it would tell a consumer nothing. What a consumer wants to know is whether the five
 * signatures it compiled against are the five it is calling.
 */
export const METERING_CONTRACT_VERSION = 1

/**
 * Hold, reconcile and read a tenant's budget. Implemented by the quotas satellite, consumed by
 * `ai`, and by `billing` and `conto` when they arrive.
 *
 * Every method answers a verdict rather than a sentinel, which is MTR-01, MTR-03, MTR-06 and
 * MTR-07 in one place: a provider whose `getUsage` returns `Promise<number>` does not satisfy this
 * interface and fails where it is registered, which is the type error those blocks' mutants rely
 * on. `release` is the exception and its docblock says so.
 */
export interface MeteringRail {
  /**
   * Hold `worstCase` against the tenant's budget and against the operator ceiling, both or
   * neither, and answer the handle `settle` and `release` reconcile.
   *
   * Throws when either budget refuses, and throws whatever the provider's failure posture raises
   * for a store it could not reach, which on this path is fail-closed by `02-boundary.md`: a cost
   * gate that cannot reach a meter refuses the request rather than admitting it unmetered, because
   * admitting unmetered work turns an uninstalled dependency into free inference.
   *
   * A quota the host's plans do not define at all is refused here rather than held inertly, which
   * is MTR-06's posture on the reserve path.
   */
  reserve(tenant: TenantModelContract, quota: string, worstCase: number): Promise<QuotaReservation>

  /**
   * Reconcile a hold against what was really used, where `cumulativeUsed` is the TOTAL so far for
   * this reservation and not a delta, so it only grows across a stream.
   *
   * It answers what it did. A hold the store already reaped is `reaped` and not a settle of zero,
   * and a settle the store refused is `unavailable` and not a commit of zero. The posture on this
   * path is fail-open, which means the request is not failed; it has never meant that the caller
   * is told nothing happened.
   */
  settle(reservation: QuotaReservation, cumulativeUsed: number): Promise<SettleOutcome>

  /**
   * Return the unused remainder of a hold and drop it, answering how much was freed.
   *
   * Idempotent: a second call finds no hold and frees zero, so a streaming `finally` is safe under
   * a double abort where a client disconnect and a timeout both fire.
   *
   * THIS IS THE ONE METHOD ON THE RAIL THAT ANSWERS TWO STATES WITH ONE VALUE, and it is named
   * rather than hidden. A release that freed nothing and a release that could not reach the store
   * both answer `0`, which is the conflation MTR-03 removed from `settle` and MTR-07 removed from
   * `getUsage`. `14-metering.md` gives `release` no outcome union, so closing it here would be
   * inventing an invariant rather than executing one, and the cost is bounded in a way the other
   * two were not: a hold's own TTL reclaims an unreleased remainder, so an unreported failure here
   * delays budget coming back and never admits work.
   */
  release(reservation: QuotaReservation): Promise<number>

  /**
   * What ceiling a quota has on this tenant's plan, and whether the name is one the host defines
   * at all.
   *
   * Sol can only make `unknown-quota` EXPRESSIBLE and refuse a provider that cannot express it.
   * Measuring a name against the set this host defines needs the plan definitions, and
   * `11-config-boot.md`'s CFG-03 moved those out of sol's config type, so the derivation belongs
   * to whichever package holds them. That is the weaker of MTR-06's two halves and it is stated
   * here in those words rather than implied by the signature.
   */
  getLimit(tenant: TenantModelContract, quota: string): Promise<LimitOutcome>

  /**
   * What this tenant has used of a quota.
   *
   * A counter the store holds no key for is `read` with `value: 0`, because usage is defined as
   * the counter's value and an unwritten counter is zero. A store that could not be reached is
   * `unavailable`, and the two stopped sharing a representation, which is MTR-07 and the ledger's
   * one critical row that no invariant touched.
   */
  getUsage(tenant: TenantModelContract, quota: string): Promise<UsageOutcome>
}
