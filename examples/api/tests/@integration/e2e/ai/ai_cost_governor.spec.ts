import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { createInstalledTenant, dropAllTenants, waitFor } from '../_helpers.js'

/**
 * The currency cost governor over the real HTTP gateway.
 *
 * Everything below is proven in unit tests already; what this tier adds is that the whole
 * stack agrees. The gate runs on the assembled prompt inside the controller, the hold
 * lands on real Redis through the kernel's quota rail, the refusal carries its pinned
 * status through the framework's renderer, and the budget a client reads back through
 * `GET /ai/budget` is the same number the reserve enforced on. A unit test can prove each
 * of those separately and still leave them disagreeing.
 *
 * The demo prices only `mock-small` (see `config.ai.cost.priceBook`), so a request naming
 * any other model is the unpriced case without needing a second provider.
 *
 * Note the rate limit: `config.ai.rateLimit` is 5 per 60s per (tenant, key), so each test
 * uses its own tenant and stays well inside it. `GET /ai/budget` consumes no rate-limit
 * hit at all, deliberately, so a client can poll it to pace itself.
 */
let ready = false

async function pgvectorReady(): Promise<boolean> {
  try {
    const r = await db
      .connection('public')
      .rawQuery(`SELECT 1 FROM pg_extension WHERE extname = 'vector'`)
    return (r.rows ?? []).length > 0
  } catch {
    return false
  }
}

const H = (id: string, user: string) => ({ 'x-tenant-id': id, 'x-ai-user': user })

test.group('AI e2e — the currency cost governor (Wave 8)', (group) => {
  group.setup(async () => {
    ready = await pgvectorReady()
    await dropAllTenants()
    return async () => {
      await dropAllTenants()
    }
  })

  test('a priced request streams and reports the remaining budget to the client', async ({
    client,
    assert,
  }) => {
    // `free` on purpose: this test asserts that plan's budget, and the helper hands
    // out `pro` by default because the rest of the e2e tree needs its 10_000
    // apiCallsPerDay. Asking for the plan here is cheaper than making every other
    // spec live inside free's 50.
    const t = await createInstalledTenant(client, { plan: 'free' })

    const res = await client
      .post('/ai/chat')
      .headers(H(t.id, 'user-cost-a'))
      .json({ messages: [{ role: 'user', content: 'what is the refund policy' }] })

    assert.equal(res.status(), 200, 'a priced model streams normally')
    const remaining = res.header('x-ai-budget-remaining')
    assert.isDefined(remaining, 'the client is told where it stands, not left to guess')
    assert.isTrue(Number.isInteger(Number(remaining)), 'the header is integer micros')
    assert.isAtMost(Number(remaining), 5_000, 'and it is inside the free plan budget')
  }).skip(() => !ready, 'pgvector not available; runs in CI on pgvector/pgvector:pg16')

  test('an unpriced model is refused 402 before anything is reserved', async ({
    client,
    assert,
  }) => {
    // The decision the whole governor rests on. Admitting a model the price book does not
    // cover would meter it at nothing: the request succeeds, the tenant is charged nothing
    // internally, and the spend surfaces a month later on the vendor invoice.
    const t = await createInstalledTenant(client)

    const res = await client
      .post('/ai/chat')
      .headers(H(t.id, 'user-cost-b'))
      .json({
        model: 'some-model-nobody-priced',
        messages: [{ role: 'user', content: 'hello' }],
      })

    assert.equal(res.status(), 402)
    assert.equal(res.body()?.error, 'cost_price_unknown')
    assert.isUndefined(res.header('content-type')?.includes('text/event-stream') || undefined)
  }).skip(() => !ready, 'pgvector not available; runs in CI on pgvector/pgvector:pg16')

  test('a request over the per-request cap is refused 402 cost_cap_exceeded', async ({
    client,
    assert,
  }) => {
    // The cap bounds ONE request, which the per-day budget cannot: a single call asking
    // for an enormous maxTokens is a policy-compliant way to spend a whole day's budget.
    const t = await createInstalledTenant(client)

    const res = await client
      .post('/ai/chat')
      .headers(H(t.id, 'user-cost-c'))
      .json({
        // maxTokens is clamped by config.ai.maxTokens, so the prompt side is what pushes
        // the estimate over the cap. The cap is derived from the worst case those same
        // bounds admit (config/multitenancy.ts), which is the only way this assertion can
        // be reachable at all: a cap picked above that ceiling refuses nothing, and this
        // request is the ceiling.
        messages: [{ role: 'user', content: 'x'.repeat(31_000) }],
      })

    assert.equal(res.status(), 402)
    assert.equal(res.body()?.error, 'cost_cap_exceeded')
  }).skip(() => !ready, 'pgvector not available; runs in CI on pgvector/pgvector:pg16')

  test('GET /ai/budget reports the same position the reserve enforces on', async ({
    client,
    assert,
  }) => {
    // A budget you cannot inspect is a budget you cannot trust. This reads the same keys
    // the rail holds against, so the answer cannot drift from the enforcement.
    // `free` for the same reason as the first test: the numbers asserted are that plan's.
    const t = await createInstalledTenant(client, { plan: 'free' })

    const before = await client.get('/ai/budget').headers(H(t.id, 'user-cost-d'))
    assert.equal(before.status(), 200)
    assert.equal(before.body()?.currency, 'DEMO')
    assert.equal(before.body()?.limit, 5_000, 'the free plan budget')
    assert.equal(before.body()?.softThreshold, 2_500, 'at the configured 0.5 ratio')
    const spentBefore = Number(before.body()?.spent)

    await client
      .post('/ai/chat')
      .headers(H(t.id, 'user-cost-d'))
      .json({ messages: [{ role: 'user', content: 'a priced question' }] })

    const after = await client.get('/ai/budget').headers(H(t.id, 'user-cost-d'))
    assert.isAbove(
      Number(after.body()?.spent),
      spentBefore,
      'a completed stream settles real micros against the tenant budget'
    )
    assert.equal(
      Number(after.body()?.limit) - Number(after.body()?.spent),
      Number(after.body()?.remaining),
      'remaining is derived from the same limit and spend, never reported independently'
    )
  }).skip(() => !ready, 'pgvector not available; runs in CI on pgvector/pgvector:pg16')

  test('the audit row records what the request was estimated at and what it settled at', async ({
    client,
    assert,
  }) => {
    // The gap between the two is the only after-the-fact evidence that the estimator is
    // calibrated for this host's traffic, which is what makes a clamp diagnosable rather
    // than a mystery.
    const t = await createInstalledTenant(client)

    await client
      .post('/ai/chat')
      .headers(H(t.id, 'user-cost-e'))
      .json({ messages: [{ role: 'user', content: 'audit me' }] })

    // The settled row is written when the stream is reconciled, which is AFTER the last
    // byte reaches the client: reading straight off the response saw the intent row and
    // the settled one about fifty milliseconds later, so a bare query here is a race that
    // reports "the governor never settled" whenever the machine is quick.
    type AuditRow = {
      outcome: string
      estimated_cost_micros: string | number | null
      actual_cost_micros: string | number | null
    }
    const audit = await waitFor(
      async () => {
        const rows = await db.connection('public').rawQuery(
          `SELECT outcome, estimated_cost_micros, actual_cost_micros
               FROM backoffice.ai_audit_logs
              WHERE tenant_id = ? AND op = 'chat'
              ORDER BY seq ASC`,
          [t.id]
        )
        const found = (rows.rows ?? []) as AuditRow[]
        return found.some((row) => row.outcome === 'completed') ? found : null
      },
      { description: 'the settled audit row for the chat that just streamed' }
    )

    const intent = audit.find((row) => row.outcome === 'intent')
    const completed = audit.find((row) => row.outcome === 'completed')
    assert.isDefined(intent, 'the durable intent row is written before the effect')
    assert.isDefined(completed, 'and the settled row after it')
    assert.isAbove(
      Number(intent!.estimated_cost_micros),
      0,
      'the intent row carries what was authorized'
    )
    assert.isNotNull(completed!.actual_cost_micros, 'the settled row carries what it cost')
    assert.isAtMost(
      Number(completed!.actual_cost_micros),
      Number(intent!.estimated_cost_micros),
      'the settled figure never exceeds the hold it was taken against'
    )
  }).skip(() => !ready, 'pgvector not available; runs in CI on pgvector/pgvector:pg16')
})
