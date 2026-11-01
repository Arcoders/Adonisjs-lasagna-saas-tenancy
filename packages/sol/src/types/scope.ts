import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import type { TenantModelContract } from './contracts.js'
import type { TenantLifecycleDisposition, TenantRefusalReason } from './lifecycle.js'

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
 * ONE MEMBER STILL ARRIVES LATER AND THE ORDER IS THE REASON. SCP-05 adds the `actor` with the
 * platform session that authorizes it. It is not written here now, because a field with no reader is
 * the R4 shape this design exists to refuse: it lands with the code that reads it. `expiresAt`
 * arrived on exactly that rule, with SCP-01, in the commit that also built the per-query comparison
 * that reads it.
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
   * naming this scope's tenant and horizon. The adapter then reads those two facts off the client
   * alone, which is what turns "this client came from scope A and is being used inside scope B" from
   * a thing nothing can see into a refusal.
   *
   * IT IS A METHOD AND NOT A FREE FUNCTION, which is the spelling `08-scope.md` uses and whose one
   * cost this interface's own docblock now carries. A free `openScopedTransaction(scope, fn)` would
   * have kept the value cloneable and left the invariant's statement describing something this
   * package does not have.
   */
  transaction<T>(fn: (trx: ScopedTransaction) => T | Promise<T>): Promise<T>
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
}

/**
 * SCP-04's value: a Lucid transaction client that knows which scope opened it.
 *
 * `forTenant(scope)` accepts this type and no other, which is `06-isolation.md`'s ISO-02 and lands in
 * wave 4. Until then the compile-failure half of SCP-04 has no witness in this tree, which the
 * invariant's own block says in those words, and what wave 3 observes is the brand, the adapter's
 * refusal and the scan.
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
