/**
 * LIF-01's disposition vocabulary, published.
 *
 * The three closed arrays and the three types below landed with LIF-01 inside
 * `middleware/unpublished/tenant_lifecycle_disposition.ts`, beside the classifier that returns them,
 * and LIF-02 is what moves them here. The reason is ABI-08 rather than taste: LIF-02's
 * `ActiveTenantScope` carries the disposition that admitted it and is published from this same entry,
 * so a signature reaching a declaration in another entry's `unpublished/` half is exactly the
 * cross-entry class `DECISION-2026-10-01-cross-entry-class.md` settled, and api-extractor reports it
 * as `ae-forgotten-export`. A satellite that implements an isolation driver takes the scope, so it has
 * to be able to name what admitted one.
 *
 * THE CLASSIFIER DID NOT MOVE WITH THEM, and that split is deliberate. What a status MEANS is a
 * vocabulary and belongs where every entry can read it; the function that reads a tenant row and
 * decides is logic, it has one caller per transport, and `24-layout.md` line 118 says moving a module
 * is a decision rather than a layout edit. So the arrays moved, the function stayed, and
 * `tenant_lifecycle_disposition.ts` imports them back.
 */

/**
 * Whether a refusal can change on its own. Closed, and the whole point of the array: each transport's
 * map is a `Record` over it, so adding a member is a compile error at every transport rather than a
 * silently missing branch at the one nobody was looking at.
 */
export const REFUSAL_PERMANENCE = ['permanent', 'retryable'] as const

export type RefusalPermanence = (typeof REFUSAL_PERMANENCE)[number]

/**
 * Why a tenant is refused. These are states of the tenant and not answers about it, which is what
 * lets one vocabulary serve a request, a job and a command.
 *
 * `soft-deleted` and `deleted-status` are two reasons rather than one because they are two different
 * facts and a host can hold either without the other: a tenant with `deletedAt` set and any status is
 * the first, and a tenant whose status column reads `deleted` with `deletedAt` null is the second,
 * which is an Invariant-A violation the frozen floor served and the doctor reports as
 * `lifecycle_deleted_without_timestamp`.
 */
export const TENANT_REFUSAL_REASONS = [
  'suspended',
  'soft-deleted',
  'deleted-status',
  'provisioning',
  'failed',
  'unrecognised-status',
] as const

export type TenantRefusalReason = (typeof TENANT_REFUSAL_REASONS)[number]

/**
 * The disposition itself. `serve` carries nothing because there is nothing to carry, and a refusal
 * carries both halves a transport needs, so no transport has to re-derive either from a reason it
 * half recognises.
 */
export type TenantLifecycleDisposition =
  | { readonly kind: 'serve' }
  | {
      readonly kind: 'refuse'
      readonly permanence: RefusalPermanence
      readonly reason: TenantRefusalReason
    }
