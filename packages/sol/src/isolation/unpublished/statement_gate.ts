import { ModelQueryBuilder } from '@adonisjs/lucid/orm'
import { InsertQueryBuilder } from '@adonisjs/lucid/database'
import type { LucidModel } from '@adonisjs/lucid/types/model'
import IsolationConfigException from '../../exceptions/unpublished/isolation_config_exception.js'
import { declaredPlane } from '../../models/unpublished/isolation_kind.js'
// BOTH FROM THE ADAPTER AND IN ONE DIRECTION ONLY, which is why this patch is installed from the
// provider's boot and not from the adapter's constructor. The adapter owns SCP-04's choke and
// SCP-05's actor read; if it also imported this module to install the patch the two would be a
// cycle, so `boot/isolation_wiring.ts` is the caller and the dependency runs one way.
import { assertClientBelongsToScope, assertPlatformActorStillOpen } from './tenant_adapter.js'
import {
  knexTransactionOfBuilder,
  scopedTransactionOfBuilder,
  scopeOfClient,
} from '../../scope/scoped_transaction.js'
import { assertScopeWithinHorizon } from '../../identity/tenant_context_resolver.js'

/**
 * SCP-04's and SCP-05's per-statement checks, installed ONCE on Lucid's query builder prototype.
 *
 * WHY A PROTOTYPE AND NOT THE BUILDER THE ADAPTER HANDS BACK, which is findings 7 and 8 of the round
 * of 2026-11-04 and the measurement that settled the shape. The checks used to be wrapped onto each
 * builder `TenantAdapter.query()` returned, and that covered exactly the builders the adapter
 * created. Lucid creates others:
 *
 *   `related().query()`, `load()`, `preload()` and a `preload`'s second statement all run on a
 *   builder the RELATION constructs, never the adapter, so none of them was checked. A platform
 *   session revoked out of process kept serving through every one of them.
 *
 *   `clone()` constructs a fresh builder directly, which is why the old wrapper had to wrap `clone`
 *   as a special case: `paginate` builds its COUNT query that way, and an unwrapped clone ran one
 *   statement per paginate with no check at all.
 *
 * `relations/base/query_builder.js` EXTENDS `ModelQueryBuilder` in the installed Lucid, so a wrapper
 * on the prototype reaches every one of those by inheritance, and the `clone` special case stops
 * being needed because a clone shares the prototype. One choke, one round trip per statement.
 *
 * WHY NOT LUCID'S OWN `before:fetch` HOOKS, which are awaited and would need no patching. Because
 * every hook site in `orm/query_builder/index.js` is guarded by
 * `isFetchCall = wrapResultsToModelInstances && knexQuery._method === 'select'`, and three real paths
 * reach `execQuery` with that false: a builder-level `update()` or `delete()`, whose `_method` is
 * `update` or `del`; a `.pojo()` read, which sets `wrapResultsToModelInstances = false`; and an
 * aggregate read through `.pojo()`. The adapter's four write overrides cover INSTANCE writes only, so
 * the wrapper is the only thing that has ever checked a bulk write. Moving to hooks would therefore
 * have opened a WRITE hole while closing a read one, which is why the decision of 2026-11-05 took the
 * prototype after that measurement rather than before it.
 *
 * THE PRICE, AND IT IS REAL. This patches a dependency's prototype, so it is process-wide and applies
 * to every Lucid model the host has, sol's and its own. Two things keep that honest. A model that
 * declares no plane is not sol's to route, so the SCP-04 compare is SKIPPED for it rather than
 * throwing `PlaneUndeclaredError` at a host whose own models never asked sol for anything, which is
 * read with `declaredPlane` and not `planeOf` for exactly that reason. And the session check returns
 * on its first line unless the active scope's actor is a platform session, so ordinary tenant work
 * pays one property read.
 *
 * WHAT IT STILL DOES NOT SEE, in `00-foundation.md`'s words rather than left for a reader to find. A
 * pivot write does not reach this prototype at all: `attach()` in
 * `orm/relations/many_to_many/query_client.js:253` runs `client.insertQuery().table(pivot)
 * .multiInsert(rows)`, which is not a `ModelQueryBuilder`. That class is covered separately, at the
 * client, by the decision of 2026-11-05. A raw `db.rawQuery` or `db.connection(name)` reaches neither
 * and is `08-scope.md` section 6's declared limit, owned by `06-isolation.md` section 7's decision 9.
 */

/** Whether the patch is installed, so a second provider boot in one process does not double-wrap. */
let installed = false

/**
 * Install the per-statement checks. Idempotent, and that is load-bearing rather than defensive:
 * wrapping twice would make every statement pay two ledger round trips, and a test suite that boots
 * the provider once per case would multiply it per case until the suite timed out.
 */
export function installStatementGate(drivers: {
  active: () => { connectionName: (tenantId: string) => string }
}): void {
  if (installed) return

  const prototype = ModelQueryBuilder.prototype as unknown as {
    execQuery?: (...args: unknown[]) => Promise<unknown>
  }
  const original = prototype.execQuery
  if (typeof original !== 'function') {
    throw new IsolationConfigException(
      `Refusing to boot: Lucid's ModelQueryBuilder has no execQuery on its prototype, so ` +
        `08-scope.md's SCP-05 per-statement check and SCP-04's statement-time compare cannot be ` +
        `installed and a revoked platform session would keep reading. This is a Lucid version skew, ` +
        `not a host misconfiguration.`
    )
  }

  installPivotWriteGate(drivers)

  prototype.execQuery = async function patched(this: unknown, ...args: unknown[]) {
    const builder = this as { client?: unknown; model?: LucidModel }

    // SCP-04 ON THE TRANSACTION THE STATEMENT WILL REALLY RUN ON, which is not always the one the
    // builder holds. Only a TRANSACTION is compared: the ordinary route resolves
    // `db.connection(name)`, a query client with no minting scope, and comparing that would refuse
    // every query sol serves.
    //
    // THE SENTENCE THAT USED TO BE HERE WAS FALSE AND IT WAS LOAD-BEARING. It said
    // `useTransaction(trx)` replaces `builder.client` after the adapter has routed, so reading
    // `builder.client` was the whole compare. Lucid 22.4.2's method is
    // `useTransaction(t) { this.knexQuery.transacting(t.knexClient); return this }`, which never
    // touches `this.client`: the compare read a non-transaction, took no branch, and knex rebound
    // the statement to the foreign transaction's connection. That is F94's read half, open on the
    // exact spelling this gate's own message named, and Lucid reaches it with a WRITE of its own in
    // `detach` and `sync`. Finding 7 of the round of 2026-11-05.
    //
    // So the builder is asked first, which is the `options.client` route and the whole
    // `Model.query({ client })` family, and knex is asked second through the brand the mint now
    // leaves on the per-transaction knex client. One compare, two ways in, and a clone shares the
    // knex client so it needs no case of its own.
    // KNEX IS ASKED FIRST, and the order is the mechanism rather than a preference. Knex's client is
    // what decides the connection the statement actually goes to, so when a brand is reachable there
    // it is the truth about this statement; `builder.client` is the fallback for the route where
    // knex was never retargeted, which is the whole `Model.query({ client })` family.
    //
    // ASKING THE BUILDER FIRST WAS WRONG AND THE WITNESS BELOW CAUGHT IT. With `builder.client`
    // preferred, a builder routed with this scope's own transaction and THEN retargeted by
    // `useTransaction(foreign)` compared the routed one, passed, and ran on the foreign connection:
    // the same hole in a narrower shape, introduced by the repair for it.
    //
    // AND AN UNBRANDED TRANSACTION IS ASKED FOR LAST, which is finding 4 of the round of 2026-11-06
    // and the hole the two readers above left between them. Both answer only for a transaction sol
    // can recognise: the brand on the knex client, or a Lucid transaction the builder itself holds.
    // A transaction the HOST opened with `db.transaction()` and attached with `useTransaction` is
    // neither, so `held` was `undefined` and the compare was skipped entirely. That is F94's read
    // half still open on the exact route the repair of finding 7 was written for, and it disagreed
    // with sol's own other door: `Model.query({ client: plainTrx })` has always been refused
    // `unbranded-client` here. `knexTransactionOfBuilder` answers for the unbranded case so the two
    // spellings reach one compare and one refusal. It is asked LAST because a branded client is also
    // a transacting client, so the order is what keeps the branded route reading its own brand.
    const model = builder.model
    // `declaredPlane` and not `planeOf`: a model with no plane belongs to the host and not to sol,
    // and refusing it here would break every non-sol Lucid model in the process. Read ONCE now,
    // because the horizon below needs the same answer: see finding 3 of the round of 2026-11-06.
    const plane = model ? declaredPlane(model) : undefined
    const retargeted = scopedTransactionOfBuilder(builder)
    const direct = builder.client
    const held =
      retargeted ??
      ((direct as { isTransaction?: unknown } | undefined)?.isTransaction === true
        ? direct
        : undefined) ??
      knexTransactionOfBuilder(builder)
    if (held !== undefined && plane !== undefined) {
      assertClientBelongsToScope(held as { connectionName?: string }, plane, () => drivers.active())
    }

    // SCP-01 ON EVERY STATEMENT, which is finding 10 of the round of 2026-11-05. The horizon was
    // compared in one place, `modelConstructorClient`, and Lucid reaches the engine on routes that
    // never go through it: `related(..).query()` builds from `Model.$adapter.modelClient(this)`,
    // which returns `instance.$trx` directly when one is set. So a scope that had outlived its
    // horizon kept serving relation reads for the whole life of the transaction, while SCP-01's
    // mechanism field says the horizon is re-read on EVERY query and names two exceptions that are
    // neither of these. Here it covers every builder statement, relation builders included, because
    // they inherit this prototype.
    //
    // AND IT IS GATED BY THE PLANE, EXACTLY AS THE COMPARE ABOVE IS, which is finding 3 of the round
    // of 2026-11-06 and the worst thing this gate has done. The call was unconditional, two lines
    // below a comment saying that refusing a model sol does not route "would break every non-sol
    // Lucid model in the process", which is precisely what it did: this is a patch on a DEPENDENCY'S
    // prototype, so a host's own `Order` model, declaring no plane and asking sol for nothing, was
    // refused `E_TENANT_SCOPE_EXPIRED` whenever the surrounding sol scope had aged out. The widening
    // was not noticed because the suite has no host-owned model in it, which is the shape of a
    // control whose subject nobody enumerated.
    //
    // THE CENTRAL PLANE IS EXEMPT AND THE REASON IS SCP-04'S OWN, not a convenience. The first line
    // of `assertClientBelongsToScope` is `if (plane === 'central') return`, under a docblock saying
    // the central plane "reaches the tenants registry, which belongs to no tenant, so there is no
    // scope for a client to belong to". A horizon is an expiry on a scope's authority over one
    // tenant's data, and the central plane carries none: `PLANE_ROW_SCOPE` has a tenant entry and a
    // backoffice entry and no third, and a central-plane read needs no scope at all, so bounding it
    // by a live scope's horizon refuses a read it does not protect. It also broke the refusal's own
    // prescription. `TenantScopeExpiredException` says "Long work must re-enter through tenancy.run,
    // which re-classifies the tenant", re-classification is a read of the central-plane registry, and
    // a host's `catch` runs INSIDE the scope that just expired, so the remedy the message names was
    // refused by the control that named it. Written as `!== 'central'` rather than as a two-plane
    // allowlist so a fourth plane arrives fail-closed and under this check rather than outside it.
    if (plane !== undefined && plane !== 'central') {
      assertScopeWithinHorizon(Date.now())
    }
    await assertPlatformActorStillOpen()
    return original.apply(this, args)
  }

  installed = true
}

/**
 * SCP-05's check on the insert path that reaches no model, which is finding 7's OTHER half.
 *
 * `attach()` and `detach()` do not produce a `ModelQueryBuilder` at all: the pivot write in
 * `orm/relations/many_to_many/query_client.js:253` is `client.insertQuery().table(pivot)
 * .multiInsert(rows)`, so it reaches neither the prototype patched above nor any model hook, and an
 * operator whose session had been revoked out of process could still link two rows. The decision of
 * 2026-11-05 was to cover it rather than declare it, so this patches `InsertQueryBuilder.prototype`,
 * whose single funnel is `exec` with `then` delegating to it.
 *
 * IT CHECKS THE SESSION AND THE TENANT, and the reason given for leaving the second out was false.
 * It said an insert query builder carries no model, so there is no plane to read and SCP-04's compare
 * has nothing to compare against. The plane is needed for exactly two of that function's refusals,
 * the plane compare itself and the expected-connection compare; `no-scope`, `unbranded-client` and
 * `tenant-mismatch` read nothing but the client and the active scope. So a transaction minted for
 * tenant A, used inside tenant B's scope, wrote pivot rows to A's connection with no refusal at all,
 * while the same instance's `save()` on the same transaction was refused `tenant-mismatch`. Finding 9
 * of the round of 2026-11-05.
 *
 * THE PLANE COMES OFF THE CLIENT'S OWN BRAND, which is what makes the compare callable here: a
 * scoped transaction knows which plane it was minted for, so nothing has to be invented to ask
 * whether it belongs to the scope running now. The plane compare then passes by construction, which
 * is correct rather than a dodge: this route has no model to disagree with it.
 *
 * WHAT IT STILL DOES NOT REACH, said rather than implied. A transaction carrying NO readable brand
 * is not compared, because the only plane available would be one this code invented, and an insert
 * on a plain connection is not compared either. Both are the raw-query hole `08-scope.md` section 6
 * declares and `packages/sol/raw-transaction.debt.json` holds; this gate narrows that hole to
 * unbranded clients instead of leaving every pivot write inside it.
 *
 * ITS SUBJECT IS WIDER THAN PIVOTS AND THAT IS A GAIN, not a side effect to apologise for. Every
 * `db.insertQuery()` in the process now carries the check, which takes a bite out of the raw-query
 * hole `08-scope.md` section 6 declares, and the check returns on its first line unless the active
 * scope's actor is a platform session.
 */
function installPivotWriteGate(drivers: {
  active: () => { connectionName: (tenantId: string) => string }
}): void {
  const prototype = InsertQueryBuilder.prototype as unknown as {
    exec?: (...args: unknown[]) => Promise<unknown>
  }
  const original = prototype.exec
  if (typeof original !== 'function') {
    throw new IsolationConfigException(
      `Refusing to boot: Lucid's InsertQueryBuilder has no exec on its prototype, so SCP-05's ` +
        `per-statement check cannot be installed on the pivot-write path and a revoked platform ` +
        `session could still link rows. This is a Lucid version skew, not a host misconfiguration.`
    )
  }

  prototype.exec = async function patched(this: unknown, ...args: unknown[]) {
    // THE COMPARE RUNS BEFORE THE AWAIT, which is the order `execQuery` already uses and which this
    // half did not: the authority check is a ledger round trip, and a statement that does not belong
    // to the active scope should be refused without paying for one. It also keeps the two refusals
    // in a fixed order, so a statement that is both outside its scope and carrying a revoked session
    // reports the tenant confusion rather than whichever check happened to resolve first.
    //
    // THE REASON THIS COMMENT USED TO GIVE WAS FALSE, which is finding 19 of the round of
    // 2026-11-06, and it is worth leaving the correction here because it reads so plausibly. It said
    // the ordering "is also what makes the compare observable at all", because "anything after the
    // first await reads the scope a microtask later than the statement was issued". It does not:
    // `tenancy`'s store is an `AsyncLocalStorage`, whose context propagates across every await in
    // the same asynchronous execution, so a read after `await assertPlatformActorStillOpen()`
    // returns the same scope object as a read before it. Nothing was measured; a microtask boundary
    // was assumed to behave like a scope exit. The ordering is still right, for the two reasons
    // above, which is exactly why a false reason for a correct line survives review.
    const client = (this as { client?: unknown }).client
    if ((client as { isTransaction?: unknown } | undefined)?.isTransaction === true) {
      const carried = scopeOfClient(client)
      // Only a client whose brand is readable: see the docblock above for why an unbranded one is
      // left to the raw-transaction ledger rather than compared against an invented plane.
      if (carried !== undefined) {
        assertClientBelongsToScope(client as { connectionName?: string }, carried.plane, () =>
          drivers.active()
        )
      }
    }
    await assertPlatformActorStillOpen()
    return original.apply(this, args)
  }
}

/** Test-only: forget the patch so a spec can install it over a fresh prototype. */
export function __resetStatementGateForTests(): void {
  installed = false
}

/** Whether the patch is installed, which is what a spec asserts rather than inferring. */
export function __statementGateInstalled(): boolean {
  return installed
}
