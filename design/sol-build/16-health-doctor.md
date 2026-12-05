# 16 Health and the doctor: five ways to say "fine" when you mean "I did not look"

Sol keeps health and the doctor. `02-boundary.md` puts them in on T3 alone, since no correctness
property depends on them and no vocabulary is shared, but sol's own boot and background paths consume
them.

This surface carries `01-diagnosis.md`'s condition two at its densest. The inventory's sharpest
sentence is about this document's subject:

> `settle` returning `void`, `getUsage` returning `0`, `getLimit` returning `Infinity`, `readiness`
> returning `ok` and `health:check` exiting `0` are the same sentence in five places.

Two of the five are here.

## 1. What already ships

- **`HealthService`** with a registered-check map, `addCheck`, `removeCheck`, `hasCheck`,
  `isCritical`, and per-check timeouts. A failing critical check forces the aggregate to `fail` and a
  503 from `/readyz`.
- **`toPublicHealthReport`**, which strips `meta`, `message` and `durationMs` before the
  unauthenticated probe serves it, keeping `status` and `criticality`. That is a real
  information-disclosure control on an unauthenticated endpoint, and its spec names the concern.
- **`DoctorService`** with a check registry, and `builtInChecks` as an opt-in set.
- **`tenant_state_matrix.ts`**, which machine-asserts every row's disposition equals the lifecycle
  classifier's, so the doctor cannot drift from the floor. This is the model for what a doctor check
  should be.
- **`assert_metrics_guarded.ts`** behind `guard.metrics_endpoint`, and `09-isthmus.md`'s GRD-04 keeps it
  in sol when metrics leaves.
- The doctor has **already fixed** the false-green shape once. Its own spec names it "the false-green
  shape", which is why section 2 is a contradiction rather than an oversight.

## 2. The gap

**One: readiness with no checks registered answers `ok`.** **Observed**, `health_service.ts`:

```ts
const status: HealthReport['status'] = criticalFailed
  ? 'fail'
  : total === 0 || passed === total
    ? 'ok'
```

`total === 0` is an explicit branch to `ok`. An application that registered no checks, or whose
registration failed at boot, serves 200 from `/readyz` and a load balancer routes traffic to it.

**Two: a spec pins the defect.** **Observed:** `behavior_health_service.spec.ts` contains a group
named "HealthService: readiness with no checks" asserting `report.status === 'ok'` against an empty
map. So the package holds two opposite answers to the same question: the doctor's spec calls this
shape false-green and closed it, and the health service's spec certifies it.

Closing the defect requires **deleting a passing spec**, which is the hardest kind of change to get
through review and the reason this one has survived.

**Three: `health:check` exits `0` on an unmeasured system.** Read from the inventory, not
re-observed. Same shape, in the place an operator's CI reads it. **RE-OBSERVED 2026-12-05 AND THE
COMMAND IS NOT THIS ONE.** `lasagna:health-check` is a SUPPLY-CHAIN audit: it runs `npm audit` over
the dependency tree, flags each installed satellite that ships a native addon or an install
lifecycle script, and exits 1 on a high or critical advisory. It never reads `HealthService` at all,
and the frozen monorepo's copy is the same file, so the inventory's claim is about a command whose
name matched. **The gap is real and it was in the DOCTOR**: `DoctorService.run` derived its verdict
as `platformError > 0 ? 'fail' : tenantError > 0 ? 'degraded' : 'ok'`, which answers `ok` over ZERO
executed checks, and SEVEN sites in `tenant_doctor.ts` and `plugin_doctor.ts` derived an exit code
from `totals.error > 0` without reading that verdict, so the aggregate a run computed and the number
an operator's CI read were two answers to one question.

**Four: the doctor reports configuration where it should report reachability.**
`plugin_doctor.ts:55` answers `readOnlyConfigured: config.plugins?.readOnly !== undefined`.
`10-platform.md`'s PLT-03 fixes that one instance. The generalisation belongs here: **any doctor check
that reads a config key to infer a runtime property is the same defect**, and the fix is that a check
exercises what it reports on.

## 3. The invariants

**HLT-01. A readiness report distinguishes "everything passed" from "nothing ran".**

*Statement.* `HealthReport['status']` gains `'unconfigured'`, and the probe maps it to 503 rather than
200.

*Altitude.* Replaces one branch, and with it the class: an unconfigured probe is the only state where
the reassuring answer is produced by the absence of information rather than by information.

*Mechanism.* A member on the closed status union, plus `Record<(typeof HEALTH_STATUSES)[number],
number>` for the HTTP mapping, so a status added later is a compile error at the probe.
The status is derived over the framework's `HealthChecks` report rather than over a registry sol
owns, per section 7's decision 4, and `unconfigured` is the derivation's own member because the
framework's report has no such state.

*Why the pattern becomes inexpressible.* `ok` becomes unreachable with an empty check map, because
the branch that produced it is now the `unconfigured` branch.

*Fail posture.* Fail-closed: 503. An unconfigured probe removes an instance from rotation, which is
the safe direction, and the message says the checks map is empty so the operator is not hunting.

*Mutant.* Start a service with no checks and assert 503, not 200.

*Guard.* The compiler for the mapping, plus the spec below.

*Additive or breaking.* **Breaking, and it requires deleting a passing spec.** That deletion is the
deliverable and it lands in its own commit with the reason in the message, so it is visible in
history rather than folded into a larger change. **MEASURED 2026-12-05: THERE IS NO SPEC TO DELETE
IN THIS TREE, so the hardest part of this invariant costs nothing here.** The spec is real,
`behavior_health_service.spec.ts` in the frozen monorepo carries a group named "HealthService:
readiness with no checks" asserting `report.status === 'ok'` against an empty map, and it was never
carried: wave 2's carry subject was `src`, `configure.ts` and `stubs/`, so no test file of that
package is in this repository and `CARRY-MANIFEST.md` has no row for one. What is owed instead is a
witness in the other direction, because the defect had none either way, and the reason this landed
with HLT-03 rather than in a commit of its own is that the deletion which justified the separation
does not exist.

**HLT-02. A doctor check reports what it exercised.**

*Statement.* A check returns the issues it found or a `DoctorInconclusive` naming which of
`not-applicable | could-not-check` it means and why, and may throw `DoctorCheckInconclusive` to say
the same from inside a helper. Every `DiagnosisReport` carries a required `outcome` over the closed
`DOCTOR_OUTCOMES`, and a run that could not check its subjects does not report `ok`. Reading a
config key and reporting on it is not a check.

*Altitude.* Replaces `plugin_doctor`'s `readOnlyConfigured` and every check of that shape, which the
inventory counts as a family rather than an instance. **TWO THIRDS OF THAT ALTITUDE WAS ALREADY
CLOSED WHEN THIS LANDED, measured 2026-12-05, and saying so is the point.** The named instance was
replaced by `10-platform.md`'s PLT-03 in wave 5, and the family cannot re-form through this seam
because `DoctorContext` hands a check `tenants`, `repo` and two permission flags and NO config. What
was still open is the half nobody had looked at: a check whose subject is ABSENT or UNREADABLE had no
way to say so, so both were spelled as the empty issue list that also means "I looked and all is
well".

*Mechanism.* The widened return type, so both states are named by the contract a check author reads;
the thrown sentinel, for the check that learns four frames down that it cannot look; and ONE
normalisation choke in `doctor_service.ts` that maps both routes into the same `outcome` field, which
is the only place either is read. Two routes for one fact is the shape this bundle normally punishes,
and what makes it payable is that nothing downstream can tell which one a check took.

*Why the pattern becomes inexpressible.* **It does not, and the invariant as written overstated it,
which is corrected here rather than inherited.** "A check cannot report `pass` from reading a value,
because `pass` is only constructible after exercising" is not delivered by a returned
`{ kind: 'pass' }` either, since a check that read a config key constructs one just as easily. What
delivers that half is the shape of `DoctorContext`, and it was already true. What the types DO make
inexpressible is narrower and real: a report with no `outcome`, an abstention with no reason, a
reporter that has not decided what to print for a state, and a per-check status with no declared
role in the readiness arithmetic.

*Fail posture.* `could-not-check` is neither pass nor fail and is reported as its own line AND in its
own total, so a doctor run that could not check nine things does not look like a clean bill. It
degrades a run rather than failing it, because an absence of information is not a platform fault;
what it must not be is `ok`. On the readiness path an abstention is excluded from both sides of the
arithmetic, so it can neither manufacture an `ok` nor degrade a host that does not use an optional
dependency, and a host where NOTHING was applicable reaches HLT-01's `unconfigured` rather than `ok`.

*Mutant.* `_evidence/round-2026-12-04/kill-hlt02-mutants.mjs`, nine mutants and a null arm, each
dead by the case it names. They are the defect at its three layers plus the two judgements that hold
it: the root (`replica_lag_check` returning `[]` for an absent subject, under a comment admitting the
fold), the bridge (`readReplicasCheck` flattening the abstention to `pass`), the verdict (the outcome
kept and taken out of the status), the narrowing judged by shape instead of by field, and the
readiness arithmetic counting an abstention into the denominator, which is the direction that would
degrade every single-node host. **Mutant 5's first plant was wrong in a way the campaign's own rule
would have hidden**: it made the narrowing THROW on `undefined` rather than misjudge it, so the
defect arrived as a crash the choke converts to `could-not-check`, which is the right answer by the
wrong route, with the case green.

*Guard.* `DOCTOR_OUTCOME_LABEL` and `CHECK_STATUS_ROLE`, two total `Record`s that are a compile error
for a vocabulary member with no row, plus `tests/@guarantees/behavior/unit/doctor_outcome.spec.ts`
and `tests/@guarantees/behavior/unit/readiness_not_applicable.spec.ts`. **The Record is weak in the
one direction section 5 names and that has not changed**: it cannot see a reporter that stops reading
it. What the second spec adds is the half a hand-written fake cannot witness, that the two REAL
modules produce an abstention, because the arithmetic can be correct over a status no check in the
package ever returns.

*Additive or breaking.* **Additive for the 42 check implementations and breaking for the two
callers, which is the inverse of what this row predicted.** The widening leaves every `run` that
returns issues untouched, so the AI satellite's twenty checks owe no edit and `DoctorCheck`'s
crosswalk row has no consumer to migrate. What broke was the two sites that CONSUME a result, and
finding the first of them, `readReplicasCheck`, is what uncovered the false green on `/readyz`. The
mechanism this row originally specified, replacing `DiagnosisIssue[]` with an object union outright,
would have been breaking for all 42 and bought nothing the type system can see.

**HLT-03. `health:check` exits non-zero when it could not measure.**

*Statement.* The command's exit code is derived from the report status through the same closed
`Record` the probe uses, so `unconfigured` and `could-not-check` are non-zero.

*Altitude.* Replaces a second, independent mapping from health to an outcome, which is how the
command and the probe came to disagree.

*Mechanism.* One derivation, two consumers.

*Why it becomes inexpressible.* The command cannot map a status the probe does not, because they read
the same table.

*Fail posture.* Non-zero, which for a CI gate is fail-closed.

*Mutant.* Run the command with no checks registered and assert a non-zero exit. **Not planted as
written, and the reason is in the campaign**: an ace command resolves its services from the
container, so running one needs a booted application and the unit tier has none.
`_evidence/round-2026-12-04/kill-hlt01-hlt03-mutants.mjs` plants the four shapes a spec CAN see, the
empty registry folded into `ok` in both services and the two `Record` rows given the reassuring
number, and plants the seventh ternary's shape against a gate instead.

*Guard.* The two total `Record`s, which are a compile error at the probe and at every command for a
status with no row, plus `scripts/check-health-exit-codes.mjs` and the witness
`tests/@guarantees/behavior/unit/health_readiness_status.spec.ts`. **The scan is here because the
`Record` cannot see a site that stops reading it**: `totals.error > 0 ? 1 : 0` compiles, it is what
the seven sites said, and no spec in this repository can reach it. The rule is a shape that admits a
numeric LITERAL, because most commands answer `this.exitCode = 1` on their own failure and that is
not a health verdict, and refuses a value derived from anything else.

*Additive or breaking.* Breaking for anyone scripting against exit `0`. **Measured 2026-12-05: no
exit code this package already produced changes.** `degraded` maps to 1 because that is what
`totals.error > 0 ? 1 : 0` already answered for a tenant-scoped error, so a host's CI keeps the
meaning it had; what is new is that `unconfigured` is non-zero, which is the state no command could
reach before because no service could report it.

**HLT-04. A check that has never run is visible.**

*Statement.* The report distinguishes a check that passed from one that has never been executed since
boot, and the doctor names the latter.

**Extended by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 1 and section N): the same
report carries one line per acknowledgement flag the host has set under `00-foundation.md`'s discipline
rule 7, so the doctor lists every acknowledgement flag set, where "every" means every key of the
configuration type that begins `acknowledge` and is set, not a hand-written list. The design names
three such keys today, `11-config-boot.md`'s `acknowledgeNoMembershipGate`, `13-audit-worm.md`'s
`acknowledgeUnscopedAuditAppends` and `06-isolation.md`'s `acknowledgeNoBackofficeBackstop`, and
`acknowledgeNoReadinessChecks` joins them if section 7's first decision lands. The list is derived from
those keys through a `Record` that is total over them, so a flag added to the type and not to the
report is a compile error rather than an omission; a flag set for a posture the host is not in, such as
the backstop flag on a host whose migration is applied, is reported as set and inert rather than
dropped, because a flag nobody needs is a line an operator should see. These lines are not checks in
HLT-02's sense and carry no `pass`: they report a posture the host chose, the way `18-testing.md`'s
TST-04 lists what the suite deliberately does not enforce.

**Extended 2026-09-16 by the cross-tenant review** (`REVIEW-2026-09-16-cross-tenant.md`): the same report
carries four more lines of the same kind, each derived rather than listed. One per plane whose protection
under the active driver is `none`, read from `06-isolation.md`'s ISO-05 record, so a `sqlite-memory` host
sees that it runs with no wall and a PostgreSQL host sees only the central plane. One saying whether
`platform.resolveOperator` and `platform.authorize` are configured, since without them every operator
session is refused and `08-scope.md`'s SCP-05 has no flag to list instead. One with the count of platform
sessions that are open, and the oldest one's age, read from the session ledger on the provisioning
connection, whose role owns it, since the runtime role holds no privilege on it; so a session that never
closed is a number an operator sees. And, when `acknowledgeNoBackofficeBackstop` is set, the facts
`06-isolation.md`'s ISO-15 found beside it, the runtime role's superuser or `BYPASSRLS` attribute, its
membership in an owner, the objects owned by a bypassing role, so the flag's line says why the plane runs
without its wall. **Extended 2026-09-17 by the review's third panel**: when that fact is the runtime role
owning or being a member of the owner of `13-audit-worm.md`'s chain tables, the same line reports that the
audit trail has `no guard`, not that the triggers guard it, since on that host the owner is request code
and can disable the triggers and rewrite history while WRM-05 still reads enabled (panel 3, attack-2 and
advocate-3). **Withdrawn the same day by the hardening pass**
(`HARDENING-2026-09-17-review-debt.md`): `06-isolation.md`'s ISO-15 no longer admits that host under any
flag, so the `no guard` line has no host to print on and reporting it would be a line about a state the
boot refuses. The flag's line keeps the rest, and what replaces the removed line is a refusal rather than
a report, which is the whole of section 7's decision 13.

**Extended 2026-09-17 by the hardening pass**, in two places. First, the derivation of the flag list
follows the flags rather than the flags following the derivation: "every key of the configuration type that
begins `acknowledge` and is set" becomes every such key of the configuration type **and of its `isolation`
block**, so a flag whose subject lives inside `isolation` may live beside its subject and still reach this
report. `06-isolation.md`'s ISO-16 ships the first of them,
`isolation.acknowledgeUnadjudicatedEngineVersion`, and the pass's closing round added two more,
`isolation.acknowledgeServingRoleOwnsAuditChain`, whose line reads that the audit trail has `no guard`,
and `13-audit-worm.md`'s `isolation.acknowledgeUnhardenedAuditTriggers`, whose line names the trigger
shapes the boot found and the command that changes them. The report also carries one line per layer-two
axis of ISO-15 that **did not compare**, when the engine major is one the version flag admitted, because
three of its six axes hold a set recorded per major and an axis that did not run is a fact an operator
sees rather than an empty difference. The reason to say this in the derivation rather than to
put the flag at the top level is measured in the tree rather than preferred: `11-config-boot.md`'s bound of
32 top-level fields was cited on 2026-09-16 as a reason to decline a security posture, in
`06-isolation.md`'s decision 13, and a budget that decides where a flag lives should not also decide
whether a guarantee exists. The `Record` stays total over the derived key set, so a flag added to either
level and not to the report is a compile error. Second, ISO-15's layer-one and layer-two reads are
re-issued on every doctor run and on a schedule, and their result is emitted as a registered guard beside
`guard.rls_protected_set`, so a membership or a grant made after boot produces a dated fact rather than
silence until the next deploy; that is the reporting half of `06-isolation.md` section 7's decision 14, and
the refusing half is left open there.
**Corrected the same day** after the review's panel: the first version had the doctor call the host's
authorizer with a synthetic principal to see whether it grants everything, which runs host code with
effects nobody declared from a report that is meant to read; the doctor reports whether the hook is
configured and does not call it.

**Extended 2026-09-18 by the decision-10 panel** (`DECISION-2026-09-18-mint-and-read.md`): one more
line of the same derived kind, and it is a line and not a flag because that pass adds no flag. It is read **on the provisioning
connection**, for the reason the open-session line above it is, since ISO-13 leaves neither the runtime
role nor a designated role any privilege on the relation. It names the roles the designated set carries
live, marks any of them that no longer exists in `pg_roles`, since the set stores a name and a rotation
or a rename orphans a row, and marks any live platform session whose `opened_by` is not a designated
role, which is the one detection rule the clause creates for free and which nothing else in this design
reads: on a narrowed host that row is a session minted by request-path code. And it says whether each
role the application serves with is designated, so a host reads that its cross-tenant clause admits
every connection it has, which is the seeded posture and the one every host starts in. Without the line
the two postures are indistinguishable from outside the database and the first of them is the weaker, so
a report that omitted it would be silent exactly where it is most needed. Its own closing round is why
the read path is named here rather than assumed: the first version of this paragraph described a line
the process that serves cannot produce.

**Extended 2026-09-18 by the referential-integrity pass**
(`DECISION-2026-09-18-referential-integrity.md`), with the derived lines `06-isolation.md`'s ISO-17
reports through. They are read on the connection the application serves with, because the catalog
answers that role (**observed**, `_evidence/decision-17-2026-09-18/engine/g4_definer_subjects.txt`, and
`g6_mutants.txt` throughout), which is what separates them from the platform lines above that need the
provisioning connection. One line per finding kind ISO-17's derivation produces and does not refuse:
a relation in the shared plane's schema that no model declared, and a reference into or out of one,
since its rows may belong to a tenant with no column saying so; a reference whose tenant column is
nullable or whose parent is partitioned, both of which ISO-17 leaves alone with its reason; a
constraint the host added `NOT VALID` and has not validated, which is the staged repair in progress;
a unique index that is not valid, which enforces nothing while reading like a key; a referential
action that clears a tenant column or cascades one, which are the two writes of it this design admits;
a declared relation that no longer exists and a declared tenant column a relation does not carry, both
of which are a rename nobody followed; and the inventory of unique keys a caller can collide with that
do not carry the tenant column, which is a list and not a verdict, because no catalog read can tell a
key that is fleet-wide on purpose from one that forgot, and because the privilege read it is filtered
through is a noise filter that a definer function or an updatable view walks past, which ISO-17's own
weak places say. One line of the report is therefore about the report: a host reading no inventory
lines has been told that no key was reached through a privilege the runtime role holds, and not that
none exists.
One more line is not a finding of the derivation and is the one an operator should read first: every
per-tenant relation whose surrogate primary key is sequential rather than unguessable, because that is
the fact that decides whether the oracle ISO-17's own honest-limit field describes is arithmetic or
guesswork. The `Record` over the kinds stays total, so a kind added to the derivation and not to the
report is a compile error.

*Altitude.* Replaces the assumption that a registered check is a running check, which is the
assumption `10-platform.md`'s finding is made of.

*Mechanism.* A last-run timestamp per registered check, and a report line for any that is unset.
**Extended 2026-09-15** by section 7's decision 4: the registry is the framework's `HealthChecks`, the
last-run fact is the report's `finishedAt` per row, and sol's own never-run flag is the second input,
because the framework's runner has no row for a check that never ran.

*Why this is weak, stated.* This makes an omission visible; it does not prevent one. A check that
registers and never runs is still possible, and this only means somebody can see it. That is the
honest strength and `00-foundation.md` says a weak mechanism is usable when it says so.

*Fail posture.* Reporting only.

*Mutant.* `_evidence/round-2026-12-04/kill-hlt04-mutants.mjs`, six mutants and a null arm with two
oracles. **None of them asserts that a registered check runs**, because nothing makes it and a
mutant whose oracle does not exist is a ticket; each one breaks a SILENCE instead, which is the
whole claim. The third is the state this invariant actually found and its oracle is the GATE rather
than the suite: dropping `IsolationAcknowledgementFlag` from the union makes the three extra table
rows a type error, and `tsx` transpiles without checking types, so the suite cannot see it. The
sixth is not HLT-04's at all and is here because this commit repaired it, the verdict chain that
printed `unconfigured` as a green `OK`.

*Guard.* `ACKNOWLEDGEMENT_LINE`, a `Record` total over `AnyAcknowledgementFlag`, so a flag added to
`MultitenancyConfig` or to its `isolation` block is a compile error until somebody writes what it
waives; `HEALTH_STATUS_LABEL` and `HEALTH_STATUS_TONE` for the verdict word; the witness
`tests/@guarantees/behavior/unit/never_ran_and_waivers.spec.ts`; and
`scripts/check-acknowledgement-derivation.mjs`, 13 self-test cases, which holds the ONE thing the
`Record` cannot see. **That gap is not hypothetical, it is the state the invariant was written
against**: rewriting either `Extract<keyof ...>` as a literal union of the names that exist today
typechecks cleanly, keeps every current row, and silently stops covering the next flag, which is
precisely the hand-written list the extension of 2026-09-17 exists to replace. The scan holds both
derivations, holds the union naming both levels, and binds the declared fields against the table in
both directions, since a row naming a field no interface declares explains a waiver no host can set.

*Additive or breaking.* Additive.

**WHAT LANDED ON 2026-12-05 AND WHERE IT DIVERGES FROM THE EXTENSIONS ABOVE.** Two of the
mechanisms are in, the last-run visibility and the acknowledgement lines over both config levels,
and the derived lines the three later passes accrete are NOT: those read the provisioning
connection, ISO-05's record, ISO-17's derivation and the session ledger, and each is its own
subject rather than this invariant's. **The 2026-09-15 extension naming the framework's
`HealthChecks` as the registry and its `finishedAt` as the last-run fact was NOT taken, and the
reason is measured rather than preferred**: adopting that runner loses both the per-check catch and
the per-check timeout bound `HealthService` carries, so the timestamp is sol's own `Map` and
section 7's decision 4 stays the user's. The waiver half found the state worth recording: seven
flags exist, `AcknowledgementFlag` reached four, and `types/isolation_config.ts` already said so
about itself, that the flag "is therefore NOT a member of `AcknowledgementFlag`, which reads
top-level keys" and that nothing "ties the name to the field the way `keyof` ties the four
top-level ones". Three of seven waivers were outside the mechanism meant to cover them because a
top-level field budget had decided where they live.

## 4. Fix order

HLT-01 first, and in its own commit with the spec deletion, because it is the smallest change with the
largest review risk and burying it in a larger commit is how it would go through unexamined.

HLT-02 before wave 10, because six satellites are about to register doctor checks and each one written
against the old signature is one more to migrate.

HLT-03 with HLT-01, since they share the derivation.

HLT-04 last.

## 5. Acceptance

- Red first: a spec asserting `/readyz` returns 200 with no checks registered. It passes today. It is
  then deleted, and its replacement asserts 503 and `unconfigured`.
- Every doctor check either exercises its subject or returns `not-applicable` or `could-not-check`.
  Asserted by a scan that no check body reads `getConfig()` and returns `pass` without a call in
  between, which is a weak scan and is stated as one.
- `health:check` exits non-zero with an empty check map.
- `plugin_doctor` reports on the firewall by exercising it, per `10-platform.md`'s PLT-03.
- The probe's HTTP mapping is total over the status array, and adding a status is a compile error.

## 6. The honesty bound

- **The `total === 0` branch and the spec that pins it are observed.** The `health:check` exit code
  claim is the inventory's and was not re-observed.
- **HLT-02's scan is weak** and section 5 says so. Distinguishing "exercised the subject" from "read a
  value" is not decidable by a source scan in general, and the scan catches the common shape.
- **The 16 import sites for `DoctorCheck` are observed** through `abi-demand.mjs`. The claim that
  changing its signature is therefore a real migration follows; the difficulty of each site was not
  assessed.
- Nothing here was verified by planting a mutant.

## 7. Open decisions owned by the user

1. **Does `unconfigured` mean 503 in every deployment?** A host that deliberately registers no checks
   and wants a liveness-only probe exists. Recommended: 503 by default with an explicit
   `acknowledgeNoReadinessChecks` config flag, per `00-foundation.md`'s discipline rule 7, so the
   weaker posture is chosen rather than defaulted into.
2. **Do the built-in checks become opt-out rather than opt-in?** They are opt-in today, which is why
   an empty map is reachable at all. Recommended: leave opt-in. Making them default means sol decides
   what an application's readiness means, and HLT-01 already removes the danger.
3. **Does the doctor grow a machine-readable output?** Recommended: yes, and it is the natural home
   for the counts HLT-04 and `09-isthmus.md`'s GRD-03 produce. Not in this wave.
4. **Does sol's health build on the framework's health module?** Asked by the audit of 2026-09-14
   (`AUDIT-2026-09-14.md`, finding 10). **Decided 2026-09-15**, by the orchestrator under the user's
   delegation and reversible, taking its recommendation to evaluate the framework's module and to keep
   the readiness `unconfigured` semantics either way, so it is recorded as a decision taken rather
   than an open one. **Observed** against `@adonisjs/health@3.1.0`, which `@adonisjs/core@7.3.4`, the
   version installed in the monorepo sol replaces at `e861abd`, re-exports at `@adonisjs/core/health`
   and lists in its own `dependencies`, and which `@adonisjs/core` 7.5.0, the step 0c probe's install,
   exports and lists the same way (`package.json:61` and `:134`), so every host on the
   required peer already has it: `HealthChecks` is a registry and runner with `register`, `append` and
   `run`; a check extends `BaseCheck`, names itself, may `cacheFor` a duration and returns a `Result`
   whose status is `'ok' | 'warning' | 'error'`; the report carries `isHealthy`, a status over the same
   three members, `finishedAt`, `debugInfo` and one row per check with `isCached`; and every run
   publishes on the tracing channel `adonisjs.health.check`. Two observed facts decide the shape.
   First, `run()` initialises `status` to `"ok"` and `isHealthy` to `true` and only lowers them per
   result (`build/index.js:122-135`), so a runner with no checks reports healthy: the framework's
   module carries this document's defect one in the same shape the old core does. Second, the report's
   status union is closed and has no `unconfigured` member, so HLT-01 cannot be expressed inside the
   framework's report type. It can be expressed over it, and that is the decision.

   The framework's module becomes the check registry and runner. Sol's `HealthService` registry,
   `addCheck`, `removeCheck`, `hasCheck` and their map are deleted in favour of it, with sol's
   registration seam calling `append` and never `register`, because with `register` "any existing
   health checks will be removed during the register method call" (the framework's own docblock) and a
   satellite that called it would silently wipe sol's checks. Sol keeps a readiness derivation over the
   framework's report: a closed `HEALTH_STATUSES` array with `unconfigured` for the empty registry and
   the framework's three members mapped through it, and it is this derived report, not the framework's,
   that HLT-01's `Record` for the HTTP mapping and HLT-03's exit code read, so the `unconfigured`
   semantics are kept exactly and the 503 stays. `toPublicHealthReport` stays sol's, over the derived
   report. HLT-02 stays sol's own vocabulary, because the doctor is not the health module:
   `could-not-check` and `not-applicable` have no framework member, and folding them into `warning`
   would be condition two again. HLT-04 reads the framework's `finishedAt` per row for checks that ran
   and keeps sol's own never-run flag, since a check that never ran has no row to read. Two things sol
   loses are named so wave 9 decides them against the golden rather than by omission: the per-check
   `critical` flag has no framework counterpart, so whether `degraded` becomes the framework's `warning`
   returned by the check or stays a registration-time property is that wave's call; and the check
   contract has no timeout, so a hanging check hangs `run()` and the probe needs its own bound. What sol
   gains is one registry fewer to own, `cacheFor`, and a tracing channel it did not write. Honesty:
   whether the framework ships an ace command behind `health:check` was not verified; the framework's
   `HealthCheckContract` in sol's published registration signature is a framework type in a golden,
   which `03-abi.md`'s ABI-03 allowlist admits for AdonisJS types and the wave must confirm for this
   one; and `02-boundary.md`'s decision 2 revisit clause fires by half, since the registry leaves for
   the framework and the probe stays, because the probe is what an operator reaches for when nothing
   else works.
