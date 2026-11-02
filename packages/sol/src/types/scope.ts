import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import type { ScopedPlane } from './isolation_kind.js'
import type { TenantModelContract } from './contracts.js'
import type { TenantLifecycleDisposition, TenantRefusalReason } from './lifecycle.js'
import type { PlatformSession } from './platform_session.js'

/**
 * LIF-02's branded handle: the proof that a tenant was classified, and the only thing an isolation
 * driver will open a connection for.
 *
 * The frozen package let any caller reach a tenant's database with a tenant id and nothing else:
 * `getActiveDriver().connect(tenant)` took the model, asked no questions, and `07-lifecycle.md`
 * section 2 measured ten background sites that did exactly that with no lifecycle check anywhere on
 * the path. LIF-01 gave those sites a vocabulary to check WITH. It did not take away the spelling
 * that skips the check, which is this invariant's job: `connect` now requires a value that cannot be
 * written down, so the only way to obtain one is to go through the function that classifies.
 *
 * WHAT MAKES IT UNFORGEABLE, and what does not. The brand is a `unique symbol` key this module
 * declares and does NOT export, so no other module can write that property and a literal of the right
 * shape is a type error at every call site: that is the mutant
 * `_evidence/review-2026-09-16/types/p6_scope_actor.ts` recorded as `forged`. What the brand does not
 * stop is a cast, and nothing in TypeScript can: `x as ActiveTenantScope` compiles anywhere. So the
 * discipline is the one `sdk/brands.ts` already carries for the identifier brands, one sanctioned
 * assertion site, and `scope/active_tenant_scope.ts` is it. The guard that holds it is a scan and not
 * the compiler, which `07-lifecycle.md`'s LIF-02 states in those words.
 *
 * ONE OBJECT AND NOT THREE HANDLES. `AUDIT-2026-09-14.md` section N argued the design out of a scope,
 * a connection and a transaction that each knew a different half of the truth, so every tenant fact
 * travels here: the model, the disposition that admitted it, and how the scope was entered. This is
 * also the `AsyncLocalStorage` store itself rather than something beside it, which is what lets
 * SCP-01's horizon check read the scope back per query instead of trusting an entry-time check.
 *
 * EVERY MEMBER IS HERE NOW, AND THE LAST ONE ARRIVED ON THE RULE THIS PARAGRAPH USED TO STATE. It
 * said that SCP-05 adds the `actor` and that the field was not written yet, because a field with no
 * reader is the R4 shape this design exists to refuse. {@link ScopeActor} is that field, and it
 * landed in the same commit as its three readers: `session.enterTenant`, which is the only thing
 * that sets it to a session, the adapter's per-statement check, which asks the ledger whether that
 * session is still open, and the widened `seal.tenant_context`, which refuses a tenant scope opened
 * by a request that resolved no tenant unless the actor is one. `expiresAt` arrived on exactly the
 * same rule, with SCP-01, beside the per-query comparison that reads it.
 */
declare const ACTIVE_TENANT_SCOPE: unique symbol

/**
 * SCP-04's brand, on exactly the same footing and declared here for exactly the same reason.
 *
 * `scope/scoped_transaction.ts` is the one place a value of this type is produced, and the key below
 * is a `unique symbol` this module declares and does NOT export, so no other module can write it and
 * a literal of the right shape is a type error. What it does not stop is a cast, which nothing in
 * TypeScript can, so `08-scope.md`'s SCP-04 says in its own words that the fabrication is a CI
 * failure and not a compile error, and the scan in `active_tenant_scope_mint.spec.ts` is what holds
 * it to one site for this brand the way it already does for the one above.
 */
declare const SCOPED_TRANSACTION: unique symbol

/**
 * How a scope was entered. SCP-03's closed array, landing here because LIF-04's refusal event has to
 * say which door refused and a transport map is a `Record` over it. SCP-03's own subject, a
 * bootstrapper's `enter` and `leave` receiving the kind, is a later invariant and does not land with
 * this one; what lands is the vocabulary it is stated in.
 *
 * `tick` is a scheduled run and is distinct from `job` on purpose: a queue job was enqueued by
 * someone, a tick was not, so the two differ in who to tell when work is refused.
 */
export const SCOPE_ENTRY_KINDS = ['request', 'job', 'command', 'tick'] as const

export type ScopeEntryKind = (typeof SCOPE_ENTRY_KINDS)[number]

/**
 * What a caller may declare it accepts. `serve` plus every refusal reason, so the set a caller writes
 * is stated in the same vocabulary the classifier answers in and no caller has to translate.
 *
 * LIF-03 is what makes the declaration load-bearing: it constrains the array to be non-empty, gives
 * the destructive operations their explicit sets, and adds the scan that counts how many sites admit
 * a refused tenant. What lands with LIF-02 is the parameter and its requiredness, because the measured
 * alternative was worse: four of the shipped migration commands select their tenants with
 * `includeDeleted: true` and no status filter, so a door admitting `serve` alone would refuse
 * `tenant:migrate` on precisely the provisioning tenants that migration makes active.
 */
export type ScopeAdmission = 'serve' | TenantRefusalReason

/**
 * The admission set a caller declares at the door, over the closed vocabulary and NON-EMPTY.
 *
 * LIF-03's own Mechanism: `readonly [ScopeAdmission, ...ScopeAdmission[]]` rather than
 * `readonly ScopeAdmission[]`, so `accepts: []` is a type error and not merely a value this
 * package chooses to refuse at runtime. `07-lifecycle.md`'s own Mutant field names exactly this:
 * "pass an empty array: type error on the non-empty constraint." Every existing call site already
 * passes a non-empty literal or one of the two named sets below, so this landed with no call site
 * to touch; what it closes is the one a reviewer would otherwise have to catch by eye.
 */
export type ScopeAdmissionSet = readonly [ScopeAdmission, ...ScopeAdmission[]]

/**
 * On whose authority this scope was opened: the tenant's own work, or a platform principal reaching
 * into it through SCP-05's session.
 *
 * IT IS A TWO-MEMBER UNION AND NOT `PlatformSession | undefined`, which is the whole reason the
 * member is worth having. `08-scope.md` writes both halves in its own words: the HTTP path opens the
 * request's scope "with the tenant actor", and `session.enterTenant` mints one "with the actor member
 * LIF-02 now carries set to this session". An optional session would fold those two into one
 * representation and leave every reader deciding what an absence meant, which is
 * `01-diagnosis.md`'s R6 shape and the condition this design counted 39 times in the old core. With
 * two members, "this is the tenant's own work" is a thing the scope SAYS rather than a thing a
 * reader infers from a missing field.
 *
 * THE NAME IS PUBLISHED AND SCP-05'S ADDITIVE FIELD DID NOT PREDICT IT, which is named here because
 * this is where a reader meets it. That field lists the session, its id, the principal, the source,
 * the request brand and the grant vocabulary; it describes this one only as "the actor member",
 * because the invariant's prose never had to give the member's TYPE a name. `ActiveTenantScope` is
 * published from `/types`, so its member's type has to be too, or the signature reaches a
 * declaration no entry exports, which is the `ae-forgotten-export` class
 * `DECISION-2026-10-01-cross-entry-class.md` settled. The alternative was to inline the union in the
 * interface, which publishes no new name and costs a host the ability to write `ScopeActor` in its
 * own code while still obliging it to handle both members. That is a worse trade in the same
 * direction `00-foundation.md`'s discipline rule 12 argues: a closed vocabulary a consumer cannot
 * name is one it exhausts by copying.
 *
 * WHAT A `platform` ACTOR IS NOT IS A CLAIM. It carries the session OBJECT, and the object's secret
 * is a private field no reader here can reach, so holding a scope whose actor names a session buys
 * nothing the session itself does not already buy its holder. What it buys sol is the per-statement
 * question: the adapter asks the ledger whether THAT session is still open, so a revoke lands on an
 * operator's tenant scope at its next statement.
 */
export type ScopeActor =
  | {
      /** Ordinary tenant work: a request on the tenant's own domain, a job, a tick, a command. */
      readonly kind: 'tenant'
    }
  | {
      /** A platform principal inside one tenant's data, through `session.enterTenant`. */
      readonly kind: 'platform'
      readonly session: PlatformSession
    }

/**
 * A classified tenant, and the only argument an isolation driver opens a connection for.
 *
 * Every field is `readonly` and the handle is a value rather than a class, so it crosses an
 * `AsyncLocalStorage` boundary unchanged.
 *
 * THE STRUCTURED-CLONE HALF OF THAT SENTENCE IS GONE AND SCP-04 IS WHY, measured before it was
 * taken rather than after. `transaction` is a function, and a function is not cloneable, so this
 * value no longer survives `structuredClone` or a `postMessage`. What made it the right trade is
 * that nothing clones it: `structuredClone`, `postMessage`, `new Worker` and `worker_threads` appear
 * nowhere in `packages/sol/src` or `packages/sol/tests`, and the one place the scope used to be
 * serialised, `tenant_log_context.ts`'s `bind`, already projects two fields instead of spreading the
 * store. `08-scope.md`'s SCP-04 spells the mint `scope.transaction(fn)`, so a free function taking
 * the scope would have been this package diverging from the invariant in order to keep a property no
 * caller uses. The divergence is named here instead, on the footing LIF-02's three already have: the
 * day something in this package needs to clone a scope, the mint moves off the object and this
 * sentence is what says so.
 */
export interface ActiveTenantScope {
  /**
   * The brand. Unwritable outside the one mint, and the reason a literal does not typecheck. It is
   * `true` rather than a nominal tag because nothing reads it: its only job is to be absent from
   * every object nobody minted.
   */
  readonly [ACTIVE_TENANT_SCOPE]: true

  /** The tenant this scope admits, carried as the model so `connect` needs no second argument. */
  readonly tenant: TenantModelContract

  /**
   * The tenant id, which is `tenant.id` and is carried flat because the adapter reads it on every
   * query routing and a hot path should not walk a model to find it.
   */
  readonly tenantId: string

  /** Which door opened this scope, for LIF-04's refusal event and for SCP-03's bootstrappers. */
  readonly entry: ScopeEntryKind

  /**
   * SCP-05's actor: on whose authority this scope was opened.
   *
   * `{ kind: 'tenant' }` for every door in this package but one, and
   * `{ kind: 'platform', session }` for the one, which is `session.enterTenant`. The mint in
   * `scope/active_tenant_scope.ts` writes it, and it is REQUIRED on the scope even though the mint
   * takes it optionally: what the mint defaults is which actor, and what this member refuses is a
   * scope that does not say. See {@link ScopeActor} for why that is a union and not an optional
   * session.
   *
   * ITS THREE READERS LANDED WITH IT, which is the rule this interface's own docblock states and the
   * reason the member is here and not in the commit that invented the session. The adapter checks a
   * platform actor's session against the ledger before every statement, `tenant_context_resolver.ts`
   * reads it to decide whether a request that resolved no tenant may open a tenant scope at all, and
   * the audit row `enterTenant` writes names the principal this points at.
   */
  readonly actor: ScopeActor

  /**
   * The disposition that admitted this tenant, which is `{ kind: 'serve' }` for ordinary work and a
   * refusal the caller declared it accepts for an operational path. Carried because a scope that
   * admitted a suspended or soft-deleted tenant is a fact its audit row has to state; its readers are
   * LIF-03's destructive paths and SCP-05's audit rows, and until those land nothing in this package
   * reads it, which is the ordering of `07-lifecycle.md` section 4 rather than an oversight.
   */
  readonly admitted: TenantLifecycleDisposition

  /**
   * SCP-01's horizon: the epoch-millisecond instant after which this scope obtains no connection.
   *
   * Stamped once by the mint and never extended, so "this job has been running since before the
   * tenant was suspended" stops being invisible. It is read on EVERY query routing rather than at
   * entry, which is the whole size of the exposure this field bounds: `AUDIT-2026-09-14.md` finding
   * 5 is what settled that, because a four-minute job checked only at entry keeps writing after its
   * tenant is suspended. A number rather than a `Date` because the adapter compares it on the hot
   * path and `Date.now()` is what it has in hand.
   */
  readonly expiresAt: number

  /**
   * SCP-04's mint: the only way to open a transaction against the tenant plane or the backoffice
   * plane, and the reason `{ client: trx }` stops being something any caller can assemble.
   *
   * It hands `fn` a {@link ScopedTransaction}, which is Lucid's own transaction client plus a brand
   * naming this scope's tenant, horizon and plane. The adapter then reads those facts off the client
   * alone, which is what turns "this client came from scope A and is being used inside scope B" from
   * a thing nothing can see into a refusal.
   *
   * IT IS A METHOD AND NOT A FREE FUNCTION, which is the spelling `08-scope.md` uses and whose one
   * cost this interface's own docblock now carries. A free `openScopedTransaction(scope, fn)` would
   * have kept the value cloneable and left the invariant's statement describing something this
   * package does not have.
   *
   * THE PLANE IS AN ARGUMENT AND SCP-04 SPELLS THIS `scope.transaction(fn)`, which is a divergence
   * measured by ISO-02 rather than a preference, and it is the one that makes the invariant's own
   * sentence true. A transaction lives on ONE Lucid connection, and the two planes this method
   * governs do not share one: under `schema-pg` and `database-pg` the tenant plane is
   * `driver.connectionName(tenantId)` and the shared plane is `backofficeConnectionName`, which is a
   * host's configured name and the connection `BackofficeBaseModel.connection` is set to at boot. So
   * a one-argument mint can reach exactly one of the two planes its block claims, and before ISO-02
   * it reached the tenant plane only, which is why nothing had asked: `forTenant` is the shared
   * plane's only entry and it lands here. There is no default argument, because a default plane is
   * the absence folded into an answer that `06-isolation.md`'s ISO-01 exists to delete, and a client
   * on the wrong connection is refused by the adapter rather than silently routed.
   */
  transaction<T>(plane: ScopedPlane, fn: (trx: ScopedTransaction) => T | Promise<T>): Promise<T>
}

/**
 * What a {@link ScopedTransaction} carries back about the scope that minted it: the tenant, the
 * horizon, and the door.
 *
 * IT IS A PROJECTION AND NOT THE SCOPE ITSELF, and the reason is one this package has already paid
 * for once. `ActiveTenantScope` carries the tenant MODEL, and `tenant_log_context.ts` had to stop
 * spreading the store into `logger.child` because that serialised a whole Lucid row, host metadata
 * column included, into every log line. A transaction that carried the model would put the same row
 * behind every client a satellite holds. These three fields are what `06-isolation.md`'s ISO-12
 * choke and SCP-01's horizon comparison actually read, and nothing else is anybody's business.
 *
 * THE CONNECTION NAME IS NOT HERE because Lucid already carries it: `QueryClientContract` declares a
 * readonly `connectionName`, and a scope-minted transaction is opened on
 * `db.connection(driver.connectionName(tenantId))`, so `trx.connectionName` IS the name the driver
 * derived. SCP-04's compare reads Lucid's own field rather than a second copy of it, which is the
 * one place this invariant costs less than its block expected.
 */
export interface ScopedTransactionScope {
  /** The tenant the minting scope admits. */
  readonly tenantId: string

  /** SCP-01's horizon, so a transaction held past it is refused on its next query. */
  readonly expiresAt: number

  /** Which door opened the minting scope, so a refusal says where to look. */
  readonly entry: ScopeEntryKind

  /**
   * Which plane this transaction was opened against, which is what the adapter's connection compare
   * needs in order to know what the right connection IS.
   *
   * IT IS HERE BECAUSE THE COMPARE WAS WRONG FOR ONE OF THE TWO PLANES SCP-04 GOVERNS, measured by
   * ISO-02 on the first call site that needed a shared-plane client. The compare derived its expected
   * connection from `driver.connectionName(scope.tenantId)` for both planes, and a shared-plane
   * relation lives on `backofficeConnectionName`, so a correctly minted backoffice transaction was
   * refused with `connection-mismatch` and the only client that could pass was one on the tenant's
   * own connection, where the relation is not. The plane is on the brand rather than inferred from
   * the connection name, because inferring it would mean comparing a name against a name to decide
   * which name to compare.
   */
  readonly plane: ScopedPlane
}

/**
 * SCP-04's value: a Lucid transaction client that knows which scope opened it.
 *
 * `forTenant` accepts this type and no other, which is `06-isolation.md`'s ISO-02 and landed with it:
 * the paragraph this one replaces said the compile-failure half of SCP-04 had no witness in this tree
 * and named the wave that would bring one. It is reached through `RowScopeBound`, which carries
 * the transaction the row-scope setting was set on, so the shared plane's entry cannot name a client
 * that is not one of these and cannot name one whose precondition was never established.
 *
 * IT EXTENDS A THIRD-PARTY TYPE ON PURPOSE AND THAT IS A DECIDED QUESTION. `03-abi.md`'s ABI-03
 * allowlist takes Lucid's `TransactionClientContract` as its one class-two entry, answered by the
 * user on 2026-11-01: a structural stand-in would leave the brand unforgeable AND unusable, since a
 * host would hold a value no Lucid builder accepts. The allowlist is a partition declared in prose
 * until `check-abi-foreign-types.mjs` exists, so no array here holds this entry yet.
 */
export interface ScopedTransaction extends TransactionClientContract {
  /**
   * The brand. Unwritable outside the one mint, for the same reason and by the same construct as
   * `ActiveTenantScope`'s.
   */
  readonly [SCOPED_TRANSACTION]: true

  /** The scope this transaction was minted from. */
  readonly scope: ScopedTransactionScope
}
