import { getStore } from '../../boot/config_store.js'
import { connectionCeiling } from './process_connection_budget.js'

/**
 * The OPERATIONAL connection budget: how many connections the bulk/parallel
 * operational paths may hold open at once.
 *
 * Operational work is bursty and must never crowd out request-serving
 * connections, so the default is small. It is bounded [1, {@link
 * MAX_OPERATIONAL_CONNECTION_BUDGET}] at boot (via `numeric_config_fields`) and
 * clamped at RUNTIME to the absolute, unbypassable
 * `maxTenantConnectionsHardCeiling` (S2), through {@link connectionCeiling} and
 * never off the config field, so the clamp follows the one answer the process
 * has about its ceiling.
 *
 * **WHAT THIS BUDGET IS AND IS NOT, corrected by BGD-03's measurement of
 * 2026-12-05, because the paragraph here claimed more than the mechanism
 * delivers and a dishonest strong mechanism is worse than a weak one stated
 * plainly.** It read that the bulk paths' "COMBINED open connections can never
 * exceed the operational budget, even when a caller fans work out without its
 * own clamp", and named three of them: the F1 migration worker pool, the F2 warm
 * pool and satellite-migration temp clones. Measured, this budget is consumed in
 * THREE different shapes across four call sites, only one of which is the
 * process-wide bound the sentence promised, and the third name on that list is
 * not a third path at all: a satellite's per-tenant migration directories are
 * handed to the SAME runner by `commands/tenant_migrate.ts`, so they are the
 * first path with a longer directory list.
 *
 *  - A PERMIT, process-wide. `isolation/unpublished/tenant_migration_runner.ts`
 *    wraps its work in {@link runWithinOperationalBudget}, so every holder counts
 *    against every other holder. This is the only shape the sentence described.
 *  - A WIDTH, local. `isolation/unpublished/warm_pool_service.ts` reads the
 *    NUMBER and passes it to `mapWithConcurrency`. It takes no permit, so two
 *    bounded fan-outs running at once can hold twice the budget between them,
 *    which is exactly the case the old sentence said could not arise.
 *  - A CLAMP on an operator's flag, local. `commands/run_tenant_migrations.ts`
 *    and `commands/tenant_heal.ts` pass `--concurrency` through
 *    {@link resolveMigrationConcurrency}, which bounds it into `[1, budget]`.
 *    Each unit of their fan-out then takes a permit through the runner above, so
 *    this shape composes with the first one rather than escaping it.
 *
 * The one real gap is the second shape, and in practice it does not overlap the
 * first: warming is awaited in a `starting` hook before the server listens, while
 * a bulk migration runs from a command. That is an argument about today's call
 * sites and not a property of this module, which is why it is written here rather
 * than asserted away. **The bound that actually holds for all three is
 * `connect()`'s ceiling check**, which refuses with
 * `TenantConnectionLimitException` whoever asks, and that is what keeps the
 * process from exhausting PostgreSQL. This budget is a politeness bound on burst
 * width, held per holder. `scripts/check-tick-fanout-derived.mjs` is what keeps
 * the reader set from growing a fourth call site without a decision.
 */
export const DEFAULT_OPERATIONAL_CONNECTION_BUDGET = 4

/** Sanity upper bound on the CONFIGURED budget; the ceiling clamp bounds it further. */
export const MAX_OPERATIONAL_CONNECTION_BUDGET = 64

/**
 * Resolve the effective operational connection budget: the configured value
 * (default {@link DEFAULT_OPERATIONAL_CONNECTION_BUDGET}), clamped so it can never
 * exceed the absolute ceiling. When no ceiling is set the configured budget
 * stands. Always >= 1.
 *
 * Reads the config store directly (not `getConfig()`) so it tolerates an
 * unbooted process (a bare unit runner exercising the migration runner) by
 * falling back to the default rather than throwing.
 */
export function resolveOperationalConnectionBudget(): number {
  const iso = getStore().current?.isolation
  const budget = iso?.operationalConnectionBudget ?? DEFAULT_OPERATIONAL_CONNECTION_BUDGET
  // Through `connectionCeiling()` rather than off the config field, so this clamp follows the one
  // answer the process has about its ceiling. It reads the same field today; when the ceiling is
  // derived at boot rather than configured, this clamp moves with it instead of being a second
  // reader of a field that stopped being the authority.
  const ceiling = connectionCeiling()
  const effective = ceiling === undefined ? budget : Math.min(budget, ceiling)
  return Math.max(1, effective)
}

// FIFO counting semaphore state, process-wide. The PERMIT HOLDERS' combined open
// connections can never exceed the operational budget (itself clamped to the
// ceiling); a caller that reads the budget as a local width instead holds its own
// share beside theirs, which the module docblock measures and names. So this is a
// bound over `runWithinOperationalBudget`'s callers and not over every path that
// has read the number.
let permitsInUse = 0
const waiters: Array<() => void> = []

/**
 * Run `fn` holding one operational-connection permit, admitting at most
 * {@link resolveOperationalConnectionBudget} holders at once and queueing the
 * rest FIFO. The permit is always released, including on throw, so a failing
 * operation never leaks a permit.
 *
 * The `while` re-checks the count after each wake (not a one-shot `if`), so a
 * woken waiter that finds the budget re-consumed by a peer waits again rather
 * than racing past the limit.
 */
export async function runWithinOperationalBudget<T>(fn: () => Promise<T>): Promise<T> {
  const limit = resolveOperationalConnectionBudget()
  while (permitsInUse >= limit) {
    await new Promise<void>((resolve) => waiters.push(resolve))
  }
  permitsInUse++
  try {
    return await fn()
  } finally {
    permitsInUse--
    waiters.shift()?.()
  }
}

/** Test seam: the live in-use permit count, for asserting the budget is honored. */
export function __operationalPermitsInUse(): number {
  return permitsInUse
}

/**
 * Resolve the effective concurrency for a bulk migration run (F1). A `requested`
 * value (a `--concurrency` flag) is clamped into `[1, operationalConnectionBudget]`
 * so a parallel migration can never open more connections than the operational
 * budget allows (and thus never breach the absolute ceiling). Omitting `requested`
 * defaults to 1 (sequential), so the batch is opt-in and non-disruptive.
 */
export function resolveMigrationConcurrency(requested?: number): number {
  const budget = resolveOperationalConnectionBudget()
  if (requested === undefined || !Number.isFinite(requested)) return 1
  return Math.max(1, Math.min(Math.floor(requested), budget))
}
