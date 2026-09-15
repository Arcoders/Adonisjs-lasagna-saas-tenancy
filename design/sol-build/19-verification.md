# 19 Verification: turning this bundle's readings into observations

Every document in this bundle ends with the same admission: nothing was verified by planting a mutant.
This document owns removing that sentence, and it is work item one of the programme rather than a
closing chapter.

It also owns the rule that decides whether sol's suite still tests anything after 335 specs are moved
and rewritten.

## 1. What already ships

- **335 specs in core**, 41 of them architectural, in a guarantee-oriented tree that is
  single-sourced through `@adonisjs-lasagna/satellite-test-kit` and pinned per package by
  `assertGuaranteeTree`.
- **Deterministic spec order** through `spec_order.ts`'s files thunk, so a run does not depend on the
  filesystem.
- **Baseline guards** (`baseline_guard.ts`, `createBaselineGuards`) that snapshot named baselines and
  restore any a group left drifted, naming the offender.
- **A mutation testing configuration**, `stryker.conf.json`, currently mutating two files including
  `quota_service.ts`.
- **Two non-gating tiers** with their own runners and fail-loud environment gates: the chaos tier in
  core, crypto and ai, and the scored evaluation tier in ai.
- **`scripts/check-optional-tiers-in-ci.mjs`**, which pins each optional tier's root chain against its
  CI step **in both directions**. That bidirectional check is the right shape and it is the model for
  the corpus gate below.

## 2. The gap

**One: no claim in this bundle, or in either predecessor bundle, was verified by planting a mutant.**
Twelve claims here are observed by scanning, which is stronger than reading and weaker than watching.
Every claim of the form "this guard would stay green with the defect present" is a reading of the
guard's source.

That matters because this bundle's central finding is about controls that do not do what their
documentation says. A bundle that diagnoses inert controls by reading source has used the method that
produced the defect.

**Two: 23 guards, zero mutants.** `check-isthmus.mjs` verifies each guard emits. Nothing verifies
anyone has watched one fail. `09-isthmus.md`'s GRD-02 makes the mutant the fifth step of adding a guard,
and its first run is red for all 23.

**Three: `stryker.conf.json` mutates `quota_service.ts`**, which leaves in wave 10. The extraction
plan flagged this: if the config does not follow the file, mutation testing points at a path that
does not exist and **passes empty, green**. That is the same false-green family as everything else in
`01-diagnosis.md`, applied to the tool that is supposed to catch it.

**Four, and it is the largest risk in the whole programme: 335 specs are about to be moved and
rewritten, and every one can be adjusted with a true-sounding sentence.** Sol legitimately changes
behaviour on almost every surface, so "updated to reflect sol's behaviour" is available as a reason on
every spec, and it is genuinely true for many of them. Review judgement is not a mechanism against
that, and `00-foundation.md`'s discipline rule 9 is the only thing that is:

> A spec may be rewritten freely. What may not change is that the mutant for the pattern that spec
> closes still goes red.

## 3. The invariants

**VRF-01. The corpus exists before the waves, and it is derived from the registry.**

*Statement.* A mutant corpus lives at `packages/sol/tests/@architecture/mutants/`, with one entry per
Isthmus guard. `check-guard-mutants.mjs` reads the federated registry and fails when an `id` has no
entry.

*Altitude.* Replaces per-guard discipline with a derived requirement, per `01-diagnosis.md`'s
condition four.

*Mechanism.* The derivation, plus the corpus format below.

*Why the pattern becomes inexpressible.* A guard cannot enter the registry without a mutant, and a
mutant cannot be quietly dropped because the registry still names its guard.

*Fail posture.* CI failure.

*Mutant.* Delete a corpus entry: the derived gate goes red. This is a mutant for the mutant gate, and
`00-foundation.md` requires it, because a previous session's guard of this shape passed its own
control test only on the second attempt.

*Additive or breaking.* Additive, red on day one for 23 guards.

**VRF-02. A mutant is planted by patching source in a scratch tree, never by a runtime flag.**

*Statement.* A corpus entry names a file, a search string and a replacement. The runner copies the
package to a scratch directory, applies the patch, runs the named spec, and asserts it fails.

*Altitude.* Replaces the alternative, which is a test-only branch in production source, and that
alternative is worse in a specific way: a branch that exists to be mutated is a branch that ships.

*Mechanism.* A copy and a textual patch, with no new dependency. The search string must match exactly
once, and a zero-match or multi-match is a corpus failure rather than a skipped mutant. **That rule is
the whole mechanism**, because a mutant whose anchor drifted silently stops being planted while the
gate stays green, which is the failure this document exists to prevent.

*Why the pattern becomes inexpressible.* An unplantable mutant is a red gate, not a passed one.

*Fail posture.* CI failure on a mutant that cannot be planted, and on one that is planted and does not
turn its spec red.

*Mutant.* Change the anchor text in the source so the corpus entry no longer matches: the gate goes
red for "unplantable", not green for "nothing to do".

*Additive or breaking.* Additive.

**VRF-03. Every "would stay green" claim in this bundle is either observed or withdrawn.**

*Statement.* Each such claim becomes a corpus entry that demonstrates it, or the claim is removed from
its document.

*Altitude.* Replaces the honesty bound with evidence, on the specific claims that carry the most
weight.

*Mechanism.* The corpus. The claims, collected from the topic documents:

| Claim | Document | Mutant |
|---|---|---|
| A suspended tenant's schema is opened by background work | `07-lifecycle.md` | Run `tenant_gdpr_anonymize` against a suspended tenant; assert it writes |
| The plugin firewall never arms | `10-platform.md` | Register an untrusted plugin, invoke its authorizer, assert the connection is writable |
| `find()` on a backoffice model escapes the guard | `06-isolation.md` | Add an unscoped `BillingCustomer.find(id)`; assert `check-backoffice-isolation` stays green |
| Readiness answers `ok` with no checks | `16-health-doctor.md` | Start with an empty map; assert 200 |
| A reaped hold reports as clamped | `14-metering.md` | Force the Lua sentinel; assert `clamped` is true and `delta` is `-1` |
| `wormChecksum` cannot be imported | `13-audit-worm.md` | Compile an import from every subpath; assert all fail |
| `isLoopbackUrl` cannot be imported | `15-egress.md` | Same |
| A golden with a warning still passes | `03-abi.md` | Paste a warning into a golden; assert the diff matches |
| Reordering two canonicaliser fields leaves every chain spec green | `13-audit-worm.md` | Reorder two fields; assert every chain spec passes and the byte golden fails |
| A seam annotated `fn: () => Promise<any>` still accepts sol's invoker | `12-contracts.md` | Annotate the field with `any` and fill it with the invoker; assert `tsc` is green and `check-seam-redeclaration.mjs` is red |
| A `Record` keyed on an opened `FailurePolicy` compiles with an entry missing | `12-contracts.md` | Open the type with a bare string member, the spelling `check-closed-record-keys.mjs` now scans for, drop an entry from a map keyed on the type; assert `tsc` is green and `check-closed-record-keys.mjs` is red. An earlier revision planted `(string & {})` instead; corrected by the audit of 2026-09-14 (`AUDIT-2026-09-14.md`, finding 7), which compiled it: under that spelling `tsc` is red, because `Record` over a union opened with `(string & {})` still requires every literal member, so the row described a state the compiler refuses to enter, and CTR-08's fourth mutant is re-planted the same way |

*Why the pattern becomes inexpressible.* A design document cannot assert a control is inert without
the assertion being executable.

*A note on the count.* How many claims this table holds is deliberately not written anywhere else.
Three documents added rows to it in one change, and the four passages that had typed the old number
would each have become wrong in the document whose entire subject is a claim that stopped matching
its evidence. Every sentence about this table now points at the table.

*Fail posture.* A claim that fails to reproduce is withdrawn from its document, in a commit that says
so.

*Additive or breaking.* Additive.

**VRF-04. A rewritten spec keeps its mutant red.**

*Statement.* Discipline rule 9, mechanised. When a spec is rewritten during a wave, its corpus entry
is re-run against the new spec, and the mutant must still fail it.

*Altitude.* Replaces review judgement on 335 spec rewrites.

*Mechanism.* The corpus entry names the spec by path. A wave that rewrites a spec runs the corpus for
it. A wave that deletes a spec must delete or re-point its corpus entry, which is a visible diff
rather than an absence.

*Why this is honestly partial.* This only covers specs that have a corpus entry, which after VRF-01 is
the guard specs, and after VRF-03 is every claim in its table as well. The other three hundred are covered by review. Stated
plainly: **this mechanism covers the specs whose failure would matter most, and not the suite.**
Claiming otherwise would be this bundle committing its own diagnosis.

*Fail posture.* CI failure.

*Mutant.* Rewrite a guard spec so it no longer exercises the guard: its mutant stops failing it, and
the corpus goes red.

*Additive or breaking.* Additive.

**VRF-05. Mutation testing's file list follows the files.**

*Statement.* `stryker.conf.json`'s mutate list is derived from the package's source tree, not
hand-listed, and a pattern matching zero files is an error.

*Altitude.* Replaces the hand-maintained list that is about to point at a moved file.

*Mechanism.* A glob plus a zero-match check, since the failure mode is a pattern that matches nothing
and reports success.

*Why the pattern becomes inexpressible.* An empty mutation run cannot pass.

*Fail posture.* CI failure.

*Mutant.* Point the config at a nonexistent path: red, where today it is green.

*Additive or breaking.* Additive.

## 4. Fix order

VRF-01 and VRF-02 before wave 1, which means before `packages/sol` has any behaviour. The corpus is
infrastructure and building it against core first means the 23 existing guards get their mutants while
they are still in a package nobody is restructuring.

VRF-03 with VRF-01, because its claims are what prove the corpus works on something other than guards.

VRF-05 before wave 10.

VRF-04 continuously, from wave 2 onwards, since wave 2 is where 335 specs move.

## 5. Acceptance

- `check-guard-mutants.mjs --self-test` green; the real run red on day one naming 23 guards; green
  when the corpus is complete.
- Each claim in VRF-03's table reproduces, or the document that made it is amended in a commit
  naming the withdrawal.
- A corpus entry whose anchor no longer matches fails the run with "unplantable", verified by changing
  an anchor.
- `stryker.conf.json` errors on a zero-match pattern, verified by pointing it at a moved file.
- After wave 2, every guard spec that was rewritten still fails its mutant.

## 6. The honesty bound

- **This document is the one that removes the bundle's honesty bound, and it has not run.** No corpus
  entry exists. The claims in VRF-03's table are the same readings they were in their own documents, and
  listing them here does not verify them.
- **VRF-04 covers the guard specs and VRF-03's table, not 335.** Section 3 says so, and the gap is real: the
  overwhelming majority of the suite is protected by review during the largest rewrite this project
  will do.
- **The corpus proves a named pattern is caught by a named guard.** It proves nothing about unknown
  patterns, and a search returning nothing is not evidence of absence.
- **VRF-02's textual patching will not reach every mutant.** A defect expressible only as a missing call,
  which is `10-platform.md`'s entire finding, has no single-line replacement. Those need the inverse
  mutant: add the missing call and assert something changes. The corpus format has to carry both
  shapes and this document does not specify the second one in detail.
- **No estimate of the corpus's size or cost is given**, because none was measured. 23 guards is the
  floor.

## 7. Open decisions owned by the user

1. **Does the corpus gate CI, or run nightly?** Recommended: gate, for the guard entries, and nightly
   for the rest once it grows. A verification gate that is not in the gating run is a document.
2. **Are mutants written for the six departing satellites' guards too?** Recommended: yes, and they
   travel with the guard in wave 10, which is also the test that `09-isthmus.md`'s federation works.
3. **Does a withdrawn claim stay visible in its document?** Recommended: yes, struck through with the
   reproduction attempt recorded, exactly as `13-audit-worm.md` records its own correction. A design
   bundle that quietly deletes its wrong claims teaches nothing about how it went wrong.
