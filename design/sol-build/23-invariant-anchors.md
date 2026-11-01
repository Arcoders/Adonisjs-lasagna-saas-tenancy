# 23 Invariant anchors: giving a claim an address, and a way to reach the code that keeps it

An invariant in this bundle is a paragraph. It argues well, it names a construct, and it is
unreachable. There is no way to ask where `ISO-09` is, no way to ask what in the tree enforces it,
and until this document was written there was no way to find out that a citation pointed at nothing.

This document is about the layer under the invariants rather than about any surface. It changes how
every other document in the bundle is addressed, so it is the one document here that is not
executable alone.

## 1. What already ships

Three instruments read the invariant blocks, and they are good ones.

- **`build-invariants.mjs`** parses the block bodies rather than the document names, because the AI
  bundle proved that a table keyed on a document name never notices that the document lost the claim.
- **`check-crossrefs.mjs`** resolves every backticked document reference and requires a deferred
  mechanism to be answered by name in its target. It closed the hole in the one above: a deferral
  used to be a filename nobody opened.
- **`build-demand-coverage.mjs`** refuses to call a demand closed by an invariant that does not
  exist.

Each of the three was written because the one before it could be satisfied by an appearance. The
pattern is worth naming, because this document is the fourth instance of it and will not be the last:
every gate here has been a gate on the layer the previous gate could not see.

## 2. The gap

### 2a. Six IDs meant two things each, and 35 citations could not be followed

**Observed**, from the block openers, before this document landed. `B1`, `B2` and `B3` opened blocks
in both `02-boundary.md` and `17-background.md`. `C1`, `C2` and `C3` opened blocks in both
`04-crosswalk.md` and `11-config-boot.md`.

**Observed**, by scanning every ID-shaped token in the bundle's prose and classifying it against the
owner map: **706 references, of which 78 named the document they meant and 35 pointed at one of the
six ambiguous IDs.** A reader following one of those 35 had to guess which document was meant, and
the guess was not always decidable from the sentence.

`demand-coverage.map.json` had already met this and worked around it, keying on `<document>#<ID>`
with a comment explaining why. That is the shape worth noticing: the collision was known, it was
documented, and it was fixed at the one table whose author tripped over it. The prose, which is where
almost all of the references live, got nothing.

### 2b. The ID carried no domain, so nothing could be found by grep

`D7` does not tell a reader that it is about failure codes. There was no way to ask for every
isolation invariant without first knowing that isolation was `I`, and no way to ask for a list of
families at all, because the letters were assigned per document as each was written.

### 2c. An invariant had no address

`INVARIANTS.md` gave a document and an ID. **Observed:** the median block is 269 words and the
largest, `WRM-09`, is 4,958, inside a document of 1,024 lines. "It is in `13-audit-worm.md`" is the
answer to a question nobody asked.

### 2d. A citation could name an invariant that does not exist, forever

Nothing read references. `build-invariants.mjs` reads blocks, `check-crossrefs.mjs` reads document
names and deferrals. So a sentence could cite an invariant that had never existed and no instrument
would ever look.

**Observed.** `18-testing.md` line 81 read "section 4's P1". Section 4 of that document is titled
"The invariants" and holds `T1` through `T7`. There is no `P1` in it, and there never was. The
sentence is about the performance guarantee, which is `T7`. Three review passes over that document
did not catch it, because a reader who does not already know the document's invariants by heart reads
"section 4's P1" as a citation and moves on. That is one dangling reference out of 706, which is a
rate rather than a disaster, and the point is that the rate was unmeasurable.

### 2e. The completeness column was satisfied by the wrong field

**Observed**, in `build-invariants.mjs` as it stood. Its mutant test matched the `*Mutant.*` label OR
the `*Additive or breaking.*` label. Its fail-posture test matched `*Fail posture.*` OR that same
`*Additive or breaking.*` label. So a block carrying only the additive verdict scored a mutant and a
posture it did not have.

**Measured against the blocks:** six invariants had no `*Mutant.*` field at all, two had no
`*Fail posture.*`, and every one of them read `Complete: yes`. Its inexpressibility test alternated
on the prefixes "Why this", "Why it" and "Why the", so `*Why the ordering matters.*` satisfied the
field that `00-foundation.md` section 7 calls the one carrying the weight. And `*Guard.*`, the
seventh field of that template, was never tested at all: **50 of 114 blocks do not carry it.**

The table read 114 of 114 complete. Sharpening the five tests and adding the sixth turned that into
57 measured gaps across five fields. Not one of them was introduced by the sharpening.

### 2f. Nothing connects an invariant to the code that will enforce it

This is the gap that outlives the other five. Every block names a construct and says where it will
live, in prose, in a sentence like "`check-rls-scope-choke.mjs` asserting one mint site". When the
code lands, nothing will check that the script exists, that it is reached, or that it still asserts
what the paragraph said. When a later refactor deletes the choke, the paragraph will still read
correctly. That is `01-diagnosis.md`'s R4 shape with a five-year fuse, and it is the shape 33 of the
old core's 124 defects took.

## 3. The invariants

**ANC-01. An invariant ID is unique across the repository, and a family is claimed once.**

*Statement.* An ID is `<FAMILY>-<NN>`, where `FAMILY` is a three-letter member of the array in
`design/invariant-families.json` and `NN` is a two-digit ordinal. A family is claimed by exactly one
bundle and names exactly one document, so `ISO-09` needs no package prefix to be unambiguous and
`grep -r ISO- design/` is the isolation domain. The ordinal is stable for the life of the invariant
and holes are legal: retiring `ISO-07` does not renumber `ISO-08`, because an ID that moves cannot be
cited in a commit message, a spec name, a code anchor or a review, which is the whole reason the
scheme changed.

*Altitude.* Replaces the per-table workaround. `demand-coverage.map.json` qualified its key by
document and was correct; every other citation in the bundle was unqualified and 35 of them were
undecidable. A key that is qualified enough to survive being wrong is not the same as a key that is
right, and only one of the two helps the prose.

*Mechanism.* The closed array, plus `check-invariant-ids.mjs` rules 1 to 4: a block opener is
`**<FAM>-<NN>.` with the family declared, the family's `document` field is the document the block
sits in, no ID opens two blocks anywhere, and no family code is claimed twice or collides with a
reserved code. The reserved list is what stops conto or ai taking a code sol is using, which is what
makes the bare ID safe as a key across bundles rather than only inside this one.

*Why the pattern becomes inexpressible.* A duplicate ID cannot be written, because the second block
fails rule 3 in the same run. An invariant in the wrong document cannot be written either, because
the family names its document, which the old scheme could not express at all: `C2` carried no claim
about where it lived, so pasting it into the wrong file was undetectable by construction.

*Fail posture.* CI failure, never runtime.

*Mutant.* Open a second block with an existing ID: red. Move a block to another document without
changing its family: red. Add a family already claimed: red. Claim a reserved code: red. All four are
in `--self-test`.

*Guard.* `check-invariant-ids.mjs`, with `--self-test`, and the corpus entry `VRF-01` requires.

*Anchors.*
- `scan` `design/sol-build/check-invariant-ids.mjs` must contain `opens a block in both`

*Additive or breaking.* Breaking for every citation in the repository, which is why it landed in one
mechanical commit with a migration that classified all 706 sites before rewriting any of them.

**ANC-02. A reference to an invariant resolves, or the run is red.**

*Statement.* Every `<FAM>-<NN>` token in the bundle's prose names a block that exists. Every token
shaped like the old scheme is either a renamed reference or a declared exemption carrying a reason.

*Altitude.* Replaces the reader who takes a citation on trust because checking it means knowing
another document's invariants by heart. It is the reference-side twin of what `build-invariants.mjs`
does for blocks and `check-crossrefs.mjs` does for document names, and it is the layer neither of
them could see.

*Mechanism.* `check-invariant-ids.mjs` rules 5 and 6. Rule 5 resolves every reference against the
owner map built from the block openers. Rule 6 fails on any surviving legacy-shaped token, with an
exemption list keyed on document and token, where an entry with an empty reason is itself a
violation.

*Why the pattern becomes inexpressible.* A citation to a non-existent invariant has no spelling that
survives CI. The exemption list does not weaken this: it is keyed on the document, so `R4` being the
defect shape in `01-diagnosis.md` does not make `R4` acceptable in `05-identity.md`, and each of its
28 tokens was read in context before it was listed.

*Why this is honestly weak, in one respect.* Rule 5 proves the invariant exists. It does not prove
the sentence says something true about it, which is the same weakness `21-demand-coverage.md`
section 6 records for its verdicts and `03-abi.md`'s `ABI-04` records for `@consumers`. A citation
that names a real invariant and misdescribes it passes.

*Fail posture.* CI failure.

*Mutant.* Cite `ZZZ-99`, a reserved family that is reserved never to exist: red. Change any real
citation's ordinal to one that opens no block: red. Leave a legacy token unexempted: red. Exempt one
with an empty reason: red. Null mutant: cite `ISO-09` from any document, green.

*Guard.* `check-invariant-ids.mjs`, with `--self-test`.

*Anchors.*
- `scan` `design/sol-build/check-invariant-ids.mjs` must contain `which opens no block in this bundle`

*Additive or breaking.* Additive as a gate. It was red on its first run, on one site.

**ANC-03. Every template field is tested by a regex that tests that field and nothing else, and every
gap is owed by name.**

*Statement.* `build-invariants.mjs` carries one entry per field of `00-foundation.md` section 7, each
with a regex anchored to that field's own label. A block missing a required field fails unless
`invariant-debt.json` lists that block under that field. A debt entry for a block that now carries
the field also fails, and so does a debt entry for an invariant that does not exist.

*Altitude.* Replaces a completeness column that was green because two of its five tests accepted a
different field's label. It also replaces the numeric ratchet that would have been the obvious fix: a
count of 47 lets one invariant lose its guard while another gains one, with the total unmoved and the
gate green.

*Mechanism.* The `FIELDS` array, one regex per field, plus the debt file read as a set of
`(field, id)` pairs and checked in both directions. The both-directions half is what makes it a
ratchet rather than an allowlist: closing a debt means deleting its line, and the run stays red until
somebody does.

*Why the pattern becomes inexpressible.* A new invariant cannot be written incomplete, because its
gap is not in the debt file and nothing adds to that file automatically. Paying a debt without
deleting its line is also unspellable, so the file cannot rot into a list of things that used to be
true.

*Fail posture.* CI failure.

*Mutant.* Delete a `*Mutant.*` field from any block not listed under `mutant`: red. Replace a
`*Why the pattern becomes inexpressible.*` with `*Why the ordering matters.*`: red, which is the
precise defect the old regex admitted. Add a `*Guard.*` to a block listed under `guard` and leave the
line: red. Null mutant: replace `*Why the pattern becomes inexpressible.*` with
`*Why this is honestly weak.*`, green, because `00-foundation.md` requires that to be said out loud
and saying it satisfies the field. All four are in `--self-test`.

*Guard.* `build-invariants.mjs --self-test`, twelve cases.

*Anchors.*
- `scan` `design/sol-build/build-invariants.mjs` must contain `and is not declared debt`
- `scan` `design/sol-build/build-invariants.mjs` must contain `which it now carries. Delete the line`

*Additive or breaking.* Additive to the generator, breaking for the claim the old table made. The
table used to say 114 of 114 complete and now says 57 of 114 carry a gap. Nothing in the bundle
changed; the instrument did.

**ANC-04. An invariant reaches code through an anchor, and the anchor set is checked in both
directions.**

*Statement.* An invariant's `*Anchors.*` field lists, one per line, a kind from the closed array, a
path, and a pattern the file must contain. The code carries a marker comment `@sol-invariant <ID>
<kind>` on the line above the construct. `check-anchors.mjs` fails when a declared anchor has no
marker in its file, and fails when a marker in the tree names an invariant or a kind that is not
declared.

*Altitude.* Replaces the sentence in a `*Mechanism.*` field that names a script and is read by
nobody. Per-call-site, it replaces the reviewer who is expected to notice that a refactor removed the
only choke an invariant had, in a diff that does not mention the invariant.

*Mechanism.* Two set differences, in a script in `npm run check`. Declared minus found is an
invariant designed and never built, or one whose mechanism a refactor deleted. Found minus declared
is a marker left behind by a retired invariant, which matters because a stale marker is how a reader
concludes that something is still enforced.

*Why the pattern becomes inexpressible.* Deleting the construct without deleting the anchor is a CI
failure, and deleting both is a CI failure at the declaration, which stays in the design document.
There is no edit to the tree alone that silently removes an invariant's mechanism.

*Why this is honestly weak, and where.* The marker says a construct is at that line. It does not say
the construct is correct, and it does not say the construct is REACHED: `00-foundation.md`'s
discipline names the case where a control has a spec, the spec fails when the control is removed, and
no production path ever enters the state the control reads. That happened to three security controls
in core at once. The anchor cannot see it. `VRF-01`'s corpus is what sees it, and the anchor's
contribution is to make sure the corpus and the invariant are talking about the same construct.

*Fail posture.* CI failure. Before there is a source tree, the run reports `0 of 0 resolved, no
source tree` as its own outcome rather than passing, because "nothing to check" and "everything
checked" are the `R6` collapse this bundle is named after. **Corrected 2026-09-15, in the audit's step 0b.** The first
version of the gate also failed on an anchor declared into a source root that did not exist yet,
reporting it as a file the scan did not reach, which made `00-foundation.md` section 7's "the files
and kinds that will carry the mechanism once there is code" unwritable without a red run. Found by the
first block that tried to write one, during the audit's step 0b. Such an anchor is now reported as
awaiting its tree, with a count and a line per anchor, and is never a violation while the root is
absent; once the root exists, an unresolved anchor under it is the designed-and-never-built failure
this block always named. An anchor under a tool root that the scan did not reach stays a violation
whatever roots exist, because the tool roots are always present.

*Mutant.* Delete a marker whose anchor is declared: red. Add a marker for an ID that no longer
exists: red. Leave an end marker whose opener is gone: red. Rename the file an anchor names: red.
Null mutant: move the construct within its file, marker attached, green. **Observed**, all five,
against this bundle's own gates rather than read. **Extended 2026-09-15**, for the awaiting branch:
remove the branch, widen it to every source root, let it swallow tool roots, never fill the list, and,
after the panel over step 0b, hardcode the root test to `packages/` so an anchor under `src/` is judged
by the wrong root: five mutants, each red under `--self-test`, **Observed** on a copy of the gate. A
sixth class no self-test case can reach, the wiring from `existsSync` to `validate()`, hands the gate an empty list of present
roots and turns every designed anchor into a permanent awaiting line; it is planted against a staged
tree that carries an empty `packages/` directory and the real run, which is red on the original and
green on the mutant, **Observed**, with the script and its output in
`_evidence/step-0c/anchors-awaiting/`.

*Guard.* `check-anchors.mjs`, with `--self-test`, fourteen green lines when written and eighteen since
2026-09-15: three new cases, the awaiting outcome, the same anchor once its root exists, and a
tool-root path the scan did not reach, plus an assertion that the awaiting anchor is counted rather
than only tolerated. Four planted mutants of the awaiting branch each turned the run red on
2026-09-15, recorded in the audit's step 0b. Twenty-two later the same day, after the panel over step
0b: two more cases, an anchor under `src/` awaiting its own root while `packages/` exists and the same
anchor failing once `src/` exists, so the root is the anchor's own and not a fixed name; the awaiting
assertion also reads the anchor's kind off the line, so two anchors on one file no longer print one
line twice; and two assertions on `presentRoots`, the root detection `main` hands `validate()`, which
is the sixth mutant's seam. The staged-tree run above is the sixth mutant's record, because a mutant
of `main` is invisible to a self-test of `validate()` by construction.

*Anchors.*
- `scan` `design/sol-build/check-anchors.mjs` must contain `carries no "@sol-invariant`
- `scan` `design/sol-build/check-anchors.mjs` must contain `that no invariant declares`

*Additive or breaking.* Additive.

**ANC-05. An anchor's kind is a member of the construct catalogue, and a breaking invariant is not
anchored only to a test.**

*Statement.* `ANCHOR_KINDS` is a closed array partitioned in two. The **forcing** members are
`record`, `exhaustive`, `brand`, `result`, `rename`, `choke`, `derivation`, `optionality`, `scan` and
`constraint`. The **observing** members are `spec`, `mutant` and `runbook`. An invariant whose
`*Additive or breaking.*` field says breaking must carry at least one anchor from the forcing
partition.

*Altitude.* Replaces a severity field. The obvious design here is a hand-set `severity` of `CRITICAL`
through `LOW`, and the question that kills it is what changes when somebody writes `HIGH` instead of
`CRITICAL`. Nothing does, so it is decoration, and a third unforced axis beside `posture` and
`breaking` is worse than none. The rule here is derived instead: whether an invariant is breaking is
already parsed from its own block, and the depth it owes follows from that rather than from a label
somebody chose.

*Mechanism.* The closed array, with the ten forcing members taken from `00-foundation.md`'s catalogue
of constructs that actually force something under sol's compiler settings, plus `scan` and
`constraint` for the two that force before merge and at write time rather than at compile time. A
`Record<(typeof ANCHOR_KINDS)[number], Partition>` means a new kind does not compile until it is
partitioned, and the breaking rule is a predicate over the partition in the same script.

*Why the pattern becomes inexpressible.* "We tested it" cannot be an invariant's only claim to
enforcement when the invariant breaks callers. A spec is evidence that the construct worked once. The
forcing partition is the set of things that make the bad state unwritable, and requiring one of them
is the mechanical form of the rule `00-foundation.md` states in prose: a promise without a mechanism
is an intention.

*Why this is honestly weak.* The partition is a judgement about a kind, not a measurement of an
instance. A `choke` anchor pointing at a function nothing routes through is a forcing kind in name.
`ANC-04`'s field says the same thing about reachability, and the honest position is that the anchor
system raises the floor on what must be declared and does not verify that the declaration is strong.

*Fail posture.* CI failure.

*Mutant.* Anchor a breaking invariant to a `spec` alone: red. Add a fourteenth kind without
partitioning it: compile failure once there is a compiler, CI failure before that. Null mutant:
anchor an additive invariant to a `spec` alone, green.

*Guard.* `check-anchors.mjs --self-test`.

*Anchors.*
- `scan` `design/sol-build/check-anchors.mjs` must contain `ANCHOR_KINDS[d.kind] === 'forcing'`

*Additive or breaking.* Additive.

**ANC-06. The pattern is the control and the fragment hash is a report, which never fails a build.**

*Statement.* Each anchor declares a pattern its file must contain, and an absent pattern fails the
run. The fragment under each marker is also hashed into `invariant-anchors.hash.json`, and a changed
hash is REPORTED, with the invariant, the file and the line, and never changes the exit code.

*Altitude.* Replaces the obvious design, which is to break the build on any byte change under the
marker and require an operator to run `--accept-drift --reason`. That design was considered and
rejected on this repository's own evidence: `check-crossrefs.mjs`'s docblock says that a rule firing
on nine legitimate sites "would have been switched off in a week", and a fragment hash fires on
formatting, on renaming an unrelated local, and on fixing a typo inside the span. The predictable end
state is `--accept-drift --reason="fmt"` as muscle memory, which is worse than no ceremony because it
reads as governance. What the hash is genuinely good at is answering "has anyone looked at this since
it changed", and that is a review ledger, not a gate.

*Mechanism.* Two different things with two different exit codes, in one script. The pattern is a
substring test over the file, which fires only when the property the invariant names has left. The
hash is a sha256 over the lines from the marker to the end of its block, written to a committed
ledger and diffed for the report.

*Why this is honestly weak, and deliberately.* The hash half forces nothing and is not meant to. It
is a signal a human may act on, with the failure mode that a human may not, and the argument for
keeping it weak is that the strong version deletes itself within a quarter. Naming a weak mechanism
as weak is `00-foundation.md`'s rule; this is the block where it applies most.

*Fail posture.* CI failure for an absent pattern. Report only for a changed hash.

*Mutant.* Remove `DEFERRABLE INITIALLY DEFERRED` from a trigger whose anchor requires it: red.
Reformat the same trigger without changing it: green, with one line in the review report. Null
mutant: change a comment three lines below the marker's block: green, no report.

*Guard.* `check-anchors.mjs --self-test`, with the reformat case as an explicit null mutant.

*Anchors.*
- `scan` `design/sol-build/check-anchors.mjs` must contain `changed since it was last reviewed`

*Additive or breaking.* Additive.

**ANC-07. An invariant declares its anchors before its wave lands, and the count only rises.**

*Statement.* `invariant-debt.json` carries `anchorFloor`, the number of invariants whose block
carries an `*Anchors.*` field. It is measured, never chosen, and `build-invariants.mjs` fails when
the count falls below it. An invariant scheduled in a wave of `20-execution.md` must carry anchors
before that wave's PR opens.

*Altitude.* Replaces the plan to add anchors to all 114 invariants in one pass, which would have
produced 114 guesses about where code that does not exist will live. The honest ordering is that an
anchor is written when the wave that builds the mechanism is planned, by the person planning it.

*Mechanism.* The floor, plus the fact that the anchor is the thing `check-anchors.mjs` resolves, so a
wave that lands a mechanism without an anchor has a `*Mechanism.*` paragraph and nothing in the tree
tying it to the invariant, which the wave's own review sees.

*Why this is honestly partial.* The floor forces the count up and cannot force the anchors onto the
RIGHT invariants. A wave could land its mechanism, anchor an unrelated invariant, and satisfy the
floor. What prevents that is `20-execution.md`'s per-wave gate rather than this file, and saying so
is cheaper than implying the floor does work it cannot do.

*Fail posture.* CI failure when the count falls.

*Mutant.* Delete an `*Anchors.*` field: red. Add one: green, and the floor is raised in the same
commit.

*Guard.* `build-invariants.mjs --self-test`, the anchor-floor case.

*Anchors.*
- `scan` `design/sol-build/build-invariants.mjs` must contain `A floor never falls`

*Additive or breaking.* Additive.

**ANC-08. An anchor names a place this repository admits, so the mechanism it points at will be run
once it is built.**

*Statement.* An anchor's path sits where the arrangement this repository enforces puts a file of that
kind. A guard lives in the directory `scripts/guards.register.mjs` governs, because that is the
directory `scripts/check.mjs` walks and the only one whose contents `npm run check` runs. A spec or a
mutant corpus lives under a directory `packages/sol/tests/helpers/guarantees.ts` admits, because
`guarantee_tree.ts` refuses every other directory under `tests/`. `check-anchors.mjs` reads both
files rather than restating them and fails on an anchor naming anywhere else. Where neither file is
in the scanned tree, which is every tree before wave 1, the rule says nothing, because an authority
that is absent contradicts nothing. Added 2026-11-01 by the anchor re-point
(`DECISION-2026-11-01-anchor-places-and-scp-04-subjects.md`), under the user's decision to take the
whole class rather than the one anchor SCP-04 needed.

*Altitude.* Replaces, per anchor, the reviewer who is expected to notice that a path names a
directory no runner reads. It also replaces the question each later wave would otherwise re-ask when
its scan anchor turns out to be unbuildable where it points, which is the state twenty of the
eighty-three anchors were in the day this rule was written.

*Mechanism.* Two derivations and a refusal, in rule 6 of `check-anchors.mjs`. The guard directory is
derived as the directory holding the register, so the rule follows the register if it ever moves, and
the subject is the anchor's KIND rather than its spelling: a `scan` is a guard by this document's own
kind vocabulary, so every scan outside that directory is refused except this bundle's own gates, and
`packages/sol/bin/check-x.mjs` is caught by the rule rather than by the next reader. The
test taxonomy is parsed out of `guarantees.ts`, the five `as const` arrays the layout guard itself
reads, so there is one spelling of the taxonomy in the repository and the gate holds anchors against
that one. **Observed** on 2026-11-01, before the rule existed: eleven `scan` anchors named
`packages/sol/scripts/`, a directory the register has no row for and `check.mjs` never walks, and nine
`spec` anchors named a top-level directory, a guarantee or a tier `guarantees.ts` does not carry;
rules 2 and 3 reported all twenty as ordinary declared debt, because to a gate that asks only whether
the file is there, a path no runner reads and a path whose wave has not come are the same absence.

*Why the pattern becomes inexpressible.* "A guard that runs in no gate" stops being a thing an anchor
can point at, so the twelve forms of inert guard `00-foundation.md`'s discipline collects lose the one
that is invisible at the declaration rather than in the guard's own body.

*Why this is honestly weak, and where.* The rule judges the PLACE and never the file. A spec in the
right tier that asserts nothing passes, a guard in the register's directory with a row that never
fails passes, and both are what `check.mjs`'s own floors and `19-verification.md`'s corpus are for.
It also has an opinion about two subjects only, guards and tests: an anchor into a `src/` directory
`24-layout.md` does not give is this rule's blind spot, and `check-barrel-covers-modules.mjs`'s rule 6
is what sees that one.

*Fail posture.* CI failure, and never on a tree whose authorities are absent.

*Mutant.* Move a declared guard anchor out of the register's directory: red. Park it in a directory
with no `scripts` in its name: red, which the first version of the rule passed. Name a guarantee
`guarantees.ts` does not carry: red. Name one only in a comment inside the array: red, which the first
version admitted. Drop the tier from an `@architecture` path: red. Empty one of the five arrays so the
taxonomy admits nothing: green, and the rule stays silent rather than failing every tests path. Null
mutant: a spec under `@guarantees/isolation/unit/`, green.

*Guard.* `check-anchors.mjs --self-test`, fifteen cases for this rule of the thirty-three in the
array, each anchoring into a path the fixtures do not carry and declaring it as debt, so the count a
case asserts is this rule's alone; the fixture taxonomy is a strict subset of the shipped one, so a
case cannot pass by agreeing with the real values by accident. The real run was watched red on the
twenty anchors above and green after the re-point.

*Anchors.*
- `scan` `design/sol-build/check-anchors.mjs` must contain `export function placeOf`

*Additive or breaking.* Additive.

## 4. Fix order

**ANC-01 before everything, in one commit, and it has landed.** The rename touches 706 sites and
every later instrument keys on the result. Splitting it across commits leaves the bundle in a state
where half the citations resolve, which is worse than either end state.

**ANC-02 in the same commit as ANC-01.** The migration classified all 706 sites before rewriting any
of them, and rule 6 is what proves the classification was complete. Landing the rename without the
gate means trusting a script that ran once.

**ANC-03 next, and it is the one that turns a green table red.** It must land before any wave writes
a new invariant, because its whole value is that the debt file is a measurement of the state before
the programme started rather than a running total.

**ANC-04 and ANC-05 together.** A bidirectional check with an open kind vocabulary is a check on
spelling.

**ANC-06 after them, and never before.** Shipping the hash first produces a review ledger for anchors
that do not resolve yet, which trains people to ignore it, which is the failure this invariant is
written to avoid.

**ANC-07 last of the seven**, and its floor is measured on the run after ANC-04 lands, not before.
A floor declared before the count exists is the mistake `demand-coverage.map.json`'s comment records
about its own ceiling: the first attempt declared 27 because that is what the author expected, and
the gate refused.

## 5. Acceptance

- `node design/sol-build/check-invariant-ids.mjs` reports 114 invariants, 667 resolved references and
  96 used exemptions, with no violations. **Met.**
- `node design/sol-build/check-invariant-ids.mjs --self-test` green on eleven cases, one per rule plus
  the exemption-scope case and the empty-reason case. **Met.**
- `node design/sol-build/build-invariants.mjs --self-test` green on twelve cases, including the two
  that plant the precise defects the old regexes admitted. **Met.**
- `node design/sol-build/build-invariants.mjs` reports the debt by name and exits zero, and exits
  non-zero when any line of `invariant-debt.json` is deleted without the field being written. **Met.**
- The three gates that existed before this document still pass unchanged in behaviour:
  `build-demand-coverage.mjs --check`, `check-crossrefs.mjs`, `build-crosswalk.mjs --check`. **Met.**
- `node design/sol-build/check-anchors.mjs` resolves the anchors this document declares against the
  scripts they name, and reports `no source tree` for the rest as a distinct outcome. **Met.**
- A mutant per invariant in `VRF-01`'s corpus. **Not met**, and it is the work item.

## 6. The honesty bound

- **The 706, the 78 and the 35 are observed**, by a classifier over every ID-shaped token in the 21
  documents, whose output was read group by group before the migration ran. The 28 exemptions are
  that reading. A token the classifier put in the wrong group would have been renamed wrongly, and
  the only defence is that every group was read: there is no instrument that can tell `R4` the defect
  shape from `R4` the invariant.
- **The dangling `P1` is one finding, not a rate.** One in 706 is what this pass found in this bundle.
  It says nothing about how many citations are wrong in a way rule 5 cannot see, which is the
  citation that names a real invariant and misdescribes it.
- **`check-anchors.mjs` has no source tree to check.** It resolves nine declared anchor lines against
  seven markers, all of them in this bundle's own gates, because those are the only files that exist.
  Every other invariant in the bundle anchors nothing, per `ANC-07`. The half of the gate that
  matters most, the half that watches a mechanism disappear from production code, has never run
  against production code and will not until wave 1. `src`, `packages` and `apps` are all absent, and
  the run says `SIN ARBOL DE FUENTES` rather than reporting a clean pass, which is the whole of what
  this bundle means by not conflating an absence with a value.
- **The forcing partition is a judgement.** Ten kinds are called forcing because
  `00-foundation.md`'s catalogue has a precedent in this repository for eight of them and because a
  CI scan and a database constraint fail before the bad state can be committed. Nobody has measured
  that a `choke` anchor in this repository is reached, which is `ANC-04`'s own weakness field.
- **No mutant was planted against production code**, because there is none. Every `*Mutant.*` field in
  this document except the ones inside `--self-test` is a reading.
- **The four mutants of `ANC-04` and `ANC-06` were planted against the real tree and watched.**
  Removing a pattern, deleting a marker, adding a marker no invariant declares and leaving an end
  marker whose opener is gone each turned the run red, and reformatting a line inside a span left it
  green with one line in the review report. That is four observations and one null, and it is the
  only place in this bundle where a guard has been watched to fail, because it is the only gate here
  whose subject exists.
- **The end-marker rule was found by planting, not by design.** Deleting an opening marker left its
  closing marker behind and nothing said so; only the declared anchor noticed, and retiring the
  invariant as well would have left a stale comment claiming enforcement with no instrument looking.
  The rule was added and its own mutant watched. It is a small thing and it is recorded because the
  first version of this gate shipped without it after being reviewed.

## 7. Open decisions owned by the user

1. **Do the satellite bundles migrate to this scheme, or only sol?** `design/ai-rebuild/` and
   `design/conto-universal-monetization/` have their own ID schemes and their own gates.
   `invariant-families.json` reserves `LED`, `MON`, `PAY` and `AIX` for them so nothing collides
   meanwhile. Recommended: migrate them when each is next opened for execution, not as a separate
   pass, because the migration's cost is the adjudication of ambiguous tokens and that is cheapest for
   someone already reading the document.
2. **Does the marker comment carry the pattern too, or only the design document?** Today the
   invariant declares the pattern and the code declares only the ID and the kind, so the property
   lives beside the argument for it. The alternative puts the pattern in the code, where a reviewer
   of the code sees it. Recommended: keep it in the design document, because a pattern in the code is
   edited by the same commit that breaks it.
3. **Should `check-anchors.mjs` fail or warn when an invariant in a landed wave has no anchor?**
   `ANC-07` makes it the wave's review, not the gate's. Recommended: warn for one programme, then
   promote to failure once `anchorFloor` covers the invariants of every landed wave, because a
   failure declared before the floor is populated is a failure that gets bypassed on day one.
4. **Is `runbook` a legitimate anchor kind?** It points at operator documentation, which is prose, and
   `00-foundation.md` rule 10 says prose is not a control. It is in the observing partition, so it can
   never satisfy a breaking invariant alone. Recommended: keep it, because an invariant whose failure
   needs a human procedure should be able to say where the procedure is, and the partition already
   stops it from counting as enforcement.
