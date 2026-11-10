/**
 * CTR-02's tracer contract: what sol promises about tracing, and it imports NOTHING.
 *
 * THE FIRST FILE IN `src/contracts/`, which `24-layout.md` section 3 gave `/observability` with a
 * file count of zero and which `packages/sol/entry-directories.debt.json` has carried as its only
 * declared row since the carry. That row leaves with this file.
 *
 * WHAT CHANGED AND WHY THERE IS NO LIBRARY UNDER THIS ONE. The audit of 2026-09-14's finding 10 is
 * written into CTR-02: sol publishes on `node:diagnostics_channel`, a Node built-in that cannot be
 * absent, and imports `@opentelemetry/api` NOWHERE. So the two-file split of this contract has no
 * third-party import to police in its adapter, and what forces the boundary instead is CTR-01's
 * undeclared-specifier rule plus the literal specifier itself being a violation anywhere under sol's
 * source. The bridge from these channels to an exporter is the HOST'S: the framework's own
 * `@adonisjs/http-server`, `@adonisjs/events` and `@adonisjs/health` already publish this way on
 * Node 24, and `@adonisjs/otel` is announced to consume the channels. What sol promises is the
 * publication and not the export, and saying that plainly is the point of this file.
 *
 * THE TWO ARRAYS ARE CLOSED SO A BRIDGE CAN BE TOTAL, which is the whole mechanism: a `Record` keyed
 * on one of them is how a subscriber that forgets a channel fails to COMPILE rather than silently
 * dropping a trace. CTR-02 names one array, `SOL_TRACE_CHANNELS`, and there are two here. The
 * divergence is named rather than smuggled: a `TracingChannel` publishes a GROUP of sub-channels
 * around a call, and `dependency.degraded` is a point event with no call around it, so folding it
 * into the tracing array would publish a span group for something that is not one. The old core
 * minted it as `getActiveSpan()?.addEvent('dependency.degraded', ...)` inside
 * `observability/resilience.ts`, which is one of the two files that imported `@opentelemetry/api`,
 * and dropping it to avoid declaring a second array would have lost a real signal this invariant
 * never asked anyone to lose.
 *
 * THE NAMES ARE THE OLD SPAN NAMES, deliberately and with the cost accepted. `diagnostics_channel`
 * names are global to the process, so a prefix would be safer against a collision with another
 * package; what it would cost is every dashboard and every subscriber a host already wrote against
 * `tenancy.run`, `tenancy.http.resolve` and `extension.execute`. The old core minted exactly those
 * three in the code that stays in sol, measured as five `withSpan` sites of which two left with the
 * quota engine, so keeping them is what makes this a change of transport rather than a change of
 * vocabulary.
 *
 * WHAT THIS CONTRACT NO LONGER CARRIES, and the measurement is the reason. `TelemetryService` also
 * published `setTenant`, `addEvent`, `addEventOnActive` and `addLink`, all four of which annotated an
 * active OpenTelemetry span that sol no longer holds. CTR-02 left to this wave whether they become
 * fields of the channel's context message or are deleted, and the answer is measured rather than
 * chosen: nothing in sol calls `addEvent`, `addEventOnActive` or `addLink`, and the only consumer any
 * census here measures, the AI satellite at 165 files, calls `withSpan` three times and none of the
 * four. So the three annotation helpers are WITHDRAWN under the user's decision of 2026-09-22 that
 * published surface with no measured demand is withdrawn, and `setTenant`, which did have one caller
 * inside sol, becomes `SpanAnnotations.set` on the context the channel already publishes, which is
 * the same information arriving by the transport this contract has.
 */

// @sol-invariant CTR-02 exhaustive
// CTR-02's closed vocabularies. The span is BOTH arrays and the derived union, because the
// exhaustiveness this invariant asks for is a property of the set a subscriber must be total over,
// and `SOL_PUBLISHED_CHANNELS` is that set: it is derived from the two rather than listed, so a
// channel cannot be added without appearing in it. The divergence from CTR-02's single
// `SOL_TRACE_CHANNELS` is argued in the file docblock above, and the span covers both arrays so
// that folding one into the other, or listing the union by hand, moves this fragment's hash.
/**
 * The tracing channels sol publishes, closed so a subscriber can be total over them.
 *
 * One member per call sol wraps. A `TracingChannel` turns each of these into the five sub-channels
 * Node names (`start`, `end`, `asyncStart`, `asyncEnd`, `error`), so a host subscribing to a member
 * receives the whole lifecycle of that call and not a single point.
 */
export const SOL_TRACE_CHANNELS = [
  'tenancy.http.resolve',
  'tenancy.run',
  'extension.execute',
] as const

/** A channel sol wraps a call with. A caller cannot invent one, which is what closes the vocabulary. */
export type SolTraceChannel = (typeof SOL_TRACE_CHANNELS)[number]

/**
 * The point events sol publishes, closed for the same reason and separate for the reason above.
 *
 * `dependency.degraded` fires when a guarded dependency call failed and its posture let the caller
 * continue, which is a fact about a call that has already happened rather than a call to wrap.
 */
export const SOL_EVENT_CHANNELS = ['dependency.degraded'] as const

/** A point-event channel. Closed for the same reason as {@link SOL_TRACE_CHANNELS}. */
export type SolEventChannel = (typeof SOL_EVENT_CHANNELS)[number]

/**
 * Every channel name sol publishes, which is what a host's bridge subscribes to.
 *
 * It is DERIVED from the two arrays rather than listed, so a channel cannot be added without
 * appearing here, and it lives in this file rather than beside the adapter because ABI-08 asks that
 * a published name be declared in a directory its entry owns and `src/adapters/` has no entry.
 */
export const SOL_PUBLISHED_CHANNELS: readonly string[] = [
  ...SOL_TRACE_CHANNELS,
  ...SOL_EVENT_CHANNELS,
]
// @sol-invariant-end CTR-02

/**
 * What a trace carries beside its name.
 *
 * Ids, counts and outcomes only, which is the old surface's own rule and is kept: a channel message
 * reaches whatever the host subscribed, so a value that should not leave the process must not be
 * put on one.
 */
export type TraceAttributes = Readonly<Record<string, string | number | boolean>>

/**
 * The handle a wrapped call annotates its own trace with.
 *
 * It replaces the OpenTelemetry `Span` the old callback received, and it carries ONE method on
 * purpose. The old handle offered the whole `Span` API, of which sol's own code used
 * `setAttribute` three times and a host's code could use anything, which is how a contract acquires
 * a third party's surface without naming it. Writes land on the context object the channel publishes
 * at `asyncEnd`, so a subscriber reads the annotation with the result rather than before it.
 */
export interface SpanAnnotations {
  set(key: string, value: string | number | boolean): void
}

/**
 * Sol's tracer. One method to wrap a call, one to publish a point event, and no third-party type.
 *
 * `withSpan` keeps the old shape, `(name, attributes, fn)`, so the three call sites inside sol and
 * the three in the only measured consumer change the import and the handle's method and nothing else.
 */
export interface TenantTracer {
  withSpan<T>(
    channel: SolTraceChannel,
    attributes: TraceAttributes,
    fn: (annotations: SpanAnnotations) => Promise<T>
  ): Promise<T>

  publishEvent(channel: SolEventChannel, message: TraceAttributes): void
}
