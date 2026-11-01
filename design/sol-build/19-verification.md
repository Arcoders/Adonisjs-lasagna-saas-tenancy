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

**VRF-06. A record that changes an invariant closes with a behaviour-only round, and the record carries
that round's findings and its count.**

*Statement.* `00-foundation.md`'s discipline rule 14, with an address. A record in this bundle whose text
names an invariant that resolves to a block in `INVARIANTS.md` carries a section whose last round declares
itself behaviour-only, names the classes of finding its lenses were forbidden, gives a count including
zero, and gives every finding it numbers one of three verdicts, confirmed, refuted or withdrawn. The
round is dated on or after the last edit the record made to an invariant, which is the rule the review of
2026-09-16 learned twice by hand: its second panel's blocking finding was a generated table stale because
two notes were written after the last regeneration, and the final gate pass follows the last edit.

*Altitude.* Replaces the per-record judgement about whether another round is worth sitting, which in this
bundle has been made by habit three times, in the audit of 2026-09-14 and twice in the review of
2026-09-16, and recorded nowhere as a rule. The habit worked: the third panel is what caught the WORM
chain breaking at its second append. A control that works only while somebody remembers it is what this
document exists to remove.

*Mechanism.* `check-record-closing-round.mjs`, with `--self-test` and a `--record` mode, and it is honest
about which half it forces. Four rules, three of them derivations. The set of records is derived **by
exclusion**, every markdown file of the bundle that is neither a numbered document nor a generated table
nor the README, so a record is in scope whatever it is called; the first version matched a filename shape
and this pass's own closing round landed a round-less record past it by putting the date last in the
name. Every record owes a round, not only one an invariant happens to name, which is the same finding
from the other side. The obligation to record an edit at all is derived from
`invariant-bodies.hash.json`, which pins every block's body: a block whose hash has moved either names a
record, which then owes a round dated on or after the edit, or carries an entry in that file's
`editorial` list with a reason, and either way the ledger is rewritten in the same commit and the
rewrite is a diff. **Corrected 2026-11-01**
(`DECISION-2026-11-01-anchor-places-and-scp-04-subjects.md`): that sentence was true of the rule and
false of the gate, which asked only whether the block named SOME record, so a block carrying a
provenance sentence from a month earlier satisfied the obligation by rewriting its hash and wrote its
reason nowhere. That is the class this ledger exists to close, surviving inside the ledger, and the
anchor re-point of 2026-11-01 measured it by moving thirteen bodies and watching ten of them ask for
nothing. A ledger row now carries the provenance date the gate accounted for beside the hash, so a
body that moves while its newest record-naming date stands still is editorial with a reason or is red. That ledger is the answer to the first version's blocking defect, which was that the
obligation came from the provenance sentence, text the author of the change writes, so an invariant
rewritten in place with no record owed nothing at all. The verdict rule is a scan over the round's own
findings, numbered or bulleted, since keying it to a numbered list meant a round could declare zero
findings and then list three. And the fourth rule is discipline rule 15 mechanised: a scan over every
invariant block's Statement, Mechanism and Altitude for the closed analogy phrase list, where a hit must
carry, in the same
sentence, either an `_evidence/` path, an `**Observed**` marker, an invariant ID, or one of the words
`not run`, `not compiled`, `not observed`, `unmeasured` or `compile`. The scope is the sentence and not
the field, and that is the rule's whole precision: a Mechanism of two hundred words almost always carries
an observed marker somewhere, and the sentence that leans on the analogy is exactly the one that was
never run, which is how WRM-11's tail read passed two panels. That rule was discriminated before it was
written rather than after: run against the tree of 2026-09-17 it read fifteen analogies inside the three
fields, went red on six of them, and stayed green on nine that already named an address or an absence.
All six were then given the address they were missing, in `06-isolation.md`'s ISO-10,
`07-lifecycle.md`'s LIF-07, `13-audit-worm.md`'s WRM-11, `14-metering.md`'s MTR-04 and
`18-testing.md`'s TST-01 and TST-06, which is what the rule is for and not a side effect of it.

*Why this is honestly weak.* The gate forces a shape and never a fact. A panel sits outside this tree, in
another worktree and another process, and leaves no artefact a script can authenticate, so an author who
types the section without sitting a round passes every rule. This is `check-isthmus-pillar.mjs`'s ceiling
exactly, and the same instruction applies: do not close a red run here by writing the section. What the
gate buys is narrow and worth having, that the absence of a round becomes visible in CI and skipping one
requires writing a false sentence into a committed file rather than omitting a true one. Three further
things it cannot tell, each of which a reader must: whether a round declared behaviour-only was
behaviour-only in substance, whether a finding was reproduced before its fix was written, which is the
half of rule 14 that carries the most weight and has no mechanism at all, and whether an analogy it lets
through is sound rather than merely disclosed. And the phrase list is closed while the class of analogy is
not: a mechanism written by analogy with no analogy word in it passes the scan, so rule 4 makes one habit
visible and does not make the habit inexpressible.

Two further limits, both found by the round that sat over this invariant's own pass and both worth
knowing before a maintainer meets them. **Rule 4 over-reports**, because it tests for a phrase and
cannot tell an import of another claim's evidence from an ordinary connective: a Mechanism reading
"every plane reaches the doctor the same way, through one registered guard" borrows nothing and is
reported. The honest discharge is to name what the sentence compares to, which is always possible, or to
rewrite it without the phrase; the dishonest one is to insert a decorative evidence marker, which the
gate also cannot tell apart and which is the habit discipline rule 15 exists to remove. And **the hash
ledger is stateless**, so once a hash is rewritten the run is green: what it buys is not a refusal at
the moment of an edit but a diff a reviewer sees in a file that is nothing but hashes. That limit
stands and narrowed on 2026-11-01: the row now also carries the provenance date it accounted for, so
the one state the ledger does keep is which dated record a body was last credited to, and rewriting
the hash alone no longer discharges an edit that credits nothing new. Pairing the diff
with a reason needs the previous commit, which is not this gate's subject, so the reviewer is the control
and the ledger is what makes the change impossible to make quietly.

*Fail posture.* CI failure of the bundle's check suite, never a runtime posture. Red on the day it lands
for any record that predates it, which is GRD-02's first-run posture and is accepted here for the same
reason: a floor that is red on arrival is a measurement, and one that is green on arrival has measured
nothing.

*Mutant.* Delete the closing-round section from a record that names a new invariant: red. Date the round
before the record's last invariant edit: red. Take the verdict off one numbered finding: red. Remove the
`**Observed**` marker from an invariant field that carries an analogy phrase: red. Null mutant, and it
must stay green: a record whose round is declared empty, with the classes its lenses were forbidden and a
count of zero.

*Guard.* The gate's own `--self-test`, which plants each of the four rules' violations against a patched
input rather than against the filesystem, per VRF-02, and the four mutants above as corpus entries.

*Anchors.*
- `scan` `design/sol-build/check-record-closing-round.mjs` must contain `BEHAVIOUR_ONLY`
- `derivation` `design/sol-build/check-record-closing-round.mjs` must contain `ANALOGY_PHRASES`
- `record` `design/sol-build/check-record-closing-round.mjs` must contain `invariant-bodies.hash.json`

*Additive or breaking.* Additive to the published surface, since it touches no code sol ships, and
breaking for this bundle's own check suite until every record that names an invariant carries its round.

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
