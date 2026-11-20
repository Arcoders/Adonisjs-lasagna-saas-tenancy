import { test } from '@japa/runner'
import { holdScope } from '../../../../src/async/idempotency.js'
import AiIdempotencyService, {
  deriveAiIdempotencyMacKey,
  deriveAiOperationMacKey,
  operationMac,
  type AiIdempotencyScope,
  type AiIdempotencyStore,
  type AiOperationDescriptor,
  type AiSharedRead,
  type AiSharedWrite,
  type CachedJsonResponse,
} from '../../../../src/async/idempotency.js'

/**
 * `bumpEpoch` is the fail-closed purge gate, and this file is the measurement of how a gate can be
 * witnessed by three green cases while being open.
 *
 * WHAT THESE CASES USED TO BE AND WHY ALL THREE PASSED OVER THE DEFECT. Until 2026-11-20 the
 * rotation was confirmed by a second `store.get`, and the three cases here drove it with a store
 * whose `get` deliberately does not reflect its own `set`: one returned `undefined` for ever
 * ("silently no-ops the set"), one threw. Both are states the real wiring CANNOT be in. In
 * production `set` is `cacheFor(tenant).write`, whose stack holds a local memory layer in front of
 * Redis, and `get` was `local-first`, so the read-back was answered by the entry the write had just
 * put in this process's own memory. With Redis down the write resolved anyway, because
 * `bentocache@1.6.1` swallows a remote fault exactly when there is a local layer to fall back on,
 * and the read-back confirmed from that layer. The gate therefore reported a verified fleet-wide
 * erasure having rotated an epoch no other pod could see, and the case written to catch that
 * ("THROWS when the store silently no-ops the set") could not, because it tested a store nobody
 * runs. This is round 1's location 61, and the reachability trap `CLAUDE.md` names in those words:
 * a control can have a spec, and the spec can fail when the control is removed, while nothing in
 * production ever enters the state the control reads.
 *
 * WHAT THEY ARE NOW, AFTER D9-I1 ADDED THE OTHER HALF. There are two independent facts and this
 * file drives both. The WRITE reports which tier took the bytes, so a rotation the shared layer
 * refused is refused here rather than being discovered by a read; and the shared-tier READ, which
 * B3 landed, then asks whether that layer SERVES the value. The gap between those two is not
 * redundancy: a write can be accepted and then not served, by a stale replica or by a concurrent
 * purge overwriting the key, and only the second half sees that.
 *
 * `15-async-idempotency.md`'s N1 says this method "has no read-back" and deletes it, on the measured
 * ground that "bentocache exposes no L1-bypassing read". B3 built one, so that premise is false in
 * this tree and the read-back is kept. The divergence is argued at `bumpEpoch` itself.
 *
 * THE CASE TO READ FIRST IS THE LAST PAIR, the hatch. It is the one that shows the two halves can
 * disagree about a host: with no shared layer the write says `local-only` and the read says
 * `{tier: 'shared', value: null}`, so a host that acknowledged being single-pod would pass the write
 * and be refused by the read, and the acknowledgement would do nothing at all.
 */

const TENANT = '11111111-1111-4111-8111-111111110001'
const macKey = deriveAiIdempotencyMacKey('test-app-key')
const EPOCH_KEY = 'ai:idem:epoch'

/**
 * A review hold and the ask it answers, so a case can drive the whole round trip.
 *
 * The no-shared-tier case needs them because the observable that matters there is not the epoch key
 * but whether a HOLD written before a purge is still collectable after it: that is what four lenses
 * measured, and asserting on the epoch alone is what let the defect sit under a green suite.
 */
const HOLD: AiIdempotencyScope = holdScope({
  tenantId: TENANT,
  principal: 'user-1',
  effectKey: 'effect-key-1',
})

const OPERATION: AiOperationDescriptor = {
  op: 'extract',
  model: 'test-model',
  maxTokens: 256,
  messages: [{ role: 'user', content: 'hola' }],
  retrieve: undefined,
  schema: undefined,
  images: [],
  task: undefined,
}

const OP_MAC = operationMac(deriveAiOperationMacKey(macKey), OPERATION)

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

/**
 * A store modelling the two layers the real one has, with a switch for the shared one.
 *
 * `local` is this process's memory, which both writes always populate. `shared` is what the rest of
 * the fleet can see. With `sharedReachable` false the write lands locally and answers `local-only`
 * while the shared read reports `unreachable`, which is the dead-Redis state, and the local read
 * goes on answering: that pair is the whole subject of this file.
 *
 * With `noPeer` the process has no shared layer AT ALL, which is a different state and the one sol
 * folds into a miss: the write answers `local-only` and the shared read answers a confirmed absence
 * rather than an outage. That is the host the hatch is for, and modelling it separately is what
 * stops the hatch cases from passing for the wrong reason.
 */
function twoLayerStore(
  options: { sharedReachable?: boolean; noPeer?: boolean; sharedWriteOnlyFails?: boolean } = {}
) {
  const local = new Map<string, string>()
  const shared = new Map<string, string>()
  const reachable = options.sharedReachable !== false && options.noPeer !== true
  const store: AiIdempotencyStore = {
    async get(_tenantId, key) {
      return local.get(key)
    },
    // The fact the closing round of 2026-11-20 added, and the reason this fake needed it: with
    // `noPeer` the process has no shared layer AT ALL, which is a different state from a shared
    // layer that cannot be reached, and the two were one answer until four lenses measured what
    // that cost. A host with no peer now takes the local layer on the fail-closed arms, because
    // there the local layer IS the fleet.
    async hasSharedTier() {
      return options.noPeer !== true
    },
    async getShared(_tenantId, key): Promise<AiSharedRead> {
      if (options.noPeer === true) return { tier: 'shared', value: null }
      if (!reachable) return { tier: 'unreachable', reason: 'redis down' }
      return { tier: 'shared', value: shared.get(key) ?? null }
    },
    async set(_tenantId, key, value) {
      local.set(key, value)
      if (reachable) shared.set(key, value)
    },
    async setShared(_tenantId, key, value): Promise<AiSharedWrite> {
      local.set(key, value)
      // The narrower state the hatch is about: the tier reads and will not take a write.
      if (options.sharedWriteOnlyFails === true) {
        return { tier: 'local-only', reason: 'the shared store refused the write' }
      }
      if (!reachable) {
        return {
          tier: 'local-only',
          reason: options.noPeer === true ? 'no cache peer in this process' : 'redis down',
        }
      }
      shared.set(key, value)
      return { tier: 'shared' }
    },
  }
  return { store, local, shared }
}

test.group('security: idempotency epoch rotation, both halves', () => {
  test('A ROTATION THE FLEET CANNOT SEE IS REFUSED BY THE WRITE, before any read', async ({
    assert,
  }) => {
    const { store, local, shared } = twoLayerStore({ sharedReachable: false })
    const svc = new AiIdempotencyService({ store, macKey })

    // IT REFUSES BEFORE IT WRITES NOW, and that is the closing round's repair rather than a
    // change of mind. The rotation is confirmed against the PRE-PURGE epoch, so that value is read
    // first, and a shared tier that cannot be read at all is refused there: nothing is written, the
    // abort is clean, and `#runPlan`'s "nothing half-done" is true at the cache layer. Before the
    // repair the write went in and the refusal came afterwards, leaving the epoch rotated for every
    // fail-open reader of a purge the operator was told had failed.
    await assert.rejects(() => svc.bumpEpoch(TENANT), /could not be read before the rotation/)

    assert.isFalse(local.has(EPOCH_KEY), 'nothing was written, which is what makes the abort clean')
    assert.isFalse(shared.has(EPOCH_KEY), 'and nothing reached the shared tier either')
  })

  test('bumpEpoch confirms the rotation against a healthy store', async ({ assert }) => {
    const { store, shared } = twoLayerStore()
    const svc = new AiIdempotencyService({ store, macKey })
    await svc.bumpEpoch(TENANT) // resolves: the write claimed the shared tier and the read agrees
    assert.isTrue(shared.has(EPOCH_KEY))
  })

  test('A WRITE THE SHARED TIER ACCEPTS AND THEN DOES NOT SERVE IS STILL REFUSED', async ({
    assert,
  }) => {
    // This is the case that earns keeping the read-back after the write learned to report a tier:
    // the write's verdict says the layer ACCEPTED these bytes and the read says what it SERVES, and
    // a stale replica or a concurrent purge overwriting the key sits exactly in that gap. No tier a
    // write can report would catch it.
    const store: AiIdempotencyStore = {
      async get() {
        return undefined
      },
      async hasSharedTier() {
        return true
      },
      async getShared() {
        return { tier: 'shared', value: 'some-older-epoch' }
      },
      async set() {},
      async setShared() {
        return { tier: 'shared' }
      },
    }
    const svc = new AiIdempotencyService({ store, macKey })
    await assert.rejects(() => svc.bumpEpoch(TENANT), /did not rotate verifiably/)
  })

  test('an ABSENT shared value is refused too, when the write claimed the tier', async ({
    assert,
  }) => {
    // A store that acknowledges the shared write and holds nothing: the silent no-op, now caught by
    // the half that asks what is served rather than by the half that asks what was accepted.
    const store: AiIdempotencyStore = {
      async get() {
        return undefined
      },
      async hasSharedTier() {
        return true
      },
      async getShared() {
        return { tier: 'shared', value: null }
      },
      async set() {},
      async setShared() {
        return { tier: 'shared' }
      },
    }
    const svc = new AiIdempotencyService({ store, macKey })
    await assert.rejects(() => svc.bumpEpoch(TENANT), /did not rotate verifiably/)
  })

  test('a shared tier that cannot be READ is refused, with the write having claimed it', async ({
    assert,
  }) => {
    // The other side of the same gap: accepted, then unreadable. `unreachable` is not an absence and
    // must not be read as one, which is why it has a message of its own.
    const store: AiIdempotencyStore = {
      async get() {
        return undefined
      },
      async hasSharedTier() {
        return true
      },
      async getShared() {
        return { tier: 'unreachable', reason: 'redis went down between the write and the read' }
      },
      async set() {},
      async setShared() {
        return { tier: 'shared' }
      },
    }
    const svc = new AiIdempotencyService({ store, macKey })
    await assert.rejects(() => svc.bumpEpoch(TENANT), /could not be read before the rotation/)
  })

  test('A WRITE NOTHING CAN ACCOUNT FOR IS REFUSED, and the hatch never admits it', async ({
    assert,
  }) => {
    const store: AiIdempotencyStore = {
      async get() {
        return undefined
      },
      async hasSharedTier() {
        return true
      },
      async getShared() {
        // Readable, so the pre-purge epoch is knowable and the refusal below is the WRITE's.
        return { tier: 'shared', value: 'epoch-before' }
      },
      async set() {
        throw new Error('redis down')
      },
      async setShared() {
        return { tier: 'unknown', reason: 'redis down' }
      },
    }
    // Acknowledged, and it changes nothing here: `unknown` means the value was kept nowhere, so no
    // statement about the deployment's shape makes proceeding safe. This is the assertion that
    // keeps the hatch from being a relaxation of the posture rather than of one host's reading of
    // it, and it is why the tier vocabulary has three members instead of two.
    const svc = new AiIdempotencyService({
      store,
      macKey,
      acknowledgeSinglePodIdempotency: true,
    })
    await assert.rejects(() => svc.bumpEpoch(TENANT), /could not account for the write at all/)
  })

  test('A HOST WITH NO SHARED TIER COMPLETES WITHOUT ANY HATCH, and its holds are purged', async ({
    assert,
  }) => {
    // THE CASE THE CLOSING ROUND OF 2026-11-20 EXISTS IN THIS FILE FOR, found by four lenses
    // independently and the worst thing in the pass. This host answered `local-only` on every
    // write by construction, so the fail-closed write refused for ever: every review hold became a
    // permanent 503 on a configuration sol advertises as supported. And with the hatch set it was
    // worse than refusing, because the READ still asked the shared tier, which on this host answers
    // a confirmed ABSENCE for every key, so the fail-closed keyspace was pinned to the never-bumped
    // epoch: the purge reported success and the held answer stayed collectable FOR EVER.
    //
    // Both halves read one fact now. There is no shared tier, so the local layer is the fleet, the
    // write is admitted without any acknowledgement, and the read takes the same layer the write
    // landed in. The assertion that matters is the last one.
    const { store, local } = twoLayerStore({ noPeer: true })
    const svc = new AiIdempotencyService({ store, macKey })

    await svc.saveDurable(HOLD, held('{"total":42}'), { ttlMs: 360_000 })
    assert.isNotNull(
      await svc.lookupDurable(HOLD, OP_MAC, { op: 'extract', kind: 'json' }),
      'the hold is collectable before the purge, which is this host working'
    )

    await svc.bumpEpoch(TENANT)

    assert.isTrue(local.has(EPOCH_KEY), 'the rotation is where this deployment can see it')
    assert.isNull(
      await svc.lookupDurable(HOLD, OP_MAC, { op: 'extract', kind: 'json' }),
      'AND THE HOLD IS GONE, which is the half that did not move before: the fail-closed keyspace ' +
        'followed the rotation instead of staying pinned to the never-bumped epoch'
    )
  })

  test('A HOST WITH A SHARED TIER THAT REFUSED IS STILL REFUSED, which is what the hatch is for', async ({
    assert,
  }) => {
    // The other deployment that answers `local-only`, and the one where it IS a failure: the peer
    // is installed, so a fleet exists and cannot see the value. Without the acknowledgement this
    // refuses, which is the posture, and the sentence names the way out.
    // Driven through a shared tier that READS but will not take a write, because that is the
    // state the hatch is about: a fleet exists, the pre-purge epoch is knowable, and the write is
    // the thing that failed. A tier that cannot be read at all is refused one step earlier, which
    // the first case in this file pins.
    const { store } = twoLayerStore({ sharedWriteOnlyFails: true })
    const svc = new AiIdempotencyService({ store, macKey })
    await assert.rejects(() => svc.bumpEpoch(TENANT), /acknowledgeSinglePodIdempotency/)
  })

  test('WITH THE HATCH that host completes, and the read-back does not undo it', async ({
    assert,
  }) => {
    const { store, local } = twoLayerStore({ sharedWriteOnlyFails: true })
    const svc = new AiIdempotencyService({
      store,
      macKey,
      acknowledgeSinglePodIdempotency: true,
    })

    // The write is admitted by the acknowledgement and the read-back is SKIPPED rather than
    // consulted, because the shared tier did not take the bytes and asking it whether it serves
    // them would refuse the purge the acknowledgement just admitted. A confirmation is owed by a
    // write that CLAIMED the shared tier and by nothing else.
    await svc.bumpEpoch(TENANT)
    assert.isTrue(local.has(EPOCH_KEY), 'the rotation is where this deployment can see it')
  })

  test('A ROTATION A CONCURRENT PURGE WON IS A SUCCESS FOR BOTH CALLERS', async ({ assert }) => {
    // The round's second root. This compared the read-back against the value THIS call wrote, which
    // asks whether the shared tier holds MINE: an exclusivity question. Driven through the real
    // compliance service, two concurrent purges of one tenant made the loser report
    // `epoch: failed`, and because memory, companion sessions and embeddings all declare
    // `requires: ['epoch']`, a right-to-erasure run then deleted NOTHING of the person's data while
    // the rotation it needed was already in place. On the tenant-deleted path no retry can succeed,
    // because the schema is gone.
    //
    // The question a purge needs is whether the PRE-PURGE epoch is still being served, since any
    // rotation orphans every pre-purge entry whoever wrote it. So a store that answers the read-back
    // with somebody else's fresh epoch is a success here.
    const { shared } = twoLayerStore()
    shared.set(EPOCH_KEY, 'epoch-before')
    const store: AiIdempotencyStore = {
      async get(_tenantId, key) {
        return shared.get(key)
      },
      async hasSharedTier() {
        return true
      },
      async getShared(_tenantId, key): Promise<AiSharedRead> {
        return { tier: 'shared', value: shared.get(key) ?? null }
      },
      async set(_tenantId, key, value) {
        shared.set(key, value)
      },
      async setShared(_tenantId, key, value): Promise<AiSharedWrite> {
        shared.set(key, value)
        // The concurrent purge, landing between this write and the read-back below.
        shared.set(key, 'epoch-from-the-other-purge')
        return { tier: 'shared' }
      },
    }

    await new AiIdempotencyService({ store, macKey }).bumpEpoch(TENANT)
    assert.equal(shared.get(EPOCH_KEY), 'epoch-from-the-other-purge')
  })

  test('and a store that rotated NOTHING is still refused, which is what the read-back is for', async ({
    assert,
  }) => {
    // The null arm of the case above: the comparison moved to the pre-purge value, and it has to
    // keep catching the store that accepts a write and serves the same epoch afterwards.
    const shared = new Map<string, string>([[EPOCH_KEY, 'epoch-before']])
    const store: AiIdempotencyStore = {
      async get(_tenantId, key) {
        return shared.get(key)
      },
      async hasSharedTier() {
        return true
      },
      async getShared(_tenantId, key): Promise<AiSharedRead> {
        return { tier: 'shared', value: shared.get(key) ?? null }
      },
      async set() {},
      async setShared(): Promise<AiSharedWrite> {
        return { tier: 'shared' }
      },
    }

    await assert.rejects(
      () => new AiIdempotencyService({ store, macKey }).bumpEpoch(TENANT),
      /still serves the epoch it served before/
    )
  })
})
