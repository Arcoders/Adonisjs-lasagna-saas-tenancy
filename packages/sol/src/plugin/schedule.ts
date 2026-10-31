import type { ScheduleName } from '../sdk/brands.js'
import type { TenantStatus } from '../types/contracts.js'

/**
 * A per-tenant schedule a plugin declares, and the statuses its tick fans out to.
 *
 * It lives here, in a directory `/plugin` owns, because a plugin author's registration is typed by
 * it and `tenant_scheduler_service.ts` must not be published: `24-layout.md`'s rule 9, through the `seam-types`
 * reason its row carries.
 */

/**
 * Tenant statuses a tick fans out to by default: only ACTIVE tenants. A
 * provisioning / suspended / failed / deleted tenant has no business running
 * scheduled work, so the status filter gives that skip for free (a schedule can
 * widen it via `statuses`). `as const satisfies` so the list stays a subset of
 * the real status union and can never drift.
 */
export const SCHEDULER_ACTIVE_STATUSES = ['active'] as const satisfies readonly TenantStatus[]

/**
 * One registered schedule. Discriminated by `kind`, every field `readonly`,
 * `name` branded (minted via `scheduleName()`), so a raw string cannot reach the
 * slot that becomes a schedule id / job id. Exactly one of `cron` / `everyMs`
 * must be set. `register()` fails closed otherwise.
 *
 * A tick fans out over ACTIVE tenants and dispatches `job` (a per-tenant BullMQ
 * job name) to each one's queue via `TenantQueueService`. The scheduler
 * itself stays on the umbrella ABI (no per-surface contract version): it is a
 * declarative fan-out helper, not a pluggable request-path surface.
 */
export interface TenantSchedule {
  readonly kind: 'schedule'
  readonly name: ScheduleName
  /** The per-tenant BullMQ job name dispatched to each active tenant's queue. */
  readonly job: string
  /** Cron expression (mutually exclusive with `everyMs`). */
  readonly cron?: string
  /** Fixed interval in ms (mutually exclusive with `cron`). */
  readonly everyMs?: number
  /** IANA timezone for cron evaluation. Defaults to UTC. */
  readonly timezone?: string
  /** Tenant statuses to fan out to. Defaults to {@link SCHEDULER_ACTIVE_STATUSES}. */
  readonly statuses?: readonly TenantStatus[]
  /** Upper bound (ms) on the random per-tenant dispatch delay that spreads the
   *  fan-out so 10k tenants do not all fire in the same instant. Defaults to 0. */
  readonly jitterMs?: number
  /** Static payload merged into every per-tenant dispatch. */
  readonly payload?: Record<string, unknown>
  /**
   * Delivery semantics, INFORMATIONAL (the framework does not branch on it; it is
   * documented so the author picks knowingly). `reconciling` = idempotent/catch-up
   * work where a missed tick self-heals on the next one; `fire-once` = time-specific
   * work that must not double-fire. Defaults to `reconciling`.
   */
  readonly deliveryGuarantee?: 'reconciling' | 'fire-once'
}
