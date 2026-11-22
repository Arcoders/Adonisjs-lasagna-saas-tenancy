/**
 * A held slot in the per-principal stream cap, as a value only the limiter can produce.
 *
 * ## WHY THIS IS PROOF-CARRYING AND NOT A PARAMETER NOBODY READS
 *
 * `14-companion.md`'s P3 is two claims about one decision: the cap counts streams rather than
 * sessions, and no companion state is written before a slot is held. The second used to be
 * enforced by the physical order of two statements inside one method, which is the weakest
 * mechanism this corpus recognises, and it was violated: `AiCompanionSessionStore.open` wrote the
 * session record and minted its pairing token, and only then was the cap consulted, so an attach
 * refused as over the cap had already cost two Redis keys and had already minted a credential for
 * a session nobody would ever read.
 *
 * `open` takes one of these now. Its runtime body never touches it, which is the point: what the
 * parameter does is make the ordering a fact the compiler enforces, because a value of this type
 * cannot exist until `AiCompanionLimiter.acquire` has resolved and admitted the attach. There is
 * no statement order to tidy and no scan to keep green.
 *
 * ## WHY IT LIVES IN A MODULE OF ITS OWN
 *
 * The mint cannot sit in `companion_limiter.ts`, because `companion_session.ts` would have to
 * import the type from it while the limiter already imports `companionLeaseKey` from the store, and
 * a type-only cycle between two modules is still a cycle a later author resolves by moving the
 * wrong half. And it cannot sit in `companion_session.ts`, which is the module the proof is shown
 * TO: a store able to mint the lease its own signature demands proves nothing at all. A third
 * module both of them import leaves the mint reachable from the limiter and from nowhere else that
 * matters, and `check-ai-companion-brands.mjs` rule 1 is what keeps the cast here.
 *
 * ## WHAT IT DOES NOT CLOSE, and this is the residual P3 declares rather than hides
 *
 * A brand forces a shape and never a behaviour. `open` learns that SOME acquire admitted SOME
 * attach; it does not learn that the attach was for this tenant, this principal or this stream, so
 * a caller holding a live lease for tenant A can still open a session for tenant B and no type
 * objects. Closing that means carrying the tenant and the principal on the lease and comparing them
 * in the store, a runtime check that re-couples two services this design keeps apart, and it is
 * recorded as known-uncaught with a ticket instead.
 */
declare const companionLeaseBrand: unique symbol

/**
 * A held lease. `refresh` re-arms it; `release` gives the slot back immediately.
 *
 * Exported so callers can name the type, while the brand key is a module-private `unique symbol`
 * this module does not export: outside here the shape is unwritable and therefore unbuildable.
 */
export interface CompanionLease {
  readonly [companionLeaseBrand]: true
  refresh(): Promise<void>
  release(): Promise<void>
}

/**
 * The one way a lease comes into existence.
 *
 * THE CAST IS THE MINT, which is the residue every brand in this rail has and the reason this
 * function exists rather than the assertion being written at the call site: one place to read, one
 * place a rule can hold, and `check-ai-companion-brands.mjs` refuses the spelling anywhere else.
 * It takes the two operations rather than building them, because what makes a lease legitimate is
 * that the limiter's pipeline admitted it, and that is knowledge this module does not have.
 */
export function mintCompanionLease(operations: {
  refresh(): Promise<void>
  release(): Promise<void>
}): CompanionLease {
  return operations as CompanionLease
}
