---
title: AI compliance profiles
description: How to write the regulations this satellite enforces. The capability vocabulary, the profile schema, effective dating, version negotiation, and a jurisdiction added end to end.
---

# AI compliance profiles

Every other page in this satellite documents something the library decides. This one
documents the half you write. The regulations are **your data**, held in your
configuration, cited by your compliance team, and evaluated by a policy engine that
never learns the name of a single law.

What you get here:

- The capability vocabulary: every control point the pipeline publishes, which of them
  refuse a request and which only report, and what the ones that only report leave on
  your desk.
- The profile schema, so an obligation reads like the rule it encodes.
- Effective dating, which is how a rule that changes in March is expressed without a
  deploy in March.
- Version negotiation, so a profile written today still boots against next year's
  library.
- A jurisdiction added end to end, from the statute to the refusal to the report.

<Callout type="warning" title="Nothing here is legal advice">
The example profiles this satellite ships are illustrative and non-authoritative. They
were not written by a lawyer and they are not maintained on your behalf. Check every
citation, threshold and date against the primary source before you rely on it. What the
library maintains is the mechanism; what governs you is your problem, which is exactly
why it lives in your configuration rather than in this package.
</Callout>

## Why the regulations are yours

Two things used to live in one object, and they change at rates that differ by orders of
magnitude.

**Attestation** is what the pipeline can decide and evidence. It inspects live
configuration and request facts, so it is genuinely code. It is small, closed and
stable: a request either reached a permitted provider or it did not.

**Citation** is which regulation, which article, which threshold, in force from when. It
is pure data, open and unbounded, and it changes with the world rather than with this
library.

Fusing them produces the thing every compliance-aware library eventually becomes: a
`buildRegionRules()` switch that needs a release every time a government moves. So this
satellite publishes stable machine-readable ids for the decisions it makes, and you
supply the regulations that cite them. A new regulation almost never invents a new KIND
of decision. It re-weights existing ones, which is why a country is configuration.

<Callout type="info" title="The bound on that claim">
A genuinely novel class of control does need a library release. An obligation that
requires something the pipeline cannot decide has no capability to bind to, and boot
says so rather than pretending. That is the honest limit of "add a country without an
upgrade", and it is stated in the manifest source next to the vocabulary itself.
</Callout>

## The capability vocabulary

Run the command rather than reading a table that can rot:

```bash
node ace tenant:ai:compliance:capabilities
```

It dumps every id you may cite, whether it is enforced or attested, the parameters each
accepts, and what an attested one leaves to you. An id the manifest does not publish
**aborts boot** instead of being ignored, so a typo can never leave you believing a
control is live when nothing is checking.

### Enforced: these refuse an egress

A failing requirement refuses the request before any spend, as a `403`
[`residency_denied`](/reference/exceptions), and emits `guard.ai_residency_denied` with
the obligation that refused it.

| Capability | Parameters | What it decides |
|---|---|---|
| `egress.provider.allowlist` | `providers` | The selected chat provider must be named in the obligation list. |
| `egress.provider.local_only` | none | The effective endpoint must be loopback, so no prompt or document leaves the host. |
| `egress.model.pinned` | `models` | The requested model must be named in the obligation list. |
| `audit.chain` | none | Every AI operation is recorded on a hash-linked append-only chain. |
| `output.dlp` | `detectors` | Model output is inspected by the named built-in detectors before it ships. |
| `extraction.body.dlp` | `mode` | Pins whether output inspection applies to the body of a structured extraction, as opposed to a streamed completion. |
| `input.classifier` | none | A semantic classifier inspects request input before any spend. |

### Attested: these report, and name whose job the rest is

An attested capability never gates, because the fact it depends on is not one this
library can decide. Citing one is still worth doing: it puts the obligation in the
report with your name against it, instead of leaving it unrecorded.

| Capability | Parameters | What it records, and what stays yours |
|---|---|---|
| `egress.classification.max` | `level` | Caps the data classification permitted to egress. The library never sees a classification for the payload: classify upstream and refuse in `authorizeAIAccess` or a route middleware. |
| `egress.model.tier` | `tiers` | Restricts egress to models of a named tier. Tier is a vendor-and-contract notion with no machine-readable source, so pin the concrete names with `egress.model.pinned`, which IS enforced. |
| `egress.model.capability` | `capabilities` | Requires a capability class rather than a model name. No vendor publishes a machine-readable class, so map your classes to names yourself. |
| `egress.industry.restricted` | `industries` | Marks an egress as industry-restricted. A tenant's industry is host data: resolve it and select the profile with it, which is what `applicableProfiles` is for. |
| `egress.algorithm.registered` | `registry`, `reference` | Records that the deployed algorithm is filed with a supervisory registry. Filing happens outside any software; keep it current. |
| `retention.max_age` | `days` | Records a maximum retention age. Reported, never enforced: deleting a controller's data on a schedule is a controller decision, so drive `tenant:ai:purge` from your own retention job. |
| `erasure.principal` | none | A single end user's AI data can be erased on request. |
| `erasure.tenant` | none | An entire tenant's AI data can be erased on request. |
| `erasure.source` | none | A single ingested document can be erased on request. |
| `audit.replication.offsite` | none | Committed audit rows are fanned out to an operator-owned destination. The library can see that a destination exists, not that it is write-once. |
| `telemetry.content_free` | none | No prompt, completion, retrieved document or tool argument reaches a metric, label or span attribute. |
| `training.optout` | none | A residency posture is wired, pinning where prompts may egress. Whether a vendor trains on your traffic is a contract term, not something a request can observe. |
| `disclosure.ai_interaction` | none | The end user is told they are interacting with an AI system. Disclosure happens in your interface, which this library does not render. |
| `disclosure.watermark` | none | Generated content carries a machine-detectable marker. Watermarking is a property of the model and your rendering pipeline; this library streams text through unaltered. |
| `provenance.sources` | none | A retrieval-grounded answer reports which sources it drew on. |
| `explicability.required` | none | A decision reached with AI assistance can be explained to its subject. The chain gives you what was asked, of which model, when, under which policy; the explanation is yours. |

<Callout type="tip" title="Why the split is load-bearing">
A capability advertised as `enforce` that nothing actually checks is worse than no
capability at all, because an operator reads the matrix and believes a control is live.
`check-ai-invariant-12` walks every enforced capability from its descriptor to the seam
that decides it, so that state cannot ship.
</Callout>

## The profile schema

A profile is a list of obligations authored against a manifest version:

```ts
// app/compliance/regulatory_profiles.ts
import type { RegulatoryProfile } from '@adonisjs-lasagna/ai'

export const regulatoryProfiles: RegulatoryProfile[] = [
  {
    id: 'eu-privacy',
    manifestVersion: 2,
    obligations: [
      {
        id: 'gdpr.art30.records',
        framework: 'gdpr',
        citation: 'art30',
        title: 'Records of processing activities',
        requires: [{ capability: 'audit.chain' }, { capability: 'telemetry.content_free' }],
      },
    ],
  },
]
```

| Field | Meaning |
|---|---|
| `id` | Yours, unique within the profile. It is what `applicableProfiles` returns and what a refusal names. |
| `framework` | Feeds the kernel's `<framework>:<ref>` token. A free string this library never interprets. |
| `citation` | The article, section or control reference within that framework. |
| `title` | What a human reads in the report. |
| `requires` | The capability ids this obligation binds to, with their parameters. |
| `effectiveFrom` / `effectiveUntil` | ISO dates bounding a half-open window. See below. |
| `severity` | `mandatory` (the default) gates the request. `advisory` is evaluated and reported, never refuses. |

Wire the profiles with the resolver that says which of them apply:

```ts
// config/multitenancy.ts
ai: {
  compliance: {
    profiles: regulatoryProfiles,
    applicableProfiles: (tenant, ctx) => {
      // Your mapping, from your data. A billing address, not a request IP.
      return tenant.metadata?.jurisdictions ?? ['eu-privacy']
    },
    resolverTimeoutMs: 2_000,
  },
},
```

Three properties of that callback are worth reading twice.

**It is fail-closed.** A throw, a malformed return, an unknown profile id, or overrunning
the deadline all refuse the egress. Every one of those means nobody knows which rules
govern this request, and shipping a prompt to a model in that state is the failure the
engine exists to prevent.

**`ctx` is `null` when the egress is not a request.** The async ingestion job re-runs this
gate in a queue worker, where no request exists. A resolver that reads a header must say
what it does without one, and the type makes it say so at compile time rather than by
throwing (which would refuse every queued ingest) or by silently governing background
work under different rules than the same work run inline.

**It runs on the hot path** of every chat, embed and retrieve. It is memoized per request
and bounded by `resolverTimeoutMs`, so a resolver that hangs degrades to a refusal rather
than to a stuck request.

## Effective dating

The window is half-open, `[effectiveFrom, effectiveUntil)`. A rule that changes mid-year
is two entries living side by side in the same profile:

```ts
{
  id: 'aiact.art50.disclosure.v1',
  framework: 'eu-ai-act',
  citation: 'art50',
  title: 'Transparency obligations (initial)',
  requires: [{ capability: 'disclosure.ai_interaction' }],
  effectiveUntil: '2026-08-02',
},
{
  id: 'aiact.art50.disclosure.v2',
  framework: 'eu-ai-act',
  citation: 'art50',
  title: 'Transparency obligations (as amended)',
  requires: [
    { capability: 'disclosure.ai_interaction' },
    { capability: 'disclosure.watermark' },
  ],
  effectiveFrom: '2026-08-02',
},
```

No deploy on the day, no branch waiting to merge, and the audit chain records which of
the two governed any given request. A rule with a future date can be rehearsed against
real traffic first by marking it `severity: 'advisory'`: it is evaluated and reported
without refusing anything, so you find out what it would have blocked before it starts
blocking.

<Callout type="info" title="Deterministic clocks">
`compliance.now` is a clock seam. Point it at a fixed date in a test and an
effective-dated rule becomes a normal unit test instead of something that starts failing
on a Tuesday.
</Callout>

## Version negotiation

Two properties keep a profile written today working in ten years.

**Ids are additive-only.** Published once, never repurposed, never deleted. A superseded
capability is deprecated with an alias to its successor, so a deployed profile citing it
keeps working.

**Skew is explicit and directional.** `manifestVersion` is the version the profile was
authored against. An older profile is accepted by a newer library. A profile authored
against a NEWER manifest than the running library is **refused at boot**, because this
library cannot enforce what it does not have, and partial enforcement of a compliance
profile is the one failure mode worse than refusing to start.

The manifest is at version 2 today; v2 added `extraction.body.dlp`. Keep
`manifestVersion` at the version you actually run rather than at the highest number you
have seen.

## A jurisdiction, end to end

The statute: a supervisory regime that requires AI-assisted decisions to be explainable,
processing records to be kept, and inference for regulated industries to stay on
infrastructure you operate. It commences on 1 January 2027.

**1. Copy the stub if you have not already.** `node ace configure @adonisjs-lasagna/ai`
writes `app/compliance/regulatory_profiles.ts`. The library never imports it: it is
yours, and the wiring above is what makes it live.

**2. Ask what you may cite.**

```bash
node ace tenant:ai:compliance:capabilities
```

Explainability and record-keeping are attested. Keeping inference on your own
infrastructure is `egress.provider.local_only`, which is enforced.

**3. Write the obligations.**

```ts
{
  id: 'ma-09-08.local-inference',
  framework: 'ma-09-08',
  citation: 'art23',
  title: 'Regulated-industry inference stays on operator infrastructure',
  requires: [{ capability: 'egress.provider.local_only' }],
  effectiveFrom: '2027-01-01',
  severity: 'advisory',
},
{
  id: 'ma-09-08.explicability',
  framework: 'ma-09-08',
  citation: 'art24',
  title: 'An assisted decision can be explained to its subject',
  requires: [
    { capability: 'explicability.required' },
    { capability: 'audit.chain' },
  ],
  effectiveFrom: '2027-01-01',
},
```

`advisory` on the first one is deliberate: it reports what local-only inference would
refuse, against real traffic, for as long as you need before you flip it to mandatory.

**4. Say who it applies to.** `applicableProfiles` returns the profile id for tenants
whose jurisdiction is yours to determine. That callback subsumes a jurisdiction
resolver on purpose, because a tenant-to-jurisdiction mapping is host data and this
library should never hold an opinion about where a company is.

**5. Watch it refuse.** A tenant under that profile calling a hosted vendor gets a `403`
`residency_denied`, and `guard.ai_residency_denied` carries
`policy:ma-09-08.local-inference:<reason>`. The guard metadata names the obligation, not
a generic denial, which is what turns an alert into an answer.

**6. Report it.**

```bash
node ace tenant:compliance:report --framework=ma-09-08
```

The crosswalk is rendered from your profile joined to the live capability attestations.
The attested rows carry what remains yours, so the report reads as a division of labour
rather than as a clean bill of health.

## The honest limits

- **An attested capability is a record, not a control.** The report says the obligation
  exists and who owns it. It does not say the obligation is met.
- **The library ships no regulation.** No framework name is minted in
  `packages/ai/src`, and a source scan proves it. If a report names a statute, that
  name came from your profile.
- **A novel class of control needs a release.** When an obligation has no capability to
  bind to, boot refuses rather than silently dropping the requirement.
- **The example profiles are examples.** They ship to show the shape. They are not a
  compliance program.

## Read next

- [AI satellite](/guides/satellites/ai) — the how-to for the pipeline these obligations gate: cost governance, provider health, retrieval, audit.
- [AI security & threat model](/guides/satellites/ai-security) — the guard catalogue, the invariants, and the production hardening checklist.
- [AI operations runbook](/guides/satellites/ai-runbook) — what to do when a profile edit turns every request into a refusal.
- [Compliance tooling](/guides/compliance) — the kernel's audit export, GDPR anonymisation and framework tokens the AI report joins onto.
- [Exceptions](/reference/exceptions) — `residency_denied` and every other AI refusal with its status and retryability.
