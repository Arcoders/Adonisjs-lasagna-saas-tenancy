import { test } from '@japa/runner'
import { settledLike, heldReservation } from '../../../helpers/quota_holds.js'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'
import type { LimitOutcome, QuotaReservation, SettleOutcome } from '@adonisjs-lasagna/sol/metering'
import EmbeddingIngestionService, {
  type EmbeddingIngestionDeps,
  type IngestionRequest,
} from '../../../../src/retrieval/embedding_ingestion_service.js'
import type VectorStoreService from '../../../../src/retrieval/vector_store_service.js'
import type { AIEmbeddingProviderContract } from '../../../../src/config/ai_embedding_contract.js'
import type { SafeFetchOptions } from '@adonisjs-lasagna/sol/egress'
import { testCircuit } from '../../../helpers/stream_doubles.js'

const tenant = { id: 'tenant-a' } as unknown as TenantModelContract
const signal = () => new AbortController().signal
const reservation = heldReservation({ id: 'r', tenantId: 'tenant-a' })

interface Harness {
  events: string[]
  metrics: Array<[string, string, number]>
  deps: EmbeddingIngestionDeps
}

function harness(
  over: Partial<EmbeddingIngestionDeps> = {},
  limit = Number.POSITIVE_INFINITY
): Harness {
  const events: string[] = []
  const metrics: Array<[string, string, number]> = []

  const provider: AIEmbeddingProviderContract = {
    name: 'mock-embedding',
    capabilities: { embedding: true },
    async verifyConfig() {},
    async embed(req) {
      events.push('embed')
      return { embeddings: req.input.map(() => [1, 2, 3, 4]), model: 'm', dimension: 4, tokens: 42 }
    },
  }

  const store = {
    async insert(_t: unknown, _source: string, chunks: unknown[]) {
      events.push(`insert:${chunks.length}`)
      return { ids: chunks.map((_c, i) => `id-${i}`), inserted: chunks.length }
    },
  } as unknown as VectorStoreService

  const quota: EmbeddingIngestionDeps['quota'] = {
    async reserve() {
      events.push('reserve')
      return reservation
    },
    async settle(r, used): Promise<SettleOutcome> {
      events.push(`settle:${used}`)
      return settledLike(r, used)
    },
    async release() {
      events.push('release')
      return 0
    },
    async getLimit(): Promise<LimitOutcome> {
      return Number.isFinite(limit) ? { kind: 'limited', value: limit } : { kind: 'unlimited' }
    },
  }

  const deps: EmbeddingIngestionDeps = {
    store,
    provider,
    quota,
    circuit: testCircuit(),
    fetch: async () => new Response('DOC-BODY', { status: 200 }),
    emitMetric: (t, n, v) => metrics.push([t, n, v]),
    config: undefined,
    // Required though nullable: the cost gate is inert without a cost block, and an
    // OPTIONAL field would make "nobody wired it" read the same as "no governor".
    aiConfig: undefined,
    ...over,
  }
  return { events, metrics, deps }
}

const req = (over: Partial<IngestionRequest> = {}): IngestionRequest => ({
  source: 'doc-1',
  input: ['chunk one'],
  metadata: { k: 'v' },
  actorHash: 'a'.repeat(64),
  ...over,
})

/**
 * Q8: an empty document body is a typed refusal, and the second case is the one that matters.
 *
 * `#drainBounded` returned the empty string for two different facts, "the response carried no body
 * object" and "the response carried a body that drained to nothing", so an ingest of nothing
 * succeeded as a one-chunk ingest. Both reachable outcomes of that were wrong: on a permissive
 * backend an empty row was stored and reported `{ count: 1, inserted: 1 }`, and on a strict
 * OpenAI-compatible backend the provider answered 400, which maps to `provider_unavailable`, so an
 * empty document recorded a FAILURE against a perfectly healthy provider's circuit and could trip a
 * breaker.
 *
 * The result union closes the first case. It does NOT close the second, which is the review's own
 * correction: it separates "a body object exists" from "no body object", never "empty text" from
 * "non-empty text", and a zero-byte 200 drains to `Buffer.concat([])`, which is the empty string
 * and is perfectly assignable to a `text: string`. What closes that one is the brand on the
 * success arm, mintable only through a function that returns `null` for it.
 */
test.group('behavior: an empty document is refused before the provider is dialled', () => {
  test('a 204 with no body at all is a typed refusal', async ({ assert }) => {
    const h = harness({ fetch: async () => new Response(null, { status: 204 }) })
    const svc = new EmbeddingIngestionService(h.deps)

    await assert.rejects(
      () =>
        svc.ingest(tenant, req({ input: [], sourceUrl: 'https://public.example/none' }), signal()),
      /empty body/
    )
    assert.notInclude(h.events, 'embed', 'the provider was never dialled')
    assert.isFalse(
      h.events.some((event) => event.startsWith('insert:')),
      'and nothing was stored'
    )
  })

  test('a 200 with ZERO BYTES is a typed refusal too, which the union alone does not close', async ({
    assert,
  }) => {
    // THE CASE THE BRAND EXISTS FOR. A body object is present and drains to nothing, so every
    // `ok: true` shape is still satisfiable without it.
    const h = harness({ fetch: async () => new Response('', { status: 200 }) })
    const svc = new EmbeddingIngestionService(h.deps)

    await assert.rejects(
      () =>
        svc.ingest(tenant, req({ input: [], sourceUrl: 'https://public.example/zero' }), signal()),
      /empty body/
    )
    assert.notInclude(h.events, 'embed')
  })

  test('a body of nothing but whitespace is refused on the same reading', async ({ assert }) => {
    // A judgement, and the conservative one: a document of spaces embeds to a vector nobody can
    // retrieve against and stores a row whose content hash is a space.
    const h = harness({ fetch: async () => new Response('   \n\t  ', { status: 200 }) })
    const svc = new EmbeddingIngestionService(h.deps)

    await assert.rejects(
      () =>
        svc.ingest(tenant, req({ input: [], sourceUrl: 'https://public.example/blank' }), signal()),
      /empty body/
    )
    assert.notInclude(h.events, 'embed')
  })

  test('a document with something in it still embeds, so the refusal is not a blanket one', async ({
    assert,
  }) => {
    const h = harness({ fetch: async () => new Response('REAL-BODY', { status: 200 }) })
    const svc = new EmbeddingIngestionService(h.deps)

    const result = await svc.ingest(
      tenant,
      req({ input: [], sourceUrl: 'https://public.example/doc' }),
      signal()
    )
    assert.equal(result.count, 1)
    assert.include(h.events, 'embed')
  })
})

test.group('EmbeddingIngestionService', () => {
  /**
   * R1 (D13-I1), the SECOND call site of the same defect, which the review found and this suite
   * could not see.
   *
   * `#embedStoreSettle` dialled the provider and reported the token count twenty-two lines later,
   * after `quota.getLimit` and `store.insert`. Either throwing left the caller's `embeddedTokens`
   * at 0 and its `finally` settled a fully billed document at zero. The review named one caller of
   * that method; there are two, `ingest` and `runOffloaded`, each with a `finally` of its own.
   *
   * THE `getLimit` ARM IS THE ONE PLANTED, because it is a real refusal rather than an invented
   * one: a host whose `plans` block declares no `embeddingCount` quota gets `config_missing` from
   * MTR-06, AFTER the embed has been paid for. So this is not a hypothetical fault injection; it
   * is the shipped refusal of a real misconfiguration, charged to the vendor and settled at zero.
   */
  test('a refusal AFTER the dial still settles the provider number, not zero', async ({
    assert,
  }) => {
    const h = harness({
      quota: {
        async reserve() {
          h.events.push('reserve')
          return reservation
        },
        async settle(r, used): Promise<SettleOutcome> {
          h.events.push(`settle:${used}`)
          return settledLike(r, used)
        },
        async release() {
          h.events.push('release')
          return 0
        },
        // The unknown-quota arm, which `#embedStoreSettle` turns into `config_missing` AFTER the
        // embed. MTR-06's refusal, reached on a host that declared `plans` and never named the
        // embedding count.
        async getLimit(): Promise<LimitOutcome> {
          return { kind: 'unknown-quota' }
        },
      },
    })

    await assert.rejects(() =>
      new EmbeddingIngestionService(h.deps).ingest(tenant, req(), signal())
    )

    assert.include(h.events, 'embed', 'the provider WAS dialled and the vendor charged for it')
    assert.include(
      h.events,
      'settle:42',
      'so the token rail settles the 42 the provider reported; with the defect there is no ' +
        'settle event at all and the whole worst-case hold is released for a paid call'
    )
    assert.notInclude(h.events, 'settle:0')
  })

  test('runs reserve -> embed -> insert -> settle -> release, in that order', async ({
    assert,
  }) => {
    const h = harness()
    const result = await new EmbeddingIngestionService(h.deps).ingest(tenant, req(), signal())
    assert.deepEqual(h.events, ['reserve', 'embed', 'insert:1', 'settle:42', 'release'])
    assert.deepEqual(result.ids, ['id-0'])
    assert.equal(result.model, 'm')
    assert.equal(result.dimension, 4)
    assert.equal(result.count, 1)
  })

  /**
   * REWRITTEN BY Q3 (D5-I3), AND ITS TITLE WAS THE OLD MODEL'S NAME.
   *
   * It asserted `chunks * maxEmbeddingTokens`, three one-character chunks against a knob of 100
   * reserving 300. That model is wrong in both directions at once, which is what makes it worth
   * writing out: three characters held 300 tokens, and a one-megabyte `sourceUrl` document held
   * 512, because the document arrives as ONE text. The figure is derived from the characters over
   * `cost.charsPerTokenEstimate` now, and the knob is a FLOOR on the result.
   *
   * So this case is the floor's case: three characters imply one token and the host asked for at
   * least 100, so 100 is reserved. The one below it is the derivation's, where the characters
   * imply more than the floor and the floor stops mattering.
   */
  test('the token knob is a FLOOR on the hold, not the hold', async ({ assert }) => {
    let reservedWorstCase = 0
    const h = harness({
      quota: {
        async reserve(_t, _q, worstCase) {
          reservedWorstCase = worstCase
          return reservation
        },
        async settle(): Promise<SettleOutcome> {
          return { kind: 'inert' }
        },
        async release() {
          return 0
        },
        async getLimit(): Promise<LimitOutcome> {
          return { kind: 'unlimited' }
        },
      },
      config: { maxEmbeddingTokens: 100 } as never,
    })
    await new EmbeddingIngestionService(h.deps).ingest(
      tenant,
      req({ input: ['a', 'b', 'c'] }),
      signal()
    )
    assert.equal(reservedWorstCase, 100)
  })

  test('and the DERIVATION wins when the characters imply more than the floor', async ({
    assert,
  }) => {
    // 8000 characters over the default divisor of 4 is 2000 tokens, against a floor of 100. This
    // is the direction the old model got wrong and the one that costs money: under-reserving is
    // not corrected by settle, which clamps to the reservation, so the excess stops being
    // RECORDED rather than being refused.
    // COPIED from the case above rather than written again: the first version of this fake left
    // `settle` off and failed on `rail.settle is not a function`, which reads nothing like the
    // assertion under test.
    let reservedWorstCase = 0
    const h = harness({
      quota: {
        async reserve(_t, _q, worstCase) {
          reservedWorstCase = worstCase
          return reservation
        },
        async settle(): Promise<SettleOutcome> {
          return { kind: 'inert' }
        },
        async release() {
          return 0
        },
        async getLimit(): Promise<LimitOutcome> {
          return { kind: 'unlimited' }
        },
      },
      config: { maxEmbeddingTokens: 100 } as never,
    })
    await new EmbeddingIngestionService(h.deps).ingest(
      tenant,
      req({ input: ['x'.repeat(8_000)] }),
      signal()
    )
    assert.equal(reservedWorstCase, 2_000)
  })

  test('emits integer metrics that never carry chunk content', async ({ assert }) => {
    const h = harness()
    await new EmbeddingIngestionService(h.deps).ingest(
      tenant,
      req({ input: ['SECRET-CONTENT'] }),
      signal()
    )
    const names = h.metrics.map((m) => m[1])
    assert.includeMembers(names, ['ai_embeddings_ingested', 'ai_embedding_tokens_total'])
    for (const [tenantId, name, value] of h.metrics) {
      assert.equal(tenantId, 'tenant-a')
      assert.isTrue(Number.isInteger(value), `${name} must be an integer`)
    }
    assert.notInclude(JSON.stringify(h.metrics), 'SECRET-CONTENT')
  })

  test('appends a fetched document (through the SSRF-pinned fetch) as a chunk', async ({
    assert,
  }) => {
    let embeddedInput: readonly string[] = []
    const provider: AIEmbeddingProviderContract = {
      name: 'p',
      capabilities: { embedding: true },
      async verifyConfig() {},
      async embed(r) {
        embeddedInput = r.input
        return { embeddings: r.input.map(() => [1, 2, 3, 4]), model: 'm', dimension: 4, tokens: 1 }
      },
    }
    const h = harness({ provider })
    await new EmbeddingIngestionService(h.deps).ingest(
      tenant,
      req({ input: ['inline'], sourceUrl: 'https://example.com/doc' }),
      signal()
    )
    assert.deepEqual([...embeddedInput], ['inline', 'DOC-BODY'])
  })

  test('streams the sourceUrl body under a byte cap and aborts before buffering it whole', async ({
    assert,
  }) => {
    // A hostile public host (past the SSRF pin) returns an effectively unbounded
    // body. The fetch must be streamed and aborted the moment the running total
    // crosses ingestionMaxBytes, never buffered whole, so the worker cannot OOM.
    let pulls = 0
    let cancelled = false
    const oneKib = new Uint8Array(1024)
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulls++
        controller.enqueue(oneKib)
      },
      cancel() {
        cancelled = true
      },
    })
    const h = harness({
      fetch: async () => new Response(body, { status: 200 }),
      config: { ingestionMaxBytes: 4096 } as never,
    })
    await assert.rejects(
      () =>
        new EmbeddingIngestionService(h.deps).ingest(
          tenant,
          req({ input: [], sourceUrl: 'https://public.example/huge' }),
          signal()
        ),
      /ingestionMaxBytes/
    )
    assert.isTrue(cancelled, 'the stream was cancelled, freeing the socket')
    assert.isBelow(pulls, 16, 'aborted near the cap, did not drain the unbounded body')
    // Nothing was reserved or embedded: the refusal is before any spend.
    assert.notInclude(h.events, 'reserve')
    assert.notInclude(h.events, 'embed')
  })

  test('fetches the document streamed and time-bounded (no unbounded buffer, no hung upstream)', async ({
    assert,
  }) => {
    let seen: SafeFetchOptions | undefined
    const h = harness({
      fetch: async (_url, opts) => {
        seen = opts
        return new Response('DOC', { status: 200 })
      },
      config: { ingestionTimeoutMs: 4321 } as never,
    })
    await new EmbeddingIngestionService(h.deps).ingest(
      tenant,
      req({ input: ['x'], sourceUrl: 'https://public.example/doc' }),
      signal()
    )
    assert.equal(seen?.streaming, true, 'streamed, so the body is never buffered whole')
    assert.equal(seen?.timeoutMs, 4321, 'time-bounded, so a hung upstream cannot pin a worker')
  })

  test('folds the model into the dedup hash: the same content under a different model is a distinct key', async ({
    assert,
  }) => {
    const hashByModel: Record<string, string> = {}
    const store = {
      async insert(
        _t: unknown,
        _source: string,
        chunks: Array<{ model: string; contentHash: string }>
      ) {
        hashByModel[chunks[0]!.model] = chunks[0]!.contentHash
        return { ids: ['id'], inserted: 1 }
      },
    } as unknown as VectorStoreService
    const providerFor = (model: string): AIEmbeddingProviderContract => ({
      name: 'p',
      capabilities: { embedding: true },
      async verifyConfig() {},
      async embed(r) {
        return { embeddings: r.input.map(() => [1, 2, 3, 4]), model, dimension: 4, tokens: 1 }
      },
    })
    const body = req({ input: ['identical content'] })
    await new EmbeddingIngestionService(
      harness({ store, provider: providerFor('model-a') }).deps
    ).ingest(tenant, body, signal())
    await new EmbeddingIngestionService(
      harness({ store, provider: providerFor('model-b') }).deps
    ).ingest(tenant, body, signal())
    await new EmbeddingIngestionService(
      harness({ store, provider: providerFor('model-a') }).deps
    ).ingest(tenant, body, signal())

    // A model swap re-embed is a distinct row key (not a swallowed no-op), while a
    // re-embed under the SAME model keeps a stable key (idempotent).
    assert.notEqual(hashByModel['model-a'], hashByModel['model-b'])
    assert.match(hashByModel['model-a']!, /^[0-9a-f]{64}$/)
  })

  test('releases the reservation even when embedding fails, and counts the error', async ({
    assert,
  }) => {
    const provider: AIEmbeddingProviderContract = {
      name: 'p',
      capabilities: { embedding: true },
      async verifyConfig() {},
      async embed() {
        throw new Error('provider exploded')
      },
    }
    const h = harness({ provider })
    await assert.rejects(() =>
      new EmbeddingIngestionService(h.deps).ingest(tenant, req(), signal())
    )
    assert.include(h.events, 'reserve')
    assert.include(h.events, 'release')
    assert.notInclude(h.events, 'settle:42')
    assert.deepEqual(
      h.metrics.filter((m) => m[1] === 'ai_embedding_errors'),
      [['tenant-a', 'ai_embedding_errors', 1]]
    )
  })
})
