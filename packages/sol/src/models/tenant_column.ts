import { Exception } from '@adonisjs/core/exceptions'
import type { LucidModel } from '@adonisjs/lucid/types/model'
import { declaredTenantColumn } from './unpublished/isolation_kind.js'

/**
 * ISO-02's second total read: the column a per-tenant shared-plane model holds its tenant in, or a
 * refusal.
 *
 * IT IS THE SAME SHAPE AS `planeOf` AND FOR THE SAME REASON. `registerModel`'s constraint requires
 * `tenantColumn` on the per-tenant arm, so the compiler asks for it wherever a model is passed as a
 * value, and ISO-01 measured exactly what that leaves open: a class that is never registered and
 * never listed compiles with no declaration at all, and `static tenantColumn: string` with no
 * initializer compiles, emits `static tenantColumn;` and reads `undefined` while its type says
 * `string`. So the filter `forTenant` writes is built from a read that refuses both rather than from
 * one that answers `'tenant_id'`, which is the default the old core answered with for the plane and
 * the defect ISO-01 is named after.
 *
 * WHY A MISSING COLUMN IS WORSE HERE THAN A MISSING PLANE. A plane that defaults routes a query to
 * the wrong storage, which usually fails loudly because the relation is not there. A tenant column
 * that defaults builds `where tenant_id = ?` against a relation whose column is named something else,
 * which the engine answers with an error, or, in the case this read exists for, builds no predicate at
 * all and returns the whole shared relation to one tenant. There is no safe guess, so there is no
 * guess.
 */
export class TenantColumnUndeclaredError extends Exception {
  static readonly status = 500
  static readonly code = 'E_TENANT_COLUMN_UNDECLARED'

  constructor(modelName: string, read: unknown) {
    super(
      `Model "${modelName}" is on the shared plane with a per-tenant scope and declares no tenant ` +
        `column, so sol will not build a filter for it. Declare it as a VALUE, ` +
        `\`static tenantColumn = 'tenant_id'\`, beside \`static tenantNull\` and ` +
        `\`static platformRead\`, which no shim can write for you. Read back ${JSON.stringify(read)}; ` +
        `note that \`static tenantColumn: string\` with no initializer compiles and emits ` +
        `\`static tenantColumn;\`, which reads undefined at runtime while its type says otherwise.`
    )
  }
}

/**
 * The tenant column this model declared, or a refusal. Called once per `forTenant` call, so it stays
 * a type test over a value the class already carries and allocates nothing.
 *
 * It takes `LucidModel` for the reason `planeOf` does: its job is to answer for a model the
 * constraint never saw, and a parameter typed by the constraint would accept only the models that
 * cannot be wrong.
 */
export function tenantColumnOf(modelConstructor: LucidModel): string {
  const read = declaredTenantColumn(modelConstructor)
  if (typeof read === 'string' && read.length > 0) return read
  throw new TenantColumnUndeclaredError(modelConstructor?.name ?? '<anonymous>', read)
}

/**
 * ISO-02's one refusal that no type can replace: the scope and the bound name different tenants.
 *
 * THE TWO BRANDS ARE MINTED BY TWO FUNCTIONS AND NOTHING IN THE TYPE SYSTEM TIES ONE INSTANCE TO
 * ANOTHER, which `types/row_scope.ts` states on the field this compares. `ActiveTenantScope` says
 * which tenant and `RowScopeBound` says which precondition, and a caller holding a scope for tenant A
 * and a bound minted inside tenant B's scope has two values that are each individually unforgeable
 * and together a cross-tenant read: the filter would say A and the engine's predicate would say B, so
 * the query returns nothing and an author concludes the relation is empty, or, on a host that
 * declined the backstop, the filter alone decides and the bound is decoration.
 *
 * A dependent type would close it and TypeScript has no such thing, so this is the honest weak form
 * the conventions ask to be named: a runtime compare at the choke every call traverses, which makes
 * the pair a refusal rather than a silent answer.
 */
export class RowScopeBoundMismatchError extends Exception {
  static readonly status = 500
  static readonly code = 'E_ROW_SCOPE_BOUND_MISMATCH'

  constructor(modelName: string, scopeTenantId: string, boundTenantId: string) {
    super(
      `Refusing a forTenant query on "${modelName}": the active scope admits tenant ` +
        `${scopeTenantId} and the row-scope bound was minted for tenant ${boundTenantId}. ` +
        `Obtain the bound inside the same scope, with withBackofficeRls(scope, fn).`
    )
  }
}

/**
 * What a model must have declared for `forTenant` to be callable on it, as the `this` parameter of
 * both authoring forms.
 *
 * IT IS PUBLISHED AND IT LIVES HERE, which ABI-08 decided on this change's first run rather than a
 * preference: the type is named in the published signature of `forTenant` on both forms, so a
 * declaration no entry exports is the `ae-forgotten-export` class
 * `DECISION-2026-10-01-cross-entry-class.md` settled. The first version declared it beside the body
 * in `unpublished/`, and the golden gate named it in one line. It belongs in THIS module because it
 * is the compile-time half of `tenantColumnOf` directly above, and the pair reads as one fact: the
 * compiler asks at the call, and the read refuses at the first query for the model the compiler
 * cannot see.
 *
 * THIS IS THE COMPILE-TIME HALF OF `tenantColumnOf`, and it is the one place in this invariant where
 * the compiler reaches a model without `registerModel`. A static CANNOT be forced on a subclass,
 * which is ISO-01's whole shape, but a `this` parameter is checked at the CALL: so
 * `TenantBackofficeModel.forTenant(...)` on the base class itself, which declares no column, is
 * TS2684, and so is the call on a subclass that extends it and declares none. A host therefore meets
 * the missing declaration at the line it wrote rather than at the first query, and `tenantColumnOf`
 * stays as the refusal for the model the compiler cannot see, which is the shadow spelling and the
 * JavaScript caller.
 *
 * It asks for `tenantColumn` and not for `tenantNull` or `platformRead`, because those two are read
 * by ISO-13's renderer and ISO-14's migration rather than by this query, and a `this` parameter that
 * demanded facts the call does not use would be refusing models for a reason this function cannot
 * state.
 */
export interface ForTenantCallable {
  /** The database column holding the tenant, declared as a VALUE on the model under ISO-01. */
  readonly tenantColumn: string
}
