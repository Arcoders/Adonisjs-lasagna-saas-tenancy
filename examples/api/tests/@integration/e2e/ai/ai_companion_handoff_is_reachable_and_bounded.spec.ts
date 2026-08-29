import { test } from '@japa/runner'
import { randomUUID } from 'node:crypto'
import { createInstalledTenant, dropAllTenants } from '../_helpers.js'

/**
 * The companion handoff over real HTTP, which is the only place its central claim is
 * even expressible.
 *
 * Every unit spec for this feature runs against a fake HTTP context, so all of them
 * would stay green in a build where the route was never mounted, or was mounted
 * INSIDE the guarded group. That second one is the whole reason `routes.ts` was
 * restructured: the phone carries no session, no auth header and no principal, and
 * Adonis route groups have no exclusion API, so the only shape available is to
 * declare this one route outside the group with its own chain. If that ever silently
 * reverts, the symptom is a 401 where a 403 belongs — a feature that fails for
 * exactly the callers it exists for, in a way no unit spec can see.
 *
 * Delivery is not asserted here and that is deliberate rather than a gap. The desk's
 * stream holds open until a payload lands, and the pairing token only exists inside
 * its first frame; a client that returns the body once the response completes cannot
 * read that frame and then act on it. The store-and-bus half is proved against real
 * Redis in the satellite's own integration and fault tiers. What is proved HERE is
 * the mount: who can reach the route, in what order it refuses, and on what.
 */

/** A well-formed pairing token that was never minted. Shape passes; the claim will not. */
const UNMINTED_TOKEN = `aicp1.${'a'.repeat(64)}`
const PNG_BASE64 = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]).toString(
  'base64'
)

function phoneHeaders(tenantId: string, sessionId: string, token = UNMINTED_TOKEN) {
  return {
    'x-tenant-id': tenantId,
    'x-ai-companion-token': token,
    'x-ai-companion-session': sessionId,
    'content-type': 'image/png',
  }
}

test.group('AI e2e — the companion handoff is reachable and bounded', (group) => {
  group.setup(async () => {
    await dropAllTenants()
    return async () => {
      await dropAllTenants()
    }
  })

  test('an anonymous caller reaches the route and is refused by the TOKEN, not by auth', async ({
    client,
    assert,
  }) => {
    const t = await createInstalledTenant(client)

    // No `x-ai-user`, no session, no auth of any kind: exactly what a phone that just
    // scanned a QR code sends. The refusal has to come from the pairing token.
    const res = await client
      .post('/ai/companion/handoff')
      .headers(phoneHeaders(t.id, randomUUID()))
      .json({ data: PNG_BASE64 })

    res.assertStatus(403)
    assert.equal(
      res.body()?.error,
      'companion_token_invalid',
      'the handoff answered on something other than the token, so the request never ' +
        'reached the controller'
    )

    // And it reached the controller without running the group's chain. This app puts
    // a marker header on that chain precisely so the split is visible: while both
    // chains happen to be the same middleware, "declared outside the group" and
    // "declared inside it" look identical from every response, and an assertion that
    // cannot tell them apart is not holding the property.
    assert.isUndefined(
      res.header('x-demo-ai-group-chain'),
      'the handoff ran the guarded group chain, which means it is no longer declared ' +
        'outside the group and a real phone would be answered by middleware it cannot satisfy'
    )
  })

  test("the desktop's own route DOES run the guarded chain", async ({ client, assert }) => {
    const t = await createInstalledTenant(client)

    // The other side of the same marker, and the reason the case above means
    // anything: a marker that never appeared on ANY route would make that assertion
    // pass for free.
    const res = await client.post('/ai/companion').headers({ 'x-tenant-id': t.id }).json({})

    assert.equal(
      res.header('x-demo-ai-group-chain'),
      '1',
      'the desktop stream is not running the group chain either, so the marker proves nothing'
    )
  })

  test('a malformed token costs nothing: it never reaches the limiter', async ({
    client,
    assert,
  }) => {
    const t = await createInstalledTenant(client)
    const sessionId = randomUUID()

    // The cheapest check there is, and it runs first on purpose: a header of the
    // wrong shape is not "a token that did not resolve", and no tenant has been
    // resolved yet to attribute anything to.
    const malformed: number[] = []
    for (let i = 0; i < 10; i++) {
      const res = await client
        .post('/ai/companion/handoff')
        .headers(phoneHeaders(t.id, sessionId, 'not-a-token'))
        .json({ data: PNG_BASE64 })
      malformed.push(res.status())
    }
    assert.deepEqual(
      [...new Set(malformed)],
      [403],
      `ten malformed attempts must all be a flat 403; saw ${malformed.join(', ')}`
    )

    // And here is the half that makes the above mean something rather than just
    // "403 happens to come out": ten attempts is well past the four-per-minute bound,
    // so a well-formed attempt on the SAME session id must still be judged on its
    // token. If the bucket had been consumed, this would be a 429.
    const wellFormed = await client
      .post('/ai/companion/handoff')
      .headers(phoneHeaders(t.id, sessionId))
      .json({ data: PNG_BASE64 })
    assert.equal(
      wellFormed.status(),
      403,
      'the syntactic refusals spent the session budget, so a real phone can be locked ' +
        'out by anybody sending rubbish at its session id'
    )
  })

  test('the rate limit runs BEFORE the token is judged', async ({ client, assert }) => {
    const t = await createInstalledTenant(client)
    // One session id for every attempt, because the limiter is keyed on the session
    // rather than on the caller: the caller is anonymous, so anything derived from
    // them is theirs to vary.
    const sessionId = randomUUID()
    const statuses: number[] = []

    // `handoffPerMinute` is 4 in this app's config. The fifth has to be a 429, and it
    // has to be a 429 rather than another 403: the token-invalid guard is the
    // detection control the whole "the token travels in a QR code" argument rests on,
    // and an alarm an anonymous caller can hold down forever is not a detection
    // control. Ordering is the property; the number is just what makes it reachable.
    for (let i = 0; i < 6; i++) {
      const res = await client
        .post('/ai/companion/handoff')
        .headers(phoneHeaders(t.id, sessionId))
        .json({ data: PNG_BASE64 })
      statuses.push(res.status())
    }

    assert.include(statuses, 429, `expected the limiter to bite; saw ${statuses.join(', ')}`)
    assert.equal(statuses[0], 403, 'the first attempt was limited before it was ever judged')
  })

  test('the desktop side is behind the guard, and refuses a request with no principal', async ({
    client,
    assert,
  }) => {
    const t = await createInstalledTenant(client)

    // The other half of the split. This route IS inside the group, and unlike chat a
    // null principal refuses outright rather than degrading: a session is bound to
    // (tenant, principal), so there is nothing to bind one to.
    const res = await client.post('/ai/companion').headers({ 'x-tenant-id': t.id }).json({})

    res.assertStatus(403)
    assert.equal(res.body()?.error?.code ?? res.body()?.error, 'companion_denied')
  })

  test('a session handle that does not verify is refused without opening a stream', async ({
    client,
    assert,
  }) => {
    const t = await createInstalledTenant(client)

    // Both halves of the handle are demanded, so a bare session id lifted from an
    // access log resolves to nothing. It refuses before any stream is opened, which
    // is why this case can be awaited at all.
    const res = await client
      .post('/ai/companion')
      .headers({ 'x-tenant-id': t.id, 'x-ai-user': 'user-a' })
      .json({ handle: `${randomUUID()}.${'0'.repeat(64)}` })

    res.assertStatus(400)
    assert.equal(res.body()?.error?.code ?? res.body()?.error, 'companion_session_invalid')
  })
})
