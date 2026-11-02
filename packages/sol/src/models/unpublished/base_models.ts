import { BackofficeBaseModel } from '../backoffice_base_model.js'
import { CentralBaseModel } from '../central_base_model.js'
import { TenantBackofficeModel } from '../tenant_backoffice_model.js'
import { TenantBaseModel } from '../tenant_base_model.js'
import type { AdapterContract } from '@adonisjs/lucid/types/model'
import type { LucidBaseModelClass } from '../tracks_data_changes.js'

/**
 * What boot may write on a base class, as the element type of the array below.
 *
 * It is narrowed to the two statics rather than left as `LucidBaseModelClass`, which carries none,
 * and that narrowing is the contract rather than a convenience: this type is the list of things boot
 * is allowed to assign on sol's own classes, so a third assignment is an edit here first. It also
 * made the loop compile at all, since `new (...args: any[]) => any` has no static side.
 */
export type SolBaseModelClass = LucidBaseModelClass & {
  /**
   * OPTIONAL, which is the tenant plane saying it has none. `TenantBaseModel` declares no connection
   * because the driver names one per tenant and the adapter asks it per query, so a required member
   * here would have forced a connection onto the one class that must not have one. The two planes
   * that do have a connection are assigned it by `planeOf`, in boot.
   */
  connection?: string | undefined
  $adapter: AdapterContract
}

/**
 * The base classes sol ships, as the one list boot iterates instead of naming them one at a time.
 *
 * THIS EXISTS BECAUSE THE HAND-WRITTEN VERSION LOST A CLASS AND NOTHING NOTICED, which is the defect
 * ISO-02 found in the commit above it. `boot/isolation_wiring.ts` assigned `connection` and
 * `$adapter` by naming three classes each, and ISO-01 had added a fourth, `TenantBackofficeModel`.
 * The consequences were not cosmetic. A host that configured any `backofficeConnectionName` other
 * than the shipped default had every model extending the new class resolve a connection Lucid does
 * not have; and because its `$adapter` was never assigned either, those models kept Lucid's default
 * adapter, so their queries were never schema-qualified, SCP-04's explicit-client compare never ran
 * on them, and SCP-05's per-statement session check never ran on them. ISO-02's `forTenant` hands its
 * client through `options.client`, which is the branch that compare lives in, so the invariant's only
 * entry would have shipped with none of its runtime half.
 *
 * Repairing the two lines would have been half a repair, and the half that matters is this: a list of
 * classes written in the file that CONSUMES it is a list the next class does not join. The deliverable
 * is the shape where joining is one line in one file, next to the classes themselves, and where
 * forgetting is red: `base_models.spec.ts` derives the same set from `src/models/` and holds it
 * against this array in both directions, so a fifth base class that is not here fails and an entry
 * here that is not a base class fails too.
 *
 * WHAT BOOT DOES WITH IT IS DERIVED FROM THE PLANE and not from this order, which is the other half of
 * the repair: the connection a class gets is a function of `planeOf(model)`, total over the three
 * planes, so a class on a plane nobody mapped is a refusal rather than a class that silently keeps
 * whatever Lucid gave it.
 *
 * It is `unpublished/` because its reader is boot and a host has no use for the array. A published
 * list of sol's own base classes would be surface with no consumer, which is the R4 shape this bundle
 * counts 36 times in the old core.
 */
export const SOL_BASE_MODELS: readonly SolBaseModelClass[] = [
  TenantBaseModel,
  BackofficeBaseModel,
  TenantBackofficeModel,
  CentralBaseModel,
]
