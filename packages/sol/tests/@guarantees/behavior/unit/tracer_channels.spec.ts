import { test } from '@japa/runner'
import diagnostics_channel from 'node:diagnostics_channel'
import {
  SOL_EVENT_CHANNELS,
  SOL_PUBLISHED_CHANNELS,
  SOL_TRACE_CHANNELS,
  type SolTraceChannel,
} from '../../../../src/contracts/tracer.js'
import { tracer } from '../../../../src/observability/tracer.js'

/**
 * CTR-02'S TRACER, WHICH HAD NO SPEC AT ALL BEFORE THIS FILE.
 *
 * `12-contracts.md` section 5 puts tracing first in the wave and says why: the defect it is about,
 * a second copy of the tracer silently losing every span, is invisible without a spec that asserts
 * a trace LEAVES. Measured here before writing one: nothing under `tests/` named `TelemetryService`
 * or `withSpan`, so the three call sites inside sol and the three in the only measured consumer ran
 * against a mechanism no case had ever observed.
 *
 * WHAT THIS TIER CAN AND CANNOT WITNESS, said plainly rather than left for a reader to infer. These
 * cases subscribe to the REAL `node:diagnostics_channel` and assert what a host's bridge would
 * receive, which is the whole of what sol promises: CTR-02 says the bridge to an exporter is the
 * host's. The acceptance criterion `12-contracts.md` section 6 opens with, a span reaching a real
 * OpenTelemetry exporter through the smallest bridge a host would write, is anchored at
 * `tests/@integration/fault_injection/span_reaches_exporter.spec.ts` and is NOT here, because this
 * package has no integration tier: the runner selects `@guarantees/**\/unit` and `@architecture/**`
 * only, and `auditSuite` refuses a spec no run selects, so a file at that path would make
 * `npm test` red rather than cover anything. The tier itself is wave 2's unfinished item (the
 * fixture application and the shared test kit), and that anchor stays in `anchor-debt.json` until it
 * exists. What is lost by its absence is the assertion that the context object survives a real
 * exporter's serialisation; what is kept is every claim this contract makes about publication.
 */

/** Collect what a subscriber receives on one tracing channel, and hand back the detach. */
function watchTrace(name: SolTraceChannel) {
  const seen: { phase: string; message: Record<string, unknown> }[] = []
  const handlers = {
    start(message: unknown) {
      seen.push({ phase: 'start', message: { ...(message as object) } })
    },
    asyncStart(message: unknown) {
      seen.push({ phase: 'asyncStart', message: { ...(message as object) } })
    },
    asyncEnd(message: unknown) {
      seen.push({ phase: 'asyncEnd', message: { ...(message as object) } })
    },
    error(message: unknown) {
      seen.push({ phase: 'error', message: { ...(message as object) } })
    },
  }
  const channel = diagnostics_channel.tracingChannel(name)
  channel.subscribe(handlers as never)
  return {
    seen,
    phases: () => seen.map((entry) => entry.phase),
    at: (phase: string) => seen.find((entry) => entry.phase === phase)?.message,
    detach: () => channel.unsubscribe(handlers as never),
  }
}

test.group("CTR-02: sol's tracer publishes on node:diagnostics_channel", () => {
  test('every declared tracing channel carries a wrapped call from start to asyncEnd', async ({
    assert,
  }) => {
    // THE TOTALITY IS WITNESSED BY RUNNING EVERY MEMBER and not by reading the array. The adapter
    // wires its channels in a `Record` keyed on `SOL_TRACE_CHANNELS`, so a member nobody wired
    // fails to compile there; what this case adds is that each wired channel actually publishes,
    // which a `Record` of the wrong objects would satisfy at compile time and fail here.
    for (const name of SOL_TRACE_CHANNELS) {
      const watcher = watchTrace(name)
      try {
        const answer = await tracer.withSpan(name, { 'tenant.id': 'acme' }, async () => 'done')
        assert.equal(answer, 'done')
        assert.deepEqual(watcher.phases(), ['start', 'asyncStart', 'asyncEnd'])
        assert.equal(watcher.at('start')?.['tenant.id'], 'acme')
      } finally {
        watcher.detach()
      }
    }
  })

  test('an annotation written inside the call reaches the asyncEnd subscriber', async ({
    assert,
  }) => {
    // THIS IS WHAT REPLACES `setTenant`, and it is the one claim the transport change rests on.
    // `tenancy.http.resolve` opens its trace BEFORE it knows which tenant it is resolving, so the
    // old code annotated whatever OpenTelemetry span was active afterwards. A `TracingChannel`
    // publishes ONE context object for the whole call, so a write inside the callback is visible to
    // the subscriber that reads the end of it. If this is false, the tenant id is lost from every
    // HTTP resolution trace and nothing else in the suite would say so.
    const watcher = watchTrace('tenancy.http.resolve')
    try {
      await tracer.withSpan('tenancy.http.resolve', {}, async (annotations) => {
        annotations.set('tenant.id', 'resolved-late')
        annotations.set('attempts', 2)
        return null
      })
      assert.isUndefined(watcher.at('start')?.['tenant.id'])
      assert.equal(watcher.at('asyncEnd')?.['tenant.id'], 'resolved-late')
      assert.equal(watcher.at('asyncEnd')?.['attempts'], 2)
    } finally {
      watcher.detach()
    }
  })

  test('a rejected call publishes on error and the rejection still reaches the caller', async ({
    assert,
  }) => {
    // The half a tracer gets wrong quietly: swallowing the failure it was observing. The error
    // channel has to fire AND the caller has to see its own error, because a tracer that reported
    // the failure and resolved the promise would be worse than no tracer at all.
    const watcher = watchTrace('extension.execute')
    const boom = new Error('the extension refused')
    try {
      const caught = await tracer
        .withSpan('extension.execute', { extension: 'ai.stream' }, async () => {
          throw boom
        })
        .then(
          () => undefined,
          (error: unknown) => error
        )
      assert.equal(caught, boom)
      assert.include(watcher.phases(), 'error')
      assert.equal(watcher.at('error')?.['extension'], 'ai.stream')
    } finally {
      watcher.detach()
    }
  })

  test('a point event reaches a subscriber on its own channel', async ({ assert }) => {
    // `dependency.degraded` is the signal `observability/resilience.ts` used to put on the active
    // span with `trace.getActiveSpan()?.addEvent(...)`, which is one of the two sites that made sol
    // import `@opentelemetry/api`. It is a member of `SOL_EVENT_CHANNELS` and not of the tracing
    // array because there is no call to wrap around it, and this case is what holds that the signal
    // survived the move rather than being dropped to make the import go away.
    const received: Record<string, unknown>[] = []
    const onMessage = (message: unknown): void => {
      received.push({ ...(message as object) })
    }
    diagnostics_channel.subscribe('dependency.degraded', onMessage)
    try {
      tracer.publishEvent('dependency.degraded', {
        'dependency.name': 'cache',
        'dependency.operation': 'get',
        'dependency.policy': 'fail-open',
      })
      assert.lengthOf(received, 1)
      assert.equal(received[0]?.['dependency.name'], 'cache')
      assert.equal(received[0]?.['dependency.policy'], 'fail-open')
    } finally {
      diagnostics_channel.unsubscribe('dependency.degraded', onMessage)
    }
  })

  test('the published channel list is derived from the two arrays and holds both ways', ({
    assert,
  }) => {
    // A host writes its bridge against this list, so a channel sol publishes and the list omits is
    // a trace nobody subscribes to, and a name in the list sol never publishes is a subscriber that
    // waits for ever. Both directions, because a hand-kept list only ever fails in one of them.
    assert.deepEqual(
      [...SOL_PUBLISHED_CHANNELS].sort(),
      [...SOL_TRACE_CHANNELS, ...SOL_EVENT_CHANNELS].sort()
    )
    assert.lengthOf(SOL_PUBLISHED_CHANNELS, SOL_TRACE_CHANNELS.length + SOL_EVENT_CHANNELS.length)
  })

  test('the channel names are the span names the old core minted', ({ assert }) => {
    // Deliberate and paid for: `diagnostics_channel` names are global to the process, so a prefix
    // would be safer against a collision and would cost every dashboard and subscriber a host
    // already wrote. The three are what the old core's surviving `withSpan` sites named, measured
    // at five sites of which two left with the quota engine. A rename here is a breaking change to
    // a host's observability with no compile error anywhere, which is why it is pinned.
    assert.deepEqual(
      [...SOL_TRACE_CHANNELS],
      ['tenancy.http.resolve', 'tenancy.run', 'extension.execute']
    )
    assert.deepEqual([...SOL_EVENT_CHANNELS], ['dependency.degraded'])
  })
})
