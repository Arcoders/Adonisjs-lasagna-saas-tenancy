import type { DiagnosisIssue } from '@adonisjs-lasagna/sol/health'
import type { AiConfig } from '../config/define_config.js'
import type { AiDoctorCheck } from './ai_doctor_check.js'

export interface AiSemanticCacheCheckDeps {
  /** The live `ai` config, read at run time so the check reports the current posture. */
  getAiConfig: () => AiConfig | undefined
}

/**
 * The `ai_semantic_cache` doctor check: which tiers of the shared answer cache are actually
 * running, and which one a host configured and cannot reach.
 *
 * B2 (D10-I2)'s other half, and the invariant is honest about why it needs one. The `maxDistance`
 * relation is the weakest of B2's three mechanisms and stays so: a boot check plus this, and no
 * type. The boot half refuses the one configuration where the similarity tier is CERTAIN to be
 * inert, a distance set with no embedding block; this is what keeps the posture visible for the
 * host that accepted it, and for the shapes boot cannot see.
 *
 * `semanticCache` appeared in no file under `services/` before this, against fourteen `*_check.ts`
 * files that did, so the one feature here that can hand a customer an answer computed for somebody
 * else had no line in `tenant:doctor` at all. That is the gap worth closing independently of the
 * relation: an operator could not tell a cache that was off from a cache that was on, nor an exact
 * tier from a similarity one.
 *
 * NOTHING HERE IS AN `error`, for `ai_provider_circuit_check`'s reason: every state it reports is
 * a posture somebody chose or a configuration boot already refused, and failing
 * `/admin/health/report` with a 503 over a cache tier would be availability damage in exchange for
 * a sentence. `warn` is for the acknowledged-inert tier, because the acknowledgement says the host
 * knows and the warning says it is still true; everything else is `info`.
 *
 * It reports the DISTANCE and never a cached question or answer. The cache's whole risk is that it
 * carries one tenant's text, so a doctor report pasted into a ticket must not be a sample of it.
 */
export function aiSemanticCacheCheck(deps: AiSemanticCacheCheckDeps): AiDoctorCheck {
  return {
    name: 'ai_semantic_cache',
    description:
      'reports which tiers of the AI shared answer cache are running, and whether a configured ' +
      'similarity distance has an embedding backend to use',
    async run(): Promise<DiagnosisIssue[]> {
      const ai = deps.getAiConfig()
      const cache = ai?.semanticCache
      if (cache === undefined) {
        return [
          {
            code: 'ai_semantic_cache_absent',
            severity: 'info',
            message:
              'config.ai.semanticCache is absent, so no answer is ever shared between requests. ' +
              'That is the conservative posture and the one every deployment had before the ' +
              'cache existed.',
          },
        ]
      }

      if (cache.enabled !== true) {
        return [
          {
            code: 'ai_semantic_cache_disabled',
            severity: 'info',
            message:
              'config.ai.semanticCache is present with enabled: false, so the block is tuning a ' +
              'feature that is switched off and no answer is shared. Nothing is wrong with that; ' +
              'it is worth a line because the block being there reads like the feature being on.',
          },
        ]
      }

      const issues: DiagnosisIssue[] = []
      const distance = cache.maxDistance
      const hasEmbedding = ai?.embedding !== undefined

      if (distance === undefined) {
        issues.push({
          code: 'ai_semantic_cache_exact_only',
          severity: 'info',
          message:
            'the AI answer cache is on with no maxDistance, so only an IDENTICAL ask is shared. ' +
            'That is a complete configuration rather than an incomplete one: it is a host asking ' +
            'for sharing between identical asks and nothing more.',
        })
      } else if (hasEmbedding) {
        issues.push({
          code: 'ai_semantic_cache_similarity_on',
          severity: 'info',
          message:
            `the AI answer cache is on with a similarity tier at a cosine distance of ${distance}: ` +
            'one tenant’s users may receive each other’s answers for asks that are ' +
            'merely CLOSE, not identical. Lower the distance to narrow that, or remove ' +
            'maxDistance to leave only the exact tier.',
        })
      } else {
        // The state the relation refuses at boot, reachable here only through the acknowledgement,
        // which is the whole reason this arm is a `warn` and not an `info`: the host said they
        // know, and what this says is that it is still true.
        issues.push({
          code: 'ai_semantic_cache_similarity_inert',
          severity: 'warn',
          message:
            `config.ai.semanticCache.maxDistance is ${distance} and config.ai.embedding is ` +
            'absent, so the similarity tier cannot run: there is nothing to produce a vector to ' +
            'compare. Accepted through config.ai.acknowledgeInertSimilarityTier, so this is the ' +
            'posture you asked for and not a fault. The exact tier is all there is until an ' +
            'embedding block exists.',
        })
      }

      return issues
    },
  }
}
