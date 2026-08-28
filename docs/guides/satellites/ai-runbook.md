---
title: AI operations runbook
description: What to do when an AI incident is already happening. One entry per failure mode, each naming the guard that trips, the metric that shows it, the doctor check that confirms it, and the action that ends it.
---

# AI operations runbook

The [AI satellite guide](/guides/satellites/ai) is the how-to and
[AI security](/guides/satellites/ai-security) is the posture behind it. This page is
neither. It is the one to open when something is already wrong: a spend graph bending
upward, a provider going soft, a config edit that turned every request into a 403.

What you get here:

- An entry per incident this satellite can actually produce, keyed on what you see first.
- For each one, the guard id that trips, the metric that shows it across the fleet, the
  `tenant:doctor` check that confirms it per tenant, and the command that ends it.
- The reasoning behind each instruction, because an operator who understands why a
  control refused is the one who does not disable it at 3am.
- The two upgrades in this satellite that do not roll back, and what to do instead.

<Callout type="tip" title="Every entry names four things">
A guard id, a metric, a doctor check, and an action. That shape is deliberate: the guard
id is what an alert carries, the metric is what a dashboard carries, the doctor check is
what answers "which tenant", and the action is the thing you actually type. An entry that
said "investigate" would be a page you read once and never open again.
</Callout>

Every guard whose severity is `high` or `critical` has an entry below, and a spec keeps
it that way in both directions: a new high-severity guard with no entry fails the build,
and an entry naming a guard id the registry no longer carries fails it too. A dead id is
the worse of the two, because an operator greps for it during an incident and finds
nothing.

## Before the first incident

None of the entries below are answerable unless four things are wired. Do them on a
quiet day.

**Subscribe to the guard events.** Every fail-closed refusal emits the kernel's public
`IsthmusGuardTripped` before it throws, so one subscription covers kernel and satellite:

```ts
// start/events.ts
import { IsthmusGuardTripped } from '@adonisjs-lasagna/saas-tenancy/events'

emitter.on(IsthmusGuardTripped, ({ payload }) => {
  if (payload.id.startsWith('guard.ai_')) {
    alerting.notify(payload.severity, payload.event, payload.tenantId)
  }
})
```

**Scrape every replica.** The AI families are process-local counters, exactly like the
kernel's `multitenancy_isthmus_*` ones. A restart resets them, so build dashboards on
`rate()` and scrape every instance rather than one behind a load balancer.

**Schedule the two audit commands.** `tenant:ai:audit:verify` exits 1 on the first chain
break, and `tenant:ai:audit:replicate` is what moves evidence off the box. Neither runs
itself.

```bash
node ace tenant:ai:audit:verify --json || alert   # cron; exits 1 on the first break
node ace tenant:ai:audit:replicate                # cron; advances only on a confirmed batch
```

**Run the doctor in CI or cron.** `node ace tenant:doctor --json` exits non-zero when
anything is unhealthy, and most of the entries below start by naming one of its checks.
`--check=list` prints what is available in your deployment.

## Start with the guard id

Nearly every incident here begins the same way, with one query. Severity is the triage
signal, and it is on the label set for exactly this reason:

```promql
topk(10, sum by (guard, severity) (rate(ai_guard_rejections_total[5m])))
```

`critical` is a would-be cross-tenant leak or an integrity break that was refused.
`high` is a capability or authorization boundary. `warn` is a control that trips in
ordinary operation and is watched by rate rather than per event, so a `warn` guard at a
new plateau is a signal and a single `warn` trip is not.

Read the guard id before you read the graph. A cost graph and a 403 storm look the same
from three different causes, and the id is what separates them.

## Incidents

### Cost spike

| What | Where |
|---|---|
| **Guards** | `guard.ai_cost_price_unknown` (high), `guard.ai_cost_cap_exceeded` (warn) |
| **Metrics** | `ai_cost_micros_total`, `ai_cost_events_total{event="soft_threshold"}`, `ai_cost_events_total{event="estimate_clamped"}`, `ai_cost_events_total{event="reserve_orphaned"}` |
| **Doctor check** | `ai_cost_budget`, `ai_budget` |

Three different incidents produce the same rising graph, and the guard counters tell them
apart before you change any config.

`guard.ai_cost_cap_exceeded` rising while `ai_cost_micros_total` stays flat is not a
spend incident at all. Callers are asking for more than one request may cost, and the
per-request cap is refusing them 402 before any reservation. That bound exists because
the per-day budget cannot see it: one request asking for an enormous `maxTokens` would
otherwise spend a whole day's budget legitimately.

`guard.ai_cost_price_unknown` rising is an outage wearing a cost incident's clothes. The
host price book returned nothing usable for the selected model, so the egress cannot be
metered and is refused before any reservation. No money is moving. In steady state a
price book covers the models the allow-list permits, so a trip means the two drifted
apart, and every request on that model is failing right now. Add the price. Do not
"fix" it by narrowing the allow-list until you know which model lost its entry.

Neither guard moving while spend climbs is the real thing. `ai_cost_events_total{event="soft_threshold"}`
tells you who crossed their warning line first, and `{event="estimate_clamped"}` tells
you the estimator hit its own ceiling, which usually means a request shape nobody
budgeted for.

```bash
node ace tenant:doctor --check=ai_cost_budget,ai_budget
```

`ai_cost_unbudgeted` or `ai_budget_unbudgeted` means the reserve is inert: prices are
being computed, recorded and then enforced against nothing, and
`config.ai.cost.maxRequestMicros` is the only cap left. Set
`plans.operatorCeiling.aiCostMicros` for the fleet-wide stop and a per-plan
`aiCostMicros` limit for the per-tenant one. The token rail is separate on purpose:
`aiTokens` caps how much the model is asked to produce, `aiCostMicros` caps what that is
allowed to cost, and a host can budget one and forget the other.

`ai_cost_events_total{event="reserve_orphaned"}` climbing is a different bug entirely.
Holds were placed and never released, so the budget reads fuller than the spend and
tenants are refused money they have not spent.

### Provider brownout

| What | Where |
|---|---|
| **Guards** | `guard.ai_provider_circuit_open` (warn), `guard.ai_streaming_capability` (high) |
| **Metrics** | `ai_provider_observations{kind="slow"}`, `ai_provider_circuits{state="open"}`, `ai_provider_circuit_events_total{event="refused"}`, `ai_errors_total` |
| **Doctor check** | `ai_provider_circuit` |

A brownout is slow before it is down, so `ai_provider_observations{kind="slow"}` moves
first and is the earliest honest warning you get. Then circuits open, and
`guard.ai_provider_circuit_open` starts refusing 503 with a `Retry-After`.

Those refusals are the mechanism working, not the incident. The gate runs before the
quota reservation, so a call we already know will fail costs nothing: no reservation, no
rate-limit slot, no spend. Disabling the breaker to "let traffic through" buys the same
error more slowly and pays for it. Leave it on.

```bash
node ace tenant:doctor --check=ai_provider_circuit
```

The doctor is the only per-credential view. Circuits are keyed on the credential, so a
BYOK fleet has roughly one per tenant and the scrape aggregates per provider on purpose
(a sample each would be a per-tenant series and would hand a reader the size of your
credential inventory). The check reports every open or half-open circuit by its opaque
`ctok_` token; the credential fingerprint reaches no log, metric or span.

Note `ai_errors_total` counts every abnormal stream end and
`ai_stream_disconnects_total` counts the subset where the client hung up, so subtract
rather than add when you want real failures. During a brownout the disconnect share
usually rises too, because clients give up on a slow stream.

If you are about to fail over to another provider, two things are worth knowing before
you edit config in an outage. Re-routing is off by default and, when on, re-enters the
whole gate chain rather than reusing the first provider's verdict, so residency and the
allow-list still apply and a re-route can be refused. And registering a provider that
cannot stream aborts the deploy on `guard.ai_streaming_capability` rather than admitting
it, because a buffered provider breaks mid-stream cost control at runtime. An outage is
the worst moment to discover that.

### A profile edit that refuses everything

| What | Where |
|---|---|
| **Guards** | `guard.ai_residency_denied` (high), `guard.ai_provider_allowlist` (high), `guard.ai_model_allowlist` (high) |
| **Metrics** | `ai_guard_rejections_total` by `guard`, `ai_requests_total` flattening, `ai_errors_total` |
| **Doctor check** | `ai_compliance_policy` |

The symptom is identical for all three: 403s everywhere, minutes after a config change.
The guard id is what tells you which gate refused, and the three have different fixes.

`guard.ai_residency_denied` carries both the residency posture and the regulatory policy
engine, because a per-axis error code would tell a caller which policy refused them. The
refusing obligation id travels in the event metadata instead, so read the event rather
than the response. Neither engine can widen the other: the final answer is residency
**and** policy, never `or`.

`guard.ai_provider_allowlist` and `guard.ai_model_allowlist` are the same default-deny
rule one level apart. Adding a provider never auto-exposes it and neither does adding a
model, so the usual cause is a deploy that renamed one of them. The second usual cause,
on a deployment with `config.ai.models`, is a **catalog row naming a provider that is not
in `allowedProviders`**: declaring a model does not opt its provider in, and the row is
refused rather than dialed. Check the catalog your resolver returned before you go looking
at the allow-list.

```bash
node ace tenant:doctor --check=ai_compliance_policy
node ace tenant:ai:compliance:capabilities
```

The check reports how many obligations are actually in force at this instant, which is
the number that matters after an edit. Two codes are worth knowing.
`ai_compliance_policy_obligation_expired` is the opposite failure and just as silent: an
obligation whose in-force window closed is still sitting in the config file, still reads
like policy to anyone opening it, and enforces nothing.
`ai_compliance_policy_capability_deprecated` still resolves today through its alias and
stops at the next major, so fixing it while it works is free.

The capabilities command dumps every capability id a profile may cite. A typo there is a
capability nothing satisfies, which is precisely how one edit refuses everything.

Do not widen an allow-list to clear the alert. Confirm which guard is tripping first;
the fix is almost always one entry, not the policy.

### DLP block storm

| What | Where |
|---|---|
| **Guards** | `guard.ai_output_dlp_blocked` (warn), `guard.ai_output_window_diverged` (high) |
| **Metrics** | `ai_output_dlp_total` by `detector`, `ai_guard_rejections_total{guard="guard.ai_output_dlp_blocked"}`, `ai_output_guarded_total{kind="redacted"}` |
| **Doctor check** | `ai_compliance_policy` |

`ai_output_dlp_total` counts matches under every mode, so it reads the same whether
`onMatch` is `observe`, `mask` or `block`, and the block rate lives only on the guard
counter. Read the per-detector split first, because the answer is usually one detector
meeting a corpus it was never going to like: `pan-luhn` against order numbers, `jwt`
against API documentation.

`guard.ai_output_window_diverged` is a different incident arriving in the same graph, and
it is the high-severity half. It means an inspector rewrote part of the sliding window
that was already on the socket. Those bytes cannot be un-sent, so emitting the remainder
would deliver the leading half of a secret followed by a mask of its trailing half,
which is worse than either outcome, and the stream aborts instead. Under `mask` that is
the honest result of a match straddling the fragment seam. For a host `redactOutput`
hook it means the hook is not idempotent over text it has already masked, which is a bug
to fix rather than a rate to watch. Its `chunk` is `overlap + fragment`, so a hook that
treats it positionally rather than as text to rewrite in place trips this every time.

```bash
node ace tenant:doctor --check=ai_compliance_policy
```

Run that before you dial DLP down. If an in-force obligation requires the `output.dlp`
capability, switching `onMatch` to `observe` quietly drops a control a profile claims to
enforce. Where no obligation requires it, `observe` is the right move: it keeps the
per-detector counters honest while refusing nothing, which is the whole reason that mode
exists. Do not expect these detectors to catch names, addresses or health data. They
ship built-in only because a match is decidable by a checksum or a structural parse.

### Injection block storm

| What | Where |
|---|---|
| **Guards** | `guard.ai_injection_detected` (high), `guard.ai_injection_structural` (warn), `guard.ai_anomaly` (high) |
| **Metrics** | `ai_output_guarded_total{kind="injection_detected"}`, `{kind="injection_structural"}`, `{kind="injection_detector_error"}`, `ai_anomaly_total` |
| **Doctor check** | `ai_injection` |

Start from what this is not. Isolation here is structural, not detected: the model's
context is tenant-pure, so a successful injection has nothing foreign to retrieve. The
classifier is defense in depth and never the boundary, which makes a block storm an
availability and quality incident rather than a leak.

`{kind="injection_detector_error"}` climbing under `onError: 'closed'` means the
detector is down and taking traffic with it. That posture is a deliberate choice and
this is the moment it costs; the alternative posture fails open because the classifier
is not the isolation control.

`guard.ai_injection_structural` blocks nothing. It is the one deliberate
neutralize-and-observe guard in this package, firing when a fence forgery in retrieved
content or a tool result was neutralized. A rise means a corpus is probing for a
breakout, so the investigation belongs at the ingestion source rather than at the
gateway.

`guard.ai_anomaly` firing alongside says one principal is driving the burst rather than
the fleet drifting. It is a velocity heuristic over already-dispatched guard events, off
the request path, so it is an alerting convenience layered on the real controls and
never a control itself.

```bash
node ace tenant:doctor --check=ai_injection
```

The check reports whether a classifier is wired at all, whether it scans retrieved
content, and the `onError` posture. No posture is a failure, so this check never warns.

### Broken audit chain

| What | Where |
|---|---|
| **Guards** | `guard.ai_audit_chain_broken` (critical), `guard.ai_audit_write_failed` (warn) |
| **Metrics** | `ai_guard_rejections_total{guard="guard.ai_audit_chain_broken",severity="critical"}`, and the per-tenant `ai_audit_chain_broken` in `backoffice.tenant_custom_metrics` when you need to know which tenant |
| **Doctor check** | `ai_audit` |

Page on this one. The break got past database triggers that refuse `UPDATE`, `DELETE`
and `TRUNCATE` for every role, which narrows the plausible causes sharply: somebody with
the power to drop those triggers, or a restore that replayed rows out of order.

```bash
node ace tenant:ai:audit:verify --tenant=<id> --json
node ace tenant:ai:audit:export --tenant=<id> --format=ndjson --out=./chain.ndjson
node ace tenant:doctor --check=ai_audit
```

The verify names the first break by tenant and `seq` with the reason (checksum, seq gap,
or prev-link) and exits 1. Do not repair the row. A chain whose rows have been adjusted
to make the verifier happy is no longer evidence of anything, and the break itself is the
finding. Export the range instead and compare it against the off-site copy, which is
byte-identical to this export by construction and re-verifies under the same chain walk.

The doctor's `app_role_superuser` warning is the other half of the investigation: it
tells you whether the application role could have done this itself. Serving requests
under a least-privilege role is the fix, and off-site replication is the answer to the
part least privilege cannot reach, namely somebody who legitimately holds the higher
role.

`guard.ai_audit_write_failed` is the live version of the same concern. Audit is
fail-closed, so a row that cannot be written refuses the operation rather than letting it
proceed unrecorded, and the writer emits before it rethrows so an audit outage is visible
rather than inferred.

A break at exactly the first row carrying `fieldsVersion: 2` is not tampering. See
[After the audit field-set cutover](#after-the-audit-field-set-cutover).

### Orphan intent rows

| What | Where |
|---|---|
| **Guards** | `guard.ai_audit_write_failed` (warn) |
| **Metrics** | `ai_errors_total` minus `ai_stream_disconnects_total`, `ai_requests_total` |
| **Doctor check** | `ai_audit` |

Every operation writes a fail-closed `intent` row before the provider is dialed and a
settled row after it. No intent on disk, no egress. An intent with nothing after it is
exactly what a process killed mid-stream looks like, and that is the point of the pair:
it makes a crash visible instead of invisible.

Ask the audit endpoint for them directly:

```
GET /ai/audit?outcome=intent&from=<iso8601>
```

Or, when you want the whole window in one file rather than a page at a time:

```bash
node ace tenant:ai:audit:export --tenant=<id> --from=<iso8601> --format=ndjson \
  | jq -c 'select(.outcome == "intent") | {seq, op, model, occurredAt}'
```

<Callout type="info" title="If this returns everything">
You are on a build from before the outcome vocabulary was shared with the writer. That
version's endpoint knew three of the five outcomes, dropped an unrecognised one instead of
refusing it, and answered with the whole trail. Use the export until you upgrade; a page
of every row is not a page of orphans.
</Callout>

An orphan is not evidence that nothing happened. For chat, embed and retrieve the worst
case is spend with no answer, and the reservation is released or expires. For a confirmed
action tool it is a different question, and the audit chain is the wrong place to ask it:
the `backoffice.ai_action_ledger` row is what says whether the effect fired. See
[Action tools are down](#action-tools-are-down).

A steady trickle of orphans is normal, because clients hang up. A step change is a
process being killed, so look for OOM kills, liveness-probe restarts and deploy rollouts
in the same window before you look at the satellite.

### Off-site replication lag

| What | Where |
|---|---|
| **Guards** | `guard.ai_audit_replication_failed` (high) |
| **Metrics** | `ai_audit_replication_lag_seq{kind="worst"}`, `ai_audit_replication_lag_seq{kind="tenants_behind"}` |
| **Doctor check** | `ai_audit` |

The gauge is absent, not zero, when no destination is wired. A zero there would read as
"nothing is behind" when the truth is "nothing is replicated at all", and those are
opposite facts.

Lag is what a failed run leaves behind, by design. The checkpoint advances only on a
confirmed batch, so a sink that threw, ran past its deadline or returned an unusable
receipt leaves the mark where it was and the next run resumes from the same `seq`. A
duplicate off-site batch is harmless; a gap is permanent.

```bash
node ace tenant:ai:audit:replicate --tenant=<id>
node ace tenant:doctor --check=ai_audit
```

`ai_audit_replication_lagging` names how many tenants are behind and the worst one with
its lag, which is the per-tenant view the scrape deliberately does not carry.
`ai_audit_replication_unreadable` means a sink is configured but the checkpoint table
has not been migrated: run `node ace migration:run`. `ai_audit_no_offsite_replication`
means nothing is wired at all, which is an unconfigured optional feature rather than a
fault, and it is reported at `info`.

Never advance the checkpoint by hand to clear the gauge. The value of this whole feature
is one sentence, that every row up to `seq` N exists somewhere a superuser on this box
cannot reach, and a hand-moved mark makes that sentence false while making the graph
green.

### Suspected cross-tenant read

| What | Where |
|---|---|
| **Guards** | `guard.ai_scope_mismatch` (critical), `guard.ai_tool_scope_mismatch` (critical), `guard.ai_anomaly` (high) |
| **Metrics** | `ai_guard_rejections_total{severity="critical"}`, `ai_anomaly_total` |
| **Doctor check** | `ai_embedding_binding`, `ai_retrieval_gate` |

These are the only two critical guards on the request path, and both mean the same thing:
a refusal happened and no data crossed. Treat a single trip as an incident anyway,
because the guard is the last of several layers and the interesting question is what got
a request that far.

`guard.ai_scope_mismatch` covers two failures that look alike from outside. The vector
store runs raw SQL, which bypasses the kernel `ContextSeal`, so it re-asserts that the
request tenant equals the active tenancy scope before any query. That re-assert lives in
the application layer, which is the same layer a misrouted connection lives in and cannot
see one, so every embeddings statement also carries a tenant binding the database checks:
a misrouted read matches nothing and trips this from the probe that follows an empty
read, and a misrouted write is refused by the `CHECK` constraint.

```bash
node ace tenant:doctor --check=ai_embedding_binding
```

`ai_embedding_binding_mismatch` is the real finding: a physical table bound to a tenant
other than the one the placement lookup resolves, which is a misrouted connection or a
schema restored into the wrong place. `ai_embedding_binding_not_validated` is benign by
comparison, an interrupted validation scan, fixed by running `node ace tenant:migrate`
again.

`guard.ai_tool_scope_mismatch` is the confused-deputy case: a tool call about to run
inside a tenancy scope that is not the request's, caught before the executor binds
tenancy. Look at what invoked it away from the request path, because a queue worker or a
scheduled job carrying a stale ambient scope is the usual shape.

`guard.ai_anomaly` alongside either of them says one principal is driving the burst,
which changes the response from "fix a wiring bug" to "contain a caller".

Finally, `node ace tenant:doctor --check=ai_retrieval_gate`. If it reports
`ai_retrieval_gate_acknowledged`, retrieval is tenant-wide by an explicit host decision,
and one user reading another user's documents inside the same tenant is not something any
guard on this page would have refused. Tenant isolation is not user authorization.

### Conversation memory refusing every session

| What | Where |
|---|---|
| **Guards** | `guard.ai_memory_session_invalid` (high) |
| **Metrics** | `ai_guard_rejections_total{guard="guard.ai_memory_session_invalid"}`, the per-tenant `ai_memory_undecryptable` |
| **Doctor check** | `ai_memory` |

Sessions are server-minted and HMAC-bound to the (tenant, principal) pair, so a supplied
`sessionId` whose MAC does not verify against the *current* principal is refused with a
400 before any load or persist. A cliff right after a deploy is almost always one of
three things.

An `APP_KEY` rotation that went past the `OLD_APP_KEY` grace window. The tell is
`ai_memory_undecryptable` climbing at the same time, which means stored memory is being
dropped silently. Put the old key back in the environment for the window.

A change to what the principal resolver returns. Every existing session is now bound to a
principal that no longer exists, which is the guard working exactly as specified. The
sessions are gone; the memory behind them ages out under its TTL.

A CORS change that dropped `Access-Control-Expose-Headers: X-Ai-Session`, so browser
clients stopped reading the header and stopped sending it back.

```bash
node ace tenant:doctor --check=ai_memory
```

`ai_memory_default_principal` means memory is enabled but no principal resolves, so the
feature is inert rather than hijackable. Do not relax the session check to clear the
alert: when it is not a config change, a MAC that fails against the current principal is
a hijack or a pre-seed attempt on somebody else's memory.

### Tool calls refused

| What | Where |
|---|---|
| **Guards** | `guard.ai_tool_unknown` (high), `guard.ai_tool_denied` (warn), `guard.ai_tool_input_invalid` (warn), `guard.ai_tool_budget_exhausted` (warn), `guard.ai_too_many_concurrent` (warn) |
| **Metrics** | `ai_tool_calls_total{outcome="denied"}`, `{outcome="error"}`, `{outcome="budget_exhausted"}`, against `{outcome="attempted"}` |
| **Doctor check** | `ai_tools` |

`attempted` counts every call the model asked for and the other outcomes are subsets of
it, so a success rate is `(attempted - denied - error) / attempted` and never a share of
the family sum. Getting that wrong makes a denial storm look like a small slice of a
large number.

`guard.ai_tool_unknown` rising means the model is naming tools this tenant's registry
does not carry. After a deploy that is a rename; otherwise it is somebody walking the
registry to see what exists. Registering a tool never auto-exposes it, which is why the
probe returns nothing useful.

`guard.ai_tool_denied` is the per-tool authorizer refusing, and a rise is either a
misconfigured hook or the same probing one layer in. `guard.ai_tool_input_invalid` is
model-generated arguments failing their bound, their JSON parse, the prototype-safe
reconstruction or the schema. Remember that the validator rebuilds arguments from the
declared whitelist, so an argument a tool forgot to declare never reaches the handler and
looks like the model being wrong.

`guard.ai_tool_budget_exhausted` and `guard.ai_too_many_concurrent` are load rather than
attack: the tool loop hit its round or token ceiling, or the tenant is already at its
admission cap for in-flight streams.

```bash
node ace tenant:doctor --check=ai_tools
```

`ai_tools_unauthorized` means no `authorizeTool` is wired, and tool calling stays
fail-closed until you wire it or record `acknowledgeUnauthorizedTools`. If
`too_many_concurrent` is what is firing, review `maxConcurrentPerTenant` against your
connection pool rather than raising it blind: the cap is per process and bounds total
in-flight streams, not tool loops exactly.

### Action tools are down

| What | Where |
|---|---|
| **Guards** | `guard.ai_action_ledger_unavailable` (high), `guard.ai_tool_action_disabled` (high), `guard.ai_tool_confirmation_unmatched` (warn) |
| **Metrics** | `ai_guard_rejections_total{guard="guard.ai_action_ledger_unavailable"}`, and the per-tenant `ai_tool_action_executed`, `ai_tool_action_replayed`, `ai_tool_confirmation_required`, `ai_tool_confirmation_unmatched` |
| **Doctor check** | `ai_tools` |

`guard.ai_action_ledger_unavailable` means the at-most-once fence for a confirmed action
could not be written, so the mutation was refused. That is correct and it also means
action tools are unavailable for that tenant, which is an availability event somebody has
to see. The alternative is worse than an outage: a stream that dies after the effect
fired and before it completed is never cached, so the client retries, the model
re-proposes, the human confirms again, and the mutation happens twice. Read tools are
untouched, so the blast radius is exactly the mutating surface.

`guard.ai_tool_action_disabled` on a deployment that is supposed to have action tools on
means the kill-switch is off in this environment, or a tool carries `mode: 'action'` that
the config never enabled. Off by default is the design: an indirect prompt injection can
propose a write, but it cannot perform one.

`guard.ai_tool_confirmation_unmatched` fires in ordinary operation, so watch it by rate.
A model re-proposing different arguments after a human confirmed the first version lands
here, and so does a client retrying a token that has already been spent. Silence would be
worse than noise: without this signal, a proxy stripping `X-Ai-Tool-Confirmation` and a
model rephrasing a number are indistinguishable, and both read as the feature quietly not
working.

```bash
node ace tenant:doctor --check=ai_tools
```

The action posture comes back as `ai_tools_action_enabled`,
`ai_tools_action_needs_audit`, `ai_tools_action_no_summary` or
`ai_tools_action_auto_execute`. To answer "did the effect actually fire", read
`backoffice.ai_action_ledger` rather than the audit chain: an `intent` row proves the
call was about to happen, and the ledger row proves that it did. Its `effect_key` is the
confirmation token's own MAC and every mint carries a fresh nonce, so a conflict there
can only mean that exact token already fired.

### Companion pairing tokens being refused

| What | Where |
|---|---|
| **Guards** | `guard.ai_companion_token_invalid` (high), `guard.ai_companion_payload_rejected` (warn) |
| **Metrics** | `ai_guard_rejections_total`, `ai_companion_payloads_total{outcome="refused"}`, `ai_companion_session_endings_total{outcome="expired"}` |
| **Doctor check** | `ai_companion_gate` |

Read this one on the **counter**, never on the event. `guard.ai_companion_token_invalid`
is classified `count-only` precisely because the handoff is the one route in this
package an anonymous caller can reach: if it broadcast, somebody could flood it and
consume the shared high-severity dispatch budget, taking every other high guard's
alerting down with it. So there is no `IsthmusGuardTripped` to subscribe to here. Alert
on `ai_guard_rejections` for this tenant instead.

A trickle is ordinary. A token dies in two minutes and is burned by the first use, so a
person who scans a stale QR produces exactly one of these and re-pairs. What is worth
paging on is a sustained rate against one tenant, because that is the shape of somebody
replaying tokens lifted from an access log, and the whole reason a live credential is
allowed to ride a QR URL at all is that this counter makes reuse loud.

Before you assume an attack, check the rate limit is doing its job. The handoff is
bounded at `ai.companion.handoffPerMinute` per tenant and session, so a real flood shows
up as `rate_limited` refusals as well; a rising token-invalid counter with no rate-limit
refusals beside it is more likely a client bug, usually a page that re-posts the same
token on a retry after the first attempt already burned it.

`ai_companion_session_endings_total{outcome="expired"}` climbing at the same time is a different
incident wearing the same clothes: sessions are being opened and nothing is ever posted
into them. That is almost always a QR the host page is building wrong, and no token ever
reaches this service to be refused.

```bash
node ace tenant:doctor --check=ai_companion_gate
node ace tenant:ai:audit --op=companion
```

The doctor check reports the posture and the two bounds a token is spent under. The
audit query is what answers "did the phone ever post": a refused handoff and an accepted
one are two rows with the same session hash, and no row at all means nothing arrived.

### Companion sessions somebody else's

| What | Where |
|---|---|
| **Guards** | `guard.ai_companion_session_invalid` (high), `guard.ai_companion_stream_cap` (warn) |
| **Metrics** | `ai_guard_rejections_total`, `ai_companion_sessions_total{outcome="refused"}`, `ai_companion_bus_total{outcome="reconciled"}` |
| **Doctor check** | `ai_companion_gate` |

This one fires on the AUTHENTICATED side, which is what makes it worth a page rather
than a counter. A session handle is `<sessionId>.<mac>`, minted by this service, and the
two halves never travel apart in any client documented here. A handle that does not
verify is therefore not a client bug, it is a request presenting a read capability that
was not issued to the principal making it, and the asset behind it is a document
somebody photographed.

An expired session does NOT trip it. Expiry answers `companion_session_invalid` with no
guard event at all, which is deliberate: the common case must not bury the rare one.

Start from the principal. The trip carries a tenant and a reason (`handle_unverified`
means the MAC did not check out, `owner_mismatch` means it did but the record belongs to
somebody else), and the audit trail's `companion` rows carry a hashed principal you can
join against the desktop rows for the same session. If the reason is `handle_unverified`
across many sessions at once and nothing else is wrong, check whether `APP_KEY` was
rotated: every live handle was minted under the old key and none of them verify any more.

`guard.ai_companion_stream_cap` beside it is usually unrelated and usually benign,
somebody with several tabs open. It counts across replicas rather than per pod, so the
number an operator sees is the number that was configured.

`ai_companion_bus_total{outcome="reconciled"}` climbing is the third signal on this page and
means neither of the above: pub/sub is not delivering on that pod and the heartbeat's
reconcile read is doing the work instead. Delivery still happens, roughly a heartbeat
late. There is deliberately no doctor check for it, because `tenant:doctor` runs in a
CLI process whose bus never subscribed to anything and would report green while every
serving pod was degraded.

### Async ingestion refusing submissions

| What | Where |
|---|---|
| **Guards** | `guard.ai_ingestion_queue_unavailable` (high), `guard.ai_ingestion_denied` (warn), `guard.ai_embedding_quota_exhausted` (warn), `guard.ai_dimension_mismatch` (warn), `guard.ai_rowscope_refused` (warn), `guard.ai_embedding_metadata_scope_conflict` (warn) |
| **Metrics** | `ai_ingestion_total{outcome="submitted"}` against `{outcome="completed"}` and `{outcome="failed"}` |
| **Doctor check** | `ai_embedding_binding` |

`submitted` minus `completed` minus `failed` is the in-flight backlog rather than a
discrepancy, and watching that gap is the whole reason the three share a family. A
backlog that grows with no failures is a worker that is not running.

`guard.ai_ingestion_queue_unavailable` refuses the submit with a 503 rather than running
the ingest inline. Falling back inline would re-impose the request-path deadline the
offload exists to remove, at the exact moment the infrastructure is least healthy, and it
would break the contract that a 202 with a job id already made to the client. So a rise
here is a queue incident, not an AI one: check Redis and the worker before anything in
this satellite.

`guard.ai_dimension_mismatch` after a model change is the index protecting itself. A
vector whose length does not match the migrated dimension is rejected before the insert,
because a mixed-dimension index mis-ranks retrieval silently rather than failing. The fix
is a re-index under the new model, not a widened check.
`guard.ai_embedding_metadata_scope_conflict` is the same discipline elsewhere: with
`encryptMetadata` on, a metadata-containment retrieval scope cannot run, and refusing it
beats returning zero rows that read as an empty corpus.
`guard.ai_rowscope_refused` means the tenant is on logical placement, which the vector
store will not run inversion-sensitive data on.

```bash
node ace tenant:doctor --check=ai_embedding_binding
node ace tenant:vector:provision
```

`ai_embeddings_table_missing` means the table was never provisioned for that tenant, and
the provision command creates the `vector` extension where each tenant's data actually
lives.

### An erasure that reported success and deleted nothing

| What | Where |
|---|---|
| **Guards** | `guard.ai_auto_purge_failed` (high) |
| **Metrics** | The per-tenant `ai_auto_purge_failures`, `ai_guard_rejections_total{guard="guard.ai_auto_purge_failed"}` |
| **Doctor check** | `ai_compliance` |

The tenant-lifecycle auto-purge runs on `TenantDeleted` and `TenantAnonymized`, and it
must not throw into a core command that has already committed. So it cannot roll anything
back, and a swallowed failure would be an erasure that reported success and deleted
nothing. It emits this guard and a metric instead, which is why both belong on your alert
list: nothing in the request path will ever show you this.

```bash
node ace tenant:ai:purge --tenant=<id> --principal=<userId> --dry-run
node ace tenant:ai:purge --tenant=<id> --principal=<userId>
node ace tenant:ai:purge --tenant=<id> --force
node ace tenant:doctor --check=ai_compliance
```

Re-run the purge explicitly, with `--dry-run` first so you see the per-step summary
before anything is deleted. The dry run prints a preview line and writes nothing; the
real run is the one that prints the per-step summary, four rows in order: `epoch`,
`memory`, `companion`, `embeddings`. `ai_compliance_redis_unreachable` is the usual cause, because three of
those four go through Redis (the cache epoch bump, the memory erasure and the
companion-session sweep); `ai_compliance_redis_key_prefix` is the confirmation that both
Redis sweeps are prepending your `keyPrefix` to their `SCAN MATCH`, which is what stops a
right-to-erasure from being a silent no-op against a namespace nothing lives in.

A `companion` row reading `failed [companion_payload_unreadable]` means one stored
session was written by a build this one cannot read, which happens during a rolling
deploy. Nothing was erased for that record and nothing was destroyed on a guess; re-run
the purge once the rollout has finished.

The immutable audit chain survives a purge by design. There is no content in it to
erase, which is exactly why erasure never has to chase data into an append-only log.

### The deploy will not boot

| What | Where |
|---|---|
| **Guards** | `guard.ai_route_mount` (high), `guard.ai_streaming_capability` (high), `guard.ai_config_invalid` (warn) |
| **Metrics** | `ai_requests_total` flat on the new replicas while the old ones carry traffic. `ai_guard_rejections_total{guard="guard.ai_route_mount"}` exists but nobody scrapes a process that never finished booting |
| **Doctor check** | `ai_membership_gate` |

These are the config-phase guards, and they abort the deploy on purpose: a malformed AI
block must fail the rollout rather than surface as the first tenant stream failing at
3am. The signal is the abort message, which names the guard id, plus the flat request
counter on the new instances.

`guard.ai_route_mount` means the AI routes were mounted with an effectively absent
middleware chain (`undefined`, `null`, `''`, or the empty array that `group.use` accepts
and that guards nothing), or without a membership gate. There is no public opt-out
because there is no legitimate unauthenticated mount for tenant-scoped, cost-bearing
routes; the kernel's equivalent gate only warns, which is too weak here. Pass
`TenantGuard` first so `request.tenant()` is resolved, then your auth middleware so a
principal exists, and either wire `config.ai.authorizeAIAccess` or record
`acknowledgeNoMembershipGate: true` to state the posture deliberately.

It also refuses when `config.ai.extract.review` declares rules and the machinery that
makes an approval evidenceable is missing: no `APP_KEY` to bind the approval with, or
`config.ai.audit.enabled: false` so no ledger records it. The reason field says which
half (`review_without_app_key` or `review_without_audit`). Left running, every
extraction that fires a rule is charged to the tenant and then refused with a
retryable 503 that never succeeds, with nothing written down anywhere.

`guard.ai_streaming_capability` means a provider was registered that cannot stream.
`guard.ai_config_invalid` names the malformed key directly.

```bash
node ace tenant:doctor --check=ai_membership_gate
```

Once the app boots, that check answers the same question in the same words:
`ai_membership_gate_missing` for the refusing posture and
`ai_membership_gate_acknowledged` for the recorded one, so a deliberate choice and an
oversight never look alike in a report.

## Two changes that do not roll back

Everything else in this satellite is config-gated or additive and reverts cleanly. These
two do not, and both fail in a way that reads as a different incident, which is the
reason they have entries here rather than a line in a changelog.

### After the embedding binding migration

| What | Where |
|---|---|
| **Guards** | `guard.ai_scope_mismatch` (critical) |
| **Metrics** | `ai_guard_rejections_total{guard="guard.ai_scope_mismatch"}`, `ai_errors_total` |
| **Doctor check** | `ai_embedding_binding` |

The per-tenant migration adds a `tenant_binding` column that is `NOT NULL` with no
default, plus a `CHECK` constraint pinning the physical table to one tenant. Roll the
binary back on its own and the old code stops sending the column, so every insert is
refused and every read trips the guard. The failure looks like a cross-tenant incident
and is a deployment-order mistake.

**Forward is the cheap path.** Every statement in the migration is re-runnable, so an
interrupted run (a validation scan hitting a lock timeout, reported as
`ai_embedding_binding_not_validated`) is fixed by running it again rather than by
dropping anything:

```bash
node ace tenant:migrate                              # every tenant, re-runnable
node ace tenant:doctor --check=ai_embedding_binding  # confirm, per tenant
```

It is metadata-only and needs no maintenance window. `ADD COLUMN` with a default lands in
`pg_attribute.attmissingval` rather than rewriting the table, the default is dropped
immediately after so every writer must state which tenant it believes it is writing for,
and the constraint is added `NOT VALID` then validated under `SHARE UPDATE EXCLUSIVE`,
concurrent with reads and writes. That split is only real when the statements commit
separately, which is why the migration disables its transaction and why a partially
applied state is normal rather than an error.

**If you must go back**, the order is not optional: roll the schema back first, then the
binary.

```bash
node ace tenant:migrate:rollback
```

### After the audit field-set cutover

| What | Where |
|---|---|
| **Guards** | `guard.ai_audit_chain_broken` (critical), `guard.ai_audit_write_failed` (warn) |
| **Metrics** | `ai_guard_rejections_total{guard="guard.ai_audit_chain_broken"}` |
| **Doctor check** | `ai_audit` |

New audit rows are written under canonical field set v2 and carry `fields_version` on the
row itself, so a verify recomputes each row's checksum under the version that row was
actually written with. A binary that only knows v1 recomputes a v2 row under v1 and
reports a break at the first v2 `seq`. The chain is intact and the reader is old, but the
alert is `guard.ai_audit_chain_broken` at critical, so it will page somebody who has
every reason to believe they are looking at tampering.

**Roll forward.** Deploy a binary that knows v2 and re-run the verify:

```bash
node ace tenant:ai:audit:verify --json
node ace tenant:doctor --check=ai_audit
```

**Never re-stamp `fields_version` on a persisted row** to make a verifier happy. The v2
field set leads with the version marker itself, precisely so that flipping the stored
value breaks that row's checksum instead of silently re-interpreting it under a field set
it was never written with. Editing it converts a reader problem into a real chain break,
and every checksum after it too.

The export carries `fieldsVersion` per row for the same reason. An external verifier
re-walking a file that spans the cutover would otherwise have to guess when the deploy
happened, and a file spanning it could not be verified at all.

## Read next

- [AI security & threat model](/guides/satellites/ai-security) — the guard catalogue, the threat vectors, the invariants, and the production hardening checklist these entries assume you have worked through.
- [AI satellite](/guides/satellites/ai) — the how-to for every feature named above: cost governance, provider health, retrieval, audit, compliance.
- [AI tools](/guides/satellites/ai-tools) — the authoring guide for the tool registry, the authorization hook, and the action-tool posture.
- [Exceptions](/reference/exceptions) — every AI error code with its HTTP status and whether a retry can help.
- [Isthmus guard registry](/reference/isthmus) — the guard taxonomy, severities, and dispatch budgets the AI guard ids ride on.
- [Health & metrics](/guides/health) — where `tenant:doctor` and the `/metrics` scrape fit in the wider operational picture.
