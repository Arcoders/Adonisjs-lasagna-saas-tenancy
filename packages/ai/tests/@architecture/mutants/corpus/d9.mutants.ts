import type { Mutant } from '../closed_patterns.js'

/**
 * D9, the idempotency seam. One pattern has a mutant today, `D9-I1`, and only HALF of it does.
 *
 * ## THE PATTERN IS TWO LOCATIONS AND THIS IS ONE OF THEM, which the row says so nobody reads the
 * ## count as the invariant landing
 *
 * D9-I1 files `:1096`, the purge's epoch read-back, and `:514`, the store seam whose `set` returns
 * `void` over a cache that swallows L2 failures. B3 repaired the first and left the second alone on
 * purpose: the read half needed a mode in sol, which is what B3 landed, and the write half needs
 * `setShared`, which needs a caller that consumes a write tier and is D9's own work. So this file
 * moves `patternsWithMutant` by one while D9-I1 keeps an open, filed defect, and the debt ledger's
 * count means "this pattern has at least one mutant" rather than "this pattern is covered". The
 * corpus has no way to say "half a pattern" and inventing one would be a vocabulary nobody asked
 * for; the row saying it is the mechanism available.
 *
 * ## WHY THE PLANT IS THE OLD LINE RATHER THAN A WEAKENING OF THE NEW ONE
 *
 * The defect was not a wrong comparison or a missing guard. It was that the question was asked of
 * the wrong tier: `bumpEpoch` confirmed its own rotation with a `local-first` read, which is
 * answered by the L1 entry the `set` on the line above had just written, so the confirmation was
 * true for every store in every state including a dead one. Restoring that is therefore the whole
 * defect and nothing less, and it is expressible as text because the old shape still compiles: the
 * local read answers `string | undefined | null`, and wrapping it in `{tier: 'shared', value}` is
 * exactly the lie the repair removed, which is that a value this process holds says anything about
 * what the other processes can see.
 *
 * ## WHAT CATCHES IT IS A SPEC AND NOT A SCAN, and that is declared rather than papered over
 *
 * `caughtBy` is `none`, which here means no exported auditor under `scripts/` reads this line. The
 * first case of `security_idempotency_epoch_readback.spec.ts` goes red with this planted, watched on
 * 2026-11-20, and that case exists because the three cases that stood there before it were green
 * over the shipped defect: all three drove the gate with a store whose `get` does not reflect its
 * own `set`, a state the real wiring cannot be in. A rule that held "a fail-closed confirmation is a
 * shared-tier read" would belong to CTR-09 in sol rather than to this package, since the mode and
 * the stack that serves it are the kernel's.
 */
export const D9_MUTANTS = {
  'D9-I1': [
    {
      id: 'mut.ai_d9_i1_the_purge_confirms_from_its_own_memory',
      pattern: 'D9-I1',
      location: 'packages/ai/src/gateway/idempotency.ts',
      anchor: '    const confirmed = await this.#store.getShared(tenantId, EPOCH_KEY)',
      replacement:
        '    const local = await this.#store.get(tenantId, EPOCH_KEY)\n' +
        "    const confirmed: AiSharedRead = { tier: 'shared', value: local ?? null }",
      caughtBy: {
        kind: 'none',
        ticket:
          'the witness and not a scan: the first case of `security_idempotency_epoch_readback.spec.ts` goes red with this planted, watched on 2026-11-20, and no exported auditor under `scripts/` reads this line. A rule holding that a fail-closed confirmation must be a shared-tier read is CTR-09 work in sol, where the mode and the stack that serves it live, rather than this package',
      },
      severity: 'high',
      reviewed: '2026-11-20',
      closedBy: '11d01cd',
      why:
        'THE PURGE GATE CERTIFYING ITSELF, which is round 1 location 61 and the reason B3 exists. ' +
        '`bumpEpoch` rotates a tenant idempotency epoch so every cached AI answer becomes ' +
        'unreachable, and it confirmed the rotation by reading the epoch back. Both halves ran ' +
        'against this process own memory: measured on `bentocache@1.6.1`, a remote fault is ' +
        'swallowed into a fallback exactly when the stack has a local layer, so with Redis down the ' +
        '`set` RESOLVED having landed in one process, and the read-back asked for `local-first` and ' +
        'was answered by that entry. So a compliance erasure reported success while every other pod ' +
        'went on serving pre-purge answers under the old epoch. The plant is the old line restored, ' +
        'because the defect was the tier the question was asked of and not the shape of the check.',
    },
    {
      id: 'mut.ai_d9_i1_the_fail_closed_write_has_no_detector',
      pattern: 'D9-I1',
      location: 'packages/ai/src/gateway/idempotency.ts',
      anchor:
        "      'fail-closed': async (store, tenantId, key, payload, ttlMs) => {\n" +
        '        const landed = await store.setShared(tenantId, key, payload, ttlMs)',
      replacement:
        "      'fail-closed': async (store, tenantId, key, payload, ttlMs) => {\n" +
        '        await store.set(tenantId, key, payload, ttlMs)\n' +
        "        const landed: AiSharedWrite = { tier: 'shared' }",
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-idempotency-one-namespace.mjs',
        auditor: 'checkSharedTierCallers',
      },
      severity: 'high',
      reviewed: '2026-11-20',
      closedBy: '1083b0e',
      why:
        'THE OTHER HALF OF THE PATTERN, and the one the floor exception existed for. `:514` is the ' +
        'store seam whose `set` resolves `void` over a cache measured to swallow a dead shared ' +
        'layer when it has a local one to fall back on, so a fail-closed write had no failure ' +
        'detector at all: a `saveDurable` that told a client to come back may have kept the answer ' +
        'in one pod memory. This plant is that shape wearing the new type, which is the only way ' +
        'to express it now that the arms are selected out of a `Record`: the fail-closed arm writes ' +
        'through the void-returning `set` and then names the verdict itself. WHAT CATCHES IT IS THE ' +
        'DIRECTION OF THE RULE THAT FORBIDS NOTHING, which is worth more than the plant: ' +
        '`check-ai-idempotency-one-namespace` holds its census of shared-tier callers in BOTH ' +
        'directions, so an admitted member that STOPS calling is red. A rule that only forbade ' +
        'extra callers would have gone green here, because the plant removes a call rather than ' +
        'adding one, and that is exactly how a census outlives its subject.',
    },
  ],
} as const satisfies Readonly<Record<string, readonly [Mutant, ...Mutant[]]>>
