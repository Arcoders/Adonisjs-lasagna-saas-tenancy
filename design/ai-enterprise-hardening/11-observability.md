# 11 Observability: a satellite seam in the scrape, and phases instead of one span (Wave 9)

STATUS: Bundle II, Wave 9. Shipped. Read `00-foundation.md` first; where this disagrees with it,
the foundation is right.

## 1. What already shipped

The satellite is not short of instrumentation. Roughly twenty per-tenant integer metrics are
emitted through `MetricsService.emitMetric` and land in `backoffice.tenant_custom_metrics`:
requests, tokens, errors, disconnects, retrieval matches, memory failures, purge outcomes, tool
calls and denials, and since Waves 7 and 8 the circuit refusals and the currency counters. Guard
trips roll up on `ai_guard_rejections` and broadcast on the shared `IsthmusGuardTripped` bus. The
streaming spine opens an `ai.stream` span with three attributes, and the kernel's
`TelemetryService` puts it in whatever OTel SDK the host wired.

Every one of those numbers is content-free and every one of them is real. Nothing here removes any
of it.

## 2. The gap

**None of it reaches the operator's Prometheus, and the one span answers every latency question
with "the model".**

Two separate problems, and they share a wave because they are the same complaint from two sides:
the data exists and the operator cannot see it.

**2a. `renderPrometheus` has no satellite seam.** Read
[metrics_exporter.ts](../../packages/core/src/health/metrics_exporter.ts): every family is
hardcoded inline, and `MetricsSnapshot` carries a literal `isthmus?` field. That was fine while the
kernel was the only producer. For a satellite it means the only route to an alert is a SQL query
against `tenant_custom_metrics`, per tenant, on a schedule nobody writes. In practice: an operator
running the AI gateway cannot alert on its error rate, its guard-trip rate, its spend, or whether a
provider circuit is open, without building a bespoke exporter. The observability exists and is
unreachable, which is indistinguishable from not existing at 3am.

**2b. One span, opened at the dial.** `ai.stream` starts when the provider is dialed. Everything in
front of it (membership gate, injection classifier, memory resolution, document ACL, rate limiter,
tool-registry resolution, RAG retrieval, the cost gate, the fail-closed intent write) is invisible
in a trace. A request that spent 900ms in a slow host `retrievalFilter` and 200ms at the model
shows up as a 1.1s span named for the model. The wave that added the fail-closed intent row made
this worse in an interesting way: an AI request can now be slow because the BACKOFFICE database is
slow, and there was no way to see that from a trace.

## 3. The mitigation

### 3a. Core: a registry, not a second hardcoded field

New [satellite_metrics.ts](../../packages/core/src/health/satellite_metrics.ts) on the existing
`./health` subpath:

```ts
registerSatelliteMetrics(satellite: string, collect: SatelliteMetricsCollector): void
clearSatelliteMetrics(satellite?: string): void
collectSatelliteMetrics(options?): Promise<SatelliteMetricsSnapshot>
```

`MetricsSnapshot` gains an optional `satellites?` field, for the same reason `poolSaturation` and
`isthmus` are optional: an older snapshot literal must stay valid. `collectSnapshot` calls the
registry best-effort like every other section, and `renderPrometheus` renders satellite families
LAST, after everything the kernel owns, so a misbehaving satellite can only affect the tail of the
payload.

The alternative was to add an `ai?` field beside `isthmus?`, then a `crypto?` field, then a
`billing?` one. That is not a seam, it is a queue of core changes with a satellite's name on each,
and it makes core know about every satellite that will ever exist.

### 3b. A satellite writing into the operator's scrape is a privileged position

So the seam is defensive, and every refusal is COUNTED:

| Rule | Enforcement |
|---|---|
| Family name matches `^[a-z][a-z0-9_]*$` | family dropped, `invalid_name` |
| Family name starts with `<satellite>_` | family dropped, `unprefixed_name` |
| Type is `counter` or `gauge` | family dropped, `invalid_type` |
| No duplicate family within a satellite | family dropped, `duplicate_family` |
| **No `tenant_id` label** | **family dropped**, `tenant_label` |
| Label names match `^[a-z_][a-z0-9_]*$` and are not `__`-prefixed | sample dropped, `invalid_label` |
| Label values are strings under 128 chars | sample dropped, `invalid_label` |
| Values finite | sample dropped, `invalid_value` |
| 64 families, 2000 samples per satellite | truncated, `family_limit` / `sample_limit` |
| Collector throws, hangs, or returns a non-array | that satellite dropped, `collector_failed` / `collector_timeout`, warn |
| Satellite name is `multitenancy` | refused at REGISTRATION (throws) |

Three of those rows are there because of an adversarial review of this wave rather than
because they were designed in, and each is worth naming:

**Label values are validated, and copied.** The renderer does `String(value)`, which
THROWS on a null-prototype object or a throwing `toString`. `renderPrometheus` is called
uncaught by the health controller, so one satellite's odd label would have 500'd the whole
endpoint and taken every kernel family down with it, which is the exact opposite of what
the collector's "the /metrics endpoint must always respond" comment promises. The copy
matters too: a label bag can carry getters, and validating what a getter returns while
letting the renderer call it a second time is validating a different value from the one
that renders.

**`__` is Prometheus' own namespace.** `__name__` IS the metric name in the exposition
format, so a satellite must not be able to mint one.

**Validation runs inside the per-collector `try`.** It is written to be total, but "written
to be total" is not a property a scrape can rely on. The first version had the validation
call outside the catch, and a satellite returning `samples: {}` (an object rather than an
array, which is what a collector building samples as a keyed map naturally produces) threw
a `TypeError` past the isolation boundary. Every other satellite's already-validated
families were discarded with it, and because the drop rows only render when the satellites
section exists, the scrape lost the drop counters too: the seam failed silently, which is
the one failure mode this design says it will not have.

Drops surface as `multitenancy_satellite_metrics_dropped_total{satellite,reason}`, so the failure of
the seam is itself observable. A silent drop would be the worst outcome available here: a graph that
quietly stopped being fed still looks like a healthy system.

The `tenant_id` ban is the rule that matters. Core already documents per-tenant labels as a
cardinality bomb (it is why `QuotaCeilingStat` is labelled by quota alone); this turns a comment
into a mechanism a satellite cannot bypass. The whole family goes rather than the offending sample,
because a family whose cardinality depends on traffic is not a family an operator should have half
of.

An invalid SATELLITE name throws at registration rather than degrading at scrape. A name is decided
once, at boot, and failing loudly then beats a family that silently never appears on a dashboard
three weeks later.

### 3c. AI: two counters that already exist, summed, with the tenant thrown away

[ai_metric_counters.ts](../../packages/ai/src/isthmus/ai_metric_counters.ts) keeps a second,
deliberately impoverished copy of the same events: fleet totals, no tenant dimension, labels drawn
from a closed table in the file rather than from request input. That table is what bounds the
cardinality by construction, rather than by hoping no host sends a strange value.

The join between the two rails is ONE function. `bridgeAiMetrics` wraps a per-tenant sink so every
write also lands on the fleet counters, and `AiProvider` wires every service through it. Counting at
each call site instead would mean every new metric needs remembering twice, and the one that gets
forgotten is always the one an operator needed during an incident.

The wrapper is TRANSPARENT, and that is load-bearing rather than tidiness. Callers like the streaming
spine deliberately write `void Promise.resolve(emit(...)).catch(() => {})` so a metrics-backend
failure is swallowed instead of becoming an unhandled rejection. The first version of the bridge
discarded the sink's promise, which handed those callers `undefined` to attach their catch to and
left the real rejection floating: under Node's default `--unhandled-rejections=throw` that turns a
metrics hiccup into a dead process mid-stream. It counts first and then returns whatever the sink
returned, so the fleet number is right even when the backend is down and every existing catch still
works.

**A family is only a family when its labels partition the events.** `ai_errors` fires for every
aborted stream and `ai_stream_disconnects` fires for the subset that were client hang-ups, so the
obvious-looking `ai_errors_total{kind="stream"|"client_disconnect"}` would have made
`sum(rate(ai_errors_total[5m]))` report 8 errors for 5 aborts and filed user hang-ups under stream
failures. Nested signals get their own family with the subset relationship written into the help
text. The same correction applies to tools: the executor counts a call at the top of `#planOne`,
before the gate chain, so that series is labelled `attempted` and the denial and error series are
documented as subsets of it rather than as siblings.

Two families are DERIVED at scrape rather than counted: guard rejections come from the Isthmus guard
audit's own counters, and provider health from the circuit's own window. Counting those a second
time would produce two numbers that disagree after a restart, which is the worst class of metrics
bug to diagnose.

### 3d. Provider circuits are aggregated per provider, never per credential

A deviation from the plan, and a deliberate one. The circuit is keyed on the CREDENTIAL and holds up
to `MAX_AI_PROVIDER_CIRCUIT_KEYS` (1000) of them, so a BYOK fleet has roughly one circuit per
tenant. Exporting a sample each, even under Wave 7's opaque `ctok_` token, is the tenant fan-out this
seam exists to prevent wearing a disguise: it would put a per-tenant series in the scrape and hand a
reader the size of the credential inventory for free.

So the scrape carries `ai_provider_circuits{provider,state}` and
`ai_provider_observations{provider,kind}`, both bounded by the allowed-provider list. The
per-credential view exists where it costs nothing: `tenant:doctor` reports every OPEN or HALF-OPEN
circuit by its token, on demand, behind admin authorization. A closed circuit is not reported per
credential anywhere, which is the honest limit of this trade: a credential that is degrading without
having tripped is visible only in the per-provider `kind="slow"` gauge.

The same reasoning explains the missing TTFB histogram. The seam has counters and gauges, not
histograms, and the latency signal an operator actually alerts on is already computed by the breaker:
the count of calls in the window whose time-to-first-fragment crossed the slow threshold. That ships
as `kind="slow"`. A percentile over a 20-observation window is not a percentile.

### 3e. Phases, and one span per stream rather than one per fragment

```ts
export const AI_SPAN = {
  request: 'ai.request',            // the root, opened by the controller
  inputGuard: 'ai.input_guard',
  retrieval: 'ai.retrieval',
  costGate: 'ai.cost_gate',
  providerCall: 'ai.provider_call', // what ai.stream became
  outputGuard: 'ai.output_guard',
  auditWrite: 'ai.audit_write',
} as const
```

The seam is the one that already existed: `WithSpan` on `StreamExtensionServiceDeps`, now also on
`AiChatControllerDeps`, defaulting to a passthrough so a host without an OTel SDK pays nothing.

`ai.output_guard` is emitted ONCE per stream. A span per fragment is a tracing cardinality bomb: a
thousand-fragment answer would produce a thousand microsecond spans, and the fragment count is an
attribute anyway. Sampling is the host SDK's job.

Be precise about what that span means, because the wave's own complaint was misattributed latency and
it would be embarrassing to reintroduce it here: `ai.output_guard` records the stream's output-guard
OUTCOME (`redactions`), it does not contain the work. The output bound and the `redactOutput` hook run
at the fragment choke point inside the pump, interleaved with the model's own latency, so their cost
sits inside `ai.provider_call` and cannot be separated from it without a span per fragment. Wave 10's
sliding-window inspector adds a real end-of-stream flush, and that flush runs inside this span.

Only the CHAT gateway is traced in this wave. `/ai/embed` and `/ai/retrieve` append to the same audit
chain and are not instrumented, so `ai.audit_write` covers the chat path only.

The root carries no `tenant.id`, because the tenant is resolved inside it and a span cannot be given
an attribute it does not have yet. Every phase below sets its own, which is where a trace search for
a tenant lands anyway.

**The wrapper is fail-open on the tracer and fail-closed on the phase.** `withSpan` is host-supplied
and now sits on the request path in seven places, one of which runs AFTER the stream has completed. A
tracer that throws there would skip the terminal SSE frame, the idempotency save and the settled audit
row, leaving a hung client and an audit intent with nothing after it, which is exactly the shape a
crash mid-effect has. So the phase's outcome is captured and replayed: `fn`'s error propagates as
`fn`'s error (and is still recorded on the span), while a wrapper that throws without ever running
`fn` falls back to running it untraced. Telemetry that can fail a request is a self-inflicted outage.

Span names are deliberately NOT configurable. A span name a host can rename is a span name nobody can
write a dashboard or an alert against.

### 3f. Invariant I11, because this is the wave that makes the mistake easy

**I11: telemetry is content-free.** Span attribute keys, metric names and Prometheus labels come
from closed vocabularies declared in this package; no prompt, completion, retrieved document or tool
argument reaches any of them.

Before this wave there was one span with three attributes. Now there is an attribute bag at every
phase, and each of those bags sits a few characters from the variable holding the user's prompt.
Attaching one would look like an improvement in a diff, would pass every test, and would ship prompt
text into a tracing backend that is usually a third party with a different retention policy from the
one the tenant agreed to.

`scripts/check-ai-invariant-11.mjs` enforces four rules:

1. Span names come from `AI_SPAN`. A literal is how a taxonomy grows an undocumented second member.
2. Attribute KEYS come from a closed vocabulary. Adding one means editing the guard, which is the
   point: the friction is the control.
3. Attribute VALUES may not mention the content vocabulary. A key named `model` holding
   `body.messages[0].content` passes rule 2 and fails here. Word boundaries do the exempting for
   free, so `promptChars`, `fragmentCount` and `messageCount` all pass: a derived count is exactly
   what the invariant wants.
4. Prometheus labels are minted in one module, and no metric name is interpolated. A label built
   from request input is a cardinality bomb; a metric name built from it is the same bomb with a
   longer fuse.

The guard checks a bag built up before the call as well as an object literal, because the spine
builds its attributes first (it has provider and model only sometimes) and refusing that shape would
have meant rewriting working code for the guard's convenience.

## 4. Fail posture

| Failure | Posture | Why |
|---|---|---|
| A satellite collector throws or hangs | that satellite's families absent, counted, warn, scrape continues | Adding a satellite must never risk the scrape as a whole, or installing one needs a change window |
| A family violates a rule | dropped, counted, rest of the satellite renders | Partial data plus a visible drop count beats nothing mid-incident |
| The registry itself throws | `satellites` absent from the snapshot, kernel families render | The metrics endpoint must always answer; a hard failure cascades into alerts about the alerting |
| A guard-counter or circuit read throws | that family absent | A snapshot failure costs one family, never the scrape |
| No host OTel SDK | passthrough, zero cost | Tracing is opt-in and must not be a tax on hosts who declined it |
| A metrics backend is down | the fleet counter still increments | The bridge counts BEFORE forwarding, so the process-local number survives a bad day downstream |

Everything here is best-effort by design, and that is the correct posture for exactly this
subsystem: telemetry that can fail a request is a self-inflicted outage. The fail-CLOSED postures in
this package are on the paths that spend money or disclose data, which this is not.

## 5. Guards, invariants, and what is deliberately absent

- **New invariant I11**, scanned by `check-ai-invariant-11.mjs` (guard count 54 -> 55).
- **No new Isthmus guard-registry entries.** Nothing here refuses input, so nothing here trips.
- **Core**: `behavior_satellite_metrics.spec.ts` covers name validation, the `tenant_id` ban,
  truncation, collector isolation, the deadline, monotonic drop counters and the rendering.
- **AI**: `ai_span_taxonomy.spec.ts` (every phase has an emitter, since a taxonomy entry with no
  emitter is a lie), `ai_invariant_11_content_free_telemetry.spec.ts` (the auditor's own fixtures),
  `behavior_ai_metric_families.spec.ts`, `behavior_ai_span_phases.spec.ts`.

Deliberately absent:

- **Per-tenant series in the scrape.** Not now, not later. That is what
  `backoffice.tenant_custom_metrics` is for.
- **A histogram type in the seam.** Counters and gauges express what a satellite can honestly
  produce process-locally. Buckets invite a `le` label per family and a satellite is not the right
  place to decide an operator's bucket boundaries.
- **Configurable span names or family names.** See 3e.
- **A tunable drop budget or collector deadline.** A tunable bound on the scrape's own safety limits
  is how a cardinality incident gets configured into existence.

## 6. Honesty bound

**Families are process-local.** A restart resets them and a fleet view means scraping every
instance. This is the same property the kernel's `multitenancy_isthmus_*` counters and its queue
stats already have, and it is why the counters are all `_total` shaped for `rate()` rather than
absolute-value dashboards.

**Per-tenant amounts are not exported and will not be.** An operator who needs to know which tenant
drove a spike reads `tenant_custom_metrics` or the AI audit trail. The scrape answers "is the
gateway healthy", not "who did this".

**The registry makes satellite metrics renderable, not correct.** It validates shape, not meaning. A
satellite that counts the wrong thing will export the wrong thing, cleanly and with good labels.

**The slow-call gauge conflates network latency with provider queueing**, and it is a window, not a
lifetime count: it reports what the breaker currently retains, which is bounded per circuit. Reading
it as a total will mislead.

**A dropped family's data is gone.** The drop counter says something was refused and why; it does not
buffer what was refused. That is a deliberate trade against a metrics seam holding a retry queue.

**Spans do not cross the SSE boundary.** `ai.request` ends when the controller returns, which for a
streamed response is after the last frame is written. A client that reads the stream slowly makes the
span look slow, because in every sense that matters to the tenant, it was.

**The `tenant_id` ban is a ban on that label, not on fan-out.** A satellite determined to put a
per-tenant series in the scrape can call the label `tenant`, `customer` or `t`, and core cannot tell
that apart from a legitimate low-cardinality dimension without knowing what the values mean. What
core CAN do is bound the blast radius, which is what the 64-family / 2000-sample cap is for. The rule
stops the accident, not the determined.

**I11 is a text scan, so it cannot follow data flow.** Assigning a prompt to a neutrally-named local
and attaching that local defeats it, as would any sufficiently indirect construction. That is
inherent to a source scan and the reason the guard is described as friction rather than proof: it
makes the easy mistake loud, and the mistake this wave introduces the opportunity for is precisely
the easy one. The controls that actually hold are the closed attribute vocabulary and the closed
label table, both of which have to be edited in a reviewed file.

**`ai.output_guard` does not contain the redaction work**, and `ai.audit_write` covers the chat
gateway only. Both are stated above; they are repeated here because a span table is exactly the kind
of artifact somebody builds an alert on six months later.

**Collectors run serially, each with its own 2s deadline.** With a realistic two or three satellites
that is fine, but the worst case is additive rather than bounded overall, so a fleet that installs
many satellites and one that hangs will see scrape latency grow one deadline at a time.
