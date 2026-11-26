import {
  DEFAULT_AI_STREAM_TIMEOUT_MS,
  MAX_AI_TIMEOUT_MS,
  MIN_AI_STREAM_TIMEOUT_MS,
} from './constants.js'

/**
 * The streamed call's deadline, as a value that cannot be absent and cannot be falsy.
 *
 * ## The defect, and it is a type and not an arithmetic slip
 *
 * `StreamExtensionOptions.timeoutMs` was `number | undefined`, and the spine spread it in
 * conditionally: `...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {})`.
 * So a host that configured nothing got a streamed provider call with NO deadline of any
 * kind, and the only thing that could end it was the client hanging up. A provider that
 * accepted a socket and then said nothing held a token reservation and a currency hold
 * open until their TTLs expired, once per request, and the audit row for the request said
 * nothing had happened yet because nothing had.
 *
 * Seven other config timeouts in this package default. This is the one holding the money
 * and it was the one that did not.
 *
 * ## Why REQUIREDNESS is not the mechanism, which is C4's own correction
 *
 * A plain required `number` leaves the defect reachable with two values. Core's
 * `execute_extension.ts` reads `if (!timeoutMs)` and takes the identical untimed path for
 * `0` and for `NaN`, so `timeoutMs: 0` is a required field that means "no deadline", and
 * any arithmetic over a missing figure produces the other one. The brand is what closes
 * that: the only way to obtain a `StreamTimeoutMs` is {@link resolveStreamTimeoutMs},
 * which can return neither.
 *
 * `number` is not assignable to `StreamTimeoutMs`, so a call site cannot pass
 * `ai?.timeoutMs` straight through, and it cannot pass `0` either. What it CAN do is cast,
 * which is the one route back and is the same hole every brand in this package has:
 * `check-ai-stream-timeout-mint.mjs` is what reads for it, on the footing stated in
 * `one_shot.ts`'s `AdmittedPayload` and in `seam_problem.ts`. An `as` only asks for
 * sufficient overlap and a brand on a primitive gives it, so no type closes a cast and the
 * scan is not decoration.
 */
declare const STREAM_TIMEOUT: unique symbol

/**
 * A positive, finite millisecond deadline for one streamed provider call.
 *
 * Assignable TO `number`, so every arithmetic consumer and the kernel's own options bag
 * are unaffected; a plain `number` is not assignable to it, which is what makes the
 * conditional spread unwritable at the call site.
 */
export type StreamTimeoutMs = number & { readonly [STREAM_TIMEOUT]: 'ms' }

/**
 * The sole mint. Folds a host's configured deadline into the resolved one.
 *
 * Clamped into `[MIN_AI_STREAM_TIMEOUT_MS, MAX_AI_TIMEOUT_MS]`, and the floor is ONE for
 * the reason that constant's docblock gives: boot already refuses `<= 0` and `> MAX`, so
 * the admitted configuration range and this function's range are the same set and the
 * clamp can only ever matter for a value boot never saw. That is the posture
 * `resolveOneShotChars` states in its own words, "boot validation refuses an out-of-range
 * value first, and this is what holds if it ever does not".
 *
 * `MAX_AI_TIMEOUT_MS` is reused rather than aliased to a second `MAX_AI_STREAM_TIMEOUT_MS`.
 * The analysis names that second spelling, and it would be two names for one number, which
 * is the two-vocabularies shape this bundle keeps finding: the ceiling's docblock already
 * argues this exact figure for this exact field.
 */
export function resolveStreamTimeoutMs(configured: number | undefined): StreamTimeoutMs {
  if (typeof configured !== 'number' || !Number.isInteger(configured) || configured < 1) {
    return DEFAULT_AI_STREAM_TIMEOUT_MS as StreamTimeoutMs
  }
  return Math.min(
    Math.max(configured, MIN_AI_STREAM_TIMEOUT_MS),
    MAX_AI_TIMEOUT_MS
  ) as StreamTimeoutMs
}
