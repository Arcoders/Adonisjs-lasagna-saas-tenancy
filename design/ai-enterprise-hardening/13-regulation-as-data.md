# 13 Regulation as data: a country is configuration, not a release (Wave 11)

STATUS: Bundle II, Wave 11. Shipped, and this document was written after the code rather than before
it. So it describes what exists and says where the plan and the implementation diverged, instead of
reading like a proposal for something already running. Read `00-foundation.md` first; where this
disagrees with it, the foundation is right.

## 1. The root cause: one object holding two things that move at different speeds

`ComplianceControl` fuses two concerns whose rates of change differ by orders of magnitude.

**Attestation** is what the pipeline can decide and evidence. `detect()` inspects live configuration
and posture, so it is genuinely code. The set is small, closed and stable, and it changes when this
library changes.

**Citation** is which regulation, which article, which threshold, in force from when. It is pure
data. The set is open and unbounded, and it changes when the world changes.

They lived in one object, so the three AI controls carried their citations in source:

```ts
frameworks: ['gdpr:art30', 'gdpr:art44', 'soc2:CC6.7']
```

Adding PIPL, LGPD, India's DPDP or Ley 09-08 therefore meant editing TypeScript, cutting a release,
and waiting for every operator to upgrade before their own government's requirement could be
enforced or reported. Separating attestation from citation is the whole wave. Everything below is
the mechanism that keeps the two apart once they have been split.

## 2. Why a named regulation must never be library code

This is the load-bearing decision, and it is worth stating as three separate failures rather than as
one preference, because each of them is sufficient on its own.

**A regulation named in a release is wrong the moment a regulator revises it.** The artifact that
carries the citation ships on a version cadence; the citation changes on a legislative one. Nothing
reconciles the two. The library keeps asserting `gdpr:art30` long after art30 has been amended, and
the assertion looks exactly as authoritative as it did the day it was true.

**It is wrong for every jurisdiction that never adopted it.** A hardcoded framework list is a
default for whoever happened to be in the room. An operator in Morocco, Brazil or China opens the
compliance report, finds their regulator absent and a foreign one present, and has no way to fix it
that does not involve a pull request against somebody else's package.

**And it is a legal claim the library cannot keep.** `frameworks: ['gdpr:art30']` on a control says
this mechanism satisfies that article. Nobody who wrote this library has read the operator's
processing agreement, knows their controller/processor split, or has any standing to make that
determination. The constitution in `00-foundation.md` already says security is a property the
operator earns rather than a claim the library makes; a baked citation is that same overreach with a
statute number attached, which makes it more credible and therefore worse.

The reference implementation this bundle was validated against is the worked counter-example: a
`buildRegionRules()` switch with EU, CN and US arms compiled into the product. It is the shortest
path, it reads as helpfulness in review, and it strands every operator whose regulator is not one of
the three.

**So `scripts/check-ai-no-baked-regulations.mjs` makes the short path fail a gate.** Three rules,
each closing a different way back in:

1. **No framework token is minted in source anywhere.** A `frameworks:` array may be empty (a control
   that attests and cites nothing) or built by interpolation from host data. A quoted literal inside
   one is a citation this library invented on an operator's behalf.
2. **The policy engine itself names no regulation and carries no bare ISO-3166 literal.** Everything
   under `src/compliance/` is held to this, because it is the module a future contributor would most
   naturally "help" by special-casing a jurisdiction.
3. **Everywhere else in `packages/ai/src`, a regulation name in a string literal needs an allowlist
   entry with a written reason.** Prose in a comment is free, because a comment is not compared,
   parsed or shown to anyone. A string is.

There is exactly one allowlist entry today: the operator-facing help text on `tenant:ai:purge`,
which names the erasure workflow a user is searching for and is never compared, reported or acted
on. The scan also fails when an allowlist entry stops being needed, because dead permission is how an
allowlist grows into a blanket exemption.

`ai_no_baked_regulations.spec.ts` runs the pure auditor against fixtures and then runs it over the
real `git ls-files packages/ai/src packages/ai/providers` tree, so the guard cannot pass by having
nothing to look at.

## 3. The capability manifest: library-owned, closed, versioned

The library publishes stable machine-readable ids for every control point it enforces and every
posture it attests to. **This vocabulary is legitimately closed**, and the reason is not economy:
it enumerates the decisions the pipeline actually makes. A new regulation almost never invents a new
*kind* of decision, it re-weights existing ones, which is exactly why a country can be added as
data while the vocabulary stays code.

### 3a. What is in it today

23 published ids at manifest version 2: **7 `enforce` and 16 `attest`**. It shipped in this wave at
version 1 with 22 ids and 6 enforced; a later wave added `extraction.body.dlp` with `since: 2`,
which was the first exercise of the additive-only rule and is the reason the version reads 2.

The enforced seven are the ones a request can actually be judged against:
`egress.provider.allowlist`, `egress.provider.local_only`, `egress.model.pinned`, `audit.chain`,
`output.dlp`, `extraction.body.dlp` and `input.classifier`.

The axes are harvested from the reference implementation, which had the right *dimensions* and the
wrong *home* for them. Region rules, data classification, industry, model tier, explicability,
algorithm registration and watermarking are all genuinely useful, and every one of them belongs in
host data keyed by a capability id rather than in a switch that needs a release when a government
moves.

### 3b. `attest` is not a weaker `enforce`, it is an honest one

A descriptor's `kind` says whether it gates a request or only reports. The distinction is
load-bearing rather than cosmetic: **a capability advertised as `enforce` that nothing checks is
worse than no capability at all**, because an operator reads the generated matrix, sees a control
listed against a citation, and believes traffic is being refused. That belief is worse than having
configured nothing, since nothing is visibly nothing.

Sixteen ids are `attest` because the fact they depend on is not one this library can observe.
`egress.classification.max` needs a classification of the payload that only the host can make.
`egress.industry.restricted` needs a tenant's industry, which is host data. `egress.algorithm.registered`
records a filing performed outside any software. `disclosure.watermark` is a property of the
generating model and the host's rendering pipeline, and this package streams text through unaltered.
Publishing any of them as `enforce` would be theater.

What keeps them from being dead weight is `hostResponsibility`: each `attest` descriptor names, in
the report, whose job the thing is. An obligation that lands on `info` is not a hole in the report,
it is the report refusing to claim credit for something it did not do. Two of the descriptors are
also blunt about the honest substitute: `egress.model.tier` and `egress.model.capability` both tell
the author to map their classes to concrete names and express the result with `egress.model.pinned`,
which is enforced.

`egress.algorithm.registered` and `disclosure.watermark` deserve one more note. They are the
capability shapes behind deep-synthesis and algorithm-registration regimes, expressed without this
library ever knowing which country wrote them. That is the design working: the shape is code, the
jurisdiction is data.

### 3c. Versioning, and the two properties that make a 2026 profile evaluate in 2036

**Ids are additive-only.** Published once, never repurposed, never deleted, only deprecated with a
`supersededBy` alias to their successor. Repurposing an id is the one change the manifest forbids
outright, because a profile written years ago would then be silently enforcing something its author
never wrote.

**`AI_CAPABILITY_MANIFEST_VERSION` makes skew explicit and directional.** An older profile keeps
working. A profile authored against a newer manifest than the running library is refused at boot
rather than partially enforced, because the library genuinely cannot enforce what it does not have,
and partial enforcement of a compliance policy is the one outcome that is indistinguishable from
full enforcement from the outside.

`resolveCapabilityId` walks the alias chain with a **bounded loop, not a bare `while`**. An alias
cycle introduced by a bad edit would otherwise hang boot rather than fail it, and a boot that hangs
is the one failure an operator cannot diagnose from a log line.

### 3d. Discovery is a feature, not a convenience

`node ace tenant:ai:compliance:capabilities` dumps the manifest, filterable by `--kind` and with a
`--json` form for an authoring tool or a review diff. It runs with `startApp: false`, deliberately:
the manifest is a constant of the installed library, and a command that answers "what can this
version enforce" must work before the config it exists to help write will load.

"Configure your own regulations" is only real if a compliance team can see what is configurable
without reading source. The honest bound of the whole design (§11) is only fair on the same
condition.

### 3e. The guard that keeps the manifest from lying

`scripts/check-ai-invariant-12.mjs` is I12. Four rules:

1. Every `enforce` descriptor names a `boundAt` file that exists.
2. That file mentions the descriptor's id, since the dispatch table is keyed by literal id.
3. The decided set and the advertised `enforce` set are **equal**. One direction catches an
   advertised-but-unenforced capability. The other catches a decider for an id the manifest never
   published, which would be enforcement an operator cannot discover, inspect or write a profile
   against.
4. The deciding module is imported by the single guard emission site. A decision that never reaches
   a refusal is an opinion.

The parser is a regex over a hand-written data table, which is a real trade-off, so it is made safe
in one direction: a descriptor it cannot parse is **reported as a problem rather than skipped**. A
guard that quietly sees fewer entries than exist is the same class of bug it was written to catch.

## 4. The profile: host-owned, open, effective-dated

An `Obligation` carries an id, a `framework` (a free string this library never interprets), a
`citation`, a title, a non-empty `requires` list of capability ids with parameters, an optional
half-open in-force window, and an optional severity.

**Effective dating is what makes a regulation change into data.** A rule that changes mid-year is two
entries living side by side in one profile: the old one closed with `effectiveUntil`, the new one
opened with `effectiveFrom`. No deploy, no branch, and the audit chain records which of the two
governed any given request. A progressively applied statute is expressible for the same reason.

`severity: 'advisory'` is evaluated and reported but never refuses, which is how a rule with a future
date is rehearsed against real traffic before it bites.

`applicableProfiles` subsumes a jurisdiction resolver, deliberately. Mapping a tenant to a
jurisdiction is a billing-address question, not a request-IP one, and modelling it as a plain host
callback keeps this library from ever holding an opinion about where a company is. Its context
parameter is `HttpContext | null`, because a later wave runs the same gate inside a queue worker: a
resolver that only knows how to read a request header has to say what it does without one, and that
is better as a type error the host sees once than as a silent divergence between work run inline and
the same work queued.

**Profiles come from host configuration only. Not a URL fetch, and not hot reload.** Two reasons,
each sufficient. Whoever controls a fetched policy controls your enforcement, which is a
supply-chain hole with a compliance label on it. And reloading enforcement policy at runtime creates
a window in which two in-flight requests are governed by different rules, which is precisely the
ambiguity an audit trail must not have. Boot-time only, with the digest recorded, is both safer and
more provable.

The set is bounded because it is walked on the hot path of every chat, embed and retrieve:
`MAX_REGULATORY_PROFILES = 64`, `MAX_OBLIGATIONS_PER_PROFILE = 512`. Roomy enough that no honest
policy hits them, tight enough that a config generated by a loop that ran away fails at boot rather
than at p99.

**Example profiles ship in `stubs/`, never in `src/`.** This was the sharpest tension in the wave: a
new user staring at an empty file is bad, and a baked-in framework table is exactly the hardwiring
the constitution forbids. The resolution is that `configure` copies
`stubs/compliance/regulatory_profiles.stub` into the host app as
`app/compliance/regulatory_profiles.ts`, where the library never imports it, never default-loads it,
and never maintains it. The file says in its own header that it is illustrative, non-authoritative
and not legal advice, and that every citation and date should be checked against the primary source.
The source scan then proves nothing leaked back the other way.

## 5. Capability negotiation is fail-closed at boot

Boot validates shape only, and every branch routes through the same `fail()` choke that emits
`guard.ai_config_invalid` and throws.

An unknown or misspelled capability id **aborts boot**, and the message names the discovery command.
You can never silently believe you are compliant. A newer `manifestVersion` is refused; an older one
is accepted. A deprecated id resolves through its alias and is surfaced by the `ai_compliance_policy`
doctor check, so a deployed profile keeps working across a library major while the operator still
learns about it at the only moment fixing it is free.

Two validation details are worth recording because both are about typos rather than attacks.
**An unknown parameter key is a refusal, not an ignored extra**: a typo in a threshold silently
changes what is enforced, and naming it is cheap. **A `framework` containing `:` is refused**,
because the framework and the citation are separate fields that this library joins into the kernel's
`<framework>:<ref>` token, and a colon on either side would produce a token nobody can filter on.
Dates must be ISO-parseable with `effectiveFrom < effectiveUntil`, since the window is half-open and
an inverted one would never be in force.

`applicableProfiles` gets a `typeof === 'function'` check at boot and nothing more. Its return value
is guaranteed at request time, per the house rule about host callbacks.

## 6. Evaluation: pure, total, deterministic, explainable

`evaluateEgress(input, obligations, now)` has no I/O, no inference, no heuristics and no clock of its
own. Everything time-dependent enters through the `now` argument. That is what makes it
property-testable, and it is what lets an auditor reproduce any decision the engine ever made from
the row that recorded it.

**The dispatch table is a `Record` keyed by the enforce-capability union, not a `switch`.** Adding an
`enforce` capability to the manifest without writing its decider is then a compile error rather than
a silently unenforced control. I12 is the backstop for the same property from the other side; the
type is the cheaper half.

Composition is **deny-biased intersection**: allowed only when every in-force mandatory obligation's
every enforceable requirement holds. In-force is filtered first, advisory obligations are recorded
in `evaluated` and skipped for enforcement, and a requirement naming an unknown capability
**refuses** rather than passing, so a bypassed boot check degrades to a denial instead of to an
unenforced rule.

**Totality is a requirement, not a nicety.** Parameters are validated at boot, but this function is
also reached by a fuzz test and, more importantly, by whatever a future refactor hands it. A throw
here would surface as a 500 on a path whose entire job is to refuse cleanly. So every arm reads its
parameters defensively and a requirement it cannot make sense of refuses: `malformed_providers`,
`malformed_models`, `malformed_detectors`, `malformed_mode`.

One arm is easy to get wrong in the other direction. `egress.model.pinned` refuses when
`facts.model` is null, which is the embedding path where the backend is deploy-global and a request
names no model. Passing it would look generous and would mean a profile that pins models silently
stops applying to half the traffic.

**Determinism is asserted, not hoped for.** `refusedBy` is sorted by obligation id then capability,
and `evaluated` is sorted and de-duplicated, so the decision is stable under reordering of the
obligation array. Two audits of the same request then agree, and the property test can say so.

### 6a. Why the guard reports only the first refusal

`judgePolicy` in `residency_gate.ts` takes `decision.refusedBy[0]` and emits
`policy:<obligationId>:<reason>`, not the whole list. Three reasons, and the ordering above is what
makes the first one true:

- Guard metadata values are bounded at 64 characters by house convention. A full list would be
  truncated arbitrarily, which is worse than a deliberate choice of one.
- Because the evaluator sorts, "first" is deterministic. Two runs of the same request name the same
  obligation, which is what makes the guard event usable as evidence rather than as noise.
- Carrying every refusal turns a refusal event into a policy dump. The operator needs to know which
  rule bit and go read the profile; they do not need the profile echoed back at them one guard event
  at a time.

The caller, meanwhile, learns nothing at all: the refusal is the existing `residency_denied` 403
with no per-axis code. A code that told a caller *which* policy refused them is a map of the
deployment's posture handed to whoever is probing it. The obligation id travels in the guard
metadata, where the operator can see it and the caller cannot.

## 7. Deploy posture and per-request facts are separate types on purpose

`EgressFacts` is what this request is: the egress kind, the provider, the model (nullable), and
whether the effective endpoint is loopback. `DeployPosture` is what this deployment is, derived from
`config.ai` alone, synchronously, with no I/O.

The synchronicity is load-bearing. A posture requirement that needed a database round trip would be
a latency tax on every chat, and one that needed the container would not be reachable from the gate
at all.

**Posture is evaluated per request rather than asserted once at boot**, and the two look equivalent
until you consider a process that has been up for six weeks. An obligation whose `effectiveFrom`
falls after the process started would never be checked by a boot-time assertion, and a long-lived
process is exactly where that happens.

`ReportPosture extends DeployPosture` with the two facts that need a container lookup or a query:
`offsiteReplication` and `replicationLag`. **The split is deliberate rather than tidy-minded.** If
`offsiteReplication` sat on `DeployPosture` it would have to be filled with `false` at request time,
and a field that is false because nobody looked is indistinguishable from a field that is false
because the thing is missing. Two shapes means no enforced capability can ever be decided against a
fact the gate did not actually check.

The same reasoning runs one level deeper inside the report posture. `replicationLag: null` means not
measured; `0` means every committed row is confirmed off-site under a stored receipt. They are
different sentences, and `attest.ts` gives them different statuses rather than letting the weaker
posture borrow the stronger one's evidence.

`extractionBodyInspected` reads an absent `config.ai.extract.inspectBody` as the documented default
rather than as "the question does not arise". A profile is asking what this deployment *would* do,
and the honest answer is the posture it would run under.

## 8. Where it plugs in, and the law that keeps two engines from fighting

The pass lives in `residency_gate.ts`, in both `enforceChatResidency` and
`enforceEmbeddingResidency`, so `guard.ai_residency_denied` keeps **exactly one emission site** and
`no_silent_ai_guard` stays satisfied by one file. No new error code and no new registry entry; the
existing guard's `evidence.ref` was rewritten in the same change to say that its meaning widened,
since a guard whose meaning grew without its evidence restated is the drift the registry exists to
prevent.

The safety law that lets a reviewer accept a second policy engine without re-auditing the first:

> No profile can ever ADMIT an egress the residency posture refused.
> `final = residencyAllowed && complianceAllowed`. Never `||`. Neither engine can widen the other.

That is **structural, not conventional**: residency runs first and a refusal throws, so the policy
pass is unreachable on a refused egress and has no expressible way to overturn it. The reverse
direction holds by the same shape. A property test enumerates posture, profile and provider triples
and asserts `final` is never `true` where residency said `false`.

Three things about `AiPolicyEngine` took real design:

**The memo holds the promise, not the settled value.** Two concurrent egress checks in one request
(chat provider selection and a RAG query embed, say) would otherwise both find an empty slot and both
call the host resolver, which defeats the point of bounding it. Storing the in-flight promise makes
the second caller await the first.

**There are two memo slots, because the two readers need different things.** The gate awaits, so a
promise serves it. The audit path runs inside a fail-closed write and cannot await a host callback
there, so `policyDigestOf` reads a settled slot synchronously and returns null when there is nothing.
Putting a host callback behind a fail-closed audit write would let a slow resolver fail the very
write that exists to record the refusal.

**Every failure is a refusal.** A resolver that throws, overruns its deadline
(`DEFAULT_POLICY_RESOLVER_TIMEOUT_MS = 2000`, capped at 30s), returns a shape the engine cannot read,
or names a profile id that does not exist: all four refuse, with a distinct reason each. An unknown
id in particular is a refusal rather than a skip, because a typo in a resolver would otherwise
silently ungovern a tenant and would look identical to a tenant that is legitimately unregulated.
The resolver runs under `executeExtension` with a deadline and an `AbortSignal`, so a host resolver
that hangs degrades to a fail-closed refusal rather than to a stuck request. Without that bound, a
policy engine is the easiest latency incident in the package.

Absent `config.ai.compliance` means inert: byte for byte the behavior before this engine existed.

## 9. The matrix is generated, and the digest is what makes a report provable

At boot the provider generates one `ComplianceControl` per obligation, joining the host's citation to
the library's attestation, and registers them into the kernel's existing `ComplianceReportService`.
The three previously-hardcoded controls became citation-free attestations.

**Zero kernel change.** `frameworks: string[]` was already an open set filtered by token prefix, so a
generated control satisfies the existing contract exactly. `tenant:compliance:report --framework=pipl`
works the day the profile lands, the kernel's own five controls and every other satellite are
untouched, and no kernel golden report moves.

**The matrix cannot drift from enforcement, because both read the same profile.** A maintained table
always drifts eventually; a generated one cannot. In-force status is decided at report time rather
than at boot, for the §7 reason: a control built from a boot snapshot would keep reporting last
month's answer.

Two smaller decisions carry weight. Every configured profile is generated from, not only the ones
some tenant currently selects, because the report is a statement about the deployment. And an
advisory obligation whose requirement is unmet reports `info` rather than `action-needed`, since a
rule nobody is enforcing yet must not sit on the same footing as one refusing traffic right now.

The digest control (`ai-policy-digest`, `frameworks: []`, in every report and in no filter) records
which policy the report was run against. **The digest covers the full canonicalized obligation
content, not the ids.** Hashing ids alone was a defect in the plan's first pass: two profiles sharing
obligation ids but differing in parameters, thresholds or effective windows would produce an
identical digest, and the audit trail would then claim the same policy was in force when it was not.
A digest that can lie is worse than no digest, because it is believed. Serialization sorts object
keys at every depth and collapses `undefined` to `null`, so a key dropped on one side and
present-but-empty on the other cannot hash alike.

An empty set yields `null` rather than the hash of nothing. A request governed by no obligation is
not the same fact as one governed by an empty profile, and a null column says "ungoverned" where a
hex string would say "governed by something". That is the one thing the reader must not get wrong.

The same digest is stamped on every audit row, which is what makes the chain answer "under which
rules was this call made" years later rather than only "what was called". It is non-PII by
construction (a hash over regulation references and parameters), so I5 holds.

## 10. Guards, config and blast radius

No new registry entry, reusing `guard.ai_residency_denied` with its evidence rewritten. New invariant
**I12** with `check-ai-invariant-12.mjs`, plus `check-ai-no-baked-regulations.mjs`, both also run as
architectural specs so a source-only change cannot skip them. New doctor check
`ai_compliance_policy`, which reports the two ways a profile silently stops meaning what its author
thinks: an in-force window that has already **closed** (still in the file, still reading like policy,
enforcing nothing) and a capability id that is deprecated (working today through its alias, gone at
the next major). A window that has not opened yet is not reported, because that is the feature
working.

Both scans are in `scripts/check.mjs`, and both are also architectural specs, so neither the repo
gate nor the package suite can be the only thing standing between a hardcoded citation and a release.

New command `tenant:ai:compliance:capabilities`. New config block `config.ai.compliance`, absent
means inert. New stub `stubs/compliance/regulatory_profiles.stub`, published by `configure`.

**No migration.** The `policy_digest` column and its slot in the frozen canonical field array both
arrived with the audit-completeness wave's v2 cutover (doc `08`), which is why that wave was
sequenced first. This wave only populates them.

The manifest constants and the profile types are **public surface** on `packages/ai/src/index.ts`,
because a host authoring a profile needs the id union to type it and a tool that generates profiles
needs the descriptors. The evaluator and the engine stay internal: a host never calls either. That
moved the AI package's own api-extractor golden report, which is the only api churn in the wave.

AI only. No kernel change, no new `AIErrorCode`, and no `exports` or `typesVersions` change, since
everything published here sits on an entry point that already existed.

## 11. What this does not buy you

**The library enforces mechanisms; it never determines lawfulness.** A wrong or stale profile is
enforced faithfully and wrongly, and the library cannot tell. The doctor check catches the two
mechanical drifts and nothing about whether the citation was ever right.

**A capability is only as strong as the seam behind it.** `egress.provider.allowlist` checks provider
identity, not endpoint geography, inheriting the existing residency limit verbatim: a BYOK `baseUrl`
is the host's to place.

**`retention.max_age` is reported, never enforced.** Deleting a controller's data on a schedule is a
controller decision, so it stays an `attest` capability and the operator drives `tenant:ai:purge`
from their own retention job.

**The vocabulary is closed, and that bounds "no code changes" honestly.** An obligation requiring
something this pipeline cannot decide has no capability to bind to, and boot says so rather than
pretending. That is the feature working, but it does mean a genuinely novel class of regulatory
control needs a library release to add the capability. The manifest is what makes that boundary
visible instead of discovered in an audit.

**Sixteen of the 23 capabilities gate nothing.** They put an obligation in the report with the
operator's name on it, which is more than it had before and less than enforcement.

**The digest proves which policy was in force, not that it was the right one.** It is an integrity
statement about the configuration, not an endorsement of it.

**Example profiles in `stubs/` are illustrative, non-authoritative, and not legal advice.** They are
copied once and never maintained on the operator's behalf. That is the arrangement, not an oversight:
a citation this library kept current would be a citation this library had taken responsibility for.
