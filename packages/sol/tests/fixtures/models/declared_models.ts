import { compose } from '@adonisjs/core/helpers'
import { BaseModel } from '@adonisjs/lucid/orm'
import { registerModel } from '../../../src/models/registry.js'
import {
  BackofficePlane,
  CentralPlane,
  PerTenantBackofficePlane,
  TenantPlane,
} from '../../../src/models/planes.js'
import { TenantBackofficeModel } from '../../../src/models/tenant_backoffice_model.js'
import { TenantBaseModel } from '../../../src/models/tenant_base_model.js'
import { BackofficeBaseModel } from '../../../src/models/backoffice_base_model.js'
import { CentralBaseModel } from '../../../src/models/central_base_model.js'

/**
 * ISO-01's fixture models: one per plane, one per authoring shape, and the two shapes the compiler
 * accepts and the invariant refuses.
 *
 * THEY ARE A FIXTURE AND NOT A SPEC, so that two readers share one subject: the architectural spec
 * drives `planeOf` and the registration constraint over them, and `check-model-declarations.mjs`
 * reads this directory as the population its discovery rules judge. A scan whose population is empty
 * is green for the wrong reason, which is what `06-isolation.md`'s fix order says about ISO-06's
 * probe, and sol ships base classes rather than models, so without these files the scan would have
 * nothing to walk in this repository.
 *
 * `BaseModel` stands in for the generated schema class a host composes. Lucid 22 generates one per
 * table and `compose(CustomerSchema, TenantPlane)` is the authoring shape `03-abi.md`'s `/models` row
 * calls the default; what matters to ISO-01 is that `compose` carries a mixin's STATIC into the
 * composed class's static side, which is what `registerModel` reads. That is measured here rather
 * than assumed: every registration below is a compile of the constraint.
 */

/** The composed shape, which is the one a host writes. */
export class FixtureOrder extends compose(BaseModel, TenantPlane) {}
registerModel(FixtureOrder)

/** The composed per-tenant backoffice form: the mixin writes two statics and the model writes three. */
export class FixtureInvoice extends compose(BaseModel, PerTenantBackofficePlane) {
  // THE COLUMN IS DELIBERATELY NOT `tenant_id`, and the campaign is why. A mutant that hard-coded
  // `'tenant_id'` inside ISO-02's choke instead of reading `tenantColumnOf` passed every test while
  // putting back the shape ISO-01 is named after: a default that is right for most models and
  // silently wrong for the one that renamed its column. With two fixtures declaring two columns, the
  // body has to read the model.
  static tenantColumn = 'owner_tenant_id'
  static tenantNull = 'not-null' as const
  // A grant sol's own code enforces. `'reporting:read'` is the DOC EXAMPLE of a satellite's
  // augmentation in `types/platform_grants.ts` and not a member here, which is the first thing this
  // fixture measured: the constraint refuses a `platformRead` naming a grant the registry does not
  // carry, and it reports it as the exclusive union's other arm missing `denied`.
  static platformRead = { grant: 'shared-plane:read' } as const
}
registerModel(FixtureInvoice)

/**
 * A platform-scoped backoffice relation: the axis is the model's own line and it carries a reason
 * instead of a tenant column, which api-extractor puts in a host's own golden.
 */
export class FixturePlanCatalogue extends compose(BaseModel, BackofficePlane) {
  static scope = 'platform' as const
  static reason =
    'The plan catalogue is the deployment, not a tenant: every tenant reads one row set.'
}
registerModel(FixturePlanCatalogue)

/** The base-class shape for the per-tenant backoffice form, for a model with no schema class. */
export class FixtureLedgerEntry extends TenantBackofficeModel {
  static tenantColumn = 'tenant_id'
  static tenantNull = 'unattributed' as const
  static platformRead = { denied: 'Ingest rows are the platform plane only while unattributed.' }
}
registerModel(FixtureLedgerEntry)

/**
 * ISO-14's THIRD MEANING, and it has a model behind it for the reason the base-class shapes do.
 *
 * `shared-default` is the meaning whose policies the engine has to get right in three separate
 * commands, and it is the one the obvious single `FOR ALL` policy gets wrong: the review's run
 * measured a tenant deleting the default every tenant reads [M5], planting one [M13] and turning
 * its own row into one [M14]. Until this class existed, two of the three meanings had a fixture and
 * this one had none, which is the state ISO-01's own campaign found a widened static surviving in:
 * a vocabulary member with no model behind it is a member no constraint is ever asked about.
 *
 * Its tenant column admits nulls on purpose, which is what the declaration MEANS, and boot compares
 * the two. Nothing here can say whether the engine then behaves as ISO-14 describes: that needs the
 * fault-injection tier `nullable_tenant_column.spec.ts` names, which this repository does not have.
 */
export class FixtureTaxRate extends TenantBackofficeModel {
  static tenantColumn = 'tenant_id'
  static tenantNull = 'shared-default' as const
  static platformRead = { grant: 'shared-plane:read' } as const
}
registerModel(FixtureTaxRate)

/** Central: the deployment's own relations, which owe no axis. */
export class FixtureDeploymentFlag extends compose(BaseModel, CentralPlane) {}
registerModel(FixtureDeploymentFlag)

/**
 * THE THREE BASE-CLASS SHAPES, one per plane, and the campaign is why they exist. A mutant that
 * widened `TenantBaseModel`'s static to the whole vocabulary, which is the exact trap that class's
 * own docblock warns about, LIVED: every fixture above composes a mixin or extends the per-tenant
 * backoffice class, so three of the four base classes had no model behind them and the constraint
 * was never asked about them. `03-abi.md`'s `/models` row publishes the base classes beside the
 * mixins, so half the published authoring surface was unwitnessed.
 */
export class FixtureJob extends TenantBaseModel {}
registerModel(FixtureJob)

export class FixtureAuditTrail extends BackofficeBaseModel {
  static scope = 'platform' as const
  static reason = 'The audit trail belongs to the deployment and to no tenant.'
}
registerModel(FixtureAuditTrail)

export class FixtureMigrationLock extends CentralBaseModel {}
registerModel(FixtureMigrationLock)

/**
 * THE SHADOW MUTANT, which compiles and must. `static plane: 'tenant'` with no initializer is emitted
 * as a declaration with no value, so this class's `plane` is typed `'tenant'` and reads `undefined`
 * at runtime. It passes `registerModel` for exactly that reason, which is ISO-01's sentence "the
 * compiler alone does not close this invariant" with a file behind it; `planeOf` and the emit scan
 * are what see it.
 *
 * @sol-model-scan expected the runtime refusal has no witness without a model the compiler accepts
 */
export class FixtureShadowed extends compose(BaseModel, TenantPlane) {
  static plane: 'tenant'
}
registerModel(FixtureShadowed)

/**
 * The null mutant of the one above: written `declare static`, the shim's value survives, so this
 * class reads `'tenant'` at runtime. A reader who concludes from `FixtureShadowed` that re-declaring
 * a static is always wrong would be wrong, and this is the file that says so.
 */
export class FixtureRedeclared extends compose(BaseModel, TenantPlane) {
  declare static plane: 'tenant'
}
registerModel(FixtureRedeclared)

/**
 * A model that declares nothing, which `registerModel` refuses at compile time. It is never
 * registered here, because the registration is the compile failure; the spec asserts that failure
 * with `@ts-expect-error` and drives `planeOf` over this class for the runtime half.
 *
 * @sol-model-scan expected the scan's own rule 1 and rule 3 are what this class is a witness for
 */
export class FixtureUndeclared extends BaseModel {}

/**
 * ISO-02'S SHADOW WITNESS, which is the same trap as `FixtureShadowed` one declaration over.
 * `static tenantColumn: string` with no initializer satisfies `registerModel`'s constraint, because
 * the constraint reads the TYPE, and emits `static tenantColumn;` so the value is `undefined`. What
 * would be built from it is a filter with no column, which is the whole shared relation handed to one
 * tenant, so `tenantColumnOf` refuses at the first `forTenant` call and this class is the model that
 * proves the refusal is reachable.
 *
 * IT NOW CARRIES A SCAN MARKER AND IT DID NOT BEFORE ISO-05, which is worth the two sentences
 * because the paragraph this replaces argued the opposite. It said the class "carries no scan marker
 * on purpose", on the ground that `check-model-declarations.mjs`'s rules were about `plane` and
 * `scope` and this class violated none of them. ISO-05 gave that scan rule 6a, which reads the
 * `tenantColumn` static and holds it against the axis in both directions, and this class is squarely
 * inside it: it declares `per-tenant` and has no column a derivation can read. So the reasoning did
 * not change, the scan's subject did, and the marker is the stronger arrangement anyway, because a
 * marker is required to BE a violation: the day somebody "repairs" this static the scan goes red
 * saying the witness has rotted, which an exception list cannot check.
 *
 * It is also ISO-05's witness that the derivation REFUSES rather than skips. `deriveScopedRelations`
 * reads this model out of `registeredModels()` and throws naming it, which is the posture that keeps
 * a relation from being quietly left out of the protected set and never asked about by the probe.
 * The name it shadows stays `check-emitted-statics.mjs`'s subject as well.
 *
 * @sol-model-scan expected ISO-05's rule 6a is what this class is a witness for since that invariant
 */
export class FixtureShadowedColumn extends TenantBackofficeModel {
  static tenantColumn: string
  static tenantNull = 'not-null' as const
  static platformRead = { denied: 'A witness relation is nobody to read across tenants.' }
}
registerModel(FixtureShadowedColumn)
