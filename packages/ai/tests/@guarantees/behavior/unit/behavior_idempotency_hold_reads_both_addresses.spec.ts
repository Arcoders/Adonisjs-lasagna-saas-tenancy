import { test } from '@japa/runner'
import AiIdempotencyService, {
  deriveAiIdempotencyMacKey,
  deriveAiOperationMacKey,
  holdScope,
  operationMac,
  type AiIdempotencyScope,
  type AiIdempotencyStore,
  type AiOperationDescriptor,
  type CachedJsonResponse,
} from '../../../../src/async/idempotency.js'
import AIException from '../../../../src/runtime/ai_exception.js'

/**
 * D9-I3's PREREQUISITE, which `FIXORDER.md` puts before the write change and not beside it: the
 * durable read looks a hold up under BOTH the current address and the v1 one, so the release that
 * moves every address can be deployed after a release that can already read what the old binary
 * wrote.
 *
 * WHY THIS IS ITS OWN RELEASE AND NOT A TIDY-UP. D9-I3 routes the MAC preimage through one
 * positional encoder, which moves every stored address at once. During a rolling deploy the two
 * binaries cannot see each other's entries. For a `client` entry that is a cold cache and nobody
 * notices; for a `hold` the miss path is `tool_confirmation_invalid`, a FATAL 403 telling a person
 * to submit the document again, so every approval in flight across the rollout burns an extraction
 * the tenant has already paid for and it reads as expired tokens rather than as a deploy.
 *
 * THE FIRST CASE IS THE ONE THAT MAKES THIS RELEASE SAFE TO SHIP ALONE. While `entryKey` still
 * carries the v1 preimage the two mints agree, `#durableAddresses` drops the duplicate, and this
 * code performs exactly the reads it performed before: no behaviour change at all. The day the
 * write changes they diverge and the fallback starts working with no second edit, which is why the
 * second case has to reach the divergent state by OVERRIDING the public `entryKey` rather than by
 * waiting for the rail. Overriding it is legitimate here precisely because `#durableAddresses` calls
 * `this.entryKey`, so the subclass is seen: the test stands in for the next binary.
 */

interface FakeEntry {
  value: string
  ttlMs: number
}

const EPOCH_KEY = 'ai:idem:epoch'
const EPOCH = '7'

/**
 * A store that records every key it was asked for and can fail ONE of them.
 *
 * Recording is the point rather than a convenience: two of these four cases are about HOW MANY
 * addresses were read, and a double that only answers cannot say. Failing one key is what the
 * fourth case needs, and it is the same lesson the durable-write spec records one file over: a
 * double that fails wholesale cannot express a store healthy enough to say where an entry lives and
 * not healthy enough to hand it over.
 */
function recordingStore(failKey: string | null = null) {
  const data = new Map<string, FakeEntry>()
  const reads: string[] = []
  const store: AiIdempotencyStore = {
    async get(tenantId, key) {
      reads.push(key)
      if (key === failKey) throw new Error('redis down')
      if (key === EPOCH_KEY) return EPOCH
      return data.get(`${tenantId}|${key}`)?.value
    },
    async getShared(tenantId, key) {
      reads.push(key)
      if (key === failKey) return { tier: 'unreachable', reason: 'redis down' }
      if (key === EPOCH_KEY) return { tier: 'shared', value: EPOCH }
      return { tier: 'shared', value: data.get(`${tenantId}|${key}`)?.value ?? null }
    },
    async set(tenantId, key, value, ttlMs) {
      data.set(`${tenantId}|${key}`, { value, ttlMs })
    },
    async hasSharedTier() {
      return true
    },
    async setShared(tenantId, key, value, ttlMs) {
      data.set(`${tenantId}|${key}`, { value, ttlMs })
      return { tier: 'shared' }
    },
  }
  return {
    store,
    data,
    /** Every key read, epoch reads filtered out: this file counts ENTRY addresses. */
    entryReads: () => reads.filter((key) => key !== EPOCH_KEY),
  }
}

function makeService(store: AiIdempotencyStore): AiIdempotencyService {
  return new AiIdempotencyService({
    store,
    macKey: deriveAiIdempotencyMacKey('app-key-under-test'),
    ttlMs: 60_000,
  })
}

/**
 * The next binary: the same service with a DIFFERENT current address.
 *
 * It stands in for what D9-I3's write change does, one release later. The spelling it returns does
 * not matter and is deliberately not the real v2 preimage, because what is under test is that a
 * second address is tried at all, not what that address is.
 */
class MigratedService extends AiIdempotencyService {
  override entryKey(scope: AiIdempotencyScope, epoch: string): string {
    return `v2:${super.entryKey(scope, epoch)}`
  }
}

function migratedService(store: AiIdempotencyStore): MigratedService {
  return new MigratedService({
    store,
    macKey: deriveAiIdempotencyMacKey('app-key-under-test'),
    ttlMs: 60_000,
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

const EXPECT = { kind: 'json', op: 'extract' } as const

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

test.group('behavior: a hold is read under both addresses while the rollout crosses', () => {
  test('the fallback is INERT while the two mints agree, so this release reads nothing extra', async ({
    assert,
  }) => {
    // THE SELF-DISARMING CLAIM, and the reason this ships on its own. If this case ever reports two
    // reads while the write change has not landed, every durable read on the fleet has silently
    // doubled its store traffic for a migration that is not happening yet.
    const fake = recordingStore()
    const service = makeService(fake.store)
    await service.saveDurable(HOLD, held('{"total":42}'), { ttlMs: 360_000 })

    const found = await service.lookupDurable(HOLD, OP_MAC, EXPECT)

    assert.isNotNull(found)
    assert.lengthOf(fake.entryReads(), 1, 'one address, because the two mints agree')
  })

  test('the next binary finds a hold the previous one wrote', async ({ assert }) => {
    // The migration itself. The hold is written by the CURRENT binary, at the v1 address, and read
    // by one whose current address has moved. Deleting the second element of `#durableAddresses`
    // turns this red with `tool_confirmation_invalid` in production and a null here.
    const fake = recordingStore()
    await makeService(fake.store).saveDurable(HOLD, held('{"total":42}'), { ttlMs: 360_000 })

    const found = await migratedService(fake.store).lookupDurable(HOLD, OP_MAC, EXPECT)

    assert.isNotNull(found)
    assert.equal(found?.body, '{"total":42}')
    assert.lengthOf(fake.entryReads(), 2, 'the new address first, then the v1 one')
  })

  test('the replay path reads ONE address even then, so no client read pays for the migration', async ({
    assert,
  }) => {
    // ANTI-OVERREACH. `lookup` is the replay cache and its miss is a cold cache: a client entry that
    // cannot be found is simply run again. Giving it a second address would double the read rate of
    // the hottest path in the package to buy nothing, which is why the address list is per caller
    // rather than a property of the read.
    const fake = recordingStore()
    const migrated = migratedService(fake.store)

    const found = await migrated.lookup(HOLD, OP_MAC, EXPECT)

    assert.isNull(found)
    assert.lengthOf(fake.entryReads(), 1, 'the replay path never falls back')
  })

  test('an outage on the current address REFUSES rather than falling through to the v1 one', async ({
    assert,
  }) => {
    // THE SHARP ONE. A loop that caught per address would turn "I could not read the current
    // address" into "it is not at the current address, let me look at the old one", and that is the
    // conflation this whole rail exists to remove: an absence and a failure answered the same way.
    // Here the entry really is at the v1 address, so a fallthrough would SUCCEED and look correct,
    // which is exactly why it has to be asserted against rather than assumed. Under fail-closed the
    // durable read must refuse, and the client is told the confirmation is still valid.
    const fake = recordingStore()
    const plain = makeService(fake.store)
    await plain.saveDurable(HOLD, held('{"total":42}'), { ttlMs: 360_000 })

    const currentAddress = `v2:${plain.entryKey(HOLD, EPOCH)}`
    const failing = recordingStore(currentAddress)
    for (const [key, entry] of fake.data) failing.data.set(key, entry)

    let code = 'DID NOT THROW'
    try {
      await migratedService(failing.store).lookupDurable(HOLD, OP_MAC, EXPECT)
    } catch (error) {
      code = error instanceof AIException ? error.aiCode : `NOT AN AIException: ${String(error)}`
    }

    assert.equal(code, 'idempotency_store_unavailable')
    assert.lengthOf(failing.entryReads(), 1, 'it stopped at the address that could not be read')
  })
})
