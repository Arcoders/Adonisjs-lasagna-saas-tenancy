import { Job } from '@adonisjs/queue'
import { tenancy } from '../../tenancy.js'
import { JOB_REFUSAL } from './job_refusal.js'
import TenantLifecycleRefusedException from '../../exceptions/tenant_lifecycle_refused_exception.js'
import { resolveTenantRepository } from '../../sdk/resolve_tenant_repository.js'
import type { TenantModelContract } from '../../types/contracts.js'

/**
 * Minimum payload shape for a tenant-scoped job. Subclasses extend this with
 * their own fields. When `tenantId` is absent the job runs globally, with no
 * tenant context (see {@link TenantJob}).
 */
export interface TenantJobPayload {
  tenantId?: string
}

/**
 * Abstract base for queue jobs that need a tenant context. Subclasses implement
 * `perform()`; the base `execute()` resolves the tenant from `payload.tenantId`
 * and wraps `perform()` in `tenancy.run()`, so inside `perform()`:
 *
 *   - `TenantBaseModel` queries route to the tenant's schema,
 *   - `tenantCache()` / `tenantDisk()` / `tenantLogger()` resolve to the tenant,
 *   - `tenancy.currentId()` returns the tenant id.
 *
 * `tenancy.run()` already binds the log context AND the bootstrappers, so do NOT
 * wrap `perform()` in `logCtx.run()` yourself. That double-wraps the context.
 *
 * A job whose payload omits `tenantId` is treated as global: `perform()` runs
 * with no tenant scope. This is normal for cross-tenant maintenance jobs.
 *
 * Do not override `execute()`. That bypasses the automatic context. Built-in
 * jobs that must run *before* their schema exists (provisioning) deliberately
 * do not extend this base; they manage a lighter log-only context by hand.
 *
 * @example
 *   interface SendDigestPayload extends TenantJobPayload {
 *     userId: string
 *   }
 *
 *   export default class SendDigest extends TenantJob<SendDigestPayload> {
 *     static options = { name: 'app.SendDigest' }
 *
 *     protected async perform(): Promise<void> {
 *       const { userId } = this.payload
 *       // Tenant-scoped: models, cache, drive, logging all see this tenant.
 *       await Digest.buildFor(userId)
 *     }
 *   }
 */
export default abstract class TenantJob<
  TPayload extends TenantJobPayload = TenantJobPayload,
> extends Job<TPayload> {
  /**
   * Implement the tenant-scoped work here. Runs inside `tenancy.run()` when the
   * payload carries a `tenantId`, otherwise runs globally.
   */
  protected abstract perform(): Promise<void>

  /**
   * Resolve the tenant model for `payload.tenantId`. Defaults to the host's
   * bound repository; override in a subclass (or a test) to customise lookup.
   */
  protected async resolveTenant(tenantId: string): Promise<TenantModelContract> {
    const repo = await resolveTenantRepository()
    return repo.findByIdOrFail(tenantId)
  }

  async execute(): Promise<void> {
    const { tenantId } = this.payload

    // Global job: no tenant in the payload, so run without a scope.
    if (!tenantId) {
      return this.perform()
    }

    const tenant = await this.resolveTenant(tenantId)
    // `tenancy.run()` binds both the log context and the bootstrappers; never
    // also call `logCtx.run()` here or the context is double-wrapped.
    //
    // LIF-02 AND LIF-04, AND THIS IS THE SITE THE WHOLE WAVE IS ABOUT. A host job over a
    // suspended tenant used to run and write; it is now refused, the refusal is a registered
    // event, and `JOB_REFUSAL` says what the queue should do about it. `['serve']` is the right
    // set for a base class: a job that genuinely must run on a refused tenant is a destructive
    // or operational job, and LIF-03 is where it declares that for itself.
    try {
      return await tenancy.run(tenant, { entry: 'job', accepts: ['serve'] }, () => this.perform())
    } catch (error) {
      if (!(error instanceof TenantLifecycleRefusedException)) throw error
      const outcome = JOB_REFUSAL[error.permanence]
      // The map says what should happen and this runner does it, which is the split
      // `job_refusal.ts` argues for: `dead-letter` must not run again without an operator, so
      // the error is swallowed and the job completes; `retry` goes back to the queue with its
      // own backoff, which is what rethrowing means to both queues sol supports. The event was
      // already emitted at the door, so neither branch is silent.
      //
      // THIS BRANCH HAS NO SPEC IN THIS TREE AND THE REASON IS NOT A CHOICE. `@adonisjs/queue` is an
      // optional peer and is not installed here, so this module cannot be imported by a unit spec at
      // all: the `Job` base it extends does not resolve. What IS covered is the decision this branch
      // reads, `JOB_REFUSAL` being total over the permanences, and the refusal it catches, both in
      // `tests/@guarantees/behavior/unit/behavior_lifecycle_door.spec.ts`. What is NOT covered is that
      // this runner routes a permanent refusal to the swallow and a retryable one to the throw. It is
      // an integration spec against a real queue, it belongs with wave 9's queue work, and naming it
      // here is the only honest thing available: a reader should not take the lines above as watched.
      if (outcome.disposal === 'retry') throw error
      return undefined
    }
  }
}
