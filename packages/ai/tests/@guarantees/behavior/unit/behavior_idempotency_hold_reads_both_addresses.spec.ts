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
import { createHmac } from 'node:crypto'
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
 * The PREVIOUS binary's address, reimplemented here on purpose.
 *
 * THIS IS THE RETIRED JOINER AND IT IS SPELLED OUT RATHER THAN BORROWED, which is the one thing in
 * this file that had to change when the write landed. While the write change was still owed, these
 * cases reached the divergent state by overriding the public `entryKey` and the v1 address was just
 * `super.entryKey(...)`. Now that `entryKey` has moved, the v1 address is what
 * `#legacyEntryKeyV1` returns, and that is private.
 *
 * Deriving it independently is STRONGER than exposing it would have been: production's legacy
 * minter is now checked against a second implementation of the same retired preimage rather than
 * against itself, so a typo in either is a red test. If this helper and that method ever disagree,
 * every hold written by the old binary is unreadable and this is the file that says so.
 */
function v1AddressOf(scope: AiIdempotencyScope, epoch: string): string {
  const mac = createHmac('sha256', deriveAiIdempotencyMacKey('app-key-under-test'))
    .update(
      `${scope.domain}\n${scope.tenantId}\n${scope.principal}\n${scope.sessionId ?? ''}\n${scope.headerKey}`,
      'utf8'
    )
    .digest('hex')
  return `ai:idem:${epoch}:${mac}`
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
  test('a hit at the CURRENT address stops there, so the common read costs one lookup', async ({
    assert,
  }) => {
    // The loop breaks on the first address that answers, and the overwhelmingly common case is that
    // the current address answers. This is what keeps the migration's cost on the misses: while the
    // write change was still owed this case asserted ONE read for a different reason, that the two
    // mints agreed and the duplicate was dropped, and it is the one case in this file whose claim
    // the write change rewrote rather than confirmed.
    const fake = recordingStore()
    const service = makeService(fake.store)
    await service.saveDurable(HOLD, held('{"total":42}'), { ttlMs: 360_000 })

    const found = await service.lookupDurable(HOLD, OP_MAC, EXPECT)

    assert.isNotNull(found)
    assert.lengthOf(fake.entryReads(), 1, 'the current address answered, so nothing else was read')
  })

  test('a hold the PREVIOUS binary wrote is still found', async ({ assert }) => {
    // The migration itself, and the whole reason the read change shipped a release early. The entry
    // sits at the v1 address and nothing is at the current one. Deleting the second element of
    // `#durableAddresses` turns this red here and turns it into a fatal 403
    // `tool_confirmation_invalid` on the fleet, which burns an extraction the tenant paid for.
    const fake = recordingStore()
    fake.data.set(`tenant-a|${v1AddressOf(HOLD, EPOCH)}`, {
      value: JSON.stringify(held('{"total":42}')),
      ttlMs: 360_000,
    })

    const found = await makeService(fake.store).lookupDurable(HOLD, OP_MAC, EXPECT)

    assert.isNotNull(found)
    assert.equal(found?.body, '{"total":42}')
    assert.lengthOf(fake.entryReads(), 2, 'the current address first, then the v1 one')
  })

  test('the replay path reads ONE address even on a miss, so no client read pays for it', async ({
    assert,
  }) => {
    // ANTI-OVERREACH. `lookup` is the replay cache and its miss is a cold cache: a client entry that
    // cannot be found is simply run again. Giving it a second address would double the read rate of
    // the hottest path in the package to buy nothing, which is why the address list is per caller
    // rather than a property of the read. The entry here is at the v1 address, so a fallback would
    // FIND it and the assertion would be on the count alone: that is why the count is asserted.
    const fake = recordingStore()
    fake.data.set(`tenant-a|${v1AddressOf(HOLD, EPOCH)}`, {
      value: JSON.stringify(held('{"total":42}')),
      ttlMs: 360_000,
    })

    const found = await makeService(fake.store).lookup(HOLD, OP_MAC, EXPECT)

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
    const probe = makeService(recordingStore().store)
    const failing = recordingStore(probe.entryKey(HOLD, EPOCH))
    failing.data.set(`tenant-a|${v1AddressOf(HOLD, EPOCH)}`, {
      value: JSON.stringify(held('{"total":42}')),
      ttlMs: 360_000,
    })

    let code = 'DID NOT THROW'
    try {
      await makeService(failing.store).lookupDurable(HOLD, OP_MAC, EXPECT)
    } catch (error) {
      code = error instanceof AIException ? error.aiCode : `NOT AN AIException: ${String(error)}`
    }

    assert.equal(code, 'idempotency_store_unavailable')
    assert.lengthOf(failing.entryReads(), 1, 'it stopped at the address that could not be read')
  })
})
