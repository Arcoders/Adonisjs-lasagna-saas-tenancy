# 09 The Isthmus: the one control registry, and the assumption it cannot express

The Isthmus is the best mechanism in this package and this document mostly extends it. It has one
structural assumption that breaks the moment a guard lives outside the kernel, and six of the twenty
three guards are about to.

## 1. What already ships

`isthmus/registry.ts` declares twenty three guards. **Observed:** counting `id:` entries, 23, which is
the number the extraction plan's counting spec is built on and it has not moved in three weeks.

Each row carries more than any comparable registry this author has seen in a library:

```ts
{
  id: 'guard.tenant_identifier',
  pillar: 'guard',
  bugClass: 'sql-identifier-injection',
  failMode: 'closed',
  phase: 'runtime',
  event: 'isthmus:guard:identifier:rejected',
  severity: 'high',
  dispatchPolicy: 'count-only',
  evidence: { kind: 'inherent-risk', ref: '...' },
  guardFile: 'src/isthmus/guarded_identifier.ts',
  reviewed: '2026-07-13',
  nextReview: '2027-01-13',
}
```

The parts worth naming, because a redesign that loses one of them is a regression:

- **`failMode` is per guard**, which is the project's F4 doctrine made mechanical: fail-open versus
  fail-closed is decided by domain, and there is no global default.
- **`dispatchPolicy: 'count-only'`** exists so a flood on one tenant's guard cannot consume the shared
  high-severity alert window and suppress another tenant's. That is a denial-of-service consideration
  inside an alerting policy, and it is unusual to find it written down.
- **`evidence` with a `ref`** records why the guard exists, in prose that names the attack.
- **`reviewed` and `nextReview`** put an expiry on the judgement. A control nobody has looked at since
  2026 says so.
- **`check-isthmus.mjs`** verifies that each `guardFile` contains an `emitIsthmusEvent(` call, so a
  guard that stops emitting fails CI. Since 2026-09-15 it owes a second rule, stated in
  `11-config-boot.md` section 1 for the config-bounds choke and given its acceptance line in that
  document's section 5: every `throw` in a module that emits an Isthmus event sits inside the function
  that emits, so the bare throw the ledger's `F65` anchors beside the choke is red. `20-execution.md`'s
  wave 2 carries it beside CFG-05.
- **`no_silent_<pkg>_guard_allowlist`** and `createGuardAudit` from `/sdk` are the satellite-side
  molds, already used twice, by `packages/ai` and `packages/crypto`.

Four guards on the tenant plane are seals rather than guards, and their ids say so:
`seal.connection_identity`, `seal.scope_required`, `seal.scope_owner_mismatch` and
`seal.tenant_context`. The registry also carries a `pillar` field which this document used to credit
with making that distinction. It does not. **Observed at `d0d3cab`, before `GRD-05` was written:**
the token occurred twice in this bundle, once in the sample row above and once in the sentence that
credited it, and no invariant, gate or generator read either. `GRD-05` is what turns the id prefix
into the one place a plane is written and derives the field from it.

### 1a. The seal and audit rows, copied rather than written

Section 2's fourth gap and `GRD-05`'s guard field both measured that no row on the `seal` or the
`audit` plane had ever been written out in this bundle, and the third rule of
`check-isthmus-pillar.mjs` was red on that absence from the commit that wrote it, `776cce3`. The five
rows below close it. They are COPIED from the registry of the monorepo sol replaces,
`packages/core/src/isthmus/registry.ts` lines 368 to 447 at commit `e861abd`, and not written: the
gate's own docblock says it cannot tell a real row from a plausible one, so the only honest way to
turn it green was to take the rows from the file that ships them, which is what was done on
2026-09-15. Three things differ from the source, each named here so a reader can diff this block
against those lines. The `evidence.ref` of `seal.connection_identity` (registry line 378) and of
`seal.tenant_context` (line 426) each carried an em dash, replaced here by a comma because the house
voice forbids the character. And the audit row's `event` is written as the name section 7's decision 5
chose on 2026-09-15, where the registry writes the grandfathered legacy name `scope:bypass` (line 438,
admitted by the `| 'scope:bypass'` arm of `IsthmusEventName` at line 39). `GRD-05`'s mechanism says
how the legacy name is carried: it is renamed outright, and the one-release dual emission this line
described until 2026-09-17 is withdrawn, because the legacy spelling had no dispatch site and so no
subscriber. The
legacy spelling appears in this document in prose only and never as an `event` key, because a row
carrying it sits outside the taxonomy the gate reads and would leave the audit plane unwritten. The
`I1` inside `seal.tenant_context`'s evidence is the old core's own invariant numbering, quoted as it
stands, and is not an id of this bundle.

```ts
  {
    id: 'seal.connection_identity',
    pillar: 'seal',
    bugClass: 'cross-tenant-connection',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:seal:connection:mismatch',
    severity: 'critical',
    evidence: {
      kind: 'inherent-risk',
      ref: 'a name collision or stale registration would serve a cached connection pinned to another tenant (schema-pg checks searchPath, database-pg checks the database), a silent cross-tenant leak',
    },
    guardFile: 'src/services/isolation/connection_identity_seal.ts',
    reviewed: '2026-07-12',
    nextReview: '2027-01-12',
  },
  {
    id: 'seal.scope_required',
    pillar: 'seal',
    bugClass: 'unscoped-query',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:seal:scope:missing',
    severity: 'high',
    evidence: {
      kind: 'invariant',
      ref: 'a scoped model queried outside tenancy.run() and unscoped() must not fall through to a global (cross-tenant) query',
    },
    guardFile: 'src/models/scoping.ts',
    reviewed: '2026-07-02',
    nextReview: '2027-01-02',
  },
  {
    id: 'seal.scope_owner_mismatch',
    pillar: 'seal',
    bugClass: 'cross-tenant-write',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:seal:scope:mismatch',
    severity: 'critical',
    evidence: {
      kind: 'invariant',
      ref: 'creating/updating/deleting a row owned by another tenant from the active context is a cross-tenant write; require unscoped() for a deliberate one',
    },
    guardFile: 'src/models/scoping.ts',
    reviewed: '2026-07-02',
    nextReview: '2027-01-02',
  },
  {
    id: 'seal.tenant_context',
    pillar: 'seal',
    bugClass: 'context-confusion',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:seal:tenant:mismatch',
    severity: 'critical',
    evidence: {
      kind: 'invariant',
      ref: 'I1: never route tenant A queries under tenant B context, when the tenancy scope and the request resolve different tenants, refuse to route',
    },
    guardFile: 'src/services/tenant_context_resolver.ts',
    reviewed: '2026-07-13',
    nextReview: '2027-01-13',
  },
  {
    id: 'audit.scope_bypass',
    pillar: 'audit',
    bugClass: 'cross-tenant-escape-hatch',
    failMode: 'open',
    phase: 'runtime',
    event: 'isthmus:audit:scope:bypass',
    severity: 'info',
    evidence: {
      kind: 'invariant',
      ref: 'every outermost unscoped() emits one attributed, rate-limited audit event so a cross-tenant escape is never invisible',
    },
    guardFile: 'src/models/scope_bypass_audit.ts',
    reviewed: '2026-07-02',
    nextReview: '2027-01-02',
  },
```

These are the registry's literal shape as it ships today, `pillar` key and hand-typed `event`
included. `GRD-05` replaces that shape with `defineIsthmusRow` in wave 10, and this copy records what
ships rather than what sol will write. Two facts about the rows that a reader of the block alone would
miss. First, `guardFile` is one path per row, "the module containing the throw site(s)" in the shape's
own words at registry line 65, and the old `scripts/check-isthmus.mjs` counts a refusal site as covered
only when its file is some row's `guardFile` and contains `emitIsthmusEvent(` (its line 110), so a
second file emitting the same id is neither forbidden nor counted. `08-scope.md`'s SCP-04 names the
adapter's client compare as a second emission site of `seal.tenant_context`; whether that becomes a
list-valued `guardFile`, a second row, or a field in the style of `GRD-04`'s `guardsSurfaceOf` is a
registry shape question for wave 10, where `GRD-01` rewrites the field anyway, and no row changes here
for it. Second, the audit row's `event` was never dispatched in the old core. **Observed** at
`e861abd`: `recordScopeBypass` (`models/scope_bypass_audit.ts:71-81`) writes an audit-log row whose
`action` is the constant `SCOPE_BYPASS_ACTION`, spelled `scope:bypass` at line 5 of that file, through
`AuditLogService.log` and never through `emitIsthmusEvent`, and the id `audit.scope_bypass` is passed
to the emitter by one chaos spec (`security_isthmus_emit_chaos.spec.ts:150`) and by no production
file. The name hosts read is therefore the `action` column of `tenant_audit_logs`, which core's own
integration spec queries by that string (`security_scope_bypass_audit.spec.ts:13`), and the contract
spec admits an event outside the taxonomy only when it equals that constant
(`isthmus_contract.spec.ts:85`), so today the two spellings are tied to each other by a spec. The
rename touches two surfaces: `GRD-05`'s mechanism decides the emission, and section 7's decision 6
decides the stored value.

**A sixth row on the audit plane is designed, not copied.** Added 2026-09-16 by the cross-tenant review
(`REVIEW-2026-09-16-cross-tenant.md`): `08-scope.md`'s SCP-05 writes rows for a platform session, and
they are registered as `audit.platform_session` with events `isthmus:audit:platform:<outcome>` over
`13-audit-worm.md`'s closed `PLATFORM_AUDIT_OUTCOMES`, `opened`, `refused`, `swept`, `tenant-entered`
and `closed`, whose payloads that document's WRM-07 extension writes. Its `failMode` is `'open'` for the
same reason as `audit.scope_bypass`, since an audit row must never break the read it records; the
precondition that is fail-closed is a different record, the session ledger's row, which SCP-05 writes
before any read and without which the engine admits none. The row is written by `defineIsthmusRow` in
wave 10 under `GRD-05` rather than typed here, because the block above is a copy of what ships and this
row has never shipped.

## 2. The gap

**One: `guardFile` is a path relative to `packages/core/`.** The registry's own comment says so, so
the registry structurally cannot express a guard living in another package. That was true when every
guard was in core. **Six of the 23 are about to leave**: the four redirect guards go with branding,
`guard.metric_value` with metrics, and `guard.webhook_url` with webhooks.

There is a seventh that looks like it should leave and does not. `guard.metrics_endpoint`'s
`guardFile` is `src/health/assert_metrics_guarded.ts`, which is the health tree, and health stays in
sol. So the metrics satellite leaves while the guard on its endpoint stays. That asymmetry is real
and it needs documenting rather than resolving, because the guard is about the endpoint's exposure
and the endpoint is sol's.

**Two: `audit.scope_bypass` sits in `models/scope_bypass_audit.ts`,** whose `catch {}` is the subject
of `13-audit-worm.md`'s WRM-04. The guard and the defect are the same file.

**Three: a guard's registration and its mutant are not connected.** `check-isthmus.mjs` verifies the
guard emits. Nothing verifies anyone has watched it fail. `00-foundation.md`'s discipline rule 8 makes
that the fifth step of adding a guard, and this document is where the rule becomes a mechanism.

**Four: one row spells its plane three times and nothing compares the spellings.** The id prefix, the
`pillar` field and the second segment of the `event` string all name the plane, and an edit that
changes one of them leaves the other two behind. **Observed** across the design tree: every concrete
event string is on the guard plane, and no `isthmus:seal` or `isthmus:audit` event is written on any
row anywhere, while seven ids on those two planes are named in prose. So the distinction section 1 credits `pillar`
with making has never been written down even once, which is why nothing has yet had the chance to
disagree. `GRD-05` owns this. **Corrected 2026-09-15, in the audit's step 0b:** the observation above describes the tree at
`776cce3`, where it was made, and not the tree today, because section 1a now writes the four seal rows
and the audit row out, copied from the registry at `e861abd`; the coverage rule that read the absence
as red is green, and what closed it, and under which decision, is recorded in `GRD-05`'s guard field
and in section 7's decision 5.

**Five: nothing says what a guard's silence means.** Every row carries an `event` and a
`dispatchPolicy` and the bundle is silent on the case where the event never fires. A guard that has
rejected nothing because nothing attacked it and a guard that has rejected nothing because no path
reaches it are the same observation, and `design/core-readiness/HANDOFF.md`:65 measured that exact
failure hitting three security controls in core at once. `GRD-06` owns this.

**And one thing this document has never said, which is not a gap so much as a silence.** Nothing here
or anywhere in the bundle says what EVALUATES a guard at request time. Section 1 describes a registry
row, a counting spec, a mutant corpus and a text scan for an emission, and never an evaluator, an
order of evaluation or a choke. **Read, not measured:** the registry's shape implies the answer,
because each row names a `guardFile` and `check-isthmus.mjs` verifies the emission lives inside that
file, which describes twenty three independent guards firing at their own call sites rather than one
evaluator walking rows. That reading is worth writing down, because a reader who assumes the other
answer will price a cost this design does not have.

## 3. The invariants

**GRD-01. A guard row names its package, and the count is checked across all of them.**

*Statement.* `guardFile` becomes `{ package: string; path: string }`. The registry becomes a
federation: sol declares its own and reads each satellite's, and the total is asserted.

*Altitude.* Replaces the assumption that the kernel owns every guard, which is the assumption that
breaks in wave 10.

*Mechanism.* The federated registry plus the counting spec the extraction plan specified: 23 before,
23 after, distributed. A guard that disappears from both registries is a silent security regression,
and the count is the only thing that catches it.

*Why the pattern becomes inexpressible.* A guard cannot move without appearing in the destination's
registry, because the total is asserted and the source's row is gone.

*Fail posture.* CI failure.

*Mutant.* Delete a guard row from a satellite's registry without adding it anywhere: the count drops
and the spec goes red. Null mutant: move a row between registries, count unchanged, green.

*Additive or breaking.* Breaking for the `guardFile` shape, which is internal to the registry and its
checker.

**GRD-02. Every guard has a mutant in the corpus, and the corpus is derived from the registry.**

*Statement.* For each registry row there is a mutant that makes that guard's spec go red. The corpus
is enumerated from the registry, so a guard with no mutant fails.

*Altitude.* Replaces the four-step guard ritual with the five-step one, mechanically rather than by
discipline.

*Mechanism.* `check-guard-mutants.mjs` reads `ISTHMUS_REGISTRY` across all packages and asserts each
`id` appears in the mutant corpus manifest. Derived from the registry, never listed, per
`01-diagnosis.md`'s condition four.

*Why the pattern becomes inexpressible.* Adding a guard without a mutant fails CI, so "a guard nobody
has watched fail" has no way to enter the registry.

*Fail posture.* CI failure.

*Mutant.* Add a registry row with no corresponding mutant.

*Additive or breaking.* Additive as a gate, and it will fail on day one for the 23 existing guards.
`19-verification.md` owns closing that, and the first red run is the work item.

**GRD-03. A guard whose review date has passed is reported, not ignored.**

*Statement.* `nextReview` becomes actionable. `npm run check` warns on a passed date; the doctor
reports the count.

*Altitude.* Replaces a field that is currently documentation.

*Mechanism.* A date comparison in the checker. Warning rather than failure, because a passed review
date is not a defect and failing CI on the calendar would train people to bump the date.

*Why this is honest about being weak.* A warning is a weak mechanism and it is the right strength
here. Making it a failure produces date-bumping, which is worse than the current state because it
would look like review.

*Fail posture.* Warning only.

*Mutant.* Set a `nextReview` in the past and assert the warning appears.

*Additive or breaking.* Additive.

**GRD-04. The metrics endpoint guard's asymmetry is declared.**

*Statement.* `guard.metrics_endpoint` stays in sol while metrics leaves, and its row says so in a
field rather than in a comment.

*Altitude.* Replaces an asymmetry that would otherwise read as an oversight the next time somebody
audits the split.

*Mechanism.* A `guardsSurfaceOf` field naming the package whose surface the guard protects, when that
differs from the package holding the guard.

*Why it becomes inexpressible.* A guard cannot sit in a package unrelated to what it guards without
saying which package it guards.

*Fail posture.* CI failure when the named package does not exist.

*Additive or breaking.* Additive.

**GRD-05. A row names its plane once, in its id, and both `pillar` and `event` are derived from it.**

*Statement.* `PILLARS` is the closed array `['guard', 'seal', 'audit']` and a row's `id` is typed
`` `${Pillar}.${string}` ``, so the prefix is the one place a plane is ever written. `pillar` stops
being a key anybody fills in and becomes `pillarOf(id)`, whose return type is inferred from the id's
own literal type. `event` stops being written too: the row declares a `class` segment and an
`outcome`, and `defineIsthmusRow`, the one exported way to make a row, assembles
`` `isthmus:${pillar}:${class}:${outcome}` ``. Every reader still sees `row.pillar` and `row.event`
at the same spelling, the same type and the same value, so no field leaves the registry and section
1's rule about a redesign losing one is kept.

*Altitude.* Replaces the reviewer who is expected to notice, in a diff that changes one line of a
twelve-field literal, that three spellings of one fact have stopped agreeing. Per call site it
replaces nothing, because nothing reads `pillar`, and that is the more useful reading of what is
wrong with it. **Observed at `d0d3cab`, before this block was written:** the token occurred exactly
twice in this bundle, once in the sample row above and once in the sentence beginning `The registry
also carries a `pillar` field`, which credited it with distinguishing the four seals. No invariant
read it, nothing derived from it, and no gate failed when it was wrong, which is the test `ANC-05`
applied when it refused a hand-set severity. The answer here is not the one the severity got, for two
reasons that are different in strength. The weaker one is that the value is the second segment of the
event taxonomy documented at `design/conto-rebuild-handoff/context-packs/adonis.md`:325 and
`design/data-protection-satellites/00-foundation.md`:405. The stronger one, and the one that settles
it, is that `pillar` is a member of the payload every host already receives:
`design/conto-rebuild-handoff/context-packs/adonis.md`:958-960 records the contract at
`packages/core/src/types/isthmus.ts:42-53` as `id`, `pillar`, `bugClass`, `severity` and `event`, all
dispatched on `IsthmusGuardTripped`. So a seal written with a guard plane arrives under
`isthmus:guard:` and carries a wrong `pillar` to every subscriber, in both directions. A published
field is derived rather than deleted, and deleting it would lose a registry field, which section 1
calls a regression.

*Mechanism.* A boot-time derivation, `00-foundation.md`'s catalogue entry for an inconsistent pair
that is unconfigurable because the second value is computed from the first, carried by one choke,
`defineIsthmusRow`, and closed at the top by the template-literal id type, so a prefix outside
`PILLARS` does not typecheck. `check-isthmus-pillar.mjs` is the scan half, because a derivation with
a second construction site is a derivation nobody has to use, and because the scan has subjects in
this repository today while the type does not. **Extended by the audit of 2026-09-14**
(`AUDIT-2026-09-14.md`, finding 6), decided 2026-09-15 in section 7's decision 5: a name that shipped
outside the taxonomy is carried rather than grandfathered. The row type has no legacy arm, so
`IsthmusEventName` loses the `| 'scope:bypass'` member the old registry declares at its line 39, and
`audit.scope_bypass` declares class `scope` and outcome `bypass` like every other row, deriving
`isthmus:audit:scope:bypass`. Until 2026-09-17 the legacy spelling lived in one place, a dated alias
entry keyed by the derived name, `{ legacy: 'scope:bypass', removedNoEarlierThan: IsoDate }`, where
`IsoDate` is the template-literal type the old registry already declares at its line 31, so an alias
with no date, or with one outside that type's three-number shape, did not compile, which was stronger
than ABI-05's CI failure on a tag. **Withdrawn 2026-09-17** (`HARDENING-2026-09-17-review-debt.md`), and what is
withdrawn is the alias table and the dual dispatch, not the rename. The mechanism used to read: the
emitter dispatches the payload under the derived name and, while an alias exists, once more under the
legacy name, so a subscriber on either spelling receives the trip for one release. Its only stated
reason was that a host subscribes to a string at runtime and no compiler reads it, and the same block
refutes that reason eleven lines below in its own weak field: **observed** at `e861abd`, no production
file passes `audit.scope_bypass` to `emitIsthmusEvent`, so the legacy name was never dispatched on
`IsthmusGuardTripped` and can have no subscriber. The hardening pass re-ran the measurement, and over
`C:\multitenancy-package\packages` the name appears twice, in `packages/core/src/isthmus/registry.ts`
and in one chaos spec, with no production dispatch site anywhere. So the dual emission is worse than
inert: before the rename the legacy spelling was never emitted, so an alias would make sol emit
`scope:bypass` for one release as a **new** emission rather than preserve an old one, at the cost of a
typed alias table with a compile-forced `IsoDate`, a `pins:` spec certifying the dual dispatch and a
wave-8 work item. That is a mechanism whose consumer does not exist, in a document whose own GRD-02
says a guard nobody has watched fail is not a guard. The rename stands on its own reason, which never
depended on a subscriber: the derivation is total over a closed taxonomy and a name outside it has no
spelling. The option kept visible is a host that greps its own logs for the literal string, which is
not a subscriber and would be a weak reason written as one. The same name has a second and durable
surface that is not an emission, the `action` column of the audit row the old core writes, and section
7's decision 6 takes that one, and that decision refuses the same shape for that surface in its own
words, read from its own text rather than observed, since a
dual write there is two rows.

*Why the pattern becomes inexpressible.* A row whose plane contradicts its id has no spelling left.
There is no `pillar` key to fill in and no event string to type, and the derivation runs before
anything is exported. A fourth plane cannot be introduced without a member in `PILLARS`, and adding
one is a compile error at every total function over it.

*Why this is honest about being weak, in two places.* The derivation forces the three spellings to
agree and cannot make the id right: a seal named `guard.something` derives a consistent and wrong
plane everywhere, which is the same limit `ANC-05` records for its own forcing partition, a rule
about a kind rather than a measurement of an instance. And the `class` segment stays declared rather
than derived, because **observed** in this tree, the one concrete row pairs
`guard.tenant_identifier` with `isthmus:guard:identifier:rejected`, whose class is not the id's
suffix, so deriving the class as well would rewrite event names hosts already subscribe to. A wrong
class segment therefore stays representable and this invariant says nothing about it. **Corrected by
the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 6): the two places above did not anticipate
a third. A real row sat outside the taxonomy altogether, `audit.scope_bypass`, whose `event` at
registry line 438 was the legacy name `scope:bypass`, admitted by a `| 'scope:bypass'` arm on the
event type and by a clause of the contract spec (`tests/@architecture/contracts/isthmus_contract.spec.ts:85`)
that exempts exactly that constant, so the derivation this block describes would have renamed a
shipped name on the day it landed, and the block did not say so. Copying the real rows into section 1a
is what surfaced it, which is the reason decision 5 gave for copying them. The audit's own framing, a
published event hosts already subscribe to, is wider than the tree: **observed** at `e861abd`, no
production file passes `audit.scope_bypass` to `emitIsthmusEvent`, so the name was never dispatched on
`IsthmusGuardTripped`; it is read from the `action` column of `tenant_audit_logs`, where core's own
spec queries it. The rename is therefore decided on both surfaces, the emission in the mechanism above
and the stored value in section 7's decision 6, and the residual weakness is the one every rename of a
stored string has: rows already written keep the old spelling, and no derivation reaches them.

*Fail posture.* Compile failure at the row for a prefix outside `PILLARS`, CI failure for the scan,
and never a runtime failure, because the derivation is total over a closed union and carries no
failing branch, which is the difference between deriving a value and validating one.

*Mutant.* **Observed, planted and watched**, eighteen cases against patched inputs rather than
against the filesystem: a `pillar` contradicting its id goes red, an event plane contradicting its id
goes red, both at once goes red twice, a plane outside the vocabulary goes red on two rules, a plane
sol names with no row anywhere goes red, prose mentioning a plane does not satisfy its coverage, a
row written on one line is seen, a nested object between the keys does not end the row early, and a
mistyped plane prefix is reported rather than dropped. Six null mutants stay green: a different
outcome segment, a different class segment, a template segment that is a shape rather than a plane, a
filename shaped like an id, an unrelated dotted token, and reordering the fields of a row. `VRF-02`
mandates a scratch tree because its subject is a test-only branch in shipped source, and a pure
`validate()` over a Map has none, so a fixture satisfies it rather than evading it. The registry
mutants, writing `pillar: 'seal'` on a `guard.` row and hand-typing an `event`, are excess-property
compile errors, and they are readings until wave 10, named here so that wave knows what to plant.

*Guard.* `check-isthmus-pillar.mjs`, with `--self-test`, eighteen cases. **Observed** on this tree:
one row read, three planes named and one plane written, and the run is RED on its third rule, because
no `isthmus:seal` or `isthmus:audit` event is written on any row anywhere while seven ids on those
two planes are named in prose, the four seals at `06-isolation.md`:31-32 and `08-scope.md`:20-21,
`audit.scope_bypass` in this document, `audit.sink_unavailable` at `02-boundary.md` and
`audit.sink_write_failed` at `13-audit-worm.md`. The distinction section 1 credits `pillar` with
making has never once been written down. That red is the work item, on the same footing as `GRD-02`'s
first run, and it is not silenced. **Corrected 2026-09-15, in the audit's step 0b:** that red closed on this date, on its third
rule, by the commit applying section 7's decision 5, which copied the four seal rows and the audit row
from the registry at `e861abd` into section 1a with the audit row's event under the decided name.
**Observed** on the patched tree before that commit: six rows read, three planes named, three planes
written, zero violations; and the same run with the audit row's event spelled as the legacy name
leaves that row's event unread by the gate, whose event key wants the `isthmus:` prefix, and rule 3
stays red on the audit plane, which is the mutant showing that the decision and not the paste is what
closed it. The sentence before this correction stays, because its numbers were true when written and
are what the closing run is measured against. The gate deliberately does NOT scan a source tree: an earlier
draft did, and its rules were unreachable because the walker collected only markdown, so two of its
watched cases watched a state production could not enter. Making them reachable would have been
worse, since the rule forbidding a written `pillar` fires on the `readonly pillar: 'guard'` narrowing
three satellite bundles are told to write, and the rule forbidding a written `event` fires on
`defineIsthmusRow`'s own assembly site. The row shape belongs to the compiler in the wave that lands
the row type.

*Anchors.*
- `scan` `design/sol-build/check-isthmus-pillar.mjs` must contain `names a pillar its id does not`
- `scan` `design/sol-build/check-isthmus-pillar.mjs` must contain `is not a member of PILLARS`
- `scan` `design/sol-build/check-isthmus-pillar.mjs` must contain `and no row anywhere writes its triple`

*Additive or breaking.* Breaking for the row literal and for everything that constructs one, and
additive for every reader, because `row.pillar` and `row.event` keep their spelling, their type and
their values. It wants `GRD-01`'s wave, since both rewrite every row and landing them separately
rewrites all of them twice.

**GRD-06. A guard row declares what its silence means, and only the meaning that reassures costs a
witness.**

*Statement.* Every row gains a required `silence` field over a closed object union with three
members. `{ meaning: 'expected_traffic' }` is a guard whose state ordinary operation enters, so a
quiet week is itself the alarm. `{ meaning: 'carries_nothing'; destroyedBy: keyof GuardRow; why:
string }` is a guard whose events never reach the channel a reader watches, and the blame has an
address on the row itself rather than a free string. `{ meaning: 'expected_quiet'; witness: { spec:
string; entersThrough: EntryPointId } }` is a guard that should never fire in a healthy system, where
`EntryPointId` is a union the wave that lands this block must BUILD from the `exports` map, which
`03-abi.md`'s ABI-01 already makes the surface gate's subject. No such type exists today, and typing
the field `string` instead is the free string this member refuses, so building the union is the work
rather than an option. And where the
named spec drives the guarded state through that entry point with the source unpatched. The third
member is the only one that reassures anybody and it is the only one that costs evidence.

*Altitude.* Replaces the reading of a zero. A guard that has emitted nothing since boot and a guard
whose state no path can enter produce the same observation today, and the bundle has no line for the
difference: every row carries an `event` and a `dispatchPolicy`, and nothing anywhere says what it
means when the event never arrives. `00-foundation.md`:127 carries the neighbouring rule, that a
guard nobody has watched fail is not a guard; the reachability half is stated at
`23-invariant-anchors.md`:240-243 and the MEASUREMENT behind it sits at
`design/core-readiness/HANDOFF.md`:65, where `pluginScope.run(...)` has zero call sites in any `src/`
and the three production controls that read that scope therefore never arm.

*Mechanism.* One field required at construction over an object union, so a row with no `silence` does
not compile and `{ meaning: 'expected_quiet' }` has no witness-free form to write. The shape is
borrowed rather than invented: `12-conformance-and-guards.md`'s K6 in the AI bundle already makes a
metric family's `absence` required at construction for the same reason, and `00-foundation.md`
section 2 says that where copies of a thing exist the answer is one implementation. The witness is
constrained rather than free because `entersThrough` is a member of a closed set the ABI already
publishes and `destroyedBy` is `keyof GuardRow`, so in both places the author is denied a string and
handed a vocabulary the row owns.

*Why the pattern becomes inexpressible.* A guard cannot enter the registry claiming its quiet is good
news without naming a spec and the published entry point through which the guarded state is reached
with the source unpatched. The state this block is named after, a control that is quiet, believed
healthy and in fact unreachable, has no spelling: the two members an author can write without
producing evidence are the one that makes silence an alarm and the one that says the silence never
reached a reader, and neither reassures anybody.

*Why this is honest about being weak, in two places.* The witness rests on a spec, and `ANC-05` puts
`spec` in the observing partition on the argument that a spec is evidence a construct worked once.
This therefore forces the DECLARATION of reachability and never reachability itself: a spec that
imports the published entry point and then stubs what sits behind it satisfies the field. Core's
three controls would have been caught at the moment somebody had to write down which entry point
reaches them, and that is a review event rather than a mechanism. Second, measured against `GRD-02`
the addition is one required payload on an artefact `GRD-02` already requires to exist, and where a
guard's mutant already drives through a published entry point the witness is a second spec written
for this field alone. How many of the 23 rows sit in that position is unmeasured, because the corpus
does not exist yet.

*Fail posture.* Compile failure for the shape of a row. Reporting rather than failure for the census
of rows that blame one field, deliberately, on `GRD-03`'s argument that a number met by editing a
sentence trains people to edit sentences.

*Mutant.* Delete `silence` from one row: compile failure at the registry. Rewrite a row to
`{ meaning: 'expected_quiet' }` with the witness removed: compile failure, because that member has no
witness-free form. Point `entersThrough` at a subpath absent from the published set: compile failure.
Add a `reachable: true` key beside `silence`: red, because a second opinion about silence has nowhere
to live. Null mutant: move a row from `expected_quiet` to `carries_nothing` with a field named and a
reason written, green, which is the exit this block deliberately leaves open rather than a gap in the
corpus. Every one of these is a patch to source in a scratch tree, per `VRF-02`, and **none has been
planted**, because the registry they patch does not exist in this repository yet.

*Guard.* The compiler, which is the whole of the mechanism and cannot run here because there is no
source tree, plus `check-guard-silence.mjs` for the census and for the rule that no second
silence-shaped key grows back. Both land in the wave that writes the row type, and this block
declares no `*Anchors.*` field until then, per `ANC-07`, whose altitude is that an anchor is written
by the person planning the wave rather than guessed 114 times in one pass.

*Additive or breaking.* Breaking. Every row gains a required field, and under `GRD-01` a satellite
authors its own rows through `/sdk`, so the shape breaks their registries too. The additive form was
considered first, as `00-foundation.md` requires, and it is an optional `silence` with a default,
which is an absence folded into a value and therefore the `R6` shape this bundle is named after,
committed inside the invariant written to remove it.

## 4. Fix order

GRD-01 before wave 10, absolutely. Six guards move in that wave and the federated registry has to exist
first or they land in a registry that cannot hold them.

GRD-02 early, because its first run is red for 23 guards and that backlog is `19-verification.md`'s
input. Landing it late means discovering the size of the corpus late.

GRD-03 and GRD-04 any time.

GRD-05 wants GRD-01's wave and not a later one. Both rewrite every row, and landing them separately
rewrites all of them twice while leaving a window in which a satellite registry has been federated
but not yet closed over its plane vocabulary. Its scan half is the exception and lands now, because
it has subjects in this repository today and its third rule is already red. **Corrected 2026-09-15, in the audit's step 0b:**
the third rule went green on this date, and section 1a and `GRD-05`'s guard field say how. The rename
of the audit row's event lands in wave 8 rather than with the row type
in wave 10, because `13-audit-worm.md`'s WRM-04 rewrites `recordScopeBypass` in wave 8 and the name it
writes should be written once; until wave 10 the event stays a literal in the row, spelled as the
derived name, and wave 10 turns the literal into the derivation without changing its value.

GRD-06 lands with GRD-01 for the same reason and for one more: it is the third change to the row
type, and a satellite that has to absorb three breaking registry shapes in three waves will absorb
the first and pin sol for the other two.

## 5. Acceptance

- `check-isthmus.mjs` passes with guards in seven packages.
- The counting spec reports 23, distributed, before and after wave 10.
- `check-guard-mutants.mjs --self-test` green; the real run red on day one with 23 named guards;
  green when the corpus is complete.
- A guard deleted from a satellite registry fails the count. Verified by deleting one.
- `guard.metrics_endpoint` declares `guardsSurfaceOf: 'metrics'` and the checker resolves it.
- `check-isthmus-pillar.mjs --self-test` green on eighteen cases, six of them null mutants. **Met.**
- `check-isthmus-pillar.mjs` red on its coverage rule until a seal row and an audit row are written
  out with their triples, then green. The first red run is the work item and it is not silenced. **Met
  2026-09-15**, under section 7's decision 5 rather than by a paste: the closing run read six rows,
  three planes named and three written, with zero violations, and the mutant that spells the audit
  row's event as the legacy name stays red on the audit plane.
- The emitter dispatches `audit.scope_bypass` under `isthmus:audit:scope:bypass` and under no other
  name. **Corrected 2026-09-17** (`HARDENING-2026-09-17-review-debt.md`): this bullet used to require a
  second dispatch under the legacy name for one release, with a typed removal date and a `pins:` spec
  certifying it, and all three are withdrawn with the alias table, because the legacy name had no
  dispatch site and therefore no subscriber to carry. Verified by the compiler in wave 8, not before.
- Writing `pillar: 'seal'` on a row whose id begins `guard.` does not compile, and neither does a
  hand-typed `event`. Verified by the compiler in the wave that lands the row type, not before.
- A row with no `silence` does not compile, and `{ meaning: 'expected_quiet' }` with no witness has
  no form to write.

## 6. The honesty bound

- **The 23 is observed.** The six-guards-leaving classification is mine, applied to the boundary in
  `02-boundary.md`, and the extraction plan reached the same six independently, which is the only
  corroboration available.
- **`check-isthmus.mjs` was run once by the core inventory** and not by this pass. Its behaviour is
  read from source here.
- **GRD-02's cost is not estimated.** Twenty three mutants is the floor, and `19-verification.md` says
  what a mutant costs. If it turns out that some guards cannot be mutated without a real database,
  the corpus splits by tier and that is a complication this document does not price.
- Nothing in GRD-01 through GRD-04 was verified by planting a mutant, which is a sentence with an
  unusual amount of weight in a document about mutants. GRD-05 is the first block here that breaks
  that run: its guard was written, its eighteen cases were planted against patched inputs and watched,
  and four of them failed on the first attempt because the expectation was wrong rather than the gate.
  The fixture was repaired to isolate one rule per case rather than the gate being weakened, and that
  sequence is the only reason the eighteen mean anything.
- **GRD-06 has planted nothing**, and the reason is structural rather than an omission. Its mechanism
  is a type on a registry that does not exist in this repository, so its mutants are all compile
  failures that no compiler here can produce. It is in the same position as every other block in this
  bundle, and it is called out because GRD-05 sitting beside it might otherwise suggest both were
  measured.
- **GRD-05's altitude argument rests on a reading.** That a host ever subscribes on the plane segment
  rather than switching on the whole id is read from two satellite documents and was not measured
  against any subscriber, because none exists here. If nothing anywhere reads the segment, the honest
  outcome is deleting the field and the sentence beginning `The registry also carries a `pillar`
  field` rather than deriving them, and section 7
  carries that question rather than this block answering it.
- **The scan's row recognition is a heuristic on a language with no grammar.** A row spelled a fourth
  way is invisible to `check-isthmus-pillar.mjs` rather than red, which is the false-green family this
  bundle exists to kill, named here rather than found in a review two years out.
- **The coverage rule can be satisfied dishonestly.** The cheapest way to turn it green is to write a
  plausible seal row into a document, and nothing in the gate can check such a row against the
  registry in the monorepo sol replaces. The commit that closes it has to read the real registry, and
  no instrument here forces that. **The commit of 2026-09-15 that closed it did read the real
  registry**, at commit `e861abd` of the monorepo sol replaces, `packages/core/src/isthmus/registry.ts`
  lines 368 to 447, and section 1a names the two characters and the one event string that differ from
  the source. A reader who wants that claim checked diffs section 1a against those lines, because
  nothing here does it for them, and the gate would have gone equally green on five invented rows.
- **GRD-06 leaves an author an exit and does not pretend otherwise.** Only `expected_quiet` costs a
  witness, so an author who does not want to produce one writes `expected_traffic` instead and
  nothing stops them. That is deliberate, because a rule demanding a witness from every row would
  produce a fabricated witness for the rows that cannot honestly carry one, which reads as evidence
  and is worse than no rule. What the field buys is that the claim which reassures a reader is the
  one that has to be paid for, not that every claim is true.
- **GRD-05's near-miss rule catches a typo and not an invention.** A prefix one edit from a plane is
  reported, so `seals.` cannot silently erase a plane from the coverage rule. A prefix that is simply
  a different word is indistinguishable from ordinary prose and is not reported, because a backticked
  `<word>.<word>` token is how this bundle writes filenames and column names.

## 7. Open decisions owned by the user

1. **Does a satellite's guard registry get its own contract version?** Recommended: yes, reusing
   `assertContractCompat`, so an old satellite's registry shape is a warning rather than a crash when
   sol's federation reads it.
2. **Is the 23 a floor or a target?** Recommended: a floor that only rises, checked, with the same
   ratchet rule as the coverage aggregate. New guards are how the platform learns.
3. **Should `dispatchPolicy` be derivable from `severity`?** It is hand-set today, and the reasoning
   in the `guard.tenant_identifier` row is specific enough that a derivation would lose it.
   Recommended: keep it hand-set, and require the row's comment to explain a `count-only`, which is
   the only value with a non-obvious consequence.

Decisions 2 and 3 were both answered by implication in a proposal this bundle rejected, which argued
for host-facing activation profiles that deactivate guards by category and for rate limits keyed on
severity. A ratchet that only rises cannot coexist with a profile that switches rows off, and a
severity bucket has no tenant in its key, so it cannot carry the property `count-only` exists for,
that a flood on one tenant's guard must not consume the shared alert window and suppress another
tenant's. Recommended: keep both answers as they stand, and note that each has now been argued
against once and held.

4. **Does anything read the plane SEGMENT of an event name, as opposed to the field itself?**
   `GRD-05` derives `pillar` rather than deleting it, and the field's readership is settled:
   `design/conto-rebuild-handoff/context-packs/adonis.md`:958-960 records `pillar` as a member of the
   payload dispatched to every host on `IsthmusGuardTripped`, so deleting it would remove part of a
   published contract and is not on the table. What is genuinely unmeasured is narrower, whether any
   host subscribes on the `isthmus:seal:` segment rather than switching on the whole id, and the same
   passage cuts both ways by saying those fields are plain strings so a host can subscribe once
   without knowing every guard. Recommended: derive it either way. The derivation costs one function
   and is correct whichever answer wave 10 finds, and the only thing riding on the answer is whether
   the taxonomy is worth keeping stable, not whether the field survives.

5. **Which comes first when the coverage rule is red, the rows or the registry?** The third rule of
   `check-isthmus-pillar.mjs` is red today because no seal or audit row has ever been written out.
   That can be closed by writing the rows into this bundle from the real registry, or by waiting for
   wave 10 to federate the registry and deriving them. Recommended: write them now, from the registry
   in the monorepo, because a red gate that stays red for ten waves is a gate people learn to ignore,
   and because the act of writing them is the only thing that tests whether the plane distinction was
   ever real.

   **Decided 2026-09-15, and the recommendation was not enough on its own.** The audit of 2026-09-14
   (`AUDIT-2026-09-14.md`, finding 6) found that copying the rows as recommended would have written the
   audit row's legacy event `scope:bypass` into the bundle, outside the taxonomy `GRD-05` derives, so
   the rows could not be copied honestly until the event's name was decided. Of the three options the
   audit lists, the first is taken: the name is renamed to `isthmus:audit:scope:bypass`. **Corrected
   2026-09-17** (`HARDENING-2026-09-17-review-debt.md`): the rename was taken with a dated deprecation
   and a one-release dual emission, `04-crosswalk.md`'s XWK-02 applied to an event name, and the dual
   emission half is withdrawn. Its whole reason was a subscriber on the legacy spelling, and this
   document's own GRD-05 observed that no production file ever dispatched that spelling. The rename
   itself is unaffected, because its reason is the derivation over a closed taxonomy and not a
   migration for anybody.
   The second, a legacy exception carried in the row, is the hand-named list this bundle refuses; the
   third, a taxonomy that binds two planes and not the third, leaves the plane the gate exists to check
   outside it. The rows were then copied into section 1a under that decision, the gate went green on
   the same date, and `GRD-05`'s mechanism and guard fields carry the shape and the observed run.

6. **What does the audit row's stored `action` become?** The decision above renames an emission.
   **Observed** at `e861abd`, the same string is also the `action` written to `tenant_audit_logs` by
   `recordScopeBypass` (`models/scope_bypass_audit.ts:5` and `:50`), which is where hosts actually read
   it, and the contract spec admits an event outside the taxonomy only when it equals that constant
   (`isthmus_contract.spec.ts:85`), so today the two spellings are one value by way of the constant.
   XWK-02's shape does not transfer to a stored value: a dual emission there is a double write, the
   table is append-only at the database level (`13-audit-worm.md` section 1), and the row's own
   evidence promises exactly one attributed row per outermost bypass, which core's own integration spec
   asserts by count (`security_scope_bypass_audit.spec.ts:30`). **Taken 2026-09-15** by the orchestrator
   on the planner's recommendation, under the user's delegation of this pass's decisions, and
   reversible: the `action` is `row.event`, derived and never a second constant, so the two spellings
   stay one value after the rename as they are before it; rows written before the rename keep
   `scope:bypass` under the table's immutability and are never rewritten; and a dated reader
   instruction covers the transition, so a reader of the table matches both names until the alias's
   removal date, and the changelog entry that dates the alias says so. Two alternatives stay visible.
   Keeping `scope:bypass` as the stored value forever while the event moves is the inconsistent pair
   `GRD-05` exists to remove. Rewriting the old rows to the new name is refused by the table itself,
   whose triggers reject an `UPDATE`. `13-audit-worm.md`'s WRM-04 owns the writer this lands in, and
   the one sentence naming the value `recordScopeBypass` writes belongs there rather than here.
