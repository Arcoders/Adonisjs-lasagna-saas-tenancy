import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { createInstalledTenant, dropAllTenants } from '../_helpers.js'

/**
 * Operation binding over the real HTTP stack (Wave 6).
 *
 * The unit specs prove the service refuses; this proves the gateway does, with
 * real Redis behind the cache and the full tenancy middleware chain in front. The
 * three cases that matter to a client author are all here: an honest retry still
 * replays for free, the same key with a changed prompt is a 422 rather than the
 * first answer, and a fresh key runs normally.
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

const H = (id: string, user: string, key: string) => ({
  'x-tenant-id': id,
  'x-ai-user': user,
  'idempotency-key': key,
})

test.group('AI e2e — idempotency binds to the operation (W6)', (group) => {
  group.setup(async () => {
    ready = await pgvectorReady()
    await dropAllTenants()
    return async () => {
      await dropAllTenants()
    }
  })

  test('the same key with a changed prompt is refused 422, never replayed', async ({
    client,
    assert,
  }) => {
    const t = await createInstalledTenant(client)
    const key = 'e2e-op-binding-1'

    const first = await client
      .post('/ai/chat')
      .headers(H(t.id, 'user-a', key))
      .json({ messages: [{ role: 'user', content: 'what is the refund policy' }] })
    assert.equal(first.status(), 200, 'the first request streams normally')

    // The honest retry: same key, same ask. This is what idempotency is FOR, so it
    // must keep working, and it must cost nothing.
    const replay = await client
      .post('/ai/chat')
      .headers(H(t.id, 'user-a', key))
      .json({ messages: [{ role: 'user', content: 'what is the refund policy' }] })
    assert.equal(replay.status(), 200)
    assert.equal(
      replay.header('x-ai-idempotent-replay'),
      '1',
      'the identical retry is served from the cache'
    )

    // The defect: same key, different question. Before Wave 6 this returned the
    // refund-policy answer with a 200 and a replay header, and nothing anywhere
    // recorded that the client had asked something else.
    const conflict = await client
      .post('/ai/chat')
      .headers(H(t.id, 'user-a', key))
      .json({ messages: [{ role: 'user', content: 'delete my account' }] })

    assert.equal(conflict.status(), 422, 'a reused key with a different ask is refused')
    assert.equal(conflict.body()?.error, 'idempotency_key_reused')
    assert.isUndefined(
      conflict.header('x-ai-idempotent-replay'),
      'a refusal must not look like a replay'
    )
  }).skip(() => !ready, 'pgvector not available; runs in CI on pgvector/pgvector:pg16')

  test('a fresh key for the new question runs normally', async ({ client, assert }) => {
    const t = await createInstalledTenant(client)

    await client
      .post('/ai/chat')
      .headers(H(t.id, 'user-b', 'e2e-op-binding-2a'))
      .json({ messages: [{ role: 'user', content: 'first question' }] })

    // The remedy the 422 message names: a new key, not a backoff.
    const second = await client
      .post('/ai/chat')
      .headers(H(t.id, 'user-b', 'e2e-op-binding-2b'))
      .json({ messages: [{ role: 'user', content: 'second question' }] })

    assert.equal(second.status(), 200)
    assert.isUndefined(second.header('x-ai-idempotent-replay'), 'a fresh key is never a replay')
  }).skip(() => !ready, 'pgvector not available; runs in CI on pgvector/pgvector:pg16')
})
