import { emitIsthmusEvent } from '../../isthmus/audit.js'
import { assertSafeIdentifier } from '../../sdk/guarded_identifier.js'
import type { ScopedPlane } from '../../types/isolation_kind.js'
// ONE DECLARATION AND IT USED TO BE TWO. This module declared a `RowScopeRunner` with a body
// identical to `rls.ts`'s published `RlsQueryRunner`, and ABI-08 reported it the moment ISO-09's
// `GucSetter` made the shape part of a published signature. See `../row_scope_runner.ts`.
import type { RlsQueryRunner } from '../row_scope_runner.js'

/**
 * A PostgreSQL custom setting must be `class.name` (a dotted pair) so the server accepts it without a
 * prior definition in `postgresql.conf`. The shape is validated even though `set_config()` binds the
 * name as a parameter: a malformed name is a configuration bug to surface loudly rather than a silent
 * no-op, and the no-op is the expensive half, since a policy reading an unset setting returns zero
 * rows with no error.
 */
const GUC_NAME = /^[a-z_][a-z0-9_]*\.[a-z_][a-z0-9_]*$/i

/**
 * Set one plane's row-scope setting on `runner`, which is the body both planes' setters share.
 *
 * IT IS ONE FUNCTION SO `guard.rls_guc_name` CAN SAY WHICH PLANE REFUSED, which is ISO-09's
 * extension of that guard "to the second GUC". The registry row's bug class is `rls-misconfig` and
 * its evidence says a malformed name "makes the policy read an unset GUC and silently return zero
 * rows"; with two planes setting two settings, an event that names neither leaves a subscriber unable
 * to say which policy is now blind. The plane is a value on the metadata rather than a second
 * registry row, because `09-isthmus.md`'s GRD-01 owns whether a second emission site is a widened
 * field or a new row, and this module answering that would be the same overreach SCP-04 declined for
 * `seal.tenant_context`.
 *
 * WHAT IT IS NOT IS THE GUARD ISO-09 DESCRIBES, and the difference is worth one paragraph because the
 * two share a name. This one refuses a setting name that is not a `class.name` pair, which catches
 * the configuration typo and nothing else. The guard the invariant describes reads each policy's
 * qualifier expression from the catalog and compares the GUC named THERE against the plane's
 * declaration, which is what catches the expensive case: an upgrade renames the setting in the
 * declaration, the already-applied policy still names the old one, the setter now sets the new one,
 * and every read on that plane returns zero rows, fail-closed and silent. That one cannot be written
 * yet. It reads `policyQuals`, which joins the boot query's projection with ISO-08, and
 * `06-isolation.md` section 4 says in those words that ISO-08 lands "before that guard is armed or
 * the guard reads a column the query does not return".
 *
 * IT LIVES IN `unpublished/` BECAUSE IT IS A BODY AND NOT A DOOR. Its two callers are the two
 * setters, one per plane, and both are published; a third caller would be a path to the setting that
 * mints no brand, which is exactly what ISO-09's choke exists to have none of.
 */
export async function setRowScopeGuc(
  runner: RlsQueryRunner,
  plane: ScopedPlane,
  tenantId: string,
  guc: string
): Promise<void> {
  assertSafeIdentifier(tenantId, 'tenant id')
  if (!GUC_NAME.test(guc)) {
    emitIsthmusEvent('guard.rls_guc_name', {
      tenantId,
      metadata: { plane, guc: String(guc).slice(0, 64) },
    })
    throw new Error(
      `Refusing to use unsafe RLS setting name "${guc}" for the ${plane} plane. ` +
        `Expected a "class.name" setting such as "app.tenant_id".`
    )
  }
  // set_config(setting, value, is_local): is_local is scoped to the current transaction and resets
  // on COMMIT/ROLLBACK. There is no session-level mode and there will not be one: a session GUC on a
  // pooled connection would persist past the request and be read by whichever tenant reuses the
  // connection next.
  //
  // THE FLAG IS A LITERAL AND THE OTHER TWO ARE BOUND, and that asymmetry is ISO-13's second scan
  // subject rather than a style. This line read `set_config(?, ?, ?)` with `true` passed in the
  // bindings until `check-rls-scope-choke.mjs` landed and reported it, which is the frozen monorepo's
  // own spelling at `services/isolation/rls.ts:91` and the one ISO-13 names when it says that
  // spelling "is not carried across". Bound, the flag is a runtime value: it was `true` at every
  // caller, and the thing no mechanism could see is that a fourth caller, or a refactor threading a
  // parameter through, makes it `false` and leaves the setting on the connection for whatever borrows
  // it next. The name and the tenant id stay bound because `GUC_NAME` and `assertSafeIdentifier` are
  // what hold those, and a literal there would be an injection site.
  await runner.rawQuery('select set_config(?, ?, true)', [guc, tenantId])
}
