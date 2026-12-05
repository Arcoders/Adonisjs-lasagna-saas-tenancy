import type { DiagnosisIssue } from '@adonisjs-lasagna/sol/health'
import { readKeyPrefix } from '../compliance/readings.js'
import type { AiConfig } from '../config/define_config.js'
import type { AiRedisProbe } from '../runtime/redis_seam.js'
import type { AiDoctorCheck } from './ai_doctor_check.js'

export interface AiComplianceCheckDeps {
  getAiConfig: () => AiConfig | undefined
  /** Raw Redis accessor (the `'redis'` binding), for a read-only reachability + keyPrefix probe. */
  getRedis: () => Promise<AiRedisProbe>
}

/**
 * The `ai_compliance` doctor check: the purge posture an operator must
 * see before relying on right-to-erasure. It is strictly READ-ONLY: it PINGs
 * Redis and reads the key prefix, but NEVER bumps the epoch (that would
 * invalidate live replay caches as a side effect of a health check). It warns
 * when Redis is unreachable (memory purge + the cache-epoch bump cannot run) and
 * confirms, as info, that a configured keyPrefix is honored by the prefix-aware
 * SCAN (so a prefixed deployment is not a silent no-op).
 *
 * ## THE PREFIX READ WAS TWO-STATE AND THE QUESTION HAS THREE ANSWERS
 *
 * This check used to do `const keyPrefix = redis?.options?.keyPrefix` and report the info
 * row when `typeof keyPrefix === 'string' && keyPrefix.length > 0`. Every other value
 * returned the empty list, which in a doctor report is the shape of "I looked and found
 * nothing wrong". A prefix that is PRESENT but not a string is the one value
 * `resolveKeyPrefix` refuses to let a sweep run on, because a `SCAN MATCH` built from it
 * misses every prefixed key, so the purge erases nothing and reports success: exactly the
 * posture this check exists to make visible, reported as silence.
 *
 * So the reading is minted (`readKeyPrefix`, around the resolver's own throw) and the
 * switch below is total over its three members with NO `default:` arm, because a default
 * absorbs a new member instead of failing. The field is gone from
 * {@link AiRedisProbe} as well, so the two-state read cannot be written here again: it is
 * TS2339 now.
 */
export function aiComplianceCheck(deps: AiComplianceCheckDeps): AiDoctorCheck {
  return {
    name: 'ai_compliance',
    description:
      'Reports the purge posture: Redis reachability for the erasure of memory, companion sessions ' +
      'and the response-cache epoch, and any keyPrefix the prefix-aware SCAN must honor so a prefixed ' +
      'deployment does not silently erase nothing.',
    async run(): Promise<DiagnosisIssue[]> {
      if (!deps.getAiConfig()) return []
      let redis: AiRedisProbe
      try {
        redis = await deps.getRedis()
        await redis.ping()
      } catch {
        return [
          {
            code: 'ai_compliance_redis_unreachable',
            severity: 'warn',
            message:
              'Redis is unreachable: the conversation-memory purge, the companion-session purge and the ' +
              'response-cache epoch bump (tenant:ai:purge, and the auto-purge on tenant destroy / ' +
              'anonymize) cannot run until it recovers.',
          },
        ]
      }
      const prefix = readKeyPrefix(redis)
      switch (prefix.kind) {
        case 'prefixed':
          return [
            {
              code: 'ai_compliance_redis_key_prefix',
              severity: 'info',
              message:
                `Redis keyPrefix "${prefix.prefix}" is set: both Redis-resident purges (memory and ` +
                'companion sessions) prepend it to their SCAN MATCH so a right-to-erasure is not a ' +
                'silent no-op. No action needed; this confirms the path is active.',
            },
          ]
        case 'unresolvable':
          return [
            {
              code: 'ai_compliance_redis_key_prefix_unresolvable',
              severity: 'warn',
              message:
                'The Redis keyPrefix cannot be resolved, so neither Redis-resident purge can build a ' +
                'prefix-correct SCAN MATCH and both refuse rather than erase nothing. A ' +
                `right-to-erasure on this deployment fails loudly until it is fixed: ${prefix.detail}`,
            },
          ]
        case 'unprefixed':
          // The one genuinely empty answer: no prefix is configured, so there is nothing
          // for a sweep to honor and nothing for an operator to do.
          return []
      }
    },
  }
}
