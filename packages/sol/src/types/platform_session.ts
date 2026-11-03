import type { HttpContext } from '@adonisjs/core/http'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import type { TenantModelContract } from './contracts.js'
import type { PlatformGrant, PlatformGrantSet } from './platform_grants.js'
import type { ScopeAdmissionSet, ScopeEntryKind } from './scope.js'

/**
 * SCP-05's published types: the session a platform principal holds, the request brand that proves an
 * operator is acting through a request sol dispatched, and the two host-hook answers.
 *
 * `08-scope.md`'s SCP-05 is the one invariant in this document whose subject is not a tenant. A read
 * across tenants, and a platform principal's entry into one tenant's data, happen inside a session
 * sol mints, the host attributes and authorizes, the engine reads and a horizon bounds. These are the
 * shapes a host and a satellite name; the mint lives in `scope/platform_session.ts`, which no entry
 * publishes, and the ledger it writes to is reached through `SECURITY DEFINER` functions the runtime
 * role holds no privilege around.
 *
 * WHY THE BRANDS ARE DECLARED HERE AND MINTED ELSEWHERE, which is the arrangement `scope.ts` already
 * carries twice for `ActiveTenantScope` and `ScopedTransaction`. Each brand below is a `unique symbol`
 * this module declares and does NOT export, so no other module can write that property and a literal
 * of the right shape is a type error at every call site. What a brand cannot stop is a cast, because
 * no construct in TypeScript can, so the discipline is one sanctioned assertion per brand behind a
 * function that cannot return without having done the work, and a scan rather than the compiler
 * holding it to one site. SCP-05 says that in its own words and
 * `platform_session.spec.ts` counts the sites.
 *
 * THE TWO PLATFORM MINTS ARE HERE NOW, which is the paragraph this one replaces becoming false on
 * purpose. Until wave 4 this module declared no `PlatformReadTransaction`, on the reasoning that a
 * type whose only producer arrives a wave later is a published name a host could hold and never
 * obtain, and that the adapter branch admitting it would be a branch whose condition no code can
 * reach. Both producers land in the same change as the engine that admits them, which is what
 * `06-isolation.md` section 4 requires of ISO-13 and what the review's second panel corrected a
 * first version of the ordering into, so the brands below are declared beside the session's and the
 * two methods are members of the interface rather than a promise about one.
 */
declare const PLATFORM_SESSION: unique symbol

/**
 * The two platform transactions' brand keys, declared here and minted in
 * `isolation/platform_transaction.ts`, which is the arrangement every other brand in this package
 * already has.
 *
 * THEY ARE TWO SYMBOLS AND NOT ONE WITH A DISCRIMINANT, because the two transactions are admitted by
 * different code for different reasons: ISO-03's sweep and ISO-12's unfiltered overload take the read
 * and must refuse the write, and ISO-13's engine admits a null-tenant insert under the write and
 * refuses it under the read. One symbol with a `mode` member would make each of those refusals a
 * runtime comparison on a field, where today it is the absence of a property no other module can
 * write. The review's type probe measured the difference it buys: `acrossTenants` refuses the
 * unattributed write transaction with "No overload matches this call" rather than admitting it and
 * failing at the engine.
 */
declare const PLATFORM_READ_TRANSACTION: unique symbol
declare const UNATTRIBUTED_WRITE_TRANSACTION: unique symbol

/**
 * The request brand's key, on the same footing and for the same reason as the session's.
 *
 * The review compiled this one with the registry behind it: a request object a caller builds, and a
 * context `HttpContextFactory` builds with no cast, both fail with "Property '[requestBrand]' is
 * missing"; a double cast compiles, as it does for every brand, and then the middleware's registry
 * answers `not-dispatched` for a context it never saw (**Observed**,
 * `_evidence/review-2026-09-16/types/`, whose runtime half was not run). That pairing is the point:
 * the brand refuses the honest mistake at compile time and the registry refuses the cast at runtime,
 * so neither mechanism is carrying the weight alone.
 */
declare const OPERATOR_REQUEST: unique symbol

/**
 * A session's correlation id: what audit rows carry, what `sol:platform:revoke` takes, and what is
 * NOT a claim.
 *
 * THE ID AND THE SECRET ARE DIFFERENT VALUES and that is the whole reason this type is worth naming.
 * The review's first version let any code holding the runtime role read a live session's id out of
 * the ledger and present it as a claim; the rewrite gave the session a 64-hexadecimal-character
 * secret the object holds in a private field and never exposes, so nothing an audit row or the ledger
 * stores opens anything (**Observed**, `_evidence/review-2026-09-16/engine/RESULT.txt` [N9b]: neither
 * the id nor the stored hash is a claim, and [N21b]: closing takes the secret and an id closes
 * nothing).
 *
 * IT IS AN ALIAS AND NOT A BRAND, and that is a measured choice rather than an omission. The property
 * worth having is that the id cannot be used as a secret, and what buys that is the secret being a
 * private field with no accessor, not a nominal type on the id: there is no published signature
 * anywhere that takes a secret, so there is no call site a brand would protect. Branding it would add
 * a third assertion site to a budget `platform_session.spec.ts` counts, in exchange for nothing, which
 * is the direction `00-foundation.md`'s discipline rule 3 argues against.
 */
export type PlatformSessionId = string

/**
 * Who the session says is acting, over a closed two-member union.
 *
 * `{ kind: 'system', name }` is the ledger line's name and not a free string at the call site: the
 * scan requires a system source to be spelled as an object literal whose `name` has a row in
 * `platform-sessions.ledger.json`, so every system principal that can exist is one a reviewer
 * approved. `{ kind: 'operator', id }` is what the host's `resolveOperator` answered, never what a
 * caller passed, which is the correction the review made to the validated report's spelling in the
 * first of its four places.
 */
export type PlatformPrincipal =
  | { readonly kind: 'operator'; readonly id: string }
  | { readonly kind: 'system'; readonly name: string }

/**
 * Proof that an operator is acting through a request sol's own middleware dispatched.
 *
 * It carries no members a caller can read, on purpose: it is a capability and not a data object. The
 * middleware mints one per dispatched context and records the context in a registry held BY
 * REFERENCE, so `operatorRequestOf(ctx)` can answer for a context it saw and refuse one it did not,
 * and nothing retains a context past its request.
 *
 * WHAT IT IS FOR, which is narrower than it looks. It is not authentication and it does not say who
 * the operator is. Its one job is to make sol, and never the caller, the party that asks the host who
 * is acting: the mint takes this token, looks the context back up, and passes THAT context to
 * `platform.resolveOperator`. The old tree states the same rule in prose and enforces it nowhere
 * (`admin_actor.ts:6-12`: the acting admin comes from a host hook and never from the request body).
 */
export interface OperatorRequest {
  /** The brand. Unwritable outside sol's middleware, and the reason a literal does not typecheck. */
  readonly [OPERATOR_REQUEST]: true
}

/**
 * What `tenancy.operatorRequestOf(ctx)` answers: the request, or the fact that this context is not
 * one sol dispatched.
 *
 * A RESULT OBJECT AND NOT A `null`, which is `01-diagnosis.md`'s R6 shape refused at a seam that
 * would otherwise grow one. "This context did not come through sol's middleware" is a legitimate
 * state of a satellite that dispatches its own requests, and a `null` would put it in the same
 * representation as a real answer, leaving every caller to remember which one it meant. SCP-05's
 * statement says it in those words: a context the framework's factory built, or one a caller
 * assembled, is a MEMBER and not an error the caller forgot to catch.
 */
export type OperatorRequestLookup =
  | { readonly kind: 'dispatched'; readonly request: OperatorRequest }
  | { readonly kind: 'not-dispatched' }

/**
 * Where a platform session comes from: an operator acting through a request, or code acting on its
 * own account.
 *
 * THE UNION IS EXCLUSIVE AND EACH MEMBER DECLARES THE OTHER KEY `never`, which is not decoration. The
 * review's second panel found the first version compiling an object that carried BOTH an operator and
 * a system shape when it was held in a variable, which would have let a caller present a system
 * source's ledgered grants while naming an operator. The `never` members are what refuse that even
 * outside the excess-property check.
 *
 * ONE RESIDUE IS RECORDED RATHER THAN CLOSED. An operator source written as a fresh literal carrying
 * an `id` is an excess-property error; the same object held in a variable compiles, and the `id` rides
 * along naming nobody, because this type has no member for it and `resolveOperator` reads the
 * dispatched context alone (**Observed**, `_evidence/review-2026-09-16/types/RESULT.txt`). So the
 * control is the resolver's INPUT and not the compile error: there is no path by which that `id`
 * becomes the principal.
 */
export type PlatformSource =
  | {
      /** An operator acting through a request sol dispatched. */
      readonly operator: { readonly request: OperatorRequest }
      readonly system?: never
    }
  | {
      /**
       * Code reading across tenants on its own account: a sweep, a scheduled verify, a provider
       * webhook looking a customer up by the provider's id, the operator command `tenant_exec`.
       *
       * `name` is matched against `platform-sessions.ledger.json` by the scan, which also requires
       * this object to be a literal at the call site, so a source built at runtime is a scan hit
       * rather than an unledgered session.
       */
      readonly system: { readonly entry: ScopeEntryKind; readonly name: string }
      readonly operator?: never
    }

/**
 * What the host's `platform.resolveOperator(ctx)` answers.
 *
 * `anonymous` is a MEMBER, so "nobody is signed in" is a state the mint reads and refuses with a
 * typed error, rather than a `null` each caller checks or forgets to. The hook is asked by sol with
 * the context the request brand was minted for, never with one a caller handed in.
 */
export type OperatorResolution =
  | { readonly kind: 'operator'; readonly id: string }
  | { readonly kind: 'anonymous' }

/** What the host's `platform.authorize` is asked, with the principal sol resolved rather than one a caller named. */
export interface PlatformAuthorizationRequest {
  readonly principal: PlatformPrincipal
  readonly grants: PlatformGrantSet
  readonly reason: string
}

/**
 * What the host's `platform.authorize` answers.
 *
 * THE SESSION CARRIES THE INTERSECTION of what was asked and what was returned, so a grant the
 * authorizer returns UNASKED is dropped. SCP-05's Mutant field names both halves: an authorizer
 * returning a grant the caller did not ask for yields a session without it, and the null mutant is an
 * authorizer returning a subset, which yields exactly that subset. A host that wants every signed-in
 * operator to hold everything writes that in one line of its own source and the doctor lists it,
 * which is section 7's decision 5 and is why there is no acknowledgement flag here.
 */
export type PlatformAuthorization =
  | { readonly kind: 'granted'; readonly grants: readonly PlatformGrant[] }
  | { readonly kind: 'refused'; readonly why: string }

/** What a caller declares when it opens a session. */
export interface PlatformSessionOptions {
  /**
   * What the caller asks for, non-empty over the closed vocabulary. The session carries the
   * intersection with the authorizer's answer for an operator source, and exactly this set for a
   * system source, whose grants are chosen by the code that opens it and reviewed in its ledger line.
   */
  readonly grants: PlatformGrantSet

  /**
   * Why this session exists, in the operator's words or the sweep's. Required, for the reason SCP-02
   * makes `unscoped`'s reason required: a privileged act with an optional justification is one whose
   * ledger row reads as a fact with no cause, and the most privileged rows the platform writes are
   * exactly where `01-diagnosis.md`'s condition two was measured in the old tree.
   */
  readonly reason: string

  /**
   * How long this session stays open, in milliseconds. Optional, with precedence call, then host
   * config, then `DEFAULT_PLATFORM_SESSION_HORIZON_MS`, and every route clamped by
   * `MAX_PLATFORM_SESSION_HORIZON_MS` in sol and again by the ledger's open function in SQL.
   *
   * It is per-call for the reason SCP-01's is per-door: a twenty-minute report asks for twenty
   * minutes and appears in review, instead of every host raising one number to suit its slowest
   * report. Section 7's decision 6 settled both numbers as guesses to revise against real report
   * durations.
   */
  readonly horizonMs?: number
}

/**
 * SCP-05's value: an open platform session.
 *
 * A caller obtains one only as the argument `tenancy.runAsPlatform` hands its callback, and it is
 * open for exactly that callback's lifetime: sol opens the ledger row before `fn` runs and closes it
 * when `fn` settles, resolved or thrown. Holding the object past `fn` buys nothing, because what the
 * engine reads is the row and the row is closed.
 *
 * WHY IT IS AN INTERFACE HERE AND A CLASS THERE. `08-scope.md` describes "a class with a private
 * constructor and a unique-symbol brand". The class is in `scope/platform_session.ts`, which no entry
 * publishes, and what `/types` publishes is this interface, so a host naming `PlatformSession` names
 * a shape and not a constructor. That is the same arrangement rather than a weaker one: the private
 * constructor refuses `new PlatformSession(...)` inside this package, and outside it the name does
 * not resolve to anything constructible at all. Both halves of the invariant's sentence hold, and the
 * brand is what refuses a literal in either place.
 *
 * THE SECRET IS NOT A MEMBER. It is 64 hexadecimal characters from a cryptographic source, held in a
 * private field of the class, never serialized and never exposed, and it is what `06-isolation.md`'s
 * ISO-13 claim carries in wave 4 and what the close function takes. {@link PlatformSessionId} says
 * why the id is published and the secret is not.
 */
export interface PlatformSession {
  /**
   * The brand. Unwritable outside the mint, and the reason a literal does not typecheck. It is `true`
   * rather than a nominal tag because nothing reads it: its only job is to be absent from every
   * object nobody minted.
   */
  readonly [PLATFORM_SESSION]: true

  /** The correlation id audit rows carry and `sol:platform:revoke` takes. Not a claim. */
  readonly id: PlatformSessionId

  /** Who is acting, as sol resolved them: the host's answer for an operator, the ledger line's name for a sweep. */
  readonly principal: PlatformPrincipal

  /**
   * What this session may do: the intersection of what was asked and what was granted.
   *
   * Carried as a plain readonly array rather than a non-empty tuple, because an intersection CAN be
   * empty: a roster row that holds none of the asked grants opens with the empty set and records
   * both, which is the behaviour the hardening pass's closing round took over refusing the whole
   * session. An on-call operator entitled to one of the two grants they asked for gets that one.
   */
  readonly grants: readonly PlatformGrant[]

  /** Why it was opened, as the caller gave it, carried into every row this session writes. */
  readonly reason: string

  /** The epoch-millisecond instant after which the engine stops admitting this session's reads. */
  readonly expiresAt: number

  /**
   * Enter one tenant's data as this platform principal, and run `fn` inside the tenant scope.
   *
   * It requires `tenant:enter` and refuses without it. The tenant is classified through
   * `07-lifecycle.md`'s LIF-02 like every other entry, so an operator reaching a suspended tenant
   * says so in `accepts` and is refused when it does not; a platform session widens who may enter,
   * never which states may be entered. The scope it mints carries this session as its actor, which
   * is what puts an operator's name on every row written inside it and what lets sol's adapter ask
   * the ledger, before each statement, whether this session is still open.
   *
   * THE HORIZON IS NOT A PARAMETER AND THAT IS THE INVARIANT'S OWN WORDING: the scope gets a horizon
   * "no later than the session's expiry", so the bound is the unit of work the session was opened
   * for and not a second number chosen here. A caller that needs longer asks `runAsPlatform` for a
   * longer session, which is one place, appears in one audit row, and is capped by
   * `MAX_PLATFORM_SESSION_HORIZON_MS` in sol and again in SQL. Section 7's decision 6 is that
   * argument: one session per unit of work, and a report longer than the maximum re-opens and is
   * recorded twice.
   *
   * IT IS THE ONLY WAY INTO A TENANT FROM A REQUEST THAT RESOLVED NONE, which is section 7's
   * decision 8 and the behaviour change SCP-05's additive field prices. A host entering a tenant
   * from its central domain, a signup flow or a provider webhook, does so here inside a ledgered
   * system session; `tenancy.run` on that path is refused under `seal.tenant_context`, because an
   * operator's work recorded as the tenant's own is the thing this invariant exists to end. A
   * request that resolved tenant X keeps today's seal and cannot enter any other tenant whatever its
   * actor.
   */
  enterTenant<T>(
    tenant: TenantModelContract,
    options: {
      /**
       * What this entry accepts, in LIF-03's vocabulary and non-empty. Required, for the reason
       * every other door requires it: an operator entering a tenant is most often entering one that
       * is suspended or half provisioned, and a door that decided that for them would either refuse
       * the case the session exists for or admit every case silently.
       */
      readonly accepts: ScopeAdmissionSet
      /**
       * Skip the opt-in soft connection cap, as every other door's option does. Defaults to false.
       * An operational sweep across many tenants sets it; a single operator read does not need to.
       */
      readonly bypassSoftCap?: boolean
    },
    fn: () => T | Promise<T>
  ): Promise<T>

  /**
   * Close this session early, before `fn` settles.
   *
   * It takes the secret the object holds, which is why the holder can close its own session and
   * nothing that merely read an id can close anyone's. Ending ANOTHER principal's session is not a
   * runtime operation at all: it is `sol:platform:revoke` on the provisioning connection, which is
   * section 7's decision 9, because the runtime role is what every request and job runs as and a
   * close by id would let any of them end any operator's session from an id read out of an audit row.
   *
   * Calling it twice is not an error: the second call is a no-op, because a close is a state and not
   * an event, and a `fn` that closes early and then throws would otherwise fail inside sol's own
   * settle path.
   */
  close(reason: string): Promise<void>

  /**
   * Open a read across tenants on the shared plane, and run `fn` inside it.
   *
   * It is ISO-13's first mint and one of the two places in this package that set the platform claim.
   * The transaction is read only and at read committed, both of which the engine checks rather than
   * trusts: a write inside it fails `25006`, an attempt to change either mode after the first
   * statement fails `25001`, and a claim presented in a repeatable-read transaction is refused,
   * because a closure performed from another connection is invisible to a repeatable-read snapshot
   * and the session would keep reading after it was closed.
   *
   * WHAT IT DOES NOT TAKE IS A TENANT, and that is the whole difference from `enterTenant`.
   * This transaction carries no tenant claim at all, so the tenant policy admits none of its rows
   * and the platform policy is what admits them, per relation and per grant. A sweep therefore reads
   * exactly the relations whose model declared a grant this session holds, and a relation whose
   * model declared `denied` stays unreadable to every session there can ever be.
   *
   * THE SECRET NEVER REACHES THE CALLER. `fn` is handed a Lucid transaction client carrying this
   * session, so a sweep can attribute what it writes elsewhere, and the claim it presented is
   * transaction-local and gone at commit.
   */
  readTransaction<T>(fn: (trx: PlatformReadTransaction) => T | Promise<T>): Promise<T>

  /**
   * Open a read-write transaction that may write the rows no tenant owns, and run `fn` inside it.
   *
   * It is ISO-13's second mint. The engine admits exactly one write from it, an insert or a delete of
   * a null-tenant row of a relation whose `tenantNull` is `unattributed`, under
   * `shared-plane:write-unattributed` and that relation's own grant; every other write meets the
   * tenant policy and is refused. A member of `13-audit-worm.md`'s `IMMUTABLE_TABLES` has no platform
   * write policy at all, because WRM-11 owns its appends and a second route to them is a second
   * answer to who may write the evidence.
   *
   * IT IS A SEPARATE GRANT AND A SEPARATE MINT FROM THE READ, which is the shape the grant registry
   * already carries: a sweep that reports is overwhelmingly more common than one that writes, and a
   * single mint covering both would make every reporting principal a writer. The two never share a
   * transaction, because permissive policies combine with `OR` and a transaction carrying both claims
   * would read every tenant; `check-rls-scope-choke.mjs` is what keeps them apart.
   */
  unattributedTransaction<T>(fn: (trx: UnattributedWriteTransaction) => T | Promise<T>): Promise<T>
}

/**
 * ISO-13's first value: a Lucid transaction client whose engine admits a read across tenants.
 *
 * IT EXTENDS A THIRD-PARTY TYPE FOR THE REASON `ScopedTransaction` ALREADY RECORDS, and that is a
 * decided question rather than a convenience: ABI-03's allowlist takes Lucid's
 * `TransactionClientContract` as its one class-two entry, answered by the user on 2026-11-01,
 * because a structural stand-in would leave the brand unforgeable and also unusable, since a host
 * would hold a value no Lucid builder accepts.
 *
 * ISO-13's mechanism field calls the two "type aliases carrying a unique-symbol brand, not classes",
 * and these are interfaces extending one, which is the same property by the spelling this package
 * already uses twice. What the invariant's sentence is about is that neither is a class with a
 * constructor a caller could reach, and an interface has none to reach. Writing these two as type
 * aliases intersecting the Lucid contract, while `ScopedTransaction` beside them is an interface
 * extending it, would be two spellings of one construct, which is the thing discipline rule 3
 * refuses.
 *
 * The session is a member rather than a separate argument because every reader of this transaction
 * needs it: the adapter asks whether the session is still open before each statement, the audit path
 * attributes what the sweep writes, and the relation hooks read the brand to tell a declared sweep
 * from a query that forgot its scope.
 */
export interface PlatformReadTransaction extends TransactionClientContract {
  /** The brand. Unwritable outside the mint, and the reason a literal does not typecheck. */
  readonly [PLATFORM_READ_TRANSACTION]: true

  /** The session that opened it, whose grants are what the engine admitted the read under. */
  readonly session: PlatformSession
}

/**
 * ISO-13's second value: a Lucid transaction client whose engine admits a write to the rows no tenant
 * owns.
 *
 * It is a distinct type from {@link PlatformReadTransaction} and not a mode of it, for the reason the
 * two brand symbols carry: the places that admit one and refuse the other are signatures rather than
 * runtime comparisons, and a single type would turn each of them into a field read.
 */
export interface UnattributedWriteTransaction extends TransactionClientContract {
  /** The brand. Unwritable outside the mint, and the reason a literal does not typecheck. */
  readonly [UNATTRIBUTED_WRITE_TRANSACTION]: true

  /** The session that opened it, whose grants are what the engine admitted the write under. */
  readonly session: PlatformSession
}
