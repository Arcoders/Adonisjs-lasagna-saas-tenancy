import { test } from '@japa/runner'
import { holdScope } from '../../../../src/async/idempotency.js'
import { claimsSharedTier, noSharedWrite } from '../../../helpers/idempotency_doubles.js'
import AiIdempotencyService, {
  deriveAiIdempotencyMacKey,
  deriveAiOperationMacKey,
  operationMac,
  remainingLifetimeMs,
  type AiIdempotencyScope,
  type AiIdempotencyStore,
  type AiOperationDescriptor,
  type CachedJsonResponse,
} from '../../../../src/async/idempotency.js'
import AIException from '../../../../src/runtime/ai_exception.js'
import {
  AI_MAX_RESIDUAL_TTL_MS,
  AI_RESILIENCE_OP_IDEMPOTENCY_SAVE,
} from '../../../../src/config/constants.js'
import type { RunResilient } from '../../../../src/runtime/resilience_seam.js'
import type { FailurePolicy } from '@adonisjs-lasagna/sol/observability'

/**
 * `saveDurable` is the write behind the human-review hold, and the only write in the
 * package that is allowed to fail the request. Everything it promises is a refusal,
 * so nothing about it can be checked by observing a success.
 *
 * It shipped with no spec at all, and that is how three of its four branches came to
 * be unreachable: the epoch check and the write's `fallback` both raised an
 * `AIException` from inside a `fail-closed` run, which the resilience seam never
 * calls (it calls `fallback` on fail-OPEN and throws otherwise, which its own
 * docblock says). The documented 503 could only ever come from the byte cap, which
 * is the one cause it describes wrongly.
 *
 * So these cases assert the CODE, not just that something was thrown. A raw store
 * error escaping as itself and an `AIException` both fail a `rejects` assertion the
 * same way, and only one of them reaches the client as the satellite's own error
 * body and the audit row's reason.
 */

interface FakeEntry {
  value: string
  ttlMs: number
}

const EPOCH_KEY = 'ai:idem:epoch'

/**
 * A store whose reads fail PER KEY, which is the part every double in this package
 * was missing.
 *
 * `setFailGet(true)` everywhere else means "every get throws", and a read reaches the
 * epoch before it reaches the entry. So `#currentEpoch` always threw first and the
 * entry read's own policy was exercised by nothing: the three cases below that claim
 * to guard the durable read never got past the first line of it, and switching that
 * second read to `fail-open` left the whole suite green. A double that fails wholesale
 * cannot express the interleaving that matters — here, a store healthy enough to
 * answer where the entry lives and not healthy enough to hand it over, which is what a
 * partial outage or a single hot key looks like.
 */
function fakeStore() {
  const data = new Map<string, FakeEntry>()
  let failGet: (key: string) => boolean = () => false
  let failSet = false
  let epochValue: string | undefined
  const store: AiIdempotencyStore = {
    async get(tenantId, key) {
      if (failGet(key)) throw new Error('redis down')
      if (key === EPOCH_KEY && epochValue !== undefined) return epochValue
      return data.get(`${tenantId}|${key}`)?.value
    },
    // THE SHARED TIER HAS TO BE MODELLED HERE NOW, and the reason is D9-I1 rather than this file:
    // the durable path is fail-closed, so its epoch read goes through `getShared` and its write
    // through `setShared`. A double answering the helper's `unreachable`/`unknown` defaults refuses
    // every hold, which is correct for a store with no shared tier and useless for a file whose
    // whole subject is a hold that succeeds. This map is this spec's fleet, so it answers for both.
    async getShared(tenantId, key) {
      if (failGet(key)) return { tier: 'unreachable', reason: 'redis down' }
      if (key === EPOCH_KEY && epochValue !== undefined)
        return { tier: 'shared', value: epochValue }
      return { tier: 'shared', value: data.get(`${tenantId}|${key}`)?.value ?? null }
    },
    async set(tenantId, key, value, ttlMs) {
      if (failSet) throw new Error('redis down')
      data.set(`${tenantId}|${key}`, { value, ttlMs })
    },
    // `failSet` answers `unknown` rather than throwing, mirroring the real adapter, which catches
    // the kernel's rejection and reports a tier. `unknown` and not `local-only` because a store that
    // could not write has kept the value nowhere, and the hatch must never admit this one.
    async hasSharedTier() {
      return true
    },
    async setShared(tenantId, key, value, ttlMs) {
      if (failSet) return { tier: 'unknown', reason: 'redis down' }
      data.set(`${tenantId}|${key}`, { value, ttlMs })
      return { tier: 'shared' }
    },
  }
  return {
    store,
    data,
    setFailGet: (v: boolean) => (failGet = () => v),
    /** Fail the ENTRY read only, leaving the epoch answerable. */
    setFailEntryGet: (v: boolean) => (failGet = (key) => v && key !== EPOCH_KEY),
    setFailSet: (v: boolean) => (failSet = v),
    setEpochValue: (v: string | undefined) => (epochValue = v),
  }
}

function makeService(
  store: AiIdempotencyStore,
  overrides: {
    maxBytes?: number
    resiliencePolicy?: FailurePolicy
    runResilient?: RunResilient
  } = {}
) {
  return new AiIdempotencyService({
    store,
    macKey: deriveAiIdempotencyMacKey('app-key-under-test'),
    ttlMs: 60_000,
    ...(overrides.maxBytes !== undefined ? { maxBytes: overrides.maxBytes } : {}),
    ...(overrides.resiliencePolicy !== undefined
      ? { resiliencePolicy: overrides.resiliencePolicy }
      : {}),
    ...(overrides.runResilient !== undefined ? { runResilient: overrides.runResilient } : {}),
  })
}

const HOLD: AiIdempotencyScope = holdScope({
  tenantId: 'tenant-a',
  principal: 'user-1',
  effectKey: 'effect-key-1',
})

const operation: AiOperationDescriptor = {
  op: 'extract',
  model: 'test-model',
  maxTokens: 256,
  messages: [{ role: 'user', content: 'hola' }],
  retrieve: undefined,
  schema: undefined,
  images: [],
  task: undefined,
}

const OP_MAC = operationMac(
  deriveAiOperationMacKey(deriveAiIdempotencyMacKey('app-key-under-test')),
  operation
)

function held(body: string): CachedJsonResponse {
  return {
    v: 5,
    kind: 'json',
    op: OP_MAC,
    status: 200,
    body,
    result: { tokensSettled: 11, fragments: 0 },
  }
}

/** The code an AIException carries, or a description of whatever else was thrown. */
async function codeOf(run: () => Promise<unknown>): Promise<string> {
  try {
    await run()
  } catch (error) {
    if (error instanceof AIException) return error.aiCode
    return `NOT AN AIException: ${String(error)}`
  }
  return 'DID NOT THROW'
}

test.group('behavior: the durable hold write fails loudly and says which way', () => {
  test('a store that rejects the write raises the store code, not the raw error', async ({
    assert,
  }) => {
    const fake = fakeStore()
    const service = makeService(fake.store)
    fake.setFailSet(true)

    assert.equal(
      await codeOf(() => service.saveDurable(HOLD, held('{"total":42}'), { ttlMs: 360_000 })),
      'idempotency_store_unavailable'
    )
  })

  test('a store that cannot answer the epoch read raises the store code', async ({ assert }) => {
    const fake = fakeStore()
    const service = makeService(fake.store)
    fake.setFailGet(true)

    assert.equal(
      await codeOf(() => service.saveDurable(HOLD, held('{"total":42}'), { ttlMs: 360_000 })),
      'idempotency_store_unavailable'
    )
  })

  test('an epoch that is not a string raises the store code rather than guessing one', async ({
    assert,
  }) => {
    const fake = fakeStore()
    const service = makeService(fake.store)
    // The store contract says string | undefined. A store that breaks it must not be
    // answered with a guessed epoch: after a purge, guessing serves pre-purge bytes.
    fake.setEpochValue(7 as unknown as string)

    assert.equal(
      await codeOf(() => service.saveDurable(HOLD, held('{"total":42}'), { ttlMs: 360_000 })),
      'idempotency_store_unavailable'
    )
  })

  test('an answer over the byte cap is fatal and NOT the store code', async ({ assert }) => {
    const fake = fakeStore()
    const service = makeService(fake.store, { maxBytes: 200 })

    const code = await codeOf(() =>
      service.saveDurable(HOLD, held('x'.repeat(500)), { ttlMs: 360_000 })
    )
    assert.equal(code, 'held_answer_too_large')

    // The split is the whole point: retrying an oversized answer re-runs the
    // extraction at full price and fails identically, forever.
    const exception = new AIException('held_answer_too_large', 'test')
    assert.isFalse(exception.isRetryable())
    assert.equal(exception.httpStatus, 500)
  })

  test('the store outage code stays retryable, which is what separates it', async ({ assert }) => {
    const exception = new AIException('idempotency_store_unavailable', 'test')
    assert.isTrue(exception.isRetryable())
    assert.equal(exception.httpStatus, 503)
  })

  test('a healthy store keeps the entry at the lifetime the caller asked for', async ({
    assert,
  }) => {
    const fake = fakeStore()
    const service = makeService(fake.store)

    await service.saveDurable(HOLD, held('{"total":42}'), { ttlMs: 360_000 })

    // Reading the ttl the STORE received, not the one the constant holds: the hold's
    // lifetime is only real if it survives the call. Nothing else in the suite
    // observes it, because the controller's own store double drops the argument.
    const entries = [...fake.data.values()]
    assert.lengthOf(entries, 1)
    assert.equal(entries[0]!.ttlMs, 360_000)
  })

  test('a lifetime past the published retention bound is refused, not clamped', async ({
    assert,
  }) => {
    // The bound is what a DPO is told: bytes a purge makes unreachable are only reaped
    // by their TTL, so the longest TTL the package writes IS the retention window.
    // Refusing rather than clamping is deliberate — a hold silently shortened to fit
    // is the original defect (the answer reaped while the person was still reading)
    // reintroduced by the guard meant to prevent a different one.
    const fake = fakeStore()
    const service = makeService(fake.store)

    await assert.rejects(
      () => service.saveDurable(HOLD, held('{"total":42}'), { ttlMs: AI_MAX_RESIDUAL_TTL_MS + 1 }),
      /AI_MAX_RESIDUAL_TTL_MS/
    )
    assert.equal(fake.data.size, 0, 'and nothing is written')

    // ANTI-INERT: the bound itself is allowed, so this is a ceiling and not an
    // off-by-one that forbids the only lifetime the package actually uses.
    await service.saveDurable(HOLD, held('{"total":42}'), { ttlMs: AI_MAX_RESIDUAL_TTL_MS })
    assert.equal(fake.data.size, 1)
  })

  test('the durable READ refuses on an outage instead of reporting "not there"', async ({
    assert,
  }) => {
    // The mirror of the write, and the half that was missing: a hold read on the replay
    // cache's fail-open policy degrades to null, which the caller cannot tell from an
    // expired entry and answers with a FATAL 403. Nothing is allowed to hand a durable
    // caller "there is nothing here" on doubt.
    const fake = fakeStore()
    const service = makeService(fake.store)
    await service.saveDurable(HOLD, held('{"total":42}'), { ttlMs: 360_000 })
    fake.setFailGet(true)

    assert.equal(
      await codeOf(() => service.lookupDurable(HOLD, OP_MAC, { op: 'extract', kind: 'json' })),
      'idempotency_store_unavailable'
    )
  })

  test('the durable read refuses an epoch that is not a string', async ({ assert }) => {
    // The branch a round-3 lens found reachable by no spec at all. `#currentEpoch` maps
    // a store that breaks its contract to null rather than guessing, and under
    // fail-closed returning null to the caller would be the one answer it must never be
    // given: after a purge, a guessed epoch serves pre-purge bytes.
    const fake = fakeStore()
    const service = makeService(fake.store)
    fake.setEpochValue(7 as unknown as string)

    assert.equal(
      await codeOf(() => service.lookupDurable(HOLD, OP_MAC, { op: 'extract', kind: 'json' })),
      'idempotency_store_unavailable'
    )
  })

  test('a healthy durable read still returns the entry, and a real miss is still null', async ({
    assert,
  }) => {
    // ANTI-INERT for both cases above: a read that threw on everything would satisfy
    // them and be useless, and a genuine absence has to stay distinguishable from an
    // outage, since only one of the two is worth retrying.
    const fake = fakeStore()
    const service = makeService(fake.store)

    assert.isNull(await service.lookupDurable(HOLD, OP_MAC, { op: 'extract', kind: 'json' }))

    await service.saveDurable(HOLD, held('{"total":42}'), { ttlMs: 360_000 })
    const found = await service.lookupDurable(HOLD, OP_MAC, { op: 'extract', kind: 'json' })
    assert.equal(found?.body, '{"total":42}')
  })

  test('the durable read refuses when the EPOCH answers and the entry read fails', async ({
    assert,
  }) => {
    // The case none of the three above could express. They fail every get, so
    // `#currentEpoch` throws on the first line and the entry read is never reached:
    // switching its policy to `fail-open` left all of them green while restoring the
    // defect they are named for. Here the store is healthy enough to say where the
    // entry lives and not healthy enough to hand it over — a partial outage, an
    // evicted key, a hot slot — and that is the read whose degraded value is the null
    // a durable caller must never be given.
    const fake = fakeStore()
    const service = makeService(fake.store)
    await service.saveDurable(HOLD, held('{"total":42}'), { ttlMs: 360_000 })
    fake.setFailEntryGet(true)

    assert.equal(
      await codeOf(() => service.lookupDurable(HOLD, OP_MAC, { op: 'extract', kind: 'json' })),
      'idempotency_store_unavailable'
    )
  })

  test('the same failure on the REPLAY read degrades to no replay, which is its contract', async ({
    assert,
  }) => {
    // The other half of the same interleaving, and the reason the policy is a
    // parameter rather than a constant. A replay cache that cannot read simply runs
    // the operation again; only the durable read has no second chance. If this one
    // ever starts throwing, a Redis blip takes down every request that carries an
    // Idempotency-Key.
    const fake = fakeStore()
    const service = makeService(fake.store)
    await service.saveDurable(HOLD, held('{"total":42}'), { ttlMs: 360_000 })
    fake.setFailEntryGet(true)

    assert.isNull(await service.lookup(HOLD, OP_MAC, { op: 'extract', kind: 'json' }))
  })

  test('a fail-closed host gets this package own code out of the replay read', async ({
    assert,
  }) => {
    // `resilience.idempotency.policy: 'fail-closed'` is a supported host choice, and
    // the refusal it asks for was arriving as the kernel's DependencyUnavailableException
    // instead of an AIException: not rendered by the gate chain as one of this
    // package's refusals, no AI audit row, and a 503 body carrying no code for the
    // client to branch on. The decision to refuse is the host's and stands; the shape
    // of it was wrong.
    const fake = fakeStore()
    const service = makeService(fake.store, { resiliencePolicy: 'fail-closed' })
    await service.saveDurable(HOLD, held('{"total":42}'), { ttlMs: 360_000 })
    fake.setFailEntryGet(true)

    assert.equal(
      await codeOf(() => service.lookup(HOLD, OP_MAC, { op: 'extract', kind: 'json' })),
      'idempotency_store_unavailable'
    )
  })

  test('the retention bound binds the BEST-EFFORT write too, not only the durable one', async ({
    assert,
  }) => {
    // The bound had a call site in each writer and a spec behind only one of them, so
    // deleting it from `save` left the suite green — and the architectural scan that
    // claims to cover this reads the last argument of each `#store.set(`, which is
    // still spelled `ttlMs` once the assertion around it is gone. Both writers share
    // one `#writeEntry` now, and this drives the bound through the path that had no
    // driver, so removing it fails here as well as next door.
    const fake = fakeStore()
    const service = makeService(fake.store)

    await assert.rejects(
      () =>
        service.save({ ...HOLD, domain: 'client' }, held('{"total":42}'), {
          ttlMs: AI_MAX_RESIDUAL_TTL_MS + 1,
        }),
      /AI_MAX_RESIDUAL_TTL_MS/
    )
    assert.equal(fake.data.size, 0, 'and nothing is written')

    // ANTI-INERT, and the property that makes the refusal safe to put on a
    // best-effort path: an ordinary save is nowhere near the bound and still lands.
    await service.save({ ...HOLD, domain: 'client' }, held('{"total":42}'))
    assert.equal(fake.data.size, 1)
  })

  test('a fail-open write that throws anyway is still swallowed', async ({ assert }) => {
    // `save` promises never to fail a stream that already succeeded, and that promise
    // should not rest on an injected resilience seam honouring its own contract. The
    // kernel service returns `fallback()` under fail-open; a host one that throws is a
    // contract violation, and it must not turn into a 500 on a request whose answer
    // was already produced and paid for.
    //
    // The seam has to throw for the WRITE only. Failing every operation would take the
    // epoch read down first and prove nothing about the write, which is the same trap
    // the wholesale-failing store double fell into.
    const fake = fakeStore()
    const service = makeService(fake.store, {
      runResilient: async (opts) => {
        if (opts.operation === AI_RESILIENCE_OP_IDEMPOTENCY_SAVE) throw new Error('seam broke')
        return opts.run()
      },
    })

    await service.save({ ...HOLD, domain: 'client' }, held('{"total":42}'))
    assert.equal(fake.data.size, 0, 'nothing stored, and nothing thrown')
  })

  test('each reader refuses in its own words, including through the epoch branch', async ({
    assert,
  }) => {
    // The one thing folding the two reads together ADDED was a per-caller sentence, and
    // nothing pinned it: every case asserts `aiCode`, so swapping the two strings was a
    // green mutation. They say opposite things to an operator reading a log. The durable
    // read is called with a confirmation in hand, so it says the confirmation is still
    // valid and the request can be retried; the replay check is called with nothing in
    // hand, and telling that caller a confirmation is valid describes a capability it
    // never had.
    //
    // Driven through the EPOCH branch on purpose. That branch hard-coded the durable
    // wording for both callers, and it is reachable by the replay check as soon as a
    // host sets `resilience.idempotency.policy: 'fail-closed'` — so the caller that
    // never holds a confirmation was the one being told it had one.
    // A store that answers the epoch read with something that is not an epoch at all.
    // Not a JSON string — `#currentEpoch` takes any string as the epoch, which is
    // right — but a non-string, which is the only thing that reaches this branch. It
    // is the branch both readers share, and it spoke for only one of them.
    const store: AiIdempotencyStore = {
      async get(_tenantId, key) {
        return key === EPOCH_KEY ? ({ not: 'an epoch' } as unknown as string) : undefined
      },
      // BOTH readers have to lie the same way for this case to keep reaching its branch, which is
      // D9-I1's cost on it: the durable epoch read is fail-closed now and therefore goes through
      // `getShared`, while the replay reader below is driven fail-closed by its own option and goes
      // the same way. The cast is the point rather than a convenience: a store answering a
      // non-string is precisely what `normaliseEpoch`'s third case exists for, and it cannot be
      // spelled without one.
      async getShared(_tenantId, key) {
        return key === EPOCH_KEY
          ? { tier: 'shared', value: { not: 'an epoch' } as unknown as string }
          : { tier: 'shared', value: null }
      },
      setShared: noSharedWrite,
      hasSharedTier: claimsSharedTier,
      async set() {},
    }

    const durable = makeService(store)
    const durableError = await durable
      .lookupDurable(HOLD, OP_MAC, { op: 'extract', kind: 'json' })
      .then(() => null)
      .catch((error: AIException) => error)
    assert.match(durableError!.message, /confirmation is still valid/)
    assert.match(durableError!.message, /not an epoch/, 'and it keeps the diagnostic')

    const replay = makeService(store, { resiliencePolicy: 'fail-closed' })
    const replayError = await replay
      .lookup({ ...HOLD, domain: 'client' }, OP_MAC, { op: 'extract', kind: 'json' })
      .then(() => null)
      .catch((error: AIException) => error)
    assert.match(replayError!.message, /replay could not be checked/)
    assert.notMatch(
      replayError!.message,
      /confirmation is still valid/,
      'a replay check holds no confirmation, so it must not claim one is valid'
    )
  })

  test('a clock that stepped backwards refuses in this package own words', async ({ assert }) => {
    // The deadline path resolves against the wall clock, so it can produce a remainder
    // LONGER than anything this package retains — an NTP correction or a snapshot
    // restore between the mint and the write. `assertResidualBound` downstream throws a
    // plain `Error`, which is the right reading for a duration derived from constants
    // and the wrong one for a value a moving clock produced: it escaped the gate chain
    // as an untyped framework 500, with no code for the client to branch on and no audit
    // row naming a refusal. Typed and retryable now, because nothing about the request
    // is wrong and the next attempt will very likely succeed.
    assert.throws(
      () => remainingLifetimeMs(Date.now() + AI_MAX_RESIDUAL_TTL_MS + 60_000, Date.now()),
      /clock on this host moved/
    )
    // ANTI-INERT: a remainder inside the bound is returned, not refused, so the case
    // above cannot be satisfied by a function that refuses everything.
    assert.isAbove(remainingLifetimeMs(1_000, 400), 0)
  })

  test('a fail-closed write a seam quietly falls back on still refuses', async ({ assert }) => {
    // The mirror of the case above, and it was missing while its twin was being added.
    //
    // The two halves of the single entry writer disagreed about whether an injected
    // seam can be trusted. The fail-open half was hardened against one that throws;
    // the fail-closed half had its equivalent defence deleted in the same commit, on
    // the grounds that the seam's docblock says fail-closed throws rather than calling
    // `fallback`. But the whole reason the other half is guarded is that a docblock is
    // not a mechanism, and this is the half where a silent success is unrecoverable: a
    // durable write that resolves having written nothing hands out a live token for a
    // hold that is not in the store, and the person who approves it is told to submit
    // the document again.
    //
    // No spec anywhere in the package drove a seam that CALLS `fallback`, so this
    // direction was invisible in both halves.
    const fake = fakeStore()
    const service = makeService(fake.store, {
      runResilient: async (opts) => {
        if (opts.operation === AI_RESILIENCE_OP_IDEMPOTENCY_SAVE) return opts.fallback()
        return opts.run()
      },
    })

    await assert.rejects(
      () => service.saveDurable(HOLD, held('{"total":42}'), { ttlMs: 360_000 }),
      /idempotency store/i
    )
    assert.equal(fake.data.size, 0, 'and it really did not land, which is why it must refuse')
  })

  test('the durable write does not inherit the service replay window', async ({ assert }) => {
    const fake = fakeStore()
    const service = makeService(fake.store)

    await service.saveDurable(HOLD, held('{"total":42}'), { ttlMs: 360_000 })

    const entries = [...fake.data.values()]
    assert.notEqual(
      entries[0]!.ttlMs,
      60_000,
      'a hold parked at the 60s replay window expires while the person is still reading'
    )
  })
})
