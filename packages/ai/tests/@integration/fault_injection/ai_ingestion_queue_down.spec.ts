import { test } from '@japa/runner'
import { heldId } from '../../helpers/quota_holds.js'
import redis from '@adonisjs/redis/services/main'
import { randomUUID } from 'node:crypto'
import { safeFetch } from '@adonisjs-lasagna/sol/egress'
import { QuotaService } from '@adonisjs-lasagna/quotas'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'
import AiEmbedController from '../../../src/retrieval/ai_embed_controller.js'
import AiIngestionQueue, { type TenantQueueRail } from '../../../src/async/ingestion_queue.js'
import EmbeddingIngestionService from '../../../src/retrieval/embedding_ingestion_service.js'
import TenantLivenessWatcher from '../../../src/access/tenant_liveness_watcher.js'
import type VectorStoreService from '../../../src/retrieval/vector_store_service.js'
import type { AIEmbeddingProviderContract } from '../../../src/config/ai_embedding_contract.js'
import { fakeHttpContext } from '../../helpers/fake_http_context.js'
import { testCircuit } from '../../helpers/stream_doubles.js'
import type { AiConfig } from '../../../src/config/define_config.js'
import type { QuotaRedis } from '@adonisjs-lasagna/quotas'
import { failLoudIfFaultInfraRequired } from '../../../../sol/tests/helpers/fault_infra.js'

/**
 * Fault-injection tier for the async ingestion offload, covering the two ways it
 * can go wrong that a unit spec cannot honestly prove.
 *
 * The FIRST is the queue itself being unreachable at submit. The unit lifecycle
 * spec proves the 503 against a rail double; this proves that the refusal survives
 * a real reservation rail, because the interesting part is not the status code, it
 * is that the money placed a moment earlier comes back. A real `QuotaService`
 * against real Redis is the only thing that shows the hold actually being freed
 * rather than a double recording that it was asked to.
 *
 * The SECOND is the one the design turns on: the SSRF pin is evaluated when the JOB
 * fetches, not when the request submits. The submit deliberately does not resolve
 * anything, so a URL pointing at a loopback or link-local address sails through it
 * and is refused only when a worker dials it. That ordering is what makes carrying
 * a submit-time resolution forward impossible; the flip a rebinding attacker needs
 * (public at submit, private at run) is simply not a thing this path can observe,
 * because there is no submit-time observation to contradict. What CAN be shown, and
 * is shown here against the real kernel `safeFetch`, is that a submit which accepted
 * the request is followed by a run which refuses it.
 *
 * Non-gating and infra-dependent, like the rest of this tier: without Redis the
 * group reports itself skipped rather than passing vacuously.
 */

const suffix = randomUUID().replace(/-/g, '').slice(0, 12)
/** A parent that never aborts, so the price book is bounded by its own deadline alone. */
const NEVER = new AbortController().signal

const tenant = { id: randomUUID(), plan: 'pro' } as unknown as TenantModelContract
const JOB_ID = randomUUID()

let ready = false

const config = {
  allowedProviders: ['claude'],
  authorizeAIAccess: () => true,
  embedding: { authorizeIngestion: () => true, ingestion: { enabled: true } },
} as unknown as AiConfig

/** A provider and store that must never be reached: nothing embeds on a refused submit. */
const forbiddenProvider: AIEmbeddingProviderContract = {
  name: 'mock-embedding',
  capabilities: { embedding: true },
  async verifyConfig() {},
  async embed() {
    throw new Error('the provider must not be dialed by a submit or a blocked fetch')
  },
}

const forbiddenStore = {
  async insert() {
    throw new Error('the store must not be written by a submit or a blocked fetch')
  },
} as unknown as VectorStoreService

function ingestionService(): EmbeddingIngestionService {
  return new EmbeddingIngestionService({
    store: forbiddenStore,
    provider: forbiddenProvider,
    // The REAL quota rail, so a released hold is really released. Its seams are explicit now: the
    // quotas satellite takes them rather than resolving them out of the container, which is what
    // turned a bare `new QuotaService()` into this literal. `resilience` is a passthrough because
    // this tier injects its OWN faults and a retrying runner would hide them, and the redis cast is
    // the one the quotas provider itself makes.
    quota: new QuotaService({
      redis: async () => redis as unknown as QuotaRedis,
      resilience: { run: async (opts) => opts.run() },
      plans: () => undefined,
    }),
    circuit: testCircuit(),
    // The REAL kernel SSRF-pinned fetch, so the pin under test is the shipped one.
    fetch: safeFetch,
    emitMetric: () => {},
    config: { apiKey: 'unused-by-this-spec', defaultModel: 'mock-embedding-v1' },
    aiConfig: undefined,
  })
}

/** A queue rail whose dispatch fails the way a dead Redis fails one. */
const deadRail: TenantQueueRail = {
  async dispatch() {
    throw Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' })
  },
  async withTempQueue() {
    throw Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' })
  },
}

/** The `aiTokens` usage key a reservation moves, read straight from Redis. */
async function tokensReserved(): Promise<number> {
  const day = new Date().toISOString().slice(0, 10)
  const raw = await redis.get(`quota:${tenant.id}:aiTokens:${day}`)
  return raw ? Number(raw) : 0
}

test.group('the ingestion offload under a queue outage (real Redis, real quota)', (group) => {
  group.setup(async () => {
    try {
      await redis.ping()
      ready = true
    } catch {
      ready = false
    }
  })

  test('a dead queue is a 503 that runs nothing inline and leaves no hold behind', async ({
    assert,
  }) => {
    if (!ready) {
      failLoudIfFaultInfraRequired('Redis is not reachable')
      assert.isTrue(true, 'skipped: Redis is not reachable')
      return
    }

    const before = await tokensReserved()
    const controller = new AiEmbedController({
      ingestion: ingestionService(),
      liveness: new TenantLivenessWatcher(),
      config,
      ingestionQueue: new AiIngestionQueue({ queue: deadRail }),
      newJobId: () => JOB_ID,
    })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant,
      body: { source: `doc-${suffix}`, sourceUrl: 'https://example.test/doc.txt' },
      auth: { user: { id: 'u1' } },
    })

    await controller.embed(ctx)

    assert.equal(responseFacade.sentStatus, 503)
    assert.deepEqual(responseFacade.sentBody, { error: 'ingestion_queue_unavailable' })
    // The provider and the store both throw if touched, so reaching this line at all
    // is the "never silently inline" assertion.
    assert.equal(
      await tokensReserved(),
      before,
      'the hold placed before the failed dispatch must be released, not left to the TTL'
    )
  })
})

test.group('the ingestion offload pins the document fetch at RUN time', (group) => {
  group.setup(async () => {
    try {
      await redis.ping()
      ready = true
    } catch {
      ready = false
    }
  })

  test('a loopback sourceUrl passes submit and is refused by the pin in the job', async ({
    assert,
  }) => {
    if (!ready) {
      failLoudIfFaultInfraRequired('Redis is not reachable')
      assert.isTrue(true, 'skipped: Redis is not reachable')
      return
    }

    const service = ingestionService()
    // Submit resolves nothing, so the URL is accepted here. A design that pinned at
    // submit would refuse on this line, and one that carried the resolution forward
    // would let the job connect to it.
    const holds = await service.reserveForOffload(tenant, {}, NEVER)
    assert.isString(heldId(holds.tokenReservation))

    const before = await tokensReserved()
    await assert.rejects(
      () =>
        service.runOffloaded(
          tenant,
          {
            source: `doc-${suffix}`,
            sourceUrl: 'http://127.0.0.1:1/secret',
            metadata: {},
            actorHash: null,
          },
          holds,
          new AbortController().signal
        ),
      /blocked by the SSRF guard/
    )
    assert.isAtMost(
      await tokensReserved(),
      before,
      'a refused fetch must give its hold back on the way out'
    )
  })
})
