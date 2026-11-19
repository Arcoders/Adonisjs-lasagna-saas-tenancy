import { test } from '@japa/runner'
import { tenantIntent, userIntent } from '../../../helpers/purge_intents.js'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'
import AiComplianceService, {
  type AiComplianceDeps,
} from '../../../../src/compliance/ai_compliance_service.js'
import {
  leaseAlwaysAcquires,
  leaseAlwaysHeld,
  leaseUnavailable,
} from '../../../helpers/purge_lease_doubles.js'
import { principalMacSelectors } from '../../../../src/audit/audit_seam.js'
import {
  snapshotAiGuardCounters,
  __resetAiGuardCounters,
  __resetAiGuardRateLimit,
  __setAiGuardDispatcherForTests,
} from '../../../../src/guards/ai_guard_audit.js'

/**
 * The compliance orchestrator: the way three stores identify the same person
 * differently (memory keys the raw principal, embeddings its SHA-256 actor,
 * companion sessions either of two forms), the bumpEpoch GATE (a failed rotation
 * aborts the deletes), the honest per-step summary on a partial failure, the
 * concurrent-purge lock, and the non-throwing auto-purge that emits
 * `guard.ai_auto_purge_failed`.
 */

const tenant = { id: 'tenant-c' } as unknown as TenantModelContract

class FakeMemory {
  purgeTenantCalls: string[] = []
  purgeUserCalls: Array<{ tenantId: string; principal: string }> = []
  throwOnTenant = false
  async purgeTenant(tenantId: string): Promise<number> {
    this.purgeTenantCalls.push(tenantId)
    if (this.throwOnTenant) throw new Error('memory store down')
    return 3
  }
  async purgeUser(tenantId: string, principal: string): Promise<number> {
    this.purgeUserCalls.push({ tenantId, principal })
    return 2
  }
}

class FakeVector {
  purgeTenantCalls = 0
  // A LIST OF LISTS now, because the erasure is asked with every live derivation's digest and
  // "which digests did it ask for" is the fact A7's fix order turns on. Flattening it would make
  // a call that asked for one digest indistinguishable from one that asked for all of them.
  deleteByActorArgs: Array<readonly string[]> = []
  deleteBySourceArgs: string[] = []
  async purgeTenant(): Promise<number> {
    this.purgeTenantCalls += 1
    return 5
  }
  async deleteByActor(_t: TenantModelContract, actorHashes: readonly string[]): Promise<number> {
    this.deleteByActorArgs.push(actorHashes)
    return 4
  }
  async deleteBySource(_t: TenantModelContract, source: string): Promise<number> {
    this.deleteBySourceArgs.push(source)
    return 1
  }
}

class FakeCompanion {
  purgeTenantCalls: string[] = []
  purgeUserCalls: Array<{ tenantId: string; principal: string }> = []
  throwOnTenant = false
  async purgeTenant(tenantId: string): Promise<number> {
    this.purgeTenantCalls.push(tenantId)
    if (this.throwOnTenant) throw new Error('companion store down')
    return 7
  }
  async purgeUser(tenantId: string, principal: string): Promise<number> {
    this.purgeUserCalls.push({ tenantId, principal })
    return 6
  }
}

class FakeIdempotency {
  bumpCalls: string[] = []
  fail = false
  async bumpEpoch(tenantId: string): Promise<void> {
    this.bumpCalls.push(tenantId)
    if (this.fail) throw new Error('epoch store down')
  }
}

function build(over: Partial<AiComplianceDeps> = {}) {
  const memory = new FakeMemory()
  const vectorStore = new FakeVector()
  const companion = new FakeCompanion()
  const idempotency = new FakeIdempotency()
  // The two backoffice stores. Counting fakes rather than no-ops, so a spec can
  // assert the purge actually reached them: `backoffice` survives the tenant
  // schema drop, so a step nobody runs leaves the rows behind forever.
  const feedback = {
    calls: [] as string[],
    async purgeTenant(id: string) {
      feedback.calls.push(id)
      return 1
    },
  }
  const actionLedger = {
    calls: [] as string[],
    // T7: the per-USER calls are recorded separately, because "the tenant purge reached
    // it" and "the per-user purge reached it" are the two facts a spec has to be able to
    // tell apart. Folding them into one list is how a per-user gap hides behind a
    // per-tenant pass.
    userCalls: [] as { tenantId: string; principalHashes: readonly string[] }[],
    async purgeTenant(id: string) {
      actionLedger.calls.push(id)
      return 1
    },
    async purgeUser(tenantId: string, principalHashes: readonly string[]) {
      actionLedger.userCalls.push({ tenantId, principalHashes })
      return 1
    },
  }
  const metrics: Array<{ name: string; value: number }> = []
  const audits: Array<Record<string, unknown>> = []
  const lockStore = new Set<string>()
  const deps: AiComplianceDeps = {
    memory: memory as never,
    vectorStore: vectorStore as never,
    idempotency: idempotency as never,
    companion,
    feedback,
    actionLedger,
    runScoped: (_t, fn) => fn(),
    embeddingsEnabled: true,
    getRedis: async () => ({
      async set(key: string, _v: string, ..._args: unknown[]) {
        if (lockStore.has(key)) return null
        lockStore.add(key)
        return 'OK'
      },
      async eval(_script: string, _numkeys: number, ...args: Array<string | number>) {
        lockStore.delete(String(args[0]))
        return 1
      },
      async del(key: string) {
        lockStore.delete(key)
      },
    }),
    // The lease is a SEAM here, not this Redis fake. That fake ignores `PX` and deletes
    // unconditionally from a `Set`, so it is structurally incapable of exhibiting either
    // defect G7 repairs, which is exactly why the lock spec it used to back was green over
    // both. The lease's own behaviour is tested against a virtual clock in
    // `security_purge_lease_is_owner_scoped.spec.ts`; what these specs vary is what the
    // seam ANSWERS.
    purgeLease: leaseAlwaysAcquires(),
    auditLog: async (o) => {
      audits.push(o)
    },
    metric: (_t, name, value) => metrics.push({ name, value }),
    ...over,
  }
  return {
    svc: new AiComplianceService(deps),
    memory,
    vectorStore,
    companion,
    feedback,
    actionLedger,
    idempotency,
    metrics,
    audits,
    lockStore,
  }
}

test.group('behavior: AiComplianceService', (group) => {
  group.each.setup(() => {
    __resetAiGuardCounters()
    __resetAiGuardRateLimit()
    __setAiGuardDispatcherForTests(async () => {})
  })
  group.each.teardown(() => {
    __setAiGuardDispatcherForTests(undefined)
    __resetAiGuardCounters()
    __resetAiGuardRateLimit()
  })

  test('purgeUser feeds the RAW principal to memory and its SHA-256 to embeddings', async ({
    assert,
  }) => {
    const { svc, memory, vectorStore } = build()
    const summary = await svc.purge(tenant, userIntent('user-123'))
    assert.isTrue(summary.ok)
    assert.deepEqual(memory.purgeUserCalls, [{ tenantId: 'tenant-c', principal: 'user-123' }])
    assert.deepEqual(vectorStore.deleteByActorArgs, [principalMacSelectors('tenant-c', 'user-123')])
    assert.notInclude(vectorStore.deleteByActorArgs[0]!, 'user-123') // never the raw value
  })

  test('purgeUser hands the companion seam the raw principal, because it derives two forms', async ({
    assert,
  }) => {
    // The companion record carries a keyed MAC of the principal AND its plain hash,
    // and matches on either, so this seam is the one place that needs the raw value
    // to derive from. Handing it the hash instead would silently halve the match.
    const { svc, companion } = build()
    await svc.purge(tenant, userIntent('user-123'))
    assert.deepEqual(companion.purgeUserCalls, [{ tenantId: 'tenant-c', principal: 'user-123' }])
  })

  test('a companion step is emitted even when the principal has no embeddings to erase', async ({
    assert,
  }) => {
    // The embeddings branch returns early on a null actor hash. A companion step
    // written below that line would stop being emitted the day that branch is
    // reachable, and nobody would see it go: the summary would simply be shorter.
    const { svc, companion, actionLedger } = build({ embeddingsEnabled: false })
    const summary = await svc.purge(tenant, userIntent('user-123'))
    assert.lengthOf(companion.purgeUserCalls, 1)

    // REWRITTEN WITH T7, and the comment it replaces had ENCODED THE GAP AS THE
    // CONTRACT. It read: "No `feedback` and no `action_ledger`, and that is correct
    // rather than a gap: neither table has a principal column, so per-user erasure has
    // nothing to target in them. Neither carries a personal identifier either, which is
    // the same fact from the other side." Both halves were false of the ledger. It
    // always stored the handler's own output in `result`, unredacted, so it always
    // carried personal data; what it lacked was a column to match a person BY, which is
    // a missing mechanism and not an absence of subject. The replay hand-back supplied
    // the reader, T7 supplied the column, and the per-user erasure reaches it now.
    //
    // `feedback` is still absent and that one IS correct: the correction store is keyed
    // by the extraction, not by a person.
    assert.deepEqual(
      summary.steps.map((s) => s.step),
      ['epoch', 'memory', 'companion', 'action_ledger', 'embeddings']
    )
    // And it reached the ledger with the HASH, which is the selector the column stores.
    // Asserted on the value and not merely on the call, because handing it the raw
    // principal would match nothing and report `ok`, which is the failure this whole
    // change exists to remove.
    assert.lengthOf(actionLedger.userCalls, 1)
    assert.equal(actionLedger.userCalls[0]?.tenantId, tenant.id)
    assert.deepEqual(
      actionLedger.userCalls[0]?.principalHashes,
      principalMacSelectors(tenant.id, 'user-123')
    )
    assert.deepEqual(actionLedger.calls, [])
  })

  test('purgeTenant runs every store in order, backoffice included, with an ok summary', async ({
    assert,
  }) => {
    const { svc, idempotency, memory, companion, feedback, actionLedger, vectorStore } = build()
    const summary = await svc.purge(tenant, tenantIntent())
    assert.isTrue(summary.ok)
    assert.deepEqual(idempotency.bumpCalls, ['tenant-c'])
    assert.deepEqual(memory.purgeTenantCalls, ['tenant-c'])
    assert.deepEqual(companion.purgeTenantCalls, ['tenant-c'])
    // The two backoffice stores. `backoffice` survives the tenant schema drop, so a
    // step nobody runs leaves those rows behind for good; the action ledger shipped
    // exactly that way, with a purgeTenant nobody called.
    assert.deepEqual(feedback.calls, ['tenant-c'])
    assert.deepEqual(actionLedger.calls, ['tenant-c'])
    assert.equal(vectorStore.purgeTenantCalls, 1)
    assert.deepEqual(
      summary.steps.map((s) => [s.step, s.status, s.count]),
      [
        ['epoch', 'ok', undefined],
        ['memory', 'ok', 3],
        ['companion', 'ok', 7],
        ['feedback', 'ok', 1],
        ['action_ledger', 'ok', 1],
        ['embeddings', 'ok', 5],
      ]
    )
  })

  test('both Redis families report their keys on one counter', async ({ assert }) => {
    // Memory removed 3 and companion 7, and an operator asking what this erasure
    // actually took out of Redis should read 10 from one series rather than having
    // to know there are two.
    const { svc, metrics } = build()
    await svc.purge(tenant, tenantIntent())
    const keys = metrics.filter((m) => m.name === 'ai_purge_keys_deleted')
    assert.deepEqual(keys, [{ name: 'ai_purge_keys_deleted', value: 10 }])
  })

  // REWRITTEN with D7-I5. Its previous title was "a failed bumpEpoch GATES the deletes
  // (nothing else attempted)", and it asserted `steps` deep-equals `[['epoch','failed']]`,
  // which encoded the defect as the contract: the two `backoffice` deletes sat behind the
  // epoch gate for no reason other than the line they were written on, so one Redis blip
  // abandoned them in a SHARED schema that no tenant-schema drop reclaims. The epoch
  // precondition is now per store and declared, and it protects exactly the stores whose
  // content a cached answer can quote.
  test('a failed bumpEpoch skips only the stores that declare it, and every non-attempt is recorded', async ({
    assert,
  }) => {
    const { svc, idempotency, memory, companion, vectorStore, feedback, actionLedger } = build()
    idempotency.fail = true
    const summary = await svc.purge(tenant, tenantIntent())
    assert.isFalse(summary.ok)

    // The three whose content a cached answer can quote are not attempted.
    assert.deepEqual(memory.purgeTenantCalls, [])
    assert.deepEqual(companion.purgeTenantCalls, [])
    assert.equal(vectorStore.purgeTenantCalls, 0)

    // The two backoffice stores ARE, which is the whole finding: they outlive the
    // tenant schema, and a Redis failure is unrelated to reaching them.
    assert.deepEqual(feedback.calls, ['tenant-c'])
    assert.deepEqual(actionLedger.calls, ['tenant-c'])

    // Every plan member emits exactly one step: an absence is unreachable, so the
    // operator is told which stores were skipped and why rather than being shown a
    // one-line summary that looks like a clean abort.
    assert.deepEqual(
      summary.steps.map((s) => [s.step, s.status, s.code]),
      [
        ['epoch', 'failed', 'error'],
        ['memory', 'skipped', 'precondition_failed'],
        ['companion', 'skipped', 'precondition_failed'],
        ['feedback', 'ok', undefined],
        ['action_ledger', 'ok', undefined],
        ['embeddings', 'skipped', 'precondition_failed'],
      ]
    )
  })

  test('a memory failure does not stop the stores after it (best-effort-continue, honest summary)', async ({
    assert,
  }) => {
    const { svc, memory, companion, vectorStore } = build()
    memory.throwOnTenant = true
    const summary = await svc.purge(tenant, tenantIntent())
    assert.isFalse(summary.ok)
    assert.deepEqual(companion.purgeTenantCalls, ['tenant-c']) // companion still purged
    assert.equal(vectorStore.purgeTenantCalls, 1) // embeddings still purged
    assert.deepEqual(
      summary.steps.map((s) => [s.step, s.status]),
      [
        ['epoch', 'ok'],
        ['memory', 'failed'],
        ['companion', 'ok'],
        ['feedback', 'ok'],
        ['action_ledger', 'ok'],
        ['embeddings', 'ok'],
      ]
    )
  })

  test('a companion failure does not stop embeddings either, and it flips the summary', async ({
    assert,
  }) => {
    // The mirror of the memory case. Without it, a companion step that threw could
    // abort the sweep of the store after it and the suite would stay green, because
    // nothing else asserts on what still runs when this one fails.
    const { svc, companion, vectorStore } = build()
    companion.throwOnTenant = true
    const summary = await svc.purge(tenant, tenantIntent())
    assert.isFalse(summary.ok)
    assert.equal(vectorStore.purgeTenantCalls, 1)
    assert.deepEqual(
      summary.steps.map((s) => [s.step, s.status]),
      [
        ['epoch', 'ok'],
        ['memory', 'ok'],
        ['companion', 'failed'],
        ['feedback', 'ok'],
        ['action_ledger', 'ok'],
        ['embeddings', 'ok'],
      ]
    )
  })

  test('embeddings are skipped when not configured', async ({ assert }) => {
    const { svc, vectorStore } = build({ embeddingsEnabled: false })
    const summary = await svc.purge(tenant, tenantIntent())
    assert.equal(vectorStore.purgeTenantCalls, 0)
    assert.deepEqual(
      summary.steps.find((s) => s.step === 'embeddings'),
      {
        step: 'embeddings',
        status: 'skipped',
        code: 'embeddings_not_configured',
      }
    )
  })

  test('a concurrent purge ERASES anyway and records itself once', async ({ assert }) => {
    // THIS TEST WENT RED AS PART OF G7 AND IS REWRITTEN IN PLACE, which the PR description
    // announces. It used to assert `summary.steps[0].code === 'purge_in_progress'`, which
    // encoded the deleted branch as the contract: the service returned a single fabricated
    // step and purged NOTHING. On the operator path that is a confusing no-op; on the
    // lifecycle path it is permanent, because the tenant schema is already dropped by then
    // and the backoffice rows outlive the tenant for ever.
    //
    // The contract now is the opposite one. A run that finds the lease held still erases
    // every store, and the only thing it skips is writing a SECOND audit row.
    const { svc, companion, vectorStore, audits } = build({ purgeLease: leaseAlwaysHeld() })
    const summary = await svc.purge(tenant, tenantIntent())
    assert.isTrue(summary.ok, 'a held lease must not fail the erasure')
    assert.equal(summary.emission, 'deduped')
    assert.deepEqual(companion.purgeTenantCalls, ['tenant-c'])
    assert.equal(vectorStore.purgeTenantCalls, 1)
    assert.isEmpty(audits, 'the other run records it; this one must not write a second row')
    assert.notInclude(
      summary.steps.map((step) => step.code),
      'purge_in_progress'
    )
  })

  test('an unreachable lease records the erasure rather than assuming a duplicate', async ({
    assert,
  }) => {
    // `unavailable` is not `held`. Nobody can say whether another run is recording this
    // erasure, and an unrecorded erasure is worse than a duplicated record, so it records.
    const { svc, audits } = build({ purgeLease: leaseUnavailable() })
    const summary = await svc.purge(tenant, tenantIntent())
    assert.isTrue(summary.ok)
    assert.equal(summary.emission, 'recorded')
    assert.lengthOf(audits, 1)
  })

  test('a best-effort kernel-audit failure never flips the purge', async ({ assert }) => {
    const { svc } = build({
      auditLog: async () => {
        throw new Error('audit db down')
      },
    })
    const summary = await svc.purge(tenant, tenantIntent())
    assert.isTrue(summary.ok) // the data ops succeeded; the audit is best-effort
  })

  test('autoPurge is non-throwing and emits guard.ai_auto_purge_failed on failure', async ({
    assert,
  }) => {
    const { svc, idempotency, vectorStore } = build()
    idempotency.fail = true
    await svc.autoPurge(tenant, 'tenant_deleted') // must not throw
    assert.equal(vectorStore.purgeTenantCalls, 0) // lifecycle path never touches embeddings
    assert.include(
      snapshotAiGuardCounters().rejected.map((r) => r.id),
      'guard.ai_auto_purge_failed'
    )
  })

  test('autoPurge clears every Redis-resident store and nothing else, with no guard', async ({
    assert,
  }) => {
    // Dropping the tenant schema takes the embeddings with it, so the lifecycle path
    // deliberately never calls the vector store. Redis is NOT dropped with the
    // schema, which is why both of the stores living there have to be cleared here
    // or they outlive the tenant.
    const { svc, memory, companion, vectorStore } = build()
    await svc.autoPurge(tenant, 'tenant_anonymized')
    assert.deepEqual(memory.purgeTenantCalls, ['tenant-c'])
    assert.deepEqual(companion.purgeTenantCalls, ['tenant-c'])
    assert.equal(vectorStore.purgeTenantCalls, 0)
    assert.isEmpty(snapshotAiGuardCounters().rejected)
  })
})
