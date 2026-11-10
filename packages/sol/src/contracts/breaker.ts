/**
 * CTR-02's breaker contract: what sol promises about per-tenant fail-fast, and it imports NOTHING.
 *
 * THE SECOND FILE IN `src/contracts/`, after the tracer, and the first one with a real library
 * underneath it. The tracer's correction of 2026-09-14 removed its third party entirely, so the
 * two-file split landed there with nothing to police. Here it lands with its subject: `opossum` is
 * named by exactly one file in this package, `src/adapters/breaker_opossum.ts`, behind a lazy
 * `import()` with a `.catch(() => null)`, and this file is what the rest of sol depends on instead.
 *
 * WHAT THE OLD SURFACE HANDED OVER AND THIS ONE DOES NOT. `CircuitBreakerService.getCircuit` was
 * declared `(tenantId: string): CircuitBreaker`, where `CircuitBreaker` is opossum's own class, and
 * that declaration is the mutant CTR-02 names. Measured before removing it: NOTHING outside the
 * service called it. Its one caller was the service's own `run`, at what was line 268 of the carried
 * body. So the type that made this contract necessary left on a method nobody consumed, which is why
 * swapping a 350-line service for an interface costs its nine importers a rename and not a rewrite.
 *
 * AND THE LEAK WAS INVISIBLE TO THE GATE THAT EXISTS TO SEE IT, which is the measurement worth
 * keeping. ABI-03's scan judges the nineteen goldens, and the service was declared under
 * `src/observability/unpublished/`, so no golden ever carried an opossum identifier and
 * `abi-foreign-types.json` has no row to empty. What forces the boundary for the breaker is
 * therefore the two-file split plus CTR-01's undeclared-specifier rule, and not the golden scan,
 * exactly as the tracer's correction says of its own case for a different reason. The published
 * binding this contract gains, `observability/breaker.ts`, is what finally gives ABI-03 a subject
 * here: from now on a third-party type on this surface is a golden diff.
 *
 * THE STATES ARE A CLOSED ARRAY, and the reason is a defect rather than a convention. The old
 * exporter rendered the state gauge as `CIRCUIT_STATE_VALUE[m.state] ?? 0` over a
 * `Record<string, number>`, and `0` is the value of `CLOSED`, so a state the map did not know was
 * scraped as a healthy breaker. That is `01-diagnosis.md`'s R6 shape on the operator's own
 * dashboard: an absence folded into a real answer. A `Record<CircuitState, number>` over the array
 * below is total, so the `??` is gone and a fourth state would fail to compile in the renderer
 * rather than read as healthy.
 */

/**
 * Every state a tenant's breaker can report, closed so a renderer over it can be total.
 *
 * The order is the severity order a gauge wants, which is why `CLOSED` is first: the exporter's
 * `Record` maps them to 0, 1 and 2 in this order, and an operator reading the gauge reads rising
 * numbers as a worsening tenant.
 */
export const CIRCUIT_STATES = ['CLOSED', 'HALF_OPEN', 'OPEN'] as const

/** A state a breaker reports. A caller cannot invent one, which is what closes the vocabulary. */
export type CircuitState = (typeof CIRCUIT_STATES)[number]

/**
 * What one tenant's breaker reports about itself.
 *
 * Counts and a state only, and no handle on the thing underneath. The old shape was the same five
 * fields, so the metrics snapshot and the Prometheus renderer are unchanged by this contract: what
 * changed is that the fields now come from a type this package declares rather than from a type
 * named in the module that imports the library.
 */
export interface CircuitMetrics {
  state: CircuitState
  failures: number
  successes: number
  fallbackCalls: number
  tenantId: string
}

/**
 * Sol's per-tenant breaker.
 *
 * THE SHAPE IS THE SURFACE ITS NINE IMPORTERS ALREADY USED, minus `getCircuit`. Two middlewares call
 * `run` and then classify with `isOpen` and `isOpenRejection`; three readers call `getAllMetrics`;
 * the doctor check calls `reset`; the uninstall job calls `destroy`. Each of those was already free
 * of opossum's types, so this interface is a description of the traffic rather than a new design.
 *
 * `run` IS THE ONLY ASYNC MEMBER THAT HAD TO BECOME ONE, and the lazy import is why. Creating a
 * circuit now needs the library in hand, so it needs an `await`, and `run` is the one member that
 * creates. The readers stay synchronous because they only READ, and what they read is the
 * fail-fast marker plus whatever circuit the map already holds. That division is not a convenience:
 * `isOpen` is called on the HTTP path by two middlewares, and making it async would have put an
 * `await` in front of every guarded request in order to answer a question the marker answers from
 * memory.
 */
export interface TenantBreaker {
  /**
   * Fire the tenant's connectivity probe THROUGH the breaker, so repeated failures trip it.
   *
   * Resolves when the probe succeeds. Rejects with `EOPENBREAKER` when the breaker is already open,
   * in which case the probe is skipped, and with the probe's own error when it fails while closed or
   * half-open. {@link TenantBreaker.isOpenRejection} is how a caller tells those two apart.
   */
  run(tenantId: string): Promise<void>

  /** Whether the tenant is currently failing fast. Synchronous, and the HTTP path is why. */
  isOpen(tenantId: string): boolean

  /** Whether an error from {@link TenantBreaker.run} is the breaker's own fast-fail, not the probe's. */
  isOpenRejection(err: unknown): boolean

  /** This tenant's counters, or `null` when nothing is tracked for it. */
  getMetrics(tenantId: string): CircuitMetrics | null

  /** Every tracked tenant's counters, keyed by tenant id, for the health snapshot and the scrape. */
  getAllMetrics(): Record<string, CircuitMetrics>

  /** Close the tenant's breaker and clear its fast-fail marker. The doctor's `--fix` calls this. */
  reset(tenantId: string): void

  /** Forget the tenant entirely, including its persisted state. The uninstall job calls this. */
  destroy(tenantId: string): Promise<void>
}
