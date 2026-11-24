import { settleTokens } from '../cost/money.js'
import type { MetricSink, TokenSettleRail } from '../cost/money.js'
import type { CostHold } from '../cost/cost_gate.js'
import type { MeteringRail, QuotaReservation } from '@adonisjs-lasagna/sol/metering'

/**
 * R1 (D13-I1). The provider's token count never exists as a value outside this module, so there
 * is no assignment whose position can be wrong and no argument that can be stale.
 *
 * ## THE DEFECT, AT THREE CONTROL-FLOW REGIONS AND NOT ONE
 *
 * `retrieval_service.ts` copied the dial's token count into a local and read it from a `finally`
 * that ran before the assignment on every failing path:
 *
 *     let embeddedTokens = 0
 *     try {
 *       const embedded = await this.#embedObserved(...)
 *       const used = await use(embedded)        // <- the vector search, which can throw
 *       embeddedTokens = embedded.tokens        // <- never reached when it does
 *       await settleTokens(..., embedded.tokens, ...)
 *     } finally {
 *       await this.deps.quota.release(reservation).catch(() => {})
 *       await cost?.settleAndRelease(embeddedTokens)   // <- settles a billed embed at ZERO
 *     }
 *
 * So a metered embed that happened settled as nothing the moment the post-dial step threw, on BOTH
 * rails: the currency rail metered zero and the token rail never settled at all, releasing the
 * whole worst-case hold for a call the vendor had already charged for. The review found the same
 * shape at `embedding_ingestion_service.ts`, where the report sat after `quota.getLimit` and
 * `store.insert`, and it named one caller of that method; there are two, `ingest` and
 * `runOffloaded`, each with a `finally` of its own.
 *
 * ## WHY A LEDGER AND NOT THREE HOISTED ASSIGNMENTS
 *
 * The altitude is not that one line sits below another. A number observed in one scope is copied
 * into another by convention, and hoisting the three assignments leaves the copy, which is the
 * bug. The review's own prescription was the callback already shipping at
 * `embedding_ingestion_service.ts`, `reportTokens`, and that was rebutted with the review's own
 * evidence: the method taking that callback has the identical defect twenty-two lines later. A
 * callback existing is not the mechanism. The mechanism is that it is invoked by the function
 * owning the dial with no statement in between, and that {@link TokenLedger.settleBoth} has NO
 * PARAMETER to be given the wrong number.
 *
 * ## NOMINAL BY A PRIVATE FIELD RATHER THAN BY A BRANDED SYMBOL
 *
 * R1 asks for a module-private `unique symbol` so that `{ observed(){}, settleBoth(){} }` is not
 * assignable at a call site. A class with a `#private` field is nominal in TypeScript and gets the
 * same property with no cast at all, which matters here because this rail's sibling landed a
 * `declare const` symbol as a runtime key and threw a `ReferenceError` behind a clean typecheck.
 * The class is not exported; `TokenLedger` names its instance type and {@link openTokenLedger} is
 * the only way to get one.
 *
 * ## FAIL POSTURE, AND THE ONE PLACE IT MOVED
 *
 * Fail-closed on recording: a ledger that was `observed` cannot settle anything but the provider's
 * number, and a ledger that was never `observed` settles nothing and releases the whole hold,
 * which is correct because no dial happened.
 *
 * R1 words that second arm as "settles an honest zero". It settles NOTHING, and the difference is
 * a call rather than money: `behavior_retrieval_service.spec.ts` pins "releases the reservation
 * even when the embed fails, counts the error, NEVER SETTLES", and a settle of zero followed by a
 * release of the whole hold is the same outcome through one more round trip. The shipped spec
 * wins; the value the invariant cares about is still never wrong.
 *
 * {@link TokenLedger.settleBoth} wraps BOTH rails in `.catch()`, which closes the second defect
 * the review found: `release` carried `.catch(() => {})` and `settleAndRelease` did not, so a
 * throwing settle inside a `finally` replaced the store error that is the actual diagnosis. The
 * token settle moves from the `try` into this method with it, so it is caught too, and that is a
 * posture change stated rather than slipped in: a settle outage no longer fails a read that
 * already returned its matches. It cannot un-spend the money, and failing the request would lose
 * the read as well.
 */
class EmbedTokenLedger {
  /** The field that makes this type nominal. Nothing outside can satisfy it. */
  #observed: number | null = null

  constructor(
    private readonly deps: {
      readonly rail: TokenSettleRail & Pick<MeteringRail, 'release'>
      readonly tenantId: string
      readonly reservation: QuotaReservation
      readonly cost: CostHold | null
      readonly emit: MetricSink
      /** The metric the caller's own domain counts its tokens under, or null for none. */
      readonly tokenMetric: string | null
    }
  ) {}

  /**
   * Record what the provider reported. Called by {@link dialEmbedding} and nothing else.
   *
   * It takes the whole embed result rather than a number, so the call site cannot pass a number
   * that came from somewhere else: there is no arithmetic between the provider's answer and this.
   */
  observed(result: { readonly tokens: number }): void {
    this.#observed = result.tokens
  }

  /**
   * Settle both rails from what was observed, release whatever is left, and swallow nothing but
   * the settles themselves.
   *
   * No parameter, which is the invariant: `cost?.settleAndRelease(embeddedTokens)` does not
   * compile here, because there is nothing to pass and no `embeddedTokens` to resolve to.
   */
  async settleBoth(): Promise<void> {
    const observed = this.#observed
    if (observed !== null) {
      // Through the token settle choke (Q9), which reads the engine's own `clampedBy` and counts a
      // clamp. Caught here rather than propagating, because this runs in a `finally`.
      await settleTokens(
        this.deps.rail,
        this.deps.tenantId,
        this.deps.reservation,
        observed,
        this.deps.emit
      ).catch(() => {})
      if (this.deps.tokenMetric !== null) {
        try {
          this.deps.emit(this.deps.tenantId, this.deps.tokenMetric, observed)
        } catch {
          /* best-effort: a metric is never load-bearing */
        }
      }
    }
    // Always return the unused hold, whatever happened after the reserve.
    await this.deps.rail.release(this.deps.reservation).catch(() => {})
    // The currency hold settles from the provider's REPORTED input tokens rather than from the
    // estimate: a real number beats a conservative guess the moment one exists, and on a path that
    // never reached the provider it is zero, which is exactly right.
    await this.deps.cost?.settleAndRelease(observed ?? 0).catch(() => {})
  }
}

/** A token count that came from a provider dial, and the two rails it settles against. */
export type TokenLedger = EmbedTokenLedger

/**
 * The sole mint. There is no other way to obtain a {@link TokenLedger}.
 *
 * The class is unexported and carries a private field, so a literal with the right two methods is
 * not assignable at any call site, and `new` is not a spelling available outside this module.
 */
export function openTokenLedger(deps: {
  readonly rail: TokenSettleRail & Pick<MeteringRail, 'release'>
  readonly tenantId: string
  readonly reservation: QuotaReservation
  readonly cost: CostHold | null
  readonly emit: MetricSink
  readonly tokenMetric: string | null
}): TokenLedger {
  return new EmbedTokenLedger(deps)
}
