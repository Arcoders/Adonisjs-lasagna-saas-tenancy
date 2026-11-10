import app from '@adonisjs/core/services/app'
import { getConfig } from '../../config.js'
import { queue } from '../../observability/queue.js'
import type { DoctorCheck, DiagnosisIssue } from '../types.js'

const FAILED_THRESHOLD = 1
const DELAYED_THRESHOLD = 50
const DEFAULT_STALLED_MINUTES = 10

/**
 * Doctor check named "queue_health" that inspects every active or suspended tenant's BullMQ
 * queue for trouble. For each tenant it opens a short-lived queue handle, reads job counts, and
 * raises warnings when failed jobs exist, when delayed jobs exceed a backlog threshold, or when
 * active jobs have been processing longer than the configured stalled window. Failures to inspect
 * a queue are reported as informational issues rather than crashing the whole diagnosis run.
 */
const queueStuckCheck: DoctorCheck = {
  name: 'queue_health',
  description:
    'Flags tenant queues with failed jobs, delayed backlogs, or jobs that have been active for too long (stalled).',

  async run(ctx): Promise<DiagnosisIssue[]> {
    const issues: DiagnosisIssue[] = []
    const stalledMinutes = getConfig().doctor?.queueStalledMinutes ?? DEFAULT_STALLED_MINUTES
    const stalledMs = stalledMinutes * 60_000

    for (const tenant of ctx.tenants) {
      if (!tenant.isActive && !tenant.isSuspended) continue
      try {
        // One short-lived handle per tenant for the whole inspection, counts plus the
        // active-job listing, closed afterwards. The doctor runs over HTTP
        // (`GET /health/report`); a persistent handle per tenant would leak an ioredis
        // connection on every probe.
        //
        // THIS WAS `withTempQueue(id, fn)` AND THE CHANGE IS CTR-02'S POINT. That seam handed this
        // callback the ENGINE's own queue object, so whatever this file chose to call on it was part
        // of sol's surface and no contract could cover it. The three lines below are what this
        // caller actually did with it, measured and named: counts, and the active jobs when any job
        // is active. The second round trip is still conditional, inside the adapter now.
        const { stats, activeJobs } = await queue.inspect(tenant.id)

        if (stats.failed >= FAILED_THRESHOLD) {
          issues.push({
            code: 'queue_failed_jobs',
            severity: 'warn',
            message: `Tenant "${tenant.name}" queue has ${stats.failed} failed job(s)`,
            tenantId: tenant.id,
            meta: { ...stats },
          })
        }
        if (stats.delayed >= DELAYED_THRESHOLD) {
          issues.push({
            code: 'queue_delayed_backlog',
            severity: 'warn',
            message: `Tenant "${tenant.name}" queue has ${stats.delayed} delayed jobs (threshold ${DELAYED_THRESHOLD})`,
            tenantId: tenant.id,
            meta: { ...stats },
          })
        }

        // Stalled detection: any job in `active` state whose `processedOn`
        // timestamp is older than `stalledMs` is considered stuck, typically
        // because the worker that picked it up died without releasing it.
        if (activeJobs.length > 0) {
          const now = Date.now()
          const stalled = activeJobs.filter((j) => {
            const startedAt = j.processedOn ?? j.timestamp
            return typeof startedAt === 'number' && now - startedAt > stalledMs
          })
          if (stalled.length > 0) {
            issues.push({
              code: 'queue_stalled',
              severity: 'warn',
              message: `Tenant "${tenant.name}" has ${stalled.length} job(s) active for > ${stalledMinutes}m`,
              tenantId: tenant.id,
              meta: {
                stalledCount: stalled.length,
                stalledMinutes,
                jobIds: stalled.slice(0, 10).map((j) => j.id),
              },
            })
          }
        }
      } catch (error: any) {
        issues.push({
          code: 'queue_inspect_failed',
          severity: 'info',
          message: `Could not inspect queue for "${tenant.name}": ${error?.message ?? 'unknown'}`,
          tenantId: tenant.id,
        })
      }
    }

    return issues
  },
}

export default queueStuckCheck
