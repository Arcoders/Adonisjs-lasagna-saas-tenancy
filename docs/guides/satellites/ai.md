---
title: AI satellite
description: A per-tenant, cost-metered, SSRF-pinned streaming spine with a pluggable provider contract (Claude, DeepSeek, Kimi) that composes the kernel isolation, metering, resilience and secrets rails instead of laying parallel track.
---

# AI

`@adonisjs-lasagna/ai` is the streaming gateway for Lasagna. It ships the piece an
AI feature actually needs to be safe in a multi-tenant SaaS: a streaming spine
that meters cost per chunk, aborts mid-stream on budget, timeout, tenant suspend
or client disconnect, and reaches every model provider through the kernel's
IP-pinned fetch so an AI-initiated request can never be turned into an SSRF. It
composes the existing rails (isolation, quotas, resilience, secrets) rather than
building a parallel stack.

This release ships the full satellite on top of that choke point: the
`StreamExtensionService`, the `AIProviderContract` with a per-tenant default-deny
allow-list and a streaming-presence gate, three real providers (Claude, DeepSeek,
Kimi), and the fail-closed `POST /ai/chat` SSE endpoint with a membership gate,
idempotent replays and mid-stream suspension handling. Building on the same
choke point: the per-tenant vector store, retrieval (RAG), encrypted conversation
memory, an append-only audit of every op, and GDPR-grade erasure with data
residency. For the consolidated threat model behind all of it (the 28 vectors,
the invariants, and a production hardening checklist), see
[AI security & threat model](/guides/satellites/ai-security).

## Install

```bash
npm install @adonisjs-lasagna/ai @adonisjs-lasagna/saas-tenancy
node ace configure @adonisjs-lasagna/ai
```

`@adonisjs-lasagna/saas-tenancy` (the core) and `@adonisjs/core` are required
peers. `node ace configure` registers the provider in `adonisrc.ts` and publishes
the satellite's migrations, which land in two places and so take two runs:

```bash
node ace migration:run --connection=backoffice
node ace tenant:migrate
```

Five tables land in the shared **backoffice** schema, because every one of them
has to outlive the tenants they describe:

| Table | What it holds |
| --- | --- |
| `ai_audit_logs` | The append-only, hash-chained attribution row for every egress. See [Audit](#audit) |
| `ai_action_ledger` | The at-most-once fence for a confirmed action tool. See [AI tools](/guides/satellites/ai-tools) |
| `ai_audit_checkpoints` | Archive anchors for the chain |
| `ai_audit_replication_checkpoints` | Off-site anchors. See [Get the chain off the box that can drop it](#get-the-chain-off-the-box-that-can-drop-it) |
| `ai_extraction_feedback` | One row per extracted field a human later corrected: the field's name and the model's own confidence, never its value. This is the correction loop's numerator |

One table lands in **each tenant's own** schema, because its rows are tenant data
rather than a record about the tenant:

| Table | What it holds |
| --- | --- |
| `ai_embeddings` | The vector store. Needs the `vector` extension first: see [Provision pgvector](#vector-store-embeddings) |

Skipping `tenant:migrate` is the failure worth naming, because it does not look
like a missing migration: `/ai/embed` and every retrieval fail on a relation that
is not there, one tenant at a time.

## Configure

Declare an `ai` block in `config/multitenancy.ts`. It is validated eagerly at
boot (`assertAiConfig`), so a missing key or a bad shape fails at startup rather
than at the first stream.

```ts
import { defineAiConfig } from '@adonisjs-lasagna/ai'

// inside your multitenancy config:
ai: defineAiConfig({
  // Default-deny per tenant (G12): a provider is selectable only if listed here.
  allowedProviders: ['claude', 'deepseek'],
  defaultProvider: 'claude',

  claude: {
    apiKey: env.get('ANTHROPIC_API_KEY'),
    defaultModel: 'claude-opus-4-8',
    // apiVersion: '2023-06-01',      // pins the anthropic-version header
    // allowedModels: ['claude-opus-4-8', 'claude-haiku-4-5'],
  },
  deepseek: {
    apiKey: env.get('DEEPSEEK_API_KEY'),
    defaultModel: 'deepseek-chat',
    // baseUrl: 'https://api.deepseek.com', // BYOK / self-host override
  },

  heartbeatMs: 15000, // must stay below any upstream proxy idle timeout
}),
```

Every value has a named-constant default and a config override, so nothing is
hardcoded at a call site. Keys are read from the environment; they are never
logged and never placed in a prompt, an error, a metric or a span. A missing key
for an allow-listed provider fails config validation at boot.

### Budget the aiTokens quota

The gateway reserves every stream's worst case against the `aiTokens` quota
before the provider is called (the fail-closed reserve rail), and settles the
actual per chunk. Budgets live where every other quota does:

```ts
// config/multitenancy.ts
plans: {
  defaultPlan: 'free',
  definitions: {
    free: { limits: { aiTokens: 50_000 } }, // per-tenant daily cap
    pro: { limits: { aiTokens: 5_000_000 } },
  },
  // Fleet-wide cap across ALL tenants, checked in the same atomic reserve: the
  // denial-of-wallet backstop for a shared managed provider account (G13).
  operatorCeiling: { aiTokens: 20_000_000 },
},
```

With NEITHER a per-plan `limits.aiTokens` nor `plans.operatorCeiling.aiTokens`
configured, the kernel treats the quota as an unlimited plan: the reservation is
an inert handle, no Redis is touched, and the endpoint runs unmetered. That is
convenient in development and a denial-of-wallet exposure in production, so the
`ai_budget` doctor check reports the posture and the provider logs a boot
warning. Set `config.ai.acknowledgeUnbudgetedAiTokens: true` to accept the risk
explicitly (the check keeps reporting it). A host that budgets `aiTokens` through
a dynamic `plans.getPlan` is invisible to the static boot read, so the boot side
never refuses to mount; the doctor check is the run-time-aware view.

### Rate-limit the provider keys

`config.ai.rateLimit` caps requests-per-window per tenant and per provider key,
a different rail from the token budget: the reserve caps token spend, this caps
request rate, and together they close the BYOK / denial-of-wallet vector.

```ts
ai: defineAiConfig({
  // ...
  rateLimit: { limit: 60, windowSeconds: 60 }, // 60 requests/min per tenant-key
}),
```

Each streamed request consumes one hit against
`ext:ai:<op>:<tenant>:<keyFingerprint>`, where the fingerprint is a one-way hash
of the active provider key (never the key). Over the window is a fail-closed 429;
a limiter-backend outage is a fail-closed 503, never a silent pass. A replay
served from the idempotency cache does not consume it. Absent, the token reserve
is the only cost cap. The trip rides the `IsthmusGuardTripped` channel as
`guard.ai_rate_limited`.

### Stop paying for a provider that is down

`config.ai.providerCircuit` is the satellite's own breaker over LLM and embedding egress.
It is **on by default**, and it is a different rail from core's `circuitBreaker` block:
core's breaker probes the tenant's Postgres, which is a useful pre-flight and a completely
different question, because it cannot observe a provider at all. Without this one, a vendor
that is failing or has slowed to a crawl gets dialed on every request, and every attempt
still costs a reservation and a rate-limit hit before it fails.

```ts
ai: defineAiConfig({
  // ...
  providerCircuit: {
    windowMs: 60_000, // the sliding window both rates are measured over
    volumeThreshold: 20, // observations needed before either arm may trip
    errorRateThreshold: 0.05, // 5% of the window failing opens it
    slowTtfbMs: 10_000, // a call slower than this to its FIRST fragment counts as slow
    slowRateThreshold: 0.5, // half the window slow opens it too
    openMs: 30_000, // how long it refuses before admitting one probe
  },
}),
```

The circuit is keyed on the **credential**, not the tenant. A shared operator key
aggregates every tenant's observations, so it reaches the volume threshold quickly and
trips while the outage is still happening; a BYOK key gets its own circuit, so one tenant's
revoked key cannot refuse anybody else's traffic. A per-tenant breaker would need
`tenants x volumeThreshold` observations and would never trip for the small tenants who
most need it.

`volumeThreshold` is what makes "on by default" safe rather than reckless: below it neither
arm can open the circuit however bad the sample looks, because two failures out of two is
evidence about two requests, not about a provider.

The latency arm measures **time to first fragment**, and it trips on a slow-call *rate*.
Total stream duration tracks how long the answer is, so a cap on it would open the circuit
on a long reply; and at a twenty-observation window a "p99" is just the maximum, so a
percentile rule would open on a single slow answer.

An open circuit refuses with **503 `provider_circuit_open`** and a `Retry-After` matching
what is left of the open window. It is a distinct code from `provider_unavailable` on
purpose: "we refused" and "they failed" are different incidents with different fixes.
Admission runs before the quota reservation, so a refused request holds no budget at all.

**Re-routing is off by default and, when on, is never a bare retry.**

```ts
providerCircuit: {
  reroute: true,
  // Optional. Asked per tenant, and it can only narrow: absent means every tenant
  // on this deployment may be re-routed, which is what `reroute: true` meant before
  // this hook existed.
  rerouteResolver: (tenant) => tenant.plan !== 'sovereign',
},
```

A silent retry against a second provider is a residency bypass wearing a resilience
costume: the tenant's posture, the allow-list and every other gate were evaluated against
the provider that was *selected*. With `reroute` on, a candidate re-enters the entire gate
chain from the top, so a `config.ai.residency` posture is never quietly widened by a
re-route. If you want both, say so in both places.

How that refusal *looks* depends on whether you declared a model catalog, and it is worth
knowing before an incident rather than during one. Without `config.ai.models`, a posture
that refuses the candidate refuses the **request**, with its own loud `403`. With a
catalog, the posture is a filter on the candidates instead: the request goes to a row the
posture does approve, or, if the posture leaves nowhere to go, stays where it was and the
breaker answers `503`. Equally safe either way — but on the second shape, a posture too
narrow for your re-route config reads as an ordinary outage, so check
`config.ai.residency` before you go hunting a vendor.

The two switches answer different questions, which is why there are two. `reroute` is the
**deployment** saying it is wired for a second vendor; `rerouteResolver` is a **tenant's own
contract** saying their data may cross to one, which can mean another jurisdiction and a
price sheet nobody quoted them. A resolver that throws, takes longer than a second, or
answers with anything other than `true` reads as no. Note what that costs and what it does
not: declining to re-route is not declining to serve. The request goes to the provider it
was always going to use, and if that one really is down the breaker answers 503 with a
`Retry-After`, which is the honest answer to an outage.

**Moving to another model of the same provider is not a re-route.** The two are separated
on purpose: the same vendor under the same contract in the same jurisdiction at the same
price is routing, and it needs nobody's permission. Crossing to a different provider is
the part that is a compliance event, and it is the only part `rerouteResolver` gates.

The `ai_provider_circuit` doctor check reports the live posture: whether the breaker is
enabled, whether re-routing is widening egress, and which circuits are open or probing.
Circuits are identified there (and in guard metadata) by an opaque `ctok_` token, never by
a key fingerprint, so a doctor report pasted into a ticket is not an inventory of your
provider keys.

### Budget the spend in money, not just in tokens

`config.ai.cost` turns the token rail into a currency rail. Absent, nothing changes:
no estimate is computed, no cost hold is placed, and `aiTokens` stays the only cap.

The gap it closes is that tokens are not money. A per-plan `aiTokens` budget bounds how
much text a tenant may generate, but a request against an expensive model and a request
against a cheap one draw identically against it, so a tenant can stay comfortably inside
its token budget while its bill triples. This block prices each call before it happens.

```ts
ai: defineAiConfig({
  // ...
  cost: {
    // The price book is yours, entirely. The library ships no vendor prices, so nothing
    // here goes stale on a vendor's schedule or ignores your negotiated rate.
    priceBook: (tenant, { provider, model }) => PRICES[provider]?.[model] ?? null,
    currency: 'USD', // an opaque label: printed, never converted
    maxRequestMicros: 500_000, // no single request may exceed 0.50
    softThresholdRatio: 0.8, // warn the client from 80% of the budget onward
  },
}),
```

A `ModelPrice` is `{ inputMicrosPerKToken, outputMicrosPerKToken, requestMicros? }`, in
integer micro-units of whatever `currency` means to you, per thousand tokens. Micros
because input prices run around three millionths of a unit per token and in cents every
ordinary request rounds to zero.

**The budget is one more quota, not a second ledger.** Budget `aiCostMicros` in
`config.plans` exactly like any other quota, and it inherits the fail-closed reserve, the
per-plan limit, `plans.operatorCeiling`, the Redis atomicity and the reservation TTL:

```ts
plans: {
  definitions: {
    pro: { limits: { aiTokens: 2_000_000, aiCostMicros: 20_000_000 } }, // 20.00 a day
  },
  operatorCeiling: { aiCostMicros: 500_000_000 },
}
```

Configuring the governor and then leaving `aiCostMicros` unbudgeted is a **boot abort**:
every request would be priced, recorded, and enforced against nothing. Set
`cost.acknowledgeUnbudgeted: true` if you genuinely want only the per-request cap. The
`ai_cost_budget` doctor check reports the live posture either way.

**An unpriced model is refused, not admitted free.** A `priceBook` that returns `null`,
throws, or returns a malformed shape means this call cannot be metered, so it is refused
with **402 `cost_price_unknown`** before anything is reserved. Admitting it would put
unbounded, invisible spend outside the very budget the block exists to be. Keep the price
book and `allowedModels` in step: a model you allow but do not price now fails closed.

**A model priced at zero is served, not refused.** Rates of `0` are a price, which is
the honest description of a self-hosted endpoint in an otherwise-priced catalog: the
request is governed, its audit row reports a cost of zero rather than a null, and no
currency hold is placed because there is nothing to hold. Only a price book that
answers `null`, throws, or returns a malformed shape is an unpriced model.

The input side is estimated as `ceil(promptChars / 4)` over the assembled prompt, and
`settle` then corrects it from the provider's actuals. The estimate is deliberately biased
high, which is why `charsPerTokenEstimate` may be lowered but never raised: a larger
divisor under-reserves, and because settle clamps to its reservation the excess would stop
being *recorded* rather than being refused. When that happens anyway, the
`ai_cost_estimate_clamped` counter is how you see it.

Every response carries `X-Ai-Budget-Remaining`, and past the soft threshold an
`X-Ai-Budget-Warning` too, so a client learns it is near the ceiling instead of meeting a
surprise 402. `GET /ai/budget` returns the same position as JSON
(`{ limit, spent, remaining, currency, softThreshold }`) and costs nothing to call, so a
client can poll it to pace itself. Both the estimate and the settled figure land in the
audit row as `estimated_cost_micros` and `actual_cost_micros`; the gap between them is the
evidence that the estimator is calibrated for your traffic.

What this does **not** do: the library does not know what anything costs, so a stale price
book is enforced precisely and wrongly and nothing here can tell. `currency` is a label
with no conversion anywhere. It meters what this library spends, never your own provider
calls or a key shared with something else. And the soft threshold notifies nobody: it sets
a header and increments a counter, and alerting is your stack's job.

### The allow-list and BYOK

`allowedProviders` is a per-tenant default-deny list. Registering a new provider
never auto-enables it for a tenant; the tenant must be allow-listed onto it. A
provider block may set a `baseUrl` for a BYOK endpoint; that URL is validated at
boot and, decisively, on every call, where the IP pin is the real boundary rather
than the boot-time check. The AI provider surface forbids the kernel's fetch
escape hatches (`trustedHost`, `allowLoopback`): those are scoped to a billing
host list and to loopback, and neither describes what an AI endpoint is.

The pin refuses plain HTTP and every loopback, private and link-local address, so
a `baseUrl` pointing at a machine on your own network does not work by default and
is not meant to. If that is what you are trying to configure, you want the next
section, not this one.

### Running a model you host yourself

vLLM, Ollama and TGI speak the OpenAI wire format, so the built-in
OpenAI-compatible provider already talks to them. What stops a stock deployment is
the address: they answer over plain HTTP on loopback or a private range, which is
exactly what the SSRF pin exists to refuse. Declaring the origin is how you say
that the address is infrastructure you run.

```ts
ai: defineAiConfig({
  // ...
  selfHosted: {
    // Exact origins: scheme, host, port, and nothing after the host.
    origins: ['http://vllm.internal:8000'],
  },
  deepseek: {
    // Required even when your server ignores it. Ollama and a stock vLLM accept
    // any bearer token, but the satellite refuses to boot with an empty key: a
    // key that is optional in config is a key that goes missing in production
    // against the endpoints that DO check it. Give it a placeholder.
    apiKey: env.get('VLLM_API_KEY', 'local'),
    baseUrl: 'http://vllm.internal:8000/v1',
  },
}),
```

### What a declaration does and does not buy

**A declared origin has to actually be internal.** It is resolved once and pinned
exactly like any other egress, and the address requirement is *inverted* rather
than dropped: the origin must resolve to loopback or a private range
(`127.0.0.0/8`, `::1`, `10/8`, `172.16/12`, `192.168/16`, `fc00::/7`). A declared
origin that resolves to a public address is refused, and so are link-local and
cloud metadata, which are not public but are not your model server either.

That last rule is the one that keeps this from being a way around the guard. If
you declare a public vendor and point `baseUrl` at it over plain HTTP, the request
never leaves: otherwise one config line would put your `Authorization: Bearer`
header on the open internet in cleartext. It also means declaring a public HTTPS
endpoint buys nothing, because that already works and never needed declaring.

**Matching is exact.** The whole parsed origin, with no wildcard and no suffix
rule, so `http://vllm.internal:8000` admits neither `http://vllm.internal.example.com`
nor a second port on the same host. Boot refuses an entry carrying a path, query
or credentials rather than ignoring the extra, because an operator who writes
`.../v1` believes it narrows the grant to that path and it does not. At most 16
origins, because this list is the deployment's whole answer to "which non-public
endpoints may this process dial", and that answer should be short enough to read
in one sitting.

**Nothing else is relaxed.** Redirects are still never followed, deadlines and
cancellation still apply, and the egress still passes every gate in the chain.

**It is never consulted for a URL that came off a request.** The document fetch
behind `/ai/ingest` is the case worth naming, because it takes a URL from the
caller and is therefore the attacker-influenced destination the pin is actually
for. It stays pinned whatever you declare here.

The trust argument is worth stating, because "an SSRF allow-list" sounds like a
hole. These origins come from the same file as your database password, and an
attacker who can write that file does not need an SSRF bug. The alternative is
genuinely worse: without this block the only way to serve a model of your own is
to put a public certificate in front of it, which pushes traffic that could have
stayed on the internal network out onto the internet and back.

Once it is configured, ask whether it is actually there:
`node ace tenant:doctor --check=ai_model_endpoint`. That check, the verdicts it
reports and how to give a provider of your own a probe are in
[AI models](/guides/satellites/ai-models).

A note on residency: `local-only` asks for an endpoint on **loopback**
specifically, not merely on an internal address. Declaring
`http://vllm.internal:8000` makes that endpoint reachable but does not satisfy
`local-only`, because a host on your network is still a hop off this machine.
Declare `http://127.0.0.1:8000` and point `baseUrl` there if `local-only` is the
posture you want.

### Presets, and what one is allowed to do

A preset is a name for a set of blocks you would otherwise write out by hand.
`defineAiConfig` expands it into exactly those blocks and removes the key, so
nothing past your config file knows a preset was involved: there is no preset
branch on the request path, and every gate reads the same fields it would read if
you had typed them yourself.

```ts
import { defineAiConfig } from '@adonisjs-lasagna/ai'

ai: defineAiConfig({
  preset: 'hardened',
  allowedProviders: ['claude'],
  claude: { apiKey: env.get('ANTHROPIC_API_KEY'), defaultModel: 'claude-opus-4-8' },
}),
```

Here is the whole table. There is no second one somewhere else, and the emptiness
of the middle column is the honest answer rather than an omission.

| Field | Default | `balanced` | `hardened` |
|---|---|---|---|
| `injection.onError` | `'open'` | unchanged | `'closed'` |
| `injection.scanRetrieved` | `false` | unchanged | `true` |
| `outputDlp.detectors` | none run | unchanged | all five built-ins |

`balanced` sets nothing, and that is worth a word. This package already ships the
strict choice nearly everywhere a choice exists: `allowedProviders` is default-deny,
an absent `retrievalFilter` is a 403 rather than a wide-open corpus, an absent
`authorizeTool` is a deny. There is very little left for a middle preset to tighten.
What the name buys you is being able to write down that you looked at the question.

There is no `open`. The only things it could plausibly set are the `acknowledge*`
flags, and each of those is a claim about your system that this package cannot
check, which is why every one of them is spelled out as something you say in
writing. One word turning six of them on at once is the opposite of that.

**Anything you write explicitly wins, field by field.** Adding a preset to a config
that already says something can never change what it said. `outputDlp: { detectors: [] }`
is a deliberate posture and survives `hardened` untouched; wiring
`injection: { classifier }` keeps your classifier and still gets `onError` and
`scanRetrieved` from the preset, which matters because those two do nothing at all
until a classifier exists.

<Callout type="warning">
`hardened` turns the five output detectors on in **block** mode, which is the
resolved default for `onMatch`. They are all decidable by a checksum or a
structural parse, so their false-positive rate is a property of the pattern rather
than of your corpus. If you would still rather measure first, write
`outputDlp: { detectors: [...], onMatch: 'observe' }` yourself; the preset fills
only what you leave out, so your `onMatch` stands.
</Callout>

<Callout type="danger">
A preset is expanded where the config is authored, so it only works through
`defineAiConfig`. Written into a bare object literal the boot aborts and tells you
so. That refusal is the point: the alternative is a config file naming controls
that are quietly off, which nothing downstream can tell apart from a deployment
that never asked for them.
</Callout>

A preset never changes content within a major version. Tightening `hardened` in a
minor would re-configure a deployment whose owner never touched it and has no reason
to look, so a new hardening arrives either as a new preset name or as a field you
write. A committed golden in the test suite is what holds that line.

## Mount the routes

Mount the gateway from `start/routes.ts`, passing your middleware chain with
TenantGuard first (so the tenant is resolved and lifecycle-checked) and your
auth middleware after it (so the principal exists for authorization and
idempotency). The mount function lives on its own subpath because it touches
the router service; the main entry stays safe to import from config files.

```ts
// start/routes.ts
import { multitenancyAiRoutes } from '@adonisjs-lasagna/ai/routes'
import { middleware } from '#start/kernel'

multitenancyAiRoutes({
  middleware: [middleware.tenantGuard(), middleware.auth()],
  // prefix: '/ai',
})
```

<Callout type="warning" title="Fail-closed mount (G4)">
The routes refuse to mount without a middleware chain, without `config.ai`, or
without a membership gate. There is no public opt-out like the reporting
dashboard has: AI routes are tenant-scoped and cost-bearing, so an unguarded
mount is never legitimate. An empty middleware array counts as absent.
</Callout>

`POST {prefix}/chat` accepts a JSON body (`messages`, optional `model`,
`maxTokens`, `sessionId`) and answers with an SSE stream of `token` frames
followed by a terminal `done` frame naming the outcome. `Last-Event-ID` is
honoured as a resume cursor. There is no GET or EventSource variant on purpose:
EventSource cannot carry a body, so prompts would ride the query string straight
into access logs.

The rest answer JSON: `/embed` and `/embed/jobs/:id` (vector ingestion),
`/retrieve` (similarity search), `/extract` (a document in, a validated object
out), `/budget` and `/audit`. `/extract` is mounted only when you have declared at
least one schema, because a route whose every answer is "no such schema" is worse
than no route; `/budget` and `/audit` are always mounted and answer at runtime
according to what you configured.

### Mount only the operations you use

Omit `operations` and every operation this version knows about is mounted, which is
what a host that never names them already gets. Name them and the rest are neither
mounted **nor loaded**: their controllers and services never enter the module graph.

```ts
multitenancyAiRoutes({
  middleware: [middleware.tenantGuard(), middleware.auth()],
  operations: ['extract', 'audit'],
})
```

The reason to write the list is what it does to the future. An operation this
satellite adds in a later version does not appear on its own in a deployment that
declared a list, so upgrading the package can never widen what you expose. New
surface is opt-in, always.

It is fail-closed on both ways a list can be wrong. An empty array refuses to mount,
because it asks for an AI gateway with no AI in it and silently mounting nothing
turns a config bug into a pile of 404s nobody can explain. A name this version does
not know refuses too, naming the vocabulary it accepts, so a typo can never read as
an operation you deliberately left out.

## The gate chain

Every priced operation runs the same ordered chain of gates, and the order is the
security rather than a coding convention. It is written down once, in
`AI_GATE_ORDER`, and each operation declares which stages it has:

| Stage | What it decides | Why it sits here |
|---|---|---|
| `tenant` | Which tenant this is | Nothing else can be decided without it |
| `access` | May this caller use AI at all | A denied caller must not be able to spend, reserve, or have their body parsed |
| `policy` | Which regulatory obligations govern this request | Every audit row stamps the resulting digest, and the first one lands before the provider is dialed |
| `authorize` | The operation's own gate (may they write to the index, which documents may they see) | Same reason as `access` |
| `validate` | Is the body well formed and within bounds | A body parsed for a caller who was going to be refused is work done for nobody |
| `replay` | Was this exact ask already answered | A cached answer must not consume the rate limit, take a hold, or reach a provider |
| `select` | Which provider and model | Residency judges a choice, and there is nothing to judge until one is made |
| `residency` | May this egress leave, given the tenant's posture | Before the rate limit and long before any hold |
| `rateLimit` | Is this key over its budget | Before the liveness handle and any reservation |
| `liveness` | The abort signal everything downstream shares | So a hangup stops the work, whatever it is |
| `cost` | What the worst case costs, and can this tenant afford it | The estimate is evidence on the intent row |
| `intent` | The durable pre-flight row | No intent on disk, no egress |
| `perform` | The work, its settled row and the response | |

Chat is the one operation not on the chain: its gates are interleaved with the
streaming spine, so it keeps its own copy of this sequence. That is a stated
limit rather than an oversight, and the two are kept aligned by review.

Every typed refusal past `access` answers with the code's pinned status and an
`{ "error": "<code>" }` body, carries `Retry-After` when the refusal knows when
it will stop refusing, and leaves an attribution row. The
[AI refusals reference](/reference/exceptions#ai-refusals) lists every code.

## Authorize access

`config.ai.authorizeAIAccess` is the AI membership gate, with the exact
contract of the kernel's `authorizeTenantAccess`: it receives the request
context and the resolved tenant, and returning `false` or throwing denies with
a 403. A throwing hook is treated as a denial rather than a 500, because an
erroring membership backend must fail closed. Unlike the kernel hook, which
only warns when unset, the AI mount requires this hook or an explicit
`acknowledgeNoMembershipGate: true`; the acknowledged posture logs a warning
at mount time and stays visible through the `ai_membership_gate` doctor check.

Tenant isolation is not user authorization: the gate scopes WHICH principals
may stream on a tenant's behalf. For WHICH documents a principal may retrieve,
see the `retrievalFilter` document ACL in [Retrieval (RAG)](#retrieval-rag).

## Idempotent replays

Send an `Idempotency-Key` header to make a chat retry-safe. A completed
response is cached per tenant, principal, session and key (an HMAC scope, so
no component ever appears in a cache key), and a retry inside
`idempotencyTtlMs` (default 60s) replays the same bytes, original event ids
included, with the `X-Ai-Idempotent-Replay: 1` header and zero provider cost.
The principal comes from `config.ai.resolvePrincipal` (default: the
`@adonisjs/auth` user id); a request with no resolvable principal gets no
idempotency at all, because a cached response must never be shareable across
unknown callers. Only completed streams are cached; aborted and failed calls
always retry fresh. Two genuinely concurrent identical requests both run and
both charge (the cache absorbs retries, it does not coordinate racers). When
`redactOutput` (below) is configured, the cached bytes are the redacted ones, so
a replay never reveals content the redactor stripped.

**A key stands for one operation.** The cached entry carries a keyed MAC over
what the client asked for (the messages and their roles and order, the model, the
resolved token cap, and the retrieval ask), so re-sending a key with a *different*
request is a 422 `idempotency_key_reused` rather than the first answer. This
matters because the alternative fix, folding the body into the cache key, would
turn the same mistake into a cache miss: both requests would run, and the client
would keep believing it had retry safety it never had. The remedy the refusal
names is a fresh key, not a retry. Mint one key per logical operation, not one per
user session.

<Callout type="info" title="What the key does not cover">
The MAC covers the client's request. Retrieved RAG matches, replayed memory turns
and the resolved document ACL are all decided *after* the cache lookup, so a
replay inside the TTL can serve an answer built from a corpus that has since
changed. Under a Redis outage the lookup fails open to "no replay", so the
conflict is a detection rather than a guarantee; set the idempotency resilience
policy to `fail-closed` if you need the refusal to be reliable.
</Callout>

## The shared answer cache

Idempotent replays hand a caller back their own earlier answer. The shared answer
cache hands them somebody else's: when two people in one tenant ask the same
question, the second is served the first's answer without a provider call. That is
the entire saving, and it is also the entire risk, so it is off unless you say
otherwise and the block refuses to be written ambiguously.

```ts
// config/multitenancy.ts
ai: {
  semanticCache: {
    // Required. Writing the block is not the same as asking for answer sharing,
    // so there is no default and boot fails if this is missing.
    enabled: true,
    // The staleness window. Default 120000, capped at 5 minutes.
    ttlMs: 120_000,
    // OPTIONAL, and it turns on a second tier. Absent, only byte-identical asks are
    // shared. Set, a question this close to one already answered is served that
    // answer. Cosine distance, strictly between 0 and 1; there is no default.
    maxDistance: 0.08,
    // How many recent questions the tenant's index remembers. Default 24.
    maxIndexEntries: 24,
  },
}
```

A request is only shared when its answer cannot depend on **who asked**. That is a
stricter test than "the requests are identical", and the difference is the whole
safety argument. A retrieval ask is bound into the cache address, but the document
ACL resolves per user *after* the lookup, so two colleagues can send byte-identical
requests and be entitled to different documents. Sharing on identical bytes alone
would hand one of them the other's documents with no error and no metric.

So four things disqualify a request, and each one is a way the answer depends on the
caller rather than on the question:

| Disqualifier | Why the answer would differ |
|---|---|
| A `retrieve` block | The document ACL is resolved per user after the lookup. |
| A `sessionId` | Conversation memory replays prior turns belonging to one caller. |
| `config.ai.tools` configured | The tool registry resolves per caller and tools act under the caller's authority. |
| An `X-Ai-Tool-Confirmation` header | A confirming request is never cacheable at all. |

The tools row is deliberately coarse: a deployment that configures tools gets no
answer sharing on chat, whether or not a given request would have advertised one.
Resolving the registry to find out costs a per-caller call, and it would have to run
before the cheapest possible cache lookup, which is the opposite of the point.

### The similarity tier

Everything above shares an answer between two asks that are **byte-identical**. Real
people do not write the same sentence twice, so `maxDistance` opts into a second tier
that serves an answer to a question that is merely *near* the one already answered.

It is off unless you set that number, and there is no default, because the right value
depends on the embedding model you chose and on what your product does when the guess is
wrong. Nothing in this package can know either.

How it works, in the order it happens:

1. The exact tier misses.
2. The ask is embedded, through the same metered path a RAG query embed uses: the same
   provider circuit, the same currency gate, the same `aiTokens` reservation. It costs an
   embedding call, which is roughly two orders of magnitude cheaper than the completion
   it is trying to avoid.
3. The tenant's index of recent questions is scanned for the nearest one within
   `maxDistance`, comparing only entries embedded by the same model and asked under the
   same chat model and output cap.
4. A neighbour inside the ceiling is served its answer, and the request writes an audit
   row with outcome `near_replay`.
5. Otherwise the chat runs normally, and when it completes, this question joins the index
   so the next person wording it differently finds this answer.

**Choosing `maxDistance`.** It is a cosine distance, and it is the same number
`/ai/retrieve` already reports as `distance` on every match it returns: 0 is the same
direction, 1 is unrelated, 2 is opposite. So do not copy a number out of this page. Put
a few dozen of your own questions through `/ai/retrieve`, look at the distances between
pairs you would be happy to see share an answer and pairs you would not, and pick a
ceiling under the second group. Boot refuses anything at or above 1, where two vectors
are orthogonal and the first question in the index would become the answer to all the
rest.

**What is never compared.** A request longer than 2000 characters gets no similarity
lookup and is never remembered. Reading only its opening would mean two long asks that
agree for a page and then ask opposite things embed to nearly the same vector, and one
would get the other's answer with nothing to show which sentence was skipped. Such a
request still gets the exact tier, which reads all of it.

**What it costs when it fails.** Nothing to the caller. A deployment with no embeddings
configured, a `local-only` residency posture that refuses to ship the question to a
remote embedder, an open embedding circuit, a budget refusal, a Redis blip: every one of
them means no near hit and an ordinary chat. A chat is never refused because an
optimisation could not run. The failures themselves stay visible in the signals that
already exist, `ai_retrieval_errors` and the provider circuit.

<Callout type="warning" title="This is the one place an answer is guessed">
Everything else in this satellite refuses to guess on the request path. This feature
guesses that two byte-identical asks deserve one answer, and for up to `ttlMs` it
will keep serving an answer whose right value has changed. If a stale reply would be
a correctness problem in your product rather than a cosmetic one, leave it off: the
per-caller `Idempotency-Key` replay gives you retry safety with none of this risk.

`maxDistance` is a second, larger guess on top of the first: that two DIFFERENT
questions deserve one answer. Enable that tier only where being approximately right is
useful, and never where a customer acts on the reply as if it were about their case.
</Callout>

<Callout type="info" title="A shared answer carries no session">
A request with no `sessionId` mints a new conversation session, and the token comes
back on `X-Ai-Session`. That token is a capability over one caller's history, so it is
stripped from the shared copy: a shared hit returns the answer and no session header.
The caller gets an answer rather than a conversation, which is the honest description
of what a shared entry is. Their own `Idempotency-Key` replay still returns the token,
because that entry really is theirs.
</Callout>

### What it costs you to audit

A shared hit writes an audit row with outcome `shared_replay`, which is a different
outcome from `replayed` on purpose. `replayed` means a caller received their own
earlier answer; `shared_replay` means they received one computed for somebody else.
That is the difference between a retry and a disclosure, and it is the question an
investigation actually asks, so it is a value you can filter on rather than a boolean
you have to join to a timestamp.

A near hit writes `near_replay` instead, and the split is the same argument one level
down. `shared_replay` says the caller got somebody else's answer to the question they
asked; `near_replay` says they got somebody else's answer to a DIFFERENT question that
your distance ceiling judged close enough. The second is the one you would have to
defend, so it is a value you can filter on rather than something to reconstruct from the
configuration that was live that week. The distance itself is not on the row: the ceiling
is yours and you can read it out of your own config, and the row records what was served
rather than the arithmetic that chose it.

The `ai_semantic_cache_total` metric family counts `hit`, `near_hit` and `miss` over the
requests that were **eligible** to be shared. Exactly one of the three is incremented per
request, so the sum is the population and each ratio is real. Requests that were
disqualified are counted by none of them, so the hit rate is a hit rate rather than a
measure of how much of your traffic carries a session; and with the similarity tier on, a
request refused between the two lookups (rate limit, provider selection, the concurrency
cap) counts as neither, because it was never going to be answered. Watch `near_hit`: a series that climbs after you
widen `maxDistance` is the only early warning that the ceiling is now admitting
questions you would not have wanted shared.

### Erasure

Shared entries live in the tenant's idempotency keyspace under a rotatable epoch
segment, and every purge path rotates that epoch as its first step, fail-closed. A
tenant purge, a per-user erasure, a per-document erasure and the tenant-lifecycle
auto-purge therefore all drop the whole tenant's shared cache.

The similarity index sits under the same epoch segment, so the same rotation carries it
away in the same write. That is why it lives there rather than in a namespace of its own:
an index of recent questions is derived from those questions and has to be erased with
them, and a store that has to be remembered separately is a store that eventually is not.

Dropping all of it for one person's erasure is the correct trade rather than a
limitation. A shared entry cannot be attributed to one person: the question came from
one caller and the answer has since been served to others, so there is no subset that
is "theirs" to remove. Every entry is also gone within `AI_MAX_RESIDUAL_TTL_MS`
(6 minutes) regardless, which is the retention bound this package publishes.

## Suspension mid-stream

A `TenantSuspended` or `TenantDeleted` event aborts that tenant's in-flight
streams immediately: the stream ends with a `done` frame carrying
`tenant_suspended`, and the tokens already streamed are still settled. The
abort is same-pod (the pod where the lifecycle change ran); on other pods the
next request is rejected by TenantGuard, the same posture as the kernel's
resolution-cache caveat.

## Inspect model output

Every streamed response passes one gate, at one choke point:

```
bound -> window( built-in detectors -> host redactOutput ) -> bound
```

The mandatory per-fragment byte bound applies first and last, so it holds even
against an inspector that expands a chunk. Between the two bounds sit the two
things you can configure.

### Built-in detectors

`config.ai.outputDlp` turns on detectors whose matches are **decidable**: a
checksum passes or it does not, a structure parses or it does not. They are opt-in
by naming, and an unknown name is a boot abort rather than a silently disabled
control.

```ts
// config/multitenancy.ts
import { defineAiConfig } from '@adonisjs-lasagna/ai'

ai: defineAiConfig({
  // ...
  outputDlp: {
    detectors: ['pan-luhn', 'private-key-block', 'jwt', 'aws-access-key-id'],
    onMatch: 'observe', // roll out here, then switch to 'block'
  },
}),
```

| Detector | Matches when |
|---|---|
| `pan-luhn` | 13 to 19 digits (single spaces or hyphens allowed between them), at a digit boundary, whose Luhn checksum passes |
| `iban-mod97` | Country code + check digits + up to 30 alphanumerics whose ISO 7064 mod-97 remainder is 1 |
| `private-key-block` | A `-----BEGIN … PRIVATE KEY-----` armour block, extended through its `END` footer when that is in the window too |
| `jwt` | Three base64url segments whose header and payload both decode to JSON objects and whose header carries an `alg` |
| `aws-access-key-id` | `AKIA`/`ASIA`/`AGPA`/`AIDA` followed by exactly 16 uppercase alphanumerics, at a boundary |

`onMatch` is `'block'` by default (abort the stream), and can be `'mask'` (replace
the match with `[redacted]`) or `'observe'` (count it and change nothing).
`'observe'` is the rollout mode: turn the detectors on, watch the per-detector
`ai_output_dlp_*` counters against your own corpus for a week, then enforce.

<Callout type="warning" title="Five decidable patterns are not PII detection">
Names, addresses, dates of birth and locale-specific identifiers are **not**
detected and will not be, and PHI is out of scope by principle rather than
oversight: none of them is decidable by a checksum or a parse, so a pattern for
them would have a false-positive rate that depends on your corpus rather than on
the pattern. A `phone` rule matching any ten digits and a `dob` rule matching any
date would block most responses on a corpus of invoices, and a control people turn
off protects nothing. Those cases stay yours, through `redactOutput` below, where
you can measure them against your own data.
</Callout>

### The host hook

`config.ai.redactOutput` is the seam for everything the built-ins do not decide.
It runs per fragment, after the mandatory output bound, and returns the (possibly
redacted) text or `null` to abort the stream.

```ts
ai: defineAiConfig({
  // ...
  redactOutput: (ctx, tenant, chunk) =>
    chunk.replace(/\b\d{3}-\d{2}-\d{4}\b/g, '[redacted]'), // strip SSN-shaped tokens
}),
```

Because it runs at the single fragment choke point, the redacted bytes are what
the client receives, what is cached for an idempotent replay, and what is
persisted to conversation memory. A redacted answer is never stored un-redacted,
so a replay serves the same redacted bytes and the model never re-sees the raw
output on the next turn. The provider `tokens` are unchanged, so redaction never
alters the metered cost, and each redaction is counted on the content-free
`ai_output_redacted` metric.

### The sliding window

Both inspectors run inside a window that carries up to
`config.ai.outputDlp.overlapChars` characters of already-emitted output in front of
each new fragment (256 by default, ceiling 4096). Without it a pattern split across
two SSE fragments is invisible to *any* inspector, because neither half is a match.

This changes one thing for an existing `redactOutput` hook: its `chunk` is now
`overlap + fragment`, not the bare fragment. Return the whole window. A hook that
rewrites text **in place** (masking, case folding, substitution) is unaffected,
because it leaves its own earlier output alone. A hook that treats `chunk`
positionally (slicing a fixed prefix, say) rewrites bytes that are already on the
wire, and the stream aborts with `guard.ai_output_window_diverged` rather than
deliver half a redaction.

<Callout type="warning" title="Defense-in-depth, never the isolation control">
Neither the detectors nor `redactOutput` is a security boundary. Tenant isolation
is structural (I4/I8): no inspector can detect a leak that isolation already makes
impossible, and none of this substitutes for it. The window bounds split-fragment
evasion **at `overlapChars`** and no further; a pattern spread wider still evades,
and raising the number raises the re-scan cost rather than the guarantee. A
redactor that throws or returns a non-string fails closed: the stream aborts rather
than emitting un-redacted bytes. See the
[AI security page](/guides/satellites/ai-security#owasp-llm-top-10-2025-coverage).
</Callout>

## Retrieval provenance

A RAG turn emits one `sources` SSE frame before the model's first token, listing
what the retrieval actually returned:

```
event: sources
data: {"retrieved":3,"sources":[{"source":"policy.md","hash":"9f2b1c4d5e6f7a8b"}]}
```

`retrieved` is the true match count; `sources` holds as many entries as fit a
bounded frame, so a retrieval over long document keys reports the count honestly
rather than listing the first few as if they were everything. It is deliberately
not the default event, so it is never folded into the assistant turn stored in
conversation memory.

<Callout type="warning" title="Existing SSE clients need a branch for it">
This is a new event on a stream your client already reads. A reader that
dispatches `done`, `error` and the tool frames and then treats everything else as
answer text will paint the provenance JSON, and your document names, into the
chat bubble. Add `if (event === 'sources')` before that fallback, whether you
render citations from it or drop it.
</Callout>

The library reports what it **retrieved**. It says nothing about whether the answer
used it: scoring grounding would mean bundling a model to judge a model, which
trades a quality risk for a supply-chain risk. If you have a grounding requirement,
this frame is the input you enforce it with.

## Guard events

Every fail-closed refusal in the satellite (the mount gate, the access gate,
the provider and model allow-lists, config validation, the idempotency header
bound, the per-key rate limit, the retrieval document ACL) emits the kernel's
public `IsthmusGuardTripped` event before it throws, with `guard.ai_*` ids
inside the documented taxonomy.
Subscribe once and both layers arrive on the same channel:

```ts
// start/events.ts
import { IsthmusGuardTripped } from '@adonisjs-lasagna/saas-tenancy/events'

emitter.on(IsthmusGuardTripped, ({ payload }) => {
  if (payload.id.startsWith('guard.ai_')) {
    alerting.notify(payload.severity, payload.event, payload.tenantId)
  }
})
```

AI trips are counted per tenant on the `ai_guard_rejections` metric; they do
not appear in the kernel's `multitenancy_isthmus_*` Prometheus counters, which
render kernel guards only. See the [Isthmus reference](/reference/isthmus) for
the taxonomy and budget semantics.

## Vector store (embeddings)

The AI satellite can also store per-tenant embeddings for retrieval (WS-AI-3).
An embedding can be inverted back to its source text, so a vector index is
sensitive tenant content, not a derived artifact. Isolation is structural
(invariant **I1**): the store never hardcodes a location. It asks the active
isolation driver `tableLocation(tenant)` where the tenant's embeddings physically
live and runs its SQL on that connection, so the same code is correct on
`schema-pg` and `database-pg`. Logical (`rowscope-pg`) isolation is the weakest
placement for inversion-sensitive data and is **refused** outright: embeddings
need a physically-isolated driver.

Opt in with an `embedding` block. It configures a single generic
OpenAI-compatible provider (point `baseUrl` at OpenAI, Voyage, Jina, or a
self-hosted `/embeddings` endpoint; nothing is vendor-hardcoded):

```ts
// inside your ai block:
embedding: {
  apiKey: env.get('AI_EMBEDDING_API_KEY'),
  baseUrl: 'https://api.openai.com/v1', // required: the /embeddings endpoint
  defaultModel: 'text-embedding-3-small',
  dimension: 1536,                       // baked into the vector(N) column; 1..2000
  // maxEmbeddingTokens: 512,            // per-chunk worst case reserved against aiTokens
  // authorizeIngestion: (ctx, tenant) => userMayWrite(ctx),  // the write gate (below)
},
```

The `dimension` is fixed at deploy time: it is written into the `vector(N)`
column by the per-tenant migration, and every row stores its `model` and `dim`
so a model swap that changes dimension is caught, not silently mis-ranked.
Changing the dimension after data exists needs a new migration. The model is also
folded into the row's dedup identity, so re-ingesting the same content under a
different (same-dimension) model stores a fresh vector rather than being swallowed
as a duplicate, and retrieval under the new model finds it.

**Provision pgvector.** The embeddings column needs the PostgreSQL `vector`
extension where the tenant's data lives. Installing an extension is a privileged
step, kept off the app's request role (G14):

```bash
node ace tenant:vector:provision   # installs `vector` into the `extensions` schema, under the privileged connection
```

The extension lands in a dedicated `extensions` schema, which `schema-pg` tenant
connections append to their `search_path` (after the tenant's own schema) so the
bare `vector(N)` column resolves without putting `public` on the tenant path. On
`database-pg` (one database per tenant) a new tenant's database is provisioned
automatically before its migration runs, so you only run the command to backfill
existing tenants. On `schema-pg` / `rowscope-pg` the extension is shared, so
running it once is enough. The opt-in `pgvector_extension` doctor check reports
where the extension is missing or mis-located (and that the app role is not a
superuser).

**Ingest.** `POST /ai/embed` (mounted in the same fail-closed group as `/chat`)
takes pre-chunked text and stores it under a `source` (the document key, and the
unit of rollback):

```bash
curl -X POST https://app.example.com/ai/embed \
  -H 'content-type: application/json' \
  -d '{ "source": "handbook.md", "input": ["chunk one", "chunk two"] }'
```

The endpoint authorizes first (the membership gate, then an optional
`authorizeIngestion` write gate, so a denied caller spends nothing), reserves
`aiTokens` for the embed (a non-streaming call still costs money, so it is
metered like a completion), embeds, and stores idempotently: a re-ingest of the
same `(source, content, model)` is a no-op, never a double insert, so no
`Idempotency-Key` header is needed. A per-plan `embeddingCount` limit caps how
many rows a tenant may store (threat #18), enforced atomically before the write.
An optional `sourceUrl` is fetched through the kernel's IP-pinned `safeFetch`, so
a document URL can never reach an internal or metadata host (#11). That fetch is
streamed and aborted the moment it crosses `ingestionMaxBytes` (default 1 MiB, so
a huge public body cannot exhaust memory) and time-bounded by `ingestionTimeoutMs`
(default 10s, so a hung upstream cannot pin a worker).

**Content at rest is encryptable, gated, and off by default.** Two `embedding`
flags, `encryptContent` and `encryptMetadata`, both default false (plaintext, as
today). With `encryptContent` on, the store seals the `content` column to enc_v2
ciphertext before the insert and decrypts only the rows a search returns (bounded
by the retrieval `limit`, after the ANN index scan, so ranking cost is unchanged).
The `content_hash` dedup key is unaffected because it hashes the caller's plaintext
upstream of storage, so a re-ingest still deduplicates whether or not the column is
encrypted. The `source` and `actor` columns stay plaintext by design, since they
key document-scoped purge and the retrieval ACL. Like the memory DEK, this draws a
per-tenant key from the optional [crypto satellite](/guides/satellites/crypto), so a
crypto-shred erases a tenant's readable corpus text, and boot fails closed if you
ask for it without crypto installed.

`encryptMetadata` additionally seals the `metadata` column, but it is mutually
exclusive with metadata-scoped retrieval: the `metadata @> ?::jsonb` containment
predicate cannot run over ciphertext. So when it is on, a `{ kind: 'metadata' }`
retrieval scope is refused fail-closed with `guard.ai_embedding_metadata_scope_conflict`
rather than quietly matching zero rows. Leave it off unless the host has no
metadata-ACL retrieval and metadata secrecy is worth losing that search path.

An insert fails closed: if a seal fails (the DEK cannot be provisioned, or the
KeyProvider is down) the ingest is refused with a 503 and no row is written, so a
column the operator declared encrypted never receives plaintext. A search fails
safe: a row whose content will not open (its tenant corpus was shredded, or a single
row is corrupt) is dropped from the results and counted on the
`ai_embedding_content_undecryptable` metric, so a shredded tenant reads empty rather
than 500.

<Callout type="warning" title="This defends a column dump, not vector inversion">
An embedding vector cannot be encrypted, because ANN search has to compute distances
over it, and a vector stays approximately invertible back to its source text. So
`encryptContent` defends a raw `content` / `metadata` dump (a `pg_dump`, a replica
snapshot, a mis-scoped analytics read); it does not defend the vector. Physical
per-tenant isolation (**I1**) remains the real embedding control, which is why
`rowscope-pg` is refused for embeddings outright. Both flags default off and turning
either on is a separate per-host go.
</Callout>

### Move a `sourceUrl` ingest off the request path

`POST /ai/embed` with a `sourceUrl` is the only operation in this package that
fetches an arbitrary document over the network, embeds it remotely and writes rows
while a client holds a socket open. Set `ai.embedding.ingestion.enabled` and it is
queued instead:

```ts
embedding: {
  provider: 'openai-compatible',
  apiKey: env.get('EMBEDDING_API_KEY'),
  baseUrl: env.get('EMBEDDING_BASE_URL'),
  ingestion: { enabled: true },
}
```

The submit answers `202` with `{ jobId, state: 'queued' }`, and
`GET /ai/embed/jobs/:id` reports `queued` / `running` / `completed` / `failed`
behind the same two gates as the write. Everything unfindable answers 404 alike
(never submitted, another tenant's id, or aged out of the queue's retention), so
the route cannot be used to probe for someone else's job ids.

Nothing else changes shape. The gates, the audit rows and the money all keep their
order: authorization, residency and the regulatory policy run at submit; the
`aiTokens` and `aiCostMicros` holds are placed **before** the 202, so a tenant that
cannot afford the work gets a `402` instead of a job id, never after one; the
durable `intent` audit row is written before anything is queued, and the job writes
the matching `completed` row.

Two of those run a **second** time inside the job, and that is the point rather than
a repetition. The document is fetched with the SSRF pin evaluated then, not at
submit, because a hostname that resolves to a public address when the request
arrives is free to resolve to a link-local one by the time a worker picks the job
up. And the residency and policy gates re-run, because a tenant's posture is host
data that can change while a job sits in a queue.

**You own the worker.** This package dispatches, exactly as the kernel does, and
never spawns a BullMQ `Worker`, so concurrency, retries and graceful shutdown stay
in your hands:

```ts
import { Worker } from 'bullmq'
import { buildTenantWorkerOptions } from '@adonisjs-lasagna/saas-tenancy'
import {
  AI_BATCH_JOB_NAME,
  AI_INGESTION_JOB_NAME,
  processAiBatchJob,
  processAiIngestionJob,
} from '@adonisjs-lasagna/ai/jobs'

const worker = new Worker(
  `${config.queue.tenantQueuePrefix}${tenantId}`,
  async (job) => {
    if (job.name === AI_INGESTION_JOB_NAME) return processAiIngestionJob(job.data)
    if (job.name === AI_BATCH_JOB_NAME) return processAiBatchJob(job)
    return myOwnJobs(job)
  },
  buildTenantWorkerOptions(tenantId)
)
```

The batch line matters if you use the next section, and note it takes the **job**
rather than `job.data`: a batch publishes progress while it runs, and
`updateProgress` lives on the job. A worker that does not carry that line fails
batch jobs through its own unknown-job branch, which is visible and costs nothing:
no document is fetched and the holds expire on their reservation TTL.

<Callout type="warning" title="What async does not buy you">
It moves the deadline off the request; it does not make an ingest faster or cheaper.
The job re-fetches the document, so a URL whose content changed between submit and
run ingests the new content, which is deliberate: carrying the text through the
queue would make Redis an unmanaged copy of every document you ingest. For the same
reason a body carrying **both** a `sourceUrl` and an inline `input` array is refused
with a `400` once the offload is on, rather than half-ingested. Job durability is the
queue's: losing Redis loses queued jobs, their holds expire on the reservation TTL,
and the work has to be resubmitted. A queue that will not take a job is a fail-closed
`503` `ingestion_queue_unavailable` (and `guard.ai_ingestion_queue_unavailable`),
never a silent fallback to running inline.
</Callout>

### Ingest many documents in one submit

A batch is a **list of URLs**, and that is a decision rather than a limitation:

```ts
POST /ai/embed
{
  "items": [
    { "source": "contract-2231", "sourceUrl": "https://docs.internal/2231.txt" },
    { "source": "contract-2232", "sourceUrl": "https://docs.internal/2232.txt", "metadata": { "region": "eu" } }
  ]
}
```

The job payload deliberately carries no document text, because a queue that
carried it would become an unmanaged copy of everything you have ever ingested. A
batch is where that rule is under the most pressure, so it is respected rather than
excepted: each item names a URL and the worker fetches it through the same
IP-pinned fetch, with the pin evaluated at the moment of the connection. **The
honest limit: if you cannot serve your documents by URL, you cannot use batches.**

Each item carries its own `source`, because `source` is the provenance root and the
rollback unit: a batch of fifty contracts is fifty things you can delete
independently. A top-level `source` is refused rather than ignored, as are a
top-level `input` or `sourceUrl` alongside `items` — three shapes, separated rather
than resolved by precedence, because guessing which one a mixed request meant is how
one request gets two outcomes.

A batch is **always queued**, so it needs `ingestion.enabled`. It answers `202` with
`{ jobId, state: 'queued', total }`, and the same `GET /ai/embed/jobs/:id` reports it.

While it runs, that route carries `progress`:

```json
{ "state": "running", "progress": { "total": 25, "completed": 11, "failed": 1, "skipped": 0 } }
```

and when it finishes, `batch`:

```json
{
  "state": "completed",
  "batch": {
    "total": 3, "completed": 1, "failed": 1, "skipped": 1,
    "items": [
      { "index": 0, "outcome": "completed", "reason": null, "inserted": 4 },
      { "index": 1, "outcome": "failed", "reason": "doc_fetch_blocked", "inserted": 0 },
      { "index": 2, "outcome": "skipped", "reason": "over_budget", "inserted": 0 }
    ]
  }
}
```

Items are reported **by index**, never by URL. You already have the list you sent,
and a status endpoint that echoed it would be a URL inventory for anyone who ends
up holding a job id. Reasons are error codes, never messages, for the same reason.

`skipped` is not a kind of `failed`, and the difference is the one an operator
actually needs: `failed` means that document was tried and did not work, so retry
that document; `skipped` means the run stopped before reaching it, so the batch is
what to resubmit. A run stops when a failure is about something every remaining item
also depends on — the provider circuit, the tenant's budget, the vector store, the
audit chain — and continues past anything about one document, because the ordinary
failure of a batch is one unreachable URL in fifty.

<Callout type="warning" title="A finished batch is not a successful batch, and it is never retried">
A batch job **completes** even when every document in it failed, and that is
deliberate. Each item settles and releases its own budget hold as it finishes, so a
BullMQ retry of a half-done batch would re-fetch the documents that already worked,
re-dial the embedding provider (which charges) and settle against holds that no
longer exist: the provider gets paid twice and the budget hears about it once. So
read `batch.failed` and `batch.skipped` rather than the job's state, and resubmit
what you want retried. Resubmitting is a priced decision you make; an automatic
retry is one nobody made.
</Callout>

Money is committed in the same order a single ingest commits it, once per document:
both holds for every item are placed **before** the 202, so a tenant that cannot
afford twenty-five documents gets a `402` instead of a job id, and a submit that
refuses part-way gives back everything it had already reserved instead of leaving it
to a TTL. One audit `intent` row is written per document, before the 202, and the
worker closes each one — including for documents it skipped, because an intent row
with nothing closing it is how the chain says "a worker died holding this".

That per-document cost is why `maxDocuments` defaults to **25** and is capped at
200: raising it lengthens your own submit and multiplies the budget held from the
202 until the worker settles.

## Retrieval (RAG)

Retrieval closes the read half of the vector store (WS-AI-5). Search is
tenant-scoped by construction (it inherits I1 from the store), and adds a
per-USER document ACL, because tenant isolation is not user authorization:
without a document ACL, every user of a tenant can retrieve that tenant's ENTIRE
corpus.

**The document ACL (`retrievalFilter`, G2).** Opt in with a `retrieval` block.
`retrievalFilter(ctx, tenant)` returns a `RetrievalScope` that narrows a search
to what THIS user may see. It is a discriminated union, so the intent is
explicit:

```ts
{ kind: 'all' }                                // the whole tenant corpus
{ kind: 'sources', sources: ['handbook.md'] }  // an allow-list by provenance source ([] = sees nothing)
{ kind: 'metadata', match: { team: 'eng' } }   // a jsonb containment match
```

```ts
// inside your ai block:
retrieval: {
  retrievalFilter: (ctx, tenant) => ({ kind: 'sources', sources: sourcesFor(ctx.auth.user) }),
  // defaultLimit: 8, maxLimit: 50, maxQueryChars: 4000,
  // maxContextItems: 8, maxContextChars: 8000,   // bounds for RAG-into-chat (below)
},
```

The scope only NARROWS: the mandatory `(model, dim)` scope and the tenant
placement always apply, and every scope value is a bound parameter, never
interpolated SQL. The hook is fail-closed: a throw or an invalid return is a 403
`retrieval_denied` (with a `guard.ai_retrieval_denied` trip), never a silent
fallback to the whole corpus. An ABSENT hook is fail-closed too, mirroring the
membership mount gate (G4): every retrieval is refused with a 403 until you make
the scoping decision explicit. Either wire `retrievalFilter` for per-user scoping,
or set `acknowledgeUnscopedRetrieval: true` to opt into tenant-wide retrieval
(every user of a tenant then sees the whole corpus, tenant isolation still holds).
The `ai_retrieval_gate` doctor check and a boot warning keep that decision visible.

**Search route.** `POST /ai/retrieve` (in the same fail-closed group as `/chat`)
embeds the query, applies the document ACL, and returns the matches as JSON:

```bash
curl -X POST https://app.example.com/ai/retrieve \
  -H 'content-type: application/json' \
  -d '{ "query": "what is our refund policy?", "limit": 5 }'
# -> { "matches": [ { "id", "content", "metadata", "distance" }, ... ] }
```

It authorizes first, resolves the document ACL, then reserves `aiTokens` for the
query embed (a retrieval read still costs an embedding call, so it is metered
like a completion), embeds with the SAME provider the corpus used, and searches
under the scope. A parallel non-PII `AiRetrievalAuditEvent` (a `matchCount`,
never the query or a document) attributes the op.

**RAG into chat.** Add a `retrieve` field to a `/ai/chat` body to fold matches
into the prompt in one call:

```json
{ "messages": [ "..." ], "retrieve": { "query": "refund policy" } }
```

On a cache miss (a replay never re-retrieves), the gateway retrieves, then folds
the matches into the messages as a role-separated, fenced `user` turn right
before the question. Retrieved content is untrusted **data, not instructions**
(#10): it is never placed in a system turn, and the fence token is neutralized
inside each document so a hostile doc cannot forge a closing tag and "break out".
The block is bounded by `maxContextItems` / `maxContextChars` and trimmed so the
ASSEMBLED prompt never exceeds `maxPromptChars` (#8). Asking to retrieve without
an `embedding` block configured is a 400. `buildRetrievalContext` is exported for
hosts that assemble the context themselves.

Two structural guards pin the context-integrity invariants: `check-ai-invariant-4`
(the satellite never authors a system-role message, so retrieved or tenant data
can never become a trusted instruction, I4) and `check-ai-invariant-8` (every
streaming response path applies an output bound, I8).

## Conversation memory

Memory lets `/ai/chat` replay a conversation's prior turns into the model context,
so a user can ask a follow-up without re-sending the history (WS-AI-4, I2). It is
**opt-in**: without a `config.ai.memory` block, chat stays stateless and
`sessionId` keeps its opaque idempotency-scope meaning.

```ts
// config/multitenancy.ts
ai: {
  // ...
  memory: {
    maxTurns: 20, // prior exchanges (user+assistant) replayed; older ones drop
    maxChars: 8000, // char budget for the replayed block, folded under maxPromptChars
    ttlMs: 86_400_000, // sliding TTL, refreshed each turn (default 24h)
  },
}
```

**Sessions are server-owned and HMAC-bound (G6).** On the first `/ai/chat`, the
gateway mints a session and returns its token on the `X-Ai-Session` response
header. Send that value back as the `sessionId` body field on the next turn. The
token is HMAC-bound to the tenant **and** the resolved principal
(`config.ai.resolvePrincipal`, default the `@adonisjs/auth` user id): a supplied,
forged, cross-user or cross-tenant token that does not verify against the *current*
principal is a 400 `memory_session_invalid`, before any load or persist, so a
client cannot supply or guess a session to reach another principal's history. The
token is a bearer credential for that session, so treat it like one: a browser client
must expose it with `Access-Control-Expose-Headers: X-Ai-Session`, and pairing the
turn with an `Idempotency-Key` lets a dropped connection replay (and re-learn the
token) instead of duplicating a turn.

**Memory is data, not instructions.** Prior turns are replayed with their original
`user` / `assistant` roles, after any leading system prompt, never as a system
directive, so a poisoned memory turn cannot rewrite the model's instructions
(#1, #10). The block is bounded to `maxTurns` exchanges and the char budget left
under `maxPromptChars` (memory is injected after retrieval, which keeps priority),
so the assembled prompt never overflows (#2, #8). The oldest exchanges drop first.

**Encrypted at rest, fail-safe on read.** Each exchange is stored as an enc_v2 blob
(its own secret class, so a memory blob is never decryptable as another secret) in
a per-session Redis list, atomically appended so concurrent turns never lose each
other. A read that cannot decrypt (a store outage, corruption, or an `APP_KEY`
rotation past the `OLD_APP_KEY` dual-key grace window) degrades to *no* memory and
the chat proceeds, bounded by the TTL. It never fails an otherwise-serviceable
request. Persist and rotation failures are surfaced as the `ai_memory_persist_failed`,
`ai_memory_unreadable` and `ai_memory_decrypt_previous_used` tenant metrics (never
content). The `ai_memory` doctor check flags an enabled-but-no-principal (inert)
memory. `check-ai-invariant-2` pins the invariant structurally (encryption on every
write, HMAC on every session read, never a system-role memory turn). A configured
`redactOutput` (see [Inspect model output](#inspect-model-output)) applies before
persistence, so the assistant turn stored in memory is the redacted text: the
model never re-sees output the host redacted.

**Per-tenant encryption is available, gated, and off by default.** The at-rest key
strategy is `config.ai.memory.encryption`. The default, `'app-key'`, is exactly the
behavior above: one fleet-wide `HKDF(APP_KEY)` key under the `aiConversationMemory`
secret class, byte-for-byte identical to today. Setting it to `'tenant-dek'` swaps
that fleet key for a per-tenant DEK drawn from the optional
[crypto satellite](/guides/satellites/crypto). The win is blast radius: an `APP_KEY`
leak no longer decrypts every tenant's history, and a crypto-shred of one tenant's
memory DEK makes that tenant's stored conversations cryptographically irrecoverable,
even from a backup taken before the shred.

Enabling `'tenant-dek'` is a deliberate per-host decision, not a default you drift
into. It needs the crypto satellite installed, and boot fails closed if you select
it without crypto rather than quietly falling back to the fleet key. It also lands
on the memory hot path: this release resolves the DEK through crypto on every read
and write (there is no in-process DEK cache yet), so each turn costs one extra
key-store round-trip. A KeyProvider outage on read degrades to empty memory, the
same fail-safe posture as a store outage, and surfaces on the `ai_memory_dek_unavailable`
metric so a transient KMS blip is never mistaken for a botched rotation. On this
path the `OLD_APP_KEY` dual-key grace is unused, because KEK rotation happens inside
the KeyProvider. It raises the at-rest bar, not the runtime one: a live process with
the DEK unwrapped in memory still sees decrypted turns.

<Callout type="warning" title="tenant-dek is designed, shipped, and not yet flipped on">
The seam and its config field ship defaulting to today's behavior, so nothing changes
until a host opts in. Turning `'tenant-dek'` on for real is a separate go with its own
review: it touches erasure semantics and the memory hot path, and the DEK-cache work
that would remove the per-turn round-trip is deferred to that go. Until then, leave
`encryption` unset (or `'app-key'`).
</Callout>

> Erasing a user's memory (`ai:mem:<tenant>:<userMac>:*`) or a whole tenant's is a
> per-user / per-tenant `SCAN`+`DEL`, wired into the compliance purge. Companion
> device sessions (`ai:cmp:*`) are swept by the same shared, prefix-correct code,
> as their own step of that purge.

## Audit

Every chat, embedding and retrieval op is append-only audited with attribution
(WS-AI-7, I5). The three attribution seams the earlier workstreams emitted now
persist a non-PII, hash-chained row. Audit is **on by default** and
**fail-closed**, because attribution is a security control.

**Where it lives.** A dedicated `ai_audit_logs` table in the shared **backoffice**
schema, published by `node ace configure @adonisjs-lasagna/ai` and created by
`node ace migration:run`. Backoffice placement is deliberate: the table survives
`tenant:purge-expired` (which drops a tenant's own schema), and the tenant request
role cannot DROP it. It replicates the kernel audit trigger set in full, so the
database rejects `UPDATE` / `DELETE` / `TRUNCATE` regardless of role (#6).

**Non-PII only (#14, G1).** A row carries counts, ids, the model, an outcome, and
one-way SHA-256 hashes of the principal and the source, never a prompt, response,
query, or document. There is no PII for GDPR erasure to chase into the immutable
log, so `tenant:purge-expired` deletes embeddings, memory and content while the
audit survives, and `tenant:gdpr:anonymize` is a no-op on this table.

**Tamper-evidence.** On top of the triggers, each row is linked into a per-tenant
`seq`+`checksum` hash chain. A rewrite, deletion, or reorder that gets past the
triggers (a superuser who disabled them) breaks the chain. Verify it any time:

```bash
node ace tenant:ai:audit:verify              # every tenant; exit 1 on the first break
node ace tenant:ai:audit:verify --tenant=<id> --json
```

**Two rows per operation: a durable intent, then the result.** Every chat, embed
and retrieval writes an `intent` row *before* the provider is dialed, and a
settled row (`completed` / `aborted` / `failed_preflight`) after. The intent is
fail-closed: **no durable intent, no egress**, so a request whose intent cannot be
written is refused 503 before any tokens are spent. The settled row is
best-effort, because a request that already succeeded must not fail on an audit
write, and its absence is itself the signal: an `intent` with nothing after it is
what a process that died mid-call looks like. An idempotent replay performs no
egress, so it writes a single `replayed` row instead of a pair.

### How an extraction came to be what it is

An extraction row carries one more thing, and it is the answer to the question an
auditor actually asks: not "what did it say" but "how was it arrived at". The
`derivation` column holds which of your declared fields were filled and how sure
anything was of them, which cross-field rules ran and whether each held, which marked
identifiers were checked and whether the host found them, and which review rules asked
for a person.

What it never holds is the answer. Keeping the raw model output "for forensics" is a
common suggestion and this package refuses it, because a trail that stores the answer
is a second copy of your documents, inheriting every retention obligation the
originals have and none of their access controls. Every path in the trace comes from
your schema, every rule name from your config, and everything else is a boolean or a
number: there is no field a document could contribute a character to.

It is inside the hash chain, not beside it, so the account of an extraction cannot be
rewritten afterwards without breaking the row's checksum. That is what makes it
evidence rather than a comment.

An account that would not fit in 16 KB is dropped whole rather than truncated, and the
column reads `null`. Half a trace looks exactly like a complete one while omitting the
rule that mattered, and nobody reading the row later could tell which they were
holding.

<Callout type="warning" title="One migration for existing deployments">
The column arrives with canonical fields **v3**. Re-run
`node ace configure @adonisjs-lasagna/ai` to publish the new migration and then
`node ace migration:run`. Rows written before it keep their own `fields_version` and
keep verifying under the field set they were written with, so `tenant:ai:audit:verify`
stays green across the cutover without a maintenance window. `ADD COLUMN` with no
default is metadata-only on PostgreSQL 11 and later, so the migration is O(1) whatever
the size of your history.
</Callout>

```sql
-- Orphan intents: a call was made whose outcome nobody recorded.
SELECT a.tenant_id, a.seq, a.occurred_at, a.provider, a.model
FROM backoffice.ai_audit_logs a
WHERE a.outcome = 'intent'
  AND NOT EXISTS (
    SELECT 1 FROM backoffice.ai_audit_logs b
    WHERE b.tenant_id = a.tenant_id AND b.seq > a.seq AND b.outcome <> 'intent'
  );
```

**Fail-closed writes.** A write outage fails the request with a 503
`audit_write_failed` and a `guard.ai_audit_write_failed` trip: an attributable
action is never a silent success. A completed SSE stream is the one thing that
cannot be un-sent, so a chat-completion audit outage instead trips the guard and
leaves the orphan intent above. The `ai_audit` doctor check flags an
un-provisioned table before it 503s a live request. Set `audit: { enabled: false }`
to opt out (a host with its own audit rail).

**Forensic columns.** A row records `model_version` (what the provider reported it
actually ran, as opposed to `model`, which is what was asked for), `latency_ms`,
the estimated and actual cost, and the policy digest in force. `fields_version`
says which canonical field set the row's checksum covers, so rows written before a
schema extension keep verifying forever and an export is self-describing.

**External anchoring.** Register a destination on the kernel
`AuditLogDestinationRegistry` and AI audit rows fan out to your SIEM/WORM alongside
kernel audit, best-effort and time-bounded, so a slow or throwing destination never
affects the committed row or the request.

### Get the chain off the box that can drop it

The anchoring above is fire-and-forget: it hands rows to your destination but keeps
no record of how far it got, so it cannot tell you *which* rows are off-box.
Replication can. Wire a sink and schedule the command:

```ts
audit: {
  replication: {
    async sink(batch) {
      // batch.ndjson is byte-identical to tenant:ai:audit:export over the same range.
      const key = `ai-audit/${batch.tenantId}/${batch.fromSeq}-${batch.toSeq}.ndjson`
      const put = await myObjectStore.putObjectLocked(key, batch.ndjson)
      return { receipt: put.versionId }
    },
  },
}
```

```bash
node ace tenant:ai:audit:replicate                  # every tenant with audit rows
node ace tenant:ai:audit:replicate --tenant=<id>
```

Each confirmed batch advances a per-tenant high-water mark holding
`{ last_replicated_seq, head_checksum, receipt, replicated_at }`. That is what lets
a report state *every row of this tenant up to seq N exists off this box under
receipt R*, which is the sentence an auditor asks for and one a loose file export
cannot produce. Because the bytes are byte-identical to the export, the off-site
copy re-walks under the same `tenant:ai:audit:verify` discipline: replication adds
a copy without adding a second format to trust.

**Fail-closed, and it never touches a request.** A sink that throws, hangs past its
deadline, or returns an unusable receipt exits non-zero and does **not** advance the
checkpoint, so the next run resumes from the same place; a repeated batch is
harmless, a gap is not. Replicating inside the request path would make an
object-store blip a 503 on every AI call for no integrity gain, since the chain has
already committed durably by then. There is no synchronous mode.

Watch `ai_audit_replication_lag_seq` (fleet-wide worst lag and how many tenants are
behind) and the `ai_audit` doctor check, which names the worst tenant. Tamper
evidence nobody is watching is not evidence.

<Callout type="warning" title="Honest limit">
The DB triggers stop UPDATE/DELETE/TRUNCATE for every role, but a **superuser** can
still `DROP` the triggers or the table. Replication does not prevent that; it moves
the evidence, so rows already confirmed off-site survive it. Three bounds come with
that: rows written since the last run are **not** off-site, and that window is your
cron interval; the receipt is whatever your sink returned, stored and reported but
never validated; and this library ships no cloud SDK and **cannot verify your
destination is immutable** — that part stays yours. Serve requests under a
least-privilege role, and the `ai_audit` doctor check warns when the app role is a
superuser.
</Callout>

## Use the streaming service directly

The gateway is the supported path, but the streaming service remains usable on
its own. `StreamExtensionService.stream(target, produce, options)` pumps an
async iterable of provider fragments to the client over SSE, settling cost per
chunk against a reservation and resolving a `StreamResult` that tells the
caller what happened (`completed`, `aborted` with a reason, or
`failed_preflight` with an error and its HTTP status). The per-request
`maxTokens` cap becomes the reservation worst case: the provider must not
exceed it and settle is clamped to it, so no fragment sequence can over-spend.

## Why the model stopped

Every provider says why it stopped generating, and that word decides whether what
arrived is an answer. A model that declined, and a model that ran out of output
budget mid-sentence, both look exactly like a short reply on the wire.

The satellite reads the reason whole, in each vendor's own vocabulary, and turns
it into one of four outcomes. Two of them are recorded and handed back to you:

| What the model did | Abort reason | What you get |
|---|---|---|
| Stopped at the output cap | `model_truncated` | The bytes that arrived, and a row that does not call them a complete answer |
| Paused expecting to be resumed | `model_paused` | The same, for a turn this package does not resume |

Two of them refuse the call, with `output_stop_unexpected` (422, not retryable):

| What the model did | Abort reason |
|---|---|
| Declined, or a content filter stopped it | `model_refused` |
| Stopped for a word this package has never classified | `model_stop_unknown` |

A refusal that arrives before a single byte was written resolves as
`failed_preflight`, so the request gets a real 422 rather than an empty 200. One
that arrives mid-stream gets the in-band `event: error` frame every other
mid-stream refusal gets, and the audit row names the refusal.

The last row is the one that ages well. When a vendor adds a stop reason, the
request that meets it fails loudly and the new word lands in the
`guard.ai_model_stop_unexpected` metadata, instead of being filed as a completed
answer nobody had a reason to question.

None of this costs a client a frame. The stop reason travels as a server-internal
fragment that the spine reads and drops, so your SSE event names, ids and counts
are unchanged; what changed is that the terminal frame and the audit row now tell
the truth.

If you drain a call into a body rather than a stream (extraction does), treat
every `model_*` reason as a failure. Partial prose parsed into fields is the
worst shape a failure can take: it looks like an object and is missing whatever
the cap cut off.

## Image input

A request may carry pictures once `config.ai.vision` exists. Absent, one is
refused: an image costs memory, costs money at a rate the price book has to
declare, and carries metadata somebody has to strip, so "the host said nothing"
cannot mean "allow it".

Present, the block does not by itself let an image through. The **model** still
has to declare that it can see, and that declaration is the host's, not the
provider's: one vendor serves models that read images and models that do not.

```ts
// inside your ai block:
vision: {
  preparer: sharpImagePreparer,   // yours; see below
  maxImageBytes: 4 * 1024 * 1024,
  maxImagesPerRequest: 4,
  minImageLongEdgePx: 512,
  models: ['claude-sonnet-4-5-20260101'],   // the ones that can see
},
```

Every bound is a default with a hard ceiling above it, and a value outside its
range aborts boot rather than being clamped in silence. So does an unknown key:
`maxImageByte` would quietly restore the default bound and `mimImageLongEdgePx`
would quietly switch the resolution floor off, and neither has a symptom until a
bill or a bad reading.

What the satellite checks itself are bounds, not processing: how large one image
may be, how many may arrive, how many bytes they may total, and how small an
image may be before a call is worth spending. Format is decided by the **leading
bytes**, never the file name, because `request.file({ extnames })` reads the name
and a name is whatever the client typed. The signature table is extensible
through `vision.signatures`, so accepting a format that did not exist when this
library shipped is configuration rather than a release.

### Which models may be sent a picture

Three declarations have to agree before a picture reaches a provider, and they
answer different questions:

| Declaration | Who makes it | What it means |
|---|---|---|
| `config.ai.vision` | the operator | this deployment accepts pictures, and here is what one may cost |
| `capabilities.vision` | the adapter | this dialect's serializer knows how to put an image on the wire |
| `config.ai.vision.models` | the host | these specific models can read one |

The third is the one that matters, and it is yours because it is the one that
changes. A vendor publishes models that see and models that do not, under names
that differ by a date suffix; a self-hosted OpenAI-compatible endpoint serves
whatever was loaded onto it. A table shipped inside this library would be wrong
the week after it shipped, so adding a vision model is a line of your config and
never a version of this package.

Ids match **exactly**. `claude-sonnet` does not cover
`claude-sonnet-4-5-20260101`: a dated build is a different model with different
capabilities, and prefix matching is how a text-only sibling gets admitted by
accident.

A request carrying images against a model that is not on the list is a **403**,
never a quiet fall back to the text. That is the whole point of having the list.
A text model handed a picture does not fail: it answers off the words around the
picture, so a scan of a document comes back with confident, invented fields,
which is worse than an error because it looks like an answer. Leave the list out
and no model can be sent a picture, which is the same rule the block itself
follows: silence is a no.

### The image preparer

Resizing, re-encoding and orientation are processing, they need a native library,
and they are yours. The satellite publishes the contract and stays at zero
runtime dependencies, the same way the crypto satellite consumes a sealer.

```ts
import type { ImagePreparer } from '@adonisjs-lasagna/ai'
import sharp from 'sharp'

export const sharpImagePreparer: ImagePreparer = {
  contractVersion: 1,
  async prepare({ bytes, signal }) {
    if (signal.aborted) throw new Error('aborted')
    const pipeline = sharp(bytes).rotate().resize({ width: 2000, withoutEnlargement: true })
    const { data, info } = await pipeline.jpeg().toBuffer({ resolveWithObject: true })
    return {
      bytes: new Uint8Array(data),
      mediaType: 'image/jpeg',
      width: info.width,
      height: info.height,
    }
  },
}
```

Two rules decide whether this works, and they are the reason a preparer is
recommended rather than treated as optional polish:

1. **Apply the EXIF orientation, then strip the metadata.** A phone stores a
   photograph sideways with a flag saying which way is up. Getting these
   backwards sends a rotated document and buys a fluent, confident, wrong
   reading. It is the number one cause of "the model cannot read my document"
   when the model is fine. `sharp`'s `.rotate()` with no argument is exactly this
   rule.
2. **Declare the dimensions of what you returned.** The request is priced on
   area, so a declared size that disagrees with the bytes is a billing error
   rather than a cosmetic one.

Without a preparer, images are sent as uploaded and measured from their own
header, which works for PNG, JPEG, GIF and WEBP. It just does not rotate them.

The seam runs under a deadline (`vision.prepareTimeoutMs`, default 8000) and the
wait is raced rather than delegated, so a preparer that ignores its `AbortSignal`
still cannot hold the request open. What it returns is re-identified by
signature, re-bounded by size and required to state a geometry, because it is
host code upstream of a bill.

### Check your preparer

The contract is executable, so run it against your implementation in a unit
spec rather than reading it:

```ts
import { checkImagePreparerBehavior } from '@adonisjs-lasagna/ai/testing'

const problems = await checkImagePreparerBehavior({
  preparer: sharpImagePreparer,
  sample: { bytes: readFileSync('tests/fixtures/scan.jpg'), mediaType: 'image/jpeg' },
  rotated: {
    bytes: readFileSync('tests/fixtures/sideways.jpg'),
    mediaType: 'image/jpeg',
    expectWidth: 3024,
    expectHeight: 4032,
  },
})
assert.deepEqual(problems, [])
```

It catches what review does not: a declared size that disagrees with the bytes,
an EXIF block still in the returned JPEG, an aborted signal ignored, and an
orientation never applied. `rotated` is optional and leaving it out skips the
last one, which is the one worth checking. Supply it.

## Structured output

An answer with a shape is validated against that shape before anything believes
it. This is not a switch: there is no configuration that turns it off, and the
block below only decides *who* validates and how many times an invalid answer is
asked for again.

A schema is the same JSON Schema subset a tool declares, and you declare the ones
this deployment offers by name. Each is compiled at boot, so a mistake in one
fails start-up rather than a tenant's first document:

```ts
extract: {
  schemas: {
    invoice: {
      name: 'invoice',
      description: 'The header figures of a supplier invoice',
      schema: {
        type: 'object',
        properties: {
          number: { type: 'string', maxLength: 64 },
          issuedOn: { type: 'string', maxLength: 10 },
          total: { type: 'string', 'x-exact': true },
        },
        required: ['number', 'total'],
      },
    },
  },
}
```

A request names one of these; it never carries a schema of its own. That is
load-bearing rather than a convenience: a client-supplied schema would let a
tenant decide the shape of the ask, the size of the answer and the cost of the
call at once, and would have to be compiled on the request path, where a deeply
nested declaration is a walk somebody else pays for.

### Calling it

`POST /ai/extract` takes the document and the name of the schema to read it into.
The route is mounted only when you declared at least one schema, for the same
reason `/ai/budget` needs a cost governor: a route whose every answer is "no such
schema" is worse than no route.

```http
POST /ai/extract
Idempotency-Key: 0f6a…

{
  "schema": "invoice",
  "text": "FACTURE N° 2026-118 …",
  "images": [{ "mediaType": "image/jpeg", "data": "<base64>" }]
}
```

Text, images, or both. An answer comes back as
`{ schema, value, attempts, resolution }`, where `attempts` is how many model
calls it took, because each re-ask is a whole priced call and an extraction that
quietly cost three times what it looked like is a support ticket nobody can
answer.

`resolution` names what answered and hands you a handle:

```json
{
  "handle": "kZ8f…​.Qb2r…",
  "provider": "claude",
  "model": "…",
  "modelVersion": "…"
}
```

Keep it with the answer. It is the only way to tell us later that one of these
fields was wrong, and it is what makes the [correction
loop](#the-correction-loop) possible. It is present whenever `APP_KEY` is set;
without a key there is nothing to sign a handle with, and an unverifiable handle
is worse than none.

### The correction loop

Nothing your telemetry measures tells you whether the answers were RIGHT. Latency,
tokens and error rates all measure drift: they say the answers changed, never that
they were true. The one moment a live system learns the truth is when a person
looks at the document and edits a field the model filled in.

`POST /ai/extract/feedback` records that moment. Send back the `resolution` you
were given and the paths that were changed:

```http
POST /ai/extract/feedback

{
  "schema": "invoice",
  "resolution": { "handle": "kZ8f…​.Qb2r…", "provider": "claude", "model": "…", "modelVersion": "…" },
  "paths": ["total", "lines[].amount"]
}
```

Paths are the schema's own dotted names, with one `[]` per array level and **no
indices**. That grain is deliberate: the fact worth acting on is "this model is
bad at the line-item total", not "it was wrong about the fourth row".

You get back `{ recorded, submitted }`. They differ when a correction was already
known, because `(extraction, field)` is unique: a form saved twice, a retried
request and two people fixing the same field all collapse to one row. A person who
edits the same field four times has not made the model four times wrong.

The route is free — no reservation, no model call — because a host who corrects
diligently must not pay more than one who never does. It takes **paths only,
never values**: the corrected value stays in your database, and there is no column
here it could travel in. What is stored is the field name, the model that answered
and the model's own confidence.

Refusals worth knowing about: the handle is signed over your tenant, the schema
and the model that answered, so a correction filed against a model that did not
run, another tenant's extraction, or a different schema is a `403`
`extraction_feedback_invalid`. A path that is not a declared field of that schema
is a `400`. And if the store is unreachable the submission is refused with
`extraction_feedback_unavailable` rather than dropped: a hit rate that silently
loses failures drifts toward telling you the model is fine.

The rows are deleted by `tenant:ai:purge`, unlike the audit chain, which survives
on purpose.

Everything else is the machinery documented on this page, in the order the
[gate chain](#the-gate-chain) runs it: the membership gate, the schema lookup,
the idempotent replay, the model choice, residency on that choice, the rate
limit, the picture rail, the cost gate, the fail-closed intent row, then the
call. There is no partial answer: every failure is a typed refusal from the
[AI refusals reference](/reference/exceptions#ai-refusals).

What lands in the audit trail is one `extraction` row carrying which of the
declared fields were answered and how many attempts it took, and structurally
unable to carry what any of them said. That is the other half of the trade the
`inspectBody` default makes: the body is not redacted, because masking the tax id
a tenant asked for costs a call and returns nothing usable, so the durable record
is field names rather than field values.

### Multi-page documents

A PDF is not an image, and this package cannot open one. That is a decision, not a
gap: reading a PDF well means a PDF parser, and a parser is one of the larger
attack surfaces a program can choose to own. **No PDF parser will ever go into
this package.**

So `config.ai.documents.paginator` is a seam, the same shape as the image
preparer. You bring pdfium, poppler, a rendering service, whatever you already
trust; the satellite keeps the bounds.

```ts
documents: {
  paginator: {
    contractVersion: 1,
    async paginate({ bytes, mediaType, maxPages, signal }) {
      // Render at most `maxPages`, in reading order, and stop when `signal` fires.
      return { pages: [...], totalPages: 42 }
    },
  },
  maxPages: 10,
}
```

A page is either `{ kind: 'text', text }` or `{ kind: 'image', bytes, mediaType }`.
An image page carries **no width, height or format promise**, and that asymmetry
is deliberate: it then goes through the same image rail an uploaded picture does,
which proves the format from the leading bytes, holds it to the per-image bound
and runs your `ImagePreparer` for orientation and metadata. Asking the paginator
to declare a geometry would have opened a second, weaker way for pixels to reach
a model. One rail, entered from two places.

Do not fetch anything inside a paginator. The bytes arrive already; a paginator
that dereferences a URL found in a document is performing SSRF on the satellite's
behalf, and this package's own fetch is pinned precisely so that cannot happen.

**Every bound here is a bound on money**, which is why they are small by default
and why they are checked on the way back rather than trusted:

| Bound | Default | What it stops |
| --- | --- | --- |
| `maxPages` | 10 | A bill for a fifty-page contract somebody meant to read one page of. Passed *into* your paginator so you can stop early, and enforced on the answer so ignoring it is refused rather than silently truncated. |
| `maxPageChars` | 20000 | "One page" is a claim about structure, not size. A single page holding four megabytes of text is well-formed and is a prompt nobody meant to send. |
| `maxDocumentChars` | 120000 | Pages that are each within bounds and together are not. |
| `paginateTimeoutMs` | 15000 | A paginator that ignores its signal. The wait is **raced**, never delegated, so a renderer that spins forever fails the request instead of holding it. |

`totalPages` is reported when you supply it and `null` when you do not. It is
never guessed from the page count, because the count is a plausible-looking lie
in exactly the case the number is needed for: a document longer than the bound.

Check your implementation before you ship it:

```ts
import {
  checkDocumentPaginatorConformance,
  checkDocumentPaginatorBehavior,
} from '@adonisjs-lasagna/ai/testing'
```

The first is synchronous and checks the shape. The second hands your paginator a
real multi-page document and checks what comes back: that `maxPages` is honoured
when you ask for one page of a document that has more, that the same bytes
paginate the same way twice, and that an aborted signal stops the work. It needs
a sample of **at least two pages**, because a one-page document cannot demonstrate
a bound, and a suite that cannot fail is not a suite.

### A total is a string, and that is not a style preference

`JSON.parse('{"total":1234.10}')` produces a binary float, and the cent it loses
is a reconciliation that does not balance. The parse happens before any validator
can look, so nothing downstream can recover it. `x-exact` marks a field with
numeric consequence: it must be declared `type: 'string'`, the model writes
`"1234.10"`, and the digits reach you untouched for whatever decimal library you
already trust.

Three rules fall out of that, and all three are enforced:

- A schema that marks a non-string field exact is refused at compile time. It
  promises to protect a cent while asking for the shape that loses it.
- An exact field that arrives as a JSON number is refused with its own code
  (`output_exactness_violated`), never rounded and never accepted.
- An exact field must be a plain decimal numeral: no exponent, no thousands
  separator, no leading plus. Each of those is a string your decimal library
  would either reject later or, worse, coerce.

This satellite does no arithmetic on your numbers and is not going to. What it
does is decline to destroy them on the way through.

### The preamble is yours, and it is data

A schema says what shape to answer in. It does not say that a `total` on your
suppliers' invoices is written before tax, that a date on this form is
day-first, or what a "bon de livraison" is. That is vocabulary, it is yours, and
this library ships none of it: a package that knew the words would need a release
the day a form changed.

So the preamble is configuration, authored as turns with the roles written by
you:

```ts
extract: {
  prompt: [
    {
      role: 'system',
      content:
        'You read supplier invoices and delivery notes issued in Morocco. ' +
        'Amounts are in MAD unless the document names another currency.',
    },
    { role: 'user', content: 'Dates on these forms are day-first: 03/04 is 3 April.' },
  ],
}
```

Two properties, and both are enforced rather than advised. Roles are yours to
write because the satellite never authors a system-role message; it splices turns
you wrote, exactly as it passes through the ones a client sends, so the isolation
invariant (I4) holds with no exemption. And the option is **data**, never a
function: a preamble computed per request would be a supported route for one
tenant's document to arrive in the next tenant's instructions, so boot refuses a
function here by name, and a guard refuses a declaration that could become one.

It is bounded at 8 turns and 16384 characters, which is a spend bound before it
is anything else: the preamble is re-sent on every extraction and on every
re-ask. Few-shot examples belong in the schema's own field descriptions, where
they are validated and versioned with the schema.

### Bring your own validator

The shipped subset is deliberately small, and a keyword it cannot enforce is a
refusal rather than a shrug. For a real schema (a discriminated union of document
families, a field whose validity depends on another) supply `parseOutput`. It
supersedes the subset checker exactly as a tool's `parseInput` does, runs under a
deadline like every host callback here, and refuses by throwing:

```ts
extract: {
  parseOutput: {
    contractVersion: 1,
    parse({ value, schemaName }) {
      const parsed = invoiceValidator.validate(value) // vine, zod, yours
      if (parsed.lines.reduce(sum, 0n) !== parsed.total) {
        throw new Error(`${schemaName}: the lines do not sum to the total`)
      }
      return parsed
    },
  },
  maxRepairAttempts: 1,
}
```

What it does **not** supersede is the exactness rule, and it cannot: by the time
your parser is handed the value, `JSON.parse` has already rounded the number.
That check runs first, always.

### Asking again, a bounded number of times

An answer that does not validate is put back to the model with the reason (the
field path, never the value), up to `maxRepairAttempts` times. The default is
one, because the second attempt is where nearly all the value is; the ceiling is
three, because every re-ask is a whole priced call. Zero is a real posture.

A whole priced call is also how it is reserved. Each attempt pays the request fee
and the entire input charge again, so the hold the cost gate places covers every
attempt the request is allowed to make rather than the first one, and
`maxRequestMicros` therefore bounds the extraction rather than a slice of it.
Raising `maxRepairAttempts` raises what one request may commit by the same
multiple: a ceiling set against a single attempt starts refusing once the same
document is allowed four.

Spent, the request is refused with a typed code rather than a partial object:

| Refusal | Code | Status |
|---|---|---|
| The model never called the forced tool | `output_tool_call_missing` | 502, retryable |
| The answer never matched its schema | `output_schema_invalid` | 502 |
| An exact field came back as a number | `output_exactness_violated` | 502 |
| Your own `parseOutput` never answered | `output_parse_unavailable` | 503, retryable |

The last one is deliberately not a 502. A validator that timed out is an
operator's rail not answering, and reading it as "the vendor misbehaved" sends
somebody debugging a model that was working.

Those four are the extraction slice of one table. Every refusal this satellite can
answer with, its status and whether retrying is worth anything, is in the
[AI refusals reference](/reference/exceptions#ai-refusals).

### Rules the answer has to satisfy

A schema says the answer has a `total` and three `lines`, each a string of the right
shape. It cannot say the lines add up to the total. That is the check a person doing
this by hand makes first, and it is the one that catches a model that read a 3 as an
8: the shape survives the misreading, the arithmetic does not.

```ts
// config/multitenancy.ts, under ai.extract
predicates: [
  {
    name: 'lines-sum-to-total',
    onFail: 'block',
    schemas: ['invoice'],
    check: (value) => {
      const lines = value.lines as { amount: string }[]
      const sum = lines.reduce((total, line) => total + Number(line.amount), 0)
      return Math.abs(sum - Number(value.total)) < 0.005
    },
  },
  { name: 'vat-matches-rate', onFail: 'warn', schemas: ['invoice'], check: checkVat },
],
predicateTimeoutMs: 2_000,
```

`onFail` has no default and that is deliberate. Both possible defaults are wrong to
assume: `warn` would ship a rule its author believed was enforced, and `block` would
turn a rule somebody added to observe into an outage. A blocking rule that fails
refuses the extraction with `predicate_failed` (`502`, fatal) and trips
`guard.ai_predicate_failed`. A warning rule that fails changes nothing about the
response and is recorded, which is the whole point of declaring a rule you do not yet
trust enough to enforce.

Every applicable rule runs before anything is decided, so a refusal names the whole
list rather than the first one. They run in declaration order, sequentially, under one
**total** deadline: a rule is arithmetic over an object already in memory and the
count is fixed by your config rather than by the document, so there is nothing here to
fan out, and a deterministic order is what makes the report readable. A rule that
throws or overruns is `predicate_check_unavailable` (`503`, retryable), because a set
that did not finish cannot say anything about the answer.

A rule naming no `schemas` applies to every one of them. Naming a schema you have not
declared aborts the boot, because a rule pointed at a schema that does not exist never
runs and never says so.

Rules run **before** references, and that ordering is on purpose: an invoice whose
lines do not add up is refused without a single query against your database.

### References that have to exist

A validated answer is well-shaped, not true. The model reads an identifier off a
document, and it has no way whatsoever to know whether the thing that identifier
names is real; a plausible purchase-order number belonging to nobody looks exactly
like a correct one from here on.

You can answer that, so mark the field with what it names and supply the lookup:

```ts
// The schema says what kind of thing the field refers to.
poNumber: { type: 'string', 'x-ref': 'purchase-order' },
```

```ts
// config/multitenancy.ts, under ai.extract
resolveReference: async (reference, { tenantId, signal }) => {
  // Your data, your query. Scoped to the tenant, or the lookup is a cross-tenant read.
  if (reference.kind === 'purchase-order') return purchaseOrders.exists(tenantId, reference.value)
  return false
},
maxReferences: 16,
referenceConcurrency: 4,
referenceTimeoutMs: 2_000,
```

A reference that does not resolve refuses the whole extraction, rather than riding
along as a footnote: an answer whose identifiers do not exist is not a partly good
answer, it is one nobody can act on. This ships because it is **decidable** — you
either have that row or you do not. Scoring how likely an answer is to be
hallucinated is not decidable, and this satellite deliberately does not pretend to.

`x-ref` is inert without a resolver. That is fail-open and it is the only honest
default: with no lookup there is no fact to fail closed against, and refusing every
extraction that carries an annotation would punish you for marking your schema up
before wiring the query.

Three bounds are not optional, because this seam points from a model's output at
your database. The budget is checked **before** anything is dialed, so an answer that
was never going to be admitted costs no lookups; going over it refuses rather than
truncates, since resolving the first sixteen and shrugging would report that
everything resolved. The fan-out runs through a bounded pool rather than
`Promise.all`, because a document with a thousand line items is otherwise an
amplifier aimed at your own connection pool. And the deadline is **total**, not per
lookup, because per-lookup times the budget is the real number a client waits
through.

Two refusals come out of this, and the split is whose failure it was. A reference
your lookup answered `false` for, or an answer carrying more than the budget, is
`reference_unresolved` (`502`, fatal) and trips `guard.ai_reference_unresolved`:
the answer is not usable, and asking again buys the same identifier at full price.
Your resolver throwing or running past the deadline is `reference_check_unavailable`
(`503`, retryable) and trips nothing, because your own rail not answering is not the
model misbehaving and does not belong in a counter named after its claims. Both are
fail-closed. The guard event carries the field's path and kind, never its value.

The lookup runs once, after the re-asks rather than inside them. A re-ask exists to
fix a shape the model got wrong, and no amount of re-asking makes a purchase order
exist.

The seam is versioned like every other host callback here. Set
`resolveReference.contractVersion = 1` to opt into the compatibility check, and a
version this satellite does not implement aborts the boot instead of running half a
seam. Declaring none is the pre-versioning shape and stays valid.

### Answers a person has to see

The two gates above judge the answer: does the identifier exist, do the lines add up.
This one judges nothing about it. There is nothing wrong with an invoice for two
hundred thousand; it is simply not a number your business posts without somebody
looking, and no amount of validation will ever say so.

```ts
// config/multitenancy.ts, under ai.extract
review: [
  {
    name: 'total-over-approval-limit',
    schemas: ['invoice'],
    when: (value) => Number(value.total) > 10_000,
    summarize: (value) => `Invoice ${value.number} for ${value.total} EUR needs approval`,
  },
],
reviewTimeoutMs: 2_000,
```

`when` returns `true` to mean **this one needs a person**, which reads the right way
round: you write "over ten thousand", not "at most ten thousand". `summarize` is
required and there is no default, because the only sentence this package could write
for you would be about a document it is deliberately unable to understand, and an
approval given against a blank is not an approval.

#### What the client sees

A rule that fires does not refuse the extraction. The answer is **held**, and
`POST {prefix}/extract` answers `428` with the challenge instead of `200` with the
object:

```json
{
  "code": "tool_confirmation_required",
  "schema": "invoice",
  "reasons": [
    { "rule": "total-over-approval-limit", "summary": "Invoice INV-1 for 14500.00 EUR needs approval" }
  ],
  "token": "aitc1...",
  "expiresAt": 1770000000000
}
```

Show `summary` to the person deciding. When they agree, re-send **the same request**
with the token in `X-Ai-Extract-Confirmation` and you get the held answer back with
`200`.

<Callout type="note" title="The model is not called twice">
The confirming request returns the bytes that were held, not a fresh extraction. That
is the whole design and not an optimisation. Nothing in the provider contract carries
a temperature or a seed, so a second run would be an independent sample: the number a
person approved and the number you received could differ, and nobody would ever see
it. Holding the answer makes "they approved exactly this" true by construction, and it
means the document is paid for once.
</Callout>

#### The parts that are load-bearing

The token is bound to the tenant, to the person, to the schema and to the request, and
it carries none of them on the wire: verification re-derives every one of them, so a
token for another tenant or another user is not rejected, it is simply a different
value. It is minted under its own key, separate from the one action tools use, so an
extraction confirmation can never be spent on a mutation or the other way round.

A held answer is stored the same way an idempotent replay is stored, with the same
lifetime and the same erasure path, keyed so that only the holder of the token can
address it.

The audit trail records the hold as `held_for_review`, carrying what the extraction
actually cost, because the model did run. Neither neighbour would be true: `completed`
says the client got an answer and `failed_preflight` says nothing was spent. The
release is a `completed` row metered at zero, since the money was counted once, on the
hold.

Rules run **after** the cross-field rules and the references, and that ordering is the
point: an answer that does not hang together, or that names a purchase order nobody
has, is refused without anybody being asked to look at it.

A rule that throws or overruns is `review_check_unavailable` (`503`, retryable), and
so is a `summarize` that throws or returns nothing. Failing closed there is
deliberate: showing somebody a blank they might wave through is worse than making them
try again.

Review needs two things it does not own: `APP_KEY`, to bind an approval with, and the
audit block, to record that one was given. Declaring a rule without either **refuses
the boot**, naming which half is missing. It refuses rather than warns because the
alternative is what the code used to do: run the model, debit the quota, and then
refuse the hold with a retryable 503 that would never succeed, leaving no row and no
guard event. An approval nobody can evidence is not a control, and a control that
bills for its own absence is worse than not having one.

### Check your parser

The contract is executable, so run it against your implementation rather than
reading it:

```ts
import { checkOutputParserBehavior } from '@adonisjs-lasagna/ai/testing'

const problems = await checkOutputParserBehavior({
  parser: invoiceParser,
  schemaName: 'invoice',
  valid: { number: 'A-1', total: '1234.10' },
  invalid: { number: 'A-1' },
})
assert.deepEqual(problems, [])
```

Both samples are required. A validator that accepts everything passes every other
check there is, and the invalid one is the only thing that catches it.

## Model catalog

Which models this deployment has, and what each one can do, is yours to declare.
The library ships no model table and never will: a bundled one is wrong the week
a vendor publishes, wrong for every preview a customer is on, and wrong for every
local model somebody runs under a name they chose. Adding a model is a change to
your config, never a version of this package.

```ts
import { MODEL_CATALOG_CONTRACT_VERSION } from '@adonisjs-lasagna/ai'
import type { ModelCatalogEntry, ModelCatalogResolver } from '@adonisjs-lasagna/ai'

const CATALOG: ModelCatalogEntry[] = [
  {
    id: 'claude-sonnet-4-5',
    provider: 'claude',
    capabilities: ['vision', 'tools', 'jsonMode'],
    maxInputTokens: 200_000,
    maxOutputTokens: 8_192,
    acceptedFormats: ['image/png', 'image/jpeg', 'image/webp'],
    status: 'active',
  },
  {
    id: 'claude-haiku-3',
    provider: 'claude',
    capabilities: ['tools'],
    maxOutputTokens: 4_096,
    status: 'sunset',
    statusOn: '2027-01-01',
  },
]

const models: ModelCatalogResolver = {
  contractVersion: MODEL_CATALOG_CONTRACT_VERSION,
  resolve: async ({ tenant, signal }) => ({ models: await lookupFor(tenant, signal) }),
}
```

`configure` publishes a filled-in example to `app/ai/model_catalog.ts`, which is
yours to edit and which the library never reads.

`capabilities` are your own vocabulary. The router compares them by string
equality against what a task asks for, so the only rule is that your two halves
agree with each other. Two names the library derives on its own, so spell those
exactly: a request carrying images needs `vision`, and one carrying tools needs
`tools`.

`status` decides who is routed where. `active` ranks normally, `preview` is
reached only when a request names the model itself, `deprecated` is still routed
to and warns, and `sunset` stops being a candidate on its `statusOn` date.
Announce a sunset the day the vendor does and your operators get the whole window
to move, instead of an outage on the morning it takes effect.

Prices are not here. They stay in `cost.priceBook`, because there is exactly one
place a price comes from: a number gated on and a number billed at must never be
able to drift apart.

<Callout type="info" title="The catalog is read per request, per tenant">
It runs under a deadline (`models.resolverTimeoutMs`, default 2000) and the wait
is raced rather than delegated, so a resolver that ignores its `AbortSignal`
cannot hold the request open. Nothing is cached for you, exactly as with the
price book: if your catalog is a database query, cache it in your own resolver
where you can decide what stale means.
</Callout>

What comes back is not believed. Every entry is re-checked before anything routes
on it, and a malformed one refuses the whole catalog rather than the row: routing
on the subset that happened to parse would mean a typo quietly changes which model
serves a tenant, at a different price, with nothing anywhere saying so.

### Check your catalog

The contract is executable, so run it against your resolver in a unit spec rather
than reading it:

```ts
import { checkModelCatalogBehavior } from '@adonisjs-lasagna/ai/testing'

const problems = await checkModelCatalogBehavior({
  catalog: models,
  tenant: await Tenant.findOrFail(someTenantId),
  expectModel: 'claude-sonnet-4-5',
})
assert.deepEqual(problems, [])
```

It runs the real admission the request path runs, so anything it accepts here is
accepted there. `expectModel` is required and is the check that matters: without
it, a resolver that ignores the tenant it was handed, or one that returns a
well-formed catalog of models nobody can dial, passes everything else. It also
asks twice, because an operator's question is always "why this model and not that
one" and the answer has to be the same one both times.

### Declare your tasks

A catalog says what your models can do. A task says what a piece of work needs,
and `models.tasks` is where you write the two down in the same words:

```ts
import type { AITaskDeclaration } from '@adonisjs-lasagna/ai'

export const tasks: Record<string, AITaskDeclaration> = {
  invoice_extraction: { requires: ['vision'] },
  contract_review: { requires: ['reasoning', 'longContext'] },
  triage: {},
}
```

The names are yours. An accounting product's tasks and a legal product's have
nothing in common, so there is no enumeration in the library for you to work
around, and `reasoning` means whatever you decided it means as long as both
halves of your own config agree. `requires` is matched against
`catalog[].capabilities` by string equality and nothing else.

A task that requires nothing, like `triage` above, is a real declaration rather
than a placeholder: the name alone is worth having, because it is what lands in
the audit trail next to the spend.

Name a task after an operation (`chat`, `extract`, `embedding`, `retrieval`) and
you are stating what *every* request of that kind needs, which is the honest way
to say "every chat here needs tools".

<Callout type="info" title="Declared, not guessed">
There is no classifier here, by decision. Reading the message for `/calculate|solve/`
is a wall of expressions that speaks one language and is wrong on a single word,
and asking a small model which model to ask doubles the latency and the spend
before the first byte, to produce a routing decision no operator can reproduce.
Being wrong about a task is not a missed label: it changes which vendor receives
the document and what the call costs.
</Callout>

Boot checks the shape and the bounds, so `require` written for `requires` stops
the deployment rather than becoming a task that mysteriously demands nothing. It
does not check the spelling of a capability, because it cannot: your vocabulary
is open, so `visoin` is indistinguishable from a name you invented. What answers
that is the catalog, at the moment a requirement leaves nothing standing.

### Routing: five filters, then an order you declared

With a catalog declared, `/ai/extract` stops running against whatever the
provider's default model happens to be and starts choosing. The request says what
it is for, and five filters decide who is eligible:

1. **Capability.** Everything the task `requires`, plus what the request implies on
   its own: a request carrying pictures needs `vision`, and a model that lists its
   `acceptedFormats` has to accept the ones that arrived.
2. **Permission.** Whether an adapter is registered for the provider, whether it is
   in `config.ai.allowedProviders`, whether that provider's block narrows to a set
   of `allowedModels`, and then the tenant's residency posture and regulatory
   profile, judged on the same provider identity the residency gate already judges,
   through the same code. The posture is resolved once per request, not once per
   candidate.
3. **Status.** A `sunset` model past its date is not a candidate, and a `preview`
   model is reachable only by naming it.
4. **Health.** A model whose credential circuit is open is out. What replaces it may
   be another model of the *same* provider freely; a *different* provider only where
   the tenant consented. See [`rerouteResolver`](#stop-paying-for-a-provider-that-is-down).
5. **Budget.** Your price book. It is the only filter that costs a call per
   candidate, so it runs last and lazily: candidates are probed in rank order and
   the first priced one wins, capped at eight probes.

<Callout type="warning" title="Declaring a model does not allow its provider">
A catalog row naming a provider that is not in `config.ai.allowedProviders` is
refused with a **403 `provider_not_allowed`**, and it trips
`guard.ai_provider_allowlist`. Registering an adapter is wiring; allow-listing it
is you saying it may carry a tenant's prompt, and the two are separate sentences on
purpose. For the built-in providers they always agree, because those are registered
*from* the allow-list; for an adapter you registered yourself they do not, and this
is the filter that keeps a catalog row from being enough to expose it.
</Callout>

Then the survivors are ranked:

```ts
models: {
  catalog: modelCatalog,
  tasks,
  route: { order: ['status', 'capabilities'] },
}
```

The default is `['preference']` alone, which ranks by the order of your own
catalog and nothing else. Catalog order is appended as the last tie-break whatever
you write, so two identical requests always choose the same model.

<Callout type="info" title="No weights, and no cost criterion">
There is no scoring here: no `0.4` quality, no `0.25` cost, no table of benchmark
numbers. Those weights are business policy in the costume of a constant, and a
deployment that wanted a different trade-off would be editing library source to
get one. `cost` is not a criterion either, and that is not an omission: you wrote
the price book, so the order you wrote your catalog in is already where you say
which model you would rather pay for. Re-deriving that would cost a call to your
price book for every candidate on every request.
</Callout>

Declare a task with `task` on the request body:

```ts
await fetch('/ai/extract', {
  method: 'POST',
  body: JSON.stringify({ schema: 'invoice', task: 'invoice_extraction', text }),
})
```

A name you did not declare is refused (`invalid_request`) rather than quietly run
as the general default, because a request that asked for something specific and
came back with the general answer looks like an answer. The task is bound into the
idempotency MAC for the same reason: two tasks over one document are two questions
answered by two different models at two different prices, and one key must never
replay the first as the second.

#### What a refusal means

The failures the router owns are the catalog's own, and they are kept apart from
the ones another gate owns so an operator is never sent to the wrong place:

| Code | Status | What happened |
| --- | --- | --- |
| `model_not_available` | `422` | Nothing in the catalog can serve this, or the request named a model the catalog does not declare. |
| `model_retired` | `410` | The named model is `sunset` and the date has passed. Never rerouted silently: being moved changes the answer and the bill at once. |
| `model_catalog_unavailable` | `503` | Your resolver did not answer. |
| `model_catalog_invalid` | `500` | Your resolver answered with something the package cannot read. |
| `provider_not_allowed` | `403` | Every model that could serve this is served by a provider outside `config.ai.allowedProviders`. |

Residency, health and budget refuse through the gates that already owned them, so
"every model that could serve this is down" comes back as `provider_circuit_open`
(503, with a `Retry-After`) and never as "no model is capable". Those are different
incidents with different fixes, and the router is built so they can never be
confused for each other. The candidate handed to those gates is the one that
actually failed them, so the code you get back and the reason the request could not
be served are always about the same model.

A model the catalog declares `deprecated` on a date that has arrived is still
routed to, and trips `guard.ai_model_deprecated`. It refuses nothing on purpose:
a deprecated model still answers, and breaking a deployment on the vendor's date
rather than yours would be the worse trade. What the event buys is that you learn
about the sunset in advance instead of on the morning of it.

<Callout type="warning" title="One declaration of which models can see">
A deployment with `config.ai.models` may not also set `config.ai.vision.models`:
both declare which models can read a picture, and boot refuses the pair rather
than picking a winner. Move each id into its catalog entry as a `vision`
capability and drop the list; the rest of the vision block (the preparer and the
bounds) stays exactly as it is.
</Callout>

## Add a custom provider

Implement `AIProviderContract` (declare `capabilities.streaming: true` and a
`contractVersion`), then register it on the `AIProviderRegistry`. The registry
checks the contract version and then an unconditional streaming-presence gate, so
a provider that does not declare streaming fail-closes at registration rather
than degrading a streaming call at runtime. A provider streams through the
kernel's fetch, so a custom endpoint is SSRF-checked and IP-pinned like the
built-ins.

If your provider talks to an endpoint you declared in
`config.ai.selfHosted.origins`, build its transport deps with `aiProviderDeps`
and pass them in. The satellite constructs the deps for the built-in providers,
but a provider object **you** construct is one the satellite never touches, so
without this it dials through the defaults and the pin refuses the very endpoint
you correctly declared:

```ts
import { aiProviderDeps } from '@adonisjs-lasagna/ai'

registry.register(new MyProvider(cfg, aiProviderDeps(aiConfig.selfHosted?.origins)))
```

## Read next

- [AI security & threat model](/guides/satellites/ai-security) for the 22 threat
  vectors, the invariants, the fail-closed postures, and the hardening checklist.
- [Production checklist](/reference/production-checklist) for the heartbeat and
  proxy idle-timeout note.
- [Stability matrix](/reference/stability) for what the release-candidate label
  promises.
