import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import type {
  PlatformSession as PlatformSessionContract,
  PlatformReadTransaction,
  UnattributedWriteTransaction,
} from '../../types/platform_session.js'
import { getConfig } from '../../config.js'
import { getActiveDriver } from '../active_driver.js'

/**
 * ISO-13's two mints: the only code in this package that presents a platform claim to the engine.
 *
 * `06-isolation.md`'s ISO-13 is one sentence about the engine and two about this file. A read across
 * tenants on the shared plane is admitted by a policy that calls a `SECURITY DEFINER` function, and
 * that function answers false unless the statement's transaction carries the claim this module sets.
 * So the engine is the boundary and this module is the one door through it, which is the division of
 * labour the invariant's mechanism field opens with: the engine holds against code that reaches the
 * database by another route, and this module holds against sol's own paths reaching it twice.
 *
 * THE CLAIM'S NAME IS MODULE PRIVATE AND IS NOT EXPORTED, which is a scan subject rather than a
 * preference. `check-rls-scope-choke.mjs` refuses any spelling that sets a setting of this name
 * outside this module, and it refuses an exported binding whose value is the name, because a
 * published constant is how the next satellite sets the claim itself with every gate green. A reader
 * who needs the name reads it here, in the one file whose job it is.
 *
 * THERE IS ONE SET SITE AND TWO MINTS, AND THAT DIVERGES FROM THE INVARIANT'S COUNT. ISO-13 says
 * "exactly two mints set the claim" and its scan field asks for "inside that module, exactly two set
 * sites", which reads the two mints as the two sites. Written that way the `set_config` call, the
 * claim's name and the stamp expression are spelled twice in one file, and the failure that buys is a
 * rename applied to one of them: the read mint and the write mint would then present claims under two
 * names, each refused by a policy reading the other, and nothing in the package could see it. So the
 * statement is issued by {@link setPlatformClaim} below, called once by each mint, and the property
 * the invariant's count exists for is held by the gate the other way round: one set site in this
 * module and exactly two functions reaching it, so a third mint is as red as a set site elsewhere.
 * The divergence is here rather than in a record because this is where a reader meets it.
 *
 * THE TRANSACTION'S MODE IS SET AND NOT OPENED, and that is measured against Lucid rather than
 * chosen. ISO-13 writes the read mint as `BEGIN TRANSACTION ISOLATION LEVEL READ COMMITTED READ
 * ONLY`, one statement. Lucid issues its own `BEGIN` when `transaction()` is called and offers no
 * read-only option, so the mode arrives as a `SET TRANSACTION` immediately after it, which PostgreSQL
 * accepts only before the transaction's first query and which therefore cannot be reordered without
 * failing. Everything the invariant asserts about the mode survives the spelling: a write inside the
 * read transaction fails `25006`, and a later attempt to change either the mode or the level fails
 * `25001`, because the first statement has by then been issued.
 *
 * WHAT THE SQLITE ARM IS, AND WHY IT IS A DECLARATION AND NOT A NAME. Under `sqlite-memory` there is
 * no row security, no settings and no catalog, so the mints open a plain transaction, set nothing and
 * hand out the same brands, which is what lets a unit suite exercise a sweep's shape with no engine
 * behind it. The condition is the active driver's own `protection` for the shared plane, which is
 * ISO-06's rule applied here: a driver that walls the plane with a row predicate gets the claim and
 * one that declared it has no engine backstop does not, and neither answer is a driver NAME compared
 * at this call site.
 */

/**
 * The platform claim's setting name.
 *
 * It is `app.platform_session` and it is deliberately not a published constant. See this module's
 * docblock for the scan that holds that, and ISO-09's catalog guard for the claim as the renderer's
 * check function reads it back out of its own body at boot.
 */
const PLATFORM_CLAIM = 'app.platform_session'

/**
 * The one capability the mints need from a Lucid client, narrowed for the same reason SCP-04's
 * `TransactionOpener` is narrowed: a stand-in in a spec implements one method rather than forty.
 */
export interface PlatformTransactionOpener {
  transaction<T>(callback: (trx: TransactionClientContract) => Promise<T>): Promise<T>
}

/**
 * How the mints reach Lucid, as a module-level seam rather than an option on either method.
 *
 * An option would be a published back door into the thing this invariant closes: a caller who can
 * supply the opener can supply one that never issues the claim, and then the brand says what the
 * caller chose rather than what the engine admitted. A module-level seam in a module no host can
 * import is reachable from a spec and from nothing else, which is the arrangement
 * `scope/scoped_transaction.ts` already carries.
 */
export const platformTransactionSeam: {
  openOn: ((connectionName: string) => Promise<PlatformTransactionOpener>) | undefined
} = { openOn: undefined }

/** Test-only: route both mints through `openOn` instead of the Lucid db service. */
export function __setPlatformTransactionOpenerForTests(
  openOn: (connectionName: string) => Promise<PlatformTransactionOpener>
): void {
  platformTransactionSeam.openOn = openOn
}

/** Test-only: forget an injected opener, so the next mint resolves the real db service again. */
export function __resetPlatformTransactionOpener(): void {
  platformTransactionSeam.openOn = undefined
}

/**
 * What the two mints need from the session, taken as an argument because the secret is a `#` field of
 * the `PlatformSession` class and this module is not that class.
 *
 * The secret travels as a parameter and is never stored here: it is read from the private field by
 * the session's own method, handed to the statement below as a binding, and dropped when the mint
 * returns. Nothing in this module retains it, which is what keeps `08-scope.md`'s claim that the
 * secret lives in one object true after this file exists.
 */
export interface PlatformMintArgs {
  readonly session: PlatformSessionContract
  readonly secret: string
}

// @sol-invariant ISO-13 brand
// ISO-13's two mints and the one set site they share. The span opens at the read mint and closes
// after the brand reader, so everything that presents a claim or recognises one is inside it.
/**
 * Open a read across tenants, run `fn` inside it, and let the engine decide what it may read.
 *
 * See `PlatformSession.readTransaction` for what the caller gets. The order of the three statements
 * is load bearing and it is the order ISO-13's statement field gives: the mode, then the claim, then
 * the assert. The assert is last because it is the thing that must see the claim, and it is before
 * `fn` because a row policy is not evaluated over a relation that yields no row, so a session that
 * expired, closed or lost its grant would otherwise read zero rows from an empty relation and raise
 * nothing, which is the absence read as an answer this bundle is named after.
 */
export async function openPlatformRead<T>(
  args: PlatformMintArgs,
  fn: (trx: PlatformReadTransaction) => T | Promise<T>
): Promise<T> {
  return openPlatformTransaction(args, 'read', (trx) => fn(trx as PlatformReadTransaction))
}

/**
 * Open a read-write transaction for the rows no tenant owns, and run `fn` inside it.
 *
 * See `PlatformSession.unattributedTransaction`. It differs from the read in one statement, the mode,
 * and in nothing else: the same claim, the same assert, the same brand construct. What separates what
 * the two may do is the engine, where the write policies name
 * `sol_platform_unattributed_write_allowed` and admit a null-tenant row of an `unattributed` relation
 * alone.
 */
export async function openUnattributedWrite<T>(
  args: PlatformMintArgs,
  fn: (trx: UnattributedWriteTransaction) => T | Promise<T>
): Promise<T> {
  return openPlatformTransaction(args, 'write', (trx) => fn(trx as UnattributedWriteTransaction))
}

// @sol-invariant-end ISO-13

// @sol-invariant ISO-13 choke
// ISO-13's one door: the shared body both mints run through, the ONE set site that presents the
// claim, and the assert that must see it. The order of the three statements is the invariant and
// not a style: the mode first because PostgreSQL admits `SET TRANSACTION` only before the first
// query, then the claim, then the assert, which is last because it is the thing that must see the
// claim and is before `fn` because a row policy is not evaluated over a relation that yields no
// row [N18].
/**
 * The two mints' shared body, which is everything except which mode it asks for and which brand it
 * hands out.
 *
 * It is one function rather than two for the reason this module's docblock gives about the set site:
 * the claim, the assert and the ordering between them are one fact, and a second copy of them is a
 * second thing to keep in agreement. The two exported mints above are what the gate counts, and each
 * of them is a signature a caller can reach and a brand a caller cannot forge.
 */
async function openPlatformTransaction<T>(
  args: PlatformMintArgs,
  mode: 'read' | 'write',
  run: (trx: TransactionClientContract) => T | Promise<T>
): Promise<T> {
  const config = getConfig()
  const connectionName = config.backofficeConnectionName
  const opener = await (platformTransactionSeam.openOn
    ? platformTransactionSeam.openOn(connectionName)
    : defaultOpener(connectionName))

  // ISO-06's rule at this call site: the driver's own answer for the shared plane, never its name. A
  // driver that declared no engine backstop there has no setting to set and no function to call, and
  // asking it anyway would fail the mint on the one driver whose whole purpose is to run with no
  // engine behind it.
  const driver = await getActiveDriver()
  const claimed = driver.protection.backoffice.backstop === 'row-scope'

  return opener.transaction(async (trx) => {
    if (claimed) {
      // The mode first, because PostgreSQL admits `SET TRANSACTION` only before the transaction's
      // first query, and because a read mint that set its claim before its mode would be a
      // read-write transaction carrying a platform claim for the length of one statement.
      await trx.rawQuery(
        mode === 'read'
          ? 'set transaction isolation level read committed read only'
          : 'set transaction isolation level read committed'
      )
      await setPlatformClaim(trx, args.secret)
      // The assert reads the ledger through the plane's own definer function, so a refusal here is
      // the engine's `42501` with its own message rather than a comparison this module performed.
      await trx.rawQuery(`select ${qualifiedCentral('sol_platform_session_assert')}()`)
    }

    return run(brand(trx, args.session))
  })
}

/**
 * THE ONE SET SITE. It presents the claim for the transaction it is given and for no longer.
 *
 * THE VALUE IS BUILT IN THE ENGINE AND NOT HERE, which is what makes the stamp worth having. ISO-13
 * pairs the secret with "the transaction's `now()` in epoch microseconds, written by the mint in the
 * same statement that sets the claim", and the check function refuses a claim whose stamp is not the
 * reading transaction's own. Computed in JavaScript the stamp would be this process's clock, which is
 * not the value the engine compares against, and a claim set for the session or handed in as a
 * connection startup option would then be indistinguishable from one this statement wrote. Built from
 * `pg_catalog.now()` inside the statement, it is the transaction's start time by construction, so a
 * claim that survives a `COMMIT` on a pooled connection is refused by the next transaction for
 * carrying the previous one's stamp.
 *
 * THE THIRD ARGUMENT IS THE LITERAL `true` AND THE GATE READS IT. Transaction-local is the whole
 * mechanism: `false` would leave the claim on the connection for whatever code borrows it next. The
 * frozen monorepo's setter bound that flag as a parameter, `set_config(?, ?, ?)`, which is a shape in
 * which the wrong value is one caller away, and `check-rls-scope-choke.mjs` refuses it here.
 *
 * EVERY NAME IS QUALIFIED TO `pg_catalog`, for the reason ISO-13 gives about its own functions: a
 * schema earlier in this connection's `search_path` can hold a `set_config` or a `now` of its own,
 * and the runtime role may well be able to create one. The claim's name is a literal in the SQL and
 * the secret is a binding, so nothing about the statement's shape depends on the secret's content.
 */
async function setPlatformClaim(trx: TransactionClientContract, secret: string): Promise<void> {
  await trx.rawQuery(
    `select pg_catalog.set_config('${PLATFORM_CLAIM}', ` +
      `? || '.' || (extract(epoch from pg_catalog.now()) * 1000000)::bigint::text, true)`,
    [secret]
  )
}

/** The Lucid db service, resolved lazily so this module imports no connection at load time. */
async function defaultOpener(connectionName: string): Promise<PlatformTransactionOpener> {
  const { default: db } = await import('@adonisjs/lucid/services/db')
  return db.connection(connectionName)
}

/**
 * A plane function's name, qualified with the central schema the configuration owns.
 *
 * ISO-10's rule reaches this module: the schema is a name the host can rename, so it is read from the
 * configuration at call time rather than written as a literal. The functions live in the central
 * plane's schema and not the shared one, because ISO-13 has them created on every PostgreSQL host
 * whatever it decided about the shared plane's backstop, so a satellite's policy can name them on a
 * declined host as on a default one.
 */
function qualifiedCentral(name: string): string {
  return `"${getConfig().centralSchemaName}"."${name}"`
}

/**
 * THE ONE SANCTIONED ASSERTION FOR BOTH BRANDS. Everything above it has opened a real transaction and
 * presented a claim the engine accepted; the assertion adds the session to a value whose provenance
 * is this module and nothing else, and the two mints above are what name the brand.
 *
 * `Object.assign` mutates Lucid's own client rather than wrapping it, for the reason SCP-04's mint
 * gives: a proxy or a spread would hand `fn` something that is not the object Lucid will commit, and
 * every Lucid builder taking a client takes it by identity.
 *
 * The cast to each brand sits in the mint rather than here, which costs nothing and reads better:
 * neither brand has a runtime existence at all, since both keys are type-level `unique symbol`s, so
 * there is nothing to write and nothing a reader could read. What a cast decides is the static type,
 * and the two mints are its only callers.
 */
function brand(
  trx: TransactionClientContract,
  session: PlatformSessionContract
): TransactionClientContract {
  return Object.assign(trx, { session })
}

/**
 * The facts a platform mint's client carries, or `undefined` for every other client.
 *
 * THIS IS THE ONE PLACE EITHER BRAND IS READ, and it reads structurally, which is the same weakness
 * `scopeOfClient` states about SCP-04's brand and for the same reason: the keys are type-level
 * `unique symbol`s with no runtime existence, so there is nothing for a runtime check to look at.
 * What this answers is "did a platform mint open this client", and a hand-built object carrying a
 * `session` of the right shape answers yes. That is the limit ISO-13 states for itself, where a cast
 * fabricates the brand and the fabrication is a CI failure through ISO-11's scan rather than a
 * compile error. What it buys is the case the invariant is about: a real transaction, opened by a real
 * mint, recognised by the adapter and by the relation hooks as a declared sweep rather than as a query
 * that forgot its tenant.
 *
 * IT RETURNS A PROJECTION AND NOT THE SESSION, and that is a correction this commit's own test suite
 * made rather than a preference. The first version returned `PlatformSession`, which meant casting an
 * unbranded object to the branded interface, and `active_tenant_scope_mint.spec.ts` found it
 * immediately: that is a second manufacture of a brand whose provenance is supposed to be one mint,
 * and the fact that this function is a reader rather than a mint is exactly the argument a reviewer
 * would have accepted while the hole stayed open. `scopeOfClient` had the shape right already, by
 * returning the scope PROJECTION and never the branded scope, so this follows it.
 *
 * IT DOES NOT SAY WHICH OF THE TWO MINTS OPENED IT, and that absence is deliberate. The adapter
 * admits both and the relation hooks treat both as a declared sweep, so a reader asking which one is a
 * reader about to make a decision the engine has already made: what separates a read from an
 * unattributed write is the policy the statement meets, and a comparison here would be a second,
 * weaker answer to it.
 */
export interface PlatformClientSession {
  /** The session's correlation id, which audit rows carry and which is not a claim. */
  readonly id: string
  /** What the session may do, as the engine admitted its reads under. */
  readonly grants: readonly string[]
  /** The epoch-millisecond instant after which the engine stops admitting its reads. */
  readonly expiresAt: number
}

export function platformSessionOfClient(client: unknown): PlatformClientSession | undefined {
  const session = (client as { session?: unknown } | null | undefined)?.session
  if (session === null || typeof session !== 'object') return undefined
  const { id, grants, expiresAt } = session as Record<string, unknown>
  if (typeof id !== 'string' || typeof expiresAt !== 'number') return undefined
  if (!Array.isArray(grants)) return undefined
  return { id, grants: grants as readonly string[], expiresAt }
}
// @sol-invariant-end ISO-13
