import type { TenantCache } from '@adonisjs-lasagna/sol/observability'
import type { AiIdempotencyStore, AiSharedRead, AiSharedWrite } from './idempotency.js'

/**
 * The PRODUCTION `AiIdempotencyStore`, over the kernel's per-tenant cache namespace.
 *
 * WHY THIS IS A MODULE AND NOT AN OBJECT LITERAL IN THE CONTAINER FACTORY, which is D9-I1's third
 * ordering constraint and is a measurement rather than tidiness. The adapter lived inside
 * `boot/ai_provider.ts`'s `app.container.singleton(AiIdempotencyService, ...)` closure, so no spec
 * could obtain it: the only route to it was booting an application and resolving the service, which
 * hands back the service and not its store. That, and not the absence of a kernel seam, is why the
 * first design judged this rail's fault-injection mutant unrunnable, and the review's own diagnosis
 * of a missing core seam was rebutted with evidence while the fix it implied was re-derived rather
 * than accepted. A named function over an injected namespace resolver is obtainable, so the mutant
 * can run the REAL adapter against a dead shared layer instead of a fake of the seam it is testing.
 *
 * IT TAKES THE NAMESPACE RESOLVER AND IMPORTS NO VALUE FROM THE KERNEL, which is what lets it live
 * beside the seam it implements instead of in `boot/`. `cacheFor` is a value import from sol's eager
 * `/observability` barrel, and the rule this package keeps is that such an import stays in
 * `boot/ai_provider.ts`; the one type this module names is erased. So the eager-import rule and the
 * module map's subject ownership agree for once instead of pulling opposite ways.
 *
 * THE TWO QUESTIONS AND THE TWO ANSWERS, which is the whole of what this file decides. A read names
 * its staleness and a fail-closed write names its tier, and in both directions the mapping is
 * between sol's vocabulary and this package's. Those two vocabularies are deliberately not one: the
 * store is an injected seam that a unit spec backs with a Map, and a double that had to answer in
 * the kernel's words would couple every spec in this tree to a contract it never calls.
 */
export function bentoIdempotencyStore(
  namespaceFor: (tenantId: string) => TenantCache
): AiIdempotencyStore {
  return {
    async get(tenantId, key) {
      const found = await namespaceFor(tenantId).read<string>(key, 'local-first')
      return found.hit ? found.value : undefined
    },

    /**
     * Whether this process has a shared layer at all, straight off the kernel's own answer.
     *
     * The answer is the same for every tenant, because the fact is the presence of the cache peer in
     * THIS process. It takes a tenant id anyway, and that is deliberate rather than incidental: the
     * kernel's handle is per tenant and its id is validated, so a probe id invented here would be a
     * second spelling of a tenant and the one guard `cacheFor` has would be judging a value no
     * tenant owns. Every caller of this member already holds the tenant it is acting for. A caller
     * must not read the answer as health, which the contract says on both sides of this boundary.
     */
    async hasSharedTier(tenantId) {
      return (await namespaceFor(tenantId).sharedTier()) === 'present'
    },

    /**
     * The fail-closed read, and the ONLY place in this package that enters `shared-only`.
     *
     * The try is the whole point rather than defensive habit: that mode's stack has no local layer,
     * which per CTR-09 is also why a dead L2 rejects there instead of resolving to a local value,
     * and swallowing the rejection here would hand the purge an absence it would read as a confirmed
     * one. A miss is reported as the shared tier's `null` and not as a failure, because the caller
     * compares it against a value it wrote itself; the seam's docblock carries what that costs on a
     * host with no shared layer at all.
     */
    async getShared(tenantId, key): Promise<AiSharedRead> {
      try {
        const found = await namespaceFor(tenantId).read<string>(key, 'shared-only')
        return { tier: 'shared', value: found.hit ? found.value : null }
      } catch (error) {
        return { tier: 'unreachable', reason: reasonOf(error) }
      }
    },

    async set(tenantId, key, value, ttlMs) {
      await namespaceFor(tenantId).write(key, value, { ttlMs })
    },

    /**
     * The fail-closed write, and the ONLY place in this package that enters `writeShared`.
     *
     * THE THREE TIERS MAP ONE TO ONE AND THAT IS NOT AN ACCIDENT. CTR-10 chose three members for the
     * reason this seam needs three, so the mapping is a rename across a package boundary rather than
     * a translation that could lose a case. It is written as a total `Record` over the kernel's
     * closed array rather than as a `switch`: a fourth tier in sol fails to compile HERE, which is
     * the only place in this package that would have to decide about it, where a `switch` with a
     * default would have inherited whichever arm the default happened to be.
     *
     * The `reason` is carried across unchanged. It is the shared store's own sentence, and by the
     * time a caller refuses a GDPR purge over it, that sentence is the whole of what an operator has
     * to go on.
     */
    async setShared(tenantId, key, value, ttlMs): Promise<AiSharedWrite> {
      try {
        const landed = await namespaceFor(tenantId).writeShared(key, value, { ttlMs })
        const mapped: Record<typeof landed.tier, () => AiSharedWrite> = {
          'shared': () => ({ tier: 'shared' }),
          'local-only': () => ({
            tier: 'local-only',
            reason: landed.tier === 'local-only' ? landed.reason : '',
          }),
          'unknown': () => ({
            tier: 'unknown',
            reason: landed.tier === 'unknown' ? landed.reason : '',
          }),
        }
        return mapped[landed.tier]()
      } catch (error) {
        // CTR-10's contract says this promise does not reject, and a caller resting a compliance
        // refusal on it does not get to assume that: an adapter one layer down that threw would
        // otherwise escape `bumpEpoch` as a raw `Error`, which is the shape `#writeEntry`'s own
        // docblock refuses to rest a promise on and the exact reason the AI codes exist.
        return { tier: 'unknown', reason: reasonOf(error) }
      }
    },
  }
}

/** A failure's own sentence, for the `reason` the two failing tiers carry. */
function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
