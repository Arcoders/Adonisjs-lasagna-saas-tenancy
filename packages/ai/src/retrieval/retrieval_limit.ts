import { DEFAULT_RETRIEVAL_LIMIT, MAX_RETRIEVAL_LIMIT } from '../config/constants.js'
import type { AIRetrievalConfig } from '../config/define_config.js'

/**
 * The one producer of the number that reaches `LIMIT ?`, and the brand that makes it the only one.
 *
 * B2 (D10-I2). The clamp was written twice, in `ai_retrieve_controller.ts` and in
 * `ai_chat_controller.ts`, and both copies clamped the REQUESTED branch and left the fallback
 * branch alone. So `{ maxLimit: 5 }` with `defaultLimit` unset resolved to 8 and every request
 * that named no limit asked for more rows than the host's own cap allowed, on both paths, with
 * nothing able to say so. Downstream the number was an unbranded `number` the whole way, and
 * `RetrievalRequest.limit` carried the docblock "already clamped to `maxLimit` by the caller": a
 * docblock used as the control on the exact field, while the clamp itself was written twice.
 *
 * ## WHAT THE BRAND BUYS AND WHAT IT DOES NOT
 *
 * The brand sits on the CARRIERS rather than on a parameter of this function's callers, and that
 * is what makes it reach: `search` has exactly one caller, so once `RetrieveBody.limit`,
 * `RetrievalRequest.limit` and `search`'s `opts.limit` are all `RetrievalLimit`, no unminted
 * number can reach the database. `store.search(tenant, q, { limit: body.limit })` stops compiling
 * with a raw number, and so does building a `RetrievalRequest` from one.
 *
 * **THE BRAND FORCES THE PATH, NOT THE CLAMP**, and the invariant says so in those words. It does
 * not make this function compute correctly, and it does not stop `x as RetrievalLimit`; the first
 * is what `behavior_retrieval_limit.spec.ts` is for and the second is held by
 * `check-ai-companion-brands.mjs`, whose rule 1 refuses a cast outside the mint module.
 *
 * The symbol is NOT exported, so outside this module the type has no spelling a caller can
 * construct. That is the same arrangement the five brands already in that guard's table have.
 */
declare const RETRIEVAL_LIMIT: unique symbol

/** A row count that came from {@link resolveRetrievalLimit}. Nothing else can produce one. */
export type RetrievalLimit = number & { readonly [RETRIEVAL_LIMIT]: 'retrieval' }

/**
 * The row count a request gets, clamped on BOTH branches.
 *
 * The clamp on the fallback branch is belt and braces rather than the safety mechanism, which is a
 * correction the rail made to itself: with `defaultLimit <= maxLimit` refused at boot on resolved
 * values, the fallback CANNOT exceed `maxLimit`, so the boot relation is what holds and this is
 * what holds if somebody ever weakens it. Both are cheap and only one of them is a guarantee.
 */
export function resolveRetrievalLimit(
  requested: number | undefined,
  retrieval: AIRetrievalConfig | undefined
): RetrievalLimit {
  const maxLimit = retrieval?.maxLimit ?? MAX_RETRIEVAL_LIMIT
  const configuredDefault = retrieval?.defaultLimit ?? DEFAULT_RETRIEVAL_LIMIT
  const asked = requested === undefined ? configuredDefault : requested
  return Math.min(asked, maxLimit) as RetrievalLimit
}
