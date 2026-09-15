# 21 Demand coverage: the instrument that can see what the crosswalk structurally cannot

This bundle answers a question the two satellite bundles asked first. `design/core-readiness/`
turned that into a ledger of 68 demands, each anchored, each naming its demander. Nothing in this
bundle maps those 68 rows to the 77 invariants it carried before this document was written.

This document adds that mapping, as a generated table with a gate behind it, and reports what the
mapping found on its first run: **18 of the 68 demands were closed, 17 partially covered, 4
deliberately declined, and 29 open with nothing in the bundle addressing them.**

The 29 were not the finding. The finding is that nothing would have said so.

Those first-run figures are kept rather than overwritten, because they are the baseline DMD-03's ratchet
was measured from, and a document that edits its own baseline to match its current state has stopped
being able to show a regression. The current figures are generated into `DEMAND-COVERAGE.md`. At the
time of writing they read **39 closed, 25 partial, 0 open and 4 declined**: the 29 were routed into
six documents, one of which, `22-manifest.md`, had to be written because its surface existed in the
bundle's index and in no document. Twenty-one of the 29 closed and eight are partial. Section 6 says
what that zero is and is not worth. **Corrected by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`,
finding 9): two of the original eighteen `closed` rows, 11 and 43, were lowered to `partial` on
2026-09-15, and the table now reads **37 closed, 27 partial, 0 open and 4 declined**. The same pass
gave the gate a rule that reports a row whose every closer lives outside the document owning its
surface, which section 6 describes.

## 1. What already ships

The bundle has three generated instruments and they are good ones.

- **`CROSSWALK.md`**, from `build-crosswalk.mjs`, mapping every symbol a consumer imports from core
  to its sol entry point, with the site count each package pays. Its `MAP` is by hand and a symbol
  with no row lands in `?` and is reported, so an unplaced symbol is visible.
- **`INVARIANTS.md`**, from `build-invariants.mjs`, which checks the **body** of each invariant block
  against the section template rather than checking that a document exists. Its own docblock says why:
  a coverage table that maps a claim to a document *name* never notices that the document lost the
  claim, and that had already happened twice in the AI bundle.
- **`BUNDLE-IMPACT.md`**, naming the 70 documents in the three finished bundles that reference a
  moved symbol.

There is a fourth instrument outside this bundle worth naming, because this document copies its
shape and refuses its weakness: **Conto's `check-traceability.mjs`**, which asserts that every defect
id appears somewhere in the corpus.

## 2. The gap

### 2a. The crosswalk's input is blind to the demands that matter most

**Observed.** `build-crosswalk.mjs` reads `_evidence/abi-demand.json`, which is a scan of **what
consumers import from core today**. That input cannot contain a symbol nobody can import, and
"publish X, which is currently unreachable" is the single largest class of demand in the ledger.

**Observed, by status count over the 68 rows:** 13 carry `absent` and 11 carry `exists but is
unreachable`. **Twenty-four of the 68 demands are, by their own status field, invisible to the only
coverage instrument the bundle had.**

**Observed, by spot check.** Fifteen symbols named in demand rows, counted against `CROSSWALK.md`:

| In the crosswalk | Not in the crosswalk |
|---|---|
| `FailurePolicy`, `QuotaReservation` | `isLoopbackUrl`, `wormChecksum`, `stableStringify`, `probeRlsCatalog`, `RlsCatalogRow`, `SatelliteMigrationAlias`, `SatelliteCoverageFloors`, `assertRegistrable`, `compareContractVersion`, `periodToday`, `classifyExtensionOutcome`, `withTenantRls`, `isExactNumeral` |

Thirteen of fifteen. Every one of the thirteen is a symbol a satellite design asked core to publish,
and the reason each is missing from the crosswalk is the same reason it is a demand.

### 2b. What the mapping found once it existed

**Observed**, `DEMAND-COVERAGE.md`, generated, on the first run. The table below is that run, and
its Open column sums to 29, which is why no cell in it is edited as demands close: it is a
measurement with a date, not a status board. The 29 clustered on eight declared surfaces owned by six
documents between them, and the grouping is derived from a declared field rather than typed here. The
rows below merge surfaces that share a document, which is an editorial choice made here and not in
the generated table. Every one of these rows now reads zero in the generated table:

| Surface | Open | Owning document |
|---|---|---|
| Migration publication and the manifest | 8 | `10-platform.md` |
| RLS and the shared plane's engine backstop | 6 | `06-isolation.md` |
| The chain, its serialisation and its sink | 5 | `13-audit-worm.md` |
| Erasure and lifecycle reporting | 3 | `07-lifecycle.md` |
| Extension admission and the failure taxonomy | 4 | `12-contracts.md` |
| Loose primitives and the L2 seam | 3 | `15-egress.md`, `12-contracts.md` |

Two of those clusters deserve naming here because they are not oversights of degree.

**The manifest cluster is a surface this bundle has no section for.** `README.md` says
`10-platform.md` carries "the manifest and the configure kit". That document's body carries the
plugin containment chain and nothing else: the strings `migrationCapabilities`,
`formerPackageNames`, `resolveMigrationStubs` and `tenant_migrations` appear **in no other document
of this bundle**, verified by grep. Eight demands land on a surface the index promises and the
document does not deliver, which is precisely the failure `build-invariants.mjs` was written to catch
one level down, at the invariant, and which nothing catches one level up, at the surface.

**The RLS cluster is a control that exists and was not carried forward.** Core already ships
`probeRlsCatalog`, `assertRowScopeRlsPresent` and `assertRowScopeTablesDeclared`, already checks
`relrowsecurity`, `relforcerowsecurity` and a policy count, and already fails closed when
`rowScopeRls` is claimed with an empty table list. `06-isolation.md` replaces the shared plane's
boundary with a type, which is the right altitude, and leaves the engine-level backstop where it is
without saying so. Six demands ride on publishing and federating it.

### 2c. Mention is not closure, and the precedent is in this repo

Conto's audit of its own traceability gate, in `design/conto-rebuild-handoff/audit-45-findings.md`:

> check-traceability only asserts that a defect id appears in some document, not that it has a
> closure, so T11 is "traced" while being the one T-defect with no mechanism.

That is an inert guard of the purest kind: a gate whose subject is the *appearance of a name*. A
demand-coverage table built the same way would report 68 of 68 traced on the day it was written and
would never move again.

### 2d. An invariant ID has to be unique before any table can key on it

**Observed, and since repaired.** When this document was written the bundle assigned IDs per document
from one or two letters plus a digit, and six of them were ambiguous: `B1`, `B2` and `B3` opened
blocks in both `02-boundary.md` and `17-background.md`, `C1`, `C2` and `C3` in both `04-crosswalk.md`
and `11-config-boot.md`. A coverage table keyed on the bare ID accepts the wrong document's invariant
as closure and says nothing, so this gate keyed on `<document>#<ID>` instead.

That was a workaround at the one table that noticed. The prose had none. The bundle carried 706
references to an invariant ID, of which 78 named the document they meant and 35 pointed at one of the
six, and a reader following one of those 35 had to guess. `23-invariant-anchors.md` replaced the
scheme with `<FAMILY>-<NN>`, where the family is claimed once in `design/invariant-families.json` and
is unique across the whole repository rather than per document. The qualifier is therefore gone from
this gate's key, and `check-invariant-ids.mjs` is what keeps it gone.

## 3. The invariants

**DMD-01. A demand is closed only by an invariant that exists, named by ID.**

*Statement.* `demand-coverage.map.json` gives every ledger row a verdict from the closed set
`closed | partial | absent | declined`. A `closed` verdict must name at least one invariant, and every
named invariant must resolve to a `**<FAMILY>-<NN>.` block in a document of this bundle.

*Altitude.* Replaces the reviewer who reads a demand, remembers a document that sounds related, and
ticks it. It also replaces the failure mode of the traceability gate this repo already has, which is
the same act performed by a script.

*Mechanism.* `build-demand-coverage.mjs` parses invariant blocks with the same regex
`build-invariants.mjs` uses, builds the set of IDs, and fails on any reference that is not in it. The
key is the bare ID because `check-invariant-ids.mjs` makes it unique, which is the difference between
a key that is correct and a key that is qualified enough to survive being wrong.

*Why the pattern becomes inexpressible.* There is no spelling for "this demand is handled" that does
not name a mechanism the bundle contains. A closure pointing at a document that lost its invariant
fails, because the key is the block and not the file.

*Fail posture.* CI failure, never runtime.

*Mutant.* Point a closure at `ZZZ-99`: red. Delete the invariant block a real closure names:
red. Null mutant: point it at a block that exists, green. All three are in `--self-test`.

*Guard.* The script, with `--self-test`, and the corpus entry `19-verification.md`'s VRF-01 requires.

*Additive or breaking.* Additive, two new files and one generated table.

**DMD-02. A demand cannot leave the ledger, or the map, silently.**

*Statement.* Every id in `DEMANDS.md` has exactly one map entry, every map entry names an id the
ledger still has, and a ledger row the parser cannot read into seven columns is a violation rather
than a skipped row.

*Altitude.* Replaces the assumption that the ledger and the map drift together. They have different
authors and different reasons to change, and the two directions fail differently: a demand deleted
from the ledger silently reduces the denominator, and a map entry left behind silently claims
coverage of something nobody asked for any more.

*Mechanism.* A bidirectional set comparison, which is the shape `check-optional-tiers-in-ci.mjs`
already uses and which `19-verification.md` names as the model. The third half is the parser: the
first version of this script wrote `if (cells.length < 7) continue`, which would have dropped a
malformed row **and reported the remaining ones as complete**. The rule is now that an unreadable row
is reported by name.

*Why the pattern becomes inexpressible.* The denominator cannot move without the gate saying so, so
"we closed 90 per cent" cannot be achieved by deleting rows.

*Fail posture.* CI failure.

*Mutant.* Delete a row from `DEMANDS.md`: red. Delete an entry from the map: red. Corrupt a row's
column count: red, naming the row. All three in `--self-test`.

*Guard.* The script.

*Additive or breaking.* Additive.

**DMD-03. The open count is a ratchet with a measured baseline.**

*Statement.* `absentCeiling` is declared in the map, a new `absent` above it fails the run, and the
number may only fall.

*Altitude.* Replaces nothing, and that is the honest description. It does not make anyone close a
demand. It makes the act of adding an unaddressed demand a deliberate edit to a number somebody
reviews, which is what the coverage floors buy and all they buy.

*Mechanism.* A count compared against a declared integer. The baseline was **29, measured**: the
first run declared 27 because that is what the author expected, and the gate refused. The ceiling now
stands at **0**, lowered in the same change that routed the 29, which is the only way the ratchet
means anything: a ceiling that stays put while demands close has measured nothing. At zero the gate
has its sharpest form, because reopening any demand fails the run until somebody raises the number on
purpose. A ceiling that was
guessed and then met would have measured nothing, and the map records that it was refused.

*Why this is honestly weak.* A ratchet on a self-declared number is a weak mechanism. It is the right
strength here, because failing the run on any open demand would make the gate red from birth and it
would be excluded from `npm run check` within a week, which is the outcome `19-verification.md`
records for a verification gate that is not in the gating run.

*Fail posture.* CI failure on an increase, never runtime.

*Mutant.* Add an `absent` entry without raising the ceiling: red.

*Guard.* The script.

*Additive or breaking.* Additive.

**DMD-04. Every demand names the surface that must adopt it, and every surface names its document.**

*Statement.* Each map entry carries a `surface`, every surface resolves through `_surfaceOwner` to a
document of this bundle, and the grouping in any prose is generated from those two fields. Added by
the audit of 2026-09-14 (`AUDIT-2026-09-14.md`, finding 9) on 2026-09-15: when no invariant a row
cites lives in the document that owns the row's surface, the row carries `ownerMismatch` with a
reason, and an undeclared mismatch, a declared mismatch that no longer exists and an empty reason each
fail the run.

*Altitude.* Replaces a list of clusters written into a document and a second list written into a
table, which is the pair that drifts. It also turns "29 open demands" into eight addressed work
items with an owner each.

*Mechanism.* A required field plus a lookup, with the grouped section of `DEMAND-COVERAGE.md`
generated from it. An unowned surface fails, so a demand cannot be parked in a category nobody holds.
The owner and closer half, added 2026-09-15, is a second lookup, from each cited invariant's family to
its document through `design/invariant-families.json`, compared with the surface's owner, in the shape
`invariant-debt.json` already has. It runs over `declined` rows too, because the audit's finding 9
counted six rows and two of them, 12 and 65, are declined, and a declined row's cited invariant is its
destination rather than its closer, which is what its `ownerMismatch` reason has to say; stated here
on 2026-09-15 after the lane that built it asked. The declared list can only name what exists and cannot keep what is
gone, and the generated table prints it under its own heading. It is honestly weak in two places,
said here: it cannot read whether a declared reason is true, and a row citing one invariant in the
owning document beside several elsewhere reads as agreement.

*Why the pattern becomes inexpressible.* A demand cannot be recorded without answering which document
is wrong for not containing it, which is the question that turns a coverage number into a work item.

*Fail posture.* CI failure.

*Mutant.* Remove a `surface`: red. Set one to a surface with no owner: red. Both in `--self-test`.
Added 2026-09-15: cite only an invariant from another document with no `ownerMismatch`: red. Declare
one on a row whose closer is in the owner: red. Declare one with a blank reason: red. Null mutant:
declare one with a reason on a real mismatch: green. Cite an invariant whose family the families file
does not claim: red. Run with no family map: red once. All six in `--self-test`, and the first three
were also planted against a copy of the real map and watched go red.

*Guard.* The script.

*Additive or breaking.* Additive.

## 4. Fix order

**DMD-01 and DMD-02 together, before any wave.** They are the instrument, and `03-abi.md`'s argument applies
unchanged: a gate built after the surface it measures has no baseline and cannot tell a regression
from an inheritance. The 29 open demands were this bundle's inheritance and they were counted before
wave 1 changed anything, which is what makes the current zero a fall rather than an assertion.

**DMD-04 with them**, because the grouping is what routes the 29 to the documents that must adopt them,
and that routing is wave 0's actual output. Without it the number is a fact nobody owns.

**DMD-03 last of the four**, and only once the other three are green. A ratchet declared before the count
is trustworthy pins a number derived from a broken parser, which is worse than no ratchet because it
looks like a baseline.

**The eight surface clusters are not this document's fix order.** Each belongs to its owning
document's wave, and two of them change other documents' orderings:

- The **manifest** cluster has no section in the bundle. It is the largest open cluster, it is what
  both satellite designs need in order to publish their own migrations, and it should become a
  section of `10-platform.md` or its own document before wave 1 rather than being discovered in wave
  10 when six satellites are being created.
- The **RLS** cluster lands in `06-isolation.md`, and its ordering constraint is real: ISO-01 declares a
  model's scope axis, and a declarative RLS list for the shared plane is the engine-level half of the
  same declaration. Landing them apart means declaring the axis twice.

## 5. Acceptance

- `node design/sol-build/build-demand-coverage.mjs --self-test` green, with thirteen cases including
  the null mutant and the splitter's own case. **Green, run.** **Nineteen cases from 2026-09-15**, six
  of them planting the owner and closer rule the audit of 2026-09-14 asked for (finding 9), including
  its null mutant, a declared mismatch with a reason. **Green, run against a copy of the script.**
  **Twenty later the same day**, after the panel over step 0b showed that the rule's `every` mutated to
  `some` left every case green: the twentieth is a row citing one invariant at home beside one
  elsewhere, which is not a mismatch and owes no declaration. **Green, run.**
- The real run reports 68 demands and exits zero. **Green, run: 18 closed, 17 partial, 29 open,
  4 declined**, which is the first run. **Re-run after the routing: 39 closed, 25 partial, 0 open, 4
  declined, ceiling 0.** **Re-run after the audit corrections of 2026-09-15 against a copy of the map:
  37 closed, 27 partial, 0 open, 4 declined, ceiling 0, five declared owner mismatches.**
- A row whose cited invariants all live outside its surface's owning document fails the run unless it
  declares `ownerMismatch` with a reason; a declaration the map no longer needs fails; a blank reason
  fails. **Verified by planting all three against a copy of the map on 2026-09-15: row 6 without its
  declaration, row 1 with one it does not need, row 6 with a blank one, each red with the one violation
  it plants.**
- A closure pointing at an invariant that does not exist fails the run. **Verified by planting it.**
- A demand deleted from `DEMANDS.md` fails the run. **Verified by planting it.**
- Every surface with an open demand names an owning document that exists in the bundle.
- Promoted into `npm run check` when sol's package exists, alongside the other generated tables.

## 6. The honesty bound

- **The verdicts are a reading, not a measurement.** Whether `MTR-04` closes demand 4 is my judgement
  about what the invariant's statement covers, and 68 of those judgements are in the map. The gate
  verifies that a named invariant exists; it cannot verify that it answers the demand. That is the
  same weakness `03-abi.md`'s ABI-04 records for its `@consumers` tag and it is stated here for the same
  reason. Demand 4 was re-read on 2026-09-15 after the audit's finding 25 and kept: MTR-06's boot-time
  derivation is the quota satellite's and is not what demand 4 asks for, which is the published
  contract for the triple. The reading is recorded in the row's note, and the generated table now
  prints the notes of closed rows, so a kept verdict is a line a reviewer reads rather than a field
  only the map's author sees.
- **The 29 was therefore a floor on the open count, not a measurement of it.** A demand marked
  `closed` on a generous reading is an open demand this table hides. The three most generous
  readings, by my own estimate, were rows 11, 43 and 52. **Corrected by the audit of 2026-09-14**
  (`AUDIT-2026-09-14.md`, finding 9): row 52 was already `partial` when the audit ran; rows 11 and 43
  were still `closed`, and both were lowered to `partial` on 2026-09-15 with a note naming what is
  left. EGR-04 fixes the cancellation vocabulary on `safeFetch` while demand 11 names
  `executeExtension`; BGD-01's kind says what opened a scope while demand 43 asks for a schedule kind
  that runs once for the deployment. The estimate was right about which rows and wrong to leave them
  standing.
- **And that weakness is larger now, not smaller.** The open count is zero, which means every row
  that could be wrong is now a `closed` or a `partial` row, and both read as covered. The 29 were
  routed in one pass by a fleet of agents whose drafts were refuted by three adversarial lenses each
  and revised twice; the panel moved three demands from `closed` to `partial` and would have moved
  more had it run a third round. Nothing here was compiled, because there is no code. **The zero
  means every demand names an invariant that exists in this bundle. It does not mean the invariant
  answers the demand**, and no gate in this repository can tell the difference. That is the same
  weakness `03-abi.md`'s ABI-04 records for its `@consumers` tag, and it is now load-bearing rather than
  marginal.
- **The eight `partial` rows are the honest part of the pass and the ones to read first**: 10, 21,
  23, 32, 45, 48, 57 and 68. Each names in its note what its invariant does not reach. A reviewer
  with limited time should spend it there and on the 21 new `closed` rows, not on the original 18.
  Two more joined them on 2026-09-15, 11 and 43, lowered by the audit of 2026-09-14 (finding 9) after
  standing as `closed` since the first commit on a reading the audit refuted, and row 20 changed its
  closer in the same pass. A second reader should take 11 and 43 first, because each was in the
  original 18 this paragraph told the reader to skip.
- **A row's surface owner and its closer could disagree, and until 2026-09-15 nothing said so.** The
  audit of 2026-09-14 (`AUDIT-2026-09-14.md`, finding 9) had to compute that six rows, 6, 11, 12, 20,
  46 and 65, cited only invariants living outside the document that owns their surface, because DMD-04
  checked that a surface has an owner and never that the owner and the closer agree. The gate now reads
  each cited invariant's document through `design/invariant-families.json` and fails on a row where
  none of them is the owner unless the row declares `ownerMismatch` with a reason; a declaration the
  map no longer needs fails too, and so does a blank one, which is `invariant-debt.json`'s shape. Five
  rows carry the declaration after this pass, 6, 11, 12, 46 and 65, and the generated table prints them
  under their own heading; row 20 left the list because its closer moved to MFT-07 in `22-manifest.md`.
  What the rule cannot see is said in the script's docblock: whether a reason is true, whether the
  invariant answers the demand, and a row that cites one invariant in the owning document beside
  several elsewhere, which reads as agreement.
- **Row 20 was under-claimed, and the correction is smaller than the audit's sentence.** The audit's
  section E.5 says MFT-07's module-scoped `/sdk` barrel publishes both symbols demand 20 names,
  `SatelliteMigrationAlias` and `SatelliteCoverageFloors`. **Observed 2026-09-15**: MFT-07 publishes
  every module under the entry's directory, and in the old core both types are declared in
  `sdk/manifest.ts`, at lines 151 and 171, so under MFT-07 whatever that module declares is reachable
  by construction, which XWK-01, the row's previous citation, never was, because the crosswalk is
  generated from what consumers import and neither type is importable. But no document in this bundle
  declares either type, and the only mention of either name outside the generated table is this
  document's spot-check table in section 2a, which lists them as symbols the crosswalk cannot see;
  MFT-02's field set, as MFT-02 lists it, carries neither `migrationAliases` nor
  `minMergedCoverage`, the fields those types describe, and refuses an unknown key; and
  `18-testing.md`'s TST-05 declares `lasagnaSatellite.minMergedCoverage` on sol's own manifest. So
  the row moved from `partial` on XWK-01 to `partial` on MFT-07: the reachability half is closed, the
  declaration half is `22-manifest.md`'s to settle, and the two documents have to agree on the coverage
  field before either type has a declaration to publish.
- **The map has no row for SCP-04, and that is not a gap in the map.** SCP-04, the scope-minted
  transaction `08-scope.md` gained in this pass, closes the adapter's explicit-client route, which the
  defect ledger records as F94 in `design/core-readiness/FINDINGS.md`. **Observed 2026-09-15**: `F94`,
  `options.client` and `transaction client` occur nowhere in `design/core-readiness/HANDOFF.md`, and in
  `DEMANDS.md` only row 57 mentions a transaction client, asking that `withTenantRls`'s callback hand
  back one a Lucid model can bind to, which is ISO-11's ask and not SCP-04's. This table's denominator
  is the 68 asks the two satellite bundles made of the kernel, not the 124 defects the lenses found in
  the old core, and more than half of the bundle's invariants are cited by no row (**Observed
  2026-09-15**: 71 of the 127 blocks then in the tree). SCP-04 is one of them, and its route to the
  defect is the F94 citation in its own block. Nothing in this repository maps the 124 defects to
  invariants the way this table maps the 68 demands, and this document does not claim to.
- **Every count in section 2a is observed** by running the parser and the spot check. The fifteen
  symbols were chosen because they are named in demand rows, not sampled at random, so "thirteen of
  fifteen" is a demonstration and not a rate.
- **The clustering into eight surfaces is mine.** Two rows sit awkwardly: row 24 (exception codes)
  is filed under `taxonomy` and could equally be `platform`, and row 48 (the L2 seam) is filed under
  `contracts` and is arguably `isolation`. The gate does not care; the routing does.
- **This gate has not run in CI.** It runs from the command line, in this directory, against
  untracked files.
- **Nothing here re-verified the demands ledger itself.** Its 68 rows, their anchors and their status
  fields are taken as `design/core-readiness/DEMANDS.md` states them, including the twelve rows it
  marks as lens disagreements.

## 7. Open decisions owned by the user

1. **Settled: the manifest and configure-kit surface became its own document, `22-manifest.md`.**
   The recommendation was its own document, for eight open demands, two satellites blocked on it, and
   a publisher whose failure mode is republishing a stub onto a live table, and folding it into the
   plugin containment document would have buried it under an unrelated finding. It is numbered 22
   rather than inserted beside 10 because renumbering eleven documents would have rewritten about
   ninety cross-references that, at the time, no gate could check. `check-crossrefs.mjs` now checks
   them, so a future renumber is a different decision from this one.
2. **Do the demands routed in that pass gate wave 1, or are they absorbed as each document's wave
   arrives?** The question survives the routing, because routing a demand writes the invariant that
   answers it and not the code. Recommended: absorbed, with two exceptions that gate wave 1, which
   are the two rows the ledger marks `[BLOCKS EXECUTION]`. The rest is real work that does not need
   to happen before the skeleton. The eight `partial` rows are the ones most likely to want their
   residue settled early, since a residue nobody scheduled is how a partial becomes a closed by
   attrition.
3. **Does `absentCeiling` fall on a schedule, or only when a demand is genuinely closed?**
   Recommended: only when closed. A scheduled ratchet trains people to close demands by re-reading
   them generously, which is the failure mode section 6 already names as this table's weakest point.
4. **Should the map's verdicts be reviewed by someone other than their author before wave 1?**
   Recommended: yes, and now more urgently. When this was written the ask was to review the 18
   `closed` rows, because the 29 open ones could not be wrong in the expensive direction. There are
   no open rows left, so every row can now be wrong in that direction, and the 21 rows closed in the
   routing pass are the ones a second reader has never seen. **Still not done on 2026-09-15.** The
   audit of 2026-09-14 re-read the two original `closed` rows section 6 had named as generous, 11 and
   43, and refuted both, which is the rate a second reader of the 21 routed rows should expect rather
   than a reason to skip them. The owner and closer rule added to the gate in that pass narrows where
   to look, since row 11 had exactly the shape it reports, and it reads nothing: the 21 rows have still
   had no reader other than their author.
