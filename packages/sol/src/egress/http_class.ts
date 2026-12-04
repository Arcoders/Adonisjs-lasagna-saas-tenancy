/**
 * What a destination ANSWERED, as a word rather than as a number.
 *
 * ## THIS IS F117, THE LAST OF THE FOUR ESCAPES `15-egress.md` SECTION 1 NAMES
 *
 * The other three are about a dial that did not complete, and {@link SafeFetchFailureKind} is
 * their vocabulary. F117 is the opposite case and it had no vocabulary at all: `safeFetch`
 * RESOLVES a non-2xx response, by design, because the status is the destination's answer and not a
 * failure of the transport. So every caller decided for itself what a 404, a 429 and a 302 meant,
 * and `safeFetch`'s own docblock claimed that "every caller treats a 3xx as a terminal failure",
 * which was enforced by nothing and read like a guarantee.
 *
 * ## IT IS NOT A SIXTH FAILURE KIND, AND THAT IS THE USER'S DECISION OF 2026-12-04
 *
 * The cheap reading is that "the server answered and said no" becomes a sixth member of
 * `SAFE_FETCH_FAILURE_KINDS`, and this document's own ordering argument is what refuses it: two
 * satellite rails compile total `Record`s over that union, so a member added now reddens code that
 * was correct when it was written, and it would be the SECOND time. The deeper reason is that it
 * would be a category error. Every member of that union means "no response exists". A 404 is a
 * response. Folding the two together would give a caller one field whose members answer two
 * different questions, which is the shape the failure taxonomy on this surface was built to avoid.
 *
 * ## THE VOCABULARY IS CARRIED FROM THE SATELLITE RATHER THAN INVENTED HERE
 *
 * `packages/ai`'s D1 rail built exactly this, five classes and this function, and it is the one
 * that has met real providers. Sol publishing a sixth member would make that package's total
 * `Record` red for a word it has no row for, so the five are carried verbatim and the satellite's
 * own copy becomes a one-line re-export. That is the arrangement EGR-05 states for the decimal
 * grammar, arriving first for this vocabulary: the kernel owns the word and the satellite keeps its
 * signature.
 *
 * ## WHAT SOL ITSELF DOES WITH IT, SAID PLAINLY BECAUSE THE ANSWER IS NOTHING
 *
 * Sol has no `safeFetch` caller. Measured, not assumed: `grep` for `safeFetch(` over
 * `packages/sol/src` outside the transport finds nothing, and nothing in sol compares a response
 * status to a number. So this is a published primitive with one consumer today and that consumer is
 * another package, which is the same honest weakness EGR-05 declares about `ExactNumeral`: what it
 * forces is that there is ONE answer to "what did they answer" in the workspace, and it does not
 * force sol to ask the question. `scripts/check-egress-http-class.mjs` is what makes that one
 * answer hold, by refusing a status compared against a literal anywhere outside this module.
 */

/**
 * The five classes a destination's answer falls into.
 *
 * `timeout` and `rate_limited` are their own classes rather than part of `client`, for opposite
 * reasons that are both about what an operator does next. A 408 is the one 4xx that says nothing
 * about the request: the server ran out of time, which may clear on the next attempt. A 429 is the
 * provider telling us the rate, which is information with a remedy of its own. Every other 4xx is
 * `client`, which is the row the whole vocabulary exists for: a vendor 400 or a rejected credential
 * is not evidence about the provider's health, and a caller that treated it as such manufactured
 * the outage it then reported.
 */
export const EGRESS_HTTP_CLASSES = ['ok', 'timeout', 'rate_limited', 'client', 'server'] as const

/** Which class a destination's answer belongs to, as the element type of the array above. */
export type EgressHttpClass = (typeof EGRESS_HTTP_CLASSES)[number]

/**
 * Which class a status belongs to, and the only place in the workspace a status becomes a word.
 *
 * A status outside 100 to 599 is `server`, which is the fail-closed reading: a transport that
 * hands back 0 or 999 is not something to tell a caller they can fix.
 *
 * WHAT A 3xx GETS, AND IT IS RECORDED AS A FINDING RATHER THAN REPAIRED HERE. A redirect lands in
 * `server`, because it is neither 2xx nor 4xx and the last arm takes everything else. On this
 * surface a 3xx means the pinned transport refused to follow a redirect, which is a terminal fact
 * about the destination's configuration and not a server fault, so `server` is the wrong word for
 * it even though it is the safe one. Fixing it needs a sixth class, which the decision of
 * 2026-12-04 forbids for the reason the docblock above gives, so the honest move is to name it:
 * the satellite's `HTTP_VERDICTS` row for `server` is what a 3xx is reported through today, and
 * whether that table grows a redirect row is its rail's decision and not this module's.
 */
export function egressHttpClassOf(status: number): EgressHttpClass {
  if (status >= 200 && status < 300) return 'ok'
  if (status === 408) return 'timeout'
  if (status === 429) return 'rate_limited'
  if (status >= 400 && status < 500) return 'client'
  return 'server'
}
