import type { LucidModel, ModelQueryBuilderContract } from '@adonisjs/lucid/types/model'
import type { PlatformReadTransaction } from '../types/platform_session.js'
import { planeOf } from './plane.js'
import { RowScopeBoundMismatchError } from './tenant_column.js'

/**
 * ISO-03's sweep: a read across tenants is a different call, it names a transaction and a reason, and
 * it is counted.
 *
 * `06-isolation.md`'s ISO-03 replaces a comment. The frozen monorepo marked a deliberate cross-tenant
 * read with `// backoffice-scope-exempt: <reason>`, which `00-foundation.md`'s discipline rule 10
 * calls not a control: it is invisible to the compiler, it cannot be counted, and a reviewer is the
 * only thing between it and a read of every tenant's rows. This function is the same decision written
 * as a value, so it is greppable, countable by `check-backoffice-sweeps.mjs`, and refused by the
 * compiler when the caller has no platform session to name.
 *
 * IT IS A FREE FUNCTION AND THE INVARIANT WRITES IT AS A STATIC, which is a divergence taken on a
 * measurement rather than on taste. ISO-03's statement spells it `Model.acrossTenants(trx, reason)`.
 * A static on these models is written by a mixin, which is what `planes.ts` does for the plane and
 * the axis, and ISO-01 measured what a mixin cannot do: it cannot FORCE a static on a subclass, so a
 * subclass that re-declares the name without `declare` shadows the shim's value and still compiles.
 * For a declaration that is what the shadow mutant and `planeOf`'s third arm exist to catch; for a
 * SWEEP it would be a subclass redefining `acrossTenants` with a signature that takes no transaction,
 * which compiles, needs no cast, and reaches the unfiltered builder with no session in existence. A
 * free function imported from sol has no shadow: there is one `acrossTenants` in the program and it
 * is this one. The review's own type probe compiled the free-function spelling and recorded its six
 * refusals against it, so the shape below is the shape the design measured even where its sentence
 * says otherwise.
 *
 * WHAT THE TRANSACTION BUYS, AND IT IS EVERYTHING THIS BLOCK USED TO LACK. Before the cross-tenant
 * review's extension, `acrossTenants(reason)` carried a reason and nothing else: no principal, no
 * grant, no horizon, and on a host with ISO-09's default backstop it read zero rows, because the
 * tenant claim was the only claim such a read ever carried. Taking ISO-13's `PlatformReadTransaction`
 * gives the sweep all four at once, and none of them is this function's to check: the principal and
 * the grants are recorded in the ledger row SCP-05's mint wrote, the horizon is the session's, and
 * whether this relation may be read at all is the platform policy the statement meets. So the body
 * below is deliberately thin. It is a door, and the engine is the wall.
 *
 * IT DOES NOT ADD THE PRIMARY-KEY LOOKUPS `forTenant` ADDS, and that absence is argued rather than
 * forgotten. `ScopedModelQuery` carries `find` and `findOrFail` because ISO-02's own example names
 * them and because Lucid's lookup is a static the invariant narrows away, so without them 117 call
 * sites would each learn a primary key by hand. A sweep has no such caller: every demand in the
 * census that reaches this function reads MANY rows, a report, a flusher, a reconciliation, and a
 * lookup by primary key across tenants is a different question nobody has asked. A member added here
 * with no reader is the R4 shape this bundle counts 36 times in the old core, so it is not added, and
 * the day a demand asks for it, it is one line.
 */

// @sol-invariant ISO-03 constraint
// ISO-03's compile-time half: the signature takes ISO-13's read transaction and nothing else, so a
// sweep cannot be written without a platform session to mint one. The ratchet on the COUNT is
// `check-backoffice-sweeps.mjs`, which is a different question and a different control.
/**
 * Read a per-tenant shared-plane relation across every tenant the session's grants admit.
 *
 * `trx` is ISO-13's platform read transaction, minted by an open SCP-05 session and by nothing else.
 * `reason` is required and is what a reviewer reads beside the entry
 * `check-backoffice-sweeps.mjs` demands in `backoffice-sweeps.ledger.json`.
 *
 * THE REASON IS NOT STORED AND THAT IS NOT AN OVERSIGHT. The session already carries a reason into
 * its ledger row, where it is durable and attributable; this one is the per-sweep sentence, and its
 * mechanism is the ratchet rather than a row. Writing it to the engine as well would mean a second
 * reason per read with no reader, and reading it back would mean a sweep that cannot be opened
 * without a write.
 *
 * It refuses a model that is not on the shared plane, through ISO-01's total `planeOf`, for the same
 * reason `buildForTenantQuery` does: a subclass that shadows `static plane` compiles and reads
 * `undefined`, and a sweep built for such a model would be an unfiltered read of a relation nobody
 * declared the plane of. The refusal names what it got rather than assuming.
 */
export function acrossTenants<Result = unknown>(
  model: object,
  trx: PlatformReadTransaction,
  reason: string
): ModelQueryBuilderContract<LucidModel, Result> {
  // THE ONE CAST, for the reason `buildForTenantQuery` records: ISO-02 narrows `query` to `never` on
  // the static side a caller holds, while at runtime it is `BaseModel.query` untouched, and ISO-01
  // measured that no `BaseModel` subclass is assignable to Lucid's `LucidModel` under
  // `exactOptionalPropertyTypes`, which is why the cast goes through `unknown`.
  const lucid = model as unknown as LucidModel
  const plane = planeOf(lucid)
  if (plane !== 'backoffice') {
    throw new RowScopeBoundMismatchError(
      lucid?.name ?? '<anonymous>',
      `a shared-plane model, for the sweep: ${reason}`,
      `a model on the ${plane} plane`
    )
  }

  // No filter, which is the whole point, and the client is the platform read transaction, which is
  // what makes the absence of a filter legible to everything downstream. The adapter's
  // explicit-client branch admits it by its brand under SCP-04's extension, and ISO-12's relation
  // hooks read the same brand and treat this query as the declared sweep it is rather than refusing
  // it for carrying no tenant scope.
  return lucid.query({ client: trx }) as ModelQueryBuilderContract<LucidModel, Result>
}
// @sol-invariant-end ISO-03
