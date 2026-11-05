import { randomBytes, randomUUID } from 'node:crypto'
import { getConfig } from '../config.js'
import { getActiveDriver } from '../isolation/active_driver.js'
import { platformSessionExpiry } from './horizon.js'
import { admitTenantScope } from './active_tenant_scope.js'
import { bindTenantScope, ensureTenantConnected } from './tenant_entry.js'
import { contextOfOperatorRequest } from '../http/operator_request.js'
import { emitIsthmusEvent } from '../isthmus/audit.js'
import { recordPlatformAudit } from '../audit/unpublished/platform_audit_writer.js'
import PlatformEntryRefusedException from '../exceptions/platform_entry_refused_exception.js'
import PlatformSessionRefusedException from '../exceptions/platform_session_refused_exception.js'
import type { PlatformEntryRefusal } from '../exceptions/platform_entry_refused_exception.js'
import type { PlatformCloseCause, PlatformRefusal } from '../audit/platform_audit.js'
import type { PlatformGrant, PlatformGrantSet } from '../types/platform_grants.js'
import type { TenantModelContract } from '../types/contracts.js'
import type { ScopeAdmissionSet, ScopeEntryKind } from '../types/scope.js'
import {
  openPlatformRead,
  openUnattributedWrite,
} from '../isolation/unpublished/platform_transaction.js'
import type {
  PlatformAuthorization,
  PlatformPrincipal,
  PlatformReadTransaction,
  PlatformSession as PlatformSessionContract,
  PlatformSessionOptions,
  PlatformSource,
  OperatorResolution,
  UnattributedWriteTransaction,
} from '../types/platform_session.js'

/**
 * SCP-05's mint, and the ONE place a platform session is opened, recorded and closed.
 *
 * `08-scope.md`'s SCP-05 is the invariant that gives "who read across tenants, under what authority,
 * and until when" a single answer. Before it, the old tree answered it four times and differently:
 * `packages/admin` resolves its actor per route for mutations, records nothing for the twelve handlers
 * that return a tenant's data or state, and writes `actorId: null` for a mutation when no resolver is
 * wired (**Observed**, `_evidence/review-2026-09-16/old-tree/RESULT.md`, sections 1 and 2); and
 * `unscoped()`'s event is written with `actorType: 'system'`, no actor id and an optional reason,
 * behind a limiter whose dropped count nothing reads.
 *
 * WHY THIS IS URGENT RATHER THAN TIDY, which is the fourth item in the invariant's altitude field and
 * the one that sets the wave. `06-isolation.md`'s ISO-09 installs the backoffice backstop by default
 * since 2026-09-15, and its policy answers ZERO ROWS to every read that carries no single tenant's
 * claim (**Observed**, `_evidence/review-2026-09-16/engine/RESULT.txt`, section O). Without a session
 * no legitimate sweep can read more than one tenant on a default host, so every host that has one
 * would be pushed to set `acknowledgeNoBackofficeBackstop`, which defeats the default in practice.
 * This module is the door that makes the default survivable.
 *
 * WHAT IS HERE IN WAVE 3 AND WHAT IS NOT. The session, its ledger, its closure, the two host hooks,
 * the grant intersection, the horizon and the audit rows land here. The two platform MINTS,
 * `session.readTransaction(fn)` and `session.unattributedTransaction(fn)`, are `06-isolation.md`'s
 * ISO-13 and land in wave 4 with it, together with their brands and SCP-04's adapter branch admitting
 * them; section 4 requires that ordering and the review's second panel corrected a first version of
 * it. `session.enterTenant` is wave 3's and lands with the `ActiveTenantScope` member it sets. So
 * between the two waves a session is written and attributes its entries while nothing in the engine
 * reads it yet, which section 4 calls the honest intermediate state and prices at nothing, since the
 * backstop that makes the engine half necessary lands in wave 4 too.
 *
 * THE LARGEST THING THIS FILE DOES NOT CLOSE, said in `00-foundation.md`'s words rather than left for
 * a reader to find. The ledger's open function runs for ANY caller holding the runtime role, with the
 * principal and grants that caller passes, and nothing inside it can tell sol's mint from any other
 * code in the same process, because `session_user` is the same pooled role for both and no input
 * differs (**Observed**, `_evidence/hardening-2026-09-17/engine/e3_open_attenuation.txt` [E3-R1b],
 * [E3-R3]). What the roster buys is exactly two things: the principal and grant columns stop being
 * attacker-chosen free text, and a grant no principal holds becomes unreachable. It buys NOTHING
 * against reading tenant data [E3-D4]. And the premise that once ranked this first is itself wrong,
 * which `DECISION-2026-09-18-mint-and-read.md` measured: in-process code execution on a serving host
 * is a whole-fleet read with NO session in existence, because the tenant GUC is not a secret and the
 * registry is a relation the application reads to resolve tenants at all. The mint was never the
 * route. What the session governs is the read that carries no tenant claim at all, and what binds
 * that read is ISO-13's designated-connection clause in wave 4.
 *
 * THE TWO LEDGER CALLS IN THIS FILE ARE THE SCAN'S ONLY PERMITTED SHAPE.
 * `check-platform-sessions.mjs` fails on a call to either ledger function outside this module, and on
 * either ledger relation's name outside five declared exclusions. Its ledger,
 * `platform-sessions.ledger.json`, is also where every system call site is declared, so a system
 * source held in a variable or built at runtime is a scan hit rather than an unledgered session.
 */

/**
 * What the mint needs of the session ledger, which is narrower than a database on purpose.
 *
 * TWO IMPLEMENTATIONS AND THEY ARE NOT THE SAME GUARANTEE. On PostgreSQL the ledger is two relations
 * the runtime role holds no privilege on, written only through `SECURITY DEFINER` functions, and
 * ISO-13 reads them inside the engine in wave 4, so a session that was not written cannot read. On
 * `sqlite-memory` it is two plain tables sol writes directly, with no functions, and nothing in the
 * engine reads them: `08-scope.md` says that in those words. So on the memory driver the session is
 * an attribution record and not an admission control, which is the right trade for a driver whose
 * whole purpose is a test process, and it is stated here rather than discovered.
 */
export interface PlatformSessionLedger {
  /**
   * Record the session and answer with what it actually got.
   *
   * IT RETURNS THE GRANTS AND THE EXPIRY RATHER THAN CONFIRMING THEM, which is the half that makes
   * the SQL authoritative instead of decorative. The open function caps the horizon again and
   * intersects the grants against the roster, so the session object is built from what came BACK and
   * never from what went in. **Observed**, `_evidence/review-2026-09-16/engine/RESULT.txt` [N20]: a
   * ten-hour horizon is capped at one hour by the open function. A mint that trusted its own
   * arithmetic would carry an `expiresAt` the engine disagrees with, and the engine is what refuses.
   */
  open(args: {
    id: string
    secret: string
    principal: PlatformPrincipal
    requested: PlatformGrantSet
    reason: string
    horizonMs: number
    system?: { entry: string; name: string }
  }): Promise<{ granted: readonly PlatformGrant[]; expiresAt: number }>

  /** Close it, by the secret and never by the id, which is what makes a read of the ledger useless. */
  close(args: { secret: string; cause: PlatformCloseCause; reason: string }): Promise<void>

  /**
   * Whether this session is still open, which is what the adapter asks before every statement in an
   * operator's tenant scope.
   *
   * IT TAKES THE ID AND NOT THE SECRET, and that is the one place in this interface where the id is
   * the right argument. The secret is what AUTHORIZES an act, so `close` takes it and an id closes
   * nothing (**Observed** [N21b]); this method authorizes nothing at all. It asks a question about a
   * row, from code that already holds the session object, and the definer function behind it answers
   * a boolean and returns no column of the row. So handing it the secret would spread the secret
   * across one more call path in exchange for nothing.
   *
   * ITS POSTURE IS THE CALLER'S, NOT THIS INTERFACE'S. An implementation raises when it cannot
   * answer, and `PlatformSession.assertOpen` turns that into a refusal rather than an admission,
   * because the row is the authority and a statement that cannot confirm the authority has none.
   */
  isOpen(args: { id: string }): Promise<boolean>
}

/**
 * How the mint reaches the ledger, as a replaceable module-level function rather than an option.
 *
 * The same arrangement, and the same reasoning, as `scoped_transaction.ts`'s opener seam and
 * `isolation/unpublished/active_driver_seam.ts`: a module-level seam in a directory no entry
 * publishes is reachable from a spec and from nothing else. An option on `runAsPlatform` would be a
 * published back door into the very thing this invariant closes, since a caller who can supply the
 * ledger can supply one that records nothing and grants everything.
 */
export const platformSessionSeam: { ledger: PlatformSessionLedger | undefined } = {
  ledger: undefined,
}

/** Test-only: route sessions through `ledger` instead of the database. */
export function __setPlatformSessionLedgerForTests(ledger: PlatformSessionLedger): void {
  platformSessionSeam.ledger = ledger
}

/** Test-only: forget an injected ledger, so the next mint resolves the real one. */
export function __resetPlatformSessionLedger(): void {
  platformSessionSeam.ledger = undefined
}

/**
 * `PlatformSession` without its brand: every member the mint actually writes.
 *
 * The construct SCP-04 landed and the reason is the same measured hole. An assertion does not check
 * the shape it asserts, so when SCP-01 added a required `expiresAt` to `ActiveTenantScope` this
 * package typechecked clean with the mint's literal still missing it. A mapped type keyed on
 * `K extends symbol` needs no name at all, so the brand stays a module-private `declare const` in
 * `types/platform_session.ts` and the compiler still checks every member here. A member added to
 * `PlatformSession` is a compile error in this file, where it should always have been.
 */
type UnbrandedPlatformSession = {
  [K in keyof PlatformSessionContract as K extends symbol ? never : K]: PlatformSessionContract[K]
}

/**
 * What the mint hands the constructor, written once rather than at the three places that used to
 * spell it.
 *
 * `entry` IS THE ONE MEMBER THE SESSION KEEPS THAT IT DOES NOT PUBLISH, and `enterTenant` is why it
 * is kept at all. A scope needs a `ScopeEntryKind` and SCP-03's vocabulary has four; the session
 * already knows which one, because a system source carries its `entry` in the ledger line the scan
 * holds and an operator source is a request by construction. Deriving it again inside `enterTenant`
 * would mean guessing for the operator case, and defaulting to `command` there would put the wrong
 * door in LIF-04's refusal event and in every log line of the request.
 */
type MintArgs = {
  id: string
  principal: PlatformPrincipal
  grants: readonly PlatformGrant[]
  reason: string
  expiresAt: number
  secret: string
  ledger: PlatformSessionLedger
  entry: ScopeEntryKind
}

/**
 * The session object a caller holds, with the secret it never sees.
 *
 * THE CONSTRUCTOR IS PRIVATE, which is the construct `08-scope.md` names and which the review
 * compiled: `new PlatformSession(...)` fails with "Constructor of class 'PlatformSession' is
 * private", and a literal fails on the missing brand (**Observed**,
 * `_evidence/review-2026-09-16/types/RESULT.txt`). Outside this package the name does not resolve to
 * anything constructible at all, because `src/scope/` is published by no entry and what `/types`
 * publishes is the interface; `types/platform_session.ts` records why that is the same arrangement
 * and not a weaker one.
 *
 * THE SECRET IS A `#` FIELD AND NOT A CONVENTION. 64 hexadecimal characters from
 * `randomBytes`, held where no spread, no `Object.keys`, no `JSON.stringify` and no structured clone
 * can reach it, which is what "never serializes and never exposes" has to mean to be worth stating.
 * The id is public and is not a claim: they are different values, so nothing an audit row or the
 * ledger stores opens anything (**Observed** [N9b], and [N21b]: closing takes the secret and an id
 * closes nothing).
 */
// @sol-invariant SCP-05 brand
// The span ends at `settle` on purpose: what the brand anchor is about is the class that cannot be
// constructed from outside and the secret that cannot be read from anywhere, and `settle` below it
// is the closure posture rather than the brand.
class PlatformSession {
  readonly id: string
  readonly principal: PlatformPrincipal
  readonly grants: readonly PlatformGrant[]
  readonly reason: string
  readonly expiresAt: number

  readonly #secret: string
  readonly #ledger: PlatformSessionLedger
  readonly #entry: ScopeEntryKind
  #closed = false

  private constructor(args: MintArgs) {
    this.id = args.id
    this.principal = args.principal
    this.grants = Object.freeze([...args.grants])
    this.reason = args.reason
    this.expiresAt = args.expiresAt
    this.#secret = args.secret
    this.#ledger = args.ledger
    this.#entry = args.entry
  }

  /**
   * Internal construction point, so the private constructor stays private to the CLASS and the mint
   * below is still the only caller.
   *
   * A `static` member of the class can reach its own private constructor; a free function in this
   * module cannot. That is why this exists rather than the mint calling `new` directly, and it is not
   * a loophole: this method is not exported, `src/scope/` is published by no entry, and
   * `platform_session.spec.ts` counts the call sites.
   */
  static mint(args: MintArgs): PlatformSession {
    return new PlatformSession(args)
  }

  /**
   * THIS SAME OBJECT, TYPED WITH THE BRAND, and the one sanctioned assertion on it.
   *
   * It is a getter on the class rather than a cast in `runAsPlatform` because there are now two
   * readers: the mint, which hands the branded value to `fn`, and {@link enterTenant}, which puts it
   * in the scope's actor. Two casts would be two ways to manufacture the brand, and
   * `active_tenant_scope_mint.spec.ts` holds every brand in this package to one site; keeping the
   * assertion here is what lets this brand join that table instead of being the one with no scan.
   *
   * The `UnbrandedPlatformSession` annotation is what makes the assertion safe rather than merely
   * legal, which is the hole SCP-04 measured: an assertion does not check the shape it asserts, so a
   * member added to the interface would otherwise leave this file typechecking clean. Typed first,
   * the compiler checks every member and the cast adds the brand and nothing else.
   */
  get branded(): PlatformSessionContract {
    const unbranded: UnbrandedPlatformSession = this
    return unbranded as PlatformSessionContract
  }

  /**
   * See {@link PlatformSessionContract.enterTenant}.
   *
   * THE ORDER OF THE FIVE STEPS IS LOAD BEARING and it is not the order the invariant's sentence
   * lists them in, which is worth saying out loud. Check the grant, check that this session is still
   * open, classify and mint, record the entry, then connect and run. The row is written BEFORE `fn`
   * so that a refusal inside `fn` is attributable too, which is what SCP-05 means by "the scope, the
   * rows written inside it and every refusal name who entered"; it is recorded before the connection
   * is opened for the same reason the ledger row precedes `fn` in the mint above.
   *
   * THE GRANT CHECK IS HERE AND NOT AT THE DOOR, which is why `tenancy.run` does not take an actor.
   * `scope/active_tenant_scope.ts` can set any actor it is handed and asks no questions about
   * grants: it is the LIF-02 classifier and that is all it is. So the only route to a `platform`
   * actor is this method, and this method cannot return without having read `tenant:enter` off a
   * session the host authorized. A published door that accepted an actor would be the same mint with
   * these four lines skipped.
   *
   * WHAT IT DOES NOT DO IS RE-ASK THE HOST. The authorizer answered once, when the session opened,
   * and `grants` is already the intersection of what was asked and what was returned. Asking again
   * per tenant would turn one recorded authorization into N unrecorded ones and would make a host
   * hook part of a loop over the fleet.
   */
  async enterTenant<T>(
    tenant: TenantModelContract,
    options: { accepts: ScopeAdmissionSet; bypassSoftCap?: boolean },
    fn: () => T | Promise<T>
  ): Promise<T> {
    if (!this.grants.includes('tenant:enter')) {
      throw entryRefusal('missing-grant', this, tenant.id, {
        detail:
          `This session holds ${this.grants.length === 0 ? 'no grants' : this.grants.join(', ')}. ` +
          `Ask runAsPlatform for tenant:enter, and have the host's authorizer grant it.`,
      })
    }

    if (this.#closed) {
      throw entryRefusal('session-closed', this, tenant.id, {
        detail:
          'The session was closed before this entry, so there is no authority to enter under.',
      })
    }

    // THE HORIZON, CHECKED BEFORE THE ARITHMETIC THAT READS IT, added 2026-11-05 as finding 11 of
    // the round of 2026-11-04. This method tested `missing-grant` and `#closed` and never whether the
    // session had simply run out, and the consequence was worse than an absent check: the mint below
    // is handed `expiresAt - now`, which for an expired session is NEGATIVE, and the horizon helper
    // discards a non-positive request as unusable and falls back to the configured default. So an
    // expired session minted a tenant scope with a FRESH five-minute horizon, and the subtraction
    // written to make the scope die with the session is exactly what gave it a new one.
    //
    // It is refused and not clamped to zero, because a scope with no time left is a scope whose every
    // query refuses, which is a worse answer than refusing the entry: the caller would get a tenant
    // scope, do work inside it, and meet the horizon on its first statement instead of being told
    // plainly that the authority has run out.
    const now = Date.now()
    if (this.expiresAt <= now) {
      throw entryRefusal('session-expired', this, tenant.id, {
        detail:
          `The session's horizon passed at ${new Date(this.expiresAt).toISOString()} and it is now ` +
          `${new Date(now).toISOString()}, so there is no authority left to enter under. Open a new ` +
          `session with runAsPlatform; this one cannot be extended, which is what a horizon is.`,
      })
    }

    // LIF-02, through the one mint, with SCP-05's actor and a horizon that cannot outlast the
    // session. `expiresAt - now` is the whole of "no later than the session's expiry": the mint
    // clamps it again to `MAX_SCOPE_HORIZON_MS`, so the scope gets the SHORTER of the two bounds,
    // which is the fail-closed direction. The subtraction is POSITIVE by the refusal above, which is
    // the precondition that makes this arithmetic mean what it says.
    const scope = admitTenantScope({
      tenant,
      entry: this.#entry,
      accepts: options.accepts,
      actor: { kind: 'platform', session: this.branded },
      horizonMs: this.expiresAt - now,
    })

    await recordPlatformAudit('tenant-entered', {
      sessionId: this.id,
      principal: this.principal,
      tenantId: tenant.id,
      accepts: [...options.accepts],
      reason: this.reason,
    })

    await ensureTenantConnected(
      scope,
      options.bypassSoftCap === undefined ? {} : { bypassSoftCap: options.bypassSoftCap }
    )
    return bindTenantScope(scope, { tenant }, fn)
  }

  /**
   * See `PlatformSessionContract.readTransaction`.
   *
   * IT IS A METHOD ON THIS CLASS BECAUSE OF WHERE THE SECRET LIVES, which is the whole reason the two
   * mints are not free functions in `isolation/platform_transaction.ts` taking a session. The secret
   * is a `#` field: no spread, no `Object.keys`, no `JSON.stringify` and no structured clone reaches
   * it, and neither does another module. So the only code that can hand the claim's value to a
   * statement is code inside this class, and these two methods are that code. A mint that took the
   * secret as a parameter would need a caller holding it, and SCP-05's statement that the secret
   * lives in one object and is never exposed would stop being true at the first such caller.
   *
   * WHAT IT CHECKS BEFORE THE ENGINE DOES, and what it deliberately does not. It refuses a session
   * this process already closed, because a mint on a closed session is a bug in the caller and the
   * engine's `42501` would name the ledger rather than the mistake. It does NOT re-check the grant,
   * the expiry or the ledger, and that is the division ISO-13 draws: those three are the engine's
   * answer, read inside the transaction by the plane's own definer functions, where a closure
   * performed from another connection and an expiry crossed mid-transaction are both visible. A
   * check here would be a second, weaker copy of the one that matters, and the first version of the
   * cross-tenant review was refused for exactly that shape.
   */
  async readTransaction<T>(fn: (trx: PlatformReadTransaction) => T | Promise<T>): Promise<T> {
    this.#assertMintable('readTransaction')
    return openPlatformRead({ session: this.branded, secret: this.#secret }, fn)
  }

  /**
   * See `PlatformSessionContract.unattributedTransaction`.
   *
   * The grant is not checked here either, for the reason {@link readTransaction} gives, and here the
   * reason is stronger rather than merely the same: `shared-plane:write-unattributed` is read by the
   * write policy of each relation together with that relation's own grant, so the question is not
   * whether this session may write but which relations it may write, which no check in this process
   * can answer.
   */
  async unattributedTransaction<T>(
    fn: (trx: UnattributedWriteTransaction) => T | Promise<T>
  ): Promise<T> {
    this.#assertMintable('unattributedTransaction')
    return openUnattributedWrite({ session: this.branded, secret: this.#secret }, fn)
  }

  /**
   * The one precondition both mints share, written once because it is one fact about this object.
   *
   * It names the method so an operator reading the refusal learns which mint was reached, and it
   * reuses SCP-05's own refusal vocabulary rather than throwing a bare error, so a closed session met
   * at a mint and a closed session met at a tenant entry are the same recorded kind.
   */
  #assertMintable(method: string): void {
    if (this.#closed) {
      throw entryRefusal('session-closed', this, '(no tenant)', {
        detail:
          `session.${method} was called on a session this process already closed. A platform ` +
          `transaction presents the session's claim to the engine, and a closed session has no ` +
          `claim to present: open a new session through runAsPlatform.`,
      })
    }
  }

  /**
   * Refuse if this session is no longer open, asking the LEDGER and not only this object.
   *
   * THE IN-PROCESS FLAG IS NOT THE ANSWER AND IT IS CHECKED FIRST ANYWAY. `#closed` catches a `fn`
   * that closed its own session and kept using a scope it entered, which costs nothing. What it
   * cannot see is `sol:platform:revoke`, which writes the closure row from the provisioning
   * connection in another process entirely, and that is the case section 7's decision 9 exists for.
   * So the ledger is asked, through the definer function
   * `sol_platform_session_is_open`, which also re-reads the expiry the row carries rather than the
   * one this object cached.
   *
   * ITS PRICE IS ONE ROUND TRIP PER STATEMENT IN AN OPERATOR'S TENANT SCOPE, which SCP-05's sixth
   * honest limit states in those words, and it is paid nowhere else: ordinary tenant work has a
   * `tenant` actor and never reaches this.
   *
   * A LEDGER THAT WILL NOT ANSWER IS A REFUSAL, which is the opposite of the closure posture above
   * and the same direction as the open's. The row is the authority; a statement that cannot confirm
   * the authority is a statement with no authority, and admitting it because the database was busy
   * would make an outage into a cross-tenant read.
   */
  async assertOpen(tenantId: string): Promise<void> {
    if (this.#closed) {
      throw entryRefusal('session-closed', this, tenantId, {
        detail: 'The session was closed by its own holder while this tenant scope was still bound.',
      })
    }

    let open: boolean
    try {
      open = await this.#ledger.isOpen({ id: this.id })
    } catch (error) {
      throw entryRefusal('session-unreadable', this, tenantId, {
        detail:
          `The session ledger would not say whether this session is open, so there is nothing ` +
          `standing behind this statement: ${String(error)}`,
      })
    }

    if (!open) {
      throw entryRefusal('session-closed', this, tenantId, {
        detail:
          'The ledger carries no open row for this session: it was revoked by the owner or has ' +
          'passed its horizon.',
      })
    }
  }

  /** See {@link PlatformSessionContract.close}. Idempotent, because a close is a state and not an event. */
  async close(reason: string): Promise<void> {
    await this.settle('closed-early', reason)
  }

  /**
   * Close with a cause, which is what `runAsPlatform`'s settle path needs and a caller does not.
   *
   * THE FAILURE POSTURE HERE IS THE OPPOSITE OF THE OPEN'S, which SCP-05's fail posture states: a
   * failure to write the CLOSURE row emits a high-severity event and leaves the session bounded by
   * its horizon, where a failure to write the SESSION row refuses the session outright. The asymmetry
   * is the right way round. A session that could exist unwritten is one the engine would refuse
   * mid-flight, so opening must be certain. A session that could not be closed is one that expires at
   * its horizon instead of now, which is a bounded over-grant and not an unbounded one, and throwing
   * out of the settle path would replace the caller's own result or its own exception with this one.
   */
  async settle(cause: PlatformCloseCause, reason: string): Promise<void> {
    // @sol-invariant-end SCP-05
    if (this.#closed) return
    this.#closed = true

    try {
      await this.#ledger.close({ secret: this.#secret, cause, reason })
    } catch (error) {
      await recordPlatformAudit('closed', {
        sessionId: this.id,
        cause,
        reason: `${reason} (closure row failed: ${String(error)}; session stands until its horizon)`,
      })
      return
    }

    await recordPlatformAudit('closed', { sessionId: this.id, cause, reason })
  }
}

/**
 * Open a platform session, run `fn` inside it, and close it however `fn` settles.
 *
 * THE ONLY WAY TO OBTAIN A `PlatformSession`, which is what makes every other sentence in SCP-05
 * enforceable. There is no exported constructor, no factory and no option that hands one back, so a
 * read across tenants either happens inside this function's callback or it reaches an engine that
 * refuses a claimed read with no session row.
 *
 * THE ORDER OF THE FOUR STEPS IS LOAD-BEARING. Resolve who is acting, ask the host to authorize them,
 * write the ledger row, and only then run `fn`. Each step's failure is a refusal with its own audit
 * row, so there is no state in which `fn` runs without a recorded authority. The review's panel found
 * the first version letting an operator's tenant scope outlive a closed session, which is why the
 * close is in a `finally` and not after the call.
 */
export async function runAsPlatform<T>(
  source: PlatformSource,
  options: PlatformSessionOptions,
  fn: (session: PlatformSessionContract) => T | Promise<T>
): Promise<T> {
  const principal = await resolvePrincipal(source, options)
  const granted = await authorize(source, principal, options)

  const ledger = platformSessionSeam.ledger ?? (await defaultLedger())
  const id = randomUUID()
  const secret = randomBytes(32).toString('hex')

  const system = source.system
    ? { entry: source.system.entry, name: source.system.name }
    : undefined

  const opened = await openOrRefuse(ledger, principal, options, {
    id,
    secret,
    principal,
    requested: granted,
    reason: options.reason,
    horizonMs: horizonFor(options),
    ...(system === undefined ? {} : { system }),
  })

  const withheld = granted.filter((g) => !opened.granted.includes(g))
  if (withheld.length > 0) {
    // The hardening pass's closing round took recording both sets over dropping silently and over
    // refusing the whole session, and the case that settled it is a real one: an on-call operator
    // whose roster row carries `audit:read` asks for `audit:read` and `tenant:enter` during an
    // incident, and refusing outright gives them nothing rather than the read they were entitled to.
    await recordPlatformAudit('refused', {
      principal,
      requested: granted,
      reason: options.reason,
      refusal: 'roster-missing',
      withheld,
      why: 'the roster does not carry every grant asked for; the session holds the intersection',
    })
  }

  const session = PlatformSession.mint({
    id,
    principal,
    grants: opened.granted,
    reason: options.reason,
    expiresAt: opened.expiresAt,
    secret,
    ledger,
    // SCP-03's door, carried so `enterTenant` can mint a scope that names it. A system source
    // declares its own, held against its ledger line by the scan; an operator source is a request by
    // construction, because the only way to obtain one is a token sol's HTTP middleware minted for a
    // context it dispatched.
    entry: source.system ? source.system.entry : 'request',
  })

  await recordPlatformAudit('opened', {
    sessionId: id,
    principal,
    granted: opened.granted,
    requested: granted,
    reason: options.reason,
    expiresAt: opened.expiresAt,
    ...(system === undefined ? {} : { system }),
  })

  // The brand, from the one assertion site, which moved onto the class with `enterTenant`: the
  // actor of an entered tenant scope carries this same branded value, and two casts would be two
  // ways to manufacture the brand. `PlatformSession.branded` carries the argument and the
  // `UnbrandedPlatformSession` annotation that makes the assertion checked rather than merely legal.
  const handle = session.branded

  try {
    const result = await fn(handle)
    await session.settle('settled', options.reason)
    return result
  } catch (error) {
    await session.settle('threw', options.reason)
    throw error
  }
}

/**
 * Write the ledger row, or refuse the session.
 *
 * FAIL-CLOSED, AND IT IS THE OPPOSITE OF THE CLOSURE POSTURE, which SCP-05's fail posture states and
 * `PlatformSession.settle` argues from the other side: the ledger row is the precondition ISO-13's
 * policy reads, so a session that could exist unwritten is one the engine would refuse in the middle
 * of the caller's work. Better to refuse at the door, where the caller has done nothing yet.
 *
 * It is a function rather than a `try` block inline because the refusal has to be written and thrown
 * from a place where the compiler can see that nothing below it runs, which `refusal`'s own docblock
 * explains: an awaited `Promise<never>` narrows nothing, so the open's result would otherwise be
 * possibly-unassigned at every use.
 */
async function openOrRefuse(
  ledger: PlatformSessionLedger,
  principal: PlatformPrincipal,
  options: PlatformSessionOptions,
  args: Parameters<PlatformSessionLedger['open']>[0]
): Promise<{ granted: readonly PlatformGrant[]; expiresAt: number }> {
  try {
    return await ledger.open(args)
  } catch (error) {
    throw await refusal(
      'ledger-unavailable',
      principal,
      options,
      'The session ledger would not take the row, so the session is not recorded and the engine ' +
        'would refuse its reads. Nothing was opened.',
      String(error)
    )
  }
}

/**
 * Who is acting, as SOL resolved them and never as the caller named them.
 *
 * FOR AN OPERATOR SOURCE, SOL ASKS THE HOST, which is the first of the four places SCP-05 corrects
 * the validated report. The caller hands in a token; this function looks the context back up in the
 * registry that minted it and passes THAT context to `platform.resolveOperator`. So there is no path
 * by which a caller's own idea of who is acting reaches the ledger, which is the rule the old tree
 * states in a comment (`admin_actor.ts:6-12`) and enforces nowhere.
 *
 * FOR A SYSTEM SOURCE THERE IS NOBODY TO ASK. Its principal is its ledger line's name, its grants are
 * chosen by the code that opens it, and what reviews it is `check-platform-sessions.mjs` requiring
 * that name to have a row. SCP-05's first honest limit says it plainly: a system session is as
 * trustworthy as the review of its ledger line, and the scan reaches sol's own code and not a
 * satellite or a host that does not run it.
 */
async function resolvePrincipal(
  source: PlatformSource,
  options: PlatformSessionOptions
): Promise<PlatformPrincipal> {
  if (source.system) return { kind: 'system', name: source.system.name }

  const resolveOperator = configuredPlatform()?.resolveOperator
  if (!resolveOperator) {
    throw await refusal(
      'missing-hook',
      { kind: 'anonymous' },
      options,
      'No platform.resolveOperator is configured, so sol cannot ask who is acting. ' +
        'Wire it to your operator auth layer.'
    )
  }

  const ctx = contextOfOperatorRequest(source.operator.request)
  if (!ctx) {
    // The registry half of the request brand, and the only thing that refuses a double cast. A
    // satellite dispatching its own requests lands here too, which is SCP-05's fourth honest limit:
    // its operator sessions are refused rather than admitted.
    throw await refusal(
      'not-dispatched',
      { kind: 'anonymous' },
      options,
      'This request was not dispatched by sol’s HTTP middleware, so there is no context to ' +
        'resolve an operator from. Check tenancy.operatorRequestOf(ctx) before opening a session.'
    )
  }

  const resolution: OperatorResolution = await resolveOperator(ctx)
  if (resolution.kind === 'anonymous') {
    throw await refusal(
      'anonymous',
      { kind: 'anonymous' },
      options,
      'The host resolved no operator for this request, so there is nobody to attribute the session to.'
    )
  }

  return { kind: 'operator', id: resolution.id }
}

/**
 * What the session may do: the intersection of what was asked and what the host returned.
 *
 * THE INTERSECTION DROPS A GRANT THE AUTHORIZER RETURNS UNASKED, which SCP-05's Mutant field names
 * and which matters more than it looks: an authorizer that answers with a principal's whole
 * entitlement, rather than with an answer to the question, would otherwise widen every session to
 * that entitlement and make `grants` at the call site decorative.
 *
 * A SYSTEM SOURCE HAS NO AUTHORIZER AND THAT IS DELIBERATE. Its grants are chosen by the code that
 * opens it, so there is no host decision to ask for; what stands in for the authorizer is the ledger
 * line and the roster. An operator source with no authorizer configured is REFUSED, with no
 * acknowledgement flag, which is section 7's decision 5: there is no weaker posture to choose in
 * writing, because a host that wants every signed-in operator to hold everything writes that in one
 * line of its own source and the doctor lists it.
 */
async function authorize(
  source: PlatformSource,
  principal: PlatformPrincipal,
  options: PlatformSessionOptions
): Promise<PlatformGrantSet> {
  if (source.system) return options.grants

  const authorizeHook = configuredPlatform()?.authorize
  if (!authorizeHook) {
    throw await refusal(
      'missing-hook',
      principal,
      options,
      'No platform.authorize is configured, so no operator session can be granted. ' +
        'Every operator session is refused until it is wired.'
    )
  }

  const answer: PlatformAuthorization = await authorizeHook({
    principal,
    grants: options.grants,
    reason: options.reason,
  })

  if (answer.kind === 'refused') {
    throw await refusal(
      'authorizer-refused',
      principal,
      options,
      'The host refused this session.',
      answer.why
    )
  }

  const granted = answer.grants
  const intersection = options.grants.filter((asked) => granted.includes(asked))

  // An empty intersection is a refusal and not a narrow session. A session carrying nothing cannot
  // do anything, and its ledger row would record an authority that was never granted, which reads as
  // a successful authorization to anyone auditing it later.
  if (!isNonEmpty(intersection)) {
    throw await refusal(
      'authorizer-refused',
      principal,
      options,
      'The host granted none of the grants this session asked for.'
    )
  }

  return intersection
}

/**
 * Write the refusal row and BUILD the exception, which the caller throws.
 *
 * IT RETURNS THE EXCEPTION RATHER THAN THROWING IT, and the reason is the compiler rather than taste.
 * A helper typed `Promise<never>` does not narrow anything at an `await` site: TypeScript treats a
 * direct call to a `never`-returning function as unreachable code, but not an awaited promise of
 * `never`, so every branch below a refusal stayed live and `platform` stayed possibly undefined. The
 * first version of this file was written that way and the typecheck named six places. `throw await
 * refusal(...)` is one token longer at each of the six call sites and it gives the compiler the
 * control flow it needs, which is worth more than the brevity: it is what makes the narrowing after a
 * refusal real instead of asserted.
 *
 * The row is written HERE rather than at each site because SCP-05's fail posture requires one on
 * every branch, and one writer means one shape.
 */
async function refusal(
  kind: PlatformRefusal,
  principal: PlatformPrincipal | { kind: 'anonymous' },
  options: PlatformSessionOptions,
  detail: string,
  why?: string
): Promise<PlatformSessionRefusedException> {
  await recordPlatformAudit('refused', {
    principal,
    requested: options.grants,
    reason: options.reason,
    refusal: kind,
    ...(why === undefined ? {} : { why }),
  })

  return new PlatformSessionRefusedException({
    refusal: kind,
    detail,
    ...(why === undefined ? {} : { why }),
  })
}

/**
 * SCP-05's per-statement check, as the adapter reaches it: refuse unless this actor's session is
 * still open.
 *
 * IT TAKES THE PUBLISHED INTERFACE AND NARROWS BY `instanceof`, which is the half worth reading.
 * `ScopeActor`'s `platform` member carries a `PlatformSession`, the interface `/types` publishes,
 * and a brand cannot refuse a double cast: `{} as unknown as PlatformSession` compiles, as it does
 * for every brand in this package. So a fabricated actor would reach the adapter carrying an `id`
 * and an `expiresAt` it chose. What refuses it is that the class is module-private here, so a value
 * that is not an instance of it was not minted by `runAsPlatform`, whatever its type says, and the
 * refusal below is what the adapter gets. The structural alternative, reading `.id` off the actor
 * and asking the ledger about it, would have ADMITTED the fabrication the moment the attacker named
 * a real open session's id, which is exactly the hole the review's first panel found and the secret
 * was introduced to close.
 *
 * IT IS A FUNCTION HERE RATHER THAN A MEMBER OF THE PUBLISHED INTERFACE for the same reason:
 * `assertOpen` on the interface would be a method a host could implement, and then the check would
 * be asking the value under test whether it is valid. The class has it; the interface does not; the
 * adapter imports this.
 */
export async function assertPlatformSessionOpen(
  session: PlatformSessionContract,
  tenantId: string
): Promise<void> {
  if (!(session instanceof PlatformSession)) {
    throw entryRefusal('session-closed', undefined, tenantId, {
      detail:
        'The scope names a platform actor that this package did not mint, so no ledger row can ' +
        'stand behind it. A session is obtained only as the argument tenancy.runAsPlatform hands ' +
        'its callback.',
    })
  }

  await session.assertOpen(tenantId)
}

/**
 * Emit under `seal.tenant_context` and build the refusal, which the caller throws.
 *
 * IT EMITS AND DOES NOT THROW, so the four call sites above read as guards and the compiler narrows
 * past them. The shape is `throw entryRefusal(...)` and not `await` anything, which is deliberate
 * after this wave paid for the other shape once: a helper typed `Promise<never>` narrows NOTHING at
 * an `await`, because TypeScript treats a direct call to a `never` function as unreachable and a
 * promise of `never` as an ordinary value. `emitIsthmusEvent` is synchronous and never throws out of
 * the limiter or the dispatcher, so there is nothing here to await in the first place.
 *
 * IT GOES ON THE SEAL PLANE AND IS SCP-05'S OWN WORDING: "a tenant scope with no platform actor,
 * opened for a tenant by a request that resolved none, is refused and emits under
 * `seal.tenant_context`; so is a statement in an operator's tenant scope whose session is no longer
 * open". That makes this the THIRD site of one seal, after the resolver's own compare and SCP-04's
 * client check, and the registry row's `guardFile` still names the resolver. The divergence is the
 * one SCP-04 already recorded: whether a second and third site are a widened field or rows of their
 * own is a wave 10 question that `09-isthmus.md`'s GRD-01 owns, and answering it here would be this
 * file deciding it.
 *
 * THE SESSION ID IS IN THE EXCEPTION AND NOT IN THE EVENT. An Isthmus event fans out to every
 * subscribed plugin, which is why the resolver's own site tokenises the foreign tenant id it did not
 * expect; the id is a correlation value and not a claim, so publishing it would leak nothing, and
 * keeping it server-side costs nothing either. The host that catches the exception has it.
 */
function entryRefusal(
  // `kind` and not `refusal`, which shadowed the sibling `refusal` function above and which lint
  // caught: the two are the same shape for two different vocabularies, a session that did not open
  // and a tenant that may not be reached, and reading one name as the other is exactly the confusion
  // the two closed sets exist to prevent.
  kind: PlatformEntryRefusal,
  session: { id: string; principal: PlatformPrincipal } | undefined,
  tenantId: string,
  args: { detail: string }
): PlatformEntryRefusedException {
  emitIsthmusEvent('seal.tenant_context', {
    tenantId,
    metadata: {
      refusal: kind,
      ...(session === undefined ? {} : { principal: session.principal.kind }),
    },
  })

  return new PlatformEntryRefusedException({
    refusal: kind,
    tenantId,
    ...(session === undefined ? {} : { sessionId: session.id }),
    detail: args.detail,
  })
}

/**
 * Whether this array is the non-empty tuple the grant set requires, as a type GUARD rather than a
 * cast.
 *
 * `Array.filter` returns a plain array, so an intersection has to be narrowed back to
 * `PlatformGrantSet` somehow, and the first version of this file did it with
 * `as unknown as PlatformGrantSet`. That assertion would have been the third in this module and, worse,
 * it asserts exactly the property the line above it had just tested, which is the shape
 * `00-foundation.md` calls a dishonest strong mechanism: the double cast compiles whether the test is
 * there or not. A predicate makes the compiler read the test.
 */
function isNonEmpty<T>(values: readonly T[]): values is readonly [T, ...T[]] {
  return values.length > 0
}

/** The horizon this call gets, before the ledger's open function caps it again in SQL. */
function horizonFor(options: PlatformSessionOptions): number {
  const expiresAt = platformSessionExpiry(
    Date.now(),
    options.horizonMs,
    configuredPlatform()?.sessionHorizonMs
  )
  return expiresAt - Date.now()
}

/**
 * The host's `platform` block, or `undefined` when there is no booted config to read.
 *
 * `getConfig()` throws in an unbooted process, and this runs in exactly such a process in every unit
 * spec and in a bare script. Swallowing it is right here for the same reason it is right in
 * `active_tenant_scope.ts`: with no config there are no hooks, and no hooks REFUSES every operator
 * session, so a missing config fails closed rather than open.
 */
function configuredPlatform() {
  try {
    return getConfig().platform
  } catch {
    return undefined
  }
}

/**
 * The ledger this host has, chosen by the active driver.
 *
 * `sqlite-memory` gets the plain-table ledger because it has no `SECURITY DEFINER` functions and
 * nothing in its engine reads the rows; every other driver gets the PostgreSQL one, which is the only
 * one `06-isolation.md`'s ISO-13 can read in wave 4. The driver is asked rather than configured,
 * because a configuration field here would be a way to select the weaker ledger on a real host.
 */
async function defaultLedger(): Promise<PlatformSessionLedger> {
  const driver = await getActiveDriver()
  return driver.name === 'sqlite-memory' ? memoryLedger : postgresLedger
}

/**
 * The central connection every ledger statement runs on, resolved in ONE place.
 *
 * ONE `db.connection(` CALL SITE IN THIS MODULE, and the count is part of the shape
 * `check-no-raw-transaction.mjs` holds: this module's row in `raw-transaction.debt.json` declares
 * exactly one `connection` and one `transaction` on the `central` plane, so a second of either here
 * is as red as one anywhere else. The ledger is central-plane because that is where this block's
 * migration creates it: it belongs to no tenant, and ISO-15's provisioning connection is what owns
 * it.
 */
async function centralConnection(): Promise<LedgerConnection> {
  const { default: db } = await import('@adonisjs/lucid/services/db')
  return db.connection(getConfig().centralConnectionName)
}

/**
 * The two capabilities the ledger needs of a Lucid connection, which is narrower than
 * `QueryClientContract` for two reasons rather than one.
 *
 * The first is the one `scoped_transaction.ts`'s `TransactionOpener` gives: a stand-in in a spec
 * implements two methods instead of forty. The second is a typing fact worth recording, because it
 * looks like a workaround and is not. Lucid types `rawQuery`'s bindings as `StrictValues[]`, which
 * excludes `null`, and four of this module's bindings are nullable on purpose: a system source's
 * `entry` and `name` are absent for an operator session, and writing `''` instead would put an empty
 * string where the ledger means "no system source", which is `01-diagnosis.md`'s R6 shape in a
 * column. So the narrowing is what lets the nulls stay nulls without an assertion at each call, and
 * `rls_boot_probe.ts` already declares its connection the same way for the same kind of reason.
 */
/**
 * A central-plane object's name, qualified with the schema the configuration owns.
 *
 * It exists because the three calls below named these functions BARE until 2026-11-03, matching a
 * migration that created them bare, so the pair agreed through the connection's `search_path` rather
 * than by construction. That worked until something needed to pin a path: ISO-13's plane functions
 * carry `SET search_path = pg_catalog, pg_temp` and qualify every name they read, which is what makes
 * a temporary table shadowing the ledger forge nothing, and a function that pins its path cannot
 * reach a relation whose schema is a property of whoever ran the migration.
 *
 * The identifier is quoted rather than interpolated bare, so a host whose central schema needs
 * quoting is served and a name that would need escaping cannot change the statement's shape. The
 * schema is operator configuration, validated at wiring, and never per request.
 */
function centralRef(name: string): string {
  const schema = getConfig().centralSchemaName.replace(/"/g, '""')
  return `"${schema}"."${name}"`
}

interface LedgerConnection {
  rawQuery(sql: string, bindings?: LedgerBinding[]): Promise<unknown>
  transaction<T>(callback: (trx: LedgerConnection) => Promise<T>): Promise<T>
}

/**
 * What a ledger statement may bind, and the reason `null` is not one of them.
 *
 * Lucid types `rawQuery`'s bindings as `StrictValues[]`, and `StrictValues` is
 * `string | number | boolean | Date | Array<...> | Buffer | RawQuery | ReferenceBuilderContract`
 * with NO `null`, even though the driver underneath accepts one. Two of this module's values are
 * genuinely absent for an operator session, a system source's `entry` and `name`, and there are three
 * ways to carry that and only one of them is honest. Widening this type to `unknown` makes the
 * interface unassignable from Lucid's own client, because `rawQuery` is a property with a function
 * type and `strictFunctionTypes` reads its parameter contravariantly. Writing `''` into the column
 * puts an empty string where the ledger means "there was no system source", which is
 * `01-diagnosis.md`'s R6 shape in a column and exactly what this design exists to refuse. So the
 * absence is carried as `''` ON THE WIRE and the SQL writes `NULLIF(?, '')`, which means the COLUMN is
 * null, the constraint `principal_kind = 'system' = (system_name IS NOT NULL)` can be written against
 * it, and no empty string survives anywhere a reader can see it.
 */
type LedgerBinding = string | number | string[]

/**
 * The first row of a raw result, over the two shapes the pg driver answers with.
 *
 * `pg` returns `{ rows: [...] }` and some paths hand back the array itself, which is why
 * `rls_boot_probe.ts` writes `result.rows ?? result` too. It is a function here rather than that
 * expression inlined twice because the narrowing is the awkward part, not the access: the union of
 * "object with rows" and "array" cannot be indexed without deciding which it is first.
 */
function firstRow<T>(result: unknown): T | undefined {
  const rows = Array.isArray(result) ? result : (result as { rows?: unknown[] })?.rows
  return Array.isArray(rows) ? (rows[0] as T | undefined) : undefined
}

/**
 * The PostgreSQL ledger: two `SECURITY DEFINER` functions and no table access at all.
 *
 * THE RUNTIME ROLE HOLDS NO PRIVILEGE ON EITHER RELATION, which this block's central-plane migration
 * writes as an explicit `REVOKE ALL ... FROM PUBLIC` and from the configured runtime role rather than
 * as an assumption. The review's third panel found why that has to be explicit: `ALTER DEFAULT
 * PRIVILEGES` on the schema can grant DML on a relation created after it, so a host that set one
 * would otherwise leave the runtime role holding `INSERT` on the ledger, and an `INSERT` on the
 * ledger IS opening a session (panel 3, advocate-2). **Observed** [N16]: the runtime role holds no
 * privilege on the ledger, and [N16b]: the owner itself is refused updates, deletes and truncates on
 * both relations.
 */
// @sol-invariant SCP-05 choke
// The two `SECURITY DEFINER` calls, and the whole of what sol may do to the ledger on a real host.
// `check-platform-sessions.mjs` rule 1 holds both names to this module; this marker is what makes a
// rewrite of the span itself answerable.
const postgresLedger: PlatformSessionLedger = {
  async open(args) {
    const conn = await centralConnection()

    // Its own committed transaction, which SCP-05 states: the row has to be durable before `fn`'s
    // first statement, because the row is what ISO-13's policy reads and a read inside an
    // uncommitted transaction on another connection would see nothing.
    return conn.transaction(async (trx) => {
      const result = await trx.rawQuery(
        // QUALIFIED WITH THE CENTRAL SCHEMA, which it was not until 2026-11-03. The migration
        // created these functions unqualified, so both sides resolved through whatever this
        // connection's `search_path` headed with and agreed by coincidence rather than by
        // construction. ISO-13's plane functions pin their own path and cannot rely on that
        // coincidence, so the migration now qualifies and so does this.
        `SELECT granted, expires_at
           FROM ${centralRef('sol_platform_session_open')}(?, ?, ?, ?, ?, ?, ?, NULLIF(?, ''), NULLIF(?, ''))`,
        [
          args.id,
          args.secret,
          args.principal.kind,
          args.principal.kind === 'operator' ? args.principal.id : args.principal.name,
          [...args.requested],
          args.reason,
          args.horizonMs,
          args.system?.entry ?? '',
          args.system?.name ?? '',
        ]
      )

      const row = firstRow<{ granted: string[]; expires_at: string | Date }>(result)

      if (!row) {
        throw new Error(
          'sol_platform_session_open returned no row, so the session is not recorded and cannot be opened.'
        )
      }

      return {
        granted: row.granted as readonly PlatformGrant[],
        expiresAt: new Date(row.expires_at).getTime(),
      }
    })
  },

  async close(args) {
    const conn = await centralConnection()
    await conn.rawQuery(`SELECT ${centralRef('sol_platform_session_close')}(?, ?, ?)`, [
      args.secret,
      args.cause,
      args.reason,
    ])
  },

  /**
   * The third definer function, and the one that is NOT held to this module by the scan.
   *
   * `check-platform-sessions.mjs`'s rule 1 holds `sol_platform_session_open` and
   * `sol_platform_session_close` to this file and deliberately leaves
   * `sol_platform_session_is_open` out, which its own source says in those words: it answers a
   * question and changes nothing, and the two callers it was written for are ISO-13's policies in
   * wave 4 and the adapter's per-statement check. So this implementation being here is a choice
   * about where the central connection is resolved, not a permission the scan grants.
   *
   * IT NAMES NEITHER RELATION, which is why the function exists rather than the obvious `SELECT`
   * over the two tables. The runtime role holds no privilege on `sol_platform_sessions` or
   * `sol_platform_session_closures`, so a direct read would raise `42501` on every statement in
   * every operator's tenant scope; the definer function is the one thing the runtime role may call,
   * and that is the arrangement this invariant's migration writes out as an explicit REVOKE rather
   * than assuming.
   */
  async isOpen(args) {
    const conn = await centralConnection()
    const result = await conn.rawQuery(
      `SELECT ${centralRef('sol_platform_session_is_open')}(?) AS open`,
      [args.id]
    )
    return firstRow<{ open: boolean }>(result)?.open === true
  },
}
// @sol-invariant-end SCP-05

/**
 * The `sqlite-memory` ledger: two plain tables, written directly, read by nothing in the engine.
 *
 * `08-scope.md` says this in those words, and what it means is worth stating where a reader will meet
 * it. On this driver the session is an ATTRIBUTION RECORD and not an admission control: there are no
 * definer functions, so the runtime role is the only role and the no-privilege end state the
 * PostgreSQL ledger depends on cannot exist; and nothing in the engine reads the rows, so an expired
 * or closed session is not refused mid-flight. The specs that need to see a refusal drive the seam
 * above instead, and the ones that need a real engine are `platform_session_engine.spec.ts` in wave
 * 4. The horizon is still capped here, by `platformSessionExpiry`, so the one bound that does not
 * need the engine still holds.
 */
const memoryLedger: PlatformSessionLedger = {
  async open(args) {
    const conn = await centralConnection()
    const expiresAt = Date.now() + args.horizonMs

    await conn.rawQuery(
      `INSERT INTO sol_platform_sessions
         (id, secret, principal_kind, principal_name, grants_requested, grants_granted,
          reason, expires_at, system_entry, system_name)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULLIF(?, ''), NULLIF(?, ''))`,
      [
        args.id,
        args.secret,
        args.principal.kind,
        args.principal.kind === 'operator' ? args.principal.id : args.principal.name,
        JSON.stringify(args.requested),
        JSON.stringify(args.requested),
        args.reason,
        new Date(expiresAt).toISOString(),
        args.system?.entry ?? '',
        args.system?.name ?? '',
      ]
    )

    // There is no roster here, so the granted set IS the requested set, and the record says so by
    // writing both columns the same rather than leaving one null. A null would read as "unknown" and
    // put an absence in the same representation as an answer, which is the R6 shape.
    return { granted: args.requested, expiresAt }
  },

  async close(args) {
    const conn = await centralConnection()
    await conn.rawQuery(
      `INSERT INTO sol_platform_session_closures (secret, cause, reason, closed_at)
       VALUES (?, ?, ?, ?)`,
      [args.secret, args.cause, args.reason, new Date().toISOString()]
    )
  },

  /**
   * The same question, over the two plain tables, and the one capability this driver does NOT lose.
   *
   * The paragraph above says the session is an attribution record here and not an admission control,
   * because nothing in the ENGINE reads these rows. The adapter's per-statement check is not the
   * engine: it is sol's own code asking this method, so an operator's tenant scope stops at its next
   * statement on `sqlite-memory` exactly as it does on PostgreSQL. What stays lost on this driver is
   * everything that depends on the engine reading a claim, which is ISO-13's whole half.
   *
   * IT JOINS BY SECRET BECAUSE THAT IS HOW THIS LEDGER CLOSES. The PostgreSQL closure row carries
   * `session_id`, resolved from the secret inside the definer function; here there is no function to
   * resolve it, so `close` writes the secret and this read follows it. The expiry comparison is
   * lexicographic over the ISO-8601 strings `open` wrote, which sorts correctly because they are
   * UTC and fixed width.
   */
  async isOpen(args) {
    const conn = await centralConnection()
    const result = await conn.rawQuery(
      `SELECT 1 AS open
         FROM sol_platform_sessions s
        WHERE s.id = ?
          AND s.expires_at > ?
          AND NOT EXISTS (
            SELECT 1 FROM sol_platform_session_closures c WHERE c.secret = s.secret
          )`,
      [args.id, new Date().toISOString()]
    )
    return firstRow<{ open: number }>(result) !== undefined
  },
}
