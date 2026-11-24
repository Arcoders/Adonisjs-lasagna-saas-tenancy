import { test } from '@japa/runner'
import { settledLike, heldReservation } from '../../../helpers/quota_holds.js'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'
import type { LimitOutcome, QuotaReservation, SettleOutcome } from '@adonisjs-lasagna/sol/metering'
import EmbeddingIngestionService, {
  type EmbeddingIngestionDeps,
} from '../../../../src/retrieval/embedding_ingestion_service.js'
import type VectorStoreService from '../../../../src/retrieval/vector_store_service.js'
import type { AIEmbeddingProviderContract } from '../../../../src/config/ai_embedding_contract.js'
import type { AiConfig } from '../../../../src/config/define_config.js'
import { testCircuit } from '../../../helpers/stream_doubles.js'

/**
 * The two halves of the offload's money and the fetch that sits between them.
 *
 * Three properties are load-bearing and each is easy to get backwards:
 *
 * The submit-time currency estimate is over `ingestionMaxBytes`, not over the
 * document, because the document is not in hand yet. That is the conservative
 * direction and the only safe one: `settle` clamps to its reservation, so an
 * under-estimate would stop RECORDING spend past the hold and the budget would read
 * healthy while it was being blown. A tenant is gated on what the fetch is allowed
 * to cost, and the worker settles down to what it did cost.
 *
 * The fetch happens in the JOB, so the SSRF pin is evaluated then. Nothing about
 * the resolution is carried from submit, which is the difference between a pin and
 * a decoration.
 *
 * The re-gate in the job can refuse, and a refusal must give the money back rather
 * than embedding something nobody agreed to pay for.
 */

/** A parent that never aborts, so the price book is bounded by its own deadline alone. */
const NEVER = new AbortController().signal

const tenant = { id: 'tenant-a' } as unknown as TenantModelContract
const signal = () => new AbortController().signal

const INGESTION_MAX_BYTES = 40_000
/** A price the host might plausibly write. Test data, never a real vendor number. */
const PRICE = { inputMicrosPerKToken: 8, outputMicrosPerKToken: 0 }

const costConfig = (over: Record<string, unknown> = {}) =>
  ({
    cost: {
      currency: 'USD',
      priceBook: () => PRICE,
      ...over,
    },
  }) as unknown as AiConfig

interface Harness {
  events: string[]
  reserved: Array<{ quota: string; worstCase: number }>
  settled: Array<{ quota: string; used: number }>
  fetched: string[]
  deps: EmbeddingIngestionDeps
}

function harness(
  over: Partial<EmbeddingIngestionDeps> = {},
  document = 'D'.repeat(4_000)
): Harness {
  const events: string[] = []
  const reserved: Array<{ quota: string; worstCase: number }> = []
  const settled: Array<{ quota: string; used: number }> = []
  const fetched: string[] = []

  const provider: AIEmbeddingProviderContract = {
    name: 'mock-embedding',
    capabilities: { embedding: true },
    async verifyConfig() {},
    async embed(req) {
      events.push('embed')
      return {
        embeddings: req.input.map(() => [1, 2, 3, 4]),
        model: 'm',
        dimension: 4,
        tokens: 100,
      }
    },
  }

  const store = {
    async insert(_t: unknown, _source: string, chunks: unknown[]) {
      events.push(`insert:${chunks.length}`)
      return { ids: chunks.map((_c, i) => `id-${i}`), inserted: chunks.length }
    },
  } as unknown as VectorStoreService

  const quota: EmbeddingIngestionDeps['quota'] = {
    async reserve(_t, q, worstCase) {
      events.push(`reserve:${q}`)
      reserved.push({ quota: q, worstCase })
      // THE ENGINE'S REAL PRECONDITION, AND THE REASON THIS SPEC COULD NOT EXIST BEFORE Q2. This
      // fake used to accept any `worstCase` including zero and always answer a populated handle,
      // so the whole suite was green against a confirmed critical: `reserveForOffload` reserved
      // without the precondition its two siblings restated, and the engine refuses a hold of zero
      // with an UNTYPED `Error`, which this service classifies as `rate_limit_unavailable`, a
      // retryable 503 on every async ingest to a zero-priced model for ever. A fake that cannot
      // refuse is a fake that pins the defect rather than measuring it.
      if (!(Math.floor(worstCase) > 0)) {
        throw new Error(`reserve: worstCase must be a positive integer, got ${worstCase}`)
      }
      return heldReservation({
        id: `res-${q}`,
        tenantId: tenant.id,
        quota: q,
        period: '2026-07-28',
        worstCase,
        ttlMs: 60,
        operatorCeiling: true,
      })
    },
    async settle(r, used): Promise<SettleOutcome> {
      events.push(`settle:${r.quota}`)
      settled.push({ quota: r.quota, used })
      return settledLike(r, used)
    },
    async release(r) {
      events.push(`release:${r.quota}`)
      return 0
    },
    async getLimit(): Promise<LimitOutcome> {
      return { kind: 'unlimited' }
    },
  }

  const deps: EmbeddingIngestionDeps = {
    store,
    provider,
    quota,
    circuit: testCircuit(),
    fetch: async (url) => {
      fetched.push(url)
      events.push('fetch')
      return new Response(document, { status: 200 })
    },
    emitMetric: () => {},
    config: {
      ingestionMaxBytes: INGESTION_MAX_BYTES,
      // Named so the gate has something to price. An embedding request usually names
      // no model, and the gate refuses an unnameable one rather than asking the price
      // book about the empty string.
      defaultModel: 'mock-embedding-v1',
    } as EmbeddingIngestionDeps['config'],
    aiConfig: undefined,
    ...over,
  }
  return { events, reserved, settled, fetched, deps }
}

const runRequest = {
  source: 'doc-1',
  sourceUrl: 'https://example.test/doc.txt',
  metadata: { k: 'v' },
  actorHash: 'a'.repeat(64),
}

/** A price that is a PRICE and not the absence of one: a self-hosted model costing nothing. */
const FREE_PRICE = { inputMicrosPerKToken: 0, outputMicrosPerKToken: 0 }

test.group('security: a zero-priced model is admitted rather than refused for ever', () => {
  test('a free model places no currency hold and still reserves its tokens', async ({ assert }) => {
    // Q2's behavioural half. `reserveForOffload` was the one of the three estimate-to-reserve
    // implementations with no precondition, so it handed the engine a hold of zero, which the
    // engine refuses by throwing an untyped `Error`. The result was a permanent 503 naming the rate
    // limiter on a host whose only mistake was pricing a self-hosted endpoint at nothing, which is
    // a price rather than the absence of one and is what `hasCostToHold`'s docblock has always
    // said. The mint carries the precondition now, so there is no second place it can be missing
    // from.
    const h = harness()
    const svc = new EmbeddingIngestionService({
      ...h.deps,
      aiConfig: costConfig({ priceBook: () => FREE_PRICE }),
    })

    const holds = await svc.reserveForOffload(tenant, { model: 'embed-1' }, NEVER)

    assert.isNull(holds.costReservation, 'a plan with no money to hold places no hold')
    assert.isNotNull(holds.tokenReservation, 'the token hold is still placed')
    assert.deepEqual(
      h.reserved.map((row) => row.quota),
      ['aiTokens'],
      'exactly one reserve reached the engine, and it was the token one'
    )
  })

  test('a priced model still places both holds, money first', async ({ assert }) => {
    // The other direction, so the case above cannot be satisfied by never holding currency.
    const h = harness()
    const svc = new EmbeddingIngestionService({ ...h.deps, aiConfig: costConfig() })

    const holds = await svc.reserveForOffload(tenant, { model: 'embed-1' }, NEVER)

    assert.isNotNull(holds.costReservation)
    assert.deepEqual(
      h.reserved.map((row) => row.quota),
      ['aiCostMicros', 'aiTokens'],
      'the money is reserved before the tokens, so an over-budget refusal holds no tokens'
    )
  })
})

test.group('security: the offload reserves at submit, against the configured ceiling', () => {
  test('the currency hold is priced from ingestionMaxBytes, not from a guess at the document', async ({
    assert,
  }) => {
    const h = harness({ aiConfig: costConfig() })
    const holds = await new EmbeddingIngestionService(h.deps).reserveForOffload(tenant, {}, NEVER)

    // 40_000 chars / 4 chars-per-token = 10_000 tokens, at 8 micros per 1000.
    assert.equal(holds.costReservation?.worstCase, 80)
    /**
     * REWRITTEN BY Q3 (D5-I3), AND THIS CASE IS WHERE THE DEFECT READ MOST PLAINLY.
     *
     * It asserted 512 here, under a comment calling the figure "exact rather than a bound:
     * a sourceUrl ingest resolves to exactly one chunk (the drained document)". Both halves of
     * that sentence are true and the conclusion does not follow: the drained document IS the
     * chunk, so the chunk is `ingestionMaxBytes` long, not `maxChunkChars` long, and a per-chunk
     * constant of 512 stood in for forty thousand characters. The line above it, in this same
     * case, prices exactly 10_000 tokens for the same submit. Two halves of ONE reservation,
     * twenty-fold apart, asserted as correct side by side.
     *
     * They read the same bound and the same divisor now, which is the whole of Q3's title, and
     * the two numbers in this case are the same number arrived at twice.
     */
    assert.equal(holds.tokenReservation.worstCase, 10_000)
    // Money first, tokens second, matching the inline path and the streaming spine.
    assert.deepEqual(h.events, ['reserve:aiCostMicros', 'reserve:aiTokens'])
    assert.notInclude(h.events, 'fetch')
    assert.notInclude(h.events, 'embed')
  })

  test('nothing is fetched or embedded at submit time', async ({ assert }) => {
    const h = harness()
    await new EmbeddingIngestionService(h.deps).reserveForOffload(tenant, {}, NEVER)
    assert.deepEqual(h.fetched, [])
  })

  test('a token reserve that fails gives the currency hold straight back', async ({ assert }) => {
    const h = harness({ aiConfig: costConfig() })
    const original = h.deps.quota.reserve.bind(h.deps.quota)
    h.deps.quota.reserve = async (t, q, worst) => {
      if (q === 'aiTokens')
        throw Object.assign(new Error('nope'), { code: 'E_TENANT_QUOTA_EXCEEDED' })
      return original(t, q, worst)
    }

    await assert.rejects(() =>
      new EmbeddingIngestionService(h.deps).reserveForOffload(tenant, {}, NEVER)
    )
    assert.include(h.events, 'release:aiCostMicros')
  })

  test('an unpriced model refuses the submit before either hold is placed', async ({ assert }) => {
    const h = harness({ aiConfig: costConfig({ priceBook: () => null }) })
    await assert.rejects(
      () =>
        new EmbeddingIngestionService(h.deps).reserveForOffload(
          tenant,
          { model: 'unpriced' },
          NEVER
        ),
      /cannot be metered/
    )
    assert.deepEqual(h.events, [])
  })
})

test.group('security: the offload fetches and settles in the job', () => {
  test('the document is fetched in the job and both holds settle from what it cost', async ({
    assert,
  }) => {
    const h = harness({ aiConfig: costConfig() })
    const service = new EmbeddingIngestionService(h.deps)
    const holds = await service.reserveForOffload(tenant, {}, NEVER)
    h.events.length = 0

    const result = await service.runOffloaded(tenant, runRequest, holds, signal())

    assert.equal(result.inserted, 1)
    assert.deepEqual(h.fetched, ['https://example.test/doc.txt'])
    assert.deepEqual(h.events, [
      'fetch',
      'embed',
      'insert:1',
      'settle:aiTokens',
      'release:aiTokens',
      'settle:aiCostMicros',
      'release:aiCostMicros',
    ])
    // The currency settles from the provider's REPORTED tokens over the REAL
    // document, which is well under the ceiling the submit held.
    assert.deepEqual(h.settled, [
      { quota: 'aiTokens', used: 100 },
      { quota: 'aiCostMicros', used: 1 },
    ])
  })

  test('a price that moved while the job was queued is refused, with the holds released', async ({
    assert,
  }) => {
    // What the second cost gate is actually for. It can never refuse on SIZE (the
    // real document cannot exceed the byte cap the submit priced against), but the
    // price book is host code and a job can sit in a queue for a while. Repricing
    // upward past the per-request cap between submit and run refuses rather than
    // embedding at a rate nobody agreed to.
    let calls = 0
    const h = harness({
      aiConfig: costConfig({
        maxRequestMicros: 200,
        priceBook: () => {
          calls += 1
          return calls === 1 ? PRICE : { inputMicrosPerKToken: 400, outputMicrosPerKToken: 0 }
        },
      }),
    })
    const service = new EmbeddingIngestionService(h.deps)
    const holds = await service.reserveForOffload(tenant, {}, NEVER)
    h.events.length = 0

    await assert.rejects(
      () => service.runOffloaded(tenant, runRequest, holds, signal()),
      /exceeds the per-request cap/
    )
    assert.notInclude(h.events, 'embed')
    assert.include(h.events, 'release:aiTokens')
    assert.include(h.events, 'release:aiCostMicros')
  })

  test('a blocked document URL fails the job without embedding anything', async ({ assert }) => {
    const h = harness({
      fetch: async () => new Response('nope', { status: 403 }),
    })
    const service = new EmbeddingIngestionService(h.deps)
    const holds = await service.reserveForOffload(tenant, {}, NEVER)
    h.events.length = 0

    await assert.rejects(
      () => service.runOffloaded(tenant, runRequest, holds, signal()),
      /document fetch returned HTTP 403/
    )
    assert.notInclude(h.events, 'embed')
    assert.include(h.events, 'release:aiTokens')
  })

  test('releaseOffloadHolds gives back both holds for a submit that never queued', async ({
    assert,
  }) => {
    const h = harness({ aiConfig: costConfig() })
    const service = new EmbeddingIngestionService(h.deps)
    const holds = await service.reserveForOffload(tenant, {}, NEVER)
    h.events.length = 0

    await service.releaseOffloadHolds(holds)

    assert.deepEqual(h.events, ['release:aiTokens', 'release:aiCostMicros'])
  })
})
