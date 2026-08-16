import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import app from '@adonisjs/core/services/app'
import { resetAiProviderCircuit } from '@adonisjs-lasagna/ai/testing'
import { createInstalledTenant, dropAllTenants } from '../_helpers.js'
import { BROWNOUT_MARKER } from '#app/ai/brownout_mock_provider'

/**
 * The provider-health breaker over the real HTTP stack (Wave 7).
 *
 * The unit specs prove the state machine and the chaos tier proves it against the real
 * deadline. What only this tier can show is what an operator actually sees: a run of
 * failing requests, then a refusal that arrives as a 503 with a `Retry-After` instead of
 * yet another doomed call to the vendor, with the whole tenancy middleware chain, real
 * Redis and real Postgres in the path.
 *
 * The demo's mock provider fails on a marker prompt (see `BrownoutMockAIProvider`),
 * because a stack with no network has nothing to unplug. `config.ai.providerCircuit` is
 * tuned small here so a run fits inside the demo's own 5-per-minute rate limit; the shape
 * is identical to production's defaults.
 *
 * One thing to know when reading this: the circuit is keyed on the CREDENTIAL, and the
 * demo has exactly one, so every tenant here shares one circuit. That is the design, not
 * a test artefact (a shared operator key is meant to aggregate observations). It is why
 * the healthy control runs FIRST, and why the trip and the recovery are one test rather
 * than two that would silently depend on each other's leftovers.
 *
 * Self-skips unless pgvector is present, like the other AI e2e.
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

test.group('AI e2e — the provider circuit opens and refuses (W7)', (group) => {
  group.setup(async () => {
    ready = await pgvectorReady()
    await dropAllTenants()
    // The breaker is a process-wide Map keyed on the credential fingerprint, and this
    // demo has one credential, so every AI spec that ran before this group left its
    // successes inside the same window. A rate over a window is exactly the thing that
    // history moves: alone, four failures trip it; after its neighbours they do not, and
    // the group's result becomes a property of the run order. Reset makes the window this
    // group's own. Teardown resets too, because a group that fails partway through leaves
    // the circuit OPEN for whatever runs next.
    await resetAiProviderCircuit(app)
    return async () => {
      await resetAiProviderCircuit(app)
      await dropAllTenants()
    }
  })

  test('a healthy provider is never refused, so the breaker is not simply always on', async ({
    client,
    assert,
  }) => {
    // The anti-vacuity control, and it runs first on purpose: every assertion in the
    // next test would still pass on a gateway that just refused everything.
    const t = await createInstalledTenant(client)

    for (let i = 0; i < 4; i++) {
      const ok = await client
        .post('/ai/chat')
        .headers(H(t.id, 'user-healthy'))
        .json({ messages: [{ role: 'user', content: `ordinary question ${i}` }] })
      assert.equal(ok.status(), 200)
    }
  }).skip(() => !ready, 'pgvector not available; runs in CI on pgvector/pgvector:pg16')

  test('a run of provider failures opens the circuit, refuses 503 with a Retry-After, then recovers', async ({
    client,
    assert,
  }) => {
    const t = await createInstalledTenant(client)

    // Keep sending failing requests until the gateway stops dialing. The exact count is
    // deliberately not asserted: the circuit is shared, so the healthy control above left
    // successes in the same window, and a rate over a window is precisely the thing whose
    // trip point depends on recent history. What must hold is the SHAPE: real provider
    // failures first, then a refusal that is ours.
    const codes: (string | undefined)[] = []
    let refused: Awaited<ReturnType<typeof client.post>> | undefined
    for (let i = 0; i < 4 && !refused; i++) {
      const response = await client
        .post('/ai/chat')
        .headers(H(t.id, 'user-brownout'))
        .json({ messages: [{ role: 'user', content: `${BROWNOUT_MARKER} attempt ${i}` }] })
      assert.equal(response.status(), 503)
      codes.push(response.body()?.error)
      if (response.body()?.error === 'provider_circuit_open') refused = response
    }

    assert.include(
      codes,
      'provider_unavailable',
      'the provider really did fail; the breaker is not answering for a healthy vendor'
    )
    assert.isDefined(refused, 'the breaker must stop dialing a provider that keeps failing')
    // The distinct code is how an operator tells "our breaker held the door" apart from
    // "the vendor fell over", and the header is what a client is supposed to act on.
    assert.equal(codes.at(-1), 'provider_circuit_open')
    const retryAfter = Number(refused!.header('retry-after'))
    assert.isAbove(retryAfter, 0, 'a refusal that knows when it will stop must say so')
    assert.isAtMost(retryAfter, 2)

    // Ride out the (deliberately short) open window, then let one probe through. A fresh
    // tenant carries the probe: the circuit is shared across them by design, while the
    // demo's request rate limit is per tenant, and this leg is about the breaker.
    await new Promise((resolve) => setTimeout(resolve, 2_100))
    const probeTenant = await createInstalledTenant(client)

    const recovered = await client
      .post('/ai/chat')
      .headers(H(probeTenant.id, 'user-recovered'))
      .json({ messages: [{ role: 'user', content: 'are we back' }] })

    assert.equal(recovered.status(), 200, 'the half-open probe found a healthy provider')
  }).skip(() => !ready, 'pgvector not available; runs in CI on pgvector/pgvector:pg16')
})
