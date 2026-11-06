import type { LucidModel } from '@adonisjs/lucid/types/model'
import { assertSafeIdentifier } from '../../sdk/guarded_identifier.js'
import { planeOf } from '../../models/plane.js'
import { ISOLATION_PLANES, type Plane } from '../../types/isolation_kind.js'
import type { MigrationId } from '../../types/migration_id.js'
import { TENANT_NULL_MEANINGS, type TenantNullMeaning } from '../../types/tenant_null.js'
import { PLANE_ROW_SCOPE, type RowScopePlane } from '../plane_row_scope.js'
import type { DriverProtection } from '../driver.js'
import type { ProtectedRelation } from '../protected_relation.js'

/**
 * ISO-05: which relations must carry row-level security, derived from the scope declarations and the
 * active driver, and never written a second time.
 *
 * WHAT IT REPLACES is a configuration array. `isolation.rowScopeTables` was a hand-written list of
 * table names, read only when `isolation.driver === 'rowscope-pg'` and `isolation.rowScopeRls ===
 * true`, so the list and the models were two statements of the same fact that nothing compared, and
 * the decision that got skipped was adding a name to it for the table somebody added in a hurry. The
 * array is gone rather than reconciled, which is what makes the second statement unspellable: a host
 * cannot list a relation no model declares, because there is nowhere left to list it.
 *
 * THE DERIVATION IS IN THREE PARTS AND THE SPLIT IS THE TESTABILITY, which is the arrangement
 * `rls_boot_probe.ts` already uses for the probe. {@link deriveScopedRelations} is pure over the
 * models and the driver's answer. {@link filterByAppliedMigrations} is pure over that result and a set
 * of applied migration names. {@link readAppliedMigrations} is the one impure half, a single read of
 * the host's migration ledger. ISO-05 writes the whole thing as `deriveProtectedRelations(registry,
 * driver)` and {@link deriveProtectedRelations} is that composition, so the invariant's name exists
 * and the pieces under it are each unit-testable without a database.
 *
 * WHY THE APPLIED-MIGRATION FILTER IS PART OF IT, in ISO-05's own words: the set is "filtered to the
 * planes the active driver declares `row-scope` for and whose `installedBy` migration, from ISO-09's
 * `PLANE_ROW_SCOPE`, the host has actually applied, read from the applied-migration ledger rather
 * than from configuration". The distinction between the ledger and configuration is the whole point.
 * A host that configured the backstop and never ran the migration has a policy-free relation, and
 * asking the configuration returns the host's intention, which is the fact that was already wrong.
 *
 * AND IT IS WHY THERE ARE TWO DERIVED SETS RATHER THAN ONE, which ISO-05's block does not say and
 * this commit measured. Teardown needs the UNFILTERED set: `rowscope-pg`'s `destroy()` and `reset()`
 * delete a tenant's rows from the shared relations, and whether the host applied the row-security
 * migration has nothing to do with whether those rows exist. Filtering teardown by the ledger would
 * mean a host that never armed the backstop silently keeps every destroyed tenant's rows, which is a
 * data-retention fault and not an isolation one. So `deriveScopedRelations` is what the driver reads
 * and `deriveProtectedRelations` is what the probe reads, and the two differ by exactly that filter.
 */

/** A model as this derivation reads it: the ISO-01 statics, plus what Lucid knows about the table. */
export interface ReadableModel {
  readonly name?: string
  readonly plane?: unknown
  readonly scope?: unknown
  readonly tenantColumn?: unknown
  readonly tenantNull?: unknown
  /**
   * ISO-13's declaration, read by `shared_plane_relations.ts` rather than by this module.
   *
   * It is on this interface because this is where a model's statics are described once, and it is
   * read by the shared-plane derivation because that is the derivation whose subject includes the
   * `platform`-scoped relations this one deliberately excludes.
   */
  readonly platformRead?: unknown
  /** The written reason a `platform`-scoped shared-plane model gives instead of an axis. */
  readonly reason?: unknown
  readonly table?: unknown
  boot?: () => void
}

/**
 * The relation name a model is on, which is `Model.table` AFTER Lucid has booted the model.
 *
 * `table` is not a literal an author writes in the common case: Lucid defines it during
 * `BaseModel.boot()` from the naming strategy, so reading it off a class that no query has touched
 * yet returns `undefined`. Boot runs this derivation before the first query by construction, so the
 * boot is asked for here rather than hoped for. `BaseModel.boot()` is idempotent and guards on its
 * own `booted` flag, so calling it costs nothing on a model Lucid already booted.
 *
 * A model whose table cannot be read is a refusal and not a skip, which is the same choice `planeOf`
 * makes about an undeclared plane: a relation left out of the protected set is a relation the probe
 * never asks about, and the boot then reports protected over a subject one relation short. An
 * omission folded into the same representation as an answer is the R6 shape this bundle counts 39
 * times.
 */
export function relationOf(model: ReadableModel): string {
  if (typeof model.boot === 'function') model.boot()
  const table = model.table
  if (typeof table !== 'string' || table.trim().length === 0) {
    throw new Error(
      `Model "${model.name ?? '<anonymous>'}" declares the shared plane per-tenant but sol cannot ` +
        `read its relation name: Model.table is ${JSON.stringify(table)} after booting the model. ` +
        `Declare \`static table = '<relation>'\` on it. sol refuses rather than skipping the model, ` +
        `because a relation left out of the derived set is one the RLS catalog probe never asks ` +
        `about, and the boot would then report protected over a subject that is one relation short.`
    )
  }
  // The identifier check the `rowScopeTables` constructor used to run, moved with the subject rather
  // than dropped with the configuration field. A derived relation name reaches `client.from(name)` in
  // `rowscope-pg`'s teardown and `pg_class.relname` in the probe, and while `Model.table` is
  // app-controlled rather than request-controlled, a naming strategy is a function a host writes.
  // Bare rather than dotted: `Model.table` is unqualified and the schema is the plane's.
  assertSafeIdentifier(table, `the relation name of model "${model.name ?? '<anonymous>'}"`)
  return table
}

/**
 * The tenant column a per-tenant model declared, or a refusal naming it.
 *
 * ISO-01's `registerModel` constraint already asks for this static at compile time, so a model that
 * reaches here without one got past the constraint: it was never registered and arrived through the
 * discovery scan's list, or it was written in JavaScript. The refusal is the third control ISO-01
 * names, the one that fires on first use rather than at compile time.
 */
export function tenantColumnOf(model: ReadableModel): string {
  const column = model.tenantColumn
  if (typeof column !== 'string' || column.trim().length === 0) {
    throw new Error(
      `Model "${model.name ?? '<anonymous>'}" declares \`scope = 'per-tenant'\` on the shared plane ` +
        `and no \`tenantColumn\`, read back as ${JSON.stringify(column)}. The column is the model's ` +
        `own line because no shim can know it, and ISO-05's derivation and ISO-13's policies both ` +
        `render SQL from it.`
    )
  }
  return column
}

/**
 * What a null tenant column means on this model, or a refusal naming it: ISO-14's declaration.
 *
 * It is read the way `tenantColumnOf` reads the column and refuses on the same footing, because the
 * two statics are the same kind of fact and have the same three controls behind them.
 * `registerModel`'s constraint asks for the static at compile time, so a model reaching here without
 * one got past the constraint: it was never registered and arrived through the discovery scan's
 * list, it was written in JavaScript, or it was written `static tenantNull: TenantNullMeaning` with
 * no initializer, which compiles, emits a declaration with no value and reads `undefined`. That last
 * spelling is the one this refusal exists for, and it is the same trap `FixtureShadowedColumn` is
 * the witness for one static over.
 *
 * THE MEMBERSHIP TEST IS AGAINST THE VOCABULARY AND NOT A `typeof` CHECK. A string that is not one
 * of the three meanings would otherwise reach the boot comparison and index
 * `TENANT_NULL_COLUMN_SHAPE` with a key it does not carry, which answers `undefined` and whose
 * `.notNull` throws a `TypeError` several frames from the model that caused it. Reading it against
 * the closed array here means the refusal names the model and the value it read back.
 */
export function tenantNullOf(model: ReadableModel): TenantNullMeaning {
  const meaning = model.tenantNull
  if (typeof meaning !== 'string' || !TENANT_NULL_MEANINGS.includes(meaning as TenantNullMeaning)) {
    throw new Error(
      `Model "${model.name ?? '<anonymous>'}" declares \`scope = 'per-tenant'\` on the shared plane ` +
        `and no legal \`tenantNull\`, read back as ${JSON.stringify(meaning)}. It is one of ` +
        `${TENANT_NULL_MEANINGS.map((value) => `'${value}'`).join(', ')}, declared as a value, and ` +
        `it says what a null in "${String(model.tenantColumn)}" means: whether there is no such ` +
        `row, whether it belongs to no tenant yet, or whether it is a default every tenant reads. ` +
        `Boot compares the answer against the column's own nullability and ISO-13 renders a ` +
        `different policy for each, so sol refuses rather than choosing one for you: the two wrong ` +
        `choices here are a relation nobody can read and a relation every tenant can.`
    )
  }
  return meaning as TenantNullMeaning
}

/**
 * The planes this driver puts behind a row predicate, as the filter both derivations share.
 *
 * It reads the driver's `protection` and never the driver's NAME, which is ISO-06's rule applied
 * here: "the driver name enters that decision only as the key that selects the driver, never as a
 * literal compared at a call site". A host's own driver is therefore filtered by the same rule as a
 * built-in one.
 */
export function rowScopePlanesOf(protection: DriverProtection): readonly RowScopePlane[] {
  const planes: RowScopePlane[] = []
  for (const plane of ISOLATION_PLANES) {
    if (protection[plane].backstop !== 'row-scope') continue
    // The type tie already guarantees this and the narrowing is what reads it back out: a plane whose
    // `protection` says `row-scope` has a first-member entry in `PLANE_ROW_SCOPE`, because
    // `PlaneProtectionPolicy` offers no `row-scope` arm for any other plane and
    // `assertDriverProtection` asks the same question of a JavaScript driver at registration.
    if (PLANE_ROW_SCOPE[plane].rowScope) planes.push(plane as RowScopePlane)
  }
  return planes
}

/**
 * Every per-tenant relation that sits on a plane this driver walls with a row predicate.
 *
 * Pure, and the subject teardown reads. A `platform`-scoped shared-plane model is not here and must
 * not be, which is ISO-05's null mutant: its rows belong to the deployment rather than to a tenant,
 * so a policy keyed on the tenant setting would return zero rows for every read of it.
 */
export function deriveScopedRelations(
  models: readonly unknown[],
  protection: DriverProtection,
  tenantPlaneColumn: string
): readonly ProtectedRelation[] {
  const planes = new Set<string>(rowScopePlanesOf(protection))
  const out: ProtectedRelation[] = []
  for (const candidate of models) {
    const model = candidate as ReadableModel
    // THROUGH `planeOf` AND NEVER OFF THE STATIC, which is discipline rule 3 and a mutant this
    // repository has already watched survive. ISO-01's campaign found that a mutant reading the
    // static in raw rather than through `planeOf` passed every test, because the adapter's ordinary
    // routing path had no witness; reading it raw here would be that mutant written on purpose, and
    // it would be worse than at the adapter, because `planeOf` is what refuses the two spellings
    // that compile while reading `undefined`. Skipping such a model instead would leave its relation
    // out of the derived set, which is a relation the probe never asks about and a boot that reports
    // protected over a subject one relation short.
    //
    // So a registered model with a shadowed `static plane` stops this boot, where before ISO-05 it
    // reached its first query. That is earlier than the third control ISO-01 names and strictly
    // better: the model is a defect either way, and a boot refusal names it before any request does.
    const plane: Plane = planeOf(model as unknown as LucidModel)
    if (!planes.has(plane)) continue
    // THE TWO PLANES ANSWER THE COLUMN QUESTION FROM DIFFERENT PLACES, and that asymmetry is ISO-01's
    // rather than this function's. A shared-plane model declares `scope` and, when it is per-tenant,
    // the `tenantColumn` the relation actually carries, because one shared schema holds every
    // tenant's rows and only the model knows which of its columns says whose. A tenant-plane model
    // declares neither: ISO-01 gives the tenant plane no scope axis at all, on the ground that a
    // relation inside one tenant's own schema or database needs no column to say whose it is. Under
    // `rowscope-pg` there is no such storage, so every tenant-plane relation IS per-tenant and the
    // column is the one the driver was configured with, `isolation.rowScopeColumn`, which is also the
    // column that driver's own predicate and its policy use. Reading the model's `tenantColumn` here
    // would refuse every tenant-plane model under the one driver where this plane is protected.
    if (plane === 'backoffice' && model.scope !== 'per-tenant') continue
    // ISO-14's declaration comes from the same two places as the column and for the same reason.
    // The shared plane's model declares it, because only the model knows whether a null in its
    // tenant column is a row nobody owns yet or a default everybody reads. A tenant-plane relation
    // under `rowscope-pg` declares nothing: ISO-01 gives that plane no scope axis, so there is no
    // static to read, and its column is `isolation.rowScopeColumn`, which the tenant backstop's own
    // migration creates `NOT NULL` and whose predicate is an equality against the setting. A null
    // there would be a row inside one tenant's own storage belonging to no tenant, which is not a
    // state that plane has a meaning for, so `not-null` is DERIVED here rather than defaulted: the
    // difference is that there is no declaration this could be disagreeing with.
    out.push({
      plane: plane as RowScopePlane,
      relation: relationOf(model),
      tenantColumn: plane === 'backoffice' ? tenantColumnOf(model) : tenantPlaneColumn,
      tenantNull: plane === 'backoffice' ? tenantNullOf(model) : 'not-null',
      model: model.name ?? '<anonymous>',
    })
  }
  return out
}

/**
 * Narrow a scoped set to the planes whose `installedBy` migration the host has actually applied.
 *
 * `applied` is the ledger's own `name` values, and the match is by SUFFIX rather than by equality,
 * which is measured rather than preferred. A migration id in `PLANE_ROW_SCOPE` is a stub base name,
 * the only half of the name sol chooses; the stub renders to
 * `${Date.now()}_enable_rls_backoffice_isolation.ts` on the host, so the ledger holds
 * `database/migrations/<digits>_enable_rls_backoffice_isolation` and no constant in this package can
 * carry those digits. An equality test would match nothing on every host.
 *
 * It is PERMISSIVE on purpose, accepting any basename equal to the id or ending `_<id>`, and the
 * direction is chosen by what each error costs. This read gates a refusal, so a false negative
 * refuses to boot a host whose backstop is genuinely applied, which is an outage caused by a file
 * rename. A false positive requires a host to have a migration named after sol's own, which is a
 * coincidence nobody has by accident.
 */
export function filterByAppliedMigrations(
  scoped: readonly ProtectedRelation[],
  applied: ReadonlySet<string>
): readonly ProtectedRelation[] {
  const armed = new Set<string>()
  for (const plane of ISOLATION_PLANES) {
    const entry = PLANE_ROW_SCOPE[plane]
    if (!entry.rowScope) continue
    if (isMigrationApplied(applied, entry.installedBy)) armed.add(plane)
  }
  return scoped.filter((relation) => armed.has(relation.plane))
}

/** Whether the ledger carries a row for this migration. See {@link filterByAppliedMigrations}. */
export function isMigrationApplied(applied: ReadonlySet<string>, id: MigrationId): boolean {
  for (const name of applied) {
    const base = name.split('/').pop() ?? name
    if (base === id || base.endsWith(`_${id}`)) return true
  }
  return false
}

/** Anything exposing Lucid's `rawQuery` on a named connection, which is what the ledger read needs. */
export interface LedgerReader {
  connection(name: string): { rawQuery(sql: string, bindings?: unknown[]): Promise<any> }
}

/**
 * Read the applied-migration ledger: the `name` column of `adonis_schema` in the central schema.
 *
 * `adonis_schema` is the table Lucid's migrator writes, and `health/unpublished/
 * migration_drift_check.ts` reads it the same way for the same reason. It is read on the CENTRAL
 * connection and schema because both migrations this derivation asks about are central ones: the
 * backoffice backstop creates policies in the shared schema and the `rowscope-pg` tenant backstop
 * creates them on the shared tables, and neither is a per-tenant migration.
 *
 * A MISSING `adonis_schema` IS AN EMPTY LEDGER AND NOT A FAILURE, because a host that has never run a
 * migration has applied none, which is what an empty set says. The distinction that matters is the
 * other one: a read that THROWS is not an empty ledger, and this function lets it throw rather than
 * returning an empty set, because "I could not ask" and "nothing is applied" are the two states whose
 * conflation is the shape this bundle is named after. The pool item of wave 3 made the same call with
 * its `unreadable` member one commit earlier.
 */
export async function readAppliedMigrations(
  db: LedgerReader,
  connectionName: string,
  schema: string
): Promise<ReadonlySet<string>> {
  // `SELECT 1` AND NOT `SELECT name`: `information_schema.tables` has no `name` column in any
  // PostgreSQL, so the latter raised `42703` on every host and this read never returned. The
  // existence answer is the row count, which is why the projection can be a constant. Every other
  // existence probe in this package is already written this way; this one was the single exception,
  // and the paragraph above about never conflating "I could not ask" with "nothing is applied" was
  // true of the code's intent and false of its behaviour, because the read always threw.
  const result = await db.connection(connectionName).rawQuery(
    `SELECT 1 FROM information_schema.tables
        WHERE table_schema = ? AND table_name = 'adonis_schema'`,
    [schema]
  )
  const exists = ((result.rows ?? result) as unknown[]).length > 0
  if (!exists) return new Set()
  // The schema is interpolated rather than bound because an identifier cannot be a parameter in
  // PostgreSQL. It comes from `centralSchemaName`, which `assertConfigBounds` has already passed
  // through `assertSafeIdentifier`, and the quoting is what the drift check uses on the same read.
  const rows = await db
    .connection(connectionName)
    .rawQuery(`SELECT name FROM "${schema}".adonis_schema`)
  const names = (rows.rows ?? rows) as Array<Record<string, unknown>>
  return new Set(names.map((row) => String(row.name)))
}

/**
 * ISO-05's derivation under the name the invariant gives it.
 *
 * Takes the models and the driver rather than a registry object, because what it needs is the
 * registered set and one member of the active driver, and a function that took the registry would be
 * one a spec has to build a registry to call.
 */
export async function deriveProtectedRelations(
  models: readonly unknown[],
  protection: DriverProtection,
  tenantPlaneColumn: string,
  ledger: { db: LedgerReader; connectionName: string; schema: string }
): Promise<readonly ProtectedRelation[]> {
  const scoped = deriveScopedRelations(models, protection, tenantPlaneColumn)
  const applied = await readAppliedMigrations(ledger.db, ledger.connectionName, ledger.schema)
  return filterByAppliedMigrations(scoped, applied)
}

/** The planes a derived set covers, which is what the per-plane count and the refusals read. */
export function countByPlane(relations: readonly ProtectedRelation[]): ReadonlyMap<Plane, number> {
  const counts = new Map<Plane, number>()
  for (const plane of ISOLATION_PLANES) counts.set(plane, 0)
  for (const relation of relations) {
    counts.set(relation.plane, (counts.get(relation.plane) ?? 0) + 1)
  }
  return counts
}
