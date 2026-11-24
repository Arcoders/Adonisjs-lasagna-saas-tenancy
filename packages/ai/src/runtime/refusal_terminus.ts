import type { HttpContext } from '@adonisjs/core/http'
import AIException from './ai_exception.js'

/**
 * R6 (D13-I6). The one renderer for a refusal on any AI endpoint.
 *
 * ## WHAT IT IS EXTRACTED FROM AND WHY THAT IS THE POINT
 *
 * This is `runAiGateChain`'s catch, verbatim: the attribution row, the `Retry-After` rule and the
 * non-`AIException` re-throw. Three operations have had it for a wave; chat has not, because chat's
 * sequence is hand-written. `gate_chain.ts`'s own prose says what it was written to close, that
 * "coverage stops being a property of where a `try` happens to start", and chat was the fourth site
 * of exactly that: eleven hand-written refusal sites with three seams between them wrapped by
 * nothing, so a residency denial on a re-route candidate, a body the parser refused and an
 * `Idempotency-Key` header the validator refused all left the controller as an exception, answering
 * the framework's default body shape and writing no audit row at all.
 *
 * ## THE COMMIT POINT IS THE ONE THING THIS HAD TO LEARN, and R6's fix order says so first
 *
 * Widening chat's catch to cover the whole request is what closes the three seams, and done naively
 * it is STRICTLY WORSE than the hole it fixes: a post-commit throw rendered as
 * `ctx.response.status().send({ error })` on a flushed SSE response replaces a clean terminal error
 * frame with a broken stream. So the render is skipped once the raw response has committed, the
 * attribution still runs, and the error still propagates. That is the "commit-point branch" the fix
 * order requires to land WITH the widening rather than after it.
 *
 * `headersSent` and `writableEnded` are both read, and neither alone is enough: a stream that wrote
 * a frame has sent headers and has not ended, and a response ended by a disconnect latch may have
 * been ended without this frame. Either is a commit.
 *
 * ## WHAT IS NOT CLOSED, and R6 labels this an honest weak mechanism in those words
 *
 * `scripts/check-ai-chat-refusal-terminus.mjs` counts `ctx.response.status(` and nothing else, over
 * source text. A future step calling `ctx.response.send({ error })` with no `.status(` renders a 200
 * with an error body and is invisible to it. Extending the scan to `ctx.response.send(` is not
 * decidable in chat today, because the SSE path writes through the sink and a textual rule cannot
 * separate the two without a parser. Known-uncaught.
 */
export async function renderAiRefusal(
  ctx: HttpContext,
  error: unknown,
  /**
   * The row this refusal writes, run for EVERY error and before anything is rendered.
   *
   * Unconditional, and that is the gate chain's order rather than chat's old one: `auditFailure`
   * ran first and for any throw, including a bug. Chat's `#failChatPreflight` returned false on a
   * non-`AIException` and wrote nothing, so a `TypeError` in a chat preflight left no attribution
   * at all while the same bug in the other three operations left one. The callback is handed the
   * raw error and narrows it itself, which is what lets a bug be recorded as a bug.
   *
   * It is expected to swallow its own failures: an attribution that throws here would replace the
   * client's refusal with a 500 about the audit sink. `behavior_gate_chain_order.spec.ts` pins
   * both halves, the row for a bug and the bug still reaching the caller untouched.
   */
  attribution: (error: unknown) => Promise<void> | void
): Promise<void> {
  await attribution(error)
  if (!(error instanceof AIException)) throw error

  const raw = ctx.response.response as
    | { readonly headersSent?: boolean; readonly writableEnded?: boolean }
    | undefined
  if (raw?.headersSent === true || raw?.writableEnded === true) {
    // Past the commit point. The stream owns the wire from here and has already written its own
    // terminal frame or had the socket taken away; a JSON body on top of either is a broken
    // stream, which is the failure this branch exists to refuse. The error propagates, so the
    // framework still logs it and the caller still sees it.
    throw error
  }

  // A refusal that knows when it will stop refusing says so (the provider-health circuit is the
  // one that does today), rather than leaving the client to guess.
  if (error.retryAfterSeconds !== undefined) {
    ctx.response.header('Retry-After', String(error.retryAfterSeconds))
  }
  ctx.response.status(error.httpStatus).send({ error: error.aiCode })
}
