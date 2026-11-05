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

  installPivotWriteGate()

  prototype.execQuery = async function patched(this: unknown, ...args: unknown[]) {
    const builder = this as { client?: unknown; model?: LucidModel }

    // SCP-04 ON THE CLIENT THE BUILDER HOLDS AT STATEMENT TIME. `useTransaction(trx)` replaces
    // `builder.client` after the adapter has routed, so this is the only moment the real client is
    // known. Only a TRANSACTION is compared: the ordinary route resolves `db.connection(name)`, a
    // query client with no minting scope, and comparing that would refuse every query sol serves.
    const held = builder.client
    if ((held as { isTransaction?: unknown } | undefined)?.isTransaction === true) {
      const model = builder.model
      // `declaredPlane` and not `planeOf`: a model with no plane belongs to the host and not to sol,
      // and refusing it here would break every non-sol Lucid model in the process.
      const plane = model ? declaredPlane(model) : undefined
      if (plane !== undefined) {
        assertClientBelongsToScope(held as { connectionName?: string }, plane, () =>
          drivers.active()
        )
      }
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
 * IT CHECKS THE SESSION AND NOT THE CLIENT, and the asymmetry is forced rather than chosen. An insert
 * query builder carries no model, so there is no plane to read and SCP-04's compare has nothing to
 * compare a transaction against: `assertClientBelongsToScope` needs the plane to know which
 * connection is right. So a pivot write gets the per-statement authority check and not the
 * belongs-to-scope compare, and that is the honest size of this half.
 *
 * ITS SUBJECT IS WIDER THAN PIVOTS AND THAT IS A GAIN, not a side effect to apologise for. Every
 * `db.insertQuery()` in the process now carries the check, which takes a bite out of the raw-query
 * hole `08-scope.md` section 6 declares, and the check returns on its first line unless the active
 * scope's actor is a platform session.
 */
function installPivotWriteGate(): void {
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
