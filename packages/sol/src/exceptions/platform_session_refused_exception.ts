import { Exception } from '@adonisjs/core/exceptions'
import type { PlatformRefusal } from '../audit/platform_audit.js'

/**
 * SCP-05's refusal: a platform session was asked for and not opened.
 *
 * FAIL-CLOSED, AND EVERY BRANCH THAT REACHES HERE IS ONE SCP-05's fail posture names. A missing
 * resolver or authorizer, a request sol did not dispatch, an `anonymous` resolution, the authorizer's
 * own `refused`, a principal the roster does not carry, and a ledger that would not take the row: six
 * states, all of them refusals, none of them a session that half exists. The alternative shape, a
 * session object carrying a flag saying it is not really open, is exactly the absence-conflated-with-a-
 * value that `01-diagnosis.md` counts 39 times in the old core, and it would put the check at every
 * one of the session's own methods instead of at the door.
 *
 * IT IS 403 AND NOT 500, which is the opposite of `ScopedTransactionMismatchException` beside it, and
 * the two readings are worth keeping apart. A client handed to the wrong scope is a defect in the code
 * that assembled the query and no caller can retry into it. A platform session refused is an
 * authorization outcome: the operator is not signed in, or the host's authorizer said no, or the
 * principal is not on the roster. Those are answers about the caller's authority, which is what 403
 * means, and an operator console reading a 500 would page the wrong person.
 *
 * ONE OF THE SIX IS NOT LIKE THE OTHERS AND THE MESSAGE SAYS SO. `missing-hook` is a host that has not
 * finished wiring, not a caller who lacks authority, and section 7's decision 5 is why it is still a
 * refusal rather than a warning with a flag: there is no weaker posture to choose in writing, because
 * a host that wants every signed-in operator to hold every grant writes that in one line of its own
 * authorizer and the doctor lists it. So the refusal names the hook, which is the one thing the
 * operator reading it can act on.
 */
export default class PlatformSessionRefusedException extends Exception {
  static readonly status = 403
  static readonly code = 'E_PLATFORM_SESSION_REFUSED'

  /** Which refusal this was, over the closed set the audit row also carries. */
  readonly refusal: PlatformRefusal

  /** The host's or the roster's own words, where there are any. */
  readonly why: string | undefined

  constructor(args: { refusal: PlatformRefusal; detail: string; why?: string }) {
    super(
      `Refusing to open a platform session (${args.refusal}). ${args.detail}` +
        (args.why ? ` The host said: ${args.why}` : '')
    )
    this.refusal = args.refusal
    this.why = args.why
  }
}

export { PlatformSessionRefusedException }
