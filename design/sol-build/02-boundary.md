# 02 Boundary: what sol is, and what it refuses to be

This is the only document that can tell you whether the thing you are about to design belongs in sol.
It carries the membership test, applies it to every candidate, and argues the three decisions the
user settled before this bundle was written.

It also reconciles the two input documents, which disagreed about where the quota rail lives. The
disagreement turned out to be smaller than either of them thought, and the measurement that settles it
is in section 4.

## 1. What already ships

Core has no membership test. It has an accumulated boundary: twenty entry points, 634 published
symbols, seven features declared as `SATELLITE_BUNDLES` inside core plus one more (`compliance`) with
no bundle at all, and a docs page that already calls ten things satellites while seven of them live
inside core. `docs/architecture.md:441-442` records the gap as an explicit exception, in the sentence
"audit, feature flags, and webhooks ship in core rather than as satellites".

That exception is the honest part. The problem is that with no test, the next feature lands wherever
the first author put it, and the exception list grows a line.

## 2. The gap

Without a membership test the boundary is decided by history, and history put a plan-linked billing
concept (quota accounting, about 1,200 lines) in the same package as the code that decides which
PostgreSQL schema a query reaches. Nothing distinguishes them, so nothing stops the next one.

The concrete cost is measurable and it is not packaging weight. **Observed,
`_evidence/MEASUREMENTS.md` item 12:** `grep -rn "\.reserve(\|\.settle(\|\.release("` over
`packages/core/src/` returns only Lucid's connection-pool `release`. The kernel has **zero calls** to
the quota rail it owns. Every caller is a satellite. A kernel carrying 1,200 lines it never invokes
is not a kernel that decided to include a feature, it is a kernel with no way to decide.

## 3. The membership test

A thing belongs in sol if and only if it passes at least one of three tests. Each is answerable from
the code, which is the point: the test must not need taste.

**T1, the correctness floor.** If this is absent, can a tenant's data be read or written by the wrong
party, or can the platform act for a tenant it must not act for? A yes makes it kernel, because
tenant correctness cannot be conditional on an install.

**T2, the shared vocabulary.** Must two or more independent satellites agree on this exact shape in
order to interoperate? A yes makes **the contract** kernel. It says nothing about the implementation.

**T3, kernel consumption.** Does sol's own request path or background path call it? A yes makes it
kernel, because a kernel that depends on an optional package is not optional in practice.

A no on all three makes it a satellite. The test is applied to each candidate in section 5, and the
two interesting answers are quotas, which passes T2 and only T2, and audit, which passes T1 alone.

## 4. Quotas: the contract is kernel, the engine is not

This is the decision the user raised, and the one both input documents got partly wrong.

### What the two inputs said

`design/core-readiness/HANDOFF.md` section 5 lists as decision two: core publishes the reserve,
settle and release contract, because `settle` returning `void` blocks three demands at once, one from
the AI rail and one from Conto's committed delta. Its section 5b then reports the collision: a third
plan proposes extracting quotas entirely, and says the two "are answers to different questions about
what core is" and must be reconciled before either is executed.

`~/.claude/plans/el-core-tienes-estas-playful-nest.md` section 2.9 says the quotas boundary is "the
one place where the line is not drawn by the code", and defers quotas to a later batch for that
reason.

### What the code says

**Observed, item 12.** The kernel calls the rail zero times. Twenty call sites exist in
`packages/ai/src`, across `cost_gate.ts`, `stream_extension.ts`, `embedding_ingestion_service.ts` and
`retrieval_service.ts`.

**Observed, by reading each consumer's coupling:**

| Consumer | How it reaches the rail today | Coupling |
|---|---|---|
| `packages/ai` | A structural interface of its own, documented at `stream_extension.ts:45-48` as "structurally satisfied by core's `QuotaService`", with container resolution at **one** wiring point | one import |
| Conto (design) | Its own structural interface over public `getUsage()`, with **zero edits** to `quota_service.ts` | one import |
| `packages/billing` | `lasagnaSatellite.requires: ["quotas"]` in its manifest | a manifest row |

All three already talk to quota accounting through a structural interface, not a class import. The
kernel is not holding this feature. Three satellites are borrowing it.

### And the collision was already half closed

**Observed, item 11.** `design/conto-universal-monetization/14-execution-plan.md` carries a section 3
titled "`B3` the `quota_service.ts` collision" and a section 4 titled "Ordering against the core plan"
with an edge table and a wave diagram. Its risk R2, the hard quotas cutover, is rated **low**, with
the argument that the usage rail consumes public `getUsage()` and edits nothing. Conto read the
extraction plan and reconciled against it in writing.

`design/ai-rebuild/` contains no reference to it. Its `08-cost-quota.md` asks for the parser to ship
"in **core**, not here", written at a time when core was the only candidate owner.

So the handoff's framing, that this is an open collision between two incompatible worlds, is true for
one of the two bundles. Conto already lives in the extracted world.

### The rule that decides it, and the trap on both sides

Apply the test. Quota accounting fails T1: a missing quota engine costs money, it does not let one
tenant read another's rows. It fails T3, measured at zero call sites. It passes T2, because `ai`,
`billing` and `conto` must all agree on what a reservation is.

T2 makes the **contract** kernel and says nothing about the engine. That is the decision, and both
alternatives are worse for reasons worth stating:

- **Keeping the engine in sol** puts 1,200 lines the kernel never calls, a Redis dependency, a
  `bentocache` dependency and a hard `plans` field on `MultitenancyConfig` inside the package whose
  job is deciding which schema a query hits. It also leaves T3 answering no while the code says yes,
  which is exactly the state that produced the current boundary.
- **Moving the contract out with the engine** makes `ai`, `billing` and `conto` peer-depend on
  `@lasagna/quotas` in order to name `QuotaReservation`. A package three satellites must install to
  interoperate is a second kernel, and it would be one nobody designed.

### The trap in the chosen option, named

A contract in the kernel with no implementation behind it is exactly the shape of core's
`CapabilityRegistry`, which is designed, guarded, versioned, and has **zero first-party providers**.
`LasagnaCapabilities` is declared empty. That is a real risk and this decision walks straight into it.

Three things keep it honest, specified in `14-metering.md`:

1. **The contract ships with its runtime parser, not only its types.** A TypeScript interface emits
   no validator, which is precisely why `packages/ai` hand-rolled a shape check that is wrong in both
   directions: it rejects the documented inert handle and accepts a reservation that settles nothing.
   The parser lives beside the type, so there is one answer to "is this a reservation".
2. **The contract has three declared consumers on day one**, and `14-metering.md` names the file in
   each. An ABI with named consumers is not the empty-capability shape; an ABI with none is.
3. **The metering capability is the `CapabilityRegistry`'s first first-party exercise.** The plan
   originally gave that job to audit and mitigated the risk by scheduling audit third. Audit no longer
   leaves, so metering inherits the job, and `20-execution.md` schedules it after two satellites have
   validated the extraction recipe.

### What happens when the quotas satellite is absent

Sol declares the contract and registers no provider. A satellite that requires metering declares it,
and the failure posture is **fail-closed on the money rail**: a cost gate that cannot reach a meter
refuses the request rather than admitting it unmetered. This is a policy row, and it goes in the
matrix in `docs/architecture.md` rather than being invented in a satellite.

The opposite posture is available and wrong: admitting unmetered work when the meter is missing turns
an uninstalled package into free inference.

## 5. Applying the test to every candidate

| Candidate | T1 floor | T2 vocabulary | T3 kernel calls it | Verdict |
|---|---|---|---|---|
| Tenant identity and resolution | yes | yes | yes | **sol** |
| Isolation, adapters, drivers, connection pool | yes | yes | yes | **sol** |
| Tenant lifecycle and disposition | yes | yes | yes | **sol** |
| Scope activation and context | yes | yes | yes | **sol** |
| The Isthmus, guards and seals | yes | yes | yes | **sol** |
| The satellite ABI, manifest, configure and migration kit | yes | yes | yes | **sol** |
| Config and boot | yes | yes | yes | **sol** |
| Rate limiting primitive and the static limiter middleware | yes | no | yes | **sol** |
| Egress: safe fetch, URL handling, envelopes, secrets | yes | yes | yes | **sol** |
| WORM ledger writer | yes | yes | yes | **sol**, and already shared with crypto |
| Audit | **yes** | yes | yes | **sol**, section 6 |
| Health and doctor | no | yes | yes | **sol** by T3 |
| Observability contracts: tracer, cache, queue, breaker | no | yes | yes | **sol** by T2 and T3, contracts only |
| **Metering contract** | no | **yes** | no | **sol**, contract only |
| **Quota engine, plans, plan-derived middleware** | no | no | no | satellite |
| Metrics | no | no | no | satellite |
| Webhooks | no | no | no | satellite |
| Branding and cross-domain redirect | no | no | no | satellite |
| Feature flags | no | no | no | satellite |
| Impersonation | no | no | no | satellite, section 7 |
| Compliance | no | no | no | satellite |

## 6. Why audit is the one that cannot leave

Audit fails T3 in the narrow sense and passes T1 decisively, and T1 is the test that admits no
exceptions.

`recordScopeBypass` in `models/scope_bypass_audit.ts` backs a registry entry that promises "every
outermost `unscoped()` emits one attributed, rate-limited audit event so a cross-tenant escape is
**never invisible**". If audit is an optional package, that sentence becomes "never invisible, when
installed", and the operator who most needs it is the one who did not install it.

The extraction plan saw this and priced it. Its section 2.6 is the longest in the document, and it
proposes a three-layer mechanism to keep the promise: distinguish "service not bound" from "write
failed" inside the current bare `catch {}`, add a new `audit.sink_unavailable` registry entry at high
severity, and warn once at boot plus register a doctor check. That is careful work and it is correct.
It is also the cost of opening a hole, and not opening it is cheaper than closing it.

There is a second reason, which the plan itself found. Its section 2.7 already decided that
`WormLedgerWriter` **stays in core**, because `packages/crypto` imports it from `/internal` and moving
it to an audit satellite would give crypto a dependency on audit for reasons unrelated to shred
records. So the hash-chain primitive was staying regardless. Keeping the audit sink with the primitive
that writes its chain removes a seam rather than adding one.

**What this costs, stated.** Sol carries roughly 350 lines it would otherwise not, and the
`CapabilityRegistry` loses the first-party exercise the plan had assigned to it. Section 4 reassigns
that to metering.

## 7. Impersonation leaves, but its audit obligation does not

Impersonation is the one satellite verdict worth defending, because "acting as another user" sounds
like a T1 concern.

It is not. If impersonation is absent, nobody can impersonate, and no tenant boundary weakens. What
must not be conditional is that an impersonated action is **recorded**, and that obligation belongs
to whatever writes the audit trail, which is sol. `providers/installers/audit_wiring.ts:14-25`
already pairs the two.

So sol publishes the actor-attribution seam and the audit floor. The impersonation satellite is a
consumer of both. The rule generalises: **a feature leaves, its obligation to be observable does
not.**

## 8. Where the extraction plan was right, and the one place it was wrong

The plan is three weeks old and was written without knowledge of the inventory. It holds up better
than its age suggests.

**Verified correct, by measurement:**

- Core still declares all five hard dependencies, exactly as listed.
- The Isthmus still declares 23 guards, the number the plan's counting spec is built on.
- Core is still the only published package with no `minMergedCoverage`; the other nine declare one.
- Its section 1.5 identified the public-surface gate as opt-in and not covering `/services`, three
  weeks before the inventory reached the same conclusion from unrelated evidence. Two passes with no
  shared input agreeing on the ordering is the strongest argument in either document, and
  `03-abi.md` follows it.

**Drifted:** the plan records four api-extractor configs for seventeen subpaths. It is four for
twenty today. Three entry points were added and none acquired a config, which strengthens the
argument rather than weakening it.

**Wrong, and it is the section about the boundary this document owns.** Section 2.9 says the quotas
and rate-limiting boundary is "the one point where the line is not drawn by the code", and defers
quotas on that basis. The line is drawn, and cleanly. **Observed:**

| File | Imports from the quota rail | Verdict |
|---|---|---|
| `middleware/rate_limit_middleware.ts` | none: it imports `resolveTenantId`, `guardedSafeIdentifier`, `tenancy`, `getConfig`, `consumeRateLimit` and two exceptions | kernel, stays |
| `services/rate_limiter.ts` | none, it is the sliding-window primitive | kernel, stays |
| `middleware/enforce_rate_limit_middleware.ts` | `getPlanFor()` only, to read `plan.rateLimit` | it exists solely to apply a plan, so it leaves whole with quotas |

The plan's mitigation was to split `rate_limiter.ts` as a separate work item before moving anything.
That work item is unnecessary: the primitive has no quota coupling at all. What actually straddled
was the enforcement middleware, which the plan did not name, and it does not straddle either, because
reading `plan.rateLimit` is its entire body.

Risk R5 in the plan's register, "quotas and rate-limit boundary drawn wrong", probability medium and
impact high, is **closed**. The measurement is the mitigation.

## 9. Invariants

**BND-01. Every module in sol passes a recorded membership test.**
*Mechanism.* `sol.membership.json` at the package root maps each top-level module to the test it
passes and the argument. `check-sol-membership.mjs` fails when a module exists with no row, or when a
row claims T3 and no call site in sol's own source calls into that module.
*Why the pattern becomes inexpressible.* Adding a feature to sol without answering "which test does
this pass" fails CI, so the exception list cannot grow silently the way
`docs/architecture.md:441-442` records that it did.
*Fail posture.* CI failure, never runtime.
*Mutant.* Add a module with no row. Add a row claiming T3 for a module nothing calls, which is the
quota case as it stands today and must go red.
*Additive or breaking.* Additive, new file.

**BND-02. A T2 contract in sol names its consumers, and the naming is checked.**
*Mechanism.* Each contract module carries a `@consumers` tag listing package plus file.
`check-sol-contract-consumers.mjs` resolves each and fails when a named consumer does not import it.
*Why it becomes inexpressible.* A contract whose last consumer disappears fails CI rather than
becoming the next empty `LasagnaCapabilities`.
*Fail posture.* CI failure.
*Mutant.* Delete the only consumer of the metering contract; the gate goes red.
*Additive or breaking.* Additive.

**BND-03. A satellite's absence has a declared posture, and the declaration is in the policy matrix.**
*Mechanism.* Every capability sol declares carries a `whenAbsent` field of `'fail-closed'`,
`'fail-open'` or `'fail-open-announced'`. `check-policy-matrix.mjs` fails when a declared capability
has no row in the matrix in `docs/architecture.md`.
*Why it becomes inexpressible.* A satellite cannot be made optional without someone writing down what
happens without it, which is the step the extraction plan had to invent from scratch for audit.
*Fail posture.* CI failure at declaration time; the runtime posture is whatever the row says.
*Mutant.* Declare a capability with no matrix row.
*Additive or breaking.* Additive.

## 10. Acceptance

- `check-sol-membership.mjs --self-test` green, and a module with no row fails the real run.
- The quota rail has no call site in sol's source, verified by the same scan
  `_evidence/MEASUREMENTS.md` item 12 uses, promoted into `npm run check`.
- The metering contract compiles with zero runtime imports, asserted by a spec that reads its
  transitive import graph.
- With the quotas satellite uninstalled, a host boots, routes tenants, and a cost-gated route refuses
  with a typed error naming the missing capability. In the fault-injection tier.

## 11. The honesty bound

- The membership test is new here. It is not derived from anything in the repo, and its three
  branches were chosen because each is answerable from code. A fourth test may be missing.
- **T3 is measured; T1 and T2 are judgements.** "Can the wrong party read a tenant's rows" has no
  scanner. The table in section 5 is my reading, and the two rows most open to disagreement are
  health and doctor, which pass only on T3, and impersonation, argued in section 7.
- The claim that Conto is reconciled with the extraction plan is observed from Conto's own documents.
  Whether its reconciliation is **correct** was not re-derived; its R2b price, that the usage sweep
  must run under 48 hours or lose a day of counter, is taken as Conto states it.
- Nothing here was verified by planting a mutant.

## 12. Open decisions owned by the user

1. **Does the quotas satellite ship in the first sol release, or later?** Recommended: later. Sol's
   cutover does not depend on it, and `20-execution.md` schedules metering's contract in the kernel
   waves and the engine's extraction after two other satellites have proved the recipe.
2. **Does `health` stay in sol, or become a satellite with a kernel-side probe?** It passes only T3
   today. Recommended: stays, because the readiness probe is what an operator reaches for when
   nothing else works, and a probe that can be uninstalled is not a probe. Revisit if `16-health-doctor.md`
   finds the doctor's check registry is the only thing keeping it in.
   **Corrected by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 10 and inconsistency 7):
   the framework ships a health module at `@adonisjs/core/health`, and `16-health-doctor.md` section
   7's decision 4 records the evaluation and the decision. The revisit clause above fires by half: the
   check registry leaves for the framework's module, and the readiness derivation with its probe stays
   in sol on T3, for the reason this decision already gives.
3. **Does `sol.membership.json` live in the package or in `scripts/`?** Recommended: the package, so
   a satellite author can read the test that excluded their idea.
