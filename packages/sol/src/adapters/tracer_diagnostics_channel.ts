import diagnostics_channel from 'node:diagnostics_channel'
import {
  SOL_EVENT_CHANNELS,
  SOL_TRACE_CHANNELS,
  type SolEventChannel,
  type SolTraceChannel,
  type SpanAnnotations,
  type TenantTracer,
  type TraceAttributes,
} from '../contracts/tracer.js'

/**
 * CTR-02's tracer adapter, and the first file in `src/adapters/`.
 *
 * `24-layout.md` section 3 gives this directory NO owning entry and describes it as "the only
 * modules naming a third-party package". This one names no third party at all, which is the whole
 * of the audit's finding 10: `node:diagnostics_channel` is a Node built-in, so there is no lazy
 * `import()` with a `.catch(() => null)` here and no optional peer to degrade. The directory still
 * holds it, because what the layout is separating is "the module that knows the transport" from
 * "the module that declares the promise", and that separation is the same whether the transport is
 * a package or a built-in.
 *
 * WHY THE CHANNELS ARE A `Record` OVER THE ARRAY AND NOT A `Map` FILLED LAZILY. The `Record` is
 * what makes this module total by construction: adding a member to `SOL_TRACE_CHANNELS` fails to
 * compile here until it is wired, which is the force CTR-02 asks the closed array for, and a map
 * filled on first use would instead answer `undefined` at runtime for the member nobody wired.
 * `diagnostics_channel.tracingChannel` is itself cheap and idempotent per name, so building all
 * three at module evaluation costs one object each and no subscriber.
 *
 * WHAT A SUBSCRIBER SEES, stated because it is the contract's observable half. `tracePromise`
 * publishes the context object on `start`, then on `asyncStart` and `asyncEnd` when the promise
 * settles, or on `error` when it rejects. The context is ONE object for the whole call, so an
 * annotation written inside the callback is visible to an `asyncEnd` subscriber: that is how the
 * tenant id, which `tenancy.http.resolve` only learns after it has resolved, reaches a trace that
 * opened before it was known. It is also why `SpanAnnotations.set` has no return and no read: the
 * object belongs to the call, and a reader would be reading whatever a subscriber had not yet seen.
 */
// @sol-invariant CTR-02 choke
// CTR-02's transport choke. The span is both `Record`s, because the `Record` over a closed array IS
// the mechanism: adding a member to either vocabulary fails to compile HERE until it is wired, where
// a map filled on first use would answer `undefined` at runtime for the member nobody wired. These
// two objects are also the only place in the package that names `diagnostics_channel`, so the span
// is the whole of what "one file knows the transport" means.
const TRACING_CHANNELS: Record<SolTraceChannel, diagnostics_channel.TracingChannel> = {
  'tenancy.http.resolve': diagnostics_channel.tracingChannel('tenancy.http.resolve'),
  'tenancy.run': diagnostics_channel.tracingChannel('tenancy.run'),
  'extension.execute': diagnostics_channel.tracingChannel('extension.execute'),
}

/** The point-event channels, a `Record` over their array for the same reason as the tracing ones. */
const EVENT_CHANNELS: Record<SolEventChannel, diagnostics_channel.Channel> = {
  'dependency.degraded': diagnostics_channel.channel('dependency.degraded'),
}
// @sol-invariant-end CTR-02

/**
 * The tracer sol ships, under its implementation name.
 *
 * IT IS NOT THE PUBLISHED BINDING AND ABI-08 IS WHY. `24-layout.md` gives `src/adapters/` no owning
 * entry, and that gate asks that every declaration reachable from a published signature be exported
 * by an entry owning its directory. So the name a host imports is declared in
 * `observability/tracer.ts`, annotated `TenantTracer`, which is the same arrangement
 * `PlatformSession` already has in this package: the interface is published, the thing behind it is
 * not nameable from outside. A re-export here would be the side door MFT-07 refuses.
 *
 * It is an object and not a class with statics, which is the one shape change a caller sees beyond
 * the handle's method: `TelemetryService` was a class whose every member was static, so it was an
 * object with a `new` nobody could use. An interface and a value satisfying it is what lets a host
 * or a test substitute one, and what keeps the published surface from naming a constructor sol does
 * not want built.
 */
export const diagnosticsChannelTracer: TenantTracer = {
  async withSpan<T>(
    channel: SolTraceChannel,
    attributes: TraceAttributes,
    fn: (annotations: SpanAnnotations) => Promise<T>
  ): Promise<T> {
    // The context is mutable HERE and readonly in the contract's `TraceAttributes`, which is the
    // asymmetry the annotation handle exists to bridge: a caller may add to its own trace and may
    // not rewrite the attributes it opened with, and a subscriber reads one object either way.
    const context: Record<string, unknown> = { ...attributes }
    const annotations: SpanAnnotations = {
      set(key: string, value: string | number | boolean): void {
        context[key] = value
      },
    }
    return TRACING_CHANNELS[channel].tracePromise(() => fn(annotations), context)
  },

  publishEvent(channel: SolEventChannel, message: TraceAttributes): void {
    // `publish` costs a property read and a branch when nothing is subscribed, which is the default
    // on every host that has not wired a bridge, so this stays on the hot path without a guard.
    EVENT_CHANNELS[channel].publish({ ...message })
  },
}

/**
 * Whether anything is listening to a channel, for a caller that wants to skip building a message.
 *
 * It is exported because the degradation path already decides whether to observe at all from the
 * config, and a second reason to skip is cheaper than the message it would build. It names no
 * third-party type, so it may be published.
 */
export function traceChannelHasSubscribers(channel: SolEventChannel): boolean {
  return EVENT_CHANNELS[channel].hasSubscribers
}
