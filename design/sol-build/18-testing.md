# 18 Testing: sol has to be more robust than core, and core's suite is already clean

The objective is not that sol's suite is tidier. It cannot be: **core's suite is clean by every
mechanical measure available.** So this document has to say what "more robust" means when the thing
you are improving on has no obvious flaws, and then it has to name the mechanisms that get there.

The short answer is three things: cover the 10 per cent nothing names, refuse to inherit the one spec
that certifies a defect, and make a rewritten spec provably still test what it tested.

## 1. What already ships, measured

**Observed, `_evidence/test-audit.mjs` and `test-coverage-gap.mjs`.**

| | Core |
|---|---|
| Spec files | 335 |
| Tests | 2,197 |
| Assertions | 4,752, **2.2 per test** |
| Lines of spec | 44,522, against 34,665 of source |
| Skipped or pinned-failing tests | **0** |
| Tautological assertions | **0** |
| Tests with no assertion | **0** |

The suite is larger than the package it tests. Nothing is skipped. Nothing asserts a literal against
itself. Every test asserts something.

Three of those zeroes were four and one before the scanner was audited, and section 7 records why,
because the correction is the same lesson this document is about.

The machinery behind those numbers carries across unchanged, and it is good:

- **The guarantee tree**, single-sourced in `@adonisjs-lasagna/satellite-test-kit` and pinned per
  package by a three-line `assertGuaranteeTree` spec, so the layout cannot drift.
- **Deterministic spec order** through a files thunk, so a run never depends on the filesystem.
- **Baseline guards** that snapshot named baselines between groups and name the offender that left
  one drifted.
- **`check-optional-tiers-in-ci.mjs`**, which pins each optional tier's root chain against its CI step
  **in both directions**. That bidirectional shape is the model for the gates in section 4.
- **The distribution**, which shows where attention went: 173 behavior specs, 52 security, 30
  isolation, 22 resilience, 41 architectural, and 2 performance.

## 2. The gap

Not sloppiness. Three specific things.

### 2a. Forty-nine files, 3,407 lines, that no spec names

**Observed.** A source file counts as named when a spec imports its path, mentions an exported symbol,
or, for an ace command, mentions its signature string. That last clause matters: core's command unit
specs are deliberately metadata-only, because the command module graph top-level-awaits `app.booted`,
so execution coverage lives in the demo app's e2e suite and is driven by signature. A scan keyed on
class names reports every command as uncovered, which is false. **Fifteen of the 37 commands are
reachable only through their signature.**

With that corrected, 49 files (15 per cent) and 3,407 lines (10 per cent) are named by nothing, and
they cluster:

| Cluster | Files | Lines | Detail |
|---|---|---|---|
| **Doctor checks** | 6 | 788 | `migration_drift_check` (289), `pgvector_extension_check` (144), `queue_stuck_check` (115), `schema_drift_check` (99), `migration_state_check` (81), `circuit_breaker_check` (60). **Five of the six are not mentioned by a single test file anywhere.** |
| **Provider installers** | 6 | 572 | `isolation_wiring` (183), `resolution_wiring` (90), `installer` (85), `foundation_wiring` (79), `tenancy_context_wiring` (73), `plugin_platform_wiring` (62). Three are mentioned nowhere. This is the boot path. |
| **Ace commands** | 8 | 795 | `migration:tenant:run`, `tenant:heal`, `lasagna:health-check`, `migration:tenant:rollback`, `tenant:webhooks:encrypt-secrets`, `plugin:doctor`, `tenant:repl`, `tenant:vector:provision`. Covered by neither class nor signature. |
| Singles worth naming | 3 | 337 | `default_lucid_adapter.ts` (110), one of the three adapters. `rate_limiter.ts` (72), the sliding-window primitive `02-boundary.md` keeps in sol. `extension_registry.ts` (119). |

**And here is the pairing that is not a coincidence.** Two of the defects this bundle identifies live
in commands nothing tests. `lasagna:health-check` exits `0` on an unmeasured system, which
`16-health-doctor.md`'s HLT-03 fixes, and it has no test. `plugin:doctor` reports whether the read-only
firewall is *configured* rather than whether it is *reachable*, which `10-platform.md`'s PLT-03 fixes,
and it has no test either.

The diagnosis in `01-diagnosis.md` says defects cluster on controls rather than on features. This is
the same sentence from the other side: **the uncovered 10 per cent is where two of the bundle's own
findings were sitting.**

### 2b. The performance guarantee is two specs and an empty slot

`performance/unit` holds 2 specs. `performance/integration` holds a `README.md` and nothing else. The
guarantee exists in the taxonomy, is materialised in the tree, and is empty in practice.

That is defensible for a library whose performance work lives in a separate `benchmarks` workspace.
It is not defensible silently, and section 4's TST-07 makes it a declared position rather than an
appearance.

### 2c. One spec certifies a defect, and it is the hardest kind of change

**Observed, `_evidence/specs-that-pin.mjs`**, which searches test titles for the linguistic tells of a
spec asserting the present rather than a guarantee, and cross-references the files against the symbols
this bundle's thirty breaking invariants touch. Nineteen titles carry a tell, six of them in a file
naming an affected symbol.

**Five of the six are legitimate**, and reading them is what makes the sixth credible:

- `security_tenant_guard_authorize.spec.ts:94`, "with no hook configured, a tenant-id swap is served
  (the documented IDOR boundary)", looks alarming and is correct. `services/membership_gate.ts` warns
  at boot unless `acknowledgeNoMembershipGate` is set, so the relaxed posture carries a paired
  acknowledgement flag. That is `00-foundation.md`'s discipline rule 7, already implemented, and the
  spec documents a boundary the host closes with a hook. **Corrected by the audit of 2026-09-14**
  (`AUDIT-2026-09-14.md`, finding 3): the warning is the test environment's half of the story.
  **Observed**, `providers/assert_config_bounds.ts:114-121` and
  `providers/installers/resolution_wiring.ts:55-59` of the old tree: the same configuration throws at
  boot outside dev and test and warns inside them, so this spec passes because it runs where the
  refusal is switched off, and the boundary it documents is one a host reaches by forgetting. Under
  `11-config-boot.md`'s CFG-05 the configuration this title describes does not boot in any
  environment, and the spec is legitimate only with the flag set. In sol it is retitled under TST-04's
  convention, group title `pins: with acknowledgeNoMembershipGate set and no hook, a tenant-id swap is
  served`, tagged `@pins acknowledgeNoMembershipGate`, and its fixture sets the flag. The boundary
  stays on TST-04's list of what sol deliberately does not enforce, as a posture a host chose rather
  than one it defaulted into.
- `security_authorizer_chain_fail_closed.spec.ts:97`, "empty chain plus no config callback, allow
  (byte-identical to today)", is the same boundary from the other end.
- The `connection_lru`, `scope_bypass_audit` and liveness ones assert real guarantees whose titles
  happen to contain the word "allowed".

**The sixth is real.** `behavior_health_service.spec.ts:13-19` holds a group named "HealthService:
readiness with no checks" whose body asserts the status is `ok` against an empty map. The doctor
closed the identical shape and its own spec calls it "the false-green shape". One package, one
guarantee, two opposite answers.

Closing that defect means **deleting a passing spec**, which is the single hardest change to get
through a review, and it is why this one has survived while its twin was fixed.

## 3. What "more robust than core" means, concretely

Since the suite is clean, robustness is not hygiene. It is four properties core's suite does not have,
each with a mechanism in section 4.

1. **Nothing ships uncovered by accident.** Today 10 per cent is uncovered and nothing reports it, so
   the number can only grow. A gate that reports it makes the 10 per cent a decision.
2. **A guard has been watched failing.** Core has 23 guards and `check-isthmus.mjs` verifies each one
   emits. Nothing verifies anyone has ever seen one fire. `19-verification.md` owns the corpus and
   this document owns making it a condition of the suite rather than a separate tier.
3. **A rewritten spec still fails its mutant.** This is the one that matters most during the build,
   because wave 2 moves 335 specs and "updated to reflect sol's behaviour" is available as a true
   sentence on almost every one of them.
4. **A defect cannot be certified.** The health service spec exists because nothing distinguishes a
   spec that pins a guarantee from one that pins a state. Sol cannot fully close that, and TST-04 says how
   far it gets.

## 4. The invariants

**TST-01. Uncovered source is reported, and the number only falls.**

*Statement.* `check-coverage-gap.mjs` runs `test-coverage-gap.mjs`'s scan in `npm run check` and fails
when the count of unnamed files rises above a committed floor. The floor starts at sol's measured
number and never increases.

*Altitude.* Replaces per-file judgement about whether something needs a test, and replaces the fact
that nobody currently knows the number.

*Mechanism.* A ratchet, the same shape TST-05's coverage floors use, over a count derived from the
source tree rather than from a list. The scan understands the three ways a file is reached: import
path, exported symbol, and ace signature.

*Why the pattern becomes inexpressible.* Adding an untested file cannot pass silently, because the
count moves and the gate reads the count.

*Fail posture.* CI failure. Never runtime.

*Mutant.* Add a source file nothing names: the count rises and the gate goes red. Null mutant: add a
file and a spec naming it, which must stay green.

*Guard.* The gate is the guard, and it gets its own control test, because a ratchet whose scan
silently matches nothing reads as a perfect score. The control asserts the scan finds a known-unnamed
file.

*Additive or breaking.* Additive.

**TST-02. The three uncovered clusters are covered before sol carries the platform.**

*Statement.* The six doctor checks, the six provider installers and the eight commands get specs. Not
"eventually": they are wave items with named owners in `20-execution.md`.

*Altitude.* Replaces a 10 per cent gap with a list of 20 files.

*Mechanism.* Not a mechanism, a work item, and this document says so rather than dressing it up. What
makes it checkable is TST-01's floor, which cannot fall unless the specs exist.

*Why this is honestly weak.* Writing 20 specs is a decision somebody makes, and no type prevents
skipping it. TST-01 makes skipping it visible; it does not make it impossible.

*Fail posture.* Not applicable.

*Mutant.* None. The floor is the evidence.

*Additive or breaking.* Additive.

**TST-03. A spec that moves keeps its mutant red.**

*Statement.* `19-verification.md`'s VRF-04, stated here because this is where its 335-file scope lives.
When a spec is rewritten during a wave, the corpus entry naming it is re-run and the mutant must still
fail it.

*Altitude.* Replaces review judgement on the largest spec migration this project will do.

*Mechanism.* The corpus, keyed on spec path.

*Why this is honestly partial.* This covers the specs that have a corpus entry: the 23 guard specs
after `09-isthmus.md`'s GRD-02, and the eight claims in VRF-03. **That is 31 of 335.** The other three hundred
are protected by review, by the fact that wave 2 is a pure move so any spec that changes there is
already an anomaly, and by nothing else. Claiming a mechanism over all 335 would be this bundle
committing the defect it diagnoses.

*Fail posture.* CI failure for the covered set.

*Mutant.* Rewrite a guard spec so it no longer exercises its guard: its mutant stops failing it and
the corpus goes red.

*Additive or breaking.* Additive.

**TST-04. A spec that certifies a present state says so in its own title.**

*Statement.* A spec asserting a documented weak posture rather than a guarantee carries a `pins:`
prefix in its group title, and a `@pins <reason>` tag naming the config flag or the doctrine that
makes the posture deliberate. `check-pinned-specs.mjs` fails when a `pins:` spec has no tag, and
reports the list.

*Altitude.* Replaces the fact that a defect-certifying spec and a guarantee-certifying spec look
identical, which is why the readiness one survived while its twin was fixed.

*Mechanism.* A naming convention plus a scan, and the useful half is the **list**: a reviewer looking
at sol asks "what does this package deliberately not enforce" and gets an answer from the suite rather
than from documentation. The IDOR boundary, the empty authorizer chain and the repeated-`setConfig`
allowance are all legitimate and all belong on that list.

*Why this is honestly weak.* Nothing forces an author to add the prefix, so a new defect-certifying
spec can still be written without it. What the mechanism buys is that the legitimate ones become
visible, so the illegitimate one stands out by not being there. That is weaker than a type and
stronger than nothing, which is the honest description.

*Fail posture.* CI failure only for a `pins:` spec with no reason.

*Mutant.* Add a `pins:` group with no tag.

*Additive or breaking.* Additive, and it retitles about five existing specs.

**TST-05. Sol declares a coverage floor on its first green run, and no floor falls in the whole
programme.**

*Statement.* Sol declares `lasagnaSatellite.minMergedCoverage`, measured rather than aspirational,
closing the gap where core is the only published package of ten without one. The aggregate lcov floor
never moves.

*Altitude.* Replaces the moment in wave 10 when somebody lowers a threshold to make a batch pass.

*Mechanism.* The existing per-package floor plus the existing aggregate gate. The rule is the
addition: **the aggregate is the invariant that cannot be gamed**, because moving code between
packages does not change a merged total. If the aggregate falls, tests were lost, not moved.

*Why this matters more here than it looks.* Wave 10 removes the best-tested code from sol.
`quota_service.ts` is one of the two files `stryker.conf.json` mutates, so it is among the most
tested in the package, and when it leaves, sol's average can fall with nothing having got worse. That
is precisely the moment a floor gets lowered for a reason that sounds correct.

*Fail posture.* CI failure.

*Mutant.* Lower a per-package floor while deleting tests: the aggregate catches it even though the
package gate passes.

*Additive or breaking.* Additive.

**TST-06. There is a satellite fixture, and it is the same shape a real satellite has, which is the
shape `22-manifest.md`'s MFT-02 declares.**

*Statement.* Alongside the core-only fixture app, a fixture satellite: a manifest, a provider, a
migration with an alias, and a capability it provides. The integration suite installs it.

*Altitude.* Replaces the demo applications as the only test of the installation path, which turns a
seconds-long feedback loop into a minutes-long one and means wave 10's seven extractions each
discover their problems at the end.

*Mechanism.* A fixture package under `tests/fixtures/`, built from `satellite-template` so it stays
the shape a real satellite has rather than becoming a simplified model of one.

*Why this is honestly partial.* One fixture satellite tests the installation path with one satellite.
It does not test two whose `requires` interact, which is exactly the `billing.requires: ["quotas"]`
case that `02-boundary.md` and `20-execution.md` both flag as a risk. A second fixture would be
needed and this invariant does not ask for one.

*Fail posture.* Not applicable.

*Mutant.* Break migration aliasing and assert the fixture's install fails.

*Additive or breaking.* Additive.

**TST-07. The performance guarantee is filled or declared empty.**

*Statement.* Either `performance/integration` gets specs, or its `README.md` states that performance
is measured in the `benchmarks` workspace and names what lives there instead.

*Altitude.* Replaces a slot that reads as unfinished work when it may be a deliberate split.

*Mechanism.* The existing scaffold convention, plus a scan asserting an empty slot's README names
where the guarantee is covered instead.

*Why the pattern becomes inexpressible.* An empty slot cannot stay unexplained, because the README is
checked for a pointer rather than for existence. This is the eighth form of inert guard from the
project's own catalogue applied here: restoring the existence of a file is not restoring its content.

*Fail posture.* CI failure.

*Mutant.* Empty a README to a title only.

*Additive or breaking.* Additive.

## 5. Fix order

TST-01 in wave 1, with the skeleton, because the floor has to be measured on sol's first green run and
because every later wave is diffed against it.

TST-05 in wave 1 for the same reason.

TST-04 before wave 2, because wave 2 moves the specs and retitling five of them afterwards means touching
them twice.

TST-03 from wave 2 onward, continuously.

TST-02 spread across the waves that own each cluster: the doctor checks with `16-health-doctor.md`, the
installers with `11-config-boot.md`, the commands with `17-background.md`.

TST-06 before wave 10.

TST-07 any time.

## 6. Acceptance

- `check-coverage-gap.mjs --self-test` green, and its control finds a known-unnamed file, so the
  ratchet cannot read a perfect score off a scan that matches nothing.
- The unnamed count for sol is at or below its wave 1 floor at every wave boundary.
- The six doctor checks, the six installers and the eight commands each have a spec, verified by the
  floor falling by twenty files.
- `behavior_health_service.spec.ts`'s "readiness with no checks returns ok" group is **deleted**, in
  its own commit, with the reason in the message, and replaced by one asserting `unconfigured` and a
  503.
- Every `pins:` spec has a reason tag, and the list of them is printed by `npm run check` so a
  reviewer can read what sol deliberately does not enforce.
- The aggregate lcov floor at the end of the programme is at or above where it started, and no
  threshold was lowered in any commit.
- `assertGuaranteeTree` passes for sol and for each of the seven new satellites.
- **Added by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 1): three specs for
  `06-isolation.md`'s ISO-12 and ISO-09, in the fault-injection tier, which is
  `tests/@integration/fault_injection` in the tree core uses today, against a real PostgreSQL with the
  default backstop installed. First: inside tenant A's scope, a raw `db.from` read of a per-tenant
  backoffice table with no filter returns zero of tenant B's rows, and its corpus entry drops the
  relation's policy and watches the spec go red. Second: a `preload` from a platform-scoped parent onto
  a per-tenant child inside tenant A's scope returns only A's rows, and its corpus entry removes the
  relation hook and watches the spec go red while the build stays green. Third:
  `check-no-hardcoded-backoffice.mjs --self-test` plants a `qualifyBackofficeTable(` and a
  `.withSchema(` outside the declared choke files and goes red on each, and plants each inside them and
  stays green. Each entry is planted the way `19-verification.md`'s VRF-02 requires, by patching source
  in a scratch tree, never by a flag the production path reads.
- **Added 2026-09-16 by the cross-tenant review** (`REVIEW-2026-09-16-cross-tenant.md`): six specs in
  the same tier, and they are not new designs but the review's engine run
  (`_evidence/review-2026-09-16/engine/rls-platform-read.mjs`, 107 assertions) promoted and split by the
  invariant each part serves, each landing in the wave whose code it exercises.
  `backstop_owner.spec.ts` for `06-isolation.md`'s ISO-15, the run's section K, in wave 4.
  `platform_read_engine.spec.ts` for ISO-13, its sections N and P, with the old policy's zero-row sweep
  as its red first, in wave 4. `nullable_tenant_column.spec.ts` for ISO-14, its sections U and D, in wave
  4. `audit_append_engine.spec.ts` for `13-audit-worm.md`'s WRM-11, its section A, with the old policy's
  refused admin and bypass rows as its red first, in wave 4. `platform_session_engine.spec.ts` for
  `08-scope.md`'s SCP-05, which exercises the ledger, the closure, the expiry and the adapter's
  per-statement check through sol's mint rather than through hand-written SQL, in wave 4, when ISO-13
  first reads the ledger. And `worm_chain_key.spec.ts` for WRM-10, its section W, in wave 8. Each opens
  by proving its runtime role and the tables' owner are neither superuser nor `BYPASSRLS`, as the old
  tree's `isolation_rowscope_rls.spec.ts` proves its role, because a spec that runs as a superuser passes
  every row policy for the wrong reason. Each installs its functions, policies and constraints from the
  renderer's and the stubs' output rather than from SQL written in the spec, because a mutant of the
  renderer can only turn red a spec that installs what the renderer emits. The corpus under VRF-02
  gains twenty-nine entries, each patching the rendered policy, a plane function, a grant, a privilege,
  a role or the mint in a scratch tree: the run's seventeen planted mutants; its three single-layer
  controls, as the null halves of the layered pairs they belong to; ISO-13's three variants; and
  ISO-15's six fixture mutants, a runtime role granted the owner, one that can become a bypassing role,
  one holding the predefined data roles, one with `REPLICATION`, one holding
  `pg_execute_server_program`, and a superuser connection. The run's
  detection checks, which assert that a boot read sees what a mutant changed, become the boot specs of
  ISO-13 and ISO-15. Corrected the same day after the
  review's first panel, which found the first version counting nine mutants where the invariants counted
  seven, and naming specs whose promoted SQL no renderer mutant could reach, and after its second, which
  found this paragraph's corpus count short of what the invariants' guard fields name.
- **Added 2026-09-17 by the hardening pass** (`HARDENING-2026-09-17-review-debt.md`): two more specs in
  the same tier, promoted from that pass's own five probes
  (`_evidence/hardening-2026-09-17/engine/`, 186 assertions), and eleven more corpus entries, which
  takes the corpus from twenty-nine to forty. `chain_owner_split.spec.ts` for `13-audit-worm.md`'s
  WRM-11, promoted from `e2_chain_owner.mjs`, in wave 4: its red first is the eight-statement tamper a
  serving role that owns a chain table performs with no superuser, and its green is the same six
  operations refused under a separate owner plus the fifteen further attempts that follow.
  `engine_version_pin.spec.ts` for `06-isolation.md`'s ISO-16, in wave 4 beside
  `backstop_owner.spec.ts`, which also grows to cover ISO-15's layer two: one boot spec per axis, the
  three per-major axes asserted as `notCompared` on a major the flag admits, and the doctor's lines for
  the three new `isolation` flags. The eleven corpus entries are the five axis mutants of layer two, a
  role on no list, an `EXECUTE` grant on `pg_read_file`, a definer function owned by a bypassing role in
  a third schema, a per-database `search_path`, and a recorded set with one member removed; the ownership
  mutant, a serving role made the owner of a member of `IMMUTABLE_TABLES`; three trigger mutants, a
  trigger created without `ALWAYS`, one recreated `ENABLE ALWAYS` with `WHEN (false)`, and a trigger
  function whose body is replaced with `RETURN NEW`, the last of which must turn the doctor's line red
  and the boot green, since its verdict is a report; a roster mutant, an unprovisioned principal; and a
  stamping mutant, a session opened with a caller-chosen `application_name`, whose assertion is that no
  stamped column separates it from sol's own mint, which is the finding rather than the guard. Each spec
  opens by proving its roles as the six above do. **The `WHEN (false)` mutant is the one to keep**: it
  passed the first version of this pass's own boot check, and it is the reason that check reads a
  trigger's shape rather than its enablement.

## 7. The honesty bound

- **Every number in section 1 and 2a is observed.** They are also the output of a scanner that was
  wrong four times before it was right, and each error inflated a finding: it counted `RE.test(` as a
  test, counted `test.group(` as a test, missed the HTTP client's `assertStatus` family, and
  truncated four test bodies at a parenthesis inside a regex literal. The first run reported 60
  assertion-free tests and one tautology. The audited run reports zero of each. **The instrument
  needed auditing more than the suite did**, and that is recorded here because a design document
  making measured claims has to say how much it trusts its own ruler.
- **The scanner was validated against two files counted by hand** and matched both once `test.group`
  was excluded. That is a weak calibration and it is the only one available without running the suite.
- **"No spec names this file" is not "this file is uncovered".** A file can be exercised transitively
  through another module's spec without being named. The 49 is an upper bound on files with no direct
  test and a lower bound on files that are genuinely untested.
- **The pin scanner finds linguistic tells, not defects.** Nineteen hits, six shortlisted, five read
  as legitimate. It would miss a defect-certifying spec whose title says nothing unusual, and there
  is no way to know how many of those exist.
- **The suite was not run.** Every count is a static read of spec source. A test that passes for the
  wrong reason is invisible to all of this, and that is exactly what the mutant corpus in
  `19-verification.md` exists for.

## 8. Open decisions owned by the user

1. **Is the readiness spec deleted, or retitled with a `pins:` prefix?** Recommended: deleted, and the
   behaviour changed, because `16-health-doctor.md`'s HLT-01 argues an unconfigured probe answering 200 is
   a real defect rather than a posture. The `pins:` convention exists for postures somebody chose, and
   nobody chose this one.
2. **Does TST-02's twenty specs block wave 12, or only the floor?** Recommended: the floor blocks, the
   specs do not. A hard requirement that all twenty exist before core is deleted turns into twenty
   thin specs written to satisfy a gate, which is worse than a declared and visible gap.
3. **Does the `performance` guarantee stay in the taxonomy at all?** It is single-sourced in the kit,
   so removing it changes every package. Recommended: it stays and TST-07's README points at
   `benchmarks`, because a guarantee named and empty is more honest than one silently dropped from
   the taxonomy.
