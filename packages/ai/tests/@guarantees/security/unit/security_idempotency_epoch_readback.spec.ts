import { test } from '@japa/runner'
import AiIdempotencyService, {
  deriveAiIdempotencyMacKey,
  type AiIdempotencyStore,
  type AiSharedRead,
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
 * WHAT THEY ARE NOW. The confirmation goes through `getShared`, which sol serves with a cache stack
 * built with no local layer at all, so the first case below is the one that matters: a store whose
 * LOCAL read reflects the write while its shared tier cannot be reached is exactly the production
 * state the old spec could not express, and it must refuse. Restoring the old read-back makes it go
 * red, which is what the plant in this pass watched.
 */

const TENANT = '11111111-1111-4111-8111-111111110001'
const macKey = deriveAiIdempotencyMacKey('test-app-key')

/**
 * A store modelling the two layers the real one has, with a switch for the shared one.
 *
 * `local` is this process's memory, which `set` always populates and `get` always answers from.
 * `shared` is what the rest of the fleet can see. With `sharedReachable` false the write lands
 * locally and the shared tier reports `unreachable`, which is the dead-Redis state, and the local
 * read goes on answering: that pair is the whole subject of this file.
 */
function twoLayerStore(options: { sharedReachable?: boolean } = {}) {
  const local = new Map<string, string>()
  const shared = new Map<string, string>()
  const reachable = options.sharedReachable !== false
  const store: AiIdempotencyStore = {
    async get(_tenantId, key) {
      return local.get(key)
    },
    async getShared(_tenantId, key): Promise<AiSharedRead> {
      if (!reachable) return { tier: 'unreachable', reason: 'redis down' }
      return { tier: 'shared', value: shared.get(key) ?? null }
    },
    async set(_tenantId, key, value) {
      local.set(key, value)
      if (reachable) shared.set(key, value)
    },
  }
  return { store, local, shared }
}

test.group('security: idempotency epoch read-back', () => {
  test('A ROTATION THE FLEET CANNOT SEE IS REFUSED, even though this process can', async ({
    assert,
  }) => {
    const { store, local, shared } = twoLayerStore({ sharedReachable: false })
    const svc = new AiIdempotencyService({ store, macKey })

    await assert.rejects(() => svc.bumpEpoch(TENANT), /could not be read past/)

    // The state that made the old gate green is still true here and is asserted on purpose: the
    // write DID land locally and a local read DOES reflect it. Only the question changed.
    assert.isTrue(local.has('ai:idem:epoch'), 'the write landed in this process')
    assert.isFalse(shared.has('ai:idem:epoch'), 'and nowhere else, which is why it was refused')
  })

  test('bumpEpoch confirms the rotation against a healthy store', async ({ assert }) => {
    const { store, shared } = twoLayerStore()
    const svc = new AiIdempotencyService({ store, macKey })
    await svc.bumpEpoch(TENANT) // resolves: the shared tier reads back the value written
    assert.isTrue(shared.has('ai:idem:epoch'))
  })

  test('bumpEpoch THROWS when the shared tier does not hold the new value', async ({ assert }) => {
    // A store that takes the write and answers the shared read with something else: a store that
    // silently no-ops, a stale replica, or a rotation that raced another. The purge must not report
    // success for any of them.
    const store: AiIdempotencyStore = {
      async get() {
        return undefined
      },
      async getShared() {
        return { tier: 'shared', value: 'some-older-epoch' }
      },
      async set() {
        // silent no-op: resolves without persisting
      },
    }
    const svc = new AiIdempotencyService({ store, macKey })
    await assert.rejects(() => svc.bumpEpoch(TENANT), /did not rotate verifiably/)
  })

  test('an ABSENT shared value is refused too, which is the no-peer host', async ({ assert }) => {
    // `{tier: 'shared', value: null}` is what a host with no cache peer answers for every
    // shared-only read, because sol folds "there is no shared layer" into a miss rather than
    // turning an optional peer into a hard dependency. The purge cannot be confirmed on such a
    // host, and the declared price is that it refuses until the peer is installed.
    const store: AiIdempotencyStore = {
      async get() {
        return undefined
      },
      async getShared() {
        return { tier: 'shared', value: null }
      },
      async set() {},
    }
    const svc = new AiIdempotencyService({ store, macKey })
    await assert.rejects(() => svc.bumpEpoch(TENANT), /did not rotate verifiably/)
  })

  test('bumpEpoch propagates a hard store outage (set throws)', async ({ assert }) => {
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
    }
    const svc = new AiIdempotencyService({ store, macKey })
    await assert.rejects(() => svc.bumpEpoch(TENANT), /redis down/)
  })
})
