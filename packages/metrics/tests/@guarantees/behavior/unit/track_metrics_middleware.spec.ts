import { test } from '@japa/runner'
import { setConfig } from '@adonisjs-lasagna/sol'
import { buildTestTenant } from '@adonisjs-lasagna/sol/testing'
import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'
import type { RowScopeBound, TenantModelContract } from '@adonisjs-lasagna/sol/types'
import {
  TrackMetricsMiddleware,
  type TrackMetricsOptions,
} from '../../../../src/middleware/track_metrics_middleware.js'
import { MetricsService } from '../../../../src/metrics_service.js'
import { InMemoryCounterStore } from '../../../../src/in_memory_counter_store.js'
import { flushBuiltInCounters } from '../../../../src/flusher.js'
import type { FlushTenancy, MetricCounterDrain } from '../../../../src/types.js'

/**
 * The witness for wave 10's `track_metrics_middleware` row, landed on 2026-12-10 as `rewritten`
 * for `docblock-rewrite`, `kernel-api` and `satellite-api`. It is the last row the metrics
 * satellite owed.
 *
 * WHAT IT IS FOR, and the first group is the reason this file exists rather than three assertions
 * about a fake. The row's decision was where the built-in counters get written, and what it landed
 * is `MetricsService.emitBuiltIn` over a closed vocabulary of three names. The drain that reads
 * those counters back, `flushBuiltInCounters`, landed two days earlier and maps a counter name to
 * a COLUMN of `tenant_metrics` by comparing a key segment it parses by position against three
 * string literals of its own. Nothing compiles those two halves against each other, and deriving
 * the drain's three literals from the vocabulary would mean editing a landed row whose body rule 1
 * of `scripts/check-satellite-carried-diff.mjs` reverses to its frozen blob. So the agreement is
 * held HERE, by writing through the middleware and reading back through the drain, and the row the
 * flush produces is what ties the key shape, the prefix, the three names and the three columns
 * together in one assertion.
 *
 * WHAT THE PLANTS WERE, because a guard nobody has watched fail is not a guard. Six were made and
 * five went red at once: `builtInKey` built with `CUSTOM_METRIC_PREFIX`, which is the counter
 * written where the OTHER drain would read it and this one never looks; the byte count dropped
 * from the bandwidth call, so a counter of 1 stood in for 1024 bytes; the attribution's two legs
 * reversed, which attributes a chain deployment's request to whatever a client-controlled header
 * says; the `?? resolveTenantId(ctx.request)` fallback deleted, which silently stops recording on
 * every route that resolves a tenant without entering a scope; and the `try`/`catch` inside the
 * `finally` removed, which lets a metrics backend error break the request it was measuring.
 *
 * AND THE SIXTH SURVIVED, WHICH IS THE MOST USEFUL THING IN THIS FILE. It replaced this
 * middleware's `guardedSafeIdentifier(tenantId, 'metric tenant id')` with an absence check, so a
 * colon-carrying id runs the whole recording path, and every assertion stayed GREEN: the sink's
 * own `isSafeIdentifier` drop catches it one layer down, so "no key was written" is true whichever
 * layer dropped it, and a witness asserting only that holds the service's control while reading
 * like the middleware's. The two are not the same control. The service's drop warns; the
 * middleware's call AUDITS a present-but-unsafe id by tripping `guard.tenant_identifier`, and sol
 * publishes that counter from no entry, so this file cannot read it at all. What it can see is
 * that the sink is never even resolved, which is the counter on the harness below, and that is
 * what finally moved under the plant.
 *
 * WHAT IT CANNOT WITNESS, named rather than implied. It never opens Redis or PostgreSQL: that the
 * real store writes the key it is handed is the adapter's subject, and that one tenant's row is
 * admitted under that tenant's claim is the flusher row's, held in its own spec. It drives the
 * three `protected` hooks the frozen body already carried, so what it asserts about attribution is
 * the ORDER of the two legs and not sol's resolver chain, which is sol's own subject. And it says
 * nothing about how a host registers the middleware, because that is a line in the host's kernel.
 */

/** The spec's resolver, which is the second leg of the attribution. */
function headerResolver() {
  return {
    name: 'spec-header',
    // The number is sol's `RESOLVER_CONTRACT_VERSION`, which lives in `src/identity/` and is
    // published by no entry, so a host declares the literal and so does this fake. Without it the
    // registry warns on every build, which is the warning telling the truth: a resolver that
    // declares no version is a resolver nothing can check against the surface it was built for.
    contractVersion: 2,
    trust: 'client' as const,
    resolve(request: { header(name: string): string | undefined }) {
      const id = request.header('x-tenant-id')
      return id ? ({ type: 'id', tenantId: id } as const) : undefined
    },
    resolveSync(request: { header(name: string): string | undefined }) {
      const id = request.header('x-tenant-id')
      return id ? ({ type: 'id', tenantId: id } as const) : undefined
    },
  }
}

/**
 * The context, cast to the published type rather than to `any`, so a member a later edit starts
 * reading that this fake does not carry is a compile error here. The middleware reads exactly
 * three things off it: the response status, the `content-length` header and, through
 * `resolveTenantId`, the request.
 */
function contextFor(
  options: { status?: number; contentLength?: unknown; tenantHeader?: string } = {}
): HttpContext {
  return {
    request: {
      header: (name: string) => (name === 'x-tenant-id' ? options.tenantHeader : undefined),
    },
    response: {
      getStatus: () => options.status ?? 200,
      getHeader: (name: string) => (name === 'content-length' ? options.contentLength : undefined),
    },
  } as unknown as HttpContext
}

const OK: NextFn = (async () => {}) as unknown as NextFn

/**
 * The middleware with its three hooks driven. They are the frozen body's own seams, which is why
 * this file needs no booted app: `isTestEnv` is the short circuit, `currentTenantId` is the first
 * leg of the attribution and `getMetrics` is where the container would be asked.
 */
class Harness extends TrackMetricsMiddleware {
  /**
   * How many times the sink was asked for, which is the ONE thing the attribution guard buys that
   * a satellite spec can see. `MetricsService.emitBuiltIn` drops an unsafe id too, so a witness
   * asserting only that no key was written is green whichever of the two layers dropped it: that
   * is measured, by a plant that replaced this middleware's `guardedSafeIdentifier` with an
   * absence check and left every assertion green. What the middleware's guard buys over the
   * service's is a `guard.tenant_identifier` trip, whose counter sol publishes from no entry, and
   * that the sink is never even resolved. The second half is this counter.
   */
  resolved = 0

  constructor(
    readonly service: MetricsService,
    readonly scopeTenantId: string | undefined = undefined,
    readonly inTest = false
  ) {
    super()
  }

  protected override isTestEnv(): boolean {
    return this.inTest
  }

  protected override currentTenantId(): string | undefined {
    return this.scopeTenantId
  }

  protected override async getMetrics(): Promise<MetricsService> {
    this.resolved += 1
    return this.service
  }
}

const AT = new Date('2026-12-10T09:30:00.000Z')
const PERIOD = '2026-12-10'

function sinkOver(store: InMemoryCounterStore): MetricsService {
  return new MetricsService({ store, now: () => AT, onWarn: () => {} })
}

/** The drain over whatever the store holds, which is what makes this a round trip. */
function drainOver(store: InMemoryCounterStore): MetricCounterDrain {
  return {
    async scan(_cursor, ...args) {
      const pattern = String(args[1] ?? '')
      const re = new RegExp(
        `^${pattern
          .split('*')
          .map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
          .join('[^:]*')}$`
      )
      return ['0', store.keys().filter((k) => re.test(k))]
    },
    async mget(...wanted) {
      return wanted.map((k) => {
        const value = store.read(k)
        return value === undefined ? null : String(value)
      })
    },
  }
}

type Row = Record<string, unknown>

function tenancyOver(known: readonly string[], rows: Row[]): FlushTenancy {
  return {
    async tenants(ids) {
      return ids
        .filter((id) => known.includes(id))
        .map((id) => buildTestTenant({ id }) as TenantModelContract)
    },
    async write(tenant, fn) {
      const chain = {
        withSchema: () => chain,
        table: () => chain,
        insert: (inserted: Row[]) => {
          rows.push(...inserted)
          return chain
        },
        onConflict: () => chain,
        merge: () => chain,
        then: (resolve: (value: unknown) => unknown) => Promise.resolve(undefined).then(resolve),
      }
      // The brand is a `unique symbol` sol declares and does not export, so a bound is a cast by
      // construction, and it is cast to the PUBLISHED type so a member the flusher starts reading
      // is a compile error here.
      const bound = {
        plane: 'backoffice',
        tenantId: tenant.id,
        transaction: { insertQuery: () => chain },
      } as unknown as RowScopeBound<'backoffice'>
      await fn(bound)
    },
  }
}

/**
 * Write through the middleware, then read back through the drain, and answer the row.
 *
 * `scopeTenantId` CARRIES NO DEFAULT, and that is a repair rather than a style. It had one, and
 * passing `undefined` for the two cases whose whole subject is that no scope was entered reached
 * the default instead, so both read `tenant-a` and the fallback leg was never exercised: the
 * absence conflated with a value, inside the witness written to hold exactly that distinction one
 * layer down.
 */
async function roundTrip(
  options: { status?: number; contentLength?: unknown; tenantHeader?: string },
  scopeTenantId: string | undefined,
  middlewareOptions: TrackMetricsOptions = {}
): Promise<{ rows: Row[]; keys: string[]; resolved: number }> {
  const store = new InMemoryCounterStore()
  const harness = new Harness(sinkOver(store), scopeTenantId)
  await harness.handle(contextFor(options), OK, middlewareOptions)

  const rows: Row[] = []
  await flushBuiltInCounters(drainOver(store), tenancyOver(['tenant-a', 'tenant-b'], rows), PERIOD)
  return { rows, keys: store.keys(), resolved: harness.resolved }
}

test.group('metrics | the middleware writes the counters the drain reads back', (group) => {
  group.each.setup(() => {
    setConfig({ backofficeSchemaName: 'backoffice', resolverChain: [headerResolver()] } as never)
  })

  test('one request, one error and the bandwidth reach the three columns of one row', async ({
    assert,
  }) => {
    const { rows, keys } = await roundTrip({ status: 503, contentLength: '1024' }, 'tenant-a')

    assert.deepEqual(keys.toSorted(), [
      `metrics:tenant-a:${PERIOD}:bandwidth`,
      `metrics:tenant-a:${PERIOD}:errors`,
      `metrics:tenant-a:${PERIOD}:requests`,
    ])
    assert.deepEqual(rows, [
      {
        tenant_id: 'tenant-a',
        period: PERIOD,
        request_count: 1,
        error_count: 1,
        bandwidth_bytes: 1024,
      },
    ])
  })

  test('a 2xx response counts a request and no error', async ({ assert }) => {
    const { rows } = await roundTrip({ status: 204, contentLength: '12' }, 'tenant-a')

    assert.deepEqual(rows, [
      {
        tenant_id: 'tenant-a',
        period: PERIOD,
        request_count: 1,
        error_count: 0,
        bandwidth_bytes: 12,
      },
    ])
  })

  test('errorThreshold lowers which responses count as errors', async ({ assert }) => {
    const { rows } = await roundTrip({ status: 404 }, 'tenant-a', { errorThreshold: 400 })

    assert.equal(rows[0]?.error_count, 1)
  })

  test('a streamed or unparseable content-length writes no bandwidth counter', async ({
    assert,
  }) => {
    for (const contentLength of [undefined, 'chunked', '0', '-5', '1.5']) {
      const { keys, rows } = await roundTrip({ contentLength }, 'tenant-a')

      assert.notInclude(keys, `metrics:tenant-a:${PERIOD}:bandwidth`)
      assert.equal(rows[0]?.bandwidth_bytes, 0)
    }
  })
})

test.group('metrics | the middleware attributes the counter it writes', (group) => {
  group.each.setup(() => {
    setConfig({ backofficeSchemaName: 'backoffice', resolverChain: [headerResolver()] } as never)
  })

  test("the entered scope's tenant wins over the request's header", async ({ assert }) => {
    const { keys } = await roundTrip({ tenantHeader: 'tenant-b' }, 'tenant-a')

    assert.deepEqual(keys, [`metrics:tenant-a:${PERIOD}:requests`])
  })

  test('with no scope entered it falls back to the resolver chain', async ({ assert }) => {
    const { keys, rows } = await roundTrip({ tenantHeader: 'tenant-b' }, undefined)

    assert.deepEqual(keys, [`metrics:tenant-b:${PERIOD}:requests`])
    assert.equal(rows[0]?.tenant_id, 'tenant-b')
  })

  test('an id that is not a safe identifier does not even reach the sink', async ({ assert }) => {
    const unsafe = await roundTrip({}, 'victim:2026-12-10:requests')

    // The sink is never asked for, which is the half of this guard a satellite spec can see. The
    // two assertions below it hold either way, because `emitBuiltIn` drops an unsafe id too.
    assert.equal(unsafe.resolved, 0)
    assert.deepEqual(unsafe.keys, [])
    assert.deepEqual(unsafe.rows, [])

    // And the counter above is not vacuous: a safe id does resolve the sink.
    const safe = await roundTrip({}, 'tenant-a')
    assert.equal(safe.resolved, 1)
  })

  test('a route with no tenant at all records nothing and resolves nothing', async ({ assert }) => {
    const { keys, resolved } = await roundTrip({}, undefined)

    assert.deepEqual(keys, [])
    assert.equal(resolved, 0)
  })
})

test.group('metrics | recording never decides whether the request lives', () => {
  test('a metrics backend error is swallowed and the response still returns', async ({
    assert,
  }) => {
    const refusing = {
      async emitBuiltIn(): Promise<void> {
        throw new Error('the store is down')
      },
    } as unknown as MetricsService
    let ran = false
    const next = (async () => {
      ran = true
    }) as unknown as NextFn

    await new Harness(refusing, 'tenant-a').handle(contextFor({}), next, {})

    assert.isTrue(ran)
  })

  test("the downstream handler's own error propagates, and the counters are still recorded", async ({
    assert,
  }) => {
    const store = new InMemoryCounterStore()
    const harness = new Harness(sinkOver(store), 'tenant-a')
    const boom = (async () => {
      throw new Error('the handler threw')
    }) as unknown as NextFn

    await assert.rejects(
      () => harness.handle(contextFor({ status: 500 }), boom, {}),
      'the handler threw'
    )
    assert.deepEqual(store.keys().toSorted(), [
      `metrics:tenant-a:${PERIOD}:errors`,
      `metrics:tenant-a:${PERIOD}:requests`,
    ])
  })

  test('under app.inTest it records nothing, and bypassInTestEnv false opts back in', async ({
    assert,
  }) => {
    const bypassed = new InMemoryCounterStore()
    await new Harness(sinkOver(bypassed), 'tenant-a', true).handle(contextFor({}), OK, {})
    assert.deepEqual(bypassed.keys(), [])

    const optedIn = new InMemoryCounterStore()
    await new Harness(sinkOver(optedIn), 'tenant-a', true).handle(contextFor({}), OK, {
      bypassInTestEnv: false,
    })
    assert.deepEqual(optedIn.keys(), [`metrics:tenant-a:${PERIOD}:requests`])
  })
})
