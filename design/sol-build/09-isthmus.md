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
  guard that stops emitting fails CI.
- **`no_silent_<pkg>_guard_allowlist`** and `createGuardAudit` from `/sdk` are the satellite-side
  molds, already used twice, by `packages/ai` and `packages/crypto`.

Four guards on the tenant plane are seals rather than guards (`seal.connection_identity`,
`seal.scope_required`, `seal.scope_owner_mismatch`, `seal.tenant_context`), and the `pillar` field
distinguishes them.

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

## 4. Fix order

GRD-01 before wave 10, absolutely. Six guards move in that wave and the federated registry has to exist
first or they land in a registry that cannot hold them.

GRD-02 early, because its first run is red for 23 guards and that backlog is `19-verification.md`'s
input. Landing it late means discovering the size of the corpus late.

GRD-03 and GRD-04 any time.

## 5. Acceptance

- `check-isthmus.mjs` passes with guards in seven packages.
- The counting spec reports 23, distributed, before and after wave 10.
- `check-guard-mutants.mjs --self-test` green; the real run red on day one with 23 named guards;
  green when the corpus is complete.
- A guard deleted from a satellite registry fails the count. Verified by deleting one.
- `guard.metrics_endpoint` declares `guardsSurfaceOf: 'metrics'` and the checker resolves it.

## 6. The honesty bound

- **The 23 is observed.** The six-guards-leaving classification is mine, applied to the boundary in
  `02-boundary.md`, and the extraction plan reached the same six independently, which is the only
  corroboration available.
- **`check-isthmus.mjs` was run once by the core inventory** and not by this pass. Its behaviour is
  read from source here.
- **GRD-02's cost is not estimated.** Twenty three mutants is the floor, and `19-verification.md` says
  what a mutant costs. If it turns out that some guards cannot be mutated without a real database,
  the corpus splits by tier and that is a complication this document does not price.
- Nothing here was verified by planting a mutant, which is a sentence with an unusual amount of
  weight in a document about mutants.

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
