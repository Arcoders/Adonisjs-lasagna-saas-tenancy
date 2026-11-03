import type { AcknowledgementFlag } from '../types/config.js'
import { PLATFORM_READ_FUNCTIONS, type PlatformReadFunctions } from './platform_read_functions.js'
import type { MigrationId } from '../types/migration_id.js'
import type { Plane } from '../types/isolation_kind.js'
import { setRowScopeGuc } from './unpublished/row_scope_guc.js'
import type { RlsQueryRunner } from './row_scope_runner.js'

/**
 * ISO-09's record: each isolation plane's setting, its setter and its migration as ONE declaration.
 *
 * `rls.ts`'s docblock has carried the promise of this file since ISO-02 landed, in the words
 * `06-isolation.md` section 4 uses: the record lands with ISO-05 "because ISO-05's derivation filters
 * on its `installedBy` and the type tying a driver's `protection` to it cannot be written half". Both
 * halves of that reason are discharged below. {@link PLANE_ROW_SCOPE} carries `installedBy`, which is
 * what `deriveProtectedRelations` filters on, and {@link RowScopePlane} is the mapped conditional type
 * `driver.ts` keys `PlaneProtectionPolicy` on, so a driver cannot put a plane behind a row-security
 * wall that owns no setting.
 *
 * WHAT ANSWERS WHICH QUESTION, because `protection` and this record are easy to read as two spellings
 * of one fact and they are not. `protection` is the DRIVER's answer to whether a plane sits behind a
 * wall and of what kind, and it varies by driver: the tenant plane is a schema under `schema-pg` and a
 * row predicate under `rowscope-pg`. This record is the PLANE's answer to which setting, which setter
 * and which migration, and it does not vary by driver at all, because a plane that can ever be
 * row-scope owns its setting whether or not the host's driver arms it. The two are tied by their types
 * rather than by a convention, which is the sentence ISO-09's statement field opens with, and the tie
 * is one direction only: `protection` may not claim `row-scope` for a plane whose entry here is the
 * second member, and this record says nothing about whether any host has armed the plane.
 *
 * THE `set` MEMBER IS THE STATEMENT ISSUER AND NOT THE MINT, and that is a divergence from ISO-09's
 * statement rather than a reading of it. The invariant says "the setter is also the only mint of
 * `RowScopeBound<Plane>`", and on the shared plane that is true of `withBackofficeRls`, which opens
 * SCP-04's transaction, sets the setting and mints the brand. The tenant plane has no such wrapper in
 * this tree: `withTenantRls` is carried from the frozen monorepo, takes a tenant id rather than a
 * scope, opens its own raw transaction and mints nothing, and it is declared debt in
 * `raw-transaction.debt.json` owed to ISO-11. So a `GucSetter` typed as a minting wrapper could be
 * written for one of the two planes and the record has to be total over both. What `set` is therefore
 * the function that issues this plane's `set_config`, which both planes do have today and which is
 * the half the record needs to stop the setting's name and the statement that sets it being two
 * facts in two files. The mint stays where it already is, one published wrapper per plane, and the
 * day ISO-11 gives the tenant plane its wrapper this member is what that wrapper calls.
 *
 * WHY `declinable` IS HERE WITH NO READER, which is a posture the user took on 2026-11-02 against the
 * alternative of landing it beside the boot refusal that reads it. The refusal ships with ISO-09's
 * default install, which is a later commit of this wave, so for a commit or two the member and
 * `acknowledgeNoBackofficeBackstop` are declared and read by nobody, which is the R4 shape this
 * bundle counts 36 times in the old core. The reason it is worth it here is that the member is not a
 * control: it is the NAME of a control, and `AcknowledgementFlag` is what makes the name checkable.
 * A flag the record names and the configuration does not carry is a compile error from this commit
 * rather than from the one that writes the refusal, so the refusal arrives into a tree where its
 * flag's spelling is already proven. Said plainly rather than left for a reader to notice: nothing
 * reads `declinable` until the default install, and `plane_row_scope.spec.ts` asserts its content
 * rather than its effect.
 */

/**
 * {@link AcknowledgementFlag} is declared in `types/config.ts`, beside the interface it derives from,
 * and that placement is ABI-08's doing rather than a preference: declared HERE it put
 * `MultitenancyConfig` itself into the cross-entry ledger as a declaration this entry's signatures
 * reach, and declared there this entry names one type across the boundary instead. That type's own
 * docblock carries the measurement and the part the move did NOT buy, which is that `/isolation`'s
 * golden keeps the two `@adonisjs/core/http` imports either way, since api-extractor rolls up the
 * closure a cross-entry reference reaches. It also records that the configuration is already past
 * `11-config-boot.md`'s acceptance item of 32 top-level fields, before this invariant's flag.
 */

/**
 * A plane's setter: the function that issues this plane's `set_config`, bound to its plane.
 *
 * `guc` is a parameter rather than read off the record inside the body, because a caller may override
 * the name and the override has to travel to the one place that validates its shape. The default is
 * the record's own `guc` and every call site reads it from there.
 */
export type GucSetter = (runner: RlsQueryRunner, tenantId: string, guc: string) => Promise<void>

/**
 * Whether a plane's row-scope wall may be declined, and by naming what.
 *
 * The first member names a configuration flag, which `AcknowledgementFlag` holds against the config
 * type. The second refuses the question with a written reason, which is the tenant plane's answer
 * under `rowscope-pg`: a host cannot decline the only wall it has.
 *
 * The nested `declinable: false` inside a member called `declinable` is ISO-09's own spelling, kept
 * rather than tidied, because it is the discriminant a reader of the invariant will look for.
 */
export type PlaneDecline =
  | { readonly flag: AcknowledgementFlag }
  | { readonly declinable: false; readonly reason: string }

/**
 * One plane's row-scope declaration, as the two-member union ISO-09 writes.
 *
 * The second member is what keeps totality from fabricating: the central plane carries platform rows
 * and no per-tenant rows, so it owns no setting, and a `Record` over the three planes that had to
 * invent one for it would be the conflation this bundle is named after.
 */
export type PlaneRowScope =
  | {
      readonly rowScope: true
      readonly guc: string
      readonly set: GucSetter
      readonly installedBy: MigrationId
      readonly declinable: PlaneDecline
      readonly platformReadClause: PlatformReadClause
    }
  | { readonly rowScope: false; readonly reason: string }

/**
 * Whether a plane admits a read across tenants at all, and under which claim and functions.
 *
 * THE NAME IS `platformReadClause` AND NOT `platformRead`, which is ISO-09's own instruction and not a
 * preference: `platformRead` is already the static a per-tenant model declares under ISO-01's
 * extension, and two things under one name is the defect the cross-tenant review renamed
 * "capabilities" to "grants" to avoid. This member is the PLANE's answer and that static is the
 * RELATION's, and they are asked at different times by different code.
 *
 * The shared plane answers `admitted`. The tenant plane, whose entry is the first member too, answers
 * `refused`, and its reason is the one ISO-09 gives: a tenant's data is read one tenant at a time
 * through SCP-05's `enterTenant`, because a fleet read of tenant rows would exist under `rowscope-pg`
 * and not under `schema-pg` or `database-pg`, which is a capability that would change with the
 * driver. The central plane is the second member of {@link PlaneRowScope} and is not asked at all,
 * since it has no row scope for a claim to be admitted against.
 */
export type PlatformReadClause =
  | {
      readonly kind: 'admitted'
      readonly claim: 'app.platform_session'
      readonly functions: PlatformReadFunctions
    }
  | { readonly kind: 'refused'; readonly reason: string }

/**
 * The declaration, total over {@link Plane}.
 *
 * It is `as const satisfies` rather than annotated `Record<Plane, PlaneRowScope>`, and that is not a
 * style choice: an annotation widens every entry to the union, and then
 * `PLANE_ROW_SCOPE['central']['rowScope']` is `boolean` and {@link RowScopePlane} cannot discriminate
 * anything. `satisfies` keeps each entry's literal type while still refusing an entry that does not
 * answer the union, and a fourth plane added to `ISOLATION_PLANES` fails this object in the same
 * build. That is the pairing ISO-09's first mutant asserts.
 *
 * The two settings are the names the frozen monorepo already used, which matters for the backoffice
 * one: a host that applied the `rls-backoffice` bundle has a policy reading
 * `app.backoffice_tenant_id`, so renaming it here would make every such host's reads return zero rows
 * with no error, which is the exact failure ISO-09's catalog guard exists to end.
 */
export const PLANE_ROW_SCOPE = {
  tenant: {
    rowScope: true,
    guc: 'app.tenant_id',
    set: (runner, tenantId, guc) => setRowScopeGuc(runner, 'tenant', tenantId, guc),
    installedBy: 'enable_rls_tenant_isolation',
    // Not declinable, and the reason is the one ISO-09 gives: under `rowscope-pg` the row predicate
    // is the whole tenant boundary, so a host that declined it would be left with the
    // `withTenantScope` mixin, which a hand-written top-level `orWhere` escapes. Under `schema-pg`
    // and `database-pg` the plane's wall is the schema or the database and this entry is inert, which
    // is the driver's answer in `protection` and not this record's to give.
    declinable: {
      declinable: false,
      reason:
        'under rowscope-pg the row predicate is the entire tenant boundary, so there is no weaker ' +
        'posture to acknowledge: declining it leaves the withTenantScope mixin, which a top-level ' +
        'orWhere escapes. Under schema-pg and database-pg the tenant plane is walled by its schema ' +
        'or its database and this entry is never armed.',
    },
    // REFUSED, and the reason is the one that makes the refusal a design decision rather than a gap.
    // A fleet-wide read of TENANT-plane rows is a capability that would exist under `rowscope-pg`,
    // where every tenant's rows share one relation, and could not exist under `schema-pg` or
    // `database-pg`, where they are in different schemas or different databases. A capability that
    // changes with the driver is one a satellite cannot be written against, so this plane does not
    // offer it at all: a platform principal reads one tenant at a time through `session.enterTenant`,
    // which leaves a row in that tenant's own audit chain.
    platformReadClause: {
      kind: 'refused',
      reason:
        'a fleet-wide read of tenant-plane rows would exist under rowscope-pg, where every ' +
        'tenant shares one relation, and could not exist under schema-pg or database-pg, where ' +
        'they are separate schemas or separate databases. A capability that changes with the ' +
        'driver cannot be written against, so a platform principal enters one tenant at a time ' +
        'through session.enterTenant, which is recorded in the audit chain of the tenant entered.',
    },
  },
  backoffice: {
    rowScope: true,
    guc: 'app.backoffice_tenant_id',
    set: (runner, tenantId, guc) => setRowScopeGuc(runner, 'backoffice', tenantId, guc),
    installedBy: 'enable_rls_backoffice_isolation',
    declinable: { flag: 'acknowledgeNoBackofficeBackstop' },
    // ISO-13's clause, and the claim is a literal here because this is the record the BOOT GUARD
    // compares the database against. `guard.rls_guc_name` reads the body of `sol_platform_claim` out
    // of the catalog and refuses when the name it finds is not this one, so a renamed claim is a boot
    // refusal rather than a fleet of policies reading a setting nothing sets. The functions are the
    // closed array `platform_read_functions.ts` declares, which the renderer creates and the guard
    // holds each policy's dependencies against.
    platformReadClause: {
      kind: 'admitted',
      claim: 'app.platform_session',
      functions: PLATFORM_READ_FUNCTIONS,
    },
  },
  central: {
    rowScope: false,
    reason:
      "the central plane carries the deployment's own relations and no per-tenant rows, so there is " +
      'no tenant for a row predicate to select on. A driver that declares row-scope for it does not ' +
      'compile, which is the pairing ISO-09 and ISO-05 are tied by.',
  },
} as const satisfies Record<Plane, PlaneRowScope>

/**
 * The planes whose entry is the first member of {@link PlaneRowScope}, derived from the record.
 *
 * This is the type `06-isolation.md` section 4 means by "the type that ties a driver's `protection` to
 * it cannot be written half", and it is derived rather than written as a second union for the reason
 * discipline rule 3 gives: a hand-written `'tenant' | 'backoffice'` beside the record is the axis
 * declared twice, and the day a plane's entry flips to the second member the two would disagree with
 * every gate green.
 *
 * It is a mapped conditional over {@link Plane} rather than a `keyof` filter because the discriminant
 * lives in the entry's value and not in the key.
 */
export type RowScopePlane = {
  [P in Plane]: (typeof PLANE_ROW_SCOPE)[P]['rowScope'] extends true ? P : never
}[Plane]

/**
 * This plane's row-scope entry, narrowed to the first member, or `undefined` for a plane that owns no
 * setting.
 *
 * It exists so a caller reads the record through one accessor rather than writing the `rowScope`
 * narrowing at each site, and it returns `undefined` rather than throwing because both answers are
 * ordinary here: asking the central plane for its setting is a question with a real negative answer,
 * unlike asking a model for its plane, which `planeOf` refuses because there the absence is an
 * omission.
 */
export function rowScopeOf(plane: Plane): Extract<PlaneRowScope, { rowScope: true }> | undefined {
  const entry: PlaneRowScope = PLANE_ROW_SCOPE[plane]
  return entry.rowScope ? entry : undefined
}
