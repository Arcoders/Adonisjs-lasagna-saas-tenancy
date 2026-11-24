import {
  AI_SEMANTIC_CACHE_HIT_METRIC,
  AI_SEMANTIC_CACHE_MISS_METRIC,
  AI_SEMANTIC_CACHE_NEAR_HIT_METRIC,
} from '../config/constants.js'
import type { ReportableSemanticCachePlan, SemanticCacheOutcome } from './semantic_cache.js'

/**
 * R3 (D13-I3). The only code in `packages/ai/src` that names the three semantic-cache counters.
 *
 * ## WHY THE THREE CONSTANTS MOVED OUT OF THE CONTROLLER
 *
 * The three series partition the eligible requests: exactly one of them may be incremented per
 * request, and the shipped controller emitted them from three places with two independent
 * decisions about which one applied. One request incremented one counter twice. The partition was
 * stated in a comment beside one of the three sites and held by nothing.
 *
 * Collapsing the emission into one function makes the partition a property of ONE expression. The
 * three names are declared in `config/constants.ts` like every other metric in the package and are
 * imported by exactly two modules: this one, which emits them, and `guards/ai_metric_counters.ts`,
 * which carries their family rows and emits nothing. So a fourth emission site cannot be written
 * without an import `scripts/check-ai-semantic-cache-report.mjs` rule 1 refuses.
 *
 * ## WHAT IS NOT CLOSED, AND R3 LABELS IT AN HONEST WEAK MECHANISM IN THOSE WORDS
 *
 * Exactly-once is a scan and not a type. Nothing in TypeScript stops a second
 * `reportSemanticCacheOutcome(plan, 'miss')` in the same request, and the emit seam stays reachable
 * from anywhere in the controller class for every other metric it owns. What the scan buys is that
 * a call site this rail did not place is a red build naming the line, and what the MOVE buys,
 * which is the stronger half, is that no other module can emit these three series at all.
 *
 * ## THE DOCUMENT ASKS FOR ONE CALL SITE AND THE TREE ADMITS TWO, MEASURED
 *
 * R3 writes "with one call site in `src/gateway/`". Two is what this controller can carry, and the
 * reason is structural rather than a preference. The exact tier's hit is known inside the replay
 * loop at step 4, which serves the frames and returns; the similarity tier runs after provider
 * selection, the rate limiter and the liveness handle, three hundred lines later. Threading the
 * hit forward to one report site would mean carrying a served-flag through provider selection and
 * the cost gate so that a replayed request falls through the whole preflight to reach one
 * statement, which is a worse controller than two calls. So the scan pins the two sites by their
 * enclosing function rather than counting them, and a third is red.
 */
const METRIC_BY_OUTCOME = {
  hit: AI_SEMANTIC_CACHE_HIT_METRIC,
  near_hit: AI_SEMANTIC_CACHE_NEAR_HIT_METRIC,
  miss: AI_SEMANTIC_CACHE_MISS_METRIC,
} as const satisfies Record<SemanticCacheOutcome, string>

/**
 * Report what happened to one eligible request, once.
 *
 * `plan` is a `ReportableSemanticCachePlan`, so an INELIGIBLE request cannot be reported at all:
 * the `off` arm is excluded by the type rather than refused by a branch. A request that was never
 * eligible is not in the population the three series partition, and counting it as a miss would
 * make every ratio in the family a function of how many sessions a deployment runs. The first
 * version held that with an `if (plan.kind === 'off') return`, an arm no caller can reach, which
 * is this rail's own subject written inside the repair.
 *
 * Taking the branded plan is also what stops this being callable with a hand-built object, since
 * the brand has no spelling outside its mint. It is READ rather than carried, because the type is
 * what makes the ineligible case unwritable.
 *
 * The emit seam is optional for the same reason it is on the controller: a host that wired no
 * metrics sink is a supported deployment, and a counter nobody collects must not be a refusal.
 */
export function reportSemanticCacheOutcome(
  emit: ((tenantId: string, name: string, value: number) => void) | undefined,
  tenantId: string,
  plan: ReportableSemanticCachePlan,
  outcome: SemanticCacheOutcome
): void {
  void plan
  emit?.(tenantId, METRIC_BY_OUTCOME[outcome], 1)
}
