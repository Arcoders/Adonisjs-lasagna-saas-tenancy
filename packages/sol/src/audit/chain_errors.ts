/**
 * The three ways an append to a chain table refuses, as classes rather than as three messages.
 *
 * THEY MOVED HERE FROM `worm_ledger_writer.ts` ON 2026-12-03 AND THE PUBLISHED NAMES DID NOT CHANGE,
 * which is the only property a host can see: `/audit` owns this whole directory, so the barrel
 * exports them from here exactly as it did from there, and `etc/sol.audit.api.md` prints the same
 * three names with the same three codes.
 *
 * WHY THEY MOVED, which is WRM-03's first requirement rather than tidiness. That invariant's
 * mechanism is composition: `AuditLogService` holds a WRITER, and WRM-01's altitude argument is that
 * the platform has "ONE hash-chain implementation, not a fork per satellite". A second chained
 * append written inside sol for `tenant_audit_logs` would be that fork, inside the package the
 * invariant is about, so the chain's mechanics are one module with two SUBJECTS and the mechanics
 * have to be able to refuse. A module that both writers call cannot import its errors from one of
 * them, and the alternative, returning a result for each writer to re-throw, puts the refusal's
 * wording in two places, which is what WRM-04 is this document's own record of the cost of.
 *
 * THE NAMES KEEP `WormLedger` AND THAT IS A DECLARED DEBT RATHER THAN AN OVERSIGHT. These are the
 * chain's refusals now and they fire for the audit log as well as for the ledger, so
 * `ChainWriteError` would read better. Renaming a published class is a break a host pays for to
 * improve a name, which is the opposite trade of every other break in this wave, and a host that
 * catches `WormLedgerUnscopedError` from an audit append is catching the right thing under a name
 * that names the first subject. The `table` field below is what makes the message say which chain
 * refused.
 */

/** A fail-closed write failure: the append could not land, so the caller must not proceed. */
export class WormLedgerWriteError extends Error {
  readonly code = 'E_WORM_LEDGER_WRITE_FAILED'
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options)
    this.name = 'WormLedgerWriteError'
  }
}

/** A raw-SQL append whose tenant does not match the active tenancy scope (the ContextSeal). */
export class WormLedgerScopeError extends Error {
  readonly code = 'E_WORM_LEDGER_SCOPE_MISMATCH'
  constructor(message: string) {
    super(message)
    this.name = 'WormLedgerScopeError'
  }
}

/**
 * WRM-07's fail-closed refusal: an append made with no tenancy scope on a host that has not
 * acknowledged that posture.
 *
 * IT IS A SECOND CLASS AND NOT A SECOND MESSAGE ON THE ONE ABOVE, because the two conditions are
 * different facts and WRM-04 is this document's own record of what folding two into one costs. A
 * mismatch means the caller is inside a scope and wrote a row about another tenant, which is a bug in
 * the caller. This means there is no scope at all, which is ordinary for a cron job and is a POSTURE
 * the host declines with `acknowledgeUnscopedAuditAppends`. A caller that wants to distinguish them,
 * and `AuditLogService` does now that WRM-03 routes sol's own rows through a chain writer, cannot do
 * it from one `code`.
 */
export class WormLedgerUnscopedError extends Error {
  readonly code = 'E_WORM_LEDGER_UNSCOPED_REFUSED'
  constructor(message: string) {
    super(message)
    this.name = 'WormLedgerUnscopedError'
  }
}
