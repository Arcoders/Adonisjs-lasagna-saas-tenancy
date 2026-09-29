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

`design/_inputs/el-core-tienes-estas-playful-nest.md` section 2.9 says the quotas boundary is "the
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
| Platform session, operator attribution, and the engine's one door across tenants | **yes** | yes | yes | **sol**, section 7 |
| Cross-tenant reporting and its aggregates | no | no | no | satellite, `reporting`, which already exists |

The last two rows were added 2026-09-16 by the cross-tenant review (`REVIEW-2026-09-16-cross-tenant.md`),
which validated an architecture report that applied this test to an analytics satellite and reached
the right verdict by one wrong step. The platform session passes T1 by section 6's own argument, since
an operator reading a tenant's rows is an access across the tenant boundary and its record cannot be
conditional on an install; it passes T2, because the admin, the reporting satellite, impersonation and
compliance must all present the same session and the same grant vocabulary to the same engine
policy; and it passes T3, because sol's own verify across tenants, `13-audit-worm.md`'s WRM-02, reads
the shared plane across tenants and needs the door itself. Reporting fails all three. The report
answered T2 yes for it, on the ground that the admin and the satellite must agree on an aggregate's
shape, "igual que metering", and the comparison is where it goes wrong. The metering contract passes T2
because `ai`, `billing` and `conto` each produce or consume a reservation, none of them depends on
another to do it, and all three must name the same shape to interoperate, which is section 4's
argument. An aggregate has one producer, reporting, and one reader the report names, the admin, and a
reader depending on its producer's published types is an ordinary package dependency: nothing breaks if
the shape lives in reporting, since there is no second producer the admin must also understand. That
the admin is itself satellite-shaped, under decision 5 below, does not change the count, because T2
asks for two independent parties agreeing, and one package importing another is one party depending.
So the report's `AnalyticsReadContract` is not a kernel contract here, and it would become one on the
day a second, independent producer of the same aggregates exists. What sol owes reporting is the session
and the door, which the first of the two rows already carries.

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

**Corrected 2026-09-16 by the cross-tenant review** (`REVIEW-2026-09-16-cross-tenant.md`): the promise
quoted above is the registry's words, and the old tree keeps less of it than the words say.
**Observed** (`_evidence/review-2026-09-16/old-tree/RESULT.md`, sections 4 and 5 for the event, sections
1 and 7 for the readers): "attributed" means an `actorType` of `system` with no actor id and a reason the
caller may omit; "rate-limited" means that every bypass past the fiftieth in a ten-second window is
dropped into a counter nothing reads, so above that rate the escape is invisible; and the function the
promise is about has no production caller, while the two packages that do read tenant data, the admin
and the reporting satellite, never reach it. The argument of this section stands, and
is stronger for it: the promise has to live in sol, and sol has to make it true.
`13-audit-worm.md`'s WRM-04 now reports the dropped count, and `08-scope.md`'s SCP-05 gives the reads
that went around the promise a recorded principal.

## 7. Impersonation leaves, but its audit obligation does not

Impersonation is the one satellite verdict worth defending, because "acting as another user" sounds
like a T1 concern.

It is not. If impersonation is absent, nobody can impersonate, and no tenant boundary weakens. What
must not be conditional is that an impersonated action is **recorded**, and that obligation belongs
to whatever writes the audit trail, which is sol. `providers/installers/audit_wiring.ts:14-25`
already pairs the two. **That pairing is the frozen tree's and it does not survive the carry**, which the
panel of 2026-09-25 found and `DECISION-2026-09-29-carry-rows.md` records: one of the three singletons
those lines register is `ImpersonationService`, which departs, so the installer lands in sol `rewritten`
and registering the audit service and its destination registry alone. The sentence is evidence that the
two belonged together in core, and it is not a description of sol's wiring. In sol the pairing is the
seam this section names below, and the correction of 2026-09-16 is what gave that seam an owner.

So sol publishes the actor-attribution seam and the audit floor. The impersonation satellite is a
consumer of both. The rule generalises: **a feature leaves, its obligation to be observable does
not.**

**Corrected 2026-09-16 by the cross-tenant review** (`REVIEW-2026-09-16-cross-tenant.md`): "sol
publishes the actor-attribution seam" named a seam that no invariant, no ABI row and no crosswalk row
carried, which is prose under `00-foundation.md`'s discipline rule 10, and the review found it by
following the validated report's claim that the design had no concept of an operator's identity. The
claim was half right: the old tree has one, `resolveAdminActor`, but it lives in `packages/admin`, it is
consulted for mutations only, and a mutation without it is recorded with a null actor. The seam is now
`08-scope.md`'s SCP-05: the host resolves the operator through `platform.resolveOperator`, sol mints the
session, and the actor reaches the scope through `07-lifecycle.md`'s LIF-02 and the audit rows through
`13-audit-worm.md`'s WRM-07. The impersonation satellite consumes it as this section said, and so do two
more: the admin, whose reads were never recorded, and reporting, which reads the fleet. The rule above
applies to reporting exactly as to impersonation: the aggregates leave, and the obligation that reading
the fleet is attributed stays.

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
*Anchors.*
- `scan` `packages/sol/scripts/check-sol-membership.mjs` must contain `sol.membership.json`
- `exhaustive` `packages/sol/sol.membership.json` must contain `"test"`

*Additive or breaking.* Additive, new file.
*Note.* **Answered 2026-09-24 by `DECISION-2026-09-24-carry-layout.md`, which gave this invariant a
wave and the anchors above.** Until that day `BND-` appeared zero times in `20-execution.md` and zero
times in `anchor-debt.json`, so no wave landed `02-boundary.md` at all and this rule, the only one that
would refuse a satellite module sitting inside sol, could never go red. That is `01-diagnosis.md`'s R4
shape reached from the design side, and it was found by `24-layout.md`, which leans on this rule to
keep `src/<entry>/unpublished/` from becoming the next `/services`. Wave 2 lands it, because the commit
that creates the directories is the one where the register can be born complete rather than in pieces.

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
- **The two rows added on 2026-09-16 are judgements like the rest, with one measurement under each.**
  That reporting exists, calls itself cross-tenant analytics and reads the shared plane raw is observed
  in the old tree; that the platform session passes T3 rests on `13-audit-worm.md`'s WRM-02 verifying
  across tenants, which is design.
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

Items 4 and 5 were added 2026-09-16 by the cross-tenant review (`REVIEW-2026-09-16-cross-tenant.md`),
each decided that day by the orchestrator under the user's instruction to confirm and apply the
validated report, reversible, with the alternative kept visible.

4. **Is cross-tenant analytics a new satellite with a kernel contract?** Decided: no. It is the existing
   `@adonisjs-lasagna/reporting` satellite, which migrates in wave 11 like the other consumers, reads
   through `08-scope.md`'s SCP-05 session and `06-isolation.md`'s ISO-13 door instead of a raw
   connection, and keeps its aggregates on the shared plane per `06-isolation.md` section 7's decision
   11. Four requirements travel with it, recorded here because its design is not in this repository.
   Freshness is derived when an aggregate is read, from its `asOf` and a declared maximum age, and never
   stored as a column, because a stored `fresh` goes stale by the passage of time with no write to tell
   it; the report's section 1.5 asks for a `freshness` that says whether an aggregate is stale, and its
   appendix B stores it as a model column, which is the part refused. "No data yet" is a member of a
   result object rather than the `null` today's `getDataAsOf()` returns
   (`_evidence/review-2026-09-16/old-tree/RESULT.md`, section 7). Provenance, which the report's first
   proposed analytics invariant asks for beside freshness, is a member of the same result: which source
   an aggregate was computed from and over which window, since the old satellite already chooses between
   the monthly rollup and the daily base for the same query and returns neither choice to its caller
   (section 7). And the report's freshness target, aggregates "eventualmente consistentes
   (segundos-minutos)" in its section 1.5 and a job that consolidates pending events "cada N segundos" in
   its section 1.8, is recorded as a requirement the existing satellite does not meet: in the old tree
   the base table is filled by `tenant:metrics:flush`, whose own documentation pairs it with a daily
   schedule, the default read path aggregates that base on read, and the monthly rollup is opt-in, off by
   default and served only for whole, closed months (section 7). So the old tree's answer is on-read over
   a daily base with an optional monthly rollup, not the report's option C, and a seconds-scale freshness
   is new work for reporting, not a property it has; the report's per-use-case query latencies in its
   section 1.1 are a different number, a response time, and were not measured either. The alternatives
   kept visible are the report's: an eighth satellite, a wave of its own between 9 and 10, and an
   `AnalyticsReadContract` in sol, which fails T2 as section 5's note says. Whether aggregates are
   computed on write, on read or by a periodic job is reporting's own decision. **Corrected the same
   day** after the review's panel, which found the first version calling the old tree "already hybrid" on
   the strength of a file that only chooses where to read from.
5. **Is `packages/admin` an application or a satellite?** Decided: it stays what the old tree already
   makes it, a private package that declares a `lasagnaSatellite` manifest with a provider, an install
   line, a coverage floor and a documentation page (`_evidence/review-2026-09-16/old-tree/RESULT.md`,
   section 3), and it migrates first in wave 11 onto the platform session. The report's recommendation,
   that the admin is an application like `apps/rental`, is refuted as a description and not taken as a
   change, because moving it would drop the manifest machinery for no gain, and the property the report
   wanted from the move, that the admin consumes sol and extends nothing in it, already holds.
