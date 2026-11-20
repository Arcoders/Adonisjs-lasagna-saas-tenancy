import { test } from '@japa/runner'
import AiIdempotencyService, {
  deriveAiIdempotencyMacKey,
  type AiIdempotencyStore,
  type AiSharedRead,
  type AiSharedWrite,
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
function twoLayerStore(options: { sharedReachable?: boolean; noPeer?: boolean } = {}) {
  const local = new Map<string, string>()
  const shared = new Map<string, string>()
  const reachable = options.sharedReachable !== false && options.noPeer !== true
  const store: AiIdempotencyStore = {
    async get(_tenantId, key) {
      return local.get(key)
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

    await assert.rejects(() => svc.bumpEpoch(TENANT), /kept the value in this process/)

    // The state that made the old gate green is still true here and is asserted on purpose: the
    // write DID land locally and a local read DOES reflect it. Only the question changed.
    assert.isTrue(local.has(EPOCH_KEY), 'the write landed in this process')
    assert.isFalse(shared.has(EPOCH_KEY), 'and nowhere else, which is why it was refused')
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
      async getShared() {
        return { tier: 'unreachable', reason: 'redis went down between the write and the read' }
      },
      async set() {},
      async setShared() {
        return { tier: 'shared' }
      },
    }
    const svc = new AiIdempotencyService({ store, macKey })
    await assert.rejects(() => svc.bumpEpoch(TENANT), /could not be read past/)
  })

  test('A WRITE NOTHING CAN ACCOUNT FOR IS REFUSED, and the hatch never admits it', async ({
    assert,
  }) => {
    const store: AiIdempotencyStore = {
      async get() {
        return undefined
      },
      async getShared() {
        return { tier: 'unreachable', reason: 'redis down' }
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

  test('WITHOUT THE HATCH a single-pod host is refused, which is the declared price', async ({
    assert,
  }) => {
    const { store } = twoLayerStore({ noPeer: true })
    const svc = new AiIdempotencyService({ store, macKey })
    await assert.rejects(() => svc.bumpEpoch(TENANT), /acknowledgeSinglePodIdempotency/)
  })

  test('WITH THE HATCH the same host completes, and the read-back does not undo it', async ({
    assert,
  }) => {
    const { store, local } = twoLayerStore({ noPeer: true })
    const svc = new AiIdempotencyService({
      store,
      macKey,
      acknowledgeSinglePodIdempotency: true,
    })

    // The whole point of this case. The write is admitted by the acknowledgement, and the read-back
    // is SKIPPED rather than consulted, because on this host `getShared` answers a confirmed absence
    // for every key: consulting it would refuse the purge the acknowledgement just admitted and the
    // hatch would be a config field that does nothing. A hatch nobody can use is worse than no
    // hatch, because the operator stops looking for another way out.
    await svc.bumpEpoch(TENANT)
    assert.isTrue(local.has(EPOCH_KEY), 'the rotation is where this deployment can see it')
  })
})
