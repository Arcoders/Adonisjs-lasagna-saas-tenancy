import type { DatabaseQueryBuilderContract } from '@adonisjs/lucid/types/querybuilder'
import { assertSafeIdentifier } from '../sdk/guarded_identifier.js'
import { getConfig } from '../config.js'
import SharedPlaneRelationException from '../exceptions/shared_plane_relation_exception.js'
import { scopeOfClient } from '../scope/scoped_transaction.js'
import type { PlatformReadTransaction } from '../types/platform_session.js'
import type { ScopedTransaction } from '../types/scope.js'
import { platformSessionOfClient } from './unpublished/platform_transaction.js'
import { sharedPlaneRelationOf } from './unpublished/shared_plane_relations.js'

/**
 * Build a fully-qualified, double-quoted `"schema"."table"` reference for a table in
 * the shared backoffice schema. Both identifiers are validated with the same strict
 * policy the tenant drivers use (`assertSafeIdentifier`), so neither can escape
 * the quoting.
 *
 * This is THE single place a raw-SQL caller turns a bare table name plus the
 * operator-configured backoffice schema into a SQL-safe qualified name. No module may
 * hardcode the literal `backoffice.` prefix (the `check-no-hardcoded-backoffice`
 * guard enforces this): a host that renames the schema via
 * `config.backofficeSchemaName` must be honored everywhere the shared WORM ledger and
 * the AI audit write, or those fail-closed writers 503 on a renamed-backoffice host.
 * `audit_immutability_control.ts` documents the same hazard for the trigger check.
 *
 * Pure and bare-safe (no booted import), so the barrel-free hash-chain writers can
 * call it from their own unit runners. The schema is operator config, validated once
 * at wiring, not attacker-controlled per request.
 */
export function qualifyBackofficeTable(schema: string, table: string): string {
  assertSafeIdentifier(schema, 'backoffice schema name')
  assertSafeIdentifier(table, 'backoffice table name')
  return `"${schema}"."${table}"`
}

/**
 * Convenience over {@link qualifyBackofficeTable} that reads the configured backoffice
 * schema from the booted config singleton. For core call sites that already depend on
 * `getConfig()`; the barrel-free satellite writers (WORM ledger, AI audit) receive the
 * schema through their injected deps and call {@link qualifyBackofficeTable} directly
 * so they never value-import the config module.
 */
export function backofficeTable(table: string): string {
  return qualifyBackofficeTable(getConfig().backofficeSchemaName, table)
}

/**
 * ISO-12's choke: the one way sol offers to reach a shared-plane relation without a model.
 *
 * `06-isolation.md`'s ISO-12 is about a decision that was made 144 times in the frozen monorepo and
 * skipped often enough to be a shape rather than a bug: whether to add `.where('tenant_id', ...)` to
 * a raw builder against a relation that holds every tenant's rows. The two spellings it was made with
 * are in this very file, `qualifyBackofficeTable` in seven production files and `.withSchema(` in
 * five, and what they have in common is that the compiler has nothing to say about either. This
 * function is that decision moved into one place where it cannot be skipped, because the filter is
 * applied by the function rather than by its caller and the client it needs cannot be obtained
 * without a scope.
 *
 * THE TWO OVERLOADS ARE THE WHOLE DESIGN AND THE CLIENT PICKS WHICH. A `ScopedTransaction` gets a
 * builder already carrying this tenant's filter and has no spelling for an unfiltered one; a
 * `PlatformReadTransaction` gets the unfiltered builder, because its engine admits the rows under
 * ISO-13 and its mint opened it read only inside a recorded session. So "read one tenant" and "read
 * across tenants" are two types rather than two arguments, and a caller cannot reach the second by
 * passing a flag. There is no third overload: a bare `ActiveTenantScope` is not a client and has no
 * spelling here, which is the shape decided when this block was reconciled with SCP-04, and a raw
 * `db.transaction()` is refused by the compiler for carrying neither brand.
 *
 * WHAT IT LOOKS THE NAME UP IN, AND THE CORRECTION THAT CHANGED IT. It reads ISO-01's registry of
 * shared-plane declarations, per-tenant and platform-scoped alike, before any filter by driver or by
 * applied migration. ISO-12 was written saying it reads ISO-05's derived set, and the cross-tenant
 * review's panel refuted that inside the block: that set is filtered to the planes the driver arms
 * and whose migration the host applied, so it is empty exactly where ISO-09 says the plane runs "on
 * the type, ISO-12's choke filter and the scan alone", and the choke would have refused every
 * relation on the host that needs it most. `unpublished/shared_plane_relations.ts` carries the
 * measurement.
 *
 * WHY THIS IS HONESTLY WEAK, in the invariant's own words and unchanged by anything here. The choke
 * makes the correct raw call the only published one; it does not make the incorrect one
 * unrepresentable, because `db.from('billing_customers').withSchema(schema)` and `db.rawQuery(...)`
 * remain knex and Lucid methods sol cannot remove. `check-no-hardcoded-backoffice.mjs` turns the two
 * spellings the old tree actually uses into a CI failure, with this file and ISO-10's stub renderer
 * as its two declared exclusions, and what answers the spellings a text scan cannot see is the engine
 * backstop ISO-09 installs by default: a name assembled by concatenation matches no pattern and is
 * caught by the policy alone. On a host that declined the backstop those spellings are unfiltered
 * reads, and that is the posture its flag acknowledges in writing.
 *
 * IT NAMES A LUCID TYPE IN A PUBLISHED SIGNATURE, which is ABI-03's standing question rather than a
 * new one. The builder a raw read needs is Lucid's, and handing back a structural stand-in would
 * leave the caller with a value no Lucid method accepts, which is the same argument the user answered
 * on 2026-11-01 for `TransactionClientContract` as the allowlist's one class-two entry. Ten of the
 * nineteen goldens already name a Lucid type and no array holds the allowlist until
 * `check-abi-foreign-types.mjs` exists, so this entry is declared in prose here with the others.
 */

// @sol-invariant ISO-12 choke
// ISO-12's choke, published as `backoffice.table(trx, name)`. The span is the interface, both
// overloads, the implementation and the namespace object, because the two overloads ARE the
// mechanism: a value carrying neither brand has no spelling at any call site.
/**
 * The choke's published shape, declared rather than inferred.
 *
 * IT IS AN INTERFACE BECAUSE ABI-08 REFUSED THE INFERRED FORM on this change's first golden run.
 * `export const backoffice = { table }` gives the object a type that references a function this
 * module does not export, so `table` was reachable from `/isolation`'s published signatures and
 * nameable from no entry of the exports map, which is exactly the class that gate exists to catch.
 * Declaring the interface also puts both overloads in the golden in one place, so the signature a
 * satellite codes against is a reviewed diff under ABI-01 rather than something a reader reconstructs
 * from an object literal.
 */
export interface BackofficeChoke {
  /** Read one tenant's rows of a shared-plane relation, filtered by the scope that minted `trx`. */
  table(trx: ScopedTransaction, relation: string): DatabaseQueryBuilderContract
  /** Read a shared-plane relation across tenants, admitted by ISO-13's engine under `trx`'s session. */
  table(trx: PlatformReadTransaction, relation: string): DatabaseQueryBuilderContract
}

function table(trx: ScopedTransaction, relation: string): DatabaseQueryBuilderContract
function table(trx: PlatformReadTransaction, relation: string): DatabaseQueryBuilderContract
function table(
  trx: ScopedTransaction | PlatformReadTransaction,
  relation: string
): DatabaseQueryBuilderContract {
  const declaration = sharedPlaneRelationOf(relation)
  if (!declaration) {
    throw new SharedPlaneRelationException({
      refusal: 'undeclared-relation',
      relation,
      detail:
        `No registered model declares "${relation}" on the shared plane, so sol does not know ` +
        `which of its columns says whose row it is and cannot filter it. Declare a model for the ` +
        `relation with \`plane = 'backoffice'\` and its scope axis, and register it with ` +
        `registerModel: the declaration is also what puts the relation into ISO-05's protected set ` +
        `and what ISO-13's renderer writes its policies from.`,
    })
  }

  const qualified = qualifyBackofficeTable(getConfig().backofficeSchemaName, relation)

  // The platform read reaches the engine with no tenant claim at all, so there is nothing here to
  // filter BY and nothing to check about a plane: the transaction was minted by an open session
  // rather than by a scope, and which rows it may see is the platform policy's answer per relation
  // and per grant. Returning the bare builder is therefore the whole body of this arm.
  const session = platformSessionOfClient(trx)
  if (session) return trx.from(qualified)

  const scope = scopeOfClient(trx)
  // Unreachable through either published overload, since a value carrying neither brand is refused by
  // the compiler at every call site. It is a refusal rather than a non-null assertion because the
  // reader is structural by necessity, which `scopeOfClient` states about itself: the brand keys are
  // type-level symbols with no runtime existence, so a cast reaches here and this is what it meets.
  if (!scope) {
    throw new SharedPlaneRelationException({
      refusal: 'plane-mismatch',
      relation,
      detail:
        `The client passed carries neither a scope brand nor a platform session, so it was not ` +
        `minted by scope.transaction('backoffice', fn) nor by session.readTransaction(fn). Both ` +
        `overloads of backoffice.table refuse such a value at compile time, so this one arrived ` +
        `through a cast.`,
    })
  }
  if (scope.plane !== 'backoffice') {
    throw new SharedPlaneRelationException({
      refusal: 'plane-mismatch',
      relation,
      detail:
        `The transaction was minted against the "${scope.plane}" plane and this relation is on the ` +
        `shared plane. Both planes of one tenant carry the same tenant id and the same horizon, so ` +
        `nothing about the brand's contents could tell them apart: open the transaction with ` +
        `scope.transaction('backoffice', fn), which puts it on the connection the shared schema ` +
        `lives on.`,
    })
  }

  // A platform-scoped relation returns an unfiltered builder on the same client, because ISO-01 says
  // its rows belong to the deployment and not to a tenant: there is no column to filter on, and a
  // filter invented for it would return zero rows for every read. The declaration's own `reason` is
  // what makes that a decision somebody wrote rather than a column somebody forgot.
  if (declaration.scope === 'platform') return trx.from(qualified)

  return trx.from(qualified).where(declaration.tenantColumn, scope.tenantId)
}

/**
 * The choke, as the one published namespace object ISO-12's anchor names.
 *
 * It is an object with one method rather than a bare exported function, because ISO-12 publishes the
 * spelling `backoffice.table(trx, name)` and because the namespace is where the plane's other raw
 * affordances will land if any are ever demanded. A second member added with no reader would be the
 * R4 shape this bundle counts 36 times, so there is exactly one.
 */
export const backoffice: BackofficeChoke = { table }
// @sol-invariant-end ISO-12
