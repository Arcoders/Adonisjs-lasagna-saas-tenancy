import { test } from '@japa/runner'
import { aiCompanionBusMetric, aiCompanionSessionMetric } from '../../../../src/config/constants.js'
import type { AiConfig } from '../../../../src/config/define_config.js'
import {
  companionUserMac,
  deriveAiCompanionMacKey,
  mintCompanionSession,
  mintCompanionStreamId,
} from '../../../../src/companion/companion_token.js'
import {
  COMPANION_APP_KEY,
  COMPANION_TENANT,
  PNG_BASE64,
  attachAndHangUp,
  attachContext,
  companionConfig,
  companionHarness,
  handoffContext,
  openCompanionSession,
  waitUntil,
  sseFrames,
} from '../../../helpers/companion_doubles.js'
import { companionChannel } from '../../../../src/companion/companion_session.js'

/**
 * What a desktop actually sees over the life of a companion session: opening one,
 * losing the connection, coming back, and finding the document waiting.
 *
 * The two properties worth stating up front, because both are deliberate and both
 * look like bugs until the reason is read.
 *
 * A RESUME CARRIES NO NEW TOKEN. Minting a second pairing token for a live session
 * would leave two write capabilities alive at once: each passes its own burn, so the
 * second phone to post silently overwrites the first one's document, and the record
 * holds nothing that could revoke the earlier one. A desktop that has genuinely lost
 * its token opens a new session, which costs one request.
 *
 * DELIVERY IS AT-LEAST-ONCE, ON PURPOSE. Every ambiguous case re-emits rather than
 * reasoning about what the last connection managed to write to a socket that is now
 * gone. That is why the frame carries `rev`: SSE ids count frames on ONE connection,
 * so two connections stamp the same document with different ids and a client
 * de-duplicating on the id would render it twice.
 */

test.group('behavior: a companion session opens, is resumed, and delivers', () => {
  test('opening a session hands the desktop three different things', async ({ assert }) => {
    const harness = companionHarness()
    const opened = await openCompanionSession(harness)

    assert.isString(opened.sessionId)
    assert.isString(opened.token)
    // The handle is `<sessionId>.<mac>` and the phone never sees it. A bare session
    // id read out of one log line would otherwise be a read handle on somebody's
    // scanned document for anyone the deployment authenticates.
    assert.equal(opened.handle.split('.')[0], opened.sessionId)
    assert.notEqual(opened.handle, opened.sessionId)
    assert.notEqual(opened.token, opened.sessionId)
    assert.include(
      harness.metrics.map((metric) => metric.name),
      aiCompanionSessionMetric('opened')
    )
  })

  test('a resume re-emits the payload and mints no second token', async ({ assert }) => {
    const harness = companionHarness()
    const opened = await openCompanionSession(harness)

    const phone = handoffContext({
      token: opened.token,
      sessionId: opened.sessionId,
      data: PNG_BASE64,
    })
    await harness.controller.handoff(phone.ctx)
    assert.equal(phone.responseFacade.sentStatus, 202)

    // The desktop comes back. Its handle is all it kept, and the document is waiting.
    const resumed = attachContext({ handle: opened.handle, lastEventId: '7' })
    await attachAndHangUp(harness, resumed)

    const frames = sseFrames(resumed.res.output)
    assert.deepEqual(
      frames.map((frame) => frame.event),
      ['ready', 'payload'],
      'a resume that finds a payload delivers it without waiting for another heartbeat'
    )
    const ready = JSON.parse(frames[0]!.data)
    assert.equal(ready.sessionId, opened.sessionId)
    assert.isUndefined(ready.token, 'a resume mints no second write capability')

    const payload = JSON.parse(frames[1]!.data)
    assert.equal(payload.rev, 1, 'the client de-duplicates on rev, not on the SSE id')
    assert.equal(payload.mediaType, 'image/png')
    assert.equal(payload.data, PNG_BASE64)

    // And the ids continue from the cursor the client sent, so a reconnect never
    // reuses an id a previous connection already stamped.
    assert.include(resumed.res.output, 'id: 8')
    assert.include(
      harness.metrics.map((metric) => metric.name),
      aiCompanionSessionMetric('resumed')
    )
  })

  test('the same payload is re-emitted on every attach, however many times it takes', async ({
    assert,
  }) => {
    const harness = companionHarness()
    const opened = await openCompanionSession(harness)
    const phone = handoffContext({
      token: opened.token,
      sessionId: opened.sessionId,
      data: PNG_BASE64,
    })
    await harness.controller.handoff(phone.ctx)

    for (let attempt = 0; attempt < 3; attempt++) {
      const resumed = attachContext({ handle: opened.handle })
      await attachAndHangUp(harness, resumed)
      const frames = sseFrames(resumed.res.output)
      assert.deepEqual(
        frames.map((frame) => frame.event),
        ['ready', 'payload'],
        `attempt ${attempt} must deliver the document again rather than reason about the last socket`
      )
    }
  })

  test('a session that belongs to somebody else is refused, and an expired one is not a guard', async ({
    assert,
  }) => {
    const harness = companionHarness()
    const opened = await openCompanionSession(harness)

    // Same tenant, different person. The handle's MAC binds it to the principal that
    // opened the session, so it does not verify for anyone else.
    const other = companionHarness({
      redis: harness.redis,
      config: companionConfig({ resolvePrincipal: () => 'person-2' } as Partial<AiConfig>),
    })
    const stolen = attachContext({ handle: opened.handle })
    await other.controller.attach(stolen.ctx)
    assert.equal(stolen.responseFacade.sentStatus, 400)
    assert.deepEqual(stolen.responseFacade.sentBody, { error: 'companion_session_invalid' })

    // And once the session dies of its own TTL, the same handle is simply gone. Same
    // refusal to the client, and deliberately no guard event: expiry is ordinary
    // operation, and a guard that fires on the common case is a counter nobody reads.
    harness.redis.now += 400_000
    const late = attachContext({ handle: opened.handle })
    await harness.controller.attach(late.ctx)
    assert.equal(late.responseFacade.sentStatus, 400)
  })

  test('the record OWNER is checked too, not just the handle that names it', async ({ assert }) => {
    // The second fence, and it needs building deliberately because the first one
    // normally catches everything: a handle's MAC is bound to the principal, so a
    // stolen handle never reaches this comparison. That is exactly why it is worth a
    // test of its own. Without one, deleting the owner check leaves every companion
    // spec green, and the guard reason `owner_mismatch` names a state nothing proves.
    //
    // What it defends is a mistake in the derivation rather than an attack over the
    // wire: two principals whose MACs ever collide, a key rotated between the open and
    // the attach, a later change that lets a client name its own session id. In every
    // one of those a verifying handle would meet a record belonging to somebody else,
    // and the only thing standing between that and reading their document is this
    // comparison.
    const harness = companionHarness()
    const macKey = deriveAiCompanionMacKey(COMPANION_APP_KEY)
    const attacker = mintCompanionSession(macKey, {
      tenantId: COMPANION_TENANT.id,
      userMac: companionUserMac(macKey, COMPANION_TENANT.id, 'person-1'),
    })
    // The same session id, owned by somebody else entirely.
    //
    // The lease comes from the harness's own limiter over the harness's own Redis, which is P3:
    // `open` cannot be reached without an admission, and a literal `{ refresh, release }` is not a
    // `CompanionLease` because the brand key is a module-private `unique symbol`. Writing one out
    // here is the fabricated-lease mutant, and it fails `npm run gate -- ai`.
    const admission = await harness.limiter.acquire({
      tenantId: COMPANION_TENANT.id,
      userMac: companionUserMac(macKey, COMPANION_TENANT.id, 'the-victim'),
      streamId: mintCompanionStreamId(),
      cap: 8,
      leaseTtlMs: 45_000,
    })
    assert.isTrue(admission.ok, 'the harness limiter refused a lease at a cap of eight')
    if (!admission.ok) return
    await harness.store.open({
      tenantId: COMPANION_TENANT.id,
      sessionId: attacker.sessionId,
      tokenMac: attacker.tokenMac,
      owner: companionUserMac(macKey, COMPANION_TENANT.id, 'the-victim'),
      principalHash: 'b'.repeat(64),
      sessionTtlMs: 300_000,
      tokenTtlMs: 120_000,
      lease: admission.lease,
    })

    const fake = attachContext({ handle: attacker.handle })
    await harness.controller.attach(fake.ctx)

    assert.equal(fake.responseFacade.sentStatus, 400)
    assert.deepEqual(fake.responseFacade.sentBody, { error: 'companion_session_invalid' })
    assert.notInclude(fake.res.output, 'event: ready', 'no stream was ever opened')
  })

  test('a request with no principal is refused rather than served anonymously', async ({
    assert,
  }) => {
    const harness = companionHarness({
      config: companionConfig({ resolvePrincipal: () => null } as Partial<AiConfig>),
    })
    const fake = attachContext()
    await harness.controller.attach(fake.ctx)

    // Chat degrades to an anonymous stream when nobody can be resolved. This cannot:
    // the cap is per user and the session has an owner, so with no principal there is
    // no cap key and nobody to compare against on a reattach.
    assert.equal(fake.responseFacade.sentStatus, 403)
    assert.deepEqual(fake.responseFacade.sentBody, { error: 'companion_denied' })
  })

  test('a stream that ends with nothing delivered still writes a row that says so', async ({
    assert,
  }) => {
    const harness = companionHarness()
    await openCompanionSession(harness)

    const rows = harness.audit.rows.filter((row) => row.stage === 'delivery')
    assert.lengthOf(rows, 1)
    // `aborted` with a reason, not `completed`. The three companion stories are told
    // apart by these rows once the Redis state has aged out, and "the desktop went
    // away" and "nobody ever scanned" are different answers to the same question.
    assert.deepInclude(rows[0]!, { outcome: 'aborted', reason: 'disconnected', rev: 0 })
    assert.isString(rows[0]!.principalHash)
  })

  test('a resume whose payload flush rejects still writes exactly one delivery row', async ({
    assert,
  }) => {
    const harness = companionHarness()
    const opened = await openCompanionSession(harness)
    const phone = handoffContext({
      token: opened.token,
      sessionId: opened.sessionId,
      data: PNG_BASE64,
    })
    await harness.controller.handoff(phone.ctx)

    const before = harness.audit.rows.filter((row) => row.stage === 'delivery').length
    const resumed = attachContext({ handle: opened.handle })
    // The ready frame lands and the PAYLOAD flush is what dies, which is the case the
    // invariant names: the throw escapes `CompanionStreamRunner.run` after the
    // subscribe rather than before it, and nothing in the runner turns it into a
    // refusal because a dead socket is not an `AIException`.
    resumed.res.writeFailsAfter = 1
    resumed.res.writeError = new Error('EPIPE')

    // D2-I3(c2). The error still reaches the caller: the chain re-throws a non-refusal
    // and that is deliberate, because a bug dressed as a tidy JSON error is how a 500
    // gets mistaken for a policy decision. What changed is that it no longer leaves
    // NOTHING behind.
    await assert.rejects(() => harness.controller.attach(resumed.ctx as never))

    const rows = harness.audit.rows.filter((row) => row.stage === 'delivery')
    assert.lengthOf(
      rows.slice(before),
      1,
      '`#exitAttach` used to return on a non-AIException and write nothing at all, so the one ' +
        'failure a companion row exists for was the one it never recorded: the whole feature ' +
        'lives in Redis under a TTL of minutes, and once that passes there is no session, no ' +
        'payload and no attribution either'
    )
    assert.deepInclude(rows.at(-1)!, { outcome: 'aborted', reason: 'error', rev: 0 })
  })
})

test.group('behavior: the cap on live companion streams', () => {
  test('a principal at the cap is refused, and the refusal is counted', async ({ assert }) => {
    const harness = companionHarness({
      config: companionConfig({
        companion: { enabled: true, acknowledgeNoCompanionGate: true, maxStreamsPerUser: 1 },
      } as Partial<AiConfig>),
    })
    await openCompanionSession(harness, { holdLease: true })

    const second = attachContext()
    await harness.controller.attach(second.ctx)

    assert.equal(second.responseFacade.sentStatus, 429)
    assert.deepEqual(second.responseFacade.sentBody, { error: 'companion_too_many_streams' })
    assert.include(
      harness.metrics.map((metric) => metric.name),
      aiCompanionSessionMetric('refused')
    )
  })

  test('and the slot comes back when the stream that held it ends', async ({ assert }) => {
    // The other half, and it is what makes the cap a cap rather than a one-way ratchet.
    // A refused attempt also removes its own member before returning, so a client
    // retrying a 429 does not climb its own count until the lease window passes.
    const harness = companionHarness({
      config: companionConfig({
        companion: { enabled: true, acknowledgeNoCompanionGate: true, maxStreamsPerUser: 1 },
      } as Partial<AiConfig>),
    })
    await openCompanionSession(harness)

    const again = attachContext()
    await attachAndHangUp(harness, again)
    assert.isUndefined(again.responseFacade.sentStatus, 'the second stream was admitted')
    assert.include(again.res.output, 'event: ready')
  })
})

test.group('C7: a control documented as a latency optimisation must shorten the wait', () => {
  test('a published payload reaches the desktop without waiting for a heartbeat', async ({
    assert,
  }) => {
    // THE HONEST WEAK MECHANISM'S ONE CONTROL, and the invariant labels it as such: no type and
    // no scan can show that a listener shortens a wait, so this spec is the whole enforcement.
    //
    // The heartbeat is ten seconds here, which is what makes the case mean anything. The
    // listener used to set a flag that nothing read until the next tick, so on the shipped
    // default a scan announced the instant a phone posted still took up to fifteen seconds to
    // reach the desktop, while three docblocks in this feature called the bus a latency
    // optimisation. Before `wake()` this case cannot pass: there is no tick inside the window
    // it waits in.
    const harness = companionHarness({ config: companionConfig({ heartbeatMs: 10_000 }) })

    const desktop = attachContext()
    const running = harness.controller.attach(desktop.ctx as never)
    const opened = await waitUntil(() => desktop.res.output.includes('event: ready'))
    assert.isTrue(opened, 'the attach wrote its ready frame')
    const ready = JSON.parse(sseFrames(desktop.res.output)[0]!.data)

    // The phone posts. Its handoff publishes the new revision on the channel, which is the
    // announcement this case is about.
    const phone = handoffContext({
      token: ready.token,
      sessionId: ready.sessionId,
      data: PNG_BASE64,
    })
    await harness.controller.handoff(phone.ctx)
    assert.equal(phone.responseFacade.sentStatus, 202)

    const delivered = await waitUntil(() =>
      sseFrames(desktop.res.output).some((frame) => frame.event === 'payload')
    )
    assert.isTrue(
      delivered,
      'the announcement did the work. With a flag, nothing happens until the next tick, and ' +
        'the next tick is ten seconds away'
    )

    const payload = JSON.parse(
      sseFrames(desktop.res.output).find((frame) => frame.event === 'payload')!.data
    )
    assert.equal(payload.rev, 1)
    assert.equal(payload.data, PNG_BASE64)

    desktop.rawRequest.emitClose()
    await running
  })

  test('a read that finds what the channel never announced is COUNTED', async ({ assert }) => {
    // The other half of the split, and the reader that makes `announcedRev` not a knob. The
    // counter asks whether this pod's subscriber has quietly detached, which the shared
    // connection does on any reconnect: delivery still happens through the reconcile read, and
    // the count is how an operator learns it is happening on latency alone.
    //
    // A flag answered that question by RACING. Cleared at the top of the tick and set again by
    // any announcement, a publish landing mid-read suppressed a count that was legitimate.
    // Comparing the highest announcement to the revision the read actually found is the
    // question the counter is asking.
    const harness = companionHarness({ config: companionConfig({ heartbeatMs: 1 }) })

    const desktop = attachContext()
    const running = harness.controller.attach(desktop.ctx as never)
    assert.isTrue(await waitUntil(() => desktop.res.output.includes('event: ready')))
    const ready = JSON.parse(sseFrames(desktop.res.output)[0]!.data)

    // Drop the stream's listener, so the record changes with NO announcement reaching it. That
    // is the detached subscriber, modelled rather than described.
    // THE PRODUCTION HELPER AND NOT A SECOND SPELLING. A literal here would be a copy of the
    // channel format, and a copy that drifts makes this case unsubscribe from nothing and pass
    // for the wrong reason.
    await harness.redis.unsubscribe(companionChannel(COMPANION_TENANT.id, String(ready.sessionId)))
    const phone = handoffContext({
      token: ready.token,
      sessionId: ready.sessionId,
      data: PNG_BASE64,
    })
    await harness.controller.handoff(phone.ctx)

    assert.isTrue(
      await waitUntil(() =>
        sseFrames(desktop.res.output).some((frame) => frame.event === 'payload')
      ),
      'the reconcile read still delivers, which is why the bus is an optimisation and not the ' +
        'truth'
    )
    assert.include(
      harness.metrics.map((metric) => metric.name),
      aiCompanionBusMetric('reconciled'),
      'and the detached subscriber is a number rather than a feeling'
    )

    desktop.rawRequest.emitClose()
    await running
  })
})
