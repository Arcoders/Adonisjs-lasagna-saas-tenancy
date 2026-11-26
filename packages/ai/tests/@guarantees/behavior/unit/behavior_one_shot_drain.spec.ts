import { test } from '@japa/runner'
import { measure, type MeasuredFragment } from '../../../../src/stream/fragment_pipeline.js'
import {
  createOneShotCollector,
  oneShotStreamTarget,
  resolveOneShotChars,
  runOneShot,
} from '../../../../src/stream/one_shot.js'
import {
  DEFAULT_AI_MAX_ONE_SHOT_CHARS,
  MAX_AI_MAX_ONE_SHOT_CHARS,
} from '../../../../src/config/constants.js'
import type { StreamExtensionOptions } from '../../../../src/stream/stream_extension.js'
import type { StreamFragment } from '../../../../src/config/ai_provider_contract.js'
import {
  FakeQuota,
  codedError,
  fakeTenant,
  fragmentsProducer,
  makeService as service,
  testCircuitKey,
  testStreamTimeout,
} from '../../../helpers/stream_doubles.js'
import {
  carriesAnswer,
  FRAGMENT_CARRIERS,
  fragmentPayloadChars,
} from '../../../../src/config/fragment_chars.js'

function opts(overrides: Partial<StreamExtensionOptions> = {}): StreamExtensionOptions {
  return {
    label: 'ai.one_shot',
    tenant: fakeTenant,
    quota: 'aiTokens',
    worstCase: 100,
    timeoutMs: testStreamTimeout(),
    circuitKey: testCircuitKey,
    validateFragment: (m: MeasuredFragment) => m,
    ...overrides,
  }
}

test.group('one shot: draining a stream into an answer', () => {
  test('joins the fragments in order and reports what the call settled', async ({ assert }) => {
    const { svc, quota } = service()
    const fragments: StreamFragment[] = [
      { data: 'he', tokens: 2 },
      { data: 'llo', tokens: 3 },
    ]

    const result = await runOneShot({
      spine: svc,
      produce: fragmentsProducer(fragments),
      stream: opts(),
      target: oneShotStreamTarget({ from: 'nothing', reason: 'a unit spec with no request' }),
    })

    assert.deepEqual(result, {
      outcome: 'completed',
      text: 'hello',
      // EMPTY, AND IT IS A FIELD NOW, which is X1. The forced tool calls the GATE
      // admitted are the answer on the extract path, so they come back on the
      // outcome rather than being captured beside the gate by the producer. These
      // two fragments are prose, so there are none, and an exhaustive `deepEqual`
      // is what makes a reader notice the field exists at all.
      calls: [],
      tokensSettled: 5,
      fragments: 2,
      modelVersion: undefined,
      // Relayed from the spine. Undefined here because no governor is wired, which is
      // "nothing was metered" and not "nothing was spent"; the difference is the whole
      // reason this figure is reported rather than derived by the caller.
      spentMicros: undefined,
    })
    // The metering rail is the spine's, untouched: settle-after-write per fragment
    // plus the teardown settle, exactly as a streamed call does it.
    assert.deepEqual(quota.settles, [2, 5, 5])
    assert.equal(quota.releases, 1)
  })

  test('collects prose only: a control frame reaches the client and not the answer', async ({
    assert,
  }) => {
    const { svc } = service()
    const fragments: StreamFragment[] = [
      { data: '{"retrieved":1}', tokens: 0, event: 'sources' },
      { data: 'the answer', tokens: 4 },
      { data: 'calling a tool', tokens: 0, event: 'tool_call' },
    ]

    const result = await runOneShot({
      spine: svc,
      produce: fragmentsProducer(fragments),
      stream: opts(),
      target: oneShotStreamTarget({ from: 'nothing', reason: 'a unit spec with no request' }),
    })

    assert.equal(result.outcome, 'completed')
    if (result.outcome !== 'completed') return
    assert.equal(result.text, 'the answer')
    // All three were written: the allow-list decides what the ANSWER is, never
    // what the stream carries.
    assert.equal(result.fragments, 3)
  })

  test('a call that produced nothing is an empty answer, not a failure', async ({ assert }) => {
    const { svc } = service()
    const result = await runOneShot({
      spine: svc,
      produce: fragmentsProducer([]),
      stream: opts(),
      target: oneShotStreamTarget({ from: 'nothing', reason: 'a unit spec with no request' }),
    })
    assert.equal(result.outcome, 'completed')
    if (result.outcome === 'completed') assert.equal(result.text, '')
  })

  test('reports the model the provider said it ran', async ({ assert }) => {
    const { svc } = service()
    const result = await runOneShot({
      spine: svc,
      produce: fragmentsProducer([{ data: 'x', tokens: 1, modelVersion: 'dated-build-1' }]),
      stream: opts(),
      target: oneShotStreamTarget({ from: 'nothing', reason: 'a unit spec with no request' }),
    })
    assert.equal(result.outcome, 'completed')
    if (result.outcome === 'completed') assert.equal(result.modelVersion, 'dated-build-1')
  })
})

test.group('one shot: the total bound', () => {
  test('refuses the fragment that would cross the bound rather than growing past it', async ({
    assert,
  }) => {
    const { svc } = service()
    const fragments: StreamFragment[] = [
      { data: 'aaaa', tokens: 1 },
      { data: 'bbbb', tokens: 1 },
      { data: 'cccc', tokens: 1 },
    ]

    const result = await runOneShot({
      spine: svc,
      produce: fragmentsProducer(fragments),
      stream: opts(),
      maxResponseChars: 6,
      target: oneShotStreamTarget({ from: 'nothing', reason: 'a unit spec with no request' }),
    })

    assert.equal(result.outcome, 'aborted')
    if (result.outcome !== 'aborted') return
    // The spine's own refusal path, unchanged: a rejected fragment aborts the call.
    assert.equal(result.reason, 'fragment_rejected')
    assert.isTrue(result.overBound)
    // Never trimmed to the bound and never past it: the crossing fragment was
    // refused whole, so what was held is what had already been admitted.
    assert.equal(result.text, 'aaaa')
    assert.isBelow(result.text.length, 6)
  })

  test('an exactly-full answer is admitted; the bound is a ceiling, not a fence', async ({
    assert,
  }) => {
    const { svc } = service()
    const result = await runOneShot({
      spine: svc,
      produce: fragmentsProducer([{ data: 'abcdef', tokens: 1 }]),
      stream: opts(),
      maxResponseChars: 6,
      target: oneShotStreamTarget({ from: 'nothing', reason: 'a unit spec with no request' }),
    })
    assert.equal(result.outcome, 'completed')
    if (result.outcome === 'completed') assert.equal(result.text, 'abcdef')
  })

  test('a control frame is not charged against the bound', async ({ assert }) => {
    const { svc } = service()
    const fragments: StreamFragment[] = [
      { data: 'a very long provenance payload', tokens: 0, event: 'sources' },
      { data: 'short', tokens: 1 },
    ]
    const result = await runOneShot({
      spine: svc,
      produce: fragmentsProducer(fragments),
      stream: opts(),
      maxResponseChars: 8,
      target: oneShotStreamTarget({ from: 'nothing', reason: 'a unit spec with no request' }),
    })
    assert.equal(result.outcome, 'completed')
    if (result.outcome === 'completed') assert.equal(result.text, 'short')
  })

  test('a forced tool call over the total is refused whole, never trimmed', async ({ assert }) => {
    const { svc } = service()
    const fragments: StreamFragment[] = [
      {
        data: '',
        tokens: 0,
        event: 'tool_call',
        toolCall: { id: 'c1', name: 'extract', arguments: 'x'.repeat(9) },
      },
    ]
    const result = await runOneShot({
      spine: svc,
      produce: fragmentsProducer(fragments),
      stream: opts(),
      maxResponseChars: 8,
      target: oneShotStreamTarget({ from: 'nothing', reason: 'a unit spec with no request' }),
    })

    // C1 (D2-I1). A `tool_call` frame carries `data: ''`, so a total that measured
    // `data` charged an extraction's whole answer as ZERO characters and this ceiling
    // bounded nothing on the one path where the tool call IS the answer. The refusal is
    // whole rather than a trim, which is the collector's shipped posture and the reason
    // for it is the extract path: a trimmed extraction is a silently wrong object
    // rather than a visible failure.
    assert.equal(result.outcome, 'aborted')
    if (result.outcome === 'aborted') {
      assert.equal(result.reason, 'fragment_rejected')
      assert.isTrue(result.overBound, 'and the caller can tell its OWN bound from the gate')
    }
  })

  test('the answer-carrier decision is a table, so an unlisted host event is a miss', ({
    assert,
  }) => {
    // The direction the predicate this replaces could not express. `carriesAnswer` and
    // `fragmentPayloadChars` read ONE table over the reserved vocabulary, so the
    // question "is this part of the answer" and the question "how much of it is there"
    // cannot disagree, which they could while one was an inline disjunction at a reader
    // and the other was a field read at the same line.
    assert.isTrue(carriesAnswer({ data: 'hi', tokens: 1 }))
    assert.isTrue(carriesAnswer({ data: 'hi', tokens: 1, event: 'token' }))
    assert.isTrue(
      carriesAnswer({
        data: '',
        tokens: 0,
        event: 'tool_call',
        toolCall: { id: 'c', name: 'n', arguments: '{}' },
      })
    )
    for (const event of ['sources', 'tool_confirmation_required', 'usage', 'stop', 'error']) {
      assert.isFalse(carriesAnswer({ data: 'x'.repeat(50), tokens: 0, event }), event)
    }
    // A host's own event name is not in the vocabulary at all, and the ALLOW-list
    // posture makes that a miss rather than a refusal: a deny-list would make every
    // event added later part of the answer until somebody remembered otherwise.
    assert.isFalse(carriesAnswer({ data: 'x'.repeat(50), tokens: 0, event: 'host_thing' }))
    // And the hostile key, which is why the lookup goes through a `Set` rather than
    // through the object literal: `event` is a `string` a host provider controls.
    assert.isFalse(carriesAnswer({ data: 'x', tokens: 0, event: 'constructor' }))
    assert.isFalse(carriesAnswer({ data: 'x', tokens: 0, event: '__proto__' }))
  })

  test('the payload size is measured per carrier, and metadata is never answer text', ({
    assert,
  }) => {
    assert.equal(fragmentPayloadChars({ data: 'hello', tokens: 3 }), 5)
    assert.equal(
      fragmentPayloadChars({
        data: '',
        tokens: 0,
        event: 'tool_call',
        toolCall: { id: 'c', name: 'n', arguments: '{"a":1}' },
      }),
      7
    )
    // The one that was read as "this frame carries nothing": `tokens: 0` on a tool-call
    // frame is the generation COST, metered by the usage fragment, and the interface's
    // own docblock gave that zero as the reason the second carrier did not count.
    assert.equal(FRAGMENT_CARRIERS.tokens.kind, 'metadata')
    assert.equal(FRAGMENT_CARRIERS.data.kind, 'payload')
    assert.equal(FRAGMENT_CARRIERS.toolCall.kind, 'payload')
    // A `tool_call` frame with no carrier is unreachable through `measure` and is
    // handled rather than asserted away, because the alternative is a cast and a cast
    // is the one thing the brand cannot survive.
    assert.equal(fragmentPayloadChars({ data: '', tokens: 0, event: 'tool_call' }), 0)
  })

  test('resolveOneShotChars falls back and clamps toward strictness', ({ assert }) => {
    assert.equal(resolveOneShotChars(undefined), DEFAULT_AI_MAX_ONE_SHOT_CHARS)
    assert.equal(resolveOneShotChars(0), DEFAULT_AI_MAX_ONE_SHOT_CHARS)
    assert.equal(resolveOneShotChars(-1), DEFAULT_AI_MAX_ONE_SHOT_CHARS)
    assert.equal(resolveOneShotChars(1.5), DEFAULT_AI_MAX_ONE_SHOT_CHARS)
    assert.equal(resolveOneShotChars(1_000), 1_000)
    assert.equal(resolveOneShotChars(MAX_AI_MAX_ONE_SHOT_CHARS * 4), MAX_AI_MAX_ONE_SHOT_CHARS)
  })
})

test.group("one shot: the caller's gate keeps its say", () => {
  test('a fragment the output gate rejects aborts the call and is not collected', async ({
    assert,
  }) => {
    const { svc } = service()
    const result = await runOneShot({
      spine: svc,
      produce: fragmentsProducer([
        { data: 'fine', tokens: 1 },
        { data: 'leaking', tokens: 1 },
      ]),
      stream: opts({ validateFragment: (m) => (m.payload === 'leaking' ? null : m) }),
      target: oneShotStreamTarget({ from: 'nothing', reason: 'a unit spec with no request' }),
    })

    assert.equal(result.outcome, 'aborted')
    if (result.outcome !== 'aborted') return
    assert.equal(result.reason, 'fragment_rejected')
    // Not this module's bound. A caller has to be able to tell the two apart:
    // one is "the model wrote more than we hold", the other is "the gate caught a leak".
    assert.isFalse(result.overBound)
    assert.equal(result.text, 'fine')
  })

  test('a redacted fragment is collected as redacted, so the body matches the stream', async ({
    assert,
  }) => {
    const { svc } = service()
    const result = await runOneShot({
      spine: svc,
      produce: fragmentsProducer([{ data: 'card 4111111111111111', tokens: 1 }]),
      stream: opts({
        validateFragment: (m) => ({ ...m, payload: m.payload.replace(/\d/g, '*') }),
      }),
      target: oneShotStreamTarget({ from: 'nothing', reason: 'a unit spec with no request' }),
    })
    assert.equal(result.outcome, 'completed')
    if (result.outcome === 'completed') assert.equal(result.text, 'card ****************')
  })

  test('the collector runs the inner gate exactly once per fragment', ({ assert }) => {
    let calls = 0
    const collector = createOneShotCollector({
      validateFragment: (m) => {
        calls += 1
        return m
      },
      maxChars: 10,
    })
    collector.validateFragment(measure({ data: 'ab', tokens: 1 }))
    collector.validateFragment(measure({ data: 'cd', tokens: 1 }))
    assert.equal(calls, 2)
    assert.equal(collector.text(), 'abcd')
    assert.isFalse(collector.exceeded)
  })
})

test.group('one shot: refusals and the socket', () => {
  test('a pre-flight refusal comes back with its code and no answer', async ({ assert }) => {
    const quota = new FakeQuota()
    quota.reserveError = codedError('E_TENANT_QUOTA_EXCEEDED')
    const { svc } = service(quota)

    const result = await runOneShot({
      spine: svc,
      produce: fragmentsProducer([{ data: 'never dialed', tokens: 1 }]),
      stream: opts(),
      target: oneShotStreamTarget({ from: 'nothing', reason: 'a unit spec with no request' }),
    })

    assert.deepEqual(result, {
      outcome: 'failed_preflight',
      error: 'over_budget',
      spentMicros: undefined,
    })
  })

  test('the discarding target commits nothing to a socket and releases no latch it does not own', async ({
    assert,
  }) => {
    // THIS CASE ASSERTED THE OPPOSITE UNTIL X7, and the reversal is the invariant
    // rather than a relaxation. The target took a thunk and the spine disposed
    // whatever that thunk returned, so this case pinned `disposed === true`. The
    // `request` arm hands back the SCOPE's signal with a no-op dispose, because the
    // scope owns that latch and releases it from the one place that owns the whole
    // request: the routing seam, the reference gate and the predicate gate all read
    // the same scope AFTER the stream ends, so a target that released it would detach
    // a listener three later stages still depend on.
    let released = false
    const hostOwned = new AbortController()
    const scope = {
      get signal() {
        return hostOwned.signal
      },
      release: () => {
        released = true
      },
    }
    const target = oneShotStreamTarget({ from: 'request', scope })
    const { svc } = service()

    const result = await runOneShot({
      spine: svc,
      produce: fragmentsProducer([{ data: 'body', tokens: 1 }]),
      stream: opts(),
      target,
    })

    assert.equal(result.outcome, 'completed')
    assert.isFalse(released, 'the one-shot target must not release the request-owned latch')
    assert.isFalse(hostOwned.signal.aborted, 'and must not abort it either')
    // The sink swallows every frame and never reports backpressure, so the spine's
    // writer never waits on a drain that would not come.
    assert.isTrue(target.sink.write('id: 1\nevent: token\ndata: body\n\n'))
  })

  test('a client that hangs up stops the call, exactly as it does for a stream', async ({
    assert,
  }) => {
    const hangUp = new AbortController()
    hangUp.abort()
    // Through the `request` arm, which is the shape the extract controller uses: the
    // signal is read off the scope when the spine asks for it, not captured up front.
    const target = oneShotStreamTarget({ from: 'request', scope: hangUp })
    const { svc } = service()

    const result = await runOneShot({
      spine: svc,
      produce: fragmentsProducer([{ data: 'unread', tokens: 1 }]),
      stream: opts(),
      target,
    })

    assert.equal(result.outcome, 'aborted')
    if (result.outcome === 'aborted') assert.equal(result.reason, 'client_disconnect')
  })

  test('a target with no request wired never aborts on its own, and is now explicit', async ({
    assert,
  }) => {
    // THIS CASE USED TO ASSERT AN ESCAPE HATCH THAT THE ONLY PRODUCTION CALLER TOOK,
    // and it took it by saying nothing at TWO levels. `runOneShot` had
    // `options.target ?? oneShotStreamTarget()` and the factory's own parameter was
    // optional with a never-firing controller behind it, so the extract controller
    // passed nothing and a client hang-up mid-extraction stopped the provider call in
    // exactly no deployment. X1 made `target` required and X7 made the factory's
    // parameter required, so what this case pins now is a caller DELIBERATELY choosing
    // a signal that never fires, in a vocabulary where that choice has a name and has
    // to carry a reason. A spec legitimately wants it; a request path does not, and
    // `check-ai-one-shot-disconnect.mjs` is what keeps `packages/ai/src` out of it.
    const { svc } = service()
    const result = await runOneShot({
      spine: svc,
      produce: fragmentsProducer([{ data: 'x', tokens: 1 }]),
      stream: opts(),
      target: oneShotStreamTarget({ from: 'nothing', reason: 'a unit spec with no request' }),
    })
    assert.equal(result.outcome, 'completed')
  })
})
