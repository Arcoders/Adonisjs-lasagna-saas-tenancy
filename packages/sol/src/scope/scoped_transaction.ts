import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import { getActiveDriver } from '../isolation/active_driver.js'
import { getConfig } from '../config.js'
import type { ScopedTransaction, ScopedTransactionScope } from '../types/scope.js'

/**
 * SCP-04's mint, and the ONE place a `ScopedTransaction` is made.
 *
 * `08-scope.md`'s SCP-04 is one sentence with three constructs behind it, and this file is the first:
 * a transaction against the tenant plane or the backoffice plane is opened here or it is opened
 * nowhere. The brand in `types/scope.ts` makes a literal a type error at every call site; it cannot
 * make a cast one, so the arrangement is the one LIF-02 already carries for `ActiveTenantScope` and
 * `sdk/brands.ts` has carried since the frozen tree for the identifier brands: one sanctioned
 * assertion behind a function that cannot return without having opened a real transaction on a
 * connection the driver named, and a scan rather than the compiler holding it to one site.
 *
 * WHAT THE BRAND BUYS, IN THE WORDS OF THE DEFECT IT CLOSES. The old core's own ledger row F94 calls
 * the adapter's explicit-client route "the one unsealed route to the wrong schema": open `trx` inside
 * tenant A's scope, hand it to a model as `{ client: trx }` inside tenant B's scope, and the query
 * reaches A's schema with no event. After this file there is a value the adapter can interrogate,
 * because the transaction knows which scope opened it, and `tenant_adapter.ts`'s
 * `assertClientBelongsToScope` is what interrogates it.
 *
 * IT LIVES IN `src/scope/`, WHICH IS PUBLISHED BY NO ENTRY, which is the layout doing the work rather
 * than a comment asking for it. `24-layout.md` section 3 gives this directory no entry, so nothing
 * here is importable by a host or a satellite: they name the TYPE, which `/types` publishes, and
 * reach the mint only through `scope.transaction`. That is also why the test seam below costs nothing
 * publicly.
 *
 * THE TWO CALLS IN THIS FILE ARE THE SCAN'S ONLY PERMITTED SHAPE, and they are permitted by name in
 * `scripts/check-no-raw-transaction.mjs` rather than by a row in its ledger. A choke declared in a
 * data file can be moved by editing data; this one moves only by editing the gate. The count is part
 * of the shape: exactly one `.transaction(` and exactly one `.connection(` here, so a second
 * transaction inside the mint is as red as one outside it.
 */

/**
 * The one capability the mint needs from a Lucid client, which is narrower than `QueryClientContract`
 * on purpose: a stand-in in a spec implements one method instead of forty.
 *
 * Note that `transaction` below is a method SIGNATURE and not a call, which is why
 * `check-no-raw-transaction.mjs` reads call expressions off the AST instead of matching text. A scan
 * that matched `.transaction(` as a string would count this line, and the repository has already paid
 * twice for the lesson that a comment is not a cast and only a parser knows the difference.
 */
export interface TransactionOpener {
  transaction<T>(callback: (trx: TransactionClientContract) => Promise<T>): Promise<T>
}

/**
 * How the mint reaches Lucid, as a replaceable module-level function rather than an option on
 * `scope.transaction`.
 *
 * An option would be a published back door into the very thing this invariant closes: a caller who
 * can supply the opener can supply one that hands back a transaction on another tenant's connection,
 * and then the brand says what the caller chose rather than what the driver derived. A module-level
 * seam in a directory no entry publishes is reachable from a spec and from nothing else, which is the
 * same arrangement and the same reasoning as `isolation/unpublished/active_driver_seam.ts`.
 */
export const scopedTransactionSeam: {
  openOn: ((connectionName: string) => Promise<TransactionOpener>) | undefined
} = { openOn: undefined }

/** Test-only: route the mint's transactions through `openOn` instead of the Lucid db service. */
export function __setScopedTransactionOpenerForTests(
  openOn: (connectionName: string) => Promise<TransactionOpener>
): void {
  scopedTransactionSeam.openOn = openOn
}

/** Test-only: forget an injected opener, so the next mint resolves the real db service again. */
export function __resetScopedTransactionOpener(): void {
  scopedTransactionSeam.openOn = undefined
}

/**
 * Open a transaction on the connection the active driver derives for this scope's tenant, brand it,
 * and hand it to `fn`.
 *
 * THE CONNECTION NAME IS ASKED OF THE DRIVER AND NEVER OF THE CALLER, which is the half of SCP-04
 * the adapter's compare depends on. The adapter checks `trx.connectionName` against
 * `driver.connectionName(scope.tenantId)`, and both sides of that comparison come from the same
 * function: here, at mint time, and there, at query time. Under `schema-pg` and `database-pg` that
 * makes the compare discriminate between tenants; under `rowscope-pg` every tenant's rows live on the
 * central connection, which `06-isolation.md`'s ISO-05 says in those words, so there the compare says
 * nothing and the brand's tenant id is the only fact the adapter can check. That limit is SCP-04's
 * own, stated in its block, and not something this file can repair.
 *
 * THE HORIZON IS NOT RE-CHECKED HERE and the omission is deliberate. SCP-01 compares it on every
 * query routing, in `TenantContextResolver.currentId`, because `AUDIT-2026-09-14.md` finding 5
 * refused a check that happens only at a door: a transaction opened one millisecond before the
 * horizon and held for an hour is refused on its next query, which is the boundary that bounds the
 * exposure. Checking it here as well would be a second, weaker answer to a question already answered
 * at the one place that makes it per query.
 *
 * IT TAKES THE THREE FACTS AND NOT THE BRANDED SCOPE, which is not a convenience: the scope's own
 * brand is applied by an assertion in `active_tenant_scope.ts`, so at the moment the mint wires this
 * function in, the value being built does not yet have that type. Taking the projection keeps the
 * number of assertions in that file at one, which is what its own scan counts.
 */
// @sol-invariant SCP-04 brand
export async function openScopedTransaction<T>(
  scope: ScopedTransactionScope,
  fn: (trx: ScopedTransaction) => T | Promise<T>
): Promise<T> {
  const connectionName = await connectionFor(scope)
  const opener = await (scopedTransactionSeam.openOn
    ? scopedTransactionSeam.openOn(connectionName)
    : defaultOpener(connectionName))

  return opener.transaction(async (trx) => fn(brand(trx, scope)))
}

/**
 * Which Lucid connection a scope-minted transaction opens on, which is a function of the PLANE and
 * answers differently for each of the two.
 *
 * THIS BRANCH IS WHAT ISO-02 ADDED AND WHY SCP-04'S MINT TAKES A PLANE AT ALL. The function above
 * derived its connection from `driver.connectionName(scope.tenantId)` for every call, which is right
 * for the tenant plane and wrong for the other plane the invariant's own statement governs: a shared
 * backoffice relation lives in one schema on the connection a host configures as
 * `backofficeConnectionName`, which is the connection `isolation_wiring.ts` assigns to the backoffice
 * base classes at boot and the connection the adapter already routes those models to. So before this
 * branch the mint could reach exactly one of the two planes it claimed, and the only reason nothing
 * had noticed is that the shared plane's entry, `forTenant`, is ISO-02's and lands here.
 *
 * It is total over `ScopedPlane` and there is no default arm, so a fourth plane that becomes mintable
 * is a compile error in this function rather than a tenant-plane connection answered for a plane
 * nobody mapped.
 *
 * THE DRIVER IS RESOLVED ONLY FOR THE PLANE THAT NEEDS IT. A backoffice transaction asks the driver
 * nothing, because the shared plane's connection is the same one for every tenant under every driver,
 * which is `06-isolation.md`'s ISO-05 in those words, and resolving the registry anyway would put a
 * container lookup on a path that has no use for the answer.
 */
async function connectionFor(scope: ScopedTransactionScope): Promise<string> {
  if (scope.plane === 'backoffice') return getConfig().backofficeConnectionName
  const driver = await getActiveDriver()
  return driver.connectionName(scope.tenantId)
}

/** The Lucid db service, resolved lazily so this module imports no connection at load time. */
async function defaultOpener(connectionName: string): Promise<TransactionOpener> {
  const { default: db } = await import('@adonisjs/lucid/services/db')
  return db.connection(connectionName)
}

/**
 * THE ONE SANCTIONED ASSERTION. Everything above it has opened a real transaction on a real
 * connection the driver named; the assertion adds the brand and the scope projection to a value whose
 * provenance is this function and nothing else.
 *
 * The scope facts are frozen, because the transaction outlives the statement that built them and a
 * mutable `expiresAt` on a value the adapter trusts is a horizon a caller can extend.
 *
 * `Object.assign` mutates Lucid's own client rather than wrapping it, which is the right direction
 * here: a proxy or a spread would hand `fn` something that is not the object Lucid will commit, and
 * every Lucid builder taking a client takes it by identity.
 */
function brand(trx: TransactionClientContract, scope: ScopedTransactionScope): ScopedTransaction {
  const branded = Object.assign(trx, { scope: Object.freeze({ ...scope }) }) as ScopedTransaction
  // AND THE KNEX CLIENT TOO, which is finding 7 of the round of 2026-11-05 and the half that makes
  // the compare reachable at all on the spelling Lucid itself uses.
  //
  // WHAT WAS WRONG, MEASURED IN THE INSTALLED DEPENDENCY. The per-statement gate reads
  // `builder.client`, on the premise that `ModelQueryBuilder.useTransaction(trx)` replaces it after
  // the adapter has routed. In Lucid 22.4.2 that method is
  // `useTransaction(t) { this.knexQuery.transacting(t.knexClient); return this }`: it never touches
  // `this.client` at all. So the compare read a non-transaction, skipped its whole branch, and knex
  // meanwhile rebound the statement to the foreign transaction's connection. The brand above lives
  // on the LUCID transaction, so after that call nothing reachable from the builder carried it, and
  // no change of property could have fixed it. Lucid reaches that spelling on its own with a WRITE,
  // in `many_to_many/query_client.js`'s `detach` and `sync`.
  //
  // SO THE SCOPE IS ALSO PUT WHERE KNEX CARRIES IT. `transacting(t)` assigns `this.client = t.client`
  // (`builder-interface-augmenter.js`), and `t.client` is the object `makeTxClient` builds with
  // `Object.create(client.constructor.prototype)` in `knex/lib/execution/transaction.js`: a DISTINCT
  // object per transaction, not the base connection's client. That distinctness is the whole licence
  // for this line, and it was measured rather than assumed, because a shared client would have made
  // this brand mark every query on the connection as belonging to one tenant's scope, which is a far
  // worse defect than the one being closed. A knex `clone()` is `new this.constructor(this.client)`,
  // so it carries the same client and the brand survives cloning, which is why no separate `clone`
  // case is needed here either.
  //
  // `Symbol.for` rather than a module-private symbol, because this package already patches a
  // dependency's prototypes process-wide, so a duplicated module instance is a broken install either
  // way; a registry key at least keeps two instances agreeing. Non-enumerable, so nothing that walks
  // the client's own keys sees it.
  const knexClient = (trx as unknown as { knexClient?: { client?: unknown } } | undefined)
    ?.knexClient?.client
  if (knexClient !== null && typeof knexClient === 'object') {
    Object.defineProperty(knexClient, SCOPED_TRANSACTION_KEY, {
      value: branded,
      configurable: true,
      enumerable: false,
      writable: true,
    })
  }

  // AND EVERY SAVEPOINT OPENED FROM IT, which is root 5 of the round of 2026-11-07 and the half the
  // brand above cannot reach on its own.
  //
  // WHAT WAS WRONG, MEASURED IN THE INSTALLED DEPENDENCY. The brand is an OWN property of this
  // transaction's knex client, and knex builds every transaction client with
  // `Object.create(client.constructor.prototype)` in `makeTxClient` (`transaction.js:342`), storing
  // the parent nowhere: the parent is reachable only through closures. So a host calling
  // `trx.transaction(cb)` on a scoped transaction got a child whose client inherits nothing, and the
  // widened per-statement compare then refused the child `unbranded-client`. The distinctness that
  // licenses the brand above is the same distinctness that loses it here, which is why this is not a
  // property the first half could have been written differently to fix.
  //
  // A SAVEPOINT IS BRANDED WITH ITS PARENT'S SCOPE AND NOT WITH A FRESH ONE, because that is what it
  // is: knex's `savepoint()` runs on its parent's connection, inside its parent's transaction, so
  // the tenant whose claim admitted the parent is the tenant the child reads and writes. Minting a
  // new scope here would have invented authority the host never asked for.
  //
  // It recurses, so a savepoint of a savepoint is branded too, and `brand` is the only thing that
  // ever casts to `ScopedTransaction`, which the mint's cast-count contract scan holds.
  // GUARDED ON THE METHOD EXISTING, and that guard is not defensive dressing: the first version of
  // this bound `trx.transaction` unconditionally and four specs went red at once, because a double
  // that exercises the compare has no reason to carry a nested-transaction opener. A real Lucid
  // `TransactionClient` always has one. The runner named all four on the first run, which is what
  // the title instrument of `e520c5a` exists for.
  const openNested = (branded as { transaction?: unknown }).transaction
  if (typeof openNested === 'function') {
    const open = (openNested as (...a: unknown[]) => Promise<unknown>).bind(branded)
    Object.defineProperty(branded, 'transaction', {
      value: async (...args: unknown[]): Promise<unknown> => {
        const callback = args[0]
        if (typeof callback === 'function') {
          const run = callback as (child: TransactionClientContract) => Promise<unknown>
          return open(
            async (child: TransactionClientContract) => run(brand(child, scope)),
            ...args.slice(1)
          )
        }
        const child = (await open(...args)) as TransactionClientContract
        return brand(child, scope)
      },
      configurable: true,
      enumerable: false,
      writable: true,
    })
  }

  return branded
}

/**
 * Where the brand is put on the knex client, read back by `scopedTransactionOfBuilder`.
 *
 * It holds the LUCID transaction and not a copy of the scope facts, so the reader hands the gate the
 * same object the `options.client` route hands it and `assertClientBelongsToScope` needs no second
 * shape to understand: one compare, two ways in.
 */
const SCOPED_TRANSACTION_KEY = Symbol.for('@adonisjs-lasagna/sol:scoped-transaction')

/**
 * The scoped transaction a builder's statement will really run on, when the builder itself does not
 * carry it.
 *
 * This is the reader for the `useTransaction` route, and therefore for every relation path that
 * reaches it, `detach` and `sync` among them. It asks knex rather than Lucid because knex's client
 * is what decides the connection the statement goes to, which is the fact the compare is about.
 */
export function scopedTransactionOfBuilder(
  builder: unknown
): { connectionName?: string } | undefined {
  const client = (builder as { knexQuery?: { client?: unknown } } | null | undefined)?.knexQuery
    ?.client
  if (client === null || typeof client !== 'object') return undefined
  // Deliberately NOT routed through `knexTransactionOfBuilder` below, although every client this
  // function can succeed on is one that reader also admits. The two tests are independent so that
  // the branded route cannot be broken by a change to the `transacting` reading, which is a fact
  // about a dependency's internals rather than about sol's own mint.
  const carried = (client as Record<symbol, unknown>)[SCOPED_TRANSACTION_KEY]
  // Held to the same structural reading `scopeOfClient` uses, so a value planted on the knex client
  // by anything other than the mint above is not a scope: it has to carry a readable brand.
  if (scopeOfClient(carried) === undefined) return undefined
  // IT RETURNS THE COMPARE'S SHAPE AND NOT `ScopedTransaction`, deliberately, and the contract scan
  // is what taught it: `the ScopedTransaction mint casts exactly once` went red the moment this
  // function asserted the brand type, because a second assertion in the mint file is a second way to
  // PRODUCE the brand and would pass the one-file rule above it. This function produces nothing. It
  // reads a brand the mint already made, and what its one caller needs is the connection name, so
  // that is what it is typed as.
  return carried as { connectionName?: string }
}
// @sol-invariant-end SCP-04

/**
 * The knex transaction client a builder's statement will really run on, BRANDED OR NOT.
 *
 * WHY THIS EXISTS BESIDE ITS BRANDED SIBLING, which is finding 4 of the round of 2026-11-06 and a
 * hole the repair of finding 7 left behind rather than opened. `scopedTransactionOfBuilder` answers
 * only for a client the mint branded, so the per-statement gate read `undefined` for a transaction
 * the host opened itself and skipped its whole compare. That is F94's shape surviving on the one
 * spelling the repair was written for: `Model.query({ client: plainTrx })` is refused
 * `unbranded-client` today, and `Model.useTransaction(plainTrx)` reached the engine with nothing
 * compared, so the two routes to the same confusion disagreed. The gate asks this reader last, so an
 * unbranded transaction is handed to the same compare and gets the same refusal.
 *
 * `transacting === true` IS KNEX'S OWN MARK AND WAS MEASURED, not inferred from a name. Knex builds a
 * transaction's client in `makeTxClient` (`knex/lib/execution/transaction.js:342`) and line 348 of
 * that function is `trxClient.transacting = true`; nothing in `lib/client.js` sets the field on a
 * base client, and knex itself reads `this.client.transacting` at line 208 of the same file to choose
 * a savepoint over a BEGIN. So it is the fact knex uses to answer this very question, on the object
 * `transacting(t)` assigns to `builder.knexQuery.client`.
 *
 * IT IS A READ OF A DEPENDENCY'S INTERNALS AND THAT IS ITS WEAKNESS, stated rather than implied. A
 * knex major that renames the field makes this reader answer `undefined`, which fails OPEN: the
 * unbranded route would go uncompared again. `ISO-16`'s engine pin does not cover knex, so what holds
 * it is `isolation_statement_gate.spec.ts`'s case asserting the mark on a client built by the
 * installed knex, which goes red on the upgrade that moves it rather than on the first host query.
 */
export function knexTransactionOfBuilder(
  builder: unknown
): { connectionName?: string } | undefined {
  const client = (builder as { knexQuery?: { client?: unknown } } | null | undefined)?.knexQuery
    ?.client
  if (client === null || typeof client !== 'object') return undefined
  if ((client as { transacting?: unknown }).transacting !== true) return undefined
  return client as { connectionName?: string }
}

/**
 * The scope facts a client carries, or `undefined` when it carries none.
 *
 * THIS IS THE ONE PLACE THE BRAND IS READ, and it reads structurally rather than by the symbol key,
 * which is a weakness worth stating rather than hiding. The key is a type-level `unique symbol`: it
 * has no runtime existence at all, so there is nothing for a runtime check to look at. So this
 * function answers "does this client carry the three facts a scope-minted transaction carries", and a
 * hand-built object with those three fields answers yes.
 *
 * That is exactly the limit SCP-04 states for itself: a cast fabricates the brand, the fabrication is
 * a CI failure through the scan and not a compile error, and on that path the mechanism only makes
 * the bug less likely. What this reader buys is the case the invariant is actually about, which is a
 * REAL transaction opened in the wrong scope, and that one it refuses.
 *
 * It lives here and not in the adapter so the adapter needs no assertion naming `ScopedTransaction`,
 * which would be a second site in the count its own scan holds at one.
 */
export function scopeOfClient(client: unknown): ScopedTransactionScope | undefined {
  const scope = (client as { scope?: unknown } | null | undefined)?.scope
  if (scope === null || typeof scope !== 'object') return undefined
  const { tenantId, expiresAt, entry, plane } = scope as Record<string, unknown>
  if (typeof tenantId !== 'string' || typeof expiresAt !== 'number') return undefined
  if (typeof entry !== 'string') return undefined
  // The plane joined the projection with ISO-02, and it is read here rather than defaulted for the
  // same reason every other field is: a client whose brand carries no plane was not minted by the
  // function above, and answering `'tenant'` for it would be this reader deciding which connection
  // the adapter should have expected.
  if (plane !== 'tenant' && plane !== 'backoffice') return undefined
  return scope as ScopedTransactionScope
}
